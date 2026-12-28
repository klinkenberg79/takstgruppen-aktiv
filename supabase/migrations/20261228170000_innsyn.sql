-- =====================================================================
-- Takstgruppen Aktiv: hvem ser hvilke opplysninger om deltakerne
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- REKKEFØLGE: ta først inn den nye appen i main og vent til den er ute.
-- Kjør så denne filen. (Eldre utgaver av appen leser tabellene direkte,
-- og ville bare funnet brukeren selv.)
-- Krever 20261228134000_tilknytning.sql og 20261228143000_moderator.sql.
--
-- Regler:
--   * Deltakeren selv, moderator og admin ser alt om deltakeren.
--   * Andre ser navn, firma, lag, poeng og summene i listene, og en enkel
--     utgave av øktene fra de siste 14 dagene: type, dag, varighet,
--     distanse, beskrivelse, tommel opp og kommentarer. Klokkeslett,
--     reisevei, sammen og Strava er ikke med.
--   * Interne ser i tillegg hvem som er interne (fanen «Internt»).
--   * Skjulte deltakere er ikke med i listene og feeden. Laget får navn
--     og poengsum gjennom skjulte_lagbidrag(), andre lag bare summen.
--   * Skriver en skjult deltaker en kommentar eller gir tommel opp på en
--     annens økt, vises navnet der.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tabellene: bare egne rader, og alle for moderator og admin.
-- (select ...) gjør at funksjonene kjøres én gang per spørring.
-- ---------------------------------------------------------------------
drop policy if exists "innloggede ser deltakere" on public.deltakere;
drop policy if exists "se egen profil" on public.deltakere;
create policy "se egen profil" on public.deltakere
  for select to authenticated using (id = (select auth.uid()) or (select app.kan_moderere()));

drop policy if exists "alle ser aktiviteter" on public.aktiviteter;
drop policy if exists "se synlige aktiviteter" on public.aktiviteter;
drop policy if exists "se egne aktiviteter" on public.aktiviteter;
create policy "se egne aktiviteter" on public.aktiviteter
  for select to authenticated using (deltaker_id = (select auth.uid()) or (select app.kan_moderere()));

drop policy if exists "alle ser påmeldte" on public.aksjonsdeltakere;
drop policy if exists "se synlige påmeldte" on public.aksjonsdeltakere;
drop policy if exists "se egen påmelding" on public.aksjonsdeltakere;
create policy "se egen påmelding" on public.aksjonsdeltakere
  for select to authenticated using (deltaker_id = (select auth.uid()) or (select app.kan_moderere()));

drop policy if exists "alle leser tildelte merker" on public.tildelte_merker;
drop policy if exists "se synlige tildelte merker" on public.tildelte_merker;
drop policy if exists "se egne tildelte merker" on public.tildelte_merker;
create policy "se egne tildelte merker" on public.tildelte_merker
  for select to authenticated using (deltaker_id = (select auth.uid()) or (select app.kan_moderere()));

-- Hjelpefunksjonene ligger i skjemaet app, som ikke er åpent i API-et.
create or replace function app.skjulte()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.deltakere where skjult_i_lister;
$$;
revoke execute on function app.skjulte() from public, anon;
grant execute on function app.skjulte() to authenticated, service_role;

-- Hvilket lag folk er på, er synlig for alle (unntatt for skjulte).
drop policy if exists "alle ser lagmedlemmer" on public.lagmedlemmer;
drop policy if exists "se synlige lagmedlemmer" on public.lagmedlemmer;
create policy "se synlige lagmedlemmer" on public.lagmedlemmer
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or (select app.kan_moderere())
    or ((select app.er_deltaker()) and deltaker_id not in (select app.skjulte())));

-- Øktene man kan se heiarop og kommentarer på.
create or replace function app.synlige_okter()
returns setof bigint
language sql stable security definer set search_path = ''
as $$
  select a.id
    from public.aktiviteter a
    join public.deltakere d on d.id = a.deltaker_id
   where app.er_deltaker()
     and (d.id = auth.uid() or (select app.kan_moderere())
          or (not d.skjult_i_lister and a.dato between app.i_dag() - 14 and app.i_dag()));
