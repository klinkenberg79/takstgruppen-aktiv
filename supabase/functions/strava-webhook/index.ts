// =====================================================================
// Strava webhook: Strava sier fra her når en deltaker lagrer, endrer
// eller sletter en økt, eller kobler fra appen.
//
// GET   Strava sjekker adressen når abonnementet lages (hub.challenge).
// POST  Hendelse. Må svare innen 2 sekunder, så jobben gjøres etterpå.
//
// Hendelsene er ikke signert av Strava. Derfor stoler vi bare på id-ene
// og henter selve økten fra Stravas API med deltakerens egen nøkkel.
// =====================================================================
import { admin, gyldigToken, koblFra, lagreOkt, stravaGet, type Tokenrad, verifyToken } from "../_shared/strava.ts";

// EdgeRuntime finnes i Supabase. Lokalt venter vi bare på jobben.
const bakgrunn = (p: Promise<unknown>) => {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  return rt ? rt.waitUntil(p) : p;
};

type Hendelse = {
  object_type: "activity" | "athlete";
  object_id: number;
  aspect_type: "create" | "update" | "delete";
  owner_id: number;
  updates?: Record<string, string>;
};

async function behandle(h: Hendelse) {
  const { data: rad } = await admin.from("strava_tokens").select("*").eq("athlete_id", h.owner_id).maybeSingle();
  if (!rad) return; // ukjent eller frakoblet utøver

  if (h.object_type === "athlete") {
    if (h.updates?.authorized === "false") await koblFra((rad as Tokenrad).deltaker_id, false);
    return;
  }
  if (h.object_type !== "activity") return;

  const token = await gyldigToken(rad as Tokenrad);
  const akt = await stravaGet(token, `/activities/${h.object_id}`);

  if (h.aspect_type === "delete" || !akt) {
    // Slett bare hvis Strava bekrefter at økten er borte.
    if (akt) return;
    const { data } = await admin.rpc("strava_slett_okt", { p_deltaker: (rad as Tokenrad).deltaker_id, p_strava_id: h.object_id });
    console.log("slett", h.object_id, data);
    return;
  }

  console.log(h.aspect_type, h.object_id, await lagreOkt((rad as Tokenrad).deltaker_id, akt));
  await admin.from("strava_tokens").update({ sist_hentet: new Date().toISOString() }).eq("deltaker_id", (rad as Tokenrad).deltaker_id);
}

Deno.serve(async req => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const challenge = url.searchParams.get("hub.challenge");
    if (url.searchParams.get("hub.mode") === "subscribe" && challenge
        && url.searchParams.get("hub.verify_token") === await verifyToken()) {
      return Response.json({ "hub.challenge": challenge });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method === "POST") {
    const h = await req.json().catch(() => null) as Hendelse | null;
    if (h?.object_id && h?.owner_id) {
      await bakgrunn(behandle(h).catch(e => console.error("Webhook feilet", h, e)));
    }
    return new Response("ok");
  }

  return new Response("Method not allowed", { status: 405 });
});
