# Felles innstillinger for kopier.sh og gjenopprett.sh.
set -euo pipefail
export LC_ALL=C

# Loggene i dette repoet er offentlige. Feilmeldinger fra databasen kan ta med
# innholdet i en rad, så psql viser bare feilkoden.
psql() { command psql -v VERBOSITY=sqlstate -v SHOW_CONTEXT=never "$@"; }

# Innloggede økter og engangskoder tas ikke med. Folk logger bare inn på nytt.
UTEN=(auth.sessions auth.refresh_tokens auth.mfa_amr_claims auth.mfa_challenges
      auth.one_time_tokens auth.flow_state auth.audit_log_entries
      auth.oauth_client_states auth.saml_relay_states auth.webauthn_challenges)

# Skriver «hva|antall» for alt som skal være likt i original og kopi.
# Tar med alle skjemaer som ikke er Supabase sine egne, så en ny del av
# databasen som ikke kommer med i kopien, stopper kjøringen.
telling() {
  psql "$1" -v ON_ERROR_STOP=1 -qAt <<'SQL'
select format($f$select '%s.%s|' || count(*) from %I.%I;$f$, n.nspname, c.relname, n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind = 'r'
   and (n.nspname || '.' || c.relname in ('auth.users', 'auth.identities', 'auth.mfa_factors', 'storage.objects')
        or n.nspname !~ '^(pg_.*|information_schema|auth|storage|realtime|_realtime|vault|extensions|graphql|graphql_public|net|cron|pgbouncer|pgsodium|pgsodium_masks|pgtle|supabase_functions|supabase_migrations|_analytics|_supavisor|_supabase)$')
 order by 1
\gexec
SQL
}

# Skriver én linje per rettighet, tilgangsregel, funksjon, visning og trigger.
# Skal være helt likt i original og kopi. Antall rader er ikke nok: uten riktige
# rettigheter kunne en deltaker gjort seg selv til admin etter en gjenoppretting.
oppsett() {
  psql "$1" -v ON_ERROR_STOP=1 -qAt <<'SQL' | sort
set search_path = '';
with obj as (
  select 'tabell ' || c.oid::regclass as navn, coalesce(c.relacl, acldefault(case c.relkind when 'S' then 's' else 'r' end::"char", c.relowner)) as acl, c.relnamespace as ns
    from pg_class c where c.relkind in ('r', 'v', 'm', 'S', 'p')
  union all select 'kolonne ' || a.attrelid::regclass || '.' || a.attname, a.attacl, c.relnamespace
    from pg_attribute a join pg_class c on c.oid = a.attrelid where a.attacl is not null
  union all select 'funksjon ' || p.oid::regprocedure, coalesce(p.proacl, acldefault('f', p.proowner)), p.pronamespace from pg_proc p
  union all select 'skjema ' || n.nspname, coalesce(n.nspacl, acldefault('n', n.nspowner)), n.oid from pg_namespace n)
select 'rettighet ' || o.navn || ' ' || case x.grantee when 0 then 'alle' else x.grantee::regrole::text end || ' ' || x.privilege_type || case when x.is_grantable then ' videre' else '' end
  from obj o join pg_namespace n on n.oid = o.ns, aclexplode(o.acl) x where n.nspname in ('public', 'app');
select 'standardrettighet ' || d.defaclobjtype::text || ' ' || case x.grantee when 0 then 'alle' else x.grantee::regrole::text end || ' ' || x.privilege_type
  from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace, aclexplode(d.defaclacl) x
 where n.nspname in ('public', 'app') and d.defaclrole = 'postgres'::regrole;
select 'regel ' || md5(p::text) || ' ' || schemaname || '.' || tablename || ' ' || policyname from pg_policies p where schemaname in ('public', 'app');
select 'radsikring ' || c.oid::regclass || ' ' || c.relrowsecurity || ' ' || c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'app') and c.relkind in ('r', 'p');
select 'funksjon ' || md5(pg_get_functiondef(p.oid)) || ' ' || p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app') and p.prokind in ('f', 'p');
select 'visning ' || md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) || ' ' || c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'app') and c.relkind in ('v', 'm');
select 'trigger ' || pg_get_triggerdef(t.oid) || ' ' || t.tgenabled::text from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace where not t.tgisinternal and n.nspname in ('public', 'app');
select 'begrensning ' || c.conrelid::regclass || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname in ('public', 'app') and c.conrelid <> 0;
SQL
}

# Legger en utpakket kopi (mappe $1) inn i databasen $2. Alt eller ingenting.
legg_inn() {
  # Nye Supabase-prosjekter kan gi alle innloggede full tilgang til nye tabeller.
  # Det må av først. Kopien legger inn igjen nøyaktig de rettighetene som gjaldt.
  local av="" type
  for type in tables sequences functions; do
    av+="alter default privileges for role postgres in schema public revoke all on $type from anon, authenticated, service_role;"
  done
  psql "$2" -q --single-transaction -v ON_ERROR_STOP=1 -o /dev/null \
    -c "$av" -f "$1/roller.sql" -f "$1/skjema.sql" \
    -c "set session_replication_role = replica" -f "$1/data.sql" \
    -c "set session_replication_role = origin" -f "$1/triggere.sql"
}
