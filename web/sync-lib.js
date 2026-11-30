/*
 * Hornalla - sincronización: traducción entre el estado local (store.js v2) y las filas de la nube.
 * Módulo puro, sin red y sin DOM: la red vive en src/lib/sincronizar.js. Contrato completo en BACKEND.md.
 *
 * Reglas:
 *   - camelCase local ↔ snake_case en la base; vence "" ↔ null; raciones {fecha: n} ↔ filas (fecha, cantidad).
 *   - No se borra de verdad: se sube la última fila conocida con borrado: true (tumba), así los demás
 *     dispositivos se enteran y se cumplen los NOT NULL de las tablas.
 *   - Todo resultado de estado pasa por Store.sanear. Nunca se guardan datos de personas.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./store.js"));
  else root.Sync = factory(root.Store);
})(typeof self !== "undefined" ? self : this, function (Store) {
  /* Tablas de datos con borrado lógico. "organizaciones" se maneja aparte (no tiene borrado). */
  var TABLAS = ["ingresos", "gastos", "raciones", "inventario", "movimientos", "recetas", "comidas"];

  function claveDe(tabla, fila) { return tabla === "raciones" ? fila.fecha : fila.id; }

  function indexar(filas, tabla) {
    var m = {};
    (filas || []).forEach(function (f) { m[claveDe(tabla, f)] = f; });
    return m;
  }

  /** Estado local → filas listas para upsert (snake_case, sin actualizado_*, que pone el servidor). */
  function aFilas(estado, orgId) {
    var e = Store.sanear(estado);
    var filas = {
      organizacion: {
        id: orgId,
        nombre: e.org.nombre, alias: e.org.alias, titular: e.org.titular, mensaje: e.org.mensaje,
        grupo: e.grupo, opciones: e.opciones,
      },
      ingresos: [], gastos: [], raciones: [], inventario: [], movimientos: [], recetas: [], comidas: [],
    };
    e.ingresos.forEach(function (r) {
      filas.ingresos.push({ org_id: orgId, id: r.id, fecha: r.fecha, monto: r.monto, origen: r.origen, borrado: false });
    });
    e.gastos.forEach(function (r) {
      filas.gastos.push({ org_id: orgId, id: r.id, fecha: r.fecha, monto: r.monto, rubro: r.rubro, detalle: r.detalle, borrado: false });
    });
    Object.keys(e.raciones).forEach(function (f) {
      filas.raciones.push({ org_id: orgId, fecha: f, cantidad: e.raciones[f], borrado: false });
    });
    e.inventario.forEach(function (r) {
      filas.inventario.push({ org_id: orgId, id: r.id, nombre: r.nombre, cantidad: r.cantidad, unidad: r.unidad, vence: r.vence || null, borrado: false });
    });
    e.movimientos.forEach(function (r) {
      filas.movimientos.push({
        org_id: orgId, id: r.id, fecha: r.fecha, tipo: r.tipo, item_nombre: r.itemNombre,
        cantidad: r.cantidad, unidad: r.unidad, valor: r.valor, detalle: r.detalle, borrado: false,
      });
    });
    e.recetas.forEach(function (r) {
      filas.recetas.push({ org_id: orgId, id: r.id, nombre: r.nombre, personas: r.personas, ingredientes: r.ingredientes, borrado: false });
    });
    e.comidas.forEach(function (r) {
      filas.comidas.push({ org_id: orgId, id: r.id, fecha: r.fecha, receta_id: r.recetaId, personas: r.personas, borrado: false });
    });
    return filas;
  }

  /** Fila de la base → registro local (los numeric de Postgres pueden llegar como texto). */
  function desdeFila(tabla, f) {
    if (tabla === "ingresos") return { id: f.id, fecha: f.fecha, monto: Number(f.monto), origen: f.origen || "" };
    if (tabla === "gastos") return { id: f.id, fecha: f.fecha, monto: Number(f.monto), rubro: f.rubro, detalle: f.detalle || "" };
    if (tabla === "inventario") return { id: f.id, nombre: f.nombre, cantidad: Number(f.cantidad), unidad: f.unidad, vence: f.vence || "" };
    if (tabla === "movimientos") return {
      id: f.id, fecha: f.fecha, tipo: f.tipo, itemNombre: f.item_nombre,
      cantidad: Number(f.cantidad), unidad: f.unidad,
      valor: f.valor === null || f.valor === undefined ? null : Number(f.valor), detalle: f.detalle || "",
    };
    if (tabla === "recetas") return { id: f.id, nombre: f.nombre, personas: Number(f.personas), ingredientes: f.ingredientes || [] };
    if (tabla === "comidas") return { id: f.id, fecha: f.fecha, recetaId: f.receta_id, personas: Number(f.personas) };
    return null;
  }

  /**
   * Qué cambió entre dos estados: { org: bool, ingresos: {id: null | tumba}, …, raciones: {fecha: null | tumba} }.
   * null = existe y cambió (o es nuevo); tumba = se borró, y es la última fila conocida con borrado: true.
   */
  function diferencias(antes, despues, orgId) {
    var fa = aFilas(antes, orgId), fd = aFilas(despues, orgId);
    var d = { org: JSON.stringify(fa.organizacion) !== JSON.stringify(fd.organizacion) };
    TABLAS.forEach(function (t) {
      var ma = indexar(fa[t], t), md = indexar(fd[t], t);
      var cambios = {};
      Object.keys(md).forEach(function (k) {
        if (!ma[k] || JSON.stringify(ma[k]) !== JSON.stringify(md[k])) cambios[k] = null;
      });
      Object.keys(ma).forEach(function (k) {
        if (!md[k]) cambios[k] = Object.assign({}, ma[k], { borrado: true });
      });
      d[t] = cambios;
    });
    return d;
  }

  /** Une dos objetos de pendientes: lo último gana (en org, con que uno pida alcanza). */
  function sumarPendientes(a, b) {
    a = a || {}; b = b || {};
    var r = { org: !!a.org || !!b.org };
    TABLAS.forEach(function (t) { r[t] = Object.assign({}, a[t], b[t]); });
    return r;
  }

  /**
   * Las filas a subir según los pendientes: las que existen en el estado van completas con borrado: false;
   * las borradas, con su tumba. organizacion queda null si no hay cambio de organización pendiente.
   */
  function filasPendientes(estado, pendientes, orgId) {
    var filas = aFilas(estado, orgId);
    var p = pendientes || {};
    var r = { organizacion: p.org ? filas.organizacion : null };
    TABLAS.forEach(function (t) {
      var marc = p[t] || {};
      var actuales = indexar(filas[t], t);
      var lista = [];
      Object.keys(marc).forEach(function (k) {
        var m = marc[k];
        if (m === null || m === undefined) { if (actuales[k]) lista.push(actuales[k]); }
        else if (typeof m === "object") lista.push(m); // tumba tal cual se guardó
      });
      r[t] = lista;
    });
    return r;
  }

  /**
   * Aplica filas remotas a un estado: con borrado las quita; si no, inserta o reemplaza.
   * Ignora las filas con cambio local pendiente (lo local gana hasta que se sube). tabla puede ser "organizaciones".
   */
  function aplicarFilas(estado, tabla, filas, pendientes) {
    var e = Store.sanear(estado);
    var p = pendientes || {};
    filas = filas || [];

    if (tabla === "organizaciones") {
      if (p.org) return e; // hay cambio local pendiente: gana lo local
      var f = Array.isArray(filas) ? filas[filas.length - 1] : filas;
      if (f) {
        e.org = { nombre: f.nombre, alias: f.alias, titular: f.titular, mensaje: f.mensaje };
        if (f.grupo) e.grupo = f.grupo;
        if (f.opciones) e.opciones = f.opciones;
      }
      return Store.sanear(e);
    }

    if (tabla === "raciones") {
      var mr = p.raciones || {};
      filas.forEach(function (f) {
        if (!f || mr[f.fecha] !== undefined) return;
        if (f.borrado) delete e.raciones[f.fecha];
        else e.raciones[f.fecha] = Number(f.cantidad);
      });
      return Store.sanear(e);
    }

    var marc = p[tabla] || {};
    var borrados = {}, nuevos = {}, vistos = {};
    filas.forEach(function (f) {
      if (!f || marc[f.id] !== undefined) return;
      if (f.borrado) borrados[f.id] = true;
      else nuevos[f.id] = desdeFila(tabla, f);
    });
    var lista = [];
    (e[tabla] || []).forEach(function (r) {
      if (borrados[r.id]) return;
      lista.push(nuevos[r.id] || r);
      vistos[r.id] = true;
    });
    Object.keys(nuevos).forEach(function (id) {
      if (!vistos[id] && !borrados[id]) lista.push(nuevos[id]);
    });
    e[tabla] = lista;
    return Store.sanear(e);
  }

  /** Estado completo a partir de filas por tabla (primera bajada). Las tumbas no se incluyen. */
  function estadoDesdeFilas(filasPorTabla) {
    var f = filasPorTabla || {};
    var e = Store.defaults();
    var org = f.organizaciones || f.organizacion;
    if (Array.isArray(org)) org = org[org.length - 1];
    if (org) {
      e.org = { nombre: org.nombre, alias: org.alias, titular: org.titular, mensaje: org.mensaje };
      if (org.grupo) e.grupo = org.grupo;
      if (org.opciones) e.opciones = org.opciones;
    }
    TABLAS.forEach(function (t) {
      var filas = (f[t] || []).filter(function (x) { return x && !x.borrado; });
      if (t === "raciones") filas.forEach(function (x) { e.raciones[x.fecha] = Number(x.cantidad); });
      else e[t] = filas.map(function (x) { return desdeFila(t, x); });
    });
    return Store.sanear(e);
  }

  /**
   * Unión de dos estados por id (raciones por fecha). En caso de conflicto gana lo remoto, salvo:
   * en org, cada campo remoto gana solo si no está vacío; en raciones gana el número mayor.
   * grupo remoto gana si tiene perfiles cargados; opciones gana lo remoto (son booleanos, nunca vacíos).
   */
  function combinar(local, remoto) {
    var l = Store.sanear(local), r = Store.sanear(remoto);
    var e = Store.sanear(l);
    ["nombre", "alias", "titular", "mensaje"].forEach(function (k) { if (r.org[k]) e.org[k] = r.org[k]; });
    if (Object.keys(r.grupo.sel).length) e.grupo = r.grupo;
    e.opciones = r.opciones;
    TABLAS.forEach(function (t) {
      if (t === "raciones") {
        Object.keys(r.raciones).forEach(function (f) {
          e.raciones[f] = Math.max(e.raciones[f] || 0, r.raciones[f]);
        });
        return;
      }
      var porId = indexar(r[t], t);
      var vistos = {};
      var lista = l[t].map(function (x) { vistos[x.id] = true; return porId[x.id] || x; });
      r[t].forEach(function (x) { if (!vistos[x.id]) lista.push(x); });
      e[t] = lista;
    });
    return Store.sanear(e);
  }

  /** Cantidad de registros por tipo (para preguntar qué hacer al vincular un dispositivo). */
  function resumen(estado) {
    var e = Store.sanear(estado);
    var r = {
      ingresos: e.ingresos.length, gastos: e.gastos.length, raciones: Object.keys(e.raciones).length,
      inventario: e.inventario.length, movimientos: e.movimientos.length, recetas: e.recetas.length, comidas: e.comidas.length,
    };
    r.total = TABLAS.reduce(function (n, t) { return n + r[t]; }, 0);
    return r;
  }

  return {
    TABLAS: TABLAS, aFilas: aFilas, diferencias: diferencias, sumarPendientes: sumarPendientes,
    filasPendientes: filasPendientes, aplicarFilas: aplicarFilas, estadoDesdeFilas: estadoDesdeFilas,
    combinar: combinar, resumen: resumen,
  };
});
