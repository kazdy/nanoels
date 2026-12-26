// Driving by hand over a drawing: which point is next (the nearest one). What the tool takes off is in part-model.js.
// Pure functions, no DOM. r = radius, z from the face, + to the chuck.

// The next target while driving by hand: the nearest point, points ahead count as nearer; one that was reached comes back after leaving it.
export function nearest(pts, st, dir, passed) {
  const d2 = pts.map((p) => { const dz = (p.z ?? st.z) - st.z, dr = ((p.d ?? 2 * st.r) / 2) - st.r; return { d: Math.hypot(dz, dr), ahead: dz * dir.z + dr * dir.r }; });
  for (const i of [...passed]) if (!d2[i] || d2[i].d > 3) passed.delete(i);
  let best = -1, bd = Infinity; d2.forEach((q, i) => { if (passed.has(i)) return; const v = q.ahead < 0 ? q.d * 2 : q.d; if (v < bd) { bd = v; best = i; } }); return best;
}

// two places -> what a taper is called: { dd, dz, len, half, full, n }
export function between(a, b) { const dd = b.d - a.d, dz = b.z - a.z, half = Math.atan2(Math.abs(dd) / 2, Math.abs(dz)) * 180 / Math.PI; return { dd, dz, len: Math.hypot(dd / 2, dz), half, full: 2 * half, n: Math.abs(dd) > 1e-6 ? Math.abs(dz / dd) : null }; }