$$;
revoke execute on function app.synlige_okter() from public, anon;
grant execute on function app.synlige_okter() to authenticated, service_role;

drop policy if exists "deltakere ser heiarop" on public.heiarop;
create policy "deltakere ser heiarop" on public.heiarop
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or aktivitet_id in (select app.synlige_okter()));
drop policy if exists "gi eget heiarop" on public.heiarop;
create policy "gi eget heiarop" on public.heiarop
  for insert to authenticated with check (
    deltaker_id = auth.uid() and aktivitet_id in (select app.synlige_okter()));
drop policy if exists "deltakere ser kommentarer" on public.kommentarer;
create policy "deltakere ser kommentarer" on public.kommentarer
  for select to authenticated using (
    deltaker_id = (select auth.uid()) or aktivitet_id in (select app.synlige_okter()));
drop policy if exists "skriv egen kommentar" on public.kommentarer;
create policy "skriv egen kommentar" on public.kommentarer
  for insert to authenticated with check (
    deltaker_id = auth.uid() and aktivitet_id in (select app.synlige_okter()));

-- ---------------------------------------------------------------------
-- Navn og firma. tilknytning får bare moderator og admin, deltakeren
-- selv, og de interne om hverandre. Skjulte er med for moderator, admin
-- og seg selv. For andre er de bare med, og bare med navn, hvis de har
-- kommentert eller heiet på en økt man kan se.
-- ---------------------------------------------------------------------
drop function if exists public.deltakerliste();
create function public.deltakerliste()
returns table (id uuid, navn text, firma text, tilknytning text, skjult_i_lister boolean)
language sql stable security definer set search_path = ''
as $$
  with meg as (
    select d.id, coalesce(d.tilknytning = 'intern', false) as intern, app.kan_moderere() as moderer
      from public.deltakere d where d.id = auth.uid()
  ), alle as (
    select d.id, d.deltakernummer, d.navn, d.firma, d.tilknytning, d.skjult_i_lister,
           m.moderer or d.id = m.id as alt,
           m.moderer or d.id = m.id or not d.skjult_i_lister as synlig,
           m.intern as jeg_er_intern
      from public.deltakere d cross join meg m
  )
  select a.id, a.navn,
         case when a.synlig then a.firma end,
         case when a.alt or (a.synlig and a.jeg_er_intern and a.tilknytning = 'intern') then a.tilknytning end,
         a.skjult_i_lister
    from alle a
   where a.synlig
      or a.id in (select h.deltaker_id from public.heiarop h where h.aktivitet_id in (select app.synlige_okter())
                  union all
                  select k.deltaker_id from public.kommentarer k where k.aktivitet_id in (select app.synlige_okter()))
   order by a.deltakernummer;
$$;
revoke execute on function public.deltakerliste() from public, anon;
grant execute on function public.deltakerliste() to authenticated;

-- ---------------------------------------------------------------------
-- Feeden «Aktivitet i gjengen»: enkel info om øktene de siste 14 dagene,
-- nyeste først. Manuelle økter som også kom fra Strava, vises én gang.
-- ---------------------------------------------------------------------
create or replace function public.aktivitetsfeed()
returns table (id bigint, deltaker_id uuid, type_kode text, dato date,
               varighet_min int, distanse_km numeric, notat text)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.deltaker_id, a.type_kode, a.dato, a.varighet_min, a.distanse_km, a.notat
    from public.aktiviteter_gyldige a
    join public.deltakere d on d.id = a.deltaker_id
   where app.er_deltaker()
     and a.dato between app.i_dag() - 14 and app.i_dag()
     and (not d.skjult_i_lister or d.id = auth.uid())
   order by a.dato desc, a.start desc;
$$;
revoke execute on function public.aktivitetsfeed() from public, anon;
grant execute on function public.aktivitetsfeed() to authenticated;

