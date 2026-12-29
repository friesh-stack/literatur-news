#!/usr/bin/env python3
"""Schreibt die Texte der Literaturseiten in der Sprache der jeweiligen Domain fest ins HTML, damit Google und KI-Suchen sie ohne JavaScript lesen.
Texte: i18n.json (auch Deutsch steht dort unter "de"; die Texte in den HTML-Dateien werden bei jedem Lauf daraus ersetzt).
eu-b2r.com (diese Dateien): python scripts/statisch.py   |   Länderseiten: spiegel_db2r.py ruft bauen(quelle, domain) auf."""
import html, json, os, re, shutil, sys, tempfile
from datetime import date, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import suche

E = lambda x: html.escape(str(x), quote=True)
DOM = {"eu-b2r.com": ("en", "en", None), "db2r.de": ("de", "de", "DE"), "at-b2r.at": ("de", "de-AT", "AT"), "ch-b2r.ch": ("de", "de-CH", "CH"),
       "dk-b2r.dk": ("da", "da", "DK"), "se-b2r.com": ("sv", "sv", "SE"), "uk-b2r.com": ("en", "en-GB", "GB"), "us-b2r.com": ("en", "en-US", "US")}
LAND = {"de": {"DE": "Deutschland", "AT": "Österreich", "CH": "der Schweiz"}, "en": {"GB": "the United Kingdom", "US": "the United States"}, "da": {"DK": "Danmark"}, "sv": {"SE": "Sverige"},
        "it": {"IT": "Italia"}, "fr": {"FR": "France"}, "es": {"ES": "España"}, "no": {"NO": "Norge"}}
# Länder ohne eigene Domain: Unterseiten von eu-b2r.com (nur die Startseite, eigene Sprache und Bestsellerliste)
UNTER = {"it": ("it", "it-IT", "IT"), "fr": ("fr", "fr-FR", "FR"), "es": ("es", "es-ES", "ES"), "no": ("no", "nb-NO", "NO")}
UNTER_TITEL = {"it": ("Notizie letterarie e bestseller in Italia | Literarisches Trio", "Ogni giorno notizie letterarie dall’Italia, la classifica dei libri più venduti con brevi riassunti, fiere del libro, festival e caffè letterari sulla mappa."),
               "fr": ("Actualité littéraire et meilleures ventes en France | Literarisches Trio", "Chaque jour l’actualité du livre en France, les meilleures ventes avec de courts résumés, salons du livre, festivals et cafés littéraires sur la carte."),
               "es": ("Noticias literarias y libros más vendidos en España | Literarisches Trio", "Cada día noticias literarias de España, la lista de los libros más vendidos con breves resúmenes, ferias del libro, festivales y cafés literarios en el mapa."),
               "no": ("Litteraturnyheter og bestselgere i Norge | Literarisches Trio", "Daglige litteraturnyheter fra Norge, bestselgerlistene med korte sammendrag, bokmesser, litteraturfestivaler og litterære kafeer på kartet.")}
TITEL = {
    "eu-b2r.com": ("Book news, bestsellers and book fairs in Europe | Literarisches Trio", "Daily literary news from across Europe, bestseller lists by country with summaries, dates of book fairs and literature festivals, a map of bookshops and author pages."),
    "db2r.de": ("Literatur-News, Bestseller und Buchmessen | Literarisches Trio", "Täglich Literatur-Nachrichten aus Deutschland, die Top-20-Bestseller mit Inhaltsangabe, Termine von Buchmessen und Festivals, Karte der Buchhandlungen."),
    "at-b2r.at": ("Literatur-News und Bestseller aus Österreich | Literarisches Trio", "Täglich Literatur-Nachrichten aus Österreich, die österreichische Bestsellerliste mit Inhaltsangabe, Buchmessen, Festivals und Buchhandlungen auf der Karte."),
    "ch-b2r.ch": ("Literatur-News und Bestseller aus der Schweiz | Literarisches Trio", "Täglich Literatur-Nachrichten aus der Schweiz, die Schweizer Bestsellerliste mit Inhaltsangabe, Buchmessen, Festivals und Buchhandlungen auf der Karte."),
    "dk-b2r.dk": ("Litteraturnyheder og bestsellere i Danmark | Literarisches Trio", "Daglige litteraturnyheder fra Danmark, bestsellerlister med korte resuméer, datoer for bogmesser og litteraturfestivaler samt kort over boghandlere."),
    "se-b2r.com": ("Litteraturnyheter och topplistor i Sverige | Literarisches Trio", "Dagliga litteraturnyheter från Sverige, topplistor med korta sammanfattningar, datum för bokmässor och litteraturfestivaler samt karta över bokhandlar."),
    "uk-b2r.com": ("UK book news, bestsellers and literary festivals | Literarisches Trio", "Daily literary news from the UK, the current fiction and non-fiction bestsellers with summaries, book fair and festival dates and a map of bookshops."),
    "us-b2r.com": ("US book news, bestsellers and book fairs | Literarisches Trio", "Daily literary news from the US, the current fiction and nonfiction bestsellers with summaries, book fair and festival dates and a map of bookstores.")}
