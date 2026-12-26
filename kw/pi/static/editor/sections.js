// What a finger can take hold of on a part: sections (cylinder, slope, the bar behind them, the hole), edges (a point, a shoulder, a helper line, a corner
// of the bar) and the stretch between two edges, and the cuts that make sense there. The shape of the points is asked first; without points it is the part
// as it is now (part-model.js). The chosen cut opens with every size that the place already knows.
import { toast } from '../ui.js';
import { METRIC, boreDia } from '../threads.js';
import { MODE, short } from '../views/lathe/model.js';
import { threadSetup } from '../views/lathe/pickers.js';

const TINY = 0.05, FLAT = 0.1, near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
// [{ kind:'flat'|'slope'|'bar', z0, z1, d0, d1, first, before, a, b, own }] from the face to the chuck; the last one is the bar behind the shape, after it the
// hole (inside). a, b = the points of a straight line from point to point; own = { d0, d1, z0, z1 } the points that carry each number (null = none);
// real = metal that is there already, its sizes are only read. before = the Ø in front of it
export function sectionsOf(P) {
  const S = P.shape, N = S.nodes, out = [], part = P.part; let before = 0;
  if (N.length) for (const q of S.segs) for (let n = 1; n < q.pts.length; n++) {
    const [[z0, d0], [z1, d1]] = [q.pts[n - 1], q.pts[n]], line = q.pts.length === 2 && q.from !== null, own = q.kind === 'step' ? { d0: q.from, d1: q.from, z0: q.from, z1: q.to } : q.kind === 'here' || q.from === null ? { d0: q.to, d1: q.to, z0: q.from, z1: q.to } : { d0: q.from, d1: q.to, z0: q.from, z1: q.to };
    if (z1 - z0 > TINY) out.push({ kind: Math.abs(d0 - d1) <= FLAT ? 'flat' : 'slope', z0, z1, d0, d1, first: !out.length, before, ...(line ? { a: q.from, b: q.to } : {}), step: q.kind === 'step' || q.kind === 'here' ? q.from : null, own }); before = d1;
  } else if (part.known && part.steps().length + (part.taper() ? 1 : 0)) { const L = part.line(); for (let i = 1; i < L.length - 1; i++) { const a = L[i - 1], b = L[i]; if (b.z - a.z > TINY) out.push({ kind: Math.abs(a.d - b.d) <= FLAT ? 'flat' : 'slope', z0: a.z, z1: b.z, d0: a.d, d1: b.d, first: !out.length, before, real: true }); before = b.d; } }
  const end = N.length ? N[N.length - 1] : out.length ? { z: out[out.length - 1].z1, d: before } : null, d = part.at(1e6) || (end ? S.max : 0); if (d) out.push({ kind: 'bar', z0: end ? end.z : P.faceZ(), z1: null, d0: d, d1: d, first: !out.length, before: end ? end.d : 0 });
  if (part.bored()) { const L = part.line('ri'); for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i]; if (b.z - a.z > TINY && b.d > 0.05) out.push({ kind: Math.abs(a.d - b.d) <= FLAT ? 'flat' : 'slope', inside: true, z0: a.z, z1: i === L.length - 1 ? null : b.z, d0: a.d, d1: b.d, first: near(a.z, P.faceZ(), 0.1), before: 0, real: true }); } }
  return out.map((s) => { const t = part.liveThreads().find((q) => !!q.inside === !!s.inside && s.z1 !== null && Math.min(q.z1, s.z1) - Math.max(q.z0, s.z0) > 0.5 * (s.z1 - s.z0)); return t ? { ...s, thread: t } : s; });
}
// a tap at Z, r -> the section there, or null beside the part
export function sectionAt(P, z, r) {
  const A = sectionsOf(P), on = (s) => z >= s.z0 && (s.z1 === null || z < s.z1), h = A.findIndex((s) => s.inside && on(s)); if (h >= 0 && r >= -1 && r < A[h].d0 / 2 - 1e-6) return h;
  const i = A.findIndex((s) => !s.inside && on(s)); if (i < 0) return null; const s = A[i], R = Math.max(P.part.at(s.z1 ?? 1e6) || 0, P.shape.max || 0, s.d0, s.d1) / 2; return r >= -1 && r <= R + 0.5 ? i : null;
}
// the upright lines: [{ z, d0, d1, a, b, own }]; own = the points that carry the Z
export const wallsOf = (P) => { const out = []; for (const q of P.shape.segs) for (let n = 1; n < q.pts.length; n++) { const [[z0, d0], [z1, d1]] = [q.pts[n - 1], q.pts[n]]; if (z1 - z0 <= TINY && Math.abs(d1 - d0) > FLAT) out.push({ z: z0, d0, d1, ...(q.pts.length === 2 ? { a: q.from, b: q.to } : {}), step: q.pts.length === 2 ? null : q.from, own: q.pts.length === 2 ? [q.from, q.to] : [q.kind === 'step' ? q.to : q.from] }); } return out; };

