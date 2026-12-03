-- Let's Eat 1.5.0 : catégories personnalisables, propres à chaque liste.
-- À coller dans Supabase > SQL Editor > New query, puis "Run". Peut être relancé sans risque.

-- Catégorie d'un lieu (enregistrée par son nom)
alter table public.places add column if not exists category text;

-- Catégories de chaque liste : nom, icône (emoji, 2 lettres ou image), couleur, ordre
create table if not exists public.list_categories (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists on delete cascade,
  name text not null,
  icon_kind text not null default 'emoji' check (icon_kind in ('emoji', 'letters', 'image')),
  icon text,
  color text,
  base text,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists list_categories_name_idx on public.list_categories (list_id, lower(name));

grant select, insert, update, delete on public.list_categories to authenticated;
alter table public.list_categories enable row level security;
drop policy if exists "catégories: lire" on public.list_categories;
drop policy if exists "catégories: ajouter" on public.list_categories;
drop policy if exists "catégories: modifier" on public.list_categories;
drop policy if exists "catégories: supprimer" on public.list_categories;
create policy "catégories: lire" on public.list_categories for select to authenticated using (public.is_member(list_id));
create policy "catégories: ajouter" on public.list_categories for insert to authenticated with check (public.is_member(list_id));
create policy "catégories: modifier" on public.list_categories for update to authenticated using (public.is_member(list_id)) with check (public.is_member(list_id));
create policy "catégories: supprimer" on public.list_categories for delete to authenticated using (public.is_member(list_id));

-- Mise à jour en direct chez l'autre personne
do $$ begin
  alter publication supabase_realtime add table public.list_categories;
exception when duplicate_object then null; end $$;
