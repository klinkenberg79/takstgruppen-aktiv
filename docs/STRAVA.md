# Strava-kobling: oppsett

Med Strava-koblingen trykker deltakeren **Koble til Strava** i profilen sin én gang. Deretter kommer nye økter inn i appen av seg selv. Manuell registrering virker som før.

Regn med 20–30 minutter. Du trenger:
- Strava-kontoen din (den som skal eie API-appen)
- Supabase-dashbordet (prosjektet «Takstgruppen-aktiv»)
- GitHub-repoet `takstgruppen-aktiv`

> **Hemmeligheter:** Du kommer til å se en **Client Secret** (Strava) og lage en **Access Token** (Supabase). De limer du bare inn på stedene som står under. Aldri send dem i chat, e-post eller inn i koden.

---

## Steg 1: Lag Strava API-appen

1. Logg inn på https://www.strava.com og gå til https://www.strava.com/settings/api
2. Fyll ut skjemaet:

   | Felt | Skriv inn |
   |---|---|
   | **Application Name** | `Takstgruppen Aktiv` (ordet «Strava» er ikke lov i navnet) |
   | **Category** | `Social Motivation` (eller `Other`) |
   | **Club** | La stå tomt |
   | **Website** | `https://klinkenberg79.github.io/takstgruppen-aktiv/` |
   | **Application Description** | `Aktivitetsapp for ansatte og samarbeidspartnere i Takstgruppen. Henter økter til felles aksjoner og lister.` |
   | **Authorization Callback Domain** | `qnjqiwihwtthjemrsfnc.supabase.co` (bare domenet, uten `https://` og uten skråstrek) |

3. Kryss av for at du godtar Stravas API-vilkår og trykk **Create**.
4. Strava ber om et ikon. Last opp `web/bilder/app-ikon-512.png` fra repoet (eller logoen dere har). Trykk **Save**.
5. Nå ser du siden **My API Application**. Her står:
   - **Client ID**: et tall. Det er ikke hemmelig.
   - **Client Secret**: trykk **show** for å se den. Den er hemmelig. Ha siden åpen til steg 2.

### Hvor mange kan koble til?

En ny Strava-app kan bare brukes av **1 person** (deg). Slik øker du:
- **Opp til 10 personer:** På samme side (strava.com/settings/api) finnes et valg for å øke kapasiteten selv. Det krever ingen godkjenning. Gjør dette før testerne skal koble til.
- **Mer enn 10 (alle 50):** Strava må godkjenne appen. Det søkes om via skjemaet som er lenket fra den samme siden. Behandlingen kan ta noen uker, så søk god tid før våraksjonen. Strava ser blant annet etter at appen følger merkevarereglene deres («Connect with Strava»-knapp og «Powered by Strava»), noe vi ordner før søknaden.

Strava har også en grense på 100 lesinger per 15 minutter og 1000 per døgn for hele appen. Med webhook (steg 5) bruker hver ny økt én lesing, så 50 deltakere ligger godt under.

---

## Steg 2: Legg Strava-nøklene inn i Supabase

1. Gå til https://supabase.com/dashboard og åpne prosjektet **Takstgruppen-aktiv**.
2. I menyen til venstre: **Edge Functions** (ikonet som ligner et lyn eller `{ }`) → **Secrets**.
3. Legg inn to hemmeligheter. For hver: skriv navnet i **Key**, lim inn verdien i **Value**:

   | Key | Value |
   |---|---|
   | `STRAVA_CLIENT_ID` | Client ID fra Strava (tallet) |
   | `STRAVA_CLIENT_SECRET` | Client Secret fra Strava |

4. Trykk **Save**.

---

## Steg 3: La GitHub publisere funksjonene til Supabase

Koden som snakker med Strava ligger i repoet (`supabase/functions`). GitHub publiserer den til Supabase automatisk, men trenger en nøkkel én gang.

