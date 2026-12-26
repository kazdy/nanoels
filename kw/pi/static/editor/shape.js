// The list of points is a drawing. Points with Ø and Z are sorted along the part and joined by straight lines: another Ø at another
// Z is a slope, the same Ø a cylinder, the same Z a shoulder. What lies between that line and the axis is metal. No DOM here.
//   point { name, d, z, join, c }     join = how the line goes on to the next point:
//     (none) = straight;  'step' = stays on this Ø until the Z of the next point, then goes square to its Ø
//     'here' = goes square to the next Ø already at this Z
//   c = chamfer on the front edge of the Ø that begins at this point
import { expandContour } from '../gen.js';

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

// -> { order, nodes:[{ d, z, c?, i }], segs:[{ from, to, kind:'flat'|'shoulder'|'step'|'taper'|'here', pts:[[z,d]..] }], outline:[{z,r}], loose:[i], max, end, start, face, bar, even }
// face = where the bar starts in Z (null = not given: Z 0, or the first point when that lies further out). Nothing is squeezed to Z 0:
// a shape may start at a negative Z, the outline begins at the bar start or at the first point, whichever is further out.
export function shapeOf(points, bar = 0, face = null) {
  const order = sorted(points), loose = points.map((p, i) => i).filter((i) => !complete(points[i]) && (isNum(points[i].d) || isNum(points[i].z))), N = [], segs = [];
  const add = (d, z, i, c = 0) => { const p = N[N.length - 1]; if (p && Math.abs(p.d - d) < 1e-6 && Math.abs(p.z - z) < 1e-6) { if (c) p.c = c; if (p.i === undefined) p.i = i; return; } N.push({ d, z, ...(c ? { c } : {}), i }); };
  const P = order.map((i) => ({ i, d: Number(points[i].d), z: Number(points[i].z), join: points[i].join || 'taper', c: Number(points[i].c) || 0 }));
  const first = P.length ? P[0].z : 0, start = Math.min(face === null || face === undefined ? 0 : Number(face), first), at = face === null || face === undefined ? null : Number(face);
  P.forEach((p, n) => {
    if (n === 0) { if (p.z > start + 1e-6) { add(p.d, start, undefined, p.c); add(p.d, p.z, p.i); segs.push({ from: null, to: p.i, kind: 'flat', pts: [[start, p.d], [p.z, p.d]] }); } else add(p.d, p.z, p.i, p.c); return; }
    const a = P[n - 1], dz = p.z - a.z, dd = p.d - a.d;
    if (dz <= SAME_Z) { add(p.d, a.z, p.i, p.c); segs.push({ from: a.i, to: p.i, kind: 'shoulder', pts: [[a.z, a.d], [a.z, p.d]] }); p.z = a.z; return; }
    if (Math.abs(dd) < 1e-6) { add(p.d, p.z, p.i); segs.push({ from: a.i, to: p.i, kind: 'flat', pts: [[a.z, a.d], [p.z, p.d]] }); return; }
    if (a.join === 'here') { add(p.d, a.z, undefined, p.c); add(p.d, p.z, p.i); segs.push({ from: a.i, to: p.i, kind: 'here', pts: [[a.z, a.d], [a.z, p.d], [p.z, p.d]] }); return; }
    if (a.join === 'step') { add(a.d, p.z, undefined); add(p.d, p.z, p.i, p.c); segs.push({ from: a.i, to: p.i, kind: 'step', pts: [[a.z, a.d], [p.z, a.d], [p.z, p.d]] }); return; }
    add(p.d, p.z, p.i, p.c); segs.push({ from: a.i, to: p.i, kind: 'taper', pts: [[a.z, a.d], [p.z, p.d]] });
  });
  const last = N[N.length - 1], outline = N.length ? expandContour(N).map((p) => ({ z: p.z, r: p.d / 2 })) : [];
  const max = N.reduce((m, p) => Math.max(m, p.d), 0);
  return { order, nodes: N, segs, outline, loose, max, end: last ? last.z : 0, start: N.length ? N[0].z : 0, face: at, bar: bar > 0 ? bar : 0, even: evenOf(P) };
}

