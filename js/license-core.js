(function(g){
const SECRET='SHO-fy::license::v1::'+(g.__LSECRET||'sho-2026');
function h(s){let a=2166136261;for(let i=0;i<s.length;i++){a^=s.charCodeAt(i);a=Math.imul(a,16777619);}let b=5381;for(let i=s.length-1;i>=0;i--){b=((b<<5)+b)^s.charCodeAt(i);}return (a>>>0).toString(36)+(b>>>0).toString(36);}
g.ShoLicense={
 make(days,now){const exp=Math.floor(((now||Date.now())+days*864e5)/1000);const body='SF'+days+'X'+exp.toString(36);return body+'-'+h(body+SECRET).toUpperCase();},
 parse(code){try{const c=String(code||'').trim().toUpperCase();const p=c.split('-');if(p.length!==2)return null;const m=/^SF(\d+)X([0-9A-Z]+)$/.exec(p[0]);if(!m)return null;if(h(p[0]+SECRET).toUpperCase()!==p[1])return null;const days=+m[1],exp=parseInt(m[2],36)*1000;return{days,exp,valid:exp>Date.now()};}catch(_){return null;}},
 check(code){const r=this.parse(code);return !!(r&&r.valid);},
 status(){try{const s=JSON.parse(localStorage.getItem('nagham:license:v1')||'null');if(!s)return{code:'',exp:0,state:'none'};const ok=this.parse(s.code);if(!ok)return{code:s.code,exp:0,state:'invalid'};return{code:s.code,exp:ok.exp,state:ok.exp>Date.now()?'active':'expired'};}catch(_){return{code:'',exp:0,state:'none'};}},
 activate(code){const r=this.parse(code);if(!r)return{ok:false,msg:'الكود مش صحيح'};if(!r.valid)return{ok:false,msg:'الكود منتهي'};try{localStorage.setItem('nagham:license:v1',JSON.stringify({code:String(code).trim().toUpperCase(),exp:r.exp,at:Date.now()}));}catch(_){}return{ok:true,days:r.days,exp:r.exp};}
};
})(window);
