-- =====================================================================
-- Takstgruppen Aktiv: intern eller ekstern
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger.
--
-- Regler:
--   * tilknytning er tom til admin har valgt «intern» eller «ekstern».
--     Bare de som er merket intern, ser fanen «Internt» i appen.
--   * E-postdomenet gjør ingen interne, fordi også partnere kan ha
--     adresse hos Takstgruppen. Enkeltadresser admin har lagt inn som
--     ekstern, starter som ekstern.
--   * Bare admin kan endre tilknytning, også sin egen.
--
-- Senere: avdelinger (Takstgruppen, Byggcon osv.) kan bli en egen tabell
-- med en avdeling_id på deltakere, for dem som er interne.
-- =====================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'deltakere' and column_name = 'tilknytning') then
    alter table public.deltakere
      add column tilknytning text check (tilknytning in ('intern', 'ekstern'));
    update public.deltakere set tilknytning = 'ekstern' where type = 'ekstern';
  end if;
end;
$$;

-- Nye brukere som er lagt inn som ekstern, starter som ekstern.
create or replace function app.sett_start_tilknytning()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.tilknytning is null and new.type = 'ekstern' then
    new.tilknytning := 'ekstern';
  end if;
  return new;
end;
$$;

drop trigger if exists sett_start_tilknytning on public.deltakere;
create trigger sett_start_tilknytning
before insert on public.deltakere
for each row execute function app.sett_start_tilknytning();

-- Admin merker en deltaker. Kolonnen har ingen direkte skrivetilgang
-- (se kolonnetilgangene på deltakere), så dette er eneste vei inn.
create or replace function public.sett_tilknytning(p_deltaker_id uuid, p_tilknytning text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.er_admin() then
    raise exception 'Bare admin kan velge intern eller ekstern' using errcode = '42501';
  end if;
  if p_tilknytning is null or p_tilknytning not in ('intern', 'ekstern') then
    raise exception 'Tilknytning må være intern eller ekstern' using errcode = 'P0001';
  end if;
  update public.deltakere set tilknytning = p_tilknytning where id = p_deltaker_id;
  if not found then
    raise exception 'Fant ikke deltakeren' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.sett_tilknytning(uuid, text) from public, anon;
grant execute on function public.sett_tilknytning(uuid, text) to authenticated;
