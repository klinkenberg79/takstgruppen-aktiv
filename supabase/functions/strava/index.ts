// =====================================================================
// Strava: tilkobling (OAuth), manuell henting og admin av webhook.
//
// GET  ?code=…&state=…      Strava sender deltakeren hit etter «Godkjenn».
// POST { handling: … }      Kalles fra appen med innlogget bruker:
//        koble        -> { url } til Stravas godkjenningsside
//        status       -> { koblet, sist_hentet }
//        hent         -> henter de siste dagene nå
//        koble_fra    -> sletter nøklene og varsler Strava
//        webhook_status / webhook_pa / webhook_av  (bare admin)
// =====================================================================
import {
  admin, APP_URL, CALLBACK_URL, cors, hemmelig, hentSiste, json, koblFra, lagState, lesState,
  STRAVA, stravaToken, type Tokenrad, verifyToken, WEBHOOK_URL,
} from "../_shared/strava.ts";

const tilAppen = (params: Record<string, string>) =>
  new Response(null, { status: 302, headers: { Location: `${APP_URL}?${new URLSearchParams(params)}` } });

// ---------------------------------------------------------------------
// Tilbake fra Strava
// ---------------------------------------------------------------------
async function tilbakeFraStrava(url: URL): Promise<Response> {
  const deltakerId = await lesState(url.searchParams.get("state") || "");
  if (!deltakerId) return tilAppen({ strava: "utlopt" });
  if (url.searchParams.get("error")) return tilAppen({ strava: "avbrutt" });

  const scope = url.searchParams.get("scope") || "";
  if (!scope.includes("activity:read")) return tilAppen({ strava: "mangler_tilgang" });

  // Hvert steg får et navn, så appen og loggen viser hvor det stoppet.
  let steg = "token";
  try {
    const svar = await stravaToken({ grant_type: "authorization_code", code: url.searchParams.get("code") || "" });
    const athleteId = svar.athlete?.id;
    if (!athleteId) throw new Error("Strava sendte ikke athlete-id");

    steg = "lagre";
    const { data: annen, error: feilAnnen } = await admin.from("deltakere").select("id")
      .eq("strava_athlete_id", athleteId).neq("id", deltakerId).maybeSingle();
    if (feilAnnen) throw feilAnnen;
    if (annen) return tilAppen({ strava: "opptatt" });

    const rad: Tokenrad = {
      deltaker_id: deltakerId, athlete_id: athleteId, access_token: svar.access_token,
      refresh_token: svar.refresh_token, expires_at: new Date(svar.expires_at * 1000).toISOString(),
    };
    const t = await admin.from("strava_tokens").upsert({ ...rad, scope, oppdatert: new Date().toISOString() });
    if (t.error) throw t.error;
    const d = await admin.from("deltakere").update({ strava_athlete_id: athleteId }).eq("id", deltakerId);
    if (d.error) throw d.error;
  } catch (e) {
    console.error(`Strava-tilkobling feilet i steg «${steg}»:`, e instanceof Error ? e.message : JSON.stringify(e));
    return tilAppen({ strava: "feil", steg });
  }

  // Koblingen er lagret. Feiler første henting, kan deltakeren trykke «Hent nå».
  try {
    const { data: rad } = await admin.from("strava_tokens").select("*").eq("deltaker_id", deltakerId).single();
    const res = await hentSiste(rad as Tokenrad);
    return tilAppen({ strava: "ok", antall: String((res.ny || 0) + (res.oppdatert || 0)) });
  } catch (e) {
    console.error("Første henting fra Strava feilet:", e instanceof Error ? e.message : JSON.stringify(e));
    return tilAppen({ strava: "ok_uten_henting" });
  }
}

// ---------------------------------------------------------------------
// Webhook (én per Strava-app)
// ---------------------------------------------------------------------
const appNokler = () => ({ client_id: hemmelig("STRAVA_CLIENT_ID"), client_secret: hemmelig("STRAVA_CLIENT_SECRET") });

