import { createClient } from "@supabase/supabase-js";
import { CONFIG } from "./globals.js";

/*
 * Cliente único de Supabase (cuentas y sincronización). Si config.js no trae url y clave, `supabase` es null
 * y la herramienta sigue funcionando solo en el navegador, como antes.
 * La sesión se guarda en localStorage con la clave `hornalla:sesion` (no usa cookies).
 */
const cfg = CONFIG.supabase || {};

export const supabase = cfg.url && cfg.clave
  ? createClient(cfg.url, cfg.clave, {
      auth: { storageKey: "hornalla:sesion", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
      realtime: { params: { eventsPerSecond: 5 } },
    })
  : null;

export const hayNube = () => supabase !== null;

/** Traduce los errores de Supabase/Postgres a un texto claro para mostrar. */
export function mensajeError(err) {
  if (!err) return "";
  const m = String(err.message || err);
  if (/Invalid login credentials/i.test(m)) return "El mail o la contraseña no coinciden.";
  if (/Email not confirmed/i.test(m)) return "Todavía no confirmaste tu mail: revisá tu correo (y la carpeta de spam).";
  if (/User already registered/i.test(m)) return "Ya hay una cuenta con ese mail. Probá iniciar sesión.";
  if (/Password should be at least/i.test(m)) return "La contraseña tiene que tener al menos 8 caracteres.";
  if (/New password should be different/i.test(m)) return "La contraseña nueva tiene que ser distinta de la anterior.";
  if (/Email link is invalid or has expired|link is invalid or has expired|Token has expired|otp_expired/i.test(m)) return "El enlace venció o ya se usó. Pedí uno nuevo.";
  if (/Auth session missing|session.*missing/i.test(m)) return "El enlace venció o no hay una sesión activa. Pedí otro mail de recuperación.";
  if (/User not found/i.test(m)) return "No encontramos una cuenta con ese mail.";
  if (/Invalid email/i.test(m)) return "El mail no es válido.";
  if (/rate limit|too many|security purposes|only request this after/i.test(m)) return "Hubo demasiados intentos. Esperá unos minutos y probá de nuevo.";
  if (/Failed to fetch|NetworkError|network/i.test(m)) return "No hay conexión. Lo que cargues queda guardado y se sube cuando vuelva internet.";
  return m; // los mensajes de nuestras funciones SQL ya están en español
}
