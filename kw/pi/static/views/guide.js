// DRO guiding mode, full screen, made to be read from the handwheels: one huge "how far to go", an arrow that says
// which way, a bar that fills as you get close. The ELS stops the axis on the target, and the screen goes to the next
// step by itself, so nobody has to touch it with oily hands. ELS cycles: sizes are sent, START is on the machine.
import { h, clear, fmt, toast, numpad } from '../ui.js';
import { B } from '../els.js';
import { guidePlan, generate } from '../gen.js';
import { simulate } from '../stock.js';
import { Section2D, tintFor } from '../viz2d.js';

const ARRIVE = 0.0051, HOLD_MS = 450;
const WORD = { tool: 'TOOL', move: 'MOVE', cut: 'CUT', retract: 'BACK OFF', cycle: 'ELS CUTS', measure: 'MEASURE', index: 'INDEX', note: 'BY HAND' };

export function guideView(app, { onClose }) {
  let st = null, steps = [], i = 0, prog = null, auto = true, style = 'cycle', arrivedAt = 0, sent = -1, from = null, ran = false, single = false, stopsSet = false;
  const err = (e) => toast(e.message, 'warn');
  const title = h('h2', {}, ''), sub = h('div.dim.small', {}, ''), bar = h('div.gbar', {}, h('i'));
  const styleSeg = h('div.seg', {}, ...[['cycle', 'ELS cuts'], ['hand', 'By hand']].map(([k, l]) => h('button', { 'data-k': k, onclick: () => { style = k; load(prog); } }, l)));
  const autoB = h('button.on', { onclick: () => { auto = !auto; autoB.classList.toggle('on', auto); } }, 'Auto next');
  const word = h('div.gword', {}, ''), say = h('div.gsay', {}, ''), arrow = h('div.garrow', {}, ''), num = h('div.gnum', {}, ''), unit = h('div.gunit', {}, ''), fill = h('i'), prox = h('div.gprox', {}, fill), extra = h('div.gextra', {}), side = h('div.gnext', {});
  const cv = h('canvas'), sec = new Section2D(cv);
  const next = h('button.big.primary', { onclick: () => go(1) }, 'Next ▶');
  const root = h('div.guidefs', {},
    h('div.ghead', {}, h('div', { style: { minWidth: 0 } }, title, sub), h('div.sp'), styleSeg, autoB, h('button', { onclick: close }, 'Exit')), bar,
    h('div.gmain', {}, h('div.gleft', {}, h('div.row', {}, word, say), h('div.gbig', {}, arrow, num), unit, prox, extra),
      h('div.gright', {}, h('div.gsec', {}, cv), side)),
    h('div.gfoot', {}, h('button.big', { onclick: () => go(-1) }, '◀ Back'), h('div.gdro', { 'data-dro': 1 }), h('div.sp'), next));

  function load(p) {
    prog = p; single = false;
    const ctx = { machine: app.machine, materials: app.materials, tools: app.tools };
    steps = guidePlan(p, ctx, { style }); i = 0;
    const r = generate(p, ctx);
    title.textContent = p.title || p.name || 'Program';
    sec.set({ stock: r.stock, model: r.errors.length ? null : simulate(r, p), tint: tintFor(p.material || ''), moves: null, faceStock: 0 });
    enter();
  }
  // one target typed on the Run screen: same big display, closes itself when done
  function one(axis, v) {
    single = true; prog = null; i = 0;
    steps = [axis === 'x' ? { phase: 'move', axis: 'x', dia: v, text: `Go to Ø${fmt(v)}`, title: '' } : { phase: 'move', axis: 'z', pos: v, text: `Go to Z ${fmt(v)}`, title: '' }];
    title.textContent = 'Go to size'; sec.set({ stock: { d: Math.max(20, axis === 'x' ? v * 1.3 : 30), len: 60 }, model: null, moves: null, faceStock: 0 });
    enter();
  }
  // the stops of an ELS cycle would block the next jog (backing off past the outside Ø): take them away again
  async function dropStops() { if (!stopsSet) return; stopsSet = false; for (const [ax, sd] of [['x', 'a'], ['x', 'b'], ['z', 'a'], ['z', 'b']]) await app.els.stopSet(ax, sd, null); }
  function close() { dropStops().catch(err); app.els.clearGuide().catch(() => {}); sent = 0; onClose(); }
  function go(d) { i = Math.max(0, Math.min(steps.length, i + d)); enter(); }

  const target = (s) => (s.axis === 'x' ? (s.dia !== undefined ? -s.dia / 2 : s.pos) : s.pos);
  async function enter() {
    const s = steps[i]; arrivedAt = 0; ran = false; from = null; root.classList.remove('hit');
    styleSeg.style.display = autoB.style.display = single ? 'none' : '';
    for (const b of styleSeg.children) b.classList.toggle('on', b.dataset.k === style);
    paint();
    const my = sent = Math.random();
    try {
      if (!s) { await app.els.clearGuide(); await dropStops(); return; }
      if (s.phase === 'cycle') { await app.els.clearGuide(); if (sent === my) { stopsSet = true; await app.els.setup(s.setup); } return; }
      await dropStops();
      if (sent !== my) return;
      if (['move', 'cut', 'retract'].includes(s.phase)) {
        if (s.feed && st && !st.on && Math.abs(Math.abs(st.pitch) - s.feed) > 1e-6) await app.els.setup({ pitch: s.feed, aux: true });
        if (sent === my) await (s.axis === 'x' ? app.els.guideXPos(target(s)) : app.els.guideZ(s.pos));
      } else await app.els.clearGuide();
    } catch (e) { err(e); }
  }

  function paint() {
    const s = steps[i], n = steps.length;
    bar.firstChild.style.width = `${Math.round(i / Math.max(1, n) * 100)}%`;
    sub.textContent = single ? 'the axis stops there by itself' : s ? `${s.title}${s.passes > 1 && s.phase !== 'cycle' ? ` · pass ${s.pass} of ${s.passes}` : ''} · step ${i + 1} of ${n}` : 'finished';
    clear(extra); clear(side); arrow.textContent = ''; num.textContent = ''; unit.textContent = ''; prox.style.visibility = 'hidden'; num.className = 'gnum';
    next.style.display = s ? '' : 'none';
    if (!s) { word.textContent = 'DONE'; word.className = 'gword ok'; say.textContent = single ? 'On size' : 'All steps done. Measure the part.'; num.textContent = '✓'; num.className = 'gnum ok'; return; }
    word.textContent = WORD[s.phase]; word.className = `gword ${s.phase}`; say.textContent = s.text;
    if (['move', 'cut', 'retract', 'index'].includes(s.phase)) { prox.style.visibility = ''; next.textContent = 'Skip ▶'; } else next.textContent = 'Next ▶';
    if (s.phase === 'cycle') { num.classList.add('txt'); num.textContent = 'START'; unit.textContent = 'on the machine: first press shows the approach, second one runs'; }
    if (s.phase === 'tool') { num.classList.add('txt'); num.textContent = s.tool; unit.textContent = 'change the tool, then Next'; }
    if (s.phase === 'note') { num.classList.add('txt'); num.textContent = 'by hand'; }
    if (s.phase === 'measure') {
      num.classList.add('txt'); num.textContent = s.dia ? `Ø${fmt(s.dia)}` : 'nut?';
      if (s.dia) extra.append(h('button.big', { onclick: async () => { const v = await numpad({ title: 'Measured diameter', unit: 'mm', hint: `should be ${fmt(s.dia)}. The ELS corrects X, so the next cut comes out right.` }); if (v > 0) { try { await correct(v, s.dia); go(1); } catch (e) { err(e); } } } }, 'Type what you measured'));
    }
    if (s.rpm || s.feed) extra.append(h('span.gchip', { 'data-rpm': s.rpm || 0 }, ''), h('span.gchip', {}, `feed ${fmt(s.feed)} mm/rev`));
    if (s.phase === 'cycle') extra.append(h('span.gchip', {}, `${s.passes} ${s.passes === 1 ? 'pass' : 'passes'}`));
    for (const q of steps.slice(i + 1, i + 5)) side.append(h('div', {}, h('b', {}, WORD[q.phase]), q.text));
  }
  // the part is v where the DRO believes it cut "want": shift the X origin by the difference
  async function correct(v, want) { const now = 2 * Math.abs(st.x.pos); await app.els.num(Math.max(0.001, now + (v - want))); await app.els.tap(B.DIAMETER); toast(`X corrected by ${fmt(v - want)} mm on the diameter`, 'ok'); }

  function status(s0) {
    st = s0; const s = steps[i];
    const dro = root.querySelector('[data-dro]'); dro.textContent = `Ø${(2 * Math.abs(st.x.pos)).toFixed(3)}    Z ${st.z.pos.toFixed(3)}    ${st.rpm} rpm`;
    const chip = extra.querySelector('[data-rpm]');
    if (chip && s) { const want = s.rpm, off = Math.abs(st.rpm - want) > 0.25 * want; chip.textContent = off ? `${want} rpm (now ${st.rpm})` : `${st.rpm} rpm ✓`; chip.classList.toggle('warn', off); }
    sec.set({ tool: { d: 2 * Math.abs(st.x.pos), z: st.z.pos }, guide: s && ['move', 'cut', 'retract'].includes(s.phase) ? (s.axis === 'x' ? { axis: 'x', d: 2 * Math.abs(target(s)) } : { axis: 'z', z: s.pos }) : null, stops: s && s.phase === 'cycle' ? [st.z.stopA, st.z.stopB] : null });
    if (!s) return;
    if (s.phase === 'cycle') {
      if (st.on) { ran = true; num.textContent = `${Math.max(1, st.op)}/${s.passes}`; unit.textContent = 'the ELS is cutting. Hand near STOP.'; }
      else if (ran) { ran = false; if (auto) go(1); } else if (st.setup) unit.textContent = st.prompt;
      return;
    }
    let d;
    if (s.phase === 'index') { d = ((s.c - st.c) % 360 + 540) % 360 - 180; }
    else if (['move', 'cut', 'retract'].includes(s.phase)) d = s.axis === 'x' ? 2 * (Math.abs(target(s)) - Math.abs(st.x.pos)) : s.pos - st.z.pos;
    else return;
    if (from === null) from = Math.max(Math.abs(d), 0.5);
    const lim = s.phase === 'index' ? 0.2 : ARRIVE * (s.axis === 'x' ? 2 : 1), a = Math.abs(d);
    const done = a <= lim || (s.phase === 'retract' && (s.axis === 'x' ? d < 0 : Math.sign(d) !== Math.sign(s.pos - (steps[i - 1] && steps[i - 1].pos !== undefined ? steps[i - 1].pos : 0)) && s.pos < 0 && d > 0));
    num.textContent = done ? '✓' : a.toFixed(s.phase === 'index' ? 1 : a >= 100 ? 2 : 3);
    num.className = `gnum ${done ? 'ok' : a < 0.5 ? 'near' : a < 5 ? 'close' : ''}`;
    arrow.textContent = done ? '' : s.phase === 'index' ? '⟳' : s.axis === 'x' ? (d < 0 ? '▲' : '▼') : (d > 0 ? '◀' : '▶');
    unit.textContent = done ? 'on target' : s.phase === 'index' ? 'degrees to go' : s.axis === 'x' ? `mm on Ø to go · X ${d < 0 ? 'in, toward the centre' : 'out, toward you'}` : `mm to go · Z ${d > 0 ? 'toward the chuck' : 'away from the chuck'}`;
    fill.style.width = `${Math.round(100 * (1 - Math.min(1, a / from)))}%`; fill.className = done ? 'ok' : a < 0.5 ? 'near' : '';
    root.classList.toggle('hit', done);
    if (done && !arrivedAt) arrivedAt = performance.now();
    if (!done) arrivedAt = 0;
    if (done && (auto || single) && performance.now() - arrivedAt > HOLD_MS) { arrivedAt = Infinity; if (single) { go(1); setTimeout(() => { if (single && i >= steps.length) close(); }, 900); } else go(1); }
  }
  return { root, at(sty, k) { if (sty && sty !== style) { style = sty; load(prog); } if (k) { i = k; enter(); } }, load, one, status, close, get step() { return steps[i]; }, get index() { return i; }, get count() { return steps.length; }, resize() { sec.resize(); sec.fit(); sec.draw(); } };
}
