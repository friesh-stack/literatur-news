#!/usr/bin/env python3
"""Erzeugt für jede sichtbare Autorenseite eine fertige Seite autor/<adresse>/index.html.

Warum: Die Autorenseiten werden sonst erst im Browser aus dem Dienst geladen – Suchmaschinen
sehen dann wenig. Diese Kopien enthalten Titel, Beschreibung, strukturierte Daten (Person, Buch)
und den sichtbaren Text. Im Browser übernimmt danach autor.html wie gewohnt (immer aktuell,
pausierte Seiten werden sofort ausgeblendet).

Seiten von pausierten oder gesperrten Konten werden beim nächsten Lauf wieder entfernt.
"""
import html
import json
import os
import re
import shutil
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import statisch
BASIS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIEL = os.path.join(BASIS, "autor")
HAUPT = "https://eu-b2r.com"


def holen(url):
    req = urllib.request.Request(url, headers={"User-Agent": "lesezeichen-bot", "Origin": HAUPT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def e(t):
    return html.escape(str(t or ""), quote=True)


def kurz(t, n):
    t = re.sub(r"\s+", " ", str(t or "")).strip()
    return t if len(t) <= n else t[: n - 1].rsplit(" ", 1)[0] + " …"


def kopf(x, slug):
    name = x.get("name") or slug
    werke = x.get("werke") or []
    beschr = kurz(x.get("kurz") or x.get("bio") or (f"Bücher von {name}: " + ", ".join(w.get("titel", "") for w in werke[:3])), 160)
    url = f"{HAUPT}/autor/{slug}/"
    bild = x.get("foto") or next((w.get("cover") for w in werke if w.get("cover")), "")
    ld = {
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        "url": url,
        "mainEntity": {
            "@type": "Person",
            "name": name,
            **({"description": kurz(x.get("kurz") or x.get("bio"), 300)} if (x.get("kurz") or x.get("bio")) else {}),
            **({"image": x["foto"]} if x.get("foto") else {}),
            **({"homeLocation": {"@type": "Place", "name": x["ort"]}} if x.get("ort") else {}),
            **({"sameAs": [x["web"]]} if x.get("web") else {}),
        },
    }
    buecher = []
    for w in werke[:20]:
        b = {"@type": "Book", "name": w.get("titel"), "author": {"@type": "Person", "name": name}}
        if w.get("isbn"): b["isbn"] = re.sub(r"[^0-9Xx]", "", w["isbn"])
        if w.get("cover"): b["image"] = w["cover"]
        if w.get("verlag"): b["publisher"] = {"@type": "Organization", "name": w["verlag"]}
        if w.get("jahr"): b["datePublished"] = w["jahr"]
        if w.get("beschreibung") or w.get("text"): b["description"] = kurz(w.get("beschreibung") or w.get("text"), 300)
        if x.get("sprache"): b["inLanguage"] = x["sprache"]
        buecher.append(b)
    if buecher:
        ld["mainEntity"]["workExample"] = buecher
    lj = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")
    titel = f"{name} – Bücher, Leseproben, Lesungen | Literarisches Trio"
    return titel, "\n".join([
        f'<base href="../../">',
        f'<script>window.AUTOR_ID={json.dumps(slug)}</script>',
        f'<link rel="canonical" href="{e(url)}">',
        f'<meta property="og:type" content="profile">',
        f'<meta property="og:title" content="{e(name)}">',
        f'<meta property="og:description" content="{e(beschr)}">',
        f'<meta property="og:url" content="{e(url)}">',
        *([f'<meta property="og:image" content="{e(bild)}">'] if bild else []),
        f'<script type="application/ld+json">{lj}</script>',
    ]), beschr


def inhalt(x, slug):
    """Sichtbarer Text für Suchmaschinen und für den Moment, bevor das Skript lädt."""
    name = x.get("name") or slug
    teile = [f'<article class="vorab"><h1>{e(name)}</h1>']
    if x.get("ort"): teile.append(f"<p>{e(x['ort'])}</p>")
    if x.get("kurz"): teile.append(f"<p><b>{e(x['kurz'])}</b></p>")
    if x.get("bio"): teile.append("".join(f"<p>{e(a)}</p>" for a in str(x["bio"]).split("\n") if a.strip()))
    werke = x.get("werke") or []
    if werke:
        teile.append("<h2>Bücher</h2><ul>")
        for w in werke:
            zeile = f"<b>{e(w.get('titel'))}</b>"
            if w.get("untertitel"): zeile += f" – {e(w['untertitel'])}"
            info = ", ".join(v for v in [w.get("art"), w.get("verlag"), w.get("jahr")] if v)
            if info: zeile += f" ({e(info)})"
            if w.get("beschreibung") or w.get("text"): zeile += f"<br>{e(kurz(w.get('beschreibung') or w.get('text'), 400))}"
            teile.append(f"<li>{zeile}</li>")
        teile.append("</ul>")
    les = [l for l in (x.get("lesungen") or []) if l.get("datum")]
    if les:
        teile.append("<h2>Lesungen</h2><ul>" + "".join(f"<li>{e(l['datum'][:10])} – {e(l.get('titel') or 'Lesung')}, {e(l.get('ort'))}</li>" for l in sorted(les, key=lambda l: l["datum"])[-10:]) + "</ul>")
    bei = x.get("beitraege") or []
    if bei:
        teile.append("<h2>Beiträge</h2>" + "".join(f"<h3>{e(b.get('titel'))}</h3><p>{e(kurz(b.get('text'), 600))}</p>" for b in bei[:5]))
    teile.append("</article>")
    return "".join(teile)


def main():
    try:
        api = json.load(open(os.path.join(BASIS, "dienste.json"), encoding="utf-8"))["autoren_api"].rstrip("/")
    except Exception as ex:
        print("dienste.json fehlt:", ex); return 0
    if len(sys.argv) > 1:
        api = sys.argv[1].rstrip("/")
    try:
        liste = holen(api + "/liste").get("autoren", [])
    except Exception as ex:
        print("Dienst nicht erreichbar, nichts geändert:", ex); return 0
    vorlage = open(os.path.join(BASIS, "autor.html"), encoding="utf-8").read()
    # autor.html ist für die Europaseite englisch gefüllt; die Autorenseiten sind deutsch und haben eigene Kopfdaten
    vorlage = re.sub(r"<!--suche-->.*?<!--/suche-->\n?", "", vorlage, flags=re.S)
    vorlage = re.sub(r'<html[^>]*>', '<html lang="de">', vorlage, count=1)
    vorlage = statisch.texte(vorlage, statisch.lade(BASIS, "i18n.json", {}).get("de", {}))
    os.makedirs(ZIEL, exist_ok=True)
    gueltig = set()
    for a in liste:
        slug = str(a.get("id", ""))
        if not re.fullmatch(r"[a-z0-9-]{3,40}", slug):
            continue
        try:
            x = holen(f"{api}/seite/{slug}?zaehlen=0")
        except Exception as ex:
            print("übersprungen", slug, ex); continue
        titel, meta, beschr = kopf(x, slug)
        s = vorlage
        s = s.replace("<head>", "<head>\n" + meta.split("\n", 1)[0], 1)          # <base> so früh wie möglich
        s = re.sub(r"<title>.*?</title>", f"<title>{e(titel)}</title>\n" + meta.split("\n", 1)[1], s, count=1, flags=re.S)
        s = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{e(beschr)}">', s, count=1)
        s = s.replace('<div class="wrap" id="out"></div>', f'<div class="wrap" id="out">{inhalt(x, slug)}</div>', 1)
        ordner = os.path.join(ZIEL, slug)
        os.makedirs(ordner, exist_ok=True)
        with open(os.path.join(ordner, "index.html"), "w", encoding="utf-8") as fh:
            fh.write(s)
        gueltig.add(slug)
    for name in os.listdir(ZIEL):
        if name not in gueltig and os.path.isdir(os.path.join(ZIEL, name)):
            shutil.rmtree(os.path.join(ZIEL, name))
            print("entfernt", name)
    with open(os.path.join(ZIEL, "liste.json"), "w", encoding="utf-8") as fh:
        json.dump(sorted(gueltig), fh)
    print(f"Autorenseiten erzeugt: {len(gueltig)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
