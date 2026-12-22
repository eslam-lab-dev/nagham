// js/fixes.js — drag-to-close sheet, artist photos, design css, SoundCloud removal.
function ensureRedesign(){ try{ if(document.getElementById('rd-css')) return; const l=document.createElement('link'); l.id='rd-css'; l.rel='stylesheet'; l.href='./js/ui-redesign.css'; document.head.appendChild(l); }catch(_){} }
function killSoundCloud(){
  try{ localStorage.setItem('nagham:home:v4', JSON.stringify({at:0, sc:[]})); }catch(_){}
  if(!window.__scBlocked){ window.__scBlocked=1;
    const of=window.fetch; if(typeof of==='function'){
      window.fetch=function(input, init){ const u=String((input&&input.url)||input||''); if(/soundcloud/i.test(u)) return Promise.reject(new Error('blocked')); return of.apply(this, arguments); };
    }
    const scan=()=>{ try{
      document.querySelectorAll('#view-home section, #view-search .results-block, #searchBody section').forEach((sec)=>{ if((sec.textContent||'').includes('ساوند كلاود')) sec.remove(); });
      document.querySelectorAll('.set-block').forEach((b)=>{ if((b.textContent||'').includes('ساوند كلاود')) b.remove(); });
      const w=document.createTreeWalker(document.getElementById('app')||document.body, NodeFilter.SHOW_TEXT);
      const hits=[]; while(w.nextNode()){ if((w.currentNode.nodeValue||'').includes('ساوند كلاود')) hits.push(w.currentNode); }
      hits.forEach((n)=>{ n.nodeValue=(n.nodeValue||'').replace(/ساوند كلاود/g,'').replace(/\s·\s·/g,' · '); });
    }catch(_){} };
    scan();
    new MutationObserver(scan).observe(document.body,{childList:true,subtree:true,characterData:true});
    const lf=document.getElementById('linkForm');
    if(lf){ lf.addEventListener('submit',(e)=>{ const inp=document.getElementById('linkInput'); const v=inp?inp.value.trim():''; if(/soundcloud/i.test(v)){ e.preventDefault(); e.stopImmediatePropagation(); const er=document.getElementById('linkError'); if(er){ er.textContent='يوتيوب بس — الصق رابط يوتيوب'; er.hidden=false; } } },true); }
  }
}
function bindDrag() {
  const np = document.getElementById('nowPlaying');
  if (!np || np.dataset.dragBound) return;
  np.dataset.dragBound = '1';
  const inner = np.querySelector('.np-inner');
  const zones = [document.getElementById('npGrab'), np.querySelector('.np-top'), np.querySelector('.np-label')].filter(Boolean);
  let active = false, startY = 0, lastY = 0, lastT = 0, velocity = 0, curY = 0;
  const isControl = (t) => !!(t && t.closest && t.closest('button, input, a, select, textarea'));
  const paint = (dy) => { np.style.transform = dy > 0 ? `translate3d(0, ${dy}px, 0)` : ''; if (inner) { inner.style.transform = dy > 0 ? `scale(${1 - Math.min(dy / 700, 0.14)})` : ''; inner.style.opacity = dy > 0 ? String(Math.max(0.35, 1 - dy / 620)) : ''; } };
  const begin = (y) => { active = true; startY = lastY = y; lastT = Date.now(); velocity = 0; curY = 0; np.classList.add('dragging'); };
  const move = (y, ev) => { if (!active) return; const now = Date.now(); const dt = Math.max(1, now - lastT); velocity = (y - lastY) / dt; lastY = y; lastT = now; curY = Math.max(0, y - startY); if (curY > 0 && ev && ev.cancelable && typeof ev.preventDefault === 'function') ev.preventDefault(); paint(curY); };
  const collapse = () => { np.style.transform = 'translate3d(0, 100%, 0)'; if (inner) { inner.style.transform = 'scale(0.92)'; inner.style.opacity = '0.2'; } np.classList.remove('is-open'); document.body.style.overflow = ''; setTimeout(() => { np.style.transform = ''; if (inner) { inner.style.transform = ''; inner.style.opacity = ''; } if (!np.classList.contains('is-open')) np.hidden = true; }, 320); };
  const finish = () => { if (!active) return; active = false; np.classList.remove('dragging'); if (curY > 110 || (curY > 28 && velocity > 0.5)) collapse(); else paint(0); curY = 0; };
  zones.forEach((zone) => {
    zone.addEventListener('touchstart', (e) => { if (isControl(e.target) || e.touches.length !== 1) return; begin(e.touches[0].clientY); }, { passive: true });
    zone.addEventListener('touchmove', (e) => { if (!active || e.touches.length !== 1) return; move(e.touches[0].clientY, e); }, { passive: false });
    zone.addEventListener('touchend', finish, { passive: true });
    zone.addEventListener('touchcancel', finish, { passive: true });
    zone.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.button !== 0 || isControl(e.target)) return; try { zone.setPointerCapture(e.pointerId); } catch (_) {} begin(e.clientY); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') move(e.clientY, e); });
    zone.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') finish(); });
    zone.addEventListener('pointercancel', (e) => { if (e.pointerType !== 'touch') finish(); });
  });
}
async function fillArtistPhotos() {
  try {
    const mod = await import('./artists.js');
    const list = mod.FEATURED_ARTISTS || [];
    for (const a of list) {
      const cards = Array.from(document.querySelectorAll(`.favcard[data-id="${a.id}"], .ob-card[data-id="${a.id}"]`));
      const need = cards.filter((c) => !c.querySelector('img'));
      if (!need.length) continue;
      const url = await mod.artistArtwork(a.query || a.name).catch(() => '');
      if (!url) continue;
      need.forEach((card) => { const box = card.querySelector('.favcard-art') || card.querySelector('.ob-art'); if (!box) return; const ph = box.querySelector('.art-ph'); const img = document.createElement('img'); img.src = url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.dataset.artFallback = '1'; if (ph) ph.replaceWith(img); else box.insertBefore(img, box.firstChild); });
      await new Promise((r) => setTimeout(r, 60));
    }
  } catch (_) {}
}
function cleanup() { const body = document.getElementById('sheetBody'); if (!body) return; body.querySelectorAll('.set-block').forEach((blk) => { const t = blk.textContent || ''; if (t.includes('ساوند كلاود') && t.includes('جودة')) blk.remove(); else if (t.includes('ساوند كلاود')) blk.querySelectorAll('p').forEach((p) => { p.textContent = (p.textContent || '').replace(/\s*·?\s*ساوند كلاود\s*·?/g, ' · '); }); }); }
function start() { ensureRedesign(); killSoundCloud(); bindDrag(); const sheet = document.getElementById('sheetBody'); if (sheet) new MutationObserver(cleanup).observe(sheet, { childList: true, subtree: true }); document.querySelectorAll('.seg').forEach((el) => el.remove()); fillArtistPhotos(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
setTimeout(start, 400);
setTimeout(fillArtistPhotos, 2500);
