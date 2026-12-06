-- =====================================================================
-- Takstgruppen Aktiv: Strava-import
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- Importen skjer i Edge Functions (supabase/functions/strava og
-- strava-webhook) med servernøkkelen. De kaller funksjonene under, så
-- reglene for hva som lagres ligger i databasen sammen med resten:
--   * Strava-typen oversettes til appens type via aktivitetstyper.strava_typer.
--   * Samme frist som manuell registrering (frist_dager, standard 3 dager).
--   * En Strava-økt deltakeren har endret i appen blir aldri overskrevet.
-- =====================================================================

-- Når ble det sist hentet økter for deltakeren (vises i appen).
alter table public.strava_tokens add column if not exists sist_hentet timestamptz;

-- ---------------------------------------------------------------------
-- Lagre eller oppdatere én Strava-økt.
-- p_akt er aktiviteten slik Strava sender den (SummaryActivity eller
-- DetailedActivity). Returnerer hva som skjedde, til logg og telling.
-- ---------------------------------------------------------------------
create or replace function public.strava_lagre_okt(p_deltaker uuid, p_akt jsonb)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_id       bigint := (p_akt ->> 'id')::bigint;
  v_start    timestamptz := (p_akt ->> 'start_date')::timestamptz;
  v_dato     date;
  v_sek      int := coalesce(nullif((p_akt ->> 'moving_time')::int, 0), (p_akt ->> 'elapsed_time')::int, 0);
  v_min      int;
  v_km       numeric;
  v_type     text;
  v_finnes   public.aktiviteter;
begin
  if v_id is null or v_start is null then
    return 'ugyldig';
  end if;
  v_dato := (v_start at time zone 'Europe/Oslo')::date;

  select * into v_finnes from public.aktiviteter where strava_aktivitet_id = v_id;

  if v_finnes.id is not null and v_finnes.deltaker_id <> p_deltaker then
    return 'annen_eier';
  end if;
  if v_finnes.endret_manuelt then
    return 'endret_i_appen';
  end if;
  -- Samme frist som manuell registrering, også for endringer.
  if not app.innenfor_frist(coalesce(v_finnes.dato, v_dato)) or not app.innenfor_frist(v_dato) then
    return 'utenfor_frist';
  end if;

  v_min := round(v_sek / 60.0);
  if v_min < 1 then
    return 'for_kort';
  end if;
  v_min := least(v_min, 1440);

  v_km := round(coalesce((p_akt ->> 'distance')::numeric, 0) / 1000.0, 2);
  if v_km <= 0 or v_km >= 100000 then
    v_km := null;
  end if;

  -- sport_type er den nye, detaljerte typen. type er reserven.
  select t.kode into v_type
    from public.aktivitetstyper t
   where t.aktiv and (p_akt ->> 'sport_type') = any (t.strava_typer)
   order by t.sortering limit 1;
  if v_type is null then
    select t.kode into v_type
      from public.aktivitetstyper t
     where t.aktiv and (p_akt ->> 'type') = any (t.strava_typer)
     order by t.sortering limit 1;
  end if;
  v_type := coalesce(v_type, 'annet');

  if v_finnes.id is null then
    insert into public.aktiviteter
      (deltaker_id, kilde, strava_aktivitet_id, type_kode, start, dato, varighet_min,
       distanse_km, aktiv_reisevei, sammen, notat)
    values
      (p_deltaker, 'strava', v_id, v_type, v_start, v_dato, v_min, v_km,
       coalesce((p_akt ->> 'commute')::boolean, false),
       coalesce((p_akt ->> 'athlete_count')::int, 1) > 1,
       left(p_akt ->> 'name', 200));
    return 'ny';
  end if;

  update public.aktiviteter set
    type_kode      = v_type,
    start          = v_start,
    varighet_min   = v_min,
    distanse_km    = v_km,
    aktiv_reisevei = coalesce((p_akt ->> 'commute')::boolean, aktiv_reisevei),
    sammen         = coalesce((p_akt ->> 'athlete_count')::int, 1) > 1,
    notat          = left(p_akt ->> 'name', 200)
  where id = v_finnes.id;
  return 'oppdatert';
end;
$$;

-- ---------------------------------------------------------------------
-- Slette en Strava-økt som er slettet i Strava (innenfor fristen, og
-- bare hvis deltakeren ikke har endret den i appen).
-- ---------------------------------------------------------------------
drop function if exists public.strava_slett_okt(bigint);
create or replace function public.strava_slett_okt(p_deltaker uuid, p_strava_id bigint)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_finnes public.aktiviteter;
begin
  select * into v_finnes from public.aktiviteter where strava_aktivitet_id = p_strava_id;
  if v_finnes.id is null then return 'finnes_ikke'; end if;
  if v_finnes.deltaker_id <> p_deltaker then return 'annen_eier'; end if;
  if v_finnes.endret_manuelt then return 'endret_i_appen'; end if;
  if not app.innenfor_frist(v_finnes.dato) then return 'utenfor_frist'; end if;
  delete from public.aktiviteter where id = v_finnes.id;
  return 'slettet';
end;
$$;

-- ---------------------------------------------------------------------
-- Tilganger: bare serveren (Edge Functions) får kalle funksjonene.
-- Innloggede brukere (authenticated) får ingen nye rettigheter her:
-- de leser deltakere.strava_athlete_id og aktiviteter som før, og
-- strava_tokens er fortsatt stengt for dem.
-- ---------------------------------------------------------------------
revoke all on function public.strava_lagre_okt(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.strava_slett_okt(uuid, bigint) from public, anon, authenticated;
grant execute on function public.strava_lagre_okt(uuid, jsonb) to service_role;
grant execute on function public.strava_slett_okt(uuid, bigint) to service_role;

grant all on public.strava_tokens to service_role;
revoke all on public.strava_tokens from anon, authenticated;
grant select on public.deltakere to authenticated;   -- uendret, men eksplisitt (strava_athlete_id vises i appen)
