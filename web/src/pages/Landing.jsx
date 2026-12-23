import { lazy, Suspense, useEffect, useRef } from "react";
import { DATA as D, Formato as F } from "../lib/globals.js";
import { HREF_ALTA, MENSAJE_ALTA, ATRIBUTOS_NUEVA } from "../lib/contacto.js";
import { SiteHeader, SiteFooter } from "../components/SiteChrome.jsx";
import { ToastProvider, useCopiar } from "../components/Toast.jsx";
import Reveal from "../components/Reveal.jsx";
import DemoCalculo from "../components/DemoCalculo.jsx";
import VideoHerramientas from "../components/VideoHerramientas.jsx";
import { reducirMovimiento } from "../lib/util.js";
import { useProgresoLectura } from "../lib/movimiento.js";
import "../landing.css";

/* ───────── cifras con datos del INDEC (segundo plano: se citan, no encabezan) ───────── */
const LAST = D.periodos.length - 1;
const CBA = D.cba[LAST];
const SUBE = D.cbaVIA[LAST];
const PERIODO = F.periodoLabel(D.ultimoPeriodo, true);
const ORGS = (window.ORGANIZACIONES_DATA || {}).organizaciones || [];
const ORGS_VERIFICADAS = ORGS.filter((o) => o.verificada).length;

/**
 * El video (VP9 con transparencia) solo sirve en computadoras que no sean Safari: en celulares y en Safari se ignora
 * la transparencia y aparece un rectángulo blanco. Ahí va la misma animación en WebP.
 */
function videoConTransparencia() {
  const safari = /^((?!chrome|chromium|android|edg).)*safari/i.test(navigator.userAgent);
  return !safari && !window.matchMedia("(pointer: coarse), (max-width: 760px)").matches;
}
function permiteMovimiento() {
  const c = navigator.connection;
  return !(reducirMovimiento() || c?.saveData || ["slow-2g", "2g"].includes(c?.effectiveType));
}

/* Las brasas (WebGL) se bajan aparte y solo si el dispositivo y la persona lo permiten. */
const Brasas = lazy(() => import("../components/Brasas.jsx"));

/** La fogata de la marca, con sus brasas: ilumina la portada desde el piso. */
function Fogata() {
  const anima = permiteMovimiento();
  return (
    <div className="fuego" aria-hidden="true">
      {anima && <div className="fuego-brasas"><Suspense fallback={null}><Brasas cantidad={window.matchMedia("(pointer: coarse)").matches ? 45 : 90} /></Suspense></div>}
      {!anima ? <img src="/fogata-poster.png" alt="" />
        : videoConTransparencia() ? (
          <video autoPlay loop muted playsInline preload="metadata" poster="/fogata-poster.png" disablePictureInPicture>
            <source src="/fogata.webm" type="video/webm" />
          </video>
        ) : <img src="/fogata.webp" width="420" height="312" alt="" />}
    </div>
  );
}

/** La herramienta de verdad (capturas con datos inventados, ver scripts/capturas-landing.mjs). Se mueve apenas con el puntero. */
function Producto() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducirMovimiento() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return undefined;
    let cuadro = 0, x = 0, y = 0;
    const aplicar = () => { cuadro = 0; el.style.setProperty("--px", x.toFixed(3)); el.style.setProperty("--py", y.toFixed(3)); };
    const mover = (ev) => {
      x = ev.clientX / window.innerWidth - 0.5;
      y = Math.min(1, ev.clientY / window.innerHeight) - 0.5;
      if (!cuadro) cuadro = requestAnimationFrame(aplicar);
    };
    window.addEventListener("pointermove", mover, { passive: true });
    return () => { window.removeEventListener("pointermove", mover); if (cuadro) cancelAnimationFrame(cuadro); };
  }, []);
  return (
    <div className="producto" ref={ref}>
      <div className="producto-pc">
        <img src="/capturas/presupuesto-pc.webp" width="1920" height="1248" fetchPriority="high" alt="Pantalla de Presupuesto de Hornalla en una computadora: costo estimado, ingresos, gastos y saldo del mes, con datos de ejemplo." />
      </div>
      <div className="producto-celu">
        <div className="celu"><img className="celu-pantalla" src="/capturas/comidas-celu.webp" width="780" height="1688" alt="Pantalla de Comidas de Hornalla en un celular, con recetas de ejemplo." /></div>
      </div>
      <Fogata />
    </div>
  );
}

