// From the ELS status to the picture: bar, what will be cut, passes, sizes with their names, and the material that is still there.
import { stairPasses } from '../../threads.js';
import { originZ } from '../../tooldraw.js';
import { MODE, passMode, stopOf, roles, names, farName, jobStep, dia, num, outside, depthOf, leftAfter, finishOf, taperInfo } from './model.js';

const DZ = 0.1;
// what is known about the bar: z0 = where it starts, given = typed or taken by HERE (otherwise a guess), at(z) = its Ø at z (0 = not known)
export const NOBAR = { z0: 0, given: false, d: 0, at: () => 0 };
// What a cycle has cut so far, from the positions of the tool. Same reading interface as StockModel (rAt, boreAt, rev).
export class CycleStock {
  constructor(st, g) {
    this.g = g; this.zMin = Math.min(-2, g.z0 - 1); this.len = Math.max(30, g.z1 + 60); this.n = Math.ceil((this.len - this.zMin) / DZ) + 1; this.rev = 1; this.last = null; this.depth = 0;
    this.r = new Float32Array(this.n); this.b = new Float32Array(this.n); for (let i = 0; i < this.n; i++) { const z = this.zAt(i); this.r[i] = z >= g.face - 1e-6 ? g.R : 0; this.b[i] = z >= g.face - 1e-6 ? g.bore : 0; }
  }
  zAt(i) { return this.zMin + i * DZ; }
  idx(z) { return Math.max(0, Math.min(this.n - 1, Math.round((z - this.zMin) / DZ))); }
  rAt(z) { return z < this.zMin ? 0 : this.r[this.idx(z)]; }
  boreAt(z) { return z < this.zMin ? 0 : this.b[this.idx(z)]; }
  cut(z, r) {
    const g = this.g, m = g.mode, i = this.idx(z); let ch = false;
    if (m === MODE.THREAD) { if (z >= g.face && Math.abs(g.xs - g.xe) > 0) { const d = Math.max(0, Math.min(1, (g.xs - r) / (g.xs - g.xe))); if (d > this.depth + 1e-3) { this.depth = d; ch = true; } } return ch; }
    const rng = m === MODE.FACE ? [0, i] : m === MODE.CUT ? (g.left ? [this.idx(z - g.w), i] : [i, this.idx(z + g.w)]) : [i, i];
    for (let q = rng[0]; q <= rng[1]; q++) { if (this.r[q] <= 0) continue; if (g.out) { if (this.r[q] > r + 1e-4) { this.r[q] = r; ch = true; } } else if (this.b[q] < r - 1e-4 && r < this.r[q]) { this.b[q] = r; ch = true; } }
    return ch;
  }
  // passes that are already done (the app was opened in the middle of a cycle, or a pass was missed)
  passes(st, upTo) { const g = this.g, D = Math.abs(g.D); if (upTo <= 0) return; if (g.mode === MODE.THREAD) { this.depth = 1 - leftAfter(st, upTo, D); this.rev++; return; }
    if (g.mode === MODE.FACE) { const z = g.zs + (g.ze - g.zs) * (1 - leftAfter(st, upTo, D)); this.cut(z, g.xe); }
    else if (g.mode === MODE.CUT) this.cut(g.zs, g.xs + (g.xe - g.xs) * (1 - leftAfter(st, upTo, D)));
    else { const r0 = g.xe + (g.xs - g.xe) * leftAfter(st, upTo, D), k = g.taper; for (let z = Math.max(g.zs, g.face); z <= g.ze + 1e-6; z += DZ) { const r = r0 + (k ? k * (z - g.zs) : 0); if (g.out ? r < g.xs : r > g.xs) this.cut(z, r); } }
    this.last = null; this.rev++;
  }
  follow(st) {
    const x = Math.abs(st.x.pos), z = st.z.pos, p = this.last; this.last = { x, z }; if (!p) return;
    const n = Math.max(1, Math.ceil(Math.abs(z - p.z) / DZ), this.g.mode === MODE.FACE ? Math.ceil(Math.abs(x - p.x) / 0.2) : 1); let ch = false;
    for (let i = 1; i <= n; i++) ch = this.cut(p.z + (z - p.z) * i / n, p.x + (x - p.x) * i / n) || ch;
    if (ch) this.rev++;
  }
}

