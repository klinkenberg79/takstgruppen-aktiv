"use strict";
// =====================================================================
// Takstgruppen Aktiv – appen, koblet til Supabase.
// Poengene regnes i nettleseren med samme regler som visningene i
// databasen (dagspoeng, lagresultat, toppliste). Reglene hentes fra
// aksjonen, så de kan endres uten kodeendring.
// =====================================================================

const cfg = window.TA_CONFIG || {};
const $ = s => document.querySelector(s);
const rot = document.getElementById("rot");
const LAGER = cfg.lagerprefiks || "ta-";  // demoen har sine egne valg i nettleseren

if (!cfg.supabaseUrl || cfg.supabaseUrl.includes("DITT-PROSJEKT") || !window.supabase) {
  // Ikke koblet til databasen ennå: vis demoen med testdata.
  location.replace("demo.html");
  throw new Error("Mangler config");
}
const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);

// ---------------------------------------------------------------------
// Datoer
// ---------------------------------------------------------------------
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fraIso = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const leggTil = (s, n) => { const d = fraIso(s); d.setDate(d.getDate() + n); return iso(d); };
const dagerMellom = (a, b) => Math.round((fraIso(b) - fraIso(a)) / 864e5);
const IDAG = iso(new Date());
const MANDAG = leggTil(IDAG, -((fraIso(IDAG).getDay() + 6) % 7));
const AARSTART = IDAG.slice(0, 4) + "-01-01";
const UKEDAG = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];
const MND = ["jan.", "feb.", "mar.", "apr.", "mai", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "des."];
const pentDato = s => { const d = fraIso(s); const n = dagerMellom(s, IDAG);
  if (n === 0) return "I dag"; if (n === 1) return "I går";
  return `${["søn.", "man.", "tir.", "ons.", "tor.", "fre.", "lør."][d.getDay()]} ${d.getDate()}. ${MND[d.getMonth()]}`; };
const langDato = s => { const d = fraIso(s); return `${d.getDate()}. ${MND[d.getMonth()]} ${d.getFullYear()}`; };

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tid = min => min >= 60 ? `${Math.floor(min / 60)} t ${pad(min % 60)} m` : `${min} min`;
const timer = min => (min / 60).toLocaleString("nb-NO", { maximumFractionDigits: 1 }) + " t";
const kmTekst = km => km.toLocaleString("nb-NO", { maximumFractionDigits: 1 }) + " km";
const initialer = navn => navn.split(/\s+/).filter(Boolean).map(s => s[0]).slice(0, 2).join("").toUpperCase();
const GRUPPEFARGE = { utholdenhet: "var(--g-uth)", styrke: "var(--g-sty)", bevegelighet: "var(--g-bev)", lagidrett: "var(--g-lag)", friluft: "var(--g-fri)" };
const STANDARDREGLER = { min_okt_min: 10, tidstrapp: [[30, 1], [60, 2], [90, 3]], maks_basis: 3, bonus: { aktiv_reisevei: 1, sammen: 1 }, maks_dag: 5, lag: { min: 3, maks: 6, min_deler: 3 }, lagbytte_dager: 7, frist_dager: 3 };

// ---------------------------------------------------------------------
// Tilstand
// ---------------------------------------------------------------------
const S = {
  uid: null, meg: null, personer: [], typer: [], TYPE: {}, aksjoner: [], aksjon: null, regler: STANDARDREGLER,
  lag: [], lagAv: new Map(), pameldt: new Set(), okter: [],
  skjermet: false, skjulteBidrag: [], feed: [], tall: {},
  heia: new Map(), komm: new Map(), feedOk: true, tilknytningOk: false, moderatorOk: false,
  oppslag: [], tavle: "ok",
};
let side = "hjem", redigerId = null;
let regFor = null;  // deltakeren admin eller moderator registrerer for (null = seg selv)
let listeValg = { kategori: "min", periode: "aksjon", kjonn: "alle" };
let interntValg = { kategori: "poeng", periode: "aksjon", kjonn: "alle" };

const person = id => S.personer.find(p => p.id === id);
const erIntern = p => p?.tilknytning === "intern";
const megIntern = () => erIntern(person(S.uid));
// Skjulte deltakere er ikke med i lister, plasseringer og feed, unntatt for seg selv.
const synligFor = p => !!p && (!p.skjult || p.id === S.uid);
const eksternMerke = p => p.tilknytning === "ekstern" ? '<span class="ekstern">Ekstern</span>' : "";
// En moderator hjelper deltakerne med økter og lag. Admin kan alt en moderator kan.
const erModerator = () => !!person(S.uid)?.moderator;
const kanModerere = () => !!S.meg?.er_admin || erModerator();
const rollenavn = () => S.meg?.er_admin ? "admin" : "moderator";
const Rollenavn = () => S.meg?.er_admin ? "Admin" : "Moderator";
const aksjonAktiv = () => S.aksjon && IDAG >= S.aksjon.startdato && IDAG <= S.aksjon.sluttdato;
const iAksjon = d => S.aksjon && d >= S.aksjon.startdato && d <= S.aksjon.sluttdato;
const fristDager = () => S.regler.frist_dager ?? 3;
const innenforFrist = dato => kanModerere() || (dagerMellom(dato, IDAG) >= 0 && dagerMellom(dato, IDAG) <= fristDager());

// ---------------------------------------------------------------------
// Innlasting
// ---------------------------------------------------------------------
async function hentAlle(tabell, kolonner, filter) {
  const rader = [];
  for (let fra = 0; ; fra += 1000) {
    let q = sb.from(tabell).select(kolonner).range(fra, fra + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    rader.push(...data);
    if (data.length < 1000) break;
  }
  return rader;
}

// Tabellene gir bare dine egne rader (alle for admin og moderator). Det du kan se
// om andre, kommer fra egne funksjoner i databasen: deltakerliste, aktivitetsfeed,
// listetall og skjulte_lagbidrag. Mangler de (20261228170000_innsyn.sql er ikke
// kjørt), brukes tabellene som før, og S.skjermet er false.
async function hentFunksjon(navn, args) {
  const { data, error } = await sb.rpc(navn, args);
  if (error) throw error;
  return data;
}
const hentDeltakerliste = () => hentFunksjon("deltakerliste").catch(e => { if (e.code === "PGRST202") return null; throw e; });

async function lastData() {
  const [profiler, liste, typer, aksjoner] = await Promise.all([
    hentAlle("deltakere", "id, deltakernummer, navn, epost, type, firma, kjonn, skjult_i_lister, er_admin, strava_athlete_id", q => q.order("deltakernummer")),
    hentDeltakerliste(),
    hentAlle("aktivitetstyper", "kode, navn, gruppe, km_kategori, sortering, aktiv", q => q.order("sortering")),
    hentAlle("aksjoner", "id, navn, startdato, sluttdato, regler", q => q.order("startdato")),
  ]);
  S.skjermet = !!liste;
  // profiler: bare din egen rad, eller alle for admin og moderator.
  const profil = new Map(profiler.map(p => [p.id, p]));
  S.personer = (liste || profiler).map(d => { const p = { ...profil.get(d.id), ...d };
    return { id: p.id, navn: p.navn, epost: p.epost, type: p.type, firma: p.firma, kjonn: p.kjonn, tilknytning: p.tilknytning, skjult: p.skjult_i_lister, admin: p.er_admin }; });
  S.meg = profil.get(S.uid) || null;
  S.typer = typer.map(t => ({ kode: t.kode, navn: t.navn, kort: t.navn.slice(0, 3), gruppe: t.gruppe, km: t.km_kategori, aktiv: t.aktiv }));
  S.TYPE = Object.fromEntries(S.typer.map(t => [t.kode, t]));
  S.aksjoner = aksjoner;
  S.aksjon = aksjoner.find(a => IDAG >= a.startdato && IDAG <= a.sluttdato)
    || aksjoner.find(a => a.startdato > IDAG)
    || aksjoner[aksjoner.length - 1] || null;
  S.regler = Object.assign({}, STANDARDREGLER, S.aksjon?.regler || {});
  await lastOppslag();

  // Litt av fjoråret er med, så feeden, ukas merker og admins etterregistrering
  // virker over nyttår. Årslistene filtrerer selv på dato.
  const fjor = leggTil(AARSTART, -60);
  const fra = S.aksjon && S.aksjon.startdato < fjor ? S.aksjon.startdato : fjor;
  const [okter, lag, medlemmer, pameldte, bidrag, feed, tall] = await Promise.all([
    hentAlle("aktiviteter", "id, deltaker_id, kilde, type_kode, start, dato, varighet_min, distanse_km, aktiv_reisevei, sammen, notat, flagget",
      q => q.gte("dato", fra).order("id")),
    S.aksjon ? hentAlle("lag", "id, navn, opprettet_av", q => q.eq("aksjon_id", S.aksjon.id).order("id")) : [],
    S.aksjon ? hentAlle("lagmedlemmer", "deltaker_id, lag_id", q => q.eq("aksjon_id", S.aksjon.id)) : [],
    S.aksjon ? hentAlle("aksjonsdeltakere", "deltaker_id", q => q.eq("aksjon_id", S.aksjon.id)) : [],
    S.skjermet && S.aksjon ? hentFunksjon("skjulte_lagbidrag", { p_aksjon_id: S.aksjon.id }) : [],
    S.skjermet ? hentFunksjon("aktivitetsfeed") : [],
    S.skjermet ? hentFunksjon("listetall", { p_aksjon_id: S.aksjon?.id ?? null }) : [],
  ]);
  S.skjulteBidrag = bidrag;
  S.feed = feed.map(o => ({ id: o.id, pid: o.deltaker_id, type: o.type_kode, dato: o.dato, min: o.varighet_min,
    km: o.distanse_km === null ? null : Number(o.distanse_km), notat: o.notat || "" }));
  S.tall = { aksjon: [], maned: [], aar: [] };
  for (const t of tall) S.tall[t.periode].push(t);
  S.okter = okter.map(o => { const t = new Date(o.start);
    return { id: o.id, pid: o.deltaker_id, kilde: o.kilde, type: o.type_kode, dato: o.dato, start: `${pad(t.getHours())}:${pad(t.getMinutes())}`,
      t0: t.getTime(), t1: t.getTime() + o.varighet_min * 6e4, min: o.varighet_min, km: o.distanse_km === null ? null : Number(o.distanse_km),
      rv: o.aktiv_reisevei, sm: o.sammen, notat: o.notat || "", flagget: o.flagget }; });
  S.lag = lag;
  S.lagAv = new Map(medlemmer.map(m => [m.deltaker_id, m.lag_id]));
  S.pameldt = new Set([...pameldte.map(p => p.deltaker_id), ...tall.filter(t => t.pameldt).map(t => t.deltaker_id)]);
  await Promise.all([lastTilknytning(), lastModeratorer(), lastHeiarop()]);
}

// Intern eller ekstern, valgt av admin. Hentes for seg, så appen virker
// selv om databasen ikke er oppdatert ennå. Da er ingen interne.
async function lastTilknytning() {
  if (S.skjermet) { S.tilknytningOk = true; return; }   // kom med i deltakerlisten
  try {
    const rader = await hentAlle("deltakere", "id, tilknytning", q => q.order("deltakernummer"));
    const av = new Map(rader.map(x => [x.id, x.tilknytning]));
    for (const p of S.personer) p.tilknytning = av.get(p.id) ?? null;
    S.tilknytningOk = true;
  } catch (e) {
    for (const p of S.personer) p.tilknytning = p.type === "ekstern" ? "ekstern" : null;
    S.tilknytningOk = false;
  }
}

// Moderatorene hentes også for seg. Mangler kolonnen, er ingen moderator.
async function lastModeratorer() {
  try {
    const rader = await hentAlle("deltakere", "id", q => q.eq("er_moderator", true).order("deltakernummer"));
    const ider = new Set(rader.map(x => x.id));
    for (const p of S.personer) p.moderator = ider.has(p.id);
    S.moderatorOk = true;
  } catch (e) {
    for (const p of S.personer) p.moderator = false;
    S.moderatorOk = false;
  }
}

// Oppslagstavla, med navnet på dem som har sendt inn ønsker. Feiler stille,
// så resten av appen virker uansett. «mangler»: databasen er ikke oppdatert
// ennå, og tavla skjules i menyen.
async function lastOppslag() {
  const { data, error } = await sb.rpc("oppslagsliste");
  S.oppslag = data || [];
  S.tavle = !error ? "ok" : error.code === "PGRST202" ? "mangler" : "feil";
}

// Heiarop og kommentarer for øktene i feeden. Feiler stille (feeden vises
// da uten knapper), så appen virker selv om databasen ikke er oppdatert ennå.
async function lastHeiarop() {
  const okter = feedOkter();
  S.heia = new Map(); S.komm = new Map();
  if (!okter.length) return;
  const minId = Math.min(...okter.map(o => o.id));
  try {
    const [heia, komm] = await Promise.all([
      hentAlle("heiarop", "aktivitet_id, deltaker_id", q => q.gte("aktivitet_id", minId)),
      hentAlle("kommentarer", "id, aktivitet_id, deltaker_id, tekst, opprettet", q => q.gte("aktivitet_id", minId).order("id")),
    ]);
    for (const h of heia) { if (!S.heia.has(h.aktivitet_id)) S.heia.set(h.aktivitet_id, new Set()); S.heia.get(h.aktivitet_id).add(h.deltaker_id); }
    for (const k of komm) { if (!S.komm.has(k.aktivitet_id)) S.komm.set(k.aktivitet_id, []); S.komm.get(k.aktivitet_id).push({ id: k.id, pid: k.deltaker_id, tekst: k.tekst, tid: k.opprettet }); }
    S.feedOk = true;
  } catch (e) { S.feedOk = false; }
}

// ---------------------------------------------------------------------
// Poengmotor (speiler visningene i databasen)
// ---------------------------------------------------------------------
function gyldige(okter) {
  const strava = okter.filter(o => o.kilde === "strava");
  return okter.filter(o => !(o.kilde === "manuell" && strava.some(s => s.pid === o.pid && s.t0 < o.t1 && o.t0 < s.t1)));
}
function beregnDag(d) {
  const R = S.regler;
  d.basis = Math.min(R.maks_basis, Math.max(0, ...R.tidstrapp.filter(([m]) => d.min >= m).map(([, p]) => p)));
  d.bonus = (d.rv ? R.bonus.aktiv_reisevei || 0 : 0) + (d.sm ? R.bonus.sammen || 0 : 0);
  d.poeng = Math.min(d.basis + d.bonus, R.maks_dag);
  return d;
}
function dagspoeng(okter, kravPamelding = true) {
  const dager = new Map();
  for (const o of okter) {
    if (!iAksjon(o.dato) || o.min < S.regler.min_okt_min) continue;
    if (kravPamelding && !S.pameldt.has(o.pid)) continue;
    const k = o.pid + "|" + o.dato;
    const d = dager.get(k) || { pid: o.pid, dato: o.dato, min: 0, rv: false, sm: false };
    d.min += o.min; d.rv ||= o.rv; d.sm ||= o.sm;
    dager.set(k, d);
  }
  for (const d of dager.values()) beregnDag(d);
  return dager;
}
function aksjonsresultat() {
  if (S.skjermet) return listerader("aksjon").filter(r => S.pameldt.has(r.p.id)).map(({ p, poeng, min }) => ({ p, poeng, min }))
    .sort((a, b) => b.poeng - a.poeng || b.min - a.min);
  const dp = dagspoeng(gyldige(S.okter));
  const res = new Map(S.personer.filter(p => S.pameldt.has(p.id)).map(p => [p.id, { p, poeng: 0, min: 0 }]));
  for (const d of dp.values()) { const r = res.get(d.pid); if (!r) continue; r.poeng += d.poeng; r.min += d.min; }
  return [...res.values()].sort((a, b) => b.poeng - a.poeng || b.min - a.min);
}
// Tid avgjør bare når lag står likt. Skjulte er utenfor, så alle ser samme rekkefølge.
const synligTid = medlemmer => medlemmer.reduce((n, r) => n + (r.p.skjult ? 0 : r.min), 0);
function lagresultat() {
  const res = aksjonsresultat();
  const minDeler = S.regler.lag?.min_deler ?? 3;
  return S.lag.map(l => {
    const m = res.filter(r => S.lagAv.get(r.p.id) === l.id);
    // Skjulte deltakere teller for laget. På ditt eget lag vises de med navn, ellers bare i summen.
    const bidrag = S.skjulteBidrag.filter(b => b.lag_id === l.id), andre = bidrag.filter(b => !b.deltaker_id);
    for (const b of bidrag) if (b.deltaker_id) m.push({ p: { id: b.deltaker_id, navn: b.navn, tilknytning: b.interne ? "intern" : null, skjult: true }, poeng: b.poeng, min: 0 });
    const plus = felt => andre.reduce((s, b) => s + b[felt], 0);
    const antall = m.length + plus("antall");
    const sum = m.reduce((s, r) => s + r.poeng, 0) + plus("poeng"), min = synligTid(m);
    return { ...l, medlemmer: m, antall, sum, min, snitt: sum / Math.max(antall, minDeler),
      skjulteInterne: { antall: plus("interne"), poeng: plus("interne_poeng") } };
  }).sort((a, b) => b.snitt - a.snitt || b.min - a.min);
}
// Summene fra databasen for perioden «aksjon», «maned» eller «aar».
function listerader(periode) {
  return S.tall[periode].map(t => ({ p: person(t.deltaker_id), min: t.minutter, aktiveDager: t.aktive_dager,
    kmFots: Number(t.km_fots), kmSykkel: Number(t.km_sykkel), kmSki: Number(t.km_ski), variasjon: t.variasjon,
    rekke: t.lengste_rekke, reiseveier: t.aktive_reiseveier, poeng: t.aksjonspoeng })).filter(r => r.p);
}
function toppliste(fra, til) {
  const okter = gyldige(S.okter).filter(o => o.dato >= fra && o.dato <= til && o.min >= 10);
  const dp = dagspoeng(okter);
  return S.personer.map(p => {
    const mine = okter.filter(o => o.pid === p.id);
    const perDag = {}, perType = {};
    for (const o of mine) { perDag[o.dato] = (perDag[o.dato] || 0) + o.min; perType[o.type] = (perType[o.type] || 0) + o.min; }
    const aktive = Object.keys(perDag).filter(d => perDag[d] >= 30).sort();
    let rekke = 0, lop = 0, forrige = null;
    for (const d of aktive) { lop = forrige && dagerMellom(forrige, d) === 1 ? lop + 1 : 1; rekke = Math.max(rekke, lop); forrige = d; }
    const km = kat => mine.filter(o => S.TYPE[o.type]?.km === kat).reduce((s, o) => s + (o.km || 0), 0);
    let poeng = 0; for (const d of dp.values()) if (d.pid === p.id) poeng += d.poeng;
    return { p, min: mine.reduce((s, o) => s + o.min, 0), aktiveDager: aktive.length, kmFots: km("fots"), kmSykkel: km("sykkel"), kmSki: km("ski"),
      variasjon: Object.values(perType).filter(m => m >= 120).length, rekke, reiseveier: mine.filter(o => o.rv).length, poeng };
  });
}
function ukemerker(pid) {
  const uke = gyldige(S.okter).filter(o => o.pid === pid && o.dato >= MANDAG && o.dato <= leggTil(MANDAG, 6) && o.min >= 10);
  const dagerMedPoeng = [...dagspoeng(uke, false).values()].filter(d => d.poeng > 0).length;
  return [
    { navn: "På farten", ant: uke.filter(o => o.rv).length, solv: 3, gull: 5, enhet: "reiseveier" },
    { navn: "I godt selskap", ant: uke.filter(o => o.sm).length, solv: 2, gull: 4, enhet: "«Sammen»-økter" },
    { navn: "Sterk uke", ant: uke.filter(o => S.TYPE[o.type]?.gruppe === "styrke").length, solv: 2, gull: 3, enhet: "styrkeøkter" },
    { navn: "Allsidig", ant: new Set(uke.map(o => o.type)).size, solv: 3, gull: 5, enhet: "typer" },
    { navn: "Full uke", ant: dagerMedPoeng, solv: 5, gull: 7, enhet: "dager med poeng" },
  ].map(m => ({ ...m, niva: m.ant >= m.gull ? "gull" : m.ant >= m.solv ? "solv" : null }));
}

// ---------------------------------------------------------------------
// Feilmeldinger på norsk
// ---------------------------------------------------------------------
function norskFeil(e) {
  const m = (e && (e.message || e.error_description || String(e))) || "Ukjent feil";
  if (/Invalid login credentials/i.test(m)) return "Feil e-post eller passord.";
  if (/Database error saving new user|har ikke tilgang/i.test(m)) return "Denne e-postadressen har ikke tilgang. Be admin om å legge deg til.";
  if (/User already registered/i.test(m)) return "Det finnes allerede en bruker med denne e-posten. Logg inn i stedet.";
  if (/Password should be at least/i.test(m)) return "Passordet må ha minst 6 tegn.";
  if (/Email not confirmed/i.test(m)) return "E-posten er ikke bekreftet. Be admin slå av e-postbekreftelse i Supabase.";
  if (/row-level security/i.test(m)) return "Du har ikke lov til dette. Fristen for å registrere eller endre er kanskje ute.";
  if (/Laget er fullt|Lagbytte|duplicate key/i.test(m)) return /duplicate key/i.test(m) ? "Det finnes allerede." : m;
  if (/Failed to fetch|NetworkError/i.test(m)) return "Får ikke kontakt med serveren. Sjekk nettet og prøv igjen.";
  return m;
}

let toastTimer;
function visToast(tekst) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = tekst;
  document.body.appendChild(t); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), Math.max(3000, tekst.length * 70));
}

