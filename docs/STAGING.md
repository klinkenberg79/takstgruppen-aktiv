# Staging: test før du merger

Staging er en egen kopi av appen der en endring (PR) kan prøves før den kommer ut til alle.

| | Den ekte appen | Staging |
|---|---|---|
| Adresse | https://klinkenberg79.github.io/takstgruppen-aktiv/ | https://klinkenberg79.github.io/takstgruppen-aktiv/staging/ |
| Database | Supabase «Takstgruppen-aktiv» | Supabase «takstgruppen-aktiv-staging» |
| Viser | `main` | PR-en som sist ble oppdatert |
| Kjennetegn | | Oransje «STAGING»-stripe øverst |
| Strava | Ja | Nei (Strava tillater bare noen få brukere før godkjenning) |

## Slik går en endring fra PR til ekte app

1. Claude åpner en PR.
2. GitHub kjører **Brukertester** på en helt ny, tom testdatabase. Grønn hake = appen virker.
3. GitHub legger databaseendringene inn i staging-databasen (**Staging-database**), publiserer PR-en på `/staging/` og kjører brukertestene der også.
4. På PR-en dukker det opp en linje **Staging-side**. Trykk **Details** for å åpne staging, og logg inn med en testbruker (under).
5. Er alt grønt og du er fornøyd: trykk **Merge**. Først da kommer endringen ut i den ekte appen.

Staging viser én PR om gangen: den som sist ble oppdatert. Etter en merge viser staging `main`.

## Testbrukere

Alle har samme passord: det du la inn som `STAGING_TEST_PASSORD` i GitHub.

| E-post | Rolle |
|---|---|
| `test.ansatt@test.takstgruppen.as` | Vanlig ansatt (brukes av testene) |
| `test.admin@test.takstgruppen.as` | Admin |
| `test.moderator@test.takstgruppen.as` | Moderator |
| `test.partner@test.takstgruppen.as` | Ekstern partner (Testpartner AS) |
| `kari.kollega@test.takstgruppen.as`, `per.kollega@…`, `siri.kollega@…` | Kolleger med noen økter på «Testlaget», så listene ikke er tomme |

Domenet `test.takstgruppen.as` finnes ikke, så ingen e-post kan havne hos noen.

**Viktig:** Testbrukernes økter og lag nullstilles hver gang en ny versjon legges på staging. Du kan også lage din egen bruker på staging med jobb-e-posten din. Den nullstilles ikke.

Staging har alltid en aksjon som pågår, «Testaksjon (staging)», som flyttes slik at den startet for 3 dager siden.

## Oppsett (én gang)

### 1. Lag staging-databasen i Supabase

1. Gå til https://supabase.com/dashboard og trykk **New project**.
2. Organisasjon **Takstgruppen AS**, navn `takstgruppen-aktiv-staging`, region **West EU (Ireland)**. Lag et databasepassord med **Generate a password** og lagre det trygt (det trengs ikke av GitHub, men er greit å ha).
3. Trykk **Create new project** og vent et par minutter.
4. **Authentication** → **Sign In / Providers** → **Email**: slå **av** «Confirm email» → **Save**.
5. **Project Settings** → **API Keys**: send Claude **Project URL** og den **publishable** nøkkelen. Claude legger dem i `staging/config.js`.

Tabellene, testbrukerne og Edge Functions legges inn automatisk av GitHub. Du trenger ikke kjøre SQL selv.

### 2. Legg inn testpassordet i GitHub

1. Åpne https://github.com/klinkenberg79/takstgruppen-aktiv/settings/secrets/actions
2. Trykk den grønne knappen **New repository secret**.
3. **Name:** `STAGING_TEST_PASSORD`
4. **Secret:** et passord du finner på selv (minst 6 tegn). Det er passordet til testbrukerne, så husk det.
5. Trykk **Add secret**.

### 3. Gi GitHub tilgang til staging-prosjektet

GitHub trenger en Supabase Access Token som når staging-prosjektet. Den som allerede ligger der (`SUPABASE_ACCESS_TOKEN`, for Strava-funksjonene) når bare det ekte prosjektet, så vi legger inn en egen:

1. Gå til https://supabase.com/dashboard/account/tokens og trykk **Generate new token**.
2. Navn: `github-staging`. Får du valg om tilgang, velg at den skal nå prosjektet `takstgruppen-aktiv-staging` (eller alle prosjekter). Trykk **Generate token** og kopier den (den vises bare én gang). **Ikke send den i chat.**
3. Åpne https://github.com/klinkenberg79/takstgruppen-aktiv/settings/secrets/actions → **New repository secret**.
4. **Name:** `STAGING_SUPABASE_ACCESS_TOKEN`, **Secret:** lim inn tokenen → **Add secret**.

## Første prøvekjøring

Staging ble prøvekjørt med en liten PR som bare endret denne siden, for å vise hele løypa: database, staging-side og brukertester.

## Når noe er rødt

- Trykk **Details** ved det røde krysset på PR-en. Nederst på siden ligger **testrapport** med skjermbilder av hvert steg.
- «Staging er ikke satt opp ennå»: `staging/config.js` mangler adressen til staging-prosjektet.
- «Mangler GitHub-hemmeligheten …»: se steg 2 over.
- «Supabase-nøkkelen har ikke tilgang til staging-prosjektet»: se steg 3 over.

## For utviklere

- Testene ligger i `tester/tester/`. Kjør lokalt med `supabase start`, så `tester/oppsett.sql` → `node tester/testbrukere.mjs` → `tester/oppsett.sql`, og `npx playwright test` i `tester/` (se `.github/workflows/tester.yml`).
- `TEST_URL=<adresse>` kjører testene mot en publisert side i stedet for en lokal server.
- Alle skript stopper hvis de blir pekt mot den ekte databasen (`qnjqiwihwtthjemrsfnc`).
