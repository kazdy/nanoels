// What a finger does, the same on every drawing and on every number: tap, pull, two fingers = bigger and moved, two taps = the whole part, a row pulled
// aside = gone. Nothing here knows what a part is, and nothing here can move the machine.
import { HOLD } from '../ui.js';
const SLOP = 8, TWICE = 320, PX = 9;                               // px before a tap is a pull, ms for two taps, px for one step of a number

// on: { size(id) tap on a size, number(id) -> what pullNumber() wants, or null, grab(place) -> { move({dz, dr}, place), end(moved), tap() } or null,
//       hold(place) -> true when something was held for a moment (it opens), tap(place), twice() after two taps (the first one was a tap already) }. place = { z, r, px, py }
export function gestures(view, on = {}) {
  const cv = view.cv, F = new Map(); let one = null, two = null, last = null, wait = 0; cv.style.touchAction = 'none';
  const at = (e) => { const q = cv.getBoundingClientRect(); return [(e.clientX - q.left) * view.w / q.width, (e.clientY - q.top) * view.h / q.height]; }, place = (x, y) => ({ z: view.toZ(x), r: view.toR(y), px: x, py: y });
  const drop = (moved) => { const q = one; clearTimeout(wait); one = null; view.still = false; if (q && q.held && q.held.end) q.held.end(moved); if (q && q.num) q.num.end(moved); if (q) view.touch(); };
  cv.addEventListener('pointerdown', (e) => {
    if (e.button || view.s.view === '3d') return; const [x, y] = at(e); F.set(e.pointerId, [x, y]); try { cv.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ }
    if (F.size === 2) { drop(!!(one && one.moved)); const [a, b] = [...F.values()]; two = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; last = null; return; } if (F.size > 2) return;
    const tag = view.tagAt(x, y); one = { id: e.pointerId, x, y, moved: false, tag, q: place(x, y), num: null, held: null }; if (!tag && on.grab && y > view.oy - 24 && y < view.h - view.botBand + 12) one.held = on.grab(one.q); if (!tag) one.tag = view.tagAt(x, y, 8);      // beside a size: a pull takes the line, a tap is meant for the size
    if (on.hold && !tag) wait = setTimeout(() => { const q = one; if (q && !q.moved && on.hold(q.q)) { drop(false); last = null; if (navigator.vibrate) navigator.vibrate(15); } }, HOLD);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!F.has(e.pointerId)) return; const [x, y] = at(e); F.set(e.pointerId, [x, y]);
    if (two && F.size >= 2) { const [a, b] = [...F.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2; view.panBy(cx - two.x, cy - two.y); if (two.d > 20 && d > 20) view.zoomBy(d / two.d, cx, cy); two = { d, x: cx, y: cy }; return; }
    if (!one || one.id !== e.pointerId) return; if (!one.moved) { if (Math.hypot(x - one.x, y - one.y) < SLOP) return; one.moved = true; one.lx = one.x; one.ly = one.y; if (one.held) view.still = true; else if (one.tag && one.tag.state !== 'read' && on.number) { const N = on.number(one.tag.id); one.num = N && follow(N); view.still = !!one.num; } }
    if (one.held) one.held.move({ dz: (one.x - x) / view.k, dr: (y - one.y) / view.k }, place(x, y)); else if (one.num) one.num.move(x - one.x); else if (view.free) view.panBy(x - one.lx, y - one.ly); one.lx = x; one.ly = y;
  });
  const up = (e, gone) => {
    if (!F.delete(e.pointerId)) return; if (two) { if (F.size < 2) { two = null; one = null; } return; } const q = one; if (!q || q.id !== e.pointerId) return; drop(q.moved); if (gone || q.moved) { last = null; return; }
    const now = performance.now(), twice = !q.tag && last && now - last.t < TWICE && Math.hypot(q.x - last.x, q.y - last.y) < 30; last = twice || q.tag ? null : { t: now, x: q.x, y: q.y }; if (twice && (view.free || view.s.scale)) { view.whole(); if (on.twice) on.twice(); return; }
    if (q.tag) { if (q.tag.state !== 'read' && on.size) on.size(q.tag.id); } else if (on.tap) on.tap(q.q);
  };
  cv.addEventListener('pointerup', (e) => up(e, false)); cv.addEventListener('pointercancel', (e) => up(e, true));
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); if (e.ctrlKey || !e.shiftKey && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) view.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), x, y); else view.panBy(-e.deltaX, -e.deltaY); }, { passive: false });      // the mockup on a computer
}

