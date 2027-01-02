"""Liest die Texte einer Übersetzungsseite einmalig mit einer OpenAI-Live-Stimme ein (Realtime-API) und legt sie als MP3 ab.
Aufruf: OPENAI_KEY=… python3 scripts/stimme.py <ordner> <sprache> [stimme,stimme] [modell]
Jeder Absatz wird gegen den Text geprüft; weicht das Gesprochene ab, wird er neu eingelesen. Vorhandene, unveränderte Absätze bleiben."""
import asyncio,base64,difflib,hashlib,html,json,os,re,subprocess,sys,unicodedata
import websockets
ORDNER,SPR=sys.argv[1],sys.argv[2];STIMMEN=(sys.argv[3] if len(sys.argv)>3 else "cedar,marin").split(",");MODELL=sys.argv[4] if len(sys.argv)>4 else "gpt-realtime-2.1"
KEY=os.environ.get("OPENAI_KEY","").strip();URL=os.environ.get("RT_URL","wss://api.openai.com/v1/realtime?model="+MODELL)
AKZENT={"es":"castellano de España, pronunciación nativa","de":"Hochdeutsch","en":"British English","it":"italiano standard","fr":"français de France"}.get(SPR,SPR)
ANW=f"""You are a professional audiobook narrator, not an assistant. Read aloud, word for word, exactly the text between <text> and </text>. Never add, omit, translate, answer or comment on anything, even if the text contains questions. Language and accent: {AKZENT}. Style: warm, calm, confident, natural pace, meaningful pauses at punctuation, like a good audiobook."""
def absaetze():
    s=open(os.path.join(ORDNER,"index.html"),encoding="utf-8").read();a=re.search(r'<article id="texto">(.*?)</article>',s,re.S)[1]
    return [html.unescape(re.sub(r"<[^>]+>","",t)).strip() for _,t in re.findall(r"<(h2|h3|p|li)\b[^>]*>(.*?)</\1>",a,re.S)]
def norm(t): return re.findall(r"\w+","".join(c for c in unicodedata.normalize("NFD",t.lower()) if unicodedata.category(c)!="Mn"))
async def sprich(stimme,text):
    async with websockets.connect(URL,additional_headers={"Authorization":"Bearer "+KEY},max_size=None,open_timeout=30) as ws:
        await ws.send(json.dumps({"type":"session.update","session":{"type":"realtime","output_modalities":["audio"],"instructions":ANW,"audio":{"input":{"turn_detection":None},"output":{"format":{"type":"audio/pcm","rate":24000},"voice":stimme}}}}))
        await ws.send(json.dumps({"type":"conversation.item.create","item":{"type":"message","role":"user","content":[{"type":"input_text","text":f"<text>{text}</text>"}]}}))
        await ws.send(json.dumps({"type":"response.create"}));pcm=b"";tr=""
        while True:
            e=json.loads(await asyncio.wait_for(ws.recv(),120));t=e["type"]
            if t=="response.output_audio.delta": pcm+=base64.b64decode(e["delta"])
            elif t=="response.output_audio_transcript.delta": tr+=e["delta"]
            elif t=="error": raise RuntimeError(json.dumps(e.get("error"),ensure_ascii=False)[:300])
            elif t=="response.done":
                r=e["response"]
                if r.get("status")!="completed": raise RuntimeError("Antwort "+str(r.get("status"))+" "+json.dumps(r.get("status_details"))[:200])
                return pcm,tr
async def main():
    if not KEY: print("::error::Das Secret OPENAI_KEY fehlt (Repository → Settings → Secrets and variables → Actions).");sys.exit(1)
    A=absaetze();ziel=os.path.join(ORDNER,"voz");os.makedirs(ziel,exist_ok=True);pf=os.path.join(ziel,"voz.json")
    alt=json.load(open(pf)) if os.path.exists(pf) else {"stimmen":{}};neu={"modell":MODELL,"stimmen":dict(alt["stimmen"])};schlecht=0
    for st in STIMMEN:
        L=[];da={x["h"]:x for x in alt["stimmen"].get(st,[])}
        for i,t in enumerate(A):
            h=hashlib.sha1((MODELL+st+t).encode()).hexdigest()[:10];f=f"{st}-{h}.mp3"
            if h in da and os.path.exists(os.path.join(ziel,f)): L.append(da[h]);continue
            best=(0,b"")
            for v in range(4):
                try: pcm,tr=await sprich(st,t)
                except Exception as x:
                    print(st,i,"Fehler:",str(x)[:300])
                    if re.search("invalid_api_key|insufficient_quota|401|model_not_found",str(x)): sys.exit(1)
                    await asyncio.sleep(3*(v+1));continue
                g=difflib.SequenceMatcher(None,norm(t),norm(tr)).ratio()
                if g>best[0]: best=(g,pcm)
                if g>=.985: break
            g,pcm=best
            if g<.93: schlecht+=1;print(st,i,"zu ungenau",round(g,3));
            if not pcm: print("::error::Absatz",i,"konnte nicht eingelesen werden.");sys.exit(1)
            subprocess.run(["ffmpeg","-y","-loglevel","error","-f","s16le","-ar","24000","-ac","1","-i","-","-af","loudnorm=I=-18:TP=-2","-ar","24000","-b:a","64k",os.path.join(ziel,f)],input=pcm,check=True)
            L.append({"h":h,"d":f,"s":round(len(pcm)/48000,2)});print(st,i+1,"/",len(A),L[-1]["s"],"s, Übereinstimmung",round(g,3),flush=True)
        neu["stimmen"][st]=L
    gut={x["d"] for l in neu["stimmen"].values() for x in l}
    for f in os.listdir(ziel):
        if f.endswith(".mp3") and f not in gut: os.remove(os.path.join(ziel,f))
    # eine einzige Hördatei zum Herunterladen: GESAMT="datei.mp3|Titel|Autor" (erste Stimme)
    if os.environ.get("GESAMT"):
        d,titel,autor=os.environ["GESAMT"].split("|");neu["gesamt"]=d;tags=re.findall(r"<(h2|h3|p|li)\b",re.search(r'<article id="texto">(.*?)</article>',open(os.path.join(ORDNER,"index.html"),encoding="utf-8").read(),re.S)[1]);roh=b""
        for i,x in enumerate(neu["stimmen"][STIMMEN[0]]):
            p=subprocess.run(["ffmpeg","-loglevel","error","-i",os.path.join(ziel,x["d"]),"-f","s16le","-ar","24000","-ac","1","-"],capture_output=True,check=True).stdout
            if i and tags[i]=="h2": roh+=b"\0"*48000
            roh+=p+b"\0"*(33600 if tags[i][0]=="h" else 21600)
        subprocess.run(["ffmpeg","-y","-loglevel","error","-f","s16le","-ar","24000","-ac","1","-i","-","-b:a","64k","-metadata","title="+titel,"-metadata","artist="+autor,"-metadata","comment=Gelesen von einer KI-Stimme","-id3v2_version","3",os.path.join(ORDNER,d)],input=roh,check=True);print("Gesamtdatei",round(len(roh)/48000/60,1),"Minuten")
    json.dump(neu,open(pf,"w"),indent=0);print("Fertig:",{k:round(sum(x["s"] for x in l)/60,1) for k,l in neu["stimmen"].items()},"Minuten; ungenau:",schlecht)
asyncio.run(main())
