// Brukertester: slik en deltaker, en ekstern partner og en admin bruker appen.
import { test, expect, loggInn, gaTil, aapneTavla, toast, registrerOkt, velgType, BRUKER, PASSORD } from "./hjelp.mjs";

test.describe("Innlogging", () => {
  test("feil passord gir en forståelig feilmelding", async ({ page }) => {
    await page.goto("./");
    await page.getByLabel("E-post").fill(BRUKER.ansatt);
    await page.getByLabel("Passord").fill("feil-passord");
    await page.locator("#innskjema button[type=submit]").click();
    await expect(page.locator("#i-feil")).toHaveText("Feil e-post eller passord.");
  });

  test("e-post uten tilgang kan ikke lage bruker", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("button", { name: "Ny bruker" }).click();
    await page.getByLabel("Fullt navn").fill("Uten Tilgang");
    await page.getByLabel("E-post").fill("noen@uten-tilgang.test.takstgruppen.no");
    await page.getByLabel("Passord").fill(PASSORD);
    await page.locator("#innskjema button[type=submit]").click();
    await expect(page.locator("#i-feil")).toContainText("har ikke tilgang");
  });

  test("innlogging og utlogging @pc", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await expect(page.locator("nav.faner")).toBeVisible();
    await gaTil(page, "profil");
    await page.getByRole("button", { name: "Logg ut" }).click();
    await expect(page.getByRole("heading", { name: "Logg inn" })).toBeVisible();
  });
});

test.describe("Info", () => {
  test("infosiden forklarer hvordan man får poeng @pc", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    // Mobil: i-knappen øverst. PC: «Info» i sidemenyen.
    const pc = await page.locator('nav.faner button[data-side="info"]').isVisible();
    await page.locator(pc ? 'nav.faner button[data-side="info"]' : '.infoknapp[data-side="info"]').click();
    await expect(page.locator("#sidetittel")).toHaveText("Om appen");
    await expect(page.getByRole("heading", { name: "Slik får du poeng" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Maks 5 poeng per dag.");
    await expect(page.getByRole("heading", { name: "Fra Strava" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Personvern" })).toBeVisible();
    await expect(page.locator("#personvern")).toContainText("Dette lagres om deg");
    await expect(page.locator('#personvern a[href^="mailto:"]')).toBeVisible();
  });
});

test.describe("Deltaker", () => {
  test("melder seg på aksjonen og registrerer en økt med poeng", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await expect(page.getByRole("heading", { name: "Bli med i Testaksjon (staging)" })).toBeVisible();
    await page.getByRole("button", { name: "Meld meg på" }).click();
    await expect(toast(page)).toHaveText("Du er påmeldt!");
    await expect(page.getByRole("button", { name: "Meld meg på" })).toHaveCount(0);

    await registrerOkt(page, { type: "lop", min: 45, km: 8, reisevei: true });
    await expect(page.locator("#forhand")).toContainText("0 → 2");
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(toast(page)).toHaveText("Økt lagret · +2 poeng");

    await expect(page.locator("#sidetittel")).toHaveText("Hjem");
    await expect(page.getByRole("img", { name: "2 av 5 poeng i dag" })).toBeVisible();
    const rad = page.locator(".okt", { hasText: "Løp" });
    await expect(rad).toContainText("45 min");
    await expect(rad).toContainText("Reisevei");
  });

  test("endrer beskrivelse og varighet, og sletter en økt", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await registrerOkt(page, { type: "gatur", min: 20, beskrivelse: "Lunsjtur rundt kvartalet" });
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(toast(page)).toContainText("Økt lagret");
    await expect(page.locator(".okt", { hasText: "Gåtur" }).locator(".okt-beskrivelse")).toHaveText("Lunsjtur rundt kvartalet");

    await page.locator(".okt", { hasText: "Gåtur" }).click();
    await expect(page.locator("#sidetittel")).toHaveText("Endre økt");
    await expect(page.getByLabel("Beskrivelse (valgfri)")).toHaveValue("Lunsjtur rundt kvartalet");
    await page.locator("#f-min").fill("35");
    await page.getByLabel("Beskrivelse (valgfri)").fill("Gåtur med hunden");
    await page.getByRole("button", { name: "Lagre endringer" }).click();
    await expect(toast(page)).toHaveText("Endringen er lagret");
    await expect(page.locator(".okt", { hasText: "Gåtur" })).toContainText("35 min");
    await expect(page.locator(".okt", { hasText: "Gåtur" })).toContainText("Gåtur med hunden");

    await page.locator(".okt", { hasText: "Gåtur" }).click();
    await page.getByRole("button", { name: "Slett økt" }).click();
    await page.getByRole("button", { name: "Ja, slett" }).click();
    await expect(toast(page)).toHaveText("Økten er slettet");
    await expect(page.locator(".okt", { hasText: "Gåtur" })).toHaveCount(0);
  });

  test("ser kollegene i topplistene", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await gaTil(page, "lister");
    await page.getByRole("button", { name: "Mest tid" }).click();
    const rader = page.locator("ol.rangering > li");
    await expect(rader.first()).toContainText("Siri Kollega");
    await expect(page.locator("ol.rangering")).toContainText("Kari Kollega");
    // Listene for kvinner og menn viser kjønn og er bare for admin og moderator.
    await expect(page.getByRole("button", { name: "Menn" })).toHaveCount(0);
  });

  test("admin har listene for kvinner og menn", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await gaTil(page, "lister");
    await page.getByRole("button", { name: "Mest tid" }).click();
    await page.getByRole("button", { name: "Menn" }).click();
    await expect(page.locator("ol.rangering")).not.toContainText("Kari Kollega");
    await expect(page.locator("ol.rangering")).toContainText("Per Kollega");
  });

  test("vanlig deltaker ser ikke admin-verktøy", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await gaTil(page, "profil");
    await expect(page.getByRole("heading", { name: "Test Ansatt" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect with Strava" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Admin: tilgang" })).toHaveCount(0);
  });
});