async function webhookListe() {
  const r = await fetch(`${STRAVA}/api/v3/push_subscriptions?${new URLSearchParams(appNokler())}`);
  if (!r.ok) throw new Error(`Strava svarte ${r.status}: ${await r.text()}`);
  return await r.json() as { id: number; callback_url: string }[];
}

async function webhook(handling: string) {
  const liste = await webhookListe();
  if (handling === "webhook_pa") {
    if (liste.some(s => s.callback_url === WEBHOOK_URL)) return { aktiv: true };
    // Strava tillater bare ett abonnement per app. Fjern et gammelt med feil adresse.
    for (const s of liste) await fetch(`${STRAVA}/api/v3/push_subscriptions/${s.id}?${new URLSearchParams(appNokler())}`, { method: "DELETE" });
    const r = await fetch(`${STRAVA}/api/v3/push_subscriptions`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...appNokler(), callback_url: WEBHOOK_URL, verify_token: await verifyToken() }),
    });
    if (!r.ok) throw new Error(`Strava svarte ${r.status}: ${await r.text()}`);
    return { aktiv: true };
  }
  if (handling === "webhook_av") {
    for (const s of liste) await fetch(`${STRAVA}/api/v3/push_subscriptions/${s.id}?${new URLSearchParams(appNokler())}`, { method: "DELETE" });
    return { aktiv: false };
  }
  return { aktiv: liste.some(s => s.callback_url === WEBHOOK_URL) };
}

// ---------------------------------------------------------------------
// Kall fra appen
// ---------------------------------------------------------------------
async function fraAppen(req: Request): Promise<Response> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: bruker, error } = await admin.auth.getUser(jwt);
  if (error || !bruker?.user) return json({ feil: "Du må være logget inn." }, 401);
  const uid = bruker.user.id;

  const { handling } = await req.json().catch(() => ({}));
  try {
    switch (handling) {
      case "koble": {
        const url = `${STRAVA}/oauth/authorize?${new URLSearchParams({
          client_id: hemmelig("STRAVA_CLIENT_ID"), redirect_uri: CALLBACK_URL, response_type: "code",
          approval_prompt: "auto", scope: "read,activity:read_all", state: await lagState(uid),
        })}`;
        return json({ url });
      }
      case "status": {
        const { data } = await admin.from("strava_tokens").select("sist_hentet").eq("deltaker_id", uid).maybeSingle();
        return json({ koblet: !!data, sist_hentet: data?.sist_hentet ?? null });
      }
      case "hent": {
        const { data: rad } = await admin.from("strava_tokens").select("*").eq("deltaker_id", uid).maybeSingle();
        if (!rad) return json({ feil: "Du er ikke koblet til Strava." }, 400);
        const res = await hentSiste(rad as Tokenrad);
        return json({ nye: res.ny || 0, oppdatert: res.oppdatert || 0 });
      }
      case "koble_fra":
        await koblFra(uid, true);
        return json({ koblet: false });
      case "webhook_status":
      case "webhook_pa":
      case "webhook_av": {
        const { data: meg } = await admin.from("deltakere").select("er_admin").eq("id", uid).maybeSingle();
        if (!meg?.er_admin) return json({ feil: "Bare admin kan gjøre dette." }, 403);
        return json(await webhook(handling));
      }
      default:
        return json({ feil: "Ukjent handling" }, 400);
    }
  } catch (e) {
    console.error(handling, e instanceof Error ? e.message : JSON.stringify(e));
    const melding = e instanceof Error ? e.message : String(e);
    return json({ feil: melding.startsWith("Mangler hemmeligheten") ? melding : "Noe gikk galt mot Strava. Prøv igjen om litt." }, 500);
  }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.has("state")) return tilbakeFraStrava(url);
  if (req.method === "POST") return fraAppen(req);
  return new Response("Takstgruppen Aktiv: Strava", { status: 200 });
});
