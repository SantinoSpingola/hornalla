import { useCallback, useEffect, useState } from "react";
import { useSesion } from "../hooks/useSesion.js";
import { supabase, mensajeError } from "../lib/supabase.js";
import { organizacionActiva, fijarOrganizacionActiva } from "../lib/organizacionActiva.js";
import { vincular, desvincular, resumenLocal, resumenRemoto } from "../lib/sincronizar.js";
import Logo from "../components/Logo.jsx";

const roles = { admin: "Administración", editor: "Edición", lectura: "Lectura" };
const CLAVE_DUENO = "hornalla:dueno-local";
function leerDueno() {
  try { const v = JSON.parse(window.localStorage.getItem(CLAVE_DUENO) || "null"); return v && (v.usuarioId || v.orgId) ? v : null; } catch { return null; }
}
function guardarDueno(v) {
  try {
    if (v) window.localStorage.setItem(CLAVE_DUENO, JSON.stringify(v));
    else window.localStorage.removeItem(CLAVE_DUENO);
  } catch { /* modo privado: queda en memoria */ }
}
function cantidad(resumen) {
  if (typeof resumen === "number") return resumen;
  if (!resumen || typeof resumen !== "object") return 0;
  if (typeof resumen.total === "number") return resumen.total;
  return Object.values(resumen).reduce((s, v) => s + (typeof v === "number" ? v : 0), 0);
}
function SelectRol({ value, onChange, label }) {
  return <label className="field">{label}<select className="select" value={value} onChange={onChange}>{Object.entries(roles).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}</select></label>;
}
export default function Cuenta() {
  const { usuario, cargando } = useSesion();
  const [orgs, setOrgs] = useState([]); const [seleccion, setSeleccion] = useState("");
  const [equipo, setEquipo] = useState([]); const [invitaciones, setInvitaciones] = useState([]);
  const [apodo, setApodo] = useState(""); const [nombre, setNombre] = useState(""); const [codigo, setCodigo] = useState("");
  const [rolInv, setRolInv] = useState("editor"); const [confirmacion, setConfirmacion] = useState("");
  const [borrarLocal, setBorrarLocal] = useState(false); const [eleccion, setEleccion] = useState(null);
  const [aviso, setAviso] = useState(""); const [ocupado, setOcupado] = useState(false);
  const org = orgs.find(o => o.org_id === seleccion);
  const deOtra = Boolean(eleccion && (eleccion.deOtraOrg || eleccion.deOtraCuenta));
  const cargar = useCallback(async () => {
    const [m, p] = await Promise.all([
      supabase.from("miembros").select("org_id, rol, organizaciones(id, nombre)").eq("usuario_id", usuario.id),
      supabase.from("perfiles").select("apodo").eq("id", usuario.id).maybeSingle(),
    ]);
    if (m.error) throw m.error; if (p.error) throw p.error;
    setOrgs(m.data || []); setApodo(p.data?.apodo || "");
    setSeleccion(anterior => m.data?.some(o => o.org_id === anterior) ? anterior : (m.data?.[0]?.org_id || ""));
  }, [usuario?.id]);
  useEffect(() => {
    if (!cargando && !usuario) location.replace("entrar.html");
    if (usuario) cargar().catch(e => setAviso(mensajeError(e)));
  }, [cargando, usuario?.id, cargar]);
  const cargarEquipo = useCallback(async () => {
    if (!org || org.rol !== "admin") { setEquipo([]); setInvitaciones([]); return; }
    const [m, i] = await Promise.all([
      supabase.from("miembros").select("usuario_id, rol").eq("org_id", org.org_id),
      supabase.from("invitaciones").select("id, codigo, rol, usos, usos_max, vence_en").eq("org_id", org.org_id).order("vence_en", { ascending: false }),
    ]);
    if (m.error) throw m.error; if (i.error) throw i.error;
    const ids = (m.data || []).map(x => x.usuario_id);
    const p = ids.length ? await supabase.from("perfiles").select("id, apodo").in("id", ids) : { data: [] };
    if (p.error) throw p.error;
    setEquipo((m.data || []).map(x => ({ ...x, apodo: p.data?.find(y => y.id === x.usuario_id)?.apodo })));
    setInvitaciones(i.data || []);
  }, [org?.org_id, org?.rol]);
  useEffect(() => { cargarEquipo().catch(e => setAviso(mensajeError(e))); }, [cargarEquipo]);
  async function ejecutar(fn, mensaje = "") {
    setAviso(""); setOcupado(true);
    try { await fn(); if (mensaje) setAviso(mensaje); } catch (e) { setAviso(mensajeError(e)); } finally { setOcupado(false); }
  }
  async function rpc(nombreRpc, args) { const r = await supabase.rpc(nombreRpc, args); if (r.error) throw r.error; return r.data; }
  async function desvincularSiActiva(id, borrar = false) {
    if (!id || organizacionActiva()?.orgId === id) {
      await desvincular({ borrarLocal: borrar });
      if (borrar) guardarDueno(null);
      fijarOrganizacionActiva(null);
    }
  }
  async function usar(o) {
    const [local, remoto] = await Promise.all([resumenLocal(), resumenRemoto(o.org_id)]);
    const l = cantidad(local), r = cantidad(remoto);
    const dueno = leerDueno();
    const activa = organizacionActiva();
    const deOtraOrg = Boolean(l && ((dueno?.orgId && dueno.orgId !== o.org_id) || (activa?.orgId && activa.orgId !== o.org_id)));
    const deOtraCuenta = Boolean(l && ((dueno?.usuarioId && dueno.usuarioId !== usuario.id) || (activa?.usuarioId && activa.usuarioId !== usuario.id)));
    if (o.rol === "lectura") {
      // Con lectura nunca se sube: siempre se usan los de la nube (con copia local antes).
      if (l > 0) setEleccion({ org: o, local: l, remoto: r, deOtraOrg, deOtraCuenta, soloBajar: true });
      else await aplicar(o, "bajar");
      return;
    }
    if (l && (r || deOtraOrg || deOtraCuenta)) setEleccion({ org: o, local: l, remoto: r, deOtraOrg, deOtraCuenta });
    else await aplicar(o, r ? "bajar" : "subir");
  }
  async function aplicar(o, modo) {
    const r = await vincular(o.org_id, modo);
    if (!r || !r.ok) throw new Error((r && r.error) || "No se pudo vincular este dispositivo.");
    guardarDueno({ usuarioId: usuario.id, orgId: o.org_id });
    fijarOrganizacionActiva({ orgId: o.org_id, usuarioId: usuario.id, nombre: o.organizaciones?.nombre, rol: o.rol });
    location.assign("herramienta.html");
  }
  if (cargando || !usuario) return <main className="cuenta-pagina"><p>Abriendo tu cuenta…</p></main>;
  return <main className="cuenta-pagina">
    <header className="cuenta-cabecera"><Logo href="herramienta.html" label="Hornalla, volver a la herramienta" /><a className="btn btn-sm" href="herramienta.html">Volver a la herramienta</a></header>
    <h1>Mi cuenta</h1><p>Administrá tus organizaciones y este dispositivo.</p>
    <p role="status" aria-live="polite" className="callout cuenta-aviso">{aviso}</p>
    <section className="cuenta-tarjeta card"><h2>Tus organizaciones</h2>
      {orgs.length === 0 ? <p>Todavía no pertenecés a ninguna organización.</p> : <ul className="cuenta-lista">{orgs.map(o => <li key={o.org_id}><div><strong>{o.organizaciones?.nombre}</strong><br /><span>{roles[o.rol]}{organizacionActiva()?.orgId === o.org_id ? " · En este dispositivo" : ""}</span></div><div className="cuenta-acciones"><button className="btn btn-sm" disabled={ocupado} onClick={() => ejecutar(() => usar(o))}>Usar en este dispositivo</button><button className="btn btn-sm" onClick={() => { setSeleccion(o.org_id); setConfirmacion(""); }}>Administrar</button></div></li>)}</ul>}
      {eleccion && <div className="cuenta-recuadro"><h3>¿Qué datos querés usar?</h3><p>Hay {eleccion.local} registros en este dispositivo y {eleccion.remoto} en la nube. Si elegís los de la nube, primero se descarga una copia de los datos de este dispositivo.</p>{deOtra && <p className="cuenta-alerta">{eleccion.deOtraCuenta ? "Los datos de este dispositivo parecen ser de otra cuenta." : "Los datos de este dispositivo parecen ser de otra organización."}{eleccion.deOtraCuenta && eleccion.deOtraOrg ? " También son de otra organización." : ""} Si elegís subirlos, se van a copiar a {eleccion.org.organizaciones?.nombre}. Revisá que sean los que querés antes de seguir.</p>}{eleccion.soloBajar && <p className="cuenta-alerta">Con rol de lectura solo podés usar los datos de la nube. Antes se descarga una copia de los de este dispositivo.</p>}<div className="cuenta-acciones">{!eleccion.soloBajar && <button className="btn btn-sm" disabled={ocupado} onClick={() => ejecutar(() => aplicar(eleccion.org, "combinar"))}>Combinar</button>}<button className="btn btn-sm" disabled={ocupado} onClick={() => ejecutar(() => aplicar(eleccion.org, "bajar"))}>Usar los de la nube</button>{!eleccion.soloBajar && <button className="btn btn-sm" disabled={ocupado} onClick={() => ejecutar(() => aplicar(eleccion.org, "subir"))}>Subir los de este dispositivo</button>}<button className="btn btn-quiet btn-sm" onClick={() => setEleccion(null)}>Cancelar</button></div></div>}
      <div className="cuenta-columnas"><form onSubmit={e => { e.preventDefault(); ejecutar(async () => { await rpc("crear_organizacion", { p_nombre: nombre.trim() }); setNombre(""); await cargar(); }, "Organización creada."); }}><h3>Crear organización</h3><label className="field">Nombre<input className="input" required maxLength={60} value={nombre} onChange={e => setNombre(e.target.value)} /></label><button className="btn btn-primary" disabled={ocupado}>Crear</button></form>
      <form onSubmit={e => { e.preventDefault(); ejecutar(async () => { await rpc("unirse_con_codigo", { p_codigo: codigo }); setCodigo(""); await cargar(); }, "Te uniste a la organización."); }}><h3>Unirme con un código</h3><label className="field">Código de invitación<input className="input" required value={codigo} onChange={e => setCodigo(e.target.value)} /></label><button className="btn" disabled={ocupado}>Unirme</button></form></div>
    </section>
    {org && <section className="cuenta-tarjeta card"><h2>{org.organizaciones?.nombre}</h2><p>Tu rol: {roles[org.rol]}.</p>
      {org.rol === "admin" && <><h3>Equipo</h3><ul className="cuenta-lista">{equipo.map(m => <li key={m.usuario_id}><strong>{m.apodo || "Sin apodo"}{m.usuario_id === usuario.id ? " (vos)" : ""}</strong><SelectRol label="Rol" value={m.rol} onChange={e => { const nuevoRol = e.target.value; ejecutar(async () => { const r = await supabase.from("miembros").update({ rol: nuevoRol }).eq("org_id", org.org_id).eq("usuario_id", m.usuario_id); if (r.error) throw r.error; const activa = organizacionActiva(); if (m.usuario_id === usuario.id && activa?.orgId === org.org_id) fijarOrganizacionActiva({ ...activa, rol: nuevoRol }); await cargar(); await cargarEquipo(); }, "Rol actualizado."); }} /><button className="btn btn-sm" disabled={ocupado} onClick={() => { if (window.confirm("¿Querés sacar a esta persona de la organización?")) ejecutar(async () => { const r = await supabase.from("miembros").delete().eq("org_id", org.org_id).eq("usuario_id", m.usuario_id); if (r.error) throw r.error; if (m.usuario_id === usuario.id) await desvincularSiActiva(org.org_id); await cargar(); await cargarEquipo(); }, "Integrante quitado."); }}>Sacar</button></li>)}</ul>
      <form onSubmit={e => { e.preventDefault(); ejecutar(async () => { await rpc("crear_invitacion", { p_org: org.org_id, p_rol: rolInv }); await cargarEquipo(); }, "Invitación creada."); }}><h3>Invitar al equipo</h3><SelectRol label="Rol de la invitación" value={rolInv} onChange={e => setRolInv(e.target.value)} /><button className="btn" disabled={ocupado}>Generar código</button></form>
      <h3>Invitaciones</h3>{invitaciones.length === 0 ? <p>No hay invitaciones.</p> : <ul className="cuenta-lista">{invitaciones.map(i => { const texto = `Sumate a ${org.organizaciones?.nombre} en Hornalla. Usá el código ${i.codigo} en ${new URL("cuenta.html", location.href).href}`; return <li key={i.id}><div><strong>{i.codigo}</strong><br /><span>{roles[i.rol]} · {i.usos}/{i.usos_max} usos · vence {new Date(i.vence_en).toLocaleDateString("es-AR")}</span></div><div className="cuenta-acciones"><button className="btn btn-sm" onClick={() => ejecutar(async () => { await navigator.clipboard.writeText(i.codigo); }, "Código copiado.")}>Copiar código</button><a className="btn btn-sm" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">Compartir por WhatsApp</a><button className="btn btn-sm btn-danger" disabled={ocupado} onClick={() => ejecutar(async () => { const r = await supabase.from("invitaciones").delete().eq("id", i.id); if (r.error) throw r.error; await cargarEquipo(); }, "Invitación borrada.")}>Borrar</button></div></li>; })}</ul>}
      <div className="cuenta-recuadro"><h3>Borrar organización</h3><p>Se borrarán la organización y sus datos de la nube. Escribí su nombre para confirmar.</p><label className="field">Nombre de la organización<input className="input" value={confirmacion} onChange={e => setConfirmacion(e.target.value)} /></label><button className="btn btn-danger" disabled={ocupado || confirmacion !== org.organizaciones?.nombre} onClick={() => ejecutar(async () => { await rpc("borrar_organizacion", { p_org: org.org_id }); await desvincularSiActiva(org.org_id); setConfirmacion(""); await cargar(); }, "Organización borrada.")}>Borrar organización</button></div></>}
      <button className="btn" disabled={ocupado} onClick={() => { if (window.confirm("¿Querés salir de esta organización?")) ejecutar(async () => { const r = await supabase.from("miembros").delete().eq("org_id", org.org_id).eq("usuario_id", usuario.id); if (r.error) throw r.error; await desvincularSiActiva(org.org_id); await cargar(); }, "Saliste de la organización."); }}>Salir de esta organización</button>
    </section>}
    <section className="cuenta-tarjeta card"><h2>Mi perfil</h2><form onSubmit={e => { e.preventDefault(); ejecutar(async () => { const r = await supabase.from("perfiles").update({ apodo: apodo.trim() }).eq("id", usuario.id); if (r.error) throw r.error; }, "Apodo guardado."); }}><label className="field">Apodo (opcional)<input className="input" maxLength={40} value={apodo} onChange={e => setApodo(e.target.value)} /></label><button className="btn" disabled={ocupado}>Guardar apodo</button></form></section>
    <section className="cuenta-tarjeta card"><h2>Sesión y cuenta</h2><label className="check cuenta-casilla"><input type="checkbox" checked={borrarLocal} onChange={e => setBorrarLocal(e.target.checked)} /> Borrar también los datos de este dispositivo</label><div className="cuenta-acciones"><button className="btn" disabled={ocupado} onClick={() => ejecutar(async () => { const r = await supabase.auth.signOut(); if (r.error) throw r.error; await desvincularSiActiva(null, borrarLocal); location.assign("entrar.html"); })}>Cerrar sesión</button><button className="btn btn-danger" disabled={ocupado} onClick={() => { if (window.confirm("¿Querés borrar tu cuenta? También se borrarán las organizaciones donde estés a solas.")) ejecutar(async () => { await rpc("borrar_mi_cuenta"); await desvincularSiActiva(null, borrarLocal); await supabase.auth.signOut(); location.assign("entrar.html"); }); }}>Borrar mi cuenta</button></div></section>
  </main>;
}
