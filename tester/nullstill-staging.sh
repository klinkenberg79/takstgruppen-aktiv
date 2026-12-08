#!/usr/bin/env bash
# Nullstiller testbrukerne og eksempeldataene i STAGING-databasen.
# Bruk: tester/nullstill-staging.sh <staging-prosjekt-ref>
# Krever SUPABASE_ACCESS_TOKEN og TEST_PASSORD i miljøet, og Supabase CLI.
set -euo pipefail
REF="$1"
if [ "$REF" = "qnjqiwihwtthjemrsfnc" ]; then echo "::error::Dette er den ekte databasen. Stopper."; exit 1; fi
cd "$(dirname "$0")/.."

nokler=$(supabase projects api-keys --remote="$REF" --reveal --output-format json)
hemmelig=$(echo "$nokler" | jq -r '[.. | strings | select(startswith("sb_secret_"))][0] // empty')
if [ -z "$hemmelig" ]; then
  hemmelig=$(echo "$nokler" | jq -r '[.. | objects | select(.name? == "service_role") | .api_key][0] // empty')
fi
if [ -z "$hemmelig" ]; then echo "::error::Fant ikke staging-prosjektets hemmelige nøkkel."; exit 1; fi
echo "::add-mask::$hemmelig"

supabase db query --remote="$REF" --yes -f tester/oppsett.sql > /dev/null
SUPABASE_URL="https://$REF.supabase.co" SUPABASE_SECRET_KEY="$hemmelig" node tester/testbrukere.mjs
supabase db query --remote="$REF" --yes -f tester/oppsett.sql > /dev/null
echo "Staging er nullstilt med testbrukere."