// ---------------------------------------------------------------- edges
// An edge is remembered as { pt } a point, { wall: n } a shoulder, { ln: id } a helper line or { at: z } a corner without a point. -> { z, d (z null = a line
// on a Ø), lo and hi: the Ø in front of it and behind it, name }, or null when it is gone
const r3 = (v) => Math.round(v * 1000) / 1000, outs = (P) => sectionsOf(P).filter((s) => !s.inside), dAt = (s, z) => (s.z1 === null ? s.d0 : s.d0 + (s.d1 - s.d0) * (z - s.z0) / (s.z1 - s.z0));
const inFront = (P, z) => { const A = outs(P).filter((s) => s.z0 < z - TINY && (s.z1 === null || s.z1 > z - TINY)); return A.length ? r3(dAt(A[A.length - 1], Math.min(z, A[A.length - 1].z1 ?? z))) : 0; }, behind = (P, z) => { const s = outs(P).find((q) => q.z0 > z - TINY - 1e-9 || q.z1 === null || q.z1 > z + TINY); return s ? r3(dAt(s, Math.max(z, s.z0))) : 0; };
export function edgeOf(P, e) {
  if (!e) return null; const at = (z, o) => ({ z, lo: inFront(P, z), hi: behind(P, z), ...o });
  if (e.pt !== undefined) { const p = P.pts[e.pt]; if (!p || !P.shape.order.includes(e.pt)) return null; return at(Number(p.z), { d: Number(p.d), name: p.name || `P${e.pt + 1}`, own: true }); }
  if (e.wall !== undefined) { const w = wallsOf(P)[e.wall]; return w ? { z: w.z, d: Math.max(w.d0, w.d1), lo: w.d0, hi: w.d1, name: `Z ${short(w.z)}`, wall: w } : null; }
  if (e.ln !== undefined) { const l = P.lines.find((q) => q.id === e.ln); if (!l) return null; if (l.z === undefined) return { z: null, d: l.d, lo: 0, hi: 0, name: `line Ø${short(l.d)}`, line: l }; const q = at(l.z, { name: `line Z ${short(l.z)}`, line: l }); return { ...q, d: Math.max(q.lo, q.hi) }; }
  if (!cornersOf(P).some((z) => near(z, e.at))) return null; const q = at(e.at, { name: near(e.at, P.faceZ()) ? 'the face' : `Z ${short(e.at)}` }); return { ...q, d: Math.max(q.lo, q.hi) };
}
// corners that have no point: the front of the bar, the edges of what was cut already, the end of the shape
export function cornersOf(P) { const Z = [...new Set(sectionsOf(P).filter((s) => !s.inside).flatMap((s) => [s.z0, s.z1]).filter((z) => z !== null))]; return Z.filter((z) => !P.shape.order.some((i) => near(Number(P.pts[i].z), z, TINY)) && !wallsOf(P).some((w) => near(w.z, z, TINY))); }

// ---------------------------------------------------------------- the stretch between two edges, in the form of a section; dia = the Ø of a helper line
export function stretchOf(P, e, dia = null) {
  let E = e.map((q) => { const o = edgeOf(P, q); return o && { ...o, pt: q.pt }; }); if (!E[0] || !E[1]) return null; const L = E.find((q) => q.z === null);
  if (L) { const o = E.find((q) => q.z !== null); if (!o) return null; dia = L.d; E = [{ z: P.faceZ(), d: dia, lo: 0, name: 'the face' }, o]; }
  const from = E[0]; E.sort((a, b) => a.z - b.z || a.d - b.d); const [a, b] = E, d0 = dia ?? (a.own ? a.d : a.hi), d1 = dia ?? (b.own ? b.d : b.lo || b.d), ends = [a.pt ?? (a.wall ? a.wall.b : undefined), b.pt ?? (b.wall ? b.wall.a : undefined)];      // a shoulder counts with its point on this side
  return { kind: Math.abs(d0 - d1) <= FLAT ? 'flat' : 'slope', z0: a.z, z1: b.z, d0, d1, first: near(a.z, P.faceZ(), 0.05), before: a.lo, names: [a.name, b.name], pts: ends[0] !== undefined && ends[1] !== undefined && dia === null ? ends : null, dia, stretch: true, ...(from === b && from.pt !== undefined && a.pt !== undefined ? { flip: true } : {}) };      // flip: the first one that was tapped lies nearer the chuck
}
export const sectionName = (s) => (s.names ? `${s.names[0]} to ${s.names[1]}` : `${s.inside ? 'Hole ' : ''}${s.kind === 'slope' ? `Slope Ø${short(s.d0)} to Ø${short(s.d1)}` : `Ø${short(s.d0)}`}`);

