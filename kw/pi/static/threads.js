// Quick picks: feeds and threads. Same table as kwPicks[] in h5/kw_ui.cpp (test/nextion.test.mjs and test/fw.test.mjs compare them).
// [label, sub, pitch or feed in mm/rev, thread diameter in mm (0 = feed)]
export const PICKS = [
  ['0.03', 'fine finish', 0.03, 0.0], ['0.05', 'finish', 0.05, 0.0], ['0.08', 'finish', 0.08, 0.0], ['0.10', 'general', 0.1, 0.0],
  ['0.12', 'general', 0.12, 0.0], ['0.15', 'roughing', 0.15, 0.0], ['0.18', 'roughing', 0.18, 0.0], ['0.20', 'roughing', 0.2, 0.0],
  ['0.25', 'heavy', 0.25, 0.0], ['0.30', 'heavy', 0.3, 0.0], ['0.40', 'soft metals', 0.4, 0.0], ['0.50', 'plastics', 0.5, 0.0],
  ['M3', '0.5', 0.5, 3.0], ['M4', '0.7', 0.7, 4.0], ['M5', '0.8', 0.8, 5.0], ['M6', '1.0', 1.0, 6.0],
  ['M8', '1.25', 1.25, 8.0], ['M10', '1.5', 1.5, 10.0], ['M12', '1.75', 1.75, 12.0], ['M16', '2.0', 2.0, 16.0],
  ['M20', '2.5', 2.5, 20.0], ['M24', '3.0', 3.0, 24.0], ['M8x1', 'fine', 1.0, 8.0], ['M10x1', 'fine', 1.0, 10.0],
  ['M10x1.25', 'fine', 1.25, 10.0], ['M12x1.5', 'fine', 1.5, 12.0], ['M16x1.5', 'fine', 1.5, 16.0], ['M20x1.5', 'fine', 1.5, 20.0],
  ['1/4-20', 'UNC', 1.27, 6.35], ['5/16-18', 'UNC', 1.4111, 7.9375], ['3/8-16', 'UNC', 1.5875, 9.525], ['1/2-13', 'UNC', 1.9538, 12.7],
  ['1/4-28', 'UNF', 0.9071, 6.35], ['5/16-24', 'UNF', 1.0583, 7.9375], ['3/8-24', 'UNF', 1.0583, 9.525], ['1/2-20', 'UNF', 1.27, 12.7],
  ['5/8-11', 'UNC', 2.3091, 15.875], ['3/4-10', 'UNC', 2.54, 19.05], ['G1/8', '28 TPI', 0.9071, 9.728], ['G1/4', '19 TPI', 1.3368, 13.157],
  ['G3/8', '19 TPI', 1.3368, 16.662], ['G1/2', '14 TPI', 1.8143, 20.955], ['G3/4', '14 TPI', 1.8143, 26.441], ['G1', '11 TPI', 2.3091, 33.249],
].map(([label, sub, pitch, dia], i) => ({ i, label, sub, pitch, dia }));
export const FEEDS = PICKS.slice(0, 12), METRIC = PICKS.slice(12, 28), INCH = PICKS.slice(28, 44);

const r4 = (v) => Math.round(v * 10000) / 10000;
const isG = (p) => p.label[0] === 'G';
const du = (v) => Math.round(v * 1e4);                  // the firmware counts in 0.1 um and rounds the same way
// bolt: bottom of the thread. sharp = 60 degree insert with a sharp tip (R0.05): it has to go deeper than a full form insert
export const rootDia = (p, sharp = false) => (du(p.dia) - Math.trunc(sharp ? 2 * (du(p.pitch) * 0.7578 - 500) + 0.5 : du(p.pitch) * (isG(p) ? 1.280654 : 1.226869) + 0.5)) / 1e4;
export const boreDia = (p) => (du(p.dia) - Math.trunc(du(p.pitch) * (isG(p) ? 1.280654 : 1.082532) + 0.5)) / 1e4;   // nut: hole before threading
export const tipDia = (p, sharp = false) => (sharp ? (du(boreDia(p)) + Math.trunc(2 * (du(p.pitch) * 0.6495 - 500) + 0.5)) / 1e4 : p.dia);   // nut: Ø the tip reaches
export const threadPasses = (p) => Math.max(5, Math.trunc((du(p.dia) - du(rootDia(p, true))) / 2 / 1000) + 2);   // 0.1 mm on average, the last about 0.05

