-- ============================================================
--  ALMACÉN · Esquema final (Supabase)
--  Pega todo este archivo en: Supabase → SQL Editor → Run
-- ============================================================

create extension if not exists "pgcrypto";

-- ---------- PERFILES (rol de cada usuario) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'trabajador' check (role in ('encargado','trabajador')),
  created_at timestamptz not null default now()
);

-- ---------- PRODUCTOS ----------
create table if not exists public.products (
  id text primary key,
  name text not null unique,
  category text not null,
  stock numeric not null default 0,
  unit text not null default 'unidades',
  min numeric not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------- MOVIMIENTOS ----------
create table if not exists public.movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  person text not null,
  product_id text references public.products(id) on delete set null,
  product_name text not null,
  type text not null check (type in ('salida','entrada')),
  quantity numeric not null check (quantity > 0),
  unit text not null,
  note text not null default '',
  synced_excel boolean not null default false,
  admin_seen boolean not null default false
);

create index if not exists movements_created_at_idx on public.movements (created_at desc);
create index if not exists movements_synced_idx on public.movements (synced_excel);

-- ---------- SOLICITUDES ----------
create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  product_id text references public.products(id) on delete set null,
  product_name text not null,
  unit text not null,
  quantity numeric not null check (quantity > 0),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_name text not null,
  status text not null default 'pendiente' check (status in ('pendiente','completada')),
  note text not null default ''
);

create index if not exists requests_created_at_idx on public.requests (created_at desc);
create index if not exists requests_status_idx on public.requests (status);

-- ---------- UTILIDADES / ROLES ----------
create or replace function public.is_encargado()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists(select 1 from profiles where id = auth.uid() and role = 'encargado') $$;

-- Se crea el perfil automáticamente al darse de alta un usuario
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_role text := coalesce(new.raw_user_meta_data->>'role', 'trabajador');
begin
  if v_role not in ('encargado','trabajador') then v_role := 'trabajador'; end if;
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', coalesce(new.raw_user_meta_data->>'name','')), v_role)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- REGISTRO DE MOVIMIENTOS (transaccional) ----------
-- Valida existencias, actualiza el stock y guarda el movimiento de forma atómica.
create or replace function public.register_movement(
  p_product_id text,
  p_quantity numeric,
  p_type text,
  p_person text,
  p_note text default ''
) returns public.movements
language plpgsql security definer set search_path = public
as $$
declare
  v_product public.products;
  v_movement public.movements;
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;
  if p_type not in ('salida','entrada') then
    raise exception 'Tipo de movimiento no válido';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad debe ser mayor que 0';
  end if;
  if p_person is null or length(trim(p_person)) = 0 then
    raise exception 'Falta la persona que realiza el movimiento';
  end if;

  select * into v_product from public.products where id = p_product_id for update;
  if not found then
    raise exception 'Producto no encontrado';
  end if;
  if p_type = 'salida' and v_product.stock < p_quantity then
    raise exception 'No hay existencias suficientes de % (disponibles: %)', v_product.name, v_product.stock;
  end if;

  update public.products
     set stock = round((stock + case when p_type = 'entrada' then p_quantity else -p_quantity end)::numeric, 4),
         updated_at = now()
   where id = p_product_id
   returning * into v_product;

  insert into public.movements (person, product_id, product_name, type, quantity, unit, note, admin_seen)
  values (trim(p_person), p_product_id, v_product.name, p_type, p_quantity, v_product.unit, coalesce(p_note, ''), public.is_encargado())
  returning * into v_movement;

  return v_movement;
end $$;

-- ---------- PERMISOS (RLS) ----------
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.movements enable row level security;

-- Profiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles for select
  to authenticated using (id = auth.uid() or public.is_encargado());

-- Nota: el alta y la modificación de perfiles los hacen el trigger de registro
-- y la Edge Function "admin-users" (rol de servicio). No se permite que el
-- cliente inserte ni actualice perfiles: evita que un trabajador se asigne
-- a sí mismo el rol de encargado.

drop policy if exists "profiles_delete" on public.profiles;
create policy "profiles_delete" on public.profiles for delete
  to authenticated using (public.is_encargado());

-- Products (lectura para todos los autenticados; escritura solo encargado)
drop policy if exists "products_select" on public.products;
create policy "products_select" on public.products for select
  to authenticated using (true);

drop policy if exists "products_insert" on public.products;
create policy "products_insert" on public.products for insert
  to authenticated with check (public.is_encargado());

drop policy if exists "products_update" on public.products;
create policy "products_update" on public.products for update
  to authenticated using (public.is_encargado()) with check (public.is_encargado());

drop policy if exists "products_delete" on public.products;
create policy "products_delete" on public.products for delete
  to authenticated using (public.is_encargado());

-- Movements (lectura para todos los autenticados; el alta es SOLO vía RPC;
-- el encargado marca sincronización con Excel y notificaciones leídas)
drop policy if exists "movements_select" on public.movements;
create policy "movements_select" on public.movements for select
  to authenticated using (true);

drop policy if exists "movements_update" on public.movements;
create policy "movements_update" on public.movements for update
  to authenticated using (public.is_encargado()) with check (public.is_encargado());

-- Requests (trabajadores crean sus solicitudes; encargado ve todas y actualiza estado)
drop policy if exists "requests_select" on public.requests;
create policy "requests_select" on public.requests for select
  to authenticated using (user_id = auth.uid() or public.is_encargado());

drop policy if exists "requests_insert" on public.requests;
create policy "requests_insert" on public.requests for insert
  to authenticated with check (user_id = auth.uid());

drop policy if exists "requests_update" on public.requests;
create policy "requests_update" on public.requests for update
  to authenticated using (public.is_encargado() or user_id = auth.uid()) with check (public.is_encargado() or user_id = auth.uid());

-- ---------- TIEMPO REAL ----------
alter publication supabase_realtime add table public.movements;
alter publication supabase_realtime add table public.products;
alter publication supabase_realtime add table public.requests;

-- ---------- CATÁLOGO INICIAL ----------
insert into public.products (id, name, category, stock, unit, min) values
  ('ven-broditop-gel','Broditop Gel','Venenos',15,'unidades',0),
  ('ven-bloque-parafrina','Bloque Parafrina','Venenos',15,'unidades',0),
  ('ven-roefin','Roefin','Venenos',15,'kg',5),
  ('ven-harmonix-pasta','Harmonix Pasta','Venenos',15,'kg',0),
  ('ins-ecorex-one','Ecorex Gel One','Insecticidas',15,'unidades',0),
  ('ins-advion','Advion Gel','Insecticidas',15,'unidades',0),
  ('ins-magnum','Magnum Gel','Insecticidas',15,'unidades',0),
  ('qui-larvigen','Larvigen','Productos químicos',15,'unidades',0),
  ('tra-trapper-max','Trapper Max','Trampas',15,'unidades',0),
  ('tra-monitoreo','Trampas Monitoreo','Trampas',15,'unidades',0),
  ('tra-mosqueros-con','Mosqueros con atrayente','Trampas',15,'unidades',0),
  ('tra-mosqueros-sin','Mosqueros sin atrayente','Trampas',15,'unidades',0),
  ('eq-detector-gases','Detector de gases','Equipos',5,'unidades',1),
  ('eq-traje-proteccion','Traje de protección','Equipos',3,'unidades',1),
  ('eq-botas-seguridad','Botas de seguridad','Equipos',10,'pares',2),
  ('eq-guantes-nitrilo','Guantes de nitrilo','Equipos',50,'cajas',5)
on conflict (id) do nothing;
