// ZEROS & LIMITS: where the part is and where the tool may never go. One gesture for everything: choose a row (or tap the thing on the drawing),
// drive there, press SET HERE. The ELS keeps the limits (they belong to the carriage, not to the zeros) and stops every motion at them;
// in AUTO, after switching on, it asks once if the limits that are set still fit. In MANUAL limits are optional: nothing asks for them.
import { h, undoToast, toast, numpad } from '../../ui.js';
import { num, short, dia } from './model.js';
import { MAX_DIA } from '../../threads.js';
import { originZ } from '../../tooldraw.js';
import { icon } from '../../icons.js';

const has = (v) => v !== null && v !== undefined;
const ROWS = [['x', 'Bar Ø'], ['z', 'Face'], ['away', 'Tool away'], ['chuck', 'Chuck'], ['tail', 'Tailstock'], ['xout', 'X out']], LIMITS = ['chuck', 'tail', 'xout'];
const NAME = { chuck: 'chuck limit', tail: 'tailstock limit', xout: 'X limit' };
// what the row says to the operator at the top line, and (small, under the buttons) what the place is good for
const TELL = {
  x: 'Touch the bar with the tool, then SET HERE', z: 'Touch the face with the tool, then SET HERE', chuck: 'Drive close to the jaws, then SET HERE', tail: 'Drive close to the tailstock, then SET HERE',
  xout: 'Drive X out to the end, then SET HERE', away: 'Drive to where the tool waits while you measure, then SET HERE',
};
const WHY = {
  x: 'X counts from the centre', z: 'Z 0 is the face of the bar', chuck: 'The tool never goes nearer to the chuck', tail: 'The tool never goes past it. Only if you use the tailstock',
  xout: 'X never goes further out. Only if something is in the way', away: 'TOOL AWAY drives here to measure',
};
export const noChuck = (st) => !!(st && st.lim && !has(st.lim.chuck));      // nothing stops the tool in front of the jaws
export const askLimits = (st, auto = true) => !!(auto && st.lim && st.lim.ok === false && (has(st.lim.chuck) || has(st.lim.tail) || has(st.lim.xout)));

