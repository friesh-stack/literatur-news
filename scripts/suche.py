#!/usr/bin/env python3
"""Ergänzt fertige HTML-Seiten für Google und KI-Suchen: Symbol, Canonical, Vorschau, strukturierte Daten, hreflang, robots.txt, Sitemap.
Mehrfach ausführbar: Alles steht zwischen <!--suche--> und <!--/suche--> im Kopf. Nur Standardbibliothek."""
import glob, html, json, os, re, urllib.request
E = lambda x: html.escape(str(x), quote=True)
OHNE = re.compile(r"(^|/)(google\w+|404|seite|app|werk|admin-\w+)\.html$")


def _m(muster, t):
    m = re.search(muster, t, re.S | re.I)
    return html.unescape(m[1]).strip() if m else ""


def pfad_von(B, f):
    p = os.path.relpath(f, B).replace(os.sep, "/")
    return p[:-10] if p.endswith("index.html") else p


def ergaenzen(B, dom, name, thema="", bild="", geschwister=None, titel=None, sitemap=False, schluessel=None, nur=None):
    """geschwister: {pfad: [(hreflang, url)]}, titel: {pfad: (titel, beschreibung)}; bild: Pfad des Ersatzbilds"""
    S, n, liste = f"https://{dom}/", 0, []
    for f in sorted(glob.glob(os.path.join(B, "**", "*.html"), recursive=True)):
        p = pfad_von(B, f)
        if OHNE.search(f.replace(os.sep, "/")) or (nur is not None and p not in nur):
            continue
        t = alt = open(f, encoding="utf-8").read()
        if "</head>" not in t:
            continue
        t = re.sub(r"<!--suche-->.*?<!--/suche-->\n?", "", t, flags=re.S)
        i = t.index("</head>")
        h, rest = t[:i], t[i:]
        umleitung = 'http-equiv="refresh"' in h
        kein = "noindex" in h or umleitung
        if titel and p in titel:
            ti, de = titel[p]
            h = re.sub(r"<title>.*?</title>", lambda m: f"<title>{E(ti)}</title>", h, count=1, flags=re.S)
            if de:
                h = re.sub(r'<meta name="description"[^>]*>\n?', "", h)
                h = h.replace("</title>", f'</title>\n<meta name="description" content="{E(de)}">', 1)
        ti, de = _m(r"<title[^>]*>(.*?)</title>", h), _m(r'<meta[^>]*name="description"[^>]*content="([^"]*)"', h)
        if p and re.search(rf'<link rel="canonical" href="{re.escape(S)}">', h):  # Unterseite zeigte auf die Startseite
            h = h.replace(f'<link rel="canonical" href="{S}">', f'<link rel="canonical" href="{S}{p}">')
        neu, url = [], S + p
        if not re.search(r'rel="(?:shortcut )?icon"', h):
            neu.append('<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"><link rel="apple-touch-icon" href="/icon-180.png">')
        if not kein:
            liste.append(p)
            sp = _m(r'<html[^>]*lang="([^"]*)"', h) or "de"
            if 'rel="canonical"' not in h:
                neu.append(f'<link rel="canonical" href="{url}">')
            if geschwister and p in geschwister and "hreflang=" not in h:
                neu.append("".join(f'<link rel="alternate" hreflang="{a}" href="{b}">' for a, b in geschwister[p]))
            if 'name="robots"' not in h:
                neu.append('<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">')
            b = _m(r'property="og:image"[^>]*content="([^"]*)"', h) or (S + bild if bild else "")
            for k, v in (("og:type", "website"), ("og:site_name", name), ("og:title", ti), ("og:description", de), ("og:url", url), ("og:image", b)):
                if v and f'property="{k}"' not in h:
                    neu.append(f'<meta property="{k}" content="{E(v)}">')
            if b and 'name="twitter:card"' not in h:
                neu.append('<meta name="twitter:card" content="summary_large_image">')
            if "application/ld+json" not in t:
                org = {"@type": "Organization", "@id": S + "#anbieter", "name": name, "url": S, "logo": S + "icon-192.png"}
                seite = {"@type": "WebPage", "@id": url + "#seite", "url": url, "name": ti, "inLanguage": sp, "isPartOf": {"@id": S + "#website"}, "publisher": {"@id": S + "#anbieter"}}
                if de:
                    seite["description"] = de
                if b:
                    seite["primaryImageOfPage"] = b
                if thema:
                    seite["about"] = thema
                g = [org, {"@type": "WebSite", "@id": S + "#website", "url": S, "name": name, "inLanguage": sp, "publisher": {"@id": S + "#anbieter"}}, seite]
                if p:
                    g.append({"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": 1, "name": name, "item": S}, {"@type": "ListItem", "position": 2, "name": ti, "item": url}]})
                neu.append('<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@graph": g}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + "</script>")
        t = h + ("<!--suche-->" + "".join(neu) + "<!--/suche-->\n" if neu else "") + rest
        if t != alt:
            open(f, "w", encoding="utf-8").write(t)
            n += 1
    if sitemap:
        weg = re.compile(r"(impressum|datenschutz)\.html$")
        out = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
        for p in sorted(x for x in liste if not weg.search(x)):
            al = "".join(f'<xhtml:link rel="alternate" hreflang="{a}" href="{b}"/>' for a, b in (geschwister or {}).get(p, []))
            out += f"<url><loc>{S}{p}</loc>{al}</url>\n"
        open(os.path.join(B, "sitemap.xml"), "w", encoding="utf-8").write(out + "</urlset>\n")
        open(os.path.join(B, "robots.txt"), "w").write(f"User-agent: *\nAllow: /\n\nSitemap: {S}sitemap.xml\n")
    if schluessel:
        open(os.path.join(B, schluessel + ".txt"), "w").write(schluessel)
    print("suche:", dom, n, "Seiten")
    return liste


def melden(dom, schluessel, urls):
    """IndexNow: Bing und Partner über Änderungen informieren."""
    d = json.dumps({"host": dom, "key": schluessel, "keyLocation": f"https://{dom}/{schluessel}.txt", "urlList": urls}).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request("https://api.indexnow.org/indexnow", data=d, headers={"Content-Type": "application/json; charset=utf-8"}), timeout=30) as r:
            print("IndexNow", dom, r.status)
    except Exception as ex:
        print("IndexNow", dom, ex)