// geometry of the present cycle, null when it is not complete
export function geometry(st, tool, B = NOBAR) {
  const r = roles(st), v = r.map((k) => stopOf(st, k)), m = st.mode, out = outside(st); if (v[2] === null || v[3] === null || (m !== MODE.CUT && (v[0] === null || v[1] === null))) return null;
  const xs = Math.abs(v[2]), xe = Math.abs(v[3]), zs = m === MODE.CUT ? st.z.pos : v[0], ze = m === MODE.CUT ? st.z.pos : v[1], ti = m === MODE.TAPER ? taperInfo(st) : null;
  const wall = Math.max(xe * 1.35, xe + 6), big = out ? Math.max(xs, xe, B.at(Math.max(zs, ze)) / 2) : wall, face = m === MODE.FACE ? (B.given ? B.z0 : Math.min(B.z0, zs)) : B.z0;
  return { mode: m, out, xs, xe, zs, ze, D: depthOf(st) || 0, w: st.cutoff ? st.blade || 2 : tool && tool.width ? Number(tool.width) : 2, left: !st.cutoff || st.edge !== 'tail', R: m === MODE.THREAD && !out ? Math.max(xs, xe) * 1.35 + 3 : big, bore: out ? 0 : m === MODE.THREAD ? Math.min(xs, xe) : xs,
    face, z0: Math.min(face, zs, ze), z1: Math.max(zs, ze) + (m === MODE.CUT ? 3 : 0), taper: ti && ti.len ? (ti.d / 2 - xe) / ti.len : 0 };
}
export const geometryKey = (st, B = NOBAR) => JSON.stringify([st.mode, outside(st), ...['zr', 'zl', 'xo', 'xi'].map((k) => stopOf(st, k)), st.cone, st.thick, B.z0, B.given, B.at(1e6), B.at(0)]);

// limits of the machine (status field lim); the jaws are drawn just behind the chuck limit
export const limitsOf = (st) => { const L = st.lim; if (!L || L.chuck == null && L.tail == null && L.xout == null) return null; return { chuck: L.chuck ?? null, tail: L.tail ?? null, xout: L.xout ?? null, ok: L.ok !== false }; };
export const chuckOf = (st) => (st.lim && Number.isFinite(st.lim.chuck) && st.lim.chuck > 1 ? { jawZ: st.lim.chuck + 1 } : {});

const keep = {};                                              // the far end of the picture does not follow the tool step by step
function roomFor(st, zs, ze, R, f0 = 0) {
  const z = st.z.pos, key = `${st.mode}${outside(st)}`; let far = keep[key] || 0; const want = Math.max(ze ?? 0, Math.min(z, 400)) + Math.max(5, 0.14 * Math.abs((ze ?? z) - (zs ?? 0)));
  if (ze === null) { if (want > far || far > want * 2.5 + 30) far = Math.ceil((want + 4) / 10) * 10 + 5; } else far = ze + Math.max(4, 0.16 * (ze - Math.min(0, zs ?? 0)), R * 0.25);
  keep[key] = far; return { z0: Math.min(-2, zs ?? 0, f0 - 2), z1: Math.max(far, 12) };
}

