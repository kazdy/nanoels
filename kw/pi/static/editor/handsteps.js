// A slope cut by hand: the ELS works out the stairs, one place after the other to drive to. They belong to the line (p.hs of the point it starts at: true = the ELS
// chooses their height, a number = that much Ø per step), so they follow the points and are never edited one by one. Every inner corner lies ON the line: what the stairs
// leave is metal, nothing is taken from the part. The biggest Ø comes first. aimOf(P) = the stairs of the slope that is chosen and which step is next.
import { litOf } from './scene.js';
import { short } from '../views/lathe/model.js';

const r3 = (v) => Math.round(v * 1000) / 1000, SIZES = [0.2, 0.5, 1, 2], MOST = 80;
export const autoSize = (dd) => SIZES.find((s) => Math.abs(dd) / s <= 12) || 2;
// p, q = the ends { d, z } -> [{ d, z }] between them
export function stairs(p, q, size) {
  const [hi, lo] = p.d > q.d ? [p, q] : [q, p], dd = hi.d - lo.d, s = Math.max(size, dd / MOST), out = []; if (!(dd > 0.01) || !(s > 0)) return out;
  for (let d = hi.d - s; d > lo.d + 0.01; d -= s) out.push({ d: r3(d), z: r3(hi.z + (lo.z - hi.z) * (hi.d - d) / dd) }); return out;
}
const line = (P, a) => { const g = P.shape.segs.find((q) => q.kind === 'taper' && q.from === a); if (!g) return null; const [[z0, d0], [z1, d1]] = g.pts; return { p: { z: z0, d: d0 }, q: { z: z1, d: d1 }, b: g.to }; };
export function stairsOf(P, a) {
  const p = P.pts[a], l = p && p.hs ? line(P, a) : null; if (!l) return null; const auto = p.hs === true, size = auto ? autoSize(l.p.d - l.q.d) : p.hs, list = stairs(l.p, l.q, size), key = `${p.name}`, n = Math.min((P.stairAt || {})[key] || 0, list.length);
  return { a, ...l, auto, size, list, n, key };
}
export const allStairs = (P) => P.shape.order.map((i) => stairsOf(P, i)).filter(Boolean);
// the slope that is chosen: { a, on (stairsOf or null) }, null = no slope between two points
export function slopeOf(P) { const s = litOf(P); return s && s.kind === 'slope' && !s.real && !s.inside && s.a !== undefined && s.a !== null && line(P, s.a) ? { a: s.a, dd: Math.abs(s.d1 - s.d0), on: stairsOf(P, s.a) } : null; }
export function aimOf(P) { const s = slopeOf(P), o = s && s.on; return o ? { ...o, to: o.list[o.n] || null, name: `step ${o.n + 1}/${o.list.length}` } : null; }
export const stepTo = (P, o, n) => { P.stairAt = { ...P.stairAt, [o.key]: Math.max(0, Math.min(o.list.length, n)) }; P.tell(); };
// v: true, a height on the Ø, or false = they go
export function setStairs(P, a, v) { const k = P.pts[a].name; P.stairAt = { ...P.stairAt, [k]: 0 }; P.change(P.pts.map((p, i) => { if (i !== a) return p; const { hs, ...q } = p; return v ? { ...q, hs: v } : q; }), v ? '' : 'The stairs are gone'); }
// what the drawing shows: the outline that the stairs leave, the corners, which one is next
export const stairScene = (P) => { const at = aimOf(P); return allStairs(P).map((o) => { const [hi, lo] = o.p.d > o.q.d ? [o.p, o.q] : [o.q, o.p], path = [{ z: hi.z, r: hi.d / 2 }]; let r = hi.d / 2; for (const c of o.list) { path.push({ z: c.z, r }, { z: c.z, r: c.d / 2 }); r = c.d / 2; } path.push({ z: lo.z, r }, { z: lo.z, r: lo.d / 2 }); return { path, corners: o.list.map((c, i) => ({ z: c.z, r: c.d / 2, done: i < o.n })), next: at && at.a === o.a ? o.n : -1 }; }); };
export const sizeText = (o) => `Ø ${short(o.size, 2)} each`;