// the Ø of the line at this Z, null = it does not reach there
export const diaAt = (S, z) => { for (const q of S.segs) for (let n = 1; n < q.pts.length; n++) { const [[z0, d0], [z1, d1]] = [q.pts[n - 1], q.pts[n]]; if (z1 - z0 > 1e-6 && z >= z0 && z <= z1) return r3(d0 + (d1 - d0) * (z - z0) / (z1 - z0)); } return null; };

// the largest Ø of the line between two Z, walls at the very ends do not count
export function maxIn(S, a, b) {
  let m = 0; for (const q of S.segs) for (let n = 1; n < q.pts.length; n++) { const [[z0, d0], [z1, d1]] = [q.pts[n - 1], q.pts[n]], u = Math.max(a, z0), v = Math.min(b, z1); if (v - u < 1e-6) { if (z1 - z0 < 1e-6 && z0 > a + 1e-6 && z0 < b - 1e-6) m = Math.max(m, d0, d1); continue; } const at = (z) => d0 + (d1 - d0) * (z - z0) / (z1 - z0); m = Math.max(m, at(u), at(v)); }
  return r3(m);
}
// where a blade of this width goes deepest between z0 and z1 without touching the line: { z = its side at the tailstock, d }, null = it does not fit in
export function bladePlace(S, z0, z1, w) {
  if (z1 - z0 < w - 1e-6) return null; const Z = S.nodes.flatMap((n) => [n.z, n.z - w]); for (let z = z0; z < z1 - w; z += 0.1) Z.push(z); Z.push(z1 - w);
  let best = null; for (const z of Z.filter((q) => q >= z0 - 1e-6 && q <= z1 - w + 1e-6).sort((a, b) => a - b)) { const d = maxIn(S, z, z + w); if (!best || d < best.d - 1e-6) best = { z: r3(z), d }; }
  return best;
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

// the nodes of the shape as the program takes them: a dip that was LEFT for a groove (the lip carries leave) is driven over at the Ø of the lip, until the shape
// comes back to that Ø (z1), or to the end. The plan drawing keeps the dip (S.nodes), only the program does not go in
export function programNodes(S, points) {
  const N = S.nodes.slice(); for (const q of dipsOf(S, points).filter((x) => x.kind === 'left').sort((a, b) => b.a - a.a)) { const rest = q.m < N.length ? N[q.m] : null; N.splice(q.a + 1, q.m - q.a - 1, ...(rest && Math.abs(rest.d - q.d) < 1e-6 && Math.abs(rest.z - q.z1) < 1e-6 ? [] : [{ d: q.d, z: q.z1 }])); }
  return N;
}
// the shape as a normal part: bar + one contour
export function programOf(points, bar, { tool = 'T1', material = 'c45' } = {}) {
  const S = shapeOf(points, bar), pts = programNodes(S, points).map(({ d, z, c }) => ({ d: r3(d), z: r3(z), ...(c ? { c } : {}) })), last = pts[pts.length - 1];
  if (last && last.d < bar - 1e-6) pts.push({ d: bar, z: last.z });
  return { name: 'shape', title: 'Shape from points', material, kind: 'wizard', stock: { d: bar, len: Math.ceil(S.end + 10) }, ops: [{ op: 'contour', tool, p: {}, points: pts }] };
}
// ---------------------------------------------------------------- what is wrong with the shape: ONE list for every screen
// faults(S, { points, front, chuck }) -> [{ kind, points:[index], z0, z1, text, fixes:[{ id, label, ... }] }] in order along the part.
//   S = shapeOf(points, bar, face); front = where the metal really begins (null = nobody knows: nothing is in front of it);
//   chuck = Z of a chuck limit that is set and confirmed, or null. A bar of unknown Ø is no fault: CUT asks for it.
//   kinds: left (a dip with the mark LEAVE on its lip: no fault, only listed by leftOf), dip (the Ø falls towards the chuck and the shape does not come back to it: no turning tool gets in), even (a fall of 0.1 or less that S.even repairs),
//   ahead (points in front of the metal), big (Ø above the bar), chuck (behind the chuck limit), zero (the shape begins at a negative Z)
//   fixes are data: leave | fresh (a new bar) | cap (the Ø of the bar) | bar (the sheet) | even | delete | limits. A delete is listed only when deleting those points really takes the fault away (worked out).
const nameOf = (points, i) => points[i].name || `P${i + 1}`;
function namesOf(points, idx) {
  const s = [...new Set(idx)].sort((a, b) => a - b), runs = []; for (const i of s) { const r = runs[runs.length - 1]; if (r && i === r[1] + 1) r[1] = i; else runs.push([i, i]); }
  const items = runs.flatMap(([a, b]) => (b - a >= 2 ? [`${nameOf(points, a)} to ${nameOf(points, b)}`] : [...new Set([a, b])].map((i) => nameOf(points, i))));
  return items.length < 2 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
const say = (points, idx) => `${namesOf(points, idx)} ${new Set(idx).size > 1 ? 'are' : 'is'}`;
const gone = (points, idx) => points.map((p, i) => (idx.includes(i) ? { ...p, d: null, z: null } : p));      // not complete = not part of the shape, the indexes stay
function dipsOf(S, points) {
  const N = S.nodes, out = [], ev = S.even ? new Set(S.even.points) : null, near = (k, dir) => { for (let m = k; m >= 0 && m < N.length; m += dir) if (N[m].i !== undefined) return N[m].i; return null; };
  for (let n = 1; n < N.length; n++) {
    if (!(N[n].d < N[n - 1].d - 1e-6)) continue;
    const a = N[n - 1], D = a.d;
    if (D - N[n].d <= NEAR && ev && ev.has(a.i) && ev.has(N[n].i)) { let m = n; while (m + 1 < N.length && ev.has(N[m + 1].i)) m++; out.push({ kind: 'even', points: [...S.even.points], z0: r3(a.z), z1: r3(N[m].z), text: `Ø${r3(Math.max(...S.even.points.map((i) => Number(points[i].d))))} and Ø${r3(Math.min(...S.even.points.map((i) => Number(points[i].d))))} are meant to be the same, are they not?`, fixes: [{ id: 'even', label: `MAKE THEM Ø${r3(S.even.to)}`, to: S.even.to, points: [...S.even.points] }] }); n = m; continue; }
    let m = n; while (m < N.length && N[m].d < D - 1e-6) m++;
    const first = near(n - 1, -1), last = m < N.length ? near(m, 1) : null, inner = N.slice(n, m).map((q) => q.i).filter((i) => i !== undefined && i !== first && i !== last).sort((a, b) => a - b);
    let z1 = N[N.length - 1].z; if (m < N.length) { const b = N[m], c = N[m - 1]; z1 = Math.abs(b.d - c.d) < 1e-9 ? b.z : c.z + (D - c.d) / (b.d - c.d) * (b.z - c.z); }
    const pts = N.slice(n - 1, m + 1).map((q) => q.i).filter((i) => i !== undefined);
    const mark = first !== null && !!points[first].leave, lastName = last === null ? null : nameOf(points, last);
    if (mark) { out.push({ kind: 'left', lip: first, last, points: [...new Set(pts)], z0: r3(a.z), z1: r3(z1), d: D, bottom: Math.min(...N.slice(n, m).map((q) => q.d)), a: n - 1, m, text: lastName ? `Left for GROOVE: ${nameOf(points, first)} to ${lastName}` : `Left for GROOVE: after ${nameOf(points, first)}` }); n = m; continue; }
    out.push({ kind: 'dip', points: [...new Set(pts)], z0: r3(a.z), z1: r3(z1), text: last !== null ? `Between ${nameOf(points, first)} and ${nameOf(points, last)} the Ø is smaller. A turning tool cannot get in.` : `After ${nameOf(points, first)} the Ø is smaller and does not come back. A turning tool cannot get in.`, fixes: first === null ? [] : [{ id: 'leave', label: 'LEAVE IT FOR GROOVE', point: first }], inner, first });
    n = m;
  }
  return out;
}
// the dips that are left for a groove: [{ kind:'left', lip, last, points, z0, z1, d (the Ø of the lip), bottom, text }]. A mark on a point that does not begin a dip is stale
export const leftOf = (S, points) => dipsOf(S, points).filter((q) => q.kind === 'left').map(({ a, m, ...q }) => q);
export function cleanMarks(S, points) {
  if (!points.some((p) => p.leave)) return points; const ok = new Set(dipsOf(S, points).filter((q) => q.kind === 'left').map((q) => q.lip));
  return points.some((p, i) => p.leave && !ok.has(i)) ? points.map((p, i) => { if (!p.leave || ok.has(i)) return p; const { leave, ...q } = p; return q; }) : points;
}
export function faults(S, { points, front = null, chuck = null }) {
  const all = dipsOf(S, points).filter((f) => f.kind !== 'left'), out = [];
  for (const f of all) {
    if (f.kind === 'dip') {
      const { inner, first } = f; delete f.inner; delete f.first;
      if (inner.length && !dipsOf(shapeOf(gone(points, inner), S.bar, S.face), points).some((q) => q.kind === 'dip' && q.points.includes(first))) f.fixes.push({ id: 'delete', label: `DELETE ${namesOf(points, inner)}`, points: inner });
    }
    out.push(f);
  }
  const ahead = front === null || front === undefined ? [] : S.order.filter((i) => Number(points[i].z) < front - SAME_Z);
  if (ahead.length) { const zs = ahead.map((i) => Number(points[i].z)); out.push({ kind: 'ahead', points: [...ahead].sort((a, b) => a - b), z0: r3(Math.min(...zs)), z1: r3(Math.max(...zs)), text: `${say(points, ahead)} in front of the metal, it begins at Z ${neg(front)}.`, fixes: [{ id: 'fresh', label: 'NEW BAR' }, { id: 'delete', label: `DELETE ${namesOf(points, ahead)}`, points: [...ahead].sort((a, b) => a - b) }] }); }
  else if (S.nodes.length && S.start < -1e-6) out.push({ kind: 'zero', points: S.order.slice(0, 1), z0: r3(S.start), z1: 0, text: `The shape starts at Z ${neg(S.start)}. Touch its front with the tool and press Z = 0, the points go with it.`, fixes: [{ id: 'limits', label: 'ZEROS & LIMITS' }, { id: 'bar', label: 'THE BAR' }] });
  if (S.bar > 0) { const big = S.order.filter((i) => Number(points[i].d) > S.bar + 1e-6); if (big.length) { const ds = [...new Set(big.map((i) => r3(Number(points[i].d))))], zs = big.map((i) => Number(points[i].z)); out.push({ kind: 'big', points: [...big].sort((a, b) => a - b), z0: r3(Math.min(...zs)), z1: r3(Math.max(...zs)), text: `${say(points, big)} ${ds.length === 1 ? `Ø${ds[0]}` : `up to Ø${Math.max(...ds)}`}, the bar is Ø${r3(S.bar)}.`, fixes: [{ id: 'cap', label: `MAKE THEM Ø${r3(S.bar)}`, to: r3(S.bar), points: [...big].sort((a, b) => a - b) }, { id: 'bar', label: 'BAR Ø' }, ...(namesOf(points, big).length <= 14 ? [{ id: 'delete', label: `DELETE ${namesOf(points, big)}`, points: [...big].sort((a, b) => a - b) }] : [])] }); } }
  if (chuck !== null && chuck !== undefined && Number.isFinite(chuck) && S.end > chuck + 0.005) { const over = S.order.filter((i) => Number(points[i].z) > chuck + 0.005); out.push({ kind: 'chuck', points: over.sort((a, b) => a - b), z0: r3(chuck), z1: r3(S.end), text: `It ends ${r3(S.end - chuck)} mm behind the chuck limit.`, fixes: [{ id: 'limits', label: 'ZEROS & LIMITS' }] }); }
  return out.sort((a, b) => a.z0 - b.z0 || a.z1 - b.z1);
}