// ---------------------------------------------------------------------
// Innlogging
// ---------------------------------------------------------------------
let innloggingsmodus = "inn";
function visInnlogging(melding) {
  const ny = innloggingsmodus === "ny";
  rot.innerHTML = `<div class="app"><div class="innlogging">
    <img class="logo logo-stor" src="bilder/logo-lys.webp" width="640" height="397" alt="Takstgruppen Aktiv">
    <h1>${ny ? "Lag bruker" : "Logg inn"}</h1>
    <div class="segment" role="group" aria-label="Velg">
      <button type="button" data-modus="inn" aria-pressed="${!ny}">Logg inn</button>
      <button type="button" data-modus="ny" aria-pressed="${ny}">Ny bruker</button>
    </div>
    <form class="kort" id="innskjema" novalidate>
      ${ny ? `<div class="felt"><label for="i-navn">Fullt navn</label><input id="i-navn" type="text" autocomplete="name" required></div>` : ""}
      <div class="felt"><label for="i-epost">E-post</label><input id="i-epost" type="email" autocomplete="email" required placeholder="navn@takstgruppen.as"></div>
      <div class="felt"><label for="i-pass">Passord</label><input id="i-pass" type="password" autocomplete="${ny ? "new-password" : "current-password"}" minlength="6" required>
        ${ny ? `<span class="dempet liten">Minst 6 tegn.</span>` : ""}</div>
      <p class="feilmelding" id="i-feil" ${melding ? "" : "hidden"}>${esc(melding || "")}</p>
      <button type="submit" class="knapp">${ny ? "Lag bruker og logg inn" : "Logg inn"}</button>
    </form>
    <p class="dempet liten">${ny ? "Du må bruke jobb-e-posten din, eller en adresse admin har gitt tilgang." : "Glemt passordet? Be admin om å sette et nytt."}</p>
    <p class="dempet liten"><a href="demo.html">Se demoen med testdata</a></p>
  </div></div>`;
  document.querySelectorAll("[data-modus]").forEach(b => b.addEventListener("click", () => { innloggingsmodus = b.dataset.modus; visInnlogging(); }));
  $("#innskjema").addEventListener("submit", async e => {
    e.preventDefault();
    const feil = $("#i-feil"), knapp = e.target.querySelector("button[type=submit]");
    const epost = $("#i-epost").value.trim().toLowerCase(), pass = $("#i-pass").value;
    const navn = ny ? $("#i-navn").value.trim() : "";
    if (ny && !navn) { feil.textContent = "Skriv inn navnet ditt."; feil.hidden = false; return; }
    if (!epost.includes("@")) { feil.textContent = "Skriv inn en gyldig e-postadresse."; feil.hidden = false; return; }
    if (pass.length < 6) { feil.textContent = "Passordet må ha minst 6 tegn."; feil.hidden = false; return; }
    knapp.disabled = true; knapp.textContent = "Vent litt …";
    const { data, error } = ny
      ? await sb.auth.signUp({ email: epost, password: pass, options: { data: { navn } } })
      : await sb.auth.signInWithPassword({ email: epost, password: pass });
    if (error) { visInnlogging(norskFeil(error)); return; }
    if (ny && !data.session) { innloggingsmodus = "inn"; visInnlogging("Brukeren er laget, men e-postbekreftelse er slått på i Supabase. Be admin slå den av."); }
  });
}

// ---------------------------------------------------------------------
// Appskall
// ---------------------------------------------------------------------
const SIDETITLER = { hjem: "Hjem", registrer: "Registrer økt", lag: "Lag", lister: "Lister", internt: "Internt", profil: "Profil", tavle: "Oppslagstavle", info: "Om appen" };
const TAVLEIKON = `<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M12 2.5V7M8 11.5h8M8 15.5h5"/></svg>`;
const visTavleknapp = () => S.tavle !== "mangler";
function byggSkall() {
  const chip = S.aksjon ? (aksjonAktiv() ? `${S.aksjon.navn} · dag ${dagerMellom(S.aksjon.startdato, IDAG) + 1} av ${dagerMellom(S.aksjon.startdato, S.aksjon.sluttdato) + 1}`
    : IDAG < S.aksjon.startdato ? `${S.aksjon.navn} starter ${langDato(S.aksjon.startdato)}` : `${S.aksjon.navn} er ferdig`) : "Ingen aksjon";
  rot.innerHTML = `<div class="app">
    <header class="topp"><div>
      <img class="logo" src="bilder/logo-lys.webp" width="640" height="397" alt="Takstgruppen Aktiv">
      <h1 id="sidetittel">Hjem</h1></div>
      <span class="topp-hoyre"><span class="aksjonchip">${esc(chip)}</span>${visTavleknapp() ? `<button type="button" class="infoknapp" data-side="tavle" aria-label="Oppslagstavle">${TAVLEIKON}</button>` : ""}<button type="button" class="infoknapp" data-side="info" aria-label="Info om appen"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg></button></span></header>
    <main id="innhold" aria-live="polite"></main></div>
  <nav class="faner" aria-label="Hovedmeny"><div class="indre">
    <img class="sidemerke" src="bilder/logo-lys.webp" width="640" height="397" alt="">
    <button type="button" data-side="hjem"><svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/></svg>Hjem</button>
    <button type="button" data-side="lag"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 1.8 6 5"/></svg>Lag</button>
    <button type="button" data-side="registrer" aria-label="Registrer økt"><span class="pluss"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>Registrer</button>
    <button type="button" data-side="lister"><svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/></svg>Lister</button>
    <button type="button" data-side="internt" hidden><svg viewBox="0 0 24 24"><path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3"/></svg>Internt</button>
    <button type="button" data-side="profil"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>Profil</button>
    ${visTavleknapp() ? `<button type="button" data-side="tavle">${TAVLEIKON}Oppslagstavle</button>` : ""}
    <button type="button" data-side="info"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>Info</button>
  </div></nav>`;
  document.querySelectorAll("nav.faner button, .infoknapp").forEach(b => b.addEventListener("click", () => visSide(b.dataset.side)));
}

