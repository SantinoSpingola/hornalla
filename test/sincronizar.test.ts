// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { crearAlmacenamiento, crearBackend, deferida, Backend, Almacenamiento } from "./ayudas-sync";

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const Store = require("../web/store.js") as any;
const Sync = require("../web/sync-lib.js") as any;

const m = vi.hoisted(() => ({
  Store: null as any,
  Sync: null as any,
  supabase: null as any,
  descargar: vi.fn(),
  mensajeError: null as any,
}));

vi.mock("../web/src/lib/globals.js", () => ({
  get Store() {
    return m.Store;
  },
  get Sync() {
    return m.Sync;
  },
}));
vi.mock("../web/src/lib/supabase.js", () => ({
  get supabase() {
    return m.supabase;
  },
  hayNube: () => !!m.supabase,
  mensajeError: (err: any) => m.mensajeError(err),
}));
vi.mock("../web/src/lib/util.js", () => ({
  descargarTexto: (...args: any[]) => m.descargar(...args),
}));

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const U1 = "usuario-1";
const U2 = "usuario-2";

function fila(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, borrado: false, ...extra };
}

const lsOriginal = window.localStorage;

function fijarAlmacenamiento(alm: Almacenamiento) {
  Object.defineProperty(window, "localStorage", { value: alm, configurable: true, writable: true });
}
function restaurarAlmacenamiento() {
  Object.defineProperty(window, "localStorage", { value: lsOriginal, configurable: true, writable: true });
}

/** Drena microtareas (la cadena de getSession y el queueMicrotask de iniciarSync). */
async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

async function instanciarMotor(almacenamiento: Almacenamiento, cliente: any) {
  vi.resetModules();
  m.Store = Store;
  m.Sync = Sync;
  m.supabase = cliente;
  m.descargar = vi.fn();
  m.mensajeError = (err: any) => String(err?.message ?? err);
  fijarAlmacenamiento(almacenamiento);
  const [sincronizar, ue, orgActiva] = await Promise.all([
    import("../web/src/lib/sincronizar.js"),
    import("../web/src/hooks/useEstado.js"),
    import("../web/src/lib/organizacionActiva.js"),
  ]);
  await flush();
  return { sincronizar, store: (ue as any).store, orgActiva };
}

beforeEach(() => {
  vi.useFakeTimers();
  restaurarAlmacenamiento();
  m.supabase = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  restaurarAlmacenamiento();
});

describe("motor de sincronización: primer vínculo en cada modo", () => {
  it("subir: lo local se copia a la nube vacía", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
    });
    const r = await ctx.sincronizar.vincular(ORG_A, "subir");
    expect(r.ok).toBe(true);
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await ctx.sincronizar.sincronizarAhora();
    expect(backend.tablas.ingresos).toHaveLength(1);
    expect(backend.tablas.ingresos[0]).toMatchObject({ org_id: ORG_A, id: "i1", monto: 50000 });
    expect(backend.tablas.ingresos[0].actualizado_en).toBeTruthy();
  });

  it("bajar: lo de la nube reemplaza lo local vacío", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.seedDatos(ORG_A, {
      gastos: [fila("g1", { fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "verdulería" })],
    });
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    const r = await ctx.sincronizar.vincular(ORG_A, "bajar");
    expect(r.ok).toBe(true);
    expect(ctx.store.leer().gastos).toHaveLength(1);
    expect(ctx.store.leer().gastos[0].detalle).toBe("verdulería");
    expect(ctx.store.leer().org.nombre).toBe("Olla A");
  });

  it("combinar: une local y remoto por id", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.seedDatos(ORG_A, {
      gastos: [fila("g1", { fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "remoto" })],
    });
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
    });
    const r = await ctx.sincronizar.vincular(ORG_A, "combinar");
    expect(r.ok).toBe(true);
    const e = ctx.store.leer();
    expect(e.ingresos).toHaveLength(1);
    expect(e.gastos).toHaveLength(1);
  });
});

