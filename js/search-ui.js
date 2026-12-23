(function(){
const RP='nagham:recent_played:v1',RQ='nagham:recent_q:v1';
const wp=()=>{try{return JSON.parse(localStorage.getItem(RP)||'[]')}catch(_){return[]}};
const wq=()=>{try{return JSON.parse(localStorage.getItem(RQ)||'[]')}catch(_){return[]}};
const sp=a=>{try{localStorage.setItem(RP,JSON.stringify(a.slice(0,15)))}catch(_){}};
const sq=a=>{try{localStorage.setItem(RQ,JSON.stringify(a.slice(0,12)))}catch(_){}};
function esc(s){return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
let cur=null;
function parseTrow(row){const img=row.querySelector('.trow-art-wrap img');const t=row.querySelector('.trow-title');const a=row.querySelector('.trow-artist');const m=img&&/\/vi\/([\w-]{11})\//.exec(img.src);return{vid:m?m[1]:'',title:(t&&t.textContent||'').trim(),artist:(a&&a.textContent||'').split('·')[0].trim(),art:img?img.src:''};}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-action="track"]');if(!b)return;const row=b.closest('.trow');if(!row)return;const t=parseTrow(row);if(!t.vid&&!t.title)return;const list=wp().filter(x=>x.vid!==t.vid||!t.vid);list.unshift({...t,at:Date.now()});cur=t;sp(list);setTimeout(paint,120);},true);
function addQ(q){if(!q)return;const a=wq().filter(x=>x!==q);a.unshift(q);sq(a);}
async function replay(vid){try{if(!vid)return;const m=await import('./youtube-stream.js');const s=await m.fetchYouTubeAudioStream(vid,{quality:'data',deadlineMs:6500,timeoutMs:2500});if(!s||!s.url)return;const a=document.getElementById('audio');a.src=s.url;a.play();const t=wp().find(x=>x.vid===vid)||cur;if(t){try{navigator.mediaSession.metadata=new MediaMetadata({title:t.title||'',artist:t.artist||'',album:'SHO-fy',artwork:t.art?[{src:t.art}]:[]});navigator.mediaSession.playbackState='playing';}catch(_){}}}catch(_){}}
function paint(){try{const body=document.getElementById('searchBody');const inp=document.getElementById('searchInput');if(!body||!inp||inp.value.trim())return;if(document.getElementById('np')&&!document.getElementById('nowPlaying').hidden)return;let box=body.querySelector('.aq-idle');if(!box){body.innerHTML='<div class="aq-idle"></div>';box=body.querySelector('.aq-idle');}const qs=wq(),played=wp(),rows=[];
played.slice(0,8).forEach(p=>{rows.push('<button class="aq-row" data-vid="'+esc(p.vid)+'"><span class="aq-ch"></span><span class="aq-cov">'+(p.art?'<img src="'+esc(p.art)+'" alt="">':'')+'</span><span class="aq-tx"><b>'+esc(p.title)+'</b><i>أغنية · '+esc(p.artist||'يوتيوب')+'</i></span></button>');});
qs.slice(0,5).forEach(q=>{rows.push('<button class="aq-row" data-q="'+esc(q)+'"><span class="aq-ch"></span><span class="aq-tx"><b>'+esc(q)+'</b><i>بحث · ابحث تاني</i></span></button>');});
const tr=['عمرو دياب','تامر حسني','تامر عاشور','بهاء سلطان','حمو المرشدي','رامي صبري','محمد منير','نانسي عجرم','شيرين'];
box.innerHTML='<div class="aq-head"><span>ترندينغ</span></div><div class="aq-chips">'+tr.map(t=>'<button class="aq-chip" data-q="'+t+'">'+t+'</button>').join('')+'</div><div class="aq-head aq-recent"><span>عمليات البحث الأخيرة</span><button class="aq-clear">مسح</button></div><div class="aq-list">'+(rows.join('')||'<p class="aq-empty">لسه مفيش حاجة — ابحث وشغّل أغنية وهتلاقيها هنا</p>')+'</div>';
box.querySelectorAll('[data-q]').forEach(b=>b.addEventListener('click',()=>{const v=b.dataset.q;inp.value=v;addQ(v);inp.dispatchEvent(new Event('input',{bubbles:true}));}));
box.querySelectorAll('[data-vid]').forEach(b=>b.addEventListener('click',()=>replay(b.dataset.vid)));
const c=box.querySelector('.aq-clear');if(c)c.addEventListener('click',()=>{sp([]);sq([]);paint();});
}catch(_){}}
const mo=new MutationObserver(()=>{const inp=document.getElementById('searchInput');if(!inp)return;if(!inp.dataset.aq){inp.dataset.aq='1';inp.placeholder='أغاني، فنانين، كلمات، قوائم...';inp.addEventListener('input',()=>{if(inp.value.trim())addQ(inp.value.trim().slice(0,40));});}if(!inp.value.trim())paint();});
mo.observe(document.body,{childList:true,subtree:true});
setTimeout(()=>{const inp=document.getElementById('searchInput');if(inp){inp.placeholder='أغاني، فنانين، كلمات، قوائم...';if(!inp.value.trim())paint();}},700);
})();
