# Backend de Hornalla: cuentas y sincronización (Supabase)

Plan y contrato técnico (30-nov-2026). Las tareas que escriben código lo leen antes de empezar.

## Objetivo

Un comedor puede crear una **cuenta opcional** (mail y contraseña) y usar sus datos desde cualquier navegador o dispositivo, con su equipo. Sin cuenta, la herramienta sigue funcionando **igual que hoy**: solo en el navegador, sin registro.

Reglas que no cambian:
- **Cero datos de personas asistidas o donantes.** La base guarda solo cantidades, montos y texto corto de la organización.
- El mail de la cuenta vive solo en `auth.users` (Supabase Auth). El perfil tiene un apodo opcional y nada más.
- La página para donantes sigue recibiendo todo en el `#hash`. El mapa sigue saliendo de `datos/organizaciones.csv`. Ninguno de los dos usa la base, por ahora.
- **Local primero:** la app lee y escribe siempre en `store.js` (localStorage `hornalla:v1`) y funciona sin conexión. La nube es una copia sincronizada.

## Proyecto

- Supabase `hornalla`, ref `pulesngloqnkkehkfrff`, región sa-east-1 (São Paulo), plan gratis.
- URL `https://pulesngloqnkkehkfrff.supabase.co`. La clave publicable está en `web/config.js` → `supabase`. Es pública: los permisos los pone RLS.
- Las migraciones están en `supabase/migrations/` (ya aplicadas).
- La CSP (`web/vercel.json`) permite `connect-src` a `https://…supabase.co` y `wss://…supabase.co`.

## Esquema (`public`)

| Tabla | Clave | Qué guarda |
|---|---|---|
| `perfiles` | `id` (= auth.users.id) | `apodo` (≤40, opcional). Se crea sola al registrarse. |
| `organizaciones` | `id` uuid | `nombre`, `alias`, `titular`, `mensaje`, `grupo` jsonb `{sel,dias,porcion}`, `opciones` jsonb `{recibido,servidas}`. Es `org` + `grupo` + `opciones` del estado local. |
| `miembros` | (`org_id`, `usuario_id`) | `rol`: `admin` \| `editor` \| `lectura`. |
| `invitaciones` | `id`; `codigo` único (8 caracteres `A-Z2-9`) | `rol`, `usos`/`usos_max` (10), `vence_en` (7 días). |
| `ingresos` | (`org_id`, `id`) | `fecha` date, `monto`, `origen` |
| `gastos` | (`org_id`, `id`) | `fecha`, `monto`, `rubro`, `detalle` |
| `raciones` | (`org_id`, `fecha`) | `cantidad` |
| `inventario` | (`org_id`, `id`) | `nombre`, `cantidad`, `unidad`, `vence` (null = sin vencimiento) |
| `movimientos` | (`org_id`, `id`) | `fecha`, `tipo`, `item_nombre`, `cantidad`, `unidad`, `valor` (null), `detalle` |
| `recetas` | (`org_id`, `id`) | `nombre`, `personas`, `ingredientes` jsonb `[{nombre,cantidad,unidad}]` (≤30) |
| `comidas` | (`org_id`, `id`) | `fecha`, `receta_id`, `personas` |

Todas las tablas de datos, y `organizaciones`, tienen `actualizado_en` y `actualizado_por`. **Los pone el servidor** con un disparador, así que el cliente no los manda. Las tablas de datos tienen además `borrado` boolean. No se puede hacer DELETE: para borrar se hace upsert con `borrado = true`, así los otros dispositivos se enteran.

Correspondencia con `store.js` v2 (camelCase local ↔ snake_case en la base):
- `estado.movimientos[].itemNombre` ↔ `item_nombre`; `estado.comidas[].recetaId` ↔ `receta_id`.
- `estado.raciones` es `{ "AAAA-MM-DD": n }` ↔ filas `(fecha, cantidad)`.
- `inventario[].vence` `""` ↔ `null`; `movimientos[].valor` `null` ↔ `null`.
- `estado.stock` (v1) no se sube: `store.sanear` ya lo migra a `inventario`.
- Los ids son los de `Store.nuevoId()` (texto de 20 caracteres como máximo).

### Permisos (RLS)

- Miembro de cualquier rol: ve la organización, el equipo y todos los datos.
- `admin` y `editor`: insertan y actualizan datos y los campos de la organización.
- `admin`: cambia roles, saca gente, ve y borra invitaciones. Siempre queda al menos un admin (lo controla un disparador).
- Cualquiera puede salir de una organización (DELETE de su fila en `miembros`).
- `anon` no tiene acceso a nada.

