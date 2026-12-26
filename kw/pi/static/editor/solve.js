// Lines of a shape that keep what the operator gave them. A point may have a locked Ø (ld) and a locked Z (lz); a point may say how its line to the next
// point lies: k = { to, kind:'flat'|'square'|'angle', a: angle to the axis, s: 1 = grows to the chuck, name } ; t = [{ to, f:'z'|'d', v }] = a typed
// distance to any other point. All of that are straight equations. A change takes: what must hold (locks, lines, the new value) and then, one after the
// other, what would like to stay as it is. What cannot stay any more moves, so the order of the wishes says what follows what. No DOM, nothing is changed
// in place: every function gives { pts } or, when something is in the way, { bad: [{ why, free }], text }; free(pts) lets that one thing go.
import { sorted, complete } from './shape.js';
import { MAX_DIA, MAX_Z, taperName } from '../threads.js';

const TOL = 0.003, FLAT = 0.1, SQ = 0.05, r3 = (v) => Math.round(v * 1000) / 1000, rad = (a) => a * Math.PI / 180, txt = (v) => String(r3(v)).replace('-', '−');
const D = (k) => 2 * k, Z = (k) => 2 * k + 1;

class System {
  constructor(n) { this.n = n; this.rows = []; }
  // null = taken, 'same' = it follows from the others, { from } = it cannot be: from = what it goes against
  add(c, v, id = null) {
    const a = new Float64Array(this.n), m = Math.max(...c.map((q) => Math.abs(q[1]))); for (const [i, q] of c) a[i] += q / m; v /= m; const from = new Map([[id, 1]]);
    for (const R of this.rows) { const f = a[R.p]; if (Math.abs(f) < 1e-13) continue; for (let i = 0; i < this.n; i++) a[i] -= f * R.a[i]; v -= f * R.v; for (const [q, w] of R.from) from.set(q, (from.get(q) || 0) - f * w); }
    let p = 0; for (let i = 1; i < this.n; i++) if (Math.abs(a[i]) > Math.abs(a[p])) p = i;
    if (Math.abs(a[p]) < 1e-7) return Math.abs(v) <= TOL ? 'same' : { from: [...from].filter(([q, w]) => q !== null && q !== id && Math.abs(w) > 1e-7).map(([q]) => q) };
    const f = a[p]; for (let i = 0; i < this.n; i++) a[i] /= f; v /= f; for (const [q, w] of from) from.set(q, w / f);
    for (const R of this.rows) { const g = R.a[p]; if (Math.abs(g) < 1e-13) continue; for (let i = 0; i < this.n; i++) R.a[i] -= g * a[i]; R.v -= g * v; for (const [q, w] of from) R.from.set(q, (R.from.get(q) || 0) - g * w); }
    this.rows.push({ p, a, v, from }); return null;
  }
}

// ---------------------------------------------------------------- reading
export const nameOf = (pts, i) => pts[i].name || `P${i + 1}`;
const byName = (pts, n) => pts.findIndex((p, i) => nameOf(pts, i) === n);
// the point behind i along the part, -1 = none
export function nextOf(pts, i) { const O = sorted(pts), k = O.indexOf(i); return k < 0 || k + 1 >= O.length ? -1 : O[k + 1]; }
export const lineOf = (pts, i) => { const p = pts[i], n = p && p.k ? nextOf(pts, i) : -1; return n >= 0 && nameOf(pts, n) === p.k.to && !p.join ? p.k : null; };
export const tieOf = (pts, a, b, f = 'z') => { for (const [i, j, s] of [[a, b, 1], [b, a, -1]]) { const t = pts[i] && (pts[i].t || []).find((q) => q.f === f && q.to === nameOf(pts, j)); if (t) return { v: s * t.v }; } return null; };
export const lineMark = (k) => (!k ? '' : k.kind === 'flat' ? '═' : k.kind === 'square' ? '⊥' : k.name || `${txt(Math.round(k.a * 100) / 100)}°`);
// a held line in words (old saves have flat and square ones; nothing makes them any more)
const lineWord = (k) => (k.kind === 'flat' ? 'same Ø' : k.kind === 'square' ? 'same Z' : lineMark(k));
export const angleOf = (d0, d1, len) => Math.atan(Math.abs(d1 - d0) / 2 / len) * 180 / Math.PI;
// the name of a taper with this angle, '' = just an angle
export const angleName = (a) => { const n = taperName(2 * Math.tan(rad(a))); return /^MT|^7/.test(n) ? n : ''; };

