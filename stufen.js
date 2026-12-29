/* Literarisches Trio – Texte in Stufen anzeigen („Weiterlesen“) und vorlesen.
   Stufen.render(el, text, {stufen:[60,350], rest:{art:"frei"|"bezahlt", preis, url}, t, lang})
   - zeigt die ersten stufen[0] Wörter, dann „Weiterlesen“ bis stufen[1], dann den Rest
   - ist der Rest kostenpflichtig, führt der letzte Knopf zum Link der Autorin / des Autors
   - „Vorlesen“ nutzt die Sprachausgabe des Geräts (nichts wird übertragen) */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safe = u => /^https:\/\//i.test(String(u || "")) ? String(u) : "";

  function schneiden(text, n) {
    const abs = String(text || "").replace(/\r/g, "").split(/\n\s*\n/).map(a => a.trim()).filter(Boolean);
    const out = []; let z = 0, gekuerzt = false;
    for (const a of abs) {
      const w = a.split(/[ \t]+|(?<=\n)/).filter(Boolean), wz = a.split(/\s+/).length;
      if (z + wz <= n) { out.push(a); z += wz; continue; }
      const rest = n - z;
      if (rest > 0) { const t = a.split(/(\s+)/); let c = 0, o = ""; for (const x of t) { if (/\S/.test(x)) { if (c >= rest) break; c++; } o += x; } out.push(o.trim() + " …"); }
      gekuerzt = true; break;
    }
    return { abs: out, gekuerzt };
  }
  const woerter = text => String(text || "").split(/\s+/).filter(Boolean).length;

  let aktiv = null, lauf = 0;
  /* Vorlesen: Text in kurze Stücke teilen (Android bricht lange Texte sonst ab), nach dem Abbrechen kurz warten
     (sonst startet Chrome auf Android nicht), und Chrome regelmäßig „anstupsen“, damit es nicht hängen bleibt */
  function stuecke(text) {
    const saetze = String(text).replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]+["“”»«']?\s*|[^.!?…]+$/g) || [];
    const out = []; let cur = "";
    for (const s of saetze) { if ((cur + s).length > 220 && cur) { out.push(cur.trim()); cur = ""; } cur += s; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function vorlesen(btn, text, lang, t) {
    const ss = window.speechSynthesis;
    if (!ss) return;
    const alt = btn.dataset.alt || (btn.dataset.alt = btn.innerHTML);
    const ende = () => { if (aktiv === btn) aktiv = null; btn.innerHTML = alt; clearInterval(btn._stups); };
    if (aktiv === btn) { lauf++; ss.cancel(); ende(); return; }
    lauf++; const meiner = lauf; ss.cancel();
    if (aktiv && aktiv !== btn) { aktiv.innerHTML = aktiv.dataset.alt || aktiv.innerHTML; clearInterval(aktiv._stups); }
    aktiv = btn; btn.innerHTML = "⏹ " + esc(t("st_stop"));
    const code = ({ de: "de-DE", en: "en-GB", it: "it-IT", fr: "fr-FR", es: "es-ES", da: "da-DK", sv: "sv-SE", no: "nb-NO" })[lang] || lang || "de-DE";
    const teile = stuecke(text);
    let i = 0;
    const naechstes = () => {
      if (meiner !== lauf || aktiv !== btn) return;
      if (i >= teile.length) { ende(); return; }
      const u = new SpeechSynthesisUtterance(teile[i++]);
      u.lang = code; u.rate = 0.97;
      const v = ss.getVoices().find(v => v.lang && v.lang.toLowerCase().replace("_", "-").startsWith(code.slice(0, 2).toLowerCase()));
      if (v) u.voice = v;
      u.onend = naechstes;
      u.onerror = e => { if (e && e.error === "interrupted" || e && e.error === "canceled") return; naechstes(); };
      ss.speak(u);
      if (ss.paused) ss.resume();
    };
    clearInterval(btn._stups);
    btn._stups = setInterval(() => { if (aktiv !== btn) { clearInterval(btn._stups); return; } if (ss.paused) ss.resume(); }, 4000);
    // Stimmen laden manchmal erst nach dem ersten Aufruf
    if (!ss.getVoices().length && "onvoiceschanged" in ss) { let los = false; const go = () => { if (!los) { los = true; naechstes(); } }; ss.addEventListener("voiceschanged", go, { once: true }); setTimeout(go, 700); }
    else setTimeout(naechstes, 250);
  }

  function render(el, text, o) {
    o = o || {};
    const t = o.t || (k => k), lang = o.lang || "de";
    const st = (Array.isArray(o.stufen) && o.stufen.length ? o.stufen : [60, 350]).map(n => parseInt(n, 10)).filter(n => n > 0).sort((a, b) => a - b);
    const rest = o.rest || {}, bezahlt = rest.art === "bezahlt" && safe(rest.url);
    let stufe = 0;
    const zeigen = () => {
      const grenze = stufe < st.length ? st[stufe] : Infinity;
      const { abs, gekuerzt } = schneiden(text, grenze);
      let knopf = "";
      if (gekuerzt) {
        const letzte = stufe >= st.length - 1;
        knopf = letzte && bezahlt
          ? `<a class="btn gold st-more" href="${esc(rest.url)}" target="_blank" rel="noopener">${esc(rest.preis ? t("st_paid", { p: rest.preis }) : t("st_paid0"))}</a>`
          : `<button type="button" class="btn st-more" data-st>${esc(t("st_more"))} ↓</button>`;
      } else if (bezahlt && o.volltextGekuerzt) {
        knopf = `<a class="btn gold st-more" href="${esc(rest.url)}" target="_blank" rel="noopener">${esc(rest.preis ? t("st_paid", { p: rest.preis }) : t("st_paid0"))}</a>`;
      }
      const sichtbar = abs.join("\n");
      el.innerHTML = abs.map(a => `<p>${esc(a).replace(/\n/g, "<br>")}</p>`).join("") +
        `<div class="st-acts">${knopf}${window.speechSynthesis ? `<button type="button" class="btn ghost st-voice">🔊 ${esc(t("st_listen"))}</button>` : ""}</div>`;
      const b = el.querySelector("[data-st]");
      if (b) b.addEventListener("click", () => { stufe++; zeigen(); });
      const v = el.querySelector(".st-voice");
      if (v) v.addEventListener("click", () => vorlesen(v, sichtbar.replace(/ …$/, ""), lang, t));
    };
    zeigen();
  }
  window.Stufen = { render, woerter, schneiden, vorlesen };
})();
