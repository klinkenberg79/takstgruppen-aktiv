import { test as base, expect } from "@playwright/test";

export const PASSORD = process.env.TEST_PASSORD || "lokal-test-123";
export const BRUKER = {
  ansatt: "test.ansatt@test.takstgruppen.as",
  admin: "test.admin@test.takstgruppen.as",
  moderator: "test.moderator@test.takstgruppen.as",
  partner: "test.partner@test.takstgruppen.as",
  siri: "siri.kollega@test.takstgruppen.as",
  intern: "kari.kollega@test.takstgruppen.as",
  slettes: "slett.meg@test.takstgruppen.as",
};

// Alle tester feiler hvis appen krasjer med en JavaScript-feil.
export const test = base.extend({
  page: async ({ page }, bruk) => {
    const feil = [];
    page.on("pageerror", e => feil.push(e.message));
    // Bare i Claudes sandkasse, der CDN-en er sperret: hent supabase-js fra node_modules.
    if (process.env.LOKAL_CDN) {
      await page.route("https://cdn.jsdelivr.net/npm/@supabase/**", r =>
        r.fulfill({ path: new URL("../node_modules/@supabase/supabase-js/dist/umd/supabase.js", import.meta.url).pathname }));
      await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    }
    await bruk(page);
    expect(feil, "JavaScript-feil i appen").toEqual([]);
  },
});
export { expect };

export async function loggInn(page, epost) {
  await page.goto("./");
  await page.getByLabel("E-post").fill(epost);
  await page.getByLabel("Passord").fill(PASSORD);
  await page.locator("#innskjema button[type=submit]").click();
  await expect(page.locator("#sidetittel")).toHaveText("Hjem");
}

export async function gaTil(page, side) {
  await page.locator(`nav.faner button[data-side="${side}"]`).click();
}

// Mobil: knapp øverst. PC: «Oppslagstavle» i sidemenyen.
export async function aapneTavla(page) {
  await page.locator('[data-side="tavle"]:is(button):visible').click();
}

export const toast = page => page.locator(".toast");

// Aktiviteten kan ligge blant de fem vanligste eller under «Mer».
export async function velgType(page, type) {
  const rute = page.locator(`label:has(input[name=type][value="${type}"])`);
  if (!await rute.count()) await page.getByRole("button", { name: "Mer", exact: true }).click();
  await rute.click();
}

export async function registrerOkt(page, { type, min, km, reisevei, beskrivelse }) {
  await gaTil(page, "registrer");
  await expect(page.locator("#sidetittel")).toHaveText("Registrer økt");
  await velgType(page, type);
  await page.locator("#f-min").fill(String(min));
  if (km != null) await page.locator("#f-km").fill(String(km));
  if (reisevei) await page.locator("label[for=f-rv]").click();
  if (beskrivelse) await page.getByLabel("Beskrivelse (valgfri)").fill(beskrivelse);
}
