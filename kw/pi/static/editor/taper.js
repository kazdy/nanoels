// The four numbers of a taper: small end Ø, big end Ø, length, angle. Three are given, the fourth is worked out (calc). A number that is changed stays as it
// was set; the one marked calc follows. Nothing is guessed: with fewer than three numbers nothing is worked out and the drawing shows only what was given.
// Pure functions, no screen: { v: { near, far, len, ratio }, calc, age } -> the same with the fourth number, a sentence when it cannot be.
//   near = the end at the start Z (outside: the small end, inside: the big one at the mouth), far = the other end, ratio = Ø change per mm of length
import { MAX_DIA, MAX_Z, halfAngle } from '../threads.js';
import { num } from '../views/lathe/model.js';

export const KEYS = ['near', 'far', 'len', 'ratio'];
const r4 = (v) => Math.round(v * 1e4) / 1e4, EPS = 1e-6;
export const blank = () => ({ v: { near: null, far: null, len: null, ratio: null }, calc: null, age: { near: 0, far: 0, len: 0, ratio: 0 }, tick: 0 });
const have = (v) => v !== null && v !== undefined && Number.isFinite(v);
export const given = (S) => KEYS.filter((k) => have(S.v[k]));

// the words of a number on this side of the part
// the name without its Ø, for a sentence that gives the Ø after it
export const nm = (out, k) => NAMES(out)[k].replace(/ Ø$/, '');
export const NAMES = (out) => ({ near: out ? 'small end Ø' : 'big end Ø', far: out ? 'big end Ø' : 'small end Ø', len: 'length', ratio: 'angle' });

// the fourth number from the other three; bad = why it cannot be
export function work(v, k, out) {
  const s = out ? 1 : -1;
  if (k === 'far') { const f = v.near + s * v.ratio * v.len; return f > EPS && f <= MAX_DIA ? { v: r4(f) } : { bad: f > MAX_DIA ? `Ø ${MAX_DIA} is the most` : `A taper of this length runs out of Ø: the ${nm(out, 'far')} would be Ø${r4(f)}` }; }
  if (k === 'near') { const n = v.far - s * v.ratio * v.len; return n > EPS && n <= MAX_DIA ? { v: r4(n) } : { bad: n > MAX_DIA ? `Ø ${MAX_DIA} is the most` : `A taper of this length runs out of Ø: the ${nm(out, 'near')} would be Ø${r4(n)}` }; }
  if (k === 'len') { const d = s * (v.far - v.near); if (!(d > EPS)) return { bad: out ? `The big end Ø must be more than the small end Ø` : `The small end Ø must be less than the big end Ø` }; const l = d / v.ratio; return l > 0.01 && l <= MAX_Z ? { v: r4(l) } : { bad: l > MAX_Z ? `${r4(l)} mm: longer than the lathe` : 'The taper is shorter than 0.01 mm' }; }
  const d = s * (v.far - v.near); if (!(d > EPS)) return { bad: out ? `The big end Ø must be more than the small end Ø` : `The small end Ø must be less than the big end Ø` };
  const q = d / v.len; return q > 1e-4 && q <= 12 ? { v: q } : { bad: q > 12 ? 'This angle is not possible' : 'The angle is too small' };
}

// S with the fourth number worked out; S.bad = a sentence when it cannot be, S.miss = how many numbers are still to give (more than one: nothing is worked out)
export function solve(S, out) {
  const v = { ...S.v }, miss = KEYS.filter((k) => !have(v[k]));
  if (miss.length > 1) return { ...S, v, calc: null, bad: '', miss: miss.length };
  const c = miss.length === 1 ? miss[0] : S.calc && KEYS.includes(S.calc) ? S.calc : oldest(S), o = work(v, c, out);
  if (!o.bad) v[c] = o.v;
  return { ...S, v, calc: c, bad: o.bad || '', miss: 0 };
}
// the number that was set the longest ago is the one that follows when none is marked
const oldest = (S) => KEYS.slice().sort((a, b) => S.age[a] - S.age[b] || KEYS.indexOf(a) - KEYS.indexOf(b))[0];

