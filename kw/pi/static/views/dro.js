// DRO: nothing but where the tool is and what the part should look like. Huge X and Z with a near-zero bar, below them the editor of the part
// (editor/editor.js) with the real tool and the material going away while the operator drives by hand. A point can be a target: the readouts count
// down to it. Zeros, INC, the count down and the tool offsets are the ones of Lathe (lathe.js: L).
import { editor } from '../editor/editor.js';
import { h, clear, numpad, sheet, toast } from '../ui.js';
import { icon } from '../icons.js';
import { toolIcon, isLive } from '../tooldraw.js';
import { num, short, dia } from './lathe/model.js';
import { pickTool } from './lathe/pickers.js';
import { alarmCard } from './lathe/cards.js';
import { askLimits } from './lathe/zeros.js';
import { overButton, barButton } from './lathe/startover.js';
import { toLine, nearest } from './lathe/free.js';

const MM = 1280 / 155, SCALES = [['FIT', 0], ['5:1', 5 * MM], ['1:1', MM], ['1:5', MM / 5]], KEY = 'kw-dro2';      // MM: px per mm on the 7" panel
export function mount(el, app) {
  const P = app.points, O = { stop: true, sound: false, part: true, names: true, lock: false, list: true, scale: 'FIT', ...(() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })() };
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(O)); } catch { /* sandboxed page: kept until reload */ } };
  let shown = false, auto = false, passed = new Set(), dir = { z: 0, r: 0 }, was = null, feed = 0, feedAt = null, beepAt = 0, sang = false, sig = '', alarmOn = '';
  const L = () => app.lathe, st = () => app.els.st, free = (s) => s && !s.on && !s.paused;

  // ---------------------------------------------------------------- readouts
  const axis = (k) => {
    const mode = h('i', {}, 'ABS'), lab = h('button.daxl', { 'aria-label': `${k.toUpperCase()}: absolute or from here`, onclick: () => { L().toggleInc(k); paint(); } }, h('b', {}, k.toUpperCase()), h('span', {}, k === 'x' ? 'Ø mm' : 'mm'), mode), key = h('button.daxk', { onclick: () => { L().first(k, 'dro'); paint(); } }, '');
    const n = h('b.dn', {}, '—'), dot = h('i'), bar = h('div.dbar', {}, h('u'), dot), say = h('span'), now = h('span'), val = h('button.dval', { 'aria-label': `Type ${k.toUpperCase()}`, onclick: () => typeHere(k) }, n, bar, h('div.dsay', {}, say, now));
    return { root: h('div.dax', { 'data-axis': k }, h('div.dkeys', {}, lab, key), val), mode, key, n, dot, bar, say, now };
  };
  const ax = { x: axis('x'), z: axis('z') };
  async function typeHere(k) {                                               // tap the digits: this place has this value
    const s = st(), q = L(); if (!free(s) || q.go) return; if (k === 'x' && q.mode.x === 'abs') { q.measured(); return; }
    const inc = q.mode[k] === 'inc', v = await numpad({ title: inc ? `${k.toUpperCase()} from here is` : 'Which Z is here?', unit: 'mm', allowNeg: true, hint: inc ? 'only this readout, the zero stays' : '0 = the face, + towards the chuck', check: (n) => (Math.abs(n) > 600 ? 'Outside the lathe' : null) }); if (typeof v !== 'number') return;
    if (!inc) app.touchOff('z', v); else { q.inc[k] = k === 'x' ? Math.abs(st().x.pos) - v / 2 : st().z.pos - v; paint(); }
  }
  // near zero: ±10 mm, in the last millimetre ±1 mm
  const needle = (A, v, cls) => { const none = v === null, fine = !none && Math.abs(v) < 1, x = none ? 50 : 50 + 50 * Math.max(-1, Math.min(1, v / (fine ? 1 : 10))); A.dot.style.left = `${x}%`; A.bar.className = `dbar${none ? ' none' : ''}${fine ? ' fine' : ''}${cls ? ` ${cls}` : ''}`; };
  function numbers(s) {
    const q = L(), part = s && O.part ? toLine(P.shape.outline, Math.max(P.bar / 2, P.shape.max / 2), s.x.pos, s.z.pos) : { x: null, z: null };
    for (const k of ['x', 'z']) {
      const A = ax[k], R = q.read(k), t = s ? num(R.v) : '—'; A.mode.textContent = R.inc ? 'INC' : 'ABS'; A.root.classList.toggle('inc', R.inc); const l = R.inc ? 'ZERO' : k === 'x' ? 'SET Ø' : 'SET Z'; if (A.key.textContent !== l) A.key.textContent = l;
      if (A.n.textContent !== t) A.n.textContent = t; A.n.className = `dn${t.length > 7 ? ' xl' : t.length > 6 ? ' l' : ''}`; if (!s) { A.say.textContent = A.now.textContent = ''; needle(A, null, ''); continue; }
      const d = part[k], deep = d !== null && d < -0.004, on = d !== null && Math.abs(d) <= 0.004; A.root.classList.toggle('go', R.has && !R.hit); A.root.classList.toggle('hit', R.has ? R.hit : on); A.root.classList.toggle('deep', deep);
      A.now.textContent = R.has || R.inc ? `now ${R.now}` : s[k].ena === false ? 'axis is off' : ''; A.say.className = deep ? 'deep' : '';
      A.say.textContent = R.has && !deep ? (R.hit ? 'on the point' : `to ${R.goal}`) : d === null ? '' : on ? 'on the line' : deep ? `−${num(-d)} too deep` : `${num(d)} to the line`;
      needle(A, R.has ? R.v : d, R.has ? (R.hit ? 'hit' : 'go') : deep ? 'deep' : on ? 'hit' : '');
    }
  }

  // ---------------------------------------------------------------- workspace
  const pic = h('canvas'), toolName = h('span', {}, 'TOOL'), side = h('div.dlist'), over = h('div.lover.full'), B = (ic, label, fn, cls = '') => h('button' + cls, { onclick: fn }, icon(ic), h('span', {}, label));
  const scaleBar = h('div.dscale', {}, SCALES.map(([l]) => h('button', { 'data-s': l, onclick: () => { O.scale = l; view.whole(); store(); paint(); } }, l))), autoBtn = h('button.dauto', { onclick: () => setAuto(!auto) }, 'AUTO');
  const step = h('div.dstep', {}, h('button', { 'aria-label': 'Previous point', onclick: () => stepTo(-1) }, icon('prev'), h('span', {}, 'BACK')), autoBtn, h('button', { 'aria-label': 'Next point', onclick: () => stepTo(1) }, icon('next'), h('span', {}, 'NEXT')), h('button.dend', { onclick: () => { setAuto(false); L().cancelGo(); paint(); } }, 'END'));
  const again = overButton(app), barb = barButton(app), stage = h('div.stage', {}, step, scaleBar, barb.el, again.el), listBtn = B('list', 'POINTS', () => { O.list = !O.list || ed.measure.on || !!P.sel; if (ed.measure.on) ed.measure.close(); if (P.sel) P.choose(null); store(); paint(); }), moreBtn = B('more', 'MORE', () => more());
  const col = h('div.dcol', {}, h('button.dadd.primary', { onclick: () => P.addHere() }, icon('plus'), h('span', {}, 'POINT'), h('span', {}, 'HERE')), h('button.dtool', { onclick: () => pickTool(L()) }, pic, toolName), listBtn, moreBtn);
  const work = h('div.dwork', {}, stage, side, col), root = h('div.dro', {}, h('div.dtop', {}, ax.x.root, ax.z.root), work, over); el.append(root);
  const ed = editor(stage, { app, big: true, who: 'hand', corner: 128, may: () => !!free(st()), locked: () => O.lock, line: () => O.part, names: () => O.names, go: (i) => target(i), repaint: () => { sig = ''; paint(); }, head: (b) => b('TYPE', P.addTyped), hint: 'Drive to a corner of the part and press POINT HERE, or type its Ø and Z.',
    more: (id) => { if (id !== 'stick') return false; app.go('lathe', 'zeros'); L().zeros(true, 'dro'); return true; }, whole: () => { O.scale = 'FIT'; store(); paint(); } }), view = ed.view, alarm = alarmCard();
  function draw(s) { if (shown && s) view.set({ ...ed.scene(L().plainScene(s, { bar: Math.max(P.part.max(), P.shape.max) })), cross: true, axes: true, over: O.part && P.shape.nodes.length > 0, pad: 84, scale: (SCALES.find((q) => q[0] === O.scale) || SCALES[0])[1] || null }); }

  // ---------------------------------------------------------------- targets
  function target(i) { setAuto(false); if (free(st())) L().goPoint(i, { free: !O.stop }); paint(); }
  function stepTo(n) { setAuto(false); if (!P.pts.length || !free(st())) return; const i = L().point < 0 ? (n > 0 ? 0 : P.pts.length - 1) : (L().point + n + P.pts.length) % P.pts.length; L().goPoint(i, { free: !O.stop }); paint(); }
  function setAuto(v) { if (v && !P.pts.length) { toast('Add a point first', 'warn'); return; } auto = v; passed = new Set(); if (v) { follow(st()); toast('The nearest point is the target by itself', 'info'); } paint(); }
  function follow(s) {
    if (!auto || !free(s)) return; const q = L(); if (q.point >= 0 && q.go && ['x', 'z'].every((k) => q.go[k] === undefined || q.read(k).hit)) { if (performance.now() - (q.arrived || 0) < 600) return; passed.add(q.point); }
    const i = nearest(P.pts, { z: s.z.pos, r: Math.abs(s.x.pos) }, dir, passed); if (i >= 0 && i !== q.point) { q.point = -1; q.goPoint(i, { free: !O.stop }); }
  }
  // beeps get faster towards the target, one long at it
  let au = null; const beep = (ms, f) => { try { au = au || new AudioContext(); const o = au.createOscillator(), g = au.createGain(); o.frequency.value = f; g.gain.value = 0.15; o.connect(g).connect(au.destination); o.start(); o.stop(au.currentTime + ms / 1000); } catch { /* no sound on this machine */ } };
  function sing() {
    const q = L(); if (!O.sound || !q.go) { sang = false; return; } const v = q.read(q.axis || 'x'); if (!v.has) return; if (v.hit) { if (!sang) beep(700, 1200); sang = true; return; } sang = false; const d = Math.abs(v.v), now = performance.now(); if (d > 3) return; if (now - beepAt > 90 + 230 * d) { beepAt = now; beep(45, 880); }
  }

  // ---------------------------------------------------------------- everything that is not needed all the time
  function more() {
    const sw = (k, ic, label, sub) => { const b = h('button.dmore' + (O[k] ? '.on' : ''), { onclick: () => { O[k] = !O[k]; store(); b.classList.toggle('on', O[k]); if (k === 'sound' && O[k]) beep(80, 880); if (k === 'stop' && L().go) L().cancelGo(); paint(); } }, icon(ic), h('b', {}, label), h('span', {}, sub)); return b; };
    const act = (ic, label, sub, fn, off) => h('button.dmore', { disabled: off ? true : null, onclick: () => { close(); fn(); } }, icon(ic), h('b', {}, label), h('span', {}, sub)); let close = null;
    sheet({ title: 'More', width: 1060, body: (done) => { close = done; return h('div', {}, h('div.dmores.six', {}, act('undo', 'UNDO', 'the last change of the points', P.undo, !P.canUndo()), act('zeros', 'ZEROS & LIMITS', 'touch off, chuck limit', () => { app.go('lathe', 'zeros'); L().zeros(true, 'dro'); }), ed.acts().map((q) => act(...q))),
      h('div.label', { style: { margin: '14px 0 6px' } }, 'On or off'), h('div.dmores', {}, sw('stop', 'stopat', 'STOP THERE', 'the joystick stops at the point'), sw('sound', 'sound', 'SOUND', 'beeps near the point'), sw('part', 'part', 'PART', 'line and distance'), sw('names', 'names', 'NAMES', 'beside the points'), sw('lock', 'lock', 'LOCK', 'a touch moves no point'))); } });
  }

  // ---------------------------------------------------------------- painting
  function paintAlarm(s) { const t = !app.els.connected ? 'NO LINK' : s && (s.alarm || (s.estop ? 'E-STOP' : '')) || ''; if (t === alarmOn) return; alarmOn = t; clear(over); over.classList.toggle('on', !!t); if (t) alarm.paint(over, t); }
  function paint() {
    if (!shown || !app.lathe) return; const s = st(), q = L(); numbers(s); again.paint(s); barb.paint(s); paintAlarm(s); const t = app.tool(app.active.tool), wide = !O.list && !ed.measure.on && !P.sel && !ed.asking && !ed.adding, k = JSON.stringify([ed.key(), wide, O, auto, q.point, !!q.go, P.pts.length > 0, t, app.theme]); if (ed.live) ed.live();
    if (k !== sig) {
      sig = k; clear(side); if (!wide) ed.paintIn(side); work.classList.toggle('wide', wide); listBtn.classList.toggle('on', !wide && !ed.measure.on); for (const b of scaleBar.children) b.classList.toggle('on', b.dataset.s === O.scale); autoBtn.classList.toggle('on', auto); step.lastChild.style.display = q.go || auto ? '' : 'none'; step.style.display = P.pts.length ? '' : 'none';
      toolName.textContent = t ? t.id : 'TOOL'; toolIcon(pic, t || { kind: 'turn' }, { pad: 2, live: t && isLive(t) ? t.live || 'radial' : null }); requestAnimationFrame(() => view.resize());
    }
    draw(s);
  }
  function status(s) {
    const now = performance.now(), r = Math.abs(s.x.pos), z = s.z.pos;
    if (was) { const dz = z - was.z, dr = r - was.r; if (Math.hypot(dz, dr) > 0.02) { const l = Math.hypot(dz, dr); dir = { z: dz / l, r: dr / l }; } }
    was = { z, r }; if (!feedAt) feedAt = { t: now, z, r }; else if (now - feedAt.t > 400) { const f = s.rpm > 20 ? Math.hypot(z - feedAt.z, r - feedAt.r) / ((now - feedAt.t) / 60000 * s.rpm) : 0; feed = f > 0.004 ? (feed ? 0.5 * feed + 0.5 * f : f) : 0; feedAt = { t: now, z, r }; }
    if (!shown) return; follow(s); sing(); paint();
  }
  P.on(() => { if (shown) paint(); });
  return {
    status, conn() { was = feedAt = null; if (shown) paint(); },
    show() { shown = true; sig = ''; requestAnimationFrame(() => { view.resize(); paint(); }); }, hide() { shown = false; auto = false; }, theme() { view.touch(); },
    active() { sig = ''; paint(); },
    line(s) {
      const O2 = (line, kind = '') => ({ state: 'IDLE', cls: 'idle', line, kind }), d = dia(s.x.pos); if (askLimits(s, app.mode !== 'manual')) return O2('Is the chuck limit still right? MORE, then ZEROS & LIMITS', 'warn'); if (s.promptKind === 2 && s.prompt && /limit|jaws|target|guide/i.test(s.prompt)) return O2(s.prompt, 'warn');
      if (!(s.rpm > 0)) return O2('The spindle stands'); return O2(`${Math.round(Math.PI * d * s.rpm / 1000)} m/min at Ø${short(d, 1)}${feed ? `\n${feed.toFixed(2)} mm per turn` : ''}`);
    },
    get view() { return view; }, options: O, setAuto,
  };
}
