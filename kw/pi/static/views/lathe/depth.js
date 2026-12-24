// How deep one pass is. The operator sets that, on the Ø (Face: mm along Z); how many passes it makes follows from the metal. The value at the start
// comes from the material, the tool, the lathe (careful numbers for the HBM 250x550) and how far the part sticks out. No DOM.
import { cutting } from '../../cutting.js';

export const LEVELS = ['LIGHT', 'NORMAL', 'HEAVY'], LEVEL = { LIGHT: { k: 0.15, kw: 0.4, f: 0.7, fin: 0.05 }, NORMAL: { k: 0.36, kw: 0.62, f: 1, fin: 0.1 }, HEAVY: { k: 0.75, kw: 1, f: 1.2, fin: 0.2 } };      // k = part of the depth that the insert likes (cutting.js), kw = part of what the spindle can turn, f = of its feed, fin = last pass per side as the ELS counts it
const NICE = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6], nice = (v) => NICE.filter((q) => q <= v * 1.05 + 1e-9).pop() || NICE[0], STEEL = { iso: 'P', kc11: 1700, mc: 0.25, carbide: { rough: { vc: [120, 180], f: [0.15, 0.3], ap: [1, 2] }, groove: { vc: [80, 120], f: [0.04, 0.08] } }, hss: { rough: { vc: [20, 28], f: [0.1, 0.2], ap: [0.5, 1.2] }, groove: { vc: [15, 20], f: [0.03, 0.05] } } };
export const unitOf = (kind) => (kind === 'face' ? 1 : 2);                 // what the operator reads against what the ELS counts per side
// the deepest pass that this lathe is allowed, also when it is typed
// the ELS knows two materials for its depth guard: steel, and aluminium (also the other soft ones, as before). Not known = steel
export const deepKind = (mat) => (mat && ['N', 'O'].includes(mat.iso) ? 'alu' : 'steel');
// lim = { steel, alu } as the ELS reports them (Settings change them); Face counts in mm along Z: half
export const deepestPass = (mat, kind = 'turn', lim = null) => ((lim && lim[deepKind(mat)] > 0 ? lim[deepKind(mat)] : deepKind(mat) === 'alu' ? 6 : 4)) / (kind === 'face' ? 2 : 1);

// { mat, hss, kind: turn|bore|face|taper|groove, level, d: Ø that is cut, thin: Ø that is left, stick: mm out of the chuck, centre } -> { doc, feed, fin, why }
export function depthFor({ mat = null, hss = false, kind = 'turn', level = 'NORMAL', d = 30, thin = 0, stick = 0, centre = false, machine, tool = null, lim = null }) {
  const L = LEVEL[level] || LEVEL.NORMAL, q = { material: mat || STEEL, toolMat: hss ? 'hss' : 'carbide', kind: 'rough', dia: Math.max(3, d), inside: kind === 'bore', tool }, c = cutting({ ...q, machine }), free = cutting({ ...q, machine: { ...machine, spindle: { ...machine.spindle, powerKw: 99, torqueNm: 999 } } }), u = unitOf(kind);
  let v = Math.min(2 * (free.ap || 1) * L.k * (machine.stiffness || 1), 2 * (c.ap || 1) * L.kw), why = '';      // what the insert likes, never more than the spindle can turn
  if (kind !== 'bore' && kind !== 'face' && thin > 0 && stick > 0) { const n = stick / thin / (centre ? 2.5 : 1), k = n <= 3 ? 1 : n <= 5 ? 0.7 : n <= 8 ? 0.4 : 0.25; if (k < 1) { v *= k; why = `it sticks out ${Math.round(stick / thin)} times its Ø`; } }
  if (kind !== 'bore' && kind !== 'face' && thin > 0 && v > thin * 0.12) { v = thin * 0.12; why = `Ø${Math.round(thin * 10) / 10} is thin`; }
  const f = kind === 'groove' ? cutting({ ...q, machine, kind: 'groove' }).f : c.f;
  return { doc: Math.min(nice(Math.min(v * u / 2, deepestPass(mat, kind, lim))), deepestPass(mat, kind, lim)), feed: Math.round((f || 0.1) * L.f * 100) / 100, fin: L.fin, why };
}

// all in the numbers that the operator reads: total = what comes off, fin = the last pass
export const lastPass = (total, fin) => (fin > 0 && total > 2 * fin + 1e-9 ? fin : 0);
export function passesFor(total, doc, fin = 0) { const f = lastPass(total, fin); return !(total > 0) || !(doc > 0) ? 1 : Math.max(1, Math.min(999, Math.ceil((total - f) / doc - 1e-6) + (f ? 1 : 0))); }
// the other way round: so many passes were set on the small screen
export function depthOfPasses(total, n, fin = 0) { const f = n > 1 ? lastPass(total, fin) : 0; return (total - f) / Math.max(1, n - (f ? 1 : 0)); }
