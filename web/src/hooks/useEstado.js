import { useSyncExternalStore } from "react";
import { Store } from "../lib/globals.js";
import { iniciarSync, cambioLocal } from "../lib/sincronizar.js";
import { organizacionActiva } from "../lib/organizacionActiva.js";

/*
 * Estado de la organización (localStorage `hornalla:v1`). Es el mismo almacén de siempre (store.js);
 * acá se lo envuelve para que React se entere de cada cambio y para avisarle al motor de sincronización
 * (antes/después de cada cambio local). Lo que llega de la nube se guarda con aplicarRemoto, sin generar pendientes.
 */
function almacenamiento() {
  try { const s = window.localStorage; s.getItem("hornalla:test"); return s; } catch { return null; }
}

const base = Store.crear(almacenamiento());
const oyentes = new Set();
const avisar = () => oyentes.forEach((f) => f());

/** Con rol «lectura» en la organización vinculada no se guarda nada (la pantalla escucha el evento y avisa). */
function soloLectura() {
  const org = organizacionActiva();
  return Boolean(org && org.rol === "lectura");
}

/** Cambio local: avisa al motor con el estado de antes y el de después. */
function conSync(fn) {
  if (soloLectura()) {
    window.dispatchEvent(new CustomEvent("hornalla:solo-lectura"));
    return base.leer();
  }
  const antes = base.leer();
  const r = fn();
  cambioLocal(antes, base.leer());
  avisar();
  return r;
}

export const store = {
  leer: base.leer,
  get persistente() { return base.persistente; },
  exportarJSON: base.exportarJSON,
  actualizar(fn) { return conSync(() => base.actualizar(fn)); },
  guardar(e) { return conSync(() => base.guardar(e)); },
  importarJSON(t) { return conSync(() => base.importarJSON(t)); },
  borrar() { return conSync(() => base.borrar()); },
  aplicarRemoto(e) { const r = base.guardar(e); avisar(); return r; },
};

const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f); };

/** Devuelve el estado actual y vuelve a renderizar cuando cambia. */
export function useEstado() {
  return useSyncExternalStore(suscribir, base.leer, base.leer);
}

// Una sola vez, cuando terminaron de cargar todos los módulos (el motor y este hook se importan entre sí).
queueMicrotask(() => iniciarSync());
