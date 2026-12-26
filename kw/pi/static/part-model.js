// The one part in the chuck, for every screen: the bar (straight or with a shape), what was taken off it, threads and holes. No DOM.
// Everything that cuts writes here: the cycles (begin / follow / missed / end), driving and feeding by hand (setTool / hand), programs (it is a
// StockModel, so stock.js Player cuts in it). Every drawing reads it: rAt(z), boreAt(z), rev like a StockModel, view() with what is not known filled in.
// It is cleared only by fresh() = NEW PART / START OVER. A new zero moves the numbers, not the metal: shift(d).
//
//   Ø in at() / max() / bored() are what an operator reads, 0 = not known. r in the cells is a radius. z from the face, + to the chuck.
//   d = bar Ø (0 = not known, the cells then hold MAX), seen = it came from a job, not from the operator; face = given start of the bar or null; start = where
//   the raw bar begins; shape = { inside, pts:[[z, d]..] } a bar that was not straight when it came into the chuck.
import { StockModel, DZ } from './stock.js';
import { toolShape, originZ } from './tooldraw.js';
import { MODE } from './threads.js';

const MAX = 125, EPS = 1e-4, JUMP = 8, r3 = (v) => Math.round(v * 1000) / 1000, LISTS = ['threads', 'faceHoles', 'radialHoles', 'keyways', 'faceSlots', 'holes', 'angled'], PLAIN = ['d', 'seen', 'face', 'start', 'shape', 'bore', 'faced', 'zMin', 'touched', 'gen', 'exact', 'flats', 'doneKey', 'doneZ'];
const between = (P, z) => { if (P.length === 1) return P[0][1]; let i = 1; while (i < P.length - 1 && z > P[i][0]) i++; const [a, b] = [P[i - 1], P[i]]; return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); };      // the first and the last line go on
// two places on a taper -> { cone: change of Ø per mm, half: angle to the axis, d0 at z0, d1 at z1, n of 1 : n }; null when they do not make one
export function taperOf(a, b) { const [p, q] = a.z <= b.z ? [a, b] : [b, a], dz = q.z - p.z, dd = q.d - p.d; if (dz < 0.05 || Math.abs(dd) < 0.002) return null; const cone = dd / dz; return { cone: Math.abs(cone), grows: cone > 0, z0: p.z, z1: q.z, d0: p.d, d1: q.d, half: Math.atan(Math.abs(cone) / 2) * 180 / Math.PI, n: 1 / Math.abs(cone) }; }

export class PartModel extends StockModel {
  constructor() { super({ d: 0, len: 1 }); this.gen = 0; this.applied = 1; this.calm = 0; this.doneKey = ''; this.doneZ = null; this.fresh(); }
  // how often something was cut: applied counts every change, for the drawings
  get cuts() { return this.applied - this.calm; }
  other() { this.applied++; this.calm++; }