test.describe("Aktivitetsvalg", () => {
  const ruter = page => page.locator("#typevalg label");
  const STANDARD = ["Sykkel", "Gåtur", "Styrke", "Golf", "Løp"];
  const navn = async page => (await ruter(page).allInnerTexts()).map(t => t.split("\n").pop().trim());
  const valgt = page => page.locator("#typevalg input:checked");

  test("viser fem standardvalg, og resten under «Mer» @pc", async ({ page }) => {
    await loggInn(page, BRUKER.partner);
    await gaTil(page, "registrer");
    expect(await navn(page)).toEqual(STANDARD);
    await expect(valgt(page)).toHaveValue("sykkel");

    await page.getByRole("button", { name: "Mer", exact: true }).click();
    await expect(ruter(page)).toHaveCount(15);
    await page.getByRole("button", { name: "Skjul", exact: true }).click();
    await expect(ruter(page)).toHaveCount(5);

    // Et valg under «Mer» lukker listen og vises blant de fem
    await velgType(page, "yoga");
    expect(await navn(page)).toEqual(["Sykkel", "Gåtur", "Styrke", "Golf", "Yoga/tøying"]);
    await expect(valgt(page)).toHaveValue("yoga");
  });

  test("teller egne økter, også fra Strava, og fyller på med standardvalgene", async ({ page }) => {
    await loggInn(page, BRUKER.partner);
    // Bare i minnet: to Strava-økter med ski og én manuell med dans.
    await page.evaluate(() => {
      const okt = (id, type, kilde, n) => ({ id, pid: S.uid, kilde, type, dato: leggTil(IDAG, -n), start: "10:00", t0: id * 1e7, t1: id * 1e7 + 36e5, min: 60, km: null, rv: false, sm: false, notat: "" });
      S.okter.push(okt(1, "ski", "strava", 1), okt(2, "ski", "strava", 2), okt(3, "dans", "manuell", 3));
    });
    await gaTil(page, "registrer");
    expect(await navn(page)).toEqual(["Ski", "Dans", "Sykkel", "Gåtur", "Styrke"]);
    await expect(valgt(page)).toHaveValue("ski");
  });

  test("admin får de vanligste til den det registreres for, og valget beholdes", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await gaTil(page, "registrer");
    await page.getByLabel("Registrer for").selectOption({ label: "Siri Kollega" });
    expect(await navn(page)).toEqual(["Golf", "Ski", "Sykkel", "Gåtur", "Styrke"]);
    await velgType(page, "yoga");
    await page.getByLabel("Registrer for").selectOption({ label: "Kari Kollega" });
    await expect(valgt(page)).toHaveValue("yoga");

    // En økt utenfor de fem viser sin egen type når den endres
    await page.evaluate(() => {
      S.okter.push(...["golf", "styrke", "gatur", "sykkel", "lop"].flatMap((type, i) => [1, 2].map(n => ({ id: -(i * 2 + n), pid: S.uid, kilde: "manuell", type, dato: IDAG, start: "10:00", t0: 0, t1: 0, min: 30, km: null, rv: false, sm: false, notat: "" }))));
      S.okter.push({ id: -99, pid: S.uid, kilde: "manuell", type: "dans", dato: IDAG, start: "10:00", t0: 0, t1: 0, min: 30, km: null, rv: false, sm: false, notat: "" });
      visSide("registrer", { rediger: -99 });
    });
    await expect(page.getByRole("button", { name: "Lagre endringer" })).toBeVisible();
    await expect(ruter(page)).toHaveCount(5);
    await expect(valgt(page)).toHaveValue("dans");
  });
});

test.describe("Lag", () => {
  test("ekstern partner lager eget lag, forlater det og blir med i et annet", async ({ page }) => {
    await loggInn(page, BRUKER.partner);
    await gaTil(page, "lag");
    await expect(page.getByRole("heading", { name: "Du er ikke på et lag ennå" })).toBeVisible();
    await page.getByLabel("Navn på laget", { exact: true }).fill("Partnerlaget");
    await page.getByRole("button", { name: "Lag nytt lag" }).click();
    await expect(toast(page)).toHaveText("Laget Partnerlaget er laget, og du er med");

    const mittLag = page.locator("section", { hasText: "Ditt lag" });
    await expect(mittLag.getByRole("heading", { name: "Partnerlaget" })).toBeVisible();
    await expect(mittLag).toContainText("Test Partner");
    await expect(mittLag).toContainText("Ekstern");

    await page.getByRole("button", { name: "Forlat laget" }).click();
    await expect(toast(page)).toHaveText("Du har forlatt laget");

    await page.locator("ol.rangering > li", { hasText: "Testlaget" }).getByRole("button", { name: "Bli med" }).click();
    await expect(toast(page)).toHaveText("Du er med på laget!");
    await expect(page.locator("section", { hasText: "Ditt lag" }).getByRole("heading", { name: "Testlaget" })).toBeVisible();
  });
});

test.describe("Admin", () => {
  test("gir og fjerner tilgang for en ny partner", async ({ page }) => {
    const epost = "ola@ny-partner.test.takstgruppen.as";
    await loggInn(page, BRUKER.admin);
    await gaTil(page, "profil");
    await expect(page.getByRole("heading", { name: "Admin: tilgang" })).toBeVisible();
    await page.locator("#a-epost").fill(epost);
    await page.locator("#a-navn").fill("Ola Partner");
    await page.locator("#a-firma").fill("Ny Partner AS");
    await page.getByRole("button", { name: "Gi tilgang" }).click();
    await expect(toast(page)).toHaveText(`${epost} har fått tilgang`);

    const rad = page.locator(".adminliste li", { hasText: epost });
    await expect(rad).toContainText("Ny Partner AS");
    await rad.getByRole("button", { name: "Fjern" }).click();
    await expect(toast(page)).toHaveText("Tilgangen er fjernet");
    await expect(page.locator(".adminliste li", { hasText: epost })).toHaveCount(0);
  });

  test("flytter en deltaker mellom lag, ut av laget og inn igjen", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await gaTil(page, "profil");
    const kort = page.locator("section", { has: page.getByRole("heading", { name: "Admin: lag" }) });
    await expect(kort).toBeVisible();
    const flytt = async (navn, lag) => {
      const velg = async (felt, tekst) => {
        const verdi = await kort.getByLabel(felt).locator("option", { hasText: tekst }).first().getAttribute("value");
        await kort.getByLabel(felt).selectOption(verdi);
      };
      await velg("Deltaker", navn);
      await velg("Til lag", lag);
      await kort.getByRole("button", { name: "Flytt" }).click();
    };
    const lagrad = navn => page.locator("section", { has: page.getByRole("heading", { name: "Admin: lag" }) })
      .locator(".adminliste li", { hasText: new RegExp(`^${navn}`) });

    // Mellom lag
    await flytt("Per Kollega", "Flyttelaget");
    await expect(toast(page)).toHaveText("Per Kollega er flyttet til Flyttelaget");
    await expect(lagrad("Flyttelaget")).toContainText("Per Kollega");
    await expect(lagrad("Testlaget")).not.toContainText("Per Kollega");

    // Ut av laget
    await flytt("Per Kollega", "Uten lag");
    await expect(toast(page)).toHaveText("Per Kollega er tatt ut av Flyttelaget");
    await expect(lagrad("Uten lag")).toContainText("Per Kollega");

    // Inn igjen
    await flytt("Per Kollega", "Testlaget");
    await expect(toast(page)).toHaveText("Per Kollega er flyttet til Testlaget");
    await expect(lagrad("Testlaget")).toContainText("Per Kollega");
  });
});

