import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

// La misma Content-Security-Policy que publica Vercel (web/vercel.json), para notar en `npm run preview` si algo la rompe.
const CSP = (JSON.parse(readFileSync(new URL("./web/vercel.json", import.meta.url), "utf8")).headers[0].headers.find((h) => h.key === "Content-Security-Policy") || {}).value;

// Las librerías de web/ (formato.js, canasta-lib.js…) son UMD: sirven en Node (tests) y en el navegador.
// Acá se las fuerza a registrarse en `window` aunque el empaquetador las trate como CommonJS.
const UMD = /[\/]web[\/](formato|referencia|canasta-lib|store|sync-lib|org-lib|donante-lib|mapa-lib)\.js$/;
const umdComoGlobal = {
  name: "umd-como-global",
  enforce: "pre",
  transform(code, id) {
    if (UMD.test(id.split("?")[0])) return { code: code.replaceAll('typeof module === "object" && module.exports', "false"), map: null };
  },
};

const web = resolve(import.meta.dirname, "web");

const versionServiceWorker = {
  name: "version-service-worker",
  apply: "build",
  async closeBundle() {
    const archivo = resolve(web, "dist/sw.js");
    const contenido = await readFile(archivo, "utf8");
    const version = `hornalla-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    await writeFile(archivo, contenido.replace("__HORNALLA_VERSION__", version));
  },
};

export default defineConfig({
  root: web,
  plugins: [react(), umdComoGlobal, versionServiceWorker],
  // La raíz es web/: se permite leer node_modules del proyecto para que las tipografías carguen en desarrollo.
  server: { port: 4173, strictPort: true, fs: { allow: [import.meta.dirname] } },
  preview: { port: 4173, headers: CSP ? { "Content-Security-Policy": CSP } : {} },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(web, "index.html"),
        herramienta: resolve(web, "herramienta.html"),
        entrar: resolve(web, "entrar.html"),
        cuenta: resolve(web, "cuenta.html"),
        mapa: resolve(web, "mapa.html"),
        donar: resolve(web, "donar.html"),
        instructivo: resolve(web, "instructivo.html"),
      },
    },
  },
});
