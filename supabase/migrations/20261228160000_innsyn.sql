-- =====================================================================
-- Takstgruppen Aktiv: hvem ser hvilke opplysninger om deltakerne
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- REKKEFØLGE: ta først inn den nye appen i main og vent til den er ute.
-- Kjør så denne filen. (Eldre utgaver av appen leser tabellen deltakere
-- direkte, og ville bare funnet brukeren selv.)
-- Krever 20261228134000_tilknytning.sql og 20261228143000_moderator.sql.
--
-- Regler:
--   * E-post, kjønn, Strava-id og resten av raden i deltakere: bare
--     deltakeren selv og admin.
--   * Andre får navn, firma og ansatt/ekstern gjennom deltakerliste().
--   * Er deltakeren skjult: økter, påmelding, lag og merker ses bare av
--     deltakeren selv, moderator og admin. Laget får navn og poengsum
--     gjennom skjulte_lagbidrag(). Andre lag får bare summen.
--   * Skriver en skjult deltaker en kommentar eller gir tommel opp på en
--     annens økt, vises navnet der.
-- =====================================================================

-- Skjemaet app er ikke åpent i API-et, så listen kan ikke hentes utenfra.
create or replace function app.skjulte()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.deltakere where skjult_i_lister;
$$;
revoke execute on function app.skjulte() from public, anon;
grant execute on function app.skjulte() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Hvilke rader man kan lese. (select ...) gjør at funksjonene kjøres én
-- gang per spørring og ikke én gang per rad.
-- ---------------------------------------------------------------------
drop policy if exists "innloggede ser deltakere" on public.deltakere;
drop policy if exists "se egen profil" on public.deltakere;
create policy "se egen profil" on public.deltakere
  for select to authenticated using (id = (select auth.uid()) or (select app.er_admin()));

drop policy if exists "alle ser aktiviteter" on public.aktiviteter;
drop policy if exists "se synlige aktiviteter" on public.aktiviteter;
create policy "se synlige aktiviteter" on public.aktiviteter
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or (select app.kan_moderere())
    or ((select app.er_deltaker()) and deltaker_id not in (select app.skjulte())));

drop policy if exists "alle ser påmeldte" on public.aksjonsdeltakere;
drop policy if exists "se synlige påmeldte" on public.aksjonsdeltakere;
create policy "se synlige påmeldte" on public.aksjonsdeltakere
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or (select app.kan_moderere())
    or ((select app.er_deltaker()) and deltaker_id not in (select app.skjulte())));

drop policy if exists "alle ser lagmedlemmer" on public.lagmedlemmer;
drop policy if exists "se synlige lagmedlemmer" on public.lagmedlemmer;
create policy "se synlige lagmedlemmer" on public.lagmedlemmer
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or (select app.kan_moderere())
    or ((select app.er_deltaker()) and deltaker_id not in (select app.skjulte())));

drop policy if exists "alle leser tildelte merker" on public.tildelte_merker;
drop policy if exists "se synlige tildelte merker" on public.tildelte_merker;
create policy "se synlige tildelte merker" on public.tildelte_merker
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or (select app.kan_moderere())
    or ((select app.er_deltaker()) and deltaker_id not in (select app.skjulte())));

-- Heiarop og kommentarer følger økten: ser du ikke økten, ser du heller
-- ikke dem. (Spørringen mot aktiviteter følger reglene over.)
drop policy if exists "deltakere ser heiarop" on public.heiarop;
create policy "deltakere ser heiarop" on public.heiarop
  for select to authenticated using (
    (select app.er_deltaker()) and exists (select 1 from public.aktiviteter a where a.id = aktivitet_id));
drop policy if exists "gi eget heiarop" on public.heiarop;
create policy "gi eget heiarop" on public.heiarop
  for insert to authenticated with check (
    deltaker_id = auth.uid() and app.er_deltaker()
    and exists (select 1 from public.aktiviteter a where a.id = aktivitet_id));
drop policy if exists "deltakere ser kommentarer" on public.kommentarer;
create policy "deltakere ser kommentarer" on public.kommentarer
  for select to authenticated using (
    (select app.er_deltaker()) and exists (select 1 from public.aktiviteter a where a.id = aktivitet_id));
