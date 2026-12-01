/*
 * Ayudas de prueba para el motor de sincronización (tarea B, punta a punta).
 * - crearAlmacenamiento(): un localStorage falso por dispositivo (getItem/setItem/removeItem).
 * - crearBackend(): un "Supabase" falso en memoria que respeta el esquema de supabase/migrations:
 *     NOT NULL y checks, claves primarias, sello actualizado_en/actualizado_por que pone el servidor,
 *     sin DELETE ni INSERT en organizaciones (solo update), y rol "lectura" que no escribe.
 *   Expone cliente(usuarioId) con la misma API que usa web/src/lib/sincronizar.js
 *   (auth.getSession/onAuthStateChange/signOut, from().select/update/upsert/eq/gt/order/range/
 *    maybeSingle/single, rpc, channel/removeChannel).
 */

export type Fila = Record<string, unknown>;

export interface Almacenamiento {
  readonly length: number;
  key(i: number): string | null;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  clear(): void;
}

export function crearAlmacenamiento(inicial: Record<string, string> = {}): Almacenamiento {
  const datos = new Map<string, string>(Object.entries(inicial));
  return {
    get length() {
      return datos.size;
    },
    key(i: number) {
      return Array.from(datos.keys())[i] ?? null;
    },
    getItem(k) {
      return datos.has(k) ? datos.get(k)! : null;
    },
    setItem(k, v) {
      datos.set(k, String(v));
    },
    removeItem(k) {
      datos.delete(k);
    },
    clear() {
      datos.clear();
    },
  };
}

const TABLAS_DATOS = ["ingresos", "gastos", "raciones", "inventario", "movimientos", "recetas", "comidas"] as const;
const UNIDADES = ["g", "kg", "cc", "litros", "unidad", "docena"];
const RUBROS = ["alimentos", "gas", "utensilios", "limpieza", "otros"];
const TIPOS = ["compra", "donacion", "consumo"];

