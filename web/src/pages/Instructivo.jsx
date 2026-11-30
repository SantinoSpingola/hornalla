import { Canasta as C, DATA as D, Formato as F } from "../lib/globals.js";
import { esWeb } from "../lib/util.js";

const LAST = D.periodos.length - 1;
const MES = F.periodoLabel(D.ultimoPeriodo, true);

// Ejemplo para la referencia de costos: el hogar de 5 personas que publica el INDEC (tercer hogar tipo).
function ejemplo() {
  const h = C.hogaresEjemplo[2], sel = {};
  Object.keys(h.miembros).forEach((id) => {
    ["m", "v"].forEach((s) => { const n = h.miembros[id][s]; if (n) { const k = id + (C.esUnisex(id) ? "m" : s); sel[k] = (sel[k] || 0) + n; } });
  });
  const t = C.totales(sel);
  return { costo: F.pesos(C.costoMensual(D.cba[LAST], t.ae, 30, 100)) };
}

export default function Instructivo() {
  const ex = ejemplo();
  const url = esWeb() ? location.origin + location.pathname.replace(/instructivo(\.html)?$/, "") + "herramienta.html" : "(la dirección donde esté publicada)";
  return (
    <div className="pagina pagina-simple">
    <main className="sheet">
      <p className="no-print" style={{ marginBottom: 24 }}><a href="herramienta.html">← Volver a la herramienta</a> · <button type="button" className="btn btn-sm" onClick={() => window.print()}>Imprimir</button></p>
      <p className="small muted">Hornalla · herramienta gratuita</p>
      <h1 style={{ marginTop: 8 }}>Organizá tu comedor en 5 pasos</h1>
      <p className="sub">Para comedores, merenderos, ollas populares y organizaciones. Trabaja con lo que ustedes anotan: lo que tienen, lo que cocinan y lo que entra y sale. No pide datos de quienes comen ni de quienes donan. Sin cuenta, lo que cargás queda solo en tu navegador.</p>

      <ol className="steps">
        <li><div><b>Entrá a la herramienta</b>Desde el celular o la computadora: <strong>{url}</strong>. Si tu celular lo ofrece, tocá «Instalar Hornalla» y queda como una app, que abre directo en la herramienta y funciona sin internet. No hace falta registrarse. Si querés, creá una cuenta gratis para usar tus datos en varios dispositivos y con tu equipo; la base no guarda datos de quienes comen ni de quienes donan.</div></li>
        <li><div><b>Anotá lo que tienen (sección «Despensa»)</b>Cada compra o donación que entra y cada consumo que sale, con el nombre del alimento y la cantidad. Si querés, la fecha de vencimiento y lo que vale lo donado. Así siempre sabés qué hay.</div></li>
        <li><div><b>Cargá lo que cocinan (sección «Comidas»)</b>Guardá tus recetas con tus cantidades. Cuando anotás que cocinaron para cierta cantidad de personas, la herramienta ajusta los ingredientes, los descuenta de la despensa y arma la lista de lo que falta comprar.</div></li>
        <li><div><b>Llevá las cuentas del mes (secciones «Presupuesto» y «Raciones»)</b>En Presupuesto anotás lo que entra y lo que sale. En Raciones, cuántas se sirvieron cada día: solo cantidades, nunca nombres. Con eso ves cuánto les cuesta de verdad cada ración.</div></li>
        <li><div><b>Pedí ayuda (sección «Compartir»)</b>Armás una página con enlace y QR para quien quiera ayudar, un afiche para imprimir y un mensaje para WhatsApp. Si querés, un texto con tus números para pegar en la IA que uses: lo revisás y lo mandás vos.</div></li>
      </ol>

      <div className="card example">
        <p className="small"><strong>Opcional: una referencia de costos (sección «Calcular»).</strong> Si te sirve como punto de comparación o para pedir ayuda, cargás cuántas personas comen, por edad, y la herramienta estima cuánto costaría alimentarlas con la canasta básica alimentaria del INDEC.</p>
        <p className="small muted" style={{ marginTop: 8 }}>Por ejemplo, un hogar de 5 personas (dos adultos de 30 años y tres chicos de 1, 3 y 5) daría como referencia</p>
        <p className="hero-num">{ex.costo} por mes</p>
        <p className="xs muted" style={{ marginTop: 8 }}>Es una estimación con precios promedio del Gran Buenos Aires ({MES}), <strong>no lo que gasta tu comedor</strong>: lo real es lo que anotás en Despensa y Presupuesto.</p>
      </div>

      <div className="callout warn" style={{ marginTop: 24 }}>
        <strong>Tené en cuenta</strong>
        <ul style={{ margin: "8px 0 0", paddingLeft: 20, display: "grid", gap: 4 }}>
          <li>Sin cuenta, tus datos están <strong>solo en tu navegador</strong>: descargá una copia de seguridad seguido (sección «Compartir»), sobre todo si cambiás de celular. Con cuenta, también quedan guardados en la nube.</li>
          <li>Las recetas y cantidades son las de ustedes. <strong>No es un menú ni una guía nutricional:</strong> para eso, consultá a un/a nutricionista.</li>
          <li>Hornalla <strong>no recibe ni verifica donaciones</strong>: las transferencias van directo a la cuenta de tu organización.</li>
          <li>La referencia de costos usa valores del <strong>Gran Buenos Aires</strong>. En otras zonas, y si compran al por mayor o reciben donaciones, cambia.</li>
        </ul>
      </div>

      <p className="xs muted" style={{ marginTop: 24, paddingTop: 16, borderTop: "1px solid var(--line)" }}>Proyecto independiente y gratuito: no es oficial ni está afiliado al INDEC ni a ningún organismo. La referencia de costos usa datos públicos del INDEC (canasta básica alimentaria, Gran Buenos Aires, {MES}; tabla de adultos equivalentes, Metodología N° 22). Si algo no te sirve o está mal, avisá y se corrige.</p>
    </main>
    </div>
  );
}
