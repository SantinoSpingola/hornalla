-- Hornalla: permisos (RLS), funciones de equipo y disparadores.
-- Roles: admin (todo, incluido el equipo), editor (carga y edita datos), lectura (solo mira).

-- ───────── Ayudas para las políticas (en un esquema no expuesto por la API) ─────────
create or replace function privado.rol_en(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select m.rol from public.miembros m where m.org_id = p_org and m.usuario_id = (select auth.uid());
$$;

create or replace function privado.es_miembro(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.miembros m where m.org_id = p_org and m.usuario_id = (select auth.uid()));
$$;

create or replace function privado.puede_editar(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.miembros m where m.org_id = p_org and m.usuario_id = (select auth.uid()) and m.rol in ('admin', 'editor'));
$$;

create or replace function privado.es_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.miembros m where m.org_id = p_org and m.usuario_id = (select auth.uid()) and m.rol = 'admin');
$$;

revoke all on all functions in schema privado from public, anon;
grant execute on all functions in schema privado to authenticated;

-- ───────── Sello de cambio: lo pone siempre el servidor ─────────
create or replace function privado.sellar()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.actualizado_en := now();
  new.actualizado_por := auth.uid();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['organizaciones', 'ingresos', 'gastos', 'raciones', 'inventario', 'movimientos', 'recetas', 'comidas'] loop
    execute format('create trigger sellar before insert or update on public.%I for each row execute function privado.sellar()', t);
  end loop;
end $$;

-- ───────── Perfil automático al crear la cuenta ─────────
create or replace function privado.nuevo_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
create trigger nuevo_perfil after insert on auth.users for each row execute function privado.nuevo_perfil();

-- ───────── Permisos de tabla: nada para anónimos ─────────
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select, update on public.perfiles to authenticated;
grant select, update on public.organizaciones to authenticated;
grant select, update, delete on public.miembros to authenticated;
grant select, delete on public.invitaciones to authenticated;
grant select, insert, update on public.ingresos, public.gastos, public.raciones, public.inventario,
  public.movimientos, public.recetas, public.comidas to authenticated;
-- Sin DELETE en los datos: se borra con borrado = true para que los otros dispositivos se enteren.

alter table public.perfiles enable row level security;
alter table public.organizaciones enable row level security;
alter table public.miembros enable row level security;
alter table public.invitaciones enable row level security;
alter table public.ingresos enable row level security;
alter table public.gastos enable row level security;
alter table public.raciones enable row level security;
alter table public.inventario enable row level security;
alter table public.movimientos enable row level security;
alter table public.recetas enable row level security;
alter table public.comidas enable row level security;

-- Perfiles: el propio y los de quienes comparten organización (para ver el apodo del equipo).
create policy perfiles_ver on public.perfiles for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1 from public.miembros yo join public.miembros otro on otro.org_id = yo.org_id
    where yo.usuario_id = (select auth.uid()) and otro.usuario_id = perfiles.id
  )
);
create policy perfiles_editar on public.perfiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Organizaciones: ver si sos miembro; editar los datos si sos admin o editor. Crear y borrar, por funciones.
create policy org_ver on public.organizaciones for select to authenticated using ((select privado.es_miembro(id)));
create policy org_editar on public.organizaciones for update to authenticated
  using ((select privado.puede_editar(id))) with check ((select privado.puede_editar(id)));

-- Equipo: lo ve todo el equipo; cambia roles el admin; sale uno mismo o lo saca un admin.
create policy miembros_ver on public.miembros for select to authenticated using ((select privado.es_miembro(org_id)));
create policy miembros_rol on public.miembros for update to authenticated
  using ((select privado.es_admin(org_id))) with check ((select privado.es_admin(org_id)));
create policy miembros_salir on public.miembros for delete to authenticated
  using (usuario_id = (select auth.uid()) or (select privado.es_admin(org_id)));

-- Invitaciones: solo admins (se crean con crear_invitacion).
create policy invitaciones_ver on public.invitaciones for select to authenticated using ((select privado.es_admin(org_id)));
create policy invitaciones_borrar on public.invitaciones for delete to authenticated using ((select privado.es_admin(org_id)));

-- Datos: ver si sos miembro; cargar y editar si sos admin o editor.
do $$
declare t text;
begin
  foreach t in array array['ingresos', 'gastos', 'raciones', 'inventario', 'movimientos', 'recetas', 'comidas'] loop
    execute format('create policy %1$s_ver on public.%1$I for select to authenticated using ((select privado.es_miembro(org_id)))', t);
    execute format('create policy %1$s_cargar on public.%1$I for insert to authenticated with check ((select privado.puede_editar(org_id)))', t);
    execute format('create policy %1$s_editar on public.%1$I for update to authenticated using ((select privado.puede_editar(org_id))) with check ((select privado.puede_editar(org_id)))', t);
  end loop;
end $$;

