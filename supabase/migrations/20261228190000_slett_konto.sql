-- =====================================================================
-- Takstgruppen Aktiv: deltakeren kan slette sin egen konto
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- REKKEFØLGE: kjør denne filen først, og ta så inn endringen i appen.
--
-- Regler:
--   * Innlogging, profil, økter, påmeldinger, lagplass, Strava-nøkkel,
--     tommel opp og kommentarer slettes med kontoen (on delete cascade).
--   * Endringsloggen tømmes for øktene til den som slettes, også når
--     admin sletter brukeren i Supabase.
--   * Er e-posten lagt inn som enkeltadresse i tilgangslisten, fjernes
--     den. Da må admin gi tilgang på nytt hvis personen vil tilbake.
--   * Innloggingsloggen til Supabase tømmes for brukeren.
--   * Et lag deltakeren har laget og er alene på, slettes. Andre lag blir.
--   * Ønsker på oppslagstavla blir stående uten navn (som før).
--   * Den eneste admin kan ikke slette seg selv.
-- =====================================================================

-- Lik den i grunnskjemaet, bortsett fra at økter som forsvinner fordi hele
-- kontoen slettes, ikke logges.
create or replace function app.logg_aktivitet()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.deltakere where id = old.deltaker_id) then
    return old;
  end if;
  insert into public.endringslogg (utfort_av, handling, aktivitet_id, gammel, ny)
  values (auth.uid(), lower(tg_op), coalesce(new.id, old.id),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;

-- Fjerner det som alt ligger i loggen om deltakeren.
create or replace function app.tom_logg_for_deltaker()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.endringslogg
   where gammel ->> 'deltaker_id' = old.id::text
      or ny ->> 'deltaker_id' = old.id::text;
  return null;
end;
$$;
revoke execute on function app.tom_logg_for_deltaker() from public, anon, authenticated;

drop trigger if exists tom_logg_for_deltaker on public.deltakere;
create trigger tom_logg_for_deltaker
after delete on public.deltakere
for each row execute function app.tom_logg_for_deltaker();

-- Rydd bort loggrader etter kontoer som allerede er slettet.
delete from public.endringslogg l
 where not exists (select 1 from public.deltakere d
                    where d.id::text = coalesce(l.gammel ->> 'deltaker_id', l.ny ->> 'deltaker_id'));

create or replace function public.slett_min_konto()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_id    uuid := auth.uid();
  v_epost text;
  v_admin boolean;
begin
  -- Låser admin-radene, så to admin ikke kan slette seg selv samtidig.
  perform 1 from public.deltakere where er_admin order by id for update;

  select epost, er_admin into v_epost, v_admin from public.deltakere where id = v_id;
  if not found then
    raise exception 'Fant ikke kontoen din' using errcode = 'P0001';
  end if;
  if v_admin and not exists (select 1 from public.deltakere where er_admin and id <> v_id) then
    raise exception 'Du er den eneste admin. Gjør en annen til admin før du sletter kontoen.' using errcode = 'P0001';
  end if;

  delete from public.lag l
   where l.opprettet_av = v_id
     and exists (select 1 from public.lagmedlemmer m where m.lag_id = l.id and m.deltaker_id = v_id)
     and not exists (select 1 from public.lagmedlemmer m where m.lag_id = l.id and m.deltaker_id <> v_id);
  delete from public.tillatte_eposter where epost = v_epost;
  delete from auth.users where id = v_id;

  -- Supabase sin egen innloggingslogg har e-posten. Mangler tilgangen til
  -- den, skal kontoen slettes likevel.
  begin
    delete from auth.audit_log_entries
     where payload ->> 'actor_id' = v_id::text
        or payload -> 'traits' ->> 'user_id' = v_id::text;
  exception when insufficient_privilege or undefined_table then
    null;
  end;
end;
$$;
revoke execute on function public.slett_min_konto() from public, anon;
grant execute on function public.slett_min_konto() to authenticated;

-- Funksjonen over er eneste vei. Å slette bare profilraden ville latt
-- innloggingen og e-posten bli liggende.
drop policy if exists "slette egen konto" on public.deltakere;
revoke delete on public.deltakere from authenticated;