**Lag nøkkelen i Supabase:**
1. Trykk på profilbildet ditt nederst til venstre i Supabase → **Account preferences** → **Access Tokens** (eller gå til https://supabase.com/dashboard/account/tokens).
2. Trykk **Generate new token**. Navn: `github-takstgruppen-aktiv`. Velg gjerne en utløpsdato langt frem.
3. Kopier nøkkelen som vises. Den vises bare én gang.

**Legg den inn i GitHub:**
1. Gå til https://github.com/klinkenberg79/takstgruppen-aktiv/settings/secrets/actions
2. Trykk den grønne knappen **New repository secret**.
3. **Name:** `SUPABASE_ACCESS_TOKEN`. **Secret:** lim inn nøkkelen. Trykk **Add secret**.

---

## Steg 4: Oppdater databasen og publiser

1. Godkjenn og flett (merge) pull requesten med Strava-koblingen på GitHub.
2. I Supabase: **SQL Editor** → **New query**. Lim inn hele innholdet i `supabase/migrations/20261206000001_strava.sql` og trykk **Run**. Du skal få «Success».
3. På GitHub: fanen **Actions**. Etter et par minutter skal både «Publiser til GitHub Pages» og «Publiser Supabase-funksjoner» ha grønn hake.
   - Er «Publiser Supabase-funksjoner» rød fordi nøkkelen manglet: trykk på den → **Run workflow** → **Run workflow** når steg 3 er gjort.
4. Kontroll i Supabase: **Edge Functions** skal nå vise `strava` og `strava-webhook`.

---

## Steg 5: Test og slå på automatisk henting

1. Åpne appen → **Profil** → **Koble til Strava**.
2. Strava spør om appen får lese aktivitetene dine. La avkryssingene stå og trykk **Authorize**.
3. Du kommer tilbake til appen med meldingen «Strava er koblet til». Økter fra de siste dagene er hentet.
4. Lenger ned under **Admin: Strava**: trykk **Slå på automatisk henting**. Da sier Strava fra hver gang noen lagrer, endrer eller sletter en økt. Dette gjøres én gang for hele appen.
5. Kontroll: kortet **Admin: Strava** skal si «Automatisk henting er på». Står det «av», trykker du knappen igjen. Kommer det en feilmelding, send den til Claude.
6. Lagre en kort økt i Strava (eller endre navnet på en). Den skal dukke opp i appen innen et minutt (last siden på nytt).

---

**Reserve:** Appen henter også nye Strava-økter selv hver gang den åpnes (høyst hvert 10. minutt). Så selv om et varsel fra Strava skulle forsvinne, kommer økten inn neste gang deltakeren åpner appen. «Sist hentet» under Profil viser når det sist skjedde.

## Slik oversettes Strava-øktene

- **Type:** Strava-typen (for eksempel `GravelRide`) oversettes til appens type via kolonnen `strava_typer` i tabellen `aktivitetstyper`. Ukjente typer blir «Annet». Admin kan endre oversettelsen i Supabase → **Table Editor** → `aktivitetstyper`.
- **Tid:** Bevegelsestid (moving time), avrundet til hele minutter. Pauser teller ikke.
- **Distanse:** Fra Strava, i km.
- **Aktiv reisevei:** Settes hvis økten er merket **Commute** i Strava.
- **Sammen:** Settes hvis Strava har registrert flere utøvere på økten (gruppeøkt).
- **Notat:** Navnet på økten i Strava.
- **Kart, puls og bilder** lagres ikke.

Regler:
- **Samme frist som manuell registrering** (3 dager). Økter eldre enn fristen hentes ikke, og endringer i Strava etter fristen påvirker ikke poengene.
- **Endringer i appen vinner.** Har deltakeren endret en Strava-økt i appen (for eksempel huket av «Sammen»), blir den aldri overskrevet eller slettet av Strava.
- **Sletter du økten i Strava** innen fristen, forsvinner den også fra appen.
- **Manuell + Strava samme tid:** Har noen registrert samme økt manuelt, teller bare Strava-økten.
- **Koble fra:** Profil → **Koble fra**. Nøklene slettes og Strava får beskjed. Øktene som allerede er hentet, blir liggende. Det samme skjer hvis deltakeren fjerner appen inne på Strava.
