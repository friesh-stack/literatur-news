"""Probe der Rezept-Werkstatt mit den echten Anweisungen aus rezepte.html (erfundene Eingaben, keine Kundendaten)."""
import json,os,re,time,urllib.request
URL="https://blue-lagune-proxy.friesh.workers.dev"
H=open(os.path.join(os.path.dirname(__file__),"..","rezepte.html"),encoding="utf-8").read()
R=re.search(r"const REGELN=`(.*?)`;",H,re.S)[1]
EN="\n\nSPRACHE DER ANTWORT: Schreibe alle Texte und alle JSON-Werte auf Englisch. Unverändert bleiben nur JSON-Schlüssel."
P=[("de","Schreibe ein gut gelingendes Rezept aus diesen vorhandenen Zutaten: Hähnchenbrust, Reis, 2 Paprika, halber Becher Sahne\nEs müssen nicht alle verwendet werden. Übliche Vorräte sind da.\nPersonen: 4\nErnährung: laktosefrei\nAuf keinen Fall verwenden: Nüsse\n"+R),
("en",("Schreibe ein gut gelingendes Rezept für: Rote Grütze\nPersonen: 6\n"+R).replace("auf Deutsch","auf Englisch")+EN)]
for n,t in P:
    b={"model":"claude-sonnet-5-6","max_tokens":3500,"messages":[{"role":"user","content":t}]};s=time.time()
    r=urllib.request.Request(URL,data=json.dumps(b).encode(),headers={"Content-Type":"application/json","Origin":"https://eu-b2r.com","User-Agent":"Mozilla/5.0"})
    j=json.load(urllib.request.urlopen(r,timeout=200));x="".join(c.get("text","") for c in j.get("content",[]))
    print(n,round(time.time()-s,1),"s",j.get("usage",{}).get("output_tokens"),j.get("stop_reason"));print(json.dumps(json.loads(x[x.index("{"):x.rindex("}")+1]),ensure_ascii=False,indent=1))
