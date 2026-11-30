import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const Store = require("../web/store.js") as any;
const Sync = require("../web/sync-lib.js") as any;

const ORG = "11111111-1111-1111-1111-111111111111";

/** Estado completo de prueba: todos los tipos de registro, con y sin opcionales. */
function estadoPrueba() {
  return Store.sanear({
    org: { nombre: "Merendero La Esperanza", alias: "esperanza.meri", titular: "Asociación Civil La Esperanza", mensaje: "Meriendas para 60 chicos" },
    grupo: { sel: { p5m: 10, a30v: 4 }, dias: 20, porcion: 50 },
    opciones: { recibido: false, servidas: true },
    ingresos: [{ id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos" }],
    gastos: [{ id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "verdulería" }],
    raciones: { "2026-11-02": 40, "2026-11-03": 60 },
    inventario: [
      { id: "a1", nombre: "Arroz", cantidad: 3, unidad: "kg", vence: "2027-01-01" },
      { id: "a2", nombre: "Fideos", cantidad: 2.5, unidad: "kg", vence: "" },
    ],
    movimientos: [
      { id: "m1", fecha: "2026-11-04", tipo: "donacion", itemNombre: "Verduras", cantidad: 20, unidad: "kg", valor: 30000, detalle: "verdulería" },
      { id: "m2", fecha: "2026-11-05", tipo: "compra", itemNombre: "Fideos", cantidad: 10, unidad: "kg", valor: null, detalle: "" },
    ],
    recetas: [{ id: "r1", nombre: "Guiso", personas: 4, ingredientes: [{ nombre: "Fideos", cantidad: 0.5, unidad: "kg" }, { nombre: "Cebolla", cantidad: 300, unidad: "g" }] }],
    comidas: [{ id: "c1", fecha: "2026-11-03", recetaId: "r1", personas: 8 }],
  });
}

describe("Sync: aFilas (estado → base)", () => {
  const e = estadoPrueba();
  const f = Sync.aFilas(e, ORG);
  it("mapea a snake_case con org_id y borrado false, sin actualizado_*", () => {
    expect(f.ingresos).toEqual([{ org_id: ORG, id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos", borrado: false }]);
    expect(f.gastos[0]).toMatchObject({ org_id: ORG, rubro: "alimentos", detalle: "verdulería", borrado: false });
    expect(f.movimientos[0]).toMatchObject({ item_nombre: "Verduras", valor: 30000 });
    expect(f.movimientos[1].valor).toBeNull();
    expect(f.comidas[0]).toMatchObject({ receta_id: "r1", personas: 8 });
    for (const t of Sync.TABLAS) for (const fila of f[t]) {
      expect(fila).not.toHaveProperty("actualizado_en");
      expect(fila).not.toHaveProperty("actualizado_por");
    }
  });
  it("la organización lleva org + grupo + opciones, sin borrado", () => {
    expect(f.organizacion).toEqual({
      id: ORG, nombre: "Merendero La Esperanza", alias: "esperanza.meri", titular: "Asociación Civil La Esperanza", mensaje: "Meriendas para 60 chicos",
      grupo: { sel: { p5m: 10, a30v: 4 }, dias: 20, porcion: 50 }, opciones: { recibido: false, servidas: true },
    });
  });
  it("vence vacío → null; raciones {fecha: n} → filas (fecha, cantidad)", () => {
    expect(f.inventario.find((x: any) => x.id === "a1").vence).toBe("2027-01-01");
    expect(f.inventario.find((x: any) => x.id === "a2").vence).toBeNull();
    expect(f.raciones).toEqual([
      { org_id: ORG, fecha: "2026-11-02", cantidad: 40, borrado: false },
      { org_id: ORG, fecha: "2026-11-03", cantidad: 60, borrado: false },
    ]);
  });
  it("el stock v1 no se sube: sanear ya lo migró a inventario", () => {
    const v1 = Sync.aFilas({ stock: { papa: 5000 } }, ORG);
    expect(v1).not.toHaveProperty("stock");
    expect(v1.inventario).toHaveLength(1);
    expect(v1.inventario[0].nombre).toBe("Papa");
  });
});

describe("Sync: ida y vuelta estado → filas → estado", () => {
  it("sin pérdidas con todos los tipos de registro", () => {
    const e = estadoPrueba();
    expect(Sync.estadoDesdeFilas(Sync.aFilas(e, ORG))).toEqual(e);
  });
  it("aguanta el viaje por JSON y los numeric como texto (así los devuelve Postgres)", () => {
    const e = estadoPrueba();
    const f = JSON.parse(JSON.stringify(Sync.aFilas(e, ORG)));
    f.ingresos[0].monto = "50000.00";
    f.inventario[0].cantidad = "3.000";
    f.movimientos[0].valor = "30000.00";
    f.recetas[0].personas = "4";
    expect(Sync.estadoDesdeFilas(f)).toEqual(e);
  });
  it("un estado vacío va y vuelve vacío", () => {
    const vacio = Store.defaults();
    expect(Sync.estadoDesdeFilas(Sync.aFilas(vacio, ORG))).toEqual(vacio);
  });
  it("estadoDesdeFilas ignora las tumbas", () => {
    const f = Sync.aFilas(estadoPrueba(), ORG);
    f.ingresos.push({ org_id: ORG, id: "i9", fecha: "2026-11-01", monto: 100, origen: "borrado", borrado: true });
    f.raciones.push({ org_id: ORG, fecha: "2026-11-09", cantidad: 10, borrado: true });
    const e = Sync.estadoDesdeFilas(f);
    expect(e.ingresos.map((x: any) => x.id)).toEqual(["i1"]);
    expect(e.raciones["2026-11-09"]).toBeUndefined();
  });
});

describe("Sync: diferencias", () => {
  it("sin cambios no hay nada pendiente", () => {
    const e = estadoPrueba();
    const d = Sync.diferencias(e, JSON.parse(JSON.stringify(e)), ORG);
    expect(d.org).toBe(false);
    for (const t of Sync.TABLAS) expect(d[t]).toEqual({});
  });
  it("detecta altas y cambios como null", () => {
    const antes = estadoPrueba();
    const despues = estadoPrueba();
    despues.ingresos.push({ id: "i2", fecha: "2026-11-10", monto: 1000, origen: "Feria" });
    despues.gastos[0].monto = 45000;
    const d = Sync.diferencias(antes, despues, ORG);
    expect(d.ingresos).toEqual({ i2: null });
    expect(d.gastos).toEqual({ g1: null });
    expect(d.org).toBe(false);
  });
  it("detecta bajas como tumba completa (NOT NULL) con borrado true", () => {
    const antes = estadoPrueba();
    const despues = estadoPrueba();
    despues.gastos = [];
    despues.movimientos = despues.movimientos.filter((m: any) => m.id !== "m1");
    const d = Sync.diferencias(antes, despues, ORG);
    expect(d.gastos.g1).toEqual({ org_id: ORG, id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "verdulería", borrado: true });
    expect(d.movimientos.m1).toMatchObject({ id: "m1", fecha: "2026-11-04", tipo: "donacion", item_nombre: "Verduras", cantidad: 20, unidad: "kg", valor: 30000, borrado: true });
    expect(d.ingresos).toEqual({});
  });
  it("raciones se comparan por fecha: cambio, alta y baja", () => {
    const antes = estadoPrueba();
    const despues = estadoPrueba();
    despues.raciones["2026-11-02"] = 55;
    delete despues.raciones["2026-11-03"];
    despues.raciones["2026-11-04"] = 70;
    const d = Sync.diferencias(antes, despues, ORG);
    expect(d.raciones).toEqual({
      "2026-11-02": null,
      "2026-11-04": null,
      "2026-11-03": { org_id: ORG, fecha: "2026-11-03", cantidad: 60, borrado: true },
    });
  });
  it("cambios de org, grupo u opciones marcan org", () => {
    const antes = estadoPrueba();
    const cambioNombre = estadoPrueba(); cambioNombre.org.nombre = "Olla Popular";
    const cambioGrupo = estadoPrueba(); cambioGrupo.grupo.dias = 25;
    const cambioOpciones = estadoPrueba(); cambioOpciones.opciones.servidas = false;
    expect(Sync.diferencias(antes, cambioNombre, ORG).org).toBe(true);
    expect(Sync.diferencias(antes, cambioGrupo, ORG).org).toBe(true);
    expect(Sync.diferencias(antes, cambioOpciones, ORG).org).toBe(true);
  });
});

describe("Sync: sumarPendientes y filasPendientes", () => {
  it("sumarPendientes une por clave y lo último gana", () => {
    const tumba = { org_id: ORG, id: "i1", fecha: "2026-11-02", monto: 50000, origen: "Vecinos", borrado: true };
    const a = { org: true, ingresos: { i1: null }, gastos: { g1: null } };
    const b = { org: false, ingresos: { i1: tumba, i2: null }, raciones: { "2026-11-02": null } };
    const r = Sync.sumarPendientes(a, b);
    expect(r.org).toBe(true); // con que uno pida subir la org, alcanza
    expect(r.ingresos).toEqual({ i1: tumba, i2: null });
    expect(r.gastos).toEqual({ g1: null });
    expect(r.raciones).toEqual({ "2026-11-02": null });
    expect(Sync.sumarPendientes(null, null)).toEqual({ org: false, ingresos: {}, gastos: {}, raciones: {}, inventario: {}, movimientos: {}, recetas: {}, comidas: {} });
  });
  it("filasPendientes: las que existen van completas; las borradas, con su tumba", () => {
    const antes = estadoPrueba();
    const despues = estadoPrueba();
    despues.gastos = [];
    despues.ingresos[0].monto = 60000;
    despues.org.nombre = "Olla Popular";
    const pend = Sync.diferencias(antes, despues, ORG);
    const f = Sync.filasPendientes(despues, pend, ORG);
    expect(f.organizacion.nombre).toBe("Olla Popular");
    expect(f.ingresos).toEqual([{ org_id: ORG, id: "i1", fecha: "2026-11-02", monto: 60000, origen: "Vecinos", borrado: false }]);
    expect(f.gastos).toEqual([{ org_id: ORG, id: "g1", fecha: "2026-11-05", monto: 40000, rubro: "alimentos", detalle: "verdulería", borrado: true }]);
    expect(f.raciones).toEqual([]);
  });
  it("sin pendientes no se sube nada", () => {
    const f = Sync.filasPendientes(estadoPrueba(), {}, ORG);
    expect(f.organizacion).toBeNull();
    for (const t of Sync.TABLAS) expect(f[t]).toEqual([]);
  });
});

describe("Sync: aplicarFilas (bajada)", () => {
  it("inserta, reemplaza y borra con borrado true", () => {
    let e = estadoPrueba();
    e = Sync.aplicarFilas(e, "ingresos", [
      { org_id: ORG, id: "i1", fecha: "2026-11-02", monto: 70000, origen: "Vecinos", borrado: false },
      { org_id: ORG, id: "i2", fecha: "2026-11-12", monto: 500, origen: "Feria", borrado: false },
    ], {});
    expect(e.ingresos).toHaveLength(2);
    expect(e.ingresos[0].monto).toBe(70000);
    e = Sync.aplicarFilas(e, "ingresos", [{ org_id: ORG, id: "i1", fecha: "2026-11-02", monto: 70000, origen: "Vecinos", borrado: true }], {});
    expect(e.ingresos.map((x: any) => x.id)).toEqual(["i2"]);
  });
  it("ignora las filas con cambio local pendiente (null o tumba)", () => {
    const e = estadoPrueba();
    const remoto = { org_id: ORG, id: "i1", fecha: "2026-11-02", monto: 999, origen: "Otro", borrado: false };
    const conCambio = Sync.aplicarFilas(e, "ingresos", [remoto], { ingresos: { i1: null } });
    expect(conCambio.ingresos[0].monto).toBe(50000); // lo local gana hasta que se sube
    const conTumba = Sync.aplicarFilas(e, "ingresos", [remoto], { ingresos: { i1: { borrado: true } } });
    expect(conTumba.ingresos[0].monto).toBe(50000);
    const borradoLocal = Sync.aplicarFilas(e, "ingresos", [{ ...remoto, borrado: true }], { ingresos: { i1: null } });
    expect(borradoLocal.ingresos).toHaveLength(1); // ni siquiera la tumba remota pisa lo pendiente
  });
  it("raciones: aplica y borra por fecha, respetando pendientes", () => {
    let e = estadoPrueba();
    e = Sync.aplicarFilas(e, "raciones", [
      { org_id: ORG, fecha: "2026-11-02", cantidad: 80, borrado: false },
      { org_id: ORG, fecha: "2026-11-03", cantidad: 60, borrado: true },
      { org_id: ORG, fecha: "2026-11-05", cantidad: 30, borrado: false },
    ], { raciones: { "2026-11-05": null } });
    expect(e.raciones).toEqual({ "2026-11-02": 80 });
  });
  it("organizaciones: aplica org, grupo y opciones; con pendiente local no toca nada", () => {
    const e = estadoPrueba();
    const fila = { id: ORG, nombre: "Olla del Barrio", alias: "", titular: "", mensaje: "", grupo: { sel: { e12m: 3 }, dias: 15, porcion: 80 }, opciones: { recibido: true, servidas: false } };
    const aplicado = Sync.aplicarFilas(e, "organizaciones", [fila], {});
    expect(aplicado.org.nombre).toBe("Olla del Barrio");
    expect(aplicado.grupo).toEqual({ sel: { e12m: 3 }, dias: 15, porcion: 80 });
    expect(aplicado.opciones).toEqual({ recibido: true, servidas: false });
    const pendiente = Sync.aplicarFilas(e, "organizaciones", [fila], { org: true });
    expect(pendiente.org.nombre).toBe("Merendero La Esperanza");
  });
  it("el resultado pasa por sanear: una fila inválida no entra", () => {
    const e = Sync.aplicarFilas(Store.defaults(), "ingresos", [
      { org_id: ORG, id: "malo", fecha: "2026-02-31", monto: 100, origen: "x", borrado: false },
      { org_id: ORG, id: "bueno", fecha: "2026-11-01", monto: 100, origen: "x", borrado: false },
    ], {});
    expect(e.ingresos.map((x: any) => x.id)).toEqual(["bueno"]);
  });
  it("movimientos remotos conservan valor null y nombre mapeado", () => {
    const e = Sync.aplicarFilas(Store.defaults(), "movimientos", [
      { org_id: ORG, id: "m9", fecha: "2026-11-01", tipo: "donacion", item_nombre: "Leche", cantidad: "5.000", unidad: "litros", valor: null, detalle: "", borrado: false },
    ], {});
    expect(e.movimientos[0]).toEqual({ id: "m9", fecha: "2026-11-01", tipo: "donacion", itemNombre: "Leche", cantidad: 5, unidad: "litros", valor: null, detalle: "" });
  });
});

describe("Sync: combinar", () => {
  it("une por id: lo de cada lado se conserva y en conflicto gana lo remoto", () => {
    const local = Store.sanear({ ingresos: [{ id: "a", fecha: "2026-11-01", monto: 100, origen: "local" }, { id: "b", fecha: "2026-11-02", monto: 200, origen: "solo local" }] });
    const remoto = Store.sanear({ ingresos: [{ id: "a", fecha: "2026-11-01", monto: 300, origen: "remoto" }, { id: "c", fecha: "2026-11-03", monto: 400, origen: "solo remoto" }] });
    const r = Sync.combinar(local, remoto);
    expect(r.ingresos).toHaveLength(3);
    expect(r.ingresos.find((x: any) => x.id === "a").monto).toBe(300);
    expect(r.ingresos.find((x: any) => x.id === "b").origen).toBe("solo local");
    expect(r.ingresos.find((x: any) => x.id === "c").origen).toBe("solo remoto");
  });
  it("en raciones gana el número mayor, venga de donde venga", () => {
    const local = Store.sanear({ raciones: { "2026-11-01": 50, "2026-11-02": 10, "2026-11-03": 20 } });
    const remoto = Store.sanear({ raciones: { "2026-11-01": 30, "2026-11-02": 90, "2026-11-04": 5 } });
    expect(Sync.combinar(local, remoto).raciones).toEqual({ "2026-11-01": 50, "2026-11-02": 90, "2026-11-03": 20, "2026-11-04": 5 });
  });
  it("org remota no vacía gana; la vacía no pisa lo local", () => {
    const local = estadoPrueba();
    const remoto = Store.sanear({ org: { nombre: "Olla Remota", alias: "", titular: "", mensaje: "" } });
    const r = Sync.combinar(local, remoto);
    expect(r.org.nombre).toBe("Olla Remota");
    expect(r.org.alias).toBe("esperanza.meri");
    expect(r.org.titular).toBe("Asociación Civil La Esperanza");
    const todoVacio = Sync.combinar(local, Store.defaults());
    expect(todoVacio.org).toEqual(local.org);
    expect(todoVacio.grupo).toEqual(local.grupo);
  });
  it("grupo remoto con perfiles gana; sin perfiles queda el local", () => {
    const local = estadoPrueba();
    const conGrupo = Store.sanear({ grupo: { sel: { e12m: 7 }, dias: 10, porcion: 60 } });
    expect(Sync.combinar(local, conGrupo).grupo).toEqual({ sel: { e12m: 7 }, dias: 10, porcion: 60 });
    expect(Sync.combinar(local, Store.defaults()).grupo).toEqual(local.grupo);
  });
});

describe("Sync: resumen", () => {
  it("cuenta registros por tipo y el total", () => {
    expect(Sync.resumen(estadoPrueba())).toEqual({ ingresos: 1, gastos: 1, raciones: 2, inventario: 2, movimientos: 2, recetas: 1, comidas: 1, total: 10 });
    expect(Sync.resumen(Store.defaults()).total).toBe(0);
    expect(Sync.resumen(null).total).toBe(0);
  });
});
