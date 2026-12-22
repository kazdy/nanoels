// DRO: the big readout, laid out like TouchDRO. Big digits per axis with ABS / INC and Zero, a layout view with a cross at the
// tool, and a list on the right: your own points or the steps of a part. Pick anything from the list and the readouts turn
// into "to go": turn the handwheels until they read zero. The ELS stops the axis on the target, and a part goes to its next
// step by itself, so nobody has to touch the screen with oily hands.
import { h, clear, fmt, toast, numpad, pick } from '../ui.js';
import { B } from '../els.js';
import { guidePlan, generate } from '../gen.js';
import { simulate } from '../stock.js';
import { Section2D, tintFor } from '../viz2d.js';
import { MODE, MAX_DIA } from '../threads.js';
import { openPicker, threadSetup } from './picker.js';
import { cutting } from '../cutting.js';

const ARRIVE = 0.0051, HOLD_MS = 450;
const WORD = { tool: 'TOOL', move: 'GO TO', cut: 'CUT', retract: 'BACK OFF', cycle: 'ELS CUTS', measure: 'MEASURE', index: 'INDEX', note: 'BY HAND' };
const KEY = 'kw-dro-points';
const loadPoints = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const MOVES = ['move', 'cut', 'retract'];
const TKEY = 'kw-dro-tools';                 // { cur, off: { T1: { x, z } } }: where each tool tip is, against the first one
const loadTools = () => { try { return JSON.parse(localStorage.getItem(TKEY)) || { cur: null, off: {} }; } catch { return { cur: null, off: {} }; } };

