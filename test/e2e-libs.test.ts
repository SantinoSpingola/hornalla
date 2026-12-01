import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const Store = require("../web/store.js") as any;
const Org = require("../web/org-lib.js") as any;

function fakeStorage(inicial: Record<string, string> = {}) {
  const m = { ...inicial };
  return {
    m,
    getItem: (k: string) => (k in m ? m[k] : null),
    setItem: (k: string, v: string) => { m[k] = v; },
    removeItem: (k: string) => { delete m[k]; },
  };
}

describe("Despensa: emparejado de alimentos y unidades", () => {
  it("junta mayúsculas, espacios y acentos del mismo alimento", () => {
    let inv: any[] = [];
    inv = Org.ingresoInventario(inv, { id: "1", nombre: "Azúcar", cantidad: 1, unidad: "kg" });
    inv = Org.ingresoInventario(inv, { id: "2", nombre: "  azucar  ", cantidad: 2, unidad: "kg" });
    expect(inv).toHaveLength(1);
    expect(inv[0].cantidad).toBe(3);
  });

  it("convierte g↔kg y cc↔litros al sumar y descontar", () => {
    let inv: any[] = [{ id: "1", nombre: "Arroz", cantidad: 2, unidad: "kg", vence: "" }];
    inv = Org.ingresoInventario(inv, { nombre: "arroz", cantidad: 500, unidad: "g" });
    expect(inv[0].cantidad).toBe(2.5);
    inv = Org.consumirInventario(inv, { nombre: "ARROZ", cantidad: 1500, unidad: "g" });
    expect(inv[0].cantidad).toBe(1);

    let leche: any[] = [{ id: "2", nombre: "Leche", cantidad: 2, unidad: "litros", vence: "" }];
    leche = Org.consumirInventario(leche, { nombre: "leche", cantidad: 500, unidad: "cc" });
    expect(leche[0].cantidad).toBe(1.5);
  });

  it("no mezcla masa con volumen (500 g de leche no descuentan litros)", () => {
    const leche: any[] = [{ id: "2", nombre: "Leche", cantidad: 2, unidad: "litros", vence: "" }];
    const despues = Org.consumirInventario(leche, { nombre: "Leche", cantidad: 500, unidad: "g" });
    expect(Org.mismaMedida("g", "cc")).toBe(false);
    expect(Org.mismaMedida("g", "litros")).toBe(false);
    expect(despues[0].cantidad).toBe(2);
  });

  it("la lista de compras descuenta el stock en unidades y docenas", () => {
    const unidades = Org.comprasPendientes(
      [{ nombre: "Huevos", unidad: "unidad", cantidad: 30 }],
      [{ id: "1", nombre: "huevos", cantidad: 12, unidad: "unidad", vence: "" }],
    );
    expect(unidades[0]).toMatchObject({ necesario: 30, hay: 12, falta: 18 });

    const docenas = Org.comprasPendientes(
      [{ nombre: "Huevos", unidad: "docena", cantidad: 3 }],
      [{ id: "1", nombre: "huevos", cantidad: 1, unidad: "docena", vence: "" }],
    );
    expect(docenas[0]).toMatchObject({ necesario: 3, hay: 1, falta: 2 });
  });
});

describe("Presupuesto: CSV con comas, comillas y fórmulas", () => {
  it("escapa el separador y las comillas (sin romper lo que ya funciona)", () => {
    const e = Store.sanear({
      ingresos: [{ fecha: "2026-11-02", monto: 1000, origen: 'Vecinos; "los de la esquina"' }],
    });
    const linea = Org.aCSV(e, "2026-11").split("\n")[1];
    expect(linea).toBe('ingreso;2026-11-02;1000;"Vecinos; ""los de la esquina""";');
  });

  it("neutraliza fórmulas al abrir el CSV en una planilla", () => {
    const e = Store.sanear({
      gastos: [
        { fecha: "2026-11-03", monto: 1, rubro: "otros", detalle: "=HYPERLINK(\"http://x\")" },
        { fecha: "2026-11-04", monto: 1, rubro: "otros", detalle: "+1+1" },
        { fecha: "2026-11-05", monto: 1, rubro: "otros", detalle: "@SUM(A1)" },
      ],
    });
    const lineas = Org.aCSV(e, "2026-11").split("\n");
    expect(lineas[1]).toContain("'=HYPERLINK");
    expect(lineas[2]).toContain(";'+1+1");
    expect(lineas[3]).toContain(";'@SUM(A1)");
  });
});

describe("Copia de seguridad: archivos inválidos", () => {
  it("rechaza una copia con datos que no son un objeto y no borra lo que había", () => {
    const s = Store.crear(fakeStorage());
    s.actualizar((e: any) => { e.raciones["2026-11-03"] = 55; e.org.nombre = "Olla"; });
    const r = s.importarJSON(JSON.stringify({ app: "hornalla", datos: "no-es-un-estado" }));
    expect(r.ok).toBe(false);
    expect(s.leer().org.nombre).toBe("Olla");
    expect(s.leer().raciones).toEqual({ "2026-11-03": 55 });
  });

  it("rechaza un arreglo como estado", () => {
    const s = Store.crear(fakeStorage());
    s.actualizar((e: any) => { e.org.nombre = "Olla"; });
    expect(s.importarJSON(JSON.stringify({ app: "hornalla", datos: [1, 2] })).ok).toBe(false);
    expect(s.leer().org.nombre).toBe("Olla");
  });
});

describe("Fechas en el límite de mes", () => {
  it("hoyISO usa la fecha local (no UTC) y el mes se corta bien", () => {
    expect(Org.hoyISO(new Date(2026, 11, 1, 0, 30))).toBe("2026-12-01");
    expect(Org.hoyISO(new Date(2026, 10, 30, 23, 30))).toBe("2026-11-30");
    expect(Org.mesDe("2026-12-01")).toBe("2026-12");
    expect(Store.fechaOk("2026-12-01")).toBe(true);
    expect(Store.fechaOk("2026-11-31")).toBe(false);
  });
});