// A number under a finger: to the right it grows, to the left it gets smaller; the farther, the bigger the steps.
// N = { value, step (0.1), min, max, set(v) -> false when it cannot be, end(moved) }
function follow(N) {
  let was = N.value; const step = N.step || 0.1, val = (dx) => { const n = Math.trunc(dx / PX), a = Math.abs(n), k = a <= 10 ? a : a <= 20 ? 10 + (a - 10) * 5 : 60 + (a - 20) * 10, v = Math.round(N.value / step) * step + Math.sign(n) * k * step; return n ? Math.max(N.min ?? -Infinity, Math.min(N.max ?? Infinity, Math.round(v * 1e4) / 1e4)) : N.value; };
  return { move(dx) { const v = val(dx); if (v !== was && N.set(v) !== false) was = v; }, end(moved) { if (N.end) N.end(moved); } };
}
// the same on a button: pull = change, tap = type it (the click of the button). N() gives the number when the finger comes, null = it cannot be pulled
export function pullNumber(el, N) {
  el.style.touchAction = 'pan-y'; el.dataset.noswipe = 1;
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return; const x0 = e.clientX, y0 = e.clientY, id = e.pointerId; let f = null;
    const move = (m) => { if (m.pointerId !== id) return; const dx = m.clientX - x0; if (!f) { if (Math.abs(dx) < SLOP) { if (Math.abs(m.clientY - y0) > 2 * SLOP) end(); return; } const n = N(); if (!n) { end(); return; } f = follow(n); el.classList.add('pulled'); } f.move(dx); };
    const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); el.classList.remove('pulled'); }, up = (m) => { if (m.pointerId !== id) return; end(); if (f) { noClick(); f.end(true); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  return el;
}
// after a pull the click of the same finger means nothing
const noClick = () => { const stop = (c) => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, { capture: true }), 50); };

// a row pulled aside goes away, a short pull lets it back
export function swipe(el, gone) {
  el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('[data-noswipe]')) return; const x0 = e.clientX, y0 = e.clientY, id = e.pointerId; let on = false, dx = 0; const far = () => Math.min(130, el.getBoundingClientRect().width * 0.4);
    const move = (m) => { if (m.pointerId !== id) return; dx = m.clientX - x0; if (!on) { if (Math.abs(m.clientY - y0) > SLOP && Math.abs(m.clientY - y0) > Math.abs(dx)) { end(); return; } if (Math.abs(dx) < SLOP) return; on = true; el.classList.add('swiped'); } el.style.transform = `translateX(${dx}px)`; el.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / (2.2 * far()))); el.classList.toggle('go', Math.abs(dx) > far()); };
    const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); el.classList.remove('swiped', 'go'); el.style.transform = el.style.opacity = ''; }, cancel = () => end(), up = (m) => { if (m.pointerId !== id) return; const go = on && Math.abs(dx) > far(); end(); if (on) noClick(); if (go) gone(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  });
  return el;
}

// A row pulled up or down by its grip: the others make room, near the edge the list scrolls. O = { may(), rows() -> the elements that can change places, put(place) }
export function reorder(list, el, grip, O) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button || !e.target.closest(grip) || !O.may()) return; const id = e.pointerId, A = O.rows(), k = A.indexOf(el), size = el.offsetHeight, y0 = e.clientY, top0 = list.scrollTop; if (k < 0) return; e.preventDefault(); let y = y0, to = k, on = false, raf = 0;
    const place = () => { const d = Math.max(-k * size, Math.min((A.length - 1 - k) * size, y - y0 + list.scrollTop - top0)); to = k + Math.round(d / size); el.style.transform = `translateY(${d}px)`; A.forEach((q, n) => { if (q !== el) q.style.transform = n > k && n <= to ? `translateY(${-size}px)` : n < k && n >= to ? `translateY(${size}px)` : ''; }); };
    const run = () => { const b = list.getBoundingClientRect(), v = y < b.top + 26 ? -1 : y > b.bottom - 26 ? 1 : 0; if (v) { const most = Math.max(0, A.length * size - list.clientHeight); list.scrollTop = Math.max(0, Math.min(most, list.scrollTop + v * 6)); place(); } raf = requestAnimationFrame(run); };
    const move = (m) => { if (m.pointerId !== id) return; y = m.clientY; if (!on) { if (Math.abs(y - y0) < SLOP) return; on = true; el.classList.add('pulled'); raf = requestAnimationFrame(run); } place(); };
    const end = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); el.classList.remove('pulled'); for (const q of A) q.style.transform = ''; };
    const cancel = (m) => { if (m.pointerId === id) end(); }, up = (m) => { if (m.pointerId !== id) return; end(); if (on && to !== k && el.isConnected && O.may()) O.put(to); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  });
}