describe("alta/cambio/baja viaja de A a B", () => {
  it("un alta, un cambio y una baja se reflejan en el otro dispositivo", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.agregarMiembro(ORG_A, U2, "editor");

    const clienteA = backend.cliente(U1);
    clienteA.auth.session = { user: { id: U1 } };
    const a = await instanciarMotor(crearAlmacenamiento(), clienteA);
    a.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
      e.gastos.push({ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "x" });
    });
    await a.sincronizar.vincular(ORG_A, "subir");
    a.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });

    const clienteB = backend.cliente(U2);
    clienteB.auth.session = { user: { id: U2 } };
    const b = await instanciarMotor(crearAlmacenamiento(), clienteB);
    await b.sincronizar.vincular(ORG_A, "bajar");
    b.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U2, nombre: "Olla A", rol: "editor" });
    expect(b.store.leer().ingresos.map((x: any) => x.id)).toEqual(["i1"]);

    a.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i2", fecha: "2026-11-10", monto: 1000, origen: "Feria" });
      e.ingresos[0].monto = 55000;
      e.gastos = [];
    });
    await vi.advanceTimersByTimeAsync(1600);

    await b.sincronizar.sincronizarAhora();
    const eb = b.store.leer();
    expect(eb.ingresos.map((x: any) => x.id).sort()).toEqual(["i1", "i2"]);
    expect(eb.ingresos.find((x: any) => x.id === "i1").monto).toBe(55000);
    expect(eb.gastos).toHaveLength(0);
  });
});

describe("sin conexión y reconectar", () => {
  it("los cambios hechos sin conexión quedan pendientes y se suben al volver", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "off1", fecha: "2026-11-11", monto: 2000, origen: "Sin red" });
    });
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "off1")).toBe(false);

    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "off1")).toBe(true);
  });
});

describe("ediciones durante una subida", () => {
  it("un cambio que entra mientras se sube no se pierde", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
    });
    // Mientras el ciclo de subida está en curso entra otro cambio (reinicia la espera y se suma).
    await vi.advanceTimersByTimeAsync(700);
    ctx.store.actualizar((e: any) => {
      e.gastos.push({ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "x" });
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "i1")).toBe(true);
    expect(backend.tablas.gastos.some((x: any) => x.id === "g1")).toBe(true);
  });
});

describe("errores a mitad de un lote y fila inválida", () => {
  it("un lote con error no pierde los demás pendientes", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const from = cliente.from.bind(cliente);
    let fallarGastos = true;
    cliente.from = (tabla: string) => {
      const q = from(tabla);
      if (tabla === "gastos" && fallarGastos) {
        q.upsert = () => ({ then: (res: any) => Promise.resolve({ data: null, error: { message: "red" } }).then(res) });
      }
      return q;
    };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
      e.gastos.push({ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "x" });
    });
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "i1")).toBe(true);
    expect(backend.tablas.gastos.some((x: any) => x.id === "g1")).toBe(false);

    fallarGastos = false;
    await ctx.sincronizar.sincronizarAhora();
    expect(backend.tablas.gastos.some((x: any) => x.id === "g1")).toBe(true);
  });

  it("una fila inválida en una tabla no traba las demás", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    // El servidor rechaza el id "bad" por una restricción que el cliente no conoce.
    const fromOrig = cliente.from.bind(cliente);
    cliente.from = (tabla: string) => {
      const q = fromOrig(tabla);
      if (tabla === "ingresos") {
        const upsertOrig = q.upsert.bind(q);
        q.upsert = (filas: any, opts: any) => {
          if (Array.isArray(filas) && filas.some((f: any) => f.id === "bad")) {
            return { then: (res: any) => Promise.resolve({ data: null, error: { message: "check constraint: valor inválido" } }).then(res) };
          }
          return upsertOrig(filas, opts);
        };
      }
      return q;
    };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "bad", fecha: "2026-11-02", monto: 100, origen: "x" });
      e.gastos.push({ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "x" });
    });
    await vi.advanceTimersByTimeAsync(1600);

    // La válida en otra tabla sube igual; la inválida no viaja y queda pendiente (sin corromper la cola).
    expect(backend.tablas.gastos.some((x: any) => x.id === "g1")).toBe(true);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "bad")).toBe(false);
    const s = JSON.parse(window.localStorage.getItem("hornalla:sync") || "{}");
    expect(s.pendientes.ingresos.bad).toBeDefined();
  });
});

