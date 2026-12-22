// JS port of h5/kw_ui.cpp (the Nextion UI the firmware draws), line for line: same layout, same Nextion commands
// (fill / cirs / xstr), same touch codes. The mockup feeds it the H5 status and paints the commands on a canvas.
// When kw_ui.cpp changes, change this file the same way.

import { PICKS, passMode, cycleFields } from 'kw/threads.js';

export const K = {
  LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, STOPL: 65, STOPR: 68, STOPU: 87, STOPD: 83,
  MULTISTART: 84, STEP: 64, MEASURE: 77, REVERSE: 82, DIAMETER: 79, D0: 48, BACKSPACE: 28, X: 88, Z: 90, X_ENA: 67, Z_ENA: 81,
  MODE_GEARS: 97, MODE_TURN: 98, MODE_FACE: 99, MODE_CONE: 100, MODE_CUT: 101, MODE_THREAD: 102, MODE_ASYNC: 103,
  MODE_ELLIPSE: 104, MODE_GCODE: 105, MODE_Y: 106, MODE_JOYSTICK: 108, MODE_XGEAR: 109, MODE_SLOT: 110,
};
export const KW = { NUM_CANCEL: 301, UI_CLASSIC: 302, XDIA_TOGGLE: 303, GUIDE_CLEAR: 304, FIELD_SET: 310, FIELD_HERE: 320, FIELD_CLEAR: 330, SIDE: 340, DOT: 341, PICK: 400 };
const FD = { ZR: 1, ZL: 2, XOUT: 3, XIN: 4, PASSES: 5, FEED: 6, START: 7, THREAD: 8 };
const U = { MAIN: 1001, MODES: 1002, SETTINGS: 1003, AXIS_X: 1004, AXIS_Z: 1005, NUM_PAD: 1006, NUM_GRID: 1007, NUM_OPEN: 1008, PICK: 1009, TAB_FEED: 1010, TAB_METRIC: 1011, TAB_INCH: 1012, PICK_HAND: 1013, DRO: 1014, FIELD: 1100 };
const P = { INFO: 0, ASK: 1, WARN: 2, ALARM: 3, PI: 4 };
const CTX = { PITCH: 0, PASSES: 1, STARTS: 2, DIRECTION: 3, PROGRAM: 4, NONE: 5 };
const F = { S: 0, M: 1, L: 2, XL: 3, XXL: 4 };
const PAGE = { MAIN: 0, MODES: 1, NUM: 2, AXIS_X: 3, AXIS_Z: 4, SETTINGS: 5, PICK: 6, FIELD: 7 };

const C = (rgb) => ((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));
const BG = C(0x0D1117), SURF = C(0x161B22), SURF2 = C(0x21262D), TXT = C(0xE6EDF3), DIM = C(0x8B949E), FAINT = C(0x6E7681),
  BLUE = C(0x1F6FEB), BLUE_DK = C(0x0D2D5E), GREEN = C(0x238636), AMBER = C(0xD29922), AMBER_DK = C(0x3A2905), RED = C(0xDA3633),
  RED_DK = C(0x4A0D0D), PRESS = C(0x3A4250), WHITE = C(0xFFFFFF);
const W = 800, H = 480, M = 8;

const fixed = (v, d) => v.toFixed(d);
export function kwFmtLen(du, measure, decimals) {
  let b = measure === 0 ? fixed(du / 10000, decimals) : fixed(du / 254000, decimals + 1);
  if (/^-0\.0+$/.test(b)) b = b.slice(1);
  return b;
}
export function kwFmtPitch(du, measure) {
  if (measure === 2) {
    if (du === 0) return '0';
    const tpi = 254000 / Math.abs(du), r = Math.floor(tpi + 0.5);
    return Math.abs(tpi - r) < 0.01 ? `${du < 0 ? '-' : ''}${r}` : `${du < 0 ? '-' : ''}${tpi.toFixed(2)}`;
  }
  let b = fixed(measure === 0 ? du / 10000 : du / 254000, measure === 0 ? 4 : 5);
  const dot = b.indexOf('.'), keep = measure === 0 ? 3 : 4;
  while (b.endsWith('0') && b.length - 1 - dot > keep) b = b.slice(0, -1);
  return b;
}
const MODE_NAMES = ['FEED', 'FEED X', 'ASYNC', 'TAPER', 'TURN', 'FACE', 'CUT', 'THREAD', 'ELLIPSE', 'PROGRAM', 'Y AXIS', 'JOYSTICK', 'SLOT'];
const MODE_HINTS = ['Z feed / thread', 'X feed', 'feed without spindle', 'taper', 'turning, passes', 'facing, passes', 'grooving',
  'threading, passes', 'ellipse / sphere', 'G-code from memory', 'dividing head', 'joystick feed', 'slot broaching'];
