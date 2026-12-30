import json,time,urllib.request
URL="https://blue-lagune-proxy.friesh.workers.dev"
AUF="""Buch: „Das Haus am Bodden“ – Roman.
Idee: Lene, 38, erbt das alte Reetdachhaus ihres Großvaters auf der Halbinsel Mönchgut und findet dort einen ungeöffneten Brief.
Kapitel 1 „Der Brief“: Lene kommt an einem nebligen Novembermorgen am Haus an, schließt zum ersten Mal auf, geht durch die Räume und entdeckt den Brief hinter der Standuhr. Auf dem Umschlag steht ihr eigener Name, in der Handschrift des Großvaters. Das Kapitel endet, bevor sie ihn öffnet.
%s
Schreibe dieses Kapitel mit etwa 350 Wörtern auf Deutsch. Vermeide Klischees und erkläre keine Gefühle, die man zeigen kann. Nur der Kapiteltext, ohne Überschrift."""
ST=[("einfach","claude-haiku-5-5","Schreibe in einfacher Sprache: kurze Sätze, bekannte Wörter, klar und angenehm zu lesen."),
("mittel","claude-sonnet-5-6","Schreibe in lebendiger, abwechslungsreicher Sprache mit bildhaften Beschreibungen, wie ein guter Roman."),
("hoch","claude-opus-5-6","Schreibe in literarischer Hochsprache: reicher, genauer Wortschatz, kunstvoll gebaute Sätze mit wechselndem Rhythmus, Andeutung statt Erklärung.")]
out=[]
for n,m,s in ST:
    b={"model":m,"max_tokens":3000,"messages":[{"role":"user","content":AUF%s}]}
    t=time.time();r=urllib.request.Request(URL,data=json.dumps(b).encode(),headers={"Content-Type":"application/json","Origin":"https://eu-b2r.com","User-Agent":"Mozilla/5.0"})
    try: j=json.load(urllib.request.urlopen(r,timeout=180))
    except urllib.error.HTTPError as e: j={"fehler":e.code,"text":e.read().decode()[:300]}
    x={"stufe":n,"angefragt":m,"modell":j.get("model"),"sek":round(time.time()-t,1),"usage":j.get("usage"),"stop":j.get("stop_reason"),"text":"".join(c.get("text","") for c in j.get("content",[])),"fehler":j.get("fehler") or j.get("error"),"info":j.get("text")}
    out.append(x);print(n,m,x["modell"],x["sek"],x["usage"],x["fehler"],x["info"])
json.dump(out,open("sprachproben.json","w"),ensure_ascii=False,indent=1)
