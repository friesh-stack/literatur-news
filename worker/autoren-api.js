/**
 * Cloudflare Worker „autoren-api" – Autorenseiten für Lesezeichen (eu-b2r.com, db2r.de)
 *
 * Was er macht:
 *  - Autorinnen und Autoren richten in der Autoren-App ihre Seite selbst ein (Registrierung → Zugangsschlüssel).
 *  - Die App speichert und veröffentlicht die Seite, lädt Cover und Fotos hoch.
 *  - Testphase 30 Tage, danach nur sichtbar, solange „bezahlt bis" in der Zukunft liegt.
 *    Ist das Datum abgelaufen oder das Konto gesperrt, ist die Seite automatisch offline
 *    und die App kann nicht mehr veröffentlichen. Die Daten bleiben erhalten (Reaktivierung möglich).
 *  - Verwaltung (Freischalten, Sperren, „bezahlt bis", neuer Schlüssel) über admin-autoren.html.
 *
 * Einrichten (einmalig, im Cloudflare-Dashboard):
 *  1. Workers & Pages → Create → Worker, Name „autoren-api", diesen Code einfügen, Deploy.
 *  2. Storage & Databases → KV → Create namespace „AUTOREN".
 *  3. Worker → Settings → Bindings → KV namespace: Variable name AUTOREN → Namespace AUTOREN.
 *  4. Worker → Settings → Variables and Secrets → Secret ADMIN_KEY (langes eigenes Passwort, nur für die Verwaltung).
 *  Optional: TEST_TAGE (Standard 30), ZAHLUNG_SECRET (für spätere automatische Zahlungsmeldungen).
 */

const TEST_TAGE_STD = 30;
const MAX_SEITE = 300 * 1024;       // Seite als JSON
const MAX_BILD = 800 * 1024;        // ein Bild
const MAX_BILDER = 40;              // Bilder je Konto
const RESERVIERT = new Set(["admin", "api", "app", "autor", "autoren", "neu", "test", "beispiel-lena-duenberg", "impressum", "datenschutz", "lesezeichen", "eu-b2r", "db2r", "hilfe", "login"]);
const ERLAUBT = /^https?:\/\/(([a-z0-9-]+\.)*(eu-b2r\.com|db2r\.de|[a-z]{1,4}b2r\.[a-z]{2,3})|friesh-stack\.github\.io)$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

const tag = () => new Date().toISOString().slice(0, 10);
const plusTage = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function gleich(a, b) { if (!a || !b || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ERLAUBT.test(o) ? o : "https://eu-b2r.com",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Key",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
const json = (req, d, status = 200, extra = {}) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req), ...extra } });
const fehler = (req, status, code, text) => json(req, { fehler: code, text }, status);

/* ---------- Status ---------- */
function status(k) {
  if (!k) return "unbekannt";
  if (k.status === "gesperrt") return "gesperrt";
  const ende = [k.test_bis, k.bezahlt_bis].filter(Boolean).sort().pop() || "";
  return ende >= tag() ? (k.bezahlt_bis && k.bezahlt_bis >= tag() ? "aktiv" : "test") : "abgelaufen";
}
const sichtbar = k => ["aktiv", "test"].includes(status(k));
const kontoOeffentlich = k => ({ slug: k.slug, name: k.name, status: status(k), test_bis: k.test_bis, bezahlt_bis: k.bezahlt_bis || null, erstellt: k.erstellt });

