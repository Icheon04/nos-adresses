-- Let's eat / Nos adresses : listes d'adresses partagées, connexion Google.
-- À coller dans Supabase > SQL Editor > New query, puis "Run". Peut être relancé sans risque.

-- Listes
create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

-- Membres d'une liste (le créateur y est ajouté automatiquement)
create table if not exists public.list_members (
  list_id uuid not null references public.lists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  email text,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (list_id, user_id)
);

-- Invitations en attente, par e-mail Google
create table if not exists public.list_invites (
  list_id uuid not null references public.lists on delete cascade,
  email text not null,
  invited_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (list_id, email)
);

-- Lieux
create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  list_id uuid references public.lists on delete cascade,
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
alter table public.places add column if not exists list_id uuid references public.lists on delete cascade;
alter table public.places add column if not exists place_id text;
alter table public.places add column if not exists category text; -- Restaurants, Desserts, Activités… (v1.1.0)
create index if not exists places_list_idx on public.places (list_id);

-- Fonctions utilitaires (security definer : elles lisent les membres sans boucle de règles)
create or replace function public.is_member(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.list_members where list_id = l and user_id = auth.uid());
$$;

create or replace function public.add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.list_members (list_id, user_id, email, role)
  values (new.id, new.owner_id, lower(auth.jwt() ->> 'email'), 'owner')
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists lists_add_owner on public.lists;
create trigger lists_add_owner after insert on public.lists for each row execute function public.add_owner_member();

-- À la connexion : transforme les invitations reçues en adhésions. Renvoie le nombre de listes rejointes.
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email'); n integer;
begin
  if auth.uid() is null or me is null then return 0; end if;
  insert into public.list_members (list_id, user_id, email)
    select list_id, auth.uid(), me from public.list_invites where lower(email) = me
  on conflict do nothing;
  get diagnostics n = row_count;
  delete from public.list_invites where lower(email) = me;
  return n;
end $$;

-- Droits de base pour les personnes connectées (les règles ci-dessous filtrent ensuite les lignes).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.lists, public.list_members, public.list_invites, public.places to authenticated;
grant execute on function public.is_member(uuid), public.accept_invites() to authenticated;

-- Règles d'accès : on ne voit et ne modifie que les listes dont on est membre.
alter table public.lists enable row level security;
alter table public.list_members enable row level security;
alter table public.list_invites enable row level security;
alter table public.places enable row level security;

drop policy if exists "lists: lire" on public.lists;
drop policy if exists "lists: créer" on public.lists;
drop policy if exists "lists: renommer" on public.lists;
drop policy if exists "lists: supprimer" on public.lists;
create policy "lists: lire" on public.lists for select to authenticated using (owner_id = auth.uid() or public.is_member(id));
create policy "lists: créer" on public.lists for insert to authenticated with check (owner_id = auth.uid());
create policy "lists: renommer" on public.lists for update to authenticated using (public.is_member(id));
create policy "lists: supprimer" on public.lists for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "membres: lire" on public.list_members;
drop policy if exists "membres: retirer" on public.list_members;
create policy "membres: lire" on public.list_members for select to authenticated using (public.is_member(list_id));
create policy "membres: retirer" on public.list_members for delete to authenticated using (
  user_id = auth.uid() or exists (select 1 from public.lists l where l.id = list_id and l.owner_id = auth.uid())
);

drop policy if exists "invitations: lire" on public.list_invites;
drop policy if exists "invitations: créer" on public.list_invites;
drop policy if exists "invitations: annuler" on public.list_invites;
create policy "invitations: lire" on public.list_invites for select to authenticated using (public.is_member(list_id));
create policy "invitations: créer" on public.list_invites for insert to authenticated with check (public.is_member(list_id));
create policy "invitations: annuler" on public.list_invites for delete to authenticated using (public.is_member(list_id));

drop policy if exists "connectés : lecture" on public.places;
drop policy if exists "connectés : ajout" on public.places;
drop policy if exists "connectés : modification" on public.places;
drop policy if exists "connectés : suppression" on public.places;
drop policy if exists "lieux: lire" on public.places;
drop policy if exists "lieux: ajouter" on public.places;
drop policy if exists "lieux: modifier" on public.places;
drop policy if exists "lieux: supprimer" on public.places;
create policy "lieux: lire" on public.places for select to authenticated using (public.is_member(list_id));
create policy "lieux: ajouter" on public.places for insert to authenticated with check (public.is_member(list_id));
create policy "lieux: modifier" on public.places for update to authenticated using (public.is_member(list_id)) with check (public.is_member(list_id));
create policy "lieux: supprimer" on public.places for delete to authenticated using (public.is_member(list_id));

