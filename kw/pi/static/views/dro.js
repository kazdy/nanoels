// DRO: nothing but where the tool is and what the part should look like. Huge X and Z with a near-zero bar, the part from the shared list of
// points, the real tool, the material going away while the operator drives by hand. A point is a target: the readouts count down to it.
// Zeros, INC, the count down and the tool offsets are the ones of Lathe (lathe.js: L), the points come from lathe/pointlist.js.
import { sectionPanel, askSection } from '../editor/sections.js';
import { undoButtons } from '../history.js';
import { h, clear, numpad, sheet, toast } from '../ui.js';
import { icon } from '../icons.js';
import { PartView } from '../draw.js';
import { toolIcon, isLive } from '../tooldraw.js';
import { MODE, num, short, dia } from './lathe/model.js';
import { pickTool } from './lathe/pickers.js';
import { alarmCard } from './lathe/cards.js';
import { askLimits } from './lathe/zeros.js';
import { overButton, barButton } from './lathe/startover.js';
import { FreeStock, toLine, nearest, between } from './lathe/free.js';

const MM = 1280 / 155, SCALES = [['FIT', 0], ['5:1', 5 * MM], ['1:1', MM], ['1:5', MM / 5]], KEY = 'kw-dro2';      // MM: px per mm on the 7" panel
export function mount(el, app) {
  const P = app.points, O = { stop: true, sound: false, part: true, names: true, lock: false, list: true, scale: 'FIT', ...(() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })() };
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(O)); } catch { /* sandboxed page: kept until reload */ } };
  let said = false, shown = false, stock = null, auto = false, passed = new Set(), dir = { z: 0, r: 0 }, was = null, feed = 0, feedAt = null, M = null, beepAt = 0, sang = false, sig = '', alarmOn = '';
  const L = () => app.lathe, st = () => app.els.st, free = (s) => s && !s.on && !s.paused, byHand = (s) => free(s) || s && s.on && s.mode < 2;      // feeding along Z or X cuts like driving by hand

  // ---------------------------------------------------------------- readouts
  const axis = (k) => {
    const mode = h('i', {}, 'ABS'), lab = h('button.daxl', { 'aria-label': `${k.toUpperCase()}: absolute or from here`, onclick: () => { L().toggleInc(k); paint(); } }, h('b', {}, k.toUpperCase()), h('span', {}, k === 'x' ? 'Ø mm' : 'mm'), mode), key = h('button.daxk', { onclick: () => { L().first(k); paint(); } }, '');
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
      const A = ax[k], R = q.read(k), t = s ? num(R.v) : '—'; A.mode.textContent = R.inc ? 'INC' : 'ABS'; A.root.classList.toggle('inc', R.inc); const l = R.inc ? 'ZERO' : k === 'x' ? 'MEASURED Ø' : 'Z = 0'; if (A.key.textContent !== l) A.key.textContent = l;
      if (A.n.textContent !== t) A.n.textContent = t; A.n.className = `dn${t.length > 7 ? ' xl' : t.length > 6 ? ' l' : ''}`; if (!s) { A.say.textContent = A.now.textContent = ''; needle(A, null, ''); continue; }
      const d = part[k], deep = d !== null && d < -0.004, on = d !== null && Math.abs(d) <= 0.004; A.root.classList.toggle('go', R.has && !R.hit); A.root.classList.toggle('hit', R.has ? R.hit : on); A.root.classList.toggle('deep', deep);
      A.now.textContent = R.has || R.inc ? `now ${R.now}` : s[k].ena === false ? 'axis is off' : ''; A.say.className = deep ? 'deep' : '';
      A.say.textContent = R.has && !deep ? (R.hit ? 'on the point' : `to ${R.goal}`) : d === null ? '' : on ? 'on the line' : deep ? `−${num(-d)} too deep` : `${num(d)} to the line`;
      needle(A, R.has ? R.v : d, R.has ? (R.hit ? 'hit' : 'go') : deep ? 'deep' : on ? 'hit' : '');
    }
  }

  // ---------------------------------------------------------------- workspace
  const cv = h('canvas'), pic = h('canvas'), toolName = h('span', {}, 'TOOL'), side = h('div.dlist'), over = h('div.lover.full'), B = (ic, label, fn, cls = '') => h('button' + cls, { onclick: fn }, icon(ic), h('span', {}, label));
  const scaleBar = h('div.dscale', {}, SCALES.map(([l]) => h('button', { 'data-s': l, onclick: () => { O.scale = l; store(); paint(); } }, l))), autoBtn = h('button.dauto', { onclick: () => setAuto(!auto) }, 'AUTO');
  const step = h('div.dstep', {}, h('button', { 'aria-label': 'Previous point', onclick: () => stepTo(-1) }, icon('prev'), h('span', {}, 'BACK')), autoBtn, h('button', { 'aria-label': 'Next point', onclick: () => stepTo(1) }, icon('next'), h('span', {}, 'NEXT')), h('button.dend', { onclick: () => { setAuto(false); L().cancelGo(); paint(); } }, 'END'));
  const again = overButton(app), barb = barButton(app), stage = h('div.stage', {}, cv, step, scaleBar, barb.el, again.el), listBtn = B('list', 'POINTS', () => { O.list = !O.list; M = null; store(); paint(); }), moreBtn = B('more', 'MORE', () => more());
  const col = h('div.dcol', {}, h('button.dadd.primary', { onclick: () => P.addHere() }, icon('plus'), h('span', {}, 'POINT'), h('span', {}, 'HERE')), h('button.dtool', { onclick: () => pickTool(L()) }, pic, toolName), listBtn, moreBtn);
  const work = h('div.dwork', {}, stage, side, col), root = h('div.dro', {}, h('div.dtop', {}, ax.x.root, ax.z.root), work, over); el.append(root);
  const view = new PartView(cv, { onDim: (id) => { if (id === 'stick') { app.go('lathe', 'zeros'); L().zeros(true, 'dro'); return; } if (id.startsWith('sec-')) askSection(app, P.section, id.slice(4)); }, onMark: (i, to, how) => { if (!shown) return; if (M && how === 'tap') { mark(P.pts[P.shown[i]]); return; } P.onMark(i, to, how, { tap: target, drag: !O.lock }); }, onTap: (q) => (O.part && !M ? P.tap(q, view) : false), onLine: (q, how, by) => { if (!O.part || M || !free(st())) return false; if (O.lock) { if (how === 'move' && !said) { said = true; toast('LOCK is on: MORE, then LOCK lets you pull points and lines', 'warn', 5000); } if (how !== 'move') said = false; return how === 'hit' ? !!P.lineAt(q, view.k) : false; } return P.onLine(q, how, by, view.k); } });
  view.corner = 128; const alarm = alarmCard();
  const newBar = (old = null) => { stock = old; if (old) stockFor = partSign(); if (shown) paint(); };
  function freshStock() { const d = Math.max(P.bar, P.shape.max); stock = d > 0 ? new FreeStock(d, Math.max(P.shape.end, P.pts.length ? 0 : 60), P.faceZ(), P.turned.length ? P.barAt : null) : null; }
  // the drawn metal belongs to the bar and the points of now, also before the next status comes
  const sameBar = () => { if (stock && stockFor === partSign()) return; if (!stock || !stock.touched || stock.d !== Math.max(P.bar, P.shape.max)) freshStock(); else if (Math.abs(stock.z0 - P.faceZ()) > 1e-3) stock.start(P.faceZ()); stockFor = partSign(); };
  const partSign = () => `${Math.max(P.bar, P.shape.max)}|${Math.ceil(P.shape.end / 30)}|${P.faceZ()}|${JSON.stringify(P.turned)}`; let stockFor = '';
  function draw(s) {
    if (!shown || !s) return; if (free(s)) sameBar(); const base = L().plainScene(s, { bar: Math.max(P.barAt(P.shape.end || 0), P.shape.max) }), S = P.sceneOf(base, L().point, { sizes: false, names: O.names });
    if (!O.part) { S.final = null; S.icons = null; }
    view.set({ ...S, model: stock, dims: [], cross: true, axes: true, over: O.part && !!(S.final && S.final.length), pad: 84, scale: (SCALES.find((q) => q[0] === O.scale) || SCALES[0])[1] || null });
  }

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

  // ---------------------------------------------------------------- side: the list, or measuring between two places
  function paintSide() {
    clear(side); if (M) { measurePanel(); return; } const lit = P.section >= 0 && sectionPanel(app, P.section, () => P.light(-1)); if (lit) { side.append(lit); return; } if (!O.list) return;
    side.append(h('div.lhead', {}, undoButtons(P.hist, () => { if (L().point >= 0) L().cancelGo(); }), h('div.sp'), h('button', { onclick: P.addTyped }, 'TYPE')));
    const list = h('div.lpts.scroll'), sel = L().point; if (!P.pts.length) list.append(h('div.lempty', {}, h('b', {}, 'No points yet.'), h('span', {}, 'Drive to a corner of the part and press POINT HERE, or type its Ø and Z.')));
    P.pts.forEach((p, i) => list.append(P.row(i, { on: i === sel, go: target, gone: () => L().point >= 0 && L().cancelGo() }))); side.append(list);
    requestAnimationFrame(() => { const e = list.querySelector('.on'); if (e) list.scrollTop = Math.max(0, e.offsetTop - list.offsetTop - 70); });
  }
  const place = () => ({ d: dia(st().x.pos), z: st().z.pos });
  function mark(p) { if (!p) return; const q = { d: Number(p.d), z: Number(p.z), name: p.name }; if (!M.a || M.b) { M.a = q; M.b = null; } else M.b = q; paint(); }
  function measurePanel() {
    const live = h('div.lrows.tight'), R = ['Ø', 'Z', 'length', 'half angle', 'full angle', 'taper'].map((l) => { const b = h('b'); live.append(h('div.lr', {}, h('span', {}, l), b)); return b; }), use = h('button.big', { onclick: useTaper }, 'USE AS TAPER');
    const now = () => (M.a ? between(M.a, M.b || place()) : null); M.now = now;
    M.live = () => { const q = now(); use.disabled = !q || !q.n || q.half > 80; if (!q) { R.forEach((b) => { b.textContent = '—'; }); return; } R[0].textContent = num(q.dd); R[1].textContent = num(q.dz); R[2].textContent = num(q.len); R[3].textContent = `${q.half.toFixed(3)}°`; R[4].textContent = `${q.full.toFixed(3)}°`; R[5].textContent = q.n ? `1 : ${short(q.n, 2)}` : 'none'; };
    side.append(h('div.lhead', {}, h('b.dmt', {}, 'MEASURE'), h('div.sp'), h('button', { onclick: () => { M = null; paint(); } }, 'CLOSE')), h('div.dhint', {}, !M.a ? 'Touch one end with the tool, or tap a point' : M.b ? `${M.a.name || 'Start'} to ${M.b.name || 'here'}` : `From ${M.a.name || 'the start'} to the tool. Drive to the other end, or tap a point`), live, h('div.sp'), h('div.lpair', {}, h('button.big' + (M.a ? '' : '.primary'), { onclick: () => { M.a = place(); M.b = null; paint(); } }, M.a ? 'START AGAIN' : 'START HERE'), use)); M.live();
  }
  async function useTaper() {
    const q = M.now(), a = M.a, b = M.b || place(), out = (b.z - a.z) * (b.d - a.d) >= 0; if (!q || !q.n) return; M = null; if (app.go('lathe') === false) return; await L().openTab('taper'); app.els.setup({ mode: MODE.TAPER, cone: 1 / q.n, aux: out }).then(() => toast(`Taper 1 : ${short(q.n, 2)}, ${q.half.toFixed(3)}° half angle`, 'ok')).catch(L().err);
  }

  // ---------------------------------------------------------------- everything that is not needed all the time
  function more() {
    const sw = (k, ic, label, sub) => { const b = h('button.dmore' + (O[k] ? '.on' : ''), { onclick: () => { O[k] = !O[k]; store(); b.classList.toggle('on', O[k]); if (k === 'sound' && O[k]) beep(80, 880); if (k === 'stop' && L().go) L().cancelGo(); paint(); } }, icon(ic), h('b', {}, label), h('span', {}, sub)); return b; };
    const act = (ic, label, sub, fn, off) => h('button.dmore', { disabled: off ? true : null, onclick: () => { close(); fn(); } }, icon(ic), h('b', {}, label), h('span', {}, sub)); let close = null;
    sheet({ title: 'More', width: 1060, body: (done) => { close = done; return h('div', {}, h('div.dmores', {}, act('undo', 'UNDO', 'the last change of the points', P.undo, !P.canUndo()), act('measure', 'MEASURE', 'distance, angle, taper', () => { M = { a: null, b: null }; paint(); }), act('zeros', 'ZEROS & LIMITS', 'touch off, chuck limit', () => { app.go('lathe', 'zeros'); L().zeros(true, 'dro'); }), act('library', 'MY SHAPES', P.name || 'save and load', P.shapes)),
      h('div.label', { style: { margin: '14px 0 6px' } }, 'On or off'), h('div.dmores', {}, sw('stop', 'stopat', 'STOP THERE', 'the joystick stops at the point'), sw('sound', 'sound', 'SOUND', 'beeps near the point'), sw('part', 'part', 'PART', 'line and distance'), sw('names', 'names', 'NAMES', 'beside the points'), sw('lock', 'lock', 'LOCK', 'a touch moves no point')),
      h('div.row.end', { style: { marginTop: '14px' } }, h('button.big.danger', { disabled: P.pts.length ? null : true, onclick: () => { done(); L().cancelGo(); P.clear(); } }, 'CLEAR ALL POINTS'))); } });
  }

  // ---------------------------------------------------------------- painting
  function paintAlarm(s) { const t = !app.els.connected ? 'NO LINK' : s && (s.alarm || (s.estop ? 'E-STOP' : '')) || ''; if (t === alarmOn) return; alarmOn = t; clear(over); over.classList.toggle('on', !!t); if (t) alarm.paint(over, t); }
  function paint() {
    if (!shown || !app.lathe) return; const s = st(), q = L(); numbers(s); again.paint(s); barb.paint(s); paintAlarm(s); const t = app.tool(app.active.tool), k = JSON.stringify([P.section, P.hist.size, P.pts, P.bar, P.face, P.turned, O, auto, q.point, !!q.go, M && [M.a, M.b], app.active.tool, P.name]); if (M && M.live && k === sig) M.live();
    if (k !== sig) {
      sig = k; paintSide(); work.classList.toggle('wide', !O.list && !M && P.section < 0); listBtn.classList.toggle('on', O.list && !M); for (const b of scaleBar.children) b.classList.toggle('on', b.dataset.s === O.scale); autoBtn.classList.toggle('on', auto); step.lastChild.style.display = q.go || auto ? '' : 'none'; step.style.display = P.pts.length ? '' : 'none';
      toolName.textContent = t ? t.id : 'TOOL'; toolIcon(pic, t || { kind: 'turn' }, { pad: 2, live: t && isLive(t) ? t.live || 'radial' : null }); requestAnimationFrame(() => view.resize());
    }
    draw(s);
  }
  function status(s) {
    const now = performance.now(), r = Math.abs(s.x.pos), z = s.z.pos;
    if (was) { const dz = z - was.z, dr = r - was.r; if (Math.hypot(dz, dr) > 0.02) { const l = Math.hypot(dz, dr); dir = { z: dz / l, r: dr / l }; } }
    was = { z, r }; if (!feedAt) feedAt = { t: now, z, r }; else if (now - feedAt.t > 400) { const f = s.rpm > 20 ? Math.hypot(z - feedAt.z, r - feedAt.r) / ((now - feedAt.t) / 60000 * s.rpm) : 0; feed = f > 0.004 ? (feed ? 0.5 * feed + 0.5 * f : f) : 0; feedAt = { t: now, z, r }; }
    if (byHand(s)) { sameBar(); if (stock) { stock.setTool(app.tool(app.active.tool) || { kind: 'turn' }); if (app.zeroing) stock.last = null; else stock.follow(s.x.pos, z); } }
    if (!shown) return; follow(s); sing(); paint();
  }
  P.on(() => { if (shown) paint(); }); P.shifted = (d) => { if (stock) stock.shift(d); };
  return {
    status, conn() { was = feedAt = null; if (shown) paint(); },
    show() { shown = true; sig = ''; requestAnimationFrame(() => { view.resize(); paint(); }); }, hide() { shown = false; auto = false; }, theme() { view.touch(); },
    active() { if (stock) stock.last = null; sig = ''; paint(); },
    line(s) {
      const O2 = (line, kind = '') => ({ state: 'IDLE', cls: 'idle', line, kind }), d = dia(s.x.pos); if (askLimits(s)) return O2('Is the chuck limit still right? MORE, then ZEROS & LIMITS', 'warn'); if (s.promptKind === 2 && s.prompt && /limit|jaws|target|guide/i.test(s.prompt)) return O2(s.prompt, 'warn');
      if (!(s.rpm > 0)) return O2('The spindle stands'); return O2(`${Math.round(Math.PI * d * s.rpm / 1000)} m/min at Ø${short(d, 1)}${feed ? `\n${feed.toFixed(2)} mm per turn` : ''}`);
    },
    get view() { return view; }, get stock() { return stock; }, options: O, setAuto, newBar,
  };
}