-- ───────── Que siempre quede al menos un admin ─────────
create or replace function privado.cuidar_ultimo_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.rol = 'admin'
     and (tg_op = 'DELETE' or new.rol <> 'admin')
     and exists (select 1 from public.organizaciones o where o.id = old.org_id)
     and not exists (select 1 from public.miembros m where m.org_id = old.org_id and m.rol = 'admin' and m.usuario_id <> old.usuario_id)
  then
    raise exception 'La organización tiene que tener al menos una persona administradora.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger cuidar_ultimo_admin before update or delete on public.miembros
  for each row execute function privado.cuidar_ultimo_admin();

-- ───────── Funciones públicas (RPC) ─────────

-- Crea una organización y deja a quien la crea como admin. Tope: 5 organizaciones creadas por cuenta.
create or replace function public.crear_organizacion(p_nombre text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'Tenés que iniciar sesión.' using errcode = '42501'; end if;
  if (select count(*) from public.organizaciones where creado_por = v_uid) >= 5 then
    raise exception 'Llegaste al máximo de 5 organizaciones por cuenta.' using errcode = 'P0001';
  end if;
  insert into public.organizaciones (nombre, creado_por)
    values (left(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g'), 60), v_uid)
    returning id into v_id;
  insert into public.miembros (org_id, usuario_id, rol) values (v_id, v_uid, 'admin');
  return v_id;
end;
$$;

-- Genera un código de 8 caracteres para sumar gente al equipo (vence en 7 días, hasta 10 usos).
create or replace function public.crear_invitacion(p_org uuid, p_rol text default 'editor')
returns text language plpgsql security definer set search_path = '' as $$
declare v_codigo text; v_abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not privado.es_admin(p_org) then raise exception 'Solo quien administra puede invitar.' using errcode = '42501'; end if;
  if p_rol not in ('admin', 'editor', 'lectura') then raise exception 'Rol no válido.' using errcode = '22023'; end if;
  loop
    v_codigo := '';
    for i in 1..8 loop
      v_codigo := v_codigo || substr(v_abc, 1 + floor(random() * length(v_abc))::int, 1);
    end loop;
    exit when not exists (select 1 from public.invitaciones where codigo = v_codigo);
  end loop;
  insert into public.invitaciones (org_id, codigo, rol, creado_por) values (p_org, v_codigo, p_rol, auth.uid());
  return v_codigo;
end;
$$;

-- Se suma al equipo con un código. Devuelve el id de la organización.
create or replace function public.unirse_con_codigo(p_codigo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_inv public.invitaciones;
begin
  if v_uid is null then raise exception 'Tenés que iniciar sesión.' using errcode = '42501'; end if;
  select * into v_inv from public.invitaciones
    where codigo = upper(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g'))
    for update;
  if not found or v_inv.vence_en < now() or v_inv.usos >= v_inv.usos_max then
    raise exception 'El código no existe o ya venció.' using errcode = 'P0002';
  end if;
  insert into public.miembros (org_id, usuario_id, rol) values (v_inv.org_id, v_uid, v_inv.rol)
    on conflict (org_id, usuario_id) do nothing;
  if found then update public.invitaciones set usos = usos + 1 where id = v_inv.id; end if;
  return v_inv.org_id;
end;
$$;

-- Borra la organización y todos sus datos (solo admin). No se puede deshacer.
create or replace function public.borrar_organizacion(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_admin(p_org) then raise exception 'Solo quien administra puede borrar la organización.' using errcode = '42501'; end if;
  delete from public.organizaciones where id = p_org;
end;
$$;

-- Borra la cuenta propia. Las organizaciones donde sos la única persona del equipo se borran con ella;
-- si sos el único admin de una organización con más gente, primero hay que pasarle el rol a alguien.
create or replace function public.borrar_mi_cuenta()
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Tenés que iniciar sesión.' using errcode = '42501'; end if;
  if exists (
    select 1 from public.miembros m
    where m.usuario_id = v_uid and m.rol = 'admin'
      and exists (select 1 from public.miembros o where o.org_id = m.org_id and o.usuario_id <> v_uid)
      and not exists (select 1 from public.miembros a where a.org_id = m.org_id and a.rol = 'admin' and a.usuario_id <> v_uid)
  ) then
    raise exception 'Sos la única persona administradora de una organización con equipo: pasale el rol a alguien antes de borrar tu cuenta.' using errcode = 'P0001';
  end if;
  delete from public.organizaciones o
    where exists (select 1 from public.miembros m where m.org_id = o.id and m.usuario_id = v_uid)
      and not exists (select 1 from public.miembros m where m.org_id = o.id and m.usuario_id <> v_uid);
  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.crear_organizacion(text), public.crear_invitacion(uuid, text), public.unirse_con_codigo(text),
  public.borrar_organizacion(uuid), public.borrar_mi_cuenta() from public, anon;
grant execute on function public.crear_organizacion(text), public.crear_invitacion(uuid, text), public.unirse_con_codigo(text),
  public.borrar_organizacion(uuid), public.borrar_mi_cuenta() to authenticated;

-- ───────── Tiempo real: los cambios de otro dispositivo llegan sin recargar ─────────
alter publication supabase_realtime add table public.organizaciones, public.ingresos, public.gastos, public.raciones,
  public.inventario, public.movimientos, public.recetas, public.comidas;
