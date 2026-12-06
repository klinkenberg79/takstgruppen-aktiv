// =====================================================================
// Felles kode for Strava-funksjonene.
// Hemmeligheter (settes i Supabase: Edge Functions -> Secrets):
//   STRAVA_CLIENT_ID      tallet fra strava.com/settings/api
//   STRAVA_CLIENT_SECRET  «Client Secret» fra samme side
//   APP_URL               (valgfri) adressen til appen
// Supabase legger selv inn SUPABASE_URL og servernøkkelen.
// =====================================================================
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const STRAVA = "https://www.strava.com";
export const APP_URL = Deno.env.get("APP_URL") || "https://klinkenberg79.github.io/takstgruppen-aktiv/";
export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
export const WEBHOOK_URL = `${SUPABASE_URL}/functions/v1/strava-webhook`;
export const CALLBACK_URL = `${SUPABASE_URL}/functions/v1/strava`;

export function hemmelig(navn: string): string {
  const v = Deno.env.get(navn)?.trim();  // tåler mellomrom/linjeskift fra liming
  if (!v) throw new Error(`Mangler hemmeligheten ${navn} i Supabase (Edge Functions -> Secrets).`);
  return v;
}

// Servernøkkel: ny «secret key» hvis den finnes, ellers gammel service_role.
function serverNokkel(): string {
  const nye = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (nye) {
    try {
      const k = JSON.parse(nye);
      if (k.default) return k.default;
      const forste = Object.values(k)[0];
      if (typeof forste === "string") return forste;
    } catch { /* faller tilbake */ }
  }
  return hemmelig("SUPABASE_SERVICE_ROLE_KEY");
}

export const admin: SupabaseClient = createClient(SUPABASE_URL, serverNokkel(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------------------------------------------------------------------
// Signering (state i OAuth og verify_token for webhook)
// ---------------------------------------------------------------------
const enc = new TextEncoder();
const b64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(tekst: string): Promise<string> {
  const nokkel = await crypto.subtle.importKey("raw", enc.encode(hemmelig("STRAVA_CLIENT_SECRET")),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", nokkel, enc.encode(tekst)));
}

export async function lagState(deltakerId: string): Promise<string> {
  const data = b64url(enc.encode(JSON.stringify({ u: deltakerId, x: Date.now() + 15 * 60_000 })));
  return `${data}.${await hmac(data)}`;
}

export async function lesState(state: string): Promise<string | null> {
  const [data, sig] = state.split(".");
  if (!data || !sig || sig !== await hmac(data)) return null;
  try {
    const { u, x } = JSON.parse(atob(data.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof u === "string" && Date.now() < x ? u : null;
  } catch { return null; }
}

// Avledet fra client secret, så det ikke trengs en egen hemmelighet.
export const verifyToken = () => hmac("strava-webhook");

// ---------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------
export type Tokenrad = { deltaker_id: string; athlete_id: number; access_token: string; refresh_token: string; expires_at: string };

export async function stravaToken(body: Record<string, string>) {
  const r = await fetch(`${STRAVA}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: hemmelig("STRAVA_CLIENT_ID"), client_secret: hemmelig("STRAVA_CLIENT_SECRET"), ...body }),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Strava svarte ${r.status} på token: ${JSON.stringify(json)}`);
  return json as { access_token: string; refresh_token: string; expires_at: number; athlete?: { id: number }; };
}

// Gyldig access token, fornyes ved behov.
export async function gyldigToken(rad: Tokenrad): Promise<string> {
  if (new Date(rad.expires_at).getTime() - Date.now() > 120_000) return rad.access_token;
  const ny = await stravaToken({ grant_type: "refresh_token", refresh_token: rad.refresh_token });
  const { error } = await admin.from("strava_tokens").update({
    access_token: ny.access_token, refresh_token: ny.refresh_token,
    expires_at: new Date(ny.expires_at * 1000).toISOString(), oppdatert: new Date().toISOString(),
  }).eq("deltaker_id", rad.deltaker_id);
  if (error) throw error;
  return ny.access_token;
}

export async function stravaGet(token: string, sti: string) {
  const r = await fetch(`${STRAVA}/api/v3${sti}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Strava svarte ${r.status} på ${sti.split("?")[0]}: ${await r.text()}`);
  return r.json();
}

// ---------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------
export async function lagreOkt(deltakerId: string, akt: unknown): Promise<string> {
  const { data, error } = await admin.rpc("strava_lagre_okt", { p_deltaker: deltakerId, p_akt: akt });
  if (error) throw error;
  return data as string;
}

// Henter de siste dagene (fristen er 3 dager, så 5 dager holder godt).
export async function hentSiste(rad: Tokenrad, dager = 5) {
  const token = await gyldigToken(rad);
  const etter = Math.floor(Date.now() / 1000) - dager * 86_400;
  const resultat: Record<string, number> = {};
  for (let side = 1; side <= 3; side++) {
    const liste = await stravaGet(token, `/athlete/activities?after=${etter}&per_page=100&page=${side}`) as unknown[] | null;
    if (!liste?.length) break;
    for (const akt of liste) {
      const utfall = await lagreOkt(rad.deltaker_id, akt);
      resultat[utfall] = (resultat[utfall] || 0) + 1;
    }
    if (liste.length < 100) break;
  }
  await admin.from("strava_tokens").update({ sist_hentet: new Date().toISOString() }).eq("deltaker_id", rad.deltaker_id);
  return resultat;
}

export async function koblFra(deltakerId: string, varsleStrava: boolean) {
  const { data: rad } = await admin.from("strava_tokens").select("*").eq("deltaker_id", deltakerId).maybeSingle();
  if (rad && varsleStrava) {
    try {
      const token = await gyldigToken(rad as Tokenrad);
      await fetch(`${STRAVA}/oauth/deauthorize`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    } catch (e) { console.error("Klarte ikke å varsle Strava om frakobling", e); }
  }
  await admin.from("strava_tokens").delete().eq("deltaker_id", deltakerId);
  await admin.from("deltakere").update({ strava_athlete_id: null }).eq("id", deltakerId);
}

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
