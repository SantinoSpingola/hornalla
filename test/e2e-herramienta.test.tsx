// @vitest-environment jsdom
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const require = createRequire(import.meta.url);

function cargarLibs() {
  require("../web/config.js");
  require("../web/canasta-data.js");
  require("../web/precios-data.js");
  require("../web/organizaciones-data.js");
  window.Formato = require("../web/formato.js");
  window.REFERENCIA_INDEC = require("../web/referencia.js");
  window.Canasta = require("../web/canasta-lib.js");
  window.Store = require("../web/store.js");
  window.Sync = require("../web/sync-lib.js");
  window.Org = require("../web/org-lib.js");
  window.Donante = require("../web/donante-lib.js");
  window.Mapa = require("../web/mapa-lib.js");
  require("../web/tarjetas.js");
}
cargarLibs();

const estadoSync = vi.hoisted(() => ({ value: "local" }));
vi.mock("../web/src/lib/sincronizar.js", () => ({
  useSync: () => ({ estado: estadoSync.value, pendientes: 0, ultima: null, error: null }),
  iniciarSync: () => {},
  cambioLocal: () => {},
  sincronizarAhora: async () => {},
  desvincular: () => {},
  vincular: async () => ({ ok: true }),
}));

const { default: Herramienta } = await import("../web/src/pages/Herramienta.jsx");
const { store } = await import("../web/src/hooks/useEstado.js");
const { fijarOrganizacionActiva } = await import("../web/src/lib/organizacionActiva.js");

const Org = () => (window as any).Org;
const hoy = () => Org().hoyISO();

async function irA(u: ReturnType<typeof userEvent.setup>, nombre: string) {
  await u.click(screen.getByRole("tab", { name: new RegExp(nombre, "i") }));
}

async function movimiento(
  u: ReturnType<typeof userEvent.setup>,
  { tipo = "donacion", nombre, cant, unidad = "kg", valor }: { tipo?: string; nombre: string; cant: string; unidad?: string; valor?: string },
) {
  if (tipo !== "donacion") await u.selectOptions(document.getElementById("desTipo") as HTMLSelectElement, tipo);
  fireEvent.change(document.getElementById("desNombre") as HTMLInputElement, { target: { value: nombre } });
  fireEvent.change(document.getElementById("desCant") as HTMLInputElement, { target: { value: cant } });
  await u.selectOptions(document.getElementById("desUnidad") as HTMLSelectElement, unidad);
  if (valor !== undefined) fireEvent.change(document.getElementById("desValor") as HTMLInputElement, { target: { value: valor } });
  await u.click(screen.getByRole("button", { name: "Registrar" }));
}

beforeEach(() => {
  estadoSync.value = "local";
  window.history.replaceState(null, "", "/herramienta.html");
  window.localStorage.clear();
  fijarOrganizacionActiva(null);
  store.borrar();
  window.scrollTo = () => {};
  window.confirm = () => true;
});
afterEach(cleanup);