test.describe("Admin: etterregistrering", () => {
  // Datoen n dager tilbake, slik appen regner den.
  const dagerSiden = (page, n) => page.evaluate(x => leggTil(IDAG, -x), n);

  test("legger inn, retter og sletter en gammel økt for en deltaker @pc", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await registrerOkt(page, { type: "gatur", min: 40, beskrivelse: "Etterregistrert tur" });
    await page.getByLabel("Registrer for").selectOption({ label: "Per Kollega" });
    await expect(page.getByRole("heading", { name: "Siste økter for Per Kollega" })).toBeVisible();

    // Dato fram i tid stoppes
    await page.locator(".datovalg label", { hasText: "Annen dato" }).click();
    await page.getByLabel("Velg dato").fill(await dagerSiden(page, -1));
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(page.locator("#feil")).toHaveText("Datoen kan ikke være fram i tid.");

    // 10 dager tilbake er langt forbi fristen på 3 dager
    const dato = await dagerSiden(page, 10);
    await page.getByLabel("Velg dato").fill(dato);
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(toast(page)).toHaveText("Økt lagret for Per Kollega");
    await expect(page.getByLabel("Registrer for").locator("option:checked")).toHaveText("Per Kollega");
    const rad = page.locator("#deltakerokter .okt", { hasText: "Etterregistrert tur" });
    await expect(rad).toContainText("40 min");
    const lagret = await page.evaluate(async () => {
      const { data } = await sb.from("aktiviteter").select("dato, deltaker_id, registrert_av").eq("notat", "Etterregistrert tur").single();
      return { dato: data.dato, eier: person(data.deltaker_id).navn, avAdmin: data.registrert_av === S.uid };
    });
    expect(lagret).toEqual({ dato, eier: "Per Kollega", avAdmin: true });

    // Rett varigheten, og slett så økten
    await rad.click();
    await expect(page.locator("#sidetittel")).toHaveText("Endre økt");
    await expect(page.locator("#oktskjema")).toContainText("Økten tilhører Per Kollega");
    await page.locator("#f-min").fill("55");
    await page.getByRole("button", { name: "Lagre endringer" }).click();
    await expect(rad).toContainText("55 min");
    await rad.click();
    await page.getByRole("button", { name: "Slett økt" }).click();
    await page.getByRole("button", { name: "Ja, slett" }).click();
    await expect(toast(page)).toHaveText("Økten er slettet");
    await expect(rad).toHaveCount(0);
  });

  test("poengene går til deltakeren, ikke til admin", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    const poeng = () => page.evaluate(() => Object.fromEntries(aksjonsresultat().map(r => [r.p.navn, r.poeng])));
    const foer = await poeng();
    await registrerOkt(page, { type: "gatur", min: 90 });
    await page.getByLabel("Registrer for").selectOption({ label: "Siri Kollega" });
    await expect(page.locator("#forhand")).toContainText("0 → 3");
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(toast(page)).toHaveText("Økt lagret for Siri Kollega · +3 poeng");
    const etter = await poeng();
    expect(etter["Siri Kollega"]).toBe(foer["Siri Kollega"] + 3);
    expect(etter["Test Admin"]).toBe(foer["Test Admin"]);
  });

  test("admin legger inn en gammel økt for seg selv", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await registrerOkt(page, { type: "yoga", min: 30, beskrivelse: "Admins gamle økt" });
    await page.locator(".datovalg label", { hasText: "Annen dato" }).click();
    await page.getByLabel("Velg dato").fill(await dagerSiden(page, 8));
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(page.locator("#sidetittel")).toHaveText("Hjem");
    await expect(page.locator(".okt", { hasText: "Admins gamle økt" })).toBeVisible();
  });
});

test.describe("Admin: aksjoner", () => {
  test("oppretter, endrer og sletter en aksjon med bekreftelse", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await gaTil(page, "profil");
    const kort = page.locator("section", { has: page.getByRole("heading", { name: "Admin: aksjoner" }) });
    await expect(kort).toBeVisible();

    // Opprett
    await kort.locator("#k-navn").fill("Prøveaksjon");
    await kort.locator("#k-start").fill("2099-04-15");
    await kort.locator("#k-slutt").fill("2099-05-26");
    await kort.getByRole("button", { name: "Opprett aksjon" }).click();
    await expect(toast(page)).toHaveText("Prøveaksjon er opprettet");
    const rad = navn => kort.locator(".adminliste li", { hasText: navn });
    await expect(rad("Prøveaksjon")).toBeVisible();

    // Endre navn og datoer
    await rad("Prøveaksjon").getByRole("button", { name: "Endre" }).click();
    await expect(kort.locator("#k-navn")).toHaveValue("Prøveaksjon");
    await kort.locator("#k-navn").fill("Prøveaksjon høst");
    await kort.locator("#k-start").fill("2099-09-15");
    await kort.locator("#k-slutt").fill("2099-10-26");
    await kort.getByRole("button", { name: "Lagre endringer" }).click();
    await expect(toast(page)).toHaveText("Prøveaksjon høst er lagret");
    await expect(rad("Prøveaksjon høst")).toContainText("2099");
    await expect(kort.getByRole("button", { name: "Opprett aksjon" })).toBeVisible();

    // Et lag i aksjonen, så vi ser at det slettes med
    const lagFeil = await page.evaluate(async () => {
      const a = S.aksjoner.find(x => x.navn === "Prøveaksjon høst");
      const { error } = await sb.from("lag").insert({ aksjon_id: a.id, navn: "Prøvelaget", opprettet_av: S.uid });
      return error?.message || null;
    });
    expect(lagFeil).toBeNull();

    // Slett: først Avbryt, så Ja
    await rad("Prøveaksjon høst").getByRole("button", { name: "Slett" }).click();
    await expect(kort.locator(".bekreft")).toContainText("1 lag og 0 påmeldinger");
    await kort.getByRole("button", { name: "Avbryt" }).click();
    await expect(kort.locator(".bekreft")).toHaveCount(0);
    await expect(rad("Prøveaksjon høst")).toBeVisible();

    await rad("Prøveaksjon høst").getByRole("button", { name: "Slett" }).click();
    await kort.getByRole("button", { name: "Ja, slett aksjonen" }).click();
    await expect(toast(page)).toHaveText("Prøveaksjon høst er slettet");
    await expect(rad("Prøveaksjon")).toHaveCount(0);
    const lagIgjen = await page.evaluate(async () =>
      (await sb.from("lag").select("id").eq("navn", "Prøvelaget")).data.length);
    expect(lagIgjen).toBe(0);
    // Aksjonen som pågår er urørt
    await expect(rad("Testaksjon (staging)")).toBeVisible();
  });
});