export function zerosPanel(L) {
  const { app } = L, mem = () => { try { return JSON.parse(localStorage.getItem('kw-zeros') || '{}'); } catch { return {}; } }, keep = (o) => { try { localStorage.setItem('kw-zeros', JSON.stringify({ ...mem(), ...o })); } catch { /* sandboxed page */ } };
  // sel = the one chosen row. latch = the X place remembered by SET HERE on the bar, until the measured Ø is typed. room = what the picture shows, it only grows
  const Z = L.z = { sel: mem().last || 'x', latch: null, ready: false, snap: null, R: null, just: {}, bar: null };
  const val = (st, k) => (st.lim && has(st.lim[k]) ? st.lim[k] : null), park = (st) => (st.away && st.away.park) || null;
  const isSet = (st, k) => (k === 'x' ? !!(st.zero && st.zero.x) : k === 'z' ? !!(st.zero && st.zero.z) : k === 'away' ? !!park(st) : val(st, k) !== null);
  const auto = () => app.mode !== 'manual', asked = (st) => askLimits(st, auto()), ok = (st) => !!st && !st.on && !st.alarm && !st.estop;
  const here = (st) => `Ø${num(dia(st.x.pos))}`, zhere = (st) => `Z ${num(st.z.pos)}`;
  const text = (st, k) => {
    if (k === 'x') return Z.latch ? 'remembered' : isSet(st, k) ? (barD(st) !== null ? `Ø${num(barD(st))}` : 'set') : 'not set';
    if (k === 'z') return isSet(st, k) ? 'Z 0' : 'not set';
    if (k === 'away') { const p = park(st); return p ? `Ø${short(p[0])}  Z ${short(p[1])}` : 'not set'; }
    const v = val(st, k); return v === null ? 'not set' : k === 'xout' ? `Ø${num(dia(v))}` : `Z ${num(v)}`;
  };
  const barD = (st) => { if (!isSet(st, 'x')) return null; const b = Z.bar || (Z.bar = mem().barAt || null); return b && Math.abs(b.org - st.x.origin) < 0.01 ? b.d : null; };      // the Ø belongs to one zero: another one, also from the Nextion, makes it unknown
  const barIs = (d, place) => { Z.bar = { d, org: place + d / 2 }; keep({ barAt: Z.bar }); };                                              // place = where the tool touched, in the machine
  const missing = (st, but = null) => ['x', 'z'].find((k) => k !== but && !isSet(st, k)) || null;
  // ---------------------------------------------------------------- choose
  const select = (k, soft = false) => { Z.snap = null; if (!soft) Z.ready = false; if (Z.sel !== k) { Z.sel = k; keep({ last: k }); } live(L.st); L.draw(); app.paintTop(); };
  // ---------------------------------------------------------------- the actions
  const flash = (k) => { Z.just[k] = performance.now(); setTimeout(() => live(L.st), 1000); };
  const after = (k, st) => {                                            // a zero is set: on to the next zero that is missing; when both are there it stays and says so
    flash(k); if (k !== 'x' && k !== 'z') return; const m = missing(st, k); if (m) { select(m, true); Z.ready = false; } else { Z.ready = true; live(L.st); app.paintTop(); }
  };
  const put = async (k, pos) => {
    const was = val(L.st, k); try { await app.els.limit(k, pos === undefined ? undefined : { pos }); } catch (e) { L.err(e); return false; }
    if (was === null) toast(`The ELS stops at the ${NAME[k]} from now on`, 'ok', 4000); else undoToast(`The ${NAME[k]} is new`, () => app.els.limit(k, { pos: was }).catch(L.err)); flash(k); return true;
  };
  const drop = async (k) => {
    if (k === 'away') { try { await app.els.code(1293); } catch (e) { L.err(e); return; } toast('The tool away place is cleared', 'ok', 4000); return; }
    const was = val(L.st, k); try { await app.els.limit(k, { clear: true }); } catch (e) { L.err(e); return; } undoToast(`The ${NAME[k]} is cleared`, () => app.els.limit(k, { pos: was }).catch(L.err));
  };
  const tail = (k) => (missing(L.st, k) ? '' : 'Ready. Limits are optional');       // the toast of the last zero says it too: it covers the top line for a while
  const setAway = async (st) => {
    const need = !isSet(st, 'x') || !isSet(st, 'z') ? 'Tool away is counted from the zeros: set the bar Ø and the face first' : st.z.pos > -2 ? 'The tool waits in front of the face: at least Z −2' : st.x.pos > 0 ? 'The tool waits on your side of the centre' : '';
    if (need) { toast(need, 'warn', 4500); return; }
    try { await app.els.code(1292); } catch (e) { L.err(e); return; } if (await L.until((s) => !!park(s), 1200)) { toast('The tool waits here when it is away', 'ok', 4000); flash('away'); } else toast('The ELS did not take this place', 'warn', 4000);
  };
  const setHere = async (k = Z.sel) => {
    const st = L.st; if (!ok(st)) return;
    if (k === 'x') {                                                    // remember where X stands now; the Ø is typed when the caliper has measured
      Z.latch = { p: st.x.pos, z: st.z.pos, tool: app.active.tool, org: st.x.origin, was: isSet(st, 'x'), xout: val(st, 'xout'), d: dia(st.x.pos) }; Z.ready = false; live(st); L.draw(); app.paintTop(); return;
    }
    if (k === 'z') { if (await app.touchFace(0, { tail: tail('z') })) after('z', L.st); return; }
    if (k === 'away') return setAway(st);
    if (await put(k)) after(k, L.st);
  };
  const type = async (k = Z.sel) => {
    const st = L.st; if (!ok(st)) return;
    if (k === 'x') { const v = await numpad({ title: 'Which Ø is here?', unit: 'mm', hint: 'touch the bar with the tool, measure it, type the Ø', check: ask1 }); const at = L.st.x.pos + L.st.x.origin; if (v > 0 && await app.touchOff('x', v, { tail: tail('x') })) { barIs(v, at); Z.R = v / 2; Z.latch = null; after('x', L.st); } return; }
    if (k === 'z') { const v = await numpad({ title: 'Which Z is here?', unit: 'mm', allowNeg: true, hint: 'the face is Z 0, + towards the chuck', value: '0', check: (q) => (Math.abs(q) > 600 ? 'Outside the lathe' : null) }); if (typeof v === 'number' && await app.touchOff('z', v, { tail: tail('z') })) after('z', L.st); return; }
    if (k === 'away') return;
    const x = k === 'xout', cur = val(st, k), v = await numpad({ title: x ? 'X limit at Ø' : `${k === 'chuck' ? 'Chuck' : 'Tailstock'} limit at Z`, unit: 'mm', allowNeg: !x, value: cur === null ? '' : short(x ? dia(cur) : cur), hint: x ? 'the tool never goes further out' : k === 'chuck' ? 'the tool never goes nearer to the chuck' : 'the tool never goes past it', check: x ? ask1 : (q) => (Math.abs(q) > 600 ? 'Outside the lathe' : null) });
    if (typeof v === 'number' && await put(k, x ? -Math.abs(v) / 2 : v)) after(k, L.st);
  };
  const ask1 = (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'The Ø must be more than 0' : null);
  const measured = async () => {                                        // the Ø of the remembered place, typed after the tool was driven away to measure
    const lt = Z.latch, st = L.st; if (!lt || !ok(st) || stale(st)) return;
    const v = await numpad({ title: 'Measured Ø', unit: 'mm', hint: `of the bar at the remembered place (X was Ø${num(lt.d)})`, check: ask1 }); if (!(v > 0) || Z.latch !== lt) return; if (stale(L.st)) return;
    lt.busy = true; const done = await app.touchOff('x', v, { at: { x: lt.p, z: lt.z }, tail: tail('x') }); lt.busy = false;      // our own new zero does not drop the place
    if (done) { Z.latch = null; barIs(v, lt.p + lt.org); Z.R = v / 2; after('x', L.st); }
  };
  const cancelLatch = () => { Z.latch = null; live(L.st); L.draw(); app.paintTop(); };
  // the remembered place is worth nothing when its zero, the tool or the machine changed on the way
  const stale = (st) => {
    const lt = Z.latch; if (!lt || lt.busy) return false; const why = !st || st.alarm || st.estop ? 'the machine stopped' : st.on ? 'a cycle started' : Math.abs(st.x.origin - lt.org) > 1e-3 ? 'X was set again' : app.active.tool !== lt.tool ? 'the tool changed' : lt.was && !isSet(st, 'x') ? 'the lathe lost X' : val(st, 'xout') !== lt.xout ? 'the X limit moved' : '';
    if (why) { L.zDrop(why); live(st); L.draw(); return true; } return false;
  };
  L.zDrop = (why) => { if (!Z.latch) return; Z.latch = null; const t = `The remembered X is dropped: ${why}`; if (L.zerosOpen && L.shown) Z.note = { t, until: performance.now() + 9000 }; else toast(t, 'warn', 5000); setTimeout(() => L.st && live(L.st), 9100); };

  // ---------------------------------------------------------------- the picture
  const target = (st, k, R) => {                                 // where the tool has to drive: radius and Z of its tip
    const lim = st.lim || {}, pk = park(st);
    if (k === 'x') return { x: R, z: 10 };
    if (k === 'z') return { x: Math.max(2, R * 0.5), z: 0 };
    if (k === 'chuck') return { x: R + 5, z: has(lim.chuck) ? lim.chuck - 4 : 40 };
    if (k === 'tail') return { x: R + 5, z: has(lim.tail) ? lim.tail + 4 : -20 };
    if (k === 'xout') return { x: has(lim.xout) ? Math.abs(lim.xout) : Math.max(R * 1.35 + 8, R + 22), z: 8 };
    return pk ? { x: pk[0] / 2, z: pk[1] } : { x: R + 14, z: -25 };
  };
  const dimOf = (st, k, R, live) => {                                   // the sizes on the drawing: the chosen row in blue, the limits that are set quiet
    const lim = st.lim || {}, pk = park(st), tag = { state: live ? 'ask' : 'set', plain: true };
    if (k === 'x') return Z.latch ? { id: 'x', type: 'dia', z: Math.max(4, Z.latch.z + 4), r: Math.abs(Z.latch.p), label: 'remembered Ø', value: num(Z.latch.d), state: 'ask', plain: true } : { id: 'x', type: 'dia', z: Math.max(4, st.z.pos + 4), r: Math.abs(st.x.pos), label: isSet(st, 'x') ? 'Ø here' : 'Ø here?', value: num(dia(st.x.pos)), ...tag, live };
    if (k === 'z') return { id: 'z', type: 'z', z: st.z.pos, label: 'Z here', value: num(st.z.pos), ...tag, live };
    if (k === 'away') return pk ? { id: 'away', type: 'z', z: pk[1], label: 'tool away', value: `Z ${short(pk[1])}`, ...tag, live: false } : { id: 'away', type: 'z', z: st.z.pos, label: 'tool away here?', value: num(st.z.pos), ...tag, live };
    if (k === 'xout') return has(lim.xout) ? { id: 'xout', type: 'dia', z: 8, r: Math.abs(lim.xout), label: 'X limit', value: num(dia(lim.xout)), ...tag, live: false } : { id: 'xout', type: 'dia', z: Math.max(4, st.z.pos + 4), r: Math.abs(st.x.pos), label: 'X limit here?', value: num(dia(st.x.pos)), ...tag, live };
    const nm = k === 'chuck' ? 'chuck limit' : 'tailstock limit'; return has(lim[k]) ? { id: k, type: 'z', z: lim[k], label: nm, value: num(lim[k]), ...tag, live: false } : { id: k, type: 'z', z: st.z.pos, label: `${nm} here?`, value: num(st.z.pos), ...tag, live };
  };
  // The picture frames the part, the tool tip as it stood when the row was chosen, the tip of the ghost and the limits that are near. It depends on nothing that
  // moves while the tool drives. A far limit goes to the edge with its distance, a far tool is the badge at the edge: nothing shrinks the picture.
  const scene = (st) => {
    const k = Z.sel, s = L.plainScene(st, {}), P = L.bar(), known = P.given && P.d > 0 ? P.d / 2 : P.part && P.part.known ? P.part.max() / 2 : 0, lim = st.lim || {}, pk = park(st);
    const R = Z.drawR = known || Z.R || 15, tg = target(st, k, R), shape = s.tool.shape, snap = Z.snap || (Z.snap = { z: st.z.pos, x: Math.abs(st.x.pos) });
    const base = [0, snap.z, tg.z], near = (z) => base.some((b) => Math.abs(b - z) <= 45), zs = [...base, ...[lim.chuck, lim.tail, pk && pk[1]].filter((z) => has(z) && near(z))];
    let z0 = Math.floor((Math.min(...zs) - 10) / 5) * 5, z1 = Math.ceil((Math.max(...zs) + 10) / 5) * 5; if (z1 - z0 < 50) { z0 -= (50 - (z1 - z0)) / 2; z1 = z0 + 50; }
    const rW = Math.max(R, tg.x, Math.min(snap.x, R + 40)) + 4, dims = [], far = (d, q) => { const out = Math.max(q.z - z1, z0 - q.z, 0); return out > 0 ? { ...d, z: Math.max(z0, Math.min(z1, d.z)), label: `${d.label} · ${Math.round(Math.abs(d.z - st.z.pos))} mm` } : d; };
    for (const q of ['chuck', 'tail', 'xout']) if (q !== k && val(st, q) !== null) { const d = dimOf(st, q, R, false); dims.push(d.type === 'dia' && d.r > rW ? { ...d, r: rW, label: `${d.label} · ${Math.round(2 * Math.abs(d.r) - 2 * Math.abs(st.x.pos))} mm` } : far(d, d)); }
    const dk = dimOf(st, k, R, !Z.latch && !(LIMITS.includes(k) && val(st, k) !== null) && !(k === 'away' && park(st))); dims.push(dk.type === 'dia' && dk.r > rW ? { ...dk, r: rW } : far(dk, dk));
    const gz = originZ(shape, tg.z), done = Math.hypot(tg.x - Math.abs(st.x.pos), tg.z - st.z.pos) < 0.5;
    return { ...s, limits: s.limits && app.mode === 'manual' ? { ...s.limits, ok: true } : s.limits, bar: { ...s.bar, d: 2 * R }, room: { z0, z1, r: rW }, dims, ghost: done || Z.latch ? null : { x: tg.x, z: gz, shape, from: { x: Math.abs(st.x.pos), z: s.tool.z } } };
  };
  // a tap on the thing on the drawing chooses its row
  const tap = (q) => {
    const R = Z.drawR || 15, v = L.view, nearFace = Math.abs(v.X(0) - q.px) < 24 && q.r < R + 2;
    const k = nearFace ? 'z' : q.px < 70 ? 'chuck' : q.r > R + 2 ? 'xout' : q.z > 0 ? 'x' : 'tail'; select(k);
  };

  // ---------------------------------------------------------------- the panel
  let E = null;
  const rowEl = (k, name) => { const mark = h('i.zm'), val2 = h('span'), b = h('button.zr', { 'data-z': k, onclick: () => select(k) }, mark, h('div', {}, h('b', {}, name), val2)); return { k, b, mark, val: val2 }; };
  function live(st) {
    if (!E || !st) return; stale(st); const k = Z.sel, set = isSet(st, k), ask = asked(st), lim = LIMITS.includes(k), lt = k === 'x' && !!Z.latch, tick = ask && lim && set;
    for (const r of E.rows) {
      const s = isSet(st, r.k), t = text(st, r.k), amber = ask && LIMITS.includes(r.k) && s; if (r.val.textContent !== t) r.val.textContent = t;
      r.b.classList.toggle('sel', r.k === k); r.b.classList.toggle('set', s); r.b.classList.toggle('chk', amber); r.b.classList.toggle('wait', r.k === 'x' && !!Z.latch); r.b.classList.toggle('just', performance.now() - (Z.just[r.k] || -9e9) < 900);
      r.b.setAttribute('aria-pressed', r.k === k ? 'true' : 'false'); r.mark.textContent = s ? '✓' : '';
    }
    E.lims.hidden = !st.lim; E.nolim.hidden = !!st.lim; E.away.hidden = !st.away;
    const live2 = k === 'x' ? here(st) : k === 'z' ? 'this is Z 0' : k === 'xout' ? here(st) : k === 'away' ? `${here(st)}  ${zhere(st)}` : zhere(st);
    const off = !ok(st) || (!st.lim && lim) || (!st.away && k === 'away');
    // the same two places for every row: TYPE / the big blue button. While X is remembered: CANCEL / MEASURED Ø. In the question of the limits: SET HERE / STILL RIGHT
    const left = lt ? ['CANCEL', cancelLatch, false] : tick ? ['SET HERE', () => setHere(), off] : ['TYPE', () => type(), off || k === 'away'];
    E.left.firstChild.textContent = left[0]; E.left.onclick = left[1]; E.left.disabled = !!left[2]; E.left.classList.toggle('quiet', true);
    const bigText = lt ? 'MEASURED Ø' : tick ? 'STILL RIGHT' : 'SET HERE', sub = lt ? 'type what you measured' : tick ? 'the limits that are set fit' : live2;
    if (E.big.firstChild.textContent !== bigText) E.big.firstChild.textContent = bigText; if (E.big.lastChild.textContent !== sub) E.big.lastChild.textContent = sub;
    E.big.onclick = lt ? measured : tick ? () => app.els.limitOk().then(() => { toast('Good. The limits are on', 'ok', 3000); const m = missing(L.st); if (m) select(m, true); }).catch(L.err) : () => setHere(); E.big.disabled = !!off && !tick; 
    const clr = !lt && !!(lim || k === 'away') && set; E.clear.style.visibility = clr ? '' : 'hidden'; E.clear.onclick = () => drop(k);
    const note = Z.note && Z.note.until > performance.now() ? Z.note.t : ''; E.why.textContent = note || (lt ? '' : ask && lim && set ? 'The lathe was off. An axis may have been moved by hand' : WHY[k]); E.why.classList.toggle('warn', !!note || !lt && ask && lim && set);
  }
  return {
    key: () => 'zeros',
    open(sel = null) {                                                  // on the row that was asked for, else the first zero that is missing, else the one used last
      const st = L.st; Z.snap = null; Z.ready = false; Z.R = null; Z.latch = null; Z.just = {}; Z.note = null;
      Z.sel = sel || (st && asked(st) ? ['chuck', 'tail', 'xout'].find((q) => val(st, q) !== null) : null) || (st && missing(st)) || mem().last || 'x'; if (!st || !st.lim) { if (LIMITS.includes(Z.sel)) Z.sel = 'x'; }
      keep({ last: Z.sel });
    },
    paint(side, st) {
      const rows = ROWS.map(([k, n]) => rowEl(k, n)), r = (k) => rows.find((q) => q.k === k).b;
      const away = h('div.zg', {}, h('h3', {}, 'While measuring'), r('away')), lims = h('div.zg', {}, h('h3', {}, 'Limits · optional'), r('chuck'), r('tail'), r('xout')), nolim = h('div.zg', { hidden: true }, h('h3', {}, 'Limits'), h('span.zn', {}, 'This version of the ELS has no limits yet'));
      const left = h('button.zt', {}, h('b', {}, 'TYPE')), big = h('button.zs.primary', {}, h('b', {}, 'SET HERE'), h('span', {}, '')), clear2 = h('button.zc', { 'aria-label': 'Clear this place' }, 'CLEAR'), why = h('span.zw', {});
      E = { rows, left, big, clear: clear2, why, lims, nolim, away };
      side.append(h('div.zp', {}, h('div.zh', {}, h('b', {}, 'Zeros & limits'), h('button', { onclick: () => L.zeros(false) }, 'DONE')),
        h('div.zcols', {}, h('div.zcol', {}, h('div.zg', {}, h('h3', {}, 'Zeros'), r('x'), r('z')), away), h('div.zcol', {}, lims, nolim)),
        h('div.za', {}, left, big), h('div.zb', {}, clear2, why)));
      L.live(live);
    },
    live, tap, onDim: (id) => { if (ROWS.some(([k]) => k === id)) select(id); }, scene,
    line(st) {
      if (!ok(st) || st.guide || st.num && st.num.active) return null; const k = Z.sel, ask = asked(st) && LIMITS.includes(k) && val(st, k) !== null;
      const line = Z.latch ? 'X is remembered. Back off and measure the Ø' : Z.ready ? 'Ready. Limits are optional' : ask ? `Is the ${NAME[k]} still right? Drive to check, then STILL RIGHT` : !st.lim && LIMITS.includes(k) ? 'This version of the ELS has no limits yet' : TELL[k];
      return { own: { state: Z.ready && !Z.latch ? 'READY' : 'SET UP', cls: Z.ready && !Z.latch ? 'ready' : 'idle', line, kind: ask ? 'warn' : '' } };
    },
  };
}
// the button beside X and Z
export const zerosButton = (L) => h('button.zerobtn', { 'aria-label': 'Zeros and limits', onclick: () => L.zeros(!L.zerosOpen) }, icon('zeros'), h('span', {}, 'ZEROS & LIMITS'));

