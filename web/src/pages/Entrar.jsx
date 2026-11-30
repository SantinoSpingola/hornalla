import { useEffect, useState } from "react";
import { supabase, mensajeError } from "../lib/supabase.js";

export default function Entrar() {
  const [modo, setModo] = useState("entrar");
  const [mail, setMail] = useState("");
  const [clave, setClave] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    // Al volver del mail de recuperación la URL trae ?nueva=1 (y el ?code= que canjea supabase-js).
    const recuperando = new URLSearchParams(location.search).has("nueva");
    if (recuperando) setModo("nueva");
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, sesion) => {
      if (evento === "PASSWORD_RECOVERY") setModo("nueva");
      else if (evento === "SIGNED_IN" && sesion && !recuperando) location.assign("cuenta.html");
    });
    if (!recuperando) supabase.auth.getSession().then(({ data }) => { if (data.session) location.assign("cuenta.html"); });
    return () => subscription.unsubscribe();
  }, []);
  async function enviar(e) {
    e.preventDefault(); setAviso(""); setOcupado(true);
    try {
      if (!supabase) throw new Error("La cuenta no está disponible en este momento.");
      let resultado;
      if (modo === "entrar") resultado = await supabase.auth.signInWithPassword({ email: mail, password: clave });
      if (modo === "crear") resultado = await supabase.auth.signUp({ email: mail, password: clave, options: { emailRedirectTo: new URL("entrar.html", location.href).href } });
      if (modo === "recuperar") resultado = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: new URL("entrar.html?nueva=1", location.href).href });
      if (modo === "nueva") resultado = await supabase.auth.updateUser({ password: clave });
      if (resultado.error) throw resultado.error;
      if (modo === "entrar" || modo === "nueva" || (modo === "crear" && resultado.data.session)) location.assign("cuenta.html");
      else setAviso(modo === "crear" ? "Revisá tu mail para confirmar la cuenta." : "Revisá tu mail para cambiar la contraseña.");
    } catch (error) { setAviso(mensajeError(error)); } finally { setOcupado(false); }
  }
  function cambiar(m) { setModo(m); setAviso(""); setClave(""); }
  return <main className="cuenta-pagina cuenta-acceso">
    <a href="herramienta.html" className="cuenta-marca">Hornalla</a>
    <section className="cuenta-tarjeta">
      <h1>{ { entrar: "Iniciar sesión", crear: "Crear cuenta", recuperar: "Recuperar contraseña", nueva: "Nueva contraseña" }[modo]}</h1>
      <p>La cuenta es opcional. Sin cuenta, todo queda en este navegador. La base no guarda datos de quienes comen ni de quienes donan.</p>
      <form onSubmit={enviar} className="cuenta-formulario">
        {modo !== "nueva" && <label>Mail<input type="email" required autoComplete="email" value={mail} onChange={e => setMail(e.target.value)} /></label>}
        {modo !== "recuperar" && <label>Contraseña<input type="password" required minLength={modo === "entrar" ? undefined : 8} autoComplete={modo === "entrar" ? "current-password" : "new-password"} value={clave} onChange={e => setClave(e.target.value)} />{modo !== "entrar" && <small>Al menos 8 caracteres.</small>}</label>}
        <button className="cuenta-primario" disabled={ocupado}>{ocupado ? "Esperá…" : { entrar: "Entrar", crear: "Crear cuenta", recuperar: "Enviar mail", nueva: "Guardar contraseña" }[modo]}</button>
      </form>
      <p role="status" aria-live="polite">{aviso}</p>
      <div className="cuenta-acciones">
        {modo !== "entrar" && <button type="button" className="cuenta-enlace" onClick={() => cambiar("entrar")}>Iniciar sesión</button>}
        {modo === "entrar" && <><button type="button" className="cuenta-enlace" onClick={() => cambiar("crear")}>Crear cuenta</button><button type="button" className="cuenta-enlace" onClick={() => cambiar("recuperar")}>Olvidé mi contraseña</button></>}
        <a href="herramienta.html">Seguir sin cuenta</a>
      </div>
    </section>
  </main>;
}