test.describe("Intern og ekstern", () => {
  const fane = page => page.locator('nav.faner button[data-side="internt"]');

  test("intern ser egen oversikt med bare de interne @pc", async ({ page }) => {
    await loggInn(page, BRUKER.intern);
    await gaTil(page, "internt");
    await expect(page.locator("#sidetittel")).toHaveText("Internt");
    await page.getByRole("button", { name: "Mest tid" }).click();
    const liste = page.locator("ol.rangering").first();
    await expect(liste.locator("li")).toHaveCount(2);
    await expect(liste.locator("li").first()).toContainText("Kari Kollega");
    await expect(liste).toContainText("Per Kollega");
    await expect(page.locator("main")).not.toContainText("Siri Kollega");
    await expect(page.locator(".interne-lag li", { hasText: "Testlaget" })).toContainText("2 interne");
  });

  test("ekstern og de uten valg ser ikke fanen", async ({ page }) => {
    for (const epost of [BRUKER.partner, BRUKER.ansatt]) {
      await loggInn(page, epost);
      await expect(fane(page)).toBeHidden();
      // Heller ikke hvis siden er husket fra før.
      await page.evaluate(() => localStorage.setItem("ta-side", "internt"));
      await page.reload();
      await expect(page.locator("#sidetittel")).toHaveText("Hjem");
      await gaTil(page, "profil");
      await expect(page.getByRole("heading", { name: "Admin: intern og ekstern" })).toHaveCount(0);
      await page.evaluate(() => localStorage.removeItem("ta-side"));
      await page.getByRole("button", { name: "Logg ut" }).click();
      await expect(page.getByRole("heading", { name: "Logg inn" })).toBeVisible();
    }
  });

  test("admin merker brukere, og valget er lagret @pc", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await expect(fane(page)).toBeHidden();
    await gaTil(page, "profil");
    const valg = (navn, verdi) => page.getByRole("group", { name: navn }).getByRole("button", { name: verdi });

    await valg("Siri Kollega", "Intern").click();
    await expect(valg("Siri Kollega", "Intern")).toHaveAttribute("aria-pressed", "true");
    await expect(valg("Siri Kollega", "Ekstern")).toHaveAttribute("aria-pressed", "false");

    // Admin får fanen med en gang når admin merker seg selv.
    await valg("Test Admin", "Intern").click();
    await expect(fane(page)).toBeVisible();

    await page.reload();
    await gaTil(page, "profil");
    await expect(valg("Siri Kollega", "Intern")).toHaveAttribute("aria-pressed", "true");
    await gaTil(page, "internt");
    await page.getByRole("button", { name: "Mest tid" }).click();
    await expect(page.locator("ol.rangering").first()).toContainText("Siri Kollega");

    // Til ekstern igjen, så de andre testene får samme utgangspunkt på mobil og PC.
    await gaTil(page, "profil");
    await valg("Siri Kollega", "Ekstern").click();
    await expect(toast(page)).toHaveText("Siri Kollega er ekstern");
    await valg("Test Admin", "Ekstern").click();
    await expect(fane(page)).toBeHidden();
  });
});

test.describe("Moderator", () => {
  const kort = (page, tittel) => page.locator("section.kort", { has: page.getByRole("heading", { name: tittel, exact: true }) });

  test("admin velger og fjerner en moderator @pc", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await gaTil(page, "profil");
    const boks = kort(page, "Admin: moderatorer");
    await expect(boks.locator("li", { hasText: "Test Moderator" })).toBeVisible();
    await page.getByLabel("Ny moderator").selectOption({ label: "Siri Kollega (siri.kollega@test.takstgruppen.as)" });
    await page.getByRole("button", { name: "Gjør til moderator" }).click();
    await expect(toast(page)).toHaveText("Siri Kollega er nå moderator");
    await expect(boks.locator("li", { hasText: "Siri Kollega" })).toBeVisible();
    await page.getByRole("button", { name: "Fjern Siri Kollega som moderator" }).click();
    await expect(toast(page)).toHaveText("Siri Kollega er ikke lenger moderator");
    await expect(boks.locator("li", { hasText: "Siri Kollega" })).toHaveCount(0);
  });

  test("moderator legger inn en gammel økt for en deltaker og sletter den", async ({ page }) => {
    await loggInn(page, BRUKER.moderator);
    await registrerOkt(page, { type: "gatur", min: 40, beskrivelse: "Moderators økt" });
    await page.getByLabel("Registrer for").selectOption({ label: "Per Kollega" });
    await page.locator(".datovalg label", { hasText: "Annen dato" }).click();
    await page.getByLabel("Velg dato").fill(await page.evaluate(() => leggTil(IDAG, -10)));
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(toast(page)).toHaveText("Økt lagret for Per Kollega");
    const rad = page.locator("#deltakerokter .okt", { hasText: "Moderators økt" });
    await rad.click();
    await page.getByRole("button", { name: "Slett økt" }).click();
    await page.getByRole("button", { name: "Ja, slett" }).click();
    await expect(toast(page)).toHaveText("Økten er slettet");
    await expect(rad).toHaveCount(0);
  });

  test("moderator flytter folk mellom lag, men ser ikke admin-innstillingene @pc", async ({ page }) => {
    await loggInn(page, BRUKER.moderator);
    await gaTil(page, "profil");
    await expect(page.locator(".profilhode")).toContainText("Moderator");
    await expect(page.getByRole("heading", { name: /^Admin/ })).toHaveCount(0);
    for (const lag of ["Flyttelaget", "Testlaget"]) {
      await page.locator("#l-person").selectOption({ label: await page.locator("#l-person option", { hasText: "Per Kollega" }).textContent() });
      await page.locator("#l-lag").selectOption({ label: await page.locator("#l-lag option", { hasText: lag }).textContent() });
      await kort(page, "Moderator: lag").getByRole("button", { name: "Flytt" }).click();
      await expect(toast(page)).toHaveText(`Per Kollega er flyttet til ${lag}`);
    }
  });

  test("moderator godkjenner en flagget økt", async ({ page }) => {
    await loggInn(page, BRUKER.moderator);
    await page.evaluate(async () => {
      const per = S.personer.find(p => p.navn === "Per Kollega").id;
      await sb.from("aktiviteter").insert({ deltaker_id: per, kilde: "manuell", type_kode: "gatur", start: new Date(Date.now() - 20 * 864e5).toISOString(), varighet_min: 400 });
      await oppdater("profil");
    });
    const rad = kort(page, "Moderator: flaggede økter").locator("li", { hasText: "Per Kollega" });
    await rad.getByRole("button", { name: "Godkjenn" }).click();
    await expect(toast(page)).toHaveText("Økten er godkjent");
    await expect(rad).toHaveCount(0);
  });

  // Prøver direkte mot databasen, forbi appen.
  test("databasen stopper moderator fra å endre innstillinger og roller", async ({ page }) => {
    await loggInn(page, BRUKER.moderator);
    const svar = await page.evaluate(async () => {
      const per = S.personer.find(p => p.navn === "Per Kollega").id;
      const okt = (ekstra, dager = 0) => sb.from("aktiviteter").insert({ deltaker_id: per, kilde: "manuell", type_kode: "gatur",
        start: new Date(Date.now() - dager * 864e5).toISOString(), varighet_min: 30, ...ekstra });
      const stoppet = async q => { const { data, error } = await q; return !!error || !data?.length; };
      return {
        gjorSegTilAdmin: await stoppet(sb.from("deltakere").update({ er_admin: true }).eq("id", S.uid).select("id")),
        velgModerator: !!(await sb.rpc("sett_moderator", { p_deltaker_id: per, p_moderator: true })).error,
        velgIntern: !!(await sb.rpc("sett_tilknytning", { p_deltaker_id: S.uid, p_tilknytning: "intern" })).error,
        andresProfil: await stoppet(sb.from("deltakere").update({ navn: "Feil" }).eq("id", per).select("id")),
        slettDeltaker: await stoppet(sb.from("deltakere").delete().eq("id", per).select("id")),
        nyAksjon: await stoppet(sb.from("aksjoner").insert({ navn: "Prøveaksjon moderator", startdato: IDAG, sluttdato: IDAG }).select("id")),
        endreAksjon: await stoppet(sb.from("aksjoner").update({ navn: "Feil" }).eq("id", S.aksjon.id).select("id")),
        giTilgang: await stoppet(sb.from("tillatte_eposter").insert({ epost: "x@ny-partner.test.takstgruppen.as" }).select("epost")),
        lesLogg: await stoppet(sb.from("endringslogg").select("id").limit(1)),
        slettAndresLag: await stoppet(sb.from("lag").delete().eq("navn", "Testlaget").select("id")),
        framITid: !!(await okt({}, -2)).error,
        falskStravaOkt: !!(await okt({ kilde: "strava", strava_aktivitet_id: 1 })).error,
        iAndresNavn: !!(await okt({ registrert_av: per })).error,
      };
    });
    expect(Object.entries(svar).filter(([, stoppet]) => !stoppet).map(([hva]) => hva)).toEqual([]);
  });
});

