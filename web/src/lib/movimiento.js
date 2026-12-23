import { useEffect, useRef } from "react";
import { reducirMovimiento } from "./util.js";

/*
 * Pequeños comportamientos de movimiento para el sitio público. Todos:
 *  - se apagan con prefers-reduced-motion,
 *  - no tocan nada si el navegador no los soporta (la página se ve igual, solo quieta),
 *  - no guardan ni envían datos.
 */

/** Escribe en --progreso (0 a 1) cuánto se leyó de la página; lo usa la barra fina de arriba. */
export function useProgresoLectura() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducirMovimiento()) return undefined;
    let cuadro = 0;
    const medir = () => {
      cuadro = 0;
      const total = document.documentElement.scrollHeight - window.innerHeight;
      el.style.setProperty("--progreso", total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)).toFixed(4) : "0");
    };
    const alScroll = () => { if (!cuadro) cuadro = requestAnimationFrame(medir); };
    medir();
    window.addEventListener("scroll", alScroll, { passive: true });
    window.addEventListener("resize", alScroll);
    return () => {
      window.removeEventListener("scroll", alScroll);
      window.removeEventListener("resize", alScroll);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
  }, []);
  return ref;
}
