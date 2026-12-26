// CUT THIS SHAPE: the line of the part becomes a normal program with one contour. Beside the way (ELS, by hand, Part) stand the settings of the cut.
import { h, clear, numpad, sheet, toast } from '../ui.js';
import { MAX_DIA } from '../threads.js';
import { short } from '../views/lathe/model.js';
import { pickTool, pickMaterial } from '../views/lathe/pickers.js';
import { deepestPass } from '../views/lathe/depth.js';
import { generate } from '../gen.js';
import { programOf } from './shape.js';
import { setupTiles } from './setup.js';

export async function cutShape(ed) {
  const { app, P } = ed, L = app.lathe, set = {}, no = (text, ...bs) => { const close = sheet({ title: 'This shape cannot be cut like this', width: 760, body: () => h('div.col', {}, h('p.big', { 'data-k': 'faulttext' }, text), h('div.row.end', {}, bs.map(([t, fn, cls = '']) => h('button.big' + cls, { onclick: () => { close(); fn(); } }, t)))) }); };
  const turn = () => { const t = app.tool(app.active.tool); return t && t.kind === 'turn' ? t : app.tools.find((q) => q.kind === 'turn') || { id: 'T1', name: 'T1' }; }, make = () => { const p = programOf(P.pts, P.bar, { tool: turn().id, material: app.workMaterial || 'c45' }); Object.assign(p.ops[0].p, set); return p; };
  // the first fault and the ways out that the sheet has (the others are in the list: shape.js faults)
  const stop = (f) => no(f.text, ...f.fixes.flatMap((x) => (x.id === 'bar' ? [['THE BAR', () => P.barSheet()]] : x.id === 'even' ? [[x.label, P.even, '.primary']] : x.id === 'part' && !P.faults().some((q) => q.kind === 'ahead' || q.kind === 'zero') ? [['OPEN IN PART', () => app.setProgram(make())]] : [])));
  if (!P.shape.nodes.length || !(P.shape.end > 0)) { no('Add at least one point with a Ø and a Z behind the face'); return; }
  let F = P.faults(); const out = F.find((f) => f.kind === 'ahead' || f.kind === 'zero'); if (out) { stop(out); return; }      // first of all: a shape outside the metal has no other way out than the bar
  const S0 = P.shape;
  if (!P.bar) { const v = await numpad({ title: 'How thick is the bar?', unit: 'mm', hint: 'the Ø before you start', chips: S0.max ? [{ label: `Ø${short(S0.max)}, the largest point`, value: S0.max }] : [], check: (q) => (q < S0.max ? `The shape is Ø${short(S0.max)}` : q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) }); if (!(v > 0)) return; P.change(P.pts, '', v); }
  F = P.faults(); if (F.length) { stop(F[0]); return; }
  const S = P.shape, bar = P.bar;
  let r = null, prog = null; const run = () => { prog = make(); r = generate(prog, app.ctx()); }; try { run(); } catch (x) { L.err(x); return; }
  const pick = (b, s, fn, cls = '') => h('button.choice' + cls, { onclick: fn }, h('b', {}, b), h('span', {}, s)), col = h('div.setcol'), sub = h('p.dim', { 'data-k': 'cutsub' });
  const most = deepestPass(app.material(app.workMaterial), 'turn', app.els.st && app.els.st.passLim), ask = async (k, title, value, chips, check, mul = 1) => { const v = await numpad({ title, unit: 'mm', value, chips, check, clearLabel: k in set ? 'auto' : '' }); if (v === null) return; if (v === 'clear') delete set[k]; else set[k] = v * mul; paint(); };
  const paint = () => {
    try { run(); } catch (x) { L.err(x); return; } const q = prog.ops[0]._resolved || {}, m = app.material(app.workMaterial || 'c45'), t = turn(), own = (k) => (k in set ? 'typed' : 'auto'), f = q.f, d = q.doc, v = (String(r.gcode || '').match(/\bS(\d+)/) || [])[1];
    sub.textContent = r.errors.length ? r.errors[0] : `bar Ø${short(bar)}, ${short(S.end)} mm long${r.stats ? `, about ${Math.max(1, Math.round(r.stats.timeMin))} min` : ''}`; sub.classList.toggle('warn', !!r.errors.length);
    clear(col).append(...setupTiles({ tool: { value: t.id, sub: t.name.replace(/\(.*\)/, '').trim(), word: true, tap: () => again(() => pickTool(L)) }, material: { value: m ? m.name.split(' ')[0] : 'choose', sub: app.workMaterial ? '' : 'not chosen yet', warn: true, word: true, tap: () => again(() => pickMaterial(L)) },
      ...(f ? { feed: { value: short(f), sub: own('f'), tap: () => ask('f', 'Feed, mm per turn', short(f), [0.05, 0.1, 0.15, 0.2], (x) => (x > 0 && x <= 5 ? null : 'Between 0 and 5')) } } : {}), ...(v ? { speed: { value: `${v} rpm`, sub: 'from the material' } } : {}),
      ...(d ? { depth: { value: `Ø ${short(2 * d, 2)}`, sub: own('doc'), tap: () => ask('doc', 'Depth per pass, on the Ø', short(2 * d, 2), [0.5, 1, 2, 3], (x) => (x > 0 && x <= most ? null : `Ø ${short(most)} at most`), 0.5) } } : {}) }));
  };
  // the choice of a tool or a material opens over this sheet; after it the numbers are worked out again
  const again = (f) => { f(); const n = document.querySelectorAll('#layer .overlay').length, t = setInterval(() => { if (!col.isConnected) { clearInterval(t); return; } if (document.querySelectorAll('#layer .overlay').length < n) { clearInterval(t); paint(); } }, 120); };
  sheet({ title: 'Cut this shape', width: 1000, body: (done) => { paint(); return h('div.cutshape', {}, sub, h('div.cutways', {}, pick('ELS cuts it', 'all passes by itself, START on the panel', async () => { done(); if (r.errors.length) { toast(r.errors[0], 'err', 5000); return; } if (await app.sendToEls(prog.name, r.gcode, { ask: false, program: prog })) { L.tab = 'program'; L.repaint(); } }, '.primary'),
    pick('By hand', 'step by step, the readouts count down', () => { done(); app.go('lathe'); L.panels.steps.load(make(), { style: 'hand' }); }), pick('Open in Part', 'add threads, grooves, a hole', () => { done(); app.setProgram(make()); })), col); } });
}
