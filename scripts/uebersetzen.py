#!/usr/bin/env python3
"""Übersetzt die Texte der Seite in alle 8 Sprachen und speichert sie in uebersetzung.json.

Quelle → Zielsprachen: Nachrichten-Überschriften (Sprache nach Land), Gattungsangaben der Bestseller,
vorgestellte Werke (werke.json) und Beispiel-Autoren (autoren.json). Schon übersetzte Texte bleiben,
nicht mehr gebrauchte werden entfernt. Die Seiten zeigen die Übersetzung passend zur gewählten Sprache.
Die KI läuft über den eigenen Proxy (blue-lagune-proxy); fällt er aus, bleibt alles beim Alten.
"""
import json, os, re, sys, time, urllib.request

BASIS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIEL = os.path.join(BASIS, "uebersetzung.json")
PROXY = "https://blue-lagune-proxy.friesh.workers.dev"
MODELLE = ["claude-sonnet-5-5", "claude-sonnet-4-6"]
SPR = ["de", "en", "it", "fr", "es", "da", "sv", "no"]
NAMEN = {"de": "German", "en": "English", "it": "Italian", "fr": "French", "es": "Spanish", "da": "Danish", "sv": "Swedish", "no": "Norwegian (Bokmål)"}
LAND_SPR = {"DE": "de", "AT": "de", "CH": "de", "IT": "it", "FR": "fr", "ES": "es", "DK": "da", "SE": "sv", "NO": "no", "GB": "en", "US": "en", "IE": "en"}
BUCHDATEIEN = [("buecher_gb.json", "en"), ("buecher_us.json", "en"), ("buecher_at.json", "de"), ("buecher_dk.json", "da"), ("buecher_se.json", "sv"), ("buecher_ch.json", "de"),
               ("buecher_it.json", "it"), ("buecher_fr.json", "fr"), ("buecher_es.json", "es"), ("buecher_no.json", "no")]
FELDER = ["kurz", "bio", "titel", "untertitel", "art", "text", "beschreibung", "satz", "leseprobe"]


def laden(name, leer):
    try:
        return json.load(open(os.path.join(BASIS, name), encoding="utf-8"))
    except Exception:
        return leer


def sammeln():
    """Liefert {text: quellsprache}."""
    q = {}
    def add(s, sp):
        if isinstance(s, str) and s.strip() and not re.fullmatch(r"[\d\s.,:/–-]*", s):
            q.setdefault(s, sp)
    for m in laden("news.json", {}).get("meldungen", []):
        sp = LAND_SPR.get(m.get("land") or "", "auto")
        add(m.get("titel"), sp)
        add(m.get("anriss"), sp)
    for b in laden("buecher.json", {}).get("buecher", []):
        add(b.get("info"), "de")
    for datei, sp in BUCHDATEIEN:
        for b in laden(datei, {}).get("buecher", []):
            add(b.get("info"), sp)
    for o in laden("cafes.json", {}).get("orte", []):
        sp = LAND_SPR.get(o.get("land") or "", "auto")
        for x in o.get("termine", []) or []:
            add(x.get("titel"), sp)
    for w in laden("werke.json", {}).get("werke", []):
        for f in ("art", "titel", "satz", "text", "autor", "volltext"):
            add(w.get(f), "de")
    for a in laden("autoren.json", {}).get("autoren", []):
        sp = a.get("sprache") or "de"
        for f in ("kurz", "bio"):
            add(a.get(f), sp)
        for w in a.get("werke", []) or []:
            for f in FELDER:
                add(w.get(f), sp)
        for l in a.get("lesungen", []) or []:
            add(l.get("titel"), sp)
        for b in a.get("beitraege", []) or []:
            add(b.get("titel"), sp); add(b.get("text"), sp)
    return q