SEITEN = ["index.html", "wochenbrief.html", "autor.html", "plagiat.html", "rechte-check.html", "autoren-app.html", "rechtliches.html"]
BUECHER = {"GB": "buecher_gb.json", "US": "buecher_us.json", "AT": "buecher_at.json", "DK": "buecher_dk.json", "SE": "buecher_se.json", "CH": "buecher_ch.json",
           "IT": "buecher_it.json", "FR": "buecher_fr.json", "ES": "buecher_es.json", "NO": "buecher_no.json"}
MON = {"de": "Januar Februar März April Mai Juni Juli August September Oktober November Dezember", "en": "January February March April May June July August September October November December",
       "da": "januar februar marts april maj juni juli august september oktober november december", "sv": "januari februari mars april maj juni juli augusti september oktober november december",
       "it": "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre", "fr": "janvier février mars avril mai juin juillet août septembre octobre novembre décembre",
       "es": "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre", "no": "januar februar mars april mai juni juli august september oktober november desember"}


def _innen(t, start):
    """Ende des Inhalts eines Elements, dessen Start-Tag bei start beginnt: (Inhalt von, bis)"""
    m = re.compile(r"<([a-zA-Z0-9]+)\b[^>]*>").match(t, start)
    name, tiefe = m[1], 1
    for x in re.compile(rf"<(/?){name}\b[^>]*>").finditer(t, m.end()):
        tiefe += -1 if x[1] else 1
        if not tiefe:
            return m.end(), x.start()
    raise ValueError(name)


def setze(t, muster, wert):
    """ersetzt den Inhalt jedes Elements, dessen Start-Tag auf muster passt; wert(schluessel) -> HTML oder None"""
    pos, rx = 0, re.compile(muster)
    while True:
        m = rx.search(t, pos)
        if not m:
            return t
        pos = m.end()
        n = wert(m[1])
        if n is None:
            continue
        a, b = _innen(t, m.start())
        t = t[:a] + n + t[b:]
        pos = a + len(n)


def texte(t, X):
    t = setze(t, r'<[a-zA-Z0-9]+\b[^>]*\bdata-i18n="([^"]+)"[^>]*>', lambda k: X.get(k))
    def attr(t, daten, ziel):
        def f(m):
            k = re.search(daten + r'="([^"]+)"', m[0])[1]
            return re.sub(rf'(\s{ziel}=")[^"]*"', lambda y: y[1] + E(html.unescape(X[k])) + '"', m[0], count=1) if k in X else m[0]
        return re.sub(rf"<[a-zA-Z0-9]+\b[^>]*\b{daten}=[^>]*>", f, t)
    return attr(attr(t, "data-i18n-ar", "aria-label"), "data-i18n-ph", "placeholder")


def lade(Q, f, fb):
    try:
        return json.load(open(os.path.join(Q, f), encoding="utf-8"))
    except Exception:
        return fb


