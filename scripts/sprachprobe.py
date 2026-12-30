"""Prüft, welche Stimme die vorhandene Vorlese-Schnittstelle liefert (kurzer spanischer Satz)."""
import json,urllib.request,urllib.error,subprocess
U="https://blue-lagune-proxy.friesh.workers.dev"
def ruf(p,d,m="POST"):
    r=urllib.request.Request(U+p,data=json.dumps(d).encode() if d is not None else None,method=m,headers={"Content-Type":"application/json","Origin":"https://friesh-stack.github.io","User-Agent":"Mozilla/5.0"})
    try:
        a=urllib.request.urlopen(r,timeout=90);return a.status,dict(a.headers),a.read()
    except urllib.error.HTTPError as e:return e.code,dict(e.headers),e.read()
for l,t in(("es","Este libro propone otro camino. No pretende consolarte."),("de","Dieses Buch schlägt einen anderen Weg vor.")):
    s,h,b=ruf("/tts",{"text":t,"lang":l});print(l,s,h.get("Content-Type"),len(b),b[:16],b[:300] if s!=200 or len(b)<2000 else "")
    if s==200:
        open("/tmp/a","wb").write(b);print(subprocess.run("ffprobe -hide_banner /tmp/a 2>&1 | tail -4",shell=True,capture_output=True,text=True).stdout)
s,h,b=ruf("/live",{"sdp":"x","kb":"x"});print("live",s,b[:200])
