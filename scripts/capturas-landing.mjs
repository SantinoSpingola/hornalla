/*
 * Saca las capturas de la herramienta que muestra la portada (web/public/capturas/*.webp).
 *
 *   npm run dev                         (en otra terminal)
 *   node scripts/capturas-landing.mjs
 *
 * Usa Chrome en modo oculto, con un perfil temporal y datos INVENTADOS (la portada lo aclara): no toca los datos
 * guardados en tu navegador. Necesita Google Chrome (o CHROME=ruta) y ffmpeg. Volver a correrlo si cambia la herramienta.
 */
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME || (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
const BASE = process.env.BASE || "http://localhost:4173";
const DESTINO = new URL("../web/public/capturas/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PUERTO = 9333;

const hoy = new Date();
const dia = (d) => `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(Math.min(d, hoy.getDate())).padStart(2, "0")}`;
const enDias = (n) => new Date(hoy.getTime() + n * 864e5).toISOString().slice(0, 10);

/* Una organización inventada, con números verosímiles para unas 50 personas. */
const raciones = {};
for (let d = 1; d <= hoy.getDate(); d++) if (new Date(hoy.getFullYear(), hoy.getMonth(), d).getDay() % 6) raciones[dia(d)] = 46 + ((d * 7) % 11);
const DATOS = {
  v: 2,
  org: { nombre: "Comedor de ejemplo", alias: "", titular: "", mensaje: "" },
  grupo: { sel: { p7m: 20, e12m: 6, e12v: 6, a30m: 8, a30v: 6, a61m: 3, a61v: 2 }, dias: 22, porcion: 40 },
  ingresos: [
    { id: "i1", fecha: dia(2), monto: 420000, origen: "Donaciones de vecinos" },
    { id: "i2", fecha: dia(9), monto: 310000, origen: "Rifa del barrio" },
    { id: "i3", fecha: dia(16), monto: 685000, origen: "Cena solidaria" },
  ],
  gastos: [
    { id: "g1", fecha: dia(3), monto: 286000, rubro: "alimentos", detalle: "Compra mayorista" },
    { id: "g2", fecha: dia(8), monto: 64000, rubro: "gas", detalle: "Garrafas" },
    { id: "g3", fecha: dia(12), monto: 198500, rubro: "alimentos", detalle: "Carne y verdura" },
    { id: "g4", fecha: dia(17), monto: 37200, rubro: "limpieza", detalle: "" },
  ],
  raciones,
  inventario: [
    { id: "a1", nombre: "Arroz", cantidad: 28, unidad: "kg", vence: "" },
    { id: "a2", nombre: "Fideos", cantidad: 22.5, unidad: "kg", vence: "" },
    { id: "a3", nombre: "Lentejas", cantidad: 14, unidad: "kg", vence: "" },
    { id: "a4", nombre: "Puré de tomate", cantidad: 36, unidad: "unidad", vence: "" },
    { id: "a5", nombre: "Leche en polvo", cantidad: 9, unidad: "kg", vence: enDias(21) },
    { id: "a6", nombre: "Aceite", cantidad: 12, unidad: "litros", vence: "" },
    { id: "a7", nombre: "Papa", cantidad: 40, unidad: "kg", vence: enDias(6) },
    { id: "a8", nombre: "Zanahoria", cantidad: 11, unidad: "kg", vence: enDias(5) },
  ],
  movimientos: [
    { id: "m1", fecha: dia(3), tipo: "compra", itemNombre: "Arroz", cantidad: 30, unidad: "kg", valor: null, detalle: "" },
    { id: "m2", fecha: dia(10), tipo: "donacion", itemNombre: "Lentejas", cantidad: 14, unidad: "kg", valor: null, detalle: "" },
    { id: "m3", fecha: dia(15), tipo: "donacion", itemNombre: "Papa", cantidad: 40, unidad: "kg", valor: null, detalle: "" },
    { id: "m4", fecha: dia(18), tipo: "consumo", itemNombre: "Fideos", cantidad: 5, unidad: "kg", valor: null, detalle: "" },
  ],
  recetas: [
    { id: "r1", nombre: "Guiso de lentejas", personas: 50, ingredientes: [
      { nombre: "Lentejas", cantidad: 4, unidad: "kg" }, { nombre: "Papa", cantidad: 6, unidad: "kg" },
      { nombre: "Zanahoria", cantidad: 3, unidad: "kg" }, { nombre: "Puré de tomate", cantidad: 6, unidad: "unidad" }] },
    { id: "r2", nombre: "Fideos con tuco", personas: 50, ingredientes: [
      { nombre: "Fideos", cantidad: 5, unidad: "kg" }, { nombre: "Puré de tomate", cantidad: 8, unidad: "unidad" }] },
    { id: "r3", nombre: "Arroz con pollo", personas: 50, ingredientes: [
      { nombre: "Arroz", cantidad: 5, unidad: "kg" }, { nombre: "Pollo", cantidad: 12, unidad: "kg" }] },
  ],
  comidas: [
    { id: "c1", fecha: dia(hoy.getDate()), recetaId: "r1", personas: 52 },
    { id: "c2", fecha: dia(hoy.getDate() - 1), recetaId: "r2", personas: 48 },
  ],
  opciones: { recibido: true, servidas: true },
};

/*
 * nombre, vista, ancho, alto, escala y encuadre:
 *   arriba: título (h1/h2) que queda al tope de la pantalla
 *   recorte: título (h1/h2) de la tarjeta que se recorta sola
 *   selector: elemento que se recorta solo (yElSiguiente: junto con el que tiene debajo)
 */
const TOMAS = [
  ["presupuesto-pc", "presupuesto", 1280, 832, 1.5, {}],
  ["comidas-celu", "comidas", 390, 844, 2, { arriba: "Mis recetas" }],
  ["r-despensa", "despensa", 1180, 900, 2, { recorte: "Lo que hay hoy" }],
  ["r-recetas", "comidas", 1180, 900, 2, { recorte: "Mis recetas" }],
  ["r-presupuesto", "presupuesto", 420, 900, 2, { selector: "#presStats", yElSiguiente: true }],
  ["r-raciones", "raciones", 1180, 900, 2, { recorte: "Días del mes" }],
  ["r-compartir", "compartir", 1180, 900, 2, { recorte: "Material para compartir" }],
].filter(([n]) => !process.argv[2] || process.argv.slice(2).includes(n));

const perfil = mkdtempSync(join(tmpdir(), "hornalla-capturas-"));
mkdirSync(DESTINO, { recursive: true });
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let destino;
  for (let i = 0; i < 50 && !destino; i++) {
    await esperar(200);
    destino = await fetch(`http://127.0.0.1:${PUERTO}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")).catch(() => null);
  }
  if (!destino) throw new Error("Chrome no respondió.");
  const ws = new WebSocket(destino.webSocketDebuggerUrl);
  await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
  let n = 0;
  const pendientes = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pendientes.has(d.id)) { pendientes.get(d.id)(d); pendientes.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((ok, mal) => {
    const id = ++n;
    pendientes.set(id, (d) => (d.error ? mal(new Error(method + ": " + d.error.message)) : ok(d.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluar = (expression) => cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });

  await cdp("Page.enable");
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem("hornalla:v1", ${JSON.stringify(JSON.stringify(DATOS))})}catch{}` });

  for (const [nombre, vista, width, height, escala, encuadre] of TOMAS) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile: width < 600 });
    await cdp("Page.navigate", { url: `${BASE}/herramienta.html?captura=${nombre}#${vista}` });
    for (let i = 0; i < 60; i++) {
      await esperar(150);
      if ((await evaluar(`!!document.querySelector("#p-${vista}")`)).result.value) break;
    }
    // Se ocultan los avisos (instalar, piloto) y el encabezado explicativo: la captura muestra la herramienta en uso.
    await evaluar(`(() => { const s = document.createElement("style"); s.textContent = ".instalar-app,.aviso-offline,.toast,.banner{display:none!important}"; document.head.append(s); return document.fonts.ready.then(() => 1); })()`);
    await esperar(350);
    const titulo = encuadre.arriba || encuadre.recorte || encuadre.selector;
    let clip;
    if (titulo) {
      const { result } = await evaluar(`(() => {
        const h = ${!!encuadre.selector} ? document.querySelector(${JSON.stringify(titulo)}) : [...document.querySelectorAll("h1,h2")].find((x) => x.textContent.trim() === ${JSON.stringify(titulo)});
        if (!h) return null;
        const t = ${!!encuadre.selector} ? h : h.closest(".card") || h.parentElement;
        document.documentElement.style.scrollBehavior = "auto";
        if (${!!encuadre.arriba}) { scrollBy(0, t.getBoundingClientRect().top - 70); return "ok"; }
        const r = t.getBoundingClientRect();
        const fin = ${!!encuadre.yElSiguiente} && t.nextElementSibling ? t.nextElementSibling.getBoundingClientRect().bottom : r.bottom;
        return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: fin - r.top };
      })()`);
      if (!result.value) throw new Error(`No encontré «${titulo}» en ${vista}.`);
      if (!encuadre.arriba) clip = { ...result.value, scale: 1 };
      await esperar(200);
    }
    const { data } = await cdp("Page.captureScreenshot", { format: "png", ...(clip ? { clip, captureBeyondViewport: true } : {}) });
    const png = join(perfil, nombre + ".png");
    writeFileSync(png, Buffer.from(data, "base64"));
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", png, "-c:v", "libwebp", "-quality", "84", "-compression_level", "6", join(DESTINO, nombre + ".webp")]);
    console.log("✓", nombre);
  }
  ws.close();
} finally {
  chrome.kill();
  await esperar(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch { /* Windows puede tardar en soltar el perfil temporal */ }
}
