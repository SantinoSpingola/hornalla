/*
 * Motor de sincronización con la nube (Supabase). Local primero: la app lee y escribe siempre en store.js;
 * la nube es una copia. Sin sesión, sin organización activa o sin supabase configurado, no hace nada
 * y la herramienta sigue siendo 100 % local, como antes. Contrato completo en BACKEND.md.
 *
 * - Cola de pendientes en localStorage "hornalla:sync": { orgId, ultimaBajada, pendientes }.
 * - Cada cambio local (lo avisa useEstado) suma pendientes; con 1,5 s de espera se sube por lotes de 500.
 * - Bajada incremental (actualizado_en > ultimaBajada - 2 min) con paginado de 1000; lo que llega se
 *   guarda con store.aplicarRemoto, sin generar pendientes nuevos.
 * - Disparan la bajada: inicio, evento online, pestaña visible, cada 60 s y tiempo real (postgres_changes).
 * - Los errores de red no rompen nada: lo que no se pudo subir queda pendiente.
 * - Rol "lectura": nunca sube, solo baja.
 */
import { useSyncExternalStore } from "react";
import { Store, Sync } from "./globals.js";
import { supabase, mensajeError } from "./supabase.js";
import { organizacionActiva, fijarOrganizacionActiva, alCambiarOrganizacion } from "./organizacionActiva.js";
import { store } from "../hooks/useEstado.js";
import { descargarTexto } from "./util.js";

const CLAVE = "hornalla:sync";
const CLAVE_DUENO = "hornalla:dueno-local";
const TABLAS = Sync.TABLAS;
const ESPERA_SUBIDA = 1500;
const LOTE = 500;
const PAGINA = 1000;
const MARGEN = 2 * 60 * 1000; // margen por transacciones concurrentes al bajar

function leerSync() {
  try {
    const v = JSON.parse(window.localStorage.getItem(CLAVE) || "null");
    if (v && v.orgId) return { orgId: v.orgId, ultimaBajada: v.ultimaBajada || null, pendientes: v.pendientes || {} };
  } catch { /* almacenamiento bloqueado: se trabaja en memoria */ }
  return { orgId: null, ultimaBajada: null, pendientes: {} };
}

/* De quién son los datos locales de ESTE dispositivo: { orgId, usuarioId }. Se guarda aparte de la cola (que se
 * reinicia al cambiar de organización) para no subir a una organización los datos de otra, o de otra cuenta, sin
 * que la persona lo confirme. Solo este módulo escribe la clave. */
function leerDueno() {
  try { const v = JSON.parse(window.localStorage.getItem(CLAVE_DUENO) || "null"); return v && v.orgId ? v : null; } catch { return null; }
}
function guardarDueno(v) {
  try {
    if (v) window.localStorage.setItem(CLAVE_DUENO, JSON.stringify(v));
    else window.localStorage.removeItem(CLAVE_DUENO);
  } catch { /* modo privado */ }
}

let sesion = null;
let sync = typeof window !== "undefined" ? leerSync() : { orgId: null, ultimaBajada: null, pendientes: {} };
let canal = null;
let orgCanal = null;
let timerSubida = null;
let timerRealtime = null;
let trabajando = false;
let ultimoError = null;
let iniciado = false;
let generacion = 0; // cambia cada vez que el motor pasa a otra organización: descarta ciclos en curso
const oyentes = new Set();

function guardarSync() {
  try { window.localStorage.setItem(CLAVE, JSON.stringify(sync)); } catch { /* modo privado: queda en memoria */ }
}

/** Reemplaza la cola (cambio de organización o desvinculación) y avisa a los ciclos en curso que paren. */
function reemplazarSync(nuevo) {
  generacion++;
  sync = nuevo;
  guardarSync();
}

/** La organización vinculada a este dispositivo, solo si además hay nube y sesión. */
function activo() {
  const org = organizacionActiva();
  return supabase && sesion && org ? org : null;
}

function contarPendientes(p) {
  let n = p && p.org ? 1 : 0;
  TABLAS.forEach((t) => { n += Object.keys((p && p[t]) || {}).length; });
  return n;
}

function calcularVista() {
  const org = activo();
  let estado = "local";
  if (org) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) estado = "sin_conexion";
    else if (trabajando || contarPendientes(sync.pendientes) > 0) estado = "sincronizando";
    else if (ultimoError) estado = "error";
    else estado = "al_dia";
  }
  return { estado, pendientes: org ? contarPendientes(sync.pendientes) : 0, ultima: sync.ultimaBajada, error: ultimoError };
}

let vista = calcularVista();
function emitir() { vista = calcularVista(); oyentes.forEach((f) => f()); }

