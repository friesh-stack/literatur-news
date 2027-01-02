"""Erzeugt coaching/speedplotten: Webseite (index.html) und PDF aus dem Text von Claudia-Maria Schneider.
Aufruf: python3 scripts/coaching_text.py   (braucht segno und playwright nur für das PDF)"""
import os,re,html,sys
B=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));Z=os.path.join(B,"coaching/speedplotten");URL="https://eu-b2r.com/coaching/speedplotten/"
T=[("p","Speedplotten: In sieben Schritten zur eigenen Geschichte. Ein Text von Claudia-Maria Schneider, gelesen von einer KI-Stimme.","ansage"),
("p","Ich bin Claudia-Maria Schneider, Autorin und Schreibcoach."),("p","Seit vielen Jahren leite ich Gruppen im In- und Ausland an, kreative Texte zu entwerfen."),
("p","Ich stelle euch auf dieser Seite ein paar einfache Methoden vor, die euch dazu bringen, schnell einen Text, der auch für andere interessant ist, zu gestalten."),
("p","Man kann natürlich Texte einfach so aus dem Bauch herunterschreiben. Aber irgendwann kommt der Punkt, wo sie Struktur benötigen. Um Struktur, einen Spannungsbogen und euren eigenen Ton in Texte hineinzubringen, gibt es unendlich viele Methoden! Und jede Methode hängt davon ab, wer eure Zielgruppe ist, also für wen ihr schreiben wollt."),
("p","Eine einfache Methode, um erst mal anzufangen und Spaß zu haben, ist das Speedplotten. Man kann hiermit auch in der Gruppe einen kurzen Text entwickeln."),
("p","Ich habe als Beispiel hier die Entwicklung einer Geschichte für Jugendliche gewählt. Aber natürlich kannst du mit dem Speedplotten auch die Grundidee für eine Kurzgeschichte oder einen Roman für Erwachsene entwerfen!"),
("h2","So geht es"),
("p","Speedplotten ist eine Methode des kreativen Schreibens, bei der man innerhalb kurzer Zeit die grobe Handlung für eine Geschichte entwickelt. Dabei werden wichtige Ereignisse, Wendepunkte, Konflikte und das Ende festgelegt, ohne sich mit ausführlichen Beschreibungen oder Formulierungen aufzuhalten. Ziel ist es, schnell eine spannende Grundidee und einen roten Faden für zum Beispiel eine Kurzgeschichte zu entwickeln. Die Handlung kann anschließend weiter ausgearbeitet und verbessert werden."),
("h2","Speedplotten in 7 Schritten"),
("h3","Schritt 1: Eine Grundidee finden"),("p","Überlege dir, worum es in deiner Geschichte gehen soll."),("p","Wenn dir nicht sofort etwas einfällt, greife dir einen Roman oder eine Zeitung und tippe mit einem Stift auf drei Wörter. Hieraus entwirfst du eine erste Idee."),("p","Zum Beispiel hast du als Wörter: Mädchen, Weg, Schlüssel. Deine Idee für eine Jugendgeschichte: Ein Mädchen findet auf dem Schulweg einen geheimnisvollen Schlüssel.","bsp"),
("h3","Schritt 2: Die Hauptfigur festlegen"),("p","Überlege:"),("li","Wie heißt deine Hauptfigur? Nimm hier sprechende Namen, also Namen, die wir mit bestimmten Typen verbinden. Vielleicht Jessica, Leona, Robert oder Otto."),("li","Wie alt ist deine Hauptfigur?"),("li","Welche Eigenschaften hat sie? Nimm fünf wichtige Eigenschaften!"),("li","Was möchte deine Hauptfigur erreichen?"),("p","Beispiel: Leona ist 14 Jahre alt, neugierig und mutig.","bsp"),
("h3","Schritt 3: Den Ort und die Zeit bestimmen"),("p","Wo und wann spielt die Geschichte?"),("p","Beispiel: Die Geschichte spielt in einer alten Schule an einem regnerischen Nachmittag.","bsp"),
("h3","Schritt 4: Einen Konflikt entwickeln"),("p","Eine gute Geschichte braucht ein Problem, das die Hauptfigur lösen muss."),("p","Beispiel: Leona entdeckt, dass der Schlüssel, den sie gefunden hat, zu einem geheimen Raum in der Schule gehört.","bsp"),
("h3","Schritt 5: Spannung und Wendepunkt einbauen"),("p","Überlege, was an Seltsamem oder Unerwartetem sich ereignet."),("p","Beispiel: Im geheimen Raum findet Leona ein Foto von sich selbst – obwohl das Foto über 30 Jahre alt ist.","bsp"),
("h3","Schritt 6: Das Ende festlegen"),("p","Wie wird das Problem gelöst? Gibt es ein glückliches, trauriges oder offenes Ende?"),("p","Beispiel: Leona erfährt, dass ihre Großmutter Emma früher ebenfalls Schülerin an dieser Schule war und das Geheimnis des Raumes kannte.","bsp"),
("h3","Schritt 7: Den Plot aufschreiben"),("p","Fasse die Handlung in wenigen Sätzen zusammen. Du hast jetzt einen fertigen Speedplot!"),
("h2","Beispiel für einen fertigen Speedplot: Der geheimnisvolle Schlüssel"),("p","Genre: Mystery, Jugendgeschichte. Alter: ab 8 Jahre."),
("h3","1. Grundidee"),("p","Ein Mädchen findet einen geheimnisvollen Schlüssel und entdeckt damit ein lange verborgenes Geheimnis."),
("h3","2. Hauptfigur"),("p","Leona, 14 Jahre alt, neugierig und mutig."),("h3","3. Ort und Zeit"),("p","Eine alte Schule an einem regnerischen Nachmittag."),
("h3","4. Konflikt"),("p","Leona findet einen alten Schlüssel und entdeckt eine verschlossene Tür im Keller der Schule. Sie möchte herausfinden, was sich dahinter verbirgt."),
("h3","5. Wendepunkt"),("p","Hinter der Tür befindet sich ein geheimer Raum. Dort findet Leona ein altes Foto von sich selbst, das vor über 30 Jahren aufgenommen wurde."),
("h3","6. Höhepunkt"),("p","Leona entdeckt, dass ihre Großmutter Emma früher dieselbe Schule besucht hat und auf dem Foto zu sehen ist. Sie erkennt, dass ihre Großmutter ihr etwas Wichtiges verschwiegen hat."),
("h3","7. Ende"),("p","Leona spricht mit ihrer Großmutter, konkret über das Foto. Diese erzählt ihr, dass sie den Raum früher gemeinsam mit ihrer besten Freundin als Geheimversteck genutzt hat. Leona beschließt, das Geheimnis zu bewahren und den Raum nicht zu verraten."),
("h2","Jetzt bist du dran!"),("p","Versuche selbst, einen Speedplot zu entwickeln. Du kannst die Vorlage unten verwenden. Sie fragt nach deiner Grundidee, deiner Hauptfigur, Ort und Zeit, dem Problem, der überraschenden Wendung und dem Ende.","neu"),
("p","Ein Beispiel für das Problem: In einem Brief steht eine Warnung vor einem Ereignis, das morgen passieren soll.","bsp"),("p","Die überraschende Wendung: Der Brief wurde von deiner Hauptfigur selbst geschrieben – aber in der Zukunft, 10 Jahre später.","bsp"),("p","Das Ende: Deine Hauptfigur kann das Ereignis verhindern.","bsp"),
("p","Anmerkung: Beim Speedplotten geht es zunächst nicht um perfekte Sätze, sondern darum, schnell eine spannende Handlung zu entwickeln, genauer: den Text schnell herunterzuschreiben. Es entsteht sozusagen eine Rohfassung. Wenn dir diese gefällt, kannst du dich daransetzen, einzelne Szenen genauer auszuarbeiten. Auch hierzu gibt es wiederum diverse Tricks und Kniffe, um die Geschichte spannend zu machen.")]
V=[("Deine Grundidee",""),("Deine Hauptfigur","Name, Alter, fünf Eigenschaften, was will sie?"),("Ort und Zeit",""),("Das Problem","Zum Beispiel: In einem Brief steht eine Warnung vor einem Ereignis, das morgen passieren soll."),("Die überraschende Wendung","Der Brief wurde von deiner Hauptfigur selbst geschrieben – aber in der Zukunft (10 Jahre später)."),("Das Ende","Deine Hauptfigur kann das Ereignis verhindern.")]
e=html.escape
# Fotos von Unsplash (Unsplash-Lizenz), direkt vom Bilddienst geladen; Schlüssel = Überschrift, unter der das Foto steht
U="https://images.unsplash.com/photo-"
FOTO={"start":("1741367637708-f448e4789e9c","an-open-book-lies-on-a-dark-wooden-table-UZ6hfdbuEqs","Aaron Burden","Aufgeschlagenes Buch auf einem dunklen Holztisch","Jede Geschichte beginnt mit einer Idee."),
"Schritt 1: Eine Grundidee finden":("1632849369576-06cb097fe68f","a-golden-key-on-a-string-on-a-wooden-surface-LvDY2D-FmAA","Konstantin Evdokimov","Goldener Schlüssel an einer Schnur auf Holz","Mädchen, Weg, Schlüssel: Drei Wörter genügen."),
"Schritt 3: Den Ort und die Zeit bestimmen":("1719038850147-2778f06ccae0","rain-drops-on-a-window-with-a-cloudy-sky-in-the-background-ukrCfB8h_E8","Bernd Dittrich","Regentropfen an einer Fensterscheibe","Ein regnerischer Nachmittag"),
"Schritt 4: Einen Konflikt entwickeln":("1771970914166-6d9f46504613","a-long-empty-hallway-with-sunlight-streaming-in-EGWZEKy6YeA","Spencer Plouzek","Langer, leerer Flur mit Fenstern","Wohin führt der Flur der alten Schule?"),
"Beispiel für einen fertigen Speedplot: Der geheimnisvolle Schlüssel":("1641035856325-dc9986c89885","a-rusty-old-key-on-a-wooden-table-tXzfkxQwqpg","Nick Russill","Rostiger alter Schlüssel auf einem Holztisch","Der geheimnisvolle Schlüssel"),
"4. Konflikt":("1746370636321-7cf8cb49326c","close-up-of-an-old-wooden-door-with-a-keyhole-EEcpWJJ5CiY","Sue Winston","Großes altes Schlüsselloch in einer verwitterten Holztür","Passt der Schlüssel? Und was verbirgt sich hinter der Tür?"),
"vorlage":("1743385779312-73ea241025d8","an-open-notebook-and-pens-on-a-desk-hBdaqrr5Z3k","Kelly Sikkema","Aufgeschlagenes Notizbuch mit Stiften auf einem Schreibtisch","")}
def foto(k):
    i,s,n,alt,t=FOTO[k];g=lambda w:f"{U}{i}?auto=format&amp;fit=crop&amp;w={w}&amp;h={w*9//16}&amp;q=75"
    return f'<figure class="foto"><img src="{g(1200)}" srcset="{g(640)} 640w, {g(1200)} 1200w" sizes="(max-width:760px) 92vw, 720px" width="1200" height="675" alt="{e(alt)}"{"" if k=="start" else " loading=lazy"} decoding="async" referrerpolicy="no-referrer" onerror="this.parentNode.hidden=true"><figcaption>{"<span>"+e(t)+"</span>" if t else ""}<a href="https://unsplash.com/photos/{s}" target="_blank" rel="noopener">Foto: {e(n)} / Unsplash</a></figcaption></figure>'
