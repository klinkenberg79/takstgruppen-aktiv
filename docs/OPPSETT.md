# Oppsett av Takstgruppen Aktiv

Denne guiden setter opp de to kontoene appen trenger. Alt er på gratisnivå, og du eier begge kontoene selv. Regn med 30–45 minutter.

**Hold styr på:** Du får ett passord (database) og to verdier (prosjektadresse og offentlig nøkkel) underveis. Legg passordet i en passordbehandler. De to verdiene sender du til Claude.

---

## Del A: GitHub (koden og nettsiden)

### A1. Konto
1. Gå til https://github.com/signup og lag en konto, gjerne med jobb-e-posten.
2. Slå på tofaktorinnlogging: profilbildet → **Settings** → **Password and authentication**.

> Valgfritt: Vil du at koden skal tilhøre bedriften og ikke deg personlig, lager du en gratis organisasjon via **+** → **New organization** → **Free**, for eksempel `takstgruppen`. Du er da eier og kan gi andre tilgang senere.

### A2. Repo
1. Trykk **+** øverst til høyre → **New repository**.
2. Navn: `takstgruppen-aktiv`.
3. Velg **Public**. GitHub Pages er bare gratis for offentlige repoer. Det går greit fordi repoet ikke inneholder hemmeligheter, bare kode.
4. La resten stå tomt (ingen README, .gitignore eller lisens) og trykk **Create repository**.

### A3. Slå på GitHub Pages
1. I repoet: **Settings** → **Pages**.
2. Under **Build and deployment** → **Source**, velg **GitHub Actions**.

Nettsiden får adressen `https://<brukernavn>.github.io/takstgruppen-aktiv/`. Den trenger du i del B.

### A4. Gi Claude tilgang til repoet
1. Gå til https://claude.ai/connect-github og koble GitHub-kontoen din.
2. Installer Claude-appen på repoet: https://github.com/apps/claude/installations/select_target → velg kontoen → **Only select repositories** → `takstgruppen-aktiv`.

Da kan Claude legge inn filene og jobbe videre via pull requests som du godkjenner. Du kan trekke tilgangen tilbake når som helst under **Settings** → **Applications**.

---

## Del B: Supabase (innlogging og database)

### B1. Konto og prosjekt
1. Gå til https://supabase.com og trykk **Start your project**. Registrer deg med **jobb-e-posten** din (eller «Continue with GitHub»).
2. Lag en organisasjon: navn `Takstgruppen`, plan **Free**.
3. **New project**:
   - Name: `takstgruppen-aktiv`
   - Database password: trykk **Generate a password** og lagre det i passordbehandleren.
   - Region: **North EU (Stockholm)**, slik at dataene ligger i EU.
4. Vent et par minutter til prosjektet er klart.

### B2. Opprett databasen
1. Åpne filen `supabase/seed.sql` og sjekk at firmadomenet i punkt 1 er riktig (står nå som `takstgruppen.as`). Har dere flere domener, legg til en linje per domene.
2. I Supabase: **SQL Editor** → **New query**.
3. Lim inn hele innholdet i `supabase/migrations/20261130000001_grunnskjema.sql` og trykk **Run**. Du skal få «Success. No rows returned».
4. Ny query: lim inn hele `supabase/seed.sql` og trykk **Run**.
5. Ny query: lim inn hele `supabase/migrations/20261202000001_tilganger.sql` og trykk **Run**. Den gir innloggede brukere lov til å bruke tabellene.
6. Ny query: lim inn hele `supabase/migrations/20261209000001_heiarop.sql` og trykk **Run**. Den lager heiarop og kommentarer til aktivitetsfeeden på Hjem. (Kjøres også i en database som allerede er i bruk, etter at endringen er tatt inn i main.)
   Kjør så `supabase/migrations/20261228134000_tilknytning.sql` på samme måte. Den lar admin merke alle som intern eller ekstern. (Kan kjøres i en database som er i bruk, også før endringen er tatt inn i main.)
   Kjør så `supabase/migrations/20261228143000_moderator.sql` på samme måte. Den lar admin velge moderatorer. (Kan også kjøres før endringen er tatt inn i main.)
   Kjør til slutt `supabase/migrations/20261228150500_oppslagstavle.sql` på samme måte. Den lager oppslagstavla for admin og moderatorer. (Må kjøres etter moderator-filen. Kan også kjøres før endringen er tatt inn i main.)
