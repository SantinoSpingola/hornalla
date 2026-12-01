// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/*
 * Pruebas de punta a punta de las pantallas de entrar y cuenta con un Supabase falso en memoria.
 * No se llama a la red: createClient devuelve un cliente falso y sincronizar.js está simulado.
 */

const h = vi.hoisted(() => ({ fake: null as any, sync: null as any }));

vi.mock("@supabase/supabase-js", () => ({ createClient: () => h.fake }));

vi.mock("../web/src/lib/sincronizar.js", () => ({
  vincular: (...a: any[]) => h.sync.vincular(...a),
  desvincular: (...a: any[]) => h.sync.desvincular(...a),
  resumenLocal: (...a: any[]) => h.sync.resumenLocal(...a),
  resumenRemoto: (...a: any[]) => h.sync.resumenRemoto(...a),
  duenoDeLosDatosLocales: () => h.sync.dueno,
}));

type Usuario = { id: string; email: string };

function crearFake() {
  const listeners = new Set<any>();

  const f: any = {
    authData: { session: null as any },
    db: { organizaciones: [] as any[], miembros: [] as any[], perfiles: [] as any[], invitaciones: [] as any[] },
    authResultados: {} as Record<string, any>,
    errores: { select: {} as any, update: {} as any, delete: {} as any, insert: {} as any, upsert: {} as any },
    rpcResultados: {} as Record<string, any>,
    nextId: 1,
    reset() {
      f.db = { organizaciones: [], miembros: [], perfiles: [], invitaciones: [] };
      f.authResultados = {};
      f.errores = { select: {}, update: {}, delete: {}, insert: {}, upsert: {} };
      f.rpcResultados = {};
      f.nextId = 100;
      f.authData = { session: null };
      listeners.clear();
      window.localStorage.clear();
    },
    usuario() { return f.authData.session?.user || null; },
    setSesion(user: Usuario | null) {
      f.authData.session = user ? { user, access_token: "token" } : null;
    },
    emitir(evento: string, session: any = f.authData.session) {
      listeners.forEach((l) => l(evento, session));
    },
  };

  f.auth = {
    onAuthStateChange(cb: any) {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    },
    async getSession() {
      const override = f.authResultados.getSession;
      if (override !== undefined) return typeof override === "function" ? override() : override;
      return { data: { session: f.authData.session }, error: null };
    },
    async signInWithPassword(args: any) {
      const override = f.authResultados.signIn;
      if (override !== undefined) {
        const r = typeof override === "function" ? override(args) : override;
        if (!r.error && r.data?.session) { f.authData.session = r.data.session; f.emitir("SIGNED_IN", r.data.session); }
        return r;
      }
      const session = { user: { id: "user-1", email: args.email }, access_token: "token" };
      f.authData.session = session;
      f.emitir("SIGNED_IN", session);
      return { data: { session, user: session.user }, error: null };
    },
    async signUp(args: any) {
      const override = f.authResultados.signUp;
      if (override !== undefined) {
        const r = typeof override === "function" ? override(args) : override;
        if (!r.error && r.data?.session) { f.authData.session = r.data.session; f.emitir("SIGNED_IN", r.data.session); }
        return r;
      }
      const user = { id: "user-1", email: args.email };
      return { data: { user, session: null }, error: null };
    },
    async resetPasswordForEmail(email: string, opts: any) {
      const override = f.authResultados.reset;
      if (override !== undefined) return typeof override === "function" ? override(email, opts) : override;
      return { data: {}, error: null };
    },
    async updateUser(attrs: any) {
      const override = f.authResultados.updateUser;
      if (override !== undefined) {
        const r = typeof override === "function" ? override(attrs) : override;
        if (!r.error && f.authData.session) f.authData.session = { ...f.authData.session, user: { ...f.authData.session.user, ...attrs } };
        return r;
      }
      if (!f.authData.session) return { data: { user: null }, error: { message: "Auth session missing!" } };
      f.authData.session = { ...f.authData.session, user: { ...f.authData.session.user, ...attrs } };
      return { data: { user: f.authData.session.user }, error: null };
    },
    async signOut() {
      const override = f.authResultados.signOut;
      if (override !== undefined) {
        const r = typeof override === "function" ? override() : override;
        if (!r.error) { f.authData.session = null; f.emitir("SIGNED_OUT", null); }
        return r;
      }
      f.authData.session = null;
      f.emitir("SIGNED_OUT", null);
      return { error: null };
    },
  };

  function prepararFila(table: string, row: any, cols: any) {
    const out = { ...row };
    if (table === "miembros" && typeof cols === "string" && cols.includes("organizaciones")) {
      const org = f.db.organizaciones.find((o: any) => o.id === row.org_id);
      out.organizaciones = org ? { id: org.id, nombre: org.nombre } : null;
    }
    return out;
  }

  function ejecutar(q: any) {
    const err = f.errores[q.op]?.[q.table];
    if (err !== undefined) return { data: null, error: typeof err === "function" ? err(q) : err };
    const tabla = f.db[q.table] || [];
    let rows = tabla.filter((r: any) => q.filtros.every(([c, v]: any) => r[c] === v));
    if (q.in) rows = rows.filter((r: any) => q.in.values.includes(r[q.in.col]));

    if (q.op === "update") {
      rows.forEach((r: any) => Object.assign(r, q.vals));
      return { data: null, error: null };
    }
    if (q.op === "delete") {
      f.db[q.table] = tabla.filter((r: any) => !rows.includes(r));
      return { data: null, error: null };
    }
    if (q.op === "insert" || q.op === "upsert") {
      const lista = Array.isArray(q.vals) ? q.vals : [q.vals];
      lista.forEach((v: any) => {
        const i = tabla.findIndex((r: any) => r.id && r.id === v.id);
        if (q.op === "upsert" && i >= 0) Object.assign(tabla[i], v);
        else tabla.push({ ...v });
      });
      return { data: lista, error: null };
    }

    let data = rows.map((r: any) => prepararFila(q.table, r, q.cols));
    for (const [col, opts] of q.ordenes) {
      const dir = opts && opts.ascending === false ? -1 : 1;
      data = data.slice().sort((a: any, b: any) => (a[col] > b[col] ? dir : a[col] < b[col] ? -dir : 0));
    }
    if (q.single) {
      if (data.length !== 1) return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } };
      data = data[0];
    } else if (q.maybe) {
      data = data[0] || null;
    }
    return { data, error: null };
  }

  f.from = (table: string) => {
    const q: any = { table, op: "select", filtros: [], ordenes: [], in: null, single: false, maybe: false, vals: null, cols: "*" };
    const chain: any = {
      select(cols: any) { q.op = "select"; q.cols = cols; return chain; },
      update(vals: any) { q.op = "update"; q.vals = vals; return chain; },
      delete() { q.op = "delete"; return chain; },
      insert(vals: any) { q.op = "insert"; q.vals = vals; return chain; },
      upsert(vals: any) { q.op = "upsert"; q.vals = vals; return chain; },
      eq(col: string, val: any) { q.filtros.push([col, val]); return chain; },
      in(col: string, vals: any[]) { q.in = { col, values: vals }; return chain; },
      order(col: string, opts: any) { q.ordenes.push([col, opts]); return chain; },
      limit() { return chain; },
      range() { return chain; },
      single() { q.single = true; return chain; },
      maybeSingle() { q.maybe = true; return chain; },
      then(res: any, rej: any) { return Promise.resolve(ejecutar(q)).then(res, rej); },
    };
    return chain;
  };

  f.rpcDefault = (name: string, args: any) => {
    const user = f.usuario();
    if (name === "crear_organizacion") {
      const id = "org-" + f.nextId++;
      f.db.organizaciones.push({ id, nombre: args.p_nombre });
      f.db.miembros.push({ org_id: id, usuario_id: user.id, rol: "admin" });
      return { data: id, error: null };
    }
    if (name === "unirse_con_codigo") {
      const codigo = String(args.p_codigo || "").toUpperCase().replace(/[^A-Z2-9]/g, "");
      const inv = f.db.invitaciones.find((i: any) => i.codigo === codigo);
      if (!inv) return { data: null, error: { message: "El código no existe o ya venció." } };
      if (new Date(inv.vence_en) < new Date()) return { data: null, error: { message: "El código ya venció. Pedí uno nuevo." } };
      if (inv.usos >= inv.usos_max) return { data: null, error: { message: "El código ya se usó todas las veces." } };
      if (!f.db.miembros.some((m: any) => m.org_id === inv.org_id && m.usuario_id === user.id)) {
        f.db.miembros.push({ org_id: inv.org_id, usuario_id: user.id, rol: inv.rol });
        inv.usos += 1;
      }
      return { data: inv.org_id, error: null };
    }
    if (name === "crear_invitacion") {
      const id = "inv-" + f.nextId++;
      const codigo = "ABC" + f.nextId++;
      f.db.invitaciones.push({ id, org_id: args.p_org, codigo, rol: args.p_rol || "editor", usos: 0, usos_max: 10, vence_en: new Date(Date.now() + 7 * 864e5).toISOString() });
      return { data: codigo, error: null };
    }
    if (name === "borrar_organizacion") {
      f.db.organizaciones = f.db.organizaciones.filter((o: any) => o.id !== args.p_org);
      f.db.miembros = f.db.miembros.filter((m: any) => m.org_id !== args.p_org);
      f.db.invitaciones = f.db.invitaciones.filter((i: any) => i.org_id !== args.p_org);
      return { data: null, error: null };
    }
    return { data: null, error: null };
  };

  f.rpc = async (name: string, args: any) => {
    const override = f.rpcResultados[name];
    if (override !== undefined) return typeof override === "function" ? override(args) : override;
    return f.rpcDefault(name, args);
  };

  return f;
}

