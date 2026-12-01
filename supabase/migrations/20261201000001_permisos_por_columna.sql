-- Hornalla: el UPDATE se limita a las columnas que la app edita (hallado en la prueba de punta a punta del 1-dic-2026).
-- Antes, un editor podía cambiar organizaciones.creado_por (y saltar el tope de 5 por cuenta) y un admin podía
-- reescribir miembros.usuario_id para sumar a otra cuenta sin invitación.
revoke update on public.organizaciones, public.miembros, public.perfiles from authenticated;
grant update (nombre, alias, titular, mensaje, grupo, opciones) on public.organizaciones to authenticated;
grant update (rol) on public.miembros to authenticated;
grant update (apodo) on public.perfiles to authenticated;
