// What a cycle can take from the part instead of asking: the Ø that is there, the start in front of the metal, the shoulder, the groove a thread runs
// into. And whether there is anything to cut at all. Pure functions of the part (part-model.js) and the ELS status, no DOM.
import { MODE, roles, stopOf, outside, short, dia, taperInfo, pickOf } from './model.js';

const r3 = (v) => Math.round(v * 1000) / 1000, AIR = 2;
export const runIn = (st) => Math.max(2, 2 * Math.abs(st.pitch));
export const widthOf = (st, tool) => (st.cutoff ? st.blade || 2 : tool && tool.width ? Number(tool.width) : 2);
// where a thread ends in a groove: as in gen.js, the insert stands clear of its chuck side
const inGroove = (g, p) => r3(g.z1 - Math.min((g.z1 - g.z0) / 2, 1.2 * p));

// { zr, zl, xo, xi } in ELS numbers, only what the part knows
export function fromPart(part, st, { tool = null, given = false } = {}) {
  const o = {}, m = st.mode, out = outside(st), r = roles(st), [zs, ze, xs] = r, f = part.faceZ(), v = r.map((k) => stopOf(st, k)), X = (d) => -d / 2, Zmax = v[1] ?? Infinity;
  if (m === MODE.TURN) { const d = out ? part.max(f, Zmax) : part.bored(f, v[1] ?? f + 0.5); if (d > 0) { o[xs] = X(d); o[zs] = r3(f - AIR); } if (out && pickOf(st)) { const g = part.grooves()[0], s = part.shoulder(f); if (g) o[ze] = r3((g.z0 + g.z1) / 2); else if (s) o[ze] = s.z; } }      // before a thread: as far as its groove or its shoulder
  else if (m === MODE.TAPER) { const d = out ? part.max(f, Zmax) : part.bored(f, f + 0.2); if (d > 0) { o[xs] = X(d); o[zs] = f; } }
  else if (m === MODE.FACE) { const d = part.max(f, f + 1); if (d > 0) { o[xs] = X(d); if (given || part.faced !== null) o[zs] = f; } }
  else if (m === MODE.CUT) {
    const w = widthOf(st, tool), at = st.cutoff ? st.len ?? null : st.z.pos > f ? st.z.pos : null, sh = part.shoulder(f), d = at === null ? part.max(f, st.cutoff ? Infinity : sh ? sh.z : f + 1) : st.cutoff ? part.max(at, at + w) : part.max(at - w, at); if (out && d > 0) o[xs] = X(d);
  } else if (m === MODE.THREAD && Math.abs(st.pitch) >= 0.2 && v[2] !== null && v[3] !== null) {
    if (part.known || given) o.zr = r3(f - runIn(st)); const g = out && part.grooves().find((q) => q.z1 > f + 1); if (g) o.zl = inGroove(g, Math.abs(st.pitch));
  }
  return o;
}
// a shoulder or a groove place for the blade, null = nothing special on this part
export const groovePlace = (part, st) => { const s = part.shoulder(part.faceZ()); return s && !part.grooves().some((g) => Math.abs(g.z1 - s.z) < 0.1) && Math.abs(st.z.pos - s.z) > 0.01 ? s : null; };

// '' = there is metal to take off (or nobody knows). A sentence = START would only cut air.
export function nothingToCut(part, st, tool = null) {
  const m = st.mode, out = outside(st), r = roles(st), [zs, ze, xs, xe] = r.map((k) => stopOf(st, k)), f = part.faceZ(), Z = (z) => `Z ${short(z)}`; if (xs === null || xe === null) return ''; const want = dia(xe), is = (d) => (d < want - 0.005 ? `The bar is only Ø${short(d)} there, thinner than Ø${short(want)}: nothing to take off` : `It is Ø${short(d)} there already: nothing to take off`);
  if (m === MODE.TURN && (out ? dia(xs) <= want + 0.005 : dia(xs) >= want - 0.005)) return out ? `The start Ø${short(dia(xs))} is not bigger than the end Ø${short(want)}: nothing to take off` : `The hole Ø${short(dia(xs))} is not smaller than the end Ø${short(want)}: nothing to take off`;
  if (m === MODE.CUT) { const w = widthOf(st, tool), z = st.cutoff ? st.len : st.z.pos; if (!st.cutoff && part.known && z <= f + 1e-6) return 'The blade is in front of the face: drive it to the groove'; if (z === null || z === undefined || !out) return ''; if (z <= f + 1e-6) return st.cutoff && part.known ? `The part would end at ${Z(z)}, but the bar only starts at ${Z(f)}: nothing to cut off` : ''; const d = part.max(z - w, z); return d > 0 && d <= want + 0.005 ? is(d) : ''; }
  if (zs === null || ze === null) return ''; const a = Math.min(zs, ze), b = Math.max(zs, ze);
  if (m === MODE.FACE) return part.faced !== null && ze <= f + 1e-6 ? `The end is at ${Z(f)} already: nothing to take off` : ''; if (b <= f + 1e-6) return '';
  if (m === MODE.TURN && out) { const d = part.max(a, b); return d > 0 && d <= want + 0.005 ? is(d) : ''; }
  if (m === MODE.TURN) { const d = part.bored(a, b); return d >= want - 0.005 ? `The hole is Ø${short(d)} there already: nothing to take off` : ''; }
  if (m === MODE.TAPER && out && part.known) { const t = taperInfo(st), k = t.len ? (t.d - want) / t.len : 0; for (let z = Math.max(a, f) + 0.1; z < b; z += 0.25) if (part.at(z) > want + k * (z - zs) + 0.02) return ''; return 'The bar is thinner than this taper: nothing to take off'; }
  if (m === MODE.THREAD && out) { const d = part.max(a, b), root = Math.min(dia(xs), want); return d > 0 && d <= root + 0.005 ? `The bar is only Ø${short(d)}: too thin for this thread` : ''; }
  return '';
}
// a typed start Ø above the metal: the first passes would cut air
export function airAbove(part, st) {
  if (![MODE.TURN, MODE.TAPER].includes(st.mode) || !outside(st)) return ''; const [zs, ze, xs] = roles(st).map((k) => stopOf(st, k)); if (zs === null || ze === null || xs === null) return ''; const d = part.max(zs, ze); return d > 0 && dia(xs) > d + 0.05 ? `The bar is Ø${short(d)}: from Ø${short(dia(xs))} the first passes cut air` : '';
}
