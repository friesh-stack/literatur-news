"""Wörterbücher der Buch-Werkstätten: sammelt alle deutschen Texte (TR("…") und feste HTML-Texte) und übersetzt fehlende per KI.
Aufruf: ws_texte.py            → übersetzt und schreibt texte/ws-<sprache>.js
        ws_texte.py --liste    → schreibt nur texte/ws-de.json (alle Schlüssel)"""
import re,json,sys,os,hashlib,urllib.request,concurrent.futures as cf
from html.parser import HTMLParser
SEITEN=["buch-werkstatt.html","tagebuch.html","kinderbuch.html","reisebericht.html","wissenschaft.html","webbuch-editor.html","buch.html","widerruf.html","rezepte.html"]
SPR={"en":"Englisch (britisch)","it":"Italienisch","fr":"Französisch","es":"Spanisch","da":"Dänisch","sv":"Schwedisch","no":"Norwegisch (Bokmål)"}
URL="https://blue-lagune-proxy.friesh.workers.dev"
NICHT=re.compile(r"^(\.bfv|Abb$|et al\.|<small|Schreibe |Du darfst|Du vervoll|Ergänze kein|WERK:|BISHERIGE|Schon an anderer|Inhalt: ?$|So lauten|Ende des vorigen|, Notiz|– Notiz|, Koordinaten|Foto \{1\}:|Kapitel \{1\}[:: –].*\{3\}$|Seite \{1\}: \{2\}|Kapitel „|Schluss:|\(kein eigener|APA|Harvard|Literarisches Trio|URL$|Deutsch$)")
# Meldungen des Servers
EXTRA=["Bitte tragen Sie zuerst Ihre Daten ein.","Tageslimit erreicht – morgen geht es weiter.","Die KI macht gerade eine Pause. Ihre Eingaben sind gespeichert – bitte versuchen Sie es später noch einmal.","Die KI ist gerade nicht erreichbar. Bitte versuchen Sie es später noch einmal.","Die Texte in Hochsprache sind für heute aufgebraucht. Morgen geht es weiter, oder wählen Sie die mittlere Sprache.","Dieses Web-Buch ist nicht (mehr) online.","Web-Buch nicht gefunden.","Sie haben schon 12 Web-Bücher. Bitte löschen Sie zuerst eines.","Der Text ist zu lang.","Das Buch wurde inzwischen auf einem anderen Gerät geändert.","Bitte JPG, PNG oder WebP.","Das Bild ist zu groß (höchstens 2 MB).","Höchstens 80 Bilder je Web-Buch.","Bitte bestätigen Sie, dass Sie die Rechte an Text und Bildern haben.","Das Buch ist noch leer.","Der Text wurde zu lang und brach ab. Bitte weniger Wörter wählen.","Verbindung nicht möglich.","Anfrage zu groß.","dunkler","Der gekaufte Umfang ist aufgebraucht oder abgelaufen. Für ein weiteres Werk ist eine neue Bestellung nötig.","Ihre 5 kostenlosen KI-Schritte sind aufgebraucht. Mit „Buch fertigstellen“ geht es weiter.","Ihr Kauf gilt für eine einfachere Sprachstufe. Bitte wählen Sie diese aus.","Der Verkauf hat noch nicht begonnen.","Die Bezahlseite ist gerade nicht erreichbar. Bitte versuchen Sie es später noch einmal.","Bitte Name, E-Mail und Vertrag angeben.","Bitte versuchen Sie es später noch einmal.","Unbekanntes Angebot."]
# feste Kürzel für Literaturangaben
FEST={"S.":["p.","p.","p.","p.","s.","s.","s."],"o. J.":["n.d.","s.d.","s. d.","s. f.","u.å.","u.å.","u.å."],"o. A.":["Anon.","Anon.","Anon.","Anón.","Anon.","Anon.","Anon."],"und":["and","e","et","y","og","och","og"],"von":["from","da","sur","de","fra","från","fra"],
"[Beleg fehlt:{1}]":["[Source needed:{1}]","[Fonte mancante:{1}]","[Source manquante :{1}]","[Falta fuente:{1}]","[Kilde mangler:{1}]","[Källa saknas:{1}]","[Kilde mangler:{1}]"],"[Beleg fehlt …]":["[Source needed …]","[Fonte mancante …]","[Source manquante …]","[Falta fuente …]","[Kilde mangler …]","[Källa saknas …]","[Kilde mangler …]"]}
class P(HTMLParser):
    def __init__(s): super().__init__(convert_charrefs=True);s.t=[];s.aus=0;s.b=False;s.x=""
    def leer(s):
        k=re.sub(r"\s+"," ",s.x).strip();s.x=""
        if s.b and k: s.t.append(k)
    def handle_starttag(s,n,a):
        s.leer();s.b=s.b or n in("body","title")
        if n in("script","style"): s.aus+=1
        for k,v in a:
            if s.b and k in("placeholder","title","aria-label") and v: s.t.append(v.strip())
    def handle_endtag(s,n):
        s.leer()
        if n in("script","style"): s.aus-=1
        if n=="title": s.b=False
    def handle_data(s,d):
        if not s.aus: s.x+=d