h.fake = crearFake();

h.sync = {
  dueno: null as null | { orgId: string; usuarioId: string },
  vincular: vi.fn(async () => ({ ok: true, error: null })),
  desvincular: vi.fn(async () => undefined),
  resumenLocal: vi.fn(() => ({ total: 0 })),
  resumenRemoto: vi.fn(async () => ({ total: 0 })),
};

const modOrgActiva = await import("../web/src/lib/organizacionActiva.js");
const { default: Entrar } = await import("../web/src/pages/Entrar.jsx");
const { default: Cuenta } = await import("../web/src/pages/Cuenta.jsx");

const fake = h.fake;
const sync = h.sync;

const USER: Usuario = { id: "u1", email: "ana@comedor.org" };

function stubLocation(url: string) {
  const u = new URL(url, "http://localhost/");
  const loc = { href: u.href, origin: u.origin, pathname: u.pathname, search: u.search, hash: u.hash, assign: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("location", loc);
  return loc;
}

function seed({ rol = "admin", orgId = "org-1", nombre = "Merendero La Esperanza", usuario = USER, apodo = "Ana", invitaciones = [] as any[] } = {}) {
  fake.db.organizaciones = [{ id: orgId, nombre }];
  fake.db.miembros = [{ org_id: orgId, usuario_id: usuario.id, rol }];
  fake.db.perfiles = [{ id: usuario.id, apodo }];
  fake.db.invitaciones = invitaciones;
  fake.setSesion(usuario);
  return { orgId, nombre, rol };
}

async function abrirCuenta() {
  render(<Cuenta />);
  await screen.findByRole("heading", { name: "Mi cuenta" });
  await screen.findAllByRole("button", { name: "Usar en este dispositivo" });
}

beforeEach(() => {
  fake.reset();
  sync.dueno = null;
  sync.vincular.mockReset().mockResolvedValue({ ok: true, error: null });
  sync.desvincular.mockReset().mockResolvedValue(undefined);
  sync.resumenLocal.mockReset().mockReturnValue({ total: 0 });
  sync.resumenRemoto.mockReset().mockResolvedValue({ total: 0 });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => undefined) } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Entrar: crear cuenta, entrar y recuperar", () => {
  it("crea la cuenta y avisa que hay que confirmar el mail", async () => {
    stubLocation("http://localhost/entrar.html");
    const user = userEvent.setup();
    render(<Entrar />);
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
    await user.type(screen.getByLabelText("Mail"), "ana@comedor.org");
    await user.type(screen.getByLabelText(/^Contraseña/), "clave-larga");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
    expect(await screen.findByText("Revisá tu mail para confirmar la cuenta.")).toBeTruthy();
  });

  it("muestra en español que el mail ya está registrado", async () => {
    stubLocation("http://localhost/entrar.html");
    fake.authResultados.signUp = { data: { user: null, session: null }, error: { message: "User already registered" } };
    const user = userEvent.setup();
    render(<Entrar />);
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
    await user.type(screen.getByLabelText("Mail"), "ana@comedor.org");
    await user.type(screen.getByLabelText(/^Contraseña/), "clave-larga");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
    expect(await screen.findByText("Ya hay una cuenta con ese mail. Probá iniciar sesión.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Crear cuenta" }).disabled).toBe(false);
  });

  it("entra y va a la cuenta", async () => {
    const loc = stubLocation("http://localhost/entrar.html");
    const user = userEvent.setup();
    render(<Entrar />);
    await user.type(screen.getByLabelText("Mail"), "ana@comedor.org");
    await user.type(screen.getByLabelText(/^Contraseña/), "clave-larga");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(loc.assign).toHaveBeenCalledWith("cuenta.html"));
  });

  it("traduce credenciales inválidas y mail sin confirmar", async () => {
    stubLocation("http://localhost/entrar.html");
    fake.authResultados.signIn = { data: { session: null }, error: { message: "Invalid login credentials" } };
    const user = userEvent.setup();
    render(<Entrar />);
    await user.type(screen.getByLabelText("Mail"), "ana@comedor.org");
    await user.type(screen.getByLabelText(/^Contraseña/), "mala");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText("El mail o la contraseña no coinciden.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" }).disabled).toBe(false);
  });

  it("traduce el mail sin confirmar", async () => {
    stubLocation("http://localhost/entrar.html");
    fake.authResultados.signIn = { data: { session: null }, error: { message: "Email not confirmed" } };
    const user = userEvent.setup();
    render(<Entrar />);
    await user.type(screen.getByLabelText("Mail"), "ana@comedor.org");
    await user.type(screen.getByLabelText(/^Contraseña/), "clave-larga");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText(/Todavía no confirmaste tu mail/)).toBeTruthy();
  });

  it("manda el mail de recuperación con la vuelta a ?nueva=1", async () => {
    stubLocation("http://localhost/entrar.html");
    const reset = vi.fn(async () => ({ data: {}, error: null }));
    fake.authResultados.reset = reset;
    const user = userEvent.setup();
    render(<Entrar />);
    await user.click(screen.getByRole("button", { name: "Olvidé mi contraseña" }));
    await user.type(screen.getByLabelText("Mail"), "ana@comedor.org");
    await user.click(screen.getByRole("button", { name: "Enviar mail" }));
    expect(await screen.findByText("Revisá tu mail para cambiar la contraseña.")).toBeTruthy();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reset.mock.calls[0][1].redirectTo).toContain("entrar.html?nueva=1");
  });

  it("vuelve con ?nueva=1 y guarda la contraseña", async () => {
    const loc = stubLocation("http://localhost/entrar.html?nueva=1");
    fake.setSesion(USER);
    const user = userEvent.setup();
    render(<Entrar />);
    await screen.findByRole("heading", { name: "Nueva contraseña" });
    await user.type(screen.getByLabelText(/^Contraseña/), "clave-nueva");
    await user.click(screen.getByRole("button", { name: "Guardar contraseña" }));
    await waitFor(() => expect(loc.assign).toHaveBeenCalledWith("cuenta.html"));
  });

  it("avisa en español si el link de recuperación venció (query)", async () => {
    stubLocation("http://localhost/entrar.html?nueva=1&error=access_denied&error_description=Email+link+is+invalid+or+has+expired");
    render(<Entrar />);
    expect(await screen.findByText(/enlace venció|link venció|inválido o venció|inválido o expiró/i)).toBeTruthy();
  });

  it("avisa en español si el link venció (hash)", async () => {
    stubLocation("http://localhost/entrar.html#error=access_denied&error_description=Email+link+is+invalid+or+has+expired");
    render(<Entrar />);
    expect(await screen.findByText(/enlace venció|link venció|inválido o venció|inválido o expiró/i)).toBeTruthy();
  });

  it("no muestra el error en inglés si no hay sesión de recuperación", async () => {
    stubLocation("http://localhost/entrar.html?nueva=1");
    const user = userEvent.setup();
    render(<Entrar />);
    await screen.findByRole("heading", { name: "Nueva contraseña" });
    await user.type(screen.getByLabelText(/^Contraseña/), "clave-nueva");
    await user.click(screen.getByRole("button", { name: "Guardar contraseña" }));
    expect(await screen.findByText(/enlace venció|sesión.*(venció|no)/i)).toBeTruthy();
    expect(screen.queryByText(/Auth session missing/i)).toBeNull();
  });
});

