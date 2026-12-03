import { useEffect, useRef, useState } from "react";
import { reducirMovimiento } from "./util.js";

/*
 * Pequeños comportamientos de movimiento para el sitio público. Todos:
 *  - se apagan con prefers-reduced-motion,
 *  - no tocan nada si el navegador no los soporta (la página se ve igual, solo quieta),
 *  - no guardan ni envían datos.
 */

const hayPuntero = () => typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/**
 * Inclinación 3D de las tarjetas que coinciden con `selector`, siguiendo al puntero (solo mouse o trackpad).
 * Usa la propiedad CSS `rotate` con un eje (así convive con los `transform` que ya tienen las tarjetas) y
 * deja en --gx/--gy la posición del brillo. Un solo oyente para todo el documento.
 */
export function useInclinacion(selector = ".srv, .ayuda", grados = 6) {
  useEffect(() => {
    if (reducirMovimiento() || !hayPuntero()) return undefined;
    let actual = null;
    let cuadro = 0;
    let ultimo = null;

    const soltar = (el) => {
      el.classList.remove("tilt-on");
      el.style.removeProperty("--tilt");
      el.style.removeProperty("--gx");
      el.style.removeProperty("--gy");
    };
    const aplicar = () => {
      cuadro = 0;
      if (!ultimo) return;
      const { el, x, y } = ultimo;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = (x - r.left) / r.width - 0.5;
      const py = (y - r.top) / r.height - 0.5;
      const angulo = Math.min(1, Math.hypot(px, py) * 2) * grados;
      el.classList.add("tilt-on");
      // Girar hacia el puntero = rotar alrededor de un eje perpendicular al desplazamiento.
      el.style.setProperty("--tilt", `${(-py).toFixed(3)} ${px.toFixed(3)} 0 ${angulo.toFixed(2)}deg`);
      el.style.setProperty("--gx", `${((px + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty("--gy", `${((py + 0.5) * 100).toFixed(1)}%`);
    };
    const alMover = (ev) => {
      const el = ev.target instanceof Element ? ev.target.closest(selector) : null;
      if (el !== actual) {
        if (actual) soltar(actual);
        actual = el;
      }
      if (!el) { ultimo = null; return; }
      ultimo = { el, x: ev.clientX, y: ev.clientY };
      if (!cuadro) cuadro = requestAnimationFrame(aplicar);
    };
    const alSalir = () => { if (actual) soltar(actual); actual = null; ultimo = null; };

    document.addEventListener("pointermove", alMover, { passive: true });
    document.addEventListener("pointerleave", alSalir);
    window.addEventListener("blur", alSalir);
    return () => {
      document.removeEventListener("pointermove", alMover);
      document.removeEventListener("pointerleave", alSalir);
      window.removeEventListener("blur", alSalir);
      if (cuadro) cancelAnimationFrame(cuadro);
      if (actual) soltar(actual);
    };
  }, [selector, grados]);
}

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

/** true (y se queda en true) cuando el elemento entra en pantalla. Si no hay IntersectionObserver o se pidió menos movimiento, ya es true. */
export function useAlEntrar(umbral = 0.35) {
  const ref = useRef(null);
  const [entro, setEntro] = useState(() => reducirMovimiento() || typeof IntersectionObserver !== "function");
  useEffect(() => {
    if (entro) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    const obs = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setEntro(true); obs.disconnect(); } }, { threshold: umbral });
    obs.observe(el);
    return () => obs.disconnect();
  }, [entro, umbral]);
  return [ref, entro];
}
