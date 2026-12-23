// PART STEPS: a whole part, one cut after the other. The readouts count down to the next target, the ELS cuts the cylinders and
// threads by itself (or everything by hand), and the list moves on when the tool is there. A cut that was stopped is not done.
import { h, clear, numpad, toast, confirmBox } from '../../ui.js';
import { guidePlan, generate } from '../../gen.js';
import { readProgram } from '../../stock.js';
import { num, short, dia } from './model.js';
import { main, cap, startCap } from './cycle.js';
import { limitsOf, chuckOf } from './scene.js';
import { tidy } from './program.js';

const ARRIVE = 0.0051, HOLD = 450, MOVES = ['move', 'cut', 'retract'], WORD = { tool: 'TOOL', tail: 'TAILSTOCK', move: 'GO TO', cut: 'CUT', retract: 'BACK OFF', cycle: 'ELS CUTS', measure: 'MEASURE', index: 'TURN', note: 'BY HAND' };
export function stepsPanel(L) {
  const { app } = L; let prog = null, S = [], G = [], i = 0, style = 'cycle', at = 0, ran = false, stopped = false, sent = 0, rd = null, skip = '';
  const cur = () => S[i];
  function group() {
    G = []; S.forEach((s, n) => { const g = G[G.length - 1], m = MOVES.includes(s.phase); if (g && m && g.move && g.op === s.op && g.pass === s.pass && g.passes === s.passes && !(s.phase === 'move' && S[n - 1].phase === 'retract')) { g.b = n; g.steps.push(s); } else G.push({ a: n, b: n, op: s.op, pass: s.pass, passes: s.passes, move: m, steps: [s] }); });
    for (const g of G) { const s = g.steps[0]; if (!g.move) { g.word = WORD[s.phase] || 'STEP'; g.text = s.text; continue; } const x = g.steps.find((q) => q.axis === 'x' && q.phase === 'move'), c = g.steps.find((q) => q.phase === 'cut') || s, zm = g.steps.find((q) => q.axis === 'z' && q.phase === 'move'); g.word = s.passes > 1 ? `PASS ${s.pass}/${s.passes}` : 'PASS'; g.text = c.axis === 'z' && x ? `Ø${short(x.dia)} to Z ${short(c.pos)}` : c.axis === 'x' && zm ? `Z ${short(zm.pos)} to ${c.dia > 0 ? `Ø${short(c.dia)}` : 'the centre'}` : c.text; }
  }
  function load(p, { style: st = style } = {}) {
    prog = p; style = st; S = guidePlan(p, app.ctx(), { style }); i = 0; stopped = false; group(); rd = null; try { rd = tidy(readProgram(generate(p, app.ctx()).gcode, { tools: app.tools, machine: app.machine })); } catch (e) { console.warn(e); }
    L.steps = true; L.tab = 'points'; L.point = -1; app.go('lathe'); enter();
  }
  const targets = () => { const s = cur(); if (!s || !MOVES.includes(s.phase)) return null; const g = G.find((q) => i >= q.a && i <= q.b), t = {}; if (s.axis === 'x') t.x = dia(s.dia !== undefined ? s.dia / 2 : s.pos); else t.z = s.pos; void g; return t; };
  async function enter() {
    const s = cur(), my = sent = Math.random(); at = 0; ran = false; stopped = false; L.go = null; if (s && s.axis && s.axis !== 'c') L.axis = s.axis; const t = targets(); L.repaint(); L.draw();
    try {
      if (!s || !t) { await app.els.clearGuide(); }
      if (sent !== my) return;
      if (s && s.phase === 'cycle') { await app.els.setup(s.setup); return; }
      if (t) { if (s.feed && L.st && !L.st.on && [0, 1].includes(L.st.mode) === false) { await app.els.setup({ mode: 0, pitch: s.feed, aux: true }); if (sent !== my) return; await L.until((q) => q.mode === 0, 500); for (const [a, b] of [['z', 'a'], ['z', 'b'], ['x', 'a'], ['x', 'b']]) if (L.st[a][b === 'a' ? 'stopA' : 'stopB'] !== null) await app.els.stopSet(a, b, null); } if (sent !== my) return; L.from = {}; L.go = t; await (t.x !== undefined ? app.els.guideXPos(-t.x / 2) : app.els.guideZ(t.z)); }
    } catch (e) { L.err(e); }
  }
  const go = (d) => { i = Math.max(0, Math.min(S.length, i + d)); enter(); };
  async function skipCut() { const s = cur(); if (s && s.phase === 'cycle' && !(await confirmBox({ title: 'Skip this cut?', text: `"${s.text}" was not cut. The next pass may be too deep.`, ok: 'SKIP IT', cancel: 'Back' }))) return; go(1); }
  const end = () => { L.steps = false; prog = null; S = []; L.go = null; app.els.clearGuide().catch(() => {}); L.repaint(); L.draw(); }; L.endSteps = end;

  app.guideView = { at(sty, k) { if (sty && sty !== style) load(prog, { style: sty }); if (k) { i = k; enter(); } }, load, close: end, get step() { return prog ? cur() : undefined; }, get index() { return i; }, get count() { return S.length; }, next: () => go(1) };
  return {
    load,
    track(st) {
      if (!prog) return; const s = cur(); if (!s) return; const now = performance.now();
      if (s.phase === 'cycle') { if (st.on) { ran = true; stopped = false; } else if (ran) { ran = false; const ok = st.end === undefined || st.end === '' || st.end === 'done' || st.done > 0; if (ok) { if (st.done) app.els.code(342).catch(() => {}); go(1); } else { stopped = true; L.repaint(); } } return; }
      let done = false; if (s.phase === 'index') done = Math.abs(((s.c - st.c) % 360 + 540) % 360 - 180) <= 0.2;
      else if (MOVES.includes(s.phase)) { const x = s.axis === 'x', d = x ? 2 * (Math.abs(s.dia !== undefined ? s.dia / 2 : s.pos) - Math.abs(st.x.pos)) : s.pos - st.z.pos, p = S[i - 1]; done = Math.abs(d) <= ARRIVE * (x ? 2 : 1) || s.phase === 'retract' && (x ? p && p.dia !== undefined && s.dia > p.dia ? d < 0 : false : s.pos < 0 && d > 0); } else return;
      if (!done) at = 0; else if (!at) at = now; else if (now - at > HOLD) { at = Infinity; go(1); }
    },
    line(st) { const s = cur(), O = (state, cls, line, kind = '') => ({ own: { state, cls, line, kind } }); if (st.num && st.num.active) return {}; if (!s) return O('DONE', 'done', 'All steps are done. Measure the part'); if (s.phase === 'cycle') { if (stopped) return O('SET UP', 'idle', 'Stopped, not done. START cuts this step again', 'warn'); return {}; } return O(`${i + 1} / ${S.length}`, 'idle', MOVES.includes(s.phase) ? `${s.text}. The axis stops there by itself` : s.text, MOVES.includes(s.phase) ? 'ask' : ''); },
    key: (st) => JSON.stringify([i, S.length, style, stopped, skip, st.on, st.setup, st.sp && st.sp.wait, prog && prog.name]),
    paint(side, st) {
      const s = cur(), list = h('div.lsteps.scroll'); L.stageBtns.replaceChildren();
      side.append(h('div.lhead', {}, h('div.lprog', {}, h('b', {}, prog.title || prog.name), h('span', {}, s ? `step ${i + 1} of ${S.length}` : 'finished')), h('div.sp'), h('button', { onclick: () => load(prog, { style: style === 'cycle' ? 'hand' : 'cycle' }) }, style === 'cycle' ? 'BY HAND' : 'ELS CUTS'), h('button', { onclick: end }, 'CLOSE')), list);
      G.forEach((g) => { const on = i >= g.a && i <= g.b, d = i > g.b, r = h('button.lstep' + (on ? '.on' : d ? '.done' : ''), { onclick: () => { i = g.a; enter(); } }, h('b', {}, d ? '✓' : g.word), h('span', {}, g.text)); list.append(r); if (on) requestAnimationFrame(() => { list.scrollTop = Math.max(0, r.offsetTop - list.offsetTop - 70); }); });
      const act = h('div.lact', {}), back = h('button.ltype', { disabled: i ? null : true, onclick: () => go(-1) }, 'BACK'), next = (l, sub = '') => main(l, sub, () => go(1), '.two');
      if (!s) { act.append(back, main('NEW PART', 'the same steps', () => { i = 0; enter(); }, '.two')); side.append(h('div.lsay', {}, h('b', {}, 'All steps are done')), act); return; }
      const chips = [s.rpm ? `${s.rpm} rpm` : '', s.feed ? `feed ${short(s.feed)}` : '', s.phase === 'cycle' ? `${s.passes} ${s.passes === 1 ? 'pass' : 'passes'}` : ''].filter(Boolean).join(', '); side.append(h('div.lsay', {}, stopped ? h('b.warn', {}, 'Stopped, not done') : null, chips ? h('i', {}, chips) : null));
      if (s.phase === 'tool' || s.phase === 'tail') { const t = app.tool(s.tool), raw = String(s.text).match(/type Z (-?[\d.]+)/), faceZ = raw ? Number(raw[1]) : 0, z = s.phase === 'tool' && (!!raw || !(t && app.offsetKnown(t))); if (z) side.append(h('div.lpair', {}, h('button.big', { onclick: async () => { if (t) await app.setActive({ tool: t.id }); L.measured(); } }, 'MEASURED Ø'), h('button.big', { onclick: () => app.touchOff('z', faceZ, { scope: faceZ ? 'all' : null }) }, `Z = ${short(faceZ)} HERE`))); act.append(back, main('IT IS IN', t ? t.name : '', async () => { if (t) await app.setActive(s.phase === 'tail' ? { tail: t.id } : { tool: t.id }); go(1); }, '.two')); }
      else if (s.phase === 'cycle') { if (stopped) act.append(back, h('div.lcol.grow', {}, startCap(st), h('button', { onclick: skipCut }, 'SKIP THIS CUT'))); else act.append(h('div.lcol', {}, back, h('button.ltype', { onclick: skipCut }, 'SKIP')), startCap(st)); }
      else if (s.phase === 'measure' && s.dia) act.append(back, main('TYPE THE MEASURED Ø', `it should be Ø${num(s.dia)}`, async () => { const v = await numpad({ title: 'Which Ø did you measure?', unit: 'mm', hint: `it should be ${num(s.dia)}`, check: (q) => (Math.abs(q - s.dia) > 2 ? 'More than 2 mm off: measure again' : null) }); if (!(v > 0)) return; if (Math.abs(v - s.dia) > 5e-4 && !(await app.touchOff('x', dia(L.st.x.pos) + v - s.dia, { quiet: true }))) return; toast(`X is corrected by ${short(v - s.dia)} on the Ø`, 'ok', 4000); go(1); }, '.two'));
      else if (MOVES.includes(s.phase)) act.append(back, h('button.lmain.two.plain', { onclick: () => go(1) }, h('span', {}, 'NEXT'), h('b', {}, 'goes on by itself')));
      else if (s.phase === 'index') { const b = main('NEXT', '', () => go(1), '.two'); L.live((q) => { const d = Math.abs(((s.c - q.c) % 360 + 540) % 360 - 180); b.lastChild.textContent = d <= 0.2 ? 'on the angle' : `${d.toFixed(1)}° to go`; }); act.append(back, b); }
      else act.append(back, next('NEXT', s.phase === 'measure' ? 'it fits' : 'done'));
      side.append(act); void cap;
    },
    scene(st) {
      const s = cur(); if (s && s.phase === 'cycle' || !rd) return L.cycleScene(st);
      const b = L.plainScene(st, { bar: rd.bar.d }); return { ...b, bar: { d: rd.bar.d, len: rd.bar.len, z0: -(rd.bar.face || 0), bore: rd.bar.bore }, final: rd.final, finalIn: rd.bore.length ? rd.bore : null, threads: rd.threads, room: { z0: -2, z1: 0, r: rd.bar.d / 2 }, limits: limitsOf(st), chuck: chuckOf(st).jawZ ? chuckOf(st) : { jawZ: rd.bar.len } };
    },
  };
  void clear; void skip;
}
