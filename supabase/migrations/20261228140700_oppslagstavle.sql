-- =====================================================================
-- Takstgruppen Aktiv: oppslagstavle («Dette jobber vi med»)
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- Regler:
--   * Alle innloggede deltakere kan lese tavla.
--   * Bare admin kan skrive, endre og slette oppslag.
-- =====================================================================

-- Er den innloggede brukeren en registrert deltaker? (Samme som i heiarop.)
create or replace function app.er_deltaker()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.deltakere where id = auth.uid());
$$;

create table if not exists public.oppslag (
  id        bigint generated always as identity primary key,
  tittel    text not null check (char_length(btrim(tittel)) between 1 and 80),
  tekst     text not null default '' check (char_length(tekst) <= 500),
  status    text not null default 'planlagt' check (status in ('planlagt', 'jobber', 'ferdig')),
  opprettet timestamptz not null default now(),
  oppdatert timestamptz not null default now()
);

-- Datoen på oppslaget settes av databasen hver gang det endres.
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
create trigger oppslag_oppdatert before update on public.oppslag
  for each row execute function app.sett_oppslag_oppdatert();

alter table public.oppslag enable row level security;

drop policy if exists "deltakere leser oppslag" on public.oppslag;
create policy "deltakere leser oppslag" on public.oppslag
  for select to authenticated using (app.er_deltaker());
drop policy if exists "admin skriver oppslag" on public.oppslag;
create policy "admin skriver oppslag" on public.oppslag
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

-- Tilganger (nye tabeller får ikke tilgang automatisk).
revoke all on public.oppslag from anon, authenticated;
grant select, delete on public.oppslag to authenticated;
grant insert (tittel, tekst, status), update (tittel, tekst, status) on public.oppslag to authenticated;
grant all on public.oppslag to service_role;
grant usage, select on sequence public.oppslag_id_seq to authenticated, service_role;
grant execute on function app.er_deltaker() to authenticated, service_role;
revoke execute on function app.er_deltaker() from anon;

-- De første oppslagene. Legges bare inn når tavla er tom. Admin kan endre
-- og slette dem i appen etterpå.
insert into public.oppslag (tittel, tekst, status)
select v.tittel, v.tekst, v.status
  from (values
    (1, 'Glemt å registrere en økt?', 'Admin skal kunne legge inn økter for deg også etter at fristen er ute.', 'jobber'),
    (2, 'Egen oversikt for ansatte', 'En egen visning for ansatte i Takstgruppen, i tillegg til listene der alle er med.', 'jobber'),
    (3, 'Informasjon om personvern', 'Infosiden skal forklare hvilke opplysninger appen lagrer, og hva de brukes til.', 'jobber'),
    (4, 'Ny innlogging', 'Vi ser på hvordan innloggingen skal være når appen tas i bruk av flere.', 'planlagt'),
    (5, 'Konkurranser mellom avdelinger', 'En idé vi vurderer: egne visninger per avdeling, så avdelingene kan konkurrere internt.', 'planlagt')
  ) v(nr, tittel, tekst, status)
 where not exists (select 1 from public.oppslag)
 order by v.nr desc;
