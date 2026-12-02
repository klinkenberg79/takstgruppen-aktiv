-- =====================================================================
-- Takstgruppen Aktiv: grunnskjema
-- Bygger på poeng- og regelmodellen fra 28.11.2026.
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
--
-- Prinsipp: bare aktivitetene lagres som rådata. Poeng, lagpoeng og
-- lister regnes ut i visninger/funksjoner, så en regelendring på en
-- aksjon slår gjennom med en gang.
-- =====================================================================

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Tilgangsliste: hvem kan logge inn
-- ---------------------------------------------------------------------

-- Alle med e-post på disse domenene kan logge inn som ansatt.
create table public.tillatte_domener (
  domene  text primary key check (domene = lower(domene)),
  type    text not null default 'ansatt' check (type in ('ansatt', 'ekstern')),
  firma   text
);

-- Enkeltadresser, typisk eksterne partnere.
create table public.tillatte_eposter (
  epost   text primary key check (epost = lower(epost)),
  type    text not null default 'ekstern' check (type in ('ansatt', 'ekstern')),
  navn    text,
  firma   text
);

-- ---------------------------------------------------------------------
-- Deltakere (én rad per innlogget bruker, opprettes automatisk)
-- ---------------------------------------------------------------------
create table public.deltakere (
  id                uuid primary key references auth.users (id) on delete cascade,
  deltakernummer    integer generated always as identity (start with 101) unique,
  navn              text not null,
  epost             text not null unique,
  type              text not null check (type in ('ansatt', 'ekstern')),
  firma             text,
  kjonn             text check (kjonn in ('kvinne', 'mann')),
  strava_athlete_id bigint unique,
  skjult_i_lister   boolean not null default false,
  er_admin          boolean not null default false,
  opprettet         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Aktivitetstyper
-- ---------------------------------------------------------------------
create table public.aktivitetstyper (
  kode         text primary key,
  navn         text not null,
  gruppe       text not null check (gruppe in ('utholdenhet', 'styrke', 'bevegelighet', 'lagidrett', 'friluft')),
  strava_typer text[] not null default '{}',   -- Strava sport_type som mappes hit
  km_kategori  text check (km_kategori in ('fots', 'sykkel', 'ski')),  -- hvilken km-liste
  maks_kmt     numeric,                        -- over dette flagges økten
  sortering    integer not null default 100,
  aktiv        boolean not null default true
);

-- ---------------------------------------------------------------------
-- Aksjoner med regler som JSON
-- ---------------------------------------------------------------------
create table public.aksjoner (
  id         bigint generated always as identity primary key,
  navn       text not null,
  startdato  date not null,
  sluttdato  date not null,
  regler     jsonb not null default '{
    "min_okt_min": 10,
    "tidstrapp": [[30, 1], [60, 2], [90, 3]],
    "maks_basis": 3,
    "bonus": {"aktiv_reisevei": 1, "sammen": 1},
    "maks_dag": 5,
    "lag": {"min": 3, "maks": 6, "min_deler": 3},
    "lagbytte_dager": 7,
    "frist_dager": 3
  }'::jsonb,
  check (sluttdato >= startdato)
);

-- Hvem som er med i en aksjon (gir rett til deltakerpremie-trekning)
create table public.aksjonsdeltakere (
  aksjon_id   bigint not null references public.aksjoner (id) on delete cascade,
  deltaker_id uuid   not null references public.deltakere (id) on delete cascade,
  pameldt     timestamptz not null default now(),
  primary key (aksjon_id, deltaker_id)
);

-- ---------------------------------------------------------------------
-- Lag
-- ---------------------------------------------------------------------
create table public.lag (
  id           bigint generated always as identity primary key,
  aksjon_id    bigint not null references public.aksjoner (id) on delete cascade,
  navn         text not null,
  opprettet_av uuid references public.deltakere (id) on delete set null,
  unique (aksjon_id, navn)
);

