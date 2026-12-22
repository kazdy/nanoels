// Quick picks: feeds and threads. Same table as kwPicks[] in h5/kw_ui.cpp (test/threads.test.mjs compares them).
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
export const rootDia = (p) => r4(p.dia - p.pitch * (isG(p) ? 1.280654 : 1.226869));   // bolt: bottom of the thread
export const boreDia = (p) => r4(p.dia - p.pitch * (isG(p) ? 1.280654 : 1.082532));   // nut: hole before threading
export const threadPasses = (p) => Math.max(5, Math.floor((p.dia - rootDia(p)) / 2 / 0.1) + 3);   // light lathe

// H5 stops in display coordinates: zr / zl = Z right / left, xo / xi = X- (outside) / X+ (toward the centre).
export const MODE = { FEED: 0, XFEED: 1, ASYNC: 2, TAPER: 3, TURN: 4, FACE: 5, CUT: 6, THREAD: 7, ELLIPSE: 8, PROGRAM: 9, Y: 10, JOYSTICK: 11, SLOT: 12 };
export const passMode = (m) => [4, 5, 6, 7, 8, 12].includes(m);
// roles of the stops in the cycle, like kwCycleFields() in the firmware: [Z start, Z end, X start, X end]
export function cycleFields(mode, pitch, aux) {
  const fwd = pitch >= 0;
  let zs, xs;
  if (mode === 5) { xs = fwd ? 'xo' : 'xi'; zs = aux ? 'zr' : 'zl'; }
  else if (mode === 6) { xs = fwd ? 'xo' : 'xi'; zs = 'zr'; }
  else { zs = fwd ? 'zr' : 'zl'; xs = aux ? 'xo' : 'xi'; }
  return [zs, zs === 'zr' ? 'zl' : 'zr', xs, xs === 'xo' ? 'xi' : 'xo'];
}