### Funciones (RPC, `supabase.rpc(nombre, args)`)

| Función | Devuelve | Notas |
|---|---|---|
| `crear_organizacion({ p_nombre })` | uuid | Quien la crea queda como admin. Máximo 5 por cuenta. |
| `crear_invitacion({ p_org, p_rol })` | código | Solo admin. `p_rol` por defecto `editor`. |
| `unirse_con_codigo({ p_codigo })` | uuid de la org | Acepta minúsculas, espacios y guiones. |
| `borrar_organizacion({ p_org })` | — | Solo admin. Borra todo, en cascada. |
| `borrar_mi_cuenta()` | — | Borra la cuenta y las organizaciones donde estaba sola. Falla si es el único admin de un equipo. |

Los errores de estas funciones vienen en español en `error.message`. Se muestran con `mensajeError()` de `web/src/lib/supabase.js`.

## Piezas del cliente que ya existen (no reescribir)

- `web/src/lib/supabase.js`: exporta `supabase` (null si no hay configuración), `hayNube()` y `mensajeError(err)`. La sesión se guarda en localStorage con la clave `hornalla:sesion`, con flujo PKCE.
- `web/src/lib/organizacionActiva.js`: `organizacionActiva()` devuelve `{orgId, usuarioId, nombre, rol}` o null. También están `fijarOrganizacionActiva(v | null)` y `alCambiarOrganizacion(f)`. Es la organización vinculada a ESTE dispositivo.

## Motor de sincronización (tarea B)

Archivos: `web/sync-lib.js` (UMD puro, sin red, con tests en `test/sync-lib.test.ts`), `web/src/lib/sincronizar.js` (red, cola y tiempo real) y `web/src/hooks/useEstado.js`.

### `sync-lib.js` (puro, `window.Sync`)

- `aFilas(estado, orgId)` → `{ organizacion: {...}, ingresos: [...], gastos: [...], raciones: [...], inventario: [...], movimientos: [...], recetas: [...], comidas: [...] }`, con las filas listas para upsert (snake_case, sin `actualizado_*`).
- `diferencias(antes, despues, orgId)` → `{ org: bool, ingresos: { [id]: null | tumba }, ..., raciones: { [fecha]: null | tumba } }`. Compara por id (raciones por fecha) y por contenido. `null` = existe y cambió; `tumba` = se borró, y es la última fila conocida (de `antes`, en formato de la base) con `borrado: true`, así cumple los NOT NULL de la tabla.
- `sumarPendientes(a, b)` → une dos objetos de pendientes (lo último gana).
- `filasPendientes(estado, pendientes, orgId)` → por tabla, las filas a subir: las que existen en `estado` van completas con `borrado: false`; las que no, se suben con su tumba.
- `aplicarFilas(estado, tabla, filas, pendientes)` → estado nuevo. Aplica filas remotas: con `borrado` las quita y si no, inserta o reemplaza. **Ignora las filas que tienen un cambio local pendiente** (lo local gana hasta que se sube y después el servidor decide: gana el último que escribe). `tabla` puede ser `"organizaciones"`. El resultado pasa siempre por `Store.sanear`.
- `estadoDesdeFilas(filasPorTabla)` → estado completo, para la primera bajada.
- `combinar(local, remoto)` → unión por id. En `org`, cada campo de lo remoto gana si no está vacío. En raciones, gana el número mayor.

### `sincronizar.js`

- Guarda en localStorage `hornalla:sync` lo siguiente: `{ orgId, ultimaBajada, pendientes }`.
- Cuando cambia el estado local (lo avisa `useEstado`), calcula `diferencias` y suma a `pendientes`. Con una espera de 1,5 s, sube por lotes de 500 con `upsert(..., { onConflict: "org_id,id" })` (en raciones, `"org_id,fecha"`). Si sale bien, limpia esos pendientes.
- Para bajar: trae `actualizado_en > ultimaBajada - 2 minutos` (con margen por transacciones concurrentes) de cada tabla, con paginado, y aplica con `aplicarFilas`. Al terminar, `ultimaBajada` pasa a ser el `actualizado_en` máximo recibido.
- Cuándo baja: al iniciar, con el evento `online`, cuando la pestaña vuelve a estar visible, cada 60 s y con los cambios de tiempo real (`postgres_changes` con el filtro `org_id=eq.<org>`; en `organizaciones`, `id=eq.<org>`).
- Lo que llega de la nube se guarda **sin** generar pendientes: `useEstado` expone `store.aplicarRemoto(estado)`.
- Sin sesión, sin organización activa o sin `supabase`, no hace nada. Ahí la app es 100 % local, como hoy.
- API que exporta:
  - `iniciarSync()`, que se llama una vez desde `useEstado.js` o desde `main-herramienta.jsx`.
  - `useSync()` → `{ estado: "local" | "sincronizando" | "al_dia" | "sin_conexion" | "error", pendientes: n, ultima: ISO | null, error: texto | null }`.
  - `sincronizarAhora()`.
  - `vincular(orgId, modo)`, con `modo` en `"subir"` (lo local reemplaza a la nube vacía), `"bajar"` (lo de la nube reemplaza lo local) o `"combinar"`. Antes de `"bajar"`, descarga automáticamente una copia JSON de lo local si había datos.
  - `desvincular({ borrarLocal })`.
  - `resumenLocal()` → cuántos registros hay en este dispositivo, para que la pantalla de cuenta pregunte qué hacer.
  - `resumenRemoto(orgId)` → lo mismo, en la nube.

