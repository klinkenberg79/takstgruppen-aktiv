#!/usr/bin/env bash
# Sender den låste kopien til Google Drive og sjekker at den kom hel fram.
#   DRIVE_LENKE=https://script.google.com/macros/s/.../exec ./last-opp.sh <fil>
set -euo pipefail
: "${DRIVE_LENKE:?mangler}"
arb=$(mktemp -d); trap 'rm -rf "$arb"' EXIT
base64 -w0 "$1" > "$arb/b64"
jq -n --arg navn "$(basename "$1")" --rawfile innhold "$arb/b64" '{$navn, $innhold}' > "$arb/send.json"
# Google svarer med en videresending, som curl følger med GET.
if ! curl -sSL --max-time 120 -H "Content-Type: application/json" --data-binary @"$arb/send.json" -o "$arb/svar" "$DRIVE_LENKE" 2>/dev/null; then
  echo "::error::Fikk ikke kontakt med Google Drive."; exit 1
fi
if ! jq -e '.ok == true' "$arb/svar" >/dev/null 2>&1; then
  echo "::error::Google Drive tok ikke imot kopien: $(jq -r '.feil // "ukjent feil"' "$arb/svar" 2>/dev/null || echo "uventet svar, sjekk DRIVE_LENKE og at tilgangen er satt til alle")"; exit 1
fi
if [ "$(jq -r .md5 "$arb/svar")" != "$(md5sum "$1" | cut -d' ' -f1)" ]; then
  echo "::error::Filen i Google Drive er ikke lik kopien."; exit 1
fi
echo "Kopien ligger i Google Drive. Gamle kopier slettet: $(jq -r .slettet "$arb/svar")."