describe("Herramienta sin cuenta", () => {
  it("muestra los estados vacíos de las secciones principales", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);
    expect(screen.getByText(/Despensa vacía/i)).toBeTruthy();
    await irA(u, "Comidas");
    expect(screen.getByText(/Todavía no cargaste recetas/i)).toBeTruthy();
    await irA(u, "Presupuesto");
    expect(screen.getByText(/Todavía no cargaste personas/i)).toBeTruthy();
    await irA(u, "Raciones");
    expect(screen.getByText(/Sin raciones cargadas/i)).toBeTruthy();
  });

  it("despensa: suma donaciones parecidas y convierte unidades, sin mezclar masa con volumen", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);

    await movimiento(u, { nombre: "Arroz", cant: "2", unidad: "kg" });
    await movimiento(u, { nombre: "  arroz ", cant: "500", unidad: "g" });
    expect(screen.getByText("2,50 kg")).toBeTruthy();
    expect(screen.getByRole("table").querySelectorAll("tbody tr")).toHaveLength(1);

    await movimiento(u, { nombre: "Azúcar", cant: "1", unidad: "kg" });
    await movimiento(u, { nombre: "azucar", cant: "2", unidad: "kg" });
    expect(screen.getByText("3,00 kg")).toBeTruthy();

    await movimiento(u, { nombre: "Manteca", cant: "1,5", unidad: "kg" });
    expect(screen.getByText("1,50 kg")).toBeTruthy();

    await movimiento(u, { nombre: "Leche", cant: "2", unidad: "litros" });
    await movimiento(u, { tipo: "consumo", nombre: "leche", cant: "500", unidad: "cc" });
    expect(screen.getByText("1,50 litros")).toBeTruthy();
    await movimiento(u, { tipo: "consumo", nombre: "Leche", cant: "500", unidad: "g" });
    expect(screen.getByText("1,50 litros")).toBeTruthy();
  });

  it("despensa: guarda el vencimiento, conserva el más próximo y avisa lo vencido y lo que vence pronto", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);
    const dia = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return Org().hoyISO(d); };
    const vence = async (f: string) => fireEvent.change(document.getElementById("desVence") as HTMLInputElement, { target: { value: f } });

    await vence(dia(30));
    await movimiento(u, { nombre: "Leche", cant: "1", unidad: "litros" });
    await vence(dia(3));
    await movimiento(u, { nombre: "Leche", cant: "1", unidad: "litros" });
    expect(store.leer().inventario[0].vence).toBe(dia(3));
    expect(screen.getByText("Vence pronto")).toBeTruthy();
    expect((document.getElementById("desVence") as HTMLInputElement).value).toBe("");

    await vence(dia(-2));
    await movimiento(u, { nombre: "Yogur", cant: "2", unidad: "unidad" });
    expect(screen.getByText("Vencido")).toBeTruthy();

    // un consumo no pide vencimiento
    await u.selectOptions(document.getElementById("desTipo") as HTMLSelectElement, "consumo");
    expect(document.getElementById("desVence")).toBeNull();
  });

  it("comidas: la lista de compras descuenta el stock anotado en unidades", async () => {
    const u = userEvent.setup();
    store.guardar({
      org: { nombre: "Comedor" },
      recetas: [{ id: "r1", nombre: "Huevos revueltos", personas: 2, ingredientes: [{ nombre: "Huevos", cantidad: 2, unidad: "unidad" }] }],
      comidas: [{ id: "c1", fecha: hoy(), recetaId: "r1", personas: 4 }],
      inventario: [{ id: "i1", nombre: "huevos", cantidad: 6, unidad: "unidad", vence: "" }],
    });
    render(<Herramienta />);
    await irA(u, "Comidas");
    const fila = screen.getByText("Huevos").closest("tr")!;
    expect([...fila.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["Huevos", "4 unidad", "6 unidad", "—"]);
  });

  it("cocina para N personas, descuenta inventario y permite borrar la receta usada", async () => {
    const u = userEvent.setup();
    store.guardar({
      org: { nombre: "Comedor" },
      recetas: [{ id: "r1", nombre: "Guiso", personas: 10, ingredientes: [{ nombre: "Fideos", cantidad: 1, unidad: "kg" }] }],
      inventario: [{ id: "i1", nombre: "Fideos", cantidad: 5, unidad: "kg", vence: "" }],
    });
    render(<Herramienta />);
    await irA(u, "Comidas");

    await u.selectOptions(document.getElementById("cocReceta") as HTMLSelectElement, "r1");
    fireEvent.change(document.getElementById("cocPersonas") as HTMLInputElement, { target: { value: "20" } });
    await u.click(screen.getByRole("button", { name: /Cocinar y descontar/i }));

    await irA(u, "Despensa");
    expect(screen.getByText("3,00 kg")).toBeTruthy();

    await irA(u, "Comidas");
    await u.click(screen.getByRole("button", { name: /Quitar la receta Guiso/i }));
    expect(screen.queryByText("Guiso", { selector: "b" })).toBeNull();
    expect(screen.getByText(/20 personas/)).toBeTruthy();
  });

  it("al quitar una comida de una receta borrada no borra otros consumos", async () => {
    const u = userEvent.setup();
    const fecha = hoy();
    store.guardar({
      org: { nombre: "Comedor" },
      recetas: [{ id: "r1", nombre: "Guiso", personas: 10, ingredientes: [{ nombre: "Fideos", cantidad: 1, unidad: "kg" }] }],
      inventario: [{ id: "i1", nombre: "Fideos", cantidad: 3, unidad: "kg", vence: "" }],
      comidas: [{ id: "c1", fecha, recetaId: "r1", personas: 20 }],
      movimientos: [
        { id: "m1", fecha, tipo: "consumo", itemNombre: "Fideos", cantidad: 2, unidad: "kg", valor: null, detalle: "Guiso" },
        { id: "m2", fecha, tipo: "consumo", itemNombre: "Sal", cantidad: 1, unidad: "unidad", valor: null, detalle: "" },
      ],
    });
    render(<Herramienta />);
    await irA(u, "Comidas");
    await u.click(screen.getByRole("button", { name: /Quitar la receta Guiso/i }));
    await u.click(screen.getByRole("button", { name: /Quitar la comida del/i }));
    expect(store.leer().comidas).toEqual([]);
    expect(store.leer().movimientos.map((m: any) => m.id)).toEqual(["m1", "m2"]);
  });

  it("presupuesto: acepta montos grandes con puntos y cambia de mes", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);
    await irA(u, "Presupuesto");

    fireEvent.change(document.getElementById("ingFecha") as HTMLInputElement, { target: { value: "2026-11-15" } });
    fireEvent.change(document.getElementById("ingMonto") as HTMLInputElement, { target: { value: "1234567890" } });
    fireEvent.change(document.getElementById("ingOrigen") as HTMLInputElement, { target: { value: "Cena solidaria" } });
    await u.click(screen.getByRole("button", { name: /Agregar ingreso/i }));

    expect(screen.getAllByText("$ 1.234.567.890").length).toBeGreaterThan(0);
    expect((document.getElementById("mesActivo") as HTMLInputElement).value).toBe("2026-11");
    expect(store.leer().ingresos[0].monto).toBe(1234567890);
  });

  it("raciones: guarda y quita un día", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);
    await irA(u, "Raciones");
    fireEvent.change(document.getElementById("racFecha") as HTMLInputElement, { target: { value: "2026-11-15" } });
    fireEvent.change(document.getElementById("racCant") as HTMLInputElement, { target: { value: "60" } });
    await u.click(screen.getByRole("button", { name: /^Guardar$/ }));
    expect(store.leer().raciones["2026-11-15"]).toBe(60);
    expect(screen.getByText("Guardado.")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: /Quitar este día/i }));
    expect(store.leer().raciones["2026-11-15"]).toBeUndefined();
    expect(screen.getByText("Día quitado.")).toBeTruthy();
  });

  it("copia de seguridad: un archivo inválido no borra los datos", async () => {
    const u = userEvent.setup();
    store.guardar({ org: { nombre: "Olla" }, raciones: { "2026-11-03": 55 } });
    render(<Herramienta />);
    await irA(u, "Compartir");

    const archivo = new File([JSON.stringify({ app: "hornalla", datos: "no-es-un-estado" })], "copia.json", { type: "application/json" });
    fireEvent.change(document.getElementById("fileImportar") as HTMLInputElement, { target: { files: [archivo] } });

    await waitFor(() => expect(screen.getByText(/no es una copia de seguridad/i)).toBeTruthy());
    expect(store.leer().org.nombre).toBe("Olla");
    expect(store.leer().raciones).toEqual({ "2026-11-03": 55 });
  });

  it("compartir: el enlace del hash abre la página de donantes con los mismos números", async () => {
    const u = userEvent.setup();
    store.guardar({
      org: { nombre: "Merendero La Esperanza", alias: "esperanza.merendero", titular: "Asociación Civil" },
      grupo: { sel: { a30m: 4 }, dias: 20, porcion: 50 },
      ingresos: [{ fecha: hoy(), monto: 50000, origen: "Vecinos" }],
    });
    render(<Herramienta />);
    await irA(u, "Compartir");
    const url = (screen.getByLabelText("Enlace de la página para donantes") as HTMLInputElement).value;
    const hash = new URL(url).hash;
    const DN = (window as any).Donante;
    const ctx = DN.parsear(hash);
    expect(ctx.org).toBe("Merendero La Esperanza");
    expect(ctx.alias).toBe("esperanza.merendero");
    expect(ctx.recibido).toBe(50000);

    const CBA = (window as any).CANASTA_DATA.cba[(window as any).CANASTA_DATA.periodos.length - 1];
    const costo = DN.costoGrupo(ctx, CBA).costo;
    const F = (window as any).Formato;

    cleanup();
    window.history.replaceState(null, "", "/donar.html" + hash);
    const { default: Donar } = await import("../web/src/pages/Donar.jsx");
    render(<Donar />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Merendero La Esperanza");
    expect(document.getElementById("dProgBig")?.textContent).toBe(F.pesos(50000) + " de " + F.pesos(costo));
  });
});

