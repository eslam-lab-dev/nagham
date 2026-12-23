(function(){try{
  if(window.__shoUnlock)return;window.__shoUnlock=1;
  try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch(_){}
  const A=document.getElementById('audio')||document.querySelector('audio');
  if(!A)return;
  let unlocked=false;
  const silent='data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA==';
  function unlock(){
    try{
      if(unlocked)return;
      if(A.src&&A.src.indexOf('data:audio')!==0)return;
      A.muted=true;A.src=silent;const p=A.play();if(p&&p.then)p.then(()=>{if(A.src===silent||A.src.indexOf('data:audio')===0){A.pause();A.currentTime=0;}A.muted=false;unlocked=true;}).catch(()=>{A.muted=false;});
    }catch(_){}
  }
  ['pointerdown','touchstart','click','keydown'].forEach(ev=>document.addEventListener(ev,unlock,{capture:true,passive:true,once:true}));
  if(!window.__shoPauseHook){
    window.__shoPauseHook=1;
    const op=HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause=function(){
      try{if(this===A&&document.hidden&&!window.__shoUserPaused)return;}catch(_){}
      return op.apply(this,arguments);
    };
    const opPlay=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      const r=opPlay.apply(this,arguments);
      if(this===A&&r&&r.catch)r.catch(()=>{try{if(this.paused&&!document.hidden){setTimeout(()=>{opPlay.call(this).catch(()=>{});},350);}}catch(_){}});
      return r;
    };
    let retryT=null;
    A.addEventListener('pause',()=>{try{if(!A.src||A.src.indexOf('data:audio')===0)return;if(document.hidden)return;if(window.__shoUserPaused)return;if(A.currentTime<8&&!A.ended){clearTimeout(retryT);retryT=setTimeout(()=>{try{if(A.paused&&!window.__shoUserPaused){const pr=opPlay.call(A);if(pr&&pr.catch)pr.catch(()=>{setTimeout(()=>{try{if(A.paused&&!window.__shoUserPaused)opPlay.call(A).catch(()=>{});}catch(_){}},500);});}}catch(_){}},120);}}catch(_){}});
  }
  document.addEventListener('visibilitychange',()=>{
    try{
      if(document.hidden)return;
      if(A&&A.paused&&!window.__shoUserPaused&&A.src&&A.currentTime>0){const p=A.play();if(p&&p.catch)p.catch(()=>{});}
    }catch(_){}
  });
  A.addEventListener('play',()=>{try{if('mediaSession'in navigator)navigator.mediaSession.playbackState='playing';}catch(_){}});
  A.addEventListener('pause',()=>{try{if('mediaSession'in navigator)navigator.mediaSession.playbackState='paused';}catch(_){}});
  setInterval(()=>{try{if(A&&!A.paused&&'mediaSession'in navigator&&navigator.mediaSession.playbackState!=='playing')navigator.mediaSession.playbackState='playing';}catch(_){}},2000);
  const LT='nagham:last_track:v1';
  let lastT=0;
  A.addEventListener('timeupdate',()=>{try{if(Date.now()-lastT<4000||!A.duration||A.currentTime<1)return;lastT=Date.now();const ms=navigator.mediaSession&&navigator.mediaSession.metadata;const m=document.getElementById('miniArt')||document.querySelector('.mini img');const t=document.getElementById('miniTitle')||document.querySelector('.mini-title');const ar=document.getElementById('miniArtist')||document.querySelector('.mini-artist');localStorage.setItem(LT,JSON.stringify({title:(ms&&ms.title)||(t&&t.textContent)||'',artist:(ms&&ms.artist)||(ar&&ar.textContent)||'',art:(m&&m.src)||((ms&&ms.artwork&&ms.artwork[0]&&ms.artwork[0].src)||''),vid:A.dataset.vid||'',pos:A.currentTime,at:Date.now()}));}catch(_){}});
  function restoreLast(){try{const d=JSON.parse(localStorage.getItem(LT)||'null');if(!d||!d.title)return;const m=document.getElementById('miniArt')||document.querySelector('.mini img');const t=document.getElementById('miniTitle')||document.querySelector('.mini-title');const ar=document.getElementById('miniArtist')||document.querySelector('.mini-artist');if(t)t.textContent=d.title;if(ar)ar.textContent=d.artist||'';if(m&&d.art)m.src=d.art;const mini=document.querySelector('.mini');if(mini)mini.classList.remove('hidden');try{navigator.mediaSession.metadata=new MediaMetadata({title:d.title,artist:d.artist||'',album:'SHO-fy',artwork:d.art?[{src:d.art}]:[]});navigator.mediaSession.playbackState='paused';}catch(_){}const pb=document.getElementById('miniPlay')||document.querySelector('.mini-play');if(pb){pb.onclick=async()=>{try{const vid=d.vid;if(!vid)return;const mod=await import('./youtube-stream.js');const st=await mod.fetchYouTubeAudioStream(vid,{quality:'data',deadlineMs:7000,timeoutMs:3000});if(st&&st.url){A.src=st.url;A.currentTime=d.pos||0;A.play();}}catch(_){}};}}catch(_){}}
  setTimeout(restoreLast,1500);setTimeout(restoreLast,3500);
}catch(_){}})();