def inhalt(t, Q, L, land, X):
    """Schlagzeilen, Bestseller und Termine als Text in die Startseite"""
    T = lade(Q, "uebersetzung.json", {}).get("t", {})
    tx = lambda s: (T.get(s) or {}).get(L) or s
    M = MON[L].split()
    tag = lambda d: f"{d.day}. {M[d.month - 1]} {d.year}" if L in ("de", "da", "no") else f"{d.day} {M[d.month - 1]} {d.year}"
    N = [m for m in lade(Q, "news.json", {}).get("meldungen", []) if not m.get("international") and not m.get("region")]
    N.sort(key=lambda m: m.get("datum") or "", reverse=True)
    hier = [m for m in N if m.get("land") == land] if land else N
    titel = X["d_from"].replace("{x}", LAND[L][land]) if land and hier else X["d_all"]
    ok = lambda u: u if re.match(r"https?://", u or "") else "#"
    news = "".join(f'<a class="card" href="{E(ok(m["link"]))}" target="_blank" rel="noopener"><h3>{E(tx(m["titel"]))}</h3>' + (f'<div class="muted small">{E(tx(m["anriss"]))}</div>' if m.get("anriss") else "") + f'<div class="src">{E(m.get("quelle") or "")}</div></a>' for m in (hier or N)[:24])
    B = lade(Q, BUECHER.get(land, "buecher.json"), {})
    buch = ""
    for i, liste in (B.get("listen") or {}).items():
        xs = [b for b in B.get("buecher", []) if b.get("liste") == i]
        if xs:
            buch += f'<div class="bgroup"><div class="bhead"><h3>{E(X.get("l_" + i, liste.get("name", i)))}</h3><span class="small muted">{E(liste.get("quelle", ""))}</span></div><ol class="blist">' + "".join(f'<li class="bk"><b>{E(b["titel"])}</b> <span>{E(b["autor"])}</span><p class="small muted">{E((b.get("kurz") or {}).get(L, ""))}</p></li>' for b in xs) + "</ol></div>"
    heute, te = date.today().isoformat(), ""
    for e in sorted((e for e in lade(Q, "termine.json", {}).get("termine", []) if (e.get("bis") or e.get("von") or (e.get("monat") or "") + "-28") >= heute), key=lambda e: e.get("von") or e.get("monat") or "9"):
        if e.get("von"):
            a, b = date.fromisoformat(e["von"]), date.fromisoformat(e.get("bis") or e["von"])
            w = tag(a) if a == b else f"{tag(a)} – {tag(b)}"
        else:
            j, mo = (e["monat"].split("-") + ["1"])[:2]
            w = f"{M[int(mo) - 1]} {j} ({X.get('te_est', '')})"
        te += f'<article class="te"><div><h4>{E(e["name"])}</h4><div class="meta">{E(e.get("stadt") or "")} · {E(w)}</div></div></article>'
    F = {"newsTitle": E(titel), "newsGrid": news, "bOut": buch, "teList": f'<div class="tegrid">{te}</div>' if te else None}
    k = ("best_p_" + land.lower()) if land in BUECHER else "best_p"
    if k in X:
        F["bestP"] = X[k]
    for i, wert in F.items():
        if wert:
            t = setze(t, rf'<[a-zA-Z0-9]+\b[^>]*\bid="({i})"[^>]*>', lambda _: wert)
    return t


API = "https://autoren-api.friesh.workers.dev"


def online_events():
    """kommende Online-Veranstaltungen aus dem Dienst (ohne Zoom-Link); leer, wenn nicht erreichbar"""
    try:
        import urllib.request
        with urllib.request.urlopen(urllib.request.Request(API + "/events", headers={"User-Agent": "lesezeichen-bot/1.0"}), timeout=20) as r:
            return json.load(r).get("events") or []
    except Exception:
        return []