function esFecha(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

/** Devuelve un mensaje de error si la fila no cumple el esquema (NOT NULL / checks), o null. */
function validarFila(tabla: string, fila: Fila): string | null {
  if (!fila || typeof fila !== "object") return "fila inválida";
  if (tabla !== "organizaciones" && fila.org_id === undefined) return "org_id es obligatorio";
  const id = fila.id;
  if (TABLAS_DATOS.includes(tabla as (typeof TABLAS_DATOS)[number]) && tabla !== "raciones") {
    if (typeof id !== "string" || id.length < 1 || id.length > 20) return "id fuera de rango";
  }
  switch (tabla) {
    case "ingresos":
      if (!esFecha(fila.fecha)) return "fecha inválida";
      if (!(Number(fila.monto) > 0 && Number(fila.monto) <= 1e10)) return "monto fuera de rango";
      break;
    case "gastos":
      if (!esFecha(fila.fecha)) return "fecha inválida";
      if (!(Number(fila.monto) > 0 && Number(fila.monto) <= 1e10)) return "monto fuera de rango";
      if (!RUBROS.includes(String(fila.rubro))) return "rubro no válido";
      break;
    case "raciones":
      if (!esFecha(fila.fecha)) return "fecha inválida";
      if (!(Number.isInteger(Number(fila.cantidad)) && Number(fila.cantidad) >= 0 && Number(fila.cantidad) <= 99999)) return "cantidad fuera de rango";
      break;
    case "inventario":
      if (!(typeof fila.nombre === "string" && fila.nombre.length >= 1 && fila.nombre.length <= 60)) return "nombre fuera de rango";
      if (!(Number(fila.cantidad) >= 0 && Number(fila.cantidad) <= 1e6)) return "cantidad fuera de rango";
      if (!UNIDADES.includes(String(fila.unidad))) return "unidad no válida";
      if (fila.vence !== null && fila.vence !== undefined && !esFecha(fila.vence)) return "vence inválido";
      break;
    case "movimientos":
      if (!TIPOS.includes(String(fila.tipo))) return "tipo no válido";
      if (!(typeof fila.item_nombre === "string" && fila.item_nombre.length >= 1 && fila.item_nombre.length <= 60)) return "item_nombre fuera de rango";
      if (!(Number(fila.cantidad) > 0 && Number(fila.cantidad) <= 1e6)) return "cantidad fuera de rango";
      if (!UNIDADES.includes(String(fila.unidad))) return "unidad no válida";
      if (fila.valor !== null && fila.valor !== undefined && !(Number(fila.valor) > 0)) return "valor fuera de rango";
      break;
    case "recetas":
      if (!(typeof fila.nombre === "string" && fila.nombre.length >= 1 && fila.nombre.length <= 60)) return "nombre fuera de rango";
      if (!(Number.isInteger(Number(fila.personas)) && Number(fila.personas) >= 1 && Number(fila.personas) <= 5000)) return "personas fuera de rango";
      if (Array.isArray(fila.ingredientes) && fila.ingredientes.length > 30) return "demasiados ingredientes";
      break;
    case "comidas":
      if (!esFecha(fila.fecha)) return "fecha inválida";
      if (!(typeof fila.receta_id === "string" && fila.receta_id.length >= 1 && fila.receta_id.length <= 20)) return "receta_id fuera de rango";
      if (!(Number.isInteger(Number(fila.personas)) && Number(fila.personas) >= 1 && Number(fila.personas) <= 5000)) return "personas fuera de rango";
      break;
    case "organizaciones":
      if (typeof fila.nombre === "string" && fila.nombre.length > 60) return "nombre demasiado largo";
      break;
    default:
      return "tabla desconocida";
  }
  return null;
}

export interface Backend {
  tablas: Record<string, Fila[]>;
  ahora(): string;
  avanzar(ms: number): void;
  cliente(usuarioId: string): any;
  crearOrganizacion(id: string, nombre: string, adminId: string): void;
  agregarMiembro(orgId: string, usuarioId: string, rol: "admin" | "editor" | "lectura"): void;
  seedDatos(orgId: string, porTabla: Record<string, Fila[]>): void;
  dispararRealtime(tabla: string): void;
}

export function crearBackend(inicioIso = "2026-11-30T12:00:00.000Z"): Backend {
  let t = Date.parse(inicioIso);
  const ahora = () => new Date(t).toISOString();
  const tablas: Record<string, Fila[]> = {
    perfiles: [],
    organizaciones: [],
    miembros: [],
    invitaciones: [],
    ingresos: [],
    gastos: [],
    raciones: [],
    inventario: [],
    movimientos: [],
    recetas: [],
    comidas: [],
  };
  const canales = new Map<string, { cb: (payload: unknown) => void }[]>();

  function rol(usuarioId: string, orgId: string): "admin" | "editor" | "lectura" | null {
    const m = tablas.miembros.find((x) => x.org_id === orgId && x.usuario_id === usuarioId);
    return m ? (m.rol as "admin" | "editor" | "lectura") : null;
  }
  function esMiembro(usuarioId: string, orgId: string) {
    return rol(usuarioId, orgId) !== null;
  }
  function puedeEditar(usuarioId: string, orgId: string) {
    const r = rol(usuarioId, orgId);
    return r === "admin" || r === "editor";
  }

  function sello(fila: Fila, usuarioId: string): Fila {
    return { ...fila, actualizado_en: ahora(), actualizado_por: usuarioId };
  }

  function upsertTabla(tabla: string, filas: Fila[], usuarioId: string, onConflict: string): { error: string | null } {
    const cols = onConflict.split(",").map((c) => c.trim());
    for (const crudo of filas) {
      const msg = validarFila(tabla, crudo);
      if (msg) return { error: `check constraint: ${msg}` };
      if (!puedeEditar(usuarioId, String(crudo.org_id))) return { error: "RLS: sin permiso de escritura" };
      const fila = sello({ ...crudo }, usuarioId);
      const idx = tablas[tabla].findIndex((r) => cols.every((c) => r[c] === fila[c]));
      if (idx >= 0) tablas[tabla][idx] = { ...tablas[tabla][idx], ...fila };
      else tablas[tabla].push(fila);
    }
    return { error: null };
  }

  const backend: Backend = {
    tablas,
    ahora,
    avanzar(ms) {
      t += ms;
    },
    cliente(usuarioId) {
      const auth: Record<string, unknown> = {
        session: null,
        _cb: null,
        async getSession() {
          return { data: { session: auth.session } };
        },
        onAuthStateChange(cb: (e: string, s: unknown) => void) {
          auth._cb = cb;
          return { data: { subscription: { unsubscribe() {} } } };
        },
        async signOut() {
          auth.session = null;
          if (auth._cb) (auth._cb as (e: string, s: unknown) => void)("SIGNED_OUT", null);
          return { error: null };
        },
        async signIn() {
          auth.session = { user: { id: usuarioId } };
          if (auth._cb) (auth._cb as (e: string, s: unknown) => void)("SIGNED_IN", auth.session);
          return { error: null };
        },
      };

      function ejecutar(c: any): Promise<{ data: unknown; error: { message: string } | null }> {
        const { tabla, tipo, filtros, ordenes, rango, payload, onConflict, solo, head } = c;
        if (tipo === "select") {
          let filas = tablas[tabla] ? [...tablas[tabla]] : [];
          for (const f of filtros) {
            if (f.op === "eq") filas = filas.filter((r) => r[f.col] === f.val);
            else if (f.op === "in") filas = filas.filter((r) => (f.val as unknown[]).includes(r[f.col]));
            else if (f.op === "gt") filas = filas.filter((r) => String(r[f.col]) > String(f.val));
          }
          if (tabla === "organizaciones" || TABLAS_DATOS.includes(tabla)) {
            filas = filas.filter((r) => esMiembro(usuarioId, String(r.org_id ?? r.id)));
          }
          if (ordenes.length) {
            filas.sort((a, b) => {
              for (const o of ordenes) {
                const va = a[o.col];
                const vb = b[o.col];
                if (va < vb) return o.asc ? -1 : 1;
                if (va > vb) return o.asc ? 1 : -1;
              }
              return 0;
            });
          }
          if (rango) filas = filas.slice(rango[0], rango[1] + 1);
          if (head) return Promise.resolve({ data: null, error: null, count: filas.length });
          if (solo) return Promise.resolve({ data: filas[0] ?? null, error: null });
          return Promise.resolve({ data: filas, error: null });
        }
        if (tipo === "upsert") {
          if (tabla === "organizaciones") return Promise.resolve({ data: null, error: { message: "no se puede insertar en organizaciones" } });
          const { error } = upsertTabla(tabla, payload as Fila[], usuarioId, onConflict);
          if (error) return Promise.resolve({ data: null, error: { message: error } });
          notificar(tabla, payload);
          return Promise.resolve({ data: null, error: null });
        }
        if (tipo === "update") {
          if (tabla === "miembros" || tabla === "perfiles" || tabla === "organizaciones") {
            // organizaciones: solo update de campos editables; RLS admin/editor.
          }
          if (tabla === "organizaciones") {
            const filas = tablas.organizaciones;
            for (const f of filtros) {
              // eq("id", id)
            }
            const id = filtros.find((f: any) => f.col === "id")?.val;
            if (!id || !puedeEditar(usuarioId, String(id))) return Promise.resolve({ data: null, error: { message: "RLS: sin permiso de escritura" } });
            const idx = filas.findIndex((r) => r.id === id);
            if (idx >= 0) {
              const msg = validarFila("organizaciones", { ...filas[idx], ...payload });
              if (msg) return Promise.resolve({ data: null, error: { message: `check constraint: ${msg}` } });
              filas[idx] = sello({ ...filas[idx], ...payload }, usuarioId);
              notificar("organizaciones", [filas[idx]]);
            }
            return Promise.resolve({ data: null, error: null });
          }
          if (tabla === "miembros") {
            const r = { data: null, error: null };
            for (const f of filtros) { /* aplicado abajo */ }
            const orgId = filtros.find((f: any) => f.col === "org_id")?.val;
            const usuario = filtros.find((f: any) => f.col === "usuario_id")?.val;
            if (!esAdmin(usuarioId, orgId)) return Promise.resolve({ data: null, error: { message: "solo admin" } });
            const idx = tablas.miembros.findIndex((x) => x.org_id === orgId && x.usuario_id === usuario);
            if (idx >= 0) tablas.miembros[idx] = { ...tablas.miembros[idx], ...payload };
            return Promise.resolve(r);
          }
          return Promise.resolve({ data: null, error: { message: "update no soportado" } });
        }
        if (tipo === "delete") {
          if (tabla === "organizaciones") return Promise.resolve({ data: null, error: { message: "no se puede borrar organizaciones así" } });
          if (tabla === "miembros") {
            const orgId = filtros.find((f: any) => f.col === "org_id")?.val;
            const usuario = filtros.find((f: any) => f.col === "usuario_id")?.val;
            // salirse uno mismo, o sacarlo un admin
            if (usuario !== usuarioId && !esAdmin(usuarioId, orgId)) return Promise.resolve({ data: null, error: { message: "solo admin" } });
            tablas.miembros = tablas.miembros.filter((x) => !(x.org_id === orgId && x.usuario_id === usuario));
            return Promise.resolve({ data: null, error: null });
          }
          return Promise.resolve({ data: null, error: { message: "sin DELETE en datos" } });
        }
        return Promise.resolve({ data: null, error: { message: "operación no soportada" } });
      }

      function esAdmin(uid: string, orgId: string) {
        return rol(uid, orgId) === "admin";
      }

      function notificar(tabla: string, filas: Fila[]) {
        const lista = canales.get(tabla) || [];
        for (const c of lista) c.cb({ table: tabla, new: filas });
      }

      const from = (tabla: string) => {
        const c: any = {
          tabla,
          tipo: "select",
          filtros: [],
          ordenes: [],
          rango: null,
          payload: null,
          onConflict: null,
          solo: false,
          head: false,
          select(_cols?: unknown, opts?: { head?: boolean }) {
            c.tipo = "select";
            if (opts?.head) c.head = true;
            return c;
          },
          update(p: unknown) {
            c.tipo = "update";
            c.payload = p;
            return c;
          },
          upsert(filas: unknown, opts?: { onConflict?: string }) {
            c.tipo = "upsert";
            c.payload = filas;
            c.onConflict = opts?.onConflict ?? null;
            return c;
          },
          delete() {
            c.tipo = "delete";
            return c;
          },
          eq(col: string, val: unknown) {
            c.filtros.push({ col, op: "eq", val });
            return c;
          },
          in(col: string, vals: unknown[]) {
            c.filtros.push({ col, op: "in", val: vals });
            return c;
          },
          gt(col: string, val: unknown) {
            c.filtros.push({ col, op: "gt", val });
            return c;
          },
          order(col: string, opts?: { ascending?: boolean }) {
            c.ordenes.push({ col, asc: opts?.ascending !== false });
            return c;
          },
          range(a: number, b: number) {
            c.rango = [a, b];
            return c;
          },
          maybeSingle() {
            c.solo = true;
            return c;
          },
          single() {
            c.solo = true;
            return c;
          },
          then(res: (v: unknown) => void, rej?: (e: unknown) => void) {
            return ejecutar(c).then(res, rej);
          },
        };
        return c;
      };

      return {
        auth,
        from,
        async rpc(nombre: string, args: Record<string, unknown>) {
          if (nombre === "crear_organizacion") {
            const id = (args.p_nombre as string) + "-uuid";
            tablas.organizaciones.push({ id, nombre: String(args.p_nombre), alias: "", titular: "", mensaje: "", grupo: { sel: {}, dias: 30, porcion: 100 }, opciones: { recibido: true, servidas: true }, creado_por: usuarioId, creado_en: ahora(), actualizado_en: ahora(), actualizado_por: usuarioId });
            tablas.miembros.push({ org_id: id, usuario_id: usuarioId, rol: "admin", creado_en: ahora() });
            return { data: id, error: null };
          }
          return { data: null, error: { message: `rpc ${nombre} no implementada` } };
        },
        channel(nombre: string) {
          return {
            on(_event: string, _cfg: { table?: string }, cb: (p: unknown) => void) {
              const tabla = _cfg?.table ?? "organizaciones";
              if (!canales.has(tabla)) canales.set(tabla, []);
              canales.get(tabla)!.push({ cb });
              return this;
            },
            subscribe() {
              return this;
            },
          };
        },
        removeChannel(_c: unknown) {},
      };
    },
    crearOrganizacion(id, nombre, adminId) {
      tablas.organizaciones.push({ id, nombre, alias: "", titular: "", mensaje: "", grupo: { sel: {}, dias: 30, porcion: 100 }, opciones: { recibido: true, servidas: true }, creado_por: adminId, creado_en: ahora(), actualizado_en: ahora(), actualizado_por: adminId });
      tablas.miembros.push({ org_id: id, usuario_id: adminId, rol: "admin", creado_en: ahora() });
    },
    agregarMiembro(orgId, usuarioId, rol) {
      tablas.miembros.push({ org_id: orgId, usuario_id: usuarioId, rol, creado_en: ahora() });
    },
    seedDatos(orgId, porTabla) {
      for (const [tabla, filas] of Object.entries(porTabla)) {
        if (!TABLAS_DATOS.includes(tabla as (typeof TABLAS_DATOS)[number])) continue;
        for (const crudo of filas) {
          const fila = sello({ ...crudo, org_id: orgId, borrado: crudo.borrado ?? false }, "seed");
          tablas[tabla].push(fila);
        }
      }
    },
    dispararRealtime(tabla) {
      const lista = canales.get(tabla) || [];
      for (const c of lista) c.cb({ table: tabla, new: [] });
    },
  };

  return backend;
}

/** Promesa que el test resuelve cuando quiere (para controlar getSession, etc.). */
export function deferida<T = unknown>(): { promesa: Promise<T>; resolver: (v: T) => void } {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((res) => {
    resolver = res;
  });
  return { promesa, resolver };
}

/** Avanza microtareas y el bucle de eventos real un par de veces (para promesas y setTimeout de 0). */
export async function asentar(ms = 0): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}
