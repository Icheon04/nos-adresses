-- À coller dans Supabase > SQL Editor > New query, puis "Run".
create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text,
  address text,
  collection text,
  note text,
  visited boolean not null default false,
  place_id text,
  lat double precision,
  lng double precision,
  added_by text,
  created_at timestamptz not null default now()
);

-- Seules les personnes connectées (vos deux comptes) lisent et modifient.
alter table public.places enable row level security;
create policy "connectés : lecture" on public.places for select to authenticated using (true);
create policy "connectés : ajout" on public.places for insert to authenticated with check (true);
create policy "connectés : modification" on public.places for update to authenticated using (true);
create policy "connectés : suppression" on public.places for delete to authenticated using (true);

-- Mise à jour en direct quand l'autre ajoute un lieu.
alter publication supabase_realtime add table public.places;

-- Si la table existait déjà (version 1) :
alter table public.places add column if not exists place_id text;