def pfoto(k,w,h,cls):
    """Foto fürs PDF: herunterladen und einbetten"""
    import base64,subprocess
    i,_,n,alt,t=FOTO[k];b=subprocess.run(["curl","-sSf","-m","60",f"{U}{i}?auto=format&fm=jpg&fit=crop&w={w}&h={h}&q=80"],capture_output=True,check=True).stdout
    return f'<figure class="{cls}"><img src="data:image/jpeg;base64,{base64.b64encode(b).decode()}" alt="{e(alt)}"><figcaption>{e(t)+" · " if t and cls!="band" else ""}Foto: {e(n)} / Unsplash</figcaption></figure>'
def artikel(druck=False):
    o=[];ul=False
    for x in T:
        t,s,c=(x+("",))[:3]
        if druck and c in("ansage",): continue
        if druck and c=="neu": s="Versuche selbst, einen Speedplot zu entwickeln. Du kannst die Vorlage auf der nächsten Seite verwenden."
        if druck and c=="bsp" and s.startswith(("Ein Beispiel für das","Die überraschende","Das Ende:")): continue
        if t=="li" and not ul: o.append("<ul>");ul=True
        if t!="li" and ul: o.append("</ul>");ul=False
        m=re.match(r"(Beispiel:|Zum Beispiel|Anmerkung:|Genre:|Speedplotten)",s) if t=="p" and c!="ansage" else None;h=e(s)
        if m and druck: h="<b>"+e(m[1])+"</b>"+e(s[m.end():])
        if druck and t=="h2" and s in FOTO: o.append(pfoto(s,1500,560,"bild"))
        if druck and s in("4. Konflikt","Schritt 5: Spannung und Wendepunkt einbauen"): c="neuseite"
        o.append(f'<{t}{" class="+chr(34)+c+chr(34) if c else ""}>{h}</{t}>')
        if not druck and s in FOTO: o.append(foto(s))
        if druck and t=="h3" and s in FOTO: o.append(pfoto(s,700,467,"klein"))
    return "\n".join(o)