test.describe("Feed", () => {
  test("heier på en kollega, kommenterer og sletter kommentaren @pc", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    const feed = page.locator("section.feed");
    await expect(feed.getByRole("heading", { name: "Aktivitet i gjengen" })).toBeVisible();
    const post = feed.locator(".feed-post", { hasText: "Sykla til jobben i regnværet" });
    await expect(post).toContainText("Kari Kollega");
    await expect(post).toContainText("Sterkt, Kari!");
    await expect(post.locator(".heiere")).toHaveText("Per heier");
    // Andres kommentarer kan ikke slettes av vanlige deltakere.
    await expect(post.getByRole("button", { name: "Slett kommentaren" })).toHaveCount(0);

    await post.getByRole("button", { name: "Gi heiarop" }).click();
    await expect(post.getByRole("button", { name: "Fjern heiarop" })).toHaveAttribute("aria-pressed", "true");
    await expect(post.locator(".heiere")).toHaveText("Du og Per heier");

    await post.getByRole("button", { name: "Kommenter" }).click();
    await post.getByLabel("Skriv en kommentar").fill("Godt jobba!");
    await post.getByRole("button", { name: "Send" }).click();
    await expect(post.locator(".feed-kommentarer")).toContainText("Du Godt jobba!");

    // Heiarop og kommentar er lagret: last siden på nytt.
    await page.reload();
    const igjen = page.locator(".feed-post", { hasText: "Sykla til jobben i regnværet" });
    await expect(igjen.locator(".heiere")).toHaveText("Du og Per heier");
    await expect(igjen.locator(".feed-kommentarer")).toContainText("Godt jobba!");

    await igjen.getByRole("button", { name: "Slett kommentaren" }).click();
    await expect(igjen.locator(".feed-kommentarer")).not.toContainText("Godt jobba!");
    await igjen.getByRole("button", { name: "Fjern heiarop" }).click();
    await expect(igjen.locator(".heiere")).toHaveText("Per heier");
  });

  test("admin kan slette andres kommentarer", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    const post = page.locator(".feed-post", { hasText: "Sykla til jobben i regnværet" });
    await expect(post.locator(".feed-kommentarer li", { hasText: "Sterkt, Kari!" }).getByRole("button", { name: "Slett kommentaren" })).toBeVisible();
  });
});

