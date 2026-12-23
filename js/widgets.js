(function(){try{
  if(window.__shoWidgets)return;window.__shoWidgets=1;
  const css='#view-home .sho-widgets{display:flex!important;gap:12px;margin:16px 0 8px;padding:0 2px}#view-home .sho-w{position:relative;flex:1 1 0;min-width:0;border-radius:22px;padding:14px;min-height:112px;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 30px rgba(0,0,0,.28);cursor:pointer;text-align:right;color:#fff;font-family:inherit}#view-home .sho-w:active{transform:scale(.97)}#view-home .sho-w.quran{background:radial-gradient(120% 120% at 100% 0,rgba(198,245,42,.5),transparent 55%),linear-gradient(150deg,#0b3d2e,#064e3b 55%,#03302a)!important}#view-home .sho-w.anasheed{background:radial-gradient(120% 120% at 100% 0,rgba(168,85,247,.6),transparent 55%),linear-gradient(150deg,#2e1065,#4c1d95 55%,#1e0b4d)!important}#view-home .sho-w .sho-w-ic{width:36px;height:36px;border-radius:12px;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center;font-size:18px}#view-home .sho-w b{display:block;font-size:15px;font-weight:900;line-height:1.35;margin-top:10px}#view-home .sho-w small{display:block;font-size:11.5px;opacity:.8;margin-top:3px}#view-home .sho-w .sho-w-play{position:absolute;left:12px;bottom:12px;width:32px;height:32px;border-radius:50%;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.28);display:flex;align-items:center;justify-content:center;font-size:12px}'
   +'#view-foryou{padding:14px 14px 120px;color:#fff}#view-foryou .fy-hero{border-radius:26px;padding:20px 18px;background:radial-gradient(120% 120% at 100% 0,rgba(198,245,42,.45),transparent 55%),linear-gradient(150deg,#1b1035,#0f2a2a 60%,#0a0a0a);border:1px solid rgba(255,255,255,.14);box-shadow:0 16px 40px rgba(0,0,0,.4);margin-bottom:16px}#view-foryou .fy-hero h1{margin:6px 0 4px;font-size:26px;font-weight:900;color:#fff}#view-foryou .fy-hero p{margin:0;font-size:12.5px;opacity:.75}#view-foryou .fy-chips{display:flex;gap:8px;overflow-x:auto;padding:0 0 14px;scrollbar-width:none}#view-foryou .fy-chips::-webkit-scrollbar{display:none}#view-foryou .fy-chip{flex:0 0 auto;padding:9px 14px;border-radius:999px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);color:#fff;font-weight:700;font-size:13px}#view-foryou .fy-head{display:flex;justify-content:space-between;align-items:center;margin:8px 2px 10px;font-weight:900;font-size:16px;color:#fff}#view-foryou .fy-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:18px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);margin-bottom:8px;width:100%;text-align:right;color:#fff;box-sizing:border-box}#view-foryou .fy-row img{width:52px;height:52px;border-radius:14px;object-fit:cover;flex:0 0 52px;background:#222}#view-foryou .fy-tx{flex:1;min-width:0}#view-foryou .fy-tx b{display:block;font-size:14.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#view-foryou .fy-tx i{font-style:normal;font-size:12px;opacity:.65}#view-foryou .fy-empty{opacity:.65;font-size:13px;padding:18px 4px}';  function cssAdd(){if(document.getElementById('sho-w-css'))return;const st=document.createElement('style');st.id='sho-w-css';st.textContent=css;document.head.appendChild(st);}
  function addWidgets(){
    try{
      const h=document.getElementById('view-home');if(!h||h.querySelector('.sho-widgets'))return;
      const secs=Array.from(h.querySelectorAll('section'));let target=null;
      for(const s of secs){const t=s.querySelector('h2');if(t&&t.textContent.trim()==='لك'){target=s;break;}}
      if(!target&&secs.length)target=secs[0];
      const d=document.createElement('div');d.className='sho-widgets';
      d.innerHTML='<button class="sho-w quran" type="button" data-sho-w="quran"><span class="sho-w-ic">📖</span><span><b>قرآن كريم</b><small>تلاوات مختارة</small></span><span class="sho-w-play">▶</span></button><button class="sho-w anasheed" type="button" data-sho-w="anasheed"><span class="sho-w-ic">🎙️</span><span><b>أناشيد وخطب</b><small>سمعها دلوقتي</small></span><span class="sho-w-play">▶</span></button>';
      if(target)target.parentNode.insertBefore(d,target);else h.insertBefore(d,h.firstChild);
      d.querySelectorAll('[data-sho-w]').forEach(b=>b.addEventListener('click',()=>{const id=b.dataset.shoW==='quran'?'quran':'anasheed';const q=document.querySelector('[data-action="quran-cat"][data-id="'+id+'"]')||document.querySelector('[data-action="quran-cat"]');if(q)q.click();}));
    }catch(_){}
  }
  const hist=()=>{try{return JSON.parse(localStorage.getItem('nagham:recent_played:v1')||'[]')}catch(_){return[]}};
  function esc(s){return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
  function renderForyou(){
    const v=document.getElementById('view-foryou');if(!v)return;
    const a=hist();const counts={};a.forEach(x=>{counts[x.title]=(counts[x.title]||0)+1;});
    const sorted=a.slice().sort((x,y)=>(counts[y.title]||1)-(counts[x.title]||1));
    const arts=[];a.forEach(x=>{const ar=String(x.artist||'').split(/[-–]/)[0].trim();if(ar&&ar.length>1&&arts.indexOf(ar)<0)arts.push(ar);});
    v.innerHTML='<div class="fy-hero"><span style="font-size:12px;font-weight:800;opacity:.8">✨ مخصص على مزاجك</span><h1>خصيصًا لك</h1><p>أغاني من اللي أنت بتحبهم وبترجعلهم تاني</p></div>'
     +(arts.length?'<div class="fy-chips">'+arts.slice(0,12).map(x=>'<button class="fy-chip" data-q="'+esc(x)+'">'+esc(x)+'</button>').join('')+'</div>':'')
     +'<div class="fy-head">سجل استماعك</div>'
     +(sorted.length?sorted.slice(0,20).map(x=>'<button class="fy-row" data-vid="'+esc(x.vid||'')+'" data-t="'+esc(x.title||'')+'">'+(x.art?'<img src="'+esc(x.art)+'" alt="">':'')+'<span class="fy-tx"><b>'+esc(x.title||'')+'</b><i>'+esc(x.artist||'يوتيوب')+'</i></span></button>').join(''):'<p class="fy-empty">لسه مسمعتش حاجة — شغّل أغنية من البحث وهتلاقيها هنا.</p>');
    v.querySelectorAll('.fy-chip').forEach(b=>b.addEventListener('click',()=>openArtist(b.dataset.q)));
    v.querySelectorAll('.fy-row').forEach(b=>b.addEventListener('click',()=>{const vid=b.dataset.vid;if(vid&&window.__shoPlayTrack)window.__shoPlayTrack(vid);}));
  }
  const INV=['https://inv.nadeko.net','https://yewtu.be','https://invidious.nerdvpn.de','https://iv.melmac.space'];
  const vcache={};
  async function inv(path){for(const h of INV){try{const c=new AbortController();const t=setTimeout(()=>c.abort(),6000);const r=await fetch(h+path,{signal:c.signal});clearTimeout(t);if(r.ok)return await r.json();}catch(_){}}return null;}
  async function openArtist(name){
    const v=document.getElementById('view-foryou');if(!v)return;
    v.innerHTML='<div class="fy-hero"><h1>'+esc(name)+'</h1><p>جاري تحميل قناة الفنان...</p></div>';
    let ch=vcache[name];
    if(!ch){const sr=await inv('/api/v1/search?q='+encodeURIComponent(name)+'&type=channel');const it=sr&&Array.isArray(sr)?sr.find(x=>x.type==='channel'||x.authorId):null;ch=it?{id:it.authorId,name:it.author||name,art:(it.authorThumbnails&&it.authorThumbnails[0]&&it.authorThumbnails[0].url)||''}:null;if(ch)vcache[name]=ch;}
    if(!ch){v.innerHTML='<div class="fy-hero"><button class="fy-chip" id="fyBack">‹ رجوع</button><h1>'+esc(name)+'</h1><p>مش لاقي قناة الفنان دلوقتي، جرّب تاني.</p></div>';const bk=document.getElementById('fyBack');if(bk)bk.onclick=renderForyou;return;}
    const data=await inv('/api/v1/channels/'+encodeURIComponent(ch.id)+'/videos?page=1');
    const list=(data&&(data.videos||data))||[];
    v.innerHTML='<div class="fy-hero"><button class="fy-chip" id="fyBack">‹ رجوع</button><h1>'+esc(ch.name)+'</h1><p>'+list.length+' أغنية من القناة الرسمية</p></div><div class="fy-head">أغاني الفنان</div>'+list.slice(0,45).map(x=>'<button class="fy-row" data-vid="'+esc(x.videoId||'')+'">'+(x.videoThumbnails&&x.videoThumbnails[0]?'<img src="'+esc(x.videoThumbnails[0].url)+'" alt="">':'')+'<span class="fy-tx"><b>'+esc(x.title||'')+'</b><i>'+esc(ch.name)+'</i></span></button>').join('');
    const bk=document.getElementById('fyBack');if(bk)bk.onclick=renderForyou;
    v.querySelectorAll('.fy-row').forEach(b=>b.addEventListener('click',()=>{const vid=b.dataset.vid;if(vid&&window.__shoPlayTrack)window.__shoPlayTrack(vid);}));
  }
  function showForyou(){
    cssAdd();
    ['home','search','library','settings','page'].forEach(k=>{const e=document.getElementById('view-'+k);if(e){e.hidden=true;e.style.display='none';}});
    let v=document.getElementById('view-foryou');
    if(!v){v=document.createElement('div');v.id='view-foryou';v.className='view';(document.getElementById('main')||document.body).appendChild(v);}
    v.hidden=false;v.style.display='block';renderForyou();window.scrollTo({top:0});
  }
  function addTab(){
    const bar=document.querySelector('.tabbar');if(!bar||bar.querySelector('[data-tab="foryou"]'))return;
    const t=document.createElement('button');t.className='tab';t.dataset.tab='foryou';
    t.innerHTML='<span class="tab-ic">✨</span><span class="tab-label">خصيصًا لك</span>';
    const home=bar.querySelector('[data-tab="home"]');
    if(home&&home.nextSibling)bar.insertBefore(t,home.nextSibling);else if(home)bar.appendChild(t);else bar.insertBefore(t,bar.firstChild);
    t.addEventListener('click',e=>{e.stopPropagation();e.preventDefault();[...bar.querySelectorAll('.tab')].forEach(x=>x.classList.toggle('is-active',x===t));showForyou();},true);
    bar.addEventListener('click',e=>{const o=e.target.closest&&e.target.closest('.tab');if(o&&o!==t){const v=document.getElementById('view-foryou');if(v){v.hidden=true;v.style.display='none';}}},false);
  }
  let t=null;new MutationObserver(()=>{if(t)return;t=setTimeout(()=>{t=null;cssAdd();addTab();addWidgets();},150);}).observe(document.body,{childList:true,subtree:true});
  setInterval(()=>{cssAdd();addTab();addWidgets();},800);setTimeout(()=>{cssAdd();addTab();addWidgets();},300);
}catch(_){}})();
