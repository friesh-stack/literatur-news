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
LAND = {"de": {"DE": "Deutschland", "AT": "Österreich", "CH": "der Schweiz"}, "en": {"GB": "the United Kingdom", "US": "the United States"}, "da": {"DK": "Danmark"}, "sv": {"SE": "Sverige"}}
TITEL = {
    "eu-b2r.com": ("Book news, bestsellers and book fairs in Europe | Lesezeichen", "Daily literary news from across Europe, bestseller lists by country with summaries, dates of book fairs and literature festivals, a map of bookshops and author pages."),
    "db2r.de": ("Literatur-News, Bestseller und Buchmessen | Lesezeichen", "Täglich Literatur-Nachrichten aus Deutschland, die Top-20-Bestseller mit Inhaltsangabe, Termine von Buchmessen und Festivals, Karte der Buchhandlungen."),
    "at-b2r.at": ("Literatur-News und Bestseller aus Österreich | Lesezeichen", "Täglich Literatur-Nachrichten aus Österreich, die österreichische Bestsellerliste mit Inhaltsangabe, Buchmessen, Festivals und Buchhandlungen auf der Karte."),
    "ch-b2r.ch": ("Literatur-News und Bestseller aus der Schweiz | Lesezeichen", "Täglich Literatur-Nachrichten aus der Schweiz, die Schweizer Bestsellerliste mit Inhaltsangabe, Buchmessen, Festivals und Buchhandlungen auf der Karte."),
    "dk-b2r.dk": ("Litteraturnyheder og bestsellere i Danmark | Lesezeichen", "Daglige litteraturnyheder fra Danmark, bestsellerlister med korte resuméer, datoer for bogmesser og litteraturfestivaler samt kort over boghandlere."),
    "se-b2r.com": ("Litteraturnyheter och topplistor i Sverige | Lesezeichen", "Dagliga litteraturnyheter från Sverige, topplistor med korta sammanfattningar, datum för bokmässor och litteraturfestivaler samt karta över bokhandlar."),
    "uk-b2r.com": ("UK book news, bestsellers and literary festivals | Lesezeichen", "Daily literary news from the UK, the current fiction and non-fiction bestsellers with summaries, book fair and festival dates and a map of bookshops."),
    "us-b2r.com": ("US book news, bestsellers and book fairs | Lesezeichen", "Daily literary news from the US, the current fiction and nonfiction bestsellers with summaries, book fair and festival dates and a map of bookstores.")}
SEITEN = ["index.html", "wochenbrief.html", "autor.html", "plagiat.html", "rechte-check.html", "autoren-app.html", "rechtliches.html"]
BUECHER = {"GB": "buecher_gb.json", "US": "buecher_us.json", "AT": "buecher_at.json", "DK": "buecher_dk.json", "SE": "buecher_se.json", "CH": "buecher_ch.json"}
MON = {"de": "Januar Februar März April Mai Juni Juli August September Oktober November Dezember", "en": "January February March April May June July August September October November December",
       "da": "januar februar marts april maj juni juli august september oktober november december", "sv": "januari februari mars april maj juni juli augusti september oktober november december"}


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
    tag = lambda d: f"{d.day} {M[d.month - 1]} {d.year}" if L == "en" else f"{d.day}. {M[d.month - 1]} {d.year}" if L != "sv" else f"{d.day} {M[d.month - 1]} {d.year}"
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


def bauen(Q, dom):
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
                t = re.sub(r'<meta property="og:(?:title|description|url|image)"[^>]*>\n?', "", t)
            open(os.path.join(tmp, f), "w", encoding="utf-8").write(t)
        G = [("x-default", "eu-b2r.com")] + [(b, d) for d, (_, b, _) in DOM.items() if d != "eu-b2r.com"]
        titel = {"": TITEL[dom]}
        unter = json.load(open(os.path.join(Q, "scripts", "titel.json"), encoding="utf-8"))
        for f, d in unter.items():
            titel[f] = tuple(d[L])
        suche.ergaenzen(tmp, dom, "Lesezeichen", thema={"de": "Literatur", "en": "Literature", "da": "Litteratur", "sv": "Litteratur"}[L], bild="bilder/bibliothek-1000.jpg", titel=titel,
                        geschwister={f: [(a, f"https://{b}/{f}") for a, b in G] for f in SEITEN[1:-1]})
        return {f: open(os.path.join(tmp, f), encoding="utf-8").read() for f in SEITEN}
    finally:
        shutil.rmtree(tmp)


if __name__ == "__main__":
    Q = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for f, t in bauen(Q, "eu-b2r.com").items():
        open(os.path.join(Q, f), "w", encoding="utf-8").write(t)
