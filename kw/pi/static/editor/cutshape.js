// CUT THIS SHAPE: the line of the part becomes a normal program with one contour. Beside the way (ELS, by hand, Part) stand the settings of the cut.
import { h, numpad, sheet, toast } from '../ui.js';
import { MAX_DIA } from '../threads.js';
import { short } from '../views/lathe/model.js';
import { generate } from '../gen.js';
import { programOf } from './shape.js';
import { cutSettings, heavyText } from './cutset.js';

export async function cutShape(ed) {
  const { app, P } = ed, L = app.lathe, set = {}; const no = (text) => { const close = sheet({ title: 'This shape cannot be cut yet', width: 760, body: () => h('div.col', {}, h('p.big', {}, text), h('div.row.end', {}, h('button.big', { onclick: () => close() }, 'OK'))) }); };
  const turn = () => { const t = app.tool(app.active.tool); return t && t.kind === 'turn' ? t : app.tools.find((q) => q.kind === 'turn') || { id: 'T1', name: 'T1' }; }, make = () => { const p = programOf(P.pts, P.bar, { tool: turn().id, material: app.workMaterial || 'c45' }); if (set.cut) p.cut = set.cut; return p; };
  if (!P.shape.nodes.length || !(P.shape.end > 0)) { no('Add at least one point with a Ø and a Z behind the face'); return; }
  const faulty = () => { if (!P.faults().length) return false; ed.openFault(0); return true; };      // the one way to repair is the place under the list (fixes.js), not a sheet
  if (faulty()) return;
  const S0 = P.shape;
  if (!P.bar) { const v = await numpad({ title: 'How thick is the bar?', unit: 'mm', hint: 'the Ø before you start', chips: S0.max ? [{ label: `Ø${short(S0.max)}, the largest point`, value: S0.max }] : [], check: (q) => (q < S0.max ? `The shape is Ø${short(S0.max)}` : q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) }); if (!(v > 0)) return; P.change(P.pts, '', v); if (faulty()) return; }
  const S = P.shape, bar = P.bar;
  let r = null, prog = null; const run = () => { prog = make(); r = generate(prog, app.ctx()); }; try { run(); } catch (x) { L.err(x); return; }
  const pick = (b, s, fn, cls = '') => h('button.choice' + cls, { onclick: fn }, h('b', {}, b), h('span', {}, s)), sub = h('p.dim', { 'data-k': 'cutsub' });
  const S3 = cutSettings({ app, tool: turn, guess: true, get: () => prog, gcode: () => r.gcode, changed: (q) => { set.cut = q.cut; paint(); } });
  const paint = () => {
    try { run(); } catch (x) { L.err(x); return; }
    sub.textContent = r.errors.length ? r.errors[0] : `bar Ø${short(bar)}, ${short(S.end)} mm long${r.stats ? `, about ${Math.max(1, Math.round(r.stats.timeMin))} min` : ''}`; const hv = heavyText(r); if (hv && !r.errors.length) sub.textContent = hv; sub.classList.toggle('warn', !!(hv || r.errors.length)); S3.paint();
  };
  sheet({ title: 'Cut this shape', width: 1000, body: (done) => { paint(); return h('div.cutshape', {}, sub, h('div.cutways', {}, pick('ELS cuts it', 'all passes by itself, START on the panel', async () => { done(); if (r.errors.length) { toast(r.errors[0], 'err', 5000); return; } if (await app.sendToEls(prog.name, r.gcode, { ask: false, program: prog })) { L.tab = 'program'; L.repaint(); } }, '.primary'),
    pick('By hand', 'step by step, the readouts count down', () => { done(); app.go('lathe'); L.panels.steps.load(make(), { style: 'hand' }); }), pick('Open in Part', 'add threads, grooves, a hole', () => { done(); app.setProgram(make()); })), S3.el); } });
}