// ---------------------------------------------------------------- what must hold
const without = (o, k) => { const q = { ...o }; delete q[k]; return q; }, at = (pts, i, f) => pts.map((p, n) => (n === i ? f(p) : p));
const noTie = (pts, a, b, f) => pts.map((p, i) => { const o = i === a ? b : i === b ? a : -1; if (o < 0 || !p.t) return p; const t = p.t.filter((q) => q.f !== f || q.to !== nameOf(pts, o)); return t.length ? { ...p, t } : without(p, 't'); });
function holds(pts, O) {
  const E = [];
  O.forEach((i, k) => {
    const p = pts[i], n = nameOf(pts, i); if (p.ld) E.push({ c: [[D(k), 1]], v: Number(p.d), why: `Ø${txt(Number(p.d))}`, lock: true, free: (q) => at(q, i, (w) => without(w, 'ld')) });
    if (p.lz) E.push({ c: [[Z(k), 1]], v: Number(p.z), why: `Z ${txt(Number(p.z))}`, lock: true, free: (q) => at(q, i, (w) => without(w, 'lz')) });
    const L = lineOf(pts, i); if (L) E.push({ c: lineEq(L, k), v: 0, why: `${n} to ${L.to} ${lineWord(L)}`, free: (q) => at(q, i, (w) => without(w, 'k')) });
    for (const t of p.t || []) { const j = O.indexOf(byName(pts, t.to)); if (j >= 0) E.push({ c: [[2 * j + (t.f === 'z' ? 1 : 0), 1], [2 * k + (t.f === 'z' ? 1 : 0), -1]], v: t.v, why: `${t.f === 'z' ? '' : 'Δ Ø '}${txt(Math.abs(t.v))} from ${n} to ${t.to}`, lock: true, free: (q) => noTie(q, i, byName(q, t.to), t.f) }); }
  });
  return E;
}
const lineEq = (L, k) => (L.kind === 'flat' ? [[D(k + 1), 1], [D(k), -1]] : L.kind === 'square' ? [[Z(k + 1), 1], [Z(k), -1]] : [[D(k + 1), 1], [D(k), -1], [Z(k + 1), -2 * L.s * Math.tan(rad(L.a))], [Z(k), 2 * L.s * Math.tan(rad(L.a))]]);

