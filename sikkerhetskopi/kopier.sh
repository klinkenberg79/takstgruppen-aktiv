#!/usr/bin/env bash
# Tar en kopi av databasen og låser den med passord.
#   KILDE_URL=postgresql://... BACKUP_PASSORD=... ./kopier.sh <ut-mappe>
cd "$(dirname "$0")"; source ./felles.sh
UT=$(realpath -m "$1"); mkdir -p "$UT"
: "${KILDE_URL:?mangler}" "${BACKUP_PASSORD:?mangler}"
if [ "${#BACKUP_PASSORD}" -lt 12 ]; then echo "::error::Passordet må ha minst 12 tegn."; exit 1; fi

ARB=$(mktemp -d); trap 'rm -rf "$ARB"' EXIT
mkdir "$ARB/kopi"; K="$ARB/kopi"
uten=(); for t in "${UTEN[@]}"; do uten+=(-x "$t"); done

telling "$KILDE_URL" > "$ARB/for.txt"
supabase db dump --remote="$KILDE_URL" --role-only -f "$K/roller.sql" >/dev/null
supabase db dump --remote="$KILDE_URL" -f "$K/skjema.sql" >/dev/null
supabase db dump --remote="$KILDE_URL" --data-only --use-copy --schema auth,public,app "${uten[@]}" -f "$K/data.sql" >/dev/null
# Supabase sin eksport hopper over triggere på innloggingstabellene. Uten
# «ny_bruker» ville nye brukere ikke blitt deltakere etter en gjenoppretting.
psql "$KILDE_URL" -v ON_ERROR_STOP=1 -qAt > "$K/triggere.sql" <<'SQL'
select pg_get_triggerdef(t.oid) || ';'
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
 where not t.tgisinternal and n.nspname = 'auth' and pn.nspname in ('public', 'app');
SQL
telling "$KILDE_URL" > "$ARB/etter.txt"
# Noen kan ha lagret en økt mens kopien ble tatt: godta tall mellom før og etter.
join -t'|' <(sort -t'|' -k1,1 "$ARB/for.txt") <(sort -t'|' -k1,1 "$ARB/etter.txt") > "$K/telling.txt"
oppsett "$KILDE_URL" > "$K/oppsett.txt"
date -u +%FT%TZ > "$K/tatt.txt"

if ! grep -qE '^auth\.users\|[1-9]' "$K/telling.txt"; then echo "::error::Fant ingen brukere i databasen. Stopper."; exit 1; fi

fil="$UT/takstgruppen-aktiv-$(date -u +%Y-%m-%d-%H%M).tar.gz.gpg"
tar -C "$ARB" -czf - kopi | gpg --batch --yes --quiet --pinentry-mode loopback \
  --symmetric --cipher-algo AES256 --passphrase-fd 3 -o "$fil" 3<<<"$BACKUP_PASSORD"
echo "$fil"