describe("Cuenta: organizaciones", () => {
  it("lista las organizaciones y el rol", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    await abrirCuenta();
    expect(screen.getAllByText("Merendero La Esperanza").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Administración/).length).toBeGreaterThan(0);
  });

  it("sigue mostrando las organizaciones si todavía no existe el perfil", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.db.perfiles = [];
    await abrirCuenta();
    expect(screen.getAllByText("Merendero La Esperanza").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Apodo (opcional)").value).toBe("");
  });

  it("crea una organización y la muestra", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    await abrirCuenta();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Nombre"), "Olla del Barrio");
    await user.click(screen.getByRole("button", { name: "Crear" }));
    expect(await screen.findByText("Organización creada.")).toBeTruthy();
    expect(await screen.findByText("Olla del Barrio")).toBeTruthy();
  });

  it("muestra el error del servidor al crear una organización", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.rpcResultados.crear_organizacion = { data: null, error: { message: "Máximo 5 organizaciones por cuenta." } };
    await abrirCuenta();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Nombre"), "Otra");
    await user.click(screen.getByRole("button", { name: "Crear" }));
    expect(await screen.findByText("Máximo 5 organizaciones por cuenta.")).toBeTruthy();
    expect(screen.queryByText("Organización creada.")).toBeNull();
    expect(screen.getByRole("button", { name: "Crear" }).disabled).toBe(false);
  });

  it("se une con un código y muestra el error si no existe o venció", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    const user = userEvent.setup();
    await abrirCuenta();
    await user.type(screen.getByLabelText("Código de invitación"), "NOPE1234");
    await user.click(screen.getByRole("button", { name: "Unirme" }));
    expect(await screen.findByText("El código no existe o ya venció.")).toBeTruthy();

    fake.rpcResultados.unirse_con_codigo = { data: null, error: { message: "El código ya venció. Pedí uno nuevo." } };
    await user.clear(screen.getByLabelText("Código de invitación"));
    await user.type(screen.getByLabelText("Código de invitación"), "VIEJO12");
    await user.click(screen.getByRole("button", { name: "Unirme" }));
    expect(await screen.findByText("El código ya venció. Pedí uno nuevo.")).toBeTruthy();
  });

  it("se une con un código válido y refresca la lista", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.db.organizaciones.push({ id: "org-2", nombre: "Comedor del Norte" });
    fake.db.invitaciones = [{ id: "i1", org_id: "org-2", codigo: "BUENO234", rol: "editor", usos: 0, usos_max: 10, vence_en: new Date(Date.now() + 864e5).toISOString() }];
    const user = userEvent.setup();
    await abrirCuenta();
    await user.type(screen.getByLabelText("Código de invitación"), "bueno-234");
    await user.click(screen.getByRole("button", { name: "Unirme" }));
    expect(await screen.findByText("Te uniste a la organización.")).toBeTruthy();
    expect(await screen.findByText("Comedor del Norte")).toBeTruthy();
  });
});