def schluessel():
    K=[]
    for f in SEITEN+["werkstatt.js","buchform.js","buchkauf.js","ws-sprache.js"]:
        t=open(f,encoding="utf-8").read()
        if f.endswith(".html"):
            p=P();p.feed(t);K+=[k.split(" | ")[0] for k in p.t]
        K+=[json.loads('"'+m+'"') for m in re.findall(r'\bTR\("((?:[^"\\]|\\.)*)"',t)]
        if f=="ws-sprache.js": K+=json.loads("["+re.search(r"const W=\[(.*?)\]",t)[1]+"]")
    return [k for k in dict.fromkeys(K+EXTRA) if k not in FEST and re.search(r"[A-Za-zÄÖÜäöüß]{2}",re.sub(r"\{\d+\}","",k)) and not NICHT.match(k.strip())]
def ki(l,teil,mehr=""):
    auf=f"""Übersetze die Oberflächentexte einer Webseite, auf der Hobbyautoren mit KI-Hilfe Bücher schreiben (Roman, Kinderbuch, Reisebericht, Sachbuch, Tagebuch, Web-Buch, Videobuch), aus dem Deutschen ins {SPR[l]}.
Regeln:
- Natürlich und knapp wie von einem Muttersprachler getextet, freundlich; Knöpfe kurz. Anrede: {"formal (vous)" if l=="fr" else "informell (tu/tú/du)" if l!="en" else "you"}.
- Platzhalter wie {{1}} genau übernehmen (Reihenfolge darf sich ändern), ebenso Emojis, Pfeile, HTML-Tags und Attribute, Zeilenumbrüche, &#10; und führende oder schließende Satzzeichen von Satzteilen.
- KEINE geraden doppelten Anführungszeichen (") außer in HTML-Attributen; typografische Anführungszeichen der Zielsprache verwenden.
- „Literarisches Trio“ ist ein Markenname und bleibt so (auch wenn im Deutschen gebeugt: „Literarischen Trios“ → „Literarisches Trio“). „Trio-Profil“ sinngemäß mit „Trio“. Markierungen [Q1], [Q2, S. 45], [Abb D1], [Tab D1] und „[Beleg fehlt:“ bleiben unverändert.
- Einheitlich: Buch-Werkstatt, Web-Buch, Videobuch, Handschrift (= persönlicher Schreibstil), Station (= Etappe im Handlungsaufbau).
- Kurze Bruchstücke wie „ Wörter“, „Tab.“, „Abgerufen am“ gehören zu Zählern oder Literaturangaben.
{"- "+mehr+chr(10) if mehr else ""}Antworte nur mit einem JSON-Array aus genau {len(teil)} Strings in derselben Reihenfolge.

{json.dumps(teil,ensure_ascii=False,indent=0)}"""
    b={"model":"claude-opus-5-6" if l=="en" else "claude-sonnet-5-6","max_tokens":12000,"messages":[{"role":"user","content":auf}]}
    r=urllib.request.Request(URL,data=json.dumps(b).encode(),headers={"Content-Type":"application/json","Origin":"https://eu-b2r.com","User-Agent":"Mozilla/5.0"})
    j=json.load(urllib.request.urlopen(r,timeout=300));t="".join(c.get("text","") for c in j["content"])
    a=json.loads(t[t.index("["):t.rindex("]")+1])
    if len(a)!=len(teil): raise ValueError(f"Anzahl {len(a)} statt {len(teil)}")
    return a,j["usage"]
def ok(k,v):
    ph=lambda s:sorted(re.findall(r"\{\w+\}",s))
    return isinstance(v,str) and v.strip() and ph(k)==ph(v) and ("<" in k or '"' not in v) and sorted(re.findall(r"<[^>]+>",k))==sorted(re.findall(r"<[^>]+>",v))
