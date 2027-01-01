/**
 * Cloudflare Worker „autoren-api" – Autorenseiten für das Literarische Trio (eu-b2r.com, db2r.de)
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
 *
 * Automatische Zahlung (Stripe):
 *  - Buch-Werkstatt verkaufen: Secret STRIPE_SECRET_KEY (eingeschränkter Schlüssel mit Schreibrecht für Checkout Sessions) und Variable BUCH_VERKAUF = an
 *  - Secret STRIPE_WEBHOOK_SECRET (beginnt mit whsec_…), Webhook-Ziel https://autoren-api.friesh.workers.dev/stripe
 *    mit den Ereignissen checkout.session.completed und invoice.paid.
 *  - Optional Variable JAHR_AB_CENT (Standard 5000): Einmalzahlungen ab diesem Betrag zählen als 1 Jahr, sonst 1 Monat.
 *
 * E-Mails (Brevo):
 *  - Secret BREVO_KEY (API-Schlüssel von brevo.com), Variable MAIL_ABSENDER (bei Brevo bestätigte Absenderadresse).
 *  - Trigger events → Cron: täglich, z. B. „0 6 * * *“ (07:00 Uhr Winterzeit) für Erinnerungen und Nachrichten.
 *  Ohne BREVO_KEY wird keine Mail verschickt, alles andere läuft normal.
 *
 * Pakete:
 *  - Basis: eigene Autorenseite. Plus: zusätzlich Handschrift-Erkennung, KI-Textvorschläge, Nachrichten per E-Mail.
 *  - In der Testphase ist alles freigeschaltet. Danach Plus über Aktivierungscodes (Verwaltung → Codes erzeugen)
 *    oder in der Verwaltung von Hand („Plus bis“).
 *  - Optional: KI_URL (Standard: blue-lagune-proxy), KI_LIMIT (KI-Aufrufe je Konto und Tag, Standard 80).
 *
 * Kommentare und Sterne zu den Leser-Werken (werke.json):
 *  - Jedes Werk ist ab dem ersten Erscheinen auf der Seite für KOMMENTAR_STUNDEN (Standard 48) zum Kommentieren offen,
 *    danach schließt es sich von selbst. Kommentare erscheinen sofort; löschen über admin-autoren.html.
 *  - Optional: WERKE_URL (Standard https://eu-b2r.com/werke.json).
 *
 * Eingereichte Werke (Formular „Beitrag einreichen“): landen als Einreichung, werden in admin-autoren.html freigegeben
 *  und sind danach über GET /werke auf allen Seiten des Literarischen Trios sichtbar.
 */

const TEST_TAGE_STD = 30;
const MAX_SEITE = 300 * 1024;       // Seite als JSON
const MAX_BILD = 800 * 1024;        // ein Bild
const MAX_BILDER = 40;              // Bilder je Konto
const MAX_MANU = 20 * 1024 * 1024;  // ein Manuskript (PDF, Word, EPUB …), KV fasst bis 25 MB je Eintrag
const MAX_MANUS = 10;               // Manuskripte je Konto
const MANU_TYPEN = { "application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "application/msword": "doc", "application/epub+zip": "epub", "application/vnd.oasis.opendocument.text": "odt", "application/rtf": "rtf", "text/rtf": "rtf", "text/plain": "txt" };
const RESERVIERT = new Set(["admin", "api", "app", "autor", "autoren", "neu", "test", "beispiel-lena-duenberg", "impressum", "datenschutz", "lesezeichen", "eu-b2r", "db2r", "hilfe", "login"]);
const ERLAUBT = /^https?:\/\/(([a-z0-9-]+\.)*(eu-b2r\.com|db2r\.de|[a-z-]{1,5}b2r\.[a-z]{2,3})|friesh-stack\.github\.io)$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

const tag = () => new Date().toISOString().slice(0, 10);
const plusTage = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function gleich(a, b) { if (!a || !b || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ERLAUBT.test(o) ? o : (new URL(req.url).pathname === "/erklaeren" ? "*" : "https://eu-b2r.com"), /* /erklaeren: auch heruntergeladene Web-Bücher (Origin null); Limit je IP */
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Key, X-Dateiname, X-Werk, X-Token",
    "Access-Control-Expose-Headers": "Content-Disposition",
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
const plusAktiv = k => sichtbar(k) && (status(k) === "test" || !!(k.plus_bis && k.plus_bis >= tag()));
const kontoOeffentlich = k => ({ slug: k.slug, name: k.name, status: status(k), test_bis: k.test_bis, bezahlt_bis: k.bezahlt_bis || null, plus_bis: k.plus_bis || null, plus: plusAktiv(k), erstellt: k.erstellt });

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
    galerie: (Array.isArray(x.galerie) ? x.galerie : []).slice(0, 12).map(g => ({ bild: bild(g && g.bild), text: S(g && g.text, 240) })).filter(g => g.bild),
    werke: (Array.isArray(x.werke) ? x.werke : []).slice(0, 30).map(w => ({
      titel: S(w.titel, 200), untertitel: S(w.untertitel, 200), status: S(w.status, 60), art: S(w.art, 60), jahr: S(w.jahr, 10),
      seiten: S(w.seiten, 10), verlag: S(w.verlag, 120), isbn: S(w.isbn, 20), cover: bild(w.cover), text: S(w.text, 900),
      beschreibung: S(w.beschreibung, 4000), satz: S(w.satz, 300), leseprobe: S(w.leseprobe, 12000),
      shops: (Array.isArray(w.shops) ? w.shops : []).slice(0, 6).map(s => ({ name: S(s.name, 60), url: U(s.url) })).filter(s => s.url),
      bilder: (Array.isArray(w.bilder) ? w.bilder : []).slice(0, 8).map(g => ({ bild: bild(g && g.bild), text: S(g && g.text, 240) })).filter(g => g.bild),
      ebook: { preis: S(w.ebook && w.ebook.preis, 20), url: U(w.ebook && w.ebook.url), formate: S(w.ebook && w.ebook.formate, 40) },
      webbuch: w.webbuch && typeof w.webbuch === "object" ? { preis: S(w.webbuch.preis, 20), monate: Math.max(1, Math.min(24, parseInt(w.webbuch.monate, 10) || 3)), url: U(w.webbuch.url), tb: S(w.webbuch.tb, 20) } : null,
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

/* ---------- bezahlt bis ---------- */
function bisSetzen(k, datum) { if (datum && (!k.bezahlt_bis || datum > k.bezahlt_bis)) k.bezahlt_bis = datum; }
function plusMonate(k, monate, feld = "bezahlt_bis") {
  const ab = [k[feld], tag()].filter(Boolean).sort().pop();
  const d = new Date(ab + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + monate);
  k[feld] = d.toISOString().slice(0, 10);
}
const CODE_ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function neuerCode() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  const z = [...r].map(b => CODE_ZEICHEN[b % CODE_ZEICHEN.length]).join("");
  return "LZ-" + z.slice(0, 4) + "-" + z.slice(4);
}
const datumDe = d => d ? d.slice(8, 10) + "." + d.slice(5, 7) + "." + d.slice(0, 4) : "";

/* ---------- E-Mail über Brevo ---------- */
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function mail(env, an, name, betreff, absaetze, knopf) {
  if (!env.BREVO_KEY || !env.MAIL_ABSENDER || !an) return false;
  const text = absaetze.join("\n\n") + (knopf ? "\n\n" + knopf.text + ": " + knopf.url : "");
  const html = '<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.55;color:#14201d;max-width:560px">'
    + '<div style="background:#17423b;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0;font:700 18px Georgia,serif">Literarisches Trio</div>'
    + '<div style="border:1px solid #dfe5e1;border-top:0;border-radius:0 0 12px 12px;padding:18px">'
    + absaetze.map(a => '<p style="margin:0 0 14px">' + esc(a).replace(/\n/g, "<br>") + "</p>").join("")
    + (knopf ? '<p><a href="' + esc(knopf.url) + '" style="display:inline-block;background:#e9a42a;color:#14201d;font-weight:700;padding:10px 16px;border-radius:999px;text-decoration:none">' + esc(knopf.text) + "</a></p>" : "")
    + '<p style="font-size:13px;color:#56645f;margin-top:22px">Literarisches Trio · Hans Fries · Im Dünenwald 4a · 18586 Ostseebad Mönchgut</p></div></div>';
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", headers: { "api-key": env.BREVO_KEY, "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ sender: { name: "Literarisches Trio", email: env.MAIL_ABSENDER }, to: [{ email: an, name: name || an }], subject: betreff, textContent: text, htmlContent: html }),
  }).catch(() => null);
  return !!(r && r.ok);
}
const SEITE = k => "https://" + (k.host || "eu-b2r.com") + "/autor/" + k.slug;
const APP = k => "https://" + (k.host || "eu-b2r.com") + "/autoren-app.html";
const istDe = k => (k.sprache || "de") === "de";
const T = (k, de, en) => istDe(k) ? de : en;

async function mailWillkommen(env, k, schluessel) {
  return mail(env, k.email, k.name, T(k, "Ihre Autorenseite ist online", "Your author page is online"), [
    T(k, "Hallo " + k.name + ",", "Hello " + k.name + ","),
    T(k, "Ihre Autorenseite ist eingerichtet: " + SEITE(k), "Your author page is set up: " + SEITE(k)),
    T(k, "Sie können sie bis zum " + datumDe(k.test_bis) + " kostenlos testen. Die Testphase endet von selbst – es entstehen keine Kosten, wenn Sie nichts tun.",
         "You can try it free until " + k.test_bis + ". The trial ends by itself – nothing is charged if you do nothing."),
    T(k, "Ihr Zugangsschlüssel (für weitere Geräte, bitte gut aufbewahren):\n" + schluessel, "Your access key (for other devices, please keep it safe):\n" + schluessel),
  ], { text: T(k, "Autoren-App öffnen", "Open the author app"), url: APP(k) });
}
async function mailBezahlt(env, k) {
  return mail(env, k.email, k.name, T(k, "Zahlung erhalten – danke!", "Payment received – thank you!"), [
    T(k, "Hallo " + k.name + ",", "Hello " + k.name + ","),
    T(k, "vielen Dank, Ihre Zahlung ist eingegangen. Ihre Autorenseite ist bis zum " + datumDe(k.bezahlt_bis) + " freigeschaltet.", "thank you, your payment has arrived. Your author page is active until " + k.bezahlt_bis + "."),
  ], { text: T(k, "Zur Seite", "View page"), url: SEITE(k) });
}

/* ---------- Stripe ---------- */
/* ---------- Trio-Profil (Mitglieder): eine Dateneingabe für alle Dienste ---------- */
const hexSha = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, "0")).join("");
const zufallHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
async function mitglied(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer (mk_[a-f0-9]{32})$/);
  if (!m) return null;
  const id = await env.AUTOREN.get("mkey:" + await hexSha(m[1]));
  const g = id && await env.AUTOREN.get("mitgl:" + id, "json");
  return g ? { ...g, id } : null;
}
/* ---------- Web-Bücher online: Entwurf wb:<mitglied>:<id>, veröffentlicht wbl:<id>, Bilder wbb:<id>:<bild> ---------- */
const WB_BILD = /^[a-f0-9]{12}$/, WB_MAX = 12, WB_BILDER = 80;
function wbSauber(b) {
  const bild = x => x && WB_BILD.test(x.id || "") ? { id: x.id, unter: S(x.unter, 400), ...(x.ganz ? { ganz: true } : {}), ...(x.blase ? { blase: S(x.blase, 200), pos: ["ol", "or", "ul", "ur"].includes(x.pos) ? x.pos : "or" } : {}) } : null;
  return {
    titel: S(b.titel, 160) || "Ohne Titel", untertitel: S(b.untertitel, 240), autor: S(b.autor, 120), farbe: ["papier", "weiss", "nacht"].includes(b.farbe) ? b.farbe : "papier",
    sprache: /^[a-z]{2}$/.test(b.sprache || "") ? b.sprache : "de", ki: !!b.ki, cover: WB_BILD.test(b.cover || "") ? b.cover : "", glossar: S(b.glossar, 12000),
    teile: (Array.isArray(b.teile) ? b.teile : []).slice(0, 120).map(t => ({ titel: S(t && t.titel, 200), text: S(t && t.text, 80000), bilder: (Array.isArray(t && t.bilder) ? t.bilder : []).slice(0, 40).map(bild).filter(Boolean) })),
  };
}
const wbAlleKeys = async (env, prefix) => { const out = []; let cursor; do { const l = await env.AUTOREN.list({ prefix, cursor }); out.push(...l.keys); cursor = l.list_complete ? null : l.cursor; } while (cursor); return out; };
async function wbWeg(env, id, mid) {
  await env.AUTOREN.delete("wbl:" + id);
  for (const k of await wbAlleKeys(env, "wbb:" + id + ":")) await env.AUTOREN.delete(k.name);
  if (mid) await env.AUTOREN.delete("wb:" + mid + ":" + id);
}
async function wbAlleWeg(env, mid) { for (const k of await wbAlleKeys(env, "wb:" + mid + ":")) await wbWeg(env, k.name.split(":")[2], mid); }
const KI_STUFEN = { einfach: "claude-haiku-5-5", mittel: "claude-sonnet-5-6", hoch: "claude-opus-5-6" };