test.describe("Oppslagstavle", () => {
  test("deltaker sender inn et ønske, og admin tar det videre @pc", async ({ page }) => {
    const rad = page.locator(".oppslag li", { hasText: "Prøveoppslag ønske" });
    await loggInn(page, BRUKER.ansatt);
    await aapneTavla(page);
    await expect(page.locator("#sidetittel")).toHaveText("Oppslagstavle");
    await expect(page.locator("[data-endre-oppslag], [data-slett-oppslag]")).toHaveCount(0);
    await page.getByRole("button", { name: "Send inn et ønske" }).click();
    await expect(page.getByLabel("Status")).toHaveCount(0);
    await page.getByLabel("Hva ønsker du deg?").fill("Prøveoppslag ønske");
    await page.getByRole("button", { name: "Send inn", exact: true }).click();
    await expect(toast(page)).toHaveText("Takk! Ønsket er sendt inn");
    await expect(page.locator('[data-status="onske"] li', { hasText: "Prøveoppslag ønske" })).toContainText("Ønsket av deg");
    await expect(rad.getByRole("button", { name: "Slett" })).toBeVisible();

    await page.evaluate(() => { sb.auth.signOut(); });
    await expect(page.getByRole("heading", { name: "Logg inn" })).toBeVisible();
    await page.evaluate(() => localStorage.removeItem("ta-side"));
    await loggInn(page, BRUKER.admin);
    await aapneTavla(page);
    await expect(rad).toContainText("Ønsket av Test Ansatt");
    await rad.getByRole("button", { name: "Endre" }).click();
    await page.getByLabel("Status").selectOption("planlagt");
    await page.getByRole("button", { name: "Lagre endringer" }).click();
    await expect(toast(page)).toHaveText("Oppslaget er lagret");
    await expect(page.locator('[data-status="planlagt"] li', { hasText: "Prøveoppslag ønske" })).toContainText("Ønsket av Test Ansatt");
    await rad.getByRole("button", { name: "Slett" }).click();
    await page.getByRole("button", { name: "Ja, slett" }).click();
    await expect(rad).toHaveCount(0);
  });

  test("deltaker sletter sitt eget ønske", async ({ page }) => {
    await loggInn(page, BRUKER.partner);
    await aapneTavla(page);
    await page.getByRole("button", { name: "Send inn et ønske" }).click();
    await page.getByLabel("Hva ønsker du deg?").fill("Prøveoppslag angret");
    await page.getByRole("button", { name: "Send inn", exact: true }).click();
    const rad = page.locator(".oppslag li", { hasText: "Prøveoppslag angret" });
    await rad.getByRole("button", { name: "Slett" }).click();
    await page.getByRole("button", { name: "Ja, slett" }).click();
    await expect(toast(page)).toHaveText("Slettet");
    await expect(rad).toHaveCount(0);
  });

  test("admin legger ut, endrer og sletter et oppslag @pc", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    await aapneTavla(page);
    const rad = page.locator(".oppslag li", { hasText: "Prøveoppslag" });
    await expect(rad).toHaveCount(0);

    await page.getByRole("button", { name: "Nytt oppslag" }).click();
    await page.getByRole("button", { name: "Legg ut" }).click();
    await expect(toast(page)).toHaveText("Skriv en tittel.");
    await page.getByLabel("Tittel").fill("Prøveoppslag <b>1</b>");
    await page.getByLabel("Beskrivelse (valgfri)").fill("Første linje\nAndre linje");
    await page.getByLabel("Status").selectOption("planlagt");
    await page.getByRole("button", { name: "Legg ut" }).click();
    await expect(toast(page)).toHaveText("Oppslaget er lagt ut");
    await expect(page.locator('[data-status="planlagt"] li', { hasText: "Prøveoppslag <b>1</b>" })).toContainText("Andre linje");

    await rad.getByRole("button", { name: "Endre" }).click();
    await expect(page.getByLabel("Tittel")).toHaveValue("Prøveoppslag <b>1</b>");
    await page.getByLabel("Status").selectOption("ferdig");
    await page.getByRole("button", { name: "Lagre endringer" }).click();
    await expect(toast(page)).toHaveText("Oppslaget er lagret");
    await expect(page.locator('[data-status="ferdig"] li', { hasText: "Prøveoppslag" })).toHaveCount(1);
    await expect(rad).toHaveCount(1);

    await rad.getByRole("button", { name: "Slett" }).click();
    await page.getByRole("button", { name: "Ja, slett" }).click();
    await expect(toast(page)).toHaveText("Slettet");
    await expect(rad).toHaveCount(0);
  });

  test("tavla er skjult hvis databasen ikke er oppdatert ennå", async ({ page }) => {
    await page.route("**/rest/v1/rpc/oppslagsliste*", r => r.fulfill({ status: 404, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" }, body: '{"code":"PGRST202","message":"Could not find the function"}' }));
    await loggInn(page, BRUKER.admin);
    await expect(page.locator(".infoknapp")).toHaveCount(1);
    await expect(page.locator('nav.faner button[data-side="tavle"]')).toHaveCount(0);
  });
});

test.describe("Tilganger", () => {
  for (const rolle of ["ansatt", "moderator"]) {
    test(`${rolle} kan bare skrive egne ønsker på oppslagstavla`, async ({ page }) => {
      await loggInn(page, BRUKER[rolle]);
      const svar = await page.evaluate(async () => {
        const id = S.oppslag.find(o => o.innsender !== S.uid).id, tittel = "Prøveoppslag tilgang";
        const antall = async q => (await q.select("id")).data?.length ?? 0;
        const t = () => sb.from("oppslag");
        const { data: eget } = await t().insert({ tittel, status: "onske" }).select("id, innsender").single();
        return {
          iEgetNavn: eget.innsender === S.uid,
          valgtInnsender: !(await t().insert({ tittel, status: "onske", innsender: S.uid })).error,
          annenStatus: !(await t().insert({ tittel, status: "jobber" })).error,
          endretAnnet: await antall(t().update({ tittel }).eq("id", id)),
          slettetAnnet: await antall(t().delete().eq("id", id)),
          flyttetEget: await antall(t().update({ status: "jobber" }).eq("id", eget.id)),
          slettetEget: await antall(t().delete().eq("id", eget.id)),
        };
      });
      expect(svar).toEqual({ iEgetNavn: true, valgtInnsender: false, annenStatus: false, endretAnnet: 0, slettetAnnet: 0, flyttetEget: 0, slettetEget: 1 });
    });
  }

  test("vanlig deltaker kan ikke gjøre seg selv til moderator", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    const svar = await page.evaluate(async () => {
      const rpc = await sb.rpc("sett_moderator", { p_deltaker_id: S.uid, p_moderator: true });
      const direkte = await sb.from("deltakere").update({ er_moderator: true }).eq("id", S.uid).select("id");
      const { data } = await sb.from("deltakere").select("er_moderator").eq("id", S.uid).single();
      return { rpcFeil: !!rpc.error, direkteFeil: !!direkte.error, moderator: data.er_moderator };
    });
    expect(svar).toEqual({ rpcFeil: true, direkteFeil: true, moderator: false });
  });

  test("vanlig deltaker kan ikke gjøre seg selv intern", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    const svar = await page.evaluate(async () => {
      const rpc = await sb.rpc("sett_tilknytning", { p_deltaker_id: S.uid, p_tilknytning: "intern" });
      const direkte = await sb.from("deltakere").update({ tilknytning: "intern" }).eq("id", S.uid).select("id");
      const { data } = await sb.from("deltakere").select("tilknytning").eq("id", S.uid).single();
      return { rpcFeil: !!rpc.error, direkteFeil: !!direkte.error, tilknytning: data.tilknytning };
    });
    expect(svar).toEqual({ rpcFeil: true, direkteFeil: true, tilknytning: null });
  });

  test("vanlig deltaker kan ikke endre eller slette aksjoner", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await gaTil(page, "profil");
    await expect(page.getByRole("heading", { name: "Admin: aksjoner" })).toHaveCount(0);
    const svar = await page.evaluate(async () => {
      const id = S.aksjon.id;
      const endre = await sb.from("aksjoner").update({ navn: "Hacket" }).eq("id", id).select();
      const slett = await sb.from("aksjoner").delete().eq("id", id).select();
      const { data } = await sb.from("aksjoner").select("navn").eq("id", id).single();
      return { endret: endre.data?.length ?? 0, slettet: slett.data?.length ?? 0, navn: data?.navn };
    });
    expect(svar.endret).toBe(0);
    expect(svar.slettet).toBe(0);
    expect(svar.navn).toBe("Testaksjon (staging)");
  });

  test("fristen gjelder fortsatt for vanlige deltakere, som ikke kan registrere for andre", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await gaTil(page, "registrer");
    await expect(page.getByLabel("Registrer for")).toHaveCount(0);
    await expect(page.getByText("Annen dato")).toHaveCount(0);
    // Prøver direkte mot databasen, forbi appen.
    const svar = await page.evaluate(async () => {
      const per = S.personer.find(p => p.navn === "Per Kollega").id;
      const okt = (deltaker_id, dager) => sb.from("aktiviteter").insert({ deltaker_id, kilde: "manuell", type_kode: "gatur",
        start: new Date(Date.now() - dager * 864e5).toISOString(), varighet_min: 30 });
      return { gammelEgen: !!(await okt(S.uid, 4)).error, forAndre: !!(await okt(per, 0)).error };
    });
    expect(svar).toEqual({ gammelEgen: true, forAndre: true });
  });

  test("vanlig deltaker kan ikke flytte andre mellom lag", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    await gaTil(page, "profil");
    await expect(page.getByRole("heading", { name: "Admin: lag" })).toHaveCount(0);
    // Prøver direkte mot databasen, forbi appen.
    const svar = await page.evaluate(async () => {
      const per = S.personer.find(p => p.navn === "Per Kollega").id;
      const lag = S.lag.find(l => l.navn === "Flyttelaget").id;
      const foer = S.lagAv.get(per);
      const flytt = await sb.from("lagmedlemmer").update({ lag_id: lag }).eq("aksjon_id", S.aksjon.id).eq("deltaker_id", per).select();
      const fjern = await sb.from("lagmedlemmer").delete().eq("aksjon_id", S.aksjon.id).eq("deltaker_id", per).select();
      const leggTil = await sb.from("lagmedlemmer").insert({ aksjon_id: S.aksjon.id, deltaker_id: S.personer.find(p => p.navn === "Test Admin").id, lag_id: lag });
      const { data } = await sb.from("lagmedlemmer").select("lag_id").eq("aksjon_id", S.aksjon.id).eq("deltaker_id", per).single();
      return { foer, etter: data?.lag_id, flyttet: flytt.data?.length ?? 0, fjernet: fjern.data?.length ?? 0, leggTilFeil: !!leggTil.error };
    });
    expect(svar.flyttet).toBe(0);
    expect(svar.fjernet).toBe(0);
    expect(svar.leggTilFeil).toBe(true);
    expect(svar.etter).toBe(svar.foer);
  });

  test("vanlig deltaker kan ikke slette andres kommentarer eller heie i andres navn", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    const svar = await page.evaluate(async () => {
      const per = S.personer.find(p => p.navn === "Per Kollega").id;
      const siri = S.personer.find(p => p.navn === "Siri Kollega").id;
      const okt = feedOkter().find(o => o.notat === "Sykla til jobben i regnværet").id;
      const komm = S.komm.get(okt).find(k => k.pid === siri).id;
      const slettKomm = await sb.from("kommentarer").delete().eq("id", komm).select();
      const slettHeia = await sb.from("heiarop").delete().eq("aktivitet_id", okt).eq("deltaker_id", per).select();
      const falskHeia = await sb.from("heiarop").insert({ aktivitet_id: okt, deltaker_id: siri });
      const falskKomm = await sb.from("kommentarer").insert({ aktivitet_id: okt, deltaker_id: per, tekst: "Ikke meg" });
      const endre = await sb.from("kommentarer").update({ tekst: "Endret" }).eq("id", komm).select();
      const { data } = await sb.from("kommentarer").select("tekst").eq("id", komm).single();
      return { slettetKomm: slettKomm.data?.length ?? 0, slettetHeia: slettHeia.data?.length ?? 0,
        falskHeiaFeil: !!falskHeia.error, falskKommFeil: !!falskKomm.error, endreFeil: !!endre.error || !endre.data?.length, tekst: data?.tekst };
    });
    expect(svar.slettetKomm).toBe(0);
    expect(svar.slettetHeia).toBe(0);
    expect(svar.falskHeiaFeil).toBe(true);
    expect(svar.falskKommFeil).toBe(true);
    expect(svar.endreFeil).toBe(true);
    expect(svar.tekst).toBe("Sterkt, Kari!");
  });
});

