// Taps and dies in the tailstock: thread sizes, the hole or bar they need, the outside Ø of round dies, a speed for the material, and
// the turns of a cycle "forward a little, back a little". Pure functions, no DOM: Lathe, Tools, Part, Check and the drawings use them.
//
// Round dies: outside Ø and thickness by EN 22568 (ISO 2568, before DIN 223). M3 to M12 read in the RUKO table (ruko.de, round die M
// DIN EN 22568), M10x1 30 x 11 and M12x1 38 x 10 in the Fabory list; the other fine ones follow the same rows of the standard.
// Drill: DIN 336. There are also dies of one Ø for all sizes (RUKO 25 x 9): the Ø of a die can be changed in Tools.
export const THREADS = [
  ['M3', 3, 0.5, 2.5, 20, 5], ['M4', 4, 0.7, 3.3, 20, 5], ['M5', 5, 0.8, 4.2, 20, 7], ['M6', 6, 1, 5, 20, 7], ['M8', 8, 1.25, 6.8, 25, 9], ['M10', 10, 1.5, 8.5, 30, 11], ['M12', 12, 1.75, 10.2, 38, 14],
  ['M6×0.75', 6, 0.75, 5.2, 20, 7], ['M8×0.75', 8, 0.75, 7.2, 25, 9], ['M8×1', 8, 1, 7, 25, 9], ['M10×1', 10, 1, 9, 30, 11], ['M10×1.25', 10, 1.25, 8.8, 30, 11], ['M12×1', 12, 1, 11, 38, 10], ['M12×1.25', 12, 1.25, 10.8, 38, 10], ['M12×1.5', 12, 1.5, 10.5, 38, 10],
].map(([label, d, pitch, drill, od, h]) => ({ label, d, pitch, drill, od, h, fine: label.includes('×') }));
const near = (a, b, e = 2e-3) => Math.abs(a - b) < e, f = (v) => String(Math.round(v * 1000) / 1000);
export const threadOf = (d, pitch) => THREADS.find((t) => near(t.d, d) && near(t.pitch, pitch)) || null;
export const labelOf = (d, pitch) => (threadOf(d, pitch) || {}).label || `M${f(d)}×${f(pitch)}`;
export const drillFor = (d, pitch) => (threadOf(d, pitch) || {}).drill ?? Math.round((d - pitch) * 10) / 10;
// the bar before the die: 0.1 pitch under the nominal Ø (the same rule as for a thread that is cut with a tool), in steps of 0.1, a half
// goes down: a die on a thick bar tears the thread
export const barFor = (d, pitch) => Math.round((d - 0.1 * pitch) * 10 - 0.001) / 10;
export const dieSize = (d, pitch) => { const t = threadOf(d, pitch); if (t) return { od: t.od, h: t.h }; return d <= 2.5 ? { od: 16, h: 5 } : d <= 4 ? { od: 20, h: 5 } : d <= 6 ? { od: 20, h: 7 } : d <= 9 ? { od: 25, h: 9 } : d <= 11 ? { od: 30, h: 11 } : d <= 15 ? { od: 38, h: pitch < 2 ? 10 : 14 } : { od: 45, h: pitch < 2 ? 14 : 18 }; };
export const DIE_OD = [16, 20, 25, 30, 38, 45];

export const isTapDie = (t) => !!t && (t.kind === 'tap' || t.kind === 'die');
// a new tool for the tailstock from a thread
export function tapTool(kind, d, pitch, { left = false } = {}) {
  const base = { slot: 'tail', kind, name: `${kind === 'die' ? 'Die' : 'Tap'} ${labelOf(d, pitch)}${left ? ' left' : ''}`, material: 'hss', d, pitch, ...(left ? { left: true } : {}) };
  return kind === 'die' ? { ...base, ...dieSize(d, pitch), len: 60, out: 45 } : { ...base, len: Math.round(3.5 * d), out: Math.round(3 * d + 36) };
}

// ---------------------------------------------------------------- speed and turns
export const TAP_RPM = [10, 200], TURNS = { fwd: 2, back: 0.5 };
const VC = { P: 1.5, M: 0.9, K: 1.5, N: 2.5, O: 3 };                    // m/min, by hand feed with oil; hard steel slower
export function tapRpm(d, material = null) {
  const hard = material && parseFloat(material.hardness) >= 250 ? 0.7 : 1, vc = (material ? VC[material.iso] || 1.5 : 1.5) * hard;
  return Math.max(TAP_RPM[0], Math.min(TAP_RPM[1], Math.round(1000 * vc / Math.PI / Math.max(1, d) / 5) * 5));
}
export const turnsFor = (len, pitch) => (len > 0 && pitch ? Math.round(100 * len / Math.abs(pitch)) / 100 : null);
// seconds: forward P, back Q until the net turns are there, then out to -2
export function tapSeconds({ fwd = 2, back = 0.5, turns = 0, rpm = 60 }) {
  if (!(turns > 0) || !(fwd > back)) return 0; const steps = Math.max(0, Math.ceil((turns - fwd) / (fwd - back) - 1e-9)), all = turns + 2 * steps * back + turns + 2;
  return 60 * all / Math.max(1, rpm) + 0.4 * (2 * steps + 2);          // and a little for every reversal
}
export const g84 = ({ fwd, back, turns, rpm, left }) => `G84.1 P${f(fwd)} Q${f(back)} R${f(turns)} S${Math.round(rpm)}${left ? ' K-1' : ''}`;
