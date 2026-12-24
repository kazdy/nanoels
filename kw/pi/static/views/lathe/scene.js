// From the ELS status to the picture: bar, what will be cut, passes, sizes with their names, and the material that is still there.
import { stairPasses } from '../../threads.js';
import { originZ } from '../../tooldraw.js';
import { MODE, passMode, stopOf, roles, names, farName, jobStep, dia, num, outside, depthOf, leftAfter, finishOf, taperInfo } from './model.js';

// what is known about the bar: z0 = where the metal starts, given = typed, taken by HERE or faced (otherwise a guess), at(z) = its Ø at z (0 = not known), part = part-model.js
export const NOBAR = { z0: 0, given: false, d: 0, at: () => 0, part: null };
const has = (B) => !!B.part && (B.part.known || B.part.touched);
// the part as it is now for a drawing: R and bore stand in for what nobody has measured yet
export function onPart(s, part, bore = 0) {
  if (!part || !(part.known || part.touched)) return s; s.model = part.view({ R: Math.max(1, s.bar ? s.bar.d / 2 : 10), bore }); const T = part.liveThreads().filter((t) => !(s.threads || []).some((q) => !!q.inside === t.inside && q.z0 < t.z1 && t.z0 < q.z1)); if (T.length) s.threads = [...(s.threads || []), ...T]; return s;
}

// geometry of the present cycle, null when it is not complete
export function geometry(st, tool, B = NOBAR) {
  const part = B.part && B.part.known ? B.part : null;
  const r = roles(st), v = r.map((k) => stopOf(st, k)), m = st.mode, out = outside(st); if (v[2] === null || v[3] === null || (m !== MODE.CUT && (v[0] === null || v[1] === null))) return null;
  const xs = Math.abs(v[2]), xe = Math.abs(v[3]), zc = st.cutoff && st.len != null ? st.len + (st.edge === 'tail' ? 0 : st.blade || 2) : st.z.pos, zs = m === MODE.CUT ? zc : v[0], ze = m === MODE.CUT ? zc : v[1], ti = m === MODE.TAPER ? taperInfo(st) : null;
  const wall = part ? Math.max(part.max() / 2, xe + 0.5) : Math.max(xe * 1.35, xe + 6), big = out ? Math.max(xs, xe, part ? part.max(-Infinity, Math.max(zs, ze) + 5) / 2 : 0) : wall, face = m === MODE.FACE ? (B.given ? B.z0 : Math.min(B.z0, zs)) : B.z0;
  return { mode: m, out, xs, xe, zs, ze, D: depthOf(st) || 0, w: st.cutoff ? st.blade || 2 : tool && tool.width ? Number(tool.width) : 2, left: !st.cutoff || st.edge !== 'tail', R: m === MODE.THREAD && !out ? (part ? wall : Math.max(xs, xe) * 1.35 + 3) : big, bore: out ? 0 : m === MODE.THREAD ? Math.min(xs, xe) : xs,
    face, z0: Math.min(face, zs, ze), z1: Math.max(zs, ze) + (m === MODE.CUT ? 3 : 0), taper: ti && ti.len ? (ti.d / 2 - xe) / ti.len : 0, pitch: Math.abs(st.pitch), starts: st.starts || 1, hand: st.pitch < 0 };
}
// the job by itself, without the bar: the same key = the same cut
export const jobKey = (st) => JSON.stringify([st.mode, outside(st), !!st.cutoff, st.len ?? null, ...['zr', 'zl', 'xo', 'xi'].map((k) => stopOf(st, k)), st.mode === MODE.TAPER ? [st.cone, st.thick] : st.mode === MODE.THREAD ? [st.pitch, st.starts] : 0]);

// limits of the machine (status field lim); the jaws are drawn just behind the chuck limit
export const limitsOf = (st) => { const L = st.lim; if (!L || L.chuck == null && L.tail == null && L.xout == null) return null; return { chuck: L.chuck ?? null, tail: L.tail ?? null, xout: L.xout ?? null, ok: L.ok !== false }; };
export const chuckOf = (st) => (st.lim && Number.isFinite(st.lim.chuck) && st.lim.chuck > 1 ? { jawZ: st.lim.chuck + 1 } : {});