// a number is set (typed or pulled): it stays; when all four are there, the calc one follows, and when the calc one is set, the one set longest ago takes over
export function edit(S, k, x, out) {
  const v = { ...S.v }, age = { ...S.age }, tick = S.tick + 1, all = given(S).length === 4; v[k] = x; age[k] = tick; let calc = S.calc;
  if (all && calc === k) calc = KEYS.filter((q) => q !== k).sort((a, b) => age[a] - age[b] || KEYS.indexOf(a) - KEYS.indexOf(b))[0];
  else if (!all) calc = null;
  const T = { v, age, tick, calc }, miss = KEYS.filter((q) => !have(v[q]));
  if (miss.length === 1) T.calc = miss[0]; else if (miss.length === 0 && !T.calc) T.calc = oldest(T);
  return solve(T, out);
}
// "this one follows": k is worked out from the others, the one that was calc before keeps its value as a given number
export function followOf(S, k, out) {
  if (given(S).length < 4 || S.calc === k) return solve(S, out);
  return solve({ ...S, calc: k, age: { ...S.age, [S.calc]: S.tick + 1 }, tick: S.tick + 1 }, out);
}
// the part of S that the number k pulls from: false = it follows (calc) and cannot be pulled
export const pullable = (S, k) => have(S.v[k]) && S.calc !== k;

export const deg = (ratio) => halfAngle(ratio);
export const ratioOfDeg = (a) => 2 * Math.tan(a * Math.PI / 180);

// Does it fit? ctx = { bar (Ø of the bar at the start, 0 = not known), room (mm from the start Z to the chuck limit, null = no limit set) }
export function fit(S, out, { bar = 0, room = null } = {}) {
  const v = S.v; if (!have(v.near) || !have(v.far) || !have(v.len)) return '';
  const big = Math.max(v.near, v.far); if (out && bar > 0 && big > bar + 1e-6) return `The ${nm(out, 'far')} Ø${r4(big)} is more than the bar, Ø${r4(bar)}`;
  if (v.len > MAX_Z + 1e-6) return `${r4(v.len)} mm is longer than the lathe`;
  if (room !== null && v.len > room + 1e-6) return `Does not fit: ${r4(v.len - room)} mm too long for the chuck limit`;
  return '';
}

// ---------------------------------------------------------------- on the drawing
// The sizes of the taper as PartView wants them: one tag for each of the four numbers (a number that is not there yet is an empty tag), the start Z and the bar.
// ctx = { zs, f0 (the face), bar (Ø of the bar, 0 = not known), R (radius of the drawing), keys: { zs, bar } the ids of the two stops, lock }
export function dimsOf(S, out, { zs, f0 = 0, bar = 0, R = 10, keys = { zs: 'zr', bar: 'xo' }, lock = false }) {
  const v = S.v, N = NAMES(out), st = (k) => (lock ? 'read' : have(v[k]) ? 'set' : 'empty'), z0 = zs ?? f0, z1 = have(v.len) ? z0 + v.len : null, D = [];
  const lab = (k) => N[k] + (S.calc === k ? ' · calc' : '');
  D.push({ id: 'near', type: 'dia', z: Math.max(f0, z0), r: have(v.near) ? v.near / 2 : R * 0.45, label: lab('near'), value: have(v.near) ? num(v.near) : null, state: st('near') });
  D.push({ id: 'far', type: 'dia', z: Math.max(f0, z1 ?? z0 + Math.max(8, R)), r: have(v.far) ? v.far / 2 : R * 0.8, label: lab('far'), value: have(v.far) ? num(v.far) : null, state: st('far') });
  if (have(v.len)) D.push({ id: 'len', type: 'len', z0, z1, r: Math.max(have(v.near) ? v.near / 2 : 0, have(v.far) ? v.far / 2 : 0), label: lab('len'), value: num(v.len), state: st('len') });
  else D.push({ id: 'len', type: 'z', z: z0 + Math.max(8, R), label: lab('len'), value: null, state: st('len') });
  D.push({ id: 'ratio', type: 'angle', z: Math.max(f0, (z0 + (z1 ?? z0 + Math.max(8, R))) / 2), r: have(v.near) && have(v.far) ? (v.near + v.far) / 4 : R * 0.6, label: lab('ratio'), value: have(v.ratio) ? `${num(deg(v.ratio))}°` : null, state: st('ratio') });
  D.push({ id: keys.bar, type: 'dia', z: Math.max(f0, z0) + 0.5, r: bar > 0 ? bar / 2 : R, label: out ? 'bar Ø' : 'hole Ø', value: bar > 0 ? num(bar) : null, state: lock ? 'read' : bar > 0 ? 'set' : 'empty' });
  D.push({ id: keys.zs, type: 'z', z: z0, label: 'start Z', value: zs === null || zs === undefined ? null : num(zs), state: lock ? 'read' : zs === null || zs === undefined ? 'empty' : 'set' });
  return D;
}