export function cycleScene(st, { tool, tail, stock, typed = '', only = null, bar: B = NOBAR }) {
  const m = st.mode, out = outside(st), r = roles(st), v = r.map((k) => stopOf(st, k)), nm = names(st), step = jobStep(st), xt = Math.abs(st.x.pos), zt = st.z.pos, on = !!st.on, lock = on || !!only;
  const ask = (i) => step && (step.role === i || (step.k === 'start' && v[i] === null && (i === 0 || i === 2))), xs = v[2] === null ? null : Math.abs(v[2]), xe = v[3] === null ? null : Math.abs(v[3]);
  const s = { noTool: false, bar: null, model: null, final: null, finalIn: null, threads: null, path: null, pass: null, upto: null, finish: 0, guide: null, marks: null, lens: null, title: '', time: '', view: 'side', section: !out, points: null, chuck: chuckOf(st), limits: limitsOf(st), rays: null, tint: null, dims: [] };
  const bw = m === MODE.CUT ? g_w(toolFor(st, tool)) : 0, g = geometry(st, toolFor(st, tool), B), liveR = Math.min(xt, 125), big = Math.max(xs ?? 0, xe ?? 0, xs === null || xe === null ? liveR : 0) || 12;
  const ti = m === MODE.TAPER ? taperInfo(st) : null, tiR = ti && ti.d ? ti.d / 2 : 0;
  let R = out ? (xs === null ? Math.max(xe ?? 0, liveR, tiR) : Math.max(xs, xe ?? 0)) || Math.max(5, Math.ceil(liveR)) : Math.max(big * 1.35, big + 6), bore = out ? 0 : xs ?? Math.max(1, liveR);
  if (out) R = Math.max(R, B.at(Math.max(v[0] ?? zt, v[1] ?? zt)) / 2);                   // a bar that is known to be thicker
  if (g) { R = g.R; bore = g.bore; }
  const f0 = m === MODE.FACE ? (B.given ? B.z0 : Math.min(B.z0, v[0] ?? (ask(0) ? zt : B.z0))) : B.z0, room = roomFor(st, v[0], m === MODE.CUT ? Math.max(zt, f0) + 4 : v[1], R, f0);
  if (m === MODE.FACE) { room.z1 = Math.max(room.z0 + 8, (v[1] ?? 0) + Math.max(8, R * 1.1)); }
  s.bar = { d: 2 * R, bore: 2 * bore, z0: f0 }; s.room = { ...room, r: R };
  if (g && stock) s.model = stock;
  // finished shape
  if (g) {
    if (m === MODE.TURN || (m === MODE.TAPER && out)) s.final = m === MODE.TAPER ? [{ z: Math.max(f0, zs(g)), r: rTaper(g, Math.max(f0, g.zs)) }, { z: ti.z, r: ti.d / 2 }] : g.out ? [{ z: Math.max(f0, g.zs), r: g.xe }, { z: g.ze, r: g.xe }] : null;
    if (m === MODE.TURN && !out) s.finalIn = [{ z: Math.max(f0, g.zs), r: g.xe }, { z: g.ze, r: g.xe }];
    if (m === MODE.TAPER && !out) s.finalIn = [{ z: Math.max(f0, g.zs), r: rTaper(g, Math.max(f0, g.zs)) }, { z: ti.z, r: ti.d / 2 }];
    if (m === MODE.TAPER && s.final && g.zs > f0) s.final.unshift({ z: f0, r: g.xs }, { z: g.zs, r: g.xs });
    if (m === MODE.TURN && s.final && g.zs > f0) s.final.unshift({ z: f0, r: g.xs }, { z: g.zs, r: g.xs });
    if (m === MODE.FACE) s.final = g.xe > 0.01 ? [{ z: Math.min(g.zs, g.ze), r: g.xe }, { z: Math.max(g.zs, g.ze), r: g.xe }, { z: Math.max(g.zs, g.ze) + 1e-3, r: g.R }] : [{ z: Math.max(g.zs, g.ze), r: 0 }, { z: Math.max(g.zs, g.ze) + 1e-3, r: g.R }];
    if (m === MODE.CUT) { const a = Math.max(f0, zt - g.w); s.final = zt <= f0 ? null : [{ z: f0, r: g.xs }, { z: a, r: g.xs }, { z: a, r: g.xe }, { z: zt, r: g.xe }, { z: zt, r: g.xs }, { z: zt + 1, r: g.xs }]; }
    if (m === MODE.THREAD) { const depth = stock && (on || st.done) ? stock.depth : 1; s.threads = [{ z0: Math.max(f0, Math.min(g.zs, g.ze)), z1: Math.max(g.zs, g.ze), d: 2 * Math.max(g.xs, g.xe), root: 2 * Math.min(g.xs, g.xe), pitch: Math.abs(st.pitch), starts: st.starts || 1, inside: !out, left: st.pitch < 0, depth: out ? depth : 1 }]; }
    if (m === MODE.THREAD && out && R > Math.max(g.xs, g.xe) + 0.025) s.final = [{ z: f0, r: Math.max(g.xs, g.xe) }, { z: Math.max(g.zs, g.ze), r: Math.max(g.xs, g.xe) }];      // a thicker bar: this much must be turned off first
    s.finish = finishOf(st, g.D);
    if (st.done) { s.final = s.finalIn = null; }
    if (!st.done) s.path = paths(st, g, on);
    if (on) s.pass = Math.max(1, st.op || 1);
    if (!on && s.path) s.pass = null;
    if ((m === MODE.TURN || m === MODE.TAPER) && g.D < 6) s.lens = { z: m === MODE.TAPER && ti ? ti.z : g.ze, r: g.xs, mm: Math.max(0.01, g.D), px: 62 };
    if (m === MODE.THREAD && Math.abs(st.pitch) < 2) s.lens = { z: g.ze - 1.5 * Math.abs(st.pitch), r: 0.5 * (g.xs + g.xe), mm: Math.abs(g.D), px: 40 };
  }
  // sizes with their names, on the drawing
  const set = (i, x) => ({ id: r[i], label: nm[i], value: v[i] === null ? null : i < 2 ? num(v[i]) : num(dia(v[i])), state: lock ? 'read' : v[i] === null ? 'empty' : 'set', ...x }), D = s.dims;
  const asked = (d, i) => { if (!lock && ask(i) && !only) { Object.assign(d, typed && step.k !== 'start' ? { value: typed, state: 'ask', live: false } : { value: i < 2 ? num(zt) : num(dia(st.x.pos)), state: 'ask', live: true }); d.label = `${nm[i]}?`; if (i < 2) d.z = zt; else { d.r = xt; if (step.k === 'start') d.z = Math.max(f0, zt) + 2; } } return d; };
  const zEnd = v[1] ?? room.z1 * 0.8, zSt = v[0] ?? f0, mid = Math.max(f0, (Math.max(f0, zSt) + zEnd) / 2), un = Math.max(f0 + 0.5, (zEnd + room.z1) / 2);
  if (m === MODE.CUT) {
    const zz = Math.max(f0, zt); D.push(asked(set(2, { type: 'dia', z: zz + (room.z1 - zz) * 0.55, r: xs ?? xt }), 2), asked(set(3, { type: 'dia', z: Math.max(f0 + 0.1, zz - bw / 2), r: xe ?? R * 0.6 }), 3));
    D.push({ id: 'zpos', type: 'z', z: zt, label: 'Z = the chuck-side edge', value: num(zt), state: 'read', live: true });
  } else if (m === MODE.FACE) {
    D.push(asked(set(2, { type: 'dia', z: Math.max(f0 + 0.1, (v[1] ?? 0) + (room.z1 - (v[1] ?? 0)) * 0.5), r: xs ?? xt }), 2), asked(set(3, { type: 'dia', z: Math.max(f0 + 0.1, (zSt + (v[1] ?? 0)) / 2), r: xe ?? 0 }), 3), asked(set(1, { type: 'z', z: v[1] ?? 0 }), 1), asked(set(0, { type: 'z', z: v[0] ?? -1 }), 0));
  } else if (m === MODE.THREAD) {
    const big2 = out ? 2 : 3, small = out ? 3 : 2, lh = st.pitch < 0, ends = [lh ? v[1] ?? f0 : v[0] ?? f0, lh ? v[0] ?? room.z1 * 0.8 : v[1] ?? room.z1 * 0.8], lo = Math.max(f0, Math.min(...ends)), hi = Math.max(lo, ...ends);    // left hand: start Z is the larger one, at the chuck side
    D.push(set(big2, { type: 'dia', z: lo + (hi - lo) * 0.72, r: big2 === 2 ? xs ?? R : xe ?? R }), set(small, { type: 'dia', z: lo + (hi - lo) * 0.28, r: small === 3 ? xe ?? R * 0.8 : xs ?? R * 0.8 }));
    const far = (o) => Math.max(room.z1 * 0.8, (o ?? -4) + 3);    // the empty end lies further to the chuck than the other one
    const near = (o) => Math.min(-4, (o ?? Infinity) - 3);
    D.push(asked(set(1, { type: 'z', z: v[1] ?? (lh ? near(v[0]) : far(v[0])) }), 1), asked(set(0, { type: 'z', z: v[0] ?? (lh ? far(v[1]) : near(v[1])) }), 0));
  } else {
    D.push(asked(set(2, { type: 'dia', z: un, r: xs ?? xt }), 2));
    if (m === MODE.TAPER) {
      D.push(asked(set(3, { type: 'dia', z: Math.max(f0 + 0.5, zSt), r: xe ?? R * 0.6 }), 3));
      const a = step && step.k === 'thick', val = ti.d; D.push({ id: 'thick', type: 'dia', label: farName(st) + (a ? '?' : ''), z: v[1] === null ? mid : Math.min(ti.z ?? zEnd, zEnd), r: val ? val / 2 : R * 0.85, value: a && typed ? typed : val === undefined ? null : num(val), state: lock ? 'read' : a ? 'ask' : val === undefined ? 'empty' : 'set' });
    } else D.push(asked(set(3, { type: 'dia', z: mid, r: xe ?? R * (out ? 0.75 : 0.7) }), 3));
    D.push(asked(set(1, { type: 'z', z: zEnd }), 1), asked(set(0, { type: 'z', z: v[0] ?? f0 }), 0));
  }
  if (st.guide) s.guide = st.guide.axis === 'x' ? { x: st.guide.target } : { z: st.guide.target };
  s.tool = { x: st.x.pos, z: originZ(toolFor(st, tool), zt), at: zt, shape: toolFor(st, tool) };      // Z of a blade is its chuck-side edge
  s.tailstock = tail && tail.kind !== 'empty' ? { ...tail, z: /centre$/.test(tail.kind) ? 0 : -400 } : null;
  return s;
}
const g_w = (t) => (t && t.width ? Number(t.width) : 2), zs = (g) => g.zs, rTaper = (g, z) => g.xe + g.taper * (z - g.zs);

