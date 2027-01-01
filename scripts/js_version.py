"""Hängt an eigene JS-/CSS-Dateien eine Prüfsumme (?v=…), damit Browser nie eine alte Datei zur neuen Seite laden."""
import re,glob,hashlib,os
D=["ws-sprache.js","mitglied.js","werkstatt.js","buchform.js","buchkauf.js","kreis-coaching.js","stufen.js","kommentare.js","werkstatt.css"]
V={d:hashlib.sha1(open(d,"rb").read()).hexdigest()[:8] for d in D if os.path.isfile(d)}
for f in glob.glob("*.html"):
    s=open(f,encoding="utf-8").read();n=s
    for d,v in V.items(): n=re.sub(r'((?:src|href)=")(/?)'+re.escape(d)+r'(?:\?v=[0-9a-f]+)?"',lambda m:f'{m[1]}{m[2]}{d}?v={v}"',n)
    if n!=s: open(f,"w",encoding="utf-8").write(n);print(f)
