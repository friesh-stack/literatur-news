#!/usr/bin/env python3
"""Ergänzt fehlende Koordinaten in cafes.json über OpenStreetMap Nominatim (1 Anfrage pro Sekunde)."""
import json, os, time, urllib.parse, urllib.request

PFAD = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "cafes.json")
UA = "lesezeichen-bot/1.0 (+https://eu-b2r.com/rechtliches.html)"


def suche(q):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": q, "format": "jsonv2", "limit": 1})
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de,en"})
    with urllib.request.urlopen(req, timeout=30) as r:
        j = json.load(r)
    return j[0] if j else None


def main():
    d = json.load(open(PFAD, encoding="utf-8"))
    neu = 0
    for o in d.get("orte", []):
        if o.get("lat") is not None and o.get("lon") is not None:
            continue
        for q in [o.get("geo"), o.get("adresse"), f"{o.get('name')}, {o.get('stadt')}"]:
            if not q:
                continue
            try:
                t = suche(q)
            except Exception as ex:
                print("Fehler", o["id"], ex); t = None
            time.sleep(1.2)
            if t:
                o["lat"], o["lon"] = round(float(t["lat"]), 5), round(float(t["lon"]), 5)
                o["osm"] = t.get("display_name", "")[:160]
                neu += 1
                print("gefunden", o["id"], o["lat"], o["lon"], "|", o["osm"][:80])
                break
        else:
            print("nicht gefunden", o["id"])
    if neu:
        json.dump(d, open(PFAD, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("neu verortet:", neu)


if __name__ == "__main__":
    main()