export const kwModeName = (m) => MODE_NAMES[m] ?? '?';
const kwModeHint = (m) => MODE_HINTS[m] ?? '';
const clean = (s) => String(s ?? '').replace(/["\\]/g, "'");

// stops of the state in cycle order [Z start, Z end, X start, X end] as KwField numbers
const FN = { zr: FD.ZR, zl: FD.ZL, xo: FD.XOUT, xi: FD.XIN };
const cyc = (s) => cycleFields(s.mode, s.duprDu, s.aux).map((k) => FN[k]);
function fieldName(s, f) {
  if (f === FD.PASSES) return 'passes';
  if (f === FD.FEED) return s.mode === 7 ? 'pitch' : 'feed';
  const gen = ['', 'stop right', 'stop left', 'stop X-', 'stop X+'];
  if (![4, 5, 6, 7].includes(s.mode) || (s.mode === 6 && f <= 2)) return gen[f] || '';
  const k = cyc(s).indexOf(f);
  return { 4: ['start Z', 'end Z', 'start Ø', 'final Ø'], 5: ['start Z', 'final Z', 'start Ø', 'end Ø'], 6: ['', '', 'start Ø', 'bottom Ø'],
    7: s.aux ? ['start Z', 'thread end Z', 'outside Ø', 'root Ø'] : ['start Z', 'thread end Z', 'bore Ø', 'thread Ø'] }[s.mode][k] || '';
}
function fieldStop(s, f) { const a = f <= 2 ? s.z : s.x, isA = f === FD.ZL || f === FD.XIN; return { has: isA ? a.hasStopA : a.hasStopB, du: isA ? a.stopADu : a.stopBDu }; }
export function nextStep(s) {
  if (s.on || !passMode(s.mode) || s.x.hasGuide || s.z.hasGuide) return { f: 0 };
  const ro = cyc(s), has = ro.map((f) => fieldStop(s, f).has);
  if (s.mode === 6) return !has[2] ? { f: ro[2], n: 1, of: 2 } : !has[3] ? { f: ro[3], n: 2, of: 2 } : { f: 0 };
  if (s.mode === 7) return !has[2] || !has[3] ? { f: FD.THREAD, n: 1, of: 3 } : !has[0] ? { f: ro[0], n: 2, of: 3 } : !has[1] ? { f: ro[1], n: 3, of: 3 } : { f: 0 };
  if (!has[0] || !has[2]) return { f: FD.START, n: 1, of: 3 };
  const b = s.mode === 5 ? ro[3] : ro[1], c = s.mode === 5 ? ro[1] : ro[3];
  return !fieldStop(s, b).has ? { f: b, n: 2, of: 3 } : !fieldStop(s, c).has ? { f: c, n: 3, of: 3 } : { f: 0 };
}

export class KwUi {
  constructor(sink) { this.sink = sink; this.full = true; this.xDia = true; this.numPad = false; this.numOpenedByTouch = false;
    this.lastNumActive = false; this.lastAlarm = false; this.ctxSig = -1; this.areaSig = -1; this.fieldId = 0; this.lastMode = 0; this.pickTab = 0; this.pickLeft = false; this.dro = false; this.page = PAGE.MAIN; this.drawnPage = PAGE.MAIN;
    this.cache = new Array(96).fill(null); this.hits = []; this.pressedSlot = -1; this.pressedCode = 0; this.rounded = true; }

  out(s) { this.sink(s); }
  rrect(x, y, w, h, r, c) {
    if (!this.rounded || r <= 0 || w < 2 * r || h < 2 * r) { this.out(`fill ${x},${y},${w},${h},${c}`); return; }
    this.out(`fill ${x + r},${y},${w - 2 * r},${h},${c}`);
    this.out(`fill ${x},${y + r},${r},${h - 2 * r},${c}`);
    this.out(`fill ${x + w - r},${y + r},${r},${h - 2 * r},${c}`);
    this.out(`cirs ${x + r},${y + r},${r},${c}`);
    this.out(`cirs ${x + w - r - 1},${y + r},${r},${c}`);
    this.out(`cirs ${x + r},${y + h - r - 1},${r},${c}`);
    this.out(`cirs ${x + w - r - 1},${y + h - r - 1},${r},${c}`);
  }
  dirty(slot, key) { if (slot < 0 || slot >= 96) return true; if (!this.full && this.cache[slot] === key) return false; this.cache[slot] = key; return true; }
  hit(x, y, w, h, code, slot) { if (code && this.hits.length < 48) this.hits.push({ x, y, w, h, code, slot }); }
  xstr(x, y, w, h, f, fg, bg, xc, t) { this.out(`xstr ${x},${y},${w},${h},${f},${fg},${bg},${xc},1,1,"${clean(t)}"`); }
  text(slot, x, y, w, h, font, fg, bg, align, t) {
    if (!this.dirty(slot, `t${x},${y},${w},${h},${font},${fg},${bg},${align}|${clean(t)}`)) return;
    this.xstr(x, y, w, h, font, fg, bg, align, t);
  }
  button(slot, x, y, w, h, bg, fg, font, label, sub, code) {
    this.hit(x, y, w, h, code, slot);
    if (slot === this.pressedSlot) bg = PRESS;
    if (!this.dirty(slot, `b${x},${y},${w},${h},${bg},${fg},${font}|${label}|${sub}`)) return;
    const r = h >= 60 ? 10 : 6;
    this.rrect(x, y, w, h, r, bg);
    if (sub) {
      this.xstr(x + r, y + 6, w - 2 * r, h - 36, font, fg, bg, 1, label);
      this.xstr(x + r, y + h - 30, w - 2 * r, 24, F.S, fg === TXT ? DIM : fg, bg, 1, sub);
    } else this.xstr(x + r, y + 4, w - 2 * r, h - 8, font, fg, bg, 1, label);
  }
  panel(slot, x, y, w, h, bg, font, fg, label, vfont, vfg, value, code) {
    this.hit(x, y, w, h, code, slot);
    if (slot === this.pressedSlot) bg = PRESS;
    if (!this.dirty(slot, `p${x},${y},${w},${h},${bg},${fg},${vfg},${font},${vfont}|${label}|${value}`)) return;
    this.rrect(x, y, w, h, 10, bg);
    this.xstr(x + 12, y + 4, w - 24, 22, font, fg, bg, 0, label);
    this.xstr(x + 10, y + 26, w - 22, h - 30, vfont, vfg, bg, 2, value);
  }
  // where a typed number goes on # (0 = plain confirm)
  field(s) { if (this.page === PAGE.FIELD) return this.fieldId; const f = this.page === PAGE.MAIN ? nextStep(s).f : 0; return f >= 1 && f <= 4 ? f : 0; }
  go(p) { if (p !== this.page) { this.page = p; this.full = true; } }

  touch(x, y, press) {
    const r = { code: 0, press };
    if (!press) { if (this.pressedCode) { r.code = this.pressedCode; r.press = false; } this.pressedCode = 0; this.pressedSlot = -1; return r; }
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (x < h.x || y < h.y || x >= h.x + h.w || y >= h.y + h.h) continue;
      this.pressedSlot = h.slot;
      switch (h.code) {
        case U.MAIN: this.go(PAGE.MAIN); return r;
        case U.MODES: this.go(PAGE.MODES); return r;
        case U.SETTINGS: this.go(PAGE.SETTINGS); return r;
        case U.AXIS_X: this.go(PAGE.AXIS_X); return r;
        case U.AXIS_Z: this.go(PAGE.AXIS_Z); return r;
        case U.NUM_PAD: this.numPad = true; this.full = true; return r;
        case U.NUM_GRID: this.numPad = false; this.full = true; return r;
        case U.NUM_OPEN: this.numPad = true; this.numOpenedByTouch = true; this.go(PAGE.NUM); return r;
        case U.PICK: this.pickTab = this.lastMode === 7 ? (this.pickTab || 1) : 0; this.go(PAGE.PICK); return r;
        case U.TAB_FEED: case U.TAB_METRIC: case U.TAB_INCH: this.pickTab = h.code - U.TAB_FEED; this.full = true; return r;
        case U.DRO: this.dro = !this.dro; this.full = true; return r;
        case U.PICK_HAND: this.pickLeft = !this.pickLeft; this.full = true; return r;
        case KW.XDIA_TOGGLE: this.xDia = !this.xDia; this.full = true; r.code = KW.XDIA_TOGGLE; this.pressedCode = 0; return r;
        default: break;
      }
      if (h.code >= K.MODE_GEARS && h.code <= K.MODE_SLOT) this.go(PAGE.MAIN);
      if (h.code > U.FIELD && h.code <= U.FIELD + 6) { this.fieldId = h.code - U.FIELD; this.page = PAGE.MAIN; this.go(PAGE.FIELD); return r; }
      if ((h.code >= KW.PICK && h.code < KW.PICK + 200) || (h.code >= KW.FIELD_SET && h.code < KW.SIDE)) this.go(PAGE.MAIN);
      if (h.code === KW.NUM_CANCEL) { this.numOpenedByTouch = false; this.go(PAGE.MAIN); }
      r.code = h.code; this.pressedCode = h.code;
      return r;
    }
    return r;
  }

  render(s) {
    this.lastMode = s.mode;
    if (s.numActive && !this.lastNumActive && this.page !== PAGE.NUM && this.field(s) === 0) { this.numPad = false; this.go(PAGE.NUM); }
    if (!s.numActive && this.lastNumActive && this.page === PAGE.NUM) { this.numOpenedByTouch = false; this.go(PAGE.MAIN); }
    if (s.on && (this.page === PAGE.FIELD || this.page === PAGE.PICK)) this.go(PAGE.MAIN);
    this.lastNumActive = s.numActive;
    if (s.numActive) this.numOpenedByTouch = false;
    const al = !!s.alarm;
    if (al !== this.lastAlarm) { this.full = true; this.lastAlarm = al; }
    if (this.page !== this.drawnPage) this.full = true;
    if (this.full) this.out(`fill 0,0,${W},${H},${BG}`);
    this.hits = [];
    switch (this.page) {
      case PAGE.MAIN: this.drawMain(s); break;
      case PAGE.MODES: this.drawModes(s); break;
      case PAGE.NUM: this.drawNum(s); break;
      case PAGE.AXIS_X: this.drawAxisPage(s, true); break;
      case PAGE.AXIS_Z: this.drawAxisPage(s, false); break;
      case PAGE.SETTINGS: this.drawSettings(s); break;
      case PAGE.PICK: this.drawPick(s); break;
      case PAGE.FIELD: this.drawField(s); break;
      default: break;
    }
    this.drawnPage = this.page;
    this.full = false;
  }

  drawHeader(slot, title) {
    this.text(slot, M + 8, M, 600, 56, F.M, TXT, BG, 0, title);
    this.button(slot + 1, W - M - 150, M, 150, 56, SURF2, TXT, F.M, 'BACK', '', U.MAIN);
  }
  drawMain(s) { this.drawTopBar(s); if (this.dro) { this.drawAxisRow(s, true, 80); this.drawAxisRow(s, false, 184); } else this.drawTiles(s); this.drawModeArea(s); this.drawContextBar(s); }

  drawTopBar(s) {
    const y = M, h = 64;
    if (s.alarm) { this.button(1, M, y, W - 2 * M, h, RED, WHITE, F.M, `ALARM  ${s.alarm}`, '', 0); return; }
    this.button(2, M, y, 230, h, BLUE_DK, TXT, F.M, kwModeName(s.mode), 'mode  (tap)', U.MODES);
    this.button(3, 246, y, 110, h, s.sync ? AMBER : (s.on ? GREEN : SURF2), s.on || s.sync ? WHITE : DIM, F.M, s.sync ? 'SYNC' : (s.on ? 'ON' : 'OFF'), '', K.OFF);
    this.panel(4, 364, y, 150, h, s.spinWait && s.spinWait !== 2 ? BLUE_DK : s.spinManual ? AMBER_DK : SURF, F.S, s.spinWait === 2 ? AMBER : s.spinWait ? WHITE : s.spinManual ? AMBER : DIM,
      s.spinWait ? (s.spinWait === 2 ? 'F/0/R is at 0' : s.spinWait > 0 ? 'RESET = spin F' : 'RESET = spin R') : s.spinManual ? 'rpm  MANUAL' : s.override ? `speed/feed ${s.override}%` : 'rpm  auto', F.L, TXT, String(s.rpm), 0);
    this.button(5, 522, y, 162, h, this.dro ? BLUE : s.piConnected ? SURF2 : AMBER_DK, this.dro ? WHITE : s.piConnected ? TXT : AMBER, F.M, 'DRO',
      this.dro ? 'tap to hide' : s.piConnected ? 'show X and Z' : 'Pi is off: show', U.DRO);
    this.button(6, 692, y, 100, h, SURF, s.piConnected ? GREEN : FAINT, F.M, 'MENU', s.piConnected ? 'Pi ok' : '', U.SETTINGS);
  }

  // without the DRO: the sizes of the job on big fields (or the program); positions are on the big screen
  drawTiles(s) {
    if (s.mode === 9) {
      this.panel(12, M, 80, W - 2 * M, 96, SURF, F.S, DIM, 'program', F.L, TXT, s.gcodeName || '-', 0);
      this.panel(13, M, 184, W - 2 * M, 96, SURF, F.S, DIM, 'line', F.L, s.on ? WHITE : DIM, s.gcodeCmd || '-', 0);
      return;
    }
    const ro = cyc(s), next = nextStep(s).f, gen = [FD.XOUT, FD.XIN, FD.ZL, FD.ZR];
    for (let k = 0; k < 4; k++) {
      if (s.mode === 6 && k > 1) { if (k === 2) this.panel(22, M, 184, W - 2 * M, 96, SURF, F.S, DIM, 'groove is at Z (where the tool stands)', F.XL, DIM, kwFmtLen(s.z.posDu, s.measure, 3), 0); continue; }
      const f = passMode(s.mode) ? ro[(k + 2) % 4] : gen[k], isX = f === FD.XOUT || f === FD.XIN;
      const { has, du } = fieldStop(s, f), ask = f === next || (next === FD.START && !has && (f === ro[0] || f === ro[2]));
      this.panel((k < 2 ? 12 : 20) + k, M + (k % 2) * 396, k < 2 ? 80 : 184, 388, 96, has ? AMBER_DK : ask ? BLUE : SURF, F.S, has ? AMBER : ask ? WHITE : DIM,
        fieldName(s, f), F.XL, has ? TXT : ask ? WHITE : FAINT, has ? kwFmtLen(isX && this.xDia ? 2 * Math.abs(du) : du, s.measure, 3) : '-', (isX ? s.x : s.z).active && !s.on ? U.FIELD + f : 0);
    }
  }

  drawAxisRow(s, isX, y) {
    const a = isX ? s.x : s.z, base = isX ? 10 : 20, h = 96, on = a.active && a.enabled;
    this.button(base, M, y, 88, h, on ? SURF2 : BG, on ? TXT : FAINT, F.XL, isX ? 'X' : 'Z',
      !a.active ? 'none' : (!a.enabled ? 'off' : (isX ? (this.xDia ? 'Ø' : 'r') : '')), isX ? U.AXIS_X : U.AXIS_Z);
    const v = on ? kwFmtLen(isX && this.xDia ? 2 * Math.abs(a.posDu) : a.posDu, s.measure, 3) : '-';
    const g = a.hasGuide && a.active ? `to go ${kwFmtLen(isX && this.xDia ? 2 * (Math.abs(a.guideDu) - Math.abs(a.posDu)) : a.guideDu - a.posDu, s.measure, 3)}` : '';
    if (this.dirty(base + 1, `v${y}|${v}|${g}|${on}`)) {
      this.rrect(104, y, 392, h, 12, SURF);
      if (g) { this.xstr(118, y + 6, 364, 30, F.M, on ? TXT : FAINT, SURF, 0, v); this.xstr(114, y + 36, 372, 56, F.L, AMBER, SURF, 2, g); }
      else this.xstr(112, y + 8, 372, h - 16, F.XXL, on ? TXT : FAINT, SURF, 2, v);
    }
    this.hit(104, y, 392, h, isX ? U.AXIS_X : U.AXIS_Z, base + 1);
    const ro = cyc(s), next = nextStep(s).f;
    for (let k = 0; k < 2; k++) {
      const f = isX ? (passMode(s.mode) ? ro[2 + k] : (k === 0 ? FD.XOUT : FD.XIN)) : (k === 0 ? FD.ZL : FD.ZR);
      const { has, du } = fieldStop(s, f), ask = f === next || (next === FD.START && !has && (f === ro[0] || f === ro[2]));
      this.panel(base + 2 + k, 504 + k * 148, y, 140, h, has ? AMBER_DK : ask ? BLUE : SURF, F.S, has ? AMBER : ask ? WHITE : DIM, fieldName(s, f),
        F.M, has ? AMBER : ask ? WHITE : FAINT, has ? kwFmtLen(isX && this.xDia ? 2 * Math.abs(du) : du, s.measure, 3) : 'set', a.active && !s.on ? U.FIELD + f : 0);
    }
  }

  drawModeArea(s) {
    const y = 288, h = 104, x = M, sig = 7000 + s.mode * 4 + (s.gcodeName ? 1 : 0) + (this.dro ? 2 : 0);
    if (sig !== this.areaSig || this.full) { if (!this.full) this.out(`fill 0,${y},${W},${h},${BG}`); for (let i = 30; i <= 38; i++) this.cache[i] = null; this.areaSig = sig; }
    const p = kwFmtPitch(Math.abs(s.duprDu), s.measure), off = (c) => (s.on ? 0 : c);
    if (s.mode === 9) {
      if (this.dro) this.panel(30, x, y, 520, h, SURF, F.S, DIM, s.gcodeName || 'program', F.M, TXT, s.gcodeCmd || '', 0);
      else this.panel(30, x, y, 520, h, SURF, F.S, DIM, 'tool', F.L, TXT, `Ø${kwFmtLen(2 * Math.abs(s.x.posDu), s.measure, 3)}  Z ${kwFmtLen(s.z.posDu, s.measure, 3)}`, 0);
      this.button(31, 536, y, 124, h, SURF2, TXT, F.M, 'PREV', 'program', off(K.UP));
      this.button(32, 668, y, 124, h, SURF2, TXT, F.M, 'NEXT', 'program', off(K.DOWN));
      return;
    }
    if (s.mode === 7) {
      const q = PICKS[s.pick], known = q && q.dia && Math.round(q.pitch * 10000) === Math.abs(s.duprDu);
      this.panel(30, x, y, 252, h, BLUE_DK, F.S, TXT, known ? `thread (tap)  p ${p}` : 'pick a thread (tap)', F.L, WHITE, known ? q.label : p, off(U.PICK));
      this.button(31, 268, y, 116, h, SURF2, TXT, F.M, s.duprDu >= 0 ? 'RIGHT' : 'LEFT', 'hand', off(K.REVERSE));
      this.button(32, 392, y, 152, h, SURF2, TXT, F.M, s.aux ? 'OUTSIDE' : 'INSIDE', s.aux ? 'bolt' : 'nut', off(KW.SIDE));
      this.panel(33, 552, y, 104, h, SURF2, F.S, DIM, 'starts', F.L, TXT, String(s.starts), off(K.MULTISTART));
      this.panel(34, 664, y, 128, h, SURF2, F.S, DIM, s.on ? 'pass' : 'passes', F.L, TXT, s.on ? `${s.op}/${s.passes * s.starts}` : String(s.passes), off(U.FIELD + FD.PASSES));
      return;
    }
    const unit = s.measure === 0 ? 'feed mm/rev (tap)' : (s.measure === 1 ? 'feed in/rev (tap)' : 'feed TPI (tap)');
    this.panel(30, x, y, 252, h, BLUE_DK, F.S, TXT, unit, F.L, WHITE, p, U.PICK);
    if (passMode(s.mode)) {
      this.panel(31, 268, y, 168, h, SURF2, F.S, DIM, s.on ? 'pass' : 'passes', F.L, TXT, s.on ? `${s.op}/${s.passes}` : String(s.passes), off(U.FIELD + FD.PASSES));
      if (s.mode === 5) this.button(32, 444, y, 172, h, SURF2, TXT, F.M, s.duprDu >= 0 ? 'TO CENTRE' : 'OUTWARD', 'facing direction', off(K.REVERSE));
      else if (s.mode === 6) this.button(32, 444, y, 172, h, SURF2, TXT, F.M, s.duprDu >= 0 ? 'OUTSIDE' : 'INSIDE', 'groove', off(K.REVERSE));
      else this.button(32, 444, y, 172, h, SURF2, TXT, F.M, s.aux ? 'OUTSIDE' : 'INSIDE', s.aux ? 'turning' : 'boring', off(KW.SIDE));
      const any = s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB;
      this.button(33, 624, y, 168, h, SURF, any ? AMBER : FAINT, F.M, 'CLEAR ALL', 'start over', s.on || !any ? 0 : KW.FIELD_CLEAR);
      return;
    }
    [1, 3, 5, 7, 9].forEach((qi, i) => {
      const q = PICKS[qi], cur = Math.round(q.pitch * 10000) === Math.abs(s.duprDu);
      this.button(31 + i, 268 + i * 106, y, 100, h, cur ? BLUE : SURF2, cur ? WHITE : TXT, F.M, q.label, '', KW.PICK + qi);
    });
  }

  drawContextBar(s) {
    const y = 400, h = 72, bs = [];
    const st = s.kbdToPi || s.promptKind === P.ALARM ? { f: 0 } : nextStep(s), step = st.f;
    let lab = '', txt = s.prompt || '';
    if (step) {
      const isX = step === FD.XOUT || step === FD.XIN, ro = cyc(s), name = fieldName(s, step).replace(/[a-z]/g, (c) => c.toUpperCase());
      let go, tip;
      if (step === FD.START) { go = 'Drive to the start corner'; tip = s.aux || s.mode === 5 ? 'outside Ø, just off the face' : 'bore Ø, just off the face'; }
      else if (step === FD.THREAD) { go = 'Which thread?'; tip = 'size sets pitch, both Ø, passes'; }
      else if (step === ro[0]) { go = 'Drive in front of the part'; tip = 'or type Z'; }
      else if (step === ro[1]) { go = s.mode === 5 ? 'Type the final Z' : 'Drive to the end of cut'; tip = s.mode === 5 ? 'or drive there' : 'or type the length'; }
      else if (step === ro[2]) { go = 'Drive to the outside Ø'; tip = 'or type it'; }
      else { go = s.mode === 5 ? 'Type the end Ø' : s.mode === 6 ? 'Type the bottom Ø' : 'Type the final Ø'; tip = s.mode === 5 ? '0 = centre, or drive there' : 'or drive there'; }
      txt = go; lab = `${st.n} of ${st.of}   ${tip}`;
      if (step === FD.THREAD) bs.push({ l: 'PICK THE THREAD', sub: 'M  /  UN  /  G', code: U.PICK, w: 440, bg: BLUE, fg: WHITE });
      else if (step === FD.START) bs.push({ l: 'SET START POINT HERE', sub: `Ø${kwFmtLen(2 * Math.abs(s.x.posDu), s.measure, 3)}   Z ${kwFmtLen(s.z.posDu, s.measure, 3)}`, code: KW.FIELD_HERE + FD.START, w: 440, bg: BLUE, fg: WHITE });
      else if (s.numActive) bs.push({ l: `${name} = ${s.numText}`, sub: 'tap, or # on the keypad', code: KW.FIELD_SET + step, w: 320, bg: GREEN, fg: WHITE }, { l: '.', sub: 'point  (D)', code: KW.DOT, w: 112, bg: SURF2, fg: TXT });
      else bs.push({ l: `SET ${name} HERE`, sub: `tool is at ${isX ? 'Ø' : 'Z '}${kwFmtLen(isX ? 2 * Math.abs(s.x.posDu) : s.z.posDu, s.measure, 3)}`, code: KW.FIELD_HERE + step, w: 320, bg: BLUE, fg: WHITE }, { l: 'TYPE', sub: '123', code: U.FIELD + step, w: 112, bg: SURF2, fg: TXT });
    } else {
      if (s.hold === 2) bs.push({ l: 'START', sub: 'continue', code: K.ON, w: 132, bg: GREEN, fg: WHITE });
      bs.push(s.on ? { l: 'STOP', sub: '', code: K.OFF, w: 132, bg: RED, fg: WHITE } : { l: 'START', sub: !passMode(s.mode) ? '' : s.spinWait ? 'RESET first' : s.setupIndex > 0 ? 'run' : 'approach', code: K.ON, w: 132, bg: GREEN, fg: WHITE });
      if (s.ctx === CTX.PITCH && s.hold !== 2 && (!passMode(s.mode) || s.on)) bs.push({ l: '+', sub: 'feed', code: K.PLUS, w: 92, bg: SURF2, fg: TXT }, { l: '-', sub: 'feed', code: K.MINUS, w: 92, bg: SURF2, fg: TXT });
    }
    const sig = bs.length * 131 + s.ctx * 7 + (s.on ? 1 : 0) + (s.hold === 2 ? 3 : 0) + (step ? bs[0].w : 0) * 1000;
    if (sig !== this.ctxSig || this.full) {
      if (!this.full) this.out(`fill 0,${y},${W},${H - y},${BG}`);
      for (let i = 40; i <= 45; i++) this.cache[i] = null;
      this.ctxSig = sig;
    }
    let x = W - M;
    for (let i = 0; i < 4; i++) {
      if (i < bs.length) { const b = bs[i]; x -= b.w; this.button(40 + i, x, y, b.w, h, b.bg, b.fg, b.l.length === 1 ? F.L : F.M, b.l, b.sub, b.code); x -= 8; }
      else this.cache[40 + i] = null;
    }
    const pw = x - M;
    let bg = SURF, fg = TXT;
    if (s.promptKind === P.ASK || s.promptKind === P.WARN) { bg = AMBER_DK; fg = AMBER; }
    else if (s.promptKind === P.ALARM) { bg = RED_DK; fg = RED; }
    else if (s.promptKind === P.PI) { bg = BLUE_DK; fg = TXT; }
    if (step) { bg = BLUE_DK; fg = WHITE; }
    else if (s.kbdToPi) lab = 'keypad: Pi screen';
    else if (!s.on && s.lastSetupIndex > 0 && s.setupIndex > 0) lab = `step ${s.setupIndex} of ${s.lastSetupIndex}`;
    else lab = kwModeHint(s.mode);
    if (this.dirty(45, `c${pw}|${bg}|${lab}|${txt}`)) {
      this.rrect(M, y, pw, h, 10, bg);
      this.xstr(M + 14, y + 4, pw - 28, 22, F.S, fg === TXT ? DIM : fg, bg, 0, lab);
      this.xstr(M + 14, y + 28, pw - 28, 40, F.M, fg, bg, 0, txt);
    }
  }

  drawPick(s) {
    const tw = [116, 132, 140], t = this.pickTab;
    let x = M;
    ['FEED', 'METRIC', 'INCH / G'].forEach((l, i) => { this.button(50 + i, x, M, tw[i], 56, t === i ? BLUE : SURF2, t === i ? WHITE : TXT, F.M, l, '', U.TAB_FEED + i); x += tw[i] + 8; });
    if (t > 0) this.button(53, x, M, 140, 56, this.pickLeft ? AMBER_DK : SURF2, this.pickLeft ? AMBER : TXT, F.M, this.pickLeft ? 'LEFT H.' : 'RIGHT H.', '', U.PICK_HAND);
    this.button(54, 572, M, 104, 56, SURF2, TXT, F.M, 'TYPE', '', U.FIELD + FD.FEED);
    this.button(55, 684, M, 108, 56, SURF2, TXT, F.M, 'BACK', '', U.MAIN);
    const from = [0, 12, 28][t], cnt = t === 0 ? 12 : 16, bh = t === 0 ? 128 : 94;
    for (let i = 0; i < cnt; i++) {
      const q = PICKS[from + i], cur = Math.round(q.pitch * 10000) === Math.abs(s.duprDu) && (q.dia === 0 ? s.mode !== 7 : s.mode === 7 && s.pick === from + i);
      this.button(56 + i, M + (i % 4) * 198, 72 + Math.floor(i / 4) * (bh + 8), 190, bh, cur ? BLUE : SURF, cur ? WHITE : TXT, q.label.length <= 4 ? F.L : F.M, q.label, q.sub, KW.PICK + (q.dia && this.pickLeft ? 100 : 0) + from + i);
    }
  }

  drawField(s) {
    const f = this.fieldId, stop = f >= 1 && f <= 4, isX = f === FD.XOUT || f === FD.XIN;
    this.drawHeader(50, `Set ${fieldName(s, f)}`);
    const { has, du } = stop ? fieldStop(s, f) : { has: false, du: 0 };
    const v = s.numActive ? s.numText : stop ? (has ? kwFmtLen(isX ? 2 * Math.abs(du) : du, s.measure, 3) : '-') : f === FD.PASSES ? String(s.passes) : kwFmtPitch(Math.abs(s.duprDu), s.measure);
    const hint = !stop ? 'type it on the keypad  (D = point, # = set)' : isX ? 'type the diameter  (D = point, # = set)' : 'type Z from the face  (D = point, # = set)';
    if (this.dirty(52, `f${f}|${v}|${hint}|${s.numActive}`)) {
      this.rrect(M, 72, W - 2 * M, 100, 12, SURF);
      this.xstr(M + 16, 78, 420, 26, F.S, DIM, SURF, 0, hint);
      this.xstr(M + 300, 84, W - 2 * M - 316, 84, F.XL, s.numActive ? WHITE : DIM, SURF, 2, v);
    }
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'DEL', '0', '.'].forEach((l, i) => this.button(54 + i, M + (i % 3) * 122, 184 + Math.floor(i / 3) * 73, 116, 66, SURF2, TXT, i === 9 ? F.M : F.L, l, '', [49, 50, 51, 52, 53, 54, 55, 56, 57, K.BACKSPACE, 48, KW.DOT][i]));
    const x = 384, w = W - M - x;
    if (stop) {
      const a = isX ? s.x : s.z;
      this.button(71, x, 184, w, 139, s.numActive ? BLUE_DK : BLUE, WHITE, F.L, 'SET HERE', `${fieldName(s, f)} here, tool is at ${isX ? 'Ø' : 'Z '}${kwFmtLen(isX ? 2 * Math.abs(a.posDu) : a.posDu, s.measure, 3)}`, KW.FIELD_HERE + f);
      this.button(70, x, 330, w, 66, s.numActive ? GREEN : SURF, s.numActive ? WHITE : FAINT, F.M, 'SET TYPED  (#)', '', s.numActive ? KW.FIELD_SET + f : 0);
      this.button(72, x, 403, w, 66, SURF2, has ? AMBER : FAINT, F.M, `CLEAR ${fieldName(s, f)}`, '', has ? KW.FIELD_CLEAR + f : 0);
    } else this.button(70, x, 184, w, 96, s.numActive ? GREEN : SURF, s.numActive ? WHITE : FAINT, F.M, 'SET', 'typed number  (#)', s.numActive ? KW.FIELD_SET + f : 0);
  }

  drawModes(s) {
    this.drawHeader(50, 'Select mode');
    const order = [0, 1, 4, 5, 3, 6, 7, 12, 2, 8, 9, 11, 10];
    const codes = [K.MODE_GEARS, K.MODE_XGEAR, K.MODE_ASYNC, K.MODE_CONE, K.MODE_TURN, K.MODE_FACE, K.MODE_CUT, K.MODE_THREAD,
      K.MODE_ELLIPSE, K.MODE_GCODE, K.MODE_Y, K.MODE_JOYSTICK, K.MODE_SLOT];
    const tw = 190, th = 94;
    for (let i = 0; i < 13; i++) {
      const m = order[i], col = i % 4, row = Math.floor(i / 4), cur = m === s.mode;
      this.button(52 + i, M + col * (tw + 8), 72 + row * (th + 8), tw, th, cur ? BLUE : SURF, cur ? WHITE : TXT, F.M, kwModeName(m), kwModeHint(m), codes[m]);
    }
  }

  drawNum(s) {
    const v = s.numActive ? s.numText : '-';
    if (this.dirty(70, `n|${v}|${s.measure}`)) {
      this.rrect(M, M, 540, 104, 12, SURF);
      this.xstr(M + 14, M + 6, 300, 22, F.S, DIM, SURF, 0, s.numActive ? 'entered' : 'type a number on the keypad');
      this.xstr(M + 14, M + 26, 440, 74, F.XL, TXT, SURF, 2, v);
      this.xstr(M + 462, M + 60, 70, 30, F.S, DIM, SURF, 0, s.measure === 0 ? 'mm' : (s.measure === 1 ? 'in' : 'TPI'));
    }
    this.button(71, 556, M, 112, 104, SURF2, TXT, F.M, 'DEL', 'digit', K.BACKSPACE);
    this.button(72, 676, M, 116, 104, SURF2, TXT, F.M, 'CANCEL', '', s.numActive ? KW.NUM_CANCEL : U.MAIN);
    const gx = M, gy = 144, bw = 190, bh = 76;
    if (this.numPad) {
      this.text(73, M + 6, 116, 600, 24, F.S, DIM, BG, 0, 'digits (fallback if the panel keypad fails)');
      const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', 'DONE'];
      const codes = [49, 50, 51, 52, 53, 54, 55, 56, 57, 48, KW.DOT, U.NUM_GRID];
      for (let i = 0; i < 12; i++) {
        const col = i % 4, row = Math.floor(i / 4);
        this.button(74 + i, gx + col * (bw + 8), gy + row * (bh + 8) + 12, bw, bh + 10, i === 11 ? BLUE_DK : SURF2, TXT, i < 10 ? F.L : F.M, keys[i], '', codes[i]);
      }
      for (let i = 12; i < 16; i++) this.cache[74 + i] = null;
      return;
    }
    this.text(73, M + 6, 116, 600, 24, F.S, DIM, BG, 0, 'what is this number?');
    const ro = passMode(s.mode) ? cyc(s) : [FD.ZL, FD.ZR, FD.XOUT, FD.XIN];
    const bs = [
      ...ro.map((f, i) => [fieldName(s, f), i < 2 ? 'at this Z' : 'at this Ø', KW.FIELD_SET + f, BLUE_DK]),
      [s.mode === 7 ? 'PITCH' : 'FEED', 'per rev', KW.FIELD_SET + FD.FEED, SURF2], ['PASSES', 'count', KW.FIELD_SET + FD.PASSES, SURF2],
      ['MEASURED Ø', 'part is this Ø', K.DIAMETER, SURF2], ['123', 'on-screen digits', U.NUM_PAD, BLUE_DK],
      ['ZERO X', 'here + value', K.X, SURF2], ['ZERO Z', 'here + value', K.Z, SURF2], ['STEP', 'jog step', K.STEP, SURF2],
      [s.numTarget === 'TAPER' ? 'TAPER' : 'OK', 'confirm  #', K.ON, GREEN],
      ['MOVE LEFT', 'by value', K.LEFT, SURF], ['MOVE RIGHT', 'by value', K.RIGHT, SURF], ['MOVE X+', 'by value', K.UP, SURF], ['MOVE X-', 'by value', K.DOWN, SURF],
    ];
    for (let i = 0; i < 16; i++) {
      const [l, sub, code, bg] = bs[i], col = i % 4, row = Math.floor(i / 4), en = s.numActive || code === U.NUM_PAD;
      this.button(74 + i, gx + col * (bw + 8), gy + row * (bh + 8), bw, bh, en ? bg : SURF, en ? (bg === GREEN ? WHITE : TXT) : FAINT,
        l.length <= 3 ? F.L : F.M, l, sub, en ? code : 0);
    }
  }

  drawAxisPage(s, isX) {
    const a = isX ? s.x : s.z;
    this.drawHeader(90, isX ? 'X axis  (cross slide)' : 'Z axis  (carriage)');
    let v = '-', r = '';
    if (a.active && a.enabled) {
      let du = a.posDu; if (isX && this.xDia) du = 2 * Math.abs(du);
      v = kwFmtLen(du, s.measure, 3);
      if (isX) { const t = kwFmtLen(this.xDia ? a.posDu : 2 * Math.abs(a.posDu), s.measure, 3); r = this.xDia ? `radius ${t}` : `Ø ${t}`; }
    }
    if (this.dirty(92, `a${isX}|${v}|${r}`)) {
      this.rrect(M, 72, W - 2 * M, 120, 12, SURF);
      this.xstr(M + 16, 80, 300, 28, F.M, DIM, SURF, 0, isX ? (this.xDia ? 'Ø' : 'radius') : 'position');
      this.xstr(M + 16, 150, 300, 30, F.S, DIM, SURF, 0, r);
      this.xstr(M + 300, 90, W - 2 * M - 320, 96, F.XXL, TXT, SURF, 2, v);
    }
    const bw = 252, bh = 120, y1 = 208, y2 = 208 + bh + 12;
    const ena = a.enabled;
    if (isX) {
      this.button(93, M, y1, bw, bh, SURF2, TXT, F.M, 'ZERO X', 'position = 0', K.X);
      this.button(94, M + bw + 12, y1, bw, bh, SURF2, TXT, F.M, 'MEASURED Ø', 'enter diameter', U.NUM_OPEN);
      this.button(95, M + 2 * (bw + 12), y1, bw, bh, ena ? SURF2 : AMBER_DK, ena ? TXT : AMBER, F.M, ena ? 'DISABLE AXIS' : 'ENABLE AXIS', ena ? 'move by handwheel' : 'axis disabled', K.X_ENA);
      this.button(96, M, y2, bw, bh, a.hasStopA ? AMBER_DK : SURF, a.hasStopA ? AMBER : TXT, F.M, 'STOP X+', a.hasStopA ? 'clear' : 'set here', K.STOPU);
      this.button(97, M + bw + 12, y2, bw, bh, a.hasStopB ? AMBER_DK : SURF, a.hasStopB ? AMBER : TXT, F.M, 'STOP X-', a.hasStopB ? 'clear' : 'set here', K.STOPD);
      this.button(98, M + 2 * (bw + 12), y2, bw, bh, a.hasGuide ? AMBER_DK : SURF, a.hasGuide ? AMBER : TXT, F.M, this.xDia ? 'SHOW RADIUS' : 'SHOW Ø', a.hasGuide ? 'Pi target active' : 'display mode', KW.XDIA_TOGGLE);
    } else {
      this.button(93, M, y1, bw, bh, SURF2, TXT, F.M, 'ZERO Z', 'position = 0', K.Z);
      this.button(94, M + bw + 12, y1, bw, bh, SURF2, TXT, F.M, 'ZERO Z + VALUE', 'zero ahead of tool', U.NUM_OPEN);
      this.button(95, M + 2 * (bw + 12), y1, bw, bh, ena ? SURF2 : AMBER_DK, ena ? TXT : AMBER, F.M, ena ? 'DISABLE AXIS' : 'ENABLE AXIS', ena ? 'move by handwheel' : 'axis disabled', K.Z_ENA);
      this.button(96, M, y2, bw, bh, a.hasStopA ? AMBER_DK : SURF, a.hasStopA ? AMBER : TXT, F.M, 'STOP LEFT', a.hasStopA ? 'clear' : 'set here', K.STOPL);
      this.button(97, M + bw + 12, y2, bw, bh, a.hasStopB ? AMBER_DK : SURF, a.hasStopB ? AMBER : TXT, F.M, 'STOP RIGHT', a.hasStopB ? 'clear' : 'set here', K.STOPR);
      this.button(98, M + 2 * (bw + 12), y2, bw, bh, a.hasGuide ? AMBER_DK : SURF, a.hasGuide ? AMBER : FAINT, F.M, 'CLEAR TARGET', a.hasGuide ? 'guide target from Pi' : 'no target', a.hasGuide ? KW.GUIDE_CLEAR : 0);
    }
  }

  drawSettings(s) {
    this.drawHeader(50, 'Settings');
    const bw = 252, bh = 110, y1 = 72, y2 = 72 + bh + 12;
    this.button(52, M, y1, bw, bh, SURF2, TXT, F.M, 'UNITS', s.measure === 0 ? 'now: mm' : (s.measure === 1 ? 'now: inch' : 'now: TPI'), K.MEASURE);
    this.button(53, M + bw + 12, y1, bw, bh, SURF2, TXT, F.M, 'JOG STEP', `now: ${kwFmtLen(s.stepDu, s.measure, 3)}`, K.STEP);
    this.button(54, M + 2 * (bw + 12), y1, bw, bh, SURF2, TXT, F.M, 'MULTI-START', `now: ×${s.starts}`, K.MULTISTART);
    this.button(55, M, y2, bw, bh, SURF2, TXT, F.M, 'REVERSE PITCH', 'left / right hand', K.REVERSE);
    this.button(56, M + bw + 12, y2, bw, bh, SURF2, TXT, F.M, this.xDia ? 'X: DIAMETER' : 'X: RADIUS', 'change display', KW.XDIA_TOGGLE);
    this.button(57, M + 2 * (bw + 12), y2, bw, bh, SURF, DIM, F.M, 'CLASSIC SCREEN', 'NanoELS h5.tft', KW.UI_CLASSIC);
    const info = `IP ${s.ip || 'no network'}   ·   Pi: ${s.piConnected ? 'connected' : 'none'}   ·   firmware ${s.fw || ''}`;
    if (this.dirty(58, `i|${info}`)) { this.rrect(M, 316, W - 2 * M, 72, 12, SURF); this.xstr(M + 16, 316, W - 2 * M - 32, 72, F.S, DIM, SURF, 0, info); }
    this.text(59, M + 8, 400, W - 2 * M - 16, 72, F.S, FAINT, BG, 0, '4x4 keypad: digits, D point, * delete, # confirm, A jog step, B reverse, C measured Ø.');
  }
}