// base: the points with what must hold; from: the points as they were (what stays is measured there); want: [{c,v}]; soft(S): the wishes in their order
function solve(from, base, want, soft, { after = (p) => p, keepOrder = true } = {}) {
  const O = sorted(from), n = O.length, d = O.map((i) => Number(from[i].d)), z = O.map((i) => Number(from[i].z)), S = new System(2 * n), H = holds(base, O); if (!n) return { bad: [], text: '' };
  H.forEach((e, i) => S.add(e.c, e.v, i));
  const no = new Set(); let not = false; for (const e of want) { const r = S.add(e.c, e.v, 'want'); if (r && r.from) { not = true; for (const i of r.from) if (H[i]) no.add(H[i]); } } if (not) {      // the same number at the other end goes with it, and a line that need not go is not named
    for (const e of [...no]) for (const o of H) if (o.lock && o.why === e.why) no.add(o); const locks = new Set([...no].filter((e) => e.lock));
    const fits = (out) => { const T = new System(2 * n); H.forEach((e, i) => { if (!out.has(e)) T.add(e.c, e.v, i); }); return want.every((e) => { const r = T.add(e.c, e.v, 'want'); return !(r && r.from); }); }; if (locks.size && fits(locks)) return blockedBy([...locks]); return blockedBy([...no]);
  }
  const W = { n, O, d, z, k: (i) => O.indexOf(i), stay: (k, f, v = f === 'd' ? d[k] : z[k]) => { if (k >= 0 && k < n) S.add([[f === 'd' ? D(k) : Z(k), 1]], v); }, gap: (k) => { if (k >= 0 && k + 1 < n) S.add([[Z(k + 1), 1], [Z(k), -1]], z[k + 1] - z[k]); },
    line: (k) => k >= 0 && k + 1 < n && !base[O[k]].join, flat: (k) => W.line(k) && Math.abs(d[k + 1] - d[k]) <= FLAT, dir: (k) => { if (!W.line(k)) return; const dz = z[k + 1] - z[k], dd = d[k + 1] - d[k]; if (Math.abs(dz) <= SQ) S.add([[Z(k + 1), 1], [Z(k), -1]], dz); else if (Math.abs(dd) <= FLAT) S.add([[D(k + 1), 1], [D(k), -1]], dd); else S.add([[D(k + 1), dz], [D(k), -dz], [Z(k + 1), -dd], [Z(k), dd]], 0); },
    allD: () => { for (let k = 0; k < n; k++) W.stay(k, 'd'); }, allZ: () => { for (let k = 0; k < n; k++) W.stay(k, 'z'); }, front: (k) => { for (let q = 0; q <= k; q++) W.stay(q, 'z'); }, behind: (k) => { for (let q = Math.max(0, k); q + 1 < n; q++) W.gap(q); } };
  soft(W); W.allD(); W.allZ(); const x = new Float64Array(2 * n); for (const R of S.rows) x[R.p] = R.v;
  // the points must still lie in the same order, and in the lathe
  for (let k = 0; k < n; k++) { const nm = nameOf(from, O[k]); if (x[D(k)] < -1e-6) return { bad: [], text: `${nm} would be behind the centre` }; if (x[D(k)] > MAX_DIA + 1e-6) return { bad: [], text: `${nm} would be Ø${txt(x[D(k)])}. The lathe swings ${MAX_DIA} mm at most` }; if (Math.abs(x[Z(k)]) > MAX_Z) return { bad: [], text: `${nm} would be at Z ${txt(x[Z(k)])}, outside the lathe` }; if (keepOrder && k + 1 < n) { const g = x[Z(k + 1)] - x[Z(k)], was = z[k + 1] - z[k]; if (g < -1e-4 || was > SQ && g < SQ && !W.may) return { bad: [], text: `${nm} would meet ${nameOf(from, O[k + 1])}` }; } }
  const out = base.map((p, i) => { const k = O.indexOf(i); return k < 0 ? p : { ...p, d: r3(Math.max(0, x[D(k)])), z: r3(x[Z(k)]) }; }); return { pts: after(out) };
}
// the same number at two points of one cylinder is one lock
const blockedBy = (E) => { const by = new Map(); for (const e of [...E].sort((a, b) => !!b.lock - !!a.lock)) by.set(e.why, by.has(e.why) ? { ...e, free: ((f) => (q) => e.free(f(q)))(by.get(e.why).free) } : e); const bad = [...by.values()]; return { bad, text: blockText(bad) }; };
const list = (A) => (A.length < 2 ? A.join('') : `${A.slice(0, -1).join(', ')} and ${A[A.length - 1]}`);
export const blockText = (bad) => { const L = bad.filter((b) => b.lock).map((b) => b.why), M = bad.filter((b) => !b.lock).map((b) => b.why); return [L.length ? `${list(L)} ${L.length > 1 ? 'are' : 'is'} locked` : '', M.length ? (L.length ? `${list(M)} stays` : `${list(M)} is in the way`) : ''].filter(Boolean).join(', '); };

