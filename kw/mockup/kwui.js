// The Nextion of the mockup: the same screens as h5/kw_ui.cpp draws, as Nextion commands (fill / line / cirs / xstr), with the same
// touch codes. The part between the marks is generated from kw_ui.cpp by kw/mockup/port.py; by hand are only: number formatting,
// touch, the H5 status -> state adapter and the canvas that paints the commands. kw/pi/test/nextion.test.mjs compares every screen.

import { PICKS, passMode, cycleFields, TAPERS, halfAngle, prepDia } from 'kw/threads.js';

export const K = { LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, MEASURE: 77, REVERSE: 82, BACKSPACE: 28, X: 88, Z: 90 };
export const KW = { NUM_CANCEL: 301, UI_CLASSIC: 302, GUIDE_CLEAR: 304, FIELD_SET: 310, FIELD_HERE: 320, FIELD_CLEAR: 330, SIDE: 340, DOT: 341, NEWPART: 342, SPRING: 343, DEEPER: 344, INSERT: 345, PREP: 346, ZIS: 347, MEASURED: 348, FINISH: 349, TAPER_HALF: 350, LIM_CHUCK: 370, LIM_CLEAR: 375, TAPER_STEPS: 378, LIM_OK: 379, CUTOFF: 380, BLADE: 381, PARTLEN: 382, PECK: 383, EDGE: 384, TAPER: 385, THEME: 397, PICK: 400, PROG: 600 };

const labs = Math.abs, lround = (v) => Math.sign(v) * Math.round(Math.abs(v)), atan = Math.atan, pow = Math.pow;
// %.nf of C: an exact tie goes to the even digit, toFixed() rounds it up
function fixed(v, d) {
  const p = 10 ** d, x = Math.abs(v) * p, f = Math.floor(x);
  if (x - f === 0.5 && Number.isInteger(Math.abs(v) * 2 ** 20)) return (Math.sign(v) * (f % 2 ? f + 1 : f) / p).toFixed(d);
  return v.toFixed(d);
}
function F(f, ...a) {
  let i = 0;
  return f.replace(/%(0?)(\d*)(?:\.(\d+))?l?([dusf%])/g, (m, z, w, d, t) => {
    if (t === '%') return '%';
    const v = a[i++], s = t === 's' ? String(v ?? '') : t === 'f' ? fixed(v, +d) : String(Math.trunc(Number(v)));
    return z ? s.padStart(+w, '0') : s;
  });
}
const kwPicks = PICKS.map((p) => ({ label: p.label, sub: p.sub, du: Math.round(p.pitch * 1e4), diaDu: Math.round(p.dia * 1e4), p }));
const kwThreadPrepDu = (q, ext) => Math.round(prepDia(q.p, ext) * 1e4);
const kwPassMode = passMode, FN = { zr: 1, zl: 2, xo: 3, xi: 4 };
const cyc = (s) => cycleFields(s.mode, s.duprDu, s.aux).map((k) => FN[k]);
const taperAngle = (e5) => `${fixed(halfAngle(e5 / 1e5), 3)}°`;
const taperName = (e5) => { const i = TAPERS.findIndex((t) => Math.abs(lround(t.ratio * 1e5) - e5) <= 1); return i >= 0 ? TAPERS[i].label + (i >= 9 ? ' angle' : '') : e5 > 0 ? `1 : ${fixed(1e5 / e5, 2)}` : 'none'; };
export const kwModeName = (m) => MODE_NAMES[m] ?? '?';
const kwModeHint = (m) => MODE_HINTS[m] ?? '';

// >>> from h5/kw_ui.cpp by port.py, do not edit by hand
const KW_F_S = 0, KW_F_M = 1, KW_F_L = 2, KW_F_XL = 3, KW_F_XXL = 4, KW_NUM_CANCEL = 301, KW_UI_CLASSIC = 302, KW_XDIA_TOGGLE = 303, KW_GUIDE_CLEAR = 304, KW_FIELD_SET = 310, KW_FIELD_HERE = 320, KW_FIELD_CLEAR = 330, KW_NEWPART = 342, KW_SPRING = 343, KW_DEEPER = 344, KW_INSERT = 345, KW_MEASURED = 348, KW_FINISH = 349, KW_PREP = 346, KW_ZIS = 347, KW_PROG = 600, KW_SIDE = 340, KW_DOT = 341, KW_TAPER_HALF = 350, KW_TAPER_FULL = 351, KW_TAPER_RATIO = 352, KW_LIM_CHUCK = 370, KW_LIM_TAIL = 371, KW_LIM_XOUT = 372, KW_LIM_CLEAR = 375, KW_TAPER_STEPS = 378, KW_LIM_OK = 379, KW_CUTOFF = 380, KW_BLADE = 381, KW_PARTLEN = 382, KW_PECK = 383, KW_EDGE = 384, KW_TAPER = 385, KW_THEME = 397, KW_PICK = 400, KW_P_INFO = 0, KW_P_ASK = 1, KW_P_WARN = 2, KW_P_ALARM = 3, KW_P_PI = 4, KW_CTX_PITCH = 0, KW_CTX_PASSES = 1, KW_CTX_STARTS = 2, KW_CTX_DIRECTION = 3, KW_CTX_PROGRAM = 4, KW_CTX_NONE = 5, KW_FD_NONE = 0, KW_FD_ZR = 1, KW_FD_ZL = 2, KW_FD_XOUT = 3, KW_FD_XIN = 4, KW_FD_PASSES = 5, KW_FD_FEED = 6, KW_FD_START = 7, KW_FD_THREAD = 8, KW_FD_THICK = 9, KW_FD_RATIO = 10, KW_FD_MEAS = 11, KW_FD_ZIS = 12, KW_FD_BLADE = 71, KW_FD_PARTLEN = 72, KW_FD_PECK = 73, KW_PICK_FEEDS = 12, KW_PICK_METRIC = 16, KW_PICK_INCH = 16, KW_PICK_COUNT = 44, KW_TAPER_COUNT = 12, K_LEFT = 21, K_RIGHT = 22, K_UP = 23, K_DOWN = 24, K_MINUS = 60, K_PLUS = 95, K_ON = 30, K_OFF = 27, K_STOPL = 65, K_STOPR = 68, K_STOPU = 87, K_STOPD = 83, K_MULTISTART = 84, K_STEP = 64, K_MEASURE = 77, K_REVERSE = 82, K_DIAMETER = 79, K_0 = 48, K_BACKSPACE = 28, K_X = 88, K_Z = 90, K_X_ENA = 67, K_Z_ENA = 81, K_MODE_GEARS = 97, K_MODE_TURN = 98, K_MODE_FACE = 99, K_MODE_CONE = 100, K_MODE_CUT = 101, K_MODE_THREAD = 102, K_MODE_ASYNC = 103, K_MODE_ELLIPSE = 104, K_MODE_GCODE = 105, K_MODE_Y = 106, K_MODE_JOYSTICK = 108, K_MODE_XGEAR = 109, K_MODE_SLOT = 110, U_MAIN = 1001, U_MODES = 1002, U_SETTINGS = 1003, U_AXIS_X = 1004, U_AXIS_Z = 1005, U_PICK = 1006, U_TAB_METRIC = 1007, U_TAB_INCH = 1008, U_PICK_HAND = 1009, U_DRO = 1010, U_TAPER = 1011, U_PROGS = 1012, U_PROG_PREV = 1013, U_PROG_NEXT = 1014, U_MORE = 1015, U_BORE = 1016, U_CHAMFER = 1017, U_CHAMFER45 = 1018, U_SKIP = 1019, U_ZERO_Z = 1020, U_LIMITS = 1021, U_LIM_AGAIN = 1022, U_LIM_STEP = 1023, U_FIELD = 1100, MODES = 1, NUM = 2, AXIS_X = 3, AXIS_Z = 4, SETTINGS = 5, PICK = 6, FIELD = 7, TAPER = 8, PROGS = 9, LIMITS = 10, MAIN = 0, ST_SET = 0, ST_ASK = 1, ST_TYPED = 2, ST_READ = 3, ST_LIVE = 4, ST_CHOSEN = 5, ST_WARN = 6;
const C = (rgb) => ((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));
const DARK = { bg: C(0x080C10), well: C(0x101418), touch: C(0x293442), press: C(0x4A5D73), line: C(0x4A5563), txt: C(0xF7FBFF), lab: C(0xADB6C6), unset: C(0x8B949E), act: C(0x1065E7), ask: C(0x52AEFF), askbg: C(0x103052), go: C(0x18793A), warn: C(0xF7AE18), onwarn: C(0x080C10), stop: C(0xCE2829), on: C(0xFFFFFF), steel: [C(0x7FB2E5), C(0x6A98C5), C(0x5680A8), C(0x41668A), C(0x2C4C6B)], cut: C(0xBDD5EC), cutLine: C(0x5680A8), fin: C(0x58E0A0), chuck: C(0x42515A), hold: C(0x63717B), tool: C(0xFFD35C), danger: C(0xE5534B) };
const LIGHT = { bg: C(0xDEE3E7), well: C(0xF7FBFF), touch: C(0xFFFFFF), press: C(0xB5C3D6), line: C(0x8C96A5), txt: C(0x080C10), lab: C(0x42515A), unset: C(0x63717B), act: C(0x1059CE), ask: C(0x1059CE), askbg: C(0xCEE3FF), go: C(0x18713A), warn: C(0xF7AE18), onwarn: C(0x080C10), stop: C(0xBD2429), on: C(0xFFFFFF), steel: [C(0x7FB2E5), C(0x6A98C5), C(0x5680A8), C(0x41668A), C(0x2C4C6B)], cut: C(0xBDD5EC), cutLine: C(0x5680A8), fin: C(0x2FA86C), chuck: C(0x63717B), hold: C(0x8C96A5), tool: C(0xD89A00), danger: C(0xCE2829) };
let P = DARK;
const W = 800, H = 480, M = 8;
const BY = 72, RX = 416, RW = 376, CY = 296, CH = 76, AY = 380, AH = 92;
const CL = 90, RO = 210, FACE = 322, SKR = 408, SKB = 288;
const LY = 88, LS = 98, LH = 90;
const EX = 396, EW = 396;
const FH = [26, 34, 46, 68, 92];
const FE = [222, 290, 393, 580, 785];
const ADV = [230, 254, 320, 537, 500, 636, 562, 168, 319, 321, 443, 485, 223, 309, 278, 350, 500, 500, 500, 500, 500, 500, 500, 500,
  500, 500, 255, 230, 446, 492, 457, 436, 768, 588, 554, 569, 568, 494, 479, 588, 617, 261, 487, 550, 477, 757, 616, 603, 562, 603, 543, 530, 533, 567,
  570, 755, 556, 535, 527, 257, 376, 257, 382, 402, 321, 475, 494, 461, 496, 474, 322, 499, 488, 242, 236, 465, 242, 747, 489, 500, 494, 499, 319, 455,
  302, 488, 439, 641, 446, 432, 446, 302, 249, 302, 572];
const MODE_NAMES = ['FEED', 'FEED X', 'ASYNC', 'TAPER', 'TURN', 'FACE',
                                   'GROOVE', 'THREAD', 'ELLIPSE', 'PROGRAM', 'Y AXIS', 'JOYSTICK', 'SLOT'];
const MODE_HINTS = ['along Z', 'across, in X', 'without spindle', 'cone, Morse', 'outside Ø', 'flat end',
                                   'or part off', 'M, UN or G', 'ellipse, ball', 'G-code', 'dividing head', 'joystick feed',
                                   'keyway, by hand'];
