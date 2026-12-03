// @vitest-environment jsdom
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

const { default: DemoCalculo } = await import("../web/src/components/DemoCalculo.jsx");

const C = (window as any).Canasta;
const F = (window as any).Formato;
const D = (window as any).CANASTA_DATA;
const CBA = D.cba[D.periodos.length - 1];

/* F.pesos usa un espacio duro (U+00A0) tras el «$»; testing-library normaliza el texto del nodo
 * pero no el string buscado, así que comparamos con el espacio ya normalizado. */
const pesos = (n: number) => F.pesos(n).replace(/\u00a0/g, " ");

/* Mismos tramos representativos que documenta DemoCalculo.jsx:
 * p7m (7 años, unisex), a30m/a30v y a61m/a61v repartidos mitad y mitad. */
function esperado(ninios: number, adultos: number, mayores: number) {
  const sel: Record<string, number> = {};
  if (ninios > 0) sel.p7m = ninios;
  const am = Math.floor(adultos / 2);
  if (am > 0) sel.a30m = am;
  if (adultos - am > 0) sel.a30v = adultos - am;
  const mm = Math.floor(mayores / 2);
  if (mm > 0) sel.a61m = mm;
  if (mayores - mm > 0) sel.a61v = mayores - mm;
  const t = C.totales(sel);
  return { t, costo: C.costoMensual(CBA, t.ae, 30, 100), porDia: C.costoPersonaDia(CBA, t.ae, t.personas, 30, 100) };
}

const campo = (clave: string) => document.getElementById("demo-" + clave) as HTMLInputElement;
const poner = (clave: string, v: string) => fireEvent.change(campo(clave), { target: { value: v } });

afterEach(cleanup);

describe("DemoCalculo (Probalo acá)", () => {
  it("con 20/10/4 muestra el mismo costo que Canasta con los mismos parámetros", () => {
    render(<DemoCalculo />);
    const r = esperado(20, 10, 4);
    expect(r.t.personas).toBe(34);
    expect(screen.getByText(pesos(r.costo))).toBeTruthy();
    expect(screen.getByText(pesos(r.porDia))).toBeTruthy();
    expect(screen.getByText(new RegExp(F.num(r.t.personas, 0) + " personas · " + F.num(r.t.ae, 2) + " adultos equivalentes"))).toBeTruthy();
    expect(document.querySelector('#probalo [aria-live="polite"]')).toBeTruthy();
    expect(screen.getByText(new RegExp(F.periodoLabel(D.ultimoPeriodo, true), "i"))).toBeTruthy();
  });

  it("sumar, restar y editar con teclado actualizan el total", async () => {
    const u = userEvent.setup();
    render(<DemoCalculo />);

    await u.click(screen.getByRole("button", { name: "Sumar una persona adulta" }));
    expect(screen.getByText(pesos(esperado(20, 11, 4).costo))).toBeTruthy();

    await u.click(screen.getByRole("button", { name: "Quitar una niña o un niño" }));
    expect(screen.getByText(pesos(esperado(19, 11, 4).costo))).toBeTruthy();

    poner("mayores", "6");
    expect(screen.getByText(pesos(esperado(19, 11, 6).costo))).toBeTruthy();
    expect(screen.getByText(pesos(esperado(19, 11, 6).porDia))).toBeTruthy();
  });

  it("nunca baja de 0 ni pasa de 999", async () => {
    const u = userEvent.setup();
    render(<DemoCalculo />);

    poner("ninios", "0");
    await u.click(screen.getByRole("button", { name: "Quitar una niña o un niño" }));
    expect(campo("ninios").value).toBe("0");

    poner("adultos", "9999");
    expect(campo("adultos").value).toBe("999");
    await u.click(screen.getByRole("button", { name: "Sumar una persona adulta" }));
    expect(campo("adultos").value).toBe("999");
    expect(screen.getByText(pesos(esperado(0, 999, 4).costo))).toBeTruthy();
  });

  it("con todo en 0 muestra un mensaje en vez de $0", () => {
    render(<DemoCalculo />);
    poner("ninios", "0");
    poner("adultos", "0");
    poner("mayores", "0");
    expect(screen.getByText(/Sumá personas/i)).toBeTruthy();
    expect(screen.queryByText("$ 0")).toBeNull();
    expect(screen.queryByText(/adultos equivalentes/)).toBeNull();
  });

  it("no dice «oficial» ni «seguro», cita la fuente y enlaza a la herramienta", () => {
    const { container } = render(<DemoCalculo />);
    const txt = (container.textContent || "").toLowerCase();
    expect(txt).not.toContain("oficial");
    expect(txt).not.toContain("seguro");
    expect(txt).toContain("fuente: indec, api de datos abiertos");
    expect(txt).toContain("proyecto independiente, no afiliado al indec");
    expect(txt).toContain(F.periodoLabel(D.ultimoPeriodo, true).toLowerCase());

    const link = screen.getByRole("link", { name: /Seguir en la herramienta/i });
    expect(link.getAttribute("href")).toBe("herramienta.html#calcular");

    expect(screen.getByLabelText("Niñas y niños", { selector: "input" })).toBeTruthy();
    expect(screen.getByLabelText("Adultas y adultos", { selector: "input" })).toBeTruthy();
    expect(screen.getByLabelText("Mayores", { selector: "input" })).toBeTruthy();
  });
});
