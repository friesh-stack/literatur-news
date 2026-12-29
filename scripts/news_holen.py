#!/usr/bin/env python3
"""Literarisches Trio: sammelt taeglich Literatur-Meldungen aus RSS-Feeds und schreibt news.json.

Gespeichert werden nur Ueberschrift, Quelle, Datum und Link (kein Artikeltext).
Zusaetzlich: freigegebene GitHub-Eintraege (Label 'werk-freigegeben') -> werke.json.
Nur Python-Standardbibliothek, keine Installation noetig.
"""
import json, os, re, sys, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

BASIS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {"User-Agent": "LiterarischesTrio-Literaturnews/1.0 (GitHub Pages)"}


def feed_url(f):
    if "url" in f:
        return f["url"]
    sprache, land = f.get("sprache", "de"), f.get("land", "DE")
    q = urllib.parse.quote(f["suche"] + " when:2d")
    return f"https://news.google.com/rss/search?q={q}&hl={sprache}&gl={land}&ceid={land}:{sprache}"


def holen(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read()


def datum(txt):
    if not txt:
        return None
    try:
        d = parsedate_to_datetime(txt)
    except (TypeError, ValueError):
        try:
            d = datetime.fromisoformat(txt.replace("Z", "+00:00"))
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def text(el, *namen):
    for n in namen:
        x = el.find(n)
        if x is not None and (x.text or x.get("href")):
            return (x.text or x.get("href")).strip()
    return ""


def parse(xml, standard_quelle):
    """RSS 2.0 und Atom. Liefert Liste von dicts."""
    wurzel = ET.fromstring(xml)
    atom = "{http://www.w3.org/2005/Atom}"
    kanal = text(wurzel.find("channel") if wurzel.find("channel") is not None else wurzel, "title", atom + "title")
    eintraege = wurzel.findall(".//item") or wurzel.findall(f".//{atom}entry")
    out = []
    for e in eintraege:
        titel = text(e, "title", atom + "title")
        link = text(e, "link", atom + "link")
        quelle = text(e, "source") or kanal or standard_quelle
        # Google News haengt " - Quelle" an den Titel
        if quelle and titel.endswith(" - " + quelle):
            titel = titel[: -len(quelle) - 3]
        titel = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", titel)).strip()
        if not titel or not link.startswith("http"):
            continue
        out.append({"titel": titel[:220], "quelle": quelle[:80], "link": link,
                    "datum": datum(text(e, "pubDate", atom + "updated", atom + "published"))})
    return out


def sammeln(feeds, cfg, **felder):
    grenze = datetime.now(timezone.utc) - timedelta(days=cfg.get("max_alter_tage", 3))
    ergebnis = []
    for f in feeds:
        url = feed_url(f)
        try:
            items = parse(holen(url), urllib.parse.urlparse(url).netloc)
        except Exception as ex:  # ein kaputter Feed stoppt nicht den Rest
            print(f"  ! {url[:90]} -> {ex}", file=sys.stderr)
            continue
        items = [i for i in items if i["datum"] is None or i["datum"] >= grenze]
        items.sort(key=lambda i: i["datum"] or grenze, reverse=True)
        for i in items[: cfg.get("max_pro_feed", 8)]:
            i["datum"] = (i["datum"] or datetime.now(timezone.utc)).isoformat()
            ergebnis.append({**i, **felder})
        print(f"  {len(items):3d}  {url[:90]}")
    return ergebnis


def werke_holen():
    repo, token = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_TOKEN")
    if not repo or not token:
        return None
    url = f"https://api.github.com/repos/{repo}/issues?labels=werk-freigegeben&state=all&per_page=50"
    req = urllib.request.Request(url, headers={**UA, "Authorization": f"Bearer {token}",
                                               "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=25) as r:
        issues = json.load(r)
    werke = []
    for i in issues:
        f = dict(re.findall(r"^([A-Za-zäöü/ ]+):[ \t]*(.*)$", i.get("body") or "", re.M))
        link = f.get("Link", "").strip()
        werke.append({
            "art": (f.get("Art") or "Werk").strip()[:40],
            "titel": (f.get("Titel") or i["title"]).strip()[:140],
            "autor": (f.get("Name") or i["user"]["login"]).strip()[:80],
            "ort": f.get("Ort", "").strip()[:80],
            "gattung": f.get("Gattung/Datum", "").strip()[:80],
            "text": f.get("Beschreibung", "").strip()[:600],
            "satz": f.get("Lieblingssatz", "").strip()[:200],
            "link": link if link.startswith("http") else "",
            "ki": f.get("KI-Hilfe", "").strip()[:40],
            "datum": i["created_at"],
        })
    return {"aktualisiert": datetime.now(timezone.utc).isoformat(), "werke": werke}


def autoren_holen():
    """Freigegebene Autorenprofile (Label 'autor-freigegeben'): JSON-Block aus der Autoren-App im Issue."""
    repo, token = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_TOKEN")
    if not repo or not token:
        return None
    url = f"https://api.github.com/repos/{repo}/issues?labels=autor-freigegeben&state=all&per_page=100"
    req = urllib.request.Request(url, headers={**UA, "Authorization": f"Bearer {token}",
                                               "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=25) as r:
        issues = json.load(r)
    def s(v, n):
        return str(v or "").strip()[:n]
    def u(v):
        v = s(v, 400)
        return v if v.startswith("https://") else ""
    autoren, ids = [], set()
    for i in sorted(issues, key=lambda x: x["created_at"]):
        m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", i.get("body") or "", re.S)
        if not m:
            continue
        try:
            a = json.loads(m.group(1))
        except ValueError:
            continue
        name = s(a.get("name"), 80)
        if not name:
            continue
        aid = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or f"autor-{i['number']}"
        if aid in ids:
            aid = f"{aid}-{i['number']}"
        ids.add(aid)
        werke = []
        for w in (a.get("werke") or [])[:30]:
            eb = w.get("ebook") or {}
            werke.append({"titel": s(w.get("titel"), 160), "art": s(w.get("art"), 40), "jahr": s(w.get("jahr"), 10),
                          "isbn": s(w.get("isbn"), 20), "text": s(w.get("text"), 800), "satz": s(w.get("satz"), 240),
                          "leseprobe": s(w.get("leseprobe"), 3000), "untertitel": s(w.get("untertitel"), 140),
                          "status": s(w.get("status"), 60), "seiten": s(w.get("seiten"), 10), "cover": u(w.get("cover")),
                          "beschreibung": s(w.get("beschreibung"), 3000),
                          "shops": [{"name": s(x.get("name"), 40), "url": u(x.get("url"))} for x in (w.get("shops") or [])[:6] if u(x.get("url"))],
                          "ebook": {"preis": s(eb.get("preis"), 20), "url": u(eb.get("url")), "formate": s(eb.get("formate"), 40)}})
        autoren.append({"id": aid, "name": name, "ort": s(a.get("ort"), 80), "sprache": s(a.get("sprache"), 5),
                        "kurz": s(a.get("kurz"), 200), "bio": s(a.get("bio"), 1500), "web": u(a.get("web")), "werke": werke})
    return {"aktualisiert": datetime.now(timezone.utc).isoformat(), "autoren": autoren}


def main():
    cfg = json.load(open(os.path.join(BASIS, "quellen.json"), encoding="utf-8"))
    alle = []
    for land, feeds in cfg["laender"].items():
        print(f"Land {land}")
        alle += sammeln(feeds, cfg, land=land, region=None, international=False)
    print("Weltweit")
    alle += sammeln(cfg["weltweit"], cfg, land=None, region=None, international=True)
    for key, r in cfg["regionen"].items():
        print(f"Region {key}")
        alle += sammeln(r["feeds"], cfg, land=r.get("land"), region=key, international=False)

    gesehen, eindeutig = set(), []
    for m in alle:
        k = re.sub(r"\W+", "", m["titel"].lower())[:80]
        if k in gesehen:
            continue
        gesehen.add(k)
        eindeutig.append(m)

    if not eindeutig:
        print("Keine Meldungen geholt - news.json bleibt unveraendert.")
    else:
        daten = {"aktualisiert": datetime.now(timezone.utc).isoformat(), "beispiel": False, "meldungen": eindeutig}
        with open(os.path.join(BASIS, "news.json"), "w", encoding="utf-8") as fh:
            json.dump(daten, fh, ensure_ascii=False, indent=1)
        print(f"news.json: {len(eindeutig)} Meldungen")

    try:
        w = werke_holen()
        if w is not None and w["werke"]:
            with open(os.path.join(BASIS, "werke.json"), "w", encoding="utf-8") as fh:
                json.dump(w, fh, ensure_ascii=False, indent=1)
            print(f"werke.json: {len(w['werke'])} Werke")
    except Exception as ex:
        print(f"Werke nicht aktualisiert: {ex}", file=sys.stderr)

    try:
        a = autoren_holen()
        if a is not None and a["autoren"]:
            with open(os.path.join(BASIS, "autoren.json"), "w", encoding="utf-8") as fh:
                json.dump(a, fh, ensure_ascii=False, indent=1)
            print(f"autoren.json: {len(a['autoren'])} Autorenprofile")
    except Exception as ex:
        print(f"Autoren nicht aktualisiert: {ex}", file=sys.stderr)


if __name__ == "__main__":
    main()
