-- =====================================================================
-- Takstgruppen Aktiv: tilganger for innloggede brukere
-- Nye Supabase-prosjekter gir ikke lenger automatisk tilgang til nye
-- tabeller. Denne filen gir den eksplisitt. Row Level Security i
-- grunnskjemaet bestemmer fortsatt hvilke rader hver bruker ser og endrer.
-- Kan kjøres flere ganger.
-- =====================================================================

grant usage on schema public to authenticated, service_role;
grant usage on schema app to authenticated, service_role;

-- Innloggede brukere: les og skriv, begrenset av RLS-policyene.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Serveren (Strava-import senere): full tilgang.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Stramme inn igjen der grunnskjemaet begrenser kolonner eller tabeller.
revoke all on public.strava_tokens from authenticated;

revoke insert, update on public.deltakere from authenticated;
grant update (navn, firma, kjonn, skjult_i_lister) on public.deltakere to authenticated;

revoke update on public.lagmedlemmer from authenticated;
grant update (lag_id) on public.lagmedlemmer to authenticated;

revoke update on public.aktiviteter from authenticated;
grant update (type_kode, start, varighet_min, distanse_km, aktiv_reisevei, sammen, notat)
  on public.aktiviteter to authenticated;

revoke insert, update, delete on public.endringslogg from authenticated;

-- Funksjoner
grant execute on function public.toppliste(date, date) to authenticated;
grant execute on function public.vurder_flagg(bigint, boolean) to authenticated;
grant execute on function public.slett_min_konto() to authenticated;
grant execute on all functions in schema app to authenticated, service_role;

-- Ingen tilgang for anonyme (ikke innloggede) brukere.
revoke all on all tables in schema public from anon;
