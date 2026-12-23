(function(){
const RP='nagham:recent_played:v1',RQ='nagham:recent_q:v1',SR='nagham:search_recent:v1';
const srList=()=>{try{return JSON.parse(localStorage.getItem(SR)||'[]')}catch(_){return[]}};
const srSave=a=>{try{localStorage.setItem(SR,JSON.stringify(a.slice(0,15)))}catch(_){}};
const wp=()=>{try{return JSON.parse(localStorage.getItem(RP)||'[]')}catch(_){return[]}};
const wq=()=>{try{return JSON.parse(localStorage.getItem(RQ)||'[]')}catch(_){return[]}};
const sp=a=>{try{localStorage.setItem(RP,JSON.stringify(a.slice(0,15)))}catch(_){}};
const sq=a=>{try{localStorage.setItem(RQ,JSON.stringify(a.slice(0,12)))}catch(_){}};
function esc(s){return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
let cur=null;
function parseTrow(row){const img=row.querySelector('.trow-art-wrap img')||row.querySelector('img');const t=row.querySelector('.trow-title');const a=row.querySelector('.trow-artist');const m=img&&/\/vi\/([\w-]{11})\//.exec(img.src);return{vid:m?m[1]:'',title:(t&&t.textContent||'').trim(),artist:(a&&a.textContent||'').split('·')[0].trim(),art:img?img.src:''};}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-action="track"]');if(!b)return;const row=b.closest('.trow');if(!row)return;const t=parseTrow(row);if(!t.vid&&!t.title)return;const list=wp().filter(x=>x.vid!==t.vid||!t.vid);list.unshift({...t,at:Date.now()});cur=t;sp(list);},true);
document.addEventListener('click',e=>{try{const vs=document.getElementById('view-search');if(!vs||vs.hidden)return;const b=e.target.closest&&e.target.closest('[data-action="track"]');if(!b)return;const row=b.closest('.trow');if(!row)return;const t=parseTrow(row);if(!t.title)return;const l=srList().filter(x=>x.title!==t.title);l.unshift({...t,at:Date.now()});srSave(l);}catch(_){}},true);
document.addEventListener('submit',e=>{const f=e.target;if(f&&f.id==='linkForm'){const v=f.querySelector('input');if(v&&v.value)addQ(v.value.trim().slice(0,40));}},true);
function addQ(q){if(!q)return;const a=wq().filter(x=>x!==q);a.unshift(q);sq(a);}
function paint(){try{const vs=document.getElementById('view-search');if(!vs||vs.hidden)return;const body=document.getElementById('searchBody');const inp=document.getElementById('searchInput');if(!body||!inp||inp.value.trim())return;if(!body.querySelector('.aq-idle')){body.innerHTML='';body.insertAdjacentHTML('beforeend','<div class="aq-idle"></div>');}const box=body.querySelector('.aq-idle');const sr=srList();const key=sr.map(x=>x.title).join('|');if(box.dataset.k===key)return;box.dataset.k=key;const rows=[];
sr.slice(0,10).forEach(p=>{rows.push(`<button class="aq-row" data-sr="${esc(p.title)}"><span class="aq-ch"></span><span class="aq-cov">${p.art?`<img src="${esc(p.art)}" alt="">`:''}</span><span class="aq-tx"><b>${esc(p.title)}</b><i>أغنية · ${esc(p.artist||'يوتيوب')}</i></span></button>`);});
const tr=['عمرو دياب','تامر حسني','تامر عاشور','بهاء سلطان','حمو المرشدي','رامي صبري','محمد منير','نانسي عجرم','شيرين'];
box.innerHTML=`<div class="aq-head"><span>ترندينغ</span></div><div class="aq-chips">${tr.map(t=>`<button class="aq-chip" data-q="${t}">${t}</button>`).join('')}</div><div class="aq-head aq-recent"><span>أغاني بحثت عنها</span><button class="aq-clear">مسح</button></div><div class="aq-list">${rows.join('')||'<p class="aq-empty">لسه مفيش حاجة — ابحث وشغّل أغنية وهتلاقيها هنا</p>'}</div>`;
box.querySelectorAll('[data-q]').forEach(b=>b.addEventListener('click',()=>{const v=b.dataset.q;inp.value=v;addQ(v);inp.dispatchEvent(new Event('input',{bubbles:true}));}));
box.querySelectorAll('[data-sr]').forEach(b=>b.addEventListener('click',async()=>{const it=srList().find(x=>x.title===b.dataset.sr);if(!it||!it.vid)return;try{const m=await import('./youtube-stream.js');const st=await m.fetchYouTubeAudioStream(it.vid,{quality:'data',deadlineMs:6000,timeoutMs:2500});if(!st||!st.url)return;const au=document.getElementById('audio');au.src=st.url;au.play();try{navigator.mediaSession.metadata=new MediaMetadata({title:it.title,artist:it.artist||'',album:'SHO-fy',artwork:it.art?[{src:it.art}]:[]});}catch(_){}}catch(_){}}));
const c=box.querySelector('.aq-clear');if(c)c.addEventListener('click',()=>{srSave([]);box.dataset.k='';paint();});
}catch(_){}}
let pt=null;new MutationObserver(()=>{if(pt)return;pt=setTimeout(()=>{pt=null;const inp=document.getElementById('searchInput');if(!inp)return;if(!inp.dataset.aq){inp.dataset.aq='1';inp.placeholder='أغاني، فنانين، كلمات، قوائم...';}if(!inp.value.trim())paint();},220);}).observe(document.body,{childList:true,subtree:true});
setTimeout(()=>{const inp=document.getElementById('searchInput');if(inp&&!inp.value.trim())paint();},600);
(function(){
try{
const st=document.createElement('style');
st.textContent='.aq-idle *{animation:none!important}.tabbar::after{display:none!important}.tabbar{touch-action:none!important}.tabbar .lens{position:absolute;top:5px;bottom:5px;left:0;border-radius:999px;z-index:0;pointer-events:none;background:radial-gradient(60% 55% at 26% 20%,rgba(255,255,255,.9),rgba(255,255,255,.18) 45%,transparent 70%),linear-gradient(180deg,rgba(255,255,255,.34),rgba(255,255,255,.12) 55%,rgba(255,255,255,.22));-webkit-backdrop-filter:blur(18px) saturate(240%) brightness(1.35);backdrop-filter:blur(18px) saturate(240%) brightness(1.35);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.78),0 8px 22px rgba(0,0,0,.5);transition:transform .5s cubic-bezier(.34,1.56,.64,1),width .3s ease;will-change:transform;}';
document.head.appendChild(st);
const bar=document.querySelector('.tabbar');if(!bar)return;
const lens=document.createElement('span');lens.className='lens';bar.insertBefore(lens,bar.firstChild);
const tabs=()=>Array.from(bar.querySelectorAll('.tab'));
function place(el,drag){const br=bar.getBoundingClientRect(),tr=el.getBoundingClientRect();const w=tr.width;lens.style.width=w+'px';lens.style.transform='translate3d('+(tr.left-br.left)+'px,0,0)'+(drag?' scale(1.12,.94)':'');}
function active(){return bar.querySelector('.tab.is-active')||tabs()[0];}
let drag=false,curEl=null;
function nearest(x){const br=bar.getBoundingClientRect();let best=null,bd=1e9;tabs().forEach(t=>{const r=t.getBoundingClientRect(),d=Math.abs(x-(r.left+r.width/2));if(d<bd){bd=d;best=t;}});return best;}
function preview(el){if(curEl===el)return;curEl=el;tabs().forEach(t=>t.classList.toggle('is-active',t===el));place(el,true);}
bar.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;drag=true;const t=nearest(e.touches[0].clientX);if(t)preview(t);},{passive:true});
bar.addEventListener('touchmove',e=>{if(!drag)return;if(e.cancelable)e.preventDefault();lens.style.transition='none';preview(nearest(e.touches[0].clientX));},{passive:false});
bar.addEventListener('touchend',e=>{if(!drag)return;drag=false;lens.style.transition='';const el=curEl||active();place(el,false);go(el);},{passive:true});
bar.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')return;drag=true;curEl=null;const t=nearest(e.clientX);if(t)preview(t);});
bar.addEventListener('pointermove',e=>{if(drag&&e.pointerType!=='touch'){lens.style.transition='none';preview(nearest(e.clientX));}});
bar.addEventListener('pointerup',e=>{if(!drag||e.pointerType==='touch')return;drag=false;lens.style.transition='';const el=curEl||active();place(el,false);go(el);});
function go(el){if(!el)return;const d=el.dataset.tab;tabs().forEach(t=>t.classList.remove('is-active'));el.classList.add('is-active');place(el,false);try{el.click();}catch(_){}setTimeout(()=>{try{const cur=document.querySelector('#view-'+d);if(cur&&(cur.hidden||cur.offsetParent===null)){const fn=window.showTab||window.switchTab;if(typeof fn==='function')fn(d);else{const b=document.querySelector('.tabbar .tab[data-tab="'+d+'"]');if(b&&b!==el)b.click();}}}catch(_){}},20);}
function sync(){const a=active();if(a&&!drag)place(a,false);}
new MutationObserver(sync).observe(bar,{subtree:true,attributes:true,attributeFilter:['class']});
setTimeout(sync,300);setTimeout(sync,1200);
}catch(_){}
})();
})();