// The pass law of modeTurn() (kwPassLeft in h5/kw_glue.h): part of the depth that is left after pass p of n. depth, finish: radius, mm
export function passLeft(mode, p, n, depth, finish) {
  if (p <= 0) return 1;
  if (p >= n) return 0;
  if (mode === 7) return Math.pow(1 - p / n, 1.25);
  if (mode !== 6 && finish > 0 && depth > 2 * finish) return 1 - p / (n - 1) * (1 - finish / depth);
  return 1 - p / n;
}
// depth (radius, mm from the start Ø or the start Z) after each pass: [1st, 2nd ... last = depth]
export const passDepths = (mode, passes, depth, finish = 0) => Array.from({ length: Math.max(1, passes) }, (_, i) => r4(depth * (1 - passLeft(mode, i + 1, passes, depth, finish))));
// TAPER "from a bar": so many first passes are straight cylinders, each up to the place where the taper (with the allowance) has that Ø
export const stairPasses = (passes, depth, finish) => Math.max(0, passes - (finish > 0 && depth > 2 * finish ? 2 : 1));

// H5 stops in display coordinates: zr / zl = Z right / left, xo / xi = X- (outside) / X+ (toward the centre).
export const MODE = { FEED: 0, XFEED: 1, ASYNC: 2, TAPER: 3, TURN: 4, FACE: 5, CUT: 6, THREAD: 7, ELLIPSE: 8, PROGRAM: 9, Y: 10, JOYSTICK: 11, SLOT: 12 };
export const passMode = (m) => [3, 4, 5, 6, 7, 8, 12].includes(m);
// roles of the stops in the cycle, like kwCycleFields() in the firmware: [Z start, Z end, X start, X end]
export function cycleFields(mode, pitch, aux) {
  const fwd = pitch >= 0 || mode === 3;     // a taper always goes from the tailstock to the chuck
  let zs, xs;
  if (mode === 5) { xs = fwd ? 'xo' : 'xi'; zs = aux ? 'zr' : 'zl'; }
  else if (mode === 6) { xs = fwd ? 'xo' : 'xi'; zs = 'zr'; }
  else { zs = fwd ? 'zr' : 'zl'; xs = aux ? 'xo' : 'xi'; }
  return [zs, zs === 'zr' ? 'zl' : 'zr', xs, xs === 'xo' ? 'xi' : 'xo'];
}

// The cut line of a taper pass: from Ø x at start Z along the taper, until end Z or until it runs out at the start Ø.
// sizes as radii with the machine sign (x < 0), outside: thick end at the chuck; inside: wide end at the mouth
export function taperEnd(zs, ze, xs, x, ratio, aux) {
  const dir = aux ? -1 : 1, x1 = x + dir * ratio / 2 * (ze - zs);
  return dir * (x1 - xs) > 0 ? { x: xs, z: zs + Math.abs(xs - x) / (ratio / 2), out: true } : { x: x1, z: ze, out: false };
}

// length of a taper from Ø a (at start Z) to Ø b, 0 = impossible
export const taperLen = (a, b, ratio, aux) => Math.max(0, (aux ? b - a : a - b) / ratio);