describe("Herramienta con rol de lectura", () => {
  beforeEach(() => {
    estadoSync.value = "al_dia";
    fijarOrganizacionActiva({ orgId: "o1", rol: "lectura", nombre: "Comedor" });
  });

  it("no muestra un aviso de éxito falso al agregar un ingreso", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);
    await irA(u, "Presupuesto");
    fireEvent.change(document.getElementById("ingMonto") as HTMLInputElement, { target: { value: "50000" } });
    fireEvent.change(document.getElementById("ingOrigen") as HTMLInputElement, { target: { value: "Vecinos" } });
    await u.click(screen.getByRole("button", { name: /Agregar ingreso/i }));

    expect(screen.queryByText("Ingreso agregado.")).toBeNull();
    expect(screen.getByText("Tenés permiso de solo lectura: no se guardó el cambio.")).toBeTruthy();
    expect(store.leer().ingresos).toEqual([]);
  });

  it("no muestra un aviso de éxito falso al anotar una donación", async () => {
    const u = userEvent.setup();
    render(<Herramienta />);
    await movimiento(u, { nombre: "Arroz", cant: "2", unidad: "kg" });
    expect(screen.queryByText("Donación registrada.")).toBeNull();
    expect(screen.getByText("Tenés permiso de solo lectura: no se guardó el cambio.")).toBeTruthy();
    expect(store.leer().inventario).toEqual([]);
  });
});
