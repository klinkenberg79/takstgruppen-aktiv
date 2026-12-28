// Demoen (demo.html) kjører den samme appen mot testdata i nettleseren.
// Testene her fanger opp når appen tar i bruk noe demo-data.js mangler.
import { test, expect, gaTil, aapneTavla, toast, registrerOkt } from "./hjelp.mjs";

async function aapneDemo(page, rolle) {
  const mangler = [];
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) mangler.push(m.text()); });
  await page.goto("./demo.html");
  await expect(page.locator("#sidetittel")).toHaveText("Hjem");
  if (rolle) {
    await page.locator("#demorolle").selectOption(rolle);
    await expect(page.locator("#sidetittel")).toHaveText("Hjem");
  }
  return mangler;
}

test.describe("Demo", () => {
  test("alle sidene viser testdata @pc", async ({ page }) => {
    const feil = await aapneDemo(page);
    await expect(page.locator(".aksjonchip")).toContainText("Demoaksjonen · dag");
    await expect(page.locator(".feed-post").first()).toBeVisible();
    await expect(page.locator(".feed-kommentarer li").first()).toBeVisible();
    await gaTil(page, "lag");
    await expect(page.getByRole("heading", { name: "Takst & Tempo" })).toBeVisible();
    await gaTil(page, "lister");
    expect(await page.locator(".rangering li").count()).toBeGreaterThan(10);
    await expect(page.locator("main")).not.toContainText("Ole Nilsen");   // har skjult seg
    await gaTil(page, "internt");
    await expect(page.getByRole("heading", { name: "Lagene internt" })).toBeVisible();
    await gaTil(page, "profil");
    await expect(page.getByRole("heading", { name: "Slett kontoen min" })).toBeVisible();
    await aapneTavla(page);
    await expect(page.getByRole("heading", { name: "Ønsker" })).toBeVisible();
    await page.locator('button[data-side="info"]:visible').click();
    await expect(page.locator("#personvern")).toContainText("personvern@example.com");
    expect(feil).toEqual([]);
  });

  test("registrerer en økt som blir liggende, og nullstiller", async ({ page }) => {
    await aapneDemo(page);
    await registrerOkt(page, { type: "golf", min: 95, km: 6, beskrivelse: "Demorunde" });
    await page.getByRole("button", { name: "Lagre økt" }).click();
    await expect(toast(page)).toContainText("Økt lagret");
    await page.reload();
    await expect(page.locator(".okt", { hasText: "Demorunde" })).toBeVisible();
    await page.getByRole("button", { name: "Nullstill" }).click();
    await expect(toast(page)).toHaveText("Demoen er nullstilt");
    await expect(page.locator(".feed-post").first()).toBeVisible();
    await expect(page.locator(".okt", { hasText: "Demorunde" })).toHaveCount(0);
  });

  test("heiarop, kommentar og ønske", async ({ page }) => {
    await aapneDemo(page);
    const post = page.locator(".feed-post:has(.heia)").first();
    await post.locator('.heia[aria-pressed="false"]').click();
    await expect(post.locator(".heia")).toHaveAttribute("aria-pressed", "true");
    await post.locator(".kommknapp").click();
    await post.getByLabel("Skriv en kommentar").fill("Hilsen fra demoen");
    await post.getByRole("button", { name: "Send" }).click();
    await expect(post.locator(".feed-kommentarer")).toContainText("Hilsen fra demoen");
    await aapneTavla(page);
    await page.getByRole("button", { name: "Send inn et ønske" }).click();
    await page.getByLabel("Hva ønsker du deg?").fill("Et demoønske");
    await page.getByRole("button", { name: "Send inn", exact: true }).click();
    await expect(page.locator('[data-status="onske"]')).toContainText("Et demoønske");
  });

  test("rollene viser det de skal", async ({ page }) => {
    const feil = await aapneDemo(page, "admin");
    await gaTil(page, "profil");
    for (const navn of ["Admin: tilgang", "Admin: aksjoner", "Admin: intern og ekstern", "Admin: moderatorer", "Admin: lag", "Admin: Strava", "Admin: flaggede økter"])
      await expect(page.getByRole("heading", { name: navn })).toBeVisible();
    await expect(page.locator("#webhook-tekst")).toContainText("Automatisk henting er på");
    await page.locator("#l-person").selectOption("p0");
    await page.locator("#l-lag").selectOption({ index: 2 });
    await page.getByRole("button", { name: "Flytt", exact: true }).click();
    await expect(toast(page)).toHaveText("Ingrid Haugen er flyttet til Bakkemonstrene");

    await page.locator("#demorolle").selectOption("moderator");
    await expect(page.getByRole("heading", { name: "Moderator: lag" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Admin: aksjoner" })).toHaveCount(0);

    await page.locator("#demorolle").selectOption("ekstern");
    await expect(page.locator(".profilhode")).toContainText("Ekstern");
    await expect(page.locator('nav.faner button[data-side="internt"]')).toBeHidden();
    expect(feil).toEqual([]);
  });

  test("logger ut og inn uten ekte passord", async ({ page }) => {
    await aapneDemo(page);
    await gaTil(page, "profil");
    await page.getByRole("button", { name: "Logg ut" }).click();
    await expect(page.getByLabel("E-post")).toHaveValue("orion@example.com");
    await page.locator("#innskjema button[type=submit]").click();
    await expect(page.locator("#sidetittel")).toBeVisible();
  });
});