/* ---------- Literaturkreise: geschlossene Gruppen. kr:<id> Gruppe, kro:<mitglied>:<id> Zugehörigkeit, kra: offene Anfrage, krp:<id>:<zeit>-<rid> Beiträge ---------- */
const KR_TYP = ["nachricht", "treffen", "text", "buchtipp", "angebot", "ziel"], KR_ART = ["lesen", "schreiben", "beides", "coaching"];
const krKurz = n => { const t = String(n || "").trim().split(/\s+/); return t.length > 1 ? t[0] + " " + t[t.length - 1][0] + "." : t[0]; };
const krCode = () => zufallHex(5);
const krLink = (v, re) => { const u = S(v, 300); return re.test(u) ? u : ""; };
const krWa = v => krLink(v, /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{10,60}(\?[A-Za-z0-9_=&-]*)?$/);
const krFelder = (b, g) => ({ ...g, name: S(b.name, 80), ort: S(b.ort, 80), cafe: S(b.cafe, 120), text: S(b.text, 800), rhythmus: S(b.rhythmus, 120), buch: S(b.buch, 200), art: KR_ART.includes(b.art) ? b.art : "beides", max: Math.min(20, Math.max(5, parseInt(b.max, 10) || 15)), offen: !!b.offen, wa: krWa(b.wa) });
const krSetze = (env, g) => env.AUTOREN.put("kr:" + g.id, JSON.stringify(g), { metadata: { name: g.name, ort: g.ort, cafe: g.cafe.slice(0, 80), art: g.art, rh: g.rhythmus.slice(0, 80), text: g.text.slice(0, 160), n: g.mitglieder.length, max: g.max, offen: g.offen } });
const krOeffentlich = (id, m) => ({ id, name: m.name, ort: m.ort, cafe: m.cafe, art: m.art, rhythmus: m.rh, text: m.text, n: m.n, max: m.max });
function krSicht(g, mid) {
  const leitet = g.leiter === mid;
  return { id: g.id, name: g.name, ort: g.ort, cafe: g.cafe, text: g.text, rhythmus: g.rhythmus, buch: g.buch, art: g.art, max: g.max, offen: g.offen, wa: g.wa, code: g.code, programm: g.programm || null, leitet, ich: mid,
    mitglieder: g.mitglieder.map(x => ({ id: x.id, name: x.name, ort: x.ort, leitet: x.id === g.leiter, ich: x.id === mid })), anfragen: leitet ? g.anfragen || [] : [] };
}
async function krLoesche(env, g) {
  for (const k of await wbAlleKeys(env, "krp:" + g.id + ":")) await env.AUTOREN.delete(k.name);
  for (const x of g.anfragen || []) await env.AUTOREN.delete("kra:" + x.id + ":" + g.id);
  for (const x of g.mitglieder) await env.AUTOREN.delete("kro:" + x.id + ":" + g.id);
  await env.AUTOREN.delete("kr:" + g.id);
}
/* Mitglied verlässt den Kreis; mitBeitraegen: auch eigene Beiträge und Antworten löschen (immer bei Profil-Löschung) */
async function krRaus(env, g, mid, mitBeitraegen) {
  g.mitglieder = g.mitglieder.filter(x => x.id !== mid);
  await env.AUTOREN.delete("kro:" + mid + ":" + g.id);
  if (!g.mitglieder.length) return krLoesche(env, g);
  if (g.leiter === mid) g.leiter = g.mitglieder[0].id;
  if (mitBeitraegen) for (const k of await wbAlleKeys(env, "krp:" + g.id + ":")) {
    const b = await env.AUTOREN.get(k.name, "json"); if (!b) continue;
    if (b.mid === mid) { await env.AUTOREN.delete(k.name); continue; }
    const n = (b.antworten || []).filter(a => a.mid !== mid), z = b.zu && b.zu[mid];
    if (n.length !== (b.antworten || []).length || z) { b.antworten = n; if (z) delete b.zu[mid]; await env.AUTOREN.put(k.name, JSON.stringify(b)); }
  }
  await krSetze(env, g);
}
async function krAlleRaus(env, mid) {
  for (const k of await wbAlleKeys(env, "kro:" + mid + ":")) { const g = await env.AUTOREN.get("kr:" + k.name.split(":")[2], "json"); if (g) await krRaus(env, g, mid, true); else await env.AUTOREN.delete(k.name); }
  for (const k of await wbAlleKeys(env, "kra:" + mid + ":")) { const g = await env.AUTOREN.get("kr:" + k.name.split(":")[2], "json"); if (g) { g.anfragen = (g.anfragen || []).filter(x => x.id !== mid); await krSetze(env, g); } await env.AUTOREN.delete(k.name); }
}
/* ---------- Buch-Werkstatt: Kauf je Buch. kauf:<mitglied>:<id>; Probe mkp:<mitglied>. Verkauf läuft erst mit Secret STRIPE_SECRET_KEY UND Variable BUCH_VERKAUF = an ---------- */
const BK_PREIS = { buch: { einfach: 1900, mittel: 2900, hoch: 4900 }, klein: { klein: 990 } };
const BK_ART = { roman: "buch", sachbuch: "buch", reise: "buch", kinderbuch: "klein", tagebuch: "klein", kochbuch: "klein" };
const BK_NAME = { roman: "Buch", sachbuch: "Sachbuch", reise: "Reisebericht", kinderbuch: "Kinderbuch", tagebuch: "Tagebuch", kochbuch: "Kochbuch" };
const BK_STUFE = { einfach: "einfache Sprache", mittel: "mittlere Sprache", hoch: "Hochsprache", klein: "" };
const BK_WORTE = { buch: 50000, klein: 10000 }, BK_KI = { buch: 150000, klein: 30000 }, BK_PROBE = 5, BK_RANG = { einfach: 1, mittel: 2, hoch: 3 };
const bkAn = env => !!env.STRIPE_SECRET_KEY && String(env.BUCH_VERKAUF || "").toLowerCase() === "an";
const bkEnde = k => plusTage(String(k.bezahlt || k.erstellt).slice(0, 10), 365);
const bkGilt = k => !!(k && k.status === "bezahlt" && !k.widerruf && bkEnde(k) >= tag() && (k.worte || 0) < BK_KI[k.klasse]);
const bkSicht = k => ({ id: k.id, art: k.art, klasse: k.klasse, stufe: k.stufe, titel: k.titel, preis: k.preis, status: k.widerruf ? "widerrufen" : k.status, gilt: bkGilt(k), datum: k.bezahlt || k.erstellt, bis: bkEnde(k), worte: k.worte || 0, max: BK_KI[k.klasse], geschenk: !!k.geschenk });
const bkSetze = (env, mid, k) => env.AUTOREN.put("kauf:" + mid + ":" + k.id, JSON.stringify(k));
async function stripeApi(env, pfad, felder) {
  const r = await fetch("https://api.stripe.com/v1/" + pfad, { method: felder ? "POST" : "GET", headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY, ...(felder ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: felder ? new URLSearchParams(felder).toString() : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("stripe " + r.status);
  return j;
}
/* Zahlung gilt nur, wenn Sitzung, Betrag und Währung zur Bestellung passen */
async function bkBezahlt(env, mid, k, s) {
  if (!k || k.status === "bezahlt") return k;
  if (s.id !== k.sitzung || s.payment_status !== "paid" || s.currency !== "eur" || s.amount_total !== k.preis || s.client_reference_id !== "b_" + mid + "_" + k.id) return k;
  k.status = "bezahlt"; k.bezahlt = new Date().toISOString(); k.zahlung = S(s.payment_intent, 80);
  await bkSetze(env, mid, k);
  const g = await env.AUTOREN.get("mitgl:" + mid, "json");
  if (g) await mail(env, g.email, g.name, "Ihre Bestellung in der Buch-Werkstatt", ["vielen Dank für Ihre Bestellung. Damit ist Ihr Vertrag bestätigt.", "Bestellnummer: " + k.id + "\n" + BK_NAME[k.art] + (BK_STUFE[k.stufe] ? ", " + BK_STUFE[k.stufe] : "") + (k.titel ? "\nTitel: " + k.titel : "") + "\nPreis: " + (k.preis / 100).toFixed(2).replace(".", ",") + " €\nBezahlt am: " + k.bezahlt.slice(0, 10), "Enthalten: ein Werk mit bis zu " + BK_WORTE[k.klasse].toLocaleString("de-DE") + " Wörtern einschließlich Überarbeitungen (insgesamt " + BK_KI[k.klasse].toLocaleString("de-DE") + " von der KI geschriebene Wörter), nutzbar bis " + bkEnde(k) + ".", "Sie haben zugestimmt, dass wir vor Ablauf der Widerrufsfrist beginnen. Bedingungen und Widerrufsbelehrung: https://eu-b2r.com/rechtliches.html#buchkauf\nVertrag widerrufen: https://eu-b2r.com/widerruf.html", "Anbieter: Hans Fries, Im Dünenwald 4a, 18586 Ostseebad Mönchgut"]).catch(() => {});
  return k;
}
async function bkListe(env, mid) {
  const out = [];
  for (const x of await wbAlleKeys(env, "kauf:" + mid + ":")) {
    let k = await env.AUTOREN.get(x.name, "json"); if (!k) continue;
    if (k.status === "offen") {
      const alter = Date.now() - Date.parse(k.erstellt);
      if (k.sitzung && env.STRIPE_SECRET_KEY && alter < 3 * 864e5) { try { k = await bkBezahlt(env, mid, k, await stripeApi(env, "checkout/sessions/" + encodeURIComponent(k.sitzung))); } catch (e) {} }
      else if (alter > 7 * 864e5) { await env.AUTOREN.delete(x.name); continue; }
    }
    out.push(k);
  }
  return out.sort((a, b) => String(b.erstellt).localeCompare(String(a.erstellt)));
}
const bkProbe = async (env, mid) => Math.max(0, BK_PROBE - parseInt(await env.AUTOREN.get("mkp:" + mid) || "0", 10));

const MG_DIENSTE = ["einreichen", "kommentare", "lesungen", "wochenbrief", "autorenseite", "whatsapp"];
const mgDienste = d => Array.isArray(d) ? MG_DIENSTE.filter(x => d.includes(x)) : null;
const mgTelefon = t => { const n = String(t || "").replace(/[^\d+]/g, ""); return /^\+?\d{7,16}$/.test(n) ? n : ""; };
const mgOeffentlich = g => ({ name: g.name, email: g.email, ort: g.ort, seit: g.erstellt, bestaetigt: !!g.bestaetigt, dienste: g.dienste || MG_DIENSTE.slice(0, 5), telefon: g.telefon || "" });
function mgHost(req) {
  const h = (req.headers.get("Origin") || "").replace(/^https?:\/\//, "").toLowerCase().replace(/^www\./, "");
  return /^([a-z0-9-]+\.)*([a-z-]*b2r\.[a-z]{2,3})$/.test(h) ? h : "eu-b2r.com";
}
async function mgLink(req, env, g, id, neu) {
  const tok = zufallHex(16);
  await env.AUTOREN.put("mtok:" + tok, id, { expirationTtl: 60 * 60 * 48 });
  const url = "https://" + mgHost(req) + "/?mitglied=" + tok + "#werke";
  return mail(env, g.email, g.name, neu ? "Bitte bestätigen Sie Ihre Anmeldung beim Literarischen Trio" : "Ihr Anmeldelink für das Literarische Trio",
    ["Hallo " + g.name + ",", neu ? "schön, dass Sie beim Literarischen Trio mitmachen möchten. Bitte bestätigen Sie Ihre E-Mail-Adresse mit dem Knopf unten. Danach sind alle Dienste für Sie freigeschaltet: Beiträge einreichen, kommentieren, Lesungen buchen, Wochenbrief und eigene Autorenseite." : "mit dem Knopf unten melden Sie sich auf diesem Gerät beim Literarischen Trio an.", "Der Link gilt 48 Stunden. Haben Sie das nicht angefordert, können Sie diese Mail einfach löschen."],
    { text: neu ? "E-Mail bestätigen" : "Jetzt anmelden", url });
}
async function mgSchluessel(env, g, id) {
  const key = "mk_" + zufallHex(16), h = await hexSha(key);
  await env.AUTOREN.put("mkey:" + h, id);
  g.keys = [...(g.keys || []).slice(-9), h];
  await env.AUTOREN.put("mitgl:" + id, JSON.stringify(g));
  return key;
}
const kurzName = n => { const t = String(n || "").trim().split(/\s+/); return S(t.length > 1 ? t[0] + " " + t[t.length - 1][0].toUpperCase() + "." : t[0], 60); };
const mgFehlt = req => fehler(req, 401, "mitglied", "Bitte tragen Sie zuerst Ihre Daten ein.");

async function hmacHex(schluessel, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(schluessel), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function stripePruefen(env, kopf, roh) {
  if (!env.STRIPE_WEBHOOK_SECRET || !kopf) return false;
  const teile = Object.create(null), v1 = [];
  for (const p of kopf.split(",")) { const [a, b] = p.split("="); if (a === "v1") v1.push(b); else teile[a] = b; }
  const t = parseInt(teile.t || "0", 10);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const soll = await hmacHex(env.STRIPE_WEBHOOK_SECRET, t + "." + roh);
  return v1.some(x => gleich(x, soll));
}
const tagAus = sek => new Date(sek * 1000).toISOString().slice(0, 10);
async function stripeEreignis(env, ev) {
  const o = (ev.data && ev.data.object) || {};
  const bm = String(o.client_reference_id || "").match(/^b_([a-f0-9]{20})_([a-f0-9]{12})$/);
  if (bm && /^checkout\.session\.(completed|async_payment_succeeded)$/.test(ev.type)) { const k = await bkBezahlt(env, bm[1], await env.AUTOREN.get("kauf:" + bm[1] + ":" + bm[2], "json"), o); return k && k.status === "bezahlt" ? "buch_bezahlt" : "buch_offen"; }
  if (ev.type === "checkout.session.completed" && /^t_/.test(String(o.client_reference_id || ""))) return (await evTicketBezahlt(env, o.client_reference_id, o)) || "ticket_unbekannt";
  if (ev.type === "checkout.session.completed") {
    const slug = S(o.client_reference_id, 40).toLowerCase();
    const k = slug && await env.AUTOREN.get("konto:" + slug, "json");
    if (!k) return "kein_konto";
    if (o.customer) { k.stripe_kunde = o.customer; await env.AUTOREN.put("kunde:" + o.customer, slug); }
    if (o.mode === "subscription") {
      const offen = o.customer && await env.AUTOREN.get("offen:" + o.customer);
      if (offen) { bisSetzen(k, offen); await env.AUTOREN.delete("offen:" + o.customer); }
      else bisSetzen(k, plusTage(tag(), 3));   // vorläufig, bis invoice.paid das genaue Datum liefert
    } else {
      plusMonate(k, (o.amount_total || 0) >= parseInt(env.JAHR_AB_CENT || "5000", 10) ? 12 : 1);
    }
    if (k.status === "gesperrt" && k.sperrgrund === "zahlung") k.status = "ok";
    await env.AUTOREN.put("konto:" + slug, JSON.stringify(k));
    await mailBezahlt(env, k);
    return "ok";
  }
  if (ev.type === "invoice.paid" || ev.type === "invoice.payment_succeeded") {
    const zeile = o.lines && o.lines.data && o.lines.data[0];
    const ende = zeile && zeile.period && zeile.period.end ? plusTage(tagAus(zeile.period.end), 2) : null;
    if (!ende || !o.customer) return "ohne_zeitraum";
    const slug = await env.AUTOREN.get("kunde:" + o.customer);
    if (!slug) { await env.AUTOREN.put("offen:" + o.customer, ende, { expirationTtl: 60 * 60 * 24 * 3 }); return "vorgemerkt"; }
    const k = await env.AUTOREN.get("konto:" + slug, "json");
    if (!k) return "kein_konto";
    const vorher = k.bezahlt_bis;
    bisSetzen(k, ende);
    await env.AUTOREN.put("konto:" + slug, JSON.stringify(k));
    if (o.billing_reason === "subscription_cycle" && k.bezahlt_bis !== vorher) await mailBezahlt(env, k);
    return "ok";
  }
  return "ignoriert";
}

/* ---------- Nachrichten-Zusammenfassung ---------- */
async function abmeldeLink(env, k) { return (env.API_URL || "https://autoren-api.friesh.workers.dev") + "/abmelden?slug=" + k.slug + "&t=" + (await hmacHex(env.ADMIN_KEY || "x", "abmelden:" + k.slug)).slice(0, 32); }
function nachrichtenFuer(k, NEWS, TERM) {
  const n = k.nachrichten || {}, tage = n.haeufigkeit === "woechentlich" ? 7 : 1, ab = Date.now() - tage * 864e5 - 36e5;
  const kw = (n.stichworte || []).map(x => x.toLowerCase()), seen = new Set();
  const it = NEWS.filter(x => new Date(x.datum).getTime() >= ab && ((n.laender || []).includes(x.land) || (n.international && x.international)) && (!kw.length || kw.some(w => (x.titel || "").toLowerCase().includes(w))))
    .sort((a, b) => new Date(b.datum) - new Date(a.datum))
    .filter(x => { const s = (x.titel || "").toLowerCase().slice(0, 70); if (seen.has(s)) return false; seen.add(s); return true; }).slice(0, 25);
  const heute = tag(), bis = plusTage(heute, 30);
  const te = n.termine ? TERM.filter(e => (n.laender || []).includes(e.land) && (e.bis || e.von || "") >= heute && (e.von || "") <= bis).slice(0, 8) : [];
  return { it, te };
}
async function mailNachrichten(env, k, it, te) {
  const z = it.map(x => "• " + x.titel + " (" + (x.quelle || "") + ")\n  " + x.link);
  const t = te.map(e => "• " + datumDe(e.von) + (e.bis && e.bis !== e.von ? "–" + datumDe(e.bis) : "") + "  " + e.name + (e.stadt ? ", " + e.stadt : ""));
  const w = (k.nachrichten || {}).haeufigkeit === "woechentlich";
  return mail(env, k.email, k.name, T(k, w ? "Ihre Literatur-Nachrichten der Woche" : "Ihre Literatur-Nachrichten von heute", w ? "Your literary news of the week" : "Your literary news today"), [
    T(k, "Hallo " + k.name + ", hier sind die Meldungen zu Ihrer Auswahl:", "Hello " + k.name + ", here is the news for your selection:"),
    z.join("\n\n"),
    ...(t.length ? [T(k, "Demnächst:", "Coming up:") + "\n" + t.join("\n")] : []),
    T(k, "Auswahl ändern: Autoren-App → Nachrichten. Keine E-Mails mehr: ", "Change your selection: author app → News. No more e-mails: ") + await abmeldeLink(env, k),
  ], { text: T(k, "Alle Nachrichten in der App", "All news in the app"), url: APP(k) });
}

/* ---------- täglicher Lauf (Cron) ---------- */
async function taeglich(env) {
  const heute = tag(), montag = new Date().getUTCDay() === 1, bericht = { konten: 0, testende: 0, pausiert: 0, nachrichten: 0, mails: !!env.BREVO_KEY };
  let NEWS = [], TERM = [];
  const seite = env.SEITE_URL || "https://eu-b2r.com";
  try { NEWS = ((await (await fetch(seite + "/news.json", { cf: { cacheTtl: 300 } })).json()).meldungen) || []; } catch (e) {}
  try { TERM = ((await (await fetch(seite + "/termine.json")).json()).termine) || []; } catch (e) {}
  let cursor;
  do {
    const l = await env.AUTOREN.list({ prefix: "konto:", cursor });
    for (const key of l.keys) {
      const k = await env.AUTOREN.get(key.name, "json"); if (!k) continue;
      bericht.konten++;
      let geaendert = false;
      const st = status(k);
      // Test endet in 5 Tagen (nur ohne Zahlung)
      if (st === "test" && k.test_bis && k.test_bis <= plusTage(heute, 5) && k.mail_testende !== k.test_bis) {
        const ok = await mail(env, k.email, k.name, T(k, "Ihre Testphase endet am " + datumDe(k.test_bis), "Your trial ends on " + k.test_bis), [
          T(k, "Hallo " + k.name + ",", "Hello " + k.name + ","),
          T(k, "Ihre kostenlose Testphase für " + SEITE(k) + " endet am " + datumDe(k.test_bis) + ". Danach wird die Seite pausiert – Ihre Daten bleiben erhalten.", "Your free trial for " + SEITE(k) + " ends on " + k.test_bis + ". After that the page is paused – your data is kept."),
          T(k, "Wenn Ihre Seite online bleiben soll, schließen Sie in der Autoren-App unter „Meine Seite“ das Abo ab.", "To keep your page online, take out the subscription in the author app under “My page”."),
        ], { text: T(k, "Abo abschließen", "Subscribe"), url: APP(k) });
        if (ok) { k.mail_testende = k.test_bis; geaendert = true; bericht.testende++; }
      }
      // gerade abgelaufen
      const ende = [k.test_bis, k.bezahlt_bis].filter(Boolean).sort().pop();
      if (st === "abgelaufen" && ende && ende >= plusTage(heute, -3) && k.mail_pausiert !== ende) {
        const ok = await mail(env, k.email, k.name, T(k, "Ihre Autorenseite ist pausiert", "Your author page is paused"), [
          T(k, "Hallo " + k.name + ",", "Hello " + k.name + ","),
          T(k, "Ihre Autorenseite ist seit dem " + datumDe(plusTage(ende, 1)) + " pausiert und für Leser nicht sichtbar. Ihre Daten bleiben erhalten – nach der Zahlung ist die Seite sofort wieder online.", "Your author page has been paused since " + plusTage(ende, 1) + " and is not visible to readers. Your data is kept – after payment it is back online immediately."),
        ], { text: T(k, "Seite wieder freischalten", "Reactivate page"), url: APP(k) });
        if (ok) { k.mail_pausiert = ende; geaendert = true; bericht.pausiert++; }
      }
      // Nachrichten
      const n = k.nachrichten;
      if (n && n.email && plusAktiv(k) && (n.haeufigkeit !== "woechentlich" || montag) && k.mail_nachrichten !== heute && NEWS.length) {
        const { it, te } = nachrichtenFuer(k, NEWS, TERM);
        if (it.length && await mailNachrichten(env, k, it, te)) { k.mail_nachrichten = heute; geaendert = true; bericht.nachrichten++; }
      }
      if (geaendert) await env.AUTOREN.put(key.name, JSON.stringify(k));
    }
    cursor = l.list_complete ? null : l.cursor;
  } while (cursor);
  await env.AUTOREN.put("lauf:letzter", JSON.stringify({ zeit: new Date().toISOString(), ...bericht }));
  return bericht;
}

/* ---------- Kommentare zu Leser-Werken ---------- */
const werkId = w => (String(w.autor || "") + "-" + String(w.titel || "")).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
async function werkeListe(env) {
  const cache = caches.default, key = new Request("https://cache.intern/werke");
  let r = await cache.match(key);
  if (!r) {
    const f = await fetch(env.WERKE_URL || "https://eu-b2r.com/werke.json", { cf: { cacheTtl: 300 } }).catch(() => null);
    const d = f && f.ok ? await f.json().catch(() => ({})) : {};
    r = new Response(JSON.stringify((d.werke || []).map(werkId)), { headers: { "Cache-Control": "max-age=300" } });
    await cache.put(key, r.clone());
  }
  const ids = await r.json();
  for (const k of (await env.AUTOREN.list({ prefix: "werkpub:" })).keys) ids.push(k.name.slice(8));
  return ids;
}
async function werkeVeroeffentlicht(env) {
  const out = [];
  for (const k of (await env.AUTOREN.list({ prefix: "werkpub:" })).keys) { const w = await env.AUTOREN.get(k.name, "json"); if (w) out.push(w); }
  return out.sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
}
/* ---------- Online-Veranstaltungen (Zoom) ---------- */
const evOnline = e => !!e.zoom;
const evOeffentlich = (e, n, nv = 0) => ({ id: e.id, titel: e.titel, datum: e.datum, dauer: e.dauer, cafe: e.cafe, ort: e.ort, adresse: e.adresse || "", land: e.land, art: e.art,
  online: evOnline(e), plaetze: e.plaetze, frei: e.plaetze ? Math.max(0, e.plaetze - n) : null, preis_online: e.preis_online || 0,
  vorort: !!e.plaetze_vorort, plaetze_vorort: e.plaetze_vorort || 0, frei_vorort: e.plaetze_vorort ? Math.max(0, e.plaetze_vorort - nv) : null, preis_vorort: e.preis_vorort || 0, vorab_vorort: !!e.zahl_vorort,
  beschreibung: e.beschreibung, sprache: e.sprache });
async function evAnzahl(env, id) { return (await env.AUTOREN.list({ prefix: "evan:" + id + ":" })).keys.length; }
async function evAnzahlVo(env, id) { return (await env.AUTOREN.list({ prefix: "evvo:" + id + ":" })).keys.length; }
const euro = c => (c / 100).toFixed(2).replace(".", ",") + " €";
const evZeit = e => new Date(e.datum).toLocaleString("de-DE", { timeZone: "Europe/Berlin", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
/* Bestätigung nach Anmeldung oder Zahlung: online mit Zoom-Link, vor Ort mit Adresse */
async function evBestaetigen(env, e, typ, a) {
  const wo = e.cafe ? " (" + e.cafe + ")" : "";
  if (typ === "vo") {
    const zahl = e.preis_vorort ? (a.bezahlt ? "Ihr Eintritt von " + euro(e.preis_vorort) + " ist bezahlt." : "Der Eintritt von " + euro(e.preis_vorort) + " wird vor Ort bezahlt.") : "Der Eintritt ist frei.";
    return mail(env, a.email, a.name, "Ihr Platz: " + e.titel, ["Hallo " + a.name + ",", "Ihr Platz für „" + e.titel + "“" + wo + " am " + evZeit(e) + " Uhr ist reserviert.", (e.adresse ? "Adresse: " + e.adresse + ". " : "") + zahl, "Sie können doch nicht kommen? Antworten Sie einfach auf diese Mail – dann geben wir Ihren Platz frei."]);
  }
  return mail(env, a.email, a.name, "Ihre Anmeldung: " + e.titel, ["Hallo " + a.name + ",", "Sie sind " + (a.bezahlt ? "angemeldet, Ihr Ticket ist bezahlt" : "angemeldet") + " für „" + e.titel + "“" + wo + " am " + evZeit(e) + " Uhr (deutsche Zeit).", e.art === "lesung" ? "Während der Lesung können Sie auf der Veranstaltungsseite live kommentieren und Fragen stellen." : "Bitte kommen Sie ein paar Minuten früher, damit Kamera und Mikrofon getestet sind.", "Sie möchten doch nicht teilnehmen? Antworten Sie einfach auf diese Mail."], { text: "Zum Zoom-Raum", url: e.zoom });
}
/* Ticket bezahlt (Stripe-Zahlungslink mit client_reference_id t_<on|vo>_<hash>_<ev-id>) */
async function evTicketBezahlt(env, ref, o) {
  const tm = String(ref || "").match(/^t_(on|vo)_([a-f0-9]{20})_(ev-[a-z0-9-]{3,56})$/);
  if (!tm) return null;
  const [, typ, h, id] = tm, e = await env.AUTOREN.get("ev:" + id, "json");
  if (!e) return "kein_event";
  const key = (typ === "vo" ? "evvo:" : "evan:") + id + ":" + h;
  const c = o.customer_details || {};
  const a = (await env.AUTOREN.get(key, "json")) || { name: S(c.name, 80) || "Gast", email: S(c.email, 120).toLowerCase(), datum: new Date().toISOString() };
  if (a.bezahlt) return "doppelt";
  a.bezahlt = true; a.betrag = o.amount_total || 0; a.bezahlt_am = new Date().toISOString();
  const ende = Date.parse(e.datum) + (e.dauer || 90) * 60e3;
  await env.AUTOREN.put(key, JSON.stringify(a), { expirationTtl: Math.max(3600, Math.round((ende - Date.now()) / 1000) + 60 * 60 * 24 * 7) });
  await evBestaetigen(env, e, typ, a);
  return "ticket";
}
async function werkFenster(env, id) {
  if (id.startsWith("ev-")) {
    const e = await env.AUTOREN.get("ev:" + id, "json");
    if (!e) return null;
    const a = Date.parse(e.datum) - 3600e3, b = Date.parse(e.datum) + ((e.dauer || 90) + 60) * 60e3;
    return { start: new Date(a).toISOString(), bis: new Date(b).toISOString(), offen: Date.now() >= a && Date.now() < b };
  }
  const ids = await werkeListe(env);
  if (!ids.includes(id)) return null;
  let start = await env.AUTOREN.get("werkstart:" + id);
  if (!start) { start = new Date().toISOString(); await env.AUTOREN.put("werkstart:" + id, start); }
  const std = parseInt(env.KOMMENTAR_STUNDEN || "48", 10);
  const bis = new Date(Date.parse(start) + std * 3600e3).toISOString();
  return { start, bis, offen: Date.now() < Date.parse(bis) };
}
const komOeffentlich = l => l.map(k => ({ nr: k.nr, name: k.name, text: k.text, sterne: k.sterne || 0, datum: k.datum }));
const komSchnitt = l => { const s = l.filter(k => k.sterne); return s.length ? { schnitt: Math.round(s.reduce((a, k) => a + k.sterne, 0) / s.length * 10) / 10, stimmen: s.length } : { schnitt: 0, stimmen: 0 }; };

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
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        const slug = S(b.slug, 40).toLowerCase(), name = S(b.name, 120) || mg.name, email = mg.email;
        if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug) || RESERVIERT.has(slug)) return fehler(req, 400, "slug", "Adresse ungültig.");
        if (!name) return fehler(req, 400, "name", "Name fehlt.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fehler(req, 400, "email", "E-Mail ungültig.");
        if (!b.agb) return fehler(req, 400, "agb", "Bedingungen nicht bestätigt.");
        if (await env.AUTOREN.get("konto:" + slug)) return fehler(req, 409, "vergeben", "Adresse ist schon vergeben.");
        const { schluessel, hash } = await neuerSchluessel(slug);
        const testTage = parseInt(env.TEST_TAGE || TEST_TAGE_STD, 10);
        const herkunft = (req.headers.get("Origin") || "").replace(/^https?:\/\//, "").toLowerCase();
        const host = /^([a-z0-9-]+\.)*([a-z-]*b2r\.[a-z]{2,3})$/.test(herkunft) ? herkunft.replace(/^www\./, "") : "eu-b2r.com";
        const sprache = /^(de|en|it|fr|es|da|sv|no)$/.test(b.sprache || "") ? b.sprache : "de";
        const k = { slug, name, email, hash, erstellt: tag(), test_bis: plusTage(tag(), testTage), bezahlt_bis: null, status: "ok", bilder: 0, sprache, host };
        await env.AUTOREN.put("konto:" + slug, JSON.stringify(k));
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        await mailWillkommen(env, k, schluessel).catch(() => false);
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

      if (req.method === "GET" && (m = p.match(/^\/werkbild\/([0-9a-z-]{6,40})$/))) {
        const { value, metadata } = await env.AUTOREN.getWithMetadata("werkbild:" + m[1], "arrayBuffer");
        if (!value) return new Response("nicht gefunden", { status: 404, headers: cors(req) });
        return new Response(value, { headers: { "Content-Type": (metadata && metadata.typ) || "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", ...cors(req) } });
      }

      if (req.method === "GET" && (m = p.match(/^\/bild\/([a-z0-9-]{3,40})\/([a-z0-9]{6,40})$/))) {
        const { value, metadata } = await env.AUTOREN.getWithMetadata("bild:" + m[1] + ":" + m[2], "arrayBuffer");
        if (!value) return new Response("nicht gefunden", { status: 404, headers: cors(req) });
        return new Response(value, { headers: { "Content-Type": (metadata && metadata.typ) || "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", ...cors(req) } });
      }

      if (req.method === "POST" && p === "/stripe") {
        const roh = await req.text();
        if (!(await stripePruefen(env, req.headers.get("Stripe-Signature"), roh))) return fehler(req, 400, "signatur", "Signatur ungültig.");
        let ev; try { ev = JSON.parse(roh); } catch (e) { return fehler(req, 400, "json", "Ungültige Daten."); }
        if (ev.id && await env.AUTOREN.get("stripe:" + ev.id)) return json(req, { ok: true, doppelt: true });
        const ergebnis = await stripeEreignis(env, ev);
        if (ev.id) await env.AUTOREN.put("stripe:" + ev.id, ergebnis, { expirationTtl: 60 * 60 * 24 * 7 });
        return json(req, { ok: true, ergebnis });
      }

      if (req.method === "GET" && p === "/abmelden") {
        const slug = S(url.searchParams.get("slug"), 40), t = S(url.searchParams.get("t"), 64);
        const k = slug && await env.AUTOREN.get("konto:" + slug, "json");
        const seite = (titel, text) => new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + titel + '</title><body style="font:17px/1.6 system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:0 20px"><h1 style="font-family:Georgia,serif">' + titel + "</h1><p>" + text + "</p></body>", { headers: { "Content-Type": "text/html; charset=utf-8" } });
        if (!k || !gleich(t, (await hmacHex(env.ADMIN_KEY || "x", "abmelden:" + slug)).slice(0, 32))) return seite("Link ungültig", "Dieser Abmeldelink ist nicht gültig. / This link is not valid.");
        k.nachrichten = { ...(k.nachrichten || {}), email: false };
        await env.AUTOREN.put("konto:" + slug, JSON.stringify(k));
        return seite("Abgemeldet / Unsubscribed", "Sie erhalten keine Nachrichten-E-Mails mehr. Wichtige Hinweise zu Ihrem Konto (z. B. Ende der Testphase) bekommen Sie weiterhin.<br><br>You will no longer receive news e-mails. Important account notices (e.g. end of trial) will still be sent.");
      }

      if (req.method === "POST" && p === "/melden") {
        const b = await req.json().catch(() => ({}));
        const slug = S(b.slug, 40), grund = S(b.grund, 1000);
        if (!slug || !grund) return fehler(req, 400, "daten", "Angaben fehlen.");
        await env.AUTOREN.put("meldung:" + Date.now() + ":" + slug, JSON.stringify({ slug, grund, datum: new Date().toISOString() }), { expirationTtl: 60 * 60 * 24 * 180 });
        return json(req, { ok: true });
      }

      if (req.method === "POST" && p === "/mitglied") {
        const b = await req.json().catch(() => ({}));
        if (b.website) return json(req, { ok: true });
        const name = S(b.name, 80), email = S(b.email, 120).toLowerCase(), ort = S(b.ort, 80);
        if (name.length < 3 || !/\p{L}.*\s+.*\p{L}/u.test(name)) return fehler(req, 400, "name", "Bitte Vor- und Nachnamen angeben.");
        if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return fehler(req, 400, "email", "E-Mail ungültig.");
        if (!ort) return fehler(req, 400, "ort", "Bitte den Wohnort angeben.");
        if (!b.ok) return fehler(req, 400, "ok", "Bitte der Speicherung zustimmen.");
        const dienste = mgDienste(b.dienste) || MG_DIENSTE.slice(0, 5), telefon = dienste.includes("whatsapp") ? mgTelefon(b.telefon) : "";
        if (dienste.includes("whatsapp") && !telefon) return fehler(req, 400, "telefon", "Bitte für die WhatsApp-News eine Handynummer angeben.");
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "mrl:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + tag();
        const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= 6) return fehler(req, 429, "zu_oft", "Zu viele Versuche heute.");
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        const id = (await hexSha(email)).slice(0, 20), alt = await env.AUTOREN.get("mitgl:" + id, "json");
        // bestätigte Profile werden nicht überschrieben – dann nur ein Anmeldelink
        const g = alt && alt.bestaetigt ? alt : { ...(alt || {}), name, email, ort, dienste, telefon, sprache: /^(de|en|it|fr|es|da|sv|no)$/.test(b.sprache || "") ? b.sprache : "de", erstellt: (alt && alt.erstellt) || tag(), bestaetigt: false };
        if (!alt || !alt.bestaetigt) await env.AUTOREN.put("mitgl:" + id, JSON.stringify(g));
        if (await mgLink(req, env, g, id, !(alt && alt.bestaetigt))) return json(req, { ok: true, mail: true }, 201);
        // ohne Mail-Versand (Brevo nicht eingerichtet) sofort freischalten, damit die Seite nutzbar bleibt
        if (alt && alt.bestaetigt) return fehler(req, 503, "mail", "Der Anmeldelink konnte nicht verschickt werden.");
        return json(req, { ok: true, mail: false, schluessel: await mgSchluessel(env, g, id), mitglied: mgOeffentlich(g) }, 201);
      }
      if (req.method === "POST" && p === "/mitglied/anmelden") {
        const b = await req.json().catch(() => ({}));
        const email = S(b.email, 120).toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return fehler(req, 400, "email", "E-Mail ungültig.");
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "mrl:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + tag();
        const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= 6) return fehler(req, 429, "zu_oft", "Zu viele Versuche heute.");
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        const id = (await hexSha(email)).slice(0, 20), g = await env.AUTOREN.get("mitgl:" + id, "json");
        if (g) await mgLink(req, env, g, id, !g.bestaetigt);
        return json(req, { ok: true });
      }
      if (req.method === "POST" && p === "/mitglied/bestaetigen") {
        const b = await req.json().catch(() => ({}));
        const tok = S(b.token, 40);
        if (!/^[a-f0-9]{32}$/.test(tok)) return fehler(req, 400, "token", "Link ungültig.");
        const id = await env.AUTOREN.get("mtok:" + tok);
        const g = id && await env.AUTOREN.get("mitgl:" + id, "json");
        if (!g) return fehler(req, 404, "token", "Der Link ist abgelaufen. Bitte fordern Sie einen neuen an.");
        await env.AUTOREN.delete("mtok:" + tok);
        g.bestaetigt = true; g.bestaetigt_am = g.bestaetigt_am || new Date().toISOString();
        return json(req, { ok: true, schluessel: await mgSchluessel(env, g, id), mitglied: mgOeffentlich(g) });
      }
      if (p === "/mitglied" && ["GET", "PUT", "DELETE"].includes(req.method)) {
        const g = await mitglied(req, env);
        if (!g) return mgFehlt(req);
        const { id } = g; delete g.id;
        if (req.method === "GET") return json(req, { mitglied: mgOeffentlich(g) });
        if (req.method === "PUT") {
          const b = await req.json().catch(() => ({}));
          const name = S(b.name, 80), ort = S(b.ort, 80);
          if (name.length >= 3 && /\p{L}.*\s+.*\p{L}/u.test(name)) g.name = name;
          if (ort) g.ort = ort;
          const d = mgDienste(b.dienste);
          if (d) {
            const tel = "telefon" in b ? mgTelefon(b.telefon) : (g.telefon || "");
            if (d.includes("whatsapp") && !tel) return fehler(req, 400, "telefon", "Bitte für die WhatsApp-News eine Handynummer angeben.");
            g.dienste = d; g.telefon = d.includes("whatsapp") ? tel : "";
          }
          await env.AUTOREN.put("mitgl:" + id, JSON.stringify(g));
          return json(req, { ok: true, mitglied: mgOeffentlich(g) });
        }
        await wbAlleWeg(env, id); await krAlleRaus(env, id); for (const kk of await wbAlleKeys(env, "kauf:" + id + ":")) await env.AUTOREN.delete(kk.name);
        for (const h of g.keys || []) await env.AUTOREN.delete("mkey:" + h);
        await env.AUTOREN.delete("mitgl:" + id);
        return json(req, { ok: true });
      }

      /* Wort-Erklärung im Web-Buch: 20–40 Wörter, passend zum Satz; Zwischenspeicher je Wort und Satz */
      if (req.method === "POST" && p === "/erklaeren") {
        const b = await req.json().catch(() => ({}));
        const wort = S(b.wort, 60).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""), satz = S(b.satz, 400);
        const SPR = { de: "Deutsch", en: "Englisch", it: "Italienisch", fr: "Französisch", es: "Spanisch", da: "Dänisch", sv: "Schwedisch", no: "Norwegisch" };
        const sprache = SPR[b.sprache] ? b.sprache : "de";
        if (!wort || wort.length < 2) return fehler(req, 400, "wort", "Kein Wort.");
        const ck = "erkl:" + sprache + ":" + (await hexSha(wort.toLowerCase() + "|" + satz.toLowerCase())).slice(0, 24);
        const alt = await env.AUTOREN.get(ck);
        if (alt) return json(req, { text: alt, ki: true, cache: true });
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "erl:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + tag();
        const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= parseInt(env.ERKL_LIMIT || "80", 10)) return fehler(req, 429, "zu_oft", "Tageslimit erreicht.");
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        const prompt = `Erkläre einer Leserin das Wort „${wort}“ so, wie es in diesem Satz gemeint ist: „${satz}“.\nAntworte auf ${SPR[sprache]} in 20 bis 40 Wörtern, sachlich und verständlich, ohne Einleitung, ohne Anführungszeichen um die ganze Antwort. Ist es ein Eigenname (Ort, Person), sag kurz, was oder wer das ist.`;
        const r = await fetch(env.KI_URL || "https://blue-lagune-proxy.friesh.workers.dev", { method: "POST", headers: { "Content-Type": "application/json", "Origin": "https://eu-b2r.com" }, body: JSON.stringify({ model: "claude-sonnet-5-6", max_tokens: 500, messages: [{ role: "user", content: prompt }] }) });
        const j = await r.json().catch(() => ({}));
        const text = ((j.content || []).map(c => c.text || "").join("") || "").trim();
        if (!r.ok || !text) return fehler(req, 502, "ki", "Erklärung gerade nicht möglich.");
        await env.AUTOREN.put(ck, text.slice(0, 600), { expirationTtl: 60 * 60 * 24 * 120 });
        return json(req, { text: text.slice(0, 600), ki: true });
      }
      /* Literaturkreise */
      if (req.method === "GET" && p === "/kreise") return json(req, { kreise: (await wbAlleKeys(env, "kr:")).filter(k => k.metadata && k.metadata.offen).map(k => krOeffentlich(k.name.slice(3), k.metadata)) });
      if (req.method === "GET" && (m = p.match(/^\/kreis-einladung\/([a-f0-9]{16})\/([a-f0-9]{10})$/))) {
        const g = await env.AUTOREN.get("kr:" + m[1], "json");
        return g && gleich(g.code, m[2]) ? json(req, { id: g.id, name: g.name, ort: g.ort, cafe: g.cafe, text: g.text, rhythmus: g.rhythmus, art: g.art, n: g.mitglieder.length, max: g.max }) : fehler(req, 404, "einladung", "Diese Einladung ist nicht mehr gültig.");
      }
      if (p === "/meine-kreise" || p === "/kreise" || p.startsWith("/kreis/")) {
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        if (p === "/meine-kreise" && req.method === "GET") {
          const out = [];
          for (const k of await wbAlleKeys(env, "kro:" + mg.id + ":")) { const g = await env.AUTOREN.get("kr:" + k.name.split(":")[2], "json"); if (g) out.push({ id: g.id, name: g.name, ort: g.ort, n: g.mitglieder.length, max: g.max, leitet: g.leiter === mg.id, anfragen: g.leiter === mg.id ? (g.anfragen || []).length : 0 }); }
          return json(req, { kreise: out });
        }
        const ich = { id: mg.id, name: krKurz(mg.name), ort: S(mg.ort, 80), seit: new Date().toISOString() };
        const zuviel = async () => (await wbAlleKeys(env, "kro:" + mg.id + ":")).length >= 8;
        const pruefe = b => S(b.name, 80).length < 3 || !S(b.ort, 80) ? fehler(req, 400, "daten", "Bitte Name und Ort des Kreises eintragen.") : S(b.wa, 300) && !krWa(b.wa) ? fehler(req, 400, "wa", "Der WhatsApp-Link muss mit https://chat.whatsapp.com/ beginnen.") : null;
        if (p === "/kreise" && req.method === "POST") {
          const b = await req.json().catch(() => ({})), f = pruefe(b);
          if (f) return f;
          if (await zuviel()) return fehler(req, 409, "voll", "Sie sind schon in 8 Kreisen.");
          const g = krFelder(b, { id: zufallHex(8), code: krCode(), leiter: mg.id, erstellt: new Date().toISOString(), mitglieder: [ich], anfragen: [] });
          await krSetze(env, g); await env.AUTOREN.put("kro:" + mg.id + ":" + g.id, "1");
          return json(req, { kreis: krSicht(g, mg.id) }, 201);
        }
        if ((m = p.match(/^\/kreis\/([a-f0-9]{16})(?:\/([a-z]+)(?:\/([a-z0-9-]{1,40}))?)?$/))) {
          const g = await env.AUTOREN.get("kr:" + m[1], "json"), was = m[2] || "", ziel = m[3] || "", M = req.method;
          if (!g) return fehler(req, 404, "fehlt", "Diesen Kreis gibt es nicht mehr.");
          const drin = g.mitglieder.some(x => x.id === mg.id), leitet = g.leiter === mg.id, b = M === "POST" || M === "PUT" ? await req.json().catch(() => ({})) : {};
          const sicht = () => json(req, { kreis: krSicht(g, mg.id) }), nurLeitung = () => fehler(req, 403, "leitung", "Das kann nur die Leitung.");
          if (was === "beitreten" && M === "POST") {
            if (drin) return sicht();
            if (!gleich(g.code, S(b.code, 20))) return fehler(req, 403, "einladung", "Diese Einladung ist nicht mehr gültig.");
            if (g.mitglieder.length >= g.max) return fehler(req, 409, "voll", "Dieser Kreis ist voll.");
            if (await zuviel()) return fehler(req, 409, "voll", "Sie sind schon in 8 Kreisen.");
            g.mitglieder.push(ich); g.anfragen = (g.anfragen || []).filter(x => x.id !== mg.id);
            await krSetze(env, g); await env.AUTOREN.put("kro:" + mg.id + ":" + g.id, "1"); await env.AUTOREN.delete("kra:" + mg.id + ":" + g.id);
            return sicht();
          }
          if (was === "anfragen" && M === "POST") {
            if (drin) return json(req, { ok: true });
            if (!g.offen) return fehler(req, 403, "zu", "Dieser Kreis nimmt nur eingeladene Personen auf.");
            if (g.mitglieder.length >= g.max) return fehler(req, 409, "voll", "Dieser Kreis ist voll.");
            if ((g.anfragen || []).length >= 30 || (await wbAlleKeys(env, "kra:" + mg.id + ":")).length >= 8) return fehler(req, 429, "zu_oft", "Zurzeit sind zu viele Anfragen offen.");
            g.anfragen = [...(g.anfragen || []).filter(x => x.id !== mg.id), { ...ich, text: S(b.text, 400) }];
            await krSetze(env, g); await env.AUTOREN.put("kra:" + mg.id + ":" + g.id, "1");
            return json(req, { ok: true });
          }
          if (!drin) return fehler(req, 403, "geschlossen", "Dieser Kreis ist geschlossen. Sie brauchen eine Einladung.");
          const pre = "krp:" + g.id + ":";
          if (!was && M === "GET") {
            const ks = (await wbAlleKeys(env, pre)).slice(-120), bs = (await Promise.all(ks.map(async k => { const x = await env.AUTOREN.get(k.name, "json"); return x && { ...x, id: k.name.slice(pre.length) }; }))).filter(Boolean).reverse();
            return json(req, { kreis: krSicht(g, mg.id), beitraege: bs });
          }
          if (!was && M === "DELETE") { if (!leitet) return nurLeitung(); await krLoesche(env, g); return json(req, { ok: true }); }
          if (!was && M === "PUT") {
            if (!leitet) return nurLeitung();
            const f = pruefe(b); if (f) return f;
            const n = krFelder(b, g); n.max = Math.max(n.max, g.mitglieder.length); await krSetze(env, n);
            return json(req, { kreis: krSicht(n, mg.id) });
          }
          if (was === "programm" && M === "POST") {
            if (!leitet) return nurLeitung();
            g.programm = /^[a-z0-9]{3,20}$/.test(b.id || "") ? { id: b.id, start: new Date().toISOString() } : null;
            await krSetze(env, g); return sicht();
          }
          if (was === "code" && M === "POST") { if (!leitet) return nurLeitung(); g.code = krCode(); await krSetze(env, g); return sicht(); }
          if (was === "austritt" && M === "POST") { await krRaus(env, g, mg.id, b.beitraege === true); return json(req, { ok: true }); }
          if (was === "mitglied" && (M === "POST" || M === "DELETE")) {
            if (!leitet) return nurLeitung();
            const mit = g.mitglieder.some(x => x.id === ziel);
            if (M === "DELETE") { if (ziel === mg.id) return fehler(req, 400, "selbst", "Bitte „Kreis verlassen“ benutzen."); if (mit) { g.code = krCode(); await krRaus(env, g, ziel, false); } return sicht(); }
            if (b.leitung === true && mit) { g.leiter = ziel; await krSetze(env, g); return sicht(); }
            const an = (g.anfragen || []).find(x => x.id === ziel); if (!an) return fehler(req, 404, "fehlt", "Anfrage nicht gefunden.");
            if (b.ja === true) {
              if (g.mitglieder.length >= g.max) return fehler(req, 409, "voll", "Dieser Kreis ist voll.");
              g.mitglieder.push({ id: an.id, name: an.name, ort: an.ort, seit: new Date().toISOString() }); await env.AUTOREN.put("kro:" + an.id + ":" + g.id, "1");
            }
            g.anfragen = g.anfragen.filter(x => x.id !== ziel); await env.AUTOREN.delete("kra:" + ziel + ":" + g.id); await krSetze(env, g);
            return sicht();
          }
          if (was === "beitrag" && M === "POST" && !ziel) {
            const typ = KR_TYP.includes(b.typ) ? b.typ : "nachricht", text = S(b.text, typ === "text" ? 20000 : 3000), titel = S(b.titel, 160);
            if (!text && !titel) return fehler(req, 400, "leer", "Bitte etwas schreiben.");
            const x = { typ, titel, text, mid: mg.id, name: ich.name, datum: new Date().toISOString(), link: krLink(b.link, /^https?:\/\/[^\s"'<>]+$/), antworten: [] };
            if (typ === "treffen") { if (!Number.isFinite(Date.parse(b.wann))) return fehler(req, 400, "wann", "Bitte Tag und Uhrzeit angeben."); x.wann = new Date(b.wann).toISOString(); x.wo = S(b.wo, 160); x.zu = { [mg.id]: "ja" }; }
            if (typ === "ziel") { if (!titel) return fehler(req, 400, "leer", "Bitte etwas schreiben."); x.bis = /^\d{4}-\d{2}-\d{2}$/.test(b.bis || "") ? b.bis : ""; x.schritt = S(b.schritt, 300); x.stand = "offen"; x.partner = ""; }
            const ks = await wbAlleKeys(env, pre); if (ks.length >= 400) await env.AUTOREN.delete(ks[0].name);
            const id = Date.now().toString(36).padStart(9, "0") + "-" + zufallHex(3);
            await env.AUTOREN.put(pre + id, JSON.stringify(x));
            return json(req, { beitrag: { ...x, id } }, 201);
          }
          if (["beitrag", "antwort", "zusage", "ziel"].includes(was) && ziel) {
            const x = await env.AUTOREN.get(pre + ziel, "json"); if (!x) return fehler(req, 404, "fehlt", "Beitrag nicht gefunden.");
            if (was === "beitrag" && M === "DELETE") { if (x.mid !== mg.id && !leitet) return fehler(req, 403, "fremd", "Das ist nicht Ihr Beitrag."); await env.AUTOREN.delete(pre + ziel); return json(req, { ok: true }); }
            if (was === "antwort" && M === "POST") { const t = S(b.text, 2000); if (!t) return fehler(req, 400, "leer", "Bitte etwas schreiben."); if (x.antworten.length >= 100) return fehler(req, 409, "voll", "Hier sind schon 100 Antworten."); x.antworten.push({ id: zufallHex(4), mid: mg.id, name: ich.name, text: t, datum: new Date().toISOString() }); }
            else if (was === "zusage" && M === "POST" && x.typ === "treffen") x.zu = { ...(x.zu || {}), [mg.id]: ["ja", "nein", "vielleicht"].includes(b.zu) ? b.zu : "ja" };
            /* Schreibziel: Besitzer ändert Stand und nächsten Schritt, ein anderes Mitglied begleitet (Tandem) */
            else if (was === "ziel" && M === "POST" && x.typ === "ziel") {
              if (x.mid === mg.id) { if (["offen", "geschafft"].includes(b.stand)) x.stand = b.stand; if (typeof b.schritt === "string") x.schritt = S(b.schritt, 300); }
              else if (typeof b.begleiten === "boolean") { if (x.partner && x.partner !== mg.id && g.mitglieder.some(y => y.id === x.partner)) return fehler(req, 409, "belegt", "Dieses Ziel wird schon begleitet."); x.partner = b.begleiten ? mg.id : ""; }
            }
            else return fehler(req, 404, "route", "Unbekannt.");
            await env.AUTOREN.put(pre + ziel, JSON.stringify(x));
            return json(req, { beitrag: { ...x, id: ziel } });
          }
        }
        return fehler(req, 404, "route", "Unbekannt.");
      }

      /* Web-Bücher: öffentlich lesen */
      if (req.method === "GET" && (m = p.match(/^\/webbuch-lesen\/([a-f0-9]{16})$/))) {
        const b = await env.AUTOREN.get("wbl:" + m[1], "json");
        return b ? json(req, { buch: b }) : fehler(req, 404, "fehlt", "Dieses Web-Buch ist nicht (mehr) online.");
      }
      if (req.method === "GET" && (m = p.match(/^\/webbuch-bild\/([a-f0-9]{16})\/([a-f0-9]{12})$/))) {
        const { value, metadata } = await env.AUTOREN.getWithMetadata("wbb:" + m[1] + ":" + m[2], "arrayBuffer");
        if (!value) return fehler(req, 404, "fehlt", "Bild nicht gefunden.");
        return new Response(value, { headers: { ...cors(req), "Content-Type": (metadata && metadata.typ) || "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400" } });
      }
      /* Web-Bücher: eigene bearbeiten (Trio-Profil) */
      if (p === "/webbuecher" || p.startsWith("/webbuch/")) {
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        const pre = "wb:" + mg.id + ":";
        const setze = (id, d) => env.AUTOREN.put(pre + id, JSON.stringify(d), { metadata: { titel: d.buch.titel.slice(0, 120), stand: d.stand, online: d.online || "", kap: d.buch.teile.length } });
        if (p === "/webbuecher" && req.method === "GET") return json(req, { buecher: (await wbAlleKeys(env, pre)).map(k => ({ id: k.name.split(":")[2], ...(k.metadata || {}) })).sort((x, y) => String(y.stand).localeCompare(String(x.stand))) });
        if (p === "/webbuecher" && req.method === "POST") {
          if ((await wbAlleKeys(env, pre)).length >= WB_MAX) return fehler(req, 409, "voll", "Sie haben schon " + WB_MAX + " Web-Bücher. Bitte löschen Sie zuerst eines.");
          const id = zufallHex(8), d = { v: 1, stand: new Date().toISOString(), online: "", buch: wbSauber(await req.json().catch(() => ({}))) };
          await setze(id, d);
          return json(req, { id, ...d }, 201);
        }
        if ((m = p.match(/^\/webbuch\/([a-f0-9]{16})(?:\/(bild|online))?$/))) {
          const id = m[1], teil = m[2] || "", d = await env.AUTOREN.get(pre + id, "json");
          if (!d) return fehler(req, 404, "fehlt", "Web-Buch nicht gefunden.");
          if (!teil && req.method === "GET") return json(req, { id, ...d });
          if (!teil && req.method === "PUT") {
            const roh = await req.text();
            if (roh.length > 4 * 1024 * 1024) return fehler(req, 413, "gross", "Der Text ist zu lang.");
            let b; try { b = JSON.parse(roh); } catch (e) { return fehler(req, 400, "json", "Ungültige Daten."); }
            if (b.v !== d.v) return fehler(req, 409, "stand", "Das Buch wurde inzwischen auf einem anderen Gerät geändert.");
            d.buch = wbSauber(b.buch || {}); d.v++; d.stand = new Date().toISOString();
            await setze(id, d);
            return json(req, { v: d.v, stand: d.stand });
          }
          if (!teil && req.method === "DELETE") { await wbWeg(env, id, mg.id); return json(req, { ok: true }); }
          if (teil === "bild" && req.method === "POST") {
            const typ = (req.headers.get("Content-Type") || "").split(";")[0];
            if (!["image/jpeg", "image/png", "image/webp"].includes(typ)) return fehler(req, 415, "typ", "Bitte JPG, PNG oder WebP.");
            const buf = await req.arrayBuffer();
            if (!buf.byteLength || buf.byteLength > 2 * 1024 * 1024) return fehler(req, 413, "gross", "Das Bild ist zu groß (höchstens 2 MB).");
            if ((await wbAlleKeys(env, "wbb:" + id + ":")).length >= WB_BILDER) return fehler(req, 409, "voll", "Höchstens " + WB_BILDER + " Bilder je Web-Buch.");
            const bid = zufallHex(6);
            await env.AUTOREN.put("wbb:" + id + ":" + bid, buf, { metadata: { typ } });
            return json(req, { id: bid }, 201);
          }
          if (teil === "online" && req.method === "POST") {
            const b = await req.json().catch(() => ({}));
            if (b.rechte !== true) return fehler(req, 400, "rechte", "Bitte bestätigen Sie, dass Sie die Rechte an Text und Bildern haben.");
            if (!d.buch.teile.some(t => t.text || t.bilder.length)) return fehler(req, 400, "leer", "Das Buch ist noch leer.");
            d.online = new Date().toISOString();
            await env.AUTOREN.put("wbl:" + id, JSON.stringify({ ...d.buch, online: d.online }), { metadata: { titel: d.buch.titel.slice(0, 120), autor: d.buch.autor.slice(0, 80), online: d.online, mid: mg.id } });
            await setze(id, d);
            /* nicht mehr verwendete Bilder entfernen */
            const benutzt = new Set([d.buch.cover, ...d.buch.teile.flatMap(t => t.bilder.map(x => x.id))]);
            for (const k of await wbAlleKeys(env, "wbb:" + id + ":")) if (!benutzt.has(k.name.split(":")[2])) await env.AUTOREN.delete(k.name);
            return json(req, { online: d.online });
          }
          if (teil === "online" && req.method === "DELETE") { await env.AUTOREN.delete("wbl:" + id); d.online = ""; await setze(id, d); return json(req, { ok: true }); }
        }
        return fehler(req, 404, "route", "Unbekannt.");
      }

      /* Buch-Werkstatt: Preise, Bestellung, Widerruf */
      if (req.method === "GET" && p === "/buchpreise") return json(req, { aktiv: bkAn(env), test: /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || ""), preise: BK_PREIS, worte: BK_WORTE, ki: BK_KI, probe: BK_PROBE });
      if (req.method === "POST" && p === "/widerruf") {
        const b = await req.json().catch(() => ({})), name = S(b.name, 120), em = S(b.email, 160).toLowerCase(), vertrag = S(b.vertrag, 300), text = S(b.text, 1000);
        if (!name || !vertrag || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return fehler(req, 400, "daten", "Bitte Name, E-Mail und Vertrag angeben.");
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "wdr:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + tag(), n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= 10) return fehler(req, 429, "zu_oft", "Bitte versuchen Sie es später noch einmal.");
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        const zeit = new Date().toISOString(), nr = "W-" + zufallHex(4).toUpperCase();
        /* gehört die Bestellnummer zum angemeldeten Profil, wird der Kauf sofort gestoppt */
        const selbst = await mitglied(req, env), oid = (vertrag.match(/\b[a-f0-9]{12}\b/) || [])[0]; let mid = selbst ? selbst.id : (await hexSha(em)).slice(0, 20), k = oid && await env.AUTOREN.get("kauf:" + mid + ":" + oid, "json");
        if (k && selbst && !k.widerruf) { k.widerruf = zeit; await bkSetze(env, mid, k); }
        await env.AUTOREN.put("widerruf:" + zeit + ":" + nr, JSON.stringify({ nr, zeit, name, email: em, vertrag, text, kauf: k ? { id: k.id, preis: k.preis, zahlung: k.zahlung || "", worte: k.worte || 0 } : null }));
        const zeilen = ["Eingang: " + zeit.slice(0, 16).replace("T", " ") + " Uhr (UTC)\nVorgang: " + nr + "\nName: " + name + "\nVertrag: " + vertrag + (text ? "\nMitteilung: " + text : "")];
        const post = await mail(env, em, name, "Eingangsbestätigung Ihres Widerrufs", ["Ihr Widerruf ist bei uns eingegangen.", ...zeilen, "Wir melden uns zur Rückzahlung."]).catch(() => false);
        if (env.ADMIN_MAIL) await mail(env, env.ADMIN_MAIL, "Hans", "Neuer Widerruf " + nr, zeilen).catch(() => {});
        return json(req, { nr, zeit, mail: !!post });
      }
      if (p === "/buchkauf") {
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        if (req.method === "GET") return json(req, { aktiv: bkAn(env), probe: await bkProbe(env, mg.id), kaeufe: (await bkListe(env, mg.id)).map(bkSicht) });
        if (req.method === "POST") {
          if (!bkAn(env)) return fehler(req, 503, "aus", "Der Verkauf hat noch nicht begonnen.");
          const b = await req.json().catch(() => ({})), art = Object.hasOwn(BK_ART, b.art) ? b.art : "", klasse = BK_ART[art], stufe = klasse === "klein" ? "klein" : S(b.stufe, 10), preis = klasse && Object.hasOwn(BK_PREIS[klasse], stufe) ? BK_PREIS[klasse][stufe] : 0;
          if (!preis) return fehler(req, 400, "daten", "Unbekanntes Angebot.");
          if (b.beginn !== true || b.agb !== true) return fehler(req, 400, "zustimmung", "Bitte bestätigen Sie die beiden Punkte über dem Bestellknopf.");
          const rl = "bkn:" + mg.id + ":" + tag(), n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
          if (n >= 15) return fehler(req, 429, "zu_oft", "Bitte versuchen Sie es später noch einmal.");
          await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
          const o = req.headers.get("Origin") || "", basis = ERLAUBT.test(o) ? o : "https://eu-b2r.com", seite = /^[a-z-]{3,30}\.html$/.test(b.seite || "") ? b.seite : "buch-werkstatt.html", id = zufallHex(6), titel = S(b.titel, 100);
          const k = { id, art, klasse, stufe, titel, preis, status: "offen", erstellt: new Date().toISOString(), beginn: true };
          const sp = { no: "nb" }[b.sprache] || (["de", "en", "it", "fr", "es", "da", "sv"].includes(b.sprache) ? b.sprache : "auto");
          let s; try {
            s = await stripeApi(env, "checkout/sessions", { mode: "payment", "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "eur", "line_items[0][price_data][unit_amount]": String(preis), "line_items[0][price_data][product_data][name]": "Buch-Werkstatt: " + BK_NAME[art] + (BK_STUFE[stufe] ? ", " + BK_STUFE[stufe] : ""), ...(titel ? { "line_items[0][price_data][product_data][description]": titel } : {}),
              client_reference_id: "b_" + mg.id + "_" + id, customer_email: mg.email, locale: sp, "metadata[bestellung]": id, success_url: basis + "/" + seite + "?kauf=" + id + "#fertig", cancel_url: basis + "/" + seite + "?kauf=abbruch#fertig" });
          } catch (e) { return fehler(req, 502, "zahlung", "Die Bezahlseite ist gerade nicht erreichbar. Bitte versuchen Sie es später noch einmal."); }
          k.sitzung = s.id; await bkSetze(env, mg.id, k);
          return json(req, { id, url: s.url }, 201);
        }
      }

      /* KI für Menschen mit Trio-Profil: Buch-Werkstatt und Tagebuch */
      if (req.method === "POST" && p === "/mitglied/ki") {
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        const lk = "mki:" + mg.id + ":" + tag(), nk = parseInt(await env.AUTOREN.get(lk) || "0", 10);
        const verkauf = bkAn(env);
        if (nk >= (verkauf ? 250 : parseInt(env.MKI_LIMIT || "50", 10))) return fehler(req, 429, "ki_limit", "Tageslimit erreicht – morgen geht es weiter.");
        const roh = await req.text();
        if (roh.length > 5 * 1024 * 1024) return fehler(req, 413, "gross", "Anfrage zu groß.");
        let x; try { x = JSON.parse(roh); } catch (e) { return fehler(req, 400, "json", "Ungültige Daten."); }
        if (!Array.isArray(x.messages) || !x.messages.length) return fehler(req, 400, "daten", "Keine Nachricht.");
        /* Sprachstufe → Modell. Deutsch braucht rund 3 Tokens je Wort; Haiku denkt vorab mit, daher Reserve. */
        /* Gekauftes Werk oder kostenlose Probe */
        let kauf = null, probe = -1;
        const kid = /^[a-f0-9]{12}$/.test(x.kauf || "") ? x.kauf : "";
        if (kid) { const kk = await env.AUTOREN.get("kauf:" + mg.id + ":" + kid, "json"); if (bkGilt(kk) && (x.art === "webbuch" || BK_ART[x.art] === kk.klasse)) kauf = kk; else if (verkauf && kk && kk.status === "bezahlt") return fehler(req, 402, "kauf_ende", "Der gekaufte Umfang ist aufgebraucht oder abgelaufen. Für ein weiteres Werk ist eine neue Bestellung nötig."); }
        if (verkauf && !kauf) { probe = await bkProbe(env, mg.id); if (!probe) return fehler(req, 402, "kauf", "Ihre 5 kostenlosen KI-Schritte sind aufgebraucht. Mit „Buch fertigstellen“ geht es weiter."); }
        const kmax = kauf ? (kauf.klasse === "klein" ? "mittel" : kauf.stufe) : "hoch";
        let ebene = x.stufe === "hand" ? (kauf ? kmax : verkauf ? "mittel" : "hoch") : Object.hasOwn(KI_STUFEN, x.stufe) ? x.stufe : kauf && !x.plan && BK_RANG[kmax] < 2 ? kmax : "mittel";
        if (kauf && Object.hasOwn(KI_STUFEN, x.stufe) && BK_RANG[ebene] > BK_RANG[kmax]) return fehler(req, 402, "stufe", "Ihr Kauf gilt für eine einfachere Sprachstufe. Bitte wählen Sie diese aus.");
        const stufe = ebene === "einfach" && x.art === "sachbuch" ? "mittel" : ebene, hk = "mkh:" + mg.id + ":" + tag();
        const nh = stufe === "hoch" ? parseInt(await env.AUTOREN.get(hk) || "0", 10) : 0;
        if (!kauf && stufe === "hoch" && nh >= parseInt(env.MKI_HOCH_LIMIT || "20", 10)) return fehler(req, 429, "ki_limit", "Die Texte in Hochsprache sind für heute aufgebraucht. Morgen geht es weiter, oder wählen Sie die mittlere Sprache.");
        const an = { model: KI_STUFEN[stufe], max_tokens: Math.min(12000, (parseInt(x.max_tokens, 10) || 1500) + (stufe === "einfach" ? 3000 : 1000)), messages: x.messages.slice(0, 4) };
        if (typeof x.system === "string") an.system = x.system.slice(0, 4000);
        await env.AUTOREN.put(lk, String(nk + 1), { expirationTtl: 60 * 60 * 26 });
        if (stufe === "hoch") await env.AUTOREN.put(hk, String(nh + 1), { expirationTtl: 60 * 60 * 26 });
        const r = await fetch(env.KI_URL || "https://blue-lagune-proxy.friesh.workers.dev", { method: "POST", headers: { "Content-Type": "application/json", "Origin": "https://eu-b2r.com" }, body: JSON.stringify(an) });
        const antw = await r.text();
        if (!r.ok) {
          await env.AUTOREN.put(lk, String(nk), { expirationTtl: 60 * 60 * 26 }); /* Fehlversuch nicht anrechnen */
          if (stufe === "hoch") await env.AUTOREN.put(hk, String(nh), { expirationTtl: 60 * 60 * 26 });
          return fehler(req, 503, "ki_pause", /usage limit|credit balance|rate_limit|overloaded/i.test(antw) ? "Die KI macht gerade eine Pause. Ihre Eingaben sind gespeichert – bitte versuchen Sie es später noch einmal." : "Die KI ist gerade nicht erreichbar. Bitte versuchen Sie es später noch einmal.");
        }
        if (kauf) {
          let w = 0; try { w = ((JSON.parse(antw).content || []).map(c => c.text || "").join(" ").match(/\S+/g) || []).length; } catch (e) {}
          const fr = await env.AUTOREN.get("kauf:" + mg.id + ":" + kauf.id, "json"); if (fr) { fr.worte = (fr.worte || 0) + w; await bkSetze(env, mg.id, fr); }
        } else if (verkauf) await env.AUTOREN.put("mkp:" + mg.id, String(BK_PROBE - probe + 1));
        return new Response(antw, { status: r.status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req) } });
      }

      if (req.method === "GET" && p === "/events") {
        const out = [];
        for (const k of (await env.AUTOREN.list({ prefix: "ev:" })).keys) {
          const e = await env.AUTOREN.get(k.name, "json");
          if (!e || Date.parse(e.datum) + ((e.dauer || 90) + 60) * 60e3 < Date.now()) continue;
          out.push(evOeffentlich(e, await evAnzahl(env, e.id), await evAnzahlVo(env, e.id)));
        }
        out.sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
        return json(req, { events: out }, 200, { "Cache-Control": "public, max-age=30" });
      }

      if (req.method === "POST" && p === "/events/anmelden") {
        const b = await req.json().catch(() => ({}));
        if (b.website) return json(req, { ok: true });
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        const id = S(b.id, 60), name = mg.name, email = mg.email;
        if (!/^ev-[a-z0-9-]{3,56}$/.test(id)) return fehler(req, 400, "id", "Veranstaltung unbekannt.");
        if (!name || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return fehler(req, 400, "daten", "Bitte Name und E-Mail angeben.");
        const e = await env.AUTOREN.get("ev:" + id, "json");
        if (!e) return fehler(req, 404, "id", "Veranstaltung unbekannt.");
        const ende = Date.parse(e.datum) + (e.dauer || 90) * 60e3;
        if (Date.now() > ende) return fehler(req, 403, "vorbei", "Die Veranstaltung ist vorbei.");
        const typ = b.teilnahme === "vorort" || !evOnline(e) ? "vo" : "on";
        if (typ === "vo" && !e.plaetze_vorort) return fehler(req, 400, "vorort", "Für diese Veranstaltung gibt es keine Plätze vor Ort.");
        const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email)))].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 20), key = (typ === "vo" ? "evvo:" : "evan:") + id + ":" + h;
        const preis = typ === "vo" ? (e.preis_vorort || 0) : (e.preis_online || 0), link = typ === "vo" ? e.zahl_vorort : e.zahl_online, vorab = !!(preis && link);
        const zahlUrl = () => link + (link.includes("?") ? "&" : "?") + "client_reference_id=t_" + typ + "_" + h + "_" + id + "&prefilled_email=" + encodeURIComponent(email);
        const schon = await env.AUTOREN.get(key, "json");
        const kap = typ === "vo" ? e.plaetze_vorort : e.plaetze, zahl = async () => typ === "vo" ? evAnzahlVo(env, id) : evAnzahl(env, id);
        if (!schon) {
          const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "evrl:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + tag();
          const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
          if (n >= 6) return fehler(req, 429, "zu_oft", "Zu viele Anmeldungen.");
          if (kap && (await zahl()) >= kap) return fehler(req, 409, "voll", "Leider ausgebucht.");
          // unbezahlte Tickets halten den Platz nur 2 Stunden
          const ttl = vorab ? 2 * 3600 : Math.max(3600, Math.round((ende - Date.now()) / 1000) + 60 * 60 * 24 * 7);
          const a = { name, email, datum: new Date().toISOString(), bezahlt: false };
          await env.AUTOREN.put(key, JSON.stringify(a), { expirationTtl: ttl });
          await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
          if (!vorab) await evBestaetigen(env, e, typ, a);
        }
        const frei = kap ? Math.max(0, kap - (await zahl())) : null;
        if (vorab && !(schon && schon.bezahlt)) return json(req, { ok: true, zahlen: zahlUrl(), preis, frei }, schon ? 200 : 201);
        if (typ === "vo") return json(req, { ok: true, vorort: true, adresse: e.adresse || "", preis, bezahlt: !!(schon && schon.bezahlt), frei }, schon ? 200 : 201);
        return json(req, { ok: true, zoom: e.zoom, frei }, schon ? 200 : 201);
      }

      if (req.method === "GET" && p === "/werke") return json(req, { werke: await werkeVeroeffentlicht(env) }, 200, { "Cache-Control": "public, max-age=60" });

      if (req.method === "POST" && p === "/einreichen") {
        const b = await req.json().catch(() => ({}));
        if (b.website) return json(req, { ok: true });
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        const e = {
          mitglied: mg.id, email: mg.email,
          art: S(b.art, 60), name: S(b.name, 80) || mg.name, ort: S(b.ort, 80) || mg.ort, titel: S(b.titel, 160), gattung: S(b.gattung, 120),
          text: S(b.text, 700), volltext: S(b.volltext, 12500), satz: S(b.satz, 240), link: /^https:\/\//i.test(b.link || "") ? S(b.link, 400) : "",
          ki: S(b.ki, 40), st1: [50, 100, 300].includes(+b.st1) ? +b.st1 : 50, st2: [0, 300, 500, 1000].includes(+b.st2) ? +b.st2 : 300,
          sprache: /^(de|en|it|fr|es|da|sv|no)$/.test(b.sprache || "") ? b.sprache : "de", seite: S((req.headers.get("Origin") || "").replace(/^https?:\/\//, ""), 60), datum: new Date().toISOString(),
        };
        if (!e.name || !e.titel || (!e.text && !e.volltext && !b.mitDatei)) return fehler(req, 400, "daten", "Name, Titel und Text werden gebraucht.");
        if (!b.rechte) return fehler(req, 400, "rechte", "Bitte die Rechte bestätigen.");
        // optionales Cover: als data-URL (vom Browser verkleinert), höchstens 450 KB
        let cover = null;
        const cm = typeof b.cover === "string" && b.cover.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
        if (b.cover && !cm) return fehler(req, 415, "typ", "Cover bitte als JPEG, PNG oder WebP.");
        if (cm) {
          const bin = Uint8Array.from(atob(cm[2]), c => c.charCodeAt(0));
          if (bin.byteLength > 450 * 1024) return fehler(req, 413, "gross", "Cover zu groß.");
          cover = { typ: cm[1], bin };
        }
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "erl:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + tag();
        const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= 3) return fehler(req, 429, "zu_oft", "Heute wurden schon drei Beiträge gesendet.");
        const rid = Date.now() + "-" + Math.random().toString(36).slice(2, 7);
        if (cover) {
          await env.AUTOREN.put("werkbild:" + rid, cover.bin, { metadata: { typ: cover.typ } });
          e.cover = basis + "/werkbild/" + rid;
        }
        // sofort veröffentlichen – die Verwaltung löscht Unpassendes nachträglich
        const w = { art: e.art === "Neuerscheinung" ? "Neuerscheinung" : e.art === "Werk vorstellen" ? (e.gattung || "Werk") : (e.gattung || e.art), titel: e.titel, autor: e.name, ort: e.ort, satz: e.satz,
          text: e.text || (e.volltext ? e.volltext.split(/\s+/).slice(0, 60).join(" ") + " …" : ""), volltext: e.volltext || "", stufen: [e.st1, e.st2].filter(Boolean), link: e.link, ki: e.ki, sprache: e.sprache, cover: e.cover || "", datum: e.datum, rid };
        let wid = werkId(w);
        if (!wid || await env.AUTOREN.get("werkpub:" + wid)) wid = (wid ? wid.slice(0, 70) + "-" : "werk-") + rid.split("-")[1];
        w.id = wid;
        await env.AUTOREN.put("werkpub:" + wid, JSON.stringify(w));
        e.live = true; e.werk = wid;
        // kurzlebiger Eintrag nur für das anschließende Hochladen einer Datei
        await env.AUTOREN.put("einr:" + rid, JSON.stringify(e), { expirationTtl: 60 * 60 * 24 * 2 });
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 26 });
        // Schlüssel für das anschließende Hochladen einer Datei (gilt nur für diese Einreichung, nur einmal)
        const token = b.mitDatei ? (await hmacHex(env.ADMIN_KEY || "x", "datei:" + rid)).slice(0, 32) : undefined;
        return json(req, { ok: true, id: rid, token, werk: wid, live: true }, 201);
      }

      /* Datei (PDF, Word, EPUB …) zu einer Einreichung – nicht öffentlich, nur für die Verwaltung */
      if (req.method === "POST" && (m = p.match(/^\/einreichen\/([0-9]{10,16}-[a-z0-9]{3,8})\/datei$/))) {
        const rid = m[1], key = "einr:" + rid;
        const soll = (await hmacHex(env.ADMIN_KEY || "x", "datei:" + rid)).slice(0, 32);
        if (!gleich(req.headers.get("X-Token") || "", soll)) return fehler(req, 403, "token", "Kein Zugriff.");
        const e = await env.AUTOREN.get(key, "json");
        if (!e) return fehler(req, 404, "weg", "Einreichung nicht gefunden.");
        if (e.datei) return fehler(req, 409, "schon", "Datei schon vorhanden.");
        const typ = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        if (!MANU_TYPEN[typ]) return fehler(req, 415, "typ", "Bitte PDF, Word, EPUB, ODT, RTF oder TXT.");
        if (parseInt(req.headers.get("Content-Length") || "0", 10) > MAX_MANU) return fehler(req, 413, "gross", "Datei zu groß (höchstens 20 MB).");
        const buf = await req.arrayBuffer();
        if (!buf.byteLength) return fehler(req, 400, "leer", "Leere Datei.");
        if (buf.byteLength > MAX_MANU) return fehler(req, 413, "gross", "Datei zu groß (höchstens 20 MB).");
        e.datei = { typ, name: S(decodeURIComponent(req.headers.get("X-Dateiname") || "datei." + MANU_TYPEN[typ]), 140), groesse: buf.byteLength };
        if (e.live) await env.AUTOREN.put("manu:einreichung:" + rid, buf, { metadata: { ...e.datei, werk: e.titel, datum: new Date().toISOString() } });
        else await env.AUTOREN.put("einrdatei:" + rid, buf, { metadata: e.datei, expirationTtl: 60 * 60 * 24 * 120 });
        await env.AUTOREN.put(key, JSON.stringify(e), { expirationTtl: 60 * 60 * 24 * 120 });
        return json(req, { ok: true, ...e.datei }, 201);
      }

      if (req.method === "GET" && p === "/kommentare") {
        const ids = (url.searchParams.get("werke") || "").split(",").map(x => S(x, 80)).filter(x => /^[a-z0-9-]{3,80}$/.test(x)).slice(0, 40);
        const out = {};
        for (const id of ids) {
          const f = await werkFenster(env, id);
          if (!f) continue;
          const l = (await env.AUTOREN.get("kom:" + id, "json")) || [];
          out[id] = { offen: f.offen, bis: f.bis, kommentare: komOeffentlich(l), ...komSchnitt(l) };
        }
        return json(req, { werke: out }, 200, { "Cache-Control": "public, max-age=20" });
      }

      if (req.method === "POST" && p === "/kommentare") {
        const b = await req.json().catch(() => ({}));
        if (b.website) return json(req, { ok: true });
        const mg = await mitglied(req, env);
        if (!mg) return mgFehlt(req);
        const id = S(b.werk, 80), name = kurzName(mg.name), text = S(b.text, 800), sterne = Math.max(0, Math.min(5, parseInt(b.sterne, 10) || 0));
        if (!/^[a-z0-9-]{3,80}$/.test(id)) return fehler(req, 400, "werk", "Werk unbekannt.");
        if (!name) return fehler(req, 400, "name", "Name fehlt.");
        if (text.length < 3 && !sterne) return fehler(req, 400, "text", "Kommentar fehlt.");
        if (/https?:\/\/|www\./i.test(text)) return fehler(req, 400, "link", "Bitte keine Links in Kommentaren.");
        const f = await werkFenster(env, id);
        if (!f) return fehler(req, 404, "werk", "Werk unbekannt.");
        if (!f.offen) return fehler(req, 403, "geschlossen", "Die Kommentare zu diesem Werk sind geschlossen.");
        const ip = req.headers.get("CF-Connecting-IP") || "x", rl = "krl:" + (await hmacHex(env.ADMIN_KEY || "x", ip)).slice(0, 16) + ":" + id;
        const n = parseInt(await env.AUTOREN.get(rl) || "0", 10);
        if (n >= 3) return fehler(req, 429, "zu_oft", "Sie haben zu diesem Werk schon kommentiert.");
        const l = (await env.AUTOREN.get("kom:" + id, "json")) || [];
        if (l.length >= 300) return fehler(req, 429, "voll", "Zu viele Kommentare.");
        l.push({ nr: (l.reduce((a, k) => Math.max(a, k.nr || 0), 0) + 1), name, text, sterne, datum: new Date().toISOString() });
        await env.AUTOREN.put("kom:" + id, JSON.stringify(l));
        await env.AUTOREN.put(rl, String(n + 1), { expirationTtl: 60 * 60 * 72 });
        return json(req, { ok: true, kommentare: komOeffentlich(l), ...komSchnitt(l), bis: f.bis }, 201);
      }

      /* ----- mit Zugangsschlüssel ----- */
      if (["/konto", "/konto/einstellungen", "/konto/code", "/seite", "/bild", "/ki", "/manuskript", "/manuskripte"].includes(p) || p.startsWith("/bild/") || p.startsWith("/manuskript/")) {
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

        /* Aktivierungscode einlösen */
        if (req.method === "POST" && p === "/konto/code") {
          const vk = "codeversuch:" + k.slug + ":" + tag(), nv = parseInt(await env.AUTOREN.get(vk) || "0", 10);
          if (nv >= 10) return fehler(req, 429, "zu_oft", "Zu viele Versuche heute.");
          await env.AUTOREN.put(vk, String(nv + 1), { expirationTtl: 60 * 60 * 26 });
          const b = await req.json().catch(() => ({}));
          const code = S(b.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^LZ/, "");
          const key = "code:LZ-" + code.slice(0, 4) + "-" + code.slice(4, 8);
          const c = code.length === 8 && await env.AUTOREN.get(key, "json");
          if (!c || c.genutzt) return fehler(req, 404, "code", "Code ungültig oder schon benutzt.");
          const monate = Math.min(24, Math.max(1, parseInt(c.monate || 1, 10)));
          plusMonate(k, monate, "bezahlt_bis");
          if (c.paket !== "basis") plusMonate(k, monate, "plus_bis");
          c.genutzt = k.slug; c.am = new Date().toISOString();
          await env.AUTOREN.put(key, JSON.stringify(c));
          await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
          return json(req, { ok: true, paket: c.paket || "plus", monate, konto: kontoOeffentlich(k) });
        }

        /* KI-Funktionen (Handschrift, Textvorschläge) – nur mit Plus bzw. in der Testphase */
        if (req.method === "POST" && p === "/ki") {
          if (!plusAktiv(k)) return fehler(req, 402, "plus", "Nur im Plus-Paket.");
          const lk = "ki:" + k.slug + ":" + tag(), nk = parseInt(await env.AUTOREN.get(lk) || "0", 10);
          if (nk >= parseInt(env.KI_LIMIT || "80", 10)) return fehler(req, 429, "ki_limit", "Tageslimit erreicht.");
          const roh = await req.text();
          if (roh.length > 4 * 1024 * 1024) return fehler(req, 413, "gross", "Anfrage zu groß.");
          let x; try { x = JSON.parse(roh); } catch (e) { return fehler(req, 400, "json", "Ungültige Daten."); }
          if (!Array.isArray(x.messages) || !x.messages.length) return fehler(req, 400, "daten", "Keine Nachricht.");
          const an = { model: S(x.model, 60) || "claude-sonnet-5-5", max_tokens: Math.min(4000, parseInt(x.max_tokens || 1500, 10)), messages: x.messages.slice(0, 4) };
          await env.AUTOREN.put(lk, String(nk + 1), { expirationTtl: 60 * 60 * 26 });
          const r = await fetch(env.KI_URL || "https://blue-lagune-proxy.friesh.workers.dev", { method: "POST", headers: { "Content-Type": "application/json", "Origin": "https://eu-b2r.com" }, body: JSON.stringify(an) });
          const t = await r.text();
          return new Response(t, { status: r.status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req) } });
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

        /* Manuskripte: nur für die Verwaltung sichtbar (Web-Buch / E-Book), nie öffentlich */
        if (req.method === "POST" && p === "/manuskript") {
          if (!sichtbar(k)) return fehler(req, 402, "abgelaufen", "Testphase bzw. Abo abgelaufen.");
          const typ = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
          if (!MANU_TYPEN[typ]) return fehler(req, 415, "typ", "Bitte PDF, Word, EPUB, ODT, RTF oder TXT.");
          const len = parseInt(req.headers.get("Content-Length") || "0", 10);
          if (len > MAX_MANU) return fehler(req, 413, "gross", "Datei zu groß (höchstens 20 MB).");
          const liste = await env.AUTOREN.list({ prefix: "manu:" + k.slug + ":" });
          if (liste.keys.length >= MAX_MANUS) return fehler(req, 429, "viele", "Zu viele Manuskripte – bitte alte löschen.");
          const buf = await req.arrayBuffer();
          if (!buf.byteLength) return fehler(req, 400, "leer", "Leere Datei.");
          if (buf.byteLength > MAX_MANU) return fehler(req, 413, "gross", "Datei zu groß (höchstens 20 MB).");
          const id = b64url(crypto.getRandomValues(new Uint8Array(9))).toLowerCase().replace(/[^a-z0-9]/g, "") + Date.now().toString(36);
          const meta = { typ, name: S(decodeURIComponent(req.headers.get("X-Dateiname") || "manuskript." + MANU_TYPEN[typ]), 140), groesse: buf.byteLength, werk: S(decodeURIComponent(req.headers.get("X-Werk") || ""), 160), datum: new Date().toISOString() };
          await env.AUTOREN.put("manu:" + k.slug + ":" + id, buf, { metadata: meta });
          return json(req, { ok: true, id, ...meta }, 201);
        }
        if (req.method === "GET" && p === "/manuskripte") {
          const out = (await env.AUTOREN.list({ prefix: "manu:" + k.slug + ":" })).keys.map(x => ({ id: x.name.split(":")[2], ...(x.metadata || {}) }));
          return json(req, { manuskripte: out });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/manuskript\/([a-z0-9]{6,40})$/))) {
          await env.AUTOREN.delete("manu:" + k.slug + ":" + m[1]);
          return json(req, { ok: true });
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
        if (req.method === "GET" && (m = p.match(/^\/admin\/einrdatei\/([0-9]{10,16}-[a-z0-9]{3,8})$/))) {
          const { value, metadata } = await env.AUTOREN.getWithMetadata("einrdatei:" + m[1], "arrayBuffer");
          if (!value) return fehler(req, 404, "weg", "Nicht vorhanden.");
          return new Response(value, { headers: { "Content-Type": (metadata && metadata.typ) || "application/octet-stream", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent((metadata && metadata.name) || "datei"), "Cache-Control": "no-store", ...cors(req) } });
        }
        if (req.method === "GET" && p === "/admin/manuskripte") {
          const out = (await env.AUTOREN.list({ prefix: "manu:" })).keys.map(x => { const [, slug, id] = x.name.split(":"); return { slug, id, ...(x.metadata || {}) }; });
          out.sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
          return json(req, { manuskripte: out });
        }
        if ((m = p.match(/^\/admin\/manuskript\/([a-z0-9-]{3,40})\/([a-z0-9-]{6,40})$/))) {
          const key = "manu:" + m[1] + ":" + m[2];
          if (req.method === "DELETE") { await env.AUTOREN.delete(key); return json(req, { ok: true }); }
          const { value, metadata } = await env.AUTOREN.getWithMetadata(key, "arrayBuffer");
          if (!value) return fehler(req, 404, "weg", "Nicht vorhanden.");
          const name = (metadata && metadata.name) || "manuskript";
          return new Response(value, { headers: { "Content-Type": (metadata && metadata.typ) || "application/octet-stream", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(name), "Cache-Control": "no-store", ...cors(req) } });
        }
        if (req.method === "GET" && p === "/admin/mitglieder") {
          const out = [];
          for (const k2 of (await env.AUTOREN.list({ prefix: "mitgl:" })).keys) { const g = await env.AUTOREN.get(k2.name, "json"); if (g) out.push({ id: k2.name.slice(6), ...mgOeffentlich(g) }); }
          return json(req, { mitglieder: out.sort((a, b2) => String(b2.seit).localeCompare(String(a.seit))) });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/mitglied\/([a-f0-9]{20})$/))) {
          const g = await env.AUTOREN.get("mitgl:" + m[1], "json");
          if (g) for (const h of g.keys || []) await env.AUTOREN.delete("mkey:" + h);
          await wbAlleWeg(env, m[1]); await krAlleRaus(env, m[1]); for (const kk of await wbAlleKeys(env, "kauf:" + m[1] + ":")) await env.AUTOREN.delete(kk.name);
          await env.AUTOREN.delete("mitgl:" + m[1]);
          return json(req, { ok: true });
        }
        if (req.method === "GET" && p === "/admin/kreise") return json(req, { kreise: (await wbAlleKeys(env, "kr:")).map(k => ({ ...krOeffentlich(k.name.slice(3), k.metadata || {}), offen: !!(k.metadata && k.metadata.offen) })) });
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/kreis\/([a-f0-9]{16})$/))) { const g = await env.AUTOREN.get("kr:" + m[1], "json"); if (g) await krLoesche(env, g); return json(req, { ok: true }); }
        if (req.method === "GET" && p === "/admin/buchkauf") {
          const ks = []; for (const x of await wbAlleKeys(env, "kauf:")) { const k = await env.AUTOREN.get(x.name, "json"), mid = x.name.split(":")[1], g = k && await env.AUTOREN.get("mitgl:" + mid, "json"); if (k && k.status !== "offen") ks.push({ ...bkSicht(k), mid, name: g ? g.name : "", zahlung: k.zahlung || "" }); }
          const ws = []; for (const x of await wbAlleKeys(env, "widerruf:")) { const w = await env.AUTOREN.get(x.name, "json"); if (w) ws.push({ ...w, key: x.name }); }
          return json(req, { aktiv: bkAn(env), fehlt: [!env.STRIPE_SECRET_KEY && "Secret STRIPE_SECRET_KEY", !bkAn(env) && "Variable BUCH_VERKAUF = an", !(env.BREVO_KEY && env.MAIL_ABSENDER) && "E-Mail-Versand (BREVO_KEY, MAIL_ABSENDER)"].filter(Boolean), test: /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || ""), kaeufe: ks.sort((x, y) => String(y.datum).localeCompare(String(x.datum))), widerrufe: ws.reverse() });
        }
        if (req.method === "POST" && p === "/admin/buchkauf") { /* Werk verschenken */
          const b = await req.json().catch(() => ({})), mid = S(b.mid, 20), klasse = b.klasse === "klein" ? "klein" : "buch";
          if (!/^[a-f0-9]{20}$/.test(mid) || !(await env.AUTOREN.get("mitgl:" + mid))) return fehler(req, 404, "fehlt", "Profil nicht gefunden.");
          const jetzt = new Date().toISOString(), k = { id: zufallHex(6), art: klasse === "klein" ? "kinderbuch" : "roman", klasse, stufe: klasse === "klein" ? "klein" : "hoch", titel: "", preis: 0, status: "bezahlt", erstellt: jetzt, bezahlt: jetzt, geschenk: true };
          await bkSetze(env, mid, k); return json(req, { kauf: bkSicht(k) });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/buchkauf\/([a-f0-9]{20})\/([a-f0-9]{12})$/))) { await env.AUTOREN.delete("kauf:" + m[1] + ":" + m[2]); return json(req, { ok: true }); }
        if (req.method === "GET" && p === "/admin/webbuecher") return json(req, { buecher: (await wbAlleKeys(env, "wbl:")).map(k => ({ id: k.name.slice(4), ...(k.metadata || {}) })).sort((x, y) => String(y.online).localeCompare(String(x.online))) });
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/webbuch\/([a-f0-9]{16})$/))) { /* nur offline nehmen, Entwurf bleibt beim Autor */
          const { metadata } = await env.AUTOREN.getWithMetadata("wbl:" + m[1], "text"); await env.AUTOREN.delete("wbl:" + m[1]);
          const k = metadata && metadata.mid && "wb:" + metadata.mid + ":" + m[1], d = k && await env.AUTOREN.get(k, "json");
          if (d) { d.online = ""; await env.AUTOREN.put(k, JSON.stringify(d), { metadata: { titel: d.buch.titel.slice(0, 120), stand: d.stand, online: "", kap: d.buch.teile.length } }); }
          return json(req, { ok: true });
        }
        if (req.method === "GET" && p === "/admin/events") {
          const out = [];
          for (const k of (await env.AUTOREN.list({ prefix: "ev:" })).keys) {
            const e = await env.AUTOREN.get(k.name, "json"); if (!e) continue;
            const an = [];
            for (const a of (await env.AUTOREN.list({ prefix: "evan:" + e.id + ":" })).keys) { const x = await env.AUTOREN.get(a.name, "json"); if (x) an.push({ ...x, typ: "on", h: a.name.split(":").pop() }); }
            const vo = [];
            for (const a of (await env.AUTOREN.list({ prefix: "evvo:" + e.id + ":" })).keys) { const x = await env.AUTOREN.get(a.name, "json"); if (x) vo.push({ ...x, typ: "vo", h: a.name.split(":").pop() }); }
            out.push({ ...e, anmeldungen: an, vorort: vo });
          }
          out.sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
          return json(req, { events: out });
        }
        if (req.method === "POST" && p === "/admin/event") {
          const b = await req.json().catch(() => ({}));
          const titel = S(b.titel, 160), datum = S(b.datum, 40), zoom = S(b.zoom, 400);
          if (!titel || isNaN(Date.parse(datum))) return fehler(req, 400, "daten", "Titel und Datum fehlen.");
          const vplaetze = Math.max(0, Math.min(500, parseInt(b.plaetze_vorort, 10) || 0));
          if (zoom && !/^https:\/\/([a-z0-9-]+\.)*zoom\.(us|com)\//i.test(zoom)) return fehler(req, 400, "zoom", "Bitte einen Zoom-Link (https://…zoom.us/…) angeben.");
          if (!zoom && !vplaetze) return fehler(req, 400, "zoom", "Bitte einen Zoom-Link oder Plätze vor Ort angeben.");
          const cent = v => Math.max(0, Math.min(50000, Math.round(parseFloat(String(v || "0").replace(",", ".")) * 100) || 0));
          const zl = v => { const u = S(v, 300); return /^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//i.test(u) ? u : ""; };
          const preis_online = zoom ? cent(b.preis_online) : 0, preis_vorort = vplaetze ? cent(b.preis_vorort) : 0, zahl_online = preis_online ? zl(b.zahl_online) : "", zahl_vorort = preis_vorort ? zl(b.zahl_vorort) : "";
          if (preis_online && !zahl_online) return fehler(req, 400, "zahlung", "Für ein bezahltes Online-Ticket bitte einen Stripe-Zahlungslink (https://buy.stripe.com/…) angeben.");
          if ((b.zahl_online && !zl(b.zahl_online)) || (b.zahl_vorort && !zl(b.zahl_vorort))) return fehler(req, 400, "zahlung", "Zahlungslinks bitte von Stripe (https://buy.stripe.com/…).");
          const id = /^ev-[a-z0-9-]{3,56}$/.test(b.id || "") ? b.id : "ev-" + datum.slice(0, 10) + "-" + titel.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
          const e = { id, titel, datum: new Date(datum).toISOString(), dauer: Math.max(15, Math.min(600, parseInt(b.dauer, 10) || 90)), cafe: S(b.cafe, 120), ort: S(b.ort, 120), land: /^[A-Z]{2}$/.test(b.land || "") ? b.land : "", art: b.art === "lesung" ? "lesung" : "runde", plaetze: b.art === "lesung" ? (parseInt(b.plaetze, 10) || 0) : Math.max(1, Math.min(100, parseInt(b.plaetze, 10) || 20)), zoom, plaetze_vorort: vplaetze, adresse: S(b.adresse, 160), preis_online, preis_vorort, zahl_online, zahl_vorort, beschreibung: S(b.beschreibung, 1200), sprache: /^(de|en|it|fr|es|da|sv|no)$/.test(b.sprache || "") ? b.sprache : "de" };
          await env.AUTOREN.put("ev:" + id, JSON.stringify(e), { expirationTtl: Math.max(3600, Math.round((Date.parse(e.datum) - Date.now()) / 1000) + 60 * 60 * 24 * 30) });
          return json(req, { ok: true, event: e });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/event\/(ev-[a-z0-9-]{3,56})$/))) {
          await env.AUTOREN.delete("ev:" + m[1]);
          for (const a of (await env.AUTOREN.list({ prefix: "evan:" + m[1] + ":" })).keys) await env.AUTOREN.delete(a.name);
          for (const a of (await env.AUTOREN.list({ prefix: "evvo:" + m[1] + ":" })).keys) await env.AUTOREN.delete(a.name);
          return json(req, { ok: true });
        }
        /* Zahlung von Hand bestätigen (z. B. Überweisung oder Webhook nicht eingerichtet) */
        if (req.method === "POST" && (m = p.match(/^\/admin\/event\/(ev-[a-z0-9-]{3,56})\/bezahlt$/))) {
          const b = await req.json().catch(() => ({}));
          if (!/^(on|vo)$/.test(b.typ || "") || !/^[a-f0-9]{20}$/.test(b.h || "")) return fehler(req, 400, "daten", "Unbekannt.");
          const r2 = await evTicketBezahlt(env, "t_" + b.typ + "_" + b.h + "_" + m[1], {});
          return r2 === "ticket" || r2 === "doppelt" ? json(req, { ok: true }) : fehler(req, 404, "weg", "Nicht gefunden.");
        }
        if (req.method === "GET" && p === "/admin/einreichungen") {
          const out = [];
          for (const key of (await env.AUTOREN.list({ prefix: "einr:" })).keys) { const e = await env.AUTOREN.get(key.name, "json"); if (e && !e.live) out.push({ key: key.name, ...e }); }
          return json(req, { einreichungen: out.reverse(), veroeffentlicht: await werkeVeroeffentlicht(env) });
        }
        if (req.method === "POST" && p === "/admin/einreichung") {
          const b = await req.json().catch(() => ({}));
          const key = S(b.key, 80);
          if (!/^einr:[0-9a-z-]+$/.test(key)) return fehler(req, 400, "key", "Unbekannt.");
          const e = await env.AUTOREN.get(key, "json");
          if (!e) return fehler(req, 404, "weg", "Nicht mehr vorhanden.");
          const bid = e.cover ? String(e.cover).split("/werkbild/")[1] : "", rid = key.slice(5);
          if (e.datei) {
            if (b.aktion === "freigeben") { const { value, metadata } = await env.AUTOREN.getWithMetadata("einrdatei:" + rid, "arrayBuffer"); if (value) await env.AUTOREN.put("manu:einreichung:" + rid, value, { metadata: { ...(metadata || {}), werk: e.titel, datum: new Date().toISOString() } }); }
            await env.AUTOREN.delete("einrdatei:" + rid);
          }
          if (b.aktion === "freigeben") {
            // Cover dauerhaft behalten (Einreichungen verfallen sonst nach 120 Tagen)
            if (bid && /^[0-9a-z-]+$/.test(bid)) { const { value, metadata } = await env.AUTOREN.getWithMetadata("werkbild:" + bid, "arrayBuffer"); if (value) await env.AUTOREN.put("werkbild:" + bid, value, { metadata }); }
            const w = { art: e.art === "Werk vorstellen" ? (e.gattung || "Werk") : (e.gattung || e.art), titel: e.titel, autor: e.name, ort: e.ort, satz: e.satz, text: e.text || e.volltext.split(/\s+/).slice(0, 60).join(" ") + " …", volltext: e.volltext || "", stufen: [e.st1, e.st2].filter(Boolean), link: e.link, ki: e.ki, sprache: e.sprache, cover: e.cover || "", datum: new Date().toISOString() };
            await env.AUTOREN.put("werkpub:" + werkId(w), JSON.stringify(w));
          } else if (bid && /^[0-9a-z-]+$/.test(bid)) await env.AUTOREN.delete("werkbild:" + bid);
          await env.AUTOREN.delete(key);
          return json(req, { ok: true });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/werk\/([a-z0-9-]{3,80})$/))) {
          const w = await env.AUTOREN.get("werkpub:" + m[1], "json"), bid = w && w.cover ? String(w.cover).split("/werkbild/")[1] : "";
          if (bid && /^[0-9a-z-]+$/.test(bid)) await env.AUTOREN.delete("werkbild:" + bid);
          await env.AUTOREN.delete("werkpub:" + m[1]); return json(req, { ok: true });
        }
        if (req.method === "GET" && p === "/admin/kommentare") {
          const out = [];
          for (const key of (await env.AUTOREN.list({ prefix: "kom:" })).keys) {
            const id = key.name.slice(4), l = (await env.AUTOREN.get(key.name, "json")) || [];
            const start = await env.AUTOREN.get("werkstart:" + id);
            out.push({ werk: id, start, kommentare: l });
          }
          return json(req, { werke: out });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/kommentar\/([a-z0-9-]{3,80})\/(\d{1,5})$/))) {
          const l = (await env.AUTOREN.get("kom:" + m[1], "json")) || [];
          await env.AUTOREN.put("kom:" + m[1], JSON.stringify(l.filter(k => String(k.nr) !== m[2])));
          return json(req, { ok: true });
        }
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
          if ("plus_bis" in b) k.plus_bis = D(b.plus_bis) || null;
          if ("notiz" in b) k.notiz = S(b.notiz, 500);
          let schluessel;
          if (b.neuer_schluessel) { const n = await neuerSchluessel(k.slug); schluessel = n.schluessel; k.hash = n.hash; }
          await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
          return json(req, { ok: true, konto: kontoOeffentlich(k), schluessel });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/konto\/([a-z0-9-]{3,40})$/))) {
          const slug = m[1];
          for (const pre of ["bild:" + slug + ":", "aufrufe:" + slug + ":", "manu:" + slug + ":"]) for (const key of (await env.AUTOREN.list({ prefix: pre })).keys) await env.AUTOREN.delete(key.name);
          await env.AUTOREN.delete("seite:" + slug); await env.AUTOREN.delete("konto:" + slug);
          return json(req, { ok: true });
        }
        if (req.method === "POST" && p === "/admin/codes") {
          const b = await req.json().catch(() => ({}));
          const anzahl = Math.min(50, Math.max(1, parseInt(b.anzahl || 1, 10))), monate = Math.min(24, Math.max(1, parseInt(b.monate || 12, 10)));
          const paket = b.paket === "basis" ? "basis" : "plus", notiz = S(b.notiz, 120), codes = [];
          for (let i = 0; i < anzahl; i++) {
            let c; do { c = neuerCode(); } while (await env.AUTOREN.get("code:" + c));
            await env.AUTOREN.put("code:" + c, JSON.stringify({ paket, monate, notiz, erstellt: tag(), genutzt: null }));
            codes.push(c);
          }
          return json(req, { ok: true, codes, paket, monate });
        }
        if (req.method === "GET" && p === "/admin/codes") {
          const out = [];
          let cursor;
          do {
            const l = await env.AUTOREN.list({ prefix: "code:", cursor });
            for (const key of l.keys) out.push({ code: key.name.slice(5), ...(await env.AUTOREN.get(key.name, "json")) });
            cursor = l.list_complete ? null : l.cursor;
          } while (cursor);
          return json(req, { codes: out.sort((a, b) => (b.erstellt || "").localeCompare(a.erstellt || "")) });
        }
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/code\/(LZ-[A-Z0-9]{4}-[A-Z0-9]{4})$/))) { await env.AUTOREN.delete("code:" + m[1]); return json(req, { ok: true }); }
        if (req.method === "POST" && p === "/admin/testmail") {
          const b = await req.json().catch(() => ({}));
          if (!env.BREVO_KEY || !env.MAIL_ABSENDER) return json(req, { ok: false, grund: "BREVO_KEY oder MAIL_ABSENDER fehlt" });
          const ok = await mail(env, S(b.an, 160), "Test", "Test vom Literarischen Trio", ["Wenn Sie diese E-Mail lesen, funktioniert der Versand."]);
          return json(req, { ok });
        }
        if (req.method === "POST" && p === "/admin/lauf") return json(req, { ok: true, bericht: await taeglich(env) });
        if (req.method === "GET" && p === "/admin/status") return json(req, { brevo: !!(env.BREVO_KEY && env.MAIL_ABSENDER), stripe: !!env.STRIPE_WEBHOOK_SECRET, letzter_lauf: await env.AUTOREN.get("lauf:letzter", "json") });
        if (req.method === "DELETE" && (m = p.match(/^\/admin\/meldung\/(.+)$/))) { await env.AUTOREN.delete(decodeURIComponent(m[1])); return json(req, { ok: true }); }
      }

      /* ----- spätere automatische Zahlungsmeldung (z. B. Digistore24/Stripe über einen Automations-Dienst) ----- */
      if (req.method === "POST" && p === "/zahlung") {
        if (!env.ZAHLUNG_SECRET || !gleich(url.searchParams.get("secret") || "", env.ZAHLUNG_SECRET)) return fehler(req, 401, "secret", "Kein Zugriff.");
        const b = await req.json().catch(() => ({}));
        const k = await env.AUTOREN.get("konto:" + S(b.slug, 40), "json");
        if (!k) return fehler(req, 404, "unbekannt", "Konto nicht gefunden.");
        plusMonate(k, Math.min(24, Math.max(1, parseInt(b.monate || 1, 10))));
        if (k.status === "gesperrt" && b.entsperren) k.status = "ok";
        await env.AUTOREN.put("konto:" + k.slug, JSON.stringify(k));
        return json(req, { ok: true, konto: kontoOeffentlich(k) });
      }

      return fehler(req, 404, "pfad", "Unbekannter Pfad.");
    } catch (e) {
      return fehler(req, 500, "intern", String(e && e.message || e).slice(0, 200));
    }
  },
  async scheduled(event, env, ctx) {
    if (env.AUTOREN) ctx.waitUntil(taeglich(env));
  },
};