// ---------------------------------------------------------------- changes
// One Ø for these points (a cylinder has two ends). lock = it was typed
export function setD(pts, ids, v, lock = true) {
  const base = lock ? pts.map((p, i) => (ids.includes(i) ? without(p, 'ld') : p)) : pts, O = sorted(pts), ks = ids.map((i) => O.indexOf(i)).filter((k) => k >= 0); if (!ks.length) return { pts: pts.map((p, i) => (ids.includes(i) ? { ...p, d: r3(v), ...(lock ? { ld: true } : {}) } : p)) };
  return solve(pts, base, ks.map((k) => ({ c: [[D(k), 1]], v })), (W) => { for (let q = 0; q < W.n; q++) if (W.flat(q)) W.dir(q); W.allD(); W.front(Math.max(...ks)); W.behind(Math.max(...ks)); }, { after: (q) => (lock ? q.map((p, i) => (ids.includes(i) ? { ...p, ld: true } : p)) : q) });
}
// The Z of a point (or of the points of one shoulder). A point that nothing holds may go past its neighbours, behind = what lies behind it moves along
export function setZ(pts, ids, v, lock = true, { behind = false } = {}) {
  const base = lock ? pts.map((p, i) => (ids.includes(i) ? without(p, 'lz') : p)) : pts, O = sorted(pts), ks = ids.map((i) => O.indexOf(i)).filter((k) => k >= 0), after = (q) => (lock ? q.map((p, i) => (ids.includes(i) ? { ...p, lz: true } : p)) : q), i = ids[0], k = ks[0];
  const plain = { pts: after(base.map((p, n) => (ids.includes(n) ? { ...p, z: r3(v) } : p))) }; if (!ks.length) return plain;
  const held = pts.some((p, n) => (p.t || []).some((t) => n === i || t.to === nameOf(pts, i))) || lineOf(pts, i) || k > 0 && lineOf(pts, O[k - 1]); if (ids.length === 1 && !held && !behind) return !lock && pts[i].lz ? lockedBy(pts, i, 'lz') : plain;
  return solve(pts, base, ks.map((q) => ({ c: [[Z(q), 1]], v })), (W) => { W.allD(); W.front(Math.min(...ks) - 1); if (behind) W.behind(Math.max(...ks)); }, { after });
}
const lockedBy = (pts, i, f) => { const bad = holds(pts, sorted(pts)).filter((e) => e.lock && e.why === (f === 'lz' ? `Z ${txt(Number(pts[i].z))}` : `Ø${txt(Number(pts[i].d))}`)).slice(0, 1); return blockedBy(bad); };
const tie = (q, a, b, f, v) => at(noTie(q, a, b, f), a, (p) => ({ ...p, t: [...(p.t || []), { to: nameOf(q, b), f, v: r3(v) }] }));
// the distance from a to b along the part; everything behind b moves along
export function setLen(pts, a, b, v, lock = true) { const base = lock ? noTie(pts, a, b, 'z') : pts; return solve(pts, base, [{ c: [[Z(sorted(pts).indexOf(b)), 1], [Z(sorted(pts).indexOf(a)), -1]], v }], (W) => { W.front(W.k(a)); for (let q = 0; q < W.n; q++) if (W.flat(q)) W.dir(q); W.allD(); W.behind(W.k(b)); }, { after: (q) => (lock ? tie(q, a, b, 'z', v) : q) }); }
// how much the Ø grows from a to b
export function setDD(pts, a, b, v, lock = true) { const base = lock ? noTie(pts, a, b, 'd') : pts; return solve(pts, base, [{ c: [[D(sorted(pts).indexOf(b)), 1], [D(sorted(pts).indexOf(a)), -1]], v }], (W) => { W.stay(W.k(a), 'd'); W.allD(); W.front(W.k(b)); W.behind(W.k(b)); }, { after: (q) => (lock ? tie(q, a, b, 'd', v) : q) }); }