// ready tapers: change of diameter per mm of length (kwTapers in h5/kw_ui.cpp)
export const TAPERS = [
  ['MT1', 'Morse 1', 1 / 20.047], ['MT2', 'Morse 2', 1 / 20.020], ['MT3', 'Morse 3', 1 / 19.922], ['MT4', 'Morse 4', 1 / 19.254], ['MT5', 'Morse 5', 1 / 19.002], ['7 : 24', 'ISO / SK', 7 / 24],
  ['1 : 10', 'keyless', 0.1], ['1 : 16', 'pipe R, NPT', 1 / 16], ['1 : 20', 'metric', 0.05], ['15°', 'half angle', 0.5358984], ['30°', 'half angle', 1.1547005], ['45°', 'half angle', 2],
].map(([label, sub, ratio]) => ({ label, sub, ratio }));
export const halfAngle = (ratio) => Math.atan(ratio / 2) * 180 / Math.PI;
export const ratioOf = { half: (a) => 2 * Math.tan(a * Math.PI / 180), full: (a) => 2 * Math.tan(a * Math.PI / 360), n: (n) => 1 / n };
export const taperName = (ratio) => { const e = Math.round(ratio * 1e5), i = TAPERS.findIndex((t) => Math.abs(Math.round(t.ratio * 1e5) - e) <= 1); return i >= 0 ? TAPERS[i].label + (i >= 9 ? ' chamfer' : '') : e > 0 ? `1 : ${(1e5 / e).toFixed(2)}` : 'none'; };
// Ø of the bar (0.1 pitch under the nominal) or of the hole before the thread is cut (kwThreadPrepDu)
export const prepDia = (p, ext) => (ext ? (du(p.dia) - Math.trunc((du(p.pitch) + 5) / 10)) / 1e4 : boreDia(p));

// Sizes must make sense (kwTryStop in the firmware): the outer Ø is larger than the inner one, Z at the chuck side larger than Z at
// the tailstock side, Ø up to the swing. v: ELS position (X radius with sign, Z). get(k): the other sizes.
export const MAX_DIA = 250, MAX_Z = 600;
export const OTHER = { zr: 'zl', zl: 'zr', xo: 'xi', xi: 'xo' };
export const pairOk = (k, v, o) => (k === 'zl' || k === 'xi' ? v > o : v < o);   // X is negative on the operator's side and grows to the centre
// null = fine, { clear } = an old end size is in the way of a new start: drop it, { error } = refuse
export function checkSize(k, v, get, mode, pitch, aux, name = (q) => q) {
  if (k[0] === 'x' ? Math.abs(v) > MAX_DIA / 2 : Math.abs(v) > MAX_Z) return { error: k[0] === 'x' ? 'Ø 250 is the maximum' : 'Z is outside the lathe' };
  if (k[0] === 'x' && v > (k === 'xo' ? 0 : 2)) return { error: 'X is past the centre. Set X first: Measured Ø' };
  const o = get(OTHER[k]);
  if (o === null || o === undefined || pairOk(k, v, o)) return null;
  const ro = cycleFields(mode, pitch, aux), start = passMode(mode) ? ro[0] === k || ro[2] === k : k === 'zr' || k === 'xo';
  return start ? { clear: OTHER[k] } : { error: `${name(k)}: ${k === 'zl' || k === 'xo' ? 'more' : 'less'} than ${name(OTHER[k])}` };
}

// ---- TAP / DIE from the tailstock. Hole for a tap: Ø minus the pitch, 0.1 steps (M8 = 6.8, M12 = 10.2); bar for a die: 0.1 pitch under, a half goes down (M3 = 2.9)
export const tapDrill = (p) => (isG(p) ? Math.round((p.dia - p.pitch) * 10 - 0.001) / 10 : Math.round((p.dia - p.pitch) * 10 - (p.dia === 12 ? 0.001 : -0.001)) / 10);
export const dieBar = (p) => Math.floor((Math.round(p.dia * 1e4) - Math.trunc(Math.round(p.pitch * 1e4) / 10) + 499) / 1000) / 10;
export const tapRpm = (dia) => Math.max(10, Math.min(200, Math.round(480 / dia / 5) * 5));      // about 1.5 m/min, the same in the firmware