def ki(prompt):
    for modell in MODELLE:
        body = json.dumps({"model": modell, "max_tokens": 8000, "messages": [{"role": "user", "content": prompt}]}).encode()
        req = urllib.request.Request(PROXY, data=body, headers={"Content-Type": "application/json", "Origin": "https://eu-b2r.com", "User-Agent": "lesezeichen-bot/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                j = json.load(r)
            t = "".join(c.get("text", "") for c in j.get("content", []) if c.get("type") == "text")
            if t:
                return t
        except Exception as ex:
            print("KI-Fehler", modell, ex)
    return ""


def uebersetze(paket):
    """paket: liste von (text, quellsprache). Rückgabe: liste von dicts {sprache: text}."""
    eingabe = [{"i": i, "quelle": sp, "text": s} for i, (s, sp) in enumerate(paket)]
    prompt = ("Translate each item into ALL of these languages: " + ", ".join(f"{k} ({v})" for k, v in NAMEN.items()) + ".\n"
              "The field 'quelle' is the source language ('auto' = detect it). For the source language itself, repeat the original text unchanged.\n"
              "Rules: natural, idiomatic wording for readers of a literature website; keep names of people, places, publishers and real book titles unchanged "
              "(book titles invented for the example author may be translated); keep line breaks; do not add anything.\n"
              "Answer ONLY with a JSON array: [{\"i\":0,\"de\":\"…\",\"en\":\"…\",\"it\":\"…\",\"fr\":\"…\",\"es\":\"…\",\"da\":\"…\",\"sv\":\"…\",\"no\":\"…\"}, …]\n\n"
              + json.dumps(eingabe, ensure_ascii=False))
    t = ki(prompt)
    m = re.search(r"\[.*\]", t, re.S)
    if not m:
        return [None] * len(paket)
    try:
        arr = json.loads(m.group(0))
    except Exception:
        return [None] * len(paket)
    out = [None] * len(paket)
    for x in arr:
        i = x.get("i")
        if isinstance(i, int) and 0 <= i < len(paket) and all(isinstance(x.get(s), str) and x.get(s).strip() for s in SPR):
            out[i] = {s: x[s].strip() for s in SPR}
    return out


def kurz_ergaenzen():
    """Fehlende Sprachen der Bestseller-Kurzbeschreibungen ("kurz") aus einer vorhandenen Sprache übersetzen (direkt in die Datei)."""
    for datei, sp in [("buecher.json", "de")] + BUCHDATEIEN:
        d = laden(datei, None)
        if not d:
            continue
        offen = []
        for b in d.get("buecher", []):
            k = b.get("kurz") or {}
            if k and any(not k.get(x) for x in SPR):
                q = sp if k.get(sp) else ("de" if k.get("de") else next(x for x in k if k[x]))
                offen.append((b, q))
        if not offen:
            continue
        for i in range(0, len(offen), 4):
            teil = offen[i:i + 4]
            erg = uebersetze([(b["kurz"][q], q) for b, q in teil])
            for (b, q), r in zip(teil, erg):
                if r:
                    b["kurz"] = {**r, **{x: v for x, v in b["kurz"].items() if v}}
            time.sleep(1)
        json.dump(d, open(os.path.join(BASIS, datei), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"{datei}: {len(offen)} Kurzbeschreibungen ergänzt")


def main():
    try:
        kurz_ergaenzen()
    except Exception as ex:
        print("Kurzbeschreibungen:", ex)
    alt = laden("uebersetzung.json", {"t": {}})
    t_alt = alt.get("t", {})
    quellen = sammeln()
    neu = {s: t_alt[s] for s in quellen if s in t_alt}
    offen = [(s, sp) for s, sp in quellen.items() if s not in neu]
    print(f"Texte: {len(quellen)}, schon übersetzt: {len(neu)}, offen: {len(offen)}")
    # Pakete: viele kurze zusammen, lange einzeln
    pakete, akt, laenge = [], [], 0
    for s, sp in offen:
        if akt and (laenge + len(s) > 900 or len(akt) >= 8):
            pakete.append(akt); akt, laenge = [], 0
        akt.append((s, sp)); laenge += len(s)
    if akt:
        pakete.append(akt)
    erledigt = 0
    for p in pakete[:60]:
        ergebnis = uebersetze(p)
        if not any(ergebnis) and len(p) > 1:   # bei Fehlern einzeln versuchen
            ergebnis = [uebersetze([x])[0] for x in p]
        for (s, sp), r in zip(p, ergebnis):
            if r:
                neu[s] = r; erledigt += 1
            else:
                print("nicht übersetzt:", s[:60])
        time.sleep(1)
    if neu == t_alt:
        print("keine Änderung"); return 0
    json.dump({"stand": time.strftime("%Y-%m-%d"), "hinweis": "Automatische Übersetzungen (scripts/uebersetzen.py). Schlüssel = Originaltext.", "t": neu},
              open(ZIEL, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"neu übersetzt: {erledigt}, gesamt: {len(neu)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