function visSide(ny, opts = {}) {
  if (ny === "internt" && !megIntern()) ny = "hjem";
  if (ny === "tavle" && !visTavleknapp()) ny = "hjem";
  side = ny;
  visInterntFane();
  redigerId = opts.rediger || null;
  regFor = kanModerere() && opts.deltaker || null;
  $("#sidetittel").textContent = redigerId ? "Endre økt" : SIDETITLER[ny];
  $("#innhold").dataset.side = ny;
  document.querySelectorAll("nav.faner button, .infoknapp").forEach(b => b.dataset.side === ny ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  ({ hjem: visHjem, registrer: visRegistrer, lag: visLag, lister: visLister, internt: visInternt, profil: visProfil, tavle: visTavle, info: visInfo })[ny]();
  window.scrollTo(0, 0);
  try { if (ny !== "registrer") localStorage.setItem(LAGER + "side", ny); } catch (e) {}
}

// Fanen «Internt» finnes bare for dem admin har merket som interne.
function visInterntFane() {
  $('nav.faner button[data-side="internt"]').hidden = !megIntern();
  $("nav.faner").classList.toggle("med-internt", megIntern());
}

async function oppdater(nySide = side, opts) {
  try { await lastData(); } catch (e) { visToast(norskFeil(e)); }
  visSide(nySide, opts);
}

// ---------------------------------------------------------------------
// Hjem
// ---------------------------------------------------------------------
function oktRad(o) {
  const t = S.TYPE[o.type] || { navn: o.type, kort: "?", gruppe: "friluft" };
  return `<button type="button" class="okt" data-id="${o.id}">
    <span class="okt-ikon" style="background:color-mix(in srgb, ${GRUPPEFARGE[t.gruppe]} 16%, transparent);color:${GRUPPEFARGE[t.gruppe]}">${esc(t.kort)}</span>
    <span style="min-width:0"><span class="okt-navn">${esc(t.navn)}</span>${o.rv ? '<span class="merkelapp ml-rv">Reisevei</span>' : ""}${o.sm ? '<span class="merkelapp ml-sm">Sammen</span>' : ""}${o.kilde === "strava" ? '<span class="merkelapp ml-strava">Strava</span>' : ""}
      ${o.notat ? `<span class="okt-beskrivelse">${esc(o.notat)}</span>` : ""}
      <span class="okt-meta" style="display:block">${esc(pentDato(o.dato))} kl. ${esc(o.start)}</span></span>
    <span class="okt-hoyre tall"><b>${tid(o.min)}</b>${o.km ? kmTekst(o.km) : ""}</span></button>`;
}

function visHjem() {
  const mine = gyldige(S.okter).filter(o => o.pid === S.uid);
  const pameldt = S.pameldt.has(S.uid);
  const dp = dagspoeng(mine, false);
  const idag = dp.get(S.uid + "|" + IDAG) || beregnDag({ min: 0, rv: false, sm: false });
  const siste = S.okter.filter(o => o.pid === S.uid).sort((a, b) => b.t0 - a.t0).slice(0, 10);
  let html = "";

  if (S.aksjon && !pameldt && IDAG <= S.aksjon.sluttdato) {
    html += `<section class="kort infokort"><h2>Bli med i ${esc(S.aksjon.navn)}</h2>
      <p class="liten" style="margin:6px 0 12px">${esc(langDato(S.aksjon.startdato))} til ${esc(langDato(S.aksjon.sluttdato))}. Du får poeng hver dag du er aktiv, og er med i trekningen av deltakerpremier.</p>
      <button type="button" class="knapp" id="meldpa">Meld meg på</button></section>`;
  }

  if (aksjonAktiv()) {
    const omkrets = 2 * Math.PI * 50, R = S.regler;
    const neste = R.tidstrapp.find(([m]) => idag.min < m);
    let hint = idag.poeng >= R.maks_dag ? "Full pott i dag. Godt jobbet!" : neste ? `<b>${neste[0] - idag.min} min</b> til neste poeng i dag.` : "Maks tidspoeng nådd. Bonus gir resten.";
    if (!idag.sm && idag.poeng < R.maks_dag) hint += " Tren sammen med noen for +1.";
    const ukeHtml = UKEDAG.map((navn, i) => {
      const dato = leggTil(MANDAG, i), d = dp.get(S.uid + "|" + dato), p = d ? d.poeng : 0;
      return `<div class="ukedag ${dato === IDAG ? "idag" : ""} ${dato > IDAG ? "fremtid" : ""}"><b class="tall">${dato > IDAG || !iAksjon(dato) ? "" : p}</b><div class="stolpe ${d && d.bonus ? "bonus" : ""}"><i style="height:${p / R.maks_dag * 100}%"></i></div><span>${navn}</span></div>`;
    }).join("");
    const res = aksjonsresultat().filter(r => synligFor(r.p)), lag = lagresultat();
    const meg = res.find(r => r.p.id === S.uid);
    const lagPlass = lag.findIndex(l => l.id === S.lagAv.get(S.uid)) + 1;
    html += `
    <section class="kort"><div class="kort-tittel"><h2>Dagens poeng</h2><span class="dempet liten">I dag</span></div>
      <div class="dagen">
        <div class="ring" role="img" aria-label="${idag.poeng} av ${R.maks_dag} poeng i dag">
          <svg viewBox="0 0 116 116"><circle cx="58" cy="58" r="50" fill="none" stroke="var(--flate2)" stroke-width="12"/>
          <circle cx="58" cy="58" r="50" fill="none" stroke="var(--primar)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${omkrets}" stroke-dashoffset="${omkrets * (1 - idag.poeng / R.maks_dag)}"/></svg>
          <div class="midt"><b class="tall">${idag.poeng}</b><span>av ${R.maks_dag}</span></div></div>
        <div class="poenglinjer">
          <div class="poenglinje ${idag.basis ? "" : "av"}"><span>Aktiv tid · ${tid(idag.min)}</span><span class="p tall">${idag.basis}</span></div>
          <div class="poenglinje ${idag.rv ? "" : "av"}"><span>Aktiv reisevei</span><span class="p tall">${idag.rv ? "+" + R.bonus.aktiv_reisevei : "0"}</span></div>
          <div class="poenglinje ${idag.sm ? "" : "av"}"><span>Sammen</span><span class="p tall">${idag.sm ? "+" + R.bonus.sammen : "0"}</span></div>
        </div></div>
      <div class="hint">${hint}</div></section>
    <section class="kort"><div class="kort-tittel"><h2>Denne uka</h2><span class="dempet liten">Oransje = bonus</span></div><div class="uke">${ukeHtml}</div></section>
    ${pameldt ? `<section class="nokkeltall" aria-label="Aksjonen så langt">
      <div><b class="tall">${meg ? meg.poeng : 0}</b><span>aksjonspoeng</span></div>
      <div><b class="tall">${meg ? res.indexOf(meg) + 1 : "–"}.</b><span>plass av ${res.length}</span></div>
      <div><b class="tall">${lagPlass ? lagPlass + "." : "–"}</b><span>${lagPlass ? "plass for laget" : "uten lag"}</span></div></section>` : ""}`;
  } else {
    const aar = toppliste(AARSTART, IDAG).find(r => r.p.id === S.uid);
    html += `<section class="kort"><h2>${S.aksjon && IDAG < S.aksjon.startdato ? `${esc(S.aksjon.navn)} starter ${esc(langDato(S.aksjon.startdato))}` : "Ingen aksjon pågår nå"}</h2>
      <p class="dempet liten" style="margin:6px 0 12px">Øktene dine teller i helårslistene hele året.</p>
      <div class="nokkeltall"><div><b class="tall">${aar ? timer(aar.min) : "0 t"}</b><span>i år</span></div>
      <div><b class="tall">${aar ? aar.aktiveDager : 0}</b><span>aktive dager</span></div>
      <div><b class="tall">${aar ? aar.rekke : 0}</b><span>lengste rekke</span></div></div></section>`;
  }

  html += feedKortHtml();
  html += `<section class="kort"><div class="kort-tittel"><h2>Mine siste økter</h2><span class="dempet liten">${siste.length ? "Trykk for å endre" : ""}</span></div>
    <div class="okter">${siste.length ? siste.map(oktRad).join("") : `<p class="dempet">Ingen økter ennå. Trykk + for å registrere den første.</p>`}</div></section>`;
  $("#innhold").innerHTML = html;
  tegnFeed(); kobleFeed();

  $("#meldpa")?.addEventListener("click", async () => {
    const { error } = await sb.from("aksjonsdeltakere").insert({ aksjon_id: S.aksjon.id, deltaker_id: S.uid });
    if (error) return visToast(norskFeil(error));
    visToast("Du er påmeldt!"); oppdater("hjem");
  });
  document.querySelectorAll(".okt[data-id]").forEach(b => b.addEventListener("click", () => {
    const o = S.okter.find(x => x.id === Number(b.dataset.id));
    if (!o) return;
    if (!innenforFrist(o.dato)) { visToast(`Fristen er ute (${fristDager()} dager). Be admin eller en moderator om å rette.`); return; }
    visSide("registrer", { rediger: o.id });
  }));
}

// ---------------------------------------------------------------------
// Aktivitetsfeed med heiarop (på Hjem)
// ---------------------------------------------------------------------
const FEED_DAGER = 14;
let feedAntall = 20;
const aapneKomm = new Set();
const TOMMEL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11v9H4v-9zM7 11l4-7c1.7 0 2.6 1.2 2.2 2.8L12.6 10H18a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/></svg>`;
const BOBLE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>`;

// Alle sine økter de siste dagene, nyeste først. Skjulte deltakere vises ikke (unntatt for seg selv).
function feedOkter() {
  if (S.skjermet) return S.feed;
  const fra = leggTil(IDAG, -FEED_DAGER);
  return S.okter.filter(o => o.dato >= fra && o.dato <= IDAG && (o.pid === S.uid || synligFor(person(o.pid))))
    .sort((a, b) => b.t0 - a.t0);
}

const fornavn = pid => (person(pid)?.navn || "Ukjent").split(/\s+/)[0];
function hvemHeier(sett) {
  const navn = [...sett].sort((a, b) => (b === S.uid) - (a === S.uid)).map(pid => pid === S.uid ? "Du" : fornavn(pid));
  if (!navn.length) return "";
  if (navn.length <= 2) return navn.join(" og ") + " heier";
  return `${navn.slice(0, 2).join(", ")} og ${navn.length - 2} til heier`;
}

function feedPost(o) {
  const p = person(o.pid) || { navn: "Ukjent" };
  const t = S.TYPE[o.type] || { navn: o.type, kort: "?", gruppe: "friluft" };
  const egen = o.pid === S.uid;
  const heia = S.heia.get(o.id) || new Set(), komm = S.komm.get(o.id) || [];
  const harHeiet = heia.has(S.uid);
  const kommHtml = komm.map(k => `<li><b>${esc(k.pid === S.uid ? "Du" : person(k.pid)?.navn || "Ukjent")}</b> ${esc(k.tekst)}${k.pid === S.uid || kanModerere()
    ? ` <button type="button" class="lenkeknapp slett-komm" data-komm="${k.id}" aria-label="Slett kommentaren">Slett</button>` : ""}</li>`).join("");
  return `<article class="feed-post" data-id="${o.id}">
    <div class="feed-topp"><span class="feed-avatar" aria-hidden="true">${esc(initialer(p.navn))}</span>
      <div style="min-width:0"><b>${esc(egen ? "Du" : p.navn)}</b>${eksternMerke(p)}
      <span class="okt-meta" style="display:block">${esc(pentDato(o.dato))}</span></div></div>
    <div class="feed-okt"><span class="okt-ikon" style="background:color-mix(in srgb, ${GRUPPEFARGE[t.gruppe]} 16%, transparent);color:${GRUPPEFARGE[t.gruppe]}">${esc(t.kort)}</span>
      <span><span class="okt-navn">${esc(t.navn)}</span> <span class="tall">· ${tid(o.min)}${o.km ? " · " + kmTekst(o.km) : ""}</span></span></div>
    ${o.notat ? `<p class="feed-tekst">${esc(o.notat)}</p>` : ""}
    ${S.feedOk ? `<div class="feed-handlinger">
      ${egen ? `<span class="heia-antall" aria-label="${heia.size} heiarop">${TOMMEL}<span class="tall">${heia.size}</span></span>`
        : `<button type="button" class="heia" aria-pressed="${harHeiet}" aria-label="${harHeiet ? "Fjern heiarop" : "Gi heiarop"}">${TOMMEL}<span class="tall">${heia.size || ""}</span></button>`}
      <button type="button" class="kommknapp" aria-expanded="${aapneKomm.has(o.id)}" aria-label="Kommenter">${BOBLE}<span class="tall">${komm.length || ""}</span></button>
      <span class="dempet liten heiere">${esc(hvemHeier(heia))}</span></div>
    ${kommHtml ? `<ul class="feed-kommentarer">${kommHtml}</ul>` : ""}
    ${aapneKomm.has(o.id) ? `<form class="kommskjema"><input type="text" maxlength="200" required aria-label="Skriv en kommentar" placeholder="Skriv et heiarop …"><button type="submit" class="knapp">Send</button></form>` : ""}` : ""}
  </article>`;
}

function feedKortHtml() {
  return `<section class="kort feed"><div class="kort-tittel"><h2>Aktivitet i gjengen</h2><span class="dempet liten">Siste ${FEED_DAGER} dager</span></div>
    <div id="feed-liste"></div></section>`;
}

function tegnFeed() {
  const boks = $("#feed-liste"); if (!boks) return;
  const alle = feedOkter(), viste = alle.slice(0, feedAntall);
  boks.innerHTML = viste.length ? viste.map(feedPost).join("") + (alle.length > viste.length ? `<button type="button" class="knapp sek" id="feed-flere">Vis flere</button>` : "")
    : `<p class="dempet">Ingen økter de siste ${FEED_DAGER} dagene ennå.</p>`;
  $("#feed-flere")?.addEventListener("click", () => { feedAntall += 20; tegnFeed(); });
}

function kobleFeed() {
  const boks = $("#feed-liste"); if (!boks) return;
  boks.addEventListener("click", async e => {
    const post = e.target.closest(".feed-post"); if (!post) return;
    const id = Number(post.dataset.id);
    if (e.target.closest(".heia")) {
      const sett = S.heia.get(id) || new Set(), harHeiet = sett.has(S.uid);
      const { error } = harHeiet
        ? await sb.from("heiarop").delete().eq("aktivitet_id", id).eq("deltaker_id", S.uid)
        : await sb.from("heiarop").insert({ aktivitet_id: id, deltaker_id: S.uid });
      if (error && !/duplicate key/i.test(error.message)) return visToast(norskFeil(error));
      harHeiet ? sett.delete(S.uid) : sett.add(S.uid);
      S.heia.set(id, sett); tegnFeed();
    } else if (e.target.closest(".kommknapp")) {
      aapneKomm.has(id) ? aapneKomm.delete(id) : aapneKomm.add(id);
      tegnFeed();
      boks.querySelector(`.feed-post[data-id="${id}"] .kommskjema input`)?.focus();
    } else if (e.target.closest(".slett-komm")) {
      const kid = Number(e.target.closest(".slett-komm").dataset.komm);
      const { data, error } = await sb.from("kommentarer").delete().eq("id", kid).select("id");
      if (error) return visToast(norskFeil(error));
      if (!data.length) return visToast("Du kan bare slette dine egne kommentarer.");
      S.komm.set(id, (S.komm.get(id) || []).filter(k => k.id !== kid)); tegnFeed();
    }
  });
  boks.addEventListener("submit", async e => {
    e.preventDefault();
    const post = e.target.closest(".feed-post"), id = Number(post.dataset.id);
    const felt = e.target.querySelector("input"), tekst = felt.value.trim();
    if (!tekst) return;
    const knapp = e.target.querySelector("button"); knapp.disabled = true;
    const { data, error } = await sb.from("kommentarer").insert({ aktivitet_id: id, deltaker_id: S.uid, tekst }).select("id, opprettet").single();
    knapp.disabled = false;
    if (error) return visToast(norskFeil(error));
    if (!S.komm.has(id)) S.komm.set(id, []);
    S.komm.get(id).push({ id: data.id, pid: S.uid, tekst, tid: data.opprettet });
    aapneKomm.delete(id); tegnFeed();
  });
}

// ---------------------------------------------------------------------
// Registrer / endre økt
// ---------------------------------------------------------------------
// Aktivitetsvalget viser de fem vanligste først. Resten ligger under «Mer».
// Har deltakeren registrert få ulike aktiviteter, fylles det på med standardvalgene.
const STANDARDTYPER = ["sykkel", "gatur", "styrke", "golf", "lop"];
const ANTALL_VANLIGE = 5;
function vanligsteForst(typer, okter) {
  const antall = new Map();
  for (const o of okter) antall.set(o.type, (antall.get(o.type) || 0) + 1);
  const standard = t => { const i = STANDARDTYPER.indexOf(t.kode); return i < 0 ? STANDARDTYPER.length : i; };
  return typer.slice().sort((a, b) => (antall.get(b.kode) || 0) - (antall.get(a.kode) || 0) || standard(a) - standard(b));
}

// Tegner aktivitetsvalget i #typevalg. hentTyper gir typene med de vanligste først.
function kobleTypevalg(hentTyper, valgt, vedValg) {
  const boks = $("#typevalg");
  let aapen = false, valgtSelv = !!valgt;
  const tegn = () => {
    const typer = hentTyper();
    if (!valgtSelv) valgt = typer[0]?.kode;
    const synlige = typer.slice(0, ANTALL_VANLIGE);
    // Et valg fra «Mer» tar den siste av de fem plassene, så det alltid synes.
    if (!synlige.some(t => t.kode === valgt)) synlige[synlige.length - 1] = typer.find(t => t.kode === valgt);
    const resten = typer.filter(t => !synlige.includes(t));
    const rute = t => `<label><input type="radio" name="type" value="${esc(t.kode)}" ${t.kode === valgt ? "checked" : ""}><span class="okt-ikon" style="width:30px;height:30px;font-size:.7rem;background:color-mix(in srgb, ${GRUPPEFARGE[t.gruppe]} 16%, transparent);color:${GRUPPEFARGE[t.gruppe]}">${esc(t.kort)}</span>${esc(t.navn)}</label>`;
    boks.innerHTML = `<legend>Aktivitet</legend>${synlige.map(rute).join("")}
      ${resten.length ? `<button type="button" class="typemer" aria-expanded="${aapen}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>${aapen ? "Skjul" : "Mer"}</button>` : ""}
      ${aapen ? resten.map(rute).join("") : ""}`;
  };
  boks.addEventListener("click", e => {
    if (e.target.closest(".typemer")) { aapen = !aapen; tegn(); boks.querySelector(".typemer").focus(); return; }
    // Trykk på en rute mens «Mer» er åpen: velg den og lukk. Piltastene treffer selve
    // radioknappen, og da blir listen stående åpen så man kan bla videre.
    const rute = e.target.closest("label");
    if (!aapen || !rute || e.target.matches("input")) return;
    e.preventDefault();
    valgt = rute.querySelector("input").value; valgtSelv = true; aapen = false;
    tegn(); boks.querySelector("input:checked").focus(); vedValg();
  });
  boks.addEventListener("change", e => { valgt = e.target.value; valgtSelv = true; });
  tegn();
  return tegn;
}

function visRegistrer() {
  const o = redigerId ? S.okter.find(x => x.id === redigerId) : null;
  const kanAlle = kanModerere();   // admin og moderator: alle deltakere, uten frist
  let pid = o ? o.pid : regFor || S.uid;   // hvem økten gjelder (admin og moderator kan velge andre)
  const naa = new Date();
  const v = o || { type: null, dato: IDAG, start: `${pad(naa.getHours())}:${pad(naa.getMinutes())}`, min: 30, km: null, rv: false, sm: false, notat: "" };
  const datoer = Array.from({ length: fristDager() + 1 }, (_, n) => leggTil(IDAG, -n));
  if (o && !datoer.includes(o.dato)) datoer.push(o.dato);
  const tidligst = `${Number(AARSTART.slice(0, 4)) - 1}-01-01`;   // fanger opp feil årstall når fristen ikke gjelder
  const personer = S.personer.slice().sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  const typer = S.typer.filter(t => t.aktiv || t.kode === v.type);

  $("#innhold").innerHTML = `
    <form class="kort" id="oktskjema" novalidate>
      ${kanAlle && !o ? `<div class="felt"><label for="f-deltaker">Registrer for</label>
        <select id="f-deltaker"><option value="${esc(S.uid)}">Meg selv</option>${personer.filter(p => p.id !== S.uid).map(p => `<option value="${esc(p.id)}" ${p.id === pid ? "selected" : ""}>${esc(p.navn)}</option>`).join("")}</select></div>` : ""}
      ${o && pid !== S.uid ? `<p style="margin:0">Økten tilhører <b>${esc(person(pid)?.navn || "Ukjent")}</b>.</p>` : ""}
      <fieldset class="typevalg" id="typevalg"></fieldset>
      <fieldset class="felt" style="border:0;padding:0;margin:0"><legend>Dato</legend>
        <div class="datovalg">${datoer.map(d => `<label><input type="radio" name="dato" value="${d}" ${d === v.dato ? "checked" : ""}>${esc(pentDato(d))}</label>`).join("")}${kanAlle ? `<label><input type="radio" name="dato" value="annen">Annen dato</label>` : ""}</div>
        ${kanAlle ? `<div class="felt" id="annendato" hidden><label for="f-dato">Velg dato</label><input id="f-dato" type="date" min="${tidligst}" max="${IDAG}"></div>` : ""}
        <span class="dempet liten">${kanAlle ? `Fristen på ${fristDager()} dager gjelder ikke for deg som ${rollenavn()}.` : `Du kan registrere og endre økter inntil ${fristDager()} dager tilbake.`}</span>
      </fieldset>
      <div class="rad2">
        <div class="felt"><label for="f-start">Starttid</label><input id="f-start" type="time" value="${esc(v.start)}" required></div>
        <div class="felt"><label for="f-min">Varighet (min)</label><input id="f-min" type="number" inputmode="numeric" min="1" max="1440" step="1" value="${v.min}" required></div>
      </div>
      <div class="felt"><label for="f-km">Distanse (km, valgfri)</label><input id="f-km" type="number" inputmode="decimal" min="0" step="0.1" value="${v.km ?? ""}" placeholder="F.eks. 5,2"></div>
      <div class="felt"><label for="f-notat">Beskrivelse (valgfri)</label><input id="f-notat" type="text" maxlength="200" autocomplete="off" value="${esc(v.notat || "")}" placeholder="F.eks. Morgentur rundt vannet"></div>
      <label class="bryter" for="f-rv"><span>Aktiv reisevei<small>Til eller fra jobb, kunde, butikk eller trening</small></span><input id="f-rv" type="checkbox" ${v.rv ? "checked" : ""}></label>
      <label class="bryter" for="f-sm"><span>Sammen med noen<small>Kollega, partner, eller et gående møte</small></span><input id="f-sm" type="checkbox" ${v.sm ? "checked" : ""}></label>
      <div class="forhand" id="forhand" aria-live="polite"></div>
      <p class="feilmelding" id="feil" hidden></p>
      <div class="knapper">
        <button type="submit" class="knapp">${o ? "Lagre endringer" : "Lagre økt"}</button>
        ${o ? `<button type="button" class="knapp fare" id="slett">Slett økt</button><div id="bekreftboks"></div>` : ""}
        <button type="button" class="knapp sek" id="avbryt">Avbryt</button>
      </div>
      ${o && o.kilde === "strava" ? `<p class="dempet liten">Økten kom fra Strava. Endringene dine blir ikke overskrevet ved neste import.</p>` : ""}
    </form>
    ${kanAlle && !o ? `<div id="deltakerokter"></div>` : ""}`;

  const skjema = $("#oktskjema");
  // Teller øktene til den det registreres for, både manuelle og fra Strava.
  const tegnTyper = kobleTypevalg(() => vanligsteForst(typer, gyldige(S.okter.filter(x => x.pid === pid))), v.type, () => oppdaterForhand());
  const valgtDato = () => {
    const d = skjema.querySelector("input[name=dato]:checked")?.value || IDAG;
    return d === "annen" ? $("#f-dato").value : d;
  };
  const les = () => ({
    type: skjema.querySelector("input[name=type]:checked")?.value,
    dato: valgtDato(),
    start: $("#f-start").value || "12:00",
    min: Math.round(Number($("#f-min").value)),
    km: $("#f-km").value === "" ? null : Math.round(Number(String($("#f-km").value).replace(",", ".")) * 10) / 10,
    rv: $("#f-rv").checked, sm: $("#f-sm").checked,
    notat: $("#f-notat").value.trim().slice(0, 200),
  });
  const dagPoeng = liste => (dagspoeng(liste, false).get(pid + "|" + liste[0]?.dato) || { poeng: 0, min: 0 });
  const oppdaterForhand = () => {
    const ny = les();
    const andre = gyldige(S.okter).filter(x => x.pid === pid && x.dato === ny.dato && x.id !== redigerId);
    const fr = andre.length ? dagPoeng(andre).poeng : 0;
    const etter = dagspoeng(andre.concat([{ ...ny, pid }]), false).get(pid + "|" + ny.dato);
    let tekst;
    if (!ny.dato) tekst = "Velg en dato.";
    else if (!iAksjon(ny.dato) && ny.dato < AARSTART) tekst = "Dagen er i fjor, så økten lagres, men teller ikke i årets lister.";
    else if (!iAksjon(ny.dato)) tekst = "Dagen er utenfor aksjonen, så økten teller bare i helårslistene.";
    else if (!(ny.min >= S.regler.min_okt_min)) tekst = `Økter under ${S.regler.min_okt_min} minutter gir ikke poeng.`;
    else { const pe = etter ? etter.poeng : 0;
      tekst = `${esc(pentDato(ny.dato))}: <b class="tall">${fr} → ${pe}</b> poeng${pe > fr ? ` <span style="color:var(--god);font-weight:600">(+${pe - fr})</span>` : ""}<br><span class="dempet liten">${tid(etter ? etter.min : 0)} aktiv tid denne dagen</span>`;
      if (!S.pameldt.has(pid)) tekst += `<br><span class="liten">${pid === S.uid ? "Meld deg på aksjonen på Hjem for at poengene skal telle." : `${esc(person(pid)?.navn)} er ikke påmeldt aksjonen, så poengene teller ikke ennå.`}</span>`; }
    $("#forhand").innerHTML = tekst;
  };
  // En annen deltaker er valgt: vis øktene til personen, så man ser
  // hva som alt er registrert og kan rette dem.
  const visDeltakerokter = () => {
    const boks = $("#deltakerokter"); if (!boks) return;
    if (pid === S.uid) { boks.innerHTML = ""; return; }
    const siste = S.okter.filter(x => x.pid === pid).sort((a, b) => b.t0 - a.t0).slice(0, 10);
    boks.innerHTML = `<section class="kort"><div class="kort-tittel"><h2>Siste økter for ${esc(person(pid)?.navn)}</h2><span class="dempet liten">Trykk for å endre</span></div>
      <div class="okter">${siste.map(oktRad).join("") || `<p class="dempet">Ingen økter ennå.</p>`}</div></section>`;
    boks.querySelectorAll(".okt[data-id]").forEach(b => b.addEventListener("click", () => visSide("registrer", { rediger: Number(b.dataset.id) })));
  };
  // Etter lagring: egne økter vises på Hjem, andres i listen under skjemaet.
  const tilbake = () => pid === S.uid ? oppdater("hjem") : oppdater("registrer", { deltaker: pid });
  $("#f-deltaker")?.addEventListener("change", e => { pid = e.target.value; tegnTyper(); visDeltakerokter(); });
  skjema.addEventListener("change", e => {
    if (e.target.name !== "dato" || !$("#annendato")) return;
    $("#annendato").hidden = e.target.value !== "annen";
  });
  visDeltakerokter();
  skjema.addEventListener("input", oppdaterForhand);
  skjema.addEventListener("change", oppdaterForhand);
  oppdaterForhand();

  skjema.addEventListener("submit", async e => {
    e.preventDefault();
    const ny = les(), feil = $("#feil"), knapp = skjema.querySelector("button[type=submit]");
    const visFeil = t => { feil.textContent = t; feil.hidden = false; };
    if (!ny.type) return visFeil("Velg en aktivitet.");
    if (!ny.dato) return visFeil("Velg en dato.");
    if (kanAlle && ny.dato > IDAG) return visFeil("Datoen kan ikke være fram i tid.");
    if (kanAlle && ny.dato < tidligst) return visFeil(`Datoen kan ikke være før ${langDato(tidligst)} ${tidligst.slice(0, 4)}.`);
    if (!Number.isFinite(ny.min) || ny.min < 1 || ny.min > 1440) return visFeil("Skriv inn varighet i minutter, mellom 1 og 1440.");
    if (ny.km !== null && (!Number.isFinite(ny.km) || ny.km < 0)) return visFeil("Distansen må være et tall, for eksempel 5,2.");
    const [y, m, d] = ny.dato.split("-").map(Number), [hh, mm] = ny.start.split(":").map(Number);
    const rad = { type_kode: ny.type, start: new Date(y, m - 1, d, hh, mm).toISOString(), varighet_min: ny.min, distanse_km: ny.km, aktiv_reisevei: ny.rv, sammen: ny.sm, notat: ny.notat || null };
    const fr = dagPoeng(gyldige(S.okter).filter(x => x.pid === pid && x.dato === ny.dato)).poeng;
    knapp.disabled = true; knapp.textContent = "Lagrer …";
    const { error } = o
      ? await sb.from("aktiviteter").update(rad).eq("id", o.id)
      : await sb.from("aktiviteter").insert({ ...rad, deltaker_id: pid, kilde: "manuell" });
    if (error) { knapp.disabled = false; knapp.textContent = o ? "Lagre endringer" : "Lagre økt"; return visFeil(norskFeil(error)); }
    await tilbake();
    const etter = dagPoeng(gyldige(S.okter).filter(x => x.pid === pid && x.dato === ny.dato)).poeng;
    const lagret = pid === S.uid ? "Økt lagret" : `Økt lagret for ${person(pid)?.navn}`;
    visToast(o ? "Endringen er lagret" : etter > fr ? `${lagret} · +${etter - fr} poeng` : lagret);
  });
  $("#avbryt").addEventListener("click", () => o && pid !== S.uid ? visSide("registrer", { deltaker: pid }) : visSide("hjem"));
  if (o) $("#slett").addEventListener("click", () => {
    $("#bekreftboks").innerHTML = `<div class="bekreft"><span>Vil du slette økten? Dette kan ikke angres.</span><button type="button" class="knapp fare" id="jaslett">Ja, slett</button></div>`;
    $("#jaslett").addEventListener("click", async () => {
      const { error } = await sb.from("aktiviteter").delete().eq("id", o.id);
      if (error) return visToast(norskFeil(error));
      await tilbake(); visToast("Økten er slettet");
    });
  });
}

// ---------------------------------------------------------------------
// Lag
// ---------------------------------------------------------------------
function visLag() {
  if (!S.aksjon) { $("#innhold").innerHTML = `<section class="kort"><h2>Ingen aksjon</h2><p class="dempet">Lag lages per aksjon. Admin må opprette en aksjon først.</p></section>`; return; }
  const lag = lagresultat();
  const maks = Math.max(...lag.map(l => l.snitt), 1);
  const mittId = S.lagAv.get(S.uid);
  const mitt = lag.find(l => l.id === mittId);
  const maksStr = S.regler.lag?.maks ?? 6;
  const byttefrist = leggTil(S.aksjon.startdato, S.regler.lagbytte_dager ?? 7);
  const kanBytte = IDAG < byttefrist || kanModerere();
  const antallI = id => [...S.lagAv.values()].filter(v => v === id).length
    + S.skjulteBidrag.filter(b => b.lag_id === id).reduce((n, b) => n + b.antall, 0);
  // «Nytt lag» i lagkonkurransen: for alle som er på et lag (mens lagbytte er åpent), og alltid for admin og moderator.
  const visNyttLag = (mitt && kanBytte) || kanModerere();

  let html = "";
  if (mitt) {
    html += `<section class="kort"><div class="kort-tittel"><h2>${esc(mitt.navn)}</h2><span class="dempet liten">Ditt lag</span></div>
      <ol class="rangering mittlag">${mitt.medlemmer.slice().sort((a, b) => b.poeng - a.poeng).map(r => `
        <li class="${r.p.id === S.uid ? "meg" : ""}"><span style="min-width:0"><span class="navn" style="display:block">${esc(r.p.navn)}${eksternMerke(r.p)}</span></span><span class="verdi tall">${r.poeng}<small>poeng</small></span></li>`).join("")}</ol>
      ${kanBytte ? `<button type="button" class="lenkeknapp" id="forlat" style="margin-top:8px">Forlat laget</button>` : ""}</section>`;
  } else {
    html += `<section class="kort infokort"><h2>Du er ikke på et lag ennå</h2>
      <p class="liten" style="margin:6px 0 12px">Lag har ${S.regler.lag?.min ?? 3}–${maksStr} deltakere. Bli med i et lag under, eller lag ditt eget og få kollegaer til å bli med.</p>
      <form id="nyttlag" class="rad-knapper" novalidate><input type="text" id="lagnavn" placeholder="Navn på laget" aria-label="Navn på laget" style="flex:2 1 180px">
      <button type="submit" class="knapp">Lag nytt lag</button></form></section>`;
  }
  html += `<section class="kort"><div class="kort-tittel"><h2>Lagkonkurransen</h2><span class="dempet liten">Snittpoeng per deltaker</span></div>
    ${lag.length ? `<ol class="rangering">${lag.map((l, i) => { const n = antallI(l.id);
      const kanBli = l.id !== mittId && n < maksStr && kanBytte;
      return `<li class="${l.id === mittId ? "meg" : ""}"><span class="plass p${i + 1} tall">${i + 1}</span>
        <span style="min-width:0"><span class="navn" style="display:block">${esc(l.navn)}</span>
          <span class="under">${n} av ${maksStr} · ${l.sum} poeng totalt${kanBli ? ` · <button type="button" class="lenkeknapp" data-bli="${l.id}" style="font-size:inherit;padding:0">${mittId ? "Bytt hit" : "Bli med"}</button>` : ""}</span>
          <span class="lagstolpe" style="display:block"><i style="width:${l.snitt / maks * 100}%"></i></span></span>
        <span class="verdi tall">${l.snitt.toLocaleString("nb-NO", { maximumFractionDigits: 1 })}<small>snitt</small></span></li>`; }).join("")}</ol>`
      : `<p class="dempet">Ingen lag ennå. Bli den første!</p>`}
    ${visNyttLag ? `<div class="nyttlag-boks">
      <button type="button" class="lenkeknapp" id="visnyttlag" aria-expanded="false" aria-controls="nyttlag-ekstra">+ Nytt lag</button>
      <form id="nyttlag-ekstra" class="nyttlag-skjema" hidden novalidate>
        <div class="rad-knapper"><input type="text" id="lagnavn-ekstra" placeholder="Navn på laget" aria-label="Navn på det nye laget" style="flex:2 1 180px">
        <button type="submit" class="knapp sek">Opprett lag</button></div>
        ${kanModerere() ? `<label class="valgrad"><input type="checkbox" id="lagbli-ekstra" ${mittId ? "" : "checked"}> Bli med på laget selv</label>
        <span class="dempet liten">Som ${rollenavn()} kan du opprette tomme lag som andre kan bli med i.</span>`
        : `<span class="dempet liten">Du flyttes over til det nye laget${mitt ? ` og forlater ${esc(mitt.navn)}` : ""}.</span>`}
      </form></div>` : ""}
    <p class="dempet liten" style="margin:12px 0 0">Lagpoeng = sum av poengene delt på antall deltakere, men aldri på færre enn ${S.regler.lag?.min_deler ?? 3}. ${kanBytte ? `Lagbytte er mulig til ${esc(langDato(leggTil(byttefrist, -1)))}.` : "Fristen for lagbytte er ute."}</p></section>`;
  $("#innhold").innerHTML = html;

  async function opprettLag(navn, bliMed) {
    if (!navn) return visToast("Gi laget et navn.");
    const { data, error } = await sb.from("lag").insert({ aksjon_id: S.aksjon.id, navn, opprettet_av: S.uid }).select("id").single();
    if (error) return visToast(/duplicate/i.test(error.message) ? "Det finnes allerede et lag med det navnet." : norskFeil(error));
    if (bliMed) {
      const r = mittId
        ? await sb.from("lagmedlemmer").update({ lag_id: data.id }).eq("aksjon_id", S.aksjon.id).eq("deltaker_id", S.uid)
        : await sb.from("lagmedlemmer").insert({ aksjon_id: S.aksjon.id, deltaker_id: S.uid, lag_id: data.id });
      if (r.error) { visToast(norskFeil(r.error)); return oppdater("lag"); }
    }
    visToast(bliMed ? `Laget ${navn} er laget, og du er med` : `Laget ${navn} er laget`); oppdater("lag");
  }
  $("#nyttlag")?.addEventListener("submit", e => { e.preventDefault(); opprettLag($("#lagnavn").value.trim(), true); });
  $("#visnyttlag")?.addEventListener("click", () => {
    const f = $("#nyttlag-ekstra"); f.hidden = !f.hidden;
    $("#visnyttlag").setAttribute("aria-expanded", String(!f.hidden));
    if (!f.hidden) $("#lagnavn-ekstra").focus();
  });
  $("#nyttlag-ekstra")?.addEventListener("submit", e => {
    e.preventDefault();
    const bliMed = kanModerere() ? $("#lagbli-ekstra").checked : true;
    opprettLag($("#lagnavn-ekstra").value.trim(), bliMed);
  });
  document.querySelectorAll("[data-bli]").forEach(b => b.addEventListener("click", async () => {
    const lagId = Number(b.dataset.bli);
    const { error } = mittId
      ? await sb.from("lagmedlemmer").update({ lag_id: lagId }).eq("aksjon_id", S.aksjon.id).eq("deltaker_id", S.uid)
      : await sb.from("lagmedlemmer").insert({ aksjon_id: S.aksjon.id, deltaker_id: S.uid, lag_id: lagId });
    if (error) return visToast(norskFeil(error));
    visToast("Du er med på laget!"); oppdater("lag");
  }));
  $("#forlat")?.addEventListener("click", async () => {
    const { error } = await sb.from("lagmedlemmer").delete().eq("aksjon_id", S.aksjon.id).eq("deltaker_id", S.uid);
    if (error) return visToast(norskFeil(error));
    visToast("Du har forlatt laget"); oppdater("lag");
  });
}

// ---------------------------------------------------------------------
// Lister
// ---------------------------------------------------------------------
const KATEGORIER = [
  { id: "poeng", navn: "Aksjonspoeng", verdi: r => r.poeng, vis: r => r.poeng, enhet: "poeng" },
  { id: "min", navn: "Mest tid", verdi: r => r.min, vis: r => timer(r.min), enhet: "" },
  { id: "dager", navn: "Aktive dager", verdi: r => r.aktiveDager, vis: r => r.aktiveDager, enhet: "dager" },
  { id: "fots", navn: "Km til fots", verdi: r => r.kmFots, vis: r => kmTekst(r.kmFots), enhet: "" },
  { id: "sykkel", navn: "Km sykkel", verdi: r => r.kmSykkel, vis: r => kmTekst(r.kmSykkel), enhet: "" },
  { id: "ski", navn: "Km ski", verdi: r => r.kmSki, vis: r => kmTekst(r.kmSki), enhet: "" },
  { id: "variasjon", navn: "Mest variert", verdi: r => r.variasjon, vis: r => r.variasjon, enhet: "typer" },
  { id: "rekke", navn: "Lengste rekke", verdi: r => r.rekke, vis: r => r.rekke, enhet: "dager" },
  { id: "rv", navn: "Aktive reiseveier", verdi: r => r.reiseveier, vis: r => r.reiseveier, enhet: "turer" },
];
const KAT_INFO = {
  poeng: "Takstgruppen Sprekeste: flest aksjonspoeng, ved likt avgjør mest tid.",
  min: "Hovedlisten. Avgjør årets beste kvinne og mann.",
  dager: "Dager med minst 30 minutter aktivitet.",
  fots: "Gåtur, løp og fjelltur.", sykkel: "Sykkel og el-sykkel.", ski: "Alle skityper.",
  variasjon: "Antall aktivitetstyper med minst 2 timer.", rekke: "Flest dager på rad med minst 30 minutter.", rv: "Antall registrerte aktive reiseveier.",
};
function visLister() { tegnLister({ valg: listeValg, info: KAT_INFO, tegn: visLister }); }

// Felles for Lister og Internt. «med» velger hvem som er med i listen.
function tegnLister({ valg, info, tegn, med = () => true, topp = "", bunn = "" }) {
  const kat = KATEGORIER.find(k => k.id === valg.kategori);
  if (!S.aksjon && valg.periode === "aksjon") valg.periode = "aar";
  const fra = valg.periode === "aksjon" ? S.aksjon.startdato : valg.periode === "maned" ? IDAG.slice(0, 8) + "01" : AARSTART;
  const til = valg.periode === "aksjon" ? (S.aksjon.sluttdato < IDAG ? S.aksjon.sluttdato : IDAG) : IDAG;
  let rader = (S.skjermet ? listerader(valg.periode) : toppliste(fra, til)).filter(r => med(r.p) && synligFor(r.p));
  // Listene for kvinner og menn viser kjønn, så bare admin og moderator har dem.
  const visKjonn = !S.skjermet || kanModerere();
  if (!visKjonn) valg.kjonn = "alle";
  if (valg.kjonn !== "alle") rader = rader.filter(r => r.p.kjonn === valg.kjonn);
  rader = rader.filter(r => kat.verdi(r) > 0 || r.p.id === S.uid);
  rader.sort((a, b) => kat.verdi(b) - kat.verdi(a) || b.min - a.min);
  let plass = 0, forrige = null;
  rader.forEach((r, i) => { const v = kat.verdi(r); if (v !== forrige) plass = i + 1; r.plass = plass; forrige = v; });
  const lagnavn = pid => S.lag.find(l => l.id === S.lagAv.get(pid))?.navn || (S.personer.find(p => p.id === pid)?.firma ?? "");

  $("#innhold").innerHTML = `${topp}
    <div class="filtre">
      <div class="chips" role="group" aria-label="Liste">${KATEGORIER.map(k => `<button type="button" class="chip" data-kat="${k.id}" aria-pressed="${k.id === kat.id}">${k.navn}</button>`).join("")}</div>
      <div class="segment" role="group" aria-label="Periode">
        ${[["aksjon", "Aksjonen"], ["maned", "Denne måneden"], ["aar", "I år"]].filter(([id]) => id !== "aksjon" || S.aksjon).map(([id, n]) => `<button type="button" data-periode="${id}" aria-pressed="${valg.periode === id}">${n}</button>`).join("")}
      </div>
      ${visKjonn ? `<div class="segment" role="group" aria-label="Kjønn">
        ${[["alle", "Alle"], ["kvinne", "Kvinner"], ["mann", "Menn"]].map(([id, n]) => `<button type="button" data-kjonn="${id}" aria-pressed="${valg.kjonn === id}">${n}</button>`).join("")}
      </div>` : ""}
    </div>
    <section class="kort"><div class="kort-tittel"><h2>${kat.navn}</h2></div>
      <p class="dempet liten" style="margin:-4px 0 8px">${info[kat.id]}</p>
      ${rader.length ? `<ol class="rangering">${rader.map(r => `
        <li class="${r.p.id === S.uid ? "meg" : ""}"><span class="plass p${r.plass} tall">${r.plass}</span>
          <span class="navn">${esc(r.p.navn)}${eksternMerke(r.p)}${r.p.skjult ? ' <span class="under">(skjult for andre)</span>' : ""}<span class="under" style="display:block">${esc(lagnavn(r.p.id))}</span></span>
          <span class="verdi tall">${kat.vis(r)}${kat.enhet ? `<small>${kat.enhet}</small>` : ""}</span></li>`).join("")}</ol>`
        : `<p class="dempet">Ingen i listen ennå.${valg.kjonn !== "alle" ? " Kjønn er valgfritt, så bare de som har fylt det ut vises." : ""}</p>`}
    </section>${bunn}`;
  document.querySelectorAll("[data-kat]").forEach(b => b.addEventListener("click", () => { valg.kategori = b.dataset.kat; tegn(); }));
  document.querySelectorAll("[data-periode]").forEach(b => b.addEventListener("click", () => { valg.periode = b.dataset.periode; tegn(); }));
  document.querySelectorAll("[data-kjonn]").forEach(b => b.addEventListener("click", () => { valg.kjonn = b.dataset.kjonn; tegn(); }));
  $(`[data-kat="${kat.id}"]`).scrollIntoView({ block: "nearest", inline: "nearest" });
}

// ---------------------------------------------------------------------
// Internt: egen oversikt for dem admin har merket som interne.
// Bygger på samme økter og poeng som de felles listene.
// ---------------------------------------------------------------------
const INTERNT_INFO = {
  ...KAT_INFO,
  poeng: "Flest aksjonspoeng blant de interne. Ved likt avgjør mest tid.",
  min: "Samlet aktiv tid blant de interne.",
};
// Lagene med bare de interne medlemmene: samme regnemåte som Lagkonkurransen.
function interneLag() {
  const minDeler = S.regler.lag?.min_deler ?? 3;
  return lagresultat().map(l => {
    const m = l.medlemmer.filter(r => erIntern(r.p));
    const sk = l.skjulteInterne, antall = m.length + sk.antall;
    const sum = m.reduce((n, r) => n + r.poeng, sk.poeng), min = synligTid(m);
    return { ...l, medlemmer: m, antall, sum, min, snitt: sum / Math.max(antall, minDeler) };
  }).filter(l => l.antall).sort((a, b) => b.snitt - a.snitt || b.min - a.min);
}
function visInternt() {
  const interne = S.personer.filter(p => erIntern(p) && synligFor(p)), ider = new Set(interne.map(p => p.id));
  const uke = (S.skjermet ? S.feed : gyldige(S.okter)).filter(o => ider.has(o.pid) && o.dato >= MANDAG && o.dato <= IDAG && o.min >= 10);
  const lag = S.aksjon ? interneLag() : [];
  const maks = Math.max(...lag.map(l => l.snitt), 1);
  const topp = `<section class="nokkeltall" aria-label="De interne denne uka">
      <div><b class="tall">${interne.length}</b><span>interne</span></div>
      <div><b class="tall">${new Set(uke.map(o => o.pid)).size}</b><span>aktive denne uka</span></div>
      <div><b class="tall">${timer(uke.reduce((n, o) => n + o.min, 0))}</b><span>til sammen denne uka</span></div></section>`;
  const bunn = S.aksjon ? `<section class="kort interne-lag"><div class="kort-tittel"><h2>Lagene internt</h2><span class="dempet liten">${esc(S.aksjon.navn)}</span></div>
      <p class="dempet liten" style="margin:-4px 0 8px">Bare poengene til de interne på laget teller her. Delt på antall interne, men aldri på færre enn ${S.regler.lag?.min_deler ?? 3}.</p>
      ${lag.length ? `<ol class="rangering">${lag.map((l, i) => `<li class="${l.id === S.lagAv.get(S.uid) ? "meg" : ""}"><span class="plass p${i + 1} tall">${i + 1}</span>
        <span style="min-width:0"><span class="navn" style="display:block">${esc(l.navn)}</span><span class="under">${l.antall} ${l.antall === 1 ? "intern" : "interne"} · ${l.sum} poeng totalt</span>
          <span class="lagstolpe" style="display:block"><i style="width:${l.snitt / maks * 100}%"></i></span></span>
        <span class="verdi tall">${l.snitt.toLocaleString("nb-NO", { maximumFractionDigits: 1 })}<small>snitt</small></span></li>`).join("")}</ol>`
        : `<p class="dempet">Ingen interne er på et lag ennå.</p>`}</section>` : "";
  tegnLister({ valg: interntValg, info: INTERNT_INFO, tegn: visInternt, med: erIntern, topp, bunn });
}

// ---------------------------------------------------------------------
// Profil og admin
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// Info: hvordan appen virker (tallene hentes fra reglene, så teksten
// alltid stemmer med poengberegningen)
// ---------------------------------------------------------------------
// Personvern: hvem som svarer på spørsmål. Vises for alle deltakere.
const PERSONVERN = cfg.personvern || { ansvarlig: "Takstgruppen", kontakt: "Bjørnar O. Klinkenberg", epost: "bjornar@takstgruppen.as" };

// Teksten skal stemme med det appen faktisk gjør. Oppdater den når det endres
// hva som lagres, hvem som ser det, eller hvor databasen ligger.
function personvernHtml() {
  const kontakt = `<b>${esc(PERSONVERN.kontakt)}</b> på <a href="mailto:${esc(PERSONVERN.epost)}">${esc(PERSONVERN.epost)}</a>`;
  return `<section class="kort" id="personvern">
      <h2>Personvern</h2>
      <p class="dempet liten">${esc(PERSONVERN.ansvarlig)} er ansvarlig for opplysningene i appen. De brukes til å regne poeng, vise lag og lister, kåre vinnere og trekke premier.</p>
      <h3>Dette lagres om deg</h3>
      <ul class="punkter">
        <li><b>Profil:</b> navn, e-post, firma, om du er ansatt eller ekstern, og kjønn hvis du oppgir det.</li>
        <li><b>Økter:</b> aktivitet, dato, starttid, varighet, distanse, beskrivelse, og om økten var reisevei eller sammen med noen.</li>
        <li><b>Deltakelse:</b> påmelding, lag, tommel opp, kommentarer og ønsker på oppslagstavla. Ønsker vises med navnet ditt for alle innloggede, også om du har skjult deg i listene.</li>
        <li><b>Strava, hvis du kobler til:</b> Strava-id-en din og en nøkkel som lar appen hente nye økter. Kart, GPS-spor og puls lagres ikke. Gir du appen tilgang til private aktiviteter, blir også de hentet og vist her.</li>
      </ul>
      <h3>Hvem ser hva</h3>
      <ul class="punkter">
        ${S.skjermet
          ? `<li><b>Andre deltakere</b>, også eksterne partnere, ser navn, firma, lag, poeng og summene dine i listene.</li>
        <li><b>I «Aktivitet i gjengen»</b> ser de øktene dine fra de siste ${FEED_DAGER} dagene: aktivitet, dag, varighet, distanse og beskrivelse, med tommel opp og kommentarer. Klokkeslett, reisevei, «sammen» og Strava-koblingen vises ikke.</li>
        <li><b>Er dere begge interne</b>, ser dere også det om hverandre.</li>
        <li><b>Skjuler du deg</b> under Profil, vises du ikke i listene eller i aktiviteten på Hjem. Laget ditt ser fortsatt navnet og poengene dine. Kommenterer eller heier du på andres økter, vises navnet ditt der.</li>
        <li><b>E-posten, kjønnet og resten av øktene dine</b> er det bare du, admin og moderatorer som kan se.</li>`
          : `<li><b>Alle innloggede</b>, også eksterne partnere, ser navn, firma eller lag, økter, poeng, tommel opp og kommentarer. Har du oppgitt kjønn, vises du i listen for kvinner eller menn.</li>
        <li><b>Skjuler du deg</b> under Profil, vises du ikke i listene eller i aktiviteten på Hjem. Laget ditt ser deg fortsatt.</li>
        <li><b>E-posten din</b> vises ikke til andre i appen. Teknisk kan innloggede likevel hente ut e-post, profil og økter, også for dem som har skjult seg.</li>`}
        <li><b>Admin og moderatorer</b> kan registrere, rette og slette økter for alle. Admin ser også en logg over økter som er endret eller slettet.</li>
        <li><b>Passordet og Strava-nøkkelen</b> er ikke synlige for andre deltakere.</li>
      </ul>
      <h3>Hvor opplysningene ligger</h3>
      <p class="dempet liten">Databasen og innloggingen ligger hos Supabase, på servere i Irland. Nettsiden hentes fra GitHub, og skrifter og programkode fra Google og jsDelivr. De kan da se IP-adressen din. Appen har ingen reklame eller sporing, og nettleseren husker bare innloggingen og noen enkle valg.</p>
      <h3>Hvor lenge de lagres</h3>
      <p class="dempet liten">Opplysningene blir liggende til du eller admin sletter dem. Kobler du fra Strava, slettes nøkkelen, men øktene som er hentet blir liggende. Sletter du kontoen, forsvinner også øktene dine fra loggen over endrede og slettede økter. Ønsker på oppslagstavla blir stående uten navn.</p>
      <p class="dempet liten">Hver natt tas det en låst sikkerhetskopi av databasen. Den lagres i Google Drive, bak et passord, i 30 dager. Opplysninger du sletter, kan derfor ligge i en kopi i inntil 30 dager før de er helt borte.</p>
      <h3>Dine rettigheter</h3>
      <p class="dempet liten">Du kan slette kontoen og opplysningene dine selv, nederst under <b>Profil</b>. Du kan også be om innsyn, få en kopi, få feil rettet og protestere mot bruken. Ta kontakt med ${kontakt}. Du kan også klage til <a href="https://www.datatilsynet.no" target="_blank" rel="noopener">Datatilsynet</a>.</p>
    </section>`;
}

function visInfo() {
  const R = S.regler;
  const lag = R.lag || {}, trapp = R.tidstrapp, b = R.bonus || {};
  const merker = ukemerker(null);
  const steg = (nr, tittel, tekst) => `<li><span class="steg-nr tall">${nr}</span><span><b>${tittel}</b><span class="dempet">${tekst}</span></span></li>`;
  $("#innhold").innerHTML = `
    <section class="kort info-intro">
      <h2>Velkommen til Takstgruppen Aktiv</h2>
      <p>Appen er for alle ansatte i Takstgruppen som vil bevege seg mer, sammen. All aktivitet teller: gåtur, sykkel til jobben, styrke, ski, golf og mye mer. Du konkurrerer mot deg selv, med laget ditt og i felles lister.</p>
      <ol class="steg">
        ${steg(1, "Registrer øktene dine", "Manuelt med Registrer-knappen, eller automatisk fra Strava.")}
        ${steg(2, "Samle poeng i aksjonene", "Vår og høst er det aksjon i 6 uker. Da gir hver dag poeng.")}
        ${steg(3, "Spill på lag og klatre i listene", "Laget ditt konkurrerer mot de andre, og helårslistene teller hele året.")}
      </ol>
    </section>

    <section class="kort">
      <h2>Slik får du poeng</h2>
      <p class="dempet liten">Poeng gis per dag mens en aksjon pågår. All aktiv tid samme dag legges sammen, så to turer på 20 minutter teller som 40 minutter. Økter under ${R.min_okt_min} minutter teller ikke.</p>
      <table class="infotabell">
        <thead><tr><th>Aktiv tid samme dag</th><th>Poeng</th></tr></thead>
        <tbody>${trapp.map(([m, p]) => `<tr><td>Minst ${m} minutter</td><td class="tall">${p}</td></tr>`).join("")}</tbody>
      </table>
      <table class="infotabell">
        <thead><tr><th>Bonus</th><th>Poeng</th></tr></thead>
        <tbody>
          <tr><td>Aktiv reisevei<small>Til eller fra jobb, kunde, butikk eller trening for egen maskin</small></td><td class="tall">+${b.aktiv_reisevei ?? 1}</td></tr>
          <tr><td>Sammen med noen<small>Trening med kollega, venn eller familie, eller et gående møte</small></td><td class="tall">+${b.sammen ?? 1}</td></tr>
        </tbody>
      </table>
      <p class="info-maks"><b class="tall">Maks ${R.maks_dag} poeng per dag.</b> <span class="dempet">Tid gir opptil ${R.maks_basis}, bonusene resten.</span></p>
      <div class="eksempel"><span class="etikett">Eksempel</span>
        Du sykler 25 minutter til jobben og 25 minutter hjem, og går en lunsjtur på 20 minutter med en kollega. Det er 70 minutter (${Math.max(0, ...trapp.filter(([m]) => 70 >= m).map(([, p]) => p))} poeng) + aktiv reisevei (+${b.aktiv_reisevei ?? 1}) + sammen (+${b.sammen ?? 1}) = <b class="tall">${Math.min(R.maks_dag, Math.max(0, ...trapp.filter(([m]) => 70 >= m).map(([, p]) => p)) + (b.aktiv_reisevei ?? 1) + (b.sammen ?? 1))} poeng</b>.</div>
    </section>

    <section class="kort">
      <h2>Registrere økter</h2>
      <h3>Manuelt</h3>
      <p class="dempet liten">Trykk <b>Registrer</b>, velg aktivitet, dag, starttid og hvor mange minutter du holdt på. Aktivitetene du bruker mest, vises først, og resten ligger under <b>Mer</b>. Distanse er valgfritt, men trengs for kilometerlistene. Skriv gjerne en kort beskrivelse av økten. Kryss av for aktiv reisevei og sammen med noen hvis det passer. Du ser med en gang hvor mange poeng økten gir.</p>
      <p class="dempet liten">Du kan registrere økter inntil ${R.frist_dager} dager tilbake i tid. Trykk på en økt på Hjem for å endre eller slette den.</p>
      <h3>Fra Strava</h3>
      <p class="dempet liten">Gå til <b>Profil</b> og trykk <b>Connect with Strava</b>. Etter det kommer nye økter inn av seg selv, og du kan trykke <b>Hent nå</b> hvis du ikke vil vente. Bare aktivitetstype, tid, distanse og navnet på økten lagres, aldri kart, GPS-spor eller puls.</p>
      <p class="dempet liten">Strava-økter kan endres i appen, for eksempel for å krysse av for reisevei eller sammen. Har du registrert den samme økten både manuelt og via Strava, teller bare Strava-økten, så ingenting telles dobbelt.</p>
    </section>

    <section class="kort">
      <h2>Aksjoner</h2>
      <p class="dempet liten">Det er to aksjoner i året: en på våren fra midten av april og en på høsten fra midten av september. Hver varer i 6 uker. Meld deg på fra <b>Hjem</b> når aksjonen nærmer seg. Bare påmeldte får poeng, og bare dager i aksjonen gir poeng.</p>
      <ul class="punkter">
        <li><b>Takstgruppen Sprekeste:</b> de tre med flest aksjonspoeng får premie. Ved likt antall poeng vinner den med mest tid.</li>
        <li><b>Deltakerpremier:</b> trekkes blant alle påmeldte. Alle har lik sjanse, uansett hvor mange poeng de har.</li>
      </ul>
    </section>

    <section class="kort">
      <h2>Lag</h2>
      <p class="dempet liten">Et lag har ${lag.min ?? 3} til ${lag.maks ?? 6} deltakere. Bli med i et lag under <b>Lag</b>, eller lag ditt eget og få kollegaer til å bli med. Du kan bytte lag de første ${R.lagbytte_dager ?? 7} dagene av aksjonen.</p>
      <p class="dempet liten">Etter fristen kan admin eller en moderator flytte deg til et annet lag hvis det trengs.</p>
      <p class="dempet liten">Lagpoengene er summen av poengene til alle på laget, delt på antall deltakere, men aldri på færre enn ${lag.min_deler ?? 3}. Slik kan små og store lag konkurrere på like vilkår.</p>
    </section>

    <section class="kort">
      <h2>Aktivitet i gjengen</h2>
      <p class="dempet liten">På <b>Hjem</b> ser du øktene alle har registrert de siste 14 dagene, med beskrivelsen hvis de har skrevet en. Gi en tommel opp for å heie, eller trykk på snakkeboblen og skriv en kommentar. Du kan slette dine egne kommentarer.</p>
    </section>
${visTavleknapp() ? `
    <section class="kort">
      <h2>Oppslagstavle</h2>
      <p class="dempet liten">På <b>Oppslagstavle</b> ser du hva vi jobber med å forbedre i appen. Har du et ønske selv, kan du sende det inn der. På mobilen finner du tavla med knappen ved siden av i-knappen øverst.</p>
    </section>
` : ""}
    <section class="kort">
      <h2>Ukas merker</h2>
      <p class="dempet liten">Hver uke kan du samle merker i sølv og gull. Du finner dem i <b>Profil</b>. Merkene er til heder og ære og gir ikke poeng.</p>
      <table class="infotabell">
        <thead><tr><th>Merke</th><th>Sølv</th><th>Gull</th></tr></thead>
        <tbody>${merker.map(m => `<tr><td>${esc(m.navn)}<small>${esc(m.enhet.charAt(0).toUpperCase() + m.enhet.slice(1))} denne uken</small></td><td class="tall">${m.solv}</td><td class="tall">${m.gull}</td></tr>`).join("")}</tbody>
      </table>
    </section>

    <section class="kort">
      <h2>Lister</h2>
      <p class="dempet liten">Under <b>Lister</b> ser du hvem som er mest aktive, for aksjonen, denne måneden eller hele året. Alle økter teller i listene, også utenfor aksjonene.</p>
      <ul class="punkter">${KATEGORIER.map(k => `<li><b>${esc(k.navn)}:</b> ${esc(KAT_INFO[k.id] || "")}</li>`).join("")}</ul>
      <p class="dempet liten">Vil du ikke vises i listene, kan du skjule deg under <b>Profil</b>. Da vises heller ikke øktene dine i aktiviteten på Hjem. Poengene dine teller fortsatt for laget.</p>
    </section>

    <section class="kort">
      <h2>Appen på mobilen</h2>
      <p class="dempet liten">Legg appen på hjemskjermen, så åpner den som en vanlig app med Takstgruppen Aktiv-ikonet. På iPhone: åpne siden i Safari, trykk <b>Del</b> og velg <b>Legg til på Hjem-skjerm</b>. På Android: åpne siden i Chrome, trykk på menyen og velg <b>Legg til på startskjermen</b>.</p>
    </section>

    ${personvernHtml()}${kanModerere() ? `

    <section class="kort">
      <h2>For ${rollenavn()}</h2>
      ${S.meg?.er_admin ? `<p class="dempet liten">Under <b>Profil</b> kan du opprette, endre og slette aksjoner, flytte deltakere inn i, ut av og mellom lag, og merke alle som intern eller ekstern. Bare de interne ser fanen «Internt».</p>
      <p class="dempet liten">Under <b>Profil</b> kan du også velge moderatorer. De kan registrere, rette og slette økter for alle, flytte folk mellom lag, vurdere flaggede økter og slette kommentarer. De kan ikke endre aksjoner, gi tilgang til appen eller velge andre moderatorer.</p>`
      : `<p class="dempet liten">Under <b>Profil</b> kan du flytte deltakere inn i, ut av og mellom lag, og vurdere flaggede økter. Aksjoner, tilgang til appen og andre innstillinger er det admin som styrer.</p>`}
      <p class="dempet liten">Under <b>Registrer</b> kan du legge inn økter for alle deltakere, også etter at fristen på ${R.frist_dager} dager er ute. Velg deltakeren øverst og «Annen dato» for eldre økter. Øktene til deltakeren vises under skjemaet, og der kan du rette eller slette dem.</p>
      <p class="dempet liten">Fristen for lagbytte gjelder ikke for deg som ${rollenavn()}. Du kan også slette kommentarer i aktiviteten på Hjem.</p>
    </section>` : ""}`;
}

async function visProfil() {
  const meg = S.meg;
  const merker = ukemerker(S.uid);
  const lagnavn = S.lag.find(l => l.id === S.lagAv.get(S.uid))?.navn;
  $("#innhold").innerHTML = `
    <section class="kort"><div class="profilhode"><div class="avatar">${esc(initialer(meg.navn))}</div>
      <div style="min-width:0"><h2>${esc(meg.navn)}</h2>
        <div class="dempet liten">Deltakernr. <span class="tall">${meg.deltakernummer}</span>${{ intern: " · Intern", ekstern: " · Ekstern" }[person(S.uid)?.tilknytning] || ""}${lagnavn ? " · Lag " + esc(lagnavn) : ""}${meg.er_admin ? " · Admin" : erModerator() ? " · Moderator" : ""}</div>
        <div class="dempet liten">${esc(meg.epost)}</div></div></div></section>
    <section class="kort"><div class="kort-tittel"><h2>Ukas merker</h2><span class="dempet liten">Til heder og ære</span></div>
      <div class="merker">${merker.map(m => `<div class="merke"><span class="medalje ${m.niva || ""}">${m.niva === "gull" ? "Gull" : m.niva === "solv" ? "Sølv" : `<span class="tall">${m.ant}/${m.solv}</span>`}</span>
        <b>${m.navn}</b><span class="dempet"><span class="tall">${m.ant}</span> ${m.enhet}</span></div>`).join("")}</div></section>
    <section class="kort strava">${meg.strava_athlete_id
      ? `<div style="min-width:0"><h3>Strava</h3><div class="dempet liten">Koblet til. Nye økter kommer inn automatisk. <span id="strava-sist"></span></div></div>
        <span class="rad-knapper" style="flex:none;gap:14px"><button type="button" class="lenkeknapp" id="strava-hent">Hent nå</button><button type="button" class="lenkeknapp" id="strava-fra">Koble fra</button></span>`
      : `<div style="min-width:0"><h3>Strava</h3><div class="dempet liten">Hent øktene dine automatisk. Bare type, tid, distanse og navn lagres, ikke kart eller puls.</div></div>
        <button type="button" class="strava-knapp" id="strava" aria-label="Connect with Strava"><img src="bilder/strava-connect.svg" alt="Connect with Strava" width="193" height="39"></button>`}</section>
    <section class="kort"><div class="kort-tittel"><h2>Innstillinger</h2></div>
      <form id="profilskjema" style="gap:10px" novalidate>
        <div class="felt"><label for="p-navn">Navn</label><input id="p-navn" type="text" value="${esc(meg.navn)}"></div>
        <div class="felt"><label for="p-kjonn">Kjønn (valgfritt)</label>
          <select id="p-kjonn"><option value="">Vil ikke oppgi</option><option value="kvinne" ${meg.kjonn === "kvinne" ? "selected" : ""}>Kvinne</option><option value="mann" ${meg.kjonn === "mann" ? "selected" : ""}>Mann</option></select>
          <span class="dempet liten">Brukes bare til kåringen av årets beste kvinne og mann.${S.skjermet ? " Bare du, admin og moderatorer ser det." : ""}</span></div>
        <label class="bryter" for="p-skjult"><span>Skjul meg i listene<small>Poengene dine teller fortsatt for laget</small></span><input id="p-skjult" type="checkbox" ${meg.skjult_i_lister ? "checked" : ""}></label>
        <button type="submit" class="knapp sek">Lagre profil</button>
      </form></section>
    <div id="adminplass"></div>
    <button type="button" class="knapp sek" id="loggut">Logg ut</button>
    ${slettKontoHtml()}`;

  kobleStravaKnapper();
  kobleSlettKonto();
  $("#loggut").addEventListener("click", () => sb.auth.signOut());
  $("#profilskjema").addEventListener("submit", async e => {
    e.preventDefault();
    const navn = $("#p-navn").value.trim();
    if (!navn) return visToast("Navnet kan ikke være tomt.");
    const { error } = await sb.from("deltakere").update({ navn, kjonn: $("#p-kjonn").value || null, skjult_i_lister: $("#p-skjult").checked }).eq("id", S.uid);
    if (error) return visToast(norskFeil(error));
    await oppdater("profil"); visToast("Profilen er lagret");
  });
  if (meg.er_admin) {
    try { await visAdmin(); }
    catch (e) {
      console.error(e);
      $("#adminplass").innerHTML = `<section class="kort"><div class="kort-tittel"><h2>Admin</h2></div>
        <p class="feilmelding">Admin-verktøyene kunne ikke vises: ${esc(norskFeil(e))}</p></section>`;
    }
  } else if (erModerator()) {
    $("#adminplass").innerHTML = adminLagHtml() + flaggedeHtml();
    kobleAdminLag();
    kobleFlaggede();
  }
}

// ---------------------------------------------------------------------
// Slett egen konto. Databasen (slett_min_konto) sletter brukeren og alt som
// hører til, tømmer endringsloggen og stopper den eneste admin.
// ---------------------------------------------------------------------
function slettKontoHtml() {
  // Admin ser alle deltakerne, så listen viser om det finnes en admin til.
  const eneste = S.meg.er_admin && !S.personer.some(p => p.admin && p.id !== S.uid);
  return `<section class="kort" id="slettkonto"><h2>Slett kontoen min</h2>
      ${eneste ? `<p class="dempet liten">Du er den eneste admin, og kan derfor ikke slette kontoen din. Gjør en annen til admin først.</p>`
      : `<p class="dempet liten">Sletter brukeren din og alle opplysningene dine for godt.</p>
      <button type="button" class="knapp fare" id="slettkonto-start">Slett kontoen min</button><div id="slettkonto-boks"></div>`}</section>`;
}

function kobleSlettKonto() {
  $("#slettkonto-start")?.addEventListener("click", () => {
    const start = $("#slettkonto-start"), boks = $("#slettkonto-boks");
    start.hidden = true;
    boks.innerHTML = `<form class="bekreft" id="slettkonto-skjema" novalidate>
      <b>Dette kan ikke angres</b>
      <ul class="punkter">
        <li>Profilen, øktene, poengene, kommentarene og tommel opp slettes. Poengene dine forsvinner også fra laget.</li>
        ${S.meg.strava_athlete_id ? "<li>Strava kobles fra. Øktene dine i Strava blir ikke rørt.</li>" : ""}
        <li>Et lag du har laget og er alene på, slettes.</li>
        <li>Ønsker du har sendt til oppslagstavla, blir stående uten navnet ditt. De som ikke er tatt videre av admin, kan du slette selv først.</li>
        <li>Vil du tilbake senere, må du lage en ny bruker. Har admin lagt deg til med e-postadressen din, må admin gjøre det på nytt.</li>
      </ul>
      <div class="felt"><label for="slettkonto-ord">Skriv SLETT for å bekrefte</label><input id="slettkonto-ord" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>
      <div class="knapper"><button type="submit" class="knapp fare" disabled>Slett for godt</button><button type="button" class="knapp sek">Avbryt</button></div>
    </form>`;
    const skjema = $("#slettkonto-skjema"), ord = $("#slettkonto-ord");
    const [slett, avbryt] = skjema.querySelectorAll(".knapper button");
    const bekreftet = () => ord.value.trim().toUpperCase() === "SLETT";
    ord.focus();
    ord.addEventListener("input", () => { slett.disabled = !bekreftet(); });
    avbryt.addEventListener("click", () => { boks.innerHTML = ""; start.hidden = false; start.focus(); });
    skjema.addEventListener("submit", async e => {
      e.preventDefault();
      if (!bekreftet() || slett.disabled) return;
      slett.disabled = avbryt.disabled = ord.disabled = true; slett.textContent = "Sletter …";
      // Si fra til Strava først, mens nøkkelen finnes. Svarer ikke tjenesten,
      // slettes kontoen likevel, og nøkkelen forsvinner med den.
      let stravaFeil = false;
      if (S.meg.strava_athlete_id) {
        try { await Promise.race([strava("koble_fra"), new Promise((_, nei) => setTimeout(() => nei(new Error("Tidsavbrudd")), 10000))]); }
        catch (err) { console.error(err); stravaFeil = true; }
      }
      const { error } = await sb.rpc("slett_min_konto");
      if (error) {
        slett.disabled = avbryt.disabled = ord.disabled = false; slett.textContent = "Slett for godt";
        return visToast(norskFeil(error));
      }
      try { localStorage.removeItem(LAGER + "side"); localStorage.removeItem(LAGER + "strava-auto"); } catch (err) {}
      await sb.auth.signOut({ scope: "local" });  // brukeren finnes ikke lenger på serveren
      visToast(stravaFeil ? "Kontoen din er slettet. Strava svarte ikke, så fjern gjerne appen i innstillingene i Strava også." : "Kontoen din er slettet");
    });
  });
}

// ---------------------------------------------------------------------
// Strava (alt mot Strava går via Edge Function «strava»; nøklene er der)
// ---------------------------------------------------------------------
async function strava(handling) {
  const { data, error } = await sb.functions.invoke("strava", { body: { handling } });
  if (error) {
    let melding = "Får ikke kontakt med Strava-tjenesten. Prøv igjen om litt.";
    try { const j = await error.context.json(); if (j.feil) melding = j.feil; } catch (e) {}
    throw new Error(melding);
  }
  return data;
}

function kobleStravaKnapper() {
  $("#strava")?.addEventListener("click", async e => {
    e.target.disabled = true;
    try { location.href = (await strava("koble")).url; }
    catch (err) { e.target.disabled = false; visToast(err.message); }
  });
  $("#strava-hent")?.addEventListener("click", async e => {
    e.target.disabled = true; visToast("Henter fra Strava …");
    try { const r = await strava("hent"); await oppdater("profil"); visToast(r.nye ? `${r.nye} nye økter fra Strava` : "Ingen nye økter i Strava"); }
    catch (err) { e.target.disabled = false; visToast(err.message); }
  });
  $("#strava-fra")?.addEventListener("click", async e => {
    if (!confirm("Koble fra Strava? Øktene som allerede er hentet blir liggende.")) return;
    e.target.disabled = true;
    try { await strava("koble_fra"); await oppdater("profil"); visToast("Strava er koblet fra"); }
    catch (err) { e.target.disabled = false; visToast(err.message); }
  });
  if ($("#strava-sist")) strava("status").then(r => {
    if (r.sist_hentet && $("#strava-sist")) { const d = new Date(r.sist_hentet);
      $("#strava-sist").textContent = `Sist hentet ${pentDato(iso(d)).toLowerCase()} kl. ${pad(d.getHours())}:${pad(d.getMinutes())}.`; }
  }).catch(() => {});
}

// Tilbake fra Strava sin godkjenningsside: vis resultatet og rydd adressen.
function stravaTilbakemelding() {
  const p = new URLSearchParams(location.search), status = p.get("strava");
  if (!status) return null;
  history.replaceState(null, "", location.pathname + location.hash);
  const antall = Number(p.get("antall") || 0);
  return {
    ok: `Strava er koblet til${antall ? `. ${antall} økter fra de siste dagene er hentet` : ""}.`,
    avbrutt: "Du avbrøt Strava-tilkoblingen.",
    mangler_tilgang: "Du må krysse av for at appen kan lese aktivitetene dine. Prøv igjen.",
    opptatt: "Denne Strava-kontoen er allerede koblet til en annen deltaker.",
    utlopt: "Tilkoblingen tok for lang tid. Prøv igjen.",
    ok_uten_henting: "Strava er koblet til, men øktene kunne ikke hentes ennå. Trykk «Hent nå» om litt.",
  }[status] || {
    token: "Strava godtok ikke app-nøklene. Admin må sjekke STRAVA_CLIENT_ID og STRAVA_CLIENT_SECRET i Supabase.",
    lagre: "Strava svarte, men koblingen kunne ikke lagres i databasen. Si fra til admin.",
  }[p.get("steg")] || "Noe gikk galt med Strava-tilkoblingen. Prøv igjen.";
}

async function visAdmin() {
  // Tidsfrist, så resten av admin-verktøyene vises selv om tilgangslisten ikke svarer.
  let eposter = { data: [] }, domener = { data: [] }, tilgangsfeil = "";
  try {
    [eposter, domener] = await Promise.race([
      Promise.all([
        sb.from("tillatte_eposter").select("epost, navn, firma").order("epost"),
        sb.from("tillatte_domener").select("domene").order("domene"),
      ]),
      new Promise((_, nei) => setTimeout(() => nei(new Error("Fikk ikke svar fra databasen innen 8 sekunder.")), 8000)),
    ]);
    const feil = eposter.error || domener.error;
    if (feil) tilgangsfeil = norskFeil(feil);
  } catch (e) { tilgangsfeil = norskFeil(e); }
  if (!$("#adminplass")) return;  // siden er byttet mens vi ventet
  $("#adminplass").innerHTML = `
    <section class="kort"><div class="kort-tittel"><h2>Admin: tilgang</h2></div>
      ${tilgangsfeil ? `<p class="feilmelding">Tilgangslisten kunne ikke hentes: ${esc(tilgangsfeil)}</p>` : ""}
      <p class="dempet liten" style="margin:0 0 10px">Alle på ${esc((domener.data || []).map(d => "@" + d.domene).join(", ") || "(ingen domener)")} kan lage bruker selv. Andre må legges til her først.</p>
      <form id="nyepost" novalidate style="gap:10px">
        <div class="felt"><label for="a-epost">E-post</label><input id="a-epost" type="email"></div>
        <div class="rad2"><div class="felt"><label for="a-navn">Navn</label><input id="a-navn" type="text"></div>
        <div class="felt"><label for="a-firma">Firma</label><input id="a-firma" type="text"></div></div>
        <button type="submit" class="knapp sek">Gi tilgang</button></form>
      <ul class="adminliste" style="margin-top:12px">${(eposter.data || []).map(e => `<li><span>${esc(e.epost)}<span class="dempet"> · ${esc(e.navn || "")}${e.firma ? ", " + esc(e.firma) : ""}</span></span>
        <button type="button" class="lenkeknapp" data-fjern="${esc(e.epost)}">Fjern</button></li>`).join("") || `<li class="dempet">Ingen enkeltadresser ennå.</li>`}</ul></section>
    <section class="kort"><div class="kort-tittel"><h2>Admin: aksjoner</h2></div>
      <ul class="adminliste" id="aksjonsliste">${S.aksjoner.map(a => `<li data-aksjon="${a.id}"><span>${esc(a.navn)}<span class="dempet tall"> · ${esc(langDato(a.startdato))} – ${esc(langDato(a.sluttdato))}</span></span>
        <span class="rad-knapper" style="flex:none"><button type="button" class="lenkeknapp" data-endre-aksjon="${a.id}">Endre</button><button type="button" class="lenkeknapp" style="color:var(--feil)" data-slett-aksjon="${a.id}">Slett</button></span></li>`).join("") || `<li class="dempet">Ingen aksjoner.</li>`}</ul>
      <div id="aksjonbekreft"></div>
      <form id="nyaksjon" novalidate style="gap:10px;margin-top:12px">
        <div class="felt"><label for="k-navn" id="k-tittel">Ny aksjon</label><input id="k-navn" type="text" placeholder="F.eks. Testaksjon"></div>
        <div class="rad2"><div class="felt"><label for="k-start">Start</label><input id="k-start" type="date" value="${IDAG}"></div>
        <div class="felt"><label for="k-slutt">Slutt</label><input id="k-slutt" type="date" value="${leggTil(IDAG, 41)}"></div></div>
        <div class="knapper"><button type="submit" class="knapp sek" id="k-lagre">Opprett aksjon</button>
        <button type="button" class="knapp sek" id="k-avbryt" hidden>Avbryt</button></div></form></section>
    ${adminTilknytningHtml()}
    ${adminModeratorHtml()}
    ${adminLagHtml()}
    <section class="kort"><div class="kort-tittel"><h2>Admin: Strava</h2></div>
      <p class="dempet liten" style="margin:0 0 10px" id="webhook-tekst">Sjekker automatisk henting …</p>
      <button type="button" class="knapp sek" id="webhook-knapp" hidden></button></section>
    ${flaggedeHtml()}`;

  $("#nyepost").addEventListener("submit", async e => {
    e.preventDefault();
    const epost = $("#a-epost").value.trim().toLowerCase();
    if (!epost.includes("@")) return visToast("Skriv inn en gyldig e-post.");
    const { error } = await sb.from("tillatte_eposter").insert({ epost, navn: $("#a-navn").value.trim() || null, firma: $("#a-firma").value.trim() || null });
    if (error) return visToast(norskFeil(error));
    visToast(`${epost} har fått tilgang`); visProfil();
  });
  document.querySelectorAll("[data-fjern]").forEach(b => b.addEventListener("click", async () => {
    const { error } = await sb.from("tillatte_eposter").delete().eq("epost", b.dataset.fjern);
    if (error) return visToast(norskFeil(error));
    visToast("Tilgangen er fjernet"); visProfil();
  }));
  kobleAdminTilknytning();
  kobleAdminModerator();
  kobleAdminLag();
  kobleAdminAksjoner();
  const visWebhook = r => {
    $("#webhook-tekst").textContent = r.aktiv
      ? "Automatisk henting er på. Strava sier fra når noen lagrer, endrer eller sletter en økt."
      : "Automatisk henting er av. Deltakerne må trykke «Hent nå» i profilen sin.";
    const k = $("#webhook-knapp"); k.hidden = false; k.disabled = false;
    k.textContent = r.aktiv ? "Slå av automatisk henting" : "Slå på automatisk henting";
    k.onclick = async () => {
      k.disabled = true;
      try { visWebhook(await strava(r.aktiv ? "webhook_av" : "webhook_pa")); visToast("Lagret"); }
      catch (err) { k.disabled = false; visToast(err.message); }
    };
  };
  strava("webhook_status").then(visWebhook).catch(err => { if ($("#webhook-tekst")) $("#webhook-tekst").textContent = err.message; });
  kobleFlaggede();
}

// Admin: opprett, endre og slett aksjoner. Databasen (RLS) lar bare admin
// skrive i aksjoner. Sletting tar med lagene, lagmedlemskapene og påmeldingene
// til aksjonen (on delete cascade), men øktene blir liggende.
function kobleAdminAksjoner() {
  let endrerId = null;
  const skjema = $("#nyaksjon");
  const nullstill = () => {
    endrerId = null; skjema.reset();
    $("#k-start").value = IDAG; $("#k-slutt").value = leggTil(IDAG, 41);
    $("#k-tittel").textContent = "Ny aksjon"; $("#k-lagre").textContent = "Opprett aksjon"; $("#k-avbryt").hidden = true;
  };
  // Last alt på nytt, så toppfeltet og alle sider viser riktig aksjon.
  const ferdig = async melding => {
    try { await lastData(); } catch (e) { visToast(norskFeil(e)); }
    byggSkall(); visSide("profil"); visToast(melding);
  };
  document.querySelectorAll("[data-endre-aksjon]").forEach(b => b.addEventListener("click", () => {
    const a = S.aksjoner.find(x => x.id === Number(b.dataset.endreAksjon));
    if (!a) return;
    $("#aksjonbekreft").innerHTML = "";
    endrerId = a.id;
    $("#k-navn").value = a.navn; $("#k-start").value = a.startdato; $("#k-slutt").value = a.sluttdato;
    $("#k-tittel").textContent = `Endre ${a.navn}`; $("#k-lagre").textContent = "Lagre endringer"; $("#k-avbryt").hidden = false;
    $("#k-navn").focus();
  }));
  $("#k-avbryt").addEventListener("click", nullstill);
  skjema.addEventListener("submit", async e => {
    e.preventDefault();
    const navn = $("#k-navn").value.trim(), startdato = $("#k-start").value, sluttdato = $("#k-slutt").value;
    if (!navn || !startdato || !sluttdato) return visToast("Fyll inn navn, start og slutt.");
    if (sluttdato < startdato) return visToast("Slutt må være etter start.");
    if (endrerId) {
      const { data, error } = await sb.from("aksjoner").update({ navn, startdato, sluttdato }).eq("id", endrerId).select("id");
      if (error) return visToast(norskFeil(error));
      if (!data?.length) return visToast("Aksjonen kunne ikke endres. Bare admin kan endre aksjoner.");
      return ferdig(`${navn} er lagret`);
    }
    const { error } = await sb.from("aksjoner").insert({ navn, startdato, sluttdato });
    if (error) return visToast(norskFeil(error));
    ferdig(`${navn} er opprettet`);
  });
  document.querySelectorAll("[data-slett-aksjon]").forEach(b => b.addEventListener("click", async () => {
    const a = S.aksjoner.find(x => x.id === Number(b.dataset.slettAksjon));
    if (!a) return;
    nullstill();
    const boks = $("#aksjonbekreft");
    boks.innerHTML = `<p class="dempet liten" style="margin:10px 0">Sjekker hva som hører til ${esc(a.navn)} …</p>`;
    const tell = tabell => sb.from(tabell).select("aksjon_id", { count: "exact", head: true }).eq("aksjon_id", a.id);
    const [lag, pameldte] = await Promise.all([tell("lag"), tell("aksjonsdeltakere")]);
    const antall = (n, en, flere) => `${n ?? 0} ${n === 1 ? en : flere}`;
    boks.innerHTML = `<div class="bekreft" style="margin-top:10px"><span>Vil du slette <b>${esc(a.navn)}</b>? ${antall(lag.count, "lag", "lag")} og ${antall(pameldte.count, "påmelding", "påmeldinger")} slettes sammen med aksjonen, og aksjonspoengene forsvinner. Øktene blir liggende og teller fortsatt i helårslistene. Dette kan ikke angres.</span>
      <div class="knapper"><button type="button" class="knapp fare" id="jaslettaksjon">Ja, slett aksjonen</button><button type="button" class="knapp sek" id="neislettaksjon">Avbryt</button></div></div>`;
    $("#neislettaksjon").addEventListener("click", () => { boks.innerHTML = ""; });
    $("#jaslettaksjon").addEventListener("click", async () => {
      $("#jaslettaksjon").disabled = true;
      const { data, error } = await sb.from("aksjoner").delete().eq("id", a.id).select("id");
      if (error) { $("#jaslettaksjon").disabled = false; return visToast(norskFeil(error)); }
      if (!data?.length) return visToast("Aksjonen kunne ikke slettes. Bare admin kan slette aksjoner.");
      ferdig(`${a.navn} er slettet`);
    });
  }));
}

// Admin: merk alle brukere som intern eller ekstern. Databasefunksjonen
// sett_tilknytning slipper bare admin til. De uten valg vises først.
const uvalgtTekst = () => { const n = S.personer.filter(p => !p.tilknytning).length; return n ? `${n} uten valg` : "Alle er valgt"; };
function adminTilknytningHtml() {
  const hode = tekst => `<section class="kort" id="tilknytning"><div class="kort-tittel"><h2>Admin: intern og ekstern</h2><span class="dempet liten" id="t-uvalgt">${tekst}</span></div>`;
  if (!S.tilknytningOk) return `${hode("")}<p class="feilmelding">Databasen mangler dette valget ennå. Kjør filen 20261228134000_tilknytning.sql i Supabase.</p></section>`;
  const personer = S.personer.slice().sort((a, b) => !!a.tilknytning - !!b.tilknytning || a.navn.localeCompare(b.navn, "nb"));
  return `${hode(uvalgtTekst())}
      <p class="dempet liten" style="margin:0 0 10px">De som er interne, får fanen «Internt» med egen oversikt. Eksterne og de uten valg ser den ikke.</p>
      <ul class="adminliste tilknytningsliste">${personer.map(p => `<li><span>${esc(p.navn)}<small class="dempet">${esc(p.epost)}</small></span>
        <span class="segment" role="group" aria-label="${esc(p.navn)}">${[["intern", "Intern"], ["ekstern", "Ekstern"]].map(([v, n]) =>
          `<button type="button" data-tilknytning="${v}" data-pid="${esc(p.id)}" aria-pressed="${p.tilknytning === v}">${n}</button>`).join("")}</span></li>`).join("")}</ul></section>`;
}
function kobleAdminTilknytning() {
  document.querySelectorAll("[data-tilknytning]").forEach(b => b.addEventListener("click", async () => {
    const verdi = b.dataset.tilknytning, p = person(b.dataset.pid);
    if (!p || p.tilknytning === verdi) return;
    const knapper = b.parentElement.querySelectorAll("button");
    knapper.forEach(k => { k.disabled = true; });
    const { error } = await sb.rpc("sett_tilknytning", { p_deltaker_id: p.id, p_tilknytning: verdi });
    knapper.forEach(k => { k.disabled = false; });
    if (error) return visToast(norskFeil(error));
    // Oppdater på stedet, så listen ikke hopper mens admin går nedover den.
    const naa = person(p.id) || p;
    naa.tilknytning = verdi;
    knapper.forEach(k => k.setAttribute("aria-pressed", String(k === b)));
    if ($("#t-uvalgt")) $("#t-uvalgt").textContent = uvalgtTekst();
    visInterntFane();
    visToast(`${naa.navn} er ${verdi}`);
  }));
}

// Flaggede økter og flytting mellom lag (adminLagHtml) er felles for admin og
// moderator. Databasen avgjør hvem som slipper til.
function flaggedeHtml() {
  const flaggede = S.okter.filter(o => o.flagget);
  return flaggede.length ? `<section class="kort"><div class="kort-tittel"><h2>${Rollenavn()}: flaggede økter</h2></div>
      <ul class="adminliste">${flaggede.map(o => `<li><span>${esc(person(o.pid)?.navn)} · ${esc(S.TYPE[o.type]?.navn)} · ${tid(o.min)}${o.km ? " · " + kmTekst(o.km) : ""}<span class="dempet"> · ${esc(pentDato(o.dato))}</span></span>
        <span class="rad-knapper" style="flex:none"><button type="button" class="lenkeknapp" data-godkjenn="${o.id}">Godkjenn</button><button type="button" class="lenkeknapp" style="color:var(--feil)" data-avvis="${o.id}">Slett</button></span></li>`).join("")}</ul></section>` : "";
}
function kobleFlaggede() {
  const vurder = async (id, ok) => {
    const { error } = await sb.rpc("vurder_flagg", { p_aktivitet_id: id, p_godkjent: ok });
    if (error) return visToast(norskFeil(error));
    visToast(ok ? "Økten er godkjent" : "Økten er slettet"); oppdater("profil");
  };
  document.querySelectorAll("[data-godkjenn]").forEach(b => b.addEventListener("click", () => vurder(Number(b.dataset.godkjenn), true)));
  document.querySelectorAll("[data-avvis]").forEach(b => b.addEventListener("click", () => vurder(Number(b.dataset.avvis), false)));
}

// Admin: velg moderatorer. Databasefunksjonen sett_moderator slipper bare admin til.
function adminModeratorHtml() {
  const hode = `<section class="kort" id="moderatorer"><div class="kort-tittel"><h2>Admin: moderatorer</h2></div>`;
  if (!S.moderatorOk) return `${hode}<p class="feilmelding">Databasen mangler dette valget ennå. Kjør filen 20261228143000_moderator.sql i Supabase.</p></section>`;
  const alfabetisk = S.personer.slice().sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  const moderatorer = alfabetisk.filter(p => p.moderator);
  return `${hode}
      <p class="dempet liten" style="margin:0 0 10px">En moderator kan registrere, rette og slette økter for alle, flytte folk mellom lag, vurdere flaggede økter og slette kommentarer. Resten er bare for admin.</p>
      <form id="nymoderator" novalidate style="gap:10px">
        <div class="felt"><label for="m-person">Ny moderator</label>
          <select id="m-person"><option value="">Velg deltaker</option>${alfabetisk.filter(p => !p.moderator && !p.admin).map(p => `<option value="${esc(p.id)}">${esc(p.navn)} (${esc(p.epost)})</option>`).join("")}</select></div>
        <button type="submit" class="knapp sek">Gjør til moderator</button></form>
      <ul class="adminliste" style="margin-top:12px">${moderatorer.map(p => `<li><span>${esc(p.navn)}<span class="dempet"> · ${esc(p.epost)}</span></span>
        <button type="button" class="lenkeknapp" data-fjern-moderator="${esc(p.id)}" aria-label="Fjern ${esc(p.navn)} som moderator">Fjern</button></li>`).join("") || `<li class="dempet">Ingen moderatorer ennå.</li>`}</ul></section>`;
}
function kobleAdminModerator() {
  const sett = async (pid, ja) => {
    const navn = person(pid)?.navn || "Deltakeren";
    const { error } = await sb.rpc("sett_moderator", { p_deltaker_id: pid, p_moderator: ja });
    if (error) return visToast(norskFeil(error));
    await oppdater("profil");
    visToast(ja ? `${navn} er nå moderator` : `${navn} er ikke lenger moderator`);
  };
  $("#nymoderator")?.addEventListener("submit", e => {
    e.preventDefault();
    const pid = $("#m-person").value;
    if (!pid) return visToast("Velg en deltaker.");
    sett(pid, true);
  });
  document.querySelectorAll("[data-fjern-moderator]").forEach(b => b.addEventListener("click", () => sett(b.dataset.fjernModerator, false)));
}

// Admin og moderator: flytt deltakere inn i, ut av og mellom lag i aksjonen.
// Databasen (RLS) lar bare dem endre andres lagmedlemskap.
function adminLagHtml() {
  if (!S.aksjon) return "";
  const maksStr = S.regler.lag?.maks ?? 6;
  const lagnavn = id => S.lag.find(l => l.id === id)?.navn;
  const iLag = id => S.personer.filter(p => S.lagAv.get(p.id) === id).sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  const utenLag = S.personer.filter(p => !S.lagAv.has(p.id)).sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  const personer = S.personer.slice().sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  const navneliste = liste => liste.map(p => esc(p.navn)).join(", ");
  return `<section class="kort"><div class="kort-tittel"><h2>${Rollenavn()}: lag</h2><span class="dempet liten">${esc(S.aksjon.navn)}</span></div>
      <p class="dempet liten" style="margin:0 0 10px">Flytt en deltaker inn i, ut av eller mellom lag. Fristen for lagbytte gjelder ikke for deg som ${rollenavn()}, men et lag kan ha maks ${maksStr} deltakere.</p>
      <form id="flyttlag" novalidate style="gap:10px">
        <div class="rad2"><div class="felt"><label for="l-person">Deltaker</label>
          <select id="l-person"><option value="">Velg deltaker</option>${personer.map(p => `<option value="${esc(p.id)}">${esc(p.navn)} (${esc(lagnavn(S.lagAv.get(p.id)) || "uten lag")})</option>`).join("")}</select></div>
        <div class="felt"><label for="l-lag">Til lag</label>
          <select id="l-lag"><option value="">Uten lag (ta ut av laget)</option>${S.lag.map(l => `<option value="${l.id}">${esc(l.navn)} (${iLag(l.id).length} av ${maksStr})</option>`).join("")}</select></div></div>
        <button type="submit" class="knapp sek">Flytt</button></form>
      <ul class="adminliste" style="margin-top:12px">${S.lag.map(l => { const m = iLag(l.id);
        return `<li><span>${esc(l.navn)}<span class="dempet"> · ${m.length} av ${maksStr}${m.length ? ": " + navneliste(m) : ""}</span></span></li>`; }).join("") || `<li class="dempet">Ingen lag ennå.</li>`}
        ${utenLag.length ? `<li><span>Uten lag<span class="dempet"> · ${navneliste(utenLag)}</span></span></li>` : ""}</ul></section>`;
}
function kobleAdminLag() {
  const skjema = $("#flyttlag");
  if (!skjema) return;
  // Når admin velger en deltaker, vises laget personen er på nå.
  $("#l-person").addEventListener("change", e => { $("#l-lag").value = String(S.lagAv.get(e.target.value) ?? ""); });
  skjema.addEventListener("submit", async e => {
    e.preventDefault();
    const pid = $("#l-person").value, nyttLag = $("#l-lag").value ? Number($("#l-lag").value) : null;
    if (!pid) return visToast("Velg en deltaker.");
    const navn = person(pid)?.navn || "Deltakeren", naa = S.lagAv.get(pid) ?? null;
    const lagnavn = id => S.lag.find(l => l.id === id)?.navn;
    if (nyttLag === naa) return visToast(naa ? `${navn} er allerede på ${lagnavn(naa)}` : `${navn} er ikke på noe lag`);
    const q = sb.from("lagmedlemmer");
    const { error } = nyttLag === null ? await q.delete().eq("aksjon_id", S.aksjon.id).eq("deltaker_id", pid)
      : naa ? await q.update({ lag_id: nyttLag }).eq("aksjon_id", S.aksjon.id).eq("deltaker_id", pid)
      : await q.insert({ aksjon_id: S.aksjon.id, deltaker_id: pid, lag_id: nyttLag });
    if (error) return visToast(norskFeil(error));
    await oppdater("profil");
    visToast(nyttLag === null ? `${navn} er tatt ut av ${lagnavn(naa) || "laget"}` : `${navn} er flyttet til ${lagnavn(nyttLag)}`);
  });
}

// ---------------------------------------------------------------------
// Oppslagstavle: ting vi jobber med å løse, og ønsker fra deltakerne. Alle
// leser og kan sende inn ønsker. Admin legger ut, endrer og flytter oppslag
// rett på siden. Databasen (RLS) håndhever det.
// ---------------------------------------------------------------------
const OPPSLAGSTATUS = [["jobber", "Jobber med nå"], ["planlagt", "Planlagt"], ["onske", "Ønsker"], ["ferdig", "Ferdig"]];
function visTavle() {
  const admin = S.meg?.er_admin;
  const kanSlette = o => admin || (o.status === "onske" && o.innsender === S.uid);
  const oppslagHtml = o => `<li data-oppslag="${o.id}"><b>${esc(o.tittel)}</b>
      ${o.tekst ? `<p>${esc(o.tekst)}</p>` : ""}
      <span class="oppslag-bunn"><span class="dempet liten">${o.innsender ? `Ønsket av ${o.innsender === S.uid ? "deg" : esc(o.innsendernavn || "en deltaker")} · ` : ""}${esc(langDato(iso(new Date(o.oppdatert))))}</span>
      <span class="rad-knapper">${admin ? `<button type="button" class="lenkeknapp" data-endre-oppslag="${o.id}" aria-label="Endre ${esc(o.tittel)}">Endre</button>` : ""}${kanSlette(o) ? `<button type="button" class="lenkeknapp" style="color:var(--feil)" data-slett-oppslag="${o.id}" aria-label="Slett ${esc(o.tittel)}">Slett</button>` : ""}</span></span>
      <div class="oppslag-bekreft"></div></li>`;
  const grupper = OPPSLAGSTATUS.map(([kode, navn]) => [kode, navn, S.oppslag.filter(o => o.status === kode)]).filter(([, , liste]) => liste.length);
  const nytt = admin ? "Nytt oppslag" : "Send inn et ønske";
  $("#innhold").innerHTML = S.tavle !== "ok" ? `<section class="kort"><p class="feilmelding">Oppslagene kunne ikke hentes. Prøv igjen om litt.</p></section>` : `
    <div class="tavle-topp"><p class="dempet">Her ser du hva vi jobber med å forbedre i appen. Savner du noe, send gjerne inn et ønske.</p>
      <button type="button" class="knapp" id="o-vis">${nytt}</button></div>
    <section class="kort tavle-skjema" id="o-boks" hidden><div class="kort-tittel"><h2 id="o-overskrift">${nytt}</h2></div>
      <form id="oppslagskjema" novalidate style="gap:10px">
        <div class="felt"><label for="o-tittel">${admin ? "Tittel" : "Hva ønsker du deg?"}</label><input id="o-tittel" type="text" maxlength="80"></div>
        <div class="felt"><label for="o-tekst">Beskrivelse (valgfri)</label><textarea id="o-tekst" rows="3" maxlength="500"></textarea></div>
        ${admin ? `<div class="felt"><label for="o-status">Status</label><select id="o-status">${OPPSLAGSTATUS.map(([kode, navn]) => `<option value="${kode}">${navn}</option>`).join("")}</select></div>` : ""}
        <p class="dempet liten" style="margin:0">${admin ? "Alle som er logget inn kan lese oppslaget, også eksterne." : "Ønsket vises med navnet ditt for alle som er logget inn, også eksterne."}</p>
        <div class="knapper"><button type="submit" class="knapp" id="o-lagre">${admin ? "Legg ut" : "Send inn"}</button>
        <button type="button" class="knapp sek" id="o-avbryt">Avbryt</button></div></form></section>
    ${grupper.map(([kode, navn, liste]) => `<section class="kort" data-status="${kode}"><div class="kort-tittel"><h2>${navn}</h2><span class="dempet liten tall">${liste.length}</span></div>
      <ul class="oppslag">${liste.map(oppslagHtml).join("")}</ul></section>`).join("") || `<section class="kort"><p class="dempet">Ingen oppslag akkurat nå.</p></section>`}`;
  if (S.tavle === "ok") kobleTavle();
}

function kobleTavle() {
  let endrerId = null;
  const admin = S.meg?.er_admin, skjema = $("#oppslagskjema");
  const aapne = () => { $("#o-boks").hidden = false; $("#o-vis").hidden = true; $("#o-tittel").focus(); };
  const ferdig = async melding => {
    await lastOppslag();
    if (side === "tavle") visTavle();
    visToast(melding);
  };
  $("#o-vis").addEventListener("click", aapne);
  $("#o-avbryt").addEventListener("click", visTavle);
  document.querySelectorAll("[data-endre-oppslag]").forEach(b => b.addEventListener("click", () => {
    const o = S.oppslag.find(x => x.id === Number(b.dataset.endreOppslag));
    if (!o) return;
    endrerId = o.id;
    $("#o-tittel").value = o.tittel; $("#o-tekst").value = o.tekst; $("#o-status").value = o.status;
    $("#o-overskrift").textContent = "Endre oppslag"; $("#o-lagre").textContent = "Lagre endringer";
    aapne();
  }));
  skjema.addEventListener("submit", async e => {
    e.preventDefault();
    const rad = { tittel: $("#o-tittel").value.trim(), tekst: $("#o-tekst").value.trim(), status: admin ? $("#o-status").value : "onske" };
    if (!rad.tittel) return visToast(admin ? "Skriv en tittel." : "Skriv hva du ønsker deg.");
    const knapp = $("#o-lagre"); knapp.disabled = true;
    const q = sb.from("oppslag");
    const { data, error } = await (endrerId ? q.update(rad).eq("id", endrerId) : q.insert(rad)).select("id");
    if (error || !data.length) { knapp.disabled = false; return visToast(error ? norskFeil(error) : "Oppslaget kunne ikke lagres. Det kan være slettet."); }
    ferdig(endrerId ? "Oppslaget er lagret" : admin ? "Oppslaget er lagt ut" : "Takk! Ønsket er sendt inn");
  });
  document.querySelectorAll("[data-slett-oppslag]").forEach(b => b.addEventListener("click", () => {
    const boks = b.closest("li").querySelector(".oppslag-bekreft");
    boks.innerHTML = `<div class="bekreft"><span>Vil du slette dette? Det kan ikke angres.</span>
      <div class="knapper"><button type="button" class="knapp fare" data-ja>Ja, slett</button><button type="button" class="knapp sek" data-nei>Avbryt</button></div></div>`;
    boks.querySelector("[data-nei]").addEventListener("click", () => { boks.innerHTML = ""; });
    boks.querySelector("[data-ja]").addEventListener("click", async e => {
      e.target.disabled = true;
      const { data, error } = await sb.from("oppslag").delete().eq("id", Number(b.dataset.slettOppslag)).select("id");
      if (error) { e.target.disabled = false; return visToast(norskFeil(error)); }
      ferdig(data.length ? "Slettet" : "Kunne ikke slettes. Admin kan ha tatt ønsket videre.");
    });
  }));
}

// ---------------------------------------------------------------------
// Oppstart
// ---------------------------------------------------------------------
let startet = false;
async function start(session) {
  if (!session) { startet = false; S.uid = null; visInnlogging(); return; }
  if (startet && S.uid === session.user.id) return;
  startet = true; S.uid = session.user.id;
  rot.innerHTML = `<p class="laster">Laster …</p>`;
  try { await lastData(); }
  catch (e) { rot.innerHTML = `<div class="app"><div class="innlogging"><h1>Noe gikk galt</h1><p class="feilmelding">${esc(norskFeil(e))}</p><button class="knapp" onclick="location.reload()">Prøv igjen</button></div></div>`; return; }
  if (!S.meg) {
    rot.innerHTML = `<div class="app"><div class="innlogging"><h1>Ingen deltakerprofil</h1><p>Brukeren din finnes, men har ingen deltakerprofil. Be admin sjekke at e-posten har tilgang.</p><button class="knapp sek" id="ut">Logg ut</button></div></div>`;
    $("#ut").addEventListener("click", () => sb.auth.signOut()); return;
  }
  byggSkall();
  const stravaMelding = stravaTilbakemelding();
  if (stravaMelding) { try { localStorage.setItem(LAGER + "side", "profil"); } catch (e) {} setTimeout(() => visToast(stravaMelding), 300); }
  let s = "hjem"; try { const l = localStorage.getItem(LAGER + "side"); if (SIDETITLER[l] && !(l === "tavle" && !visTavleknapp())) s = l; } catch (e) {}
  visSide(s);
  if (!stravaMelding) stravaAutoHent();
}

// Reserve for Stravas webhook: hent nye Strava-økter når appen åpnes eller
// kommer tilbake i forgrunnen, høyst hvert 10. minutt per enhet.
let stravaHenter = false;
async function stravaAutoHent() {
  if (!S.meg?.strava_athlete_id || stravaHenter) return;
  let sist = 0; try { sist = Number(localStorage.getItem(LAGER + "strava-auto") || 0); } catch (e) {}
  if (Date.now() - sist < 10 * 60e3) return;
  stravaHenter = true;
  try {
    try { localStorage.setItem(LAGER + "strava-auto", String(Date.now())); } catch (e) {}
    const r = await strava("hent");
    if (r.nye || r.oppdatert) {
      if (side === "registrer") await lastData();  // ikke forstyrr et skjema som fylles ut
      else await oppdater();
      if (r.nye) visToast(r.nye === 1 ? "1 ny økt fra Strava" : `${r.nye} nye økter fra Strava`);
    }
  } catch (e) { /* stille: deltakeren kan trykke «Hent nå» i profilen */ }
  finally { stravaHenter = false; }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.uid) stravaAutoHent(); });
// setTimeout: Supabase anbefaler å ikke kalle databasen direkte inne i denne tilbakekallingen.
sb.auth.onAuthStateChange((_hendelse, session) => setTimeout(() => start(session), 0));