// H5 status (protocol v2) -> the KwUiState the firmware adapter builds
export function stateFromStatus(st, { piConnected = true, alarm = null } = {}) {
  const du = (v) => Math.round((v || 0) * 10000);
  const ax = (a, guide, name) => ({
    active: a.act, enabled: a.ena, posDu: du(a.pos),
    hasStopA: a.stopA !== null && a.stopA !== undefined, hasStopB: a.stopB !== null && a.stopB !== undefined,
    stopADu: du(a.stopA), stopBDu: du(a.stopB),
    hasGuide: !!(guide && guide.axis === name), guideDu: guide && guide.axis === name ? du(guide.target) : 0,
  });
  return {
    mode: st.mode, on: st.on, sync: st.sync || 0, measure: st.measure, duprDu: du(st.pitch), starts: st.starts, stepDu: du(st.step),
    rpm: st.rpm, spinManual: !!st.sp && st.sp.auto === false, spinWait: (st.sp && st.sp.wait) || 0, hold: st.on ? st.hold || 0 : 0, override: st.sp && st.sp.run && st.sp.ctl ? st.sp.ov : 0, angleDeg: st.angle, turns: st.turns, x: ax(st.x, st.guide, 'x'), z: ax(st.z, st.guide, 'z'),
    setupIndex: st.setup, lastSetupIndex: st.lastSetup, ctx: st.ctx, aux: st.aux !== false, passes: st.passes, op: st.op, pick: st.pick ?? -1, numText: st.num ? st.num.text || '' : '',
    numActive: st.num && st.num.active, numRaw: st.num ? st.num.raw : 0, numDu: du(st.num ? st.num.value : 0),
    numTarget: st.mode === 3 ? 'TAPER' : 'PITCH',
    prompt: st.prompt, promptKind: st.promptKind, gcodeName: st.gc && st.gc.prog ? st.gc.prog : null, gcodeCmd: st.gc ? st.gc.cmd : null,
    piConnected, kbdToPi: st.kbd === 'pi', ip: st.ip, fw: st.fw, alarm: st.estop ? 'E-STOP pressed: release it, then RESET' : alarm,
  };
}