describe("Cuenta: usar en este dispositivo", () => {
  it("con datos en los dos lados pregunta antes de subir o bajar", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    sync.resumenLocal.mockReturnValue({ total: 5 });
    sync.resumenRemoto.mockResolvedValue({ total: 3 });
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    expect(await screen.findByText(/Hay 5 registros en este dispositivo y 3 en la nube/)).toBeTruthy();
    expect(sync.vincular).not.toHaveBeenCalled();
  });

  it("aplica la opción elegida sin mostrar éxito falso si falla", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    sync.resumenLocal.mockReturnValue({ total: 5 });
    sync.resumenRemoto.mockResolvedValue({ total: 3 });
    sync.vincular.mockResolvedValue({ ok: false, error: "No se pudo vincular este dispositivo." });
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    await user.click(await screen.findByRole("button", { name: "Subir los de este dispositivo" }));
    expect(await screen.findByText("No se pudo vincular este dispositivo.")).toBeTruthy();
    expect(loc.assign).not.toHaveBeenCalled();
    expect(sync.vincular).toHaveBeenCalledWith("org-1", "subir");
  });

  it("con rol de lectura y nube vacía baja en vez de intentar subir", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed({ rol: "lectura" });
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    await waitFor(() => expect(sync.vincular).toHaveBeenCalledWith("org-1", "bajar"));
    await waitFor(() => expect(loc.assign).toHaveBeenCalledWith("herramienta.html"));
  });

  it("con rol de lectura y datos locales solo ofrece usar los de la nube", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed({ rol: "lectura" });
    sync.resumenLocal.mockReturnValue({ total: 4 });
    sync.resumenRemoto.mockResolvedValue({ total: 2 });
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    expect(await screen.findByText(/Con rol de lectura/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Subir los de este dispositivo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Combinar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Usar los de la nube" })).toBeTruthy();
  });

  it("no sube en silencio datos de otra organización", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    modOrgActiva.fijarOrganizacionActiva({ orgId: "otra-org", usuarioId: USER.id, nombre: "Otra", rol: "admin" });
    sync.resumenLocal.mockReturnValue({ total: 4 });
    sync.resumenRemoto.mockResolvedValue({ total: 0 });
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    expect(await screen.findByText(/otra organización/i)).toBeTruthy();
    expect(sync.vincular).not.toHaveBeenCalled();
  });

  it("no sube en silencio datos de otra cuenta", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    modOrgActiva.fijarOrganizacionActiva({ orgId: "org-1", usuarioId: "otro-usuario", nombre: "Merendero La Esperanza", rol: "admin" });
    sync.resumenLocal.mockReturnValue({ total: 4 });
    sync.resumenRemoto.mockResolvedValue({ total: 0 });
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    expect(await screen.findByText(/otra cuenta/i)).toBeTruthy();
    expect(sync.vincular).not.toHaveBeenCalled();
  });

  it("recuerda de quién son los datos aunque se cierre sesión sin borrarlos", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    const user = userEvent.setup();
    await abrirCuenta();
    // Primer uso: vincula y deja anotado a quién pertenecen los datos del dispositivo.
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    await waitFor(() => expect(sync.vincular).toHaveBeenCalledWith("org-1", "subir"));
    sync.dueno = { orgId: "org-1", usuarioId: USER.id }; // lo anota el motor real al vincular
    cleanup();
    // Se cierra sesión sin borrar los datos y entra otra cuenta.
    modOrgActiva.fijarOrganizacionActiva(null);
    loc.assign.mockClear();
    fake.setSesion({ id: "u2", email: "beto@comedor.org" });
    fake.db = {
      organizaciones: [{ id: "org-2", nombre: "Comedor del Norte" }],
      miembros: [{ org_id: "org-2", usuario_id: "u2", rol: "admin" }],
      perfiles: [{ id: "u2", apodo: "Beto" }],
      invitaciones: [],
    };
    sync.resumenLocal.mockReturnValue({ total: 4 });
    sync.resumenRemoto.mockResolvedValue({ total: 0 });
    sync.vincular.mockClear();
    render(<Cuenta />);
    await screen.findByRole("heading", { name: "Mi cuenta" });
    await screen.findAllByRole("button", { name: "Usar en este dispositivo" });
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    expect(await screen.findByText(/otra cuenta/i)).toBeTruthy();
    expect(sync.vincular).not.toHaveBeenCalled();
  });

  it("si la red falla, avisa y no vincula nada", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    sync.resumenRemoto.mockRejectedValue(new Error("Failed to fetch"));
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Usar en este dispositivo" }));
    expect(await screen.findByText(/No hay conexión/)).toBeTruthy();
    expect(sync.vincular).not.toHaveBeenCalled();
    expect(loc.assign).not.toHaveBeenCalled();
  });
});