// Does a whole program stay inside the limits? -> '' or the sentence that says what is wrong. moves: x = signed radius, z.
// The places where the program only stands (tool change, start in front of the face) come closer when a limit is in the way: never past the tailstock limit or the X limit. A cut is
// never changed: when the part itself needs more room, programInLimits() says so. Only for a program the ELS wrote.
export function withLimits(text, moves, lim) {
  if (!lim || !/^\(@part /m.test(text) || /\bG(91|20)\b/.test(text.replace(/\([^)]*\)/g, ''))) return text;
  const L = text.split('\n'), cuts = moves.filter((m) => m.k === 'G1' || m.k === 'G32'), ends = cuts.map((m) => m.z).filter(Number.isFinite), wide = cuts.map((m) => m.x).filter(Number.isFinite).map(Math.abs), P = moves.part || {};
  const zEnd = Math.min(-(Number(P.face) || 0), ...ends.filter((z) => z > lim.tail)), rEnd = Math.max((Number(P.d) || 0) / 2, ...wide), zTo = has(lim.tail) ? Math.min(lim.tail + 0.5, zEnd - 0.3) : null, xTo = has(lim.xout) ? Math.abs(lim.xout) - 0.25 : null;
  // only a place that no cut starts from: a rapid of the same axis or a pause comes before the next cut
  const idle = (n, w) => { for (const q of moves.slice(n + 1)) { if (q.k === 'pause') return true; if (q.k === 'G1' || q.k === 'G32') return false; if (q.k === 'G0' && q.w.includes(w)) return true; } return true; };
  for (const [n, m] of moves.entries()) {
    if (m.k !== 'G0' || m.live) continue; const i = m.line - 1, put = (A, v) => { L[i] = L[i].replace(new RegExp(`^([^(;]*?)${A}\\s*[-+]?\\d*\\.?\\d+`), `$1${A}${Math.round(v * 1000) / 1000}`); };
    if (zTo !== null && zTo >= lim.tail && Number.isFinite(m.z) && m.z < zTo && idle(n, 'z')) put('Z', zTo); if (xTo !== null && xTo > rEnd + 0.5 && Number.isFinite(m.x) && -m.x > xTo && idle(n, 'x')) put('X', -xTo);
  }
  return L.join('\n');
}
export function programInLimits(moves, lim) {
  if (!lim) return ''; let z1 = -Infinity, z0 = Infinity, r = 0; for (const m of moves) { if (Number.isFinite(m.z)) { z1 = Math.max(z1, m.z); z0 = Math.min(z0, m.z); } if (Number.isFinite(m.x)) r = Math.max(r, Math.abs(m.x)); }
  const over = (v) => short(Math.round(v * 100) / 100, 2);
  if (has(lim.chuck) && z1 > lim.chuck + 0.005) return `The program goes to Z ${short(z1)}: ${over(z1 - lim.chuck)} mm behind the chuck limit`;
  if (has(lim.tail) && z0 < lim.tail - 0.005) return `The program goes to Z ${short(z0)}: ${over(lim.tail - z0)} mm past the tailstock limit`;
  if (has(lim.xout) && r > Math.abs(lim.xout) + 0.005) return `The program goes out to Ø${short(2 * r)}: past the X limit`;
  return '';
}
