/*
 * Qué organización de la nube está vinculada a ESTE dispositivo. Se guarda en localStorage (`hornalla:org-activa`)
 * como { orgId, usuarioId, nombre, rol }. Sin vínculo, la herramienta trabaja solo en el navegador.
 * Lo escribe la pantalla de cuenta (al elegir organización) y lo lee el motor de sincronización.
 */
const CLAVE = "hornalla:org-activa";
const oyentes = new Set();

function leerCrudo() {
  try { const v = JSON.parse(window.localStorage.getItem(CLAVE) || "null"); return v && v.orgId ? v : null; } catch { return null; }
}

let actual = typeof window !== "undefined" ? leerCrudo() : null;

export function organizacionActiva() { return actual; }

export function fijarOrganizacionActiva(v) {
  actual = v && v.orgId ? { orgId: v.orgId, usuarioId: v.usuarioId || "", nombre: v.nombre || "", rol: v.rol || "editor" } : null;
  try {
    if (actual) window.localStorage.setItem(CLAVE, JSON.stringify(actual));
    else window.localStorage.removeItem(CLAVE);
  } catch { /* modo privado: queda en memoria */ }
  oyentes.forEach((f) => f(actual));
}

export function alCambiarOrganizacion(f) { oyentes.add(f); return () => oyentes.delete(f); }