describe("Cuenta: equipo y roles", () => {
  it("muestra el equipo con apodos y distingue a la persona", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.db.perfiles.push({ id: "u2", apodo: "" });
    fake.db.miembros.push({ org_id: "org-1", usuario_id: "u2", rol: "editor" });
    await abrirCuenta();
    expect(await screen.findByText(/Ana \(vos\)/)).toBeTruthy();
    expect(screen.getByText("Sin apodo")).toBeTruthy();
  });

  it("no muestra el equipo a quien solo tiene lectura", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed({ rol: "lectura" });
    await abrirCuenta();
    expect(screen.queryByRole("heading", { name: "Equipo" })).toBeNull();
  });

  it("cambia el rol de otra persona", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.db.perfiles.push({ id: "u2", apodo: "Beto" });
    fake.db.miembros.push({ org_id: "org-1", usuario_id: "u2", rol: "editor" });
    await abrirCuenta();
    const fila = (await screen.findByText("Beto")).closest("li")!;
    const user = userEvent.setup();
    await user.selectOptions(within(fila).getByRole("combobox"), "lectura");
    expect(await screen.findByText("Rol actualizado.")).toBeTruthy();
    expect(fake.db.miembros.find((m: any) => m.usuario_id === "u2").rol).toBe("lectura");
  });

  it("al bajarse el propio rol actualiza también el rol del dispositivo", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    modOrgActiva.fijarOrganizacionActiva({ orgId: "org-1", usuarioId: USER.id, nombre: "Merendero La Esperanza", rol: "admin" });
    await abrirCuenta();
    const fila = (await screen.findByText(/Ana \(vos\)/)).closest("li")!;
    const user = userEvent.setup();
    await user.selectOptions(within(fila).getByRole("combobox"), "lectura");
    await screen.findByText("Rol actualizado.");
    expect(modOrgActiva.organizacionActiva().rol).toBe("lectura");
  });

  it("si el servidor no deja sacar al último admin, avisa y no cambia el rol guardado", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    modOrgActiva.fijarOrganizacionActiva({ orgId: "org-1", usuarioId: USER.id, nombre: "Merendero La Esperanza", rol: "admin" });
    fake.errores.update.miembros = { message: "Tenés que dejar al menos un administrador." };
    await abrirCuenta();
    const fila = (await screen.findByText(/Ana \(vos\)/)).closest("li")!;
    const user = userEvent.setup();
    await user.selectOptions(within(fila).getByRole("combobox"), "editor");
    expect(await screen.findByText("Tenés que dejar al menos un administrador.")).toBeTruthy();
    expect(modOrgActiva.organizacionActiva().rol).toBe("admin");
  });

  it("saca a otra persona del equipo", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.db.perfiles.push({ id: "u2", apodo: "Beto" });
    fake.db.miembros.push({ org_id: "org-1", usuario_id: "u2", rol: "editor" });
    await abrirCuenta();
    const fila = (await screen.findByText("Beto")).closest("li")!;
    const user = userEvent.setup();
    await user.click(within(fila).getByRole("button", { name: "Sacar" }));
    expect(await screen.findByText("Integrante quitado.")).toBeTruthy();
    expect(fake.db.miembros.some((m: any) => m.usuario_id === "u2")).toBe(false);
  });

  it("genera, copia y borra invitaciones", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    const user = userEvent.setup();
    const copiar = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copiar } });
    await abrirCuenta();
    await user.selectOptions(screen.getByLabelText("Rol de la invitación"), "editor");
    await user.click(screen.getByRole("button", { name: "Generar código" }));
    expect(await screen.findByText("Invitación creada.")).toBeTruthy();
    const codigo = fake.db.invitaciones[0].codigo;
    expect(await screen.findByText(codigo)).toBeTruthy();
    const item = screen.getByText(codigo).closest("li")!;
    const wa = within(item).getByRole("link", { name: "Compartir por WhatsApp" });
    expect(wa.getAttribute("href")).toContain(encodeURIComponent(codigo));
    await user.click(within(item).getByRole("button", { name: "Copiar código" }));
    expect(await screen.findByText("Código copiado.")).toBeTruthy();
    expect(copiar).toHaveBeenCalledWith(codigo);
    await user.click(within(item).getByRole("button", { name: "Borrar" }));
    expect(await screen.findByText("Invitación borrada.")).toBeTruthy();
    expect(fake.db.invitaciones).toHaveLength(0);
  });

  it("si falla crear la invitación no muestra éxito", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.rpcResultados.crear_invitacion = { data: null, error: { message: "Solo un admin puede invitar." } };
    const user = userEvent.setup();
    await abrirCuenta();
    await user.click(screen.getByRole("button", { name: "Generar código" }));
    expect(await screen.findByText("Solo un admin puede invitar.")).toBeTruthy();
    expect(screen.queryByText("Invitación creada.")).toBeNull();
  });
});

