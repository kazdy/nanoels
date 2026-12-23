// Driving by hand over a drawing: what the tool has taken off the bar, how far it is to the line of the part, and which point is next.
// Pure functions and one small model, no DOM. r = radius, z from the face, + to the chuck.
import { toolShape, originZ } from '../../tooldraw.js';
import { contourAt } from '../../draw.js';

const DZ = 0.1, JUMP = 8;
// The bar while somebody drives freely: everything the real cutting shape of the tool passes over is gone. Reads like a StockModel.
export class FreeStock {
  // z0 = where the bar starts, rOf(z) = its Ø there when it was turned before (0 or missing = d)
  constructor(d, len = 120, z0 = 0, dOf = null) { this.d = d; this.z0 = z0; this.zMin = Math.min(-60, z0 - 30); this.len = Math.max(60, len + 30, z0 + 40); this.n = Math.ceil((this.len - this.zMin) / DZ) + 1; this.rev = 1; this.last = null; this.touched = false; this.r = new Float32Array(this.n); for (let i = this.idx(z0 - 1e-6); i < this.n; i++) this.r[i] = Math.min(d, dOf ? dOf(this.zAt(i)) || d : d) / 2; this.b = new Float32Array(this.n); this.tool = null; }
  zAt(i) { return this.zMin + i * DZ; }
  idx(z) { return Math.max(0, Math.min(this.n - 1, Math.round((z - this.zMin) / DZ))); }
  rAt(z) { return z < this.zMin ? 0 : this.r[this.idx(z)]; }
  boreAt(z) { return z < this.zMin ? 0 : this.b[this.idx(z)]; }
  // a new zero: the same metal, other numbers
  shift(d) { this.zMin += d; this.len += d; this.z0 += d; this.last = null; this.rev++; }
  // the bar starts somewhere else: metal is added or taken off in front, what was cut stays
  start(z) { for (let i = 0; i < this.n; i++) { const q = this.zAt(i) + 1e-6; if (q < z) this.r[i] = 0; else if (q < this.z0) this.r[i] = this.d / 2; } this.z0 = z; this.last = null; this.rev++; }
  // the edge of the tool towards the axis (or towards the wall, for a boring bar), one value per cell to the right of the tip
  setTool(t) {
    const key = JSON.stringify(t || null); if (key === this.key) return; this.key = key; this.tool = t || null; this.last = null; const S = toolShape(t || { kind: 'turn' }), P = S.insert, a0 = Math.min(...P.map((p) => p[0])), a1 = Math.max(...P.map((p) => p[0])); this.inside = !!S.inside; this.a0 = Math.ceil(a0 / DZ - 1e-6); this.edge = [];
    if (S.turned) { this.edge = null; return; }
    for (let i = this.a0; i <= Math.floor(a1 / DZ + 1e-6); i++) { let best = Infinity; const a = i * DZ; for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length], lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]); if (a < lo - 1e-9 || a > hi + 1e-9) continue; const c = hi - lo < 1e-9 ? [p[1], q[1]] : [p[1] + (q[1] - p[1]) * (a - p[0]) / (q[0] - p[0])]; for (const v of c) best = Math.min(best, this.inside ? -v : v); } this.edge.push(best); }
  }
  // z = the origin of the drawn shape (see originZ)
  at(z, r) {
    let ch = false; const i0 = this.idx(z);
    for (let k = 0; k < this.edge.length; k++) {
      const i = i0 - this.a0 - k, c = this.edge[k]; if (i < 0 || i >= this.n || this.r[i] <= 0 || c === Infinity) continue;
      if (this.inside) { const w = r - Math.max(0, c); if (w > this.b[i] + 1e-4 && this.b[i] > 0) { this.b[i] = Math.min(w, this.r[i]); ch = true; } } else { const q = Math.max(0, r + Math.max(0, c)); if (this.r[i] > q + 1e-4) { this.r[i] = q; ch = true; } }
    }
    return ch;
  }
  follow(x, shown) {
    const z = originZ(this.tool, shown), r = Math.abs(x), p = this.last; this.last = { r, z }; if (!p || !this.edge || Math.abs(z - p.z) > JUMP || Math.abs(r - p.r) > JUMP || (z === p.z && r === p.r)) return;      // a jump is a new zero, not a motion
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(z - p.z), Math.abs(r - p.r)) / DZ)); let ch = false; for (let i = 1; i <= n; i++) ch = this.at(p.z + (z - p.z) * i / n, p.r + (r - p.r) * i / n) || ch;
    if (ch) { this.rev++; this.touched = true; }
  }
}

// Distance from the tool to the line of the part, along each axis: { x: on the Ø, z } + = still to go, - = too deep, null = no line there.
// P = outline [{z,r}] from the face; behind its end the bar goes on with radius bar.
export function toLine(P, bar, x, z) {
  if (!P || !P.length) return { x: null, z: null }; const r = Math.abs(x), end = P[P.length - 1].z, at = (q) => (q > end ? Math.max(bar, P[P.length - 1].r) : contourAt(P, q, bar)), EPS = 5e-4;
  const here = z < P[0].z - EPS ? null : at(z), dx = here === null ? null : 2 * (r - here);
  // along Z: where the line reaches this radius
  let dz = null; const cross = []; for (let i = 0; i < P.length; i++) { const a = i ? P[i - 1] : { z: P[0].z, r: 0 }, b = P[i]; if ((a.r - r) * (b.r - r) <= 0 && a.r !== b.r) cross.push(a.z + (b.z - a.z) * (r - a.r) / (b.r - a.r)); } if (bar > P[P.length - 1].r && r < bar && r >= P[P.length - 1].r) cross.push(end);
  if (dx !== null && dx < -EPS) { const back = cross.filter((q) => q <= z + EPS).pop(); dz = back === undefined ? null : back - z; } else { const on = cross.find((q) => q >= z - EPS); dz = on === undefined ? null : Math.max(0, on - z); }
  if (dx !== null && dx < -EPS && dz !== null) return Math.abs(dz) < Math.abs(dx) / 2 ? { x: null, z: dz } : { x: dx, z: null };      // past the line: the nearer way back
  return { x: dx, z: dz };
}

// The next target while driving by hand: the nearest point, points ahead count as nearer; one that was reached comes back after leaving it.
export function nearest(pts, st, dir, passed) {
  const d2 = pts.map((p) => { const dz = (p.z ?? st.z) - st.z, dr = ((p.d ?? 2 * st.r) / 2) - st.r; return { d: Math.hypot(dz, dr), ahead: dz * dir.z + dr * dir.r }; });
  for (const i of [...passed]) if (!d2[i] || d2[i].d > 3) passed.delete(i);
  let best = -1, bd = Infinity; d2.forEach((q, i) => { if (passed.has(i)) return; const v = q.ahead < 0 ? q.d * 2 : q.d; if (v < bd) { bd = v; best = i; } }); return best;
}

// two places -> what a taper is called: { dd, dz, len, half, full, n }
export function between(a, b) { const dd = b.d - a.d, dz = b.z - a.z, half = Math.atan2(Math.abs(dd) / 2, Math.abs(dz)) * 180 / Math.PI; return { dd, dz, len: Math.hypot(dd / 2, dz), half, full: 2 * half, n: Math.abs(dd) > 1e-6 ? Math.abs(dz / dd) : null }; }
