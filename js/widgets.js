(function(){try{
  if(window.__shoWidgets)return;window.__shoWidgets=1;
  const css='#view-home .sho-widgets{display:flex!important;gap:12px;margin:16px 0 8px;padding:0 2px}#view-home .sho-w{position:relative;flex:1 1 0;min-width:0;border-radius:22px;padding:14px;min-height:112px;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 30px rgba(0,0,0,.28);cursor:pointer;text-align:right;color:#fff;font-family:inherit;background-image:none}#view-home .sho-w:active{transform:scale(.97)}#view-home .sho-w.quran{background:radial-gradient(120% 120% at 100% 0,rgba(198,245,42,.5),transparent 55%),linear-gradient(150deg,#0b3d2e,#064e3b 55%,#03302a)!important}#view-home .sho-w.anasheed{background:radial-gradient(120% 120% at 100% 0,rgba(168,85,247,.6),transparent 55%),linear-gradient(150deg,#2e1065,#4c1d95 55%,#1e0b4d)!important}#view-home .sho-w .sho-w-ic{width:36px;height:36px;border-radius:12px;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center;font-size:18px}#view-home .sho-w b{display:block;font-size:15px;font-weight:900;line-height:1.35;margin-top:10px}#view-home .sho-w small{display:block;font-size:11.5px;opacity:.8;margin-top:3px}#view-home .sho-w .sho-w-play{position:absolute;left:12px;bottom:12px;width:32px;height:32px;border-radius:50%;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.28);display:flex;align-items:center;justify-content:center;font-size:12px}';
  function cssAdd(){if(document.getElementById('sho-w-css'))return;const st=document.createElement('style');st.id='sho-w-css';st.textContent=css;document.head.appendChild(st);}
  function add(){
    try{
      cssAdd();
      const h=document.getElementById('view-home');if(!h)return;
      if(h.querySelector('.sho-widgets'))return;
      const secs=Array.from(h.querySelectorAll('section'));let target=null;
      for(const s of secs){const t=s.querySelector('h2');if(t&&t.textContent.trim()==='لك'){target=s;break;}}
      if(!target&&secs.length)target=secs[0];
      const d=document.createElement('div');d.className='sho-widgets';
      d.innerHTML='<button class="sho-w quran" type="button" data-sho-w="quran"><span class="sho-w-ic">📖</span><span><b>قرآن كريم</b><small>تلاوات مختارة</small></span><span class="sho-w-play">▶</span></button><button class="sho-w anasheed" type="button" data-sho-w="anasheed"><span class="sho-w-ic">🎙️</span><span><b>أناشيد وخطب</b><small>سمعها دلوقتي</small></span><span class="sho-w-play">▶</span></button>';
      if(target)target.parentNode.insertBefore(d,target);else h.insertBefore(d,h.firstChild);
      d.querySelectorAll('[data-sho-w]').forEach(b=>b.addEventListener('click',()=>{
        const k=b.dataset.shoW;const id=k==='quran'?'quran':'anasheed';
        const q=document.querySelector('[data-action="quran-cat"][data-id="'+id+'"]')||document.querySelector('[data-action="quran-cat"]');
        if(q)q.click();
      }));
    }catch(_){}
  }
  let t=null;new MutationObserver(()=>{if(t)return;t=setTimeout(()=>{t=null;add();},150);}).observe(document.body,{childList:true,subtree:true});
  setInterval(add,800);setTimeout(add,300);setTimeout(add,1200);
}catch(_){}})();