  // ---------------------------------------------------------------- the bar
  // a new piece in the chuck: nothing is cut. The Ø that the operator gave stays (the next bar is the same), the start only with keepFace
  fresh({ keepBar = false, keepFace = false } = {}) {
    const d = keepBar && !this.seen ? this.d : 0, face = keepFace ? this.face : null;
    Object.assign(this, { d, seen: false, face, start: face ?? 0, shape: null, bore: 0, faced: null, touched: false, exact: [], flats: null, last: null, run: null, zMin: -60, gen: (this.gen || 0) + 1 }); for (const k of LISTS) this[k] = [];
    this.size(3601); this.raw(); this.hands = null; this.other(); return this;
  }
  size(n) { this.n = n; this.r = new Float32Array(n); this.ri = new Float32Array(n); this.len = this.zAt(n - 1); this.zMax = this.len; }
  raw() { for (let i = 0; i < this.n; i++) { const z = this.zAt(i); this.r[i] = this.base(z); this.ri[i] = this.r[i] > 0 ? this.baseIn(z) : 0; } }
  // the bar before anything was cut: radius outside and of the hole
  base(z) { if (z < this.start - 1e-6) return 0; const R = this.d ? this.d / 2 : MAX; return this.shape && !this.shape.inside ? Math.max(0, Math.min(R, between(this.shape.pts, z) / 2)) : R; }
  baseIn(z) { if (z < this.start - 1e-6) return 0; return this.shape && this.shape.inside ? Math.max(0, Math.min(between(this.shape.pts, z) / 2, this.base(z))) : this.bore / 2; }
  // the cells reach from a to b
  ensure(a, b) {
    const lo = Math.max(0, Math.ceil((this.zMin - a) / DZ)), hi = Math.max(0, Math.ceil((b - this.len) / DZ)); if (!lo && !hi || !Number.isFinite(lo + hi) || lo + hi > 2e5) return;
    const { r, ri, n } = this; this.zMin -= lo * DZ; this.size(n + lo + hi); this.raw(); this.r.set(r, lo); this.ri.set(ri, lo); if (lo && r[0] === 0) this.r.fill(0, 0, lo);
  }
  // Another Ø, start, hole or shape of the bar. What was cut stays cut, the rest follows the bar.
  setBar(o) {
    const to = o.face ?? o.start; if (Number.isFinite(to)) this.ensure(to - 10, to + 60);
    const b0 = this.r.map((_, i) => this.base(this.zAt(i))), h0 = this.ri.map((_, i) => this.baseIn(this.zAt(i))), front = this.faceZ();
    if (o.d !== undefined) { this.d = o.d || 0; this.seen = !!o.seen && this.d > 0; } if (o.face !== undefined) { this.face = o.face; if (o.face !== null) this.start = o.face; } if (o.start !== undefined && this.face === null) this.start = o.start;
    if (o.shape !== undefined) this.shape = o.shape; if (o.bore !== undefined) this.bore = o.bore || 0;
    const back = this.start < front - 1e-6 && (o.start !== undefined || o.face !== undefined && o.face !== null); if (back || this.faced !== null && this.faced <= this.start) this.faced = null;      // the bar begins further out than where it was faced: the operator knows it better
    for (let i = 0; i < this.n; i++) {
      const z = this.zAt(i), b = this.base(z), h = this.baseIn(z), gone = back && z < front - 1e-6 && this.r[i] === 0; if (b <= 0) { this.r[i] = this.ri[i] = 0; continue; }
      if (b0[i] <= 0 || gone || this.r[i] >= b0[i] - EPS) this.r[i] = b; else this.r[i] = Math.min(this.r[i], b);
      this.ri[i] = this.r[i] <= 0 ? 0 : b0[i] <= 0 || gone || this.ri[i] <= h0[i] + EPS ? h : Math.max(this.ri[i], h); if (this.ri[i] >= this.r[i]) this.r[i] = this.ri[i] = 0;
    }
    this.hands = null; this.other(); return this;
  }
  // The bar reaches out to the furthest point that nobody gave a start for (Z 0 at least). A part that was cut never gets metal by itself:
  // its start stays. Returns true when the start moved.
  reachTo(zs) { if (this.face !== null || this.touched) return false; const z = Math.min(0, ...zs); if (z === this.start) return false; this.setBar({ start: z }); return true; }
  // where the metal really begins, or null when nobody knows (the bar was not touched and no start was given)
  metalFront() { return this.face !== null || this.touched || this.faced !== null ? this.faceZ() : null; }
  // a new zero: the same metal, other numbers
  shift(d) { PartModel.moved(this, d); this.len += d; this.zMax += d; this.last = this.hands = null; if (this.run) this.run.last = null; this.other(); return this; }
  // the same for a snapshot (the states that UNDO keeps)
  static moved(s, d) {
    const m = (q, ...ks) => { for (const k of ks) if (Number.isFinite(q[k])) q[k] += d; return q; }; m(s, 'zMin', 'start', 'face', 'faced', 'doneZ'); if (s.shape) s.shape = { ...s.shape, pts: s.shape.pts.map(([z, q]) => [z + d, q]) }; s.exact = s.exact.map((z) => z + d);
    for (const k of LISTS) s[k] = s[k].map((q) => m({ ...q }, 'zStart', 'zEnd', ...(k === 'radialHoles' || k === 'angled' ? ['z'] : []), 'z0', 'z1')); if (s.flats) s.flats = m({ ...s.flats }, 'z0', 'z1'); return s;
  }

