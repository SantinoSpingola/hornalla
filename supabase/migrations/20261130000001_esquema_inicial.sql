-- Hornalla: esquema inicial (cuentas opcionales y sincronización entre dispositivos).
-- Reglas de fondo: cero datos de personas asistidas o donantes. Solo cantidades, montos y texto corto de la organización.
-- Las filas de datos usan el id que genera el cliente (store.nuevoId) para que la app siga funcionando sin conexión.
-- Borrado lógico (borrado = true) para que los demás dispositivos se enteren; la purga real la hace borrar_organizacion.

create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;

-- ───────── Perfiles (uno por cuenta; el mail queda solo en auth.users) ─────────
create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  apodo text not null default '' check (char_length(apodo) <= 40),
  creado_en timestamptz not null default now()
);
comment on table public.perfiles is 'Una fila por cuenta. Apodo opcional para que el resto del equipo la reconozca. Sin datos personales obligatorios.';

-- ───────── Organizaciones y equipo ─────────
create table public.organizaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null default '' check (char_length(nombre) <= 60),
  alias text not null default '' check (char_length(alias) <= 40),
  titular text not null default '' check (char_length(titular) <= 60),
  mensaje text not null default '' check (char_length(mensaje) <= 140),
  grupo jsonb not null default '{"sel":{},"dias":30,"porcion":100}'::jsonb,
  opciones jsonb not null default '{"recibido":true,"servidas":true}'::jsonb,
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null
);
comment on table public.organizaciones is 'Comedor, merendero u olla. Equivale a org + grupo + opciones del estado local (store.js v2).';

create table public.miembros (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  rol text not null default 'editor' check (rol in ('admin', 'editor', 'lectura')),
  creado_en timestamptz not null default now(),
  primary key (org_id, usuario_id)
);
create index miembros_usuario_idx on public.miembros (usuario_id);

create table public.invitaciones (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  codigo text not null unique check (codigo ~ '^[A-Z2-9]{8}$'),
  rol text not null default 'editor' check (rol in ('admin', 'editor', 'lectura')),
  usos integer not null default 0,
  usos_max integer not null default 10 check (usos_max between 1 and 50),
  vence_en timestamptz not null default now() + interval '7 days',
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now()
);
create index invitaciones_org_idx on public.invitaciones (org_id);

-- ───────── Datos de la organización (espejo de store.js v2) ─────────
-- Columnas comunes: org_id, id (del cliente), actualizado_en, actualizado_por, borrado.

create table public.ingresos (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 20),
  fecha date not null,
  monto numeric(14, 2) not null check (monto > 0 and monto <= 1e10),
  origen text not null default '' check (char_length(origen) <= 60),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, id)
);

create table public.gastos (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 20),
  fecha date not null,
  monto numeric(14, 2) not null check (monto > 0 and monto <= 1e10),
  rubro text not null default 'otros' check (rubro in ('alimentos', 'gas', 'utensilios', 'limpieza', 'otros')),
  detalle text not null default '' check (char_length(detalle) <= 80),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, id)
);

-- Raciones servidas por día: solo cantidades, nunca nombres. La clave es la fecha.
create table public.raciones (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  fecha date not null,
  cantidad integer not null check (cantidad between 0 and 99999),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, fecha)
);

create table public.inventario (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 20),
  nombre text not null check (char_length(nombre) between 1 and 60),
  cantidad numeric(14, 3) not null check (cantidad >= 0 and cantidad <= 1e6),
  unidad text not null check (unidad in ('g', 'kg', 'cc', 'litros', 'unidad', 'docena')),
  vence date,
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, id)
);

create table public.movimientos (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 20),
  fecha date not null,
  tipo text not null check (tipo in ('compra', 'donacion', 'consumo')),
  item_nombre text not null check (char_length(item_nombre) between 1 and 60),
  cantidad numeric(14, 3) not null check (cantidad > 0 and cantidad <= 1e6),
  unidad text not null check (unidad in ('g', 'kg', 'cc', 'litros', 'unidad', 'docena')),
  valor numeric(14, 2) check (valor is null or valor > 0),
  detalle text not null default '' check (char_length(detalle) <= 80),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, id)
);

-- Los ingredientes van dentro de la receta (se editan siempre juntos): [{nombre, cantidad, unidad}], hasta 30.
create table public.recetas (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 20),
  nombre text not null check (char_length(nombre) between 1 and 60),
  personas integer not null check (personas between 1 and 5000),
  ingredientes jsonb not null default '[]'::jsonb check (jsonb_typeof(ingredientes) = 'array' and jsonb_array_length(ingredientes) <= 30),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, id)
);

create table public.comidas (
  org_id uuid not null references public.organizaciones (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 20),
  fecha date not null,
  receta_id text not null check (char_length(receta_id) between 1 and 20),
  personas integer not null check (personas between 1 and 5000),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  borrado boolean not null default false,
  primary key (org_id, id)
);

-- Índices para traer "lo que cambió desde la última sincronización".
create index ingresos_sync_idx on public.ingresos (org_id, actualizado_en);
create index gastos_sync_idx on public.gastos (org_id, actualizado_en);
create index raciones_sync_idx on public.raciones (org_id, actualizado_en);
create index inventario_sync_idx on public.inventario (org_id, actualizado_en);
create index movimientos_sync_idx on public.movimientos (org_id, actualizado_en);
create index recetas_sync_idx on public.recetas (org_id, actualizado_en);
create index comidas_sync_idx on public.comidas (org_id, actualizado_en);
create index organizaciones_creado_por_idx on public.organizaciones (creado_por);
create index organizaciones_actualizado_por_idx on public.organizaciones (actualizado_por);
create index invitaciones_creado_por_idx on public.invitaciones (creado_por);
