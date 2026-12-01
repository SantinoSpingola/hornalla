// @vitest-environment jsdom
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const require = createRequire(import.meta.url);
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

const hash = new URLSearchParams({
  o: "<script>alert(1)</script>",
  a: "https://estafa.example/pagame",
  n: "<img src=x onerror=alert(1)>",
  g: "a30m:999999999,zzz:1,p5m:-4",
  d: "9999",
  p: "-5",
  r: "Infinity",
  s: "-2",
  f: "2026-02-30",
}).toString();
window.history.replaceState(null, "", "/donar.html#" + hash);

const { default: Donar } = await import("../web/src/pages/Donar.jsx");
afterEach(cleanup);

describe("Página de donantes con un hash roto o malicioso", () => {
  it("no inyecta HTML y descarta alias y fechas inválidas", () => {
    render(<Donar />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent).not.toContain("<");
    expect(document.querySelector("img[onerror]")).toBeNull();
    expect(document.querySelector("script[src]")).toBeNull();
    expect(screen.getByText(/todavía no indicó cómo recibir donaciones/i)).toBeTruthy();
  });

  it("acota los valores fuera de rango en lugar de romperse", () => {
    const DN = (window as any).Donante;
    const ctx = DN.parsear(window.location.hash);
    expect(ctx.alias).toBe("");
    expect(ctx.fecha).toBe("");
    expect(ctx.dias).toBe(31);
    expect(ctx.porcion).toBe(1);
    expect(ctx.recibido).toBe(0);
    expect(ctx.servidas).toBe(0);
    expect(Object.keys(ctx.sel)).toEqual(["a30m"]);
  });
});