  // ---------------------------------------------------------------- reading
  rAt(z) { const i = this.idx(z); return i < 0 ? 0 : this.r[Math.min(i, this.n - 1)]; }
  riAt(z) { const i = this.idx(z); return i < 0 ? 0 : this.ri[Math.min(i, this.n - 1)]; }
  get known() { return this.d > 0; }
  // where the metal begins now: the start of the bar, or where it was faced
  faceZ() { return r3(this.faced ?? this.start); }
  out(i) { const r = this.r[i]; return r >= MAX - 1e-3 && !this.d ? 0 : r3(2 * r); }
  at(z = Infinity) { if (!this.known) return 0; return this.out(Math.max(0, Math.min(this.n - 1, this.idx(Math.min(Math.max(z, this.faceZ() + DZ), this.len))))); }
  // the largest and the smallest Ø outside between two places, 0 = not known. Behind the last cell the bar goes on
  range(a, b) { const i0 = this.idx(Math.max(Math.min(a, b), this.faceZ())), i1 = Math.min(this.n - 1, this.idx(Math.min(Math.max(a, b), this.len))); return [Math.max(0, Math.min(i0, this.n - 1)), i1]; }
  max(a = -Infinity, b = Infinity) { if (!this.known) return 0; const [i0, i1] = this.range(a, b); let m = 0; for (let i = i0; i <= i1; i++) m = Math.max(m, this.r[i]); return r3(2 * m); }
  bored(a = -Infinity, b = Infinity) { const [i0, i1] = this.range(a, b); let m = Infinity; for (let i = i0; i <= i1; i++) if (this.r[i] > 0) m = Math.min(m, this.ri[i]); return Number.isFinite(m) ? r3(2 * m) : 0; }
  wall(z) { return r3(2 * this.riAt(z)); }
  // the part as straight lines, with the places where it was really cut to: [{ z, d }]
  line(which = 'r') {
    if (this.lineAt !== this.applied) { this.lineAt = this.applied; this.lines = {}; } if (this.lines[which]) return this.lines[which];
    const snap = (z) => { let b = null; for (const e of [...this.exact, this.faceZ()]) if (Math.abs(e - z) < 0.06 && (b === null || Math.abs(e - z) < Math.abs(b - z))) b = e; return r3(b ?? Math.round((z - DZ / 2) / DZ) * DZ); };
    return this.lines[which] = this.outline(which, 0.02).map((p, i, A) => { const step = A[i + 1] && Math.abs(A[i + 1].z - p.z) < 1e-6 || A[i - 1] && Math.abs(A[i - 1].z - p.z) < 1e-6; return { z: step || !i ? snap(p.z) : p.z, d: r3(2 * p.r) }; });
  }
  // every shoulder: at z the Ø goes from d0 (at the side of the tailstock) to d1
  steps(which = 'r') { const L = this.line(which), out = []; for (let i = 1; i < L.length; i++) if (Math.abs(L[i].z - L[i - 1].z) < 1e-6 && Math.abs(L[i].d - L[i - 1].d) > 0.1) out.push({ z: L[i].z, d0: L[i - 1].d, d1: L[i].d }); return out; }
  shoulder(from = -Infinity) { return this.known ? this.steps().find((s) => s.z > from && s.d1 > s.d0) || null : null; }
  // grooves: deeper than what is on both sides. d = bottom, wide = the Ø in front of it
  grooves() { const S = this.known ? this.steps() : [], out = []; S.forEach((s, i) => { const e = S[i + 1]; if (e && s.d1 < s.d0 && e.d1 > e.d0 && e.d0 < s.d0 && e.z - s.z < 40) out.push({ z0: s.z, z1: e.z, d: Math.min(s.d1, e.d0), wide: s.d0 }); }); return out; }
  // the first tapered piece (longer than a chamfer), outside or in the hole
  taper(inside = false) { if (!inside && !this.known) return null; const L = this.line(inside ? 'ri' : 'r'); for (let i = 1; i < L.length; i++) { const t = L[i].z - L[i - 1].z > 3 ? taperOf({ z: L[i - 1].z, d: L[i - 1].d }, { z: L[i].z, d: L[i].d }) : null; if (t && t.cone > 2e-3) return this.shape && !!this.shape.inside === inside && this.shape.pts.length === 2 ? { ...t, ...this.shapeTaper(t) } : t; } return null; }
  shapeTaper(t) { const [a, b] = this.shape.pts, q = taperOf({ z: a[0], d: a[1] }, { z: b[0], d: b[1] }); return q && Math.abs(q.cone - t.cone) < 0.02 ? { cone: q.cone, half: q.half, n: q.n, grows: q.grows, d0: r3(between(this.shape.pts, t.z0)), d1: r3(between(this.shape.pts, t.z1)) } : {}; }
  // the threads that are still there
  liveThreads() { return this.threads.filter((t) => { const z = (Math.max(t.zStart < t.zEnd ? t.zStart : t.zEnd, this.faceZ()) + Math.max(t.zStart, t.zEnd)) / 2; return t.inside ? this.riAt(z) * 2 < t.dMajor - 1e-3 : this.rAt(z) * 2 > t.dMinor + 1e-3; }).map((t) => ({ z0: Math.max(this.faceZ(), Math.min(t.zStart, t.zEnd)), z1: Math.max(t.zStart, t.zEnd), d: t.inside || !this.known ? t.dMajor : Math.min(t.dMajor, this.max(Math.max(this.faceZ(), Math.min(t.zStart, t.zEnd)), Math.max(t.zStart, t.zEnd))), root: t.dMinor, pitch: t.pitch, starts: t.starts || 1, inside: !!t.inside, left: !!t.left, depth: 1 })); }
  // For a drawing: R = how thick a bar of unknown Ø is drawn, bore = the hole that a job works in and that nobody has seen yet, len = where the bar ends. One object for the same question: PartView knows a model by its identity and rev
  view({ R = MAX, bore = 0, len = null } = {}) {
    const lim = this.known ? Infinity : R, key = `${lim}|${bore}|${len}`; this.views ||= new Map(); if (this.views.has(key)) return this.views.get(key); if (this.views.size > 24) this.views.clear();
    const part = this, v = Object.create(this, { rAt: { value: (z) => Math.min(part.rAt(z), lim) }, riAt: { value: (z) => part.riAt(z) || (part.rAt(z) > 0 ? bore : 0) }, boreAt: { value: (z) => part.riAt(z) || (part.rAt(z) > 0 ? bore : 0) }, ...(len === null ? {} : { n: { get: () => Math.min(part.n, part.idx(len) + 1) }, len: { value: len } }) }); this.views.set(key, v); return v;
  }

