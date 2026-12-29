#!/usr/bin/env python3
"""Ergänzt buecher.json um Google-Books-Daten (Cover, Verlag, Seiten, ISBN, Leseprobe ja/nein).
Keine Klappentexte speichern – die Kurzbeschreibungen ("kurz") sind eigene Texte."""
import json, os, re, sys, time, urllib.parse, urllib.request
from datetime import date

BASIS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATEI = os.path.join(BASIS, "buecher.json")
UA = {"User-Agent": "LiterarischesTrio-Literaturnews/1.0"}


def norm(s):
    return re.sub(r"[^a-z0-9äöüß]+", " ", (s or "").lower()).strip()


def suche(titel, autor):
    nach = autor.split(",")[0].split(" u.")[0].strip().split(" ")[-1]
    haupt = re.split(r"[.:]", titel)[0].strip()
    q = f'intitle:"{haupt}" inauthor:"{nach}"'
    url = "https://www.googleapis.com/books/v1/volumes?maxResults=10&printType=books&q=" + urllib.parse.quote(q)
    if os.environ.get("GOOGLE_BOOKS_KEY"):
        url += "&key=" + urllib.parse.quote(os.environ["GOOGLE_BOOKS_KEY"])
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=25) as r:
        items = json.load(r).get("items") or []
    def punkte(v):
        vi, ai = v.get("volumeInfo", {}), v.get("accessInfo", {})
        p = 0
        if norm(haupt) in norm(vi.get("title")): p += 4
        if vi.get("language") == "de": p += 3
        if ai.get("embeddable") and ai.get("viewability") not in (None, "NO_PAGES"): p += 2
        if (vi.get("imageLinks") or {}).get("thumbnail"): p += 1
        if (vi.get("publishedDate") or "")[:4] >= "2024": p += 1
        return p
    items.sort(key=punkte, reverse=True)
    return items[0] if items and punkte(items[0]) >= 4 else None


def openlibrary(titel, autor):
    nach = autor.split(",")[0].split(" u.")[0].strip().split(" ")[-1]
    haupt = re.split(r"[.:]", titel)[0].strip()
    url = ("https://openlibrary.org/search.json?limit=10&fields=key,title,author_name,publisher,"
           "number_of_pages_median,isbn,cover_i,first_publish_year,language&title="
           + urllib.parse.quote(haupt) + "&author=" + urllib.parse.quote(nach))
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=25) as r:
        docs = json.load(r).get("docs") or []
    docs = [x for x in docs if norm(haupt) in norm(x.get("title"))
            and any(norm(nach) in norm(n) for n in (x.get("author_name") or []))
            and ("ger" in (x.get("language") or []) or any(i.startswith("9783") for i in (x.get("isbn") or [])))]
    if not docs:
        return None
    docs.sort(key=lambda x: (("ger" in (x.get("language") or [])) * 2 + bool(x.get("cover_i"))
                             + ((x.get("first_publish_year") or 0) >= 2024)), reverse=True)
    x = docs[0]
    isbn = next((i for i in (x.get("isbn") or []) if i.startswith("9783")), "") or next((i for i in (x.get("isbn") or []) if len(i) == 13), "")
    cover = (f"https://covers.openlibrary.org/b/id/{x['cover_i']}-M.jpg" if x.get("cover_i")
             else (f"https://covers.openlibrary.org/b/isbn/{isbn}-M.jpg?default=false" if isbn else ""))
    return {"id": "", "cover": cover, "verlag": (x.get("publisher") or [""])[0],
            "jahr": str(x.get("first_publish_year") or ""), "seiten": x.get("number_of_pages_median") or "",
            "isbn": isbn, "leseprobe": False, "link": "https://openlibrary.org" + x["key"],
            "quelle": "Open Library", "geprueft": str(date.today())}


def main():
    google_ok = True
    d = json.load(open(DATEI, encoding="utf-8"))
    geaendert = 0
    for b in d.get("buecher", []):
        gb = b.get("gb") or {}
        if gb.get("geprueft", "") >= str(date.today().replace(day=1)) and (gb.get("id") or gb.get("cover")):
            continue
        v = None
        if google_ok:
            try:
                v = suche(b["titel"], b["autor"])
            except Exception as ex:
                print(f"  ! Google {b['titel']}: {ex}", file=sys.stderr)
                if "429" in str(ex) or "403" in str(ex):
                    google_ok = False
            time.sleep(0.4)
        if not v:
            try:
                ol = openlibrary(b["titel"], b["autor"])
            except Exception as ex:
                ol = None
                print(f"  ! Open Library {b['titel']}: {ex}", file=sys.stderr)
            time.sleep(0.4)
            if ol:
                b["gb"] = ol
                geaendert += 1
                print(f"  ✓ {b['titel']} (Open Library): {ol['verlag']} {ol['seiten']} Cover {bool(ol['cover'])}")
                continue
            print(f"  – {b['titel']}: nichts gefunden")
            continue
        vi, ai = v.get("volumeInfo", {}), v.get("accessInfo", {})
        img = (vi.get("imageLinks") or {}).get("thumbnail") or (vi.get("imageLinks") or {}).get("smallThumbnail") or ""
        isbn = next((x["identifier"] for x in vi.get("industryIdentifiers", []) if x.get("type") == "ISBN_13"), "")
        b["gb"] = {
            "id": v["id"],
            "cover": img.replace("http://", "https://").replace("&edge=curl", ""),
            "verlag": vi.get("publisher", ""),
            "jahr": (vi.get("publishedDate") or "")[:4],
            "seiten": vi.get("pageCount") or "",
            "isbn": isbn,
            "leseprobe": bool(ai.get("embeddable") and ai.get("viewability") not in (None, "NO_PAGES")),
            "link": (vi.get("previewLink") or vi.get("infoLink") or "").replace("http://", "https://"),
            "quelle": "Google Books",
            "geprueft": str(date.today()),
        }
        geaendert += 1
        print(f"  ✓ {b['titel']}: {b['gb']['verlag']} {b['gb']['seiten']} S., Leseprobe {b['gb']['leseprobe']}")
    if geaendert:
        with open(DATEI, "w", encoding="utf-8") as fh:
            json.dump(d, fh, ensure_ascii=False, indent=1)
    print(f"buecher.json: {geaendert} Titel ergänzt")


if __name__ == "__main__":
    main()