def lauf(l,K):
    f=f"texte/ws-{l}.json";D=json.load(open(f)) if os.path.isfile(f) else {};D={k:v for k,v in D.items() if k in K or k in FEST};D.update({k:v[list(SPR).index(l)] for k,v in FEST.items()});aus=[0,0]
    for runde in range(3):
        fehlt=[k for k in K if k not in D]
        if not fehlt: break
        for i in range(0,len(fehlt),50 if runde==0 else 15):
            teil=fehlt[i:i+(50 if runde==0 else 15)]
            try: a,u=ki(l,teil)
            except Exception as e: print(l,i,"Fehler",repr(e)[:160]);continue
            aus[0]+=u["input_tokens"];aus[1]+=u["output_tokens"]
            for k,v in zip(teil,a):
                if ok(k,v): D[k]=v
    json.dump(D,open(f,"w"),ensure_ascii=False,indent=0,sort_keys=True)
    open(f"texte/ws-{l}.js","w").write("window.WSTX="+json.dumps(D,ensure_ascii=False,sort_keys=True)+";\n")
    print(l,len(D),"von",len(K),"offen:",[k[:50] for k in K if k not in D][:8],"Tokens",aus)
# Literaturkreise: eigenes Wörterbuch kreis-texte.json, nur fehlende Texte werden ergänzt, nichts wird gelöscht
KREIS_EXTRA=["Dieses Ziel wird schon begleitet.","Schreiben mit Coaching","Ziel","🎯 Coaching","Programm wirklich beenden?"]
def kreise():
    K=list(KREIS_EXTRA);p=P();p.feed(open("literaturkreis.html",encoding="utf-8").read());K+=[k.split(" | ")[0] for k in p.t]
    for f in("literaturkreis.html","kreis-coaching.js"): K+=[json.loads('"'+m+'"') for m in re.findall(r'\b[TN]\("((?:[^"\\]|\\.)*)"',open(f,encoding="utf-8").read())]
    K=[k for k in dict.fromkeys(K) if re.search(r"[A-Za-zÄÖÜäöüß]{2}",k) and not re.match(r"Literarisches Trio|Deutsch$|English$|Italiano$|Français$|Español$|Dansk$|Svenska$|Norsk$|Sprache / Language",k)]
    D=json.load(open("kreis-texte.json"))
    def eins(l):
        aus=[0,0]
        for runde in range(3):
            f=[k for k in K if k not in D[l]]
            for i in range(0,len(f),40 if runde==0 else 12):
                teil=f[i:i+(40 if runde==0 else 12)]
                try: a,u=ki(l,teil,"Bereich: kostenlose Literaturkreise (geschlossene Gruppen von bis zu 20 Lesern und Hobbyautoren) mit gegenseitigem Coaching. Einheitlich bleiben: "+"; ".join(f"{x} = {D[l][x]}" for x in("Literaturkreise","Kreis gründen","Leitung","Treffen","Mitglieder") if x in D[l])+". Methodennamen (GROW, WOOP, Critical Response Process, Literature Circles) und Personennamen bleiben.")
                except Exception as e: print(l,"Kreis",i,"Fehler",repr(e)[:160]);continue
                aus[0]+=u["input_tokens"];aus[1]+=u["output_tokens"]
                for k,v in zip(teil,a):
                    if ok(k,v): D[l][k]=v
        print("Kreis",l,"offen:",[k[:50] for k in K if k not in D[l]][:8],"Tokens",aus)
    with cf.ThreadPoolExecutor(7) as ex: list(ex.map(eins,SPR))
    json.dump(D,open("kreis-texte.json","w"),ensure_ascii=False,indent=0)
    return K
if __name__=="__main__":
    os.makedirs("texte",exist_ok=True);K=schluessel();print(len(K),"Texte",sum(map(len,K)),"Zeichen")
    if "--liste" in sys.argv: json.dump(K,open("/tmp/ws-de.json","w"),ensure_ascii=False,indent=0);sys.exit()
    with cf.ThreadPoolExecutor(7) as ex: list(ex.map(lambda l:lauf(l,K),SPR))
    kreise()
    h=hashlib.sha1("".join(open(f"texte/ws-{l}.js").read() for l in SPR).encode()).hexdigest()[:8]
    s=open("ws-sprache.js").read();open("ws-sprache.js","w").write(re.sub(r'const V="[^"]*"',f'const V="{h}"',s))