describe("recarga de la página con pendientes", () => {
  it("los pendientes guardados en localStorage se retoman al recargar", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const alm = crearAlmacenamiento();
    const ctx = await instanciarMotor(alm, cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "off1", fecha: "2026-11-11", monto: 2000, origen: "Sin red" });
    });
    await vi.advanceTimersByTimeAsync(1600);
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });

    const cliente2 = backend.cliente(U1);
    cliente2.auth.session = { user: { id: U1 } };
    const ctx2 = await instanciarMotor(alm, cliente2);
    ctx2.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "off1")).toBe(true);
  });
});

describe("más de 1000 filas", () => {
  it("sube y baja más de 1000 filas sin perder ninguna", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    ctx.store.actualizar((e: any) => {
      for (let i = 0; i < 1200; i++) e.ingresos.push({ id: "in" + i, fecha: "2026-11-02", monto: i + 1, origen: "x" });
    });
    await ctx.sincronizar.sincronizarAhora();
    expect(backend.tablas.ingresos.length).toBe(1200);

    const cliente2 = backend.cliente(U1);
    cliente2.auth.session = { user: { id: U1 } };
    const ctx2 = await instanciarMotor(crearAlmacenamiento(), cliente2);
    await ctx2.sincronizar.vincular(ORG_A, "bajar");
    expect(ctx2.store.leer().ingresos.length).toBe(1200);
  });
});

describe("hipótesis (a): cambios con sesión sin resolver o cerrada", () => {
  it("un cambio hecho antes de que getSession resuelva no se pierde", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    const d = deferida();
    cliente.auth.getSession = () => d.promesa as any;

    // El dispositivo ya tiene la organización activa guardada (recarga de página).
    const alm = crearAlmacenamiento({ "hornalla:org-activa": JSON.stringify({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" }) });
    const ctx = await instanciarMotor(alm, cliente);

    // Cambio local ANTES de que la sesión esté disponible.
    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
    });
    // Recién ahora resuelve la sesión.
    d.resolver({ data: { session: { user: { id: U1 } } } });
    await flush();
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.ingresos.some((x: any) => x.id === "i1")).toBe(true);
  });

  it("un cambio hecho con la sesión cerrada se conserva y sube al volver", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    await cliente.auth.signOut();
    await flush();
    ctx.store.actualizar((e: any) => {
      e.gastos.push({ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "x" });
    });
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.gastos.some((x: any) => x.id === "g1")).toBe(false);

    await cliente.auth.signIn();
    await flush();
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.gastos.some((x: any) => x.id === "g1")).toBe(true);
  });
});

describe("hipótesis (b): fuga de datos entre organizaciones", () => {
  it("al vincular B con datos locales de A, no se suben los de A a B", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.crearOrganizacion(ORG_B, "Olla B", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "ia", fecha: "2026-11-02", monto: 50000, origen: "A" });
    });
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    // Cambia a B, que está vacía: hoy el motor subiría los datos de A a B.
    const r = await ctx.sincronizar.vincular(ORG_B, "subir");
    expect(r.ok).toBe(false);
    expect(backend.tablas.ingresos.some((x: any) => x.org_id === ORG_B && x.id === "ia")).toBe(false);
    expect(ctx.sincronizar.duenoDeLosDatosLocales()).toEqual({ orgId: ORG_A, usuarioId: U1 });
  });

  it("con «Usar los de la nube» sí se cambia de organización (y los datos de A no van a B)", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.crearOrganizacion(ORG_B, "Olla B", U1);
    backend.seedDatos(ORG_B, { ingresos: [fila("ib", { fecha: "2026-11-03", monto: 700, origen: "B" })] });
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "ia", fecha: "2026-11-02", monto: 50000, origen: "A" });
    });
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    const r = await ctx.sincronizar.vincular(ORG_B, "bajar");
    expect(r.ok).toBe(true);
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_B, usuarioId: U1, nombre: "Olla B", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);
    expect(ctx.store.leer().ingresos.map((x: any) => x.id)).toEqual(["ib"]);
    expect(ctx.sincronizar.duenoDeLosDatosLocales()).toEqual({ orgId: ORG_B, usuarioId: U1 });
  });
});

