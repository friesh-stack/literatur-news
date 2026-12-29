/* Literarisches Trio – Kommentare und Sterne zu Leser-Werken (je Werk 48 Stunden offen).
   Kom.laden(ids, {t, lang, kurz})  – füllt alle .kom[data-werk]-Elemente
   kurz:true  → nur Zusammenfassung mit Link zur Werkseite (Startseite)
   kurz:false → Liste und Formular (Werkseite) */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  window.werkId = w => w.id || (String(w.autor || "") + "-" + String(w.titel || "")).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  const sterne = n => "★★★★★".slice(0, Math.round(n)) + "☆☆☆☆☆".slice(0, 5 - Math.round(n));
  let API = "", KOM = {}, O = { t: k => k, lang: "de", kurz: false };
  const MG = () => (window.Mitglied ? Mitglied.get() : null), OK = () => !!(window.Mitglied && Mitglied.hat("kommentare"));
  document.addEventListener("mitglied", () => { if (!O.kurz) document.querySelectorAll(".kom[data-werk]").forEach(zeigen); });

  async function laden(ids, opts) {
    O = { ...O, ...(opts || {}) };
    if (!ids || !ids.length) return;
    try {
      if (!API) { const r = await fetch("dienste.json", { cache: "no-cache" }); const d = await r.json(); API = String(d.autoren_api || "").replace(/\/$/, ""); }
      if (!API) return;
      const r = await fetch(API + "/kommentare?werke=" + ids.map(encodeURIComponent).join(","));
      if (!r.ok) return;
      KOM = (await r.json()).werke || {};
    } catch (e) { return; }
    document.querySelectorAll(".kom[data-werk]").forEach(zeigen);
  }

  function zeigen(el) {
    const t = O.t, id = el.dataset.werk, k = KOM[id];
    if (!k) { el.innerHTML = ""; return; }
    const n = k.kommentare.length, schnitt = String(k.schnitt).replace(".", O.lang === "en" ? "." : ",");
    const kopf = `${k.stimmen ? `<span class="kst" title="${k.schnitt}">${sterne(k.schnitt)}</span> ${schnitt} · ` : ""}💬 ${esc(t("km_h"))} (${n})`;
    if (O.kurz) {
      el.innerHTML = `<a class="komkurz" href="werk.html?id=${encodeURIComponent(id)}#kommentare">${kopf}${k.offen ? ` · <span class="small">${esc(t("km_open_kurz"))}</span>` : ""}</a>`;
      return;
    }
    const bis = new Date(k.bis).toLocaleString(O.lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    el.innerHTML = `<h2 id="kommentare">${kopf}</h2>
  <p class="small muted">${k.offen ? esc(t("km_open", { d: bis })) : esc(t("km_closed"))}</p>
  ${n ? `<ul class="klist">${k.kommentare.slice().reverse().map(c => `<li><b>${esc(c.name)}</b>${c.sterne ? ` <span class="kst">${sterne(c.sterne)}</span>` : ""} <span class="small muted">${esc(new Date(c.datum).toLocaleDateString(O.lang, { day: "numeric", month: "short" }))}</span><br>${esc(c.text)}</li>`).join("")}</ul>` : k.offen ? `<p class="small">${esc(t("km_none"))}</p>` : ""}
  ${k.offen && !OK() ? (window.Mitglied ? Mitglied.sperre(t, esc, "kommentare") : "") : ""}
  ${k.offen && OK() ? `<form class="kform"><p class="small" style="margin:0">${esc(t("mg_als", { name: (n => n.length > 1 ? n[0] + " " + n[n.length - 1][0].toUpperCase() + "." : n[0])(String(MG().name).trim().split(/\s+/)) }))}</p>
  <select name="sterne" aria-label="${esc(t("km_stars"))}"><option value="0">${esc(t("km_stars"))} –</option>${[5, 4, 3, 2, 1].map(i => `<option value="${i}">${"★".repeat(i)}</option>`).join("")}</select>
  <textarea name="text" maxlength="800" rows="4" placeholder="${esc(t("km_text"))}" aria-label="${esc(t("km_text"))}"></textarea>
  <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
  <button class="btn gold" type="submit">${esc(t("km_send"))}</button><span class="small kmsg" role="status"></span>
  <p class="small muted" style="margin:4px 0 0">${esc(t("km_note"))}</p></form>` : ""}`;
    const f = el.querySelector("form");
    if (!f) return;
    f.addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(f), msg = f.querySelector(".kmsg");
      if (/https?:\/\/|www\./i.test(fd.get("text"))) { msg.textContent = t("km_nolinks"); return; }
      msg.textContent = "…";
      try {
        const r = await fetch(API + "/kommentare", { method: "POST", headers: { "Content-Type": "application/json", ...(window.Mitglied ? Mitglied.kopf() : {}) }, body: JSON.stringify({ werk: id, text: fd.get("text"), sterne: +fd.get("sterne"), website: fd.get("website") }) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401 && window.Mitglied) { Mitglied.abmelden(); return; }
        if (!r.ok) { msg.textContent = r.status === 403 ? t("km_closed") : r.status === 429 ? t("km_toomany") : t("km_err"); return; }
        KOM[id] = { ...k, kommentare: j.kommentare, schnitt: j.schnitt, stimmen: j.stimmen };
        zeigen(el);
        const m2 = el.querySelector(".kmsg"); if (m2) m2.textContent = t("km_thanks");
      } catch (err) { msg.textContent = t("km_err"); }
    });
  }
  window.Kom = { laden };
})();
