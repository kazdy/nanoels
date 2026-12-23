// The list of points is a drawing. Points with Ø and Z are sorted along the part and joined by straight lines: another Ø at another
// Z is a slope, the same Ø a cylinder, the same Z a shoulder. What lies between that line and the axis is metal. No DOM here.
//   point { name, d, z, join, c }     join = how the line goes on to the next point:
//     (none) = straight;  'step' = stays on this Ø until the Z of the next point, then goes square to its Ø
//     'here' = goes square to the next Ø already at this Z
//   c = chamfer on the front edge of the Ø that begins at this point
import { expandContour } from '../../gen.js';

export const SAME_Z = 0.05, NEAR = 0.1;
const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
export const complete = (p) => isNum(p.d) && isNum(p.z);
const r3 = (v) => Math.round(v * 1000) / 1000, neg = (v) => String(r3(v)).replace('-', '\u2212');

// indexes of the complete points along the part; at one Z the Ø nearer to the previous one comes first
export function sorted(points) {
  const I = points.map((p, i) => i).filter((i) => complete(points[i])).sort((a, b) => points[a].z - points[b].z || a - b), G = [];
  for (const i of I) { const g = G[G.length - 1]; if (g && points[i].z - points[g[0]].z <= SAME_Z) g.push(i); else G.push([i]); }
  const out = [];
  G.forEach((g, n) => {
    if (g.length > 1) {
      const prev = out.length ? points[out[out.length - 1]].d : null, next = G[n + 1] ? points[G[n + 1][0]].d : null;
      if (prev !== null) g.sort((a, b) => Math.abs(points[a].d - prev) - Math.abs(points[b].d - prev)); else if (next !== null) g.sort((a, b) => Math.abs(points[b].d - next) - Math.abs(points[a].d - next)); else g.sort((a, b) => points[a].d - points[b].d);
    }
    out.push(...g);
  });
  return out;
}

// -> { order, nodes:[{ d, z, c?, i }], segs:[{ from, to, kind:'flat'|'shoulder'|'step'|'taper'|'here', pts:[[z,d]..] }], outline:[{z,r}], loose:[i], falling, even }
// face = where the bar starts in Z (null = not given: Z 0, or the first point when that lies further out). Nothing is squeezed to Z 0:
// a shape may start at a negative Z, the outline begins at the bar start or at the first point, whichever is further out.
export function shapeOf(points, bar = 0, face = null) {
  const order = sorted(points), loose = points.map((p, i) => i).filter((i) => !complete(points[i]) && (isNum(points[i].d) || isNum(points[i].z))), N = [], segs = [];
  const add = (d, z, i, c = 0) => { const p = N[N.length - 1]; if (p && Math.abs(p.d - d) < 1e-6 && Math.abs(p.z - z) < 1e-6) { if (c) p.c = c; if (p.i === undefined) p.i = i; return; } N.push({ d, z, ...(c ? { c } : {}), i }); };
  const P = order.map((i) => ({ i, d: Number(points[i].d), z: Number(points[i].z), join: points[i].join || 'taper', c: Number(points[i].c) || 0 }));
  const first = P.length ? P[0].z : 0, start = Math.min(face === null || face === undefined ? 0 : Number(face), first), at = face === null || face === undefined ? null : Number(face);
  const ahead = at === null ? [] : P.filter((p) => p.z < at - SAME_Z).map((p) => ({ i: p.i, name: points[p.i].name || `P${p.i + 1}`, z: r3(p.z) }));
  P.forEach((p, n) => {
    if (n === 0) { if (p.z > start + 1e-6) { add(p.d, start, undefined, p.c); add(p.d, p.z, p.i); segs.push({ from: null, to: p.i, kind: 'flat', pts: [[start, p.d], [p.z, p.d]] }); } else add(p.d, p.z, p.i, p.c); return; }
    const a = P[n - 1], dz = p.z - a.z, dd = p.d - a.d;
    if (dz <= SAME_Z) { add(p.d, a.z, p.i, p.c); segs.push({ from: a.i, to: p.i, kind: 'shoulder', pts: [[a.z, a.d], [a.z, p.d]] }); p.z = a.z; return; }
    if (Math.abs(dd) < 1e-6) { add(p.d, p.z, p.i); segs.push({ from: a.i, to: p.i, kind: 'flat', pts: [[a.z, a.d], [p.z, p.d]] }); return; }
    if (a.join === 'here') { add(p.d, a.z, undefined, p.c); add(p.d, p.z, p.i); segs.push({ from: a.i, to: p.i, kind: 'here', pts: [[a.z, a.d], [a.z, p.d], [p.z, p.d]] }); return; }
    if (a.join === 'step') { add(a.d, p.z, undefined); add(p.d, p.z, p.i, p.c); segs.push({ from: a.i, to: p.i, kind: 'step', pts: [[a.z, a.d], [p.z, a.d], [p.z, p.d]] }); return; }
    add(p.d, p.z, p.i, p.c); segs.push({ from: a.i, to: p.i, kind: 'taper', pts: [[a.z, a.d], [p.z, p.d]] });
  });
  let falling = null; for (let n = 1; n < N.length; n++) if (N[n].d < N[n - 1].d - 1e-6) { const drop = N[n - 1].d - N[n].d; if (!falling || drop > falling.drop) falling = { z: N[n].z, from: N[n - 1].d, to: N[n].d, drop: r3(drop) }; }
  const last = N[N.length - 1], outline = N.length ? expandContour(N).map((p) => ({ z: p.z, r: p.d / 2 })) : [];
  const max = N.reduce((m, p) => Math.max(m, p.d), 0);
  return { order, nodes: N, segs, outline, loose, falling, max, end: last ? last.z : 0, start: N.length ? N[0].z : 0, face: at, ahead, bar: bar > 0 ? bar : 0, tooBig: bar > 0 && max > bar + 1e-6, even: evenOf(P) };
}