-- Mise à jour en direct quand l'autre personne ajoute un lieu.
do $$ begin
  alter publication supabase_realtime add table public.places;
exception when duplicate_object then null; end $$;

-- Alertes « à proximité » (Raccourci iOS) : chaque personne a un lien personnel secret.
-- Le Raccourci envoie la position ; la fonction « proches » répond par le texte de la notification.
create table if not exists public.nearby_keys (
  key uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users on delete cascade,
  minutes integer not null default 10 check (minutes between 1 and 60),
  sent jsonb not null default '{}',
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.nearby_keys to authenticated;
alter table public.nearby_keys enable row level security;
drop policy if exists "alertes: les miennes" on public.nearby_keys;
create policy "alertes: les miennes" on public.nearby_keys for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Lieux pas encore testés à moins de `minutes` à pied (≈ 70 m à vol d'oiseau par minute, détours compris),
-- dans toutes les listes de la personne. Un même lieu n'est signalé qu'une fois toutes les 12 heures,
-- sauf en mode essai (rien n'est retenu).
create or replace function public.nearby_for_key(k uuid, my_lat double precision, my_lng double precision, essai boolean default false)
returns table (id uuid, name text, address text, distance_m integer, minutes integer)
language plpgsql security definer set search_path = public as $$
declare u uuid; mins integer; s jsonb;
begin
  select nk.user_id, nk.minutes, nk.sent into u, mins, s from public.nearby_keys nk where nk.key = k for update;
  if u is null then raise exception 'lien inconnu'; end if;
  create temp table if not exists _proches (id uuid, name text, address text, distance_m integer, minutes integer) on commit drop;
  truncate _proches;
  insert into _proches
    select x.id, x.name, x.address, round(x.m)::integer, greatest(1, round(x.m / 70))::integer
    from (
      select distinct on (p.id) p.id, p.name, p.address,
        12742000 * asin(sqrt(power(sin(radians(p.lat - my_lat) / 2), 2)
          + cos(radians(my_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - my_lng) / 2), 2))) as m
      from public.places p join public.list_members lm on lm.list_id = p.list_id and lm.user_id = u
      where p.lat is not null and p.lng is not null and not p.visited
    ) x
    where x.m <= mins * 70
      and (essai or coalesce((s ->> x.id::text)::timestamptz, '-infinity') < now() - interval '12 hours');
  if not essai then
    update public.nearby_keys nk set sent = (
      select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(nk.sent) e
      where (e.value #>> '{}')::timestamptz > now() - interval '12 hours'
    ) || coalesce((select jsonb_object_agg(pr.id::text, to_jsonb(now())) from _proches pr), '{}')
    where nk.key = k;
  end if;
  return query select pr.id, pr.name, pr.address, pr.distance_m, pr.minutes from _proches pr order by pr.distance_m;
end $$;
revoke all on function public.nearby_for_key(uuid, double precision, double precision, boolean) from public, anon, authenticated;

-- Raccourci iOS « Let's Eat » dans la feuille de partage d'Instagram : chaque personne a un lien personnel secret.
-- Le Raccourci envoie le lien du post à la fonction « partage », qui le range dans « inbox » ;
-- l'app affiche ensuite « N posts envoyés depuis Instagram » et lance l'IA sur chacun.
create table if not exists public.share_keys (
  key uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  url text not null,
  created_at timestamptz not null default now(),
  unique (user_id, url)
);
grant select, insert, update, delete on public.share_keys to authenticated;
grant select, delete on public.inbox to authenticated;
alter table public.share_keys enable row level security;
alter table public.inbox enable row level security;
drop policy if exists "partage: le mien" on public.share_keys;
create policy "partage: le mien" on public.share_keys for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "boîte: la mienne" on public.inbox;
create policy "boîte: la mienne" on public.inbox for all to authenticated using (user_id = auth.uid());

-- Appelée seulement par la fonction « partage » (pas depuis l'app) : range un post, sans doublon, 200 au plus.
-- Renvoie le nombre de posts en attente. essai = vérifie le lien sans rien ranger.
create or replace function public.inbox_add(k uuid, u text, essai boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare uid uuid; n integer;
begin
  select sk.user_id into uid from public.share_keys sk where sk.key = k;
  if uid is null then raise exception 'lien inconnu'; end if;
  if not essai then
    insert into public.inbox (user_id, url) values (uid, left(u, 2000))
      on conflict (user_id, url) do update set created_at = now();
    delete from public.inbox where id in (
      select i.id from public.inbox i where i.user_id = uid order by i.created_at desc offset 200);
  end if;
  select count(*) into n from public.inbox where user_id = uid;
  return n;
end $$;
revoke all on function public.inbox_add(uuid, text, boolean) from public, anon, authenticated;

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
