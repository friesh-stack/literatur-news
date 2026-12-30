/* Gemeinsame Helfer für die Werkstätten (Kinderbuch, Reisebericht, Sachbuch) – alles läuft lokal im Browser. */
window.WK=(()=>{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const id=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
function idb(name,store){const DB=new Promise((ok,no)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore(store,{keyPath:"id"});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
  const tx=async(m,f)=>{const d=await DB;return new Promise((ok,no)=>{const x=d.transaction(store,m),s=x.objectStore(store);const r=f(s);x.oncomplete=()=>ok(r&&r.result);x.onerror=()=>no(x.error)})};
  return{alle:()=>tx("readonly",s=>s.getAll()),put:o=>tx("readwrite",s=>s.put(o)),del:k=>tx("readwrite",s=>s.delete(k)),leer:()=>tx("readwrite",s=>s.clear())}}
function lager(key,start){let S;try{S=JSON.parse(localStorage.getItem(key)||"null")}catch(e){}S=Object.assign(structuredClone(start),S||{});const save=()=>{try{localStorage.setItem(key,JSON.stringify(S))}catch(e){}};return[S,save]}
function binde(S,save,ids,cb){ids.forEach(k=>{const el=$("#"+k);if(!el)return;const ck=el.type==="checkbox";if(S[k]!=null)ck?el.checked=!!S[k]:el.value=S[k];el.addEventListener(ck?"change":"input",()=>{S[k]=ck?el.checked:el.value;save();cb&&cb(k)})})}
function exif(buf){try{const v=new DataView(buf);if(v.getUint16(0)!==0xFFD8)return{};let o=2;
  while(o<v.byteLength-4){const m=v.getUint16(o),l=v.getUint16(o+2);if(m===0xFFE1&&v.getUint32(o+4)===0x45786966){const b=o+10,le=v.getUint16(b)===0x4949,u16=p=>v.getUint16(p,le),u32=p=>v.getUint32(p,le);
    const ifd=p=>{const n=u16(p),r={};for(let i=0;i<n;i++){const e=p+2+i*12;r[u16(e)]={cnt:u32(e+4),off:e+8}}return r};
    const str=e=>{const p=e.cnt>4?b+u32(e.off):e.off;let s="";for(let i=0;i<e.cnt-1;i++)s+=String.fromCharCode(v.getUint8(p+i));return s};
    const rat=(e,i)=>{const p=b+u32(e.off)+i*8;return u32(p)/u32(p+4)};
    const i0=ifd(b+u32(b+4)),out={};let dt=i0[0x0132]&&str(i0[0x0132]);
    if(i0[0x8769]){const ex=ifd(b+u32(i0[0x8769].off));if(ex[0x9003])dt=str(ex[0x9003])}
    if(dt){const m2=dt.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/);if(m2)out.datum=`${m2[1]}-${m2[2]}-${m2[3]}T${m2[4]}:${m2[5]}`}
    if(i0[0x8825]){const g=ifd(b+u32(i0[0x8825].off));if(g[2]&&g[4]){const d=e=>rat(e,0)+rat(e,1)/60+rat(e,2)/3600;let la=d(g[2]),lo=d(g[4]);if(g[1]&&str(g[1])==="S")la=-la;if(g[3]&&str(g[3])==="W")lo=-lo;if(isFinite(la)&&isFinite(lo)&&(la||lo)){out.lat=+la.toFixed(5);out.lon=+lo.toFixed(5)}}}
    return out}o+=2+l}}catch(e){}return{}}
function filterAus(a){a=WSL.zurueck(String(a||"").toLowerCase());if(/original/.test(a))return{css:"",q:false};let br=1,co=1,sa=1,se=0,gr=0,hu=0,bl=0;
  if(/heller|aufhell/.test(a))br+=.15;if(/dunkler/.test(a))br-=.12;if(/kontrast/.test(a))co+=.18;if(/kräftig|leuchtend|satt/.test(a))sa+=.3;if(/blass|entsättig/.test(a))sa-=.3;
  if(/wärmer|warm/.test(a)){se+=.18;sa+=.08}if(/kühler|kälter|kühl/.test(a))hu-=12;if(/schwarz.?weiß|schwarzweiß|s\/w/.test(a))gr=1;if(/sepia|vintage|alt/.test(a))se=.75;if(/weich/.test(a))bl=.6;
  return{css:[br!==1&&`brightness(${br})`,co!==1&&`contrast(${co})`,sa!==1&&`saturate(${sa})`,se&&`sepia(${se})`,gr&&`grayscale(1)`,hu&&`hue-rotate(${hu}deg)`,bl&&`blur(${bl}px)`].filter(Boolean).join(" "),q:/quadrat/.test(a)}}
const URLS=new Map();const url=o=>{if(!URLS.has(o.id))URLS.set(o.id,URL.createObjectURL(o.blob));return URLS.get(o.id)};
const bild=src=>new Promise(ok=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>ok(null);im.src=src});
async function leinwand(o,max,{filter="",quadrat=false}={}){const im=await bild(url(o));if(!im)return null;let sw=im.width,sh=im.height,sx=0,sy=0;if(quadrat){const m=Math.min(sw,sh);sx=(sw-m)/2;sy=(sh-m)/2;sw=sh=m}
  const s=Math.min(1,max/Math.max(sw,sh)),c=document.createElement("canvas");c.width=Math.round(sw*s);c.height=Math.round(sh*s);const x=c.getContext("2d");x.filter=filter||"none";x.drawImage(im,sx,sy,sw,sh,0,0,c.width,c.height);return c}
const jpeg=async(o,max,opt)=>{const c=await leinwand(o,max,opt);return c?c.toDataURL("image/jpeg",.84):""};
const kiBild=d=>d?{type:"image",source:{type:"base64",media_type:"image/jpeg",data:d.split(",")[1]}}:null;
async function aufnehmen(files,db,extra,msg){const fs=[...files].filter(f=>f.type.startsWith("image/"));let n=0;
  for(const f of fs){msg&&(msg.textContent=`${TR("Bilder werden gelesen … {1} von {2}",[++n,fs.length])}`);const buf=await f.arrayBuffer(),x=exif(buf);const datum=x.datum||new Date(f.lastModified).toISOString().slice(0,16);
    await db.put(Object.assign({id:id(),name:f.name,blob:new Blob([buf],{type:f.type}),datum,tag:datum.slice(0,10),lat:x.lat,lon:x.lon,ort:"",notiz:"",exif:!!x.datum},extra?extra(n):{}))}
  msg&&(msg.textContent=fs.length?`${TR("Bilder aufgenommen: {1}",[fs.length])}`:"");return fs.length}
function ablage(el,fn){["dragover","dragenter"].forEach(ev=>el.addEventListener(ev,e=>{e.preventDefault();el.classList.add("over")}));["dragleave","drop"].forEach(ev=>el.addEventListener(ev,e=>{e.preventDefault();el.classList.remove("over")}));el.addEventListener("drop",e=>fn(e.dataTransfer.files))}
async function orte(liste,db,msg){const ohne=liste.filter(f=>f.lat!=null&&!f.ort);if(!ohne.length){msg.textContent=TR("Keine Fotos mit Koordinaten ohne Ortsnamen.");return}const cache={};let n=0;
  for(const f of ohne){const k=f.lat.toFixed(2)+","+f.lon.toFixed(2);msg.textContent=`${TR("Orte werden ermittelt … {1} von {2}",[++n,ohne.length])}`;
    if(!(k in cache)){try{const r=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=${WSL.l}&lat=${f.lat}&lon=${f.lon}`);const j=await r.json(),a=j.address||{};cache[k]=a.village||a.town||a.city||a.municipality||a.county||j.name||""}catch(e){cache[k]=""}await new Promise(r=>setTimeout(r,1100))}
    f.ort=cache[k];await db.put(f)}msg.textContent=TR("Orte ermittelt.")}
const tagName=d=>new Date(d+"T12:00").toLocaleDateString(WSL.loc,{weekday:"long",day:"numeric",month:"long",year:"numeric"});
function laden(name,inhalt,typ="text/html;charset=utf-8"){const a=document.createElement("a");a.href=URL.createObjectURL(inhalt instanceof Blob?inhalt:new Blob([inhalt],{type:typ}));a.download=name;document.body.append(a);a.click();a.remove()}
async function drucken(machen){const w=window.open("","_blank");if(!w)return;w.document.write("<p style='font:16px sans-serif;padding:20px'>Wird vorbereitet …</p>");const h=await machen();w.document.open();w.document.write(h);w.document.close();setTimeout(()=>w.print(),800)}
function json(t){const a=t.indexOf("{"),b=t.lastIndexOf("}");if(a<0||b<a)throw new Error(TR("Antwort unvollständig"));return JSON.parse(t.slice(a,b+1))}
const absaetze=t=>String(t||"").split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean);
const woerter=t=>(String(t||"").match(/[\p{L}\p{N}’'-]+/gu)||[]).length;
const SPRACHE={einfach:"Einfache Sprache: kurze Sätze, bekannte Wörter, Fachbegriffe sofort erklären.",mittel:"Mittleres Niveau: gut lesbar wie ein Sachbuch für interessierte Laien, Fachbegriffe kurz erklärt.",wiss:"Hochwissenschaftlich: präzise Fachsprache, sachlich-distanziert, differenziert argumentiert, wie in einer Fachpublikation."};
const NAV=[["buch-werkstatt.html",TR("📖 Roman")],["kinderbuch.html",TR("🖍 Kinderbuch")],["reisebericht.html",TR("🧭 Reisebericht")],["wissenschaft.html",TR("🔬 Sachbuch & Wissenschaft")],["rezepte.html",TR("🍳 Rezepte & Kochbuch")],["tagebuch.html",TR("📔 Tagebuch")],["webbuch-editor.html",TR("🌐 Meine Web-Bücher")]];
function nav(){const el=$("#wkNav");if(!el)return;const hier=location.pathname.split("/").pop();el.innerHTML=NAV.map(([h,n])=>`<a href="/${h}"${h===hier?' class="on" aria-current="page"':""}>${n}</a>`).join("");const an=el.querySelector(".on");if(an)el.scrollLeft=an.offsetLeft-el.offsetLeft-16}
let I18N={};const t=(k,v={})=>{let x=(I18N[WSL.l]||I18N.de||{})[k]||k;for(const n in v)x=x.split("{"+n+"}").join(v[n]);return x};
async function start(sperreSel,knoepfe,weiter){nav();try{const r=await fetch("/i18n.json",{cache:"no-cache"});I18N=await r.json()}catch(e){}
  const gate=()=>{const m=window.Mitglied&&Mitglied.get();const s=$(sperreSel);if(s)s.innerHTML=m?"":Mitglied.sperre(t,x=>esc(x));$$(knoepfe).forEach(b=>b.disabled=!m)};gate();document.addEventListener("mitglied",gate);window.Mitglied&&Mitglied.start();weiter&&weiter()}
function ki(d){if(!(window.Mitglied&&Mitglied.get()))return Promise.reject(new Error(TR("Bitte tragen Sie zuerst Ihre Daten ein (Trio-Profil).")));return Mitglied.ki(d)}
return{$,$$,esc,id,idb,lager,binde,exif,filterAus,url,bild,leinwand,jpeg,kiBild,aufnehmen,ablage,orte,tagName,laden,drucken,json,absaetze,woerter,SPRACHE,nav,start,ki,t}})();
