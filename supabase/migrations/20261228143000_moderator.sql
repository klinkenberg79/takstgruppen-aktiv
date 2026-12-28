-- =====================================================================
-- Takstgruppen Aktiv: moderator, et nivå mellom deltaker og admin
-- Kjøres én gang i Supabase: SQL Editor -> lim inn -> Run.
-- Kan kjøres flere ganger, og før endringen i appen er tatt inn i main.
--
-- En moderator kan:
--   * registrere, rette og slette økter for alle, også etter fristen
--   * flytte deltakere inn i, ut av og mellom lag, også etter fristen
--   * godkjenne eller slette flaggede økter
--   * slette kommentarer
-- Alt annet er fortsatt bare for admin: tilgang til appen, aksjoner,
-- intern/ekstern, andres profil, endringsloggen, Strava-oppsettet og
-- hvem som er admin eller moderator.
-- =====================================================================

-- Kolonnen har ingen direkte skrivetilgang (se kolonnetilgangene på
-- deltakere), så sett_moderator under er eneste vei inn fra appen.
alter table public.deltakere
  add column if not exists er_moderator boolean not null default false;

-- Admin kan alt en moderator kan.
create or replace function app.kan_moderere()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select er_admin or er_moderator from public.deltakere where id = auth.uid()), false);
$$;
revoke execute on function app.kan_moderere() from public, anon;
grant execute on function app.kan_moderere() to authenticated, service_role;

create or replace function public.sett_moderator(p_deltaker_id uuid, p_moderator boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.er_admin() then
    raise exception 'Bare admin kan velge moderatorer' using errcode = '42501';
  end if;
  update public.deltakere set er_moderator = coalesce(p_moderator, false) where id = p_deltaker_id;
  if not found then
    raise exception 'Fant ikke deltakeren' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.sett_moderator(uuid, boolean) from public, anon;
grant execute on function public.sett_moderator(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Økter. En moderator kan bare legge inn manuelle økter, i eget navn som
-- den som registrerte, og ikke fram i tid.
-- ---------------------------------------------------------------------
drop policy if exists "registrer egen økt" on public.aktiviteter;
create policy "registrer egen økt" on public.aktiviteter
  for insert to authenticated with check (
    app.er_admin()
    or (kilde = 'manuell' and strava_aktivitet_id is null
        and ((deltaker_id = auth.uid() and app.innenfor_frist(dato))
             or (app.kan_moderere() and registrert_av = auth.uid() and dato <= app.i_dag())))
  );
drop policy if exists "endre egen økt" on public.aktiviteter;
create policy "endre egen økt" on public.aktiviteter
  for update to authenticated
  using (app.kan_moderere() or (deltaker_id = auth.uid() and app.innenfor_frist(dato)))
  with check (app.er_admin()
              or (app.kan_moderere() and dato <= app.i_dag())
              or (deltaker_id = auth.uid() and app.innenfor_frist(dato)));
drop policy if exists "slett egen økt" on public.aktiviteter;
create policy "slett egen økt" on public.aktiviteter
  for delete to authenticated
  using (app.kan_moderere() or (deltaker_id = auth.uid() and app.innenfor_frist(dato)));

create or replace function public.vurder_flagg(p_aktivitet_id bigint, p_godkjent boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.kan_moderere() then
    raise exception 'Bare admin og moderatorer kan vurdere flaggede økter' using errcode = '42501';
  end if;
  if p_godkjent then
    update public.aktiviteter set flagget = false,
           flagg_grunn = case when app.er_admin() then 'Godkjent av admin' else 'Godkjent av moderator' end
     where id = p_aktivitet_id;
  else
    delete from public.aktiviteter where id = p_aktivitet_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Lag. Maks antall på laget gjelder for alle, også admin og moderator.
-- ---------------------------------------------------------------------
drop policy if exists "bli med i lag" on public.lagmedlemmer;
create policy "bli med i lag" on public.lagmedlemmer
  for insert to authenticated with check (deltaker_id = auth.uid() or app.kan_moderere());
drop policy if exists "bytt lag" on public.lagmedlemmer;
create policy "bytt lag" on public.lagmedlemmer
  for update to authenticated using (deltaker_id = auth.uid() or app.kan_moderere())
  with check (deltaker_id = auth.uid() or app.kan_moderere());
drop policy if exists "forlat lag" on public.lagmedlemmer;
create policy "forlat lag" on public.lagmedlemmer
  for delete to authenticated using (deltaker_id = auth.uid() or app.kan_moderere());

-- Lik den i grunnskjemaet, bortsett fra at fristen heller ikke gjelder
-- for en moderator.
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

  if tg_op = 'UPDATE' and not app.kan_moderere()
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

-- ---------------------------------------------------------------------
-- Kommentarer
-- ---------------------------------------------------------------------
drop policy if exists "slett egen kommentar" on public.kommentarer;
create policy "slett egen kommentar" on public.kommentarer
  for delete to authenticated using (deltaker_id = auth.uid() or app.kan_moderere());