// the line from a to the next point b. The shape of it never moves a point: 'here' = STEP, the wall at a; 'step' = STEP, the wall at b; 'free' = SLOPE;
// a number = a SLOPE at that angle to the axis (the end at the tailstock stays, other = the end at the chuck, the length follows).
// 'flat' and 'square' are the held lines of old saves; no screen offers them any more
export function setLine(pts, a, how, { other = false, name = '' } = {}) {
  const b = nextOf(pts, a); if (b < 0) return { bad: [], text: '' }; const bare = at(pts, a, (p) => without(without(p, 'k'), 'join')); if (how === 'free') return { pts: bare }; if (how === 'step' || how === 'here') return { pts: at(bare, a, (p) => ({ ...p, join: how })) };
  const d0 = Number(pts[a].d), d1 = Number(pts[b].d), dz = Number(pts[b].z) - Number(pts[a].z), kind = typeof how === 'number' ? 'angle' : how, L = { to: nameOf(pts, b), kind, ...(kind === 'angle' ? { a: how, s: d1 < d0 - 1e-6 ? -1 : 1, ...(name || angleName(how) ? { name: name || angleName(how) } : {}) } : {}) }, k0 = sorted(pts).indexOf(a), want = [{ c: lineEq(L, k0), v: 0 }], after = (q) => at(q, a, (p) => ({ ...p, k: L }));
  if (kind === 'flat') { if (!other && d0 < 1 && d1 > d0) other = true; const near = Math.abs(d0 - d1) <= FLAT && !pts[a].ld && !pts[b].ld ? [1, 2, 10, 20, 100].map((q) => Math.round((d0 + d1) / 2 * q) / q).find((v) => Math.abs(v - d0) <= FLAT && Math.abs(v - d1) <= FLAT) : undefined; return solve(pts, bare, want, (W) => { if (near !== undefined) W.stay(k0, 'd', near); W.stay(other ? k0 + 1 : k0, 'd'); W.allZ(); }, { after }); }
  if (kind === 'square') return solve(pts, bare, want, (W) => { W.may = true; W.allD(); if (other) { W.stay(k0 + 1, 'z'); W.front(k0 - 1); W.behind(k0 + 1); } else { W.front(k0); W.behind(k0 + 1); } }, { after });
  const level = Math.abs(d1 - d0) <= FLAT;      // a cylinder becomes a slope: its length stays, the other Ø follows
  return solve(pts, bare, want, (W) => { const [x, y] = other ? [k0 + 1, k0] : [k0, k0 + 1]; W.stay(x, 'd'); W.stay(x, 'z'); if (level) { W.stay(y, 'z'); return; } W.stay(y, 'd'); if (other) { W.front(k0 - 1); W.behind(k0 + 1); } else { W.front(k0); W.behind(k0 + 1); } }, { after });
}