export function mount(el, app) {
  let st = null, shown = false;
  let radius = false, vc = false, mode = { x: 'abs', z: 'abs' }, inc = { x: 0, z: 0 };        // inc: ELS position that reads 0
  let points = loadPoints(), sel = -1, go1 = null, active = 'x', tab = 'points', last = null;   // go1: one typed target
  let prog = null, steps = [], groups = [], i = 0, auto = true, style = 'cycle', arrivedAt = 0, sent = 0, ran = false, from = {}, stopsSet = false, feed = 0, prev = null;
  const err = (e) => toast(e.message, 'warn');

  // ---------------------------------------------------------------- readouts
  const axis = (k) => {
    const lab = h('button.dax', { onclick: () => k === 'x' && (radius = !radius, paint()) }, h('b', {}, k.toUpperCase()), h('i', {}, ''));
    const tag = h('span.dtag', {}, ''), ref = h('span.dref', {}, ''), num = h('div.dnum', {}, '—'), fill = h('i');
    const val = h('button.dval', { onclick: () => preset(k) }, h('div.dtop', {}, tag, ref), num, h('div.dbar', {}, fill));
    const zero = h('button.dzero', { onclick: () => setZero(k) }, 'ZERO'), md = h('button.dmode', { onclick: () => { mode[k] = mode[k] === 'abs' ? 'inc' : 'abs'; paint(); } }, 'ABS');
    return { root: h('div.drow', {}, lab, val, h('div.dbtn', {}, zero, md)), lab, tag, ref, num, fill, zero, md };
  };
  const ax = { x: axis('x'), z: axis('z') };
  const sNum = h('b', {}, '0'), sUnit = h('button.dmode', { onclick: () => { vc = !vc; paint(); } }, 'rpm'), fNum = h('b', {}, '0.00');
  const sRow = h('div.dspin', {}, h('div.dax', {}, h('b', {}, 'S')), h('div.dcell', {}, sNum, sUnit), h('div.dcell', {}, fNum, h('span', {}, 'mm/rev now')));

  // ---------------------------------------------------------------- what to do now + Back / Next (always in the same place)
  const word = h('div.gword', {}, ''), say = h('div.dsay', {}, ''), chips = h('div.dchips', {});
  const back = h('button', { onclick: () => step(-1) }, '◀'), next = h('button.primary', { onclick: () => step(1) }, 'Next ▶');
  const strip = h('div.dstrip', {}, h('div.dtell', {}, h('div.row', {}, word, say), chips), h('div.gfoot', {}, back, next));
  const left = h('div.dleft', {}, ax.x.root, ax.z.root, sRow, strip);

  // ---------------------------------------------------------------- layout view and list
  const cv = h('canvas'), sec = new Section2D(cv);
  const tabs = h('div.seg.dtabs', {}, ...[['points', 'Points'], ['part', 'Part']].map(([k, l]) => h('button', { 'data-k': k, onclick: () => { tab = k; list(); } }, l)));
  const tools = h('div.dtools', {}), rows = h('div.drows', {});
  const right = h('div.dright', {}, h('div.dplot', {}, cv), h('div.dhead', {}, tabs, tools), rows);
  el.append(h('div.drofs', {}, left, right));

  // ---------------------------------------------------------------- targets (ELS coordinates: X radius with sign, Z)
  const cur = () => steps[i];
  function targets() {
    if (prog) {
      const s = cur(); if (!s || !MOVES.includes(s.phase)) return {};
      const g = groups.find((q) => i >= q.a && i <= q.b), t = {};
      if (s.axis === 'x') t.x = s.dia; else t.z = s.pos;
      for (const q of steps.slice(g.a, g.b + 1)) {                    // the other axis: where this pass goes
        if (t.x === undefined && q.phase === 'move' && q.axis === 'x') t.x = q.dia;
        if (t.z === undefined && q.phase === 'cut' && q.axis === 'z') t.z = q.pos;
      }
      return t;
    }
    const p = go1 || points[sel]; return p ? { x: p.d ?? undefined, z: p.z ?? undefined } : {};
  }
  const toGo = (k, t) => (k === 'x' ? 2 * (Math.abs(t.x / 2) - Math.abs(st.x.pos)) : t.z - st.z.pos);

  async function guide(k, t) {                                         // the ELS stops this axis on the target
    active = k; from[k] = null; arrivedAt = 0;
    try { if (k === 'x' && t.x !== undefined) await app.els.guideXPos(-t.x / 2); else if (k === 'z' && t.z !== undefined) await app.els.guideZ(t.z); } catch (e) { err(e); }
  }
  function select(n) { go1 = null; sel = sel === n ? -1 : n; const t = targets(); if (sel < 0) app.els.clearGuide().catch(() => {}); else guide(t.x !== undefined && Math.abs(toGo('x', t)) > ARRIVE ? 'x' : t.z !== undefined ? 'z' : 'x', t); paint(); list(); }
  function goTo(k, v) { closePart(); sel = -1; go1 = { name: k === 'x' ? `Ø${fmt(v)}` : `Z ${fmt(v)}`, [k === 'x' ? 'd' : 'z']: v }; guide(k, targets()); paint(); list(); }

  // This place has this position. With a tool chosen that has no offset yet, the correction is the offset of that tool.
  async function setPos(k, pos) {
    const d = pos - st[k].pos, o = tl.cur && tl.off[tl.cur];
    await app.els.pos(k, pos);
    if (o && o[k] === undefined) { o[k] = (base(k) ?? 0) + d; saveTools(); toast(`${tl.cur}: ${k.toUpperCase()} remembered`, 'ok'); }
    mode[k] = 'abs'; paint();
  }
  async function preset(k) {                                           // tap the digits: say what this position is
    if (!st || st.on) return;
    const v = await numpad(k === 'x' ? { title: 'The diameter here is', unit: 'mm', hint: 'touch the part, measure it, type the diameter', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) } : { title: 'Z here is', unit: 'mm', allowNeg: true, hint: '0 = the face of the part' });
    if (v === null || v === '' || v === 'auto' || (k === 'x' && !(v > 0))) return;
    setPos(k, k === 'x' ? -v / 2 : Number(v)).catch(err);
  }

  // ---------------------------------------------------------------- tools: change the tool, keep the sizes
  let tl = loadTools();
  const saveTools = () => { try { localStorage.setItem(TKEY, JSON.stringify(tl)); } catch { /* sandboxed page */ } };
  const base = (k) => { for (const id in tl.off) if (id !== tl.cur && tl.off[id][k] !== undefined && id === tl.prev) return tl.off[id][k]; return undefined; };
  async function useTool(id) {
    const a = tl.cur && tl.off[tl.cur], known = tl.off[id];
    if (id === tl.cur) return;
    if (!Object.keys(tl.off).length || !tl.cur) { tl = { cur: id, prev: null, off: { ...tl.off, [id]: known || { x: 0, z: 0 } } }; saveTools(); toast(`${id} is the reference: set Ø and Z with it`, 'ok'); paint(); return; }
    const miss = [];
    try { for (const k of ['x', 'z']) if (known && known[k] !== undefined && a[k] !== undefined) await app.els.pos(k, st[k].pos + known[k] - a[k]); else miss.push(k); } catch (e) { err(e); return; }
    tl.prev = tl.cur; tl.cur = id; if (!known) tl.off[id] = {}; saveTools(); paint();
    toast(miss.length ? `${id} is new: touch the part and press ${miss.includes('x') ? 'Measured Ø' : ''}${miss.length > 1 ? ' and ' : ''}${miss.includes('z') ? 'Z = 0' : ''}, it will be remembered` : `${id}: sizes moved to its tip`, 'ok');
  }
  async function pickTool() {
    const v = await pick({ title: 'Which tool is in the holder?', items: [...app.tools.map((t) => ({ value: t.id, label: `${t.id}  ${t.name}`, sub: t.id === tl.cur ? 'in use' : tl.off[t.id] && tl.off[t.id].x !== undefined && tl.off[t.id].z !== undefined ? 'offset known' : 'not touched off yet' })), { value: '__forget', label: 'Forget all offsets', sub: 'after the holders were moved' }] });
    if (v === '__forget') { tl = { cur: null, off: {} }; saveTools(); paint(); } else if (v) useTool(v);
  }

  // ---------------------------------------------------------------- quick work straight from the DRO
  async function turnTo() {
    if (!st || st.on) return;
    const now = 2 * Math.abs(st.x.pos);
    const d = await numpad({ title: 'Turn to diameter', unit: 'mm', hint: `the cut starts here: Ø${fmt(now)}, Z ${fmt(st.z.pos)}`, check: (q) => (q >= now ? `Must be smaller than Ø${fmt(now)}, where the tool stands` : null) });
    if (!(d > 0)) return;
    const z = await numpad({ title: 'How long? End Z', unit: 'mm', hint: 'from the face towards the chuck', check: (q) => (q <= st.z.pos ? `Must be larger than Z ${fmt(st.z.pos)}` : null) });
    if (z === null || z === '' || z === 'auto') return;
    const mat = app.material((app.program && app.program.material) || 'c45'), cd = mat && cutting({ material: mat, kind: 'rough', dia: now, machine: app.machine }), ok = cd && !cd.error;
    const passes = Math.max(1, Math.ceil((now - d) / 2 / ((ok && cd.ap) || 0.5) - 1e-6));
    try { await app.els.setup({ mode: MODE.TURN, pitch: ok ? cd.f : 0.1, passes, aux: true, zr: st.z.pos, zl: Number(z), xo: -now / 2, xi: -d / 2 }); toast(`Ø${fmt(now)} to Ø${fmt(d)} in ${passes} ${passes === 1 ? 'pass' : 'passes'}: press START`, 'ok', 5000); } catch (e) { err(e); }
  }
  const feedNow = (v) => app.els.setup({ mode: st.mode === MODE.XFEED ? MODE.XFEED : MODE.FEED, pitch: v * (st.pitch < 0 ? -1 : 1) }).then(() => toast(`Feed ${fmt(v)} mm/rev: START feeds, STOP ends`, 'ok')).catch(err);
  const threadNow = (p, o) => app.els.setup(threadSetup(p, o)).then(() => { app.go('run'); toast(`${p.label} is set. First the ${o && o.aux === false ? 'hole' : 'bar'} on size, then the thread`, 'ok', 5000); }).catch(err);
  const pickers = (t) => openPicker(app, t, { onFeed: feedNow, onThread: threadNow });
  async function typeGo(k) { const v = await numpad(k === 'x' ? { title: 'Go to diameter', unit: 'mm', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) } : { title: 'Go to Z', unit: 'mm', allowNeg: true }); if (v !== null && v !== '' && v !== 'auto' && (k === 'z' || v > 0)) goTo(k, Number(v)); }
  const key = (l, sub, fn, c = '') => h('button' + c, { onclick: fn }, l, h('span', {}, sub));
  const tSub = h('span', {}, ''), fSub = h('span', {}, '');
  const quick = h('div.dstrip.quick', {},
    key('Measured Ø', 'X from a measurement', () => preset('x')), key('Z = 0', 'the tool is on the face', () => setPos('z', 0).catch(err)), key('Go to Ø', 'the axis stops there', () => typeGo('x')), key('Go to Z', 'the axis stops there', () => typeGo('z')),
    key('Turn to size', 'Ø and length, ELS cuts', turnTo, '.main'), key('Thread', 'M, UN, G', () => pickers('metric'), '.main'), h('button.main', { onclick: () => pickers('feed') }, 'Feed', fSub), h('button', { onclick: pickTool }, 'Tool', tSub));

  function setZero(k) {                                                // Zero belongs to what is shown: ABS = the part zero, INC = from here
    if (!st) return;
    if (mode[k] === 'inc') { inc[k] = st[k].pos; paint(); } else if (k === 'x') { mode.x = 'inc'; inc.x = st.x.pos; toast('X counts from here (INC). ABS of X comes from Measured Ø.'); paint(); } else app.els.tap(B.Z).catch(err);
  }

  // ---------------------------------------------------------------- a part, step by step
  function group() {                                                   // moves of one pass are one line in the list
    groups = [];
    steps.forEach((s, n) => {
      const g = groups[groups.length - 1];
      if (g && MOVES.includes(s.phase) && g.move && g.op === s.op && g.pass === s.pass && g.passes === s.passes && !(s.phase === 'move' && steps[n - 1].phase === 'retract')) { g.b = n; g.steps.push(s); } else groups.push({ a: n, b: n, op: s.op, pass: s.pass, passes: s.passes, move: MOVES.includes(s.phase), steps: [s] });
    });
    for (const g of groups) {
      const s = g.steps[0];
      if (!g.move) { g.word = WORD[s.phase]; g.text = s.text; continue; }
      const x = g.steps.find((q) => q.axis === 'x' && q.phase === 'move'), c = g.steps.find((q) => q.phase === 'cut') || s;
      g.word = s.passes > 1 ? `PASS ${s.pass}/${s.passes}` : 'PASS';
      const zm = g.steps.find((q) => q.axis === 'z' && q.phase === 'move');
      g.text = c.axis === 'z' && x ? `Ø${fmt(x.dia)}  →  Z ${fmt(c.pos)}` : c.axis === 'x' && zm ? `Z ${fmt(zm.pos)}  →  ${c.dia > 0 ? `Ø${fmt(c.dia)}` : 'centre'}` : c.text; g.d = x && x.dia; g.z = c.axis === 'z' ? c.pos : undefined;
    }
  }
  function load(p) {
    prog = p; sel = -1; go1 = null; tab = 'part';
    const ctx = { machine: app.machine, materials: app.materials, tools: app.tools };
    steps = guidePlan(p, ctx, { style }); i = 0; group();
    const r = generate(p, ctx);
    sec.set({ stock: r.stock, model: r.errors.length ? null : simulate(r, p), tint: tintFor(p.material || ''), moves: null, faceStock: 0, bare: false });
    enter();
  }
  // the stops of an ELS cycle would block the next jog (backing off past the outside Ø): take them away again
  async function dropStops() { if (!stopsSet) return; stopsSet = false; for (const [a, b] of [['x', 'a'], ['x', 'b'], ['z', 'a'], ['z', 'b']]) await app.els.stopSet(a, b, null); }
  function closePart() { if (!prog) return; prog = null; steps = []; groups = []; i = 0; sent = 0; dropStops().catch(err); plain(); }
  function close() { closePart(); sel = -1; go1 = null; app.els.clearGuide().catch(() => {}); paint(); list(); }
  function step(d) {
    if (prog) { i = Math.max(0, Math.min(steps.length, i + d)); enter(); return; }
    if (!points.length) return;
    const n = sel < 0 ? (d > 0 ? 0 : points.length - 1) : (sel + d + points.length) % points.length; sel = -1; select(n);
  }
  async function enter() {
    const s = cur(); arrivedAt = 0; ran = false; from = {}; if (s && s.axis) active = s.axis;
    paint(); list();
    const my = sent = Math.random();
    try {
      if (!s) { await app.els.clearGuide(); await dropStops(); return; }
      if (s.phase === 'cycle') { await app.els.clearGuide(); if (sent === my) { stopsSet = true; await app.els.setup(s.setup); } return; }
      await dropStops();
      if (sent !== my) return;
      if (MOVES.includes(s.phase)) {
        if (s.feed && st && !st.on && Math.abs(Math.abs(st.pitch) - s.feed) > 1e-6) await app.els.setup({ pitch: s.feed, aux: true });
        if (sent === my) await (s.axis === 'x' ? app.els.guideXPos(s.dia !== undefined ? -s.dia / 2 : s.pos) : app.els.guideZ(s.pos));
      } else await app.els.clearGuide();
    } catch (e) { err(e); }
  }
  // the part is v where the DRO believes it cut "want": shift the X origin by the difference
  async function correct(v, want) { const now = 2 * Math.abs(st.x.pos); await app.els.num(Math.max(0.001, now + (v - want))); await app.els.tap(B.DIAMETER); toast(`X corrected by ${fmt(v - want)} mm on the diameter`, 'ok'); }
  async function choose() {
    const items = [];
    if (app.program) items.push({ value: '__draft', label: app.program.title || app.program.name || 'Current part', sub: 'from Create' });
    for (const p of await app.api.programs().catch(() => [])) if (p.kind !== 'gcode') items.push({ value: p.name, label: p.title, sub: p.material });
    if (!items.length) { toast('Pick a ready program or make one in Create first', 'warn'); app.go('programs'); return; }
    const v = await pick({ title: 'Which part?', items });
    if (v) load(v === '__draft' ? app.program : await app.api.program(v));
  }

  // ---------------------------------------------------------------- points
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(points)); } catch { /* sandboxed page: kept until reload */ } };
  function addHere() { points.push({ name: `P${points.length + 1}`, d: +(2 * Math.abs(st.x.pos)).toFixed(3), z: +st.z.pos.toFixed(3) }); save(); paint(); list(); }
  async function addTyped() {
    const d = await numpad({ title: 'Diameter of the point', unit: 'mm', hint: 'Cancel = this point has no diameter' });
    const z = await numpad({ title: 'Z of the point', unit: 'mm', allowNeg: true, hint: 'from the face; Cancel = no Z' });
    const p = { name: `P${points.length + 1}`, d: d > 0 ? d : null, z: z === null || z === '' ? null : Number(z) };
    if (p.d === null && p.z === null) return;
    points.push(p); save(); paint(); list();
  }
  function list() {
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.k === tab);
    clear(tools); clear(rows);
    if (tab === 'points') {
      tools.append(h('button.sm', { onclick: addHere }, '+ Here'), h('button.sm', { onclick: addTyped }, '+ Type'));
      if (!points.length) rows.append(h('div.dempty', {}, h('b', {}, 'No points yet'), h('span', {}, 'Drive somewhere and press + Here, or type a diameter and Z. Then tap a point: the readouts show how far to go.')));
      points.forEach((p, n) => rows.append(h('div.dpt' + (n === sel ? '.on' : ''), {}, h('button.dpick', { onclick: () => { closePart(); select(n); } }, h('b', {}, p.name), h('span', {}, p.d === null ? '—' : `Ø${fmt(p.d)}`), h('span', {}, p.z === null ? '—' : `Z ${fmt(p.z)}`)),
        h('button.ghost.ddel', { 'aria-label': `Delete ${p.name}`, onclick: () => { points.splice(n, 1); if (sel >= 0) { sel = -1; app.els.clearGuide().catch(() => {}); } save(); paint(); list(); } }, '✕'))));
    } else if (!prog) {
      rows.append(h('div.dempty', {}, h('b', {}, 'No part loaded'), h('span', {}, 'Load a drawing from Create or a ready program: it becomes a list of passes, and the readouts count down to each one.'), h('button.primary', { onclick: choose }, 'Load a part')));
    } else {
      tools.append(...[['cycle', 'ELS cuts'], ['hand', 'By hand']].map(([k, l]) => h('button.sm' + (style === k ? '.on' : ''), { onclick: () => { style = k; load(prog); } }, l)), h('button.sm' + (auto ? '.on' : ''), { onclick: () => { auto = !auto; list(); } }, 'Auto next'), h('button.sm', { onclick: close }, 'Close'));
      groups.forEach((g) => { const on = i >= g.a && i <= g.b, done = i > g.b; const r = h('button.dstep' + (on ? '.on' : done ? '.done' : ''), { onclick: () => { i = g.a; enter(); } }, h('b', {}, done ? '✓' : g.word), h('span', {}, g.text)); rows.append(r); if (on) requestAnimationFrame(() => { rows.scrollTop = Math.max(0, r.offsetTop - rows.offsetTop - 60); }); });
    }
  }
  function plain() { const d = Math.max(20, 1.25 * Math.max(2 * Math.abs(st ? st.x.pos : 0), ...points.map((p) => p.d || 0))); sec.set({ stock: { d, len: Math.max(40, ...points.map((p) => (p.z || 0) + 10)) }, model: null, moves: null, faceStock: 0, tint: null, bare: true }); }

  // ---------------------------------------------------------------- painting
  function paint() {
    const s = prog ? cur() : null, t = targets(), any = t.x !== undefined || t.z !== undefined;
    clear(chips); word.className = 'gword';
    back.disabled = next.disabled = !prog && !points.length;
    next.textContent = prog && s && MOVES.includes(s.phase) ? 'Skip ▶' : 'Next ▶';
    if (prog && !s) { word.textContent = 'DONE'; word.classList.add('ok'); say.textContent = 'All steps done. Measure the part.'; }
    else if (s) {
      word.textContent = WORD[s.phase]; word.classList.add(s.phase); say.textContent = s.text;
      if (s.phase === 'cycle') chips.append(h('span.gchip', { 'data-cyc': 1 }, 'START on the machine'), h('span.gchip', {}, `${s.passes} ${s.passes === 1 ? 'pass' : 'passes'}`));
      if (s.phase === 'measure' && s.dia) chips.append(h('button.sm.primary', { onclick: async () => { const v = await numpad({ title: 'Measured diameter', unit: 'mm', hint: `should be ${fmt(s.dia)}. The ELS corrects X, so the next cut comes out right.` }); if (v > 0) { try { await correct(v, s.dia); step(1); } catch (e) { err(e); } } } }, 'Type what you measured'));
      if (s.rpm) chips.append(h('span.gchip', { 'data-rpm': s.rpm }, `${s.rpm} rpm`));
      if (s.feed) chips.append(h('span.gchip', {}, `feed ${fmt(s.feed)}`));
    } else if (any) { const p = go1 || points[sel]; word.textContent = 'GO TO'; word.classList.add('move'); say.textContent = [p.d != null ? `Ø${fmt(p.d)}` : '', p.z != null ? `Z ${fmt(p.z)}` : ''].filter(Boolean).join('   '); chips.append(h('span.gchip', {}, 'turn until it reads 0.000'), h('button.sm', { onclick: close }, 'Cancel')); }
    const idle = !prog && !any;
    if (idle !== !!quick.isConnected) (idle ? strip : quick).replaceWith(idle ? quick : strip);
    tSub.textContent = tl.cur ? `${tl.cur}${tl.off[tl.cur].x === undefined || tl.off[tl.cur].z === undefined ? ' · touch off' : ''}` : 'change, keep sizes'; if (st) fSub.textContent = `${fmt(Math.abs(st.pitch))} mm/rev`;
    if (st) numbers();
  }
  function numbers() {
    const t = targets(), s = prog ? cur() : null;
    for (const k of ['x', 'z']) {
      const A = ax[k], has = t[k] !== undefined, f = k === 'x' ? (radius ? 1 : 2) : 1;
      const pos = k === 'x' ? f * Math.abs(st.x.pos) : st.z.pos, rel = k === 'x' ? f * (Math.abs(st.x.pos) - Math.abs(inc.x)) : st.z.pos - inc.z;
      A.lab.lastChild.textContent = k === 'x' ? (radius ? 'radius' : 'Ø') : 'mm'; A.md.textContent = mode[k].toUpperCase(); A.md.classList.toggle('on', mode[k] === 'inc');
      let v = mode[k] === 'abs' ? pos : rel, near = '';
      if (has) {
        v = toGo(k, t) * (k === 'x' && radius ? 0.5 : 1); const a = Math.abs(v), hit = a <= ARRIVE * (k === 'x' ? 2 : 1); if (hit) v = 0;
        if (!from[k]) from[k] = Math.max(a, 0.5);
        A.fill.style.width = `${Math.round(100 * (1 - Math.min(1, a / from[k])))}%`; near = hit ? '.hit' : a < 0.5 ? '.near' : a < 5 ? '.close' : '.go';
        A.tag.textContent = hit ? 'ON TARGET' : 'TO GO'; A.ref.textContent = `${k === 'x' ? 'Ø' : 'Z '}${fmt(t[k])}  ·  now ${(k === 'x' ? 2 * Math.abs(st.x.pos) : st.z.pos).toFixed(3)}  ${hit ? '' : k === 'x' ? (toGo(k, t) < 0 ? '▲ in' : '▼ out') : (toGo(k, t) > 0 ? '◀ to the chuck' : '▶ to the tailstock')}`;
      } else { A.fill.style.width = '0%'; A.tag.textContent = mode[k] === 'abs' ? 'ABS' : 'INC'; A.ref.textContent = mode[k] === 'inc' ? `${k === 'x' ? 'Ø' : 'Z '}${(k === 'x' ? 2 * Math.abs(st.x.pos) : st.z.pos).toFixed(3)}` : ''; }
      A.num.textContent = v.toFixed(3).replace(/^-(0\.0+)$/, '$1').replace('-', '−');
      A.num.className = 'dnum' + near.replace('.', ' ') + (has && active !== k && near !== '.hit' ? ' dim' : '') + (A.num.textContent.length > 6 ? ' long' : '');
      A.root.classList.toggle('act', has && active === k);
    }
    sNum.textContent = vc ? (Math.PI * 2 * Math.abs(st.x.pos) * st.rpm / 1000).toFixed(0) : String(st.rpm); sUnit.textContent = vc ? 'm/min' : 'rpm'; fNum.textContent = feed.toFixed(2);
    const chip = chips.querySelector('[data-rpm]');
    if (chip && s) { const off = Math.abs(st.rpm - s.rpm) > 0.25 * s.rpm; chip.textContent = off ? `${s.rpm} rpm (now ${st.rpm})` : `${st.rpm} rpm ✓`; chip.classList.toggle('warn', off); }
    const g = t[active] === undefined ? null : active === 'x' ? { axis: 'x', d: t.x } : { axis: 'z', z: t.z };
    const marks = prog ? groups.filter((q) => i >= q.a && i <= q.b && q.d !== undefined && q.z !== undefined).map((q) => ({ d: q.d, z: q.z, on: true })) : points.filter((p) => p.d !== null && p.z !== null).map((p) => ({ d: p.d, z: p.z, label: p.name, on: points[sel] === p }));
    if (shown) sec.set({ tool: { d: 2 * Math.abs(st.x.pos), z: st.z.pos, cross: true }, guide: g, marks, stops: s && s.phase === 'cycle' ? [st.z.stopA, st.z.stopB] : null });
  }

  function status(s0) {
    st = s0; const now = performance.now();
    if (!last) { last = { x: st.x.pos, z: st.z.pos }; if (!prog) plain(); }
    if (!prev || now - prev.t > 250) { if (prev && st.rpm > 0) { const v = Math.hypot(st.z.pos - prev.z, st.x.pos - prev.x) / ((now - prev.t) / 60000) / st.rpm; feed = v < 0.004 ? 0 : v > 20 ? feed : v; } else feed = 0; prev = { t: now, x: st.x.pos, z: st.z.pos }; }
    // a point has two targets: the ELS guards the axis that is being moved
    const t = targets();
    if (!prog) for (const k of ['x', 'z']) if (t[k] !== undefined && k !== active && Math.abs(st[k].pos - last[k]) > 0.004) { guide(k, t); break; }
    last = { x: st.x.pos, z: st.z.pos };
    if (shown || prog) numbers();
    const s = prog ? cur() : null;
    if (!prog && go1 && t[active] !== undefined) { if (Math.abs(toGo(active, t)) <= ARRIVE * 2) { if (!arrivedAt) arrivedAt = now; else if (now - arrivedAt > 1500) { go1 = null; app.els.clearGuide().catch(() => {}); paint(); } } else arrivedAt = 0; }
    if (!s) return;
    if (s.phase === 'cycle') {
      const c = chips.querySelector('[data-cyc]');
      if (st.on) { ran = true; if (c) c.textContent = st.hold ? st.prompt : `pass ${Math.max(1, st.op)} of ${s.passes}, hand near STOP`; } else if (ran) { ran = false; if (auto) step(1); } else if (c) c.textContent = st.prompt || 'START on the machine';
      return;
    }
    let done;
    if (s.phase === 'index') { const d = ((s.c - st.c) % 360 + 540) % 360 - 180; done = Math.abs(d) <= 0.2; say.textContent = done ? 'On the angle' : `${s.text}: ${Math.abs(d).toFixed(1)}° to go`; }
    else if (MOVES.includes(s.phase)) {
      const d = s.axis === 'x' ? 2 * (Math.abs(s.dia !== undefined ? s.dia / 2 : s.pos) - Math.abs(st.x.pos)) : s.pos - st.z.pos;
      done = Math.abs(d) <= ARRIVE * (s.axis === 'x' ? 2 : 1) || (s.phase === 'retract' && (s.axis === 'x' ? d < 0 : Math.sign(d) !== Math.sign(s.pos - (steps[i - 1] && steps[i - 1].pos !== undefined ? steps[i - 1].pos : 0)) && s.pos < 0 && d > 0));
    } else return;
    if (!done) arrivedAt = 0; else if (!arrivedAt) arrivedAt = now;
    if (done && auto && now - arrivedAt > HOLD_MS) { arrivedAt = Infinity; step(1); }
  }

  const api = { at(sty, k) { if (sty && sty !== style) { style = sty; load(prog); } if (k) { i = k; enter(); } }, load, close, select, goTo, get step() { return prog ? cur() : undefined; }, get index() { return i; }, get count() { return steps.length; } };
  app.guideView = api;
  app.guide = (p) => { if (!p) return; app.go('dro'); load(p); };
  app.goTo = (k, v) => { app.go('dro'); goTo(k, v); };
  app.choosePart = () => { app.go('dro'); tab = 'part'; list(); choose(); };
  paint(); list();
  return { status, show() { shown = true; requestAnimationFrame(() => { sec.resize(); sec.fit(); if (st) numbers(); else sec.draw(); }); }, hide() { shown = false; } };
}