-- Én rad per deltaker per aksjon. Lagbytte = endre lag_id.
create table public.lagmedlemmer (
  aksjon_id   bigint not null references public.aksjoner (id) on delete cascade,
  deltaker_id uuid   not null references public.deltakere (id) on delete cascade,
  lag_id      bigint not null references public.lag (id) on delete cascade,
  fra_dato    date   not null default current_date,
  primary key (aksjon_id, deltaker_id)
);
create index on public.lagmedlemmer (lag_id);

-- ---------------------------------------------------------------------
-- Aktiviteter (all rådata)
-- ---------------------------------------------------------------------
create table public.aktiviteter (
  id                  bigint generated always as identity primary key,
  deltaker_id         uuid not null references public.deltakere (id) on delete cascade,
  kilde               text not null default 'manuell' check (kilde in ('manuell', 'strava')),
  strava_aktivitet_id bigint unique,
  type_kode           text not null references public.aktivitetstyper (kode),
  start               timestamptz not null,
  dato                date not null,          -- settes av trigger, norsk tid
  varighet_min        integer not null check (varighet_min between 1 and 1440),
  distanse_km         numeric(7, 2) check (distanse_km >= 0),
  aktiv_reisevei      boolean not null default false,
  sammen              boolean not null default false,
  notat               text,
  flagget             boolean not null default false,
  flagg_grunn         text,
  endret_manuelt      boolean not null default false,  -- Strava-import skal ikke overskrive
  registrert_av       uuid default auth.uid(),
  opprettet           timestamptz not null default now(),
  endret              timestamptz not null default now(),
  check ((kilde = 'strava') = (strava_aktivitet_id is not null))
);
create index on public.aktiviteter (deltaker_id, dato);
create index on public.aktiviteter (dato);

-- ---------------------------------------------------------------------
-- Merker (bare heder og ære)
-- ---------------------------------------------------------------------
create table public.merker (
  kode    text primary key,
  navn    text not null,
  periode text not null check (periode in ('dag', 'uke', 'aksjon')),
  regel   jsonb not null,        -- f.eks. {"tell": "aktiv_reisevei"}
  nivaer  jsonb not null,        -- f.eks. {"solv": 3, "gull": 5}
  beskrivelse text
);

create table public.tildelte_merker (
  deltaker_id   uuid not null references public.deltakere (id) on delete cascade,
  merke_kode    text not null references public.merker (kode) on delete cascade,
  niva          text not null,
  periode_start date not null,
  tildelt       timestamptz not null default now(),
  primary key (deltaker_id, merke_kode, periode_start)
);

-- ---------------------------------------------------------------------
-- Strava-nøkler: KUN tilgjengelig for server (Edge Function med service role)
-- ---------------------------------------------------------------------
create table public.strava_tokens (
  deltaker_id   uuid primary key references public.deltakere (id) on delete cascade,
  athlete_id    bigint not null unique,
  access_token  text not null,
  refresh_token text not null,
  expires_at    timestamptz not null,
  scope         text,
  oppdatert     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Endringslogg for aktiviteter
-- ---------------------------------------------------------------------
create table public.endringslogg (
  id          bigint generated always as identity primary key,
  tidspunkt   timestamptz not null default now(),
  utfort_av   uuid,
  handling    text not null,
  aktivitet_id bigint,
  gammel      jsonb,
  ny          jsonb
);

-- =====================================================================
-- Hjelpefunksjoner
-- =====================================================================

create or replace function app.er_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select er_admin from public.deltakere where id = auth.uid()), false);
$$;

create or replace function app.i_dag()
returns date
language sql stable
as $$ select (now() at time zone 'Europe/Oslo')::date $$;