test.describe("Innsyn", () => {
  const skjul = (page, ja) => page.evaluate(async x =>
    (await sb.from("deltakere").update({ skjult_i_lister: x }).eq("id", S.uid)).error, ja);
  const loggUt = async page => {
    await gaTil(page, "profil");
    await page.getByRole("button", { name: "Logg ut" }).click();
    await expect(page.getByRole("heading", { name: "Logg inn" })).toBeVisible();
    await page.evaluate(() => localStorage.removeItem("ta-side"));
  };
  // Det brukeren får ut av databasen om en annen deltaker, forbi appen.
  const hentUt = (page, pid) => page.evaluate(async id => {
    const antall = async (tabell, kolonne = "deltaker_id") => (await sb.from(tabell).select("*").eq(kolonne, id)).data.length;
    return {
      profil: await antall("deltakere", "id"),
      iListen: (await sb.rpc("deltakerliste")).data.find(p => p.id === id) ?? null,
      okter: await antall("aktiviteter"), gyldige: await antall("aktiviteter_gyldige"), dagspoeng: await antall("dagspoeng"),
      pameldt: await antall("aksjonsdeltakere"), lag: await antall("lagmedlemmer"),
      topp: (await sb.rpc("toppliste", { fra: AARSTART, til: IDAG })).data.filter(r => r.deltaker_id === id).length,
      feed: (await sb.rpc("aktivitetsfeed")).data.filter(o => o.deltaker_id === id).length,
      tall: (await sb.rpc("listetall", { p_aksjon_id: S.aksjon.id })).data.filter(t => t.deltaker_id === id).length,
      bidrag: (await sb.rpc("skjulte_lagbidrag", { p_aksjon_id: S.aksjon.id })).data,
      laget: (({ antall, sum, snitt }) => ({ antall, sum, snitt }))(lagresultat().find(l => l.navn === "Testlaget")),
    };
  }, pid);
  const idTil = (page, navn) => page.evaluate(n => S.personer.find(p => p.navn === n).id, navn);

  test("andre deltakere får bare navn, firma, lag, summer og enkel øktinfo", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    const kari = await idTil(page, "Kari Kollega");
    expect(await hentUt(page, kari)).toMatchObject({ profil: 0, okter: 0, gyldige: 0, dagspoeng: 0, pameldt: 0, topp: 0, lag: 1, feed: 3, tall: 3,
      iListen: { navn: "Kari Kollega", firma: "Takstgruppen (test)", tilknytning: null } });
    const felter = await page.evaluate(async () => Object.fromEntries(await Promise.all(
      ["deltakerliste", "aktivitetsfeed"].map(async f => [f, Object.keys((await sb.rpc(f)).data[0]).sort()]))));
    expect(felter).toEqual({
      deltakerliste: ["firma", "id", "navn", "skjult_i_lister", "tilknytning"],
      aktivitetsfeed: ["dato", "deltaker_id", "distanse_km", "id", "notat", "type_kode", "varighet_min"],
    });
    const post = page.locator(".feed-post", { hasText: "Sykla til jobben i regnværet" });
    await expect(post).toContainText("45 min");
    await expect(post).toContainText("14 km");
    await expect(post).not.toContainText("Reisevei");
    await expect(post).not.toContainText("kl.");
  });

  test("moderator og admin ser alt om deltakerne", async ({ page }) => {
    for (const epost of [BRUKER.moderator, BRUKER.admin]) {
      await loggInn(page, epost);
      expect(await page.evaluate(() => S.personer.find(p => p.navn === "Kari Kollega"))).toMatchObject({ epost: BRUKER.intern, kjonn: "kvinne" });
      expect(await hentUt(page, await idTil(page, "Kari Kollega"))).toMatchObject({ profil: 1, okter: 3, pameldt: 1 });
      await loggUt(page);
    }
  });

  test("summene fra databasen er de samme som appen regner ut", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    const ulike = await page.evaluate(() => {
      const nokkel = r => JSON.stringify([r.p.navn, r.min, r.aktiveDager, r.kmFots, r.kmSykkel, r.kmSki, r.variasjon, r.rekke, r.reiseveier, r.poeng]);
      const fra = { aksjon: S.aksjon.startdato, maned: IDAG.slice(0, 8) + "01", aar: AARSTART };
      return Object.keys(fra).flatMap(p => {
        const db = listerader(p).map(nokkel).sort(), app = toppliste(fra[p], IDAG).map(nokkel).sort();
        return db.length && JSON.stringify(db) === JSON.stringify(app) ? [] : [{ p, db, app }];
      });
    });
    expect(ulike).toEqual([]);
  });

  test("skjult deltaker ses bare av seg selv, moderator og admin, men teller for laget", async ({ page }) => {
    test.setTimeout(120_000);
    await loggInn(page, BRUKER.siri);
    const siri = await page.evaluate(() => S.uid);
    const foer = await hentUt(page, siri);
    expect(await skjul(page, true)).toBeNull();
    try {
      // Siri ser fortsatt seg selv
      await page.reload();
      await expect(page.locator("#sidetittel")).toHaveText("Hjem");
      expect(await hentUt(page, siri)).toMatchObject({ okter: foer.okter, feed: foer.feed, bidrag: [], laget: foer.laget });
      await loggUt(page);

      // En på et annet lag: ingen data, men lagsummen er den samme. Navnet er
      // med fordi Siri har kommentert Karis økt.
      await loggInn(page, BRUKER.ansatt);
      const andre = await hentUt(page, siri);
      expect(andre).toMatchObject({ profil: 0, okter: 0, gyldige: 0, dagspoeng: 0, pameldt: 0, lag: 0, topp: 0, feed: 0, tall: 0, laget: foer.laget });
      expect(andre.iListen).toEqual({ id: siri, navn: "Siri Kollega", firma: null, tilknytning: null, skjult_i_lister: true });
      expect(andre.bidrag).toHaveLength(1);
      expect(andre.bidrag[0]).toMatchObject({ deltaker_id: null, navn: null, antall: 1 });
      await expect(page.locator(".feed-post .feed-topp", { hasText: "Siri Kollega" })).toHaveCount(0);
      await expect(page.locator(".feed-kommentarer", { hasText: "Sterkt, Kari!" })).toContainText("Siri Kollega");
      await gaTil(page, "lister");
      await page.getByRole("button", { name: "Mest tid" }).click();
      await expect(page.locator("ol.rangering")).toContainText("Kari Kollega");
      await expect(page.locator("ol.rangering")).not.toContainText("Siri Kollega");
      await loggUt(page);

      // På samme lag: navn og poeng, men ikke øktene
      await loggInn(page, BRUKER.intern);
      const lagkamerat = await hentUt(page, siri);
      expect(lagkamerat).toMatchObject({ okter: 0, feed: 0, tall: 0, laget: foer.laget });
      expect(Object.keys(lagkamerat.bidrag[0]).sort()).toEqual(["antall", "deltaker_id", "interne", "interne_poeng", "lag_id", "navn", "poeng"]);
      expect(lagkamerat.bidrag[0]).toMatchObject({ navn: "Siri Kollega", antall: 1 });
      await gaTil(page, "lag");
      await expect(page.locator("ol.mittlag")).toContainText("Siri Kollega");
      await loggUt(page);

      // Moderator og admin hjelper alle
      for (const epost of [BRUKER.moderator, BRUKER.admin]) {
        await loggInn(page, epost);
        expect(await hentUt(page, siri)).toMatchObject({ okter: foer.okter, pameldt: 1, lag: 1, bidrag: [], laget: foer.laget });
        await loggUt(page);
      }
    } finally {
      await page.evaluate(() => localStorage.clear());
      await loggInn(page, BRUKER.siri);
      expect(await skjul(page, false)).toBeNull();
    }
  });
});

