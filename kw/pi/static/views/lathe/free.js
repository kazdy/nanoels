// Driving by hand over a drawing: how far it is to the line of the part, and which point is next. What the tool takes off is in part-model.js.
// Pure functions, no DOM. r = radius, z from the face, + to the chuck.
import { contourAt } from '../../draw.js';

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