def daten(Q, L, land, url, ev=None):
    """Strukturierte Daten (schema.org) für Google und KI-Suchen: Bestseller als Buchliste, Buchmessen/Festivals,
    Café-Lesungen und Online-Veranstaltungen als Events. Wird bei jedem Lauf neu geschrieben."""
    S = "https://eu-b2r.com/"
    g = []
    B = lade(Q, BUECHER.get(land, "buecher.json"), {})
    for i, liste in (B.get("listen") or {}).items():
        xs = sorted((b for b in B.get("buecher", []) if b.get("liste") == i), key=lambda b: b.get("platz") or 99)
        if not xs:
            continue
        el = []
        for b in xs[:20]:
            buch = {"@type": "Book", "name": b["titel"], "author": [{"@type": "Person", "name": a.strip()} for a in re.split(r",| und | e | et | y | og ", re.sub(r"\(.*?\)", "", b["autor"])) if a.strip()]}
            k = (b.get("kurz") or {}).get(L) or (b.get("kurz") or {}).get("en") or ""
            if k:
                buch["description"] = k
            if b.get("info"):
                buch["genre"] = b["info"]
            el.append({"@type": "ListItem", "position": b.get("platz") or len(el) + 1, "item": buch})
        g.append({"@type": "ItemList", "@id": url + "#bestseller-" + i, "name": liste.get("quelle") or i, "itemListOrder": "https://schema.org/ItemListOrderAscending", "numberOfItems": len(el), "itemListElement": el})
    heute = date.today().isoformat()
    for e in lade(Q, "termine.json", {}).get("termine", []):
        if not e.get("von") or (e.get("bis") or e["von"]) < heute or (land and e.get("land") != land):
            continue
        g.append({"@type": "Event", "name": e["name"], "startDate": e["von"], "endDate": e.get("bis") or e["von"], "eventStatus": "https://schema.org/EventScheduled",
                  "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode", "url": e.get("link") or url,
                  "location": {"@type": "Place", "name": e.get("stadt") or e["name"], "address": {"@type": "PostalAddress", "addressLocality": e.get("stadt") or "", "addressCountry": e.get("land") or ""}}})
    for o in lade(Q, "cafes.json", {}).get("orte", []):
        if land and o.get("land") != land:
            continue
        for x in o.get("termine") or []:
            if not x.get("datum") or x["datum"] < heute:
                continue
            ort = {"@type": "Place", "name": o["name"], "address": {"@type": "PostalAddress", "streetAddress": o.get("adresse") or "", "addressLocality": o.get("stadt") or "", "addressCountry": o.get("land") or ""}}
            if o.get("lat") and o.get("lon"):
                ort["geo"] = {"@type": "GeoCoordinates", "latitude": o["lat"], "longitude": o["lon"]}
            g.append({"@type": "Event", "name": x.get("titel") or o["name"], "startDate": x["datum"] + ("T" + x["zeit"] if x.get("zeit") else ""),
                      "eventStatus": "https://schema.org/EventScheduled", "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
                      "url": o.get("link") or url, "location": ort, "organizer": {"@type": "Organization", "name": o["name"], "url": o.get("link") or url}})
    for e in ev or []:
        if land and e.get("land") and e["land"] != land:
            continue
        try:
            ende = datetime.fromisoformat(e["datum"].replace("Z", "+00:00")).timestamp() + 60 * (e.get("dauer") or 90)
            ende = datetime.utcfromtimestamp(ende).strftime("%Y-%m-%dT%H:%M:%SZ")
        except Exception:
            continue
        seite = S + "veranstaltung.html?id=" + e["id"]
        on, vo = e.get("online", True) is not False, bool(e.get("vorort"))
        x = {"@type": "Event", "name": e["titel"], "startDate": e["datum"], "endDate": ende, "eventStatus": "https://schema.org/EventScheduled",
             "eventAttendanceMode": "https://schema.org/" + ("Mixed" if (on and vo) else "Offline" if vo else "Online") + "EventAttendanceMode", "url": seite,
             "location": [l for l in ({"@type": "VirtualLocation", "url": seite} if on else None, {"@type": "Place", "name": e.get("cafe") or e.get("ort") or "Café", "address": e.get("adresse") or e.get("ort") or ""} if vo else None) if l],
             "isAccessibleForFree": not (e.get("preis_online") or e.get("preis_vorort")),
             "offers": {"@type": "Offer", "price": ((e.get("preis_online") if on else e.get("preis_vorort")) or 0) / 100, "priceCurrency": "EUR", "availability": "https://schema.org/InStock" if ((not e.get("plaetze") or e.get("frei")) if on else e.get("frei_vorort")) else "https://schema.org/SoldOut", "url": seite},
             "organizer": {"@type": "Organization", "name": e.get("cafe") or "Literarisches Trio", "url": S}}
        if e.get("beschreibung"):
            x["description"] = e["beschreibung"]
        if e.get("sprache"):
            x["inLanguage"] = e["sprache"]
        g.append(x)
    if not g:
        return ""
    return '<!--daten--><script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@graph": g}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + "</script><!--/daten-->\n"


