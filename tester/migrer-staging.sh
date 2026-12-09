#!/usr/bin/env bash
# Legger nye databaseendringer (supabase/migrations) og startdata (seed.sql)
# inn i STAGING-databasen. Går via Supabase sitt API, fordi GitHub ikke kan
# koble direkte til databasen (bare IPv6).
# Bruk: tester/migrer-staging.sh <staging-prosjekt-ref>   (eller «lokal» for testing)
set -euo pipefail
REF="$1"
cd "$(dirname "$0")/.."

# Samme logg-tabell som Supabase CLI bruker, så «db push» kan brukes senere.
tester/sql.sh "$REF" -c "create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text not null primary key, statements text[], name text);" > /dev/null

ferdige=$(tester/sql.sh "$REF" -c "select coalesce(string_agg(version, ' '), '') as v from supabase_migrations.schema_migrations")
for fil in supabase/migrations/*.sql; do
  navn=$(basename "$fil" .sql); versjon=${navn%%_*}; rest=${navn#*_}
  if grep -q "$versjon" <<< "$ferdige"; then echo "Finnes fra før: $navn"; continue; fi
  echo "Legger inn: $navn"
  tester/sql.sh "$REF" "$fil"
  tester/sql.sh "$REF" -c "insert into supabase_migrations.schema_migrations (version, name) values ('$versjon', '$rest')" > /dev/null
done

echo "Startdata (seed.sql)"
tester/sql.sh "$REF" supabase/seed.sql
