// STUB: lo reemplaza la tarea B
export function iniciarSync() {}
export function useSync() { return { estado: "local", pendientes: 0, ultima: null, error: null }; }
export async function sincronizarAhora() { throw new Error("La sincronización todavía no está disponible."); }
export async function vincular() { throw new Error("La sincronización todavía no está disponible."); }
export async function desvincular({ borrarLocal } = {}) {
  if (borrarLocal) window.localStorage.removeItem("hornalla:v1");
  window.localStorage.removeItem("hornalla:sync");
}
export function resumenLocal() { return 0; }
export async function resumenRemoto() { throw new Error("La sincronización todavía no está disponible."); }
