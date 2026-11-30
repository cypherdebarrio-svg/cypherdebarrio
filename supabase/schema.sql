-- Cypher de Barrio: esquema de base de datos para Supabase.
-- Pégalo completo en Supabase > SQL Editor y pulsa Run. Se puede correr más de una vez.
-- Cambia cypherdebarrio@gmail.com por el correo que entra al panel.

-- ---------- quién administra ----------
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;
insert into public.admins (email) values (lower('cypherdebarrio@gmail.com')) on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- publicaciones: cyphers, noticias, lanzamientos, agenda, galerías ----------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('cypher','noticia','lanzamiento','agenda','galeria')),
  status text not null default 'draft' check (status in ('draft','published')),
  title text check (char_length(title) <= 200),
  artist text check (char_length(artist) <= 120),
  city text check (char_length(city) <= 120),
  date date,
  time text check (char_length(time) <= 40),
  place text check (char_length(place) <= 200),
  url text check (url is null or url = '' or url ~* '^https://'),
  image text check (char_length(image) <= 500),
  photos text[] not null default '{}',
  author text check (char_length(author) <= 120),
  source text check (char_length(source) <= 200),
  source_url text check (source_url is null or source_url = '' or source_url ~* '^https://'),
  photographer text check (char_length(photographer) <= 120),
  body text check (char_length(body) <= 20000),
  featured boolean not null default false,
  submission_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.items enable row level security;
drop policy if exists items_read on public.items;
create policy items_read on public.items for select
  using (status = 'published' or public.is_admin());
drop policy if exists items_admin on public.items;
create policy items_admin on public.items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- envíos de artistas (sin cuenta) ----------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'cypher' check (kind in ('cypher','escena')),
  name text not null check (char_length(name) between 1 and 120),
  city text check (char_length(city) <= 120),
  social text check (char_length(social) <= 120),
  email text not null check (char_length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  link text check (link is null or link = '' or (link ~* '^https://' and char_length(link) <= 1000)),
  format text check (char_length(format) <= 40),
  beat text check (char_length(beat) <= 300),
  notes text check (char_length(notes) <= 3000),
  tipo text check (char_length(tipo) <= 40),
  event_date date,
  message text check (char_length(message) <= 5000),
  perm boolean not null default false,
  authorized boolean not null default false,
  status text not null default 'recibido'
    check (status in ('recibido','seleccionado','borrador','publicado','descartado')),
  item_id uuid references public.items(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint cypher_needs_link_and_consent
    check (kind <> 'cypher' or (coalesce(link,'') ~* '^https://' and perm and authorized)),
  constraint escena_needs_message
    check (kind <> 'escena' or char_length(coalesce(message,'')) > 0)
);
alter table public.submissions enable row level security;
drop policy if exists subs_insert on public.submissions;
create policy subs_insert on public.submissions for insert to anon, authenticated
  with check (status = 'recibido' and item_id is null);
drop policy if exists subs_admin_read on public.submissions;
create policy subs_admin_read on public.submissions for select to authenticated
  using (public.is_admin());
drop policy if exists subs_admin_update on public.submissions;
create policy subs_admin_update on public.submissions for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists subs_admin_delete on public.submissions;
create policy subs_admin_delete on public.submissions for delete to authenticated
  using (public.is_admin());

-- ---------- instrumentales para el entrenador ----------
create table if not exists public.beats (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  producer text not null check (char_length(producer) between 1 and 120),
  file_path text not null check (char_length(file_path) <= 500),
  bpm int check (bpm between 40 and 220),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.beats enable row level security;
drop policy if exists beats_read on public.beats;
create policy beats_read on public.beats for select using (active or public.is_admin());
drop policy if exists beats_admin on public.beats;
create policy beats_admin on public.beats for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- archivos: miniaturas, fotos y beats ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 26214400,
  array['image/jpeg','image/png','image/webp','image/gif','audio/mpeg','audio/mp4','audio/x-m4a','audio/aac','audio/wav','audio/x-wav','audio/ogg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists media_admin_insert on storage.objects;
create policy media_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin());
drop policy if exists media_admin_update on storage.objects;
create policy media_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin());
drop policy if exists media_admin_delete on storage.objects;
create policy media_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());

-- ---------- los seis cyphers que ya estaban en la página ----------
insert into public.items (type, status, artist, title, city, date, url, image, featured)
select * from (values
  ('cypher','published','Raysben El Complemento','Así suena la calle en Cali, Session #2','Cali','2026-10-23'::date,'https://www.youtube.com/watch?v=jBpPMA2Js4Q','assets/thumbs/raysben.jpg',true),
  ('cypher','published','Sceja','Cypher Session #1',null,'2025-06-02'::date,'https://www.youtube.com/watch?v=z2fgm8DJB1c','assets/thumbs/sceja.jpg',false),
  ('cypher','published','Rtotradimension','Session 2',null,'2024-11-05'::date,'https://www.youtube.com/watch?v=8LuTRbbYVHA','assets/thumbs/rto.jpg',false),
  ('cypher','published','Lil Jhose ''El de la L''','Session 1',null,'2024-10-29'::date,'https://www.youtube.com/watch?v=T9mUU9SMQ1A','assets/thumbs/jhose.jpg',false),
  ('cypher','published','Jean On Fire','Session 02',null,'2024-04-19'::date,'https://www.youtube.com/watch?v=4trl_tlsNKU','assets/thumbs/jean.jpg',false),
  ('cypher','published','Mykest','No quiero, Cypher Session',null,'2023-11-24'::date,'https://www.youtube.com/watch?v=UarDS5-lVMg','assets/thumbs/mykest.jpg',false)
) as v(type,status,artist,title,city,date,url,image,featured)
where not exists (select 1 from public.items where url = v.url);

-- ---------- permisos de la API (las reglas RLS de arriba siguen mandando) ----------
grant usage on schema public to anon, authenticated;
grant select on public.items, public.beats to anon, authenticated;
grant insert, update, delete on public.items, public.beats to authenticated;
grant insert on public.submissions to anon, authenticated;
grant select, update, delete on public.submissions to authenticated;

-- ---------- aceptación de la política de datos (Ley 1581 de 2012) ----------
alter table public.submissions add column if not exists privacy_ok boolean not null default false;
drop policy if exists subs_insert on public.submissions;
create policy subs_insert on public.submissions for insert to anon, authenticated
  with check (status = 'recibido' and item_id is null and privacy_ok);
