import { useEffect, useRef } from "react";
import { Renderer, Program, Mesh, Geometry } from "ogl";

/*
 * Brasas: chispas que suben de la fogata de la portada, dibujadas en WebGL (OGL, unos 30 KB).
 * Todo el movimiento ocurre en el shader: cada chispa sale de la base, sube con una oscilación propia,
 * se achica y se apaga. El puntero (si hay) corre el viento. No guarda ni envía nada.
 *
 * Se carga recién cuando hace falta (import dinámico desde Landing) y se detiene cuando la portada
 * sale de pantalla o la pestaña queda oculta. Si el navegador no tiene WebGL, no dibuja nada.
 */
const VERTICE = /* glsl */ `
  attribute vec3 semilla;      // x: fase, y: velocidad, z: deriva lateral
  attribute vec2 variacion;    // x: tamaño, y: calidez del color
  uniform float uTiempo;
  uniform float uViento;
  uniform float uPixeles;
  varying float vVida;
  varying float vCalido;
  void main() {
    float t = fract(uTiempo * (0.16 + semilla.y * 0.16) + semilla.x);   // 0 = nace, 1 = se apaga
    float subida = t * (0.75 + semilla.y * 0.5);
    float oscila = sin(uTiempo * (1.2 + semilla.y * 2.0) + semilla.x * 40.0) * 0.045 * (0.4 + t);
    float x = (semilla.z * 0.62) * (0.12 + t) + oscila + uViento * t * t * 0.5;
    float y = -0.62 + subida;
    vVida = t;
    vCalido = variacion.y;
    gl_Position = vec4(x, y, 0.0, 1.0);
    float forma = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.7, 1.0, t));   // entra y sale suave
    gl_PointSize = (6.0 + variacion.x * 12.0) * forma * uPixeles;
  }
`;

const FRAGMENTO = /* glsl */ `
  precision mediump float;
  varying float vVida;
  varying float vCalido;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p);
    if (d > 0.5) discard;
    float nucleo = smoothstep(0.5, 0.0, d);
    // de amarillo (recién nacida) a naranja fuego #EC6A3D y a rojizo al apagarse
    vec3 amarillo = vec3(1.0, 0.62, 0.10);
    vec3 fuego = vec3(0.925, 0.416, 0.239);
    vec3 brasa = vec3(0.76, 0.25, 0.05);
    vec3 color = mix(mix(amarillo, fuego, smoothstep(0.0, 0.45, vVida + vCalido * 0.2)), brasa, smoothstep(0.55, 1.0, vVida));
    float alfa = nucleo * (1.0 - smoothstep(0.6, 1.0, vVida)) * 1.0;
    gl_FragColor = vec4(color * alfa, alfa);   // alfa premultiplicado
  }
`;

export default function Brasas({ cantidad = 70 }) {
  const caja = useRef(null);

  useEffect(() => {
    const el = caja.current;
    if (!el) return undefined;

    let renderer;
    try {
      renderer = new Renderer({ alpha: true, premultipliedAlpha: true, antialias: false, dpr: Math.min(window.devicePixelRatio || 1, 1.75) });
    } catch {
      return undefined; // sin WebGL: la fogata sigue funcionando igual
    }
    const gl = renderer.gl;
    if (!gl) return undefined;
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    el.appendChild(gl.canvas);
    gl.canvas.setAttribute("aria-hidden", "true");

    const semilla = new Float32Array(cantidad * 3);
    const variacion = new Float32Array(cantidad * 2);
    const posicion = new Float32Array(cantidad * 3); // ogl exige `position`; el shader no la usa
    for (let i = 0; i < cantidad; i++) {
      semilla.set([Math.random(), Math.random(), Math.random() * 2 - 1], i * 3);
      variacion.set([Math.random(), Math.random()], i * 2);
    }
    const geometria = new Geometry(gl, {
      position: { size: 3, data: posicion },
      semilla: { size: 3, data: semilla },
      variacion: { size: 2, data: variacion },
    });
    const programa = new Program(gl, {
      vertex: VERTICE,
      fragment: FRAGMENTO,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { uTiempo: { value: 0 }, uViento: { value: 0 }, uPixeles: { value: renderer.dpr } },
    });
    const chispas = new Mesh(gl, { mode: gl.POINTS, geometry: geometria, program: programa });

    function medir() {
      const { width, height } = el.getBoundingClientRect();
      if (width && height) renderer.setSize(width, height);
    }
    medir();
    const alCambiarTamano = new ResizeObserver(medir);
    alCambiarTamano.observe(el);

    // El viento sigue al puntero con retraso, para que se sienta como aire y no como un imán.
    let vientoObjetivo = 0;
    const alMoverPuntero = (ev) => { vientoObjetivo = (ev.clientX / window.innerWidth - 0.5) * 2; };
    window.addEventListener("pointermove", alMoverPuntero, { passive: true });

    let cuadro = 0;
    let visible = true;
    let ultimo = performance.now();
    let tiempo = 0;
    const pintar = (ahora) => {
      cuadro = 0;
      const dt = Math.min(0.05, (ahora - ultimo) / 1000);
      ultimo = ahora;
      tiempo += dt;
      programa.uniforms.uTiempo.value = tiempo;
      programa.uniforms.uViento.value += (vientoObjetivo - programa.uniforms.uViento.value) * Math.min(1, dt * 2);
      renderer.render({ scene: chispas });
      if (visible && !document.hidden) cuadro = requestAnimationFrame(pintar);
    };
    const arrancar = () => {
      if (cuadro || !visible || document.hidden) return;
      ultimo = performance.now();
      cuadro = requestAnimationFrame(pintar);
    };
    const observador = new IntersectionObserver((entradas) => {
      visible = entradas[0].isIntersecting;
      if (visible) arrancar();
    });
    observador.observe(el);
    document.addEventListener("visibilitychange", arrancar);
    arrancar();

    return () => {
      if (cuadro) cancelAnimationFrame(cuadro);
      observador.disconnect();
      alCambiarTamano.disconnect();
      window.removeEventListener("pointermove", alMoverPuntero);
      document.removeEventListener("visibilitychange", arrancar);
      gl.canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [cantidad]);

  return <div className="brasas" ref={caja} aria-hidden="true" />;
}