test.describe("Slett konto", () => {
  test("den eneste admin får ikke slette seg selv", async ({ page }) => {
    await loggInn(page, BRUKER.admin);
    // Staging kan ha flere admin, så de andre skjules bare i visningen.
    await page.evaluate(() => S.personer.forEach(p => { if (p.id !== S.uid) p.admin = false; }));
    await gaTil(page, "profil");
    await expect(page.locator("#slettkonto")).toContainText("Du er den eneste admin");
    await expect(page.locator("#slettkonto button")).toHaveCount(0);
  });

  test("deltaker kan ikke slette profiler direkte i databasen", async ({ page }) => {
    await loggInn(page, BRUKER.ansatt);
    const feil = await page.evaluate(async () => !!(await sb.from("deltakere").delete().eq("id", S.uid)).error);
    expect(feil).toBe(true);
  });

  test("deltaker sletter kontoen sin, og alt forsvinner", async ({ page }) => {
    test.setTimeout(120_000);
    await loggInn(page, BRUKER.slettes);
    // Noe i alle tabellene: økt som er endret (gir loggrad), lag, kommentar, heiarop og ønske.
    const { uid, feil } = await page.evaluate(async () => {
      const feil = [], sjekk = r => { if (r.error) feil.push(r.error.message); return r.data; };
      const okt = sjekk(await sb.from("aktiviteter").insert({ deltaker_id: S.uid, kilde: "manuell", type_kode: "gatur",
        start: new Date().toISOString(), varighet_min: 30, notat: "Hemmelig tur" }).select("id").single());
      sjekk(await sb.from("aktiviteter").update({ varighet_min: 40 }).eq("id", okt.id));
      const lag = sjekk(await sb.from("lag").insert({ aksjon_id: S.aksjon.id, navn: "Slettelaget", opprettet_av: S.uid }).select("id").single());
      sjekk(await sb.from("lagmedlemmer").insert({ aksjon_id: S.aksjon.id, deltaker_id: S.uid, lag_id: lag.id }));
      const kari = feedOkter().find(o => o.notat === "Sykla til jobben i regnværet").id;
      sjekk(await sb.from("heiarop").insert({ aktivitet_id: kari }));
      sjekk(await sb.from("kommentarer").insert({ aktivitet_id: kari, tekst: "Slettes snart" }));
      sjekk(await sb.from("oppslag").insert({ tittel: "Prøveoppslag slettet konto", status: "onske" }));
      return { uid: S.uid, feil };
    });
    expect(feil).toEqual([]);

    await gaTil(page, "profil");
    await page.getByRole("button", { name: "Slett kontoen min" }).click();
    const slett = page.getByRole("button", { name: "Slett for godt" });
    await expect(slett).toBeDisabled();
    await page.getByRole("button", { name: "Avbryt" }).click();
    await expect(slett).toHaveCount(0);
    await page.getByRole("button", { name: "Slett kontoen min" }).click();
    await page.getByLabel("Skriv SLETT for å bekrefte").fill("slett");
    await slett.click();
    await expect(toast(page)).toHaveText("Kontoen din er slettet");
    await expect(page.getByRole("heading", { name: "Logg inn" })).toBeVisible();

    await page.getByLabel("E-post").fill(BRUKER.slettes);
    await page.getByLabel("Passord").fill(PASSORD);
    await page.locator("#innskjema button[type=submit]").click();
    await expect(page.locator("#i-feil")).toHaveText("Feil e-post eller passord.");

    // Admin ser alt, og finner ingen spor. Ønsket står igjen uten navn.
    await loggInn(page, BRUKER.admin);
    const igjen = await page.evaluate(async ({ id, epost }) => {
      const antall = async (tabell, kolonne, verdi = id) => {
        const { data, error } = await sb.from(tabell).select("*").eq(kolonne, verdi);
        return error ? error.message : data.length;
      };
      const oppslag = (await sb.rpc("oppslagsliste")).data.find(o => o.tittel === "Prøveoppslag slettet konto");
      await sb.from("oppslag").delete().eq("id", oppslag.id);
      return {
        profil: await antall("deltakere", "id"), okter: await antall("aktiviteter", "deltaker_id"),
        pameldt: await antall("aksjonsdeltakere", "deltaker_id"), lagplass: await antall("lagmedlemmer", "deltaker_id"),
        lag: await antall("lag", "navn", "Slettelaget"), heiarop: await antall("heiarop", "deltaker_id"),
        kommentarer: await antall("kommentarer", "deltaker_id"), tilgang: await antall("tillatte_eposter", "epost", epost),
        loggGammel: await antall("endringslogg", "gammel->>deltaker_id"), loggNy: await antall("endringslogg", "ny->>deltaker_id"),
        onskeNavn: oppslag.innsendernavn, onskeInnsender: oppslag.innsender,
      };
    }, { id: uid, epost: BRUKER.slettes });
    expect(igjen).toEqual({ profil: 0, okter: 0, pameldt: 0, lagplass: 0, lag: 0, heiarop: 0, kommentarer: 0, tilgang: 0,
      loggGammel: 0, loggNy: 0, onskeNavn: null, onskeInnsender: null });
  });
});