7. Kontroll: **Table Editor** skal vise 16 tabeller, og `aktivitetstyper` skal ha 15 rader.

### B3. Innlogging (e-post og passord)
1. **Authentication** → **Sign In / Providers** → **Email**:
   - **Enable Email provider**: på
   - **Confirm email**: **av**. Da slipper vi å sende e-post, og deltakerne kommer rett inn når de lager bruker.
   - Trykk **Save**.
2. Under **Sign In / Providers**: sjekk at **Allow new users to sign up** er på. Det er databasen som stopper e-poster som ikke står på tilgangslisten.
3. **Authentication** → **URL Configuration** → Site URL: `https://<brukernavn>.github.io/takstgruppen-aktiv/`

### B4. Hent adresse og nøkkel
1. **Project Settings** → **Data API**: kopier **Project URL**.
2. **Project Settings** → **API Keys**: kopier **Publishable key** (begynner med `sb_publishable_`). Finnes den ikke, bruk **anon public** under «Legacy API keys».
3. Send disse to verdiene til Claude. Begge er laget for å ligge åpent i nettleseren.

> **Aldri del** «secret key», «service_role» eller databasepassordet med noen, og aldri lim dem inn i repoet.

---

## Del C: Første innlogging

1. Åpne `https://<brukernavn>.github.io/takstgruppen-aktiv/` 1–2 minutter etter at Claude har lagt inn adressen og nøkkelen.
2. Velg **Ny bruker**, skriv inn navn, jobb-e-post (@takstgruppen.as) og et passord, og trykk **Lag bruker og logg inn**.
3. Gjør deg selv til admin: **SQL Editor** i Supabase → kjør
   ```sql
   update public.deltakere set er_admin = true where epost = 'din.epost@takstgruppen.as';
   ```
4. Last appen på nytt. Under **Profil** har du nå admin-verktøyene:
   - **Gi tilgang:** legg inn e-posten til eksterne partnere, eller private adresser til testere.
   - **Opprett aksjon:** lag en «Testaksjon» som starter i dag, så får du poeng med en gang.
   - **Flaggede økter:** godkjenn eller slett økter over 6 timer eller med urimelig fart.
   - **Moderatorer:** velg hvem som skal hjelpe til med økter og lag. De kan ikke endre aksjoner, tilgang eller andre innstillinger.
5. Meld deg på aksjonen på **Hjem**, lag et lag under **Lag**, og registrer en økt.

**Glemt passord:** Admin setter nytt passord i Supabase under **Authentication** → **Users** → trykk på brukeren → **Reset password** / **Update user**.

---

## Godt å vite om gratisnivået

- **E-post:** Med e-post og passord trenger vi ikke sende e-post. Vil dere senere ha innloggingslenke på e-post eller «glemt passord», må vi koble på en egen e-posttjeneste (for eksempel Resend eller Brevo, begge har gratisnivå).
- **Pause:** Et gratisprosjekt settes på pause etter 7 dager helt uten bruk. Du starter det igjen med ett klikk i dashbordet, og ingen data forsvinner. Når appen er i bruk skjer ikke dette.
- **Kapasitet:** 500 MB database og 50 000 aktive brukere i måneden. 50 deltakere bruker en brøkdel av dette.
- **Eksterne partnere** legges inn av admin under **Profil** → **Gi tilgang** før de lager bruker.