/** Estado de la sincronización para mostrar en la herramienta. */
export function useSync() {
  return useSyncExternalStore(
    (f) => { oyentes.add(f); return () => oyentes.delete(f); },
    () => vista,
    () => vista,
  );
}

/** Lo llama useEstado en cada cambio local: calcula qué cambió y lo suma a la cola. */
export function cambioLocal(antes, despues) {
  // Se encola contra la organización activa aunque todavía no haya sesión (por ejemplo, justo al cargar
  // la página o con la sesión vencida): la cola se sube apenas vuelva a haber sesión. Con rol lectura no.
  const org = organizacionActiva();
  if (!org || org.rol === "lectura" || antes === despues) return;
  const d = Sync.diferencias(antes, despues, org.orgId);
  if (!d.org && !TABLAS.some((t) => Object.keys(d[t]).length)) return;
  if (!sync.orgId) sync.orgId = org.orgId;
  else if (sync.orgId !== org.orgId) return; // la cola es de otra organización: no mezclar
  sync.pendientes = Sync.sumarPendientes(sync.pendientes, d);
  guardarSync();
  emitir();
  clearTimeout(timerSubida);
  timerSubida = setTimeout(() => { ciclo(); }, ESPERA_SUBIDA);
}

/** Sube los pendientes por lotes. Si algo falla, queda pendiente para el próximo intento. */
async function subir(org) {
  org = org || activo();
  if (!org || org.rol === "lectura" || !contarPendientes(sync.pendientes)) return;
  if (sync.orgId && sync.orgId !== org.orgId) return; // la cola ya es de otra organización
  const g = generacion;
  const estadoSubido = store.leer();
  const snapshot = sync.pendientes;
  const filas = Sync.filasPendientes(estadoSubido, snapshot, org.orgId);

  // Un error en una tabla no traba las demás: se intenta todo y al final queda pendiente lo que falló.
  const fallidos = { org: false };
  TABLAS.forEach((t) => { fallidos[t] = {}; });
  let primerError = null;

  if (filas.organizacion) {
    // UPDATE de los campos editables (la organización la crea crear_organizacion; no hay permiso de INSERT).
    try {
      const { id, ...campos } = filas.organizacion;
      const { error } = await supabase.from("organizaciones").update(campos).eq("id", id);
      if (error) throw error;
    } catch (err) { primerError = primerError || err; fallidos.org = true; }
  }
  for (const t of TABLAS) {
    const lista = filas[t];
    let fallo = false;
    for (let i = 0; i < lista.length && !fallo; i += LOTE) {
      const { error } = await supabase.from(t).upsert(lista.slice(i, i + LOTE), { onConflict: t === "raciones" ? "org_id,fecha" : "org_id,id" });
      if (error) { primerError = primerError || error; fallo = true; }
    }
    if (fallo) fallidos[t] = snapshot[t];
  }

  // Si mientras se subía el motor cambió de organización, no tocar la cola nueva.
  if (generacion !== g || sync.orgId !== org.orgId) return;

  // Queda pendiente: lo que falló (tal como estaba) + lo que cambió durante la subida (gana lo nuevo).
  sync.pendientes = Sync.sumarPendientes(fallidos, Sync.diferencias(estadoSubido, store.leer(), org.orgId));
  guardarSync();

  if (primerError) throw primerError;
}

/** Trae una tabla con paginado de 1000, incremental desde `desde` (o completa si es null). */
async function traerTabla(tabla, orgId, desde) {
  const filas = [];
  const clave = tabla === "raciones" ? "fecha" : "id";
  for (let i = 0; ; i += PAGINA) {
    let q = supabase.from(tabla).select("*");
    q = tabla === "organizaciones" ? q.eq("id", orgId) : q.eq("org_id", orgId);
    if (desde) q = q.gt("actualizado_en", desde);
    const { data, error } = await q.order("actualizado_en", { ascending: true }).order(clave, { ascending: true }).range(i, i + PAGINA - 1);
    if (error) throw error;
    filas.push(...(data || []));
    if (!data || data.length < PAGINA) break;
  }
  return filas;
}

function masReciente(max, filas) {
  filas.forEach((f) => {
    if (f.actualizado_en && (!max || Date.parse(f.actualizado_en) > Date.parse(max))) max = f.actualizado_en;
  });
  return max;
}