describe("integración pantalla ↔ motor: dueño de los datos", () => {
  async function conA() {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.crearOrganizacion(ORG_B, "Olla B", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);
    ctx.store.actualizar((e: any) => { e.ingresos.push({ id: "ia", fecha: "2026-11-02", monto: 5, origen: "A" }); });
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);
    return { backend, ctx };
  }

  it("volver a combinar con la misma organización funciona", async () => {
    const { ctx } = await conA();
    expect((await ctx.sincronizar.vincular(ORG_A, "combinar")).ok).toBe(true);
  });

  it("con la confirmación explícita sí se pueden copiar los datos a otra organización", async () => {
    const { backend, ctx } = await conA();
    const r = await ctx.sincronizar.vincular(ORG_B, "subir", { confirmado: true });
    expect(r.ok).toBe(true);
    expect(backend.tablas.ingresos.some((x: any) => x.org_id === ORG_B && x.id === "ia")).toBe(true);
  });
});

describe("hipótesis (c): ciclo en curso de A a la vez que se vincula B", () => {
  it("al pasar de A a B no quedan datos de A mezclados en el dispositivo de B", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    backend.crearOrganizacion(ORG_B, "Olla B", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "ia", fecha: "2026-11-02", monto: 50000, origen: "A" });
    });
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    // Cambia a B (vacía) con «Usar los de la nube».
    await ctx.sincronizar.vincular(ORG_B, "bajar");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_B, usuarioId: U1, nombre: "Olla B", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);

    // El dispositivo de B queda vacío y A conserva lo suyo: nada mezclado.
    expect(ctx.store.leer().ingresos).toHaveLength(0);
    expect(backend.tablas.ingresos.filter((x: any) => x.org_id === ORG_B)).toHaveLength(0);
    expect(backend.tablas.ingresos.filter((x: any) => x.org_id === ORG_A)).toHaveLength(1);
  });
});

describe("hipótesis (d): «Borrar todos» e importar con organización activa", () => {
  it("«Borrar todos» genera tumbas que se propagan a la nube", async () => {
    const backend = crearBackend();
    backend.crearOrganizacion(ORG_A, "Olla A", U1);
    const cliente = backend.cliente(U1);
    cliente.auth.session = { user: { id: U1 } };
    const ctx = await instanciarMotor(crearAlmacenamiento(), cliente);

    ctx.store.actualizar((e: any) => {
      e.ingresos.push({ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" });
      e.gastos.push({ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "x" });
    });
    await ctx.sincronizar.vincular(ORG_A, "subir");
    ctx.orgActiva.fijarOrganizacionActiva({ orgId: ORG_A, usuarioId: U1, nombre: "Olla A", rol: "admin" });
    await vi.advanceTimersByTimeAsync(1600);
    expect(backend.tablas.ingresos).toHaveLength(1);

    ctx.store.borrar();
    await vi.advanceTimersByTimeAsync(1600);

    expect(backend.tablas.ingresos.find((x: any) => x.id === "i1").borrado).toBe(true);
    expect(backend.tablas.gastos.find((x: any) => x.id === "g1").borrado).toBe(true);
  });
});