## Cuentas y pantallas (tarea A)

Páginas nuevas de Vite (se suman a `rollupOptions.input` en `vite.config.js`), con el mismo estilo de la herramienta (`body.con-nav` / `estilo.css`, Public Sans, modo oscuro automático):

- `entrar.html` → `src/main-entrar.jsx` → `src/pages/Entrar.jsx`, con estas opciones:
  - **Iniciar sesión** y **Crear cuenta** (mail y contraseña de 8 caracteres o más). Al crear la cuenta, Supabase manda un mail de confirmación.
  - **Olvidé mi contraseña**: `resetPasswordForEmail` con `redirectTo` a `entrar.html?nueva=1`.
  - **Nueva contraseña**: cuando vuelve del mail con sesión de recuperación.
  - Un texto claro: la cuenta es opcional; sin ella todo queda solo en este navegador; la base no guarda datos de quienes comen ni de quienes donan.
- `cuenta.html` → `src/main-cuenta.jsx` → `src/pages/Cuenta.jsx` (requiere sesión; si no hay, va a `entrar.html`):
  - Tus organizaciones (rol de cada una), **Crear organización**, **Unirme con un código**.
  - **Usar en este dispositivo**: llama a `resumenLocal()` / `resumenRemoto()` y, si los dos tienen datos, pregunta *Combinar*, *Usar los de la nube* (avisa que antes se descarga una copia) o *Subir los de este dispositivo*. Después llama a `vincular()` y a `fijarOrganizacionActiva()`, y vuelve a la herramienta.
  - Equipo (solo admin): lista con apodo y rol, cambiar rol, sacar, generar un código de invitación (con botón copiar y mensaje para WhatsApp), ver y borrar invitaciones.
  - Mi perfil: apodo. Cerrar sesión, con la casilla «borrar también los datos de este dispositivo» (para celulares compartidos). Salir de una organización. Borrar la organización (admin, con confirmación escrita). Borrar mi cuenta.
- `src/hooks/useSesion.js` → `{ sesion, usuario, cargando }` con `onAuthStateChange`.

## Integración y textos (tarea C, después de mezclar A y B)

- Herramienta: en la barra lateral, el estado de sync (`useSync`) y un enlace a *Entrar* / *Mi cuenta*. Con lectura, los formularios quedan deshabilitados con un aviso.
- En la sección Compartir, la copia de seguridad sigue estando, con este texto: «con cuenta, tus datos también quedan en la nube».
- La app instalada (manifest con shortcuts) y el service worker no guardan nada de `supabase.co`; ya ignoran lo que no es del mismo origen.
- Landing e Instructivo: «Sin registro» pasa a «Sin registro obligatorio: si querés, creá una cuenta para usarla en varios dispositivos y con tu equipo».
- Actualizar `CLAUDE.md` («No hay servidor ni base de datos» deja de ser cierto) y la política de privacidad, si existe.

## Configuración en el panel de Supabase (la hace Santino)

1. Auth → URL Configuration:
   - Site URL `https://hornalla.vercel.app`.
   - Redirect URLs: `https://hornalla.vercel.app/**` y `http://localhost:4173/**`.
2. Auth → Email: dejar la confirmación de mail activada. El mail gratis de Supabase manda pocos mails por hora. Antes del piloto, conviene un SMTP propio (por ejemplo Resend, que tiene plan gratis) con remitente del dominio de Hornalla.
3. Plantillas de mail en español (confirmación y recuperación).
4. Auth → Passwords: mínimo de 8 caracteres y protección contra contraseñas filtradas, si el plan lo permite.