// A finger holds the whole line and moves it by { dz, dd }, up / down = Ø, sideways = Z, both at once when it goes diagonally. H = { kind:'flat'|'square'|'slope',
// ids:[points that carry it] }. A neighbour line that is free just follows with its end. A neighbour with a SET angle (30°, a taper, FLAT, SQUARE) keeps it, and its
// FAR point stays where it is: the end of the pulled line that touches it slides along that line (its Z follows from the Ø, or the Ø from the Z); the other end is
// free and follows the finger. What cannot move that way does not move (the caller says so at the finger)
export function pullLine(pts, H, { dd, dz }) {
  const O = sorted(pts), ks = H.ids.map((i) => O.indexOf(i)), lo = Math.min(...ks), hi = Math.max(...ks), d = (k) => Number(pts[O[k]].d), z = (k) => Number(pts[O[k]].z), slope = H.kind === 'slope' && ks.length > 1;
  const below = lo > 0 && lineOf(pts, O[lo - 1]), above = hi + 1 < O.length && lineOf(pts, O[hi]), slides = (k) => (k === lo && !!below) || (k === hi && !!above), far = [...(below ? [lo - 1] : []), ...(above ? [hi + 1] : [])];
  const want = far.flatMap((k) => [{ c: [[D(k), 1]], v: d(k) }, { c: [[Z(k), 1]], v: z(k) }]);
  if (H.kind === 'flat') for (const k of ks) { want.push({ c: [[D(k), 1]], v: d(ks[0]) + dd }); if (!slides(k)) want.push({ c: [[Z(k), 1]], v: z(k) + dz }); }
  else if (H.kind === 'square') for (const k of ks) { if (!slides(k)) want.push({ c: [[D(k), 1]], v: d(k) + dd }); want.push({ c: [[Z(k), 1]], v: z(ks[0]) + dz }); }
  if (slope) { const m = (d(hi) - d(lo)) / (z(hi) - z(lo)); want.push({ c: [[D(hi), 1], [D(lo), -1], [Z(hi), -m], [Z(lo), m]], v: 0 }, { c: [[D(lo), 1], [Z(lo), -m]], v: d(lo) + dd - m * (z(lo) + dz) }); }
  return solve(pts, pts, want, (W) => { for (let k = 0; k < W.n; k++) if (!ks.includes(k)) { W.stay(k, 'd'); W.stay(k, 'z'); } if (slope) for (const k of ks) if (!slides(k)) { W.stay(k, 'd', d(k) + dd); W.stay(k, 'z', z(k) + dz); } });
}
// A finger holds one point. It goes where its locks and its lines let it go
export function pullPoint(pts, i, to) {
  const p = pts[i], O = sorted(pts), k = O.indexOf(i), held = pts.some((q, n) => (q.t || []).some((t) => n === i || t.to === nameOf(pts, i))) || lineOf(pts, i) || k > 0 && lineOf(pts, O[k - 1]);
  if (p.ld && p.lz) { return blockedBy([...lockedBy(pts, i, 'ld').bad, ...lockedBy(pts, i, 'lz').bad]); } if (!held) return { pts: at(pts, i, (q) => ({ ...q, ...(p.ld ? {} : { d: r3(to.d) }), ...(p.lz ? {} : { z: r3(to.z) }) })) };
  const r = solve(pts, pts, [], (W) => { W.stay(k, 'd', to.d); W.stay(k, 'z', to.z); }); if (!r.pts) return r; const q = r.pts[i]; if (Math.abs(q.d - Number(p.d)) < 1e-3 && Math.abs(q.z - Number(p.z)) < 1e-3 && (Math.abs(to.d - q.d) > 0.4 || Math.abs(to.z - q.z) > 0.4)) { return blockedBy(holds(pts, O).filter((e) => e.lock).slice(0, 2)); } return r;
}

// ---------------------------------------------------------------- new points
// A point that is added (here, typed) joins as a STEP, the wall at the point nearer the face. pend marks a point that is not complete yet: it is joined when it is.
//   It carries 'here' from the start, also as the last one, so it stays a step when it is moved in front of another. Behind the last point: that one gets 'here' when it
//   had no line yet (old saves). Between two: the new one takes the shape of the line it splits
export const addPoint = (pts, p) => adopt([...pts, { ...p, pend: true }]);
export function adopt(pts) {
  let out = pts; pts.forEach((p, i) => { if (!p.pend || !complete(p)) return; const O = sorted(out), k = O.indexOf(i), prev = O[k - 1], next = O[k + 1], from = out[prev]; out = out.map((q, n) => (n === i ? without(q, 'pend') : q));
    const join = prev === undefined || next === undefined ? 'here' : from.join; if (join) out = at(out, i, (q) => ({ ...q, join })); if (prev !== undefined && next === undefined && !from.join && !from.k) out = at(out, prev, (q) => ({ ...q, join: 'here' })); });
  return out;
}
// what a change moved, in words: 'P2 moved: Z 12.869 to 12.543'
export function movedText(was, now) {
  const m = []; now.forEach((p, i) => { const q = was[i]; if (!q || !complete(p) || !complete(q)) return; const dd = Number(p.d) - Number(q.d), dz = Number(p.z) - Number(q.z); if (Math.abs(dd) > 5e-4 || Math.abs(dz) > 5e-4) m.push({ i, dd, dz, q, p }); });
  if (!m.length) return ''; if (m.length === 1) { const { i, dd, dz, q, p } = m[0]; return `${nameOf(now, i)} moved: ${[dz ? `Z ${txt(Number(q.z))} to ${txt(Number(p.z))}` : '', dd ? `Ø${txt(Number(q.d))} to Ø${txt(Number(p.d))}` : ''].filter(Boolean).join(', ')}`; }
  const same = m.every((o) => Math.abs(o.dz - m[0].dz) < 1e-3 && Math.abs(o.dd) < 5e-4); return `${list(m.map((o) => nameOf(now, o.i)))} moved${same ? `: Z ${m[0].dz > 0 ? '+' : '−'}${txt(Math.abs(m[0].dz))}` : ''}`;
}