drop policy if exists "skriv egen kommentar" on public.kommentarer;
create policy "skriv egen kommentar" on public.kommentarer
  for insert to authenticated with check (
    deltaker_id = auth.uid() and app.er_deltaker()
    and exists (select 1 from public.aktiviteter a where a.id = aktivitet_id));

-- ---------------------------------------------------------------------
-- Det alle innloggede kan vite om hverandre. Skjulte deltakere er med
-- for moderator, admin og seg selv. For andre er de bare med hvis de har
-- kommentert eller heiet på en økt man kan se, og da bare med navn.
-- ---------------------------------------------------------------------
create or replace function public.deltakerliste()
returns table (id uuid, navn text, type text, firma text, tilknytning text, skjult_i_lister boolean)
language sql stable security definer set search_path = ''
as $$
  with alle as (
    select d.*, (not d.skjult_i_lister or d.id = auth.uid() or (select app.kan_moderere())) as synlig
      from public.deltakere d
  ), ytringer as (
    select h.deltaker_id, h.aktivitet_id from public.heiarop h
    union all
    select k.deltaker_id, k.aktivitet_id from public.kommentarer k
  )
  select a.id, a.navn,
         case when a.synlig then a.type end,
         case when a.synlig then a.firma end,
         case when a.synlig then a.tilknytning end,
         a.skjult_i_lister
    from alle a
   where app.er_deltaker()
     and (a.synlig or exists (
       select 1 from ytringer y
         join public.aktiviteter o on o.id = y.aktivitet_id
         join alle eier on eier.id = o.deltaker_id
        where y.deltaker_id = a.id and o.deltaker_id <> a.id and eier.synlig))
   order by a.deltakernummer;
$$;
revoke execute on function public.deltakerliste() from public, anon;
grant execute on function public.deltakerliste() to authenticated;

-- ---------------------------------------------------------------------
-- Poengene skjulte deltakere gir laget sitt, for den som ikke ser øktene
-- deres. Eget lag: én rad per person. Andre lag: én samlet rad uten navn.
-- ---------------------------------------------------------------------
create or replace function public.skjulte_lagbidrag(p_aksjon_id bigint)
returns table (
  lag_id bigint, deltaker_id uuid, navn text, tilknytning text,
  antall int, poeng int, minutter int, dager_med_poeng int,
  interne int, interne_poeng int, interne_minutter int
)
language sql stable security definer set search_path = ''
as $$
  with skjulte as (
    select r.lag_id, r.poeng, r.minutter, r.dager_med_poeng, d.id, d.navn, d.tilknytning,
           coalesce(d.tilknytning = 'intern', false) as intern,
           exists (select 1 from public.lagmedlemmer m
                    where m.lag_id = r.lag_id and m.deltaker_id = auth.uid()) as mitt_lag
      from public.aksjonsresultat r
      join public.deltakere d on d.id = r.deltaker_id
     where r.aksjon_id = p_aksjon_id and r.lag_id is not null
       and d.skjult_i_lister and d.id <> auth.uid()
       and app.er_deltaker() and not app.kan_moderere()
  )
  select s.lag_id, s.id, s.navn, s.tilknytning, 1, s.poeng, s.minutter, s.dager_med_poeng,
         s.intern::int, case when s.intern then s.poeng else 0 end, case when s.intern then s.minutter else 0 end
    from skjulte s where s.mitt_lag
  union all
  select s.lag_id, null, null, null, count(*)::int, sum(s.poeng)::int, sum(s.minutter)::int, null,
         count(*) filter (where s.intern)::int,
         coalesce(sum(s.poeng) filter (where s.intern), 0)::int,
         coalesce(sum(s.minutter) filter (where s.intern), 0)::int
    from skjulte s where not s.mitt_lag
   group by s.lag_id;
$$;
revoke execute on function public.skjulte_lagbidrag(bigint) from public, anon;
grant execute on function public.skjulte_lagbidrag(bigint) to authenticated;

-- Gi API-et beskjed om de nye funksjonene med en gang.
notify pgrst, 'reload schema';