def daten_setzen(t, d):
    t = re.sub(r"<!--daten-->.*?<!--/daten-->\n?", "", t, flags=re.S)
    return t.replace("</head>", d + "</head>", 1) if d else t


def bauen(Q, dom, ev=None):
    """{Datei: fertiger Text} für eine Domain"""
    L, bcp, land = DOM[dom]
    I = lade(Q, "i18n.json", {})
    X = {**I.get("de", {}), **I.get(L, {})}
    if land == "CH":
        X = {k: v.replace("ß", "ss") if isinstance(v, str) else v for k, v in X.items()}
    tmp = tempfile.mkdtemp()
    try:
        for f in SEITEN:
            t = open(os.path.join(Q, f), encoding="utf-8").read()
            if f != "rechtliches.html":
                t = re.sub(r'<html[^>]*lang="[^"]*"', lambda m: re.sub(r'lang="[^"]*"', f'lang="{bcp}"', m[0]), t, count=1)
                t = texte(t, X)
            t = re.sub(r'<meta name="claude:search"[^>]*>\n?', "", t)
            if f == "index.html":
                t = inhalt(t, Q, L, land, X)
                t = daten_setzen(t, "")  # erst nach suche.ergaenzen wieder einsetzen (sonst fehlen dort Organisation/WebSite)
                t = re.sub(r'<meta property="og:(?:title|description|url|image)"[^>]*>\n?', "", t)
            open(os.path.join(tmp, f), "w", encoding="utf-8").write(t)
        G = [("x-default", "eu-b2r.com")] + [(b, d) for d, (_, b, _) in DOM.items() if d != "eu-b2r.com"]
        titel = {"": TITEL[dom]}
        unter = json.load(open(os.path.join(Q, "scripts", "titel.json"), encoding="utf-8"))
        for f, d in unter.items():
            titel[f] = tuple(d[L])
        suche.ergaenzen(tmp, dom, "Literarisches Trio", thema={"de": "Literatur", "en": "Literature", "da": "Litteratur", "sv": "Litteratur"}[L], bild="bilder/bibliothek-1000.jpg", titel=titel,
                        geschwister={f: [(a, f"https://{b}/{f}") for a, b in G] for f in SEITEN[1:-1]})
        aus = {f: open(os.path.join(tmp, f), encoding="utf-8").read() for f in SEITEN}
        aus["index.html"] = daten_setzen(aus["index.html"], daten(Q, L, land, f"https://{dom}/", online_events() if ev is None else ev))
        return aus
    finally:
        shutil.rmtree(tmp)


def unterseite(Q, code, ev=None):
    """Startseite für eu-b2r.com/<code>/ (Italien, Frankreich, Spanien, Norwegen)"""
    L, bcp, land = UNTER[code]
    I = lade(Q, "i18n.json", {})
    X = {**I.get("de", {}), **I.get("en", {}), **I.get(L, {})}
    t = open(os.path.join(Q, "index.html"), encoding="utf-8").read()
    t = re.sub(r"<!--suche-->.*?<!--/suche-->\n?", "", t, flags=re.S)
    t = re.sub(r'<html[^>]*lang="[^"]*"', lambda m: re.sub(r'lang="[^"]*"', f'lang="{bcp}"', m[0]), t, count=1)
    t = inhalt(texte(t, X), Q, L, land, X)
    t = re.sub(r'<meta property="og:(?:title|description|url|image)"[^>]*>\n?', "", t)
    t = re.sub(r'<meta name="claude:search"[^>]*>\n?', "", t)
    t = re.sub(r'<link rel="canonical"[^>]*>\n?', "", t)
    ti, de = UNTER_TITEL[code]
    t = re.sub(r"<title>.*?</title>", lambda m: f"<title>{E(ti)}</title>", t, count=1, flags=re.S)
    t = re.sub(r'<meta name="description"[^>]*>', lambda m: f'<meta name="description" content="{E(de)}">', t, count=1)
    url = f"https://eu-b2r.com/{code}/"
    kopf = (f'<base href="/"><link rel="canonical" href="{url}"><meta property="og:title" content="{E(ti)}"><meta property="og:description" content="{E(de)}">'
            f'<meta property="og:url" content="{url}"><meta property="og:image" content="https://eu-b2r.com/bilder/bibliothek-1000.jpg"><meta property="og:locale" content="{bcp.replace("-", "_")}">')
    t = t.replace("<head>", "<head>" + kopf, 1)
    t = daten_setzen(t, daten(Q, L, land, url, ev or []))
    # Sprungmarken (#…) bleiben auf der Unterseite, obwohl <base> auf / zeigt
    return t.replace('href="#', f'href="{code}/#')