// ---------------------------------------------------------------- cuts
// [key, label, why it is not possible ('' = possible)]
export function cutsFor(s, P) {
  if (s.inside) return [['bore', 'BORE', s.kind === 'slope' ? 'it is a slope' : ''], ['threadIn', 'THREAD', s.kind === 'slope' ? 'it is a slope' : ''], ['chamferIn', 'CHAMFER', s.first ? '' : 'no edge']];
  const bar = P.part.at(s.z1 === null ? 1e6 : (s.z0 + s.z1) / 2), falls = s.kind === 'slope' && s.d1 < s.d0, flat = s.kind !== 'slope', noBar = !bar && s.kind !== 'bar' ? 'first set the bar Ø' : '', none = s.z1 !== null && s.z1 - s.z0 < TINY ? 'no length' : '', two = s.stretch ? 'two different Ø' : 'it is a slope';
  return [['turn', 'TURN', none || (!flat ? two : s.kind === 'bar' ? 'set a point first' : noBar || (bar <= s.d0 + 0.01 ? 'nothing to take off' : ''))],
    ['taper', 'TAPER', none || (flat ? 'it is straight' : falls ? 'falls to the chuck' : noBar)], ['thread', 'THREAD', none || (!flat ? two : '')], ['groove', 'GROOVE', none || (flat || s.stretch ? '' : 'it is a slope')],
    ['chamfer', 'CHAMFER', s.first || s.before < s.d0 - 0.1 ? '' : 'no edge'], ['cutoff', 'CUTOFF', (s.z1 ?? s.z0) - P.faceZ() > 0.5 ? '' : 'no length yet']];
}
export function edgeCuts(e, P) {
  if (!e || e.d === null || e.z === null) return []; const front = near(e.z, P.faceZ(), 0.05), top = front || e.d > e.lo + 0.1;
  return [['chamfer', 'CHAMFER', top && e.d > 0.5 ? '' : 'no edge here'], ['groove', 'GROOVE', front ? 'at the face' : ''], ...(front ? [['face', 'FACE', '']] : [['cutoff', 'CUTOFF', e.z - P.faceZ() > 0.5 ? '' : 'no length yet']])];
}

// s = a section, a stretch or an edge as { z0: z, z1: z, d0: d, d1: d }, c = the size of the chamfer when it is known
export async function cut(app, key, s) {
  const L = app.lathe, P = app.points, f0 = P.faceZ(), bar = P.part.at(s.z1 ?? 1e6) || P.shape.max, front = s.z0 <= f0 + 0.01, tab = key.replace(/In$/, ''); const from = app.current; if (app.go('lathe') === false) return; await L.openTab(tab); L.backTo = from === 'dro' ? 'dro' : null; const E = app.els;
  if (key === 'turn') await E.setup({ mode: MODE.TURN, aux: true, zr: f0 - 2, zl: s.z1, xo: -bar / 2, xi: -s.d0 / 2 });
  else if (key === 'bore') await E.setup({ mode: MODE.TURN, aux: false, zr: f0 - 2, ...(s.z1 === null ? {} : { zl: s.z1 }), xi: -s.d0 / 2 });
  else if (key === 'taper') { const cone = (s.d1 - s.d0) / (s.z1 - s.z0), air = front && s.d0 - cone > 0 ? 1 : 0; await E.setup({ mode: MODE.TAPER, aux: true, cone, zr: s.z0 - air, zl: s.z1, xo: -bar / 2, xi: -(s.d0 - cone * air) / 2 }); }
  else if (tab === 'thread') {
    const out = key === 'thread', of = (q) => (out ? q.dia : boreDia(q)), p = METRIC.filter((q) => Math.abs(of(q) - s.d0) <= 0.3).sort((a, b) => Math.abs(of(a) - s.d0) - Math.abs(of(b) - s.d0) || b.pitch - a.pitch)[0]; L.askWay = false;
    if (p) await E.setup({ ...threadSetup(p, { aux: out }), zr: s.z0 - Math.max(2, 2 * p.pitch), ...(s.z1 === null ? {} : { zl: s.z1 }) }); else toast(`Ø${short(s.d0)}: no usual metric thread has this ${out ? 'Ø' : 'hole'}. Pick one`, 'warn', 6000);
  } else if (key === 'groove') { L.grooveAt = s.groove || (s.z0 !== null && s.z0 === s.z1 ? { z: s.z0, name: s.name || `Z ${short(s.z0)}` } : null); const w = (L.st && L.st.blade) || 2, a = s.z0 ?? f0, b = s.z1 ?? a; await E.setup({ mode: MODE.CUT, aux: true, xo: -Math.max(s.d0, s.d1, P.part.max(a - w, b + w)) / 2, ...(s.bottom ? { xi: -s.bottom / 2 } : {}) }); }      // the blade starts outside the metal that is there now, not on the planned Ø
  else if (key === 'cutoff') await E.setup({ mode: MODE.CUT, cutoff: true, len: s.z1 ?? s.z0, xo: -Math.max(s.d1, bar) / 2, xi: 0 });
  else if (tab === 'chamfer') await L.panels.chamfer.put({ out: key === 'chamfer', d: s.d0, z: s.z0, c: s.c ?? null });
  L.repaint(); L.draw();
}