describe("Cuenta: perfil, sesión y bajas", () => {
  it("guarda el apodo", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    const user = userEvent.setup();
    await abrirCuenta();
    const input = screen.getByLabelText("Apodo (opcional)");
    await user.clear(input);
    await user.type(input, "Ana del comedor");
    await user.click(screen.getByRole("button", { name: "Guardar apodo" }));
    expect(await screen.findByText("Apodo guardado.")).toBeTruthy();
    expect(fake.db.perfiles[0].apodo).toBe("Ana del comedor");
  });

  it("avisa si no se pudo guardar el apodo", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.errores.update.perfiles = { message: "El apodo es demasiado largo." };
    const user = userEvent.setup();
    await abrirCuenta();
    await user.type(screen.getByLabelText("Apodo (opcional)"), "x");
    await user.click(screen.getByRole("button", { name: "Guardar apodo" }));
    expect(await screen.findByText("El apodo es demasiado largo.")).toBeTruthy();
    expect(screen.queryByText("Apodo guardado.")).toBeNull();
  });

  it("cierra sesión borrando los datos del dispositivo", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    await abrirCuenta();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Borrar también los datos de este dispositivo"));
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => expect(sync.desvincular).toHaveBeenCalledWith({ borrarLocal: true }));
    expect(loc.assign).toHaveBeenCalledWith("entrar.html");
  });

  it("cierra sesión sin borrar los datos del dispositivo", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    await abrirCuenta();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => expect(sync.desvincular).toHaveBeenCalledWith({ borrarLocal: false }));
    expect(loc.assign).toHaveBeenCalledWith("entrar.html");
  });

  it("si falla cerrar sesión avisa y no navega", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    fake.authResultados.signOut = { error: { message: "Failed to fetch" } };
    await abrirCuenta();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(await screen.findByText(/No hay conexión/)).toBeTruthy();
    expect(loc.assign).not.toHaveBeenCalled();
    expect(sync.desvincular).not.toHaveBeenCalled();
  });

  it("sale de una organización", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    modOrgActiva.fijarOrganizacionActiva({ orgId: "org-1", usuarioId: USER.id, nombre: "Merendero La Esperanza", rol: "admin" });
    fake.db.organizaciones.push({ id: "org-2", nombre: "Comedor del Norte" });
    fake.db.miembros.push({ org_id: "org-2", usuario_id: USER.id, rol: "editor" });
    await abrirCuenta();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Salir de esta organización" }));
    expect(await screen.findByText("Saliste de la organización.")).toBeTruthy();
    expect(fake.db.miembros.some((m: any) => m.org_id === "org-1")).toBe(false);
    expect(sync.desvincular).toHaveBeenCalledWith({ borrarLocal: false });
  });

  it("borra la organización solo con el nombre escrito", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    await abrirCuenta();
    const user = userEvent.setup();
    const boton = screen.getByRole("button", { name: "Borrar organización" });
    expect(boton.disabled).toBe(true);
    await user.type(screen.getByLabelText("Nombre de la organización"), "Merendero La Esperanza");
    expect(boton.disabled).toBe(false);
    await user.click(boton);
    expect(await screen.findByText("Organización borrada.")).toBeTruthy();
    expect(fake.db.organizaciones).toHaveLength(0);
  });

  it("si falla borrar la organización avisa y no la quita", async () => {
    stubLocation("http://localhost/cuenta.html");
    seed();
    fake.rpcResultados.borrar_organizacion = { data: null, error: { message: "Solo un admin puede borrarla." } };
    await abrirCuenta();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Nombre de la organización"), "Merendero La Esperanza");
    await user.click(screen.getByRole("button", { name: "Borrar organización" }));
    expect(await screen.findByText("Solo un admin puede borrarla.")).toBeTruthy();
    expect(fake.db.organizaciones).toHaveLength(1);
    expect(screen.queryByText("Organización borrada.")).toBeNull();
  });

  it("si falla borrar la cuenta avisa y no cierra sesión", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    fake.rpcResultados.borrar_mi_cuenta = { data: null, error: { message: "Sos el único admin de un equipo." } };
    const signOut = vi.spyOn(fake.auth, "signOut");
    await abrirCuenta();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Borrar mi cuenta" }));
    expect(await screen.findByText("Sos el único admin de un equipo.")).toBeTruthy();
    expect(signOut).not.toHaveBeenCalled();
    expect(loc.assign).not.toHaveBeenCalled();
  });

  it("borra la cuenta y cierra sesión si sale bien", async () => {
    const loc = stubLocation("http://localhost/cuenta.html");
    seed();
    await abrirCuenta();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Borrar mi cuenta" }));
    await waitFor(() => expect(sync.desvincular).toHaveBeenCalled());
    expect(loc.assign).toHaveBeenCalledWith("entrar.html");
  });
});
