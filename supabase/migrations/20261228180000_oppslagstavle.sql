-- =====================================================================
-- Takstgruppen Aktiv: oppslagstavle med ønsker fra deltakerne
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger, også hvis en tidligere utgave av
-- oppslagstavla allerede er kjørt.
--
-- Regler:
--   * Alle innloggede deltakere kan lese tavla.
--   * Alle deltakere kan sende inn ønsker, bare i eget navn. Navnet vises
--     for alle, også hvis deltakeren er skjult i listene.
--   * Du kan slette ditt eget ønske så lenge det ikke er tatt videre.
--   * Bare admin kan legge ut andre oppslag, endre, flytte og slette.
--   * Slettes kontoen, blir ønsket stående uten navn.
-- =====================================================================

create table if not exists public.oppslag (
  id        bigint generated always as identity primary key,
  tittel    text not null check (char_length(btrim(tittel)) between 1 and 80),
  tekst     text not null default '' check (char_length(tekst) <= 500),
  status    text not null default 'planlagt',
  opprettet timestamptz not null default now(),
  oppdatert timestamptz not null default now()
);
alter table public.oppslag
  add column if not exists innsender uuid references public.deltakere (id) on delete set null;
create index if not exists oppslag_innsender_idx on public.oppslag (innsender);
alter table public.oppslag drop constraint if exists oppslag_status_check;
alter table public.oppslag add constraint oppslag_status_check
  check (status in ('onske', 'planlagt', 'jobber', 'ferdig'));

-- Datoen på oppslaget settes av databasen hver gang innholdet endres.
create or replace function app.sett_oppslag_oppdatert()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.oppdatert := now();
  return new;
end;
$$;
drop trigger if exists oppslag_oppdatert on public.oppslag;
create trigger oppslag_oppdatert before update of tittel, tekst, status on public.oppslag
  for each row execute function app.sett_oppslag_oppdatert();

-- Innsenderen settes av databasen, så ingen kan skrive i andres navn.
create or replace function app.sett_oppslag_innsender()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.innsender := case when new.status = 'onske' then auth.uid() end;
  return new;
end;
$$;
drop trigger if exists oppslag_innsender on public.oppslag;
create trigger oppslag_innsender before insert on public.oppslag
  for each row execute function app.sett_oppslag_innsender();

alter table public.oppslag enable row level security;

drop policy if exists "admin og moderatorer leser oppslag" on public.oppslag;
drop policy if exists "deltakere leser oppslag" on public.oppslag;
create policy "deltakere leser oppslag" on public.oppslag
  for select to authenticated using (app.er_deltaker());
drop policy if exists "send inn eget ønske" on public.oppslag;
create policy "send inn eget ønske" on public.oppslag
  for insert to authenticated with check (status = 'onske' and innsender = auth.uid() and app.er_deltaker());
drop policy if exists "slett eget ønske" on public.oppslag;
create policy "slett eget ønske" on public.oppslag
  for delete to authenticated using (status = 'onske' and innsender = auth.uid());
drop policy if exists "admin skriver oppslag" on public.oppslag;
create policy "admin skriver oppslag" on public.oppslag
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

-- Tilganger (nye tabeller får ikke tilgang automatisk).
revoke all on public.oppslag from anon, authenticated;
grant select, delete on public.oppslag to authenticated;
grant insert (tittel, tekst, status), update (tittel, tekst, status) on public.oppslag to authenticated;
grant all on public.oppslag to service_role;
grant usage, select on sequence public.oppslag_id_seq to authenticated, service_role;

-- Tavla med navnet på den som sendte inn ønsket. Egen funksjon, fordi
-- deltakerne ellers ikke skal kunne lese andres profil. Gir bare navnet.
create or replace function public.oppslagsliste()
returns table (id bigint, tittel text, tekst text, status text, oppdatert timestamptz, innsender uuid, innsendernavn text)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.tittel, o.tekst, o.status, o.oppdatert, o.innsender, d.navn
    from public.oppslag o
    left join public.deltakere d on d.id = o.innsender
   where app.er_deltaker()
   order by o.oppdatert desc, o.id desc;
$$;
revoke execute on function public.oppslagsliste() from public, anon;
grant execute on function public.oppslagsliste() to authenticated;

-- De første oppslagene. Legges bare inn når tavla er tom. Admin kan endre
-- og slette dem i appen etterpå.
insert into public.oppslag (tittel, tekst, status)
select v.tittel, v.tekst, v.status
  from (values
    (1, 'Glemt å registrere en økt?', 'Admin eller en moderator kan nå legge den inn for deg, også etter at fristen er ute.', 'ferdig'),
    (2, 'Egen oversikt for ansatte', 'En egen visning for ansatte i Takstgruppen, i tillegg til listene der alle er med.', 'ferdig'),
    (3, 'Informasjon om personvern', 'Infosiden forklarer nå hvilke opplysninger appen lagrer, og hva de brukes til.', 'ferdig'),
    (4, 'Ny innlogging', 'Vi ser på hvordan innloggingen skal være når appen tas i bruk av flere.', 'planlagt'),
    (5, 'Konkurranser mellom avdelinger', 'En idé vi vurderer: egne visninger per avdeling, så avdelingene kan konkurrere internt.', 'planlagt')
  ) v(nr, tittel, tekst, status)
 where not exists (select 1 from public.oppslag)
 order by v.nr desc;

-- Gi API-et beskjed om den nye funksjonen med en gang.
notify pgrst, 'reload schema';
