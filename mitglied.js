/* Trio-Profil: eine Dateneingabe (Name, E-Mail, Ort) für alle Dienste.
   Der Zugangsschlüssel liegt nur im Browser (localStorage) und wird als Bearer mitgeschickt. */
window.Mitglied = (() => {
  const K = "lz_mitglied";
  let API = null, warte = null;
  const lies = () => { try { return JSON.parse(localStorage.getItem(K) || "null"); } catch (e) { return null; } };
  const schreib = (m, grund) => { try { m ? localStorage.setItem(K, JSON.stringify(m)) : localStorage.removeItem(K); } catch (e) {} document.dispatchEvent(new CustomEvent("mitglied", { detail: { m, grund } })); };
  async function api() {
    if (API) return API;
    try { const r = await fetch("dienste.json", { cache: "no-cache" }); const d = await r.json(); API = String(d.autoren_api || "").replace(/\/$/, ""); } catch (e) { API = ""; }
    return API;
  }
  const get = () => { const m = lies(); return m && m.schluessel ? m : null; };
  const kopf = () => { const m = get(); return m ? { Authorization: "Bearer " + m.schluessel } : {}; };
  async function rufe(pfad, opt = {}) {
    const a = await api(); if (!a) throw new Error("api");
    const r = await fetch(a + pfad, { ...opt, headers: { "Content-Type": "application/json", ...kopf(), ...(opt.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && pfad === "/mitglied") schreib(null);
    if (!r.ok) { const e = new Error((window.TR || String)(j.text || j.fehler || "fehler")); e.status = r.status; e.code = j.fehler; throw e; }
    return j;
  }
  async function anlegen(d) {
    const j = await rufe("/mitglied", { method: "POST", body: JSON.stringify(d) });
    if (j.schluessel) schreib({ schluessel: j.schluessel, ...j.mitglied });
    return j;
  }
  const anmelden = email => rufe("/mitglied/anmelden", { method: "POST", body: JSON.stringify({ email }) });
  async function aendern(d, grund) { const j = await rufe("/mitglied", { method: "PUT", body: JSON.stringify(d) }); schreib({ ...get(), ...j.mitglied }, grund || "aendern"); return j; }
  /* Dienste, die im Profil angehakt sind; ältere Profile ohne Auswahl haben alles außer WhatsApp */
  const hat = d => { const m = get(); return !!m && (!Array.isArray(m.dienste) || m.dienste.includes(d)); };
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-mgadd]"); if (!b) return;
    const m = get(); if (!m) return; b.disabled = true;
    try { await aendern({ dienste: [...new Set([...(m.dienste || ["einreichen", "kommentare", "lesungen", "wochenbrief", "autorenseite"]), b.dataset.mgadd])] }, "freischalten"); } catch (err) { b.disabled = false; }
  });
  async function loeschen() { try { await rufe("/mitglied", { method: "DELETE" }); } finally { schreib(null); } }
  const abmelden = () => schreib(null);
  /* Bestätigungs- oder Anmeldelink: ?mitglied=<token> */
  function start() {
    if (warte) return warte;
    warte = (async () => {
      const u = new URL(location.href), tok = u.searchParams.get("mitglied");
      if (tok && /^[a-f0-9]{32}$/.test(tok)) {
        u.searchParams.delete("mitglied"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
        try { const j = await rufe("/mitglied/bestaetigen", { method: "POST", body: JSON.stringify({ token: tok }) }); schreib({ schluessel: j.schluessel, ...j.mitglied }); return { neu: true }; }
        catch (e) { return { fehler: e.message }; }
      }
      if (get()) rufe("/mitglied").then(j => schreib({ ...get(), ...j.mitglied })).catch(() => {});
      return {};
    })();
    return warte;
  }
  /* Hinweis an Stelle eines Formulars, wenn noch keine Daten eingetragen sind */
  function sperre(t, esc, dienst) {
    if (dienst && get() && !hat(dienst)) return `<div class="mgsperre" style="padding:14px 16px;border-radius:14px;border:1px dashed currentColor"><p style="margin:0 0 10px">🔒 ${esc(t("mg_nicht"))}</p><button class="btn gold" type="button" data-mgadd="${esc(dienst)}">${esc(t("mg_frei_btn"))}</button></div>`;
    const home = /\/(it|fr|es|no)\//.test(location.pathname) ? location.pathname.match(/^\/(it|fr|es|no)\//)[0] : "./";
    return `<div class="mgsperre" style="padding:14px 16px;border-radius:14px;border:1px dashed currentColor;opacity:.95"><p style="margin:0 0 10px">🔒 ${esc(t("mg_gate"))}</p><a class="btn gold" href="${home}#werke">${esc(t("mg_gate_btn"))}</a></div>`;
  }
  /* KI für Buch-Werkstatt und Tagebuch (nur mit Trio-Profil) – gibt den Antworttext zurück */
  async function ki(d) { if (window.WSL) d = WSL.ki(d); if (window.Kauf) d = { ...d, ...Kauf.zusatz() }; const j = await rufe("/mitglied/ki", { method: "POST", body: JSON.stringify(d) }); if (j.error) throw new Error(j.error.message || j.error); if (j.stop_reason === "max_tokens") throw new Error((window.TR || String)("Der Text wurde zu lang und brach ab. Bitte weniger Wörter wählen.")); return (j.content || []).map(c => c.text || "").join(""); }
  return { ki, get, hat, kopf, api, anlegen, anmelden, aendern, loeschen, abmelden, start, sperre };
})();
