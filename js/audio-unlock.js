(function(){try{
  if(window.__shoAu2)return;window.__shoAu2=1;
  try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch(_){}
  const A=document.getElementById('audio')||document.querySelector('audio');if(!A)return;
  const cache=window.__shoStreamCache||(window.__shoStreamCache={});
  let wantPlay=false;
  function tryPlay(){if(!A.src||A.src==='about:blank')return;try{const p=A.play();if(p&&p.catch)p.catch(()=>{});}catch(_){}}
  A.addEventListener('canplay',()=>{if(wantPlay){tryPlay();}});
  A.addEventListener('loadedmetadata',()=>{if(wantPlay){tryPlay();}});
  A.addEventListener('playing',()=>{wantPlay=true;try{if('mediaSession'in navigator)navigator.mediaSession.playbackState='playing';}catch(_){}});
  A.addEventListener('pause',()=>{try{if(document.hidden)return;if(wantPlay&&A.currentTime<8&&!A.ended){setTimeout(()=>{if(A.paused&&wantPlay)tryPlay();},120);}}catch(_){}});
  ['pointerdown','touchstart','click'].forEach(ev=>document.addEventListener(ev,()=>{try{if(wantPlay&&A.paused&&A.src&&A.src!=='about:blank')setTimeout(tryPlay,30);}catch(_){}},{capture:true,passive:true}));
  document.addEventListener('visibilitychange',()=>{try{if(!document.hidden&&wantPlay&&A.paused)setTimeout(tryPlay,80);}catch(_){}});
  window.__shoPlayTrack=function(vid){if(!vid)return;wantPlay=true;const go=u=>{A.src=u;try{A.load();}catch(_){}try{const p=A.play();if(p&&p.catch)p.catch(()=>{});}catch(_){}try{const st=document.createElement('style');st.id='au-sh';st.textContent='#au-state{position:fixed;bottom:78px;left:10px;z-index:99999;font-size:11px;color:#9f9;background:rgba(0,0,0,.5);padding:2px 6px;border-radius:6px}';document.head.appendChild(st);let e=document.getElementById('au-state');if(!e){e=document.createElement('div');e.id='au-state';document.body.appendChild(e);}e.textContent='▶ تشغيل';setTimeout(()=>{if(e.parentNode)e.parentNode.removeChild(e);},2500);}catch(_){}};
    if(cache[vid])return go(cache[vid]);
    import('./youtube-stream.js').then(m=>m.fetchYouTubeAudioStream(vid,{quality:'data',deadlineMs:8000,timeoutMs:3000})).then(s=>{if(s&&s.url){cache[vid]=s.url;go(s.url);}}).catch(()=>{});};
  const seen={};
  function prefetch(){try{const vs=document.getElementById('view-search');if(!vs||vs.hidden)return;const imgs=vs.querySelectorAll('.trow img');let n=0;imgs.forEach(im=>{if(n>=4)return;const m=/\/vi\/([\w-]{11})\//.exec(im.src||'');if(!m)return;const v=m[1];if(cache[v]||seen[v])return;seen[v]=1;n++;import('./youtube-stream.js').then(mo=>mo.fetchYouTubeAudioStream(v,{quality:'data',deadlineMs:9000,timeoutMs:3500})).then(s=>{if(s&&s.url)cache[v]=s.url;}).catch(()=>{});});}catch(_){}}
  let t=null;new MutationObserver(()=>{if(t)return;t=setTimeout(()=>{t=null;prefetch();},400);}).observe(document.body,{childList:true,subtree:true});
  document.addEventListener('click',e=>{try{const vs=document.getElementById('view-search');if(!vs||vs.hidden)return;const b=e.target.closest&&e.target.closest('[data-action="track"]');if(!b)return;const row=b.closest('.trow');const im=row&&row.querySelector('img');const m=im&&/\/vi\/([\w-]{11})\//.exec(im.src||'');if(m&&cache[m[1]]){A.src=cache[m[1]];wantPlay=true;try{A.play();}catch(_){}}}catch(_){}},true);
  const LT='nagham:last_track:v1';let lastT=0;
  A.addEventListener('timeupdate',()=>{try{if(Date.now()-lastT<4000||!A.duration||A.currentTime<1)return;lastT=Date.now();const ms=navigator.mediaSession&&navigator.mediaSession.metadata;const t=document.getElementById('miniTitle')||document.querySelector('.mini-title');const ar=document.getElementById('miniArtist')||document.querySelector('.mini-artist');localStorage.setItem(LT,JSON.stringify({title:(ms&&ms.title)||(t&&t.textContent)||'',artist:(ms&&ms.artist)||(ar&&ar.textContent)||'',art:(ms&&ms.artwork&&ms.artwork[0]&&ms.artwork[0].src)||'',vid:A.dataset.vid||'',pos:A.currentTime,at:Date.now()}));}catch(_){}});
}catch(_){}})();