// the passes as lines; the way of the current one back in the rapid colour
function paths(st, g, on) {
  const P = [], n = Math.max(1, st.passes), D = Math.abs(g.D), sg = g.out ? 1 : -1, back = 0.5; if (n > 40) return null;
  if (g.taper && st.rough === 'steps') return stairs(st, g, n, D);
  for (let i = 1; i <= n; i++) {
    const L = leftAfter(st, i, D), x = g.xe + (g.xs - g.xe) * L, cur = on ? i === Math.max(1, st.op) : i === 1;
    if (g.mode === MODE.FACE) { const z = g.ze + (g.zs - g.ze) * L; P.push({ x0: g.xs, z0: z, x1: g.xe, z1: z, kind: 'cut', pass: i }); if (cur) P.push({ x0: g.xe, z0: z - back, x1: g.xs, z1: z - back, kind: 'rapid', pass: i }); } else if (g.mode === MODE.CUT) { if (i === 1) P.push({ x0: g.xs + 1, z0: st.z.pos - g.w / 2, x1: g.xe, z1: st.z.pos - g.w / 2, kind: 'cut', pass: i }); } else if (g.taper) {
      const dir = Math.sign(g.taper), full = Math.abs(g.taper) * (g.ze - g.zs), room = Math.abs(g.xs - x), part = room < full - 1e-9; const z1 = part ? g.zs + room / Math.abs(g.taper) : g.ze, x1 = part ? g.xs : x + dir * full; if (z1 - g.zs > 0.01) P.push({ x0: x, z0: g.zs, x1, z1, kind: 'cut', pass: i });
    } else { P.push({ x0: x, z0: g.zs, x1: x, z1: g.ze, kind: g.mode === MODE.THREAD ? 'thread' : 'cut', pass: i }); if (cur && on) P.push({ x0: x + sg * back, z0: g.ze, x1: x + sg * back, z1: g.zs, kind: 'rapid', pass: i }); }
  }
  if (g.mode === MODE.THREAD) P.length = 0;                    // the thread itself is the picture
  if (st.setup && !on) { const xt = Math.abs(st.x.pos), zt = st.z.pos, xo = g.out ? Math.max(xt, g.xs) : Math.min(xt, g.xs), zs0 = g.mode === MODE.CUT ? zt : g.zs; P.push({ x0: xt, z0: zt, x1: xo, z1: zt, kind: 'rapid', pass: 0 }, { x0: xo, z0: zt, x1: xo, z1: zs0, kind: 'rapid', pass: 0 }, { x0: xo, z0: zs0, x1: g.xs, z1: zs0, kind: 'rapid', pass: 0 }); }
  return P;
}

