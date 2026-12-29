#!/usr/bin/env python3
"""Erzeugt feed.xml (RSS 2.0): Wochenbrief der aktuellen Woche + Literatur-Meldungen der letzten 7 Tage.
Newsletter-Dienste mit RSS-Kampagnen (z. B. MailerLite, Mailchimp) können daraus den Wochenbrief automatisch versenden."""
import json, os
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape

BASIS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEITE = "https://eu-b2r.com/"


def lade(name, fb):
    try:
        with open(os.path.join(BASIS, name), encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return fb


def main():
    jetzt = datetime.now(timezone.utc)
    news = lade("news.json", {}).get("meldungen", [])
    buecher = lade("buecher.json", {}).get("buecher", [])
    kw = jetzt.isocalendar()
    items = []
    top = [b for b in buecher if b.get("platz", 99) <= 3]
    top.sort(key=lambda b: (b.get("liste", ""), b.get("platz", 99)))
    besch = "".join(f"<p><b>{b['platz']}. {escape(b['titel'])}</b> – {escape(b['autor'])}<br>{escape((b.get('kurz') or {}).get('de', ''))}</p>" for b in top)
    montag = (jetzt - timedelta(days=jetzt.weekday())).replace(hour=6, minute=0, second=0, microsecond=0)
    items.append(("Trio-Wochenbrief KW %d/%d" % (kw[1], kw[0]), SEITE + "wochenbrief.html", besch, montag, "wochenbrief-%d-%02d" % (kw[0], kw[1])))
    grenze = jetzt - timedelta(days=7)
    for n in news:
        try:
            d = datetime.fromisoformat(n["datum"].replace("Z", "+00:00"))
        except Exception:
            continue
        if d < grenze or not n.get("link", "").startswith("http"):
            continue
        items.append((n["titel"], n["link"], escape(n.get("quelle", "")), d, n["link"]))
    items = items[:1] + sorted(items[1:], key=lambda x: x[3], reverse=True)[:40]
    xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<rss version="2.0"><channel>',
           "<title>Literarisches Trio – Literatur-News</title>", f"<link>{SEITE}</link>",
           "<description>Literatur-News aus Europa und der Wochenbrief vom Literarischen Trio</description>",
           "<language>de</language>", f"<lastBuildDate>{format_datetime(jetzt)}</lastBuildDate>"]
    for titel, link, besch, d, guid in items:
        xml.append(f"<item><title>{escape(titel)}</title><link>{escape(link)}</link>"
                   f"<guid isPermaLink=\"false\">{escape(guid)}</guid><pubDate>{format_datetime(d)}</pubDate>"
                   f"<description><![CDATA[{besch}]]></description></item>")
    xml.append("</channel></rss>")
    with open(os.path.join(BASIS, "feed.xml"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(xml))
    print(f"feed.xml: {len(items)} Einträge")


if __name__ == "__main__":
    main()
