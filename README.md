# Takstgruppen Aktiv

Aktivitetsapp for ansatte og samarbeidspartnere i Takstgruppen: vår- og høstaksjon med lag og daglige poeng, og helårslister for tid, km, aktive dager og variasjon. Strava-import og manuell registrering gir samme poeng.

## Arkitektur

| Del | Teknologi | Kostnad |
|---|---|---|
| Nettside / mobil-UI | Statiske filer på GitHub Pages (`web/`) | Gratis (offentlig repo) |
| Innlogging | Supabase Auth, e-post og passord | Gratis |
| Database | Supabase Postgres med Row Level Security | Gratis (500 MB) |
| Strava-import | Supabase Edge Functions (`strava`, `strava-webhook`) + Strava webhook | Gratis |

Nettleseren snakker direkte med Supabase. Alle tilgangsregler ligger i databasen (RLS), så den offentlige nøkkelen i `web/config.js` gir bare tilgang til det en innlogget deltaker skal se. Hemmeligheter (Supabase secret key, Strava client secret) ligger bare i Supabase, aldri i dette repoet.

## Mapper

```
web/                     Det som publiseres på GitHub Pages
  index.html, app.js     Appen, koblet til Supabase (viser demoen til config.js er fylt ut)
  stil.css               Felles utseende
  demo.html              Demo med testdata: samme app.js og stil.css, uten database
  demo-data.js           Testdataene, og det som tar plassen til Supabase i demoen
  config.js              Supabase-adresse og offentlig nøkkel
supabase/
  migrations/            Databaseskjema, kjøres i rekkefølge
  seed.sql               Firmadomene, aktivitetstyper, merker, aksjoner 2027
  functions/             Edge Functions for Strava (publiseres av GitHub Actions)
  config.toml            Innstillinger for funksjonene
staging/config.js        Adresse og offentlig nøkkel til TEST-databasen (staging)
tester/                  Brukertester (Playwright), testbrukere og testdata
docs/OPPSETT.md          Steg-for-steg oppsett av kontoene
docs/STRAVA.md           Oppsett av Strava-koblingen og regler for import
docs/STAGING.md          Staging-siden og brukertestene: oppsett og bruk
.github/workflows/       Publisering, staging og brukertester
```

## Staging og tester

Hver PR testes før den merges:

- **Brukertester** kjører på en helt ny testdatabase inne i GitHub (ingen ekte data).
- **Staging-siden** https://klinkenberg79.github.io/takstgruppen-aktiv/staging/ viser PR-en mot en egen testdatabase, med testbrukere, og brukertestene kjøres der også.

Se [docs/STAGING.md](docs/STAGING.md).

## Datamodell i korte trekk

Bare aktivitetene lagres som rådata. Poeng, lagpoeng og lister regnes ut i databasen, så en regelendring på en aksjon (`aksjoner.regler`) slår gjennom med en gang.

- `deltakere` opprettes automatisk ved første innlogging, hvis e-posten står i `tillatte_domener` eller `tillatte_eposter`.
- `aktiviteter` er alle økter, fra Strava eller manuelt. Egne økter kan registreres og endres i 3 dager, admin og moderatorer kan alltid.
- `aksjoner`, `aksjonsdeltakere`, `lag`, `lagmedlemmer` styrer aksjonene. Maks 6 per lag, lagbytte første uka.
- `merker`, `tildelte_merker` er merker til heder og ære.
- `strava_tokens` kan bare leses av serveren. Importen går gjennom `strava_lagre_okt`, som oversetter typen og følger samme frist som manuell registrering.
- `endringslogg` logger alle endringer og slettinger av økter.

Visninger og funksjoner:

- `dagspoeng`: poeng per deltaker per aksjonsdag (basis etter tidstrapp + bonus, maks 5).
- `aksjonsresultat`: Takstgruppen Sprekeste, rangert på poeng og deretter tid.
- `lagresultat`: snittpoeng per lag, delt på minst 3.
- `toppliste(fra, til)`: helårslister for valgfri periode (år, måned, aksjon).
- `sett_moderator(id, ja/nei)`: admin velger moderatorer (`deltakere.er_moderator`). De kan rette økter og lag for alle, men ikke endre innstillinger. Sjekkes med `app.kan_moderere()`.
- `deltakerliste()`, `aktivitetsfeed()`, `listetall(aksjon)` og `skjulte_lagbidrag(aksjon)`: alt vanlige deltakere kan se om andre (navn, firma, lag, poeng, summer og enkel øktinfo fra de siste 14 dagene). Tabellene og visningene over gir bare egne rader, og alle rader for admin og moderator.
- `vurder_flagg(id, godkjent)`: admin eller moderator godkjenner eller sletter en flagget økt.
- `slett_min_konto()`: deltakeren sletter seg selv og alle data, også fra `endringslogg`. Den eneste admin blir stoppet.

Regelgrunnlaget står i dokumentet «Poeng- og regelmodell – Takstgruppen Aktiv».