// ---------------------------------------------------------------- locks
// four numbers of a slope: three are given, the fourth follows. -> { d0, d1, len, angle : true = locked, calc: the one that follows }
export function locksOf(pts, a, b) { const L = { d0: !!pts[a].ld, d1: !!pts[b].ld, len: !!tieOf(pts, a, b), angle: !!lineOf(pts, a) }; return { ...L, calc: ['angle', 'len', 'd1', 'd0'].find((q) => !L[q]) || 'angle' }; }
// one of the four gets its lock, or loses it. The last loose one cannot be locked: three are given, the fourth follows
export function setLock(pts, a, b, what, on) {
  const L = locksOf(pts, a, b), slope = Math.abs(Number(pts[a].d) - Number(pts[b].d)) > FLAT; if (on && slope && ['d0', 'd1', 'len', 'angle'].every((q) => q === what || L[q])) return { bad: [], text: 'Three numbers are given, the fourth follows. Unlock another one first' };
  if (what === 'angle') return setLine(pts, a, on ? angleOf(Number(pts[a].d), Number(pts[b].d), Number(pts[b].z) - Number(pts[a].z)) : 'free'); if (what === 'len') return { pts: on ? tie(pts, a, b, 'z', Number(pts[b].z) - Number(pts[a].z)) : noTie(pts, a, b, 'z') };
  const i = what === 'd0' ? a : b; return { pts: at(pts, i, (p) => (on ? { ...p, ld: true } : without(p, 'ld'))) };
}
export const lockPoint = (pts, ids, f, on) => ({ pts: pts.map((p, i) => (!ids.includes(i) ? p : on ? { ...p, [f]: true } : without(p, f))) });
// a line that is held although its two points are no neighbours any more: { pts, gone:[text] }. A new point on the line takes it over in two halves
export function tidy(pts) {
  const O = sorted(pts), gone = [], set = {}, drop = new Set(); O.forEach((i, k) => {
    const L = pts[i].k; if (!L) return; const n = O[k + 1]; if (n !== undefined && nameOf(pts, n) === L.to && !pts[i].join) return; const j = O.indexOf(byName(pts, L.to)); drop.add(i); if (pts[i].join || j <= k) return;
    const mid = O.slice(k + 1, j), [p, e] = [pts[i], pts[O[j]]], on = L.kind !== 'square' && mid.every((q) => Math.abs(Number(pts[q].d) - (Number(p.d) + (Number(e.d) - Number(p.d)) * (Number(pts[q].z) - Number(p.z)) / (Number(e.z) - Number(p.z)))) <= 0.05);
    if (on) [i, ...mid].forEach((q, m, A) => { set[q] = { ...L, to: nameOf(pts, A[m + 1] ?? O[j]) }; }); else gone.push(`${lineWord(L)} from ${nameOf(pts, i)} to ${L.to}`);
  });
  const names = new Set(pts.map((p, i) => nameOf(pts, i))), dead = (p) => (p.t || []).some((t) => !names.has(t.to)); if (!drop.size && !pts.some(dead)) return { pts, gone };
  return { pts: pts.map((p, i) => { let q = drop.has(i) && !set[i] ? without(p, 'k') : set[i] ? { ...p, k: set[i] } : p; if (dead(q)) { const t = q.t.filter((w) => names.has(w.to)); q = t.length ? { ...q, t } : without(q, 't'); } return q; }), gone };
}
