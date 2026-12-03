import { useState } from "react";
import { Canasta as C, DATA as D, Formato as F } from "../lib/globals.js";
import { digitos, reducirMovimiento } from "../lib/util.js";
import "../demo-calculo.css";

const CBA = D.cba[D.periodos.length - 1];
const PERIODO = F.periodoLabel(D.ultimoPeriodo, true);
const MAX = 999;
const DIAS = 30;

/*
 * Edades y sexos representativos, con los mismos tramos que arma la herramienta (referencia.js, Cuadro 4):
 *   · Niñas y niños (6 a 9 años): tramo p7 («7 años», coeficiente 0,66), el más cercano al promedio
 *     de los tramos de 6 a 9 (0,64–0,69). Las filas p0..p9 son unisex: se cargan solo como «m».
 *   · Adultas y adultos: tramo a30 («30 a 45 años»), el adulto de referencia del INDEC
 *     (varón = 1,00; mujer = 0,77), repartido mitad mujeres y mitad varones, como los hogares tipo.
 *   · Mayores (65+): tramo a61 («61 a 75 años»), donde cae la mayoría de ese grupo,
 *     también mitad mujeres (0,67) y mitad varones (0,83).
 * La cuenta no se reimplementa: usa C.totales, C.costoMensual y C.costoPersonaDia, igual que Calcular.
 */
function armarSel({ ninios, adultos, mayores }) {
  const sel = {};
  if (ninios > 0) sel.p7m = ninios;
  const am = Math.floor(adultos / 2);
  if (am > 0) sel.a30m = am;
  if (adultos - am > 0) sel.a30v = adultos - am;
  const mm = Math.floor(mayores / 2);
  if (mm > 0) sel.a61m = mm;
  if (mayores - mm > 0) sel.a61v = mayores - mm;
  return sel;
}

const CONTADORES = [
  { clave: "ninios", etiqueta: "Niñas y niños", hint: "6 a 9 años", sumar: "Sumar una niña o un niño", quitar: "Quitar una niña o un niño" },
  { clave: "adultos", etiqueta: "Adultas y adultos", hint: "30 a 45 años", sumar: "Sumar una persona adulta", quitar: "Quitar una persona adulta" },
  { clave: "mayores", etiqueta: "Mayores", hint: "65 años o más", sumar: "Sumar una persona mayor", quitar: "Quitar una persona mayor" },
];

/** Contador con botones − / + y campo editable con teclado (como el Stepper de la herramienta). */
function Contador({ cfg, valor, onValor }) {
  const [txt, setTxt] = useState(null);
  const id = "demo-" + cfg.clave;
  const poner = (v) => onValor(Math.max(0, Math.min(MAX, Math.floor(Number(v)) || 0)));
  return (
    <div className="demo-contador">
      <div className="demo-contador-l">
        <label htmlFor={id}>{cfg.etiqueta}</label>
        <span className="demo-hint" id={id + "-hint"}>{cfg.hint}</span>
      </div>
      <div className="demo-stepper" role="group" aria-label={cfg.etiqueta}>
        <button type="button" aria-label={cfg.quitar} onClick={() => poner(valor - 1)}>−</button>
        <input
          id={id} type="text" inputMode="numeric" autoComplete="off" aria-describedby={id + "-hint"}
          value={txt === null ? String(valor) : txt}
          onFocus={(ev) => ev.target.select()}
          onChange={(ev) => { const d = digitos(ev.target.value, 3); setTxt(d); poner(d); }}
          onBlur={() => setTxt(null)}
        />
        <button type="button" aria-label={cfg.sumar} onClick={() => poner(valor + 1)}>+</button>
      </div>
    </div>
  );
}

/** Demo de la calculadora para la portada: no guarda nada ni pide datos de personas. */
export default function DemoCalculo() {
  const [grupo, setGrupo] = useState({ ninios: 20, adultos: 10, mayores: 4 });
  const calmo = reducirMovimiento();
  const t = C.totales(armarSel(grupo));
  const costo = C.costoMensual(CBA, t.ae, DIAS, 100);
  const porDia = C.costoPersonaDia(CBA, t.ae, t.personas, DIAS, 100);
  const hay = t.personas > 0;
  const costoTxt = F.pesos(costo);
  const diaTxt = F.pesos(porDia);
  const anima = calmo ? "" : " anima";

  return (
    <section className="sec" id="probalo" aria-labelledby="h-probalo">
      <div className="sec-in">
        <div className="panel-head">
          <p className="eyebrow">Probalo acá</p>
          <h2 id="h-probalo">Cuánto cuesta dar de comer, calculado acá mismo.</h2>
          <p>Mové las cantidades y mirá cómo cambia el costo mensual. Es una demo de la calculadora: no guarda nada y no pide datos de personas.</p>
        </div>
        <div className="demo-grid">
          <div className="panel">
            <h3>¿A cuántas personas dan de comer?</h3>
            {CONTADORES.map((cfg) => (
              <Contador key={cfg.clave} cfg={cfg} valor={grupo[cfg.clave]} onValor={(v) => setGrupo((g) => ({ ...g, [cfg.clave]: v }))} />
            ))}
            <p className="demo-nota">Para esta demo usamos edades representativas (7 años; 30 a 45; 61 a 75 para mayores), mitad mujeres y mitad varones. En la herramienta cargás cada edad y sexo.</p>
          </div>
          <div className="panel oscuro demo-resultado" aria-live="polite">
            {hay ? (
              <>
                <p className="demo-l">Costo mensual de referencia</p>
                <p className={"demo-num" + anima} key={costoTxt}>{costoTxt}</p>
                <p className="demo-sub">por mes · {DIAS} días · ración completa</p>
                <p className="demo-l">Por persona por día</p>
                <p className={"demo-num chico" + anima} key={diaTxt}>{diaTxt}</p>
                <p className="demo-sub">{F.num(t.personas, 0)} {t.personas === 1 ? "persona" : "personas"} · {F.num(t.ae, 2)} adultos equivalentes</p>
              </>
            ) : (
              <p className="demo-vacio">Sumá personas con los botones + o escribí la cantidad para ver el costo de referencia.</p>
            )}
            <a className="btn btn-acento btn-lg demo-cta" href="herramienta.html#calcular">Seguir en la herramienta <span className="flecha" aria-hidden="true">→</span></a>
          </div>
        </div>
        <p className="demo-fuente">Referencia con la canasta básica alimentaria del INDEC (Gran Buenos Aires, {PERIODO}). Fuente: INDEC, API de datos abiertos. Proyecto independiente, no afiliado al INDEC.</p>
      </div>
    </section>
  );
}