/* ---------- Bereinigen (nur erlaubte Felder, Längen begrenzt, nur https-Links) ---------- */
const S = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const U = v => { const s = S(v, 500); return /^https:\/\/[^\s"<>]+$/i.test(s) ? s : ""; };
const D = v => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(v || "")) ? String(v) : "";
function bereinigen(x, slug, basis) {
  x = x && typeof x === "object" ? x : {};
  const bild = v => { const u = U(v); return u.startsWith(basis + "/bild/" + slug + "/") || /^https:\/\//.test(u) ? u : ""; };
  return {
    id: slug,
    name: S(x.name, 120), ort: S(x.ort, 120), sprache: S(x.sprache, 5), kurz: S(x.kurz, 300), bio: S(x.bio, 2500),
    web: U(x.web), foto: bild(x.foto),
    werke: (Array.isArray(x.werke) ? x.werke : []).slice(0, 30).map(w => ({
      titel: S(w.titel, 200), untertitel: S(w.untertitel, 200), status: S(w.status, 60), art: S(w.art, 60), jahr: S(w.jahr, 10),
      seiten: S(w.seiten, 10), verlag: S(w.verlag, 120), isbn: S(w.isbn, 20), cover: bild(w.cover), text: S(w.text, 900),
      beschreibung: S(w.beschreibung, 4000), satz: S(w.satz, 300), leseprobe: S(w.leseprobe, 12000),
      shops: (Array.isArray(w.shops) ? w.shops : []).slice(0, 6).map(s => ({ name: S(s.name, 60), url: U(s.url) })).filter(s => s.url),
      ebook: { preis: S(w.ebook && w.ebook.preis, 20), url: U(w.ebook && w.ebook.url), formate: S(w.ebook && w.ebook.formate, 40) },
    })).filter(w => w.titel),
    beitraege: (Array.isArray(x.beitraege) ? x.beitraege : []).slice(0, 60).map(b => ({ id: S(b.id, 40), datum: D(b.datum), titel: S(b.titel, 200), text: S(b.text, 15000), bild: bild(b.bild) })).filter(b => b.titel || b.text),
    lesungen: (Array.isArray(x.lesungen) ? x.lesungen : []).slice(0, 60).map(l => ({ datum: D(l.datum), ort: S(l.ort, 160), titel: S(l.titel, 200), link: U(l.link) })).filter(l => l.datum),
    ki: !!x.ki,
  };
}

/* ---------- Konto aus Schlüssel ---------- */
async function konto(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+([A-Za-z0-9_-]{20,100})$/);
  if (!m) return null;
  const [slug] = m[1].split("_");
  const k = await env.AUTOREN.get("konto:" + slug, "json");
  if (!k) return null;
  return gleich(await sha(m[1]), k.hash) ? k : null;
}
async function neuerSchluessel(slug) {
  const roh = new Uint8Array(24); crypto.getRandomValues(roh);
  const s = slug + "_" + b64url(roh).replace(/_/g, "x");
  return { schluessel: s, hash: await sha(s) };
}

async function zaehlen(env, slug) {
  const key = "aufrufe:" + slug + ":" + tag().slice(0, 7);
  const n = parseInt(await env.AUTOREN.get(key) || "0", 10) + 1;
  await env.AUTOREN.put(key, String(n), { expirationTtl: 60 * 60 * 24 * 400 });
}
async function aufrufe(env, slug) {
  const out = {};
  const l = await env.AUTOREN.list({ prefix: "aufrufe:" + slug + ":" });
  for (const k of l.keys) out[k.name.split(":")[2]] = parseInt(await env.AUTOREN.get(k.name) || "0", 10);
  return out;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (!env.AUTOREN) return fehler(req, 500, "kv_fehlt", "KV-Bindung AUTOREN fehlt");
    const url = new URL(req.url), p = url.pathname.replace(/\/+$/, "") || "/", basis = url.origin;
    try {
      /* ----- öffentlich ----- */
      if (req.method === "GET" && p === "/") return json(req, { dienst: "autoren-api", ok: true });

      if (req.method === "GET" && p === "/frei") {
        const s = S(url.searchParams.get("slug"), 40).toLowerCase();
        const ok = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(s) && !RESERVIERT.has(s) && !(await env.AUTOREN.get("konto:" + s));
        return json(req, { slug: s, frei: ok });
      }

      if (req.method === "POST" && p === "/registrieren") {
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "rl:" + ip + ":" + tag();
        const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= 5) return fehler(req, 429, "zu_oft", "Zu viele Registrierungen heute.");
        const b = await req.json().catch(() => ({}));
        const slug = S(b.slug, 40).toLowerCase(), name = S(b.name, 120), email = S(b.email, 160);
        if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug) || RESERVIERT.has(slug)) return fehler(req, 400, "slug", "Adresse ungültig.");
        if (!name) return fehler(req, 400, "name", "Name fehlt.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fehler(req, 400, "email", "E-Mail ungültig.");
        if (!b.agb) return fehler(req, 400, "agb", "Bedingungen nicht bestätigt.");
        if (await env.AUTOREN.get("konto:" + slug)) return fehler(req, 409, "vergeben", "Adresse ist schon vergeben.");
        const { schluessel, hash } = await neuerSchluessel(slug);
        const testTage = parseInt(env.TEST_TAGE || TEST_TAGE_STD, 10);
        const k = { slug, name, email, hash, erstellt: tag(), test_bis: plusTage(tag(), testTage), bezahlt_bis: null, status: "ok", bilder: 0 };
        await env.AUTOREN.put("konto:" + slug, JSON.stringify(k));
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        return json(req, { ok: true, schluessel, konto: kontoOeffentlich(k) }, 201);
      }

      let m;
      if (req.method === "GET" && (m = p.match(/^\/seite\/([a-z0-9-]{3,40})$/))) {
        const k = await env.AUTOREN.get("konto:" + m[1], "json");
        if (!k) return fehler(req, 404, "unbekannt", "Keine Seite.");
        if (!sichtbar(k)) return json(req, { fehler: "inaktiv", status: status(k) === "gesperrt" ? "gesperrt" : "pausiert", name: k.name }, 410);
        const s = await env.AUTOREN.get("seite:" + m[1], "json");
        if (!s) return fehler(req, 404, "leer", "Noch nichts veröffentlicht.");
        if (url.searchParams.get("zaehlen") !== "0") await zaehlen(env, m[1]);
        return json(req, s, 200, { "Cache-Control": "public, max-age=60" });
      }

      if (req.method === "GET" && p === "/liste") {
        const out = [];
        let cursor;
        do {
          const l = await env.AUTOREN.list({ prefix: "konto:", cursor });
          for (const key of l.keys) {
            const k = await env.AUTOREN.get(key.name, "json");
            if (!k || !sichtbar(k)) continue;
            const s = await env.AUTOREN.get("seite:" + k.slug, "json");
            if (!s) continue;
            out.push({ id: k.slug, name: s.name, ort: s.ort, kurz: s.kurz, werke: (s.werke || []).slice(0, 1).map(w => ({ titel: w.titel, cover: w.cover, art: w.art })), anzahl: (s.werke || []).length, aktualisiert: s.aktualisiert });
          }
          cursor = l.list_complete ? null : l.cursor;
        } while (cursor);
        return json(req, { autoren: out }, 200, { "Cache-Control": "public, max-age=120" });
      }

      if (req.method === "GET" && (m = p.match(/^\/bild\/([a-z0-9-]{3,40})\/([a-z0-9]{6,40})$/))) {
        const { value, metadata } = await env.AUTOREN.getWithMetadata("bild:" + m[1] + ":" + m[2], "arrayBuffer");
        if (!value) return new Response("nicht gefunden", { status: 404, headers: cors(req) });
        return new Response(value, { headers: { "Content-Type": (metadata && metadata.typ) || "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", ...cors(req) } });
      }

      if (req.method === "POST" && p === "/melden") {
        const b = await req.json().catch(() => ({}));
        const slug = S(b.slug, 40), grund = S(b.grund, 1000);
        if (!slug || !grund) return fehler(req, 400, "daten", "Angaben fehlen.");
        await env.AUTOREN.put("meldung:" + Date.now() + ":" + slug, JSON.stringify({ slug, grund, datum: new Date().toISOString() }), { expirationTtl: 60 * 60 * 24 * 180 });
        return json(req, { ok: true });
      }

      /* ----- mit Zugangsschlüssel ----- */
      if (["/konto", "/konto/einstellungen", "/seite", "/bild"].includes(p) || p.startsWith("/bild/")) {
        const k = await konto(req, env);
        if (!k) return fehler(req, 401, "schluessel", "Zugangsschlüssel ungültig.");

        if (req.method === "GET" && p === "/konto") return json(req, { konto: kontoOeffentlich(k), aufrufe: await aufrufe(env, k.slug), nachrichten: k.nachrichten || null });

        /* Nachrichten-Wünsche (Regionen, Themen, täglich/wöchentlich) – für die App und einen späteren E-Mail-Versand */
        if (req.method === "PUT" && p === "/konto/einstellungen") {
          const b = await req.json().catch(() => ({}));
          const n = b.nachrichten || {};
          k.nachrichten = {
            laender: (Array.isArray(n.laender) ? n.laender : []).slice(0, 12).map(x => S(x, 4).toUpperCase()).filter(Boolean),
            international: !!n.international,
            stichworte: (Array.isArray(n.stichworte) ? n.stichworte : []).slice(0, 20).map(x => S(x, 40)).filter(Boolean),
            termine: !!n.termine,
            haeufigkeit: n.haeufigkeit === "woechentlich" ? "woechentlich" : "taeglich",
            email: !!n.email,
          };
          await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
          return json(req, { ok: true, nachrichten: k.nachrichten });
        }

        if (req.method === "PUT" && p === "/seite") {
          if (status(k) === "gesperrt") return fehler(req, 403, "gesperrt", "Konto gesperrt.");
          if (!sichtbar(k)) return fehler(req, 402, "abgelaufen", "Testphase bzw. Abo abgelaufen.");
          const roh = await req.text();
          if (roh.length > MAX_SEITE) return fehler(req, 413, "gross", "Seite zu groß.");
          let x; try { x = JSON.parse(roh); } catch (e) { return fehler(req, 400, "json", "Ungültige Daten."); }
          const s = bereinigen(x, k.slug, basis);
          if (!s.name) s.name = k.name;
          s.aktualisiert = new Date().toISOString();
          await env.AUTOREN.put("seite:" + k.slug, JSON.stringify(s));
          return json(req, { ok: true, aktualisiert: s.aktualisiert, konto: kontoOeffentlich(k) });
        }

        if (req.method === "POST" && p === "/bild") {
          if (!sichtbar(k)) return fehler(req, 402, "abgelaufen", "Testphase bzw. Abo abgelaufen.");
          const typ = (req.headers.get("Content-Type") || "").split(";")[0];
          if (!["image/jpeg", "image/png", "image/webp"].includes(typ)) return fehler(req, 415, "typ", "Nur JPEG, PNG oder WebP.");
          const buf = await req.arrayBuffer();
          if (buf.byteLength > MAX_BILD) return fehler(req, 413, "gross", "Bild zu groß.");
          if ((k.bilder || 0) >= MAX_BILDER) return fehler(req, 429, "viele", "Zu viele Bilder.");
          const id = b64url(crypto.getRandomValues(new Uint8Array(9))).toLowerCase().replace(/[^a-z0-9]/g, "") + Date.now().toString(36);
          await env.AUTOREN.put("bild:" + k.slug + ":" + id, buf, { metadata: { typ } });
          k.bilder = (k.bilder || 0) + 1; await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
          return json(req, { ok: true, url: basis + "/bild/" + k.slug + "/" + id }, 201);
        }

        if (req.method === "DELETE" && (m = p.match(/^\/bild\/([a-z0-9]{6,40})$/))) {
          await env.AUTOREN.delete("bild:" + k.slug + ":" + m[1]);
          k.bilder = Math.max(0, (k.bilder || 1) - 1); await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
          return json(req, { ok: true });
        }
      }

      /* ----- Verwaltung ----- */
      if (p.startsWith("/admin")) {
        if (!env.ADMIN_KEY || !gleich(req.headers.get("X-Admin-Key") || "", env.ADMIN_KEY)) return fehler(req, 401, "admin", "Kein Zugriff.");
        if (req.method === "GET" && p === "/admin/konten") {
          const out = [];
          let cursor;
          do {
            const l = await env.AUTOREN.list({ prefix: "konto:", cursor });
            for (const key of l.keys) {
              const k = await env.AUTOREN.get(key.name, "json"); if (!k) continue;
              const s = await env.AUTOREN.get("seite:" + k.slug, "json");
              out.push({ ...kontoOeffentlich(k), email: k.email, notiz: k.notiz || "", bilder: k.bilder || 0, veroeffentlicht: s ? s.aktualisiert : null, aufrufe: await aufrufe(env, k.slug) });
            }
            cursor = l.list_complete ? null : l.cursor;
          } while (cursor);
          const meld = [];
          for (const key of (await env.AUTOREN.list({ prefix: "meldung:" })).keys) meld.push({ key: key.name, ...(await env.AUTOREN.get(key.name, "json")) });
          return json(req, { konten: out, meldungen: meld, heute: tag() });
        }
        if (req.method === "POST" && p === "/admin/konto") {
          const b = await req.json().catch(() => ({}));
          const k = await env.AUTOREN.get("konto:" + S(b.slug, 40), "json");
          if (!k) return fehler(req, 404, "unbekannt", "Konto nicht gefunden.");
          if (b.status === "gesperrt" || b.status === "ok") k.status = b.status;
          if ("bezahlt_bis" in b) k.bezahlt_bis = D(b.bezahlt_bis) || null;
          if ("test_bis" in b && D(b.test_bis)) k.test_bis = D(b.test_bis);
          if ("notiz" in b) k.notiz = S(b.notiz, 500);
          let schluessel;
          if (b.neuer_schluessel) { const n = await neuerSchluessel(k.slug); schluessel = n.schluessel; k.hash = n.hash; }
          await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
          return json(req, { ok: true, konto: kontoOeffentlich(k), schluessel });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/konto\/([a-z0-9-]{3,40})$/))) {
          const slug = m[1];
          for (const pre of ["bild:" + slug + ":", "aufrufe:" + slug + ":"]) for (const key of (await env.AUTOREN.list({ prefix: pre })).keys) await env.AUTOREN.delete(key.name);
          await env.AUTOREN.delete("seite:" + slug); await env.AUTOREN.delete("konto:" + slug);
          return json(req, { ok: true });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/meldung\/(.+)$/))) { await env.AUTOREN.delete(decodeURIComponent(m[1])); return json(req, { ok: true }); }
      }

      /* ----- spätere automatische Zahlungsmeldung (z. B. Digistore24/Stripe über einen Automations-Dienst) ----- */
      if (req.method === "POST" && p === "/zahlung") {
        if (!env.ZAHLUNG_SECRET || !gleich(url.searchParams.get("secret") || "", env.ZAHLUNG_SECRET)) return fehler(req, 401, "secret", "Kein Zugriff.");
        const b = await req.json().catch(() => ({}));
        const k = await env.AUTOREN.get("konto:" + S(b.slug, 40), "json");
        if (!k) return fehler(req, 404, "unbekannt", "Konto nicht gefunden.");
        const monate = Math.min(24, Math.max(1, parseInt(b.monate || 1, 10)));
        const ab = [k.bezahlt_bis, tag()].filter(Boolean).sort().pop();
        const d = new Date(ab + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + monate);
        k.bezahlt_bis = d.toISOString().slice(0, 10); if (k.status === "gesperrt" && b.entsperren) k.status = "ok";
        await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
        return json(req, { ok: true, konto: kontoOeffentlich(k) });
      }

      return fehler(req, 404, "pfad", "Unbekannter Pfad.");
    } catch (e) {
      return fehler(req, 500, "intern", String(e && e.message || e).slice(0, 200));
    }
  },
};
