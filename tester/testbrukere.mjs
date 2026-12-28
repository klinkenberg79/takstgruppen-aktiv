// Lager (eller oppdaterer) testbrukerne i en testdatabase.
// Bruk: SUPABASE_URL=... SUPABASE_SECRET_KEY=... TEST_PASSORD=... node tester/testbrukere.mjs
// Kjør tester/oppsett.sql før og etter (se arbeidsflytene i .github/workflows).

export const TESTBRUKERE = [
  { epost: "test.ansatt@test.takstgruppen.as", navn: "Test Ansatt" },
  { epost: "test.admin@test.takstgruppen.as", navn: "Test Admin" },
  { epost: "test.moderator@test.takstgruppen.as", navn: "Test Moderator" },
  { epost: "test.partner@test.takstgruppen.as", navn: "Test Partner" },
  { epost: "kari.kollega@test.takstgruppen.as", navn: "Kari Kollega" },
  { epost: "per.kollega@test.takstgruppen.as", navn: "Per Kollega" },
  { epost: "siri.kollega@test.takstgruppen.as", navn: "Siri Kollega" },
  // Sletter seg selv i testen «Slett konto», og lages på nytt neste gang.
  { epost: "slett.meg@test.takstgruppen.as", navn: "Slett Meg" },
];

async function main() {
  const url = process.env.SUPABASE_URL, nokkel = process.env.SUPABASE_SECRET_KEY, passord = process.env.TEST_PASSORD;
  if (!url || !nokkel || !passord) {
    console.error("Mangler SUPABASE_URL, SUPABASE_SECRET_KEY eller TEST_PASSORD.");
    process.exit(1);
  }
  if (url.includes("qnjqiwihwtthjemrsfnc")) {
    console.error("Stopper: dette er den ekte databasen. Testbrukere lages bare i staging eller lokalt.");
    process.exit(1);
  }
  const hode = { apikey: nokkel, "Content-Type": "application/json" };
  // Nye «sb_secret_»-nøkler sendes bare som apikey. Gamle JWT-nøkler trenger også Authorization.
  if (nokkel.startsWith("eyJ")) hode.Authorization = `Bearer ${nokkel}`;
  const kall = async (metode, sti, body) => {
    const svar = await fetch(`${url}/auth/v1${sti}`, { method: metode, headers: hode, body: body && JSON.stringify(body) });
    const tekst = await svar.text();
    if (!svar.ok) throw new Error(`${metode} ${sti}: ${svar.status} ${tekst}`);
    return tekst ? JSON.parse(tekst) : null;
  };

  const { users } = await kall("GET", "/admin/users?per_page=1000");
  for (const b of TESTBRUKERE) {
    const finnes = users.find(u => u.email === b.epost);
    const data = { password: passord, email_confirm: true, user_metadata: { navn: b.navn } };
    if (finnes) await kall("PUT", `/admin/users/${finnes.id}`, data);
    else await kall("POST", "/admin/users", { email: b.epost, ...data });
    console.log(`${finnes ? "Oppdatert" : "Laget"}: ${b.epost}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