  // ---------------------------------------------------------------- driving and feeding by hand: all that the cutting shape passes over is gone
  setTool(t) {
    const key = JSON.stringify(t || null); if (key === this.toolKey) return; this.toolKey = key; this.tool = t || null; this.hands = null; const S = toolShape(t || { kind: 'turn' }), P = S.insert, a0 = Math.min(...P.map((p) => p[0])), a1 = Math.max(...P.map((p) => p[0])); this.inside = !!S.inside; this.a0 = Math.ceil(a0 / DZ - 1e-6); this.edge = [];
    if (S.turned) { this.edge = null; return; }
    for (let i = this.a0; i <= Math.floor(a1 / DZ + 1e-6); i++) { let best = Infinity; const a = i * DZ; for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length], lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]); if (a < lo - 1e-9 || a > hi + 1e-9) continue; const c = hi - lo < 1e-9 ? [p[1], q[1]] : [p[1] + (q[1] - p[1]) * (a - p[0]) / (q[0] - p[0])]; for (const v of c) best = Math.min(best, this.inside ? -v : v); } this.edge.push(best); }
  }
  at2(z, r) {
    let ch = false; const i0 = this.idx(z);
    for (let k = 0; k < this.edge.length; k++) {
      const i = i0 - this.a0 - k, c = this.edge[k]; if (i < 0 || i >= this.n || this.r[i] <= 0 || c === Infinity) continue;
      if (this.inside) { const w = r - Math.max(0, c); if (w > this.ri[i] + EPS && this.ri[i] > 0) { this.ri[i] = Math.min(w, this.r[i]); ch = true; } } else { const q = Math.max(0, r + Math.max(0, c)); if (this.r[i] > q + EPS) { this.r[i] = q <= this.ri[i] ? 0 : q; ch = true; } }
    }
    return ch;
  }
  // x, shown = what the readouts say (Z of a blade is its chuck-side edge). A jump is not a motion
  hand(x, shown) {
    const z = originZ(this.tool, shown), r = Math.abs(x), p = this.hands; this.hands = { r, z }; if (!p || !this.edge || Math.abs(z - p.z) > JUMP || Math.abs(r - p.r) > JUMP || (z === p.z && r === p.r)) return;
    this.ensure(z - 20, z + 20); const n = Math.max(1, Math.ceil(Math.max(Math.abs(z - p.z), Math.abs(r - p.r)) / DZ)); let ch = false; for (let i = 1; i <= n; i++) ch = this.at2(p.z + (z - p.z) * i / n, p.r + (r - p.r) * i / n) || ch;
    if (ch) { this.applied++; this.touched = true; if (!this.inside && r < 0.05) this.front(z); }
  }
  // the end of the bar is gone up to z
  front(z) { const i = this.idx(z) - 1; if (i >= 0 && i < this.n && this.r[i] <= 0 && z > this.faceZ() + 1e-6) this.faced = z; }

  // ---------------------------------------------------------------- the pass cycles
  // g = geometry() of scene.js. What a job says about a bar that nobody measured becomes known when it cuts.
  begin(g) {
    this.ensure(g.z0 - 10, g.z1 + 20); if (!this.d && g.out) this.setBar({ d: 2 * Math.max(g.xs, g.xe), seen: true }); if (this.face === null && g.face < this.start - 1e-6 && !this.touched) this.setBar({ start: g.face });
    if (!g.out && !this.wall(Math.max(Math.min(g.zs, g.ze), this.faceZ()) + 0.1)) this.setBar({ bore: 2 * Math.min(g.xs, g.xe) }); this.run = { ...g, depth: 0, last: null, rec: null }; this.touched = true; for (const z of [g.zs, g.ze]) if (Number.isFinite(z) && !this.exact.includes(z)) this.exact.push(z); this.exact = this.exact.slice(-24); this.applied++;
  }
  cutAt(z, r) {
    const g = this.run, m = g.mode, i = this.idx(z); let ch = false;
    if (m === MODE.THREAD) { if (z >= this.faceZ() && Math.abs(g.xs - g.xe) > 0) { const d = Math.max(0, Math.min(1, (g.xs - r) / (g.xs - g.xe))); if (d > g.depth + 1e-3) { this.deeper(d); ch = true; } } return ch; }
    const rng = m === MODE.FACE ? [0, i - 1] : m === MODE.CUT ? (g.left ? [this.idx(z - g.w) + 1, i] : [i, this.idx(z + g.w) - 1]) : [i, i];
    for (let q = Math.max(0, rng[0]); q <= Math.min(rng[1], this.n - 1); q++) { if (this.r[q] <= 0) continue; if (g.out) { if (this.r[q] > r + EPS) { this.r[q] = r <= this.ri[q] ? 0 : r; ch = true; } } else if (this.ri[q] < r - EPS) { this.ri[q] = r; if (r >= this.r[q]) this.r[q] = this.ri[q] = 0; ch = true; } }
    if (ch && g.out && r < 0.05) { if (m === MODE.FACE) this.front(z); }
    return ch;
  }
  deeper(d) {
    const g = this.run, big = 2 * Math.max(g.xs, g.xe), small = 2 * Math.min(g.xs, g.xe); g.depth = Math.max(g.depth, d); if (!g.rec) { const same = (t) => !!t.inside === !g.out && Math.abs(t.zStart - g.zs) < 0.02 && Math.abs(t.zEnd - g.ze) < 0.02; this.threads = this.threads.filter((t) => !same(t)); this.threads.push(g.rec = { zStart: g.zs, zEnd: g.ze, pitch: g.pitch, starts: g.starts || 1, left: !!g.hand, inside: !g.out }); }
    if (g.out) Object.assign(g.rec, { dMajor: big, dMinor: big - g.depth * (big - small) }); else Object.assign(g.rec, { dMajor: small + g.depth * (big - small), dMinor: small });
  }
  // passes that nobody saw (the app was opened in the middle of a cycle, a status was missed): left(i) = what is left of the depth after pass i
  missed(upTo, left) {
    const g = this.run; if (!g || upTo <= 0) return; const k = g.taper, L = left(upTo); if (g.mode === MODE.THREAD) { this.deeper(1 - L); this.applied++; return; }
    if (g.mode === MODE.FACE) this.cutAt(g.zs + (g.ze - g.zs) * (1 - L), g.xe); else if (g.mode === MODE.CUT) this.cutAt(g.zs, g.xs + (g.xe - g.xs) * (1 - L));
    else { const r0 = g.xe + (g.xs - g.xe) * L; for (let i = Math.max(0, this.idx(Math.max(g.zs, this.start))); i <= Math.min(this.n - 1, this.idx(g.ze)); i++) { const z = this.zAt(i), r = r0 + (k ? k * (z - g.zs) : 0); if (!k || (g.out ? r < g.xs : r > g.xs)) this.cutAt(z, r); } }
    g.last = null; this.applied++;
  }
  follow(st) {
    const g = this.run; if (!g) return; const x = Math.abs(st.x.pos), z = st.z.pos, p = g.last; g.last = { x, z }; if (!p) return;
    const n = Math.max(1, Math.ceil(Math.abs(z - p.z) / DZ), g.mode === MODE.FACE ? Math.ceil(Math.abs(x - p.x) / 0.2) : 1); let ch = false; for (let i = 1; i <= n; i++) ch = this.cutAt(p.z + (z - p.z) * i / n, p.x + (x - p.x) * i / n) || ch; if (ch) this.applied++;
  }
  end() { if (this.run) { this.run = null; this.other(); } }
  // The operator measured the cylinder at z (inside: the hole there): this Ø is right, the drawn one follows it. More than 2 mm off is another place or
  // another bar, shorter than 1 mm is an edge: then nothing happens. true = something changed
  measured(z, d, inside = false) {
    if (!inside && !this.known) return false; const i = Math.min(this.n - 1, this.idx(Math.max(z, this.faceZ() + DZ))), A = inside ? this.ri : this.r, r = A[i]; if (i < 0 || this.r[i] <= 0 || !(r > 0) || Math.abs(2 * r - d) < 1e-3 || Math.abs(2 * r - d) > 2.001) return false;
    if (!this.shape && (inside ? r <= this.bore / 2 + EPS : r >= this.d / 2 - EPS)) { this.setBar(inside ? { bore: d } : { d, seen: this.seen }); return true; }
    let a = i, b = i; while (a > 0 && Math.abs(A[a - 1] - r) < 0.003) a--; while (b < this.n - 1 && Math.abs(A[b + 1] - r) < 0.003) b++; if ((b - a) * DZ < 1) return false; for (let q = a; q <= b; q++) A[q] = d / 2; this.other(); return true;
  }
  // The readout said d at the tool and it is really v: the metal at the tool, or what was cut at this readout when the tool stands in front of the part
  corrected(z, d, v, inside = false) {
    if (z >= this.faceZ()) return Math.abs((inside ? this.wall(z) : this.at(z)) - d) < 2 && this.measured(z, v, inside); const L = this.line(inside ? 'ri' : 'r'); for (let i = 1; i < L.length; i++) if (L[i].z - L[i - 1].z > 1 && Math.abs(L[i].d - d) < 0.02 && Math.abs(L[i - 1].d - d) < 0.02) return this.measured((L[i].z + L[i - 1].z) / 2, v, inside); return false;
  }
  // a thread from the tailstock, z = how far it is cut now, drill = the hole it needs (a die: the bar Ø)
  tapped({ kind, d, p, left, z, drill }) {
    const f = this.faceZ(), ins = kind === 'tap'; if (!(z > 0)) return; this.ensure(f - 10, f + z + 20); if (!ins && !this.known) this.setBar({ d: drill, seen: true }); this.touched = true;
    const t = this.threads.find((q) => q.tail === kind && q.d === d && Math.abs(q.zStart - f) < 0.02); if (t && t.zEnd >= f + z - 0.05) return; if (ins) this.boreCells(f, f + z + 3 * p, drill / 2); else this.cutCells(f, f + z, drill / 2);
    if (t) t.zEnd = f + z; else this.threads.push({ zStart: f, zEnd: f + z, dMajor: d, dMinor: ins ? drill : d - 1.2269 * p, pitch: p, starts: 1, inside: ins, left: !!left, tail: kind, d }); this.applied++;
  }

  // ---------------------------------------------------------------- a program (stock.js Player cuts in it with apply())
  program(rd) {
    const f = -(rd.bar.face || 0), own = this.face === null && !this.touched, m = this.touched ? null : rd.fresh(); if (!this.d) this.setBar({ d: rd.bar.d, seen: true, ...(own ? { start: f } : {}) }); this.ensure(Math.min(f, this.start) - 10, rd.bar.len + 10);
    if (m) for (let i = 0; i < this.n; i++) { const z = this.zAt(i); if (this.r[i] <= 0 || z < m.zMin || z > m.len) continue; const h = m.riAt(z); this.r[i] = Math.min(this.r[i], m.rAt(z)); if (this.r[i] <= 0) this.ri[i] = 0; else if (h > this.ri[i]) this.ri[i] = h; }      // its hole, and what was done before when only a part of it runs again
    else if (rd.bar.bore && !this.bored()) this.setBar({ bore: rd.bar.bore }); this.touched = true; this.applied++; this.ready(rd);
  }
  ready(rd) { this.last = { k: 'G0', d: rd.bar.d + 10, z: -(rd.bar.face || 0) - 5 }; return this; }
  apply(m) { const p = this.last; super.apply(m); if (p && m.k === 'G1' && m.tk === 'turn' && m.d < 0.1 && p.d > m.d && Math.abs(p.z - m.z) < 1e-6) this.front(m.z); const T = this.threads, n = T.length - 1; if (n > 0 && m.k === 'G33' && T.slice(0, n).some((t) => Math.abs(t.zStart - T[n].zStart) < 0.02 && Math.abs(t.zEnd - T[n].zEnd) < 0.02 && !!t.inside === !!T[n].inside)) T.splice(T.findIndex((t) => Math.abs(t.zStart - T[n].zStart) < 0.02 && Math.abs(t.zEnd - T[n].zEnd) < 0.02), 1); }

  // ---------------------------------------------------------------- keeping it
  snap() { const s = { r: this.r.slice(), ri: this.ri.slice(), n: this.n }; for (const k of PLAIN) s[k] = this[k]; for (const k of LISTS) s[k] = this[k].map((q) => ({ ...q })); return s; }
  restore(s) { this.size(s.n); this.r.set(s.r); this.ri.set(s.ri); for (const k of PLAIN) this[k] = s[k]; for (const k of LISTS) this[k] = s[k].map((q) => ({ ...q })); this.len = this.zMax = this.zAt(this.n - 1); this.last = this.hands = this.run = null; this.other(); return this; }
  // as text for the storage of the browser: equal cells as [how many, r]
  pack() { const s = this.snap(), rle = (a) => { const o = []; for (let i = 0; i < a.length;) { let k = i + 1; while (k < a.length && a[k] === a[i]) k++; o.push(k - i, Math.round(a[i] * 1e4) / 1e4); i = k; } return o; }; return JSON.stringify({ ...s, v: 1, r: rle(s.r), ri: rle(s.ri) }); }
  unpack(text) { try { const s = JSON.parse(text); if (!s || s.v !== 1) return false; const un = (o) => { const a = new Float32Array(s.n); let i = 0; for (let k = 0; k < o.length; k += 2) { a.fill(o[k + 1], i, i + o[k]); i += o[k]; } return a; }; this.restore({ ...s, r: un(s.r), ri: un(s.ri) }); return true; } catch { return false; } }
}