def seite():
    f="".join(f'<label><b>{i}. {e(n)}</b><textarea rows="3" data-v="{i}" placeholder="{e(p)}"></textarea></label>' for i,(n,p) in enumerate(V,1))
    return f'''<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Speedplotten: in 7 Schritten zur Geschichte | Claudia-Maria Schneider · Literarisches Trio</title>
<meta name="description" content="Schreibcoach Claudia-Maria Schneider erklärt das Speedplotten: in 7 Schritten zur spannenden Handlung. Zum Lesen, Anhören und als PDF mit Vorlage.">
<link rel="canonical" href="{URL}"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="stylesheet" href="/fonts/fonts.css">
<script type="application/ld+json">{{"@context":"https://schema.org","@type":"Article","headline":"Speedplotten: in 7 Schritten zur Geschichte","author":{{"@type":"Person","name":"Claudia-Maria Schneider"}},"inLanguage":"de","datePublished":"2027-01-02"}}</script>
<style>
:root{{color-scheme:light dark;--bg:light-dark(#fffdf8,#0f1715);--paper:light-dark(#f3f1ea,#16211e);--ink:light-dark(#1b1b1b,#e8eee9);--muted:light-dark(#5b6360,#a3b2ac);--brand:#17423b;--accent:#e9a42a;--line:light-dark(#dcdcd2,#2a3834)}}
[hidden]{{display:none!important}}*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:18px/1.7 Georgia,"Times New Roman",serif}}
.top{{background:var(--brand);color:#f3f1ea;padding:12px max(5vw,16px);font:600 15px Inter,system-ui,sans-serif;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}}.top a{{color:inherit;text-decoration:none}}
.wrap{{max-width:720px;margin:0 auto;padding:0 max(5vw,16px)}}.kick{{font:600 15px Inter,sans-serif;color:var(--muted);margin:30px 0 6px}}h1{{font:700 clamp(32px,7vw,50px)/1.1 "Playfair Display",Georgia,serif;margin:0 0 8px}}
.por{{font:600 16px Inter,sans-serif;margin:0}}.acts{{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0 8px}}.btn{{display:inline-flex;align-items:center;min-height:46px;padding:0 18px;border-radius:14px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:600 15px Inter,sans-serif;text-decoration:none;cursor:pointer}}.btn.gold{{background:var(--accent);border-color:var(--accent);color:#1d1503}}.btn.dark{{background:var(--brand);border-color:var(--brand);color:#fff}}
.klein{{font:14px/1.5 Inter,sans-serif;color:var(--muted);margin:0 0 20px}}.ansage{{font:14px/1.5 Inter,sans-serif;color:var(--muted)}}h2{{font:700 clamp(25px,5vw,32px)/1.2 "Playfair Display",Georgia,serif;margin:44px 0 10px}}h3{{font:700 21px/1.3 "Playfair Display",Georgia,serif;margin:28px 0 4px}}
article p{{margin:10px 0}}.bsp{{background:var(--paper);border-left:4px solid var(--accent);border-radius:0 12px 12px 0;padding:10px 14px}}article ul{{padding-left:22px}}li{{margin:6px 0}}.bild{{margin-top:44px}}.bild+h2{{margin-top:18px}}svg{{display:block;width:100%;height:auto}}
.foto{{margin:18px 0 20px}}.foto img{{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:16px;background:var(--paper);box-shadow:0 18px 40px -24px #0009}}.foto figcaption{{display:flex;justify-content:space-between;gap:4px 14px;flex-wrap:wrap;font:14px/1.45 Inter,sans-serif;color:var(--muted);margin-top:8px}}.foto span{{font-style:italic}}.foto a{{color:inherit;font-size:12.5px}}.vor .foto{{margin-top:0}}.vor{{background:var(--paper);border-radius:18px;padding:20px;margin:36px 0}}.vor h2{{margin-top:0}}.vor label{{display:block;margin-top:14px;font:16px/1.5 Inter,sans-serif}}.vor textarea{{display:block;width:100%;margin-top:6px;padding:11px 12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:16px/1.5 Inter,sans-serif;resize:vertical}}
.vw.an{{background:#ffd873;color:#14201d;border-radius:4px;box-shadow:0 0 0 2px #ffd873}}#vozB{{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:20;box-shadow:0 8px 28px #0006}}
footer{{margin-top:40px;padding:20px max(5vw,16px) 90px;border-top:1px solid var(--line);font:13px Inter,sans-serif;color:var(--muted)}}footer a{{color:inherit}}
@media print{{.top,.acts,article,footer,#vozB,.klein,.kick,.nd{{display:none!important}}.vor{{background:none;padding:0}}}}
</style></head><body>
<div class="top"><a href="/">Literarisches Trio · books to read</a><a href="/#coaching">🎯 Coaching</a></div>
<main class="wrap"><p class="kick">Schreibcoaching · Methode 1</p><h1>Speedplotten</h1><p class="por">In 7 Schritten zur eigenen Geschichte. Von Claudia-Maria Schneider, Autorin und Schreibcoach.</p>
<div class="acts"><button type="button" class="btn gold" id="voz" hidden>🔊 Anhören</button><a class="btn" href="speedplotten.pdf" download>📄 PDF mit Vorlage</a><a class="btn" id="mp3" href="speedplotten.mp3" download hidden>⬇ Hördatei (MP3)</a></div>
<p class="klein"><span id="vozN" hidden>Gelesen von einer KI-Stimme, nicht von Claudia-Maria Schneider selbst. Tippen Sie einen Absatz an, um ab dort zu hören. </span>© Claudia-Maria Schneider</p>
{foto("start")}
<article id="texto">
{artikel()}
</article>
<section class="vor" id="vorlage"><div class="nd">{foto("vorlage")}</div><h2>Dein eigener Speedplot</h2><p class="klein nd" style="margin:0">Deine Notizen bleiben auf diesem Gerät.</p>{f}<div class="acts"><button class="btn gold" type="button" id="druck">🖨 Drucken / als PDF</button><button class="btn" type="button" id="kop">Text kopieren</button></div><p class="klein" id="vm" role="status"></p></section>
<div class="acts"><a class="btn dark" href="/literaturkreis.html">👥 Im Literaturkreis ausprobieren</a><a class="btn" href="/#coaching">Persönliches Coaching</a></div></main>
<footer>Literarisches Trio · <a href="/rechtliches.html#impressum">Impressum</a> · <a href="/rechtliches.html#datenschutz">Datenschutz</a></footer>
<button type="button" class="btn dark" id="vozB" hidden>❚❚ Pause</button>
<script>
const F=[...document.querySelectorAll("[data-v]")];let D={{}};try{{D=JSON.parse(localStorage.getItem("lz_speedplot")||"{{}}")}}catch(e){{}}F.forEach(t=>{{const h=()=>{{t.style.height="auto";t.style.height=t.scrollHeight+2+"px"}};t.value=D[t.dataset.v]||"";if(t.value)h();t.addEventListener("input",()=>{{D[t.dataset.v]=t.value;h();try{{localStorage.setItem("lz_speedplot",JSON.stringify(D))}}catch(e){{}}}})}});
document.getElementById("druck").onclick=()=>print();document.getElementById("kop").onclick=async()=>{{const m=document.getElementById("vm");try{{await navigator.clipboard.writeText(F.map(t=>t.previousElementSibling.textContent+"\\n"+(t.value||"…")).join("\\n\\n"));m.textContent="Kopiert."}}catch(e){{m.textContent="Kopieren ist hier nicht möglich."}}}};
</script>
<script src="/hoerbuch.js" defer></script>
</body></html>
'''
def pdfhtml():
    import segno;q=segno.make(URL,error="m").svg_inline(scale=3,dark="#17423b",light=None,border=0)
    l="".join(f'<div class="fe"><b>{i}. {e(n)}</b>{f"<i>{e(p)}</i>" if p else ""}<span></span><span></span></div>' for i,(n,p) in enumerate(V,1))
    return f'''<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Speedplotten – Claudia-Maria Schneider</title><style>
@page{{size:A4;margin:18mm 20mm 18mm}}body{{font:11.5pt/1.5 "Liberation Serif",Georgia,serif;color:#1b1b1b;margin:0}}h1{{font:bold 34pt/1.1 "Playfair Display",Georgia,serif;color:#17423b;margin:0 0 4pt}}h2{{font:bold 18pt/1.2 "Playfair Display",Georgia,serif;color:#17423b;margin:20pt 0 6pt;break-after:avoid}}h3{{font:bold 13pt/1.3 "Playfair Display",Georgia,serif;margin:12pt 0 2pt;break-after:avoid}}p{{margin:5pt 0;orphans:3;widows:3}}ul{{margin:4pt 0;padding-left:16pt}}li{{margin:2pt 0}}
.bsp{{background:#f6f1e2;border-left:3pt solid #e9a42a;padding:5pt 9pt;break-inside:avoid}}.kopf{{display:grid;grid-template-columns:1fr 84pt;gap:16pt;align-items:start;border-bottom:1.5pt solid #e9a42a;padding-bottom:10pt;margin-bottom:10pt}}.kopf p{{margin:2pt 0}}.qr{{text-align:center;font:8.5pt/1.3 "Liberation Sans",sans-serif;color:#17423b;text-decoration:none;display:block}}.qr svg{{width:78pt;height:78pt;display:block;margin:0 auto 4pt}}
figure{{margin:0;break-inside:avoid}}figure img{{display:block;width:100%;height:auto;border-radius:6pt}}figcaption{{font:8pt/1.3 "Liberation Sans",sans-serif;color:#5b6360;margin-top:3pt}}.klein{{float:right;width:52mm;margin:2pt 0 6pt 12pt}}h3,h2{{clear:none}}.bsp{{overflow:hidden}}.band{{margin:0 0 10pt}}.bild{{margin-top:20pt;break-after:avoid}}.bild+h2{{margin-top:12pt}}h3:has(+.klein){{clear:right}}.neuseite{{break-before:page;margin-top:0}}.vor{{break-before:page}}.vor h2{{margin-top:0}}.fe{{break-inside:avoid;margin-top:13pt}}.fe b{{display:block;font-size:12.5pt}}.fe i{{display:block;color:#5b6360;font-size:10.5pt}}.fe span{{display:block;height:22pt;border-bottom:.7pt solid #a9a99c}}
</style></head><body><div class="kopf"><div><p style="font:10pt 'Liberation Sans',sans-serif;color:#5b6360">Literarisches Trio · Schreibcoaching</p><h1>Speedplotten</h1><p>In 7 Schritten zur eigenen Geschichte</p><p><b>Claudia-Maria Schneider</b>, Autorin und Schreibcoach</p></div><a class="qr" href="{URL}">{q}Scannen oder antippen und anhören</a></div>
{pfoto("start",1500,480,"band")}{artikel(True)}<section class="vor">{pfoto("vorlage",1500,300,"band")}<h2>Dein eigener Speedplot</h2>{l}</section></body></html>'''
if __name__=="__main__":
    open(os.path.join(Z,"index.html"),"w",encoding="utf-8").write(seite())
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b=p.chromium.launch();g=b.new_page();g.set_content(pdfhtml());g.wait_for_timeout(300)
        g.pdf(path=os.path.join(Z,"speedplotten.pdf"),prefer_css_page_size=True,print_background=True,display_header_footer=True,header_template="<span></span>",footer_template='<div style="font:8px sans-serif;color:#777;width:100%;padding:0 20mm;display:flex;justify-content:space-between"><span>© Claudia-Maria Schneider · eu-b2r.com</span><span class="pageNumber"></span></div>');b.close()
