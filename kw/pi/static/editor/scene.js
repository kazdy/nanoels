// What the drawing shows of the shape: its line, the points, the sizes, what holds a line, the helper lines, what is chosen and what a finger holds.
// Fields for PartView (draw.js) on top of a base scene (bar, metal, tool, limits).
import { num, short } from '../views/lathe/model.js';
import { complete } from './shape.js';
import { lineOf, lineMark, tieOf } from './solve.js';
import { stickOut } from './points.js';
import { stairScene } from './handsteps.js';
import { sectionsOf, stretchOf, edgeOf } from './sections.js';

// the chosen place in the form of a section, or null
// two points tapped one after the other: [the one it is measured from, the target], until their section is opened (open). Two sections joined are no pair
export const pairOf = (P) => { const q = P.sel; return q && q.edges && !q.open && !q.joined && q.edges.every((e) => e.pt !== undefined && P.shape.order.includes(e.pt)) ? q.edges.map((e) => e.pt) : null; };
export const litOf = (P) => { const q = P.sel; return !q ? null : q.sec !== undefined ? sectionsOf(P)[q.sec] || null : q.edges ? stretchOf(P, q.edges, q.dia ?? null) : null; };

// sizes: 'face' = Ø and Z of every point, 'chain' = Ø and the lengths one after the other, 'off' (the usual: only what is chosen has its size)
export function sceneOf(P, base, st, { target = -1, sizes = 'off', names = true, line = true, held = null, hand = false, open = null }) {
  const S = P.shape, pts = P.pts, lit = held && held.moved ? null : litOf(P), e = P.sel && P.sel.edge ? edgeOf(P, P.sel.edge) : null, on = P.sel ? (P.sel.edge ? [P.sel.edge] : P.sel.joined ? [] : P.sel.edges || []).map((q) => q.pt).filter((i) => i !== undefined) : [];
  const s = { ...base, front: true, stairs: null, rays: null, bad: null, signs: null, final: null, hot: held && held.moved ? held.hot : null, lit: lit && { ...lit, read: !!lit.real }, stick: stickOut(st, P.faceZ()), noChuck: !!(base.chuck && base.chuck.open), edge: e && e.z !== null && !e.line ? { z: e.z, r: e.d / 2, lo: Math.min(e.lo, e.d) / 2 } : null };
  P.shown = pts.map((p, i) => i).filter((i) => complete(pts[i])); s.helpers = P.lines.length ? P.lines.map((l) => ({ id: l.id, ...(l.z !== undefined ? { z: l.z, label: `Z ${short(l.z)}` } : { r: l.d / 2, label: `Ø${short(l.d)}` }), on: !!(e && e.line === l) })) : null;
  const f0 = P.faceZ(), zs = [...P.shown.map((i) => Number(pts[i].z)), ...P.lines.filter((l) => l.z !== undefined).map((l) => l.z)], tz = base.tool ? [base.tool.at ?? base.tool.z] : [], rs = [...P.shown.map((i) => Number(pts[i].d) / 2), ...P.lines.filter((l) => l.d !== undefined).map((l) => l.d / 2)];
  const F = line && S.nodes.length ? P.faults() : [], hot = open === null || !F[open] ? [] : F[open].points;
  s.marks = P.shown.map((i) => ({ z: Number(pts[i].z), r: Number(pts[i].d) / 2, label: names || i === target || on.includes(i) ? pts[i].name : '', on: i === target || on.includes(i), id: i, ...(hot.includes(i) ? { bad: true } : {}) }));
  if (S.loose.length) s.rays = S.loose.map((i) => (pts[i].z === null ? { r: Number(pts[i].d) / 2, label: `${pts[i].name} Ø${short(Number(pts[i].d))}` } : { z: Number(pts[i].z), label: `${pts[i].name} Z ${short(Number(pts[i].z))}` }));
  const lo = Math.min(f0, ...zs, ...tz), hi = Math.max(...zs, ...tz, f0), br = base.room || {}, far = (S.end || 0) + Math.max(6, (S.end || 0) * 0.2);
  s.bar = { ...(base.bar || {}), d: 2 * Math.max(base.bar ? base.bar.d / 2 : 0, P.part.at(S.end || hi) / 2, S.max / 2, ...rs), z0: f0 };
  s.room = { z0: Math.min(-2, br.z0 ?? -2, lo - 2), z1: Math.max(br.z1 ?? 0, hi + 3), r: Math.max(br.r || 0, s.bar.d / 2) };
  if (!S.nodes.length || !line) return s;
  s.final = S.outline; s.room = { z0: Math.min(-2, lo - 2), z1: Math.max(far, Math.min(br.z1 ?? 0, (S.end || 0) * 1.6), hi + 3), r: s.bar.d / 2 };
  s.stairs = hand ? stairScene(P) : null; s.signs = signsOf(P); s.bad = F.map((f, n) => badOf(S.outline, f, n === open));
  s.dims = sizes === 'off' ? [] : tags(P, target >= 0 ? target : on[on.length - 1] ?? -1, sizes === 'chain'); return s;
}
// a fault on the drawing: the stretch of the line of the shape from z0 to z1 and a circle on it. open = the one that the list area is about
function badOf(O, f, open) {
  const segs = [], e = 1e-6; for (let i = 1; i < O.length; i++) { let [a, b] = [O[i - 1], O[i]]; if (b.z < a.z) [a, b] = [b, a]; const lo = Math.max(a.z, f.z0 - e), hi = Math.min(b.z, f.z1 + e); if (lo > hi) continue; const at = (z) => (b.z - a.z < e ? { z, r: b.r } : { z, r: a.r + (b.r - a.r) * (z - a.z) / (b.z - a.z) }); segs.push(b.z - a.z < e ? [{ z: a.z, r: a.r }, { z: b.z, r: b.r }] : [at(lo), at(hi)]); }
  const m = segs[segs.length >> 1], on = m ? { z: (m[0].z + m[1].z) / 2, r: (m[0].r + m[1].r) / 2 } : { z: f.z0, r: O.length ? O[0].r : 0 }; return { segs, at: on, open };
}
// the lines that are held, each with its mark
function signsOf(P) { return P.shape.segs.flatMap((q) => { const k = q.from === null ? null : lineOf(P.pts, q.from); if (!k) return []; const [a, b] = q.pts; return [{ z: (a[0] + b[0]) / 2, r: (a[1] + b[1]) / 4, text: lineMark(k), span: Math.hypot(b[0] - a[0], (b[1] - a[1]) / 2) }]; }); }

