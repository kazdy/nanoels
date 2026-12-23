// First piece of the common editor: a part is a row of sections (cylinder, slope, the bar behind them). A tap lights one up, and beside the drawing stands
// what can be done with it. The chosen cut opens with every size that the section already knows. Used by Points of Lathe and by the DRO.
import { h, toast } from '../ui.js';
import { METRIC } from '../threads.js';
import { MODE, num, short } from '../views/lathe/model.js';
import { threadSetup } from '../views/lathe/pickers.js';

const TINY = 0.05;
// [{ kind:'flat'|'slope'|'bar', z0, z1, d0, d1, first }] from the face to the chuck; the last one is the bar behind the shape
export function sectionsOf(P) {
  const N = P.shape.nodes, out = []; for (let i = 1; i < N.length; i++) { const a = N[i - 1], b = N[i]; if (b.z - a.z > TINY) out.push({ kind: Math.abs(a.d - b.d) <= 0.1 ? 'flat' : 'slope', z0: a.z, z1: b.z, d0: a.d, d1: b.d, first: out.length === 0, before: i > 1 ? N[i - 2].d : 0 }); }
  const end = N.length ? N[N.length - 1] : null, d = P.barAt(1e6) || (end ? P.shape.max : 0); if (d) out.push({ kind: 'bar', z0: end ? end.z : P.faceZ(), z1: null, d0: d, d1: d, first: !out.length, before: end ? end.d : 0 });
  return out;
}
// a tap at Z, r -> the section there, or null beside the part
export function sectionAt(P, z, r) {
  const i = sectionsOf(P).findIndex((s) => z >= s.z0 && (s.z1 === null || z < s.z1)); if (i < 0) return null; const s = sectionsOf(P)[i], R = Math.max(P.barAt(s.z1 ?? 1e6) || 0, P.shape.max || 0, s.d0, s.d1) / 2; return r >= -1 && r <= R + 0.5 ? i : null;
}
export const sectionName = (s) => (s.kind === 'slope' ? `Slope Ø${short(s.d0)} to Ø${short(s.d1)}` : `Ø${short(s.d0)}`);
const half = (s) => Math.atan(Math.abs(s.d1 - s.d0) / 2 / (s.z1 - s.z0)) * 180 / Math.PI;

// [key, label, why it is not possible ('' = possible)]
export function cutsFor(s, P) {
  const bar = P.barAt(s.z1 ?? 1e6), falls = s.kind === 'slope' && s.d1 < s.d0, flat = s.kind !== 'slope', noBar = !bar && s.kind !== 'bar' ? 'first set the bar Ø' : '';
  return [['turn', 'TURN', !flat ? 'it is a slope' : s.kind === 'bar' ? 'set a point first' : noBar || (bar <= s.d0 + 0.01 ? 'nothing to take off' : '')],
    ['taper', 'TAPER', flat ? 'it is straight' : falls ? 'falls to the chuck' : noBar], ['thread', 'THREAD', !flat ? 'it is a slope' : ''], ['groove', 'GROOVE', flat ? '' : 'it is a slope'],
    ['chamfer', 'CHAMFER', s.first || s.before < s.d0 - 0.1 ? '' : 'no edge in front'], ['cutoff', 'CUTOFF', (s.z1 ?? s.z0) - P.faceZ() > 0.5 ? '' : 'no length yet']];
}

async function cut(app, key, s) {
  const L = app.lathe, P = app.points, f0 = P.faceZ(), bar = P.barAt(s.z1 ?? 1e6) || P.shape.max, front = s.z0 <= f0 + 0.01, passes = (d) => Math.max(1, Math.ceil((bar - d) / 2 - 1e-6)); if (app.go('lathe') === false) return; await L.openTab(key); const E = app.els;
  if (key === 'turn') await E.setup({ mode: MODE.TURN, aux: true, passes: passes(s.d0), zr: f0 - 2, zl: s.z1, xo: -bar / 2, xi: -s.d0 / 2 });
  else if (key === 'taper') { const cone = (s.d1 - s.d0) / (s.z1 - s.z0), air = front && s.d0 - cone > 0 ? 1 : 0; await E.setup({ mode: MODE.TAPER, aux: true, cone, passes: passes(s.d0), zr: s.z0 - air, zl: s.z1, xo: -bar / 2, xi: -(s.d0 - cone * air) / 2 }); }
  else if (key === 'thread') {
    const p = METRIC.filter((q) => Math.abs(q.dia - s.d0) <= 0.3).sort((a, b) => Math.abs(a.dia - s.d0) - Math.abs(b.dia - s.d0) || b.pitch - a.pitch)[0]; L.askWay = false;
    if (p) await E.setup({ ...threadSetup(p, { aux: true }), zr: s.z0 - Math.max(2, 2 * p.pitch), ...(s.z1 === null ? {} : { zl: s.z1 }) }); else toast(`Ø${short(s.d0)}: no usual metric thread has this Ø. Pick one`, 'warn', 6000);
  } else if (key === 'groove') await E.setup({ mode: MODE.CUT, aux: true, xo: -s.d0 / 2 });
  else if (key === 'cutoff') await E.setup({ mode: MODE.CUT, cutoff: true, len: (s.z1 ?? s.z0), xo: -Math.max(s.d1, s.kind === 'bar' ? bar : 0) / 2, xi: 0 });
  else if (key === 'chamfer') await L.panels.chamfer.put({ out: true, d: s.d0, z: s.z0, c: null });
  L.repaint(); L.draw();
}

// what stands beside the drawing while a section is lit; close() puts the light out
export function sectionPanel(app, i, close) {
  const P = app.points, s = sectionsOf(P)[i]; if (!s) return null;
  return h('div.secpanel', { 'data-k': 'section' }, h('div.lhead', {}, h('b.secname', {}, sectionName(s)), h('div.sp'), h('button', { 'aria-label': 'Let the section go', onclick: close }, '✕')),
    h('div.secinfo', {}, s.z1 === null ? `from Z ${num(s.z0)} to the chuck` : `Z ${num(s.z0)} to ${num(s.z1)}, ${short(s.z1 - s.z0)} long${s.kind === 'slope' ? `, ${half(s).toFixed(2)}°` : ''}`),
    h('div.secgrid', {}, cutsFor(s, P).map(([k, t, no]) => h('button.big', { 'data-cut': k, disabled: no ? true : null, onclick: async () => { close(); try { await cut(app, k, s); } catch (e) { toast(e.message || String(e), 'err', 5000); } } }, h('b', {}, t), no ? h('span', {}, no) : null))));
}