// A taper out of a full bar: straight cuts, each one ends where the taper that the next passes leave begins, then along the taper.
export function stairs(st, g, n, D) {
  const P = [], k = Math.abs(g.taper) || 1e-9, sg = g.out ? 1 : -1, ns = stairPasses(n, D, st.finish || 0), at = (i) => g.xe + (g.xs - g.xe) * leftAfter(st, i, D), end = (x, from) => Math.min(g.ze, g.zs + Math.abs(x - from) / k);
  for (let i = 1; i <= ns; i++) { const x = at(i), z1 = end(x, at(ns + 1)); if (z1 - g.zs > 0.02) P.push({ x0: x, z0: g.zs, x1: x, z1, kind: 'cut', pass: i }); }
  for (let i = ns + 1; i <= n; i++) { const x = at(i), z1 = end(g.xs, x); P.push({ x0: x, z0: g.zs, x1: x + sg * k * (z1 - g.zs), z1, kind: 'cut', pass: i }); }
  return P;
}

// the tool that is drawn: the chosen one if it can do this job, otherwise the usual one for it
const USUAL = { turn: { kind: 'turn', insert: 'CCMT', noseR: 0.4 }, bore: { kind: 'bore', dia: 10, insert: 'CCMT' }, thread: { kind: 'thread' }, threadIn: { kind: 'thread', inside: true, dia: 10 }, groove: { kind: 'groove', width: 2, reach: 16 } };
export function fits(st, tool) {
  if (!tool) return false; const m = st.mode, k = tool.kind === 'part' ? 'groove' : tool.kind;
  if (m === MODE.THREAD) return k === 'thread' && !!tool.inside === !outside(st); if (m === MODE.CUT) return k === 'groove'; if (!passMode(m) || m === MODE.PROGRAM) return true;
  return outside(st) ? ['turn', 'face', 'chamfer'].includes(k) : k === 'bore';
}
export function toolFor(st, tool) {
  if (fits(st, tool)) return tool; const o = outside(st); return st.mode === MODE.THREAD ? (o ? USUAL.thread : USUAL.threadIn) : st.mode === MODE.CUT ? USUAL.groove : o ? USUAL.turn : USUAL.bore;
}