// the sizes on the drawing: one Ø per point or cylinder above, one Z per corner (or one length per piece) below, both in the order of the part. The drawing
// keeps the chosen one and as many others as fit (opt = may be left out when there is no room)
const group = (pts, ids) => { const i = [...ids].sort((a, b) => a - b), n = pts.length; if (i.length === 1) return pts[i[0]].name; if (i.length === 2) return `${pts[i[0]].name}, ${pts[i[1]].name}`; return i.every((q, k) => !k || q === i[k - 1] + 1) ? `${pts[i[0]].name} to ${pts[i[i.length - 1]].name}` : `${i.length} points`; };
function tags({ pts, shape: S }, sel, chain) {
  const top = [], bottom = [], P = S.order.map((i) => ({ i, d: Number(pts[i].d), z: Number(pts[i].z) })), on = (ids) => ids.includes(sel);
  for (let n = 0; n < P.length; n++) {
    const first = n === 0, g = [P[n]]; while (n + 1 < P.length && Math.abs(P[n + 1].d - g[0].d) < 1e-6) g.push(P[++n]);
    const a = first ? S.start : g[0].z, b = g[g.length - 1].z, ids = g.map((q) => q.i); top.push({ id: `d${g[0].i}`, type: 'dia', z: g.length > 1 || first && Math.abs(b - a) > 1e-6 ? (a + b) / 2 : b, r: g[0].d / 2, label: group(pts, ids), value: num(g[0].d), state: 'set', ids, opt: true, keep: on(ids), lock: ids.some((i) => pts[i].ld) });
  }
  for (const p of P) { const q = bottom[bottom.length - 1]; if (q && Math.abs(p.z - q.z) <= 0.05) { q.ids.push(p.i); q.label = group(pts, q.ids); q.keep = on(q.ids); q.lock = q.lock || !!pts[p.i].lz; } else bottom.push({ id: `z${p.i}`, type: 'z', z: p.z, r: p.d / 2, label: pts[p.i].name, value: num(Number(pts[p.i].z)), state: 'set', plain: true, ids: [p.i], opt: true, keep: p.i === sel, lock: !!pts[p.i].lz }); }
  if (!chain) return [...top, ...bottom]; const C = [{ z: S.start, r: 0, ids: [null] }, ...bottom].filter((q, i, A) => i !== 0 || A.length < 2 || A[1].z - q.z > 0.05);
  return [...top, ...C.slice(1).map((q, i) => { const p = C[i], a = p.ids[p.ids.length - 1], b = q.ids[0]; return { id: a === null ? `z${b}` : `c${a}-${b}`, type: 'len', z0: p.z, z1: q.z, r: Math.max(p.r, q.r), label: a === null ? `to ${pts[b].name}` : `${pts[a].name} to ${pts[b].name}`, value: num(q.z - p.z), state: 'set', opt: true, keep: on(q.ids), lock: a !== null && !!tieOf(pts, a, b) }; })];
}

// The plan of the part for every screen that is not the editor: only what is planned, the outline, the marks, the helper lines. Null when there is no shape
export function planOf(P) {
  const S = P.shape; if (!S || !S.nodes.length) return null; const pts = P.pts, shown = pts.map((p, i) => i).filter((i) => complete(pts[i]));
  return { outline: S.outline, marks: shown.map((i) => ({ z: Number(pts[i].z), r: Number(pts[i].d) / 2, label: pts[i].name, on: false })), helpers: P.lines.length ? P.lines.map((l) => ({ id: l.id, ...(l.z !== undefined ? { z: l.z, label: `Z ${short(l.z)}` } : { r: l.d / 2, label: `Ø${short(l.d)}` }), on: false })) : null };
}
