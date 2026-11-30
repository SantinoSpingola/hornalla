import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";

export function useSesion() {
  const [sesion, setSesion] = useState(null);
  const [cargando, setCargando] = useState(Boolean(supabase));
  useEffect(() => {
    if (!supabase) return;
    let activo = true;
    let cambio = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_evento, actual) => {
      cambio = true;
      if (activo) { setSesion(actual); setCargando(false); }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (activo && !cambio) { setSesion(data.session); setCargando(false); }
    }).catch(() => { if (activo) setCargando(false); });
    return () => { activo = false; subscription.unsubscribe(); };
  }, []);
  return { sesion, usuario: sesion?.user || null, cargando };
}