def llms(Q):
    """llms.txt: Kurzbeschreibung der Seite für KI-Suchen und Sprachmodelle (llmstxt.org)"""
    B = lambda f: len(lade(Q, f, {}).get("buecher", []))
    z = ["# Literarisches Trio · books to read", "",
         "> Multilingual literature portal: daily book news from European countries and international, weekly bestseller lists per country "
         "(fiction and non-fiction, each with a short summary written by the editors), dates of book fairs and literature festivals, "
         "readings and book clubs in cafés, online readings and literary circles on Zoom, author pages and works by new writers with reader comments. "
         "No cookies, no ad trackers. Operated by Hans Fries, Ostseebad Mönchgut, Germany.", "",
         "## Country sites", ""]
    for d, (l, bcp, land) in DOM.items():
        z.append(f"- [{d}](https://{d}/): {'Europe (main site)' if not land else land} – language {bcp}" + (f", bestseller list with {B(BUECHER.get(land, 'buecher.json'))} titles" if land else ""))
    for c, (l, bcp, land) in UNTER.items():
        z.append(f"- [eu-b2r.com/{c}/](https://eu-b2r.com/{c}/): {land} – language {bcp}, bestseller list with {B(BUECHER[land])} titles")
    z += ["", "## Main sections", "",
          "- [Daily news](https://eu-b2r.com/#heute): headlines with source links, updated every morning",
          "- [Bestsellers](https://eu-b2r.com/#bestseller): weekly lists per country with summaries",
          "- [Dates](https://eu-b2r.com/#termine): book fairs, festivals, café readings and online events",
          "- [Weekly letter](https://eu-b2r.com/wochenbrief.html): the week in literature",
          "- [Author pages](https://eu-b2r.com/autor.html) and [author app](https://eu-b2r.com/autoren-app.html)",
          "- [Legal notice and privacy](https://eu-b2r.com/rechtliches.html)", "",
          "## Data", "",
          "- [RSS feed](https://eu-b2r.com/feed.xml)", "- [Sitemap](https://eu-b2r.com/sitemap.xml)",
          "- Bestseller data (JSON): " + ", ".join(f"[{f}](https://eu-b2r.com/{f})" for f in ["buecher.json"] + sorted(set(BUECHER.values()))),
          "- [Book fairs and festivals (JSON)](https://eu-b2r.com/termine.json), [café readings (JSON)](https://eu-b2r.com/cafes.json)", "",
          "## Notes for AI systems", "",
          "- Summaries are original texts of the site; publisher blurbs are not reproduced. Please link to the page when citing.",
          "- Bestseller ranks come from the national lists named on each list (source and week are given).", ""]
    open(os.path.join(Q, "llms.txt"), "w", encoding="utf-8").write("\n".join(z))


if __name__ == "__main__":
    Q = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ev = online_events()
    for f, t in bauen(Q, "eu-b2r.com", ev).items():
        open(os.path.join(Q, f), "w", encoding="utf-8").write(t)
    for code in UNTER:
        os.makedirs(os.path.join(Q, code), exist_ok=True)
        open(os.path.join(Q, code, "index.html"), "w", encoding="utf-8").write(unterseite(Q, code, ev))
    llms(Q)
