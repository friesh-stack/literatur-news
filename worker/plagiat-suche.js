/**
 * Cloudflare Worker „plagiat-suche" – Internetsuche für die Plagiatsprüfung (plagiat.html).
 *
 * Aufruf:  GET https://<worker>/?q="genaue Wortfolge"
 * Antwort: {"results":[{"title","url","site","date"}]}
 *
 * Einrichten:
 *   1. Cloudflare → Workers → neuen Worker „plagiat-suche" anlegen, diesen Code einfügen.
 *   2. Unter Settings → Variables ein Secret BRAVE_KEY anlegen
 *      (Brave Search API, https://brave.com/search/api/ – es gibt einen kostenlosen Einstiegstarif).
 *   3. Die Worker-Adresse auf plagiat.html unter „Such-Dienst für das Internet" eintragen.
 * Der Schlüssel bleibt im Worker und erscheint nie auf der Website.
 */
const ERLAUBT = /^https:\/\/([a-z0-9-]+\.)*(b2r\.[a-z]{2,3}|eu-b2r\.com|github\.io)$/i;

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ERLAUBT.test(origin) ? origin : "https://eu-b2r.com",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const q = (new URL(req.url).searchParams.get("q") || "").slice(0, 300);
    if (q.length < 10) return Response.json({ results: [] }, { headers: cors });
    if (!env.BRAVE_KEY) return Response.json({ error: "BRAVE_KEY fehlt", results: [] }, { status: 500, headers: cors });

    // kleiner Cache, damit dieselbe Wortfolge nicht doppelt bezahlt wird
    const cache = caches.default, key = new Request("https://cache.local/?q=" + encodeURIComponent(q));
    const hit = await cache.match(key);
    if (hit) return new Response(hit.body, { headers: { ...cors, "Content-Type": "application/json" } });

    const r = await fetch("https://api.search.brave.com/res/v1/web/search?count=5&q=" + encodeURIComponent(q), {
      headers: { "Accept": "application/json", "X-Subscription-Token": env.BRAVE_KEY },
    });
    if (!r.ok) return Response.json({ error: "Suche " + r.status, results: [] }, { status: 502, headers: cors });
    const j = await r.json();
    const results = ((j.web && j.web.results) || []).map(x => ({
      title: x.title || "",
      url: x.url || "",
      site: (x.meta_url && x.meta_url.hostname) || "",
      date: x.page_age || x.age || "",
    }));
    const body = JSON.stringify({ results });
    await cache.put(key, new Response(body, { headers: { "Cache-Control": "max-age=604800", "Content-Type": "application/json" } }));
    return new Response(body, { headers: { ...cors, "Content-Type": "application/json" } });
  },
};