// a bar and nothing else known about it: feeding and driving by hand
export function plainScene(st, { tool, tail, marks = null, target = null, bar = 0, limits = false, lock = false, face = 0 }) {
  const xt = Math.abs(st.x.pos), zt = st.z.pos, R = Math.max(5, bar / 2, ...(marks || []).map((m) => m.r || 0), bar ? 0 : Math.min(100, Math.ceil(xt / 5) * 5)), zm = Math.max(0, ...(marks || []).map((m) => m.z || 0), target && target.z ? target.z : 0);
  const room = roomFor({ ...st, mode: 99, aux: true }, 0, null, R, face); room.z1 = Math.max(room.z1, zm + 8); room.z0 = Math.min(room.z0, ...(marks || []).map((m) => (m.z || 0) - 3), target && target.z !== undefined ? target.z - 3 : 0);
  const s = { noTool: false, bar: { d: 2 * R, z0: face }, model: null, final: null, finalIn: null, threads: null, path: null, pass: null, upto: null, finish: 0, lens: null, section: false, points: null, tint: null, title: '', time: '', view: 'side', rays: null, chuck: chuckOf(st), limits: limitsOf(st), room: { ...room, r: R }, marks, guide: target, dims: [], tool: { x: st.x.pos, z: originZ(tool || USUAL.turn, zt), at: zt, shape: tool || USUAL.turn }, tailstock: tail && tail.kind !== 'empty' ? { ...tail, z: /centre$/.test(tail.kind) ? 0 : -400 } : null };
  if (limits) { const X = st.mode === MODE.XFEED, ks = X ? ['xo', 'xi'] : ['zl', 'zr'], nm = X ? ['start Ø', 'end Ø'] : ['end Z', 'start Z']; ks.forEach((k, i) => { const v = stopOf(st, k); s.dims.push({ id: k, type: X ? 'dia' : 'z', z: X ? room.z1 * (0.6 - 0.35 * i) : v ?? (i ? 0 : room.z1 * 0.8), r: X ? Math.abs(v ?? R * (1 - 0.6 * i)) : undefined, label: nm[i], none: 'no limit', value: v === null ? null : num(X ? dia(v) : v), state: lock ? 'read' : v === null ? 'empty' : 'set' }); }); }
  return s;
}
