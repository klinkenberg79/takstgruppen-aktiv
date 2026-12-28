"use strict";
// =====================================================================
// Demoen: en liten «database» med testdata i nettleseren.
//
// demo.html kjører den samme app.js og stil.css som den ekte appen. Denne
// filen tar plassen til Supabase, så endringer i appen kommer med i demoen
// av seg selv. Tar appen i bruk en ny tabell eller databasefunksjon, må den
// legges til her også (tester/tester/demo.spec.mjs feiler hvis den mangler).
//
// Ingenting sendes til noen server. Datoene regnes fra i dag, og testdataene
// lages på nytt hver dag, så aksjonen alltid er i gang.
// Bruker dato- og poengfunksjonene i app.js. De finnes først når app.js er
// lastet, så databasen bygges ved første spørring.
// =====================================================================
window.TA_CONFIG = {
  supabaseUrl: "demo", supabaseKey: "demo",
  lagerprefiks: "ta-demo-",   // demoen og appen ligger på samme adresse, og skal ikke dele valg
  personvern: { ansvarlig: "Takstgruppen", kontakt: "Personvernkontakten", epost: "personvern@example.com" },
};

(() => {
  const LAGER = "ta-demo-db-1", ROLLELAGER = "ta-demo-rolle", MEG = "meg";
  const ROLLER = {
    deltaker: { er_admin: false, er_moderator: false, tilknytning: "intern", type: "ansatt", firma: "Takstgruppen" },
    moderator: { er_admin: false, er_moderator: true, tilknytning: "intern", type: "ansatt", firma: "Takstgruppen" },
    admin: { er_admin: true, er_moderator: false, tilknytning: "intern", type: "ansatt", firma: "Takstgruppen" },
    ekstern: { er_admin: false, er_moderator: false, tilknytning: "ekstern", type: "ekstern", firma: "Byggsakkyndig AS" },
  };
  const les = n => { try { return localStorage.getItem(n); } catch (e) { return null; } };
  const skriv = (n, v) => { try { localStorage.setItem(n, v); } catch (e) {} };
  let rolle = ROLLER[les(ROLLELAGER)] ? les(ROLLELAGER) : "deltaker";

  // -------------------------------------------------------------------
  // Testdata (fiktive personer)
  // -------------------------------------------------------------------
  // [kode, navn, gruppe, km-liste, maks km/t, sortering, vanlig fart i testdataene]
  const TYPER = [
    ["gatur", "Gåtur", "utholdenhet", "fots", 10, 10, 5], ["lop", "Løp", "utholdenhet", "fots", 25, 20, 10],
    ["sykkel", "Sykkel", "utholdenhet", "sykkel", 60, 30, 20], ["elsykkel", "El-sykkel", "utholdenhet", "sykkel", 50, 40, 22],
    ["svomming", "Svømming", "utholdenhet", null, 8, 50, 2.5], ["ski", "Ski", "utholdenhet", "ski", 40, 60, 11],
    ["alpint", "Alpint/brett", "friluft", null, null, 65], ["styrke", "Styrke", "styrke", null, null, 70],
    ["yoga", "Yoga/tøying", "bevegelighet", null, null, 80], ["ballspill", "Ballspill", "lagidrett", null, null, 90],
    ["dans", "Dans", "bevegelighet", null, null, 100], ["padling", "Padling", "friluft", null, 20, 110, 6],
    ["golf", "Golf", "friluft", null, 8, 115, 4], ["fjelltur", "Fjelltur", "friluft", "fots", 12, 120, 4],
    ["annet", "Annet", "friluft", null, null, 999],
  ];
  const FART = Object.fromEntries(TYPER.map(t => [t[0], t[6]]));
  // [navn, kjønn, firma (tomt = ansatt), lag, aktivitetsnivå, favoritter]
  const PERSONER = [
    ["Ingrid Haugen", "kvinne", "", 1, .85, ["lop", "styrke", "gatur"]],
    ["Erik Solberg", "mann", "", 1, .6, ["sykkel", "gatur", "golf"]],
    ["Marte Lie", "kvinne", "Byggsakkyndig AS", 1, .7, ["yoga", "gatur", "styrke"]],
    ["Lars Berg", "mann", "", 2, .9, ["sykkel", "lop", "ski"]],
    ["Silje Moen", "kvinne", "", 2, .75, ["lop", "fjelltur", "yoga"]],
    ["Anders Dahl", "mann", "Norsk Skadeteknikk", 2, .55, ["ballspill", "styrke"]],
    ["Hanne Bakke", "kvinne", "", 2, .8, ["gatur", "elsykkel", "dans"]],
    ["Ole Nilsen", "mann", "", 3, .65, ["fjelltur", "gatur", "ski"]],
    ["Kari Strand", "kvinne", "", 3, .7, ["svomming", "yoga"]],
    ["Per Holm", "mann", "Vest Takst", 3, .5, ["sykkel", "padling"]],
    ["Nina Aas", "kvinne", "", 3, .9, ["lop", "styrke", "ski"]],
    ["Tor Vik", "mann", "", 3, .45, ["gatur", "annet"]],
    ["Ida Lunde", "kvinne", "", 4, .8, ["styrke", "lop"]],
    ["Jonas Eide", "mann", "", 4, .7, ["elsykkel", "gatur", "ballspill"]],
    ["Camilla Ruud", "kvinne", "Takst Øst", 4, .6, ["dans", "yoga", "gatur"]],
  ];
  const LAG = ["Takst & Tempo", "Bakkemonstrene", "Ute i all slags vær", "Trappetrollene"];
  const NOTATER = {
    gatur: ["Lunsjtur med kollegaer", "Kveldstur med hunden", "Gående møte rundt kvartalet"], lop: ["Rolig langtur", "Intervaller, 6 x 4 minutter", "Kom i gang igjen"],
    sykkel: ["Sykkel til befaring", "Motvind hele veien", "Morgensykling til jobben"], elsykkel: ["Sykkel til jobb i regnet"], ski: ["Nypreparerte spor", "Skitur med familien"],
    svomming: ["40 lengder"], styrke: ["Bein og rygg", "Sirkeltrening på jobben"], yoga: ["Rolig yoga etter jobb"], ballspill: ["Bedriftsfotball", "Padel mot naboen"],
    dans: ["Swingkurs"], golf: ["9 hull etter jobb"], fjelltur: ["Til toppen og ned igjen", "Fin utsikt i dag"],
  };
  const KOMMENTARER = ["Sterkt!", "Bra jobba!", "Imponerende!", "Heia laget!", "Neste gang blir jeg med", "Dette må vi gjøre sammen"];
  // [tittel, tekst, status, innsender, dager siden]
  const OPPSLAG = [
    ["Glemt å registrere en økt?", "Admin eller en moderator kan nå legge den inn for deg, også etter at fristen er ute.", "ferdig", null, 6],
    ["Egen oversikt for ansatte", "En egen visning for ansatte i Takstgruppen, i tillegg til listene der alle er med.", "ferdig", null, 8],
    ["Ny innlogging", "Vi ser på hvordan innloggingen skal være når appen tas i bruk av flere.", "planlagt", null, 4],
    ["Konkurranser mellom avdelinger", "En idé vi vurderer: egne visninger per avdeling, så avdelingene kan konkurrere internt.", "planlagt", null, 5],
    ["Påminnelse på fredager", "En liten melding hvis jeg har glemt å registrere ukas økter.", "onske", "p4", 1],
    ["Felles lunsjtur hver onsdag", "", "onske", "p12", 3],
  ];

  function prng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const tidspunkt = (dato, kl) => { const [y, m, d] = dato.split("-").map(Number), [hh, mm] = kl.split(":").map(Number); return new Date(y, m - 1, d, hh, mm).toISOString(); };

  function byggDatabase() {
    const db = { dag: IDAG, nesteId: 1, deltakere: [], aktivitetstyper: [], aksjoner: [], lag: [], lagmedlemmer: [], aksjonsdeltakere: [],
      aktiviteter: [], heiarop: [], kommentarer: [], oppslag: [], tillatte_domener: [{ domene: "example.com" }],
      tillatte_eposter: [{ epost: "marte.lie@example.net", navn: "Marte Lie", firma: "Byggsakkyndig AS" }, { epost: "per.holm@example.net", navn: "Per Holm", firma: "Vest Takst" }],
      strava: { webhook: true } };
    db.aktivitetstyper = TYPER.map(([kode, navn, gruppe, km_kategori, maks_kmt, sortering]) => ({ kode, navn, gruppe, km_kategori, maks_kmt, sortering, aktiv: true }));

    // Aksjonen startet en mandag for to til tre uker siden og varer i 6 uker.
    const start = leggTil(MANDAG, -14);
    for (const [navn, fra] of [["Forrige aksjon", -154], ["Demoaksjonen", 0], ["Neste aksjon", 154]])
      db.aksjoner.push({ id: db.nesteId++, navn, startdato: leggTil(start, fra), sluttdato: leggTil(start, fra + 41), regler: structuredClone(STANDARDREGLER) });
    const aksjon_id = db.aksjoner[1].id;
    const lagId = LAG.map(navn => { const id = db.nesteId++; db.lag.push({ id, aksjon_id, navn, opprettet_av: null }); return id; });

    const nyPerson = (id, navn, felt, lag) => {
      db.deltakere.push({ id, deltakernummer: 101 + db.deltakere.length, navn, epost: navn.toLowerCase().replace(/\s+/g, ".") + (felt.type === "ekstern" ? "@example.net" : "@example.com"),
        kjonn: null, strava_athlete_id: null, skjult_i_lister: false, er_admin: false, er_moderator: false, ...felt });
      db.aksjonsdeltakere.push({ aksjon_id, deltaker_id: id });
      db.lagmedlemmer.push({ aksjon_id, deltaker_id: id, lag_id: lagId[lag - 1] });
    };
    const nyOkt = (deltaker_id, type_kode, dato, kl, varighet_min, distanse_km, aktiv_reisevei, sammen, kilde, notat = null) =>
      db.aktiviteter.push({ id: 0, deltaker_id, type_kode, dato, start: tidspunkt(dato, kl), varighet_min, distanse_km, aktiv_reisevei, sammen, kilde, notat, flagget: false });

    nyPerson(MEG, "Orion", { ...ROLLER[rolle], strava_athlete_id: 1 }, 1);
    PERSONER.forEach(([navn, kjonn, firma, lag], i) => nyPerson("p" + i, navn, { kjonn, firma: firma || "Takstgruppen",
      type: firma ? "ekstern" : "ansatt", tilknytning: firma ? "ekstern" : "intern" }, lag));
    // Litt av hvert, så alle valgene i admin har noe å vise.
    const finn = navn => db.deltakere.find(d => d.navn === navn);
    finn("Lars Berg").er_admin = true;
    finn("Hanne Bakke").er_moderator = true;
    finn("Tor Vik").tilknytning = null;
    finn("Ole Nilsen").skjult_i_lister = true;

    PERSONER.forEach(([, , , , niva, fav], i) => {
      const r = prng((102 + i) * 7919), velg = liste => liste[Math.floor(r() * liste.length)];
      for (let n = 90; n >= 0; n--) {
        const dato = leggTil(IDAG, -n), helg = fraIso(dato).getDay() % 6 === 0;
        if (n === 0 && r() < .5) continue; // ikke alle har trent ennå i dag
        if (r() > niva * (helg ? .85 : 1)) continue;
        for (let k = 0, antall = r() < .25 ? 2 : 1; k < antall; k++) {
          const type = r() < .08 ? velg(TYPER)[0] : velg(fav);
          const rv = ["gatur", "sykkel", "elsykkel", "lop"].includes(type) && !helg && r() < .6;
          const min = rv ? 15 + Math.floor(r() * 35) : 20 + Math.floor(r() * (["ski", "fjelltur"].includes(type) ? 120 : 60));
          const km = FART[type] ? Math.round(min / 60 * FART[type] * (.8 + r() * .4) * 10) / 10 : null;
          nyOkt("p" + i, type, dato, rv ? (k ? "16:" : "07:") + pad(Math.floor(r() * 60)) : pad((k ? 19 : 17) + Math.floor(r() * 2)) + ":00",
            min, km, rv, r() < .2, r() < .6 ? "strava" : "manuell", NOTATER[type] && r() < .4 ? velg(NOTATER[type]) : null);
        }
      }
    });
    // Dine egne økter, så Hjem ikke er tom.
    for (let n = dagerMellom(start, IDAG); n >= 1; n--) {
      const dato = leggTil(IDAG, -n), helg = fraIso(dato).getDay() % 6 === 0;
      if (n % 5 === 3) continue;
      if (!helg) nyOkt(MEG, "sykkel", dato, "07:40", 24 + (n * 7) % 15, 8.4, true, n % 4 === 0, "strava", "Morgensykling til jobben");
      if (n % 3 === 0) nyOkt(MEG, helg ? "fjelltur" : "styrke", dato, helg ? "11:00" : "18:30", 40 + (n * 11) % 50, helg ? 6.2 : null, false, n % 2 === 0, "manuell", helg ? "Tur til toppen med familien" : null);
      else if (n % 2 === 0) nyOkt(MEG, "gatur", dato, "12:10", 20, 1.8, false, true, "manuell", "Lunsjtur med kollegaer");
    }
    nyOkt(MEG, "sykkel", IDAG, "07:45", 26, 8.4, true, false, "strava", "Morgensykling til jobben");
    // En økt som ser feil ut, og venter på admin eller moderator.
    nyOkt("p5", "gatur", leggTil(IDAG, -2), "10:00", 60, 14, false, false, "manuell", null);
    db.aktiviteter.sort((a, b) => a.start < b.start ? -1 : 1).forEach(o => { o.id = db.nesteId++; flagg(o, db); });

    const r = prng(2027);
    for (const o of db.aktiviteter.filter(x => x.dato >= leggTil(IDAG, -14))) {
      const andre = db.deltakere.filter(d => d.id !== o.deltaker_id && d.id !== MEG && !d.skjult_i_lister);
      const heiere = andre.filter(() => r() < (o.deltaker_id === MEG ? .3 : .12));
      for (const d of heiere) db.heiarop.push({ aktivitet_id: o.id, deltaker_id: d.id });
      if (heiere.length && r() < .4) db.kommentarer.push({ id: db.nesteId++, aktivitet_id: o.id, deltaker_id: heiere[0].id,
        tekst: KOMMENTARER[Math.floor(r() * KOMMENTARER.length)], opprettet: o.start });
    }
    for (const [tittel, tekst, status, innsender, n] of OPPSLAG)
      db.oppslag.push({ id: db.nesteId++, tittel, tekst, status, innsender, oppdatert: tidspunkt(leggTil(IDAG, -n), "10:00") });
    return db;
  }

  // -------------------------------------------------------------------
  // Lagring i nettleseren
  // -------------------------------------------------------------------
  let DB = null;
  function db() {
    if (DB) return DB;
    try { const l = JSON.parse(les(LAGER)); if (l?.dag === IDAG) DB = l; } catch (e) {}
    if (!DB) nullstillData();
    return DB;
  }
  function lagre() { skriv(LAGER, JSON.stringify(DB)); }
  function nullstillData() { DB = byggDatabase(); lagre(); }

  // -------------------------------------------------------------------
  // Tilganger og regler (speiler RLS og triggerne i databasen)
  // -------------------------------------------------------------------
  const deltaker = id => db().deltakere.find(d => d.id === id);
  const meg = () => deltaker(MEG);
  const moderer = () => meg().er_admin || meg().er_moderator;
  const feil = (message, code = "P0001") => Object.assign(new Error(message), { code });
  const ingenTilgang = () => feil("new row violates row-level security policy", "42501");
  const skjult = id => !!deltaker(id)?.skjult_i_lister;
  const iFeed = dato => dato >= leggTil(IDAG, -14) && dato <= IDAG;
  const synligeOkter = () => new Set(db().aktiviteter.filter(o => o.deltaker_id === MEG || moderer() || (!skjult(o.deltaker_id) && iFeed(o.dato))).map(o => o.id));

  function synlige(tabell) {
    const rader = db()[tabell];
    if (!rader) throw feil(`Demoen mangler tabellen ${tabell}`, "PGRST205");
    if (tabell === "deltakere") return rader.filter(x => x.id === MEG || moderer());
    if (["aktiviteter", "aksjonsdeltakere"].includes(tabell)) return rader.filter(x => x.deltaker_id === MEG || moderer());
    if (tabell === "lagmedlemmer") return rader.filter(x => x.deltaker_id === MEG || moderer() || !skjult(x.deltaker_id));
    if (["heiarop", "kommentarer"].includes(tabell)) { const ok = synligeOkter(); return rader.filter(x => x.deltaker_id === MEG || ok.has(x.aktivitet_id)); }
    if (tabell.startsWith("tillatte_")) return meg().er_admin ? rader : [];
    return rader;
  }
  function kanSkrive(tabell, rad, ny) {
    const egen = rad.deltaker_id === MEG;
    switch (tabell) {
      case "deltakere": return rad.id === MEG;
      case "aktiviteter": return moderer() ? rad.dato <= IDAG : egen && dagerMellom(rad.dato, IDAG) >= 0 && dagerMellom(rad.dato, IDAG) <= 3;
      case "lag": return ny || meg().er_admin;
      case "lagmedlemmer": case "kommentarer": return egen || (moderer() && !(ny && tabell === "kommentarer"));
      case "aksjonsdeltakere": case "heiarop": return egen;
      case "oppslag": return meg().er_admin || (rad.status === "onske" && rad.innsender === MEG);
      default: return meg().er_admin;
    }
  }
  function flagg(o, base) {
    const maks = base.aktivitetstyper.find(t => t.kode === o.type_kode).maks_kmt;
    o.flagget = o.varighet_min > 360 || !!(maks && o.distanse_km && o.distanse_km / (o.varighet_min / 60) > maks);
  }
  const NOKLER = { lag: ["aksjon_id", "navn"], lagmedlemmer: ["aksjon_id", "deltaker_id"], aksjonsdeltakere: ["aksjon_id", "deltaker_id"],
    heiarop: ["aktivitet_id", "deltaker_id"], tillatte_eposter: ["epost"] };

  // Det triggerne gjør før en rad lagres.
  function klargjor(tabell, rad, gammel) {
    if (tabell === "aktiviteter") {
      rad.dato = iso(new Date(rad.start));
      if (!gammel || ["varighet_min", "distanse_km", "type_kode"].some(f => rad[f] !== gammel[f])) flagg(rad, db());
    }
    if (tabell === "aksjoner" && !gammel) rad.regler = structuredClone(STANDARDREGLER);
    if (tabell === "kommentarer") rad.opprettet ??= new Date().toISOString();
    if (tabell === "oppslag") {
      if (!gammel) rad.innsender = rad.status === "onske" ? MEG : null;
      rad.oppdatert = new Date().toISOString();
    }
    if (tabell === "lagmedlemmer" && rad.lag_id !== gammel?.lag_id) {
      const a = db().aksjoner.find(x => x.id === rad.aksjon_id), maks = a.regler.lag.maks;
      if (db().lagmedlemmer.filter(m => m.lag_id === rad.lag_id).length >= maks) throw feil(`Laget er fullt (maks ${maks} deltakere)`);
      if (gammel && !moderer() && IDAG >= leggTil(a.startdato, a.regler.lagbytte_dager)) throw feil("Lagbytte er bare tillatt den første uka av aksjonen");
      if (!db().aksjonsdeltakere.some(p => p.aksjon_id === rad.aksjon_id && p.deltaker_id === rad.deltaker_id))
        db().aksjonsdeltakere.push({ aksjon_id: rad.aksjon_id, deltaker_id: rad.deltaker_id });
    }
    if (!kanSkrive(tabell, rad, !gammel)) throw ingenTilgang();
    const nokkel = NOKLER[tabell];
    if (nokkel && db()[tabell].some(x => x !== gammel && nokkel.every(f => x[f] === rad[f]))) throw feil("duplicate key value violates unique constraint", "23505");
    return rad;
  }
  function fjern(tabell, rader) {
    const vekk = new Set(rader), ider = new Set(rader.map(x => x.id));
    db()[tabell] = db()[tabell].filter(x => !vekk.has(x));
    const barn = { aksjoner: ["aksjon_id", ["lag", "lagmedlemmer", "aksjonsdeltakere"]], aktiviteter: ["aktivitet_id", ["heiarop", "kommentarer"]] }[tabell];
    if (barn) for (const t of barn[1]) db()[t] = db()[t].filter(x => !ider.has(x[barn[0]]));
  }

  // -------------------------------------------------------------------
  // Spørringer: den delen av Supabase-klienten appen bruker
  // -------------------------------------------------------------------
  function sporring(tabell) {
    const s = { handling: "select", filtre: [], valg: {} };
    const kjor = () => {
      const treff = () => synlige(tabell).filter(x => s.filtre.every(f => f(x)));
      if (s.handling === "insert") {
        const ny = klargjor(tabell, { ...(tabell.startsWith("tillatte_") ? {} : { id: db().nesteId++ }), ...s.rad });
        db()[tabell].push(ny); lagre(); return [ny];
      }
      if (s.handling === "select") {
        let rader = treff();
        if (s.sorter) rader = rader.slice().sort((a, b) => a[s.sorter] < b[s.sorter] ? -1 : a[s.sorter] > b[s.sorter] ? 1 : 0);
        return s.utsnitt ? rader.slice(s.utsnitt[0], s.utsnitt[1] + 1) : rader;
      }
      const rader = treff().filter(x => kanSkrive(tabell, x));
      if (s.handling === "delete") fjern(tabell, rader);
      else for (const x of rader) Object.assign(x, klargjor(tabell, { ...x, ...s.rad }, x));
      lagre(); return rader;
    };
    const q = {
      select: (_kolonner, valg) => { s.valg = valg || {}; return q; },
      insert: rad => { s.handling = "insert"; s.rad = rad; return q; },
      update: rad => { s.handling = "update"; s.rad = rad; return q; },
      delete: () => { s.handling = "delete"; return q; },
      eq: (felt, v) => { s.filtre.push(x => x[felt] === v); return q; },
      gte: (felt, v) => { s.filtre.push(x => x[felt] >= v); return q; },
      order: felt => { s.sorter = felt; return q; },
      range: (fra, til) => { s.utsnitt = [fra, til]; return q; },
      single: () => { s.en = true; return q; },
      then: (ok, nei) => svar(() => {
        const rader = kjor();
        return { data: s.valg.head ? null : structuredClone(s.en ? rader[0] : rader), count: rader.length };
      }).then(ok, nei),
    };
    return q;
  }
  // Som Supabase: feil kommer i svaret, de kastes ikke.
  async function svar(f) {
    try { return { data: null, error: null, ...f() }; }
    catch (error) { if (!error.code) console.error(error); return { data: null, error }; }
  }

  // -------------------------------------------------------------------
  // Databasefunksjonene (rpc)
  // -------------------------------------------------------------------
  const appOkt = o => ({ id: o.id, pid: o.deltaker_id, kilde: o.kilde, type: o.type_kode, dato: o.dato, min: o.varighet_min, km: o.distanse_km,
    t0: Date.parse(o.start), t1: Date.parse(o.start) + o.varighet_min * 6e4, rv: o.aktiv_reisevei, sm: o.sammen });
  // Kjører appens egen poengmotor på alle øktene, slik databasen gjør.
  function regn(f) {
    const foer = { okter: S.okter, personer: S.personer, pameldt: S.pameldt };
    S.okter = db().aktiviteter.map(appOkt); S.personer = db().deltakere;
    S.pameldt = new Set(db().aksjonsdeltakere.filter(p => p.aksjon_id === S.aksjon?.id).map(p => p.deltaker_id));
    try { return f(); } finally { Object.assign(S, foer); }
  }
  const aksjonsliste = () => regn(() => S.aksjon ? toppliste(S.aksjon.startdato, S.aksjon.sluttdato < IDAG ? S.aksjon.sluttdato : IDAG) : []);
  const krevAdmin = () => { if (!meg().er_admin) throw feil("Bare admin kan gjøre dette", "42501"); };

  const FUNKSJONER = {
    deltakerliste() {
      const ok = synligeOkter(), aktiveNavn = new Set([...db().heiarop, ...db().kommentarer].filter(x => ok.has(x.aktivitet_id)).map(x => x.deltaker_id));
      const alt = d => moderer() || d.id === MEG, synlig = d => alt(d) || !d.skjult_i_lister;
      return db().deltakere.filter(d => synlig(d) || aktiveNavn.has(d.id)).map(d => ({ id: d.id, navn: d.navn, firma: synlig(d) ? d.firma : null,
        tilknytning: alt(d) || (synlig(d) && meg().tilknytning === "intern" && d.tilknytning === "intern") ? d.tilknytning : null, skjult_i_lister: d.skjult_i_lister }));
    },
    aktivitetsfeed() {
      const rad = new Map(db().aktiviteter.map(o => [o.id, o]));
      return gyldige(db().aktiviteter.map(appOkt)).filter(o => iFeed(o.dato) && (o.pid === MEG || !skjult(o.pid))).sort((a, b) => b.dato.localeCompare(a.dato) || b.t0 - a.t0)
        .map(({ id }) => { const { deltaker_id, type_kode, dato, varighet_min, distanse_km, notat } = rad.get(id); return { id, deltaker_id, type_kode, dato, varighet_min, distanse_km, notat }; });
    },
    listetall() {
      const perioder = { aksjon: aksjonsliste, maned: () => regn(() => toppliste(IDAG.slice(0, 8) + "01", IDAG)), aar: () => regn(() => toppliste(AARSTART, IDAG)) };
      const pameldt = new Set(db().aksjonsdeltakere.filter(p => p.aksjon_id === S.aksjon?.id).map(p => p.deltaker_id));
      return Object.entries(perioder).flatMap(([periode, hent]) => hent().filter(({ p }) => !p.skjult_i_lister || p.id === MEG || moderer()).map(r => ({
        periode, deltaker_id: r.p.id, pameldt: pameldt.has(r.p.id), minutter: r.min, aktive_dager: r.aktiveDager, km_fots: r.kmFots, km_sykkel: r.kmSykkel, km_ski: r.kmSki,
        variasjon: r.variasjon, lengste_rekke: r.rekke, aktive_reiseveier: r.reiseveier, aksjonspoeng: r.poeng })));
    },
    skjulte_lagbidrag({ p_aksjon_id }) {
      if (moderer()) return [];
      const lagAv = new Map(db().lagmedlemmer.filter(m => m.aksjon_id === p_aksjon_id).map(m => [m.deltaker_id, m.lag_id]));
      const ut = [];
      for (const { p, poeng } of aksjonsliste()) {
        const lag_id = lagAv.get(p.id);
        if (!lag_id || !p.skjult_i_lister || p.id === MEG) continue;
        const intern = meg().tilknytning === "intern" && p.tilknytning === "intern" ? 1 : 0, mitt = lag_id === lagAv.get(MEG);
        let rad = !mitt && ut.find(x => x.lag_id === lag_id);
        if (!rad) ut.push(rad = { lag_id, deltaker_id: mitt ? p.id : null, navn: mitt ? p.navn : null, antall: 0, poeng: 0, interne: 0, interne_poeng: 0 });
        rad.antall++; rad.poeng += poeng; rad.interne += intern; rad.interne_poeng += intern * poeng;
      }
      return ut;
    },
    oppslagsliste: () => db().oppslag.map(o => ({ ...o, innsendernavn: deltaker(o.innsender)?.navn ?? null })).sort((a, b) => b.oppdatert.localeCompare(a.oppdatert) || b.id - a.id),
    sett_tilknytning({ p_deltaker_id, p_tilknytning }) { krevAdmin(); deltaker(p_deltaker_id).tilknytning = p_tilknytning; lagre(); },
    sett_moderator({ p_deltaker_id, p_moderator }) { krevAdmin(); deltaker(p_deltaker_id).er_moderator = p_moderator; lagre(); },
    vurder_flagg({ p_aktivitet_id, p_godkjent }) {
      if (!moderer()) throw feil("Bare admin og moderatorer kan vurdere flaggede økter", "42501");
      const o = db().aktiviteter.find(x => x.id === p_aktivitet_id);
      if (p_godkjent) o.flagget = false; else fjern("aktiviteter", [o]);
      lagre();
    },
    slett_min_konto() { nullstillData(); },   // logg inn igjen, så er demoen som ny
  };

  const STRAVA = {
    koble: () => { meg().strava_athlete_id = 1; lagre(); return { url: location.pathname + "?strava=ok" }; },   // hopper over Strava sin egen side
    koble_fra: () => { meg().strava_athlete_id = null; lagre(); return { koblet: false }; },
    hent: () => ({ nye: 0, oppdatert: 0 }),
    status: () => ({ koblet: !!meg().strava_athlete_id, sist_hentet: new Date().toISOString() }),
    webhook_status: () => ({ aktiv: db().strava.webhook }),
    webhook_pa: () => { db().strava.webhook = true; lagre(); return { aktiv: true }; },
    webhook_av: () => { db().strava.webhook = false; lagre(); return { aktiv: false }; },
  };

  // -------------------------------------------------------------------
  // Innlogging: alle e-poster og passord slipper inn, og ingenting lagres
  // -------------------------------------------------------------------
  let meldFra = () => {};
  const SESJON = { user: { id: MEG } };
  const loggInn = () => { meldFra("SIGNED_IN", SESJON); return { data: { session: SESJON }, error: null }; };
  const loggUt = () => {
    meldFra("SIGNED_OUT", null);
    // Fyll ut skjemaet, så ingen trenger å skrive inn et ekte passord.
    setTimeout(() => { if ($("#i-epost")) { $("#i-epost").value = meg().epost; $("#i-pass").value = "demo-passord"; } }, 0);
    return { error: null };
  };
  const startPaNytt = () => { meldFra("SIGNED_OUT", null); meldFra("SIGNED_IN", SESJON); };

  window.supabase = { createClient: () => ({
    from: sporring,
    rpc: (navn, args = {}) => svar(() => {
      if (!FUNKSJONER[navn]) throw feil(`Demoen mangler funksjonen ${navn}`, "PGRST202");
      return { data: structuredClone(FUNKSJONER[navn](args) ?? null) };
    }),
    functions: { invoke: (_navn, { body }) => svar(() => ({ data: STRAVA[body.handling]() })) },
    auth: {
      onAuthStateChange: f => { meldFra = f; f("INITIAL_SESSION", SESJON); },
      signInWithPassword: async () => loggInn(),
      signUp: async ({ options }) => { meg().navn = options.data.navn; lagre(); return loggInn(); },
      signOut: async () => loggUt(),
    },
  }) };

  // -------------------------------------------------------------------
  // Demolinja øverst: velg rolle og nullstill
  // -------------------------------------------------------------------
  const velger = document.getElementById("demorolle");
  velger.value = rolle;
  velger.addEventListener("change", () => {
    rolle = velger.value; skriv(ROLLELAGER, rolle);
    Object.assign(meg(), ROLLER[rolle]); lagre();
    startPaNytt();
  });
  document.getElementById("nullstill").addEventListener("click", () => {
    nullstillData(); skriv("ta-demo-side", "hjem");
    startPaNytt(); visToast("Demoen er nullstilt");
  });
  try { localStorage.removeItem("ta-demo-v1"); } catch (e) {}   // fra den gamle demoen
})();
