// Liten webserver for testene: viser web/-mappen, men gir en config.js som
// peker på testdatabasen (SUPABASE_URL og SUPABASE_PUBLISHABLE_KEY).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const rot = fileURLToPath(new URL("../web/", import.meta.url));
const port = Number(process.env.PORT || 4173);
const typer = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
const config = `window.TA_CONFIG = ${JSON.stringify({ supabaseUrl: process.env.SUPABASE_URL, supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY })};`;

createServer(async (req, res) => {
  let sti = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (sti.endsWith("/")) sti += "index.html";
  if (sti === "/config.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end(config); }
  const fil = normalize(join(rot, sti));
  if (!fil.startsWith(rot)) { res.writeHead(403); return res.end(); }
  try { const data = await readFile(fil); res.writeHead(200, { "Content-Type": typer[extname(fil)] || "application/octet-stream" }); res.end(data); }
  catch { res.writeHead(404); res.end("Finnes ikke"); }
}).listen(port, () => console.log(`Testserver på http://localhost:${port}`));