-- Kan en vanlig deltaker registrere/endre en økt på denne datoen?
create or replace function app.innenfor_frist(d date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select d <= app.i_dag()
     and d >= app.i_dag() - coalesce(
           (select (k.regler ->> 'frist_dager')::int
              from public.aksjoner k
             where d between k.startdato and k.sluttdato
             order by k.startdato desc limit 1),
           3);
$$;

-- =====================================================================
-- Triggere
-- =====================================================================

-- Ny bruker i Supabase Auth -> sjekk tilgangsliste og lag deltaker.
create or replace function app.ny_bruker()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_epost  text := lower(new.email);
  v_type   text;
  v_firma  text;
  v_navn   text;
begin
  select e.type, e.firma, e.navn into v_type, v_firma, v_navn
    from public.tillatte_eposter e where e.epost = v_epost;

  if v_type is null then
    select d.type, d.firma into v_type, v_firma
      from public.tillatte_domener d
     where d.domene = split_part(v_epost, '@', 2);
  end if;

  if v_type is null then
    raise exception 'E-postadressen % har ikke tilgang til Takstgruppen Aktiv', v_epost
      using errcode = 'P0001';
  end if;

  insert into public.deltakere (id, navn, epost, type, firma)
  values (
    new.id,
    coalesce(v_navn, new.raw_user_meta_data ->> 'navn',
             initcap(replace(split_part(v_epost, '@', 1), '.', ' '))),
    v_epost, v_type, v_firma
  );
  return new;
end;
$$;

create trigger ny_bruker
after insert on auth.users
for each row execute function app.ny_bruker();

-- Aktivitet: sett dato, flagg urimelige verdier, merk manuelle endringer.
create or replace function app.aktivitet_for_lagring()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_maks numeric;
  v_kmt  numeric;
begin
  new.dato := (new.start at time zone 'Europe/Oslo')::date;
  new.endret := now();

  if tg_op = 'INSERT'
     or new.varighet_min is distinct from old.varighet_min
     or new.distanse_km  is distinct from old.distanse_km
     or new.type_kode    is distinct from old.type_kode then
    select t.maks_kmt into v_maks from public.aktivitetstyper t where t.kode = new.type_kode;
    v_kmt := case when new.distanse_km > 0 then new.distanse_km / (new.varighet_min / 60.0) end;
    new.flagget := false;
    new.flagg_grunn := null;
    if new.varighet_min > 360 then
      new.flagget := true;
      new.flagg_grunn := 'Over 6 timer';
    elsif v_maks is not null and v_kmt > v_maks then
      new.flagget := true;
      new.flagg_grunn := format('Fart %s km/t er høy for typen', round(v_kmt, 1));
    end if;
  end if;

  -- En bruker (ikke import-funksjonen) endrer en Strava-økt.
  if tg_op = 'UPDATE' and old.kilde = 'strava' and auth.uid() is not null then
    new.endret_manuelt := true;
  end if;

  return new;
end;
$$;

create trigger aktivitet_for_lagring
before insert or update on public.aktiviteter
for each row execute function app.aktivitet_for_lagring();

create or replace function app.logg_aktivitet()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.endringslogg (utfort_av, handling, aktivitet_id, gammel, ny)
  values (auth.uid(), lower(tg_op), coalesce(new.id, old.id),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;

create trigger logg_aktivitet
after update or delete on public.aktiviteter
for each row execute function app.logg_aktivitet();

-- Lagmedlemskap: sett aksjon, sjekk lagstørrelse og byttefrist, meld på aksjonen.
create or replace function app.lagmedlem_for_lagring()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_aksjon public.aksjoner;
  v_antall int;
  v_maks   int;
begin
  select k.* into v_aksjon
    from public.aksjoner k join public.lag l on l.aksjon_id = k.id
   where l.id = new.lag_id;
  new.aksjon_id := v_aksjon.id;

  if tg_op = 'UPDATE' and new.lag_id = old.lag_id then
    return new;
  end if;

  v_maks := coalesce((v_aksjon.regler -> 'lag' ->> 'maks')::int, 6);
  select count(*) into v_antall from public.lagmedlemmer m where m.lag_id = new.lag_id;
  if v_antall >= v_maks then
    raise exception 'Laget er fullt (maks % deltakere)', v_maks using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' and not app.er_admin()
     and app.i_dag() >= v_aksjon.startdato
                       + coalesce((v_aksjon.regler ->> 'lagbytte_dager')::int, 7) then
    raise exception 'Lagbytte er bare tillatt den første uka av aksjonen' using errcode = 'P0001';
  end if;

  new.fra_dato := greatest(app.i_dag(), v_aksjon.startdato);

  insert into public.aksjonsdeltakere (aksjon_id, deltaker_id)
  values (new.aksjon_id, new.deltaker_id)
  on conflict do nothing;

  return new;
end;
$$;

create trigger lagmedlem_for_lagring
before insert or update on public.lagmedlemmer
for each row execute function app.lagmedlem_for_lagring();

-- Admin godkjenner eller fjerner et flagg.
create or replace function public.vurder_flagg(p_aktivitet_id bigint, p_godkjent boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.er_admin() then
    raise exception 'Bare admin kan vurdere flaggede økter' using errcode = '42501';
  end if;
  if p_godkjent then
    update public.aktiviteter set flagget = false,
           flagg_grunn = 'Godkjent av admin' where id = p_aktivitet_id;
  else
    delete from public.aktiviteter where id = p_aktivitet_id;
  end if;
end;
$$;

-- Deltakeren sletter sin egen konto. Aktiviteter, lagmedlemskap og
-- Strava-nøkler forsvinner med (on delete cascade), og lagsnittet regnes på nytt.
create or replace function public.slett_min_konto()
returns void
language sql security definer set search_path = ''
as $$
  delete from auth.users where id = auth.uid();
$$;

-- =====================================================================
-- Visninger og funksjoner for poeng og lister
-- (security_invoker: RLS gjelder for den som spør)
-- =====================================================================

-- Gyldige økter: manuelle økter som overlapper en Strava-økt teller ikke.
create view public.aktiviteter_gyldige with (security_invoker = true) as
select a.*
  from public.aktiviteter a
 where not (
   a.kilde = 'manuell' and exists (
     select 1 from public.aktiviteter s
      where s.deltaker_id = a.deltaker_id
        and s.kilde = 'strava'
        and tstzrange(s.start, s.start + make_interval(mins => s.varighet_min))
         && tstzrange(a.start, a.start + make_interval(mins => a.varighet_min))
   )
 );

-- Daglige poeng under aksjoner.
create view public.dagspoeng with (security_invoker = true) as
with okter as (
  select g.deltaker_id, g.dato, k.id as aksjon_id, k.regler,
         g.varighet_min, g.aktiv_reisevei, g.sammen
    from public.aktiviteter_gyldige g
    join public.aksjoner k on g.dato between k.startdato and k.sluttdato
   where g.varighet_min >= coalesce((k.regler ->> 'min_okt_min')::int, 10)
), dag as (
  select deltaker_id, dato, aksjon_id, regler,
         sum(varighet_min)::int as minutter,
         bool_or(aktiv_reisevei) as aktiv_reisevei,
         bool_or(sammen) as sammen
    from okter
   group by deltaker_id, dato, aksjon_id, regler
), beregnet as (
  select d.*,
         least(
           coalesce((select max((t ->> 1)::int)
                       from jsonb_array_elements(d.regler -> 'tidstrapp') t
                      where d.minutter >= (t ->> 0)::int), 0),
           coalesce((d.regler ->> 'maks_basis')::int, 3)
         ) as basispoeng,
         (case when d.aktiv_reisevei then coalesce((d.regler -> 'bonus' ->> 'aktiv_reisevei')::int, 0) else 0 end
        + case when d.sammen         then coalesce((d.regler -> 'bonus' ->> 'sammen')::int, 0) else 0 end
         ) as bonuspoeng
    from dag d
)
select b.deltaker_id, b.dato, b.aksjon_id, b.minutter,
       b.aktiv_reisevei, b.sammen, b.basispoeng, b.bonuspoeng,
       least(b.basispoeng + b.bonuspoeng, coalesce((b.regler ->> 'maks_dag')::int, 5)) as poeng
  from beregnet b
  join public.aksjonsdeltakere p
    on p.aksjon_id = b.aksjon_id and p.deltaker_id = b.deltaker_id;

-- Resultat per deltaker per aksjon (Takstgruppen Sprekeste).
create view public.aksjonsresultat with (security_invoker = true) as
with sum_poeng as (
  select aksjon_id, deltaker_id,
         sum(poeng)::int as poeng,
         count(*) filter (where poeng > 0)::int as dager_med_poeng
    from public.dagspoeng group by aksjon_id, deltaker_id
), sum_tid as (
  select k.id as aksjon_id, g.deltaker_id, sum(g.varighet_min)::int as minutter
    from public.aktiviteter_gyldige g
    join public.aksjoner k on g.dato between k.startdato and k.sluttdato
   where g.varighet_min >= coalesce((k.regler ->> 'min_okt_min')::int, 10)
   group by k.id, g.deltaker_id
)
select p.aksjon_id, p.deltaker_id, d.deltakernummer, d.navn, d.type, d.kjonn,
       d.skjult_i_lister, m.lag_id,
       coalesce(s.poeng, 0) as poeng,
       coalesce(s.dager_med_poeng, 0) as dager_med_poeng,
       coalesce(t.minutter, 0) as minutter,
       rank() over (partition by p.aksjon_id
                    order by coalesce(s.poeng, 0) desc, coalesce(t.minutter, 0) desc) as plass
  from public.aksjonsdeltakere p
  join public.deltakere d on d.id = p.deltaker_id
  left join sum_poeng s on s.aksjon_id = p.aksjon_id and s.deltaker_id = p.deltaker_id
  left join sum_tid  t on t.aksjon_id = p.aksjon_id and t.deltaker_id = p.deltaker_id
  left join public.lagmedlemmer m on m.aksjon_id = p.aksjon_id and m.deltaker_id = p.deltaker_id;

-- Lagresultat: snittpoeng, men aldri delt på færre enn min_deler.
create view public.lagresultat with (security_invoker = true) as
select l.id as lag_id, l.aksjon_id, l.navn,
       count(r.deltaker_id)::int as antall,
       coalesce(sum(r.poeng), 0)::int as sum_poeng,
       coalesce(sum(r.minutter), 0)::int as minutter,
       round(coalesce(sum(r.poeng), 0)::numeric
             / greatest(count(r.deltaker_id),
                        coalesce((k.regler -> 'lag' ->> 'min_deler')::int, 3)), 2) as lagpoeng,
       rank() over (partition by l.aksjon_id
                    order by coalesce(sum(r.poeng), 0)::numeric
                             / greatest(count(r.deltaker_id),
                                        coalesce((k.regler -> 'lag' ->> 'min_deler')::int, 3)) desc,
                             coalesce(sum(r.minutter), 0) desc) as plass
  from public.lag l
  join public.aksjoner k on k.id = l.aksjon_id
  left join public.aksjonsresultat r on r.lag_id = l.id
 group by l.id, l.aksjon_id, l.navn, k.regler;

-- Toppliste for vilkårlig periode (år, måned eller aksjon).
-- Eksempel: select * from toppliste('2027-01-01', '2027-12-31') order by minutter desc;
create or replace function public.toppliste(fra date, til date)
returns table (
  deltaker_id uuid, deltakernummer int, navn text, type text, kjonn text,
  skjult_i_lister boolean,
  minutter int, aktive_dager int,
  km_fots numeric, km_sykkel numeric, km_ski numeric,
  variasjon int, lengste_rekke int, aktive_reiseveier int, aksjonspoeng int
)
language sql stable security invoker set search_path = ''
as $$
  with okter as (
    select g.*, t.km_kategori
      from public.aktiviteter_gyldige g
      join public.aktivitetstyper t on t.kode = g.type_kode
     where g.dato between fra and til and g.varighet_min >= 10
  ), dager as (
    select o.deltaker_id, o.dato, sum(o.varighet_min) as min
      from okter o group by o.deltaker_id, o.dato
  ), aktive as (
    select d.deltaker_id, d.dato,
           d.dato - (row_number() over (partition by d.deltaker_id order by d.dato))::int as gruppe
      from dager d where d.min >= 30
  ), rekker as (
    select a.deltaker_id, max(n)::int as lengste
      from (select deltaker_id, count(*) as n from aktive group by deltaker_id, gruppe) a
     group by a.deltaker_id
  ), typer as (
    select o.deltaker_id, count(*)::int as variasjon
      from (select deltaker_id, type_kode from okter
             group by deltaker_id, type_kode having sum(varighet_min) >= 120) o
     group by o.deltaker_id
  ), sum_okter as (
    select o.deltaker_id,
           sum(o.varighet_min)::int as minutter,
           coalesce(sum(o.distanse_km) filter (where o.km_kategori = 'fots'), 0) as km_fots,
           coalesce(sum(o.distanse_km) filter (where o.km_kategori = 'sykkel'), 0) as km_sykkel,
           coalesce(sum(o.distanse_km) filter (where o.km_kategori = 'ski'), 0) as km_ski,
           count(*) filter (where o.aktiv_reisevei)::int as aktive_reiseveier
      from okter o group by o.deltaker_id
  ), poeng as (
    select p.deltaker_id, sum(p.poeng)::int as poeng
      from public.dagspoeng p where p.dato between fra and til
     group by p.deltaker_id
  )
  select d.id, d.deltakernummer, d.navn, d.type, d.kjonn, d.skjult_i_lister,
         coalesce(s.minutter, 0),
         (select count(*)::int from aktive a where a.deltaker_id = d.id),
         coalesce(s.km_fots, 0), coalesce(s.km_sykkel, 0), coalesce(s.km_ski, 0),
         coalesce(ty.variasjon, 0), coalesce(r.lengste, 0),
         coalesce(s.aktive_reiseveier, 0), coalesce(p.poeng, 0)
    from public.deltakere d
    left join sum_okter s on s.deltaker_id = d.id
    left join typer ty on ty.deltaker_id = d.id
    left join rekker r on r.deltaker_id = d.id
    left join poeng p on p.deltaker_id = d.id;
$$;

-- =====================================================================
-- Row Level Security
-- =====================================================================

alter table public.tillatte_domener  enable row level security;
alter table public.tillatte_eposter  enable row level security;
alter table public.deltakere         enable row level security;
alter table public.aktivitetstyper   enable row level security;
alter table public.aksjoner          enable row level security;
alter table public.aksjonsdeltakere  enable row level security;
alter table public.lag               enable row level security;
alter table public.lagmedlemmer      enable row level security;
alter table public.aktiviteter       enable row level security;
alter table public.merker            enable row level security;
alter table public.tildelte_merker   enable row level security;
alter table public.strava_tokens     enable row level security;  -- ingen policyer: bare server
alter table public.endringslogg      enable row level security;

-- Ingen tilgang for anonyme brukere i det hele tatt.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;

-- Strava-nøkler skal aldri ut til nettleseren.
revoke all on public.strava_tokens from authenticated;

-- Tilgangslister: bare admin
create policy "admin styrer domener" on public.tillatte_domener
  for all to authenticated using (app.er_admin()) with check (app.er_admin());
create policy "admin styrer eposter" on public.tillatte_eposter
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

-- Deltakere: alle innloggede ser hverandre, du endrer bare egne profilfelt.
create policy "innloggede ser deltakere" on public.deltakere
  for select to authenticated using (true);
create policy "endre egen profil" on public.deltakere
  for update to authenticated using (id = auth.uid() or app.er_admin())
  with check (id = auth.uid() or app.er_admin());
create policy "slette egen konto" on public.deltakere
  for delete to authenticated using (id = auth.uid() or app.er_admin());
revoke insert, update on public.deltakere from authenticated;
grant update (navn, firma, kjonn, skjult_i_lister) on public.deltakere to authenticated;

-- Oppslagstabeller: alle leser, admin skriver.
create policy "alle leser typer" on public.aktivitetstyper
  for select to authenticated using (true);
create policy "admin skriver typer" on public.aktivitetstyper
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

create policy "alle leser aksjoner" on public.aksjoner
  for select to authenticated using (true);
create policy "admin skriver aksjoner" on public.aksjoner
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

create policy "alle leser merker" on public.merker
  for select to authenticated using (true);
create policy "admin skriver merker" on public.merker
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

create policy "alle leser tildelte merker" on public.tildelte_merker
  for select to authenticated using (true);
create policy "admin skriver tildelte merker" on public.tildelte_merker
  for all to authenticated using (app.er_admin()) with check (app.er_admin());

-- Påmelding til aksjon
create policy "alle ser påmeldte" on public.aksjonsdeltakere
  for select to authenticated using (true);
create policy "meld på deg selv" on public.aksjonsdeltakere
  for insert to authenticated with check (deltaker_id = auth.uid() or app.er_admin());
create policy "meld av deg selv" on public.aksjonsdeltakere
  for delete to authenticated using (deltaker_id = auth.uid() or app.er_admin());

-- Lag
create policy "alle ser lag" on public.lag
  for select to authenticated using (true);
create policy "opprett lag" on public.lag
  for insert to authenticated with check (opprettet_av = auth.uid() or app.er_admin());
create policy "endre eget lag" on public.lag
  for update to authenticated using (opprettet_av = auth.uid() or app.er_admin())
  with check (opprettet_av = auth.uid() or app.er_admin());
create policy "slett eget lag" on public.lag
  for delete to authenticated using (opprettet_av = auth.uid() or app.er_admin());

create policy "alle ser lagmedlemmer" on public.lagmedlemmer
  for select to authenticated using (true);
create policy "bli med i lag" on public.lagmedlemmer
  for insert to authenticated with check (deltaker_id = auth.uid() or app.er_admin());
create policy "bytt lag" on public.lagmedlemmer
  for update to authenticated using (deltaker_id = auth.uid() or app.er_admin())
  with check (deltaker_id = auth.uid() or app.er_admin());
create policy "forlat lag" on public.lagmedlemmer
  for delete to authenticated using (deltaker_id = auth.uid() or app.er_admin());
revoke update on public.lagmedlemmer from authenticated;
grant update (lag_id) on public.lagmedlemmer to authenticated;

-- Aktiviteter: alle ser alle (type, tid, km, poeng). Egne økter kan
-- registreres og endres innen fristen. Admin kan alt.
create policy "alle ser aktiviteter" on public.aktiviteter
  for select to authenticated using (true);
create policy "registrer egen økt" on public.aktiviteter
  for insert to authenticated with check (
    app.er_admin()
    or (deltaker_id = auth.uid() and kilde = 'manuell'
        and strava_aktivitet_id is null and app.innenfor_frist(dato))
  );
create policy "endre egen økt" on public.aktiviteter
  for update to authenticated
  using (app.er_admin() or (deltaker_id = auth.uid() and app.innenfor_frist(dato)))
  with check (app.er_admin() or (deltaker_id = auth.uid() and app.innenfor_frist(dato)));
create policy "slett egen økt" on public.aktiviteter
  for delete to authenticated
  using (app.er_admin() or (deltaker_id = auth.uid() and app.innenfor_frist(dato)));
revoke update on public.aktiviteter from authenticated;
grant update (type_kode, start, varighet_min, distanse_km, aktiv_reisevei, sammen, notat)
  on public.aktiviteter to authenticated;

-- Endringslogg: bare admin leser
create policy "admin leser logg" on public.endringslogg
  for select to authenticated using (app.er_admin());
revoke insert, update, delete on public.endringslogg from authenticated;

grant execute on function public.toppliste(date, date) to authenticated;
grant execute on function public.vurder_flagg(bigint, boolean) to authenticated;
grant execute on function public.slett_min_konto() to authenticated;
grant execute on all functions in schema app to authenticated;