/** Baja lo que cambió desde la última vez y lo aplica sin generar pendientes. */
async function bajar(org) {
  org = org || activo();
  if (!org) return;
  if (sync.orgId && sync.orgId !== org.orgId) return; // el motor ya apunta a otra organización
  const g = generacion;
  const desde = sync.ultimaBajada ? new Date(Date.parse(sync.ultimaBajada) - MARGEN).toISOString() : null;
  const porTabla = {};
  let max = sync.ultimaBajada;
  for (const t of ["organizaciones", ...TABLAS]) {
    porTabla[t] = await traerTabla(t, org.orgId, desde);
    max = masReciente(max, porTabla[t]);
  }
  if (generacion !== g || sync.orgId !== org.orgId) return;
  const huboCambios = Object.keys(porTabla).some((t) => porTabla[t].length);
  if (huboCambios) {
    let estado = store.leer();
    for (const t of ["organizaciones", ...TABLAS]) {
      if (porTabla[t].length) estado = Sync.aplicarFilas(estado, t, porTabla[t], sync.pendientes);
    }
    store.aplicarRemoto(estado);
  }
  sync.ultimaBajada = max || new Date().toISOString();
  guardarSync();
}

async function ciclo() {
  if (trabajando || !activo()) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) { emitir(); return; }
  const org = activo();
  trabajando = true;
  ultimoError = null;
  emitir();
  try {
    await subir(org);
    await bajar(org);
    ultimoError = null;
  } catch (err) {
    ultimoError = mensajeError(err) || "No se pudo sincronizar.";
  } finally {
    trabajando = false;
    emitir();
  }
}

/** Sube y baja ahora mismo (botón «Sincronizar» o eventos del navegador). */
export function sincronizarAhora() { return ciclo(); }

function alCambioRemoto() {
  clearTimeout(timerRealtime);
  timerRealtime = setTimeout(() => { ciclo(); }, 800);
}

function conectarRealtime(orgId) {
  if (canal && orgCanal === orgId) return;
  desconectarRealtime();
  if (!supabase) return;
  orgCanal = orgId;
  canal = supabase.channel("hornalla-sync-" + orgId);
  TABLAS.forEach((t) => {
    canal.on("postgres_changes", { event: "*", schema: "public", table: t, filter: "org_id=eq." + orgId }, alCambioRemoto);
  });
  canal.on("postgres_changes", { event: "*", schema: "public", table: "organizaciones", filter: "id=eq." + orgId }, alCambioRemoto);
  canal.subscribe();
}

function desconectarRealtime() {
  if (canal && supabase) { try { supabase.removeChannel(canal); } catch { /* nada */ } }
  canal = null;
  orgCanal = null;
}

/** Rearma el motor cuando cambia la sesión o la organización activa. */
function rearrancar() {
  const org = activo();
  if (!org) {
    desconectarRealtime();
    clearTimeout(timerSubida);
    emitir();
    return;
  }
  if (sync.orgId !== org.orgId) {
    // Otra organización: la cola vieja no sirve acá (los datos locales se vinculan desde la pantalla de cuenta).
    reemplazarSync({ orgId: org.orgId, ultimaBajada: null, pendientes: {} });
  }
  conectarRealtime(org.orgId);
  emitir();
  ciclo();
}