// Paints Nextion commands on a 800x480 canvas (same approximation of the HMI fonts as kw/sim/render.py).
export class NextionCanvas {
  constructor(canvas) { this.cv = canvas; canvas.width = W; canvas.height = H; this.c = canvas.getContext('2d'); }
  static rgb(v) { const r = (v >> 11) & 31, g = (v >> 5) & 63, b = v & 31; return `rgb(${Math.round(r * 255 / 31)},${Math.round(g * 255 / 63)},${Math.round(b * 255 / 31)})`; }
  run(cmd) {
    const c = this.c, rgb = NextionCanvas.rgb;
    if (cmd.startsWith('fill ')) { const [x, y, w, h, col] = cmd.slice(5).split(',').map(Number); c.fillStyle = rgb(col); c.fillRect(x, y, w, h); return; }
    if (cmd.startsWith('cirs ')) { const [x, y, r, col] = cmd.slice(5).split(',').map(Number); c.fillStyle = rgb(col); c.beginPath(); c.arc(x + 0.5, y + 0.5, r + 0.5, 0, 7); c.fill(); return; }
    const m = cmd.match(/^xstr (-?\d+),(-?\d+),(\d+),(\d+),(\d+),(\d+),(\d+),(\d),(\d),(\d),"(.*)"$/);
    if (!m) return;
    const [x, y, w, h, f, fg, bg, xc, yc, sta] = m.slice(1, 11).map(Number), t = m[11];
    const FONTS = [['sans', 20], ['sans', 28], ['mono', 40], ['mono', 64], ['mono', 80]];
    const [kind, fh] = FONTS[f];
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    if (sta === 1) { c.fillStyle = rgb(bg); c.fillRect(x, y, w, h); }
    c.font = `${kind === 'mono' ? 600 : 500} ${Math.round(fh / 1.2)}px ${kind === 'mono' ? "'JetBrains Mono', Menlo, monospace" : "Inter, Arial, sans-serif"}`;
    c.fillStyle = rgb(fg);
    c.textBaseline = 'middle';
    c.textAlign = xc === 0 ? 'left' : xc === 1 ? 'center' : 'right';
    const tx = xc === 0 ? x : xc === 1 ? x + w / 2 : x + w;
    const ty = yc === 0 ? y + fh / 2 : yc === 1 ? y + h / 2 : y + h - fh / 2;
    c.fillText(t, tx, ty + 1);
    c.restore();
  }
}
