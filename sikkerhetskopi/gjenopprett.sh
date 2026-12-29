#!/usr/bin/env bash
# Låser opp en kopi, legger den inn i en TOM Supabase-database og kontrollerer.
# Sett VIS_ANTALL=1 for å se antall rader (ikke i GitHub, der loggen er offentlig).
#   MAL_URL=postgresql://... BACKUP_PASSORD=... ./gjenopprett.sh <fil.tar.gz.gpg>
cd "$(dirname "$0")"; source ./felles.sh
: "${MAL_URL:?mangler}" "${BACKUP_PASSORD:?mangler}"
ARB=$(mktemp -d); trap 'rm -rf "$ARB"' EXIT
gpg --batch --quiet --pinentry-mode loopback --decrypt --passphrase-fd 3 "$1" 3<<<"$BACKUP_PASSORD" | tar -C "$ARB" -xzf -
K="$ARB/kopi"

tom=$(psql "$MAL_URL" -qAt -v ON_ERROR_STOP=1 -c "select (select count(*) from auth.users) + (select count(*) from pg_tables where schemaname in ('public', 'app'))")
if [ "$tom" != "0" ]; then echo "::error::Databasen er ikke tom. Kopien legges bare inn i et nytt, tomt prosjekt."; exit 1; fi

legg_inn "$K" "$MAL_URL"

telling "$MAL_URL" | sort -t'|' -k1,1 > "$ARB/na.txt"
echo "Kopi tatt $(cat "$K/tatt.txt"). Kontroll etter gjenoppretting:"
join -t'|' -a1 -a2 -e MANGLER -o 0,1.2,1.3,2.2 "$K/telling.txt" "$ARB/na.txt" | awk -v vis="${VIS_ANTALL:-}" -F'|' '
  { lav = ($2+0 < $3+0) ? $2 : $3; hoy = ($2+0 < $3+0) ? $3 : $2
    ok = ($2 != "MANGLER" && $4 != "MANGLER" && $4+0 >= lav+0 && $4+0 <= hoy+0)
    if (vis) printf "%s %-34s original %s, gjenopprettet %s\n", ok ? "OK  " : "FEIL", $1, $3, $4
    else printf "%s %s\n", ok ? "OK  " : "FEIL", $1
    if (!ok) feil = 1 }
  END { if (NR == 0) feil = 1; exit feil }' || { echo "::error::Kopien stemmer ikke med originalen."; exit 1; }

oppsett "$MAL_URL" > "$ARB/oppsett.txt"
if ! diff "$K/oppsett.txt" "$ARB/oppsett.txt"; then
  echo "::error::Rettigheter eller regler er ikke like i kopien (se linjene over). Ikke ta databasen i bruk."; exit 1
fi
echo "OK   $(wc -l < "$K/oppsett.txt") rettigheter, regler, funksjoner og triggere er helt like."
