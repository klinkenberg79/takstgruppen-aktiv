#!/usr/bin/env bash
# Sjekker at Supabase-nøkkelen (SUPABASE_ACCESS_TOKEN) når staging-prosjektet,
# og gir en forståelig feilmelding hvis ikke.
set -euo pipefail
REF="$1"
kode=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" "https://api.supabase.com/v1/projects/$REF")
if [ "$kode" != "200" ]; then
  echo "::error::Supabase-nøkkelen har ikke tilgang til staging-prosjektet $REF (svar $kode). Lag en ny Access Token på https://supabase.com/dashboard/account/tokens som når staging-prosjektet, og legg den inn i GitHub som STAGING_SUPABASE_ACCESS_TOKEN. Se docs/STAGING.md."
  exit 1
fi
echo "Tilgang til staging-prosjektet: OK"
