/* Sprache der Buch-Werkstätten: Wörterbuch texte/ws-<sprache>.js (Schlüssel = deutscher Text), erzeugt von scripts/ws_texte.py */
window.WSL=(()=>{
const V="24e4bb5a",ALLE={de:"Deutsch",en:"English",it:"Italiano",fr:"Français",es:"Español",da:"Dansk",sv:"Svenska",no:"Norsk"},LOC={de:"de-DE",en:"en-GB",it:"it-IT",fr:"fr-FR",es:"es-ES",da:"da-DK",sv:"sv-SE",no:"nb-NO"},NAME={en:"Englisch",it:"Italienisch",fr:"Französisch",es:"Spanisch",da:"Dänisch",sv:"Schwedisch",no:"Norwegisch (Bokmål)"};
const h=location.hostname.toLowerCase().replace(/^www\./,""),n=(navigator.language||"").slice(0,2),CH=/(^|\.)ch-b2r\.ch$/.test(h);
const seite=()=>{const u=document.referrer.startsWith(location.origin)&&new URL(document.referrer).pathname.match(/^\/(it|fr|es|no)\//);if(u){try{localStorage.getItem("lz_sprache")||localStorage.setItem("lz_sprache",JSON.stringify(u[1]))}catch(e){}return u[1]}
  const m=h.match(/^([a-z-]*?)b2r\.([a-z]{2,3})$/);return m&&({"se-":"sv","dk-":"da","at-":"de"}[m[1]]||{de:"de",at:"de",ch:["fr","it"].includes(n)?n:"de"}[m[2]])||"en"};
let l=new URLSearchParams(location.search).get("lang");if(!l)try{l=JSON.parse(localStorage.getItem("lz_sprache")||"null")}catch(e){}l=l||seite();if(!ALLE[l])l="en";
window.WSTX={};document.documentElement.lang=l;if(l!=="de")document.write('<script src="/texte/ws-'+l+'.js?v='+V+'"><\/script>');
window.TR=(k,a)=>{let x=WSTX[k]||k;if(a)x=x.replace(/\{(\d+)\}/g,(m,i)=>i<=a.length?String(a[i-1]??""):m);return CH&&l==="de"?x.replace(/ß/g,"ss"):x};
/* feste Texte der Seite übersetzen; Auswahlwerte bleiben deutsch gespeichert */
function statisch(){document.querySelectorAll("option:not([value])").forEach(o=>o.setAttribute("value",o.textContent));
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),t=[];while(w.nextNode())if(!/^(SCRIPT|STYLE)$/.test(w.currentNode.parentElement.tagName))t.push(w.currentNode);
  for(const x of t){const k=x.nodeValue.replace(/\s+/g," ").trim();if(k){const y=TR(k);if(y!==k)x.nodeValue=x.nodeValue.match(/^\s*/)[0]+y+x.nodeValue.match(/\s*$/)[0]}}
  document.querySelectorAll("[placeholder],[title],[aria-label]").forEach(e=>["placeholder","title","aria-label"].forEach(a=>{const v=e.getAttribute(a);if(v)e.setAttribute(a,TR(v.trim()))}));document.title=TR(document.title.split(" | ")[0])+" | Literarisches Trio";
  const top=document.querySelector(".top,.leiste");if(top){const s=document.createElement("select");s.setAttribute("aria-label","Sprache / Language");s.style.cssText="width:auto;min-height:36px;padding:4px 8px;font:600 14px Inter,sans-serif;border-radius:10px";s.innerHTML=Object.entries(ALLE).map(([k,v])=>`<option value="${k}"${k===l?" selected":""}>${v}</option>`).join("");
    s.addEventListener("change",()=>{try{localStorage.setItem("lz_sprache",JSON.stringify(s.value))}catch(e){}const u=new URL(location.href);u.searchParams.delete("lang");location.href=u});top.append(s)}}
/* übersetzte Bildwünsche (heller, wärmer …) wieder auf die deutschen Schlüsselwörter zurückführen */
const W=["kräftigere Farben","mehr Kontrast","schwarz-weiß","quadratisch","heller","dunkler","wärmer","kühler","sepia","Original"];
const zurueck=a=>{if(l!=="de")for(const k of W)a=a.split(TR(k).toLowerCase()).join(k.toLowerCase());return a};
/* KI schreibt in der Sprache der Seite */
function ki(d){const {sprache,...r}=d;if(l==="de"||sprache===false)return r;const z=NAME[l],um=t=>t.replace(/auf Deutsch/gi,"auf "+z),an="\n\nSPRACHE DER ANTWORT: Schreibe alle Texte und alle JSON-Werte auf "+z+". Unverändert bleiben nur JSON-Schlüssel, die Positionen ol/or/ul/ur und Markierungen wie [Q1, S. 12], [Abb D1], [Tab D1] und der Anfang [Beleg fehlt: …].";
  r.messages=r.messages.map(m=>({...m,content:typeof m.content==="string"?um(m.content)+an:[...m.content.map(c=>c.type==="text"?{...c,text:um(c.text)}:c),{type:"text",text:an}]}));return r}
return{l,loc:LOC[l],statisch,zurueck,ki}})();