-- ---------------------------------------------------------------------
-- Summene i listene for aksjonen, denne måneden og i år. Periodene er
-- faste, så funksjonen ikke kan brukes til å hente ut enkeltdager.
-- pameldt gjelder aksjonen. Poeng er poengene i aksjonen.
-- ---------------------------------------------------------------------
create or replace function public.listetall(p_aksjon_id bigint)
returns table (
  periode text, deltaker_id uuid, pameldt boolean, minutter int, aktive_dager int,
  km_fots numeric, km_sykkel numeric, km_ski numeric,
  variasjon int, lengste_rekke int, aktive_reiseveier int, aksjonspoeng int
)
language sql stable security definer set search_path = ''
as $$
  with perioder as (
    select 'aksjon' as periode, k.startdato as fra, least(k.sluttdato, app.i_dag()) as til
      from public.aksjoner k where k.id = p_aksjon_id
    union all select 'maned', date_trunc('month', app.i_dag())::date, app.i_dag()
    union all select 'aar', date_trunc('year', app.i_dag())::date, app.i_dag()
  )
  select v.periode, t.deltaker_id,
         exists (select 1 from public.aksjonsdeltakere p
                  where p.aksjon_id = p_aksjon_id and p.deltaker_id = t.deltaker_id),
         t.minutter, t.aktive_dager, t.km_fots, t.km_sykkel, t.km_ski,
         t.variasjon, t.lengste_rekke, t.aktive_reiseveier,
         coalesce((select sum(s.poeng)::int from public.dagspoeng s
                    where s.aksjon_id = p_aksjon_id and s.deltaker_id = t.deltaker_id
                      and s.dato between v.fra and v.til), 0)
    from perioder v cross join lateral public.toppliste(v.fra, v.til) t
   where app.er_deltaker()
     and (not t.skjult_i_lister or t.deltaker_id = auth.uid() or app.kan_moderere());
$$;
revoke execute on function public.listetall(bigint) from public, anon;
grant execute on function public.listetall(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- Poengene skjulte deltakere gir laget sitt, for den som ikke ser dem
-- ellers. Eget lag: én rad per person. Andre lag: én samlet rad uten navn.
-- ---------------------------------------------------------------------
drop function if exists public.skjulte_lagbidrag(bigint);
create function public.skjulte_lagbidrag(p_aksjon_id bigint)
returns table (lag_id bigint, deltaker_id uuid, navn text, antall int, poeng int, interne int, interne_poeng int)
language sql stable security definer set search_path = ''
as $$
  with skjulte as (
    select r.lag_id, r.poeng, d.id, d.navn,
           -- Bare de interne får vite hvor mange som er interne.
           coalesce(d.tilknytning = 'intern', false)
             and exists (select 1 from public.deltakere x where x.id = auth.uid() and x.tilknytning = 'intern') as intern,
           exists (select 1 from public.lagmedlemmer m
                    where m.lag_id = r.lag_id and m.deltaker_id = auth.uid()) as mitt_lag
      from public.aksjonsresultat r
      join public.deltakere d on d.id = r.deltaker_id
     where r.aksjon_id = p_aksjon_id and r.lag_id is not null
       and d.skjult_i_lister and d.id <> auth.uid()
       and app.er_deltaker() and not app.kan_moderere()
  )
  select s.lag_id, s.id, s.navn, 1, s.poeng, s.intern::int, case when s.intern then s.poeng else 0 end
    from skjulte s where s.mitt_lag
  union all
  select s.lag_id, null, null, count(*)::int, sum(s.poeng)::int,
         count(*) filter (where s.intern)::int,
         coalesce(sum(s.poeng) filter (where s.intern), 0)::int
    from skjulte s where not s.mitt_lag
   group by s.lag_id;
$$;
revoke execute on function public.skjulte_lagbidrag(bigint) from public, anon;
grant execute on function public.skjulte_lagbidrag(bigint) to authenticated;

-- Gi API-et beskjed om de nye funksjonene med en gang.
notify pgrst, 'reload schema';