function Icono({ children }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const HECHOS = [
  { icono: <><path d="M20 12.500 12.500 20a1.500 1.500 0 0 1-2.100 0L4 13.600V4h9.600l6.400 6.400a1.500 1.500 0 0 1 0 2.100z" /><circle cx="8.500" cy="8.500" r="1.200" /></>, titulo: "Gratis de verdad", texto: "Sin versión paga ni publicidad." },
  { icono: <><rect x="7" y="2.500" width="10" height="19" rx="2.500" /><path d="M11 18.500h2" /></>, titulo: "Desde el celular", texto: "Sin instalar nada." },
  { icono: <><path d="M3 3l18 18M8.500 15.500a5 5 0 0 1 5.300-1.100M5 12a10 10 0 0 1 4.200-2.500M19 12a10 10 0 0 0-5.600-2.900M2 8.500A15 15 0 0 1 6 6M22 8.500A15 15 0 0 0 11 5" /><path d="M12 19h.01" /></>, titulo: "También sin conexión", texto: "Después de la primera visita." },
  { icono: <><path d="M12 3l7 3v5.500c0 4.300-2.900 7.900-7 9.500-4.100-1.600-7-5.200-7-9.500V6z" /><path d="M9 12l2.200 2.200L15.200 10" /></>, titulo: "Cero datos de personas", texto: "No pedimos ni un nombre." },
];

const HERRAMIENTAS = [
  { clase: "ancha", href: "herramienta.html#despensa", titulo: "Despensa", texto: "Anotás compras, donaciones y consumos. Siempre sabés qué hay y qué está por vencer.", img: "r-despensa", w: 921, h: 1223, alt: "Lista de alimentos de la despensa con cantidad y vencimiento." },
  { clase: "media", href: "herramienta.html#comidas", titulo: "Comidas", texto: "Tus recetas se ajustan a las personas, descuentan de la despensa y arman la lista de compras.", img: "r-recetas", w: 921, h: 896, alt: "Lista de recetas con sus ingredientes." },
  { href: "herramienta.html#presupuesto", titulo: "Presupuesto", texto: "Lo que entra, lo que sale y hasta cuándo alcanza lo reunido.", img: "r-presupuesto", w: 776, h: 794, alt: "Costo estimado, ingresos, gastos y saldo del mes." },
  { href: "herramienta.html#raciones", titulo: "Raciones", texto: "Cuántas servís por día y cuánto cuesta cada una. Solo cantidades, sin nombres.", img: "r-raciones", w: 921, h: 894, alt: "Raciones servidas por día." },
  { href: "herramienta.html#compartir", titulo: "Compartir", texto: "Una página con QR, un afiche y un pedido con tus números, listo para WhatsApp.", img: "r-compartir", w: 767, h: 582, alt: "Botones para imprimir el afiche, descargar la tarjeta y copiar el mensaje." },
];

/** A quién ayuda y cómo, antes de hablar de datos. */
const PARA_QUIEN = [
  { titulo: "Comedores", texto: "El costo del mes sale en segundos. El tiempo que no va en planillas, va en la gente que come." },
  { titulo: "Merenderos y ollas", texto: "Organizá el presupuesto, el inventario y las comidas, y prepará un pedido para WhatsApp." },
  { titulo: "Bancos de alimentos", texto: "Números claros para coordinar y rendir cuentas, sin repetir las mismas tareas cada mes." },
  { titulo: "Quien quiere ayudar", texto: "Ve, en alimentos y días de comida, qué logra su aporte y elige dónde ayudar." },
];

const PRINCIPIOS = [
  { titulo: "Las organizaciones, primero", texto: "Ellas son quienes dan de comer. Hornalla es una herramienta a su servicio, no la protagonista." },
  { titulo: "Datos que se pueden comprobar", texto: "Cada número sale de datos públicos y se puede verificar. Digo los límites antes de que alguien los marque." },
  { titulo: "Cero datos de las personas", texto: "No pido ni guardo nombres de quienes comen ni de quienes donan. Sin fotos, y nunca de niñas y niños." },
  { titulo: "Gratis y sin letra chica", texto: "Sin publicidad, sin registro obligatorio, sin versión paga. Lo que cargás queda en tu dispositivo; si creás una cuenta, también en la nube." },
  { titulo: "Neutral con todas", texto: "Comedores de iglesias, de organizaciones sociales, de vecinos o de ONG: se ofrece igual a todas." },
];

const INCLUYE = [
  "Calculadora de costo mensual por edad y sexo", "Presupuesto del mes", "Despensa con vencimientos", "Recetas y lista de compras",
  "Registro de raciones y costo por ración", "Pedido para compartir por WhatsApp", "Página para donantes con enlace, QR y afiche",
  "Copia de seguridad de tus datos", "Cuenta opcional para usarla en varios dispositivos y con tu equipo", "Un lugar en el mapa, si querés y con tu consentimiento",
];
const NO_HACEMOS = [
  { titulo: "No recibimos ni procesamos donaciones", texto: "Las transferencias van directo de quien dona a la cuenta de la organización." },
  { titulo: "No pedimos datos personales", texto: "Sin cookies ni analíticas. La cuenta opcional solo pide un mail; la base no guarda datos de quienes comen ni de quienes donan." },
  { titulo: "No verificamos a las organizaciones desde la herramienta", texto: "Solo en el mapa hay una verificación hecha por una persona, y lo decimos." },
  { titulo: "No somos una guía nutricional", texto: "La canasta es una referencia estadística, no un menú." },
  { titulo: "Hoy solo usamos valores del Gran Buenos Aires", texto: "El INDEC no publica en su API la canasta de otras regiones: en el resto del país el costo es una referencia." },
];

const AYUDAR = [
  { titulo: "Elegí organizaciones verificadas", texto: "En el mapa, el botón «Cómo donar» solo aparece donde una persona revisó a la organización y a su cuenta." },
  { titulo: "Comprobá el titular", texto: "Antes de confirmar una transferencia, tu banco te muestra el titular de la cuenta. Tiene que coincidir con el que figura en Hornalla." },
  { titulo: "Ayudá también sin dinero", texto: "Alimentos, tiempo como voluntaria o voluntario, ropa o útiles: cada organización cuenta qué necesita hoy." },
];

function BotonesAlta() {
  const copiar = useCopiar();
  return (
    <>
      {HREF_ALTA && <a className="btn btn-ghost btn-lg" href={HREF_ALTA} {...ATRIBUTOS_NUEVA}>Sumá tu organización</a>}
      {!HREF_ALTA && <button type="button" className="btn btn-ghost btn-lg" onClick={() => copiar(MENSAJE_ALTA, "Mensaje copiado. Pegalo en un mail o en WhatsApp.")}>Copiar mensaje de alta</button>}
    </>
  );
}

/** Título de sección con una bajada opcional. */
function Titulo({ id, children, bajada }) {
  return <Reveal className="titulo"><h2 id={id}>{children}</h2>{bajada && <p>{bajada}</p>}</Reveal>;
}
function Columnas({ items }) {
  return <Reveal className={"columnas de-" + items.length}>{items.map((x) => <div key={x.titulo}><h3>{x.titulo}</h3><p>{x.texto}</p></div>)}</Reveal>;
}

export default function Landing() {
  const refProgreso = useProgresoLectura();
  return (
    <ToastProvider>
      <div className="progreso" ref={refProgreso} aria-hidden="true" />
      <a className="skip" href="#principal">Saltar al contenido</a>
      <div className="pagina landing">
        <SiteHeader />

        <main id="principal">
          {/* ═════════ PORTADA: qué es, para quién, y la herramienta a la vista ═════════ */}
          <section className="portada" aria-labelledby="h-hero">
            <div className="portada-in">
              <div className="portada-texto">
                <h1 id="h-hero">La tecnología y la IA, al servicio de <em>los que ayudan.</em></h1>
                <p>Hornalla les saca de encima el trabajo de escritorio a <strong>comedores, merenderos y ollas populares</strong>, para que ese tiempo vaya a la gente.</p>
                <div className="hero-cta">
                  <a className="btn btn-acento btn-lg" href="herramienta.html">Usar la herramienta gratis</a>
                  <a className="btn btn-ghost btn-lg" href="#como">Ver cómo funciona</a>
                </div>
              </div>
              <Producto />
            </div>
          </section>

          <ul className="hechos">
            {HECHOS.map((h) => <li key={h.titulo}><Icono>{h.icono}</Icono><div><strong>{h.titulo}</strong><span>{h.texto}</span></div></li>)}
          </ul>

          {/* ═════════ CÓMO FUNCIONA: el video ═════════ */}
          <section className="sec" id="como" aria-labelledby="h-como">
            <div className="sec-in">
              <VideoHerramientas>
                <Titulo id="h-como" bajada="Te muestro cada herramienta en uso. Tocá una para ir directo a esa parte.">Así funciona, en 50 segundos.</Titulo>
              </VideoHerramientas>
            </div>
          </section>

          {/* ═════════ HERRAMIENTAS ═════════ */}
          <section className="sec papel" id="que-hacemos" aria-labelledby="h-hacemos">
            <div className="sec-in">
              <Titulo id="h-hacemos" bajada="Cada parte se conecta con las otras: lo que cocinás se descuenta de lo que hay, y lo que falta va a la lista de compras.">Lo repetitivo, resuelto por la tecnología.</Titulo>
              <div className="bento">
                {HERRAMIENTAS.map((h, i) => (
                  <Reveal key={h.titulo} className={"pieza " + (h.clase || "")} delay={i % 3}>
                    <a href={h.href}>
                      <h3>{h.titulo}<span className="flecha" aria-hidden="true">→</span></h3>
                      <p>{h.texto}</p>
                      <div className="pieza-img"><img src={`/capturas/${h.img}.webp`} width={h.w} height={h.h} loading="lazy" alt={h.alt} /></div>
                    </a>
                  </Reveal>
                ))}
              </div>
              <p className="aclaracion">Pantallas reales de la herramienta, con datos de ejemplo. Para pedir ayuda podés copiar tus números en una IA externa y revisar el borrador: es opcional y Hornalla no envía nada.</p>
            </div>
          </section>

          {/* ═════════ PROBALO ACÁ ═════════ */}
          <Reveal>
            <DemoCalculo />
          </Reveal>

          {/* ═════════ A QUIÉN AYUDA Y CÓMO ═════════ */}
          <section className="sec papel" id="para-quien" aria-labelledby="h-paraquien">
            <div className="sec-in">
              <Titulo id="h-paraquien">Para que el tiempo vaya a la gente.</Titulo>
              <Columnas items={PARA_QUIEN} />
            </div>
          </section>

          {/* ═════════ QUIÉN SOY Y POR QUÉ ═════════ */}
          <section className="sec" id="quienes" aria-labelledby="h-quienes">
            <div className="sec-in">
              <Titulo id="h-quienes">Un proyecto de una sola persona, hecho para ser útil.</Titulo>
              <div className="split">
                <Reveal className="prose">
                  <p className="big">Me llamo Santino Spingola y hago Hornalla por mi cuenta, de forma independiente y gratuita.</p>
                  <p>Creo que la tecnología puede ayudar a las organizaciones a dedicar menos tiempo a tareas repetitivas y más tiempo a la gente.</p>
                  <p>Eso es lo que más me llama de esto: <strong>que las cuentas no le quiten tiempo a la comida</strong>. Quiero ayudar de la forma más concreta que sé, que es hacer herramientas que funcionen, se puedan comprobar y respeten a las personas.</p>
                  <p>No soy un organismo del Estado ni estoy afiliado al INDEC: uso los datos abiertos que el INDEC publica en su API y los traduzco en algo que sirva el lunes a la mañana. No cobro, no vendo publicidad ni pido datos personales.</p>
                  <p>Tampoco soy quien da de comer: eso lo hacen las organizaciones, todos los días. Mi parte es sacarles de encima el trabajo de escritorio (la despensa, las recetas, las cuentas del mes) para que les quede más tiempo para la gente. Y cuando necesitan pedir ayuda, Hornalla les arma un texto con sus números, listo para compartir. <strong>Nada sale solo: lo envían ellas, si quieren y como quieren.</strong></p>
                </Reveal>
                <Reveal delay={1}>
                  <ul className="principios">
                    {PRINCIPIOS.map((x) => <li key={x.titulo}><h3>{x.titulo}</h3><p>{x.texto}</p></li>)}
                  </ul>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ═════════ SERVICIO GRATUITO ═════════ */}
          <section className="sec papel" id="gratis" aria-labelledby="h-gratis">
            <div className="sec-in">
              <Titulo id="h-gratis" bajada="Preferimos decir los límites desde el principio.">Qué incluye y qué no hacemos.</Titulo>
              <div className="limites">
                <Reveal className="limites-si">
                  <h3>Incluye, gratis</h3>
                  <ul>{INCLUYE.map((x) => <li key={x}>{x}</li>)}</ul>
                </Reveal>
                <Reveal className="limites-no" delay={1}>
                  <h3>No hacemos</h3>
                  <ul>{NO_HACEMOS.map((x) => <li key={x.titulo}><strong>{x.titulo}</strong><span>{x.texto}</span></li>)}</ul>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ═════════ MAPA ═════════ */}
          <section className="banda-mapa" id="en-el-mapa" aria-labelledby="h-mapa">
            <div className="panel-in">
              <div className="split">
                <Reveal>
                  <h2 id="h-mapa">Encontrá dónde y cómo ayudar.</h2>
                  <p>Cada organización aparece solo si lo pide y lo autoriza, y elige qué datos mostrar: dirección y contacto son opcionales. El alias para donar dinero solo se muestra en organizaciones que una persona verificó.</p>
                  <div className="hero-cta">
                    <a className="btn btn-acento btn-lg" href="mapa.html">Ver el mapa</a>
                    <BotonesAlta />
                  </div>
                </Reveal>
                {ORGS.length ? (
                  <Reveal className="map-counter" delay={1}>
                    <div className="row-c"><span className="l">Organizaciones en el mapa</span><span className="v">{ORGS.length}</span></div>
                    <div className="row-c"><span className="l">Verificadas por una persona</span><span className="v">{ORGS_VERIFICADAS}</span></div>
                    <p className="nota">Cada una se sumó con su consentimiento por escrito.</p>
                  </Reveal>
                ) : (
                  <Reveal className="sumarse" delay={1}>
                    <h3>Cómo se suma una organización</h3>
                    <ol>
                      <li><strong>Nos escribe</strong><span>Hablamos y sacamos las dudas.</span></li>
                      <li><strong>Acordamos qué mostrar</strong><span>Ella decide qué datos se ven.</span></li>
                      <li><strong>Lo autoriza por escrito</strong><span>Puede cambiarlo o darse de baja cuando quiera.</span></li>
                    </ol>
                    <p>El mapa recién empieza y está vacío a propósito: no copiamos listados de otros sitios.</p>
                  </Reveal>
                )}
              </div>
            </div>
          </section>

          {/* ═════════ QUIERO AYUDAR ═════════ */}
          <section className="sec" id="ayudar" aria-labelledby="h-ayudar">
            <div className="sec-in">
              <Titulo id="h-ayudar" bajada="Donar es más fácil cuando sabés a quién le llega tu aporte.">Cómo ayudar sin que te estafen.</Titulo>
              <Columnas items={AYUDAR} />
              <Reveal className="contexto">
                <aside aria-label="Contexto de precios">
                  <span className="v">{F.pesos(CBA)}</span>
                  <p>cuesta hoy alimentar a un adulto por mes, según la canasta básica alimentaria del INDEC ({PERIODO}): <strong>{F.num(SUBE, 0)} %</strong> más que hace un año.</p>
                  <p className="src">Fuente: INDEC, API de datos abiertos. Gran Buenos Aires.</p>
                </aside>
                <p className="contexto-aviso"><strong>Si algo no te cierra, no transfieras.</strong> Hornalla no recibe, procesa ni garantiza donaciones, y una verificación humana no es una garantía absoluta.</p>
              </Reveal>
            </div>
          </section>

          {/* ═════════ PREGUNTAS ═════════ */}
          <section className="sec papel" id="preguntas" aria-labelledby="h-faq">
            <div className="sec-in preguntas">
              <Titulo id="h-faq">Lo que más nos preguntan.</Titulo>
              <Reveal className="faq">
                <details><summary>¿Cuesta algo usar Hornalla?</summary><p>No. Es gratis, sin registro obligatorio y sin publicidad.</p></details>
                <details><summary>¿Hornalla usa IA?</summary><p>Hornalla no tiene IA propia y no envía tus datos a ninguna IA. Lo que hace: cuando armás tu página, te prepara un pedido con tus números reales para que lo pegues en la IA que uses (ChatGPT, Gemini, Claude…) y te dé un borrador. Lo que la IA devuelva lo revisás y lo decidís vos.</p></details>
                <details><summary>¿Qué pasa con los datos que cargo?</summary><p>Sin cuenta, quedan solo en tu navegador, en tu dispositivo: por eso conviene descargar una <strong>copia de seguridad</strong> desde la sección Compartir de la herramienta. Si querés, creá una cuenta gratis para usar tus datos en varios dispositivos y con tu equipo; la base no guarda datos de quienes comen ni de quienes donan.</p></details>
                <details><summary>¿Hornalla recibe donaciones?</summary><p>No. Hornalla <strong>no recibe, procesa ni verifica donaciones</strong>: las transferencias van directo de quien dona a la cuenta de la organización.</p></details>
                <details><summary>¿Es un servicio oficial?</summary><p>No. Es un proyecto independiente de una persona: no es del INDEC ni de ningún organismo. Usa los datos abiertos que el INDEC publica en su API, y los resultados coinciden con los de los hogares tipo que ese organismo difunde.</p></details>
                <details><summary>¿De dónde salen los números?</summary><p>De la canasta básica alimentaria del INDEC para el Gran Buenos Aires, la tabla de adultos equivalentes del INDEC y los precios promedio de la API del INDEC. Se actualizan con cada nuevo índice mensual.</p></details>
                <details><summary>¿Sirve para mi provincia?</summary><p>Sí, con una aclaración: el valor de la canasta disponible es el del Gran Buenos Aires, así que en otras regiones el costo es una referencia. Comprar al por mayor o recibir donaciones en especie también lo cambia.</p></details>
                <details><summary>¿Cómo sumo mi organización al mapa?</summary><p>Escribinos con el botón «Sumá tu organización». Hablamos con vos, acordamos qué datos mostrar y registramos tu consentimiento por escrito. Podés pedir cambios o la baja cuando quieras.</p></details>
              </Reveal>
            </div>
          </section>

          {/* Cierre */}
          <section className="cierre" aria-labelledby="h-cta">
            <div className="cierre-in">
              <div>
                <h2 id="h-cta">Probá la herramienta. Son cinco minutos.</h2>
                <p>Cargá a tu grupo y mirá cuánto cuesta alimentarlo este mes.</p>
              </div>
              <div className="hero-cta"><a className="btn btn-tinta btn-lg" href="herramienta.html">Usar la herramienta gratis</a></div>
            </div>
          </section>
        </main>

        <SiteFooter />
      </div>
    </ToastProvider>
  );
}
