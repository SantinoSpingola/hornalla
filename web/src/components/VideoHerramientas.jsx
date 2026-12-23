import { useCallback, useEffect, useRef, useState } from "react";
import { reducirMovimiento } from "../lib/util.js";

/*
 * El video de Santino mostrando las herramientas, dentro de un celular y con los capítulos al lado.
 *
 *  - Arranca solo, sin sonido (tiene subtítulos incorporados), cuando el celular está en pantalla, y se pausa al salir.
 *  - No baja nada hasta que la sección está cerca. Con «reducir movimiento», ahorro de datos o conexión lenta
 *    no arranca solo: queda la imagen fija con el botón de reproducir.
 *  - Si la persona lo pausa, no vuelve a arrancar por su cuenta.
 *  - Al activar el sonido vuelve al principio, para escucharlo completo.
 */
export const CAPITULOS = [
  { desde: 0, titulo: "Despensa", texto: "Cargás compras y donaciones, y el inventario se arma solo." },
  { desde: 7, titulo: "Recetas", texto: "Tus comidas se ajustan a la gente que llega y arman la lista de compras." },
  { desde: 20.4, titulo: "Presupuesto", texto: "Lo que entra y lo que sale en el mes, para no perderse." },
  { desde: 27.4, titulo: "Canasta básica", texto: "Una referencia para medir costos, con datos que publica el INDEC." },
  { desde: 35.2, titulo: "Página para donar", texto: "Una página y tarjetas para mostrarle a quien quiera ayudar qué logra su aporte." },
  { desde: 39.5, titulo: "Mapa", texto: "Cada organización elige si aparece y qué datos muestra." },
];
const DURACION = 49.9;

/** Índice del capítulo que corresponde a un segundo del video. */
export function capituloEn(segundo) {
  let i = 0;
  while (i + 1 < CAPITULOS.length && segundo >= CAPITULOS[i + 1].desde) i++;
  return i;
}

/* «3g» no cuenta como lenta: los navegadores lo estiman mal y lo informan incluso con buena conexión. */
function puedeArrancarSolo() {
  const c = navigator.connection;
  return !(reducirMovimiento() || c?.saveData || ["slow-2g", "2g"].includes(c?.effectiveType));
}

const IconoPlay = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.600-6.800a.8.8 0 0 0 0-1.400L9.200 4.500A.8.8 0 0 0 8 5.200z" fill="currentColor" /></svg>;
const IconoPausa = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" fill="currentColor" /></svg>;
const IconoSonido = ({ activo }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor" />
    {activo ? <path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11" /> : <path d="M16 9.500l5 5M21 9.500l-5 5" />}
  </svg>
);

/** `children` es el título de la sección: en computadora va arriba de los capítulos, para que entre todo en una pantalla. */
export default function VideoHerramientas({ children }) {
  const video = useRef(null);
  const relleno = useRef(null);
  const pausadoPorPersona = useRef(false);
  const [capitulo, setCapitulo] = useState(0);
  const [andando, setAndando] = useState(false);
  const [sonido, setSonido] = useState(false);
  const [solo] = useState(puedeArrancarSolo);

  const reproducir = useCallback(() => {
    // Si el navegador no deja arrancar solo, queda el botón de reproducir a la vista.
    const p = video.current?.play();
    if (p && p.catch) p.catch(() => {});
  }, []);

  useEffect(() => {
    const v = video.current;
    if (!v || !solo || typeof IntersectionObserver !== "function") return undefined;
    v.muted = true;
    const cerca = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return;
      v.preload = "auto";
      cerca.disconnect();
    }, { rootMargin: "500px 0px" });
    const aLaVista = new IntersectionObserver((e) => {
      const x = e[e.length - 1];
      if (x.isIntersecting && !pausadoPorPersona.current) reproducir();
      else if (!x.isIntersecting) v.pause();
    }, { threshold: 0.45 });
    cerca.observe(v);
    aLaVista.observe(v);
    return () => { cerca.disconnect(); aLaVista.disconnect(); };
  }, [solo, reproducir]);

  /* La barra del capítulo se llena con el video: se escribe directo en el estilo para no volver a dibujar todo. */
  useEffect(() => {
    if (!andando) return undefined;
    let cuadro = 0;
    const medir = () => {
      const t = video.current?.currentTime || 0;
      const i = capituloEn(t);
      setCapitulo(i);
      const hasta = CAPITULOS[i + 1]?.desde ?? DURACION;
      relleno.current?.style.setProperty("--avance", Math.min(1, (t - CAPITULOS[i].desde) / (hasta - CAPITULOS[i].desde)).toFixed(3));
      cuadro = requestAnimationFrame(medir);
    };
    cuadro = requestAnimationFrame(medir);
    return () => cancelAnimationFrame(cuadro);
  }, [andando]);

  const alternar = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) { pausadoPorPersona.current = false; reproducir(); }
    else { pausadoPorPersona.current = true; v.pause(); }
  };
  const alternarSonido = () => {
    const v = video.current;
    if (!v) return;
    const activar = v.muted;
    v.muted = !activar;
    setSonido(activar);
    if (activar) { v.currentTime = 0; pausadoPorPersona.current = false; reproducir(); }
  };
  const irA = (i) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = CAPITULOS[i].desde + 0.05;
    setCapitulo(i);
    pausadoPorPersona.current = false;
    reproducir();
  };

  return (
    <div className="vh">
      {children}
      <div className="vh-celu">
        <div className="celu">
          <video
            ref={video} className="celu-pantalla" src="/video/hornalla-herramientas.mp4" poster="/video/hornalla-herramientas-poster.webp"
            width="540" height="960" muted loop playsInline preload="none" disablePictureInPicture
            onPlay={() => setAndando(true)} onPause={() => setAndando(false)} onClick={alternar}
            aria-label="Santino muestra las herramientas de Hornalla. 50 segundos, con subtítulos incorporados."
          />
          {!andando && <button type="button" className="vh-play" onClick={alternar} aria-label="Reproducir el video"><IconoPlay /></button>}
          <div className="vh-controles">
            <button type="button" onClick={alternarSonido} aria-pressed={sonido}><IconoSonido activo={sonido} />{sonido ? "Silenciar" : "Activar sonido"}</button>
            {andando && <button type="button" className="solo-icono" onClick={alternar} aria-label="Pausar el video"><IconoPausa /></button>}
          </div>
        </div>
      </div>
      <ol className="vh-caps" aria-label="Partes del video">
        {CAPITULOS.map((c, i) => (
          <li key={c.titulo} className={i === capitulo ? "es-actual" : undefined}>
            <button type="button" onClick={() => irA(i)} aria-current={i === capitulo ? "true" : undefined}>
              <span className="vh-barra" aria-hidden="true"><i ref={i === capitulo ? relleno : undefined} /></span>
              <span className="vh-cap-titulo">{c.titulo}</span>
              <span className="vh-cap-texto">{c.texto}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
