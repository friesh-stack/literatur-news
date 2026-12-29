/* Literarisches Trio – Partnerlinks und Wochenbrief-Anmeldung (gemeinsam für index, autor, wochenbrief) */
window.Partner=(()=>{
  let P=null;
  const AMZ={de:"amazon.de",en:"amazon.co.uk",it:"amazon.it",fr:"amazon.fr",es:"amazon.es",da:"amazon.de",sv:"amazon.se",no:"amazon.de"};
  async function load(){if(P)return P;try{const r=await fetch("partner.json",{cache:"no-cache"});P=await r.json()}catch(e){P={}}P.shops=P.shops||[];return P}
  function wrap(url,shop){
    if(!P)return{url,aff:false};
    try{const u=new URL(url),h=u.hostname.replace(/^www\./,"");let aff=false;
      const tag=P.amazon&&P.amazon.tags&&P.amazon.tags[h];
      if(/^amazon\./.test(h)&&tag&&!u.searchParams.get("tag")){u.searchParams.set("tag",tag);url=u.toString();aff=true}
      const s=shop||P.shops.find(x=>x.host&&(h===x.host||h.endsWith("."+x.host)));
      if(s&&s.awin_mid&&P.awin&&P.awin.affid){url=`https://www.awin1.com/cread.php?awinmid=${encodeURIComponent(s.awin_mid)}&awinaffid=${encodeURIComponent(P.awin.affid)}&ued=${encodeURIComponent(url)}`;aff=true}
      return{url,aff}}catch(e){return{url,aff:false}}}
  function shops(q,lang,land){
    if(!P)return[];const out=[];
    for(const s of P.shops){
      const L2=land||(lang==="de"?"DE":null);if(s.laender&&!s.laender.includes(L2))continue;
      const url=s.suche.replace("{amazon}",AMZ[lang]||"amazon.de").replace("{q}",encodeURIComponent(q));
      const w=wrap(url,s);out.push({name:s.name,url:w.url,aff:w.aff})}
    return out}
  /* Wochenbrief: Formular mit [data-nl] */
  function newsletter(form,{lang,t,mail}){
    const msg=form.querySelector("[data-nl-msg]");
    form.addEventListener("submit",async e=>{
      e.preventDefault();await load();
      const em=(form.querySelector("input[type=email]").value||"").trim(),ok=form.querySelector("input[type=checkbox]").checked;
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)){msg.textContent=t("nl_invalid");return}
      if(!ok){msg.textContent=t("nl_consent_need");return}
      const c=P.newsletter||{},L=typeof lang==="function"?lang():lang;
      if(c.form_action){
        const fd=new FormData();fd.append(c.feld_email||"EMAIL",em);
        for(const[k,v]of Object.entries(c.extra||{}))fd.append(k,String(v).replace("{lang}",L));
        const b=form.querySelector("button");b.disabled=true;
        try{await fetch(c.form_action,{method:"POST",mode:"no-cors",body:fd});msg.textContent=t("nl_sent");form.reset()}catch(err){msg.textContent=t("nl_err")}
        b.disabled=false;
      }else{
        location.href=`mailto:${mail}?subject=${encodeURIComponent(t("nl_mail_subj"))}&body=${encodeURIComponent(t("nl_mail_body",{email:em}))}`;
        msg.textContent=t("nl_mail");
      }
    });
  }
  return{load,wrap,shops,newsletter};
})();
