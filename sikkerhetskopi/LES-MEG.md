# Sikkerhetskopi av databasen

Hver natt tar GitHub (`.github/workflows/sikkerhetskopi.yml`) en kopi av den ekte databasen: brukere med innlogging, økter, lag, aksjoner og innstillinger. Kopien låses med et passord, prøves gjenopprettet i en tom database, og legges i mappen **Sikkerhetskopier Takstgruppen Aktiv** i Orions Google Drive. Kopier eldre enn 30 dager slettes.

Repoet er offentlig. Kopien skal derfor aldri lagres her eller som «artifact», og loggen viser ikke innhold eller antall rader.

## Oppsett

To hemmeligheter i GitHub:

| Navn | Hva |
|---|---|
| `DB_PASSORD` | Databasepassordet i Supabase. Kopiene låses med det samme passordet. |
| `DRIVE_LENKE` | Lenken til mottaket i Google Drive (Apps Script, `drive/`). Slutter på `/exec`. |

Mottaket kjører som eieren av Drive-kontoen, men har bare tilgang til filer det har laget selv (`drive.file`). Alle som har lenken, kan legge inn filer der, så den skal være hemmelig.

**Bytter du databasepassord:** oppdater `DB_PASSORD`, og ta vare på det gamle i 30 dager. Eldre kopier åpnes med passordet som gjaldt da de ble tatt.

## Når noe går galt

GitHub varsler på e-post. Vanligste årsaker: passordet er byttet uten at `DB_PASSORD` er oppdatert, Supabase-prosjektet er satt på pause, eller mottaket i Google Drive er slettet.

## Gjenopprette

Kopien legges alltid inn i et **nytt, tomt** Supabase-prosjekt. Trenger Bash, `psql` og `gpg`.

```bash
VIS_ANTALL=1 MAL_URL='postgresql://postgres.<ny-ref>:<passord>@<session pooler>:5432/postgres' \
BACKUP_PASSORD='<databasepassordet da kopien ble tatt>' ./gjenopprett.sh takstgruppen-aktiv-<dato>.tar.gz.gpg
```

Bruk skriptet, ikke `psql` direkte på filene i kopien. Nye Supabase-prosjekter kan gi alle innloggede full tilgang til nye tabeller, og da kunne en deltaker gjort seg selv til admin. Skriptet hindrer det og kontrollerer at alle rettigheter er helt like originalen.

Etterpå:

1. Skru **av** «Confirm email» under Authentication → Sign In / Providers → Email.
2. Bytt prosjektadresse og publishable key i `web/config.js`, og prosjekt-ref-en i arbeidsflytene, `supabase/config.toml` og `tester/`.
3. Publiser Edge Functions og legg inn hemmelighetene deres på nytt (se `docs/STRAVA.md`). Endre callback-domenet og webhooken i Strava.
4. Slett på nytt kontoer som er slettet etter at kopien ble tatt.

Passordene virker som før, men alle må logge inn på nytt, og noen må kanskje koble til Strava igjen.

**Ikke med i kopien:** innstillinger i Supabase-dashbordet, hemmelighetene til Edge Functions, innloggede økter og filer i Storage (appen bruker ikke Storage).
