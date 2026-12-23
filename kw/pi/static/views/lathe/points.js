// POINTS: the shared list of points (pointlist.js) as the way into the cycles: tap a row and the readouts count down to it, "Cut this
// shape" makes a normal part out of it. The DRO shows the same list for driving by hand.
import { sectionPanel, askSection } from '../../editor/sections.js';
import { undoButtons } from '../../history.js';
import { h, numpad, sheet, toast } from '../../ui.js';
import { MODE, MODE_WORD, num, short, dia, jobStep, passMode } from './model.js';
import { programOf, problem } from './shape.js';
import { pointList } from './pointlist.js';
import { main } from './cycle.js';
import { MAX_DIA } from '../../threads.js';
import { generate } from '../../gen.js';

export function pointsPanel(L) {
  const { app } = L, P = pointList(app); L.point = -1; P.on(() => { if (L.point >= P.pts.length) L.point = -1; if (L.shown && L.panel === L.panels.points) { L.repaint(); L.draw(); } });
  // drive to a point: the readouts count down; the ELS stops there unless free
  L.goPoint = (i, o = {}) => { const p = P.pts[i]; if (L.point === i) { L.cancelGo(); return; } if (!p || L.st.on) return; L.point = i; L.goTo({ ...(p.d !== null ? { x: Number(p.d) } : {}), ...(p.z !== null ? { z: Number(p.z) } : {}), ...o }); L.repaint(); };
  const drop = () => { if (L.point >= 0) L.cancelGo(); };

  async function cut() {
    const S0 = P.shape, e0 = S0.start < -1e-6 || (S0.ahead || []).length ? problem(S0) : null;
    if (e0) { sheet({ title: 'This shape cannot be cut like this', width: 760, body: () => h('div.col', {}, h('p.big', {}, e0.text), h('div.row.end', {}, h('button.big', { onclick: () => P.barSheet() }, 'THE BAR'))) }); return; }
    if (!P.bar) { const v = await numpad({ title: 'How thick is the bar?', unit: 'mm', hint: 'the Ø before you start', chips: S0.max ? [{ label: `Ø${short(S0.max)}, the largest point`, value: S0.max }] : [], check: (q) => (q < S0.max ? `The shape is Ø${short(S0.max)}` : q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) }); if (!(v > 0)) return; P.change(P.pts, '', v); }
    const S = P.shape, bar = P.bar, e = problem(S), t = app.tool(app.active.tool), make = () => programOf(P.pts, bar, { tool: t && t.kind === 'turn' ? t.id : (app.tools.find((q) => q.kind === 'turn') || { id: 'T1' }).id, material: app.workMaterial || 'c45' });
    if (e) { sheet({ title: 'This shape cannot be cut like this', width: 760, body: (done) => h('div.col', {}, h('p.big', {}, e.text), h('div.row.end', {}, e.fix === 'even' ? h('button.big.primary', { onclick: () => { done(); P.even(); } }, `MAKE THEM Ø${short(S.even.to)}`) : null, e.fix === 'part' ? h('button.big', { onclick: () => { done(); app.setProgram(make()); } }, 'OPEN IN PART') : null)) }); return; }
    const pick = (b, s, fn, cls = '') => h('button.choice' + cls, { onclick: fn }, h('b', {}, b), h('span', {}, s)); let r; try { r = generate(make(), app.ctx()); } catch (x) { L.err(x); return; }
    sheet({ title: 'Cut this shape', sub: `bar Ø${short(bar)}, ${short(S.end)} mm long${r.stats ? `, about ${Math.max(1, Math.round(r.stats.timeMin))} min` : ''}`, width: 900, body: (done) => h('div.g3', {}, pick('ELS cuts it', 'all passes by itself, START on the panel', async () => { done(); if (r.errors.length) { toast(r.errors[0], 'err', 5000); return; } const p = make(); if (await app.sendToEls(p.name, r.gcode, { ask: false, program: p })) { L.tab = 'program'; L.repaint(); } }, '.primary'),
      pick('By hand', 'step by step, the readouts count down', () => { done(); L.panels.steps.load(make(), { style: 'hand' }); }), pick('Open in Part', 'add threads, grooves, a hole', () => { done(); app.setProgram(make()); })) });
  }

  return {
    get points() { return P.pts; }, get shape() { return P.shape; }, set: P.set,
    key: (st) => JSON.stringify([P.pts, P.bar, P.face, P.turned, L.point, P.hist.size, st.on, P.shape.even, P.section]),
    paint(side) {
      const lit = P.section >= 0 && sectionPanel(app, P.section, () => P.light(-1)); if (lit) { side.append(lit); return; }
      const list = h('div.lpts.scroll'), sel = L.point, S = P.shape, even = S.even;
      if (!P.pts.length) list.append(h('div.lempty', {}, h('b', {}, 'Drive somewhere and add the point.'), h('span', {}, 'Points with Ø and Z are joined to the line of your part. Tap a point to go back to it.')));
      P.pts.forEach((p, i) => list.append(P.row(i, { on: i === sel, go: L.goPoint, gone: drop })));
      const head = h('div.lhead', {}, h('div.sp'), undoButtons(P.hist, () => { L.point = -1; }), h('button', { disabled: P.pts.length ? null : true, onclick: () => { drop(); P.clear(); } }, 'CLEAR ALL'));
      side.append(head, list); if (even) side.append(h('button.hintbtn', { onclick: P.even }, h('b', {}, `Make them Ø${short(even.to)}`), h('span', {}, even.points.map((i) => P.pts[i].name).join(', '))));
      side.append(h('button.cutit', { disabled: S.nodes.length ? null : true, onclick: () => cut().catch(L.err) }, 'CUT THIS SHAPE'));
      const b = main('ADD POINT HERE', '', P.addHere, '.two'); L.live((s) => { b.lastChild.textContent = `Ø${num(dia(s.x.pos))}  Z ${num(s.z.pos)}`; }); side.append(h('div.lact', {}, h('button.ltype', { onclick: P.addTyped }, 'TYPE', h('span', {}, 'a point')), b));
      if (sel >= 0) requestAnimationFrame(() => { const e = list.querySelector('.on'); if (e) list.scrollTop = Math.max(0, e.offsetTop - list.offsetTop - 60); }); else if (P.pts.length) requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
    },
    scene(st) {
      const prog = st.mode === MODE.PROGRAM && !P.pts.length ? L.panels.program.scene(st, true) : null; if (prog) return prog;
      return P.sceneOf(L.plainScene(st, { bar: Math.max(P.barAt(P.shape.end || 0), P.shape.max) }), L.point);
    },
    onDim(id) { if (id === 'stick') { L.zeros(true); return; } if (id.startsWith('sec-')) { askSection(app, P.section, id.slice(4)); return; } const i = Number(id.slice(1)); if (P.pts[i]) P.askInto(i, id[0]); },
    onMark: (n, to, how) => P.onMark(n, to, how, { tap: L.goPoint }),
    onTap: (q) => P.tap(q, L.view),
    onLine: (q, how, by) => (L.st && L.st.on ? false : P.onLine(q, how, by, L.view.k)),
    line(st) {
      if (L.go || st.num && st.num.active || st.promptKind === 2 && st.prompt) return null; const O = (line, kind = '') => ({ own: { state: 'IDLE', cls: 'idle', line, kind } }), S = P.shape;
      if (passMode(st.mode) && !jobStep(st)) return O(`Points. Careful: START cuts the ${MODE_WORD(st)} that is set, not these points`, 'warn');
      return O(!P.pts.length ? 'Drive to a place on the part and add the point' : S.nodes.length && S.end > 0 ? 'Tap a point to go there, or cut this shape' : 'Tap a point to go there');
    },
  };
}