const keep = {};                                              // the far end of the picture does not follow the tool step by step
function roomFor(st, zs, ze, R, f0 = 0) {
  const z = st.z.pos, key = `${st.mode}${outside(st)}`; let far = keep[key] || 0; const want = Math.max(ze ?? 0, Math.min(z, 400)) + Math.max(5, 0.14 * Math.abs((ze ?? z) - (zs ?? 0)));
  if (ze === null) { if (want > far || far > want * 2.5 + 30) far = Math.ceil((want + 4) / 10) * 10 + 5; } else far = ze + Math.max(4, 0.16 * (ze - Math.min(0, zs ?? 0)), R * 0.25);
  keep[key] = far; return { z0: Math.min(-2, zs ?? 0, f0 - 2), z1: Math.max(far, 12) };
}

export function cycleScene(st, { tool, tail, typed = '', only = null, bar: B = NOBAR, from = null }) {
  const m = st.mode, out = outside(st), r = roles(st), v = r.map((k) => stopOf(st, k)), nm = names(st), step = jobStep(st), xt = Math.abs(st.x.pos), zt = st.z.pos, zg = m === MODE.CUT && st.done && B.part && B.part.doneZ !== null ? B.part.doneZ : st.z.pos, on = !!st.on, lock = on || !!only;
  const ask = (i) => step && (step.role === i || (step.k === 'start' && v[i] === null && (i === 0 || i === 2))), xs = v[2] === null ? null : Math.abs(v[2]), xe = v[3] === null ? null : Math.abs(v[3]);
  const s = { noTool: false, bar: null, model: null, final: null, finalIn: null, threads: null, path: null, pass: null, upto: null, finish: 0, guide: null, marks: null, lens: null, title: '', time: '', view: 'side', section: !out, points: null, chuck: chuckOf(st), limits: limitsOf(st), rays: null, tint: null, dims: [] };
  const bw = m === MODE.CUT ? g_w(toolFor(st, tool)) : 0, g = geometry(st, toolFor(st, tool), B), liveR = Math.min(xt, 125), big = Math.max(xs ?? 0, xe ?? 0, xs === null || xe === null ? liveR : 0) || 12;
  const ti = m === MODE.TAPER ? taperInfo(st) : null, tiR = ti && ti.d ? ti.d / 2 : 0;
  let R = out ? (xs === null ? Math.max(xe ?? 0, liveR, tiR) : Math.max(xs, xe ?? 0)) || Math.max(5, Math.ceil(liveR)) : Math.max(big * 1.35, big + 6), bore = out ? 0 : xs ?? Math.max(1, m === MODE.THREAD && xe !== null ? Math.min(liveR, 0.9 * xe) : liveR);      // the hole of a thread is never drawn wider than the thread
  if (out) R = Math.max(R, B.part && B.part.known ? B.part.max(-Infinity, Math.max(v[0] ?? 0, v[1] ?? 0, m === MODE.CUT ? zt : 0) + 5) / 2 : 0); else if (B.part && B.part.known) R = Math.max(B.part.max() / 2, big + 0.5);                   // a bar that is known to be thicker
  if (g) { R = g.R; bore = g.bore; }
  const f0 = m === MODE.FACE ? (B.given ? B.z0 : Math.min(B.z0, v[0] ?? (ask(0) ? zt : B.z0))) : B.z0, room = roomFor(st, v[0], m === MODE.CUT ? Math.max(zt, zg, f0) + 4 : v[1], R, f0);
  const zFace = v[1] ?? Math.max(0, (v[0] ?? -1) + 1);      // where the empty end Z of Face stands
  if (m === MODE.FACE) { room.z1 = Math.max(room.z0 + 8, zFace + Math.max(8, R * 1.1)); }
  s.bar = { d: 2 * R, bore: 2 * bore, z0: f0 }; s.room = { ...room, r: R };
  // finished shape
  if (g) {
    if (m === MODE.TURN || (m === MODE.TAPER && out)) s.final = m === MODE.TAPER ? [{ z: Math.max(f0, zs(g)), r: rTaper(g, Math.max(f0, g.zs)) }, { z: ti.z, r: ti.d / 2 }] : g.out ? [{ z: Math.max(f0, g.zs), r: g.xe }, { z: g.ze, r: g.xe }] : null;
    if (m === MODE.TURN && !out) s.finalIn = [{ z: Math.max(f0, g.zs), r: g.xe }, { z: g.ze, r: g.xe }];
    if (m === MODE.TAPER && !out) s.finalIn = [{ z: Math.max(f0, g.zs), r: rTaper(g, Math.max(f0, g.zs)) }, { z: ti.z, r: ti.d / 2 }];
    if (m === MODE.TAPER && s.final && g.zs > f0) s.final.unshift({ z: f0, r: g.xs }, { z: g.zs, r: g.xs });
    if (m === MODE.TURN && s.final && g.zs > f0) s.final.unshift({ z: f0, r: g.xs }, { z: g.zs, r: g.xs });
    if (m === MODE.FACE) s.final = g.xe > 0.01 ? [{ z: Math.min(g.zs, g.ze), r: g.xe }, { z: Math.max(g.zs, g.ze), r: g.xe }, { z: Math.max(g.zs, g.ze) + 1e-3, r: g.R }] : [{ z: Math.max(g.zs, g.ze), r: 0 }, { z: Math.max(g.zs, g.ze) + 1e-3, r: g.R }];
    if (m === MODE.CUT) { const a = Math.max(f0, zt - g.w); s.final = zt <= f0 ? null : [{ z: f0, r: g.xs }, { z: a, r: g.xs }, { z: a, r: g.xe }, { z: zt, r: g.xe }, { z: zt, r: g.xs }, { z: zt + 1, r: g.xs }]; }
    if (m === MODE.THREAD) { const depth = on && B.part && B.part.run ? B.part.run.depth : 1; s.threads = [{ z0: Math.max(f0, Math.min(g.zs, g.ze)), z1: Math.max(g.zs, g.ze), d: 2 * Math.max(g.xs, g.xe), root: 2 * Math.min(g.xs, g.xe), pitch: Math.abs(st.pitch), starts: st.starts || 1, inside: !out, left: st.pitch < 0, depth: out ? depth : 1 }]; }
    if (m === MODE.THREAD && out && R > Math.max(g.xs, g.xe) + 0.025) s.final = [{ z: f0, r: Math.max(g.xs, g.xe) }, { z: Math.max(g.zs, g.ze), r: Math.max(g.xs, g.xe) }];      // a thicker bar: this much must be turned off first
    s.finish = finishOf(st, g.D);
    if (st.done) { s.final = s.finalIn = null; }
    if (!st.done) s.path = paths(st, g, on);
    if (on) s.pass = Math.max(1, st.op || 1);
    if (!on && s.path) s.pass = null;
    if ((m === MODE.TURN || m === MODE.TAPER) && g.D < 6) s.lens = { z: m === MODE.TAPER && ti ? ti.z : g.ze, r: g.xs, mm: Math.max(0.01, g.D), px: 62 };
    if (m === MODE.THREAD && Math.abs(st.pitch) < 2) s.lens = { z: g.ze - 1.5 * Math.abs(st.pitch), r: 0.5 * (g.xs + g.xe), mm: Math.abs(g.D), px: 40 };
  }
  if (!out && B.part && B.part.known) bore = Math.min(bore, 0.45 * B.part.max());      // the tool may stand outside the bar while the hole is asked for
  if (has(B)) onPart(s, B.part, bore);
  // sizes with their names, on the drawing
  const set = (i, x) => ({ id: r[i], label: nm[i], value: v[i] === null ? null : i < 2 ? num(v[i]) : num(dia(v[i])), state: lock ? 'read' : v[i] === null ? 'empty' : 'set', from: !lock && !!from && from.has(r[i]), ...x }), D = s.dims;
  const asked = (d, i) => { if (!lock && ask(i) && !only) { Object.assign(d, typed && step.k !== 'start' ? { value: typed, state: 'ask', live: false } : { value: i < 2 ? num(zt) : num(dia(st.x.pos)), state: 'ask', live: true }); d.label = `${nm[i]}?`; if (i < 2) d.z = zt; else { d.r = xt; if (step.k === 'start') d.z = Math.max(f0, zt) + 2; } } return d; };
  const zEnd = v[1] ?? room.z1 * 0.8, zSt = v[0] ?? f0, mid = Math.max(f0, (Math.max(f0, zSt) + zEnd) / 2), un = Math.max(f0 + 0.5, (zEnd + room.z1) / 2);
  if (m === MODE.CUT) {
    const zz = Math.max(f0, zg); D.push(asked(set(2, { type: 'dia', z: zz + (room.z1 - zz) * 0.55, r: xs ?? xt }), 2), asked(set(3, { type: 'dia', z: Math.max(f0 + 0.1, zz - bw / 2), r: xe ?? R * 0.6 }), 3));
    D.push({ id: 'zpos', type: 'z', z: zt, label: 'Z = the chuck-side edge', value: num(zt), state: 'read', live: true });
  } else if (m === MODE.FACE) {
    D.push(asked(set(2, { type: 'dia', z: Math.max(f0 + 0.1, zFace + (room.z1 - zFace) * 0.5), r: xs ?? xt }), 2), asked(set(3, { type: 'dia', z: Math.max(f0 + 0.1, (zSt + zFace) / 2), r: xe ?? 0 }), 3), asked(set(1, { type: 'z', z: zFace }), 1), asked(set(0, { type: 'z', z: v[0] ?? zFace - 1 }), 0));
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
export function plainScene(st, { tool, tail, marks = null, target = null, bar = 0, limits = false, lock = false, face = 0, part = null }) {
  if (!bar && part && part.known) bar = part.max();
  const xt = Math.abs(st.x.pos), zt = st.z.pos, R = Math.max(5, bar / 2, ...(marks || []).map((m) => m.r || 0), bar ? 0 : Math.min(100, Math.ceil(xt / 5) * 5)), zm = Math.max(0, ...(marks || []).map((m) => m.z || 0), target && target.z ? target.z : 0);
  const room = roomFor({ ...st, mode: 99, aux: true }, 0, null, R, face); room.z1 = Math.max(room.z1, zm + 8); room.z0 = Math.min(room.z0, ...(marks || []).map((m) => (m.z || 0) - 3), target && target.z !== undefined ? target.z - 3 : 0);
  const s = { noTool: false, bar: { d: 2 * R, z0: face }, model: null, final: null, finalIn: null, threads: null, path: null, pass: null, upto: null, finish: 0, lens: null, section: false, points: null, tint: null, title: '', time: '', view: 'side', rays: null, chuck: chuckOf(st), limits: limitsOf(st), room: { ...room, r: R }, marks, guide: target, dims: [], tool: { x: st.x.pos, z: originZ(tool || USUAL.turn, zt), at: zt, shape: tool || USUAL.turn }, tailstock: tail && tail.kind !== 'empty' ? { ...tail, z: /centre$/.test(tail.kind) ? 0 : -400 } : null };
  if (limits) { const X = st.mode === MODE.XFEED, ks = X ? ['xo', 'xi'] : ['zl', 'zr'], nm = X ? ['start Ø', 'end Ø'] : ['end Z', 'start Z']; ks.forEach((k, i) => { const v = stopOf(st, k); s.dims.push({ id: k, type: X ? 'dia' : 'z', z: X ? room.z1 * (0.6 - 0.35 * i) : v ?? (i ? 0 : room.z1 * 0.8), r: X ? Math.abs(v ?? R * (1 - 0.6 * i)) : undefined, label: nm[i], none: 'no limit', value: v === null ? null : num(X ? dia(v) : v), state: lock ? 'read' : v === null ? 'empty' : 'set' }); }); }
  return onPart(s, part);
}
