(function(){
const RP='nagham:recent_played:v1',RQ='nagham:recent_q:v1';
const art=id=>id?'https://i.ytimg.com/vi/'+id+'/mqdefault.jpg':'';
const wp=()=>{try{return JSON.parse(localStorage.getItem(RP)||'[]')}catch(_){return[]}};
const wq=()=>{try{return JSON.parse(localStorage.getItem(RQ)||'[]')}catch(_){return[]}};
const sp=a=>{try{localStorage.setItem(RP,JSON.stringify(a.slice(0,15)))}catch(_){}};
const sq=a=>{try{localStorage.setItem(RQ,JSON.stringify(a.slice(0,12)))}catch(_){}};
function esc(s){return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
let cur=null;
function parseTrow(row){const img=row.querySelector('.trow-art-wrap img');const t=row.querySelector('.trow-title');const a=row.querySelector('.trow-artist');const m=img&&/\/vi\/([\w-]{11})\//.exec(img.src);return{vid:m?m[1]:'',title:(t&&t.textContent||'').trim(),artist:(a&&a.textContent||'').split('·')[0].trim(),art:img?img.src:''};}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-action="track"]');if(!b)return;const row=b.closest('.trow');if(!row)return;const t=parseTrow(row);if(!t.vid&&!t.title)return;const list=wp().filter(x=>x.vid!==t.vid||!t.vid);list.unshift({...t,at:Date.now()});cur=t;sp(list);setTimeout(paint,80);},true);
document.addEventListener('submit',e=>{const f=e.target;if(f&&f.id==='linkForm'){const v=f.querySelector('input');if(v&&v.value)addQ(v.value.trim().slice(0,40));}},true);
function addQ(q){if(!q)return;const a=wq().filter(x=>x!==q);a.unshift(q);sq(a);}
async function replay(vid){try{if(!vid)return;const m=await import('./youtube-stream.js');const s=await m.fetchYouTubeAudioStream(vid,{quality:'data',deadlineMs:6000,timeoutMs:2500});if(!s||!s.url)return;const a=document.getElementById('audio');a.src=s.url;a.play();const t=wp().find(x=>x.vid===vid)||cur;if(t){try{navigator.mediaSession.metadata=new MediaMetadata({title:t.title||'',artist:t.artist||'',album:'SHO-fy',artwork:t.art?[{src:t.art}]:[]});}catch(_){}}}catch(_){}}
function paint(){try{const vs=document.getElementById('view-search');if(!vs||vs.hidden)return;const body=document.getElementById('searchBody');const inp=document.getElementById('searchInput');if(!body||!inp||inp.value.trim())return;if(!body.querySelector('.aq-idle')){body.innerHTML='';body.insertAdjacentHTML('beforeend','<div class="aq-idle"></div>');}const box=body.querySelector('.aq-idle');const qs=wq();const played=wp();const rows=[];
played.slice(0,8).forEach(p=>{rows.push(`<button class="aq-row" data-vid="${p.vid}"><span class="aq-ch"></span><span class="aq-cov">${p.art?`<img src="${esc(p.art)}" alt="">`:''}</span><span class="aq-tx"><b>${esc(p.title)}</b><i>أغنية · ${esc(p.artist||'يوتيوب')}</i></span></button>`);});
if(!rows.length)qs.slice(0,8).forEach(q=>{rows.push(`<button class="aq-row" data-q="${esc(q)}"><span class="aq-ch"></span><span class="aq-tx"><b>${esc(q)}</b><i>بحث</i></span></button>`);});
const tr=['عمرو دياب','تامر حسني','تامر عاشور','بهاء سلطان','حمو المرشدي','رامي صبري','محمد منير','نانسي عجرم','شيرين'];
box.innerHTML=`<div class="aq-head"><span>ترندينغ</span></div><div class="aq-chips">${tr.map(t=>`<button class="aq-chip" data-q="${t}">${t}</button>`).join('')}</div><div class="aq-head aq-recent"><span>عمليات البحث الأخيرة</span><button class="aq-clear">مسح</button></div><div class="aq-list">${rows.join('')||'<p class="aq-empty">لسه مفيش حاجة — ابحث وشغّل أغنية وهتلاقيها هنا</p>'}</div>`;
box.querySelectorAll('[data-q]').forEach(b=>b.addEventListener('click',()=>{const v=b.dataset.q;inp.value=v;addQ(v);inp.dispatchEvent(new Event('input',{bubbles:true}));}));
box.querySelectorAll('[data-vid]').forEach(b=>b.addEventListener('click',()=>replay(b.dataset.vid)));
const c=box.querySelector('.aq-clear');if(c)c.addEventListener('click',()=>{sp([]);sq([]);paint();});
}catch(_){}}
let pt=null;const mo=new MutationObserver(()=>{if(pt)return;pt=setTimeout(()=>{pt=null;const inp=document.getElementById('searchInput');const body=document.getElementById('searchBody');if(!inp)return;if(!inp.dataset.aq){inp.dataset.aq='1';inp.placeholder='أغاني، فنانين، كلمات، قوائم...';inp.addEventListener('input',()=>{if(inp.value.trim())addQ(inp.value.trim().slice(0,40));});}
if(!inp.value.trim())paint();},200);});
mo.observe(document.body,{childList:true,subtree:true});
setTimeout(()=>{const inp=document.getElementById('searchInput');if(inp){inp.placeholder='أغاني، فنانين، كلمات، قوائم...';if(!inp.value.trim())paint();}},600);

(function(){
try{
const st=document.createElement('style');
st.textContent='.tabbar::after{display:none!important}.tabbar{touch-action:none!important}.tabbar .lens{position:absolute;top:5px;bottom:5px;left:0;border-radius:999px;z-index:0;pointer-events:none;background:radial-gradient(60% 55% at 26% 20%,rgba(255,255,255,.9),rgba(255,255,255,.18) 45%,transparent 70%),conic-gradient(from 200deg,rgba(120,220,255,.3),rgba(255,120,220,.28),rgba(255,230,120,.26),rgba(120,255,190,.28),rgba(120,220,255,.3)),linear-gradient(180deg,rgba(255,255,255,.34),rgba(255,255,255,.12) 55%,rgba(255,255,255,.22));-webkit-backdrop-filter:blur(18px) saturate(240%) brightness(1.35);backdrop-filter:blur(18px) saturate(240%) brightness(1.35);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.78),inset 0 2px 2px rgba(255,255,255,.95),inset 2px 2px 6px rgba(150,225,255,.5),inset -2px -2px 6px rgba(255,150,225,.45),0 0 0 1px rgba(255,255,255,.28),0 8px 22px rgba(0,0,0,.5),0 0 30px rgba(255,255,255,.22);transition:transform .5s cubic-bezier(.34,1.56,.64,1),width .3s ease;will-change:transform;pointer-events:none;}html[data-theme="glass"] .tabbar .lens{background:radial-gradient(60% 55% at 26% 20%,#fff,rgba(255,255,255,.35) 45%,transparent 72%),conic-gradient(from 200deg,rgba(150,200,255,.35),rgba(255,180,230,.32),rgba(255,235,160,.3),rgba(160,255,210,.3),rgba(150,200,255,.35)),linear-gradient(180deg,rgba(255,255,255,.9),rgba(255,255,255,.6) 55%,rgba(255,255,255,.8));}';
document.head.appendChild(st);
const bar=document.querySelector('.tabbar');if(!bar)return;
const lens=document.createElement('span');lens.className='lens';bar.insertBefore(lens,bar.firstChild);
const tabs=()=>Array.from(bar.querySelectorAll('.tab'));
function place(el,drag){const br=bar.getBoundingClientRect(),tr=el.getBoundingClientRect();const w=tr.width;lens.style.width=w+'px';lens.style.transform='translate3d('+(tr.left-br.left)+'px,0,0)'+(drag?' scale(1.12,.94)':'');}
function active(){return bar.querySelector('.tab.is-active')||tabs()[0];}
let drag=false,moved=false,curEl=null;
function nearest(x){const br=bar.getBoundingClientRect();let best=null,bd=1e9;tabs().forEach(t=>{const r=t.getBoundingClientRect(),d=Math.abs(x-(r.left+r.width/2));if(d<bd){bd=d;best=t;}});return best;}
function preview(el){if(curEl===el)return;curEl=el;tabs().forEach(t=>t.classList.toggle('is-active',t===el));place(el,true);}
function move(x,ev){if(!drag)return;if(ev&&ev.cancelable)ev.preventDefault();moved=true;lens.style.transition='none';preview(nearest(x));}
bar.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;drag=true;moved=false;const x=e.touches[0].clientX;const t=nearest(x);if(t)preview(t);},{passive:true});
bar.addEventListener('touchmove',e=>{if(!drag)return;move(e.touches[0].clientX,e);},{passive:false});
bar.addEventListener('touchend',e=>{if(!drag)return;drag=false;lens.style.transition='';const el=curEl||active();lens.style.transform=lens.style.transform.replace(/ scale\([^)]*\)/,'');place(el,false);if(moved){go(el);}},{passive:true});
bar.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')return;drag=true;moved=false;curEl=null;const t=nearest(e.clientX);if(t)preview(t);});
bar.addEventListener('pointermove',e=>{if(drag&&e.pointerType!=='touch')move(e.clientX,e);});
bar.addEventListener('pointerup',e=>{if(!drag||e.pointerType==='touch')return;drag=false;lens.style.transition='';const el=curEl||active();place(el,false);if(moved){go(el);}});
function go(el){if(!el)return;tabs().forEach(t=>t.classList.remove('is-active'));el.classList.add('is-active');place(el,false);try{el.click();}catch(_){}try{const d=el.dataset.tab;const cur=document.querySelector('#view-'+d);if(cur&&(cur.hidden||cur.offsetParent===null)){const fn=window.showTab||window.switchTab;if(typeof fn==='function')fn(d);else{const b=document.querySelector('.tabbar .tab[data-tab="'+d+'"]');if(b)b.click();}}}catch(_){}}
function sync(){const a=active();if(a&&!drag)place(a,false);}
new MutationObserver(sync).observe(bar,{subtree:true,attributes:true,attributeFilter:['class']});
setTimeout(sync,300);setTimeout(sync,1200);
}catch(_){}
})();
})();
(function(){try{function cl(){try{var h=document.getElementById('view-home');if(!h)return;var st=Array.from(h.querySelectorAll('section')).find(function(x){return (x.textContent||'').indexOf('بنجهز أغانيك')>=0;});if(!st)return;st.innerHTML='<div class="section-head"><h2>لك</h2><span class="section-sub">مفيش أغاني جاهزة دلوقتي</span></div><button class="btn-primary" id="rdRetry" style="margin-top:8px">جرّب تاني</button>';var b=document.getElementById('rdRetry');if(b)b.addEventListener('click',function(){location.reload();});}catch(_){}}setTimeout(cl,2400);setTimeout(cl,5500);var of=window.fetch;window.fetch=function(i,n){try{var c=new AbortController();n=Object.assign({},n||{});if(!n.signal)n.signal=c.signal;var t=setTimeout(function(){try{c.abort();}catch(_){}},4500);return of.call(window,i,n).then(function(r){clearTimeout(t);return r;},function(e){clearTimeout(t);throw e;});}catch(_){return of.call(window,i,n);}};}catch(_){}})();