/** Se llama una sola vez (desde useEstado). Sin supabase configurado, no hace nada. */
export function iniciarSync() {
  if (iniciado || !supabase || typeof window === "undefined") return;
  iniciado = true;
  supabase.auth.getSession().then(({ data }) => { sesion = (data && data.session) || null; rearrancar(); }).catch(() => { /* sin sesión */ });
  supabase.auth.onAuthStateChange((_evento, s) => { sesion = s; rearrancar(); });
  alCambiarOrganizacion(() => rearrancar());
  window.addEventListener("online", () => { ultimoError = null; ciclo(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") ciclo(); });
  setInterval(() => { if (activo()) ciclo(); }, 60000);
}

/**
 * Vincula este dispositivo a una organización de la nube.
 * modo "subir": lo local reemplaza a la nube vacía; "bajar": lo de la nube reemplaza lo local
 * (antes descarga una copia JSON de lo local, si había datos); "combinar": unión por id.
 */
export async function vincular(orgId, modo, { confirmado = false } = {}) {
  if (!supabase || !sesion) return { ok: false, error: "Necesitás iniciar sesión para vincular." };
  if (!orgId) return { ok: false, error: "Falta la organización." };
  const colaAnterior = sync;
  const estadoAnterior = store.leer();
  try {
    const { data: miembro, error: errMiembro } = await supabase.from("miembros").select("rol").eq("org_id", orgId).eq("usuario_id", sesion.user.id).maybeSingle();
    if (errMiembro) throw errMiembro;
    if (!miembro) return { ok: false, error: "No sos miembro de esa organización." };
    const org = { orgId, rol: miembro.rol };
    if (modo !== "bajar" && org.rol === "lectura") return { ok: false, error: "Con rol de lectura no podés subir datos: usá «Usar los de la nube»." };

    // Anti-fuga: lo local de otra organización o de otra cuenta solo se sube si la persona lo confirmó tras el aviso.
    const dueno = leerDueno();
    const ajeno = Boolean(dueno && (dueno.orgId !== orgId || (dueno.usuarioId && dueno.usuarioId !== sesion.user.id)));
    if (modo !== "bajar" && ajeno && !confirmado && Sync.resumen(store.leer()).total > 0) {
      return { ok: false, error: "Los datos de este dispositivo son de otra organización o de otra cuenta. Usá «Usar los de la nube» o confirmá que querés copiarlos." };
    }

    if (modo === "bajar") {
      if (Sync.resumen(store.leer()).total > 0) {
        descargarTexto("hornalla-copia-local.json", store.exportarJSON(), "application/json");
      }
      const porTabla = {};
      let max = null;
      for (const t of ["organizaciones", ...TABLAS]) {
        porTabla[t] = await traerTabla(t, orgId, null);
        max = masReciente(max, porTabla[t]);
      }
      store.aplicarRemoto(Sync.estadoDesdeFilas(porTabla));
      sync = { orgId, ultimaBajada: max || new Date().toISOString(), pendientes: {} };
      guardarSync();
    } else {
      if (modo === "combinar") {
        const porTabla = {};
        for (const t of ["organizaciones", ...TABLAS]) porTabla[t] = await traerTabla(t, orgId, null);
        store.aplicarRemoto(Sync.combinar(store.leer(), Sync.estadoDesdeFilas(porTabla)));
      }
      // Todo lo que hay ahora en el dispositivo queda pendiente de subir.
      sync = { orgId, ultimaBajada: null, pendientes: Sync.diferencias(Store.defaults(), store.leer(), orgId) };
      guardarSync();
      await subir(org);
      await bajar(org);
    }
    guardarDueno({ orgId, usuarioId: sesion.user.id });
    // No se llama a rearrancar() acá: la pantalla de cuenta llama a fijarOrganizacionActiva() justo
    // después, y ese es el momento correcto para rearmar el motor. Llamarlo ahora, con la organización
    // anterior todavía activa, reiniciaba la cola recién vinculada (y podía mezclar datos de dos orgs).
    conectarRealtime(orgId);
    emitir();
    return { ok: true, error: null };
  } catch (err) {
    // Si falla a mitad de camino, la cola y los datos vuelven a ser los de la organización anterior:
    // si no, sus cambios dejarían de encolarse y lo combinado quedaría mezclado en el dispositivo.
    reemplazarSync(colaAnterior);
    if (store.leer() !== estadoAnterior) store.aplicarRemoto(estadoAnterior);
    rearrancar();
    return { ok: false, error: mensajeError(err) || "No se pudo vincular." };
  }
}

/** De quién son los datos locales de este dispositivo ({ orgId, usuarioId } o null), para avisar antes de subirlos. */
export function duenoDeLosDatosLocales() { return leerDueno(); }

/** Corta el vínculo con la nube. Con borrarLocal, además borra los datos de este dispositivo. */
export function desvincular({ borrarLocal } = {}) {
  clearTimeout(timerSubida);
  clearTimeout(timerRealtime);
  desconectarRealtime();
  reemplazarSync({ orgId: null, ultimaBajada: null, pendientes: {} });
  try { window.localStorage.removeItem(CLAVE); } catch { /* nada */ }
  if (borrarLocal) guardarDueno(null);
  fijarOrganizacionActiva(null);
  if (borrarLocal) store.borrar();
  ultimoError = null;
  emitir();
}

/** Cuántos registros hay en este dispositivo (para que la pantalla de cuenta pregunte qué hacer). */
export function resumenLocal() { return Sync.resumen(store.leer()); }

/** Lo mismo, en la nube (sin contar las tumbas). */
export async function resumenRemoto(orgId) {
  if (!supabase || !sesion) return null;
  const r = { ingresos: 0, gastos: 0, raciones: 0, inventario: 0, movimientos: 0, recetas: 0, comidas: 0, total: 0 };
  for (const t of TABLAS) {
    const { count, error } = await supabase.from(t).select("*", { count: "exact", head: true }).eq("org_id", orgId).eq("borrado", false);
    if (error) throw error;
    r[t] = count || 0;
    r.total += r[t];
  }
  return r;
}

// Se arranca al terminar de cargar este módulo (no desde useEstado con queueMicrotask): así la sesión
// se lee recién cuando todas las variables del módulo ya están inicializadas, sin depender del orden
// del import circular entre este archivo y useEstado.js.
iniciarSync();
