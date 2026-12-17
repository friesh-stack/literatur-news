/* Anonymer Seitenzaehler: keine Cookies, keine IP-Adresse, keine Profile. Abschalten: /?nichtzaehlen */
(function () {
  try {
    var L = location, K = "nichtzaehlen", S = window.localStorage;
    if (/[?&]nichtzaehlen/.test(L.search)) { S.setItem(K, "1"); meld(); }
    if (/[?&]mitzaehlen/.test(L.search)) S.removeItem(K);
    if (S.getItem(K) || navigator.globalPrivacyControl || navigator.webdriver || L.protocol !== "https:") return;
    var haupt = !!document.querySelector("[data-v]"), letzte = "";
    function zahl(r) {
      var p = L.pathname.toLowerCase().replace(/index\.html$/, "");
      if (haupt && /^#[a-z-]{2,30}$/.test(L.hash)) p += L.hash;
      if (p === letzte) return;
      letzte = p;
      navigator.sendBeacon("https://pai-zaehler.friesh.workers.dev/z", p + "|" + r);
    }
    var r = "direkt";
    if (document.referrer) { r = new URL(document.referrer).hostname.toLowerCase(); if (r === L.hostname) r = "intern"; }
    zahl(r);
    addEventListener("hashchange", function () { zahl("intern"); });
  } catch (e) { /* ohne Zaehler geht alles weiter */ }
  function meld() {
    var t = { de: "Dieses Gerät wird hier nicht mehr mitgezählt.", da: "Denne enhed tælles ikke længere med her.", it: "Questo dispositivo non viene più conteggiato qui.", nb: "Denne enheten telles ikke lenger her.", no: "Denne enheten telles ikke lenger her.", sv: "Den här enheten räknas inte längre här.", fr: "Cet appareil n’est plus compté ici.", es: "Este dispositivo ya no se cuenta aquí." }[(document.documentElement.lang || "en").slice(0, 2)] || "This device is no longer counted here.";
    var d = document.createElement("p");
    d.setAttribute("role", "status"); d.textContent = t;
    d.style.cssText = "position:fixed;left:16px;right:16px;bottom:16px;z-index:99;margin:0 auto;max-width:460px;padding:14px 18px;border-radius:14px;background:#0b1220;color:#fff;font:600 16px/1.4 Inter,sans-serif;text-align:center";
    document.body.appendChild(d); setTimeout(function () { d.remove(); }, 8000);
  }
})();
