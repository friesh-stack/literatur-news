#!/usr/bin/env python3
"""Erzeugt sitemap.xml für eu-b2r.com (Europa) mit hreflang-Verweis auf die Länderseiten.
Die Kopie für db2r.de stellt die <loc>-Adressen beim Spiegeln auf db2r.de um."""
import json, os
from datetime import date
from xml.sax.saxutils import escape

BASIS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EU = "https://eu-b2r.com/"
LAENDER = [("de", "https://db2r.de/"), ("de-AT", "https://at-b2r.at/"), ("de-CH", "https://ch-b2r.ch/"), ("da-DK", "https://dk-b2r.dk/"), ("sv-SE", "https://se-b2r.com/"), ("en-GB", "https://uk-b2r.com/"), ("en-US", "https://us-b2r.com/")]
SEITEN = [("", "daily", "1.0"), ("wochenbrief.html", "weekly", "0.8"), ("autor.html", "weekly", "0.6"),
          ("plagiat.html", "monthly", "0.6"), ("coaching/speedplotten/", "monthly", "0.7"), ("rezepte.html", "weekly", "0.8"), ("buch-werkstatt.html", "monthly", "0.7"), ("kinderbuch.html", "monthly", "0.7"),
          ("reisebericht.html", "monthly", "0.7"), ("wissenschaft.html", "monthly", "0.7"), ("tagebuch.html", "monthly", "0.7"), ("literaturkreis.html", "monthly", "0.6"), ("rechte-check.html", "monthly", "0.5"), ("autoren-app.html", "monthly", "0.5")]


def main():
    heute = date.today().isoformat()
    try:
        autoren = json.load(open(os.path.join(BASIS, "autoren.json"), encoding="utf-8")).get("autoren", [])
    except Exception:
        autoren = []
    try:
        live = json.load(open(os.path.join(BASIS, "autor", "liste.json"), encoding="utf-8"))
    except Exception:
        live = []
    seiten = list(SEITEN) + [(f"autor.html?id={a['id']}", "weekly", "0.5") for a in autoren if a.get("id") and a["id"] not in live] \
        + [(f"autor/{s}/", "weekly", "0.7") for s in live] + [("rechtliches.html", "yearly", "0.2")]
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for pfad, freq, prio in seiten:
        out.append("<url>")
        out.append(f"<loc>{escape(EU + pfad)}</loc>")
        out.append(f'<xhtml:link rel="alternate" hreflang="x-default" href="{escape(EU + pfad)}"/>')
        for sp, basis in LAENDER:
            out.append(f'<xhtml:link rel="alternate" hreflang="{sp}" href="{escape(basis + pfad)}"/>')
        if freq not in ("monthly", "yearly"):
            out.append(f"<lastmod>{heute}</lastmod>")
        out.append(f"<changefreq>{freq}</changefreq><priority>{prio}</priority>")
        out.append("</url>")
    # Länder ohne eigene Domain: Unterseiten der Europa-Seite
    unter = [("it", "it"), ("fr", "fr"), ("es", "es"), ("no", "no")]
    for code, sp in unter:
        out.append("<url>")
        out.append(f"<loc>{EU}{code}/</loc>")
        out.append(f'<xhtml:link rel="alternate" hreflang="x-default" href="{EU}"/>')
        for sp2, basis in LAENDER:
            out.append(f'<xhtml:link rel="alternate" hreflang="{sp2}" href="{basis}"/>')
        for c2, s2 in unter:
            out.append(f'<xhtml:link rel="alternate" hreflang="{s2}" href="{EU}{c2}/"/>')
        out.append(f"<lastmod>{heute}</lastmod><changefreq>daily</changefreq><priority>0.9</priority>")
        out.append("</url>")
    # Online-Veranstaltungen und freigegebene Werke aus dem Dienst (ohne Netz: übersprungen)
    try:
        import urllib.request
        def holen(pfad):
            with urllib.request.urlopen(urllib.request.Request("https://autoren-api.friesh.workers.dev" + pfad, headers={"User-Agent": "lesezeichen-bot/1.0"}), timeout=20) as r:
                return json.load(r)
        for e in holen("/events").get("events") or []:
            out.append(f"<url><loc>{escape(EU + 'veranstaltung.html?id=' + e['id'])}</loc><lastmod>{heute}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>")
        w = holen("/werke").get("werke") or []
        for x in (w if isinstance(w, list) else []):
            if x.get("id"):
                out.append(f"<url><loc>{escape(EU + 'werk.html?id=' + x['id'])}</loc><changefreq>weekly</changefreq><priority>0.5</priority></url>")
    except Exception as ex:
        print("Dienst nicht erreichbar:", ex)
    out.append("</urlset>")
    with open(os.path.join(BASIS, "sitemap.xml"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(out) + "\n")
    print(f"sitemap.xml: {len(seiten)} Seiten")


if __name__ == "__main__":
    main()
