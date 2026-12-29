/* Literarisches Trio – Preise der Autorenseite in Landeswährung.
   Auf den Länderseiten werden alle Angaben „9,99 €“ / „€9.99“ (Monat) und „99 €“ / „€99“ (Jahr)
   automatisch durch den Preis des Landes ersetzt. Preise hier pflegen. */
(function () {
  var P = {
    "us-b2r.com": ["$11.99", "$119"],
    "uk-b2r.com": ["£8.99", "£89"],
    "ch-b2r.ch": ["CHF 9.99", "CHF 99"],
    "se-b2r.com": ["119 kr", "1 190 kr"],
    "dk-b2r.dk": ["75 kr.", "750 kr."]
  };
  var h = location.hostname.toLowerCase().replace(/^www\./, ""), x = P[h];
  window.LZPreis = { monat: x ? x[0] : "9,99 €", jahr: x ? x[1] : "99 €", lokal: !!x };
  if (!x) return;
  var MON = /(?<![\d.,])(?:9[.,]99\s?€|€\s?9[.,]99(?![\d]))/g, JAHR = /(?<![\d.,])(?:99\s?€|€\s?99(?![\d.,]))/g;
  function fx(n) {
    if (n.nodeType === 3) { var v = n.nodeValue; if (v.indexOf("€") > -1) { var w = v.replace(MON, x[0]).replace(JAHR, x[1]); if (w !== v) n.nodeValue = w; } }
    else if (n.nodeType === 1 && !/^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(n.nodeName)) for (var c = n.firstChild; c; c = c.nextSibling) fx(c);
  }
  function start() {
    fx(document.body);
    new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === "characterData") fx(m.target); else m.addedNodes.forEach(fx); }); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