// neighbours that differ only by what a hand can feel: offer one round Ø for them
function evenOf(P) {
  for (let a = 0; a < P.length; a++) {
    let b = a; while (b + 1 < P.length && Math.abs(P[b + 1].d - P[a].d) <= NEAR) b++;
    if (b === a) continue; const g = P.slice(a, b + 1), ds = g.map((p) => p.d); if (Math.max(...ds) - Math.min(...ds) < 1e-6) continue;
    const mean = ds.reduce((x, y) => x + y, 0) / ds.length, to = [1, 2, 10, 20, 100].map((q) => Math.round(mean * q) / q).find((v) => ds.every((d) => Math.abs(d - v) <= NEAR)) ?? r3(mean);
    return { to, points: g.map((p) => p.i) };
  }
  return null;
}
export const makeEven = (points, e) => points.map((p, i) => (e.points.includes(i) ? { ...p, d: e.to } : p));

// the shape as a normal part: bar + one contour
export function programOf(points, bar, { tool = 'T1', material = 'c45' } = {}) {
  const S = shapeOf(points, bar), pts = S.nodes.map(({ d, z, c }) => ({ d: r3(d), z: r3(z), ...(c ? { c } : {}) })), last = pts[pts.length - 1];
  if (last && last.d < bar - 1e-6) pts.push({ d: bar, z: last.z });
  return { name: 'shape', title: 'Shape from points', material, kind: 'wizard', stock: { d: bar, len: Math.ceil(S.end + 10) }, ops: [{ op: 'contour', tool, p: {}, points: pts }] };
}
// why it cannot be cut as it is; null = fine. { text, fix:'even'|'part'|null }
export function problem(S) {
  if (S.ahead && S.ahead.length) return { text: `${S.ahead[0].name} is in front of the bar, it starts at Z ${neg(S.face)}` };
  if (S.nodes.length && S.start < -1e-6) return { text: `The shape starts at Z ${neg(S.start)}. Touch its front with the tool, press Z = 0 and add the points from there` };
  if (!S.nodes.length || !(S.end > 0)) return { text: 'Add at least one point with a Ø and a Z behind the face' };
  if (S.tooBig) return { text: `The shape is Ø${r3(S.max)}, the bar only Ø${r3(S.bar)}` };
  if (S.falling) return S.falling.drop <= NEAR && S.even ? { text: `Ø${r3(S.falling.from)} and Ø${r3(S.falling.to)} are meant to be the same, are they not?`, fix: 'even' } : { text: `At Z ${r3(S.falling.z)} the Ø gets smaller towards the chuck (Ø${r3(S.falling.from)} to Ø${r3(S.falling.to)}). A turning tool cannot get in there: add a groove step in Part`, fix: 'part' };
  return null;
}
