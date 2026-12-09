-- =====================================================================
-- Takstgruppen Aktiv: aktivitetsfeed med heiarop og kommentarer
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- Regler:
--   * Bare innloggede deltakere ser heiarop og kommentarer.
--   * Du kan gi én tommel opp per økt, og bare i ditt eget navn.
--   * Du kan bare slette dine egne heiarop og kommentarer. Admin kan
--     slette alle kommentarer.
--   * Kommentarer kan ikke endres, bare slettes. Maks 200 tegn.
--   * Slettes økten, forsvinner heiarop og kommentarer med den.
-- =====================================================================

-- Er den innloggede brukeren en registrert deltaker?
create or replace function app.er_deltaker()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.deltakere where id = auth.uid());
$$;

create table if not exists public.heiarop (
  aktivitet_id bigint not null references public.aktiviteter (id) on delete cascade,
  deltaker_id  uuid   not null default auth.uid() references public.deltakere (id) on delete cascade,
  opprettet    timestamptz not null default now(),
  primary key (aktivitet_id, deltaker_id)
);
create index if not exists heiarop_deltaker_idx on public.heiarop (deltaker_id);

create table if not exists public.kommentarer (
  id           bigint generated always as identity primary key,
  aktivitet_id bigint not null references public.aktiviteter (id) on delete cascade,
  deltaker_id  uuid   not null default auth.uid() references public.deltakere (id) on delete cascade,
  tekst        text   not null check (char_length(btrim(tekst)) between 1 and 200),
  opprettet    timestamptz not null default now()
);
create index if not exists kommentarer_aktivitet_idx on public.kommentarer (aktivitet_id, opprettet);
create index if not exists kommentarer_deltaker_idx on public.kommentarer (deltaker_id);

alter table public.heiarop     enable row level security;
alter table public.kommentarer enable row level security;

-- Heiarop
drop policy if exists "deltakere ser heiarop" on public.heiarop;
create policy "deltakere ser heiarop" on public.heiarop
  for select to authenticated using (app.er_deltaker());
drop policy if exists "gi eget heiarop" on public.heiarop;
create policy "gi eget heiarop" on public.heiarop
  for insert to authenticated with check (deltaker_id = auth.uid() and app.er_deltaker());
drop policy if exists "fjern eget heiarop" on public.heiarop;
create policy "fjern eget heiarop" on public.heiarop
  for delete to authenticated using (deltaker_id = auth.uid() or app.er_admin());

-- Kommentarer
drop policy if exists "deltakere ser kommentarer" on public.kommentarer;
create policy "deltakere ser kommentarer" on public.kommentarer
  for select to authenticated using (app.er_deltaker());
drop policy if exists "skriv egen kommentar" on public.kommentarer;
create policy "skriv egen kommentar" on public.kommentarer
  for insert to authenticated with check (deltaker_id = auth.uid() and app.er_deltaker());
drop policy if exists "slett egen kommentar" on public.kommentarer;
create policy "slett egen kommentar" on public.kommentarer
  for delete to authenticated using (deltaker_id = auth.uid() or app.er_admin());

-- Tilganger (nye tabeller får ikke tilgang automatisk). Ingen endring
-- (update) for noen: kommentarer kan bare slettes og skrives på nytt.
revoke all on public.heiarop, public.kommentarer from anon, authenticated;
grant select, insert, delete on public.heiarop, public.kommentarer to authenticated;
grant all on public.heiarop, public.kommentarer to service_role;
grant usage, select on sequence public.kommentarer_id_seq to authenticated, service_role;
grant execute on function app.er_deltaker() to authenticated, service_role;
revoke execute on function app.er_deltaker() from anon;
