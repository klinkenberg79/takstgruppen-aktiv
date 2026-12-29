// Tar imot den daglige sikkerhetskopien av Takstgruppen Aktiv og legger den i
// mappen under. Kopien er allerede låst med passord når den kommer hit.
// Skriptet har bare tilgang til filer det har laget selv, ikke resten av Drive.
const MAPPE = "Sikkerhetskopier Takstgruppen Aktiv";
const DAGER = 30;      // eldre kopier slettes
const BEHOLD_MINST = 7; // men de siste sju beholdes uansett

function doPost(e) {
  const laas = LockService.getScriptLock();
  try {
    laas.waitLock(30000);
    const { navn, innhold } = JSON.parse(e.postData.contents);
    if (!/^takstgruppen-aktiv-[0-9-]+\.tar\.gz\.gpg$/.test(navn)) throw new Error("Ugyldig filnavn");
    const bytes = Utilities.base64Decode(innhold);
    if (bytes.length < 1000) throw new Error("Filen er for liten");
    const mappe = finnMappe();
    const fil = Drive.Files.create({ name: navn, parents: [mappe] },
      Utilities.newBlob(bytes, "application/octet-stream", navn), { fields: "id,md5Checksum" });
    return svar({ ok: true, md5: fil.md5Checksum, slettet: ryddOpp(mappe) });
  } catch (feil) {
    return svar({ ok: false, feil: String(feil.message || feil) });
  } finally {
    laas.releaseLock();
  }
}

function doGet() {
  return ContentService.createTextOutput("Mottaket for sikkerhetskopier virker.");
}

function finnMappe() {
  const treff = Drive.Files.list({
    q: `name = '${MAPPE}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, fields: "files(id)" }).files || [];
  if (treff.length) return treff[0].id;
  return Drive.Files.create({ name: MAPPE, mimeType: "application/vnd.google-apps.folder" }).id;
}

function ryddOpp(mappe) {
  const grense = Date.now() - DAGER * 864e5;
  const filer = Drive.Files.list({ q: `'${mappe}' in parents and trashed = false`,
    orderBy: "createdTime desc", pageSize: 200, fields: "files(id,createdTime)" }).files || [];
  const gamle = filer.slice(BEHOLD_MINST).filter(f => new Date(f.createdTime).getTime() < grense);
  gamle.forEach(f => Drive.Files.remove(f.id));
  return gamle.length;
}

function svar(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