const ICO = [
  [[0, 0, 42, 34, 1], [20, 22, 22, 12, 2], [46, 24, 10, 14, 3], [0, 0, 0, 0, 0]],                                            
  [[0, 0, 42, 40, 1], [8, 0, 34, 14, 4], [20, 14, 22, 10, 2], [44, 4, 16, 6, 3], [38, 4, 6, 12, 3], [0, 0, 0, 0, 0]],         
  [[0, 0, 42, 34, 1], [32, 0, 10, 34, 2], [44, 28, 10, 14, 3], [0, 0, 0, 0, 0]],                                             
  [[0, 0, 54, 30, 1], [24, 16, 10, 14, 4], [26, 18, 6, 26, 3], [0, 0, 0, 0, 0]],                                             
  [[0, 0, 24, 34, 1], [33, 0, 21, 34, 2], [25, 4, 7, 40, 3], [0, 0, 0, 0, 0]],                                               
  [[0, 0, 46, 26, 1], [12, 26, 5, 6, 1], [21, 26, 5, 6, 1], [30, 26, 5, 6, 1], [39, 26, 5, 6, 1], [48, 34, 8, 10, 3]],       
  [[0, 0, 18, 34, 1], [18, 0, 9, 28, 1], [27, 0, 9, 22, 1], [36, 0, 9, 16, 1], [45, 0, 9, 10, 1], [40, 26, 10, 14, 3]],      
  [[0, 0, 40, 34, 1], [40, 0, 4, 30, 1], [44, 0, 4, 26, 1], [48, 0, 4, 22, 1], [50, 32, 10, 12, 3], [0, 0, 0, 0, 0]],        
  [[0, 0, 54, 24, 1], [14, 34, 34, 4, 3], [10, 32, 6, 8, 3], [0, 0, 0, 0, 0]],                                               
  [[0, 0, 40, 34, 1], [49, 10, 4, 28, 3], [47, 6, 8, 6, 3], [0, 0, 0, 0, 0]],                                                
  [[0, 2, 40, 5, 2], [0, 13, 52, 5, 2], [0, 24, 32, 5, 2], [0, 35, 46, 5, 2], [0, 0, 0, 0, 0]],                              
  [[4, 16, 10, 10, 2], [24, 16, 10, 10, 2], [44, 16, 10, 10, 2], [0, 0, 0, 0, 0]],                                           
].map((r) => r.map(([x, y, w, h, c]) => ({ x, y, w, h, c })));
const kwTapers = TAPERS.map((t, i) => ({ ...t, sub: ['Morse 1', 'Morse 2', 'Morse 3', 'Morse 4', 'Morse 5', 'ISO / SK', 'keyless', 'NPT, R', 'metric', 'half', 'half', 'chamfer'][i] }));
const WIDE = { 'Ø': 602, '°': 382, '·': 266, '×': 470, '−': 491 };
function glyphW(c, font) { const o = c.charCodeAt(0); return idiv((o >= 32 && o < 127 ? ADV[o - 32] : WIDE[c] ?? 500) * FE[font] + 5000, 10000); }
export function kwTextW(font, t) { let s = 0; for (const c of t) s += glyphW(c, font); return s; }
function kwFieldName(s, f) {
  if (f === KW_FD_PASSES) return 'passes';
  if (f === KW_FD_THICK) return s.aux ? 'big end Ø' : 'small end Ø';
  if (f === KW_FD_MEAS) return 'measured Ø';
  if (f === KW_FD_ZIS) return 'Z is';
  if (f === KW_FD_BLADE) return 'blade width';
  if (f === KW_FD_PARTLEN) return 'part length';
  if (f === KW_FD_PECK) return 'peck every';
  if (f === KW_FD_FEED) return s.mode === 7 ? 'pitch' : 'feed';
  const gen = ['', 'start Z', 'end Z', 'start Ø', 'end Ø'];   // Z od konika do uchwytu, Ø od zewnatrz do osi
  if (f < 1 || f > 4) return '';
  if (s.mode < 3 || s.mode > 7) return gen[f];
  if (s.mode === 6 && (f <= 2 || (s.cutoff && f !== KW_FD_XOUT))) return gen[f];
  if (s.mode === 6 && s.cutoff) return 'bar Ø';
  let ro = [];
  ro = cyc(s);
  let k = 0;
  while (k < 4 && ro[k] !== f) k++;
  const size = ['start Z', 'end Z', 'start Ø', 'end Ø'];      // start = gdzie noz zaczyna, end = gdzie konczy
  const thrE = ['start Z', 'end Z', 'thread Ø', 'root Ø'];
  const thrI = ['start Z', 'end Z', 'hole Ø', 'thread Ø'];
  const tapE = ['start Z', 'end Z', 'bar Ø', 'small end Ø'];
  const tapI = ['start Z', 'end Z', 'hole Ø', 'big end Ø'];
  if (s.mode === 3) return (s.aux ? tapE : tapI)[k & 3];
  return (s.mode === 7 ? (s.aux ? thrE : thrI) : size)[k & 3];
}
const threadPicked = (s) => s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT && kwPicks[s.pick].du === labs(s.duprDu);
export function nextStep(s) {
  if (s.on || !kwPassMode(s.mode) || s.x.hasGuide || s.z.hasGuide) return { f: 0 };
  const ro = cyc(s), has = ro.map((f) => stopOf(s, f).has);
  if (s.mode === 6 && s.cutoff) return !has[2] ? { f: ro[2], n: 1, of: 4 } : s.bladeDu <= 0 ? { f: KW_FD_BLADE, n: 2, of: 4 } : s.partLenDu <= 0 ? { f: KW_FD_PARTLEN, n: 3, of: 4 } : !has[3] ? { f: ro[3], n: 4, of: 4 } : { f: 0 };
  if (s.mode === 6) return !has[2] ? { f: ro[2], n: 1, of: 2 } : !has[3] ? { f: ro[3], n: 2, of: 2 } : { f: 0 };
  if (s.mode === 7) {
    const tab = threadPicked(s), of = tab ? 3 : 5;
    if (!tab && labs(s.duprDu) < 2500) return { f: KW_FD_THREAD, n: 1, of: 3 };
    if (!has[2] || !has[3]) return { f: tab ? KW_FD_THREAD : has[2] ? ro[3] : ro[2], n: tab ? 1 : has[2] ? 3 : 2, of };
    return !has[0] ? { f: ro[0], n: of - 1, of } : !has[1] ? { f: ro[1], n: of, of } : { f: 0 };
  }
  if (s.mode === 3) return !s.ratioSet ? { f: KW_FD_RATIO, n: 1, of: 4 } : !has[0] || !has[2] ? { f: KW_FD_START, n: 2, of: 4 } : !has[3] ? { f: ro[3], n: 3, of: 4 } : !has[1] ? { f: KW_FD_THICK, n: 4, of: 4 } : { f: 0 };
  if (!has[0] || !has[2]) return { f: KW_FD_START, n: 1, of: 3 };
  const b = s.mode === 5 ? 3 : 1, c = s.mode === 5 ? 1 : 3;
  return !has[b] ? { f: ro[b], n: 2, of: 3 } : !has[c] ? { f: ro[c], n: 3, of: 3 } : { f: 0 };
}
function canMeasure(s) { return !s.on && s.done === 1 && (s.mode === 4 || (s.mode === 6 && !s.cutoff)); }
export function kwFmtLen(du, measure, decimals) {
  const b = measure === 0 ? fixed(du / 10000, decimals) : fixed(du / 254000, decimals + 1);
  return /^-0\.0+$/.test(b) ? b.slice(1) : b;
}
export function kwFmtPitch(du, measure) {
  let b = fixed(measure === 0 ? du / 10000 : du / 254000, measure === 0 ? 4 : 5);
  const dot = b.indexOf('.'), keep = measure === 0 ? 2 : 3;
  while (b.endsWith('0') && b.length - 1 - dot > keep) b = b.slice(0, -1);
  return b;
}
const enc = new TextEncoder();
function fnv(s) { let h = 2166136261; for (const c of enc.encode(s)) h = Math.imul(h ^ c, 16777619); return h >>> 0; }
const idiv = (a, b) => Math.trunc(a / b);
function stopOf(s, f) { const a = f <= 2 ? s.z : s.x, isA = f === KW_FD_ZL || f === KW_FD_XIN, has = isA ? a.hasStopA : a.hasStopB; return { has, du: has ? (isA ? a.stopADu : a.stopBDu) : 0 }; }
const upper = (t) => t.replace(/[a-z]/g, (c) => c.toUpperCase());
function clampi(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
const short1 = (t) => (/[^.]0$/.test(t) ? t.slice(0, -1) : t);
function afterFirst(t) { let i = t.indexOf(': '); if (i < 0) i = t.indexOf('. '); return i < 0 ? t : t.slice(i + 2); }
const cutAt = (t, w) => { const i = t.indexOf(w); return i < 0 ? t : t.slice(0, i); };
const cap = (t) => t.replace(/^[a-z]/, (c) => c.toUpperCase());
const clean = (t) => String(t ?? '').replace(/["\\]/g, "'");
function fit(font, w, t) { while (font > KW_F_S && kwTextW(font, t) > w) font--; return font; }
function wrap(t, font, w) {                                   // lines of a text, split at spaces
  const o = []; let c = [...t];
  while (c.length) {
    while (c[0] === ' ') c.shift();
    if (!c.length) break;
    let n = 0, space = -1, sum = 0;
    while (n < c.length) { if (c[n] === ' ') space = n; const g = glyphW(c[n], font); if (sum + g > w && n > 0) break; sum += g; n++; }
    const e = n < c.length && space > 0 ? space : n;
    o.push(c.slice(0, e).join('')); c = c.slice(e);
  }
  return o;
}
function job(s) {
  const nx = nextStep(s), ro = cyc(s), j = { ro, n: nx.n || 0, of: nx.of || 0, step: nx.f, has: [], v: [] };
  j.pm = kwPassMode(s.mode);
  j.all = j.pm && !(s.mode === 6 && s.cutoff && (s.partLenDu <= 0 || s.bladeDu <= 0));
  for (let i = 0; i < 4; i++) {
    const p = stopOf(s, ro[i]);
    j.has[i] = p.has; j.v[i] = i >= 2 ? labs(p.du) : p.du;
    if (!j.has[i] && !(s.mode === 6 && i < 2)) j.all = false;
  }
  const dx = labs(j.v[2] - j.v[3]), dz = labs(j.v[1] - j.v[0]);
  j.depth = j.all ? (s.mode === 5 ? dz : dx) : 0;
  j.len = j.all ? (s.mode === 5 || s.mode === 6 ? dx : dz) : 0;
  return j;
}
function passCount(s) { if (s.mode === 6 && s.cutoff) return 1; let n = s.passes * (s.mode === 7 && s.starts > 1 ? s.starts : 1); return n > 0 ? n : 1; }
function finishing(s, j) { return (s.mode === 3 || s.mode === 4 || s.mode === 5) && s.passes > 1 && s.finishDu > 0 && j.depth > 2 * s.finishDu; }
function passLeft(s, j, pass) {
  let n = passCount(s);
  if (s.mode === 7 && s.starts > 1) { pass = idiv(pass + s.starts - 1, s.starts); n = s.passes; }      // wszystkie zwoje na te sama glebokosc
  if (pass <= 0) return 1;
  if (pass >= n) return 0;
  if (s.mode === 7) return pow(1.0 - pass / n, 1.25);
  if (finishing(s, j)) return 1 - pass / (n - 1) * (1 - s.finishDu / j.depth);
  return 1 - pass / n;
}
function stepCount(s, j) {
  if (s.mode !== 3 || !s.taperSteps || s.done === 2) return 0;
  let n = s.passes - (finishing(s, j) ? 2 : 1);
  return n < 0 ? 0 : n;
}
function leadDu(s) { return labs(s.duprDu) * (s.mode === 7 && s.starts > 1 ? s.starts : 1); }
function cutTime(s, j, op, togo) {
  let v = leadDu(s) * labs(s.rpm) / 60;
  if (v < 1 || !j.all) return -1;
  let n = passCount(s);
  let way = togo + (n - op) * j.len;
  if (stepCount(s, j) > op) way -= (stepCount(s, j) - op) * j.len * 0.5;      // schodki sa srednio o polowe krotsze
  if (s.mode === 6) { way = togo; for (let i = op + 1; i <= n; i++) way += j.depth * i / n; }   // rowek: kazde przejscie od poczatku
  return lround(way / v + (n - op) * 3.0);     // 3 s na powrot
}
const fmtTime = (t) => (t < 0 ? '' : t < 3600 ? F('%ld:%02ld', idiv(t, 60), t % 60) : F('%ld h %02ld', idiv(t, 3600), idiv(t, 60) % 60));
const about = (t) => (t < 0 ? '' : t < 55 ? `about ${idiv(t + 9, 10) * 10} s` : t < 3570 ? `about ${idiv(t + 30, 60)} min` : F('about %.1f h', t / 3600));
const num = (du, measure, dec = 3) => kwFmtLen(du, measure, dec).replace('-', '−');
const dia = (r, measure) => num(2 * labs(r), measure);
function isChamfer(s) { return s.mode === 3 && s.ratioSet && labs(s.coneE5 - 200000) <= 1; }
function modeTitle(s) { return s.mode === 4 && !s.aux ? 'BORE' : isChamfer(s) ? 'CHAMFER' : s.mode === 6 && s.cutoff ? 'CUTOFF' : kwModeName(s.mode); }
const begins = (t, w) => t.startsWith(w);
function isM0(s, was) {
  if (s.mode !== 9 || !s.on || s.hold !== 2 || s.alarm) return false;
  if (s.note || !s.prompt || !s.prompt[0]) return was;        // chwilowy komunikat nie zmienia ekranu
  return !begins(s.prompt, 'Paused') && !begins(s.prompt, 'Waiting') && !begins(s.prompt, 'Spindle') && !begins(s.prompt, 'Set F') && !begins(s.prompt, 'F/0/R') && !begins(s.prompt, 'Machine');
}
function offNow(s) { return s.mode === 9 ? s.needReset : s.spinWait !== 0; }
function askLimits(s) { return !s.limitsOk && (s.hasLim[0] || s.hasLim[1] || s.hasLim[2]); }
function insideNow(s) { return s.mode === 6 ? s.duprDu < 0 : (s.mode === 3 || s.mode === 4 || s.mode === 7) && !s.aux; }
function past(s, isZ, du) { return isZ ? (s.hasLim[0] && du > s.limDu[0] + 60) || (s.hasLim[1] && du < s.limDu[1] - 60) : s.hasLim[2] && du < s.limDu[2] - 60; }
function overAt(s, f, isZ, du) {
  const o = { f: f, du: 0, which: 2 };
  if (isZ) o.which = s.hasLim[0] && du > s.limDu[0] + 60 ? 0 : 1;
  o.du = labs(du - s.limDu[o.which]);
  return o;
}
function overLimit(s) {
  const no = { f: 0, du: 0, which: 0 };
  if (!kwPassMode(s.mode) || !s.limitsOk || s.on) return no;
  let safe = 5000;                      // odjazd od materialu miedzy przejsciami, 0,5 mm
  let co = s.mode === 6 && s.cutoff;
  let j = job(s);
  if (s.mode !== 6) {
    if (s.z.hasStopA && past(s, true, s.z.stopADu)) return overAt(s, KW_FD_ZL, true, s.z.stopADu);
    let b = s.z.stopBDu - (s.mode === 5 && s.aux ? safe : 0);
    if (s.z.hasStopB && past(s, true, b)) return overAt(s, KW_FD_ZR, true, b);
  }
  if (co && s.partLenDu > 0 && s.bladeDu > 0 && past(s, true, s.partLenDu + s.bladeDu)) return overAt(s, KW_FD_PARTLEN, true, s.partLenDu + s.bladeDu);
  let x = s.x.stopBDu - (j.ro[2] === KW_FD_XOUT && s.mode !== 5 && (s.mode !== 6 || co) ? safe : 0);
  if (s.x.hasStopB && past(s, false, x)) return overAt(s, KW_FD_XOUT, false, x);
  return no;
}
function taperLen(s, d) {
  let j = job(s);
  if (s.coneE5 <= 0 || !j.has[0] || !j.has[3]) return -1;
  let g = (d - 2.0 * j.v[3]) * (s.aux ? 1 : -1);
  return g > 0 ? g * 100000 / s.coneE5 : -1;
}
function coneOf(s, j) {
  const c = { ok: false, d: 0, len: 0, early: false };
  if (s.coneE5 <= 0 || !j.has[0] || !j.has[1] || !j.has[3]) return c;
  c.ok = true;
  c.len = j.v[1] - j.v[0];
  c.d = 2.0 * j.v[3] + (s.aux ? 1 : -1) * c.len * s.coneE5 / 100000;
  let b = 2.0 * j.v[2];
  if (s.coneEndDu >= 0) c.d = s.coneEndDu;
  else if (j.has[2] && (s.aux ? c.d > b : c.d < b)) { c.d = b; c.len = taperLen(s, b); c.early = true; }
  return c;
}
function passText(s, j, w = 0) {
  if (!j.all || s.mode === 7) return String(s.passes);
  if (finishing(s, j)) {
    const a = kwFmtLen(idiv(j.depth - s.finishDu, s.passes - 1), s.measure, 2), f = kwFmtLen(s.finishDu, s.measure, 2);
    return w && kwTextW(KW_F_M, a) * 2 + 95 > w ? `${s.passes - 1}×${a}+${f}` : `${s.passes - 1} × ${a} + ${f}`;
  }
  return `${s.passes} × ${kwFmtLen(idiv(j.depth, s.passes > 0 ? s.passes : 1), s.measure, 2)}`;
}
function passDepth(s, j) { return finishing(s, j) ? idiv(j.depth - s.finishDu, s.passes - 1) : idiv(j.depth, s.passes > 0 ? s.passes : 1); }
const threadText = (s, label) => (s.starts > 1 && label ? `${label} x${s.starts}` : label);
function yAt(yR, yL, xR, xL, x) { return yR + idiv((yL - yR) * (xR - x), xR - xL); }

class Core {
  askZero(s) {
  return !s.zeroXOk && !this.m_.skip && kwPassMode(s.mode) && !s.on && !s.done && !s.alarm && !s.kbdToPi && !s.x.hasGuide && !s.z.hasGuide;
}

  field(s) {                                               // where a typed number goes on # (0 = nowhere, ask)
    if (this.page_ === FIELD) return this.m_.field === KW_FD_MEAS ? KW_MEASURED - KW_FIELD_SET : this.m_.field === KW_FD_ZIS ? KW_ZIS - KW_FIELD_SET : this.m_.field;
    if (this.page_ === TAPER) return KW_TAPER_HALF - KW_FIELD_SET;
    if (this.page_ !== MAIN) return 0;
    if (canMeasure(s) || this.askZero(s)) return KW_MEASURED - KW_FIELD_SET;
    const f = nextStep(s).f;
    return (f >= 1 && f <= 4) || f === KW_FD_THICK || f >= KW_FD_BLADE ? f : 0;
  }

  fill(x, y, w, h, c) { if (w > 0 && h > 0) this.out('fill %d,%d,%d,%d,%u', x, y, w, h, c); }

  box(x, y, w, h, c) {
  if (this.rounded_) {
    this.fill(x + 4, y, w - 8, h, c);
    this.fill(x + 1, y + 1, w - 2, h - 2, c);
    this.fill(x, y + 4, w, h - 8, c);
  } else this.fill(x, y, w, h, c);
}

  ring(x, y, w, h, c, inn) {
  this.box(x, y, w, h, c);
  this.fill(x + 3, y + 3, w - 6, h - 6, inn);
}

  pressable(slot, bg) { return slot === this.pressedSlot_ ? P.press : bg; }

  put(x, y, w, h, font, fg, bg, align, t, sta = 1) {
    t = clean(t);
    if (t) this.out('xstr %d,%d,%d,%d,%d,%u,%u,%d,1,%d,"%s"', x, y, w, h, fit(font, w, t), fg, bg, align, sta, t);
  }

  message(x, y, w, h, fg, bg, align, t, f1, f2) {
    const c = clean(t); let f = f1, sp = wrap(c, f, w), k = idiv(h, FH[f]);
    if (sp.length > k && f2 >= 0) { const s2 = wrap(c, f2, w); if (s2.length <= idiv(h, FH[f2])) { f = f2; sp = s2; k = idiv(h, FH[f]); } }
    if (k < 1) k = 1;
    const n = sp.length;
    this.pageN_ = n > k ? idiv(n + k - 1, k) : 1;
    this.pageI_ = this.pageN_ > 1 ? idiv(this.now_ - this.m_.msgAt, 3000) % this.pageN_ : 0;
    const from = this.pageI_ * k, cnt = Math.min(k, n - from), top = y + idiv(h - cnt * FH[f], 2);
    for (let i = 0; i < cnt; i++) this.put(x, top + i * FH[f], w, FH[f], f, fg, bg, align, sp[from + i]);
  }

  text(slot, x, y, w, h, font, fg, bg, align, t) {
  let d = '';
  d = F('t%d,%d,%d,%d,%d,%u,%u,%d|%s', x, y, w, h, font, fg, bg, align, t);
  if (this.dirty(slot, fnv(d))) this.put(x, y, w, h, font, fg, bg, align, t);
}

  button(slot, x, y, w, h, bg, fg, font, label, sub, code) {
  this.hit(x, y, w, h, code, slot);
  bg = this.pressable(slot, bg);
  let d = '';
  d = F('b%d,%d,%d,%d,%u,%u,%d|%s|%s', x, y, w, h, bg, fg, font, label, sub);
  if (!this.dirty(slot, fnv(d))) return;
  this.box(x, y, w, h, bg);
  if (sub[0]) {
    let gap = font === KW_F_M ? 4 : 1, t = y + idiv(h - FH[font] - FH[KW_F_S] - gap, 2);
    this.put(x + 6, t, w - 12, FH[font], font, fg, bg, 1, label);
    this.put(x + 6, t + FH[font] + gap, w - 12, FH[KW_F_S], KW_F_S, fg === P.txt ? P.lab : fg, bg, 1, sub);
  } else this.message(x + 6, y + 4, w - 12, h - 8, fg, bg, 1, label, kwTextW(font, label) > w - 12 && !label.includes(' ') ? fit(font, w - 12, label) : font, KW_F_S);
}

  mainButton(slot, x, w, bg, fg, label, sub, big, code) {
  let y = 380, h = 92;
  this.hit(x, y, w, h, code, slot);
  bg = this.pressable(slot, bg);
  let d = '';
  d = F('m%d,%d,%u,%u|%s|%s|%s', x, w, bg, fg, label, sub, big);
  if (!this.dirty(slot, fnv(d))) return;
  this.box(x, y, w, h, bg);
  if (big[0]) {
    this.put(x + 8, y + 7, w - 16, 34, KW_F_M, fg, bg, 1, label);
    this.put(x + 8, y + 41, w - 16, 46, KW_F_L, fg, bg, 1, big);
  } else {
    this.put(x + 8, y + (sub[0] ? 9 : 23), w - 16, 46, KW_F_L, fg, bg, 1, label);
    this.put(x + 8, y + 57, w - 16, 26, KW_F_S, fg, bg, 1, sub);
  }
}

  value(x, y, w, h, font, fg, bg, split, v, rim = 0) {
    if (rim && v) { this.fill(x, y + rim, w, h - 2 * rim, bg); split = false; }
    if (!v) { this.fill(x, y + rim, w, h - 2 * rim, bg); this.fill(x + w - 36, y + idiv(h, 2) - 2, 36, 4, fg); return; }
    font = fit(font, w, v);
    const m = split && v.includes('.') ? /\.?0*$/.exec(v)[0] : '';
    if (m) { const zw = kwTextW(font, m); this.put(x + w - zw, y, zw, h, font, P.lab, bg, 2, m); v = v.slice(0, v.length - m.length); w -= zw; }
    this.put(x, y, w, h, font, fg, bg, 2, v, rim ? 3 : 1);
  }

  tick(x, y, d) {
  this.box(x, y, d, d, P.go);
  for (let q = 0; q < 4; q++) {
    this.out('line %d,%d,%d,%d,%u', x + idiv(d * 2, 9), y + idiv(d * 4, 9) + q, x + idiv(d * 4, 9), y + idiv(d * 2, 3) + q, P.on);
    this.out('line %d,%d,%d,%d,%u', x + idiv(d * 4, 9), y + idiv(d * 2, 3) + q, x + idiv(d * 7, 9), y + idiv(d * 2, 7) + q, P.on);
  }
}

  hatch(x, y, w, h) {
  for (let c = 10; c < w + h; c += 12) {           // prosta px + py = c
    let x0 = c < h ? 0 : c - h + 1, y0 = c - x0, x1 = c < w ? c : w - 1, y1 = c - x1;
    if (y0 >= h) { x0 += y0 - h + 1; y0 = h - 1; }
    this.out('line %d,%d,%d,%d,%u', x + x0, y + y0, x + x1, y + y1, P.danger);
  }
}

  roughPics(x, y, steps, bg) {
  this.fill(x, y, 40, 32, bg);
  if (steps) for (let i = 0; i < 4; i++) this.fill(x, y + i * 8, 40 - i * 10, 7, i ? P.cut : P.steel[1]);
  else for (let i = 0; i < 8; i++) this.fill(x, y + i * 4, 40 - i * 4, 4, i < 5 ? P.steel[1] : P.cut);
  for (let i = 0; i < 2; i++) this.out('line %d,%d,%d,%d,%u', x + 40, y + i, x, y + 30 + i, P.tool);
}

  go(p) {
  if (p !== this.page_) {
    this.page_ = p;
    this.full_ = true;
  }
}

  takeAction() {
  if (this.lastOn_) { this.wantBore_ = this.wantChamfer_ = false; return 0; }
  if (this.modeSeen_ < 2) return 0;                 // tryb wlasnie sie zmienia: adapter wczytuje jeszcze jego wymiary
  if (this.wantBore_ && this.lastMode_ === 4) { this.wantBore_ = false; if (this.lastAux_) return KW_SIDE; }
  if (this.wantChamfer_ && this.lastMode_ === 3) { this.wantChamfer_ = false; if (!this.lastChamfer_) return KW_TAPER + KW_TAPER_COUNT - 1; }
  return 0;
}

  render(s) {
  P = this.m_.light ? LIGHT : DARK;
  this.now_ = s.nowMs;
  this.modeSeen_ = s.mode === this.lastMode_ ? (this.modeSeen_ < 9 ? this.modeSeen_ + 1 : 9) : 1;
  this.lastMode_ = s.mode; this.lastAux_ = s.aux; this.lastChamfer_ = isChamfer(s);

  // komunikat: strony licza sie od jego pojawienia; cyfry (np. kat C) nie zaczynaja od nowa
  const mh = (s.alarm || s.prompt || String()).replace(/[0-9]/g, String());
  if (mh !== this.msgHash_) { this.msgHash_ = mh; this.m_.msgAt = this.now_; }
  if (s.mode === 9 && s.on && !this.lastOn_) this.m_.runAt = this.now_;
  if (s.mode === 9 && s.on) this.m_.runMs = this.now_ - this.m_.runAt;

  // pauza M0 (zmiana narzedzia): mozna ustawic zera; pamietaj, co juz zrobiono
  let m0 = isM0(s, this.m_.m0 & 4);
  if (m0 && !(this.m_.m0 & 4)) this.m_.m0 = 4; else if (!m0) this.m_.m0 = 0;

  // wpisywanie zaczyna sie z kazdego ekranu: do pola, o ktore pyta ekran, albo pytanie, co to za liczba
  if (s.numActive && !this.lastNumActive_) {
    if (this.page_ === LIMITS) { this.m_.field = KW_FD_MEAS; this.m_.back = true; this.go(FIELD); }
    else if (this.page_ === AXIS_X || this.page_ === AXIS_Z) { this.m_.field = this.page_ === AXIS_X ? KW_FD_MEAS : KW_FD_ZIS; this.go(FIELD); }
    else if (this.page_ === PICK) { this.m_.field = KW_FD_FEED; this.go(FIELD); }
    else if (this.page_ === MAIN && job(s).step === KW_FD_RATIO) this.go(TAPER);
    else if (this.page_ !== FIELD && this.page_ !== TAPER && this.field(s) === 0) this.go(NUM);
  }
  let sz = 2166136261;
  { let d = ''; d = F('%d%d%d%d|%ld|%ld|%ld|%ld|%ld|%d|%ld|%ld|%ld', s.x.hasStopA, s.x.hasStopB, s.z.hasStopA, s.z.hasStopB, s.x.stopADu, s.x.stopBDu, s.z.stopADu, s.z.stopBDu, s.duprDu, s.passes, s.coneE5, s.x.posDu, s.z.posDu); sz = fnv(d); }
  // przyjeta liczba (#, START, przycisk) zamyka strone; skasowanie ostatniej cyfry zostawia ja otwarta
  if (!s.numActive && this.lastNumActive_ && (this.page_ === NUM || ((this.page_ === FIELD || this.page_ === TAPER) && (this.lastNumLen_ > 1 || sz !== this.lastSizes_ || s.note)))) {
    if (m0 && this.page_ === FIELD && !s.note) this.m_.m0 |= this.m_.field === KW_FD_MEAS ? 1 : 2;
    this.go(this.m_.back ? LIMITS : MAIN);
  }
  if (this.page_ === TAPER && s.mode !== 3) this.go(MAIN);
  if ((s.on || s.alarm) && this.page_ !== MAIN && !(m0 && (this.page_ === NUM || (this.page_ === FIELD && this.m_.field >= KW_FD_MEAS)))) this.go(MAIN);   // praca: zawsze ekran z duzym STOP
  // ustawiony krok ZEROS & LIMITS przechodzi do nastepnego brakujacego
  let lim = s.zeroXOk | s.zeroZOk << 1 | s.hasLim[0] << 2 | s.hasLim[1] << 3 | s.hasLim[2] << 4;
  if (this.page_ === LIMITS && (lim & ~this.lastLim_ & (1 << this.m_.lim))) while (this.m_.lim < 4 && (lim & (1 << this.m_.lim))) this.m_.lim++;
  if (s.limitsOk) this.m_.again = false;
  if (s.zeroXOk) this.m_.skip = false;
  let ov = overLimit(s);
  this.limWhich_ = ov.f ? ov.which : 0;
  this.lastLim_ = lim;
  this.lastNumActive_ = s.numActive; this.lastNumLen_ = s.numText ? s.numText.length : 0; this.lastSizes_ = sz; this.lastOn_ = s.on;

  // inny uklad glownego ekranu = rysuj wszystko; poza tym tylko pola, ktore sie zmienily
  let body = this.page_ === MAIN ? 1 + s.mode * 16 + s.on * 2 + (s.alarm !== 0) * 512 + m0 * 1024 + this.askZero(s) * 131072 + (this.m_.dro || s.x.hasGuide || s.z.hasGuide) * 2048 + (!s.on ? s.done : 0) * 4096 + (s.mode === 6 && s.cutoff) * 65536 + insideNow(s) * 32768 : 0;
  if (body !== this.bodySig_) { this.bodySig_ = body; this.full_ = true; }
  if (this.page_ !== this.drawnPage_) this.full_ = true;
  if (this.full_) { this.fill(0, 0, W, H, P.bg); this.actSig_ = 0; this.skX_ = -1; }
  this.hitCount_ = 0;
  switch (this.page_) {
    case MAIN: this.drawMain(s); break;
    case MODES: this.drawModes(s); break;
    case NUM: this.drawNum(s); break;
    case AXIS_X: this.drawAxisPage(s, true); break;
    case AXIS_Z: this.drawAxisPage(s, false); break;
    case SETTINGS: this.drawSettings(s); break;
    case PICK: this.drawPick(s); break;
    case FIELD: this.drawField(s); break;
    case TAPER: this.drawTaper(s); break;
    case PROGS: this.drawProgs(s); break;
    case LIMITS: this.drawLimits(s); break;
  }
  this.drawnPage_ = this.page_;
  this.full_ = false;
}

  drawMain(s) {
  this.drawTopBar(s);
  if (s.mode === 9) this.drawProgram(s);
  else {
    if (this.m_.dro || s.x.hasGuide || s.z.hasGuide) this.drawDro(s); else this.drawSketch(s);
    this.drawRows(s);
    this.drawCells(s);
  }
  let n = this.pageN_, i = this.pageI_;
  if (this.m_.m0) this.pageN_ = 1;                 // komunikat pauzy ma swoje strony, dolny opis swoje
  this.drawAction(s);
  if (this.m_.m0) { this.pageN_ = n; this.pageI_ = i; }
}

  drawTopBar(s) {
  if (s.alarm) {                // alarm zakrywa pasek: nic innego nie jest teraz wazne
    let d = '';
    d = F('%s|%d', s.alarm, 0);
    if (this.dirty(1, fnv(d))) { this.box(M, M, W - 2 * M, 56, P.stop); this.message(M + 16, M + 2, W - 2 * M - 32, 52, P.on, P.stop, 1, s.alarm, KW_F_M, KW_F_S); }
    return;
  }
  let d = '';
  // tryb: w pracy tylko nazwa
  if (!s.on) this.hit(M, M, 168, 56, U_MODES, 2);
  let mb = this.pressable(2, s.on ? P.bg : P.touch);
  d = F('%s|%u', modeTitle(s), mb);
  if (this.dirty(2, fnv(d))) {
    if (s.on) this.fill(M, M, 168, 56, mb); else this.box(M, M, 168, 56, mb);
    this.put(s.on ? 16 : 20, M, 124, 56, KW_F_M, P.txt, mb, 0, modeTitle(s));
    if (!s.on) for (let i = 0; i < 4; i++) this.fill(148 + 2 * i, 31 + 2 * i, 16 - 4 * i, 2, P.lab);
  }
  // stan: jedno slowo, czytelne z dwoch metrow
  let j = job(s);
  let ready = !s.on && (j.pm ? j.all && !j.step : s.mode !== 9 || (s.gcodeName && s.gcodeName[0])), check = !s.on && s.setupIndex > 0;
  let man = s.mode === 9 && s.spinManual && s.progNeedsSpindle, warn = !s.on && ready && s.done !== 1 && (offNow(s) || man || askLimits(s));
  let lim = overLimit(s).f !== 0 && !s.done, zero = this.askZero(s);
  // Z bez zera nie zatrzymuje pracy: napis zamiast SET UP / READY, dotkniecie otwiera ZEROS & LIMITS
  let noZ = !s.zeroZOk && !s.on && !s.done && j.pm && (s.mode !== 6 || s.cutoff) && !zero && !lim && !(ready && (warn || check));
  let st = s.on ? (s.hold === 2 ? 'PAUSED' : s.hold === 1 ? 'PAUSING' : 'RUNNING') : s.done === 1 ? 'DONE' : lim ? 'LIMIT' : noZ ? 'Z = 0 NOT SET' : !ready ? 'SET UP' : offNow(s) ? (s.mode === 9 ? 'PRESS RESET' : 'SPINDLE OFF') : man ? 'SET TO AUTO' : askLimits(s) ? 'CHECK LIMITS' : check ? 'CONFIRM' : 'READY';
  let c = s.on ? (s.hold ? P.warn : P.go) : warn || lim || noZ || (ready && s.done !== 1 && check) ? P.warn : ready ? P.go : P.bg;
  let rim = !s.on && ready && c === P.go, off = warn || lim || noZ;
  if (noZ) this.hit(184, M, 224, 56, U_ZERO_Z, 3);
  d = F('%s|%u|%d', st, c, rim);
  if (this.dirty(3, fnv(d))) {
    if (rim) this.ring(184, M, 224, 56, c, P.bg); else if (off) this.ring(184, M, 224, 56, c, P.bg); else if (c === P.bg) this.fill(184, M, 224, 56, c); else this.box(184, M, 224, 56, c);
    let inn = rim || off ? P.bg : c;
    this.put(192, 14, 208, 44, KW_F_M, c === P.bg ? P.lab : off ? P.warn : rim ? P.txt : c === P.warn ? P.onwarn : P.on, inn, 1, st);
  }
  // obroty; bursztyn = cos nie tak: stoi, MANUAL albo za szybko na ten gwint
  let v = '', l = '';
  let rpm = labs(s.rpm);
  let fast = s.maxRpm > 0 && rpm > s.maxRpm;
  v = F('%d', rpm);
  if (fast) l = F('max %d', s.maxRpm);
  else if (s.spinManual) l = F('MANUAL');
  else if (s.override) l = F('at %d%%', s.override);
  else if (offNow(s)) l = F('rpm, off');
  else l = F('rpm');
  this.text(4, 412, M, 88, 56, KW_F_L, fast ? P.warn : P.txt, P.bg, 2, v);
  this.text(5, 508, M, 96, 56, KW_F_S, fast || s.spinManual ? P.warn : P.lab, P.bg, 0, l);
  let dro = this.m_.dro || s.x.hasGuide || s.z.hasGuide;
  if (s.mode !== 9) this.button(6, 608, M, 88, 56, dro ? P.txt : P.touch, dro ? P.bg : P.txt, KW_F_M, 'DRO', '', U_DRO);
  if (!s.on) this.button(7, 704, M, 88, 56, P.touch, P.txt, KW_F_M, 'MENU', '', U_SETTINGS);
}

  drawDro(s) {
  for (let i = 0; i < 2; i++) {
    let a = i ? s.z : s.x;
    let y = BY + i * 112, slot = 36 + i * 2;
    let on = a.active && a.enabled, g = on && a.hasGuide;
    let v = '', l = '', d = '';
    if (on) v = num(g ? (i ? a.guideDu - a.posDu : 2 * (labs(a.guideDu) - labs(a.posDu))) : i ? a.posDu : 2 * labs(a.posDu), s.measure);
    l = F('%s%s', i ? 'Z' : 'Ø', !a.active ? ', no axis' : !a.enabled ? ', motor off' : g ? ', to go' : '');
    if (!s.on) this.hit(8, y, 400, 104, i ? U_AXIS_Z : U_AXIS_X, slot);
    let bg = this.pressable(slot, s.on ? P.well : P.touch);
    d = F('%d%s%u', y, l, bg);
    if (this.dirty(slot, fnv(d))) { this.box(8, y, 400, 104, bg); this.put(20, y + (g || !on ? 2 : 35), g || !on ? 370 : 40, 34, KW_F_M, on ? P.lab : P.warn, bg, 0, l); this.cache_[slot + 1] = 0; }
    d = F('%s%d', v, g);
    if (this.dirty(slot + 1, fnv(d)) && on) this.value(60, y + (g ? 35 : 6), 336, g || !on ? 68 : 92, g || !on ? KW_F_XL : KW_F_XXL, g ? P.ask : on ? P.txt : P.lab, bg, false, v);
  }
}

  row(slot, i, label, v, st, code) {
  let y = BY + i * 77, h = 69;
  let ask = st === ST_ASK || st === ST_TYPED, bad = st === ST_WARN;       // bad: za granica maszyny
  if (code) this.hit(RX, y, RW, h, code, slot);
  let bg = this.pressable(slot, ask ? P.askbg : code ? P.touch : P.bg);
  let d = '';
  d = F('%d|%d|%u|%s', i, ask + 2 * bad, bg, label);
  let lw = kwTextW(KW_F_M, label);
  if (this.dirty(slot, fnv(d))) {
    if (ask || bad) this.ring(RX, y, RW, h, bad ? P.warn : P.ask, bg);
    else if (code) this.box(RX, y, RW, h, bg);
    else { this.fill(RX, y, RW, h, bg); this.fill(RX, y + h + 3, RW, 1, P.line); }
    this.put(RX + 16, y + 10, lw + 2, h - 20, KW_F_M, ask ? P.txt : P.lab, bg, 0, label);
    this.cache_[slot + 1] = 0;
  }
  d = F('%d|%s', st, v);
  if (this.dirty(slot + 1, fnv(d))) this.value(RX + 28 + lw, y, RW - 44 - lw, 68, KW_F_XL, ask ? P.ask : bad ? P.warn : v[0] ? P.txt : P.unset, bg, st === ST_SET || st === ST_READ, v, ask || bad ? 4 : 0);
}

  cell(slot, x, y, w, h, label, v, font, st, code) {
  let ask = st === ST_ASK || st === ST_TYPED, chosen = st === ST_CHOSEN, bad = st === ST_WARN;
  if (code) this.hit(x, y, w, h, code, slot);
  let bg = this.pressable(slot, ask ? P.askbg : chosen ? P.txt : code ? P.touch : P.bg);
  let d = '';
  d = F('%d,%d,%d,%d|%d|%u|%s', x, y, w, h, ask + 2 * bad, bg, label);
  if (this.dirty(slot, fnv(d))) {
    if (ask || bad) this.ring(x, y, w, h, bad ? P.warn : P.ask, bg);
    else if (code || chosen) this.box(x, y, w, h, bg);
    else { this.fill(x, y, w, h, bg); this.fill(x, y + h - 1, w, 1, P.line); }
    this.put(x + 8, y + 3, w - 12, 26, KW_F_S, ask ? P.txt : chosen ? P.bg : P.lab, bg, 0, label);
    this.cache_[slot + 1] = 0;
  }
  d = F('%d|%d|%s', st, font, v);
  let vh = 46;
  if (this.dirty(slot + 1, fnv(d))) this.value(x + 5, y + h - vh - (h > 80 ? 6 : 1), w - 14, vh, font, ask ? P.ask : bad ? P.warn : chosen ? P.bg : v[0] ? P.txt : P.unset, bg, (st === ST_SET || st === ST_READ) && font >= KW_F_L, v, ask || bad ? 4 : 0);
}

  sizeField(s, slot, i, f) {
  let j = job(s);
  let isX = f === KW_FD_XOUT || f === KW_FD_XIN || f === KW_FD_THICK;
  let p = f <= 4 ? stopOf(s, f) : { has: false, du: 0 };
  let du = p.du;
  let has = p.has, zero = this.askZero(s), corner = !zero && j.step === KW_FD_START && !has && (f === j.ro[0] || f === j.ro[2]);
  let ask = !s.alarm && !s.kbdToPi && !zero && (f === j.step || corner);
  let ov = overLimit(s);
  if (ov.f) ask = false;
  let v = '';
  if (f >= KW_FD_BLADE) { du = f === KW_FD_BLADE ? s.bladeDu : f === KW_FD_PARTLEN ? s.partLenDu : s.peckDu; has = du > 0; isX = false; }
  if (has) v = num(isX ? 2 * labs(du) : du, s.measure);
  if (f === KW_FD_THICK) {
    let c = coneOf(s, j);
    if (c.ok) v = num(lround(c.d), s.measure);
  }
  let st = ov.f === f && !s.done ? ST_WARN : ask && !corner && s.numActive ? ST_TYPED : ask ? ST_ASK : ST_SET, code = s.on || s.alarm || !(isX ? s.x : s.z).active ? 0 : U_FIELD + f;
  if (st === ST_TYPED) v = F('%s', s.numText);
  if (!has && !j.pm && !v[0]) v = F('no limit');
  if (s.mode === 3 && !s.on) this.cell(slot, RX + (i & 1) * 192, BY + (i >> 1) * 103, 184, 95, kwFieldName(s, f), v, KW_F_L, st, code);
  else this.row(slot, i, kwFieldName(s, f), v, st, code);
}

  drawRows(s) {
  let j = job(s);
  let v = '';
  if (s.on) {                   // w pracy: cztery zywe liczby zamiast wymiarow
    let n = passCount(s);
    let pass = s.op >= 1 && s.op <= n;
    let togo = 0;
    if (s.mode < 3 || !j.pm) {
      v = dia(s.x.posDu, s.measure); this.row(10, 0, 'tool Ø', v, ST_LIVE, 0);
      v = num(s.z.posDu, s.measure); this.row(12, 1, 'tool Z', v, ST_LIVE, 0);
      let fx = s.mode === 1, fwd = s.duprDu >= 0;
      let f = fx ? (fwd ? KW_FD_XIN : KW_FD_XOUT) : fwd ? KW_FD_ZL : KW_FD_ZR;
      let p = stopOf(s, f);
      let du = p.du;
      if (p.has) {
        v = num(fx ? 2 * labs(du) : du, s.measure); this.row(14, 2, fx ? 'stops at Ø' : 'stops at Z', v, ST_READ, 0);
        togo = fx ? labs(du - s.x.posDu) : labs(du - s.z.posDu);
        let sp = labs(s.duprDu) * labs(s.rpm) / 60;
        v = fmtTime(sp < 1 ? -1 : lround(togo / sp)); this.row(16, 3, 'time left', v, ST_LIVE, 0);
      } else this.row(14, 2, 'limit', 'none', ST_LIVE, 0);
      return;
    }
    if (s.mode === 5) {
      v = num(lround(j.v[1] - (j.v[1] - j.v[0]) * passLeft(s, j, pass ? s.op : 1)), s.measure);
      this.row(10, 0, 'this pass Z', v, ST_LIVE, 0);
      this.sizeField(s, 12, 1, j.ro[1]);
      v = dia(s.x.posDu, s.measure); this.row(14, 2, 'tool Ø', v, ST_LIVE, 0);
      togo = labs(j.v[3] - labs(s.x.posDu));
    } else {
      let r = lround(j.v[3] - (j.v[3] - j.v[2]) * passLeft(s, j, pass ? s.op : 1));
      if (s.mode === 3 || (s.mode === 6 && s.cutoff)) v = dia(s.x.posDu, s.measure); else v = dia(r, s.measure);
      this.row(10, 0, s.mode === 3 || (s.mode === 6 && s.cutoff) ? 'tool Ø' : 'this pass Ø', v, ST_LIVE, 0);
      this.sizeField(s, 12, 1, j.ro[3]);
      togo = s.mode === 6 ? labs(r - labs(s.x.posDu)) : labs(j.v[1] - s.z.posDu);
      v = num(s.mode === 6 ? 2 * togo : togo, s.measure); this.row(14, 2, s.mode === 6 ? 'Ø to go' : 'Z to go', v, ST_LIVE, 0);
    }
    if (togo > j.len) togo = j.len;
    let t = cutTime(s, j, pass ? s.op : 1, pass ? togo : j.len);
    if (t > 90) t = idiv(t + 4, 5) * 5;          // obroty lekko faluja: przy dluzszym czasie co 5 s
    v = fmtTime(t);
    this.row(16, 3, 'time left', v, ST_LIVE, 0);
    return;
  }
  if (!j.pm) {
    v = dia(s.x.posDu, s.measure); this.row(10, 0, 'tool Ø', v, ST_LIVE, 0);
    v = num(s.z.posDu, s.measure); this.row(12, 1, 'tool Z', v, ST_LIVE, 0);
    this.sizeField(s, 14, 2, s.mode === 1 ? KW_FD_XOUT : KW_FD_ZR);
    this.sizeField(s, 16, 3, s.mode === 1 ? KW_FD_XIN : KW_FD_ZL);
    return;
  }
  if (s.mode === 3) {            // dwie kolumny: Ø z lewej, Z z prawej; dlugosc wynika z reszty
    if (this.askZero(s)) this.cell(10, RX, BY, 184, 95, 'measured Ø', s.numActive ? s.numText : '', KW_F_L, s.numActive ? ST_TYPED : ST_ASK, U_FIELD + KW_FD_MEAS);
    else this.sizeField(s, 10, 0, j.ro[2]);
    this.sizeField(s, 12, 1, j.ro[0]);
    this.sizeField(s, 14, 2, j.ro[3]); this.sizeField(s, 16, 3, KW_FD_THICK);
    let c = coneOf(s, j);
    v = '';
    if (c.ok) v = num(lround(c.len), s.measure);
    this.cell(18, RX, BY + 206, 184, 94, 'length', v, KW_F_L, ST_READ, 0);
    this.sizeField(s, 20, 5, j.ro[1]);
    return;
  }
  if (canMeasure(s) || this.askZero(s)) this.row(10, 0, 'measured Ø', s.numActive ? s.numText : '', s.numActive ? ST_TYPED : ST_ASK, U_FIELD + KW_FD_MEAS);
  else this.sizeField(s, 10, 0, j.ro[2]);
  if (s.mode === 6 && s.cutoff) { this.sizeField(s, 12, 1, KW_FD_BLADE); this.sizeField(s, 14, 2, KW_FD_PARTLEN); this.sizeField(s, 16, 3, j.ro[3]); return; }
  this.sizeField(s, 12, 1, j.ro[3]);
  if (s.mode === 6) {            // rowek: Z tam, gdzie stoi noz
    v = dia(s.x.posDu, s.measure); this.row(14, 2, 'tool Ø', v, ST_LIVE, 0);
    v = num(s.z.posDu, s.measure); this.row(16, 3, 'tool Z', v, ST_LIVE, 0);
    return;
  }
  this.sizeField(s, 14, 2, j.ro[0]);
  this.sizeField(s, 16, 3, j.ro[1]);
}

  drawCells(s) {
  let j = job(s);
  let p = '', v = '', l = '';
  let thr = s.mode === 7, lock = s.on || s.alarm;
  p = kwFmtPitch(labs(s.duprDu), s.measure);
  let fl = s.measure === 0 ? 'feed, mm/rev' : 'feed, inch/rev';
  if (s.on) {
    if (thr) {                  // skoku gwintu nie zmienia sie w pracy
      v = threadText(s, threadPicked(s) ? kwPicks[s.pick].label : p);
      this.cell(24, 8, CY, 196, CH, 'thread', v, KW_F_L, ST_LIVE, 0);
      this.cell(26, 212, CY, 196, CH, s.measure ? 'pitch, inch' : 'pitch, mm', p, KW_F_L, ST_LIVE, 0);
      return;
    }
    this.button(34, 8, CY, 96, CH, P.touch, P.txt, KW_F_XL, '−', '', K_MINUS);
    this.button(35, 312, CY, 96, CH, P.touch, P.txt, KW_F_XL, '+', '', K_PLUS);
    this.text(24, 112, CY + 3, 192, 26, KW_F_S, P.lab, P.bg, 1, fl);
    this.text(26, 112, CY + 28, 192, 46, KW_F_L, P.txt, P.bg, 1, p);
    return;
  }
  if (s.done === 1) {            // skonczone: co dalej z ta czescia
    if (thr) {
      this.button(34, 8, CY, 240, CH, P.touch, P.txt, KW_F_M, s.measure ? '0.002 DEEPER' : '0.05 DEEPER', 'then one pass', KW_DEEPER);
      this.button(35, 256, CY, 152, CH, P.touch, P.txt, KW_F_M, 'NEW PART', 'all passes', KW_NEWPART);
    } else if (canMeasure(s)) {
      this.button(34, 8, CY, 240, CH, P.touch, P.txt, KW_F_M, 'ONE MORE PASS', 'same size', KW_SPRING);
      this.button(35, 256, CY, 152, CH, P.touch, P.txt, KW_F_M, 'NEW PART', 'all passes', KW_NEWPART);
    } else if (s.mode !== 6) this.button(34, 8, CY, 400, CH, P.touch, P.txt, KW_F_M, 'ONE MORE PASS', 'same size', KW_SPRING);
    return;
  }
  let feed = lock ? 0 : U_PICK, side = lock ? 0 : s.mode === 6 ? K_REVERSE : KW_SIDE, pass = lock ? 0 : U_FIELD + KW_FD_PASSES;
  let tab = threadPicked(s);
  if (thr) {
    if (s.measure === 0) p = short1(p);                    // skok jak w tabeli: 1.5, nie 1.50
    let any = tab || labs(s.duprDu) >= 2500;
    l = F(tab ? 'pitch %s' : any ? 'pitch' : 'thread', p);
    v = threadText(s, tab ? kwPicks[s.pick].label : any ? p : '');
    if (s.starts > 1 && kwTextW(KW_F_S, v) > 108) { v = F('%s', kwPicks[s.pick].label); l = F('%d starts', s.starts); }
    this.cell(24, 8, CY, 124, CH, l, v, KW_F_M, j.step === KW_FD_THREAD ? ST_ASK : ST_LIVE, feed);
    v = F('%d', s.passes);
    this.cell(26, 140, CY, 76, CH, 'passes', v, KW_F_M, ST_LIVE, pass);
    this.cell(28, 224, CY, 76, CH, s.duprDu < 0 ? 'left' : 'right', s.aux ? 'bolt' : 'nut', KW_F_M, ST_LIVE, lock ? 0 : KW_SIDE);
    v = '';
    if (tab) { let d = ''; d = kwFmtLen(kwThreadPrepDu(kwPicks[s.pick], s.aux), s.measure, 2); v = F('Ø%s', d); }
    this.cell(30, 308, CY, 100, CH, s.aux ? 'bar first' : 'hole first', v, KW_F_M, ST_LIVE, tab && !lock ? KW_PREP : 0);
    return;
  }
  v = passText(s, j, s.mode === 4 && s.pick < KW_PICK_FEEDS ? 0 : 156);
  if (s.mode === 3) {
    let nm = '', a = '', pn = '';
    nm = taperName(s.coneE5);
    a = taperAngle(s.coneE5);
    let ask = j.step === KW_FD_RATIO;
    this.cell(24, 8, CY, 120, CH, !s.ratioSet ? 'taper' : nm, s.ratioSet ? a : '', KW_F_M, ask ? ST_ASK : ST_LIVE, lock ? 0 : U_TAPER);
    this.cell(26, 136, CY, 68, CH, 'feed', p, KW_F_M, ST_LIVE, feed);
    pn = F('%d', s.passes);
    v = F('%s|%d|%d|%d', pn, s.taperSteps, pass, 28 === this.pressedSlot_);
    let pic = this.dirty(32, fnv(v));
    if (pic) this.cache_[28] = this.cache_[29] = 0;
    this.cell(28, 212, CY, 104, CH, 'passes', pn, KW_F_M, ST_LIVE, pass);
    if (pic) this.roughPics(218, CY + 34, s.taperSteps, this.pressable(28, pass ? P.touch : P.bg));
    this.cell(30, 324, CY, 84, CH, 'side', s.aux ? 'outside' : 'inside', KW_F_M, ST_LIVE, side);
    return;
  }
  if (!j.pm) {
    this.cell(24, 8, CY, 196, CH, fl, p, KW_F_L, ST_LIVE, feed);
    this.cell(26, 212, CY, 196, CH, 'direction', s.mode === 1 ? (s.duprDu >= 0 ? 'to the centre' : 'outward') : s.duprDu >= 0 ? 'to the chuck' : 'to tailstock', KW_F_M, ST_LIVE, lock ? 0 : K_REVERSE);
    return;
  }
  if (s.mode === 4) {            // strona jest w nazwie trybu: TURN albo BORE
    let q = s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT ? kwPicks[s.pick] : 0;
    this.cell(24, 8, CY, q ? 92 : 128, CH, 'feed', p, KW_F_L, ST_LIVE, feed);
    this.cell(26, q ? 108 : 144, CY, q ? 172 : 264, CH, 'passes', v, KW_F_L, ST_LIVE, pass);
    if (q) this.cell(28, 288, CY, 120, CH, s.pickLeft ? 'then left' : 'then cut', q.label, KW_F_M, ST_LIVE, lock ? 0 : KW_PICK + s.pick + (s.pickLeft ? 100 : 0));
    return;
  }
  if (s.mode === 6 && s.cutoff) {
    this.cell(24, 8, CY, 92, CH, 'feed', p, KW_F_L, ST_LIVE, feed);
    if (s.peckDu > 0) v = kwFmtLen(s.peckDu, s.measure, 1); else v = F('none');
    this.cell(26, 108, CY, 116, CH, 'peck every', v, KW_F_M, ST_LIVE, lock ? 0 : U_FIELD + KW_FD_PECK);
    this.cell(28, 232, CY, 176, CH, 'edge on the face', s.edgeTail ? 'tailstock side' : 'chuck side', KW_F_M, ST_LIVE, lock ? 0 : KW_EDGE);
    return;
  }
  this.cell(24, 8, CY, 92, CH, 'feed', p, KW_F_L, ST_LIVE, feed);
  this.cell(26, 108, CY, 172, CH, 'passes', v, KW_F_L, ST_LIVE, pass);
  if (s.mode === 5) this.cell(28, 288, CY, 120, CH, 'direction', s.duprDu >= 0 ? 'to centre' : 'outward', KW_F_M, ST_LIVE, lock ? 0 : K_REVERSE);
  else this.cell(28, 288, CY, 120, CH, 'side', insideNow(s) ? 'inside' : 'outside', KW_F_M, ST_LIVE, side);
}

  drawProgram(s) {
  let v = '', d = '';
  let any = s.gcodeName && s.gcodeName[0], m0 = this.m_.m0;
  if (m0) {                     // zmiana narzedzia: polecenie na cala szerokosc, dwa wiersze
    let pg = this.pageN_ > 1 ? Math.trunc(idiv(this.now_ - this.m_.msgAt, 3000) % this.pageN_) : 0;
    d = F('%s|%s', s.prompt, s.gcodeName ? s.gcodeName : '');
    let h = fnv(d);
    if (this.full_ || this.cache_[10] !== (h ^ pg * 2654435761)) {      // zmiana strony rysuje tylko ta ramke
      if (this.full_ || this.cache_[11] !== h) this.ring(M, BY, W - 2 * M, 146, P.warn, P.bg); else this.fill(M + 20, BY + 8, W - 2 * M - 40, 132, P.bg);
      this.cache_[11] = h;
      this.message(M + 20, BY + 42, W - 2 * M - 40, 96, P.txt, P.bg, 0, s.prompt, KW_F_L, KW_F_M);
      this.cache_[10] = h ^ this.pageI_ * 2654435761;
      this.put(M + 20, BY + 10, 640, 28, KW_F_S, P.warn, P.bg, 0, any ? s.gcodeName : 'program');
      if (this.pageN_ > 1) { v = F('%d of %d', this.pageI_ + 1, this.pageN_); this.put(W - M - 120, BY + 10, 100, 28, KW_F_S, P.lab, P.bg, 2, v); }
    }
  } else {
    let h = s.on ? 224 : 300;
    let code = s.on || s.alarm ? 0 : U_PROGS;
    if (code) this.hit(8, BY, 400, h, code, 10);
    let bg = this.pressable(10, any ? (code ? P.touch : P.bg) : code && s.progCount ? P.askbg : P.bg);
    d = F('%s|%u|%d', any ? s.gcodeName : '', bg, h);
    if (this.dirty(10, fnv(d))) {
      if (!any && code && s.progCount) this.ring(8, BY, 400, h, P.ask, bg); else if (code) this.box(8, BY, 400, h, bg); else this.fill(8, BY, 400, h, bg);
      this.put(24, BY + 10, 368, 28, KW_F_S, P.lab, bg, 0, s.on ? 'program' : any ? 'program, tap to change' : 'program');
      this.message(24, BY + 42, 368, 96, any ? P.txt : P.lab, bg, 0, any ? s.gcodeName : s.progCount ? 'none chosen' : 'no programs here yet', KW_F_L, KW_F_M);
      this.cache_[12] = this.cache_[14] = 0;
    }
    if (s.on) {
      let c = s.gcodeCmd ? s.gcodeCmd : '';
      if (this.dirty(12, fnv(c) ^ 5)) { this.fill(8, BY + 146, 400, 78, P.bg); this.put(24, BY + 146, 300, 26, KW_F_S, P.lab, P.bg, 0, 'line'); this.message(24, BY + 174, 376, 46, P.txt, P.bg, 0, c, KW_F_M, KW_F_S); }
    } else {                    // jak skonczyl sie ostatni raz
      const ends = ['', 'Finished', 'Stopped', 'Ended by E-STOP', 'Stopped by an error'];
      let e = s.end >= 0 && s.end <= 4 && any ? s.end : 0;
      let t = '', b = '';
      if (e && this.m_.runMs) t = fmtTime(idiv(this.m_.runMs + 500, 1000));
      b = F('%s%s%s', ends[e], t[0] ? ' after ' : '', t);
      if (this.dirty(12, fnv(b) ^ bg)) { this.fill(24, BY + 170, 368, 110, bg); if (e) { this.put(24, BY + 170, 300, 26, KW_F_S, P.lab, bg, 0, 'last run'); this.message(24, BY + 198, 368, 78, e === 1 ? P.txt : P.warn, bg, 0, b, KW_F_M, KW_F_S); } }
    }
  }
  let r = m0 ? 2 : 0;
  v = dia(s.x.posDu, s.measure); this.row(16, r, 'tool Ø', v, ST_LIVE, 0);
  v = num(s.z.posDu, s.measure); this.row(18, r + 1, 'tool Z', v, ST_LIVE, 0);
  if (s.on) {
    v = '';
    if (this.now_) v = fmtTime(idiv(this.m_.runMs, 1000));
    if (m0) {                   // nowe narzedzie bez duzego ekranu: Ø z pomiaru i czolo
      const lab = ['MEASURED Ø', 'Z = 0 AT THE FACE'];
      const sub = ['touch the Ø, type it', 'the tool touches the face'];
      for (let i = 0; i < 2; i++) {
        let ok = this.m_.m0 & (1 << i);
        let y = 226 + i * 77, slot = 20 + i;
        this.hit(8, y, 400, 69, i ? K_Z : U_FIELD + KW_FD_MEAS, slot);
        let bg = this.pressable(slot, P.touch);
        if (!this.dirty(slot, bg * 2 + ok)) continue;
        this.box(8, y, 400, 69, bg);
        this.put(24, y + 4, 300, 34, KW_F_M, P.txt, bg, 0, lab[i]);
        this.put(24, y + 38, 300, 26, KW_F_S, P.lab, bg, 0, ok ? 'done, tap to repeat' : sub[i]);
        if (ok) this.tick(346, y + 14, 42);
      }
      return;
    }
    { this.row(20, 2, 'time', v, ST_LIVE, 0); v = F('%d%%', s.override ? s.override : 100); this.row(22, 3, 'speed, feed', v, ST_LIVE, 0); }
    let c = '';
    let px = idiv(384 * clampi(s.progPm, 0, 1000), 4000) * 4;
    c = F('%d|%d', px, s.hold);
    if (this.dirty(24, fnv(c))) { this.fill(16, 316, px, 24, s.hold ? P.warn : P.go); this.fill(16 + px, 316, 384 - px, 24, P.touch); }
    v = F('%d %% done', idiv(s.progPm + 5, 10));
    this.text(26, 16, 344, 384, 28, KW_F_S, P.lab, P.bg, 0, v);
  } else {
    if (any && s.progNeedsSpindle && s.progRpm > 0) { v = F('%d', s.progRpm); this.row(20, 2, 'chuck, rpm', v, ST_LIVE, 0); }
    else { v = F('%d', s.progCount); this.row(20, 2, 'programs here', v, ST_LIVE, 0); }
    this.row(22, 3, 'speed, feed', '100%', ST_LIVE, 0);
  }
}

  info(w, lab, txt, fg, n, of) {
  let d = '';
  let pg = this.pageN_ > 1 ? Math.trunc(idiv(this.now_ - this.m_.msgAt, 3000) % this.pageN_) : 0;
  d = F('%d|%u|%d/%d|%s|%s', w, fg, n, of, lab, txt);
  let h = fnv(d);
  if (!this.full_ && this.cache_[42] === (h ^ pg * 2654435761)) return;
  this.fill(8, AY, w, AH, P.bg);
  this.cache_[43] = 0;                        // pasek przejsc lezy na tym samym polu
  let t = AY + 2;
  if (lab[0]) { this.put(16, t, w - 12, 26, KW_F_S, P.lab, P.bg, 0, lab); t += 26; }
  this.message(16, t, w - 12, AY + (of > 0 ? 80 : of < 0 ? 64 : AH) - t, fg, P.bg, 0, txt, KW_F_M, KW_F_S);
  this.cache_[42] = h ^ this.pageI_ * 2654435761;
  if (this.pageN_ > 1) { d = F('%d/%d', this.pageI_ + 1, this.pageN_); this.put(w - 34, AY + 2, 40, 26, KW_F_S, P.lab, P.bg, 2, d); }
  for (let i = 0; i < of; i++) this.fill(16 + i * 40, AY + 84, 34, 5, i < n ? P.ask : P.line);
}

  progress(s, x, y, w, h, c) {
  let j = job(s);
  let n = passCount(s), op = s.op < 1 ? 1 : s.op > n ? n : s.op;
  let f = 0;
  if (s.op >= 1 && j.len > 0) {
    if (s.mode === 5) f = labs(labs(s.x.posDu) - j.v[2]) / j.len;
    else if (s.mode === 6) f = labs(labs(s.x.posDu) - j.v[2]) / (j.depth * op / n);
    else f = labs(s.z.posDu - j.v[0]) / j.len;
  }
  f = f > 1 ? 1 : f;
  let one = n > 12;
  let gap = n > 8 ? 4 : 6, sw = one ? w : idiv(w - gap * (n - 1), n), px = idiv(Math.trunc(sw * (one ? (op - 1 + f) / n : f)), 4) * 4;
  let d = '';
  d = F('%d|%d|%u|%d', n, one ? 0 : op, c, x);
  if (this.dirty(43, fnv(d))) {
    for (let i = 0; i < (one ? 1 : n); i++) this.fill(x + i * (sw + gap), y, sw, h, !one && i < op - 1 ? c : P.touch);
    this.segPx_ = 0;
  }
  if (px > this.segPx_) { this.fill(x + (one ? 0 : (op - 1) * (sw + gap)) + this.segPx_, y, px - this.segPx_, h, c); this.segPx_ = px; }
}

  drawAction(s) {
  let j = job(s);
  let pm = j.pm, prog = s.mode === 9, typed = s.numActive;
  let small = '', big = '', ml = '', ms = '', mb = '', a = '', b = '', nm = '';
  let prompt = s.prompt ? s.prompt : '';
  let step = s.kbdToPi || s.alarm || s.on ? 0 : j.step;
  let over = overLimit(s);
  let fg = P.txt, mc = P.act, mf = P.on;
  let code = 0, sideCode = 0, n = 0, of = 0;
  let sl = '', ss = '';
  const WIDE = 0, SIDE = 1, HOLD = 2; let lay = WIDE;

  if (s.alarm) {                // alarm: zadnego START, tekst mowi, co zrobic
    big = F('%s', afterFirst(s.alarm));
    big = cap(big);
    small = F('what to do');
    ml = F('NOT READY'); ms = F('nothing can move now');
    mc = P.bg; mf = P.unset;
  } else if (s.on) {
    let np = passCount(s), op = s.op < 1 ? 0 : s.op > np ? np : s.op;
    if (s.hold === 2) {
      lay = HOLD;
      if (prog) {
        a = fmtTime(this.now_ ? idiv(this.m_.runMs, 1000) : -1);
        small = F('%d %%%s%s', idiv(s.progPm + 5, 10), a[0] ? ', ' : '', a);
        let own = !this.m_.m0 && prompt[0] && !begins(prompt, 'Paused');
        big = F('%s', this.m_.m0 ? 'Your turn' : own ? prompt : 'Waits for you');
        if (own) small = '';
        big = cutAt(big, '. START');            // START jest tuz obok
      }
      else if (pm) {
        if (offNow(s)) { small = F('pass %d of %d', op ? op : 1, np); big = F('press RESET'); }
        else { small = F('paused in'); big = F('pass %d of %d', op ? op : 1, np); }
        if (s.cutoff && s.mode === 6) { small = F('%s', offNow(s) && begins(prompt, 'Blade') ? 'blade in the cut' : ''); big = F('%s', offNow(s) ? 'press RESET' : 'Paused'); }
      }
      else big = F('%s', offNow(s) ? 'Press RESET' : 'Paused');
      fg = P.warn;
    } else {
      if (prog) big = F('%s', s.gcodeCmd && !(prompt !== s.gcodeCmd) ? 'Program runs' : prompt[0] ? prompt : 'Program runs');
      else if (!pm) big = F('%s', s.note ? prompt : s.mode === 1 ? (s.duprDu >= 0 ? 'Feeds to the centre' : 'Feeds outward') : s.duprDu >= 0 ? 'Feeds to the chuck' : 'Feeds to the tailstock');
      else if (s.note) big = F('%s', prompt);
      else if (s.hold === 1) big = F('Stops after pass %d of %d', op ? op : 1, np);
      else if (op === 0) big = F('Goes to the start corner');
      else if (s.mode === 6 && s.cutoff) big = F('Cutting off');
      else big = F('Pass %d of %d', op, np);
      if (s.sync) small = F('waiting for the spindle mark');
      if (s.note || s.hold || s.promptKind === KW_P_WARN || (prog && s.promptKind === KW_P_ASK)) fg = P.warn;
    }
    ml = F('%s', pm || prog ? 'STOP CYCLE' : 'STOP FEED');
    ms = F('%s', s.rpm ? 'the spindle keeps turning' : prog ? 'ends the program' : pm ? 'ends the cycle' : 'ends the feed');
    mc = P.stop; code = K_OFF;
  } else if (canMeasure(s)) {
    small = F('%d %s cut', s.passes, s.passes === 1 ? 'pass' : 'passes');
    big = F('%s', typed ? 'Is this right?' : s.note ? prompt : 'Done. Measure it');
    if (s.note && !typed) fg = P.warn;
    ml = F(typed ? 'MEASURED Ø = %s' : 'MEASURED Ø', typed ? s.numText : '');
    ms = F('%s', typed ? 'or # on the keypad' : 'type what you measured');
    code = typed ? KW_MEASURED : U_FIELD + KW_FD_MEAS;
    if (typed) { lay = SIDE; sl = 'DEL'; sideCode = K_BACKSPACE; }
  } else if (s.done === 1 && s.mode === 6) {
    big = F('%s', s.note ? prompt : 'The part is off');
    if (s.partLenDu > 0) { a = num(s.partLenDu, s.measure); small = F('%s long', a); }
    ml = F('NEXT PART'); ms = F('same sizes'); code = KW_NEWPART;
  } else if (s.done === 1) {
    small = F('%d %s cut', s.passes, s.passes === 1 ? 'pass' : 'passes');
    big = F('%s', s.note ? prompt : s.mode === 7 ? 'Try it. Do not move the part' : 'Done. Measure it');
    if (s.note) fg = P.warn;
    if (s.mode === 7) { ml = F('ONE MORE PASS'); ms = F('same depth'); code = KW_SPRING; }
    else { ml = F('NEW PART'); ms = F('all passes again'); code = KW_NEWPART; }
  } else if (this.askZero(s)) {        // najpierw zero X, inaczej wpisane Ø nic nie znacza
    small = F('X is not set yet');
    big = F('%s', typed ? 'Is this right?' : s.note ? prompt : insideNow(s) ? 'Touch the hole' : 'Touch the bar');
    if (s.note && !typed) fg = P.warn;
    ml = F(typed ? 'MEASURED Ø = %s' : 'MEASURED Ø', typed ? s.numText : '');
    ms = F('%s', typed ? 'or # on the keypad' : 'type what you measure');
    code = typed ? KW_MEASURED : U_FIELD + KW_FD_MEAS;
    lay = SIDE; sl = typed ? 'DEL' : 'SKIP'; sideCode = typed ? K_BACKSPACE : U_SKIP;
  } else if (over.f && !typed) {  // wymiar za granica maszyny: nie ma START, jest poprawka
    const where = ['behind the chuck limit', 'past the tailstock limit', 'past the X limit'];
    nm = F('%s', kwFieldName(s, over.f));
    big = F('%s is %s', nm, where[over.which]);
    if (s.note) big = F('%s', prompt);
    fg = P.warn;
    nm = upper(nm);
    ml = F('CHANGE %s', nm);
    a = kwFmtLen(idiv(over.du + 999, 1000) * 1000, s.measure, 1);
    ms = F('%s %s %s', a, s.measure ? 'inch' : 'mm', where[over.which]);
    code = U_FIELD + over.f;
    lay = SIDE; sl = 'LIMIT'; ss = 'change'; sideCode = U_LIM_AGAIN;
  } else if (step) {
    let isX = step === KW_FD_XOUT || step === KW_FD_XIN;
    n = j.n; of = j.of;
    nm = F('%s', kwFieldName(s, step));
    nm = upper(nm);
    let go = '', tip = 'or type it';
    if (step === KW_FD_START) { go = 'Drive to the start corner'; tip = s.mode === 3 ? (s.aux ? 'over the Ø, level with the face' : 'in the hole, level with the face') : s.aux || s.mode === 5 ? 'over the Ø, off the face' : 'in the hole, off the face'; }
    else if (step === KW_FD_THREAD) { go = 'Which thread?'; tip = 'it sets the pitch and both Ø'; }
    else if (step === KW_FD_RATIO) { go = 'Which taper?'; tip = 'Morse, 1 : n or an angle'; }
    else if (step === KW_FD_PARTLEN) { go = 'How long is the part?'; tip = 'type it, or drive there'; }
    else if (step === KW_FD_BLADE) { go = 'How wide is the blade?'; tip = 'measure it'; }
    else if (s.mode === 6 && s.cutoff) { let d1 = step === j.ro[2]; go = d1 ? 'Which bar Ø?' : 'Cut to which Ø?'; tip = d1 ? 'or drive to it' : '0 = the centre, tube: hole Ø'; }
    else if (step === j.ro[0]) {
      a = kwFmtLen(2 * leadDu(s), s.measure, 1);      // rozbieg: Z musi nadazyc, zanim noz dotknie
      b = F('%s or more', a);
      go = s.duprDu < 0 ? 'Drive to the chuck end' : 'Drive off the face'; tip = s.duprDu < 0 ? 'a left thread starts there' : b;
    } else if (step === j.ro[1]) go = s.mode === 5 ? 'How far in Z?' : 'Drive to the end';
    else if (step === j.ro[2]) { go = s.mode === 7 ? (s.aux ? 'Which thread Ø?' : 'Which hole Ø?') : insideNow(s) ? 'Drive to the hole Ø' : 'Drive to the bar Ø'; if (s.mode === 6) tip = 'Z = the chuck-side edge'; }
    else if (step === KW_FD_THICK) { go = s.aux ? 'Which big end Ø?' : 'Which small end Ø?'; tip = 'or set end Z'; }
    else if (s.mode === 3) { go = s.aux ? 'Which small end Ø?' : 'Which big end Ø?'; tip = isChamfer(s) ? (s.aux ? 'bar Ø minus 2 × chamfer' : 'hole Ø plus 2 × chamfer') : s.aux ? '0 = a sharp point' : 'at start Z'; }
    else if (s.mode === 7) go = s.aux ? 'Which root Ø?' : 'Which thread Ø?';
    else { go = s.mode === 5 ? 'Which end Ø?' : s.mode === 6 ? 'How deep? End Ø' : 'Which end Ø?'; if (s.mode === 5) tip = '0 = the centre'; if (s.mode === 6) tip = 'Z = the chuck-side edge'; }
    small = F('%d of %d: %s', n, of, tip);
    if (kwTextW(KW_F_S, small) > (step === KW_FD_START ? 388 : 276)) small = F('%s', tip);
    if (s.note) { small = ''; big = F('%s', prompt); fg = P.warn; }     // odmowa jest wazniejsza niz pytanie
    else big = F('%s', typed ? 'Is this right?' : go);
    if (step === KW_FD_THREAD) { ml = F('CHOOSE'); ms = F('metric, UN or G'); code = U_PICK; }
    else if (step === KW_FD_RATIO) {
      let c45 = labs(s.coneE5 - 200000) <= 1;
      if (c45 && s.coneE5 > 0) { lay = SIDE; sl = 'OTHER'; ss = 'taper'; sideCode = U_TAPER; }
      ml = F(c45 ? '45° CHAMFER' : 'CHOOSE'); ms = F(c45 ? 'use it' : 'or type the angle'); code = c45 ? U_CHAMFER45 : U_TAPER;
    } else if (step === KW_FD_START) {
      a = dia(s.x.posDu, s.measure); b = num(s.z.posDu, s.measure);
      ml = F('SET START HERE'); mb = F('Ø%s  Z %s', a, b);
      code = KW_FIELD_HERE + KW_FD_START;
    } else {
      lay = SIDE;
      if (typed) {
        let len = step === KW_FD_THICK ? taperLen(s, s.numDu) : -1;
        ml = F('%s = %s', nm, s.numText);
        if (len > 0) { a = num(lround(len), s.measure); ms = F('%s long, or # on the keypad', a); } else ms = F('or # on the keypad');
        code = KW_FIELD_SET + step; sl = 'DEL'; sideCode = K_BACKSPACE;
      } else {
        sl = 'TYPE'; ss = '123'; sideCode = U_FIELD + step; code = KW_FIELD_HERE + step;
        if (step === KW_FD_PARTLEN) {      // przecinak stoi tam, gdzie ma ciac
          code = KW_FIELD_HERE + KW_FD_ZL;
          a = num(s.z.posDu - (s.edgeTail ? 0 : s.bladeDu), s.measure);
          ml = F('CUT HERE, PART LENGTH'); mb = F('%s', a);
        } else if (step === KW_FD_BLADE || (s.mode === 6 && s.cutoff && step === j.ro[3])) {      // tylko do wpisania
          lay = WIDE; code = U_FIELD + step;
          ml = F('TYPE %s', step === KW_FD_BLADE ? 'THE WIDTH' : 'THE END Ø'); ms = F('here or on the keypad');
        } else
        if (step === KW_FD_THICK) { ml = F(s.aux ? 'UP TO THE BAR' : 'DOWN TO THE HOLE'); a = dia(j.v[2], s.measure); mb = F('Ø%s', a); }
        else {
          ml = F('SET %s HERE', nm);
          if (isX) a = dia(s.x.posDu, s.measure); else a = num(s.z.posDu, s.measure);
          mb = F('%s', a);
        }
      }
    }
  } else {
    let any = s.gcodeName && s.gcodeName[0], none = prog && !any, miss = pm && !j.all, off = offNow(s) && (pm || s.mode <= 1 || prog), check = s.setupIndex > 0;
    let man = prog && s.spinManual && s.progNeedsSpindle, lim = askLimits(s) && !none && !miss && !s.note;
    ml = F('START');
    mc = P.go; code = K_ON;
    if (none) {
      big = F('%s', s.note || s.promptKind === KW_P_WARN ? prompt : s.progCount ? 'Choose a program' : 'Nothing to run yet');
      if (s.progCount) { ml = F('CHOOSE'); ms = F('which program?'); mc = P.act; code = U_PROGS; }
      else { ms = F('send one from the big screen'); mc = P.bg; mf = P.unset; code = 0; }
      if (s.note) fg = P.warn;
    } else if (lim) {             // po wlaczeniu: ELS nie wie, czy os ktos przesunal reka
      big = F('%s', s.hasLim[0] && !s.hasLim[1] && !s.hasLim[2] ? 'Is the chuck limit still right?' : 'Are the limits still right?');
      fg = P.warn;
      ml = F('STILL RIGHT'); ms = F('then START works'); mc = P.act; code = KW_LIM_OK;
      lay = SIDE; sl = 'SET'; ss = 'again'; sideCode = U_LIM_AGAIN;
    } else {
      if (man) { mc = P.bg; mf = P.unset; ms = F('set SPINDLE to AUTO'); }
      else if (miss || off) { mc = P.bg; mf = P.unset; ms = F('%s', miss ? 'set all sizes first' : 'press RESET first'); if (miss) code = 0; }
      else if (check) ms = F(prog ? 'press again to run' : 'moves now');
      else if (pm || prog) ms = F('1st press: check, 2nd: run');
      else ms = F('%s', s.mode === 1 ? (s.duprDu >= 0 ? 'feeds to the centre' : 'feeds outward') : s.duprDu >= 0 ? 'feeds to the chuck' : s.mode === 0 ? 'feeds to the tailstock' : '');
      let plain = !prompt[0] || !(prompt !== 'Ready') || (s.done === 2 && begins(prompt, 'One pass'));
      big = F('%s', plain ? 'Ready' : prompt);
      if (off && !miss && !s.note && begins(prompt, 'Spindle off')) { big = F('Press RESET'); plain = false; }
      if (man && !s.note) { big = F('Set SPINDLE to AUTO'); fg = P.warn; }
      if (s.note || s.promptKind === KW_P_WARN || (check && !off)) fg = P.warn;
      if (s.kbdToPi || s.note) small = '';
      else if (prog && check && !off) {      // drugie nacisniecie: program sam wlaczy wrzeciono
        let rn = '';
        rn = F('Run %s?', s.gcodeName);
        if (kwTextW(KW_F_M, rn) > 276) rn = F('Run it?');
        if (!s.progNeedsSpindle) { small = F('is the way clear?'); big = F('%s', rn); }
        else if (s.progRpm > 0) big = F('%s The chuck will turn at %d', rn, s.progRpm);
        else big = F('No speed in the program: use SPEED knob');
      }
      else if (prog) small = F('%s', man ? 'this program needs the spindle' : off ? 'the machine is off' : 'G-code from the big screen');
      else if (off && begins(prompt, 'Spindle off')) small = F('the spindle is off');
      else if (pm && j.all) {
        let each = passDepth(s, j), deep = s.mode === 5 || (s.mode === 4 && !s.aux) ? 10000 : 15000;
        a = kwFmtLen(each, s.measure, 2);
        if (s.done === 2) {
          if (s.takeDu > 0) { b = num(s.takeDu, s.measure); small = F('%s to take off the Ø', b); } else small = F('same size again');
          if (plain) big = F('One pass left');
        } else if (check) small = F('is the way clear?');
        else if (s.mode === 6 && s.cutoff) {
          a = num(s.partLenDu, s.measure); small = F('part %s long', a);
          if (plain) { big = about(cutTime(s, j, 1, j.len)); if (!big[0]) big = F('Ready'); }
        }
        else {
          if (s.mode === 7) { a = kwFmtLen(lround(j.depth * (1 - passLeft(s, j, 1))), s.measure, 2); small = F('%d passes, first %s deep', s.passes, a); if (s.starts > 1) small = F('%d passes x %d starts', s.passes, s.starts); }
          else small = F('%d %s, %s %s deep', s.passes, s.passes === 1 ? 'pass' : 'passes', a, s.measure ? 'inch' : 'mm');
          let shortRun = s.mode === 7 && s.duprDu > 0 && j.v[0] <= 0 && j.v[0] > -2 * leadDu(s);
          let cone = coneOf(s, j);
          let early = s.mode === 3 && cone.early;
          if (plain) {
            big = about(cutTime(s, j, 0, 0));
            if (!big[0]) big = F('Ready');
            if (s.mode !== 7 && s.mode !== 6 && each > deep) { big = F('Deep cut: more passes?'); fg = P.warn; }
            else if (shortRun) { a = kwFmtLen(2 * leadDu(s), s.measure, 1); small = F('start Z is too close'); big = F('%s off the face', a); fg = P.warn; }
            else if (early) { a = num(j.v[0] + lround(cone.len), s.measure); small = F('%s at Z %s', s.aux ? 'reaches the bar' : 'reaches the hole', a); }
          }
        }
      } else if (!pm) { if (plain) big = F('%s', s.spinManual ? 'SPEED drives the spindle' : 'Ready to feed'); }
      if (lim) {}
      else if (check && !miss) { lay = SIDE; sl = 'NO'; ss = 'cancel'; sideCode = K_OFF; }
      else if ((s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB) && !prog) { lay = SIDE; sl = 'CLEAR'; ss = 'sizes'; sideCode = KW_FIELD_CLEAR; }
    }
  }

  if (this.actSig_ !== lay + 1) {
    if (!this.full_) this.fill(8, AY, 400, AH, P.bg);
    this.cache_[41] = this.cache_[42] = this.cache_[43] = this.cache_[44] = 0;
    this.actSig_ = lay + 1;
  }
  // START obok STOP pojawia sie sam (pauza): przez chwile nie reaguje, zeby palec idacy do STOP nie ruszyl noza
  if ((lay === HOLD) !== this.startShown_) { this.startShown_ = lay === HOLD; this.startAt_ = this.now_; }
  if (mc === P.bg) { this.hit(RX, AY, RW, AH, code, 40); let d = ''; d = F('g%s|%s', ml, ms); if (this.dirty(40, fnv(d))) { this.ring(RX, AY, RW, AH, P.line, P.bg); this.put(RX + 8, AY + 9, RW - 16, 46, KW_F_L, mf, P.bg, 1, ml); this.put(RX + 8, AY + 57, RW - 16, 26, KW_F_S, P.lab, P.bg, 1, ms); } }
  else this.mainButton(40, RX, RW, mc, mf, ml, ms, mb, code);
  if (lay === SIDE) this.button(41, 304, AY, 104, AH, P.touch, P.txt, KW_F_M, sl, ss, sideCode);
  if (lay === HOLD) {
    let off = offNow(s) && (!prog || begins(prompt, 'Spindle') || begins(prompt, 'Set F'));
    this.button(44, 184, AY, 196, AH, off ? P.touch : P.go, off ? P.lab : P.on, KW_F_L, 'START', off ? 'first RESET' : 'continue', K_ON);
    this.info(168, small, big, fg, 0, pm ? -1 : 0);
    if (pm) this.progress(s, 16, AY + 78, 156, 8, P.warn);
  } else if (s.on && pm) {
    this.info(400, small, big, fg, 0, -1);
    this.progress(s, 16, AY + 68, 384, 20, s.hold ? P.warn : P.go);
  } else this.info(lay === SIDE ? 288 : 400, small, big, fg, n, of);
}

  steel(xr, xl, rf, rs) {
  for (let b = 0; b < 5; b++) {
    let a = CL + b * 24, z = a + 24 > rs ? rs : a + 24, m = clampi(rf, a, z);
    this.fill(52, a, xr - 52, m - a, P.steel[b]);
    this.fill(52, m, xl - 52, z - m, P.steel[b]);
  }
}

  arrowV(x, y1, y2, c) {
  let s = y2 > y1 ? 1 : -1;
  this.fill(x - 5, y1 < y2 ? y1 : y2, 11, labs(y2 - y1), P.well);       // ciemne tlo: niebieski na metalu jest nieczytelny
  this.fill(x - 1, y1 < y2 ? y1 : y2, 3, labs(y2 - y1), c);
  for (let i = 1; i < 5; i++) this.fill(x - i, s > 0 ? y2 - 2 * i - 1 : y2 + 2 * i, 2 * i + 1, 2, c);
}

  arrowH(x1, x2, y, c) {
  let s = x2 > x1 ? 1 : -1;
  this.fill(x1 < x2 ? x1 : x2, y - 1, labs(x2 - x1), 3, c);
  for (let i = 1; i < 5; i++) this.fill(s > 0 ? x2 - 2 * i - 1 : x2 + 2 * i, y - i, 2, 2 * i + 1, c);
}

  cutter(kind, x, y, inn, w, low) {
  const r = (dx, dy, ww, h, c) => { this.fill(x + dx, inn ? y - dy - h : y + dy, ww, h, c); };
  if (kind === 2) {
    // ostrze jest dlugie: oprawka zostaje pod pretem (low), nawet gdy przecinak dochodzi do osi
    let len = low - y + 6 > 38 ? low - y + 6 : 38;
    r(0, 0, w, 8, P.tool); r(2, 8, w - 4, inn ? 14 : len - 8, P.hold);
    if (inn) r(0, 16, SKR - 4 - x, 10, P.hold); else r(-4, len, w + 10, 26, P.hold);
    return;
  }
  if (inn) r(6, 14, SKR - 4 - x - 6, 12, P.hold); else r(kind === 3 ? -13 : 3, 18, 27, 36, P.hold);
  if (kind === 3) { for (let i = 0; i < 8; i++) { let h = i + 1; r(-h, 2 * i, 2 * h + 1, 2, P.tool); } r(-9, 16, 19, inn ? 4 : 6, P.tool); return; }
  for (let i = 0; i < 7; i++) r(idiv(i, 3), 2 * i, 4 + 3 * i - idiv(i, 3), 2, P.tool);
  r(2, 14, 22, inn ? 4 : 8, P.tool);
}

  sketch(k) {
  this.fill(8, BY, 400, 216, P.well);
  // uchwyt i szczeka
  this.fill(8, CL, 40, 176, P.chuck); this.fill(48, CL, 4, 176, P.line);
  let cutW = k.xR - k.xL;
  let A = P.ask;
  if (k.mode === 5) {                         // FACE: material znika od czola, w kierunku osi
    let x = k.xL + Math.trunc((k.xR - k.xL) * k.qPrev);
    this.steel(k.xL, k.xL, RO, RO);
    for (let b = 0; b < 5; b++) { let a = CL + b * 24, z = clampi(k.yR, a, a + 24); this.fill(k.xL, a, k.xR - k.xL, z - a, P.steel[b]); }
    this.fill(k.xL, k.yR, x - k.xL, k.yS - k.yR, P.cut);
    for (let i = 1, last = -9; i < k.n; i++) { let xx = k.xR - idiv(cutW * i, k.n); if (xx < x && labs(xx - last) >= 5) { this.fill(xx, k.yR, 1, k.yS - k.yR, P.cutLine); last = xx; } }
    if (k.fin) this.fill(k.xL, k.yR, k.fin, k.yS - k.yR, P.fin);
  } else if (k.mode === 6) {                  // GROOVE, CUTOFF: czesc, ktora odpadnie, jest jasniejsza
    if (k.in) { this.steel(FACE, FACE, RO, RO); this.fill(66, CL, FACE - 66, k.yS - CL, P.well); }
    else this.steel(FACE, FACE, RO, RO);
    if (k.cut && !k.done) for (let b = 1; b < 5; b++) this.fill(k.xR, CL + b * 24, FACE - k.xR, 24, P.steel[b - 1]);
    if (k.cut && k.done) this.fill(k.xL, CL, FACE + 1 - k.xL, RO - CL, P.well);
    else this.fill(k.xL, k.in ? k.yS : k.yR, k.xR - k.xL, labs(k.yR - k.yS), k.done ? P.well : P.cut);
  } else if (k.mode === 7) {                  // THREAD: zarys zebow, glebszy z kazdym przejsciem
    this.steel(FACE, FACE, RO, RO);
    if (k.in) this.fill(66, CL, FACE - 66, k.yS - CL, P.well);
    let c = k.ask === KW_FD_THREAD ? A : P.well;
    for (let x = k.xL; x + 18 <= k.xR; x += 20) for (let i = 0; i < 4; i++) this.fill(x + 2 + 2 * i, k.in ? k.yS + i * 3 : k.yS - 3 - i * 3, 15 - 4 * i, 3, c);
  } else if (k.mode === 3 || k.mode === 4 || k.mode > 7) {   // TURN, BORE, TAPER, CHAMFER
    let flat = k.yR === k.yL;
    this.steel(FACE, flat && !k.in ? k.xL : FACE, flat && !k.in ? k.yR : RO, RO);
    if (k.in) this.fill(66, CL, FACE - 66, k.yS - CL, P.well);
    else if (flat && k.xR < FACE) for (let b = 0; b < 5; b++) { let a = CL + b * 24, m = clampi(k.yR, a, a + 24); this.fill(k.xR, m, FACE - k.xR, a + 24 - m, P.steel[b]); }
    let span = k.yS - k.yR;
    if (flat) {                              // walec: pas do zebrania, linie przejsc, zielony naddatek
      let top = k.yR + Math.trunc(span * k.qPrev);
      if (k.in) this.fill(k.xL, k.yS, cutW, top - k.yS, P.well);         // to juz zebrano
      this.fill(k.xL, k.in ? top : k.yR, cutW, labs(top - k.yR), P.cut);
      for (let i = 1, last = -9; i < k.n; i++) {
        let y = k.yS - idiv(span * i, k.n);
        if ((k.in ? y > top : y < top) && labs(y - last) >= 5) { this.fill(k.xL, y, cutW, 1, P.cutLine); last = y; }
      }
      if (k.fin) this.fill(k.xL, k.in ? k.yR - k.fin : k.yR, cutW, k.fin, P.fin);
    } else {                                 // stozek: poziome paski miedzy zarysem koncowym a tym, co juz zebrano
      let lo = k.in ? k.yS : k.yR, hi = k.in ? k.yR : k.yS, sh = Math.trunc(span * k.qPrev), dy = k.yL - k.yR;
      for (let y = lo; y < hi; y += 4) {
        let yc = y + 2, h = y + 4 > hi ? hi - y : 4;
        let xf = clampi(k.xR - idiv((yc - k.yR) * cutW, dy), k.xL, k.xR), xb = clampi(k.xR - idiv((yc - sh - k.yR) * cutW, dy), xf, k.xR);
        if (k.steps) xb = (k.in ? yc < k.yS + sh - span : yc > k.yR + sh) ? xf : k.xR;       // schodek zdjety w calosci
        this.fill(xf, y, xb - xf, h, P.cut);
        this.fill(xb, y, k.xR - xb, h, P.well);
      }
      if (!k.done) for (let i = 1, last = -9; i < k.n; i++) {      // przejscia: schodki wzdluz osi albo rownolegle do stozka
        let d = idiv(span * i, k.n), y = k.yS - d;
        if (labs(d - last) < 5) continue;
        if (k.steps) { if (labs(span) - labs(d) < 4 || labs(d) < labs(span) * (1 - k.qPrev) + 1) continue; let x = clampi(k.xR - idiv((y - k.yR) * cutW, dy), k.xL, k.xR); this.fill(x, y, k.xR - x, 1, P.cutLine); }
        else if (k.qPrev >= 1) { let x = clampi(k.xR - idiv((k.yS - (k.yR + span - d)) * cutW, dy), k.xL, k.xR); this.out('line %d,%d,%d,%d,%u', k.xR, y, x, x > k.xL ? k.yS : k.yL + span - d, P.cutLine); }
        last = d;
      }
      for (let i = 0; i < 2; i++) this.out('line %d,%d,%d,%d,%u', k.xR, k.yR + i, k.xL, k.yL + i, k.ask === KW_FD_RATIO ? A : k.fin ? P.fin : P.cutLine);
    }
  } else {                                   // FEED, FEED X, reszta: pret i strzalka kierunku
    this.steel(FACE, FACE, RO, RO);
  }
  this.fill(52, RO, 30, 40, P.chuck); this.fill(52, RO, 30, 2, P.line); this.fill(52, RO + 38, 18, 18, P.chuck);
  if (k.lc) { this.hatch(k.lc - 28 < 52 ? 52 : k.lc - 28, RO + 2, k.lc - 28 < 52 ? k.lc - 52 : 28, SKB - RO - 4); this.fill(k.lc, RO + 2, 3, SKB - RO - 4, P.danger); }
  if (k.lt) { this.hatch(k.lt, CL + 4, SKR - k.lt, RO - CL - 4); this.fill(k.lt - 3, CL + 4, 3, RO - CL - 4, P.danger); }
  if (k.lx) { this.fill(k.lc ? k.lc : 84, SKB - 3, SKR - (k.lc ? k.lc : 84), 3, P.danger); }
  for (let x = 20; x < 400; x += 48) this.fill(x, CL - 1, x + 38 > 400 ? 400 - x : 38, 1, P.lab);      // os

  // jeden podswietlony wymiar
  let bx = k.in ? 96 : 230, by = k.yR;
  if (k.ask === KW_FD_START) {
    let y = k.yS;
    this.fill(k.tx, CL, 1, y - CL, A); this.fill(k.xR < FACE ? k.xR : FACE, y, k.tx - (k.xR < FACE ? k.xR : FACE) + 8, 1, A);
    this.out('cirs %d,%d,6,%u', k.tx, y, A);
    if (k.in) this.put(96, 218, 220, 34, KW_F_M, A, P.well, 2, k.lab, 3); else this.put(96, 250, 226, 34, KW_F_M, A, P.well, 2, k.lab, 3);
  } else if (k.ask === KW_FD_THREAD || k.ask === KW_FD_RATIO) {
    this.put(k.mode === 7 ? 96 : 60, k.in ? 214 : 222, 226, 34, KW_F_M, A, P.well, k.in ? 1 : 2, k.lab, 3);
  } else if (k.ask === KW_FD_BLADE) {         // przecinak: szerokosc
    this.fill(k.xL - 40, 236, 40, 3, A); this.fill(k.xR, 236, 40, 3, A);
    for (let i = 1; i < 5; i++) { this.fill(k.xL - 2 * i, 237 - i, 2, 2 * i + 1, A); this.fill(k.xR + 2 * i - 2, 237 - i, 2, 2 * i + 1, A); }
    this.put(k.xR + 44, 220, 130, 34, KW_F_M, A, P.well, 0, k.lab, 3);
  } else if (k.ask === 100 || k.ask === 105) { // Z: linia konca i strzalka od czola
    let x = k.ask === 105 ? k.xR : k.xL;
    if (k.in) { this.fill(x - 1, CL + 4, 3, 170, A); this.arrowH(FACE, x, 246, A); }
    else { this.fill(x - 1, k.yR - 16 < CL ? CL : k.yR - 16, 3, 246 - (k.yR - 16 < CL ? CL : k.yR - 16) + 6, A); this.arrowH(FACE, x, 246, A); }
    this.fill(FACE, RO, 1, 44, P.line);
    let w = kwTextW(KW_F_M, k.lab) + 8, c = idiv(FACE + x, 2) - idiv(w, 2);
    this.put(k.ask === 105 && c < x + 6 ? x + 10 : clampi(c < x + 6 ? x - w : c, 84, FACE - w), 252, w, 34, KW_F_M, A, P.well, 1, k.lab, 3);
  } else if (k.ask === 101) {                 // start Z: kawalek przed czolem
    let x = k.xR < FACE ? k.xR : FACE + 34;
    this.fill(x, CL + 20, 3, 60, A); this.arrowH(FACE, x, CL + 50, A);
    this.put(330, CL + 84, 76, 34, KW_F_M, A, P.well, 0, k.lab, 3);
  } else if (k.ask) {                        // Ø: strzalka od osi
    if (k.ask === 102) by = k.yS;
    else if (k.ask === 104) { by = k.yL; bx = k.xL + 1; }
    else if (k.mode === 3) bx = k.xR - 3;
    else if (k.mode === 6) bx = k.xL - 16;
    else if (k.mode === 5) bx = k.xL + idiv(k.xR - k.xL, 2);
    if (by < CL + 14) by = CL + 14;
    this.arrowV(bx, CL, by, A);
    let w = kwTextW(KW_F_M, k.lab) + 4;
    let right = bx + 8 + w < (k.in ? FACE : k.mode === 3 && k.ask === 104 ? FACE + 60 : FACE);
    let ty = k.in ? CL + 2 : CL + 14;
    if (by - CL < 40 && !k.in) ty = by + 8 > 250 ? 250 : by + 8;
    let lx = right ? bx + 5 : bx - 9 - w;
    this.fill(lx, ty, w + 4, 34, P.well);
    this.put(lx + 4, ty, w - 4, 34, KW_F_M, A, P.well, 0, k.lab, 3);
  }
  if (k.cut && k.ask === 0 && !k.done && FACE - k.xR > 70) this.put(k.xR + 4, CL + 30, FACE - k.xR - 8, 34, KW_F_M, P.on, P.well, 1, k.lab, 3);
  if (k.mode < 3) {
    let fx = k.mode === 1;
    if (fx) { if (k.op > 0) this.arrowV(352, 238, 168, P.go); else this.arrowV(352, 168, 238, P.go); this.cutter(1, FACE - 26, RO + 2, false, 0); }
    else { this.arrowH(k.op > 0 ? 300 : 110, k.op > 0 ? 110 : 300, 274, P.go); this.cutter(1, 200, RO + 2, false, 0); }
  }
}

  sketchMove(k) {
  if (this.skX_ === k.tx && this.skY_ === k.ty) return;
  let first = this.skX_ < 0;
  let ox = first ? k.tx : this.skX_, oy = first ? k.ty : this.skY_;
  let c = P.well;
  if (k.live || !first) {
    if (k.mode === 5) {
      let x0 = k.xL + Math.trunc((k.xR - k.xL) * k.qNow), x1 = k.xL + Math.trunc((k.xR - k.xL) * k.qPrev);
      if (first || k.ty < oy) this.fill(x0, k.ty, x1 - x0, (first ? k.yS : oy) - k.ty, c);
      if (!first) this.fill(k.tx, k.ty < oy ? k.ty : oy, 34, labs(oy - k.ty) + 58, c);
    } else if (k.mode === 6) {
      if (first) this.fill(k.xL, k.in ? k.yS : k.ty, k.xR - k.xL, labs(k.ty - k.yS), c);
      else if (k.in) { this.fill(k.xL, k.yS - 28, SKR - 4 - k.xL, 28, c); this.fill(k.xL, k.yS, k.xR - k.xL, (k.ty > oy ? k.ty : oy) - k.yS, c); }
      else { let y = k.ty < oy ? k.ty : oy; this.fill(k.xL - 4, k.yS, k.xR - k.xL + 10, SKB - k.yS, c); this.fill(k.xL, y, k.xR - k.xL, k.yS - y, c); }
    } else if (k.mode === 3 || k.mode === 4) {
      let span = k.yS - k.yR, a = Math.trunc(span * k.qNow), b = Math.trunc(span * k.qPrev), from = k.tx, to = first ? k.xR : ox, step = k.yR === k.yL ? 400 : 4;
      const now = (x) => { let y = yAt(k.yR, k.yL, k.xR, k.xL, x < k.xR ? x : k.xR); if (k.steps) { let l = k.yR + a; return k.in ? (y < l ? y : l) : (y > l ? y : l); } y += a; return k.in ? (y < k.yS ? k.yS : y) : (y > k.yS ? k.yS : y); };
      if (to > k.xR) to = k.xR;
      for (let x = from; x < to; x += step) {              // warstwa zebrana od ostatniego razu
        let w = x + step > to ? to - x : step, y0 = now(x), y1 = k.steps ? k.yR + b : y0 - a + b;
        if (k.steps && (k.in ? y1 >= y0 : y1 <= y0)) continue;
        if (step === 4) y1 += k.in ? -4 : 4;               // schodki rysunku siegaja troche dalej niz linia
        if (k.in) { if (y1 < k.yS) y1 = k.yS; this.fill(x, y1, w, y0 - y1, c); } else { if (y1 > k.yS) y1 = k.yS; this.fill(x, y0, w, y1 - y0, c); }
      }
      if (!first) {                                         // slad po starym nozu
        if (k.in) {
          let x = ox < k.tx ? ox : k.tx, top = k.yS - 30, low = oy > k.ty ? oy : k.ty;
          this.fill(x, top, k.xR - x, now(x) - top, c); this.fill(ox, top, 30, now(ox) - top, c); this.fill(k.xR, top, SKR - 4 - k.xR, low - top, c);
        }
        else { this.fill(ox, now(ox), 34, 58, c); if (k.tx < ox) this.fill(k.tx, now(k.tx), ox - k.tx, 58, c); }
      }
    } else if (k.mode === 7 && !first) {
      if (k.in) this.fill(ox < k.tx ? ox - 10 : k.tx - 10, k.yS - 28, SKR - 4 - (ox < k.tx ? ox : k.tx) + 10, 28, c);
      else this.fill(ox - 14, k.yS + 1, 32, 58, c);
    }
  }
  this.cutter(k.mode === 6 ? 2 : k.mode === 7 ? 3 : 1, k.tx, k.ty, k.in, k.xR - k.xL, k.yS);
  this.skX_ = k.tx; this.skY_ = k.ty;
}

  drawSketch(s) {
  let j = job(s);
  const k = {};
  Object.assign(k, { ask: 0, op: 0, fin: 0, lc: 0, lt: 0, lx: 0, lab: '', cut: false, steps: false, done: false, live: false });
  k.mode = s.mode; k.in = insideNow(s); k.on = s.on; k.n = passCount(s); k.qPrev = 1; k.qNow = 1;
  let d0 = j.v[2], d1 = j.v[3], z0 = j.v[0], z1 = j.v[1];        // promienie i Z, 0,1 um
  let h0 = j.has[2], h1 = j.has[3];
  let ppm = h0 && d0 > 0 ? 120.0 / d0 : 120.0 / 150000;          // px na 0,1 um: skala z Ø startowej
  let xe = j.has[1] ? FACE - clampi(Math.trunc(z1 * ppm), 48, 226) : s.mode === 3 ? 132 : 146;
  if (s.mode > 7) xe = 146;
  k.xR = j.has[0] && z0 > 0 ? FACE - clampi(Math.trunc(z0 * ppm), 14, FACE - xe - 34 > 14 ? FACE - xe - 34 : 14) : FACE;
  k.xL = xe;
  if (s.mode === 5) {
    k.xR = FACE; k.xL = FACE - (j.has[0] && j.has[1] ? clampi(Math.trunc(labs(j.v[1] - j.v[0]) * ppm), 34, 90) : 56);
    k.yS = RO; k.yR = k.yL = h1 ? CL + (d1 <= 0 ? 0 : clampi(Math.trunc(120 * d1 / (h0 && d0 > d1 ? d0 : d1 * 2)), 16, 106)) : j.step === j.ro[3] ? CL + 36 : CL;
  } else if (k.in) {
    k.yR = k.yL = CL + 84;
    k.yS = CL + (h0 && h1 && d1 > 0 ? clampi(Math.trunc(84 * d0 / d1), 42, 70) : 50);
    if (s.mode === 6) { k.xL = 180; k.xR = 206; }
    if (s.mode === 7) k.yS = CL + 70;
    if (s.mode === 3) {
      let c = coneOf(s, j);
      k.yL = k.yS;
      if (h1 && d1 > 0 && c.ok) k.yL = CL + clampi(Math.trunc(84 * (c.d / 2) / d1), k.yS - CL, 74);
    }
  } else {
    k.yS = RO;
    k.yR = k.yL = h1 ? CL + (d1 <= 0 ? 0 : clampi(Math.trunc(120 * d1 / (h0 && d0 > 0 ? d0 : d1 * 1.6)), 20, 106)) : CL + 74;
    if (s.mode === 6) { k.xL = 180; k.xR = 206; }
    if (s.mode === 7) k.yR = k.yL = RO - 12;
    if (s.mode === 3) {
      let c = coneOf(s, j);
      k.yL = RO;
      if (h1 && c.ok && h0 && d0 > 0) k.yL = CL + clampi(Math.trunc(120 * (c.d / 2) / d0), k.yR - CL + 14, 120);
    }
  }
  if (s.mode === 6 && s.cutoff) {
    k.cut = true;
    let len = s.partLenDu > 0 ? clampi(Math.trunc(s.partLenDu * ppm), 40, 190) : 130, w = s.bladeDu > 0 ? clampi(Math.trunc(s.bladeDu * ppm), 10, 26) : 16;
    k.xR = FACE - len; k.xL = k.xR - w;
    k.yR = k.yL = h1 && d1 > 0 && h0 && d0 > 0 ? CL + clampi(Math.trunc(120 * d1 / d0), 16, 100) : !h1 && j.step === j.ro[3] ? CL + 34 : CL;
    if (s.partLenDu > 0) k.lab = num(s.partLenDu, s.measure);
  }
  k.steps = s.mode === 3 && s.taperSteps;
  if (k.steps && !s.on && j.all) { k.n = stepCount(s, j) + 1; k.steps = k.n > 1; }
  k.done = !s.on && s.done === 1;
  // granice: zawsze po wlasciwej stronie konca ciecia, nawet gdy skala jest obcieta
  if (s.hasLim[0]) {
    let end = s.mode === 6 && s.cutoff ? s.partLenDu + s.bladeDu : j.has[1] ? (j.v[1] > j.v[0] ? j.v[1] : j.v[0]) : -9000000;
    k.lc = FACE - clampi(Math.trunc(s.limDu[0] * ppm), 30, 236);
    if (end > -9000000) k.lc = end > s.limDu[0] ? clampi(k.lc, k.xL + 8, FACE - 30) : clampi(k.lc, 86, k.xL - 6 > 86 ? k.xL - 6 : 86);
  }
  if (s.hasLim[1]) k.lt = clampi(FACE - Math.trunc(s.limDu[1] * ppm), FACE + 40, SKR - 14);
  if (s.hasLim[2]) k.lx = 1;
  if (j.all && finishing(s, j)) k.fin = 4;
  if (!j.pm) { k.op = s.duprDu >= 0 ? 1 : -1; k.n = 0; }

  // noz: przy pytaniu w miejscu, o ktore chodzi, w pracy tam, gdzie jest
  let st = s.alarm || s.kbdToPi || overLimit(s).f ? 0 : j.step, startX = k.xR < FACE ? k.xR : FACE + 14;
  k.tx = s.mode === 6 ? k.xL : s.mode === 7 ? FACE + 16 : startX;
  k.ty = k.in ? k.yS - 2 : k.yS + 2;
  if (s.mode === 5) k.ty = k.yS + 2;
  if (s.on && j.pm && j.all) {
    let n = k.n, op = s.op < 1 ? 1 : s.op > n ? n : s.op;
    k.live = s.op >= 1;
    k.op = k.live ? op : 0;
    let rough = stepCount(s, j);
    k.qPrev = passLeft(s, j, op - 1); k.qNow = k.live ? passLeft(s, j, op) : 1;
    if (rough) {                 // schodki: kazde przejscie konczy sie tam, gdzie zaczyna sie stozek
      k.steps = op <= rough;
      if (!k.steps) { k.qPrev = op === rough + 1 ? 0.08 : 0.03; k.qNow = op === n ? 0 : 0.03; }
    }
    let f = s.mode === 5 || s.mode === 6 ? (labs(s.x.posDu) - d0) / (d1 - d0) : (s.z.posDu - z0) / (z1 - z0);
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    if (s.mode === 5) {
      k.tx = k.xL + Math.trunc((k.xR - k.xL) * k.qNow);
      k.ty = k.yS + idiv(Math.trunc((k.yR - k.yS) * f), 6) * 6;
    } else if (s.mode === 6) k.ty = k.yS + idiv(Math.trunc((k.yR - k.yS) * f), 4) * 4;
    else if (k.live) {
      k.tx = startX - idiv(Math.trunc((startX - k.xL) * f), 6) * 6;
      if (s.mode !== 7) {
        let y = yAt(k.yR, k.yL, k.xR, k.xL, k.tx < k.xR ? k.tx : k.xR), sh = Math.trunc((k.yS - k.yR) * k.qNow);
        if (k.steps) y = k.in ? (y < k.yR + sh ? y : k.yR + sh) : (y > k.yR + sh ? y : k.yR + sh); else y += sh;
        k.ty = k.in ? (y < k.yS ? k.yS : y) : (y > k.yS ? k.yS : y);
      }
    }
  } else if (this.askZero(s)) {         // noz dotyka preta albo otworu
    k.ask = 102;
    k.lab = F('measured Ø');
    if (s.mode === 6) k.tx = k.xL; else k.tx = k.in ? 250 : 276;
    k.ty = k.in ? k.yS : k.yS + 1;
  } else if (k.done) { k.qPrev = 0; k.fin = 0; }
  else if (st) {
    k.lab = F('%s', st === KW_FD_START ? 'start corner' : st === KW_FD_THREAD ? 'thread' : st === KW_FD_RATIO ? 'taper' : kwFieldName(s, st));
    if (st === KW_FD_START || st === KW_FD_THREAD || st === KW_FD_RATIO) k.ask = st;
    else if (st === KW_FD_THICK) { k.ask = 104; }
    else if (st === KW_FD_BLADE) k.ask = st;
    else if (st === KW_FD_PARTLEN) k.ask = 105;
    else if (st === j.ro[1]) { k.ask = 100; k.tx = s.mode === 7 ? k.xL + 2 : k.xL; if (s.mode === 5) k.ty = k.yR + 2 < RO ? RO + 2 : k.ty; }
    else if (st === j.ro[0]) k.ask = 101;
    else k.ask = st === j.ro[2] ? 102 : 103;
  }
  let d = '';
  d = F('%d%d%d%d%d%d|%d,%d,%d,%d,%d|%d,%d,%d,%d|%d,%d|%s|%d|%d,%d,%d', k.mode, k.in, k.on, k.cut, k.steps, k.done, k.xR, k.xL, k.yS, k.yR, k.yL, k.op, k.n, k.ask, k.fin, Math.trunc(k.qPrev * 1000), Math.trunc(k.qNow * 1000), k.lab, k.on ? 0 : k.tx * 1000 + k.ty, k.lc, k.lt, k.lx);
  if (this.dirty(22, fnv(d))) { this.sketch(k); this.skX_ = -1; }
  if (j.pm) this.sketchMove(k);
}

  header(title, w, back) {
  this.text(50, 16, M, w, 72, kwTextW(KW_F_L, title) <= w ? KW_F_L : KW_F_M, P.txt, P.bg, 0, title);
  this.button(51, 642, M, 150, 72, P.touch, P.txt, KW_F_M, 'BACK', '', back ? back : U_MAIN);
}

  drawModes(s) {
  const codes = [K_MODE_GEARS, K_MODE_XGEAR, K_MODE_ASYNC, K_MODE_CONE, K_MODE_TURN, K_MODE_FACE,
                                K_MODE_CUT, K_MODE_THREAD, K_MODE_ELLIPSE, K_MODE_GCODE, K_MODE_Y, K_MODE_JOYSTICK, K_MODE_SLOT];
  const e = [];
  let n = 0;
  if (this.m_.more) {                // rzadkie; ELLIPSE, ASYNC, Y tylko gdy sa wlasnie wlaczone
    e[n++] = { l: kwModeName(12), sub: kwModeHint(12), code: codes[12], ico: -1, cur: s.mode === 12 };
    if (s.mode === 2 || s.mode === 8 || s.mode === 10 || s.mode === 11) e[n++] = { l: kwModeName(s.mode), sub: kwModeHint(s.mode), code: codes[s.mode], ico: -1, cur: true };
  } else {
    let ch = isChamfer(s);
    e[n++] = { l: 'TURN', sub: 'outside Ø', code: K_MODE_TURN, ico: 0, cur: s.mode === 4 && s.aux };
    e[n++] = { l: 'BORE', sub: 'inside Ø', code: U_BORE, ico: 1, cur: s.mode === 4 && !s.aux };
    e[n++] = { l: 'FACE', sub: kwModeHint(5), code: codes[5], ico: 2, cur: s.mode === 5 };
    e[n++] = { l: 'GROOVE', sub: 'in the Ø', code: codes[6], ico: 3, cur: s.mode === 6 && !s.cutoff };
    e[n++] = { l: 'CUTOFF', sub: 'part off', code: KW_CUTOFF, ico: 4, cur: s.mode === 6 && s.cutoff };
    e[n++] = { l: 'THREAD', sub: kwModeHint(7), code: codes[7], ico: 5, cur: s.mode === 7 };
    e[n++] = { l: 'TAPER', sub: kwModeHint(3), code: codes[3], ico: 6, cur: s.mode === 3 && !ch };
    e[n++] = { l: 'CHAMFER', sub: '45° edge', code: U_CHAMFER, ico: 7, cur: ch };
    e[n++] = { l: 'FEED', sub: kwModeHint(0), code: codes[0], ico: 8, cur: s.mode === 0 };
    e[n++] = { l: 'FEED X', sub: kwModeHint(1), code: codes[1], ico: 9, cur: s.mode === 1 };
    e[n++] = { l: 'PROGRAM', sub: kwModeHint(9), code: codes[9], ico: 10, cur: s.mode === 9 };
    e[n++] = { l: 'MORE', sub: 'rarely used', code: U_MORE, ico: 11, cur: s.mode === 2 || s.mode === 8 || s.mode > 9 };
  }
  this.header(this.m_.more ? 'Rarely used' : 'What do you want to do?', this.m_.more ? 600 : 370, this.m_.more ? U_MODES : 0);
  if (!this.m_.more) this.button(49, 392, M, 242, 72, P.touch, askLimits(s) ? P.warn : P.txt, KW_F_M, 'ZEROS & LIMITS', '', U_LIMITS);
  for (let i = 0; i < n; i++) {
    let x = M + (i % 3) * 264, y = LY + idiv(i, 3) * LS, slot = 52 + i;
    this.hit(x, y, 256, LH, e[i].code, slot);
    let bg = this.pressable(slot, e[i].cur ? P.txt : P.touch), fg = e[i].cur ? P.bg : P.txt;
    if (!this.dirty(slot, bg * 31 + this.m_.more)) continue;
    this.box(x, y, 256, LH, bg);
    let tx = x + 16;
    if (e[i].ico >= 0) {
      for (let k = 0; k < 6; k++) {
        let q = ICO[e[i].ico][k];
        if (!q.w) break;
        this.fill(x + 14 + q.x, y + 23 + q.y, q.w, q.h, q.c === 1 ? P.steel[2] : q.c === 2 ? (e[i].cur ? P.unset : P.lab) : q.c === 3 ? P.tool : bg);
      }
      tx = x + 88;
    }
    this.put(tx, y + 13, x + 250 - tx, 34, KW_F_M, fg, bg, 0, e[i].l);
    this.put(tx, y + 49, x + 250 - tx, 26, KW_F_S, e[i].cur ? P.line : P.lab, bg, 0, e[i].sub);
  }
}

  drawPick(s) {
  let thr = s.mode === 7;
  let tab = thr ? (this.m_.pickTab === 2 ? 2 : 1) : 0;
  if (thr) {
    let w = 124, d = 132;
    for (let i = 1; i < 3; i++) this.button(50 + i, M + (i - 1) * d, M, w, 72, tab === i ? P.txt : P.touch, tab === i ? P.bg : P.txt, KW_F_M, i === 1 ? 'METRIC' : 'INCH, G', '', i === 1 ? U_TAB_METRIC : U_TAB_INCH);
    this.button(53, M + 2 * d, M, w, 72, this.m_.pickLeft ? P.txt : P.touch, this.m_.pickLeft ? P.bg : P.txt, KW_F_M, this.m_.pickLeft ? 'LEFT' : 'RIGHT', 'hand', U_PICK_HAND);
    let st = '';
    st = F(s.starts > 1 ? '%d starts' : '1 start', s.starts);
    this.button(49, M + 3 * d, M, w, 72, s.starts > 1 ? P.txt : P.touch, s.starts > 1 ? P.bg : P.txt, KW_F_M, st, '1 to 4', K_MULTISTART);
    this.button(54, M + 4 * d, M, w, 72, P.touch, P.txt, KW_F_M, 'TYPE', 'the pitch', U_FIELD + KW_FD_FEED);
    this.button(55, M + 5 * d, M, w, 72, P.touch, P.txt, KW_F_M, 'BACK', '', U_MAIN);
  } else this.header('Which feed?', 600, 0);
  let from = tab === 0 ? 0 : tab === 1 ? KW_PICK_FEEDS : KW_PICK_FEEDS + KW_PICK_METRIC, cnt = tab === 0 ? KW_PICK_FEEDS : KW_PICK_METRIC;
  for (let i = 0; i < cnt; i++) {
    let q = kwPicks[from + i];
    let cur = q.du === labs(s.duprDu) && (q.diaDu === 0 ? true : s.pick === from + i);
    this.button(56 + i, M + (i % 4) * 198, LY + idiv(i, 4) * LS, 190, LH, cur ? P.txt : P.touch, cur ? P.bg : P.txt, KW_F_L, q.label, q.sub, KW_PICK + (q.diaDu && this.m_.pickLeft ? 100 : 0) + from + i);
  }
  if (tab === 0) this.button(68, M, LY + 3 * LS, W - 2 * M, LH, P.touch, P.txt, KW_F_M, 'ANOTHER FEED', 'type it', U_FIELD + KW_FD_FEED);
}

  drawProgs(s) {
  let pages = idiv(s.progCount + 7, 8);
  if (this.m_.progPage >= pages) this.m_.progPage = pages > 0 ? pages - 1 : 0;
  this.header('Which program?', pages > 1 ? 440 : 600, 0);
  if (pages > 1) {
    let pv = this.m_.progPage > 0, nx = this.m_.progPage < pages - 1;
    this.button(60, 470, M, 78, 72, pv ? P.touch : P.bg, pv ? P.txt : P.line, KW_F_L, '<', '', pv ? U_PROG_PREV : 0);
    this.button(61, 556, M, 78, 72, nx ? P.touch : P.bg, nx ? P.txt : P.line, KW_F_L, '>', '', nx ? U_PROG_NEXT : 0);
  }
  if (s.progCount === 0) {
    this.text(62, 16, 200, W - 32, 40, KW_F_M, P.txt, P.bg, 1, 'Nothing here yet');
    this.text(63, 16, 244, W - 32, 30, KW_F_S, P.lab, P.bg, 1, 'Send a program from the big screen. It stays on the ELS.');
    return;
  }
  let fresh = s.progPage === this.m_.progPage;      // nazwy przychodza z nastepnym odswiezeniem
  for (let i = 0; i < 8; i++) {
    let nm = fresh ? s.progs[i] : 0;
    let idx = this.m_.progPage * 8 + i;
    let cur = nm && idx === s.progIndex && s.gcodeName && !(nm !== s.gcodeName);
    if (idx < s.progCount) this.button(52 + i, M + (i % 2) * 396, LY + idiv(i, 2) * LS, 388, LH, cur ? P.txt : P.touch, cur ? P.bg : P.txt, KW_F_M, nm ? nm : '...', '', nm ? KW_PROG + idx : 0);
  }
}

  drawSettings(s) {
  this.header('Menu', 600, 0);
  let v = '', b = '';
  let w = 388, x2 = M + 396;
  this.cell(52, M, LY, w, LH, 'units', s.measure === 0 ? 'mm' : 'inch', KW_F_M, ST_LIVE, K_MEASURE);
  this.cell(54, x2, LY, w, LH, 'screen', this.m_.light ? 'light' : 'dark', KW_F_M, ST_LIVE, KW_THEME);
  this.cell(56, M, LY + LS, w, LH, 'thread insert', s.sharp ? 'sharp 60° tip' : 'full profile', KW_F_M, ST_LIVE, KW_INSERT);
  if (s.finishDu > 0) { b = kwFmtLen(s.finishDu, s.measure, 2); v = F('%s %s', b, s.measure ? 'inch' : 'mm deep'); } else v = F('same as the others');
  this.cell(58, x2, LY + LS, w, LH, 'last pass', v, KW_F_M, ST_LIVE, KW_FINISH);
  this.cell(60, M, LY + 2 * LS, w, LH, 'network', s.ip && s.ip[0] ? s.ip : 'no network', KW_F_M, ST_LIVE, 0);
  this.cell(62, x2, LY + 2 * LS, w, LH, 'big screen', s.piConnected ? 'connected' : 'not connected', KW_F_M, ST_LIVE, 0);
  this.cell(64, M, LY + 3 * LS, w, LH, 'firmware', s.fw ? s.fw : '', KW_F_M, ST_LIVE, 0);
  let any = s.hasLim[0] || s.hasLim[1] || s.hasLim[2];
  this.cell(66, x2, LY + 3 * LS, w, LH, 'zeros and limits', !any ? 'no chuck limit' : s.limitsOk ? 'set' : 'still right?', KW_F_M, ST_LIVE, U_LIMITS);
}

  drawAxisPage(s, isX) {
  let a = isX ? s.x : s.z;
  let v = '';
  let w = 388, x2 = M + 396;
  this.header(isX ? 'X, cross slide' : 'Z, carriage', 600, 0);
  if (a.active && a.enabled) v = num(isX ? 2 * labs(a.posDu) : a.posDu, s.measure);
  this.cell(52, M, LY, W - 2 * M, LH, isX ? 'tool Ø' : 'tool Z', v, KW_F_L, ST_LIVE, 0);
  this.button(54, M, LY + LS, w, LH, P.touch, P.txt, KW_F_M, isX ? 'MEASURED Ø' : 'Z = 0', isX ? 'type what you measured' : 'the tool is on the face', isX ? U_FIELD + KW_FD_MEAS : K_Z);
  this.button(55, x2, LY + LS, w, LH, P.touch, P.txt, KW_F_M, isX ? 'X = 0' : 'Z IS', isX ? 'the tool is on the centre line' : 'type where the tool is', isX ? K_X : U_FIELD + KW_FD_ZIS);
  this.button(56, M, LY + 2 * LS, w, LH, P.touch, a.enabled ? P.txt : P.warn, KW_F_M, a.enabled ? 'MOTOR OFF' : 'MOTOR ON', a.enabled ? 'to move it by hand' : 'now it is off', isX ? K_X_ENA : K_Z_ENA);
  this.button(57, x2, LY + 2 * LS, w, LH, a.hasGuide ? P.touch : P.bg, a.hasGuide ? P.txt : P.unset, KW_F_M, 'CLEAR THE TARGET', a.hasGuide ? 'sent from the big screen' : 'not set', a.hasGuide ? KW_GUIDE_CLEAR : 0);
}

  entry(s, title, label, v, st, back) {
  this.header(title, 610, back ? back : s.numActive ? KW_NUM_CANCEL : 0);       // BACK porzuca liczbe wpisana do polowy
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'DEL', '0', '.'];
  const codes = [K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_BACKSPACE, K_0, KW_DOT];
  for (let i = 0; i < 12; i++) this.button(80 + i, M + (i % 3) * 126, LY + idiv(i, 3) * LS, 118, LH, P.touch, P.txt, i === 9 ? KW_F_M : KW_F_L, keys[i], '', codes[i]);
  if (this.dirty(66, s.numActive ? 1 : 2)) {          // prawa kolumna ma inne przyciski, gdy liczba jest wpisana
    if (!this.full_) this.fill(EX, LY, EW, H - LY, P.bg);
    for (let i = 52; i < 80; i++) if (i !== 66) this.cache_[i] = 0;
  }
  if (label[0]) this.cell(52, EX, LY, EW, LH, s.numActive ? 'typed' : label, s.numActive ? s.numText : v, KW_F_L, s.numActive ? ST_TYPED : st, 0);
}

  drawTaper(s) {
  let v = '', nm = '', l = '';
  nm = taperName(s.coneE5);
  if (s.coneE5 > 0) v = taperAngle(s.coneE5);
  l = F(s.coneE5 > 0 ? 'now %s, half angle' : 'half angle', nm);
  this.entry(s, 'Which taper?', l, v, ST_LIVE, 0);
  if (s.numActive) {
    this.button(67, EX, LY + LS, EW, LH, P.act, P.on, KW_F_M, 'HALF ANGLE', 'degrees, or # on the keypad', KW_TAPER_HALF);
    this.button(68, EX, LY + 2 * LS, EW, LH, P.touch, P.txt, KW_F_M, 'FULL ANGLE', 'degrees, both sides together', KW_TAPER_FULL);
    this.button(69, EX, LY + 3 * LS, EW, LH, P.touch, P.txt, KW_F_M, '1 : N', '1 mm on the Ø per N mm', KW_TAPER_RATIO);
    return;
  }
  for (let i = 0; i < KW_TAPER_COUNT; i++) {
    let cur = s.ratioSet && labs(lround(kwTapers[i].ratio * 100000) - s.coneE5) <= 1;
    this.button(67 + i, EX + (i % 4) * 100, LY + LS + idiv(i, 4) * LS, 96, LH, cur ? P.txt : P.touch, cur ? P.bg : P.txt, KW_F_M, kwTapers[i].label, kwTapers[i].sub, KW_TAPER + i);
  }
}

  drawField(s) {
  let f = this.m_.field;
  let y1 = LY + LS, y2 = LY + 2 * LS, y3 = LY + 3 * LS;
  let t = '', v = '', sub = '', lab = '', pos = '';
  let on = s.numActive;
  let j = job(s);
  t = F('%s', f === KW_FD_ZIS ? 'Where is the tool in Z?' : kwFieldName(s, f));
  t = cap(t);
  if (f === KW_FD_MEAS || f === KW_FD_ZIS || f === KW_FD_PASSES || f === KW_FD_FEED || f >= KW_FD_BLADE) {
    if (f === KW_FD_MEAS) { v = dia(s.x.posDu, s.measure); sub = F('%s', canMeasure(s) ? '' : 'now the screen says'); }
    else if (f === KW_FD_ZIS) { v = num(s.z.posDu, s.measure); sub = F('now the screen says'); }
    else if (f === KW_FD_PASSES) { v = F('%d', s.passes); sub = F('now'); }
    else if (f >= KW_FD_BLADE) {
      let d = f === KW_FD_BLADE ? s.bladeDu : f === KW_FD_PARTLEN ? s.partLenDu : s.peckDu;
      if (d > 0) v = num(d, s.measure);
      sub = F(f === KW_FD_PARTLEN ? 'now, from the face' : f === KW_FD_BLADE ? 'now, the whole blade' : d > 0 ? 'now, back out every' : 'now: no pecking');
    }
    else { v = kwFmtPitch(labs(s.duprDu), s.measure); sub = F(s.measure ? 'now, inch/rev' : 'now, mm/rev'); }
    if (f === KW_FD_MEAS && canMeasure(s)) { v = ''; sub = F('Ø on the caliper'); }
    this.entry(s, t, sub, v, ST_ASK, 0);
    let w = f === KW_FD_MEAS ? (canMeasure(s) ? 'the end Ø stays, X is corrected' : 'sets X here') : f === KW_FD_ZIS ? 'sets Z here' : f === KW_FD_PECK && !on ? '0 = cut in one go' : 'or # on the keypad';
    if (on) this.button(67, EX, y1, EW, LH, P.act, P.on, KW_F_L, 'SET', w, f === KW_FD_MEAS ? KW_MEASURED : f === KW_FD_ZIS ? KW_ZIS : KW_FIELD_SET + f);
    else this.button(67, EX, y1, EW, LH, P.bg, P.unset, KW_F_M, 'TYPE A NUMBER', f === KW_FD_PECK ? w : 'here or on the keypad', 0);
    if (f === KW_FD_PARTLEN && s.bladeDu > 0) {
      pos = num(s.z.posDu - (s.edgeTail ? 0 : s.bladeDu), s.measure); lab = F('%s from the face', pos);
      this.button(68, EX, y2, EW, LH, P.touch, P.txt, KW_F_M, 'CUT HERE', lab, KW_FIELD_HERE + KW_FD_ZL);
    }
    if (f === KW_FD_PECK) { this.text(70, EX, y2, EW, 26, KW_F_S, P.lab, P.bg, 0, 'In this deep, 0.3 mm back to break the chip,'); this.text(71, EX, y2 + 28, EW, 26, KW_F_S, P.lab, P.bg, 0, 'then deeper. Good for soft steel.'); }
    if (f === KW_FD_PASSES && (s.mode === 3 || s.mode === 4 || s.mode === 5)) {
      lab = passText(s, j);
      if (s.mode === 3) {        // z preta czy juz zgrubnie: dwa obrazki, wybrany bialy
        this.hit(EX, y2, EW, LH, KW_TAPER_STEPS, 70);
        if (this.dirty(70, 3 + s.taperSteps + 8 * (70 === this.pressedSlot_))) for (let i = 0; i < 2; i++) {
          let c = s.taperSteps === (i === 0);
          let x = EX + i * 202;
          let bg = this.pressable(70, c ? P.txt : P.touch);
          this.box(x, y2, 194, LH, bg);
          this.roughPics(x + 77, y2 + 12, i === 0, bg);
          this.put(x + 4, y2 + 54, 186, 26, KW_F_S, c ? P.bg : P.txt, bg, 1, i ? 'already roughed' : 'from a bar');
        }
      } else if (!on && j.all) this.cell(70, EX, y2, EW, LH, 'that makes, mm deep', lab, KW_F_L, ST_LIVE, 0);
      if (s.finishDu > 0) { pos = kwFmtLen(s.finishDu, s.measure, 2); lab = F('%s %s', pos, s.measure ? 'inch' : 'mm deep'); } else lab = F('same as the others');
      this.cell(72, EX, y3, EW, LH, 'last pass, tap to change', lab, KW_F_M, ST_LIVE, KW_FINISH);
    }
    return;
  }
  let thick = f === KW_FD_THICK, isX = f === KW_FD_XOUT || f === KW_FD_XIN || thick;
  let p = thick ? { has: false, du: 0 } : stopOf(s, f);
  let du = p.du;
  let has = p.has;
  if (thick) { let c = coneOf(s, j); has = c.ok; if (has) v = num(lround(c.d), s.measure); }
  else if (has) v = num(isX ? 2 * labs(du) : du, s.measure);
  this.entry(s, t, isX ? 'now, Ø' : 'now, Z from the face', v, ST_SET, 0);
  if (isX) pos = dia(s.x.posDu, s.measure); else pos = num(s.z.posDu, s.measure);
  sub = F('the tool is at %s%s', isX ? 'Ø' : 'Z ', pos);
  let here = 'SET HERE';
  if (thick) {
    here = s.aux ? 'UP TO THE BAR' : 'DOWN TO THE HOLE';
    if (j.has[2]) { pos = dia(j.v[2], s.measure); sub = F('Ø%s', pos); } else sub = F('set the %s first', kwFieldName(s, j.ro[2]));
  }
  if (on) {
    lab = F('or # on the keypad');
    if (thick) {
      let len = taperLen(s, s.numDu);
      pos = num(lround(len), s.measure);
      if (len > 0) lab = F('the taper is %s long', pos); else lab = F(s.aux ? 'bigger than the small end' : 'smaller than the big end');
    }
    this.button(67, EX, y1, EW, LH, P.act, P.on, KW_F_L, 'SET', lab, KW_FIELD_SET + f);
    this.button(68, EX, y2, EW, LH, P.touch, P.txt, KW_F_M, here, sub, KW_FIELD_HERE + f);
  } else {
    this.button(67, EX, y1, EW, LH, P.act, P.on, KW_F_M, here, sub, KW_FIELD_HERE + f);
    this.button(68, EX, y2, EW, LH, P.bg, P.unset, KW_F_M, 'OR TYPE A NUMBER', 'here or on the keypad', 0);
  }
  this.button(69, EX, y3, EW, LH, has ? P.touch : P.bg, has ? P.txt : P.unset, KW_F_M, has ? 'CLEAR' : 'NOT SET', has ? 'only this one' : '', has ? KW_FIELD_CLEAR + f : 0);
}

  drawNum(s) {
  let t = '';
  t = F(s.numActive ? 'What is %s?' : 'Type a number', s.numActive && s.numText ? s.numText : '');
  this.entry(s, t, '', '', ST_SET, 0);
  const bs = [];
  let ro = [], n = 0;
  ro = cyc(s);
  let pm = kwPassMode(s.mode), xs = pm || s.mode !== 0, zs = pm ? s.mode !== 6 : s.mode !== 1;      // FEED: same Z, FEED X i GROOVE: same Ø
  if (s.mode === 9) xs = zs = false;
  const up = [];
  const add = (f, k, sub) => {
    up[k] = F('%s', kwFieldName(s, f));
    up[k] = upper(up[k]);
    bs[n++] = { l: up[k], sub: sub, code: KW_FIELD_SET + f };
  };
  if (xs) for (let k = 2; k < 4; k++) add(pm ? ro[k] : k === 2 ? KW_FD_XOUT : KW_FD_XIN, k, 'sets the size');
  if (zs) for (let k = 0; k < 2; k++) add(pm ? ro[k] : k === 0 ? KW_FD_ZR : KW_FD_ZL, k, 'from the face');
  let co = s.mode === 6 && s.cutoff;
  if (co) { bs[n++] = { l: 'PART LENGTH', sub: 'from the face', code: KW_PARTLEN }; bs[n++] = { l: 'BLADE WIDTH', sub: '', code: KW_BLADE }; bs[n++] = { l: 'PECK EVERY', sub: '0 = in one go', code: KW_PECK }; }
  if (s.mode !== 9) bs[n++] = { l: s.mode === 7 ? 'PITCH' : 'FEED', sub: s.measure ? 'inch/rev' : 'mm/rev', code: KW_FIELD_SET + KW_FD_FEED };
  if (pm && !co) bs[n++] = { l: 'PASSES', sub: 'how many', code: KW_FIELD_SET + KW_FD_PASSES };
  bs[n++] = { l: 'MEASURED Ø', sub: 'sets X here', code: KW_MEASURED };
  bs[n++] = { l: 'Z IS', sub: 'sets Z here', code: KW_ZIS };
  for (let i = 0; i < 8; i++) if (i < n)
    this.button(67 + i, EX + (i % 2) * 202, LY + idiv(i, 2) * LS, 194, LH, s.numActive ? P.touch : P.bg, s.numActive ? P.txt : P.unset, KW_F_M, bs[i].l, bs[i].sub, s.numActive ? bs[i].code : 0);
}

  drawLimits(s) {
  const name = ['Bar Ø', 'Face, Z = 0', 'Chuck limit', 'Tailstock limit', 'X limit'];
  const say = ['Touch the bar, then type its Ø', 'Touch the face', 'Drive the tool close to the jaws', 'Drive close to the tailstock', 'Drive X out to the end'];
  const tip = ['measure it with the caliper', 'the tip just rubs the end of the bar', 'the ELS never goes past this place', 'only when the tailstock is in use', 'toolpost against the end or the guard'];
  const act = ['MEASURED Ø', 'Z = 0 HERE', 'SET CHUCK LIMIT HERE', 'SET TAILSTOCK LIMIT HERE', 'SET X LIMIT HERE'];
  let ask = askLimits(s) && !this.m_.again, ok = [s.zeroXOk, s.zeroZOk, s.hasLim[0], s.hasLim[1], s.hasLim[2]];
  let v = '', b = '', d = '';
  this.header('Zeros and limits', 610, 0);
  let st = ask ? 2 : this.m_.lim;
  for (let i = 0; i < 5; i++) {
    let y = LY + i * 77, slot = 52 + i;
    let cur = i === st;
    v = '';
    if (i >= 2 && ok[i]) { b = num(i === 4 ? 2 * labs(s.limDu[2]) : s.limDu[i - 2], s.measure, 1); v = F('%s%s', i === 4 ? 'Ø' : 'Z ', b); }
    else v = F('%s', ok[i] ? 'set' : i < 3 ? 'not set' : 'not set, optional');
    if (!ask) this.hit(8, y, 292, 69, U_LIM_STEP + i, slot);
    let bg = this.pressable(slot, cur ? P.askbg : P.touch);
    d = F('%d%d%u%s%d', cur, ok[i], bg, v, ask);
    if (!this.dirty(slot, fnv(d))) continue;
    if (cur) this.ring(8, y, 292, 69, P.ask, bg); else this.box(8, y, 292, 69, bg);
    this.put(20, y + 4, 220, 34, KW_F_M, P.txt, bg, 0, name[i]);
    this.put(20, y + 38, 220, 26, KW_F_S, ask && ok[i] && i >= 2 ? P.warn : P.lab, bg, 0, v);
    if (ok[i] && !(ask && i >= 2)) this.tick(250, y + 17, 36);
  }
  // obrazek: uchwyt, pret, konik, noz tam, gdzie ma podjechac
  if (this.dirty(60, 100 + st)) {
    let X = 316, Y = LY, WD = 476, HT = 196, ax = Y + 36, ro = ax + 74, f = X + 300, by = Y + HT;
    this.fill(X, Y, WD, HT, P.well);
    this.fill(X, ax, 40, 122, P.chuck); this.fill(X + 40, ro, 30, 34, P.chuck); this.fill(X + 40, ro, 30, 2, P.line);
    for (let i = 0; i < 4; i++) this.fill(X + 40, ax + i * 19 - (i ? 1 : 0), 260, 19, P.steel[i + 1]);
    this.fill(f, ax, 26, 7, P.hold); this.fill(f + 26, ax, WD - 326, 34, P.hold);          // kiel i konik
    for (let x = X + 6; x < X + WD - 30; x += 48) this.fill(x, ax - 1, 38, 1, P.lab);
    let tx = st === 0 ? X + 190 : st === 1 ? f + 1 : st === 2 ? X + 74 : st === 3 ? f + 26 : X + 170, ty = st === 1 ? ro - 14 : st === 3 ? ro - 20 : st === 4 ? by - 34 : ro + 2;
    if (st === 2) { this.hatch(X + 40, ro + 36, 32, by - ro - 36); this.fill(X + 72, ro + 2, 3, by - ro - 2, P.danger); }
    if (st === 3) { this.hatch(f + 60, ax + 36, 60, by - ax - 38); this.fill(f + 57, ax + 36, 3, by - ax - 38, P.danger); }
    if (st === 4) this.fill(X + 80, by - 4, WD - 90, 4, P.danger);
    if (st === 0) { this.arrowV(tx - 14, ax, ro, P.ask); this.cutter(1, tx, ty, false, 0); }
    else if (st === 4) { this.fill(tx, ty, 20, 10, P.tool); this.fill(tx + 2, ty + 8, 26, 22, P.hold); this.arrowV(tx + 60, ro + 8, by - 8, P.ask); }
    else this.cutter(1, tx, ty, false, 0);
    if (st === 1) { this.fill(f, ax - 20, 1, HT - 30, P.ask); this.put(f - 70, Y + 2, 140, 34, KW_F_M, P.ask, P.well, 1, 'Z = 0', 3); }
    if (st === 2) this.arrowH(X + 170, X + 106, ro + 26, P.ask);
    if (st === 3) this.arrowH(f - 60, f + 18, ro + 26, P.ask);
  }
  // zdanie, przyciski
  let p = s.note && s.prompt ? s.prompt : 0;
  let h = p ? p : ask ? (s.hasLim[0] && !s.hasLim[1] && !s.hasLim[2] ? 'Is the chuck limit still right?' : 'Are the limits still right?') : say[st];
  let q = p ? '' : ask ? 'the ELS was off: were X or Z moved by hand?' : tip[st];
  d = F('%s|%s|%d', h, q, p !== 0);
  if (this.dirty(61, fnv(d))) {
    this.fill(316, 290, 476, 82, P.bg);
    if (q[0]) { this.message(320, 292, 468, 34, ask ? P.warn : P.txt, P.bg, 0, h, KW_F_M, KW_F_S); this.put(320, 330, 468, 26, KW_F_S, P.lab, P.bg, 0, q); }
    else this.message(320, 292, 468, 78, P.warn, P.bg, 0, h, KW_F_M, KW_F_S);
  }
  let side = ask || (st >= 2 && ok[st]);
  if (this.dirty(62, 1 + side + 2 * ask)) { if (!this.full_) this.fill(316, AY, 476, AH, P.bg); this.cache_[63] = this.cache_[64] = 0; }
  if (ask) {
    this.button(63, 316, AY, 160, AH, P.touch, P.txt, KW_F_M, 'SET AGAIN', '', U_LIM_AGAIN);
    this.mainButton(64, 484, 308, P.act, P.on, 'STILL RIGHT', 'nothing was moved', '', KW_LIM_OK);
    return;
  }
  if (side) this.button(63, 316, AY, 92, AH, P.touch, P.txt, KW_F_M, 'CLEAR', '', KW_LIM_CLEAR + st - 2);
  let x = st === 0 || st === 4;
  if (x) { b = dia(s.x.posDu, s.measure); v = F('Ø%s', b); } else v = num(s.z.posDu, s.measure);
  if (st === 0) this.mainButton(64, RX, RW, P.act, P.on, act[0], 'type what you measured', '', U_FIELD + KW_FD_MEAS);
  else this.mainButton(64, RX, RW, P.act, P.on, act[st], '', v, st === 1 ? K_Z : KW_LIM_CHUCK + st - 2);
}
}
// <<< end of the generated part

export class KwUi extends Core {
  constructor(sink) {
    super(); this.sink = sink; this.rounded_ = true; this.full_ = true;
    this.m_ = { field: 0, pickTab: 1, pickLeft: false, more: false, dro: false, light: false, progPage: 0, msgAt: 0, runAt: 0, runMs: 0, m0: 0, lim: 0, again: false, back: false, skip: false };
    Object.assign(this, { lastNumActive_: false, lastOn_: false, lastAux_: true, lastChamfer_: false, lastMode_: 0, modeSeen_: 0, lastNumLen_: 0, lastLim_: 0, limWhich_: 0, lastSizes_: 0, bodySig_: 0, actSig_: 0, msgHash_: null, now_: 0,
      startAt_: 0, startShown_: false, wantBore_: false, wantChamfer_: false, page_: MAIN, drawnPage_: MAIN, cache_: new Array(100).fill(null), hits_: [], pressedSlot_: -1, pressedCode_: 0, pressedHit_: null, pageN_: 1, pageI_: 0, skX_: -1, skY_: -1, segPx_: 0 });
  }
  get page() { return this.page_; } set page(p) { this.page_ = p; }
  get full() { return this.full_; } set full(v) { this.full_ = v; }
  out(f, ...a) { this.sink(F(f, ...a)); }
  hit(x, y, w, h, code, slot) { if (code && this.hits_.length < 48) this.hits_.push({ x, y, w, h, code, slot }); }
  dirty(slot, h) { if (!this.full_ && this.cache_[slot] === h) return false; this.cache_[slot] = h; return true; }
  // the state is complete here: fields an older simulator does not send get safe values
  render(st) {
    this.hits_ = [];
    super.render({ done: 0, takeDu: 0, note: false, ratioSet: true, pickLeft: false, sharp: true, finishDu: 0, maxRpm: 0, nowMs: 0, progPm: 0, end: 0, hasLim: [false, false, false], limDu: [0, 0, 0], limitsOk: true, zeroXOk: true, zeroZOk: true,
      taperSteps: false, cutoff: false, bladeDu: -1, peckDu: 0, partLenDu: -1, edgeTail: false, progNeedsSpindle: false, progRpm: 0, needReset: false, ...st,
      ...(st.progAll ? { progPage: this.m_.progPage, progs: Array.from({ length: 8 }, (_, i) => st.progAll[this.m_.progPage * 8 + i] ?? null) } : {}) });
  }
  // like KwUi::touch() in kw_ui.cpp: START acts on release, everything else when the finger lands
  touch(x, y, press) {
    const r = { code: 0, press }, m = this.m_;
    if (!press) {
      const h = this.pressedHit_;
      if (this.pressedCode_ === K_ON) { if (h && x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) Object.assign(r, { code: K_ON, press: true }); } else if (this.pressedCode_) r.code = this.pressedCode_;
      this.pressedCode_ = 0; this.pressedSlot_ = -1;
      if (r.code === 0 || r.code >= 300 || (r.code >= K_MODE_GEARS && r.code <= K_MODE_SLOT)) { const c = this.takeAction(); if (c) return { code: c, press: true }; }
      return r;
    }
    const h = this.hits_.findLast((q) => x >= q.x && y >= q.y && x < q.x + q.w && y < q.y + q.h), c = h ? h.code : 0;
    if (!h || (c === K_ON && this.startShown_ && this.now_ - this.startAt_ < 700)) return r;
    this.pressedSlot_ = h.slot; this.pressedHit_ = h;
    const go = (p) => { this.go(p); return r; }, set = (k, v) => { m[k] = v; this.full_ = true; return r; };
    if (c >= U_LIM_STEP && c < U_LIM_STEP + 5) { m.lim = c - U_LIM_STEP; return r; }
    switch (c) {
      case K_ON: this.pressedCode_ = K_ON; return r;
      case U_MAIN: go(m.back && this.page_ === FIELD ? LIMITS : MAIN); m.back = false; return r;
      case U_MODES: m.more = false; return go(MODES);
      case U_MORE: return set('more', !m.more);
      case U_PROGS: return go(PROGS);
      case U_PROG_PREV: return set('progPage', Math.max(0, m.progPage - 1));
      case U_PROG_NEXT: return set('progPage', m.progPage + 1);
      case U_SETTINGS: return go(SETTINGS);
      case U_AXIS_X: return go(AXIS_X);
      case U_AXIS_Z: return go(AXIS_Z);
      case U_PICK: m.pickTab ||= 1; return go(PICK);
      case U_TAB_METRIC: case U_TAB_INCH: return set('pickTab', c === U_TAB_METRIC ? 1 : 2);
      case U_TAPER: return go(TAPER);
      case U_DRO: return set('dro', !m.dro);
      case U_PICK_HAND: return set('pickLeft', !m.pickLeft);
      case KW_THEME: r.code = KW_THEME; return set('light', !m.light);
      case U_LIMITS: m.back = false; m.lim = 0; return go(LIMITS);
      case U_SKIP: m.skip = true; return r;
      case U_ZERO_Z: m.back = false; m.lim = 1; return go(LIMITS);
      case U_LIM_AGAIN: Object.assign(m, { back: false, lim: 2 + this.limWhich_ }); go(LIMITS); return set('again', true);
      case U_CHAMFER45: r.code = KW_TAPER + 11; return r;
      case U_BORE: case U_CHAMFER: {
        const mode = c === U_BORE ? 4 : 3; if (c === U_BORE) this.wantBore_ = true; else this.wantChamfer_ = true;
        go(MAIN);
        if (this.lastMode_ !== mode) { this.modeSeen_ = 0; r.code = mode === 4 ? K_MODE_TURN : K_MODE_CONE; } else r.code = this.takeAction();
        return r;
      }
      default: break;
    }
    if ((c >= K_MODE_GEARS && c <= K_MODE_SLOT) || c === KW_CUTOFF) { this.wantBore_ = this.wantChamfer_ = false; go(MAIN); }
    if (c > U_FIELD && c <= U_FIELD + KW_FD_PECK) { m.back = this.page_ === LIMITS; m.field = c - U_FIELD; this.page_ = MAIN; return go(FIELD); }
    if ([KW_NUM_CANCEL, KW_ZIS, KW_MEASURED].includes(c)) go(m.back && c !== KW_ZIS ? LIMITS : MAIN);
    if ((c >= KW_PICK && c < KW_PICK + 200) || (c >= KW_FIELD_SET && c < KW_SIDE) || (c >= KW_TAPER_HALF && c <= KW_TAPER_RATIO) || (c >= KW_BLADE && c <= KW_PECK) || (c >= KW_TAPER && c < KW_TAPER + 12) || (c >= KW_PROG && c < U_MAIN)) go(MAIN);
    if (m.m0 && c === K_Z) m.m0 |= 2;
    if (m.m0 && (c === KW_MEASURED || c === KW_ZIS)) m.m0 |= c === KW_MEASURED ? 1 : 2;
    r.code = this.pressedCode_ = c;
    return r;
  }
}

// H5 status (protocol v2) -> the KwUiState the firmware adapter builds
export function stateFromStatus(st, { piConnected = true, alarm = null } = {}) {
  const du = (v) => Math.round((v || 0) * 10000), lim = st.lim || {}, prg = st.prg || {}, sp = st.sp || {}, num = st.num || {}, gc = st.gc || null, some = (v) => v !== null && v !== undefined;
  const ax = (a, guide, name) => ({
    active: a.act, enabled: a.ena, posDu: du(a.pos), hasStopA: some(a.stopA), hasStopB: some(a.stopB), stopADu: du(a.stopA), stopBDu: du(a.stopB),
    hasGuide: !!(guide && guide.axis === name), guideDu: guide && guide.axis === name ? du(guide.target) : 0,
  });
  const names = (st.sim && st.sim.progs) || [], al = st.alarm || (st.estop ? 'E-STOP: release it, then press RESET' : alarm);
  return {
    mode: st.mode, on: !!st.on, sync: st.sync || 0, measure: st.measure === 1 ? 1 : 0, duprDu: du(st.pitch), starts: st.starts || 1, stepDu: du(st.step), rpm: st.rpm || 0, spinWait: sp.wait || 0, hold: st.on ? st.hold || 0 : 0,
    override: sp.run && sp.ctl ? sp.ov : 0, spinManual: sp.auto === false, angleDeg: st.angle, turns: st.turns, x: ax(st.x, st.guide, 'x'), z: ax(st.z, st.guide, 'z'), setupIndex: st.setup || 0, lastSetupIndex: st.lastSetup || 0,
    aux: st.aux !== false, passes: st.passes, op: st.op || 0, coneEndDu: some(st.thick) ? du(st.thick) : -1, coneE5: Math.round((st.cone || 0) * 1e5), pick: st.pick ?? -1, ctx: st.ctx,
    numActive: !!num.active, numRaw: num.raw || 0, numText: num.text || '', numDu: du(num.value), numTarget: '', prompt: st.prompt || '', promptKind: al ? 3 : st.promptKind || 0,
    gcodeName: gc && gc.prog ? gc.prog : '', gcodeCmd: gc ? gc.cmd || '' : '', progAll: names, progs: names.slice(0, 8), progCount: gc ? gc.count || 0 : 0, progIndex: gc ? gc.index : -1, progPage: 0,
    piConnected, kbdToPi: st.kbd === 'pi', ip: st.ip, fw: st.fw, alarm: al, done: st.done || 0, takeDu: du(st.take), note: !!st.note, ratioSet: st.ratioSet ?? (st.cone || 0) > 0, pickLeft: !!st.left, sharp: st.sharp !== false,
    finishDu: du(st.finish), maxRpm: st.maxRpm || 0, nowMs: Math.floor(performance.now()), progPm: gc ? Math.round((gc.progress || 0) * 1000) : 0, end: Math.max(0, ['', 'done', 'stopped', 'estop', 'error'].indexOf(st.end || '')),
    hasLim: [some(lim.chuck), some(lim.tail), some(lim.xout)], limDu: [du(lim.chuck), du(lim.tail), du(lim.xout)], limitsOk: lim.ok !== false, zeroXOk: st.zero ? !!st.zero.x : true, zeroZOk: st.zero ? !!st.zero.z : true, taperSteps: st.rough === 'steps', cutoff: !!st.cutoff,
    bladeDu: some(st.blade) ? du(st.blade) : -1, peckDu: du(st.peck), partLenDu: some(st.len) ? du(st.len) : -1, edgeTail: st.edge === 'tail', progNeedsSpindle: !!prg.spindle, progRpm: prg.rpm || 0, needReset: !!st.reset,
  };
}

// Paints Nextion commands on a 800x480 canvas with the font of the HMI (Roboto Condensed Medium), one glyph per whole pixel like kw/sim/render.py.
const FONT = "500 'KW Nextion', 'Roboto Condensed', sans-serif";
let fontAsked = false;
export class NextionCanvas {
  constructor(canvas) {
    this.cv = canvas; canvas.width = W; canvas.height = H; this.c = canvas.getContext('2d'); this.log = [];
    if (!fontAsked && typeof FontFace !== 'undefined') {     // the repository, or a copy next to the published mockup; else the web font
      fontAsked = true;
      const src = ['../docs/fonts/RobotoCondensed-Medium.ttf', './app/fonts/RobotoCondensed.woff2'].map((u) => `url(${new URL(u, import.meta.url).href})`).join(', ');
      new FontFace('KW Nextion', `${src}, local('Roboto Condensed Medium')`, { weight: '100 900' }).load().then((f) => { document.fonts.add(f); this.replay(); }, () => {});
    }
  }
  replay() { const l = this.log; this.log = []; for (const c of l) this.run(c); }        // text drawn before the font came is drawn again
  static rgb(v) { const r = (v >> 11) & 31, g = (v >> 5) & 63, b = v & 31; return `rgb(${Math.round(r * 255 / 31)},${Math.round(g * 255 / 63)},${Math.round(b * 255 / 31)})`; }
  run(cmd) {
    const c = this.c, rgb = NextionCanvas.rgb;
    if (cmd.startsWith(`fill 0,0,${W},${H},`)) this.log = [];
    if (this.log.length < 3000) this.log.push(cmd);
    if (cmd.startsWith('fill ')) { const [x, y, w, h, col] = cmd.slice(5).split(',').map(Number); c.fillStyle = rgb(col); c.fillRect(x, y, w, h); return; }
    if (cmd.startsWith('line ')) { const [x, y, x2, y2, col] = cmd.slice(5).split(',').map(Number); c.strokeStyle = rgb(col); c.lineWidth = 1; c.beginPath(); c.moveTo(x + 0.5, y + 0.5); c.lineTo(x2 + 0.5, y2 + 0.5); c.stroke(); return; }
    if (cmd.startsWith('cirs ')) { const [x, y, r, col] = cmd.slice(5).split(',').map(Number); c.fillStyle = rgb(col); c.beginPath(); c.arc(x + 0.5, y + 0.5, r + 0.5, 0, 7); c.fill(); return; }
    const m = cmd.match(/^xstr (-?\d+),(-?\d+),(\d+),(\d+),(\d+),(\d+),(\d+),(\d),(\d),(\d),"(.*)"$/);
    if (!m) return;
    const [x, y, w, h, f, fg, bg, xc, yc, sta] = m.slice(1, 11).map(Number), t = m[11], tw = kwTextW(f, t);
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    if (sta === 1) { c.fillStyle = rgb(bg); c.fillRect(x, y, w, h); }
    c.font = FONT.replace('500 ', `500 ${FE[f] / 10}px `);
    c.fillStyle = rgb(fg); c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    let tx = xc === 0 ? x : xc === 1 ? x + idiv(w - tw, 2) : x + w - tw;
    const ty = (yc === 0 ? y : yc === 1 ? y + idiv(h - FH[f], 2) : y + h - FH[f]) + FH[f] * 0.79;
    for (const ch of t) { c.fillText(ch, tx, ty); tx += glyphW(ch, f); }
    c.restore();
  }
}
