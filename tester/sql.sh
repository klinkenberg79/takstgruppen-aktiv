#!/usr/bin/env bash
# Kjører SQL mot en testdatabase.
#   tester/sql.sh <ref> <fil.sql>          kjør en fil
#   tester/sql.sh <ref> -c "<sql>"         kjør tekst (skriver radene som JSON)
# <ref> = staging-prosjektets ref (via Supabase Management API, krever SUPABASE_ACCESS_TOKEN)
#         eller «lokal» (psql mot $LOKAL_DB_URL, standard lokal Supabase).
# Nekter å kjøre mot den ekte databasen.
set -euo pipefail
REF="$1"; shift
if [ "$REF" = "qnjqiwihwtthjemrsfnc" ]; then echo "::error::Dette er den ekte databasen. Stopper." >&2; exit 1; fi
if [ "$1" = "-c" ]; then tekst="$2"; else tekst=$(cat "$1"); fi

if [ "$REF" = "lokal" ]; then
  db="${LOKAL_DB_URL:-postgresql://postgres:postgres@127.0.0.1:25322/postgres}"
  if [ "$1" = "-c" ]; then psql "$db" -v ON_ERROR_STOP=1 -qAt -c "$tekst"; else psql "$db" -v ON_ERROR_STOP=1 -q -f "$1"; fi
  exit 0
fi

svar=$(jq -n --arg q "$tekst" '{query: $q, read_only: false}' | curl -sS -w '\n%{http_code}' -X POST \
  "https://api.supabase.com/v1/projects/$REF/database/query" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-)
kode=$(tail -n1 <<< "$svar"); kropp=$(sed '$d' <<< "$svar")
if [ "${kode:0:1}" != "2" ]; then echo "::error::SQL feilet ($kode): $kropp" >&2; exit 1; fi
if [ "$1" = "-c" ]; then echo "$kropp"; fi
