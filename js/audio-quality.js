/* audio quality helpers */
(function(){
try{
function getS(){try{return JSON.parse(localStorage.getItem('nagham:settings:v1')||'{}')}catch(_){return{}}}
function setS(o){try{localStorage.setItem('nagham:settings:v1',JSON.stringify(Object.assign(getS(),o)));}catch(_){}}
function currentQuality(){const s=getS();return s.dataSaver?'data':(s.quality==='low'?'data':(s.quality==='medium'?'balanced':(s.quality||'high')));}
function init8d(){try{const a=document.getElementById('audio');if(!a||window.__n8dAudio===a)return;if(!window.__n8dCtx){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;const ctx=new AC();const src=ctx.createMediaElementSource(a);if(!ctx.createStereoPanner){return;}const pan=ctx.createStereoPanner();src.connect(pan);pan.connect(ctx.destination);const lfo=ctx.createOscillator();lfo.frequency.value=.35;const g=ctx.createGain();g.gain.value=.85;lfo.connect(g);g.connect(pan.pan);lfo.start();window.__n8dCtx=ctx;window.__n8dPan=pan;window.__n8dAudio=a;}if(window.__n8dCtx.state==='suspended')window.__n8dCtx.resume();}catch(_){}}
function off8d(){try{if(window.__n8dPan)window.__n8dPan.pan.value=0;}catch(_){}}
['pointerdown','touchstart','keydown'].forEach(t=>document.addEventListener(t,()=>{try{if(getS().s8d)init8d();}catch(_){}},{passive:true,capture:true}));
window.NAudio={getS,setS,currentQuality,init8d,off8d};
const a=document.getElementById('audio');if(a)a.addEventListener('play',()=>{if(getS().s8d)init8d();else off8d();});
}catch(_){}
})();
