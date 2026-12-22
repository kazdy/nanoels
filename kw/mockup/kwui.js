// JS port of h5/kw_ui.cpp (the Nextion UI the firmware draws), line for line: same layout, same Nextion commands
// (fill / cirs / xstr), same touch codes. The mockup feeds it the H5 status and paints the commands on a canvas.
// When kw_ui.cpp changes, change this file the same way.

import { PICKS, passMode, cycleFields, TAPERS, halfAngle, taperName, prepDia } from 'kw/threads.js';

export const K = {
  LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, STOPL: 65, STOPR: 68, STOPU: 87, STOPD: 83,
  MULTISTART: 84, STEP: 64, MEASURE: 77, REVERSE: 82, DIAMETER: 79, D0: 48, BACKSPACE: 28, X: 88, Z: 90, X_ENA: 67, Z_ENA: 81,
  MODE_GEARS: 97, MODE_TURN: 98, MODE_FACE: 99, MODE_CONE: 100, MODE_CUT: 101, MODE_THREAD: 102, MODE_ASYNC: 103,
  MODE_ELLIPSE: 104, MODE_GCODE: 105, MODE_Y: 106, MODE_JOYSTICK: 108, MODE_XGEAR: 109, MODE_SLOT: 110,
};
export const KW = { NUM_CANCEL: 301, UI_CLASSIC: 302, XDIA_TOGGLE: 303, GUIDE_CLEAR: 304, FIELD_SET: 310, FIELD_HERE: 320, FIELD_CLEAR: 330, SIDE: 340, DOT: 341, TAPER_HALF: 350, TAPER_FULL: 351, TAPER_RATIO: 352, TAPER: 360, PREP: 346, ZIS: 347, PROG: 600, PICK: 400 };
const FD = { ZR: 1, ZL: 2, XOUT: 3, XIN: 4, PASSES: 5, FEED: 6, START: 7, THREAD: 8, THICK: 9 };
const U = { MAIN: 1001, MODES: 1002, SETTINGS: 1003, AXIS_X: 1004, AXIS_Z: 1005, NUM_PAD: 1006, NUM_GRID: 1007, NUM_OPEN: 1008, PICK: 1009, TAB_FEED: 1010, TAB_METRIC: 1011, TAB_INCH: 1012, PICK_HAND: 1013, DRO: 1014, TAPER: 1015, PROGS: 1016, PROG_PREV: 1017, PROG_NEXT: 1018, MORE: 1019, FIELD: 1100 };
const P = { INFO: 0, ASK: 1, WARN: 2, ALARM: 3, PI: 4 };
const CTX = { PITCH: 0, PASSES: 1, STARTS: 2, DIRECTION: 3, PROGRAM: 4, NONE: 5 };
const F = { S: 0, M: 1, L: 2, XL: 3, XXL: 4 };
const PAGE = { MAIN: 0, MODES: 1, NUM: 2, AXIS_X: 3, AXIS_Z: 4, SETTINGS: 5, PICK: 6, FIELD: 7, TAPER: 8, PROGS: 9 };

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
const MODE_NAMES = ['FEED', 'FEED X', 'ASYNC', 'TAPER', 'TURN', 'FACE', 'GROOVE', 'THREAD', 'ELLIPSE', 'PROGRAM', 'Y AXIS', 'JOYSTICK', 'SLOT'];
const MODE_HINTS = ['power feed along Z', 'power feed across', 'feed without spindle', 'cone, by angle or Morse', 'to a diameter, in passes', 'flat end, in passes', 'groove or cut off',
  'M, UN or G, in passes', 'ellipse / sphere', 'G-code sent from the Pi', 'dividing head', 'joystick feed', 'slot broaching'];
export const kwModeName = (m) => MODE_NAMES[m] ?? '?';
const kwModeHint = (m) => MODE_HINTS[m] ?? '';
const clean = (s) => String(s ?? '').replace(/["\\]/g, "'");

// stops of the state in cycle order [Z start, Z end, X start, X end] as KwField numbers
const FN = { zr: FD.ZR, zl: FD.ZL, xo: FD.XOUT, xi: FD.XIN };
const cyc = (s) => cycleFields(s.mode, s.duprDu, s.aux).map((k) => FN[k]);
function fieldName(s, f) {
  if (f === FD.PASSES) return 'passes';
  if (f === FD.THICK) return s.aux ? 'thick end Ø' : 'narrow end Ø';
  if (f === FD.FEED) return s.mode === 7 ? 'pitch' : 'feed';
  const gen = ['', 'start Z', 'end Z', 'start Ø', 'end Ø'];
  if (![3, 4, 5, 6, 7].includes(s.mode) || (s.mode === 6 && f <= 2)) return gen[f] || '';
  const k = cyc(s).indexOf(f);
  return { 3: ['start Z', 'end Z', s.aux ? 'bar Ø' : 'hole Ø', s.aux ? 'thin end Ø' : 'wide end Ø'], 4: ['start Z', 'end Z', 'start Ø', 'final Ø'], 5: ['start Z', 'final Z', 'start Ø', 'end Ø'], 6: ['', '', 'start Ø', 'bottom Ø'],
    7: s.aux ? ['start Z', 'thread end Z', 'outside Ø', 'root Ø'] : ['start Z', 'thread end Z', 'bore Ø', 'thread Ø'] }[s.mode][k] || '';
}
function fieldStop(s, f) { const a = f <= 2 ? s.z : s.x, isA = f === FD.ZL || f === FD.XIN; return { has: isA ? a.hasStopA : a.hasStopB, du: isA ? a.stopADu : a.stopBDu }; }
export function nextStep(s) {
  if (s.on || !passMode(s.mode) || s.x.hasGuide || s.z.hasGuide) return { f: 0 };
  const ro = cyc(s), has = ro.map((f) => fieldStop(s, f).has);
  if (s.mode === 3 && has[0] && has[2]) return !has[3] ? { f: ro[3], n: 2, of: 3 } : !has[1] ? { f: FD.THICK, n: 3, of: 3 } : { f: 0 };
  if (s.mode === 6) return !has[2] ? { f: ro[2], n: 1, of: 2 } : !has[3] ? { f: ro[3], n: 2, of: 2 } : { f: 0 };
  if (s.mode === 7) return !has[2] || !has[3] ? { f: FD.THREAD, n: 1, of: 3 } : !has[0] ? { f: ro[0], n: 2, of: 3 } : !has[1] ? { f: ro[1], n: 3, of: 3 } : { f: 0 };
  if (!has[0] || !has[2]) return { f: FD.START, n: 1, of: 3 };
  const b = s.mode === 5 ? ro[3] : ro[1], c = s.mode === 5 ? ro[1] : ro[3];
  return !fieldStop(s, b).has ? { f: b, n: 2, of: 3 } : !fieldStop(s, c).has ? { f: c, n: 3, of: 3 } : { f: 0 };
}

const ST = { SET: 0, EMPTY: 1, NEXT: 2, READ: 3, ON: 4 };
const R1 = 80, R2 = 184, R3 = 288, RH = 96, BAR = 392, BARH = 80, PX = 472, PW = 320, LY = 72, LS = 100, LH = 92, EX = 396, EW = 396, EY = 172, ES = 75, EH = 67;

// taper: length from start Z to diameter d (du), -1 = unknown or on the wrong side; see kw_ui.cpp
function taperLen(s, d) {
  const [a, , , e] = cyc(s).map((f) => fieldStop(s, f));
  if (s.coneE5 <= 0 || !a.has || !e.has) return -1;
  const g = (d - 2 * Math.abs(e.du)) * (s.aux ? 1 : -1);
  return g > 0 ? g * 100000 / s.coneE5 : -1;
}
function thickSub(s) {
  const c = fieldStop(s, cyc(s)[2]); if (!c.has) return 'set the Ø first';
  const d = 2 * Math.abs(c.du), len = taperLen(s, d);
  return `Ø${kwFmtLen(d, s.measure, 3)}${len > 0 ? `, ${kwFmtLen(Math.round(len), s.measure, 3)} long` : ''}`;
}

export class KwUi {
  constructor(sink) { this.sink = sink; this.full = true; this.xDia = true; this.numPad = false; this.numOpenedByTouch = false;
    this.lastNumActive = false; this.lastAlarm = false; this.ctxSig = -1; this.areaSig = -1; this.fieldId = 0; this.lastMode = 0; this.pickTab = 0; this.pickLeft = false; this.dro = false; this.more = false; this.progPage = 0; this.page = PAGE.MAIN; this.drawnPage = PAGE.MAIN;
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
  field(s) { if (this.page === PAGE.FIELD) return this.fieldId; if (this.page === PAGE.TAPER) return KW.TAPER_HALF - KW.FIELD_SET; const f = this.page === PAGE.MAIN ? nextStep(s).f : 0; return (f >= 1 && f <= 4) || f === FD.THICK ? f : 0; }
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
        case U.MODES: this.more = false; this.go(PAGE.MODES); return r;
        case U.MORE: this.more = !this.more; this.full = true; return r;
        case U.PROGS: this.go(PAGE.PROGS); return r;
        case U.PROG_PREV: if (this.progPage > 0) this.progPage--; this.full = true; return r;
        case U.PROG_NEXT: this.progPage++; this.full = true; return r;
        case U.SETTINGS: this.go(PAGE.SETTINGS); return r;
        case U.AXIS_X: this.go(PAGE.AXIS_X); return r;
        case U.AXIS_Z: this.go(PAGE.AXIS_Z); return r;
        case U.NUM_OPEN: this.go(PAGE.NUM); return r;
        case U.PICK: this.pickTab = this.lastMode === 7 ? (this.pickTab || 1) : 0; this.go(PAGE.PICK); return r;
        case U.TAB_FEED: case U.TAB_METRIC: case U.TAB_INCH: this.pickTab = h.code - U.TAB_FEED; this.full = true; return r;
        case U.TAPER: this.go(PAGE.TAPER); return r;
        case U.DRO: this.dro = !this.dro; this.full = true; return r;
        case U.PICK_HAND: this.pickLeft = !this.pickLeft; this.full = true; return r;
        case KW.XDIA_TOGGLE: this.xDia = !this.xDia; this.full = true; r.code = KW.XDIA_TOGGLE; this.pressedCode = 0; return r;
        default: break;
      }
      if (h.code >= K.MODE_GEARS && h.code <= K.MODE_SLOT) this.go(PAGE.MAIN);
      if (h.code > U.FIELD && h.code <= U.FIELD + FD.THICK) { this.fieldId = h.code - U.FIELD; this.page = PAGE.MAIN; this.go(PAGE.FIELD); return r; }
      if ((h.code >= KW.PICK && h.code < KW.PICK + 200) || (h.code >= KW.FIELD_SET && h.code < KW.SIDE) || (h.code >= KW.TAPER_HALF && h.code < KW.TAPER + TAPERS.length) || (h.code >= KW.PROG && h.code < 1000)) this.go(PAGE.MAIN);
      if (h.code === KW.NUM_CANCEL || h.code === KW.ZIS) this.go(PAGE.MAIN);
      r.code = h.code; this.pressedCode = h.code;
      return r;
    }
    return r;
  }

  render(s) {
    this.lastMode = s.mode;
    if (s.numActive && !this.lastNumActive && this.page !== PAGE.NUM && this.field(s) === 0) this.go(PAGE.NUM);
    if (!s.numActive && this.lastNumActive && this.page === PAGE.NUM) this.go(PAGE.MAIN);
    if (this.page === PAGE.TAPER && s.mode !== 3) this.go(PAGE.MAIN);
    if (s.on && [PAGE.FIELD, PAGE.PICK, PAGE.TAPER, PAGE.PROGS].includes(this.page)) this.go(PAGE.MAIN);
    this.lastNumActive = s.numActive;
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
      case PAGE.TAPER: this.drawTaper(s); break;
      case PAGE.PROGS: this.drawProgs(s); break;
      default: break;
    }
    this.drawnPage = this.page;
    this.full = false;
  }

  // One layout everywhere (see kw_ui.cpp): row 1 = Ø, row 2 = Z, row 3 = how, row 4 = what now + ONE main button, always in the same place.
  tile(slot, x, y, w, h, label, value, vfont, code, st) {
    const bg = st === ST.NEXT ? BLUE_DK : st === ST.ON ? BLUE : code ? SURF2 : SURF;
    this.panel(slot, x, y, w, h, bg, F.S, st === ST.NEXT || st === ST.ON ? WHITE : DIM, label, vfont, st === ST.EMPTY ? FAINT : st === ST.READ ? DIM : st === ST.SET ? TXT : WHITE, value, code);
  }
  drawHeader(slot, title, back) {
    this.text(slot, M + 8, M, 600, 56, F.M, TXT, BG, 0, title);
    this.button(slot + 1, 642, M, 150, 56, SURF2, TXT, F.M, 'BACK', '', back || U.MAIN);
  }
  drawMain(s) { this.drawTopBar(s); if (this.dro) { this.drawAxisRow(s, true, R1); this.drawAxisRow(s, false, R2); } else this.drawTiles(s); this.drawModeArea(s); this.drawContextBar(s); }

  drawTopBar(s) {
    const h = 64;
    if (s.alarm) { this.button(1, M, M, W - 2 * M, h, RED, WHITE, F.M, s.alarm, '', 0); return; }
    this.button(2, M, M, 262, h, SURF2, TXT, F.M, kwModeName(s.mode), s.on ? '' : 'tap to change', s.on ? 0 : U.MODES);
    const l = s.spinWait ? (s.spinWait === 2 ? 'off: F/0/R is at 0' : s.spinWait > 0 ? 'off: RESET runs it F' : 'off: RESET runs it R') : s.spinManual ? 'rpm, MANUAL' : s.override ? `rpm, program at ${s.override}%` : 'rpm';
    this.panel(4, 278, M, 238, h, SURF, F.S, s.spinWait || s.spinManual ? AMBER : DIM, l, F.L, TXT, String(s.rpm), 0);
    this.button(5, 524, M, 130, h, this.dro ? BLUE_DK : SURF2, this.dro ? WHITE : s.piConnected ? TXT : AMBER, F.M, 'DRO', this.dro ? 'hide' : s.piConnected ? 'show X, Z' : 'Pi is off', U.DRO);
    this.button(6, 662, M, 130, h, SURF2, TXT, F.M, 'MENU', s.piConnected ? 'Pi connected' : 'no Pi', U.SETTINGS);
  }

  sizeTile(s, slot, x, y, w, f, big) {
    const ro = cyc(s), next = nextStep(s).f, isX = f === FD.XOUT || f === FD.XIN, pm = passMode(s.mode), { has, du } = fieldStop(s, f);
    const ask = f === next || (next === FD.START && !has && (f === ro[0] || f === ro[2]));
    this.tile(slot, x, y, w, RH, fieldName(s, f), has ? kwFmtLen(isX && this.xDia ? 2 * Math.abs(du) : du, s.measure, 3) : pm ? '-' : 'no limit', has || pm ? big : F.M, (isX ? s.x : s.z).active && !s.on ? U.FIELD + f : 0, has ? ST.SET : ask ? ST.NEXT : ST.EMPTY);
  }
  nowTile(s, slot, x, y, w, isX, font) { this.tile(slot, x, y, w, RH, isX ? 'tool now, Ø' : 'tool now, Z', kwFmtLen(isX && this.xDia ? 2 * Math.abs(s.x.posDu) : isX ? s.x.posDu : s.z.posDu, s.measure, 3), font, 0, ST.READ); }

  // TAPER: bar (hole), thin and thick end; start Z, length, end Z. Three Ø and the angle give the length, or the other way round
  drawTaperTiles(s) {
    const ro = cyc(s), w = 256, dx = 264, len = (du) => kwFmtLen(Math.round(du), s.measure, 3), [a, b, c, e] = ro.map((f) => fieldStop(s, f));
    const ask = nextStep(s).f === FD.THICK, has = s.coneE5 > 0 && a.has && b.has && e.has; let lab = fieldName(s, FD.THICK), v = '-', l = '-';
    if (has) {
      let d = 2 * Math.abs(e.du) + (s.aux ? 1 : -1) * (b.du - a.du) * s.coneE5 / 100000, n = b.du - a.du; const bar = 2 * Math.abs(c.du);
      if (s.coneEndDu >= 0) d = s.coneEndDu;
      else if (c.has && (s.aux ? d > bar : d < bar)) { d = bar; n = taperLen(s, bar); lab = `${s.aux ? 'bar Ø' : 'hole Ø'} reached at Z ${len(a.du + n)}`; }
      v = len(d); l = len(n);
    }
    this.sizeTile(s, 12, M, R1, w, ro[2], F.XL); this.sizeTile(s, 13, M + dx, R1, w, ro[3], F.XL);
    this.tile(14, M + 2 * dx, R1, w, RH, lab, v, F.XL, s.on ? 0 : U.FIELD + FD.THICK, has ? ST.SET : ask ? ST.NEXT : ST.EMPTY);
    this.sizeTile(s, 22, M, R2, w, ro[0], F.XL); this.tile(23, M + dx, R2, w, RH, 'length of the taper', l, F.XL, 0, has ? ST.SET : ST.EMPTY); this.sizeTile(s, 24, M + 2 * dx, R2, w, ro[1], F.XL);
  }

  drawTiles(s) {
    const x2 = M + 396, w = 388;
    if (s.mode === 9) {
      this.tile(12, M, R1, W - 2 * M, RH, s.on ? 'program' : 'program, tap to choose', s.gcodeName || 'none chosen', F.L, s.on ? 0 : U.PROGS, s.gcodeName ? ST.SET : ST.NEXT);
      this.tile(22, M, R2, W - 2 * M, RH, 'line', s.gcodeCmd || '-', F.L, 0, s.on ? ST.SET : ST.READ);
      return;
    }
    if (s.mode === 3) { this.drawTaperTiles(s); return; }
    const ro = cyc(s), pm = passMode(s.mode);
    if (s.mode === 0) { this.nowTile(s, 12, M, R1, w, true, F.XL); this.nowTile(s, 13, x2, R1, w, false, F.XL); }
    else { this.sizeTile(s, 12, M, R1, w, pm ? ro[2] : FD.XOUT, F.XL); this.sizeTile(s, 13, x2, R1, w, pm ? ro[3] : FD.XIN, F.XL); }
    if (s.mode === 6 || s.mode === 1) { this.nowTile(s, 22, M, R2, w, true, F.XL); this.nowTile(s, 23, x2, R2, w, false, F.XL); }
    else { this.sizeTile(s, 22, M, R2, w, pm ? ro[0] : FD.ZR, F.XL); this.sizeTile(s, 23, x2, R2, w, pm ? ro[1] : FD.ZL, F.XL); }
  }

  drawAxisRow(s, isX, y) {
    const a = isX ? s.x : s.z, base = isX ? 10 : 20, h = RH, on = a.active && a.enabled;
    this.button(base, M, y, 88, h, SURF2, on ? TXT : FAINT, F.XL, isX ? 'X' : 'Z', !a.active ? 'none' : (!a.enabled ? 'off' : (isX ? (this.xDia ? 'Ø' : 'radius') : '')), isX ? U.AXIS_X : U.AXIS_Z);
    const v = on ? kwFmtLen(isX && this.xDia ? 2 * Math.abs(a.posDu) : a.posDu, s.measure, 3) : '-';
    const g = a.hasGuide && a.active ? `to go ${kwFmtLen(isX && this.xDia ? 2 * (Math.abs(a.guideDu) - Math.abs(a.posDu)) : a.guideDu - a.posDu, s.measure, 3)}` : '';
    if (this.dirty(base + 1, `v${y}|${v}|${g}|${on}`)) {
      this.rrect(104, y, 392, h, 10, SURF);
      if (g) { this.xstr(118, y + 6, 364, 30, F.M, on ? TXT : FAINT, SURF, 0, v); this.xstr(114, y + 36, 372, 56, F.L, AMBER, SURF, 2, g); }
      else this.xstr(112, y + 8, 372, h - 16, F.XXL, on ? TXT : FAINT, SURF, 2, v);
    }
    this.hit(104, y, 392, h, isX ? U.AXIS_X : U.AXIS_Z, base + 1);
    const ro = cyc(s), pm = passMode(s.mode);
    for (let k = 0; k < 2; k++) this.sizeTile(s, base + 2 + k, 504 + k * 148, y, 140, pm ? ro[(isX ? 2 : 0) + k] : isX ? (k === 0 ? FD.XOUT : FD.XIN) : (k === 0 ? FD.ZR : FD.ZL), F.M);
  }

  drawModeArea(s) {
    const cell = (i, lab, val, font, code, st) => this.tile(30 + i, M + i * 198, R3, 190, RH, lab, val, font, s.on && i !== 0 ? 0 : code, st);
    const p = kwFmtPitch(Math.abs(s.duprDu), s.measure), len = (du, d = 3) => kwFmtLen(du, s.measure, d);
    if (s.mode === 9) {
      cell(0, 'speed and feed', `${s.override || 100}%`, F.L, 0, s.override ? ST.SET : ST.READ);
      cell(1, 'tool now, Ø', len(2 * Math.abs(s.x.posDu)), F.L, 0, ST.READ); cell(2, 'tool now, Z', len(s.z.posDu), F.L, 0, ST.READ);
      cell(3, 'programs here', String(s.progCount), F.L, U.PROGS, ST.SET);
      return;
    }
    const q = PICKS[s.pick], thr = s.mode === 7, pm = passMode(s.mode); let known = !!(q && q.dia);
    if (thr) {
      known = known && Math.round(q.pitch * 10000) === Math.abs(s.duprDu);
      cell(0, known ? `${s.duprDu < 0 ? 'LEFT thread' : 'thread'}, pitch ${p}` : `${s.duprDu < 0 ? 'LEFT thread' : 'thread'}, pitch`, known ? q.label : p, F.L, s.on ? 0 : U.PICK, known ? ST.SET : ST.EMPTY);
    } else cell(0, s.measure === 0 ? 'feed, mm/rev' : s.measure === 1 ? 'feed, inch/rev' : 'feed, TPI', p, F.L, U.PICK, ST.SET);
    if (pm) {
      cell(1, s.on ? 'pass' : 'passes', s.on ? `${s.op}/${s.passes * (thr ? s.starts : 1)}` : String(s.passes), F.L, U.FIELD + FD.PASSES, ST.SET);
      if (s.mode === 5) cell(2, 'direction', s.duprDu >= 0 ? 'to the centre' : 'outward', F.M, K.REVERSE, ST.SET);
      else { const ext = s.mode === 6 ? s.duprDu >= 0 : s.aux; cell(2, thr ? (ext ? 'bolt' : 'nut') : 'side', ext ? 'outside' : 'inside', F.M, s.mode === 6 ? K.REVERSE : KW.SIDE, ST.SET); }
      if (s.mode === 3) { cell(3, `taper ${taperName(s.coneE5 / 1e5)}`, `${halfAngle(s.coneE5 / 1e5).toFixed(3)}°`, F.L, U.TAPER, ST.SET); return; }
      if (thr && known) { cell(3, s.aux ? 'first turn the bar to' : 'first bore the hole to', `Ø${len(Math.round(prepDia(q, s.aux) * 1e4), 2)}`, F.M, KW.PREP, ST.SET); return; }
      if (s.mode === 4 && known) { cell(3, 'then cut the thread', q.label, F.L, KW.PICK + s.pick, ST.SET); return; }
    } else {
      cell(1, 'direction', s.mode === 1 ? (s.duprDu >= 0 ? 'to the centre' : 'outward') : s.duprDu >= 0 ? 'to the chuck' : 'to the tail', F.M, K.REVERSE, ST.SET);
      cell(2, 'arrow key step', len(s.stepDu), F.M, K.STEP, ST.SET);
    }
    const any = s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB;
    cell(3, 'all sizes', any ? 'clear' : 'empty', F.M, any ? KW.FIELD_CLEAR : 0, any ? ST.SET : ST.EMPTY);
  }

  drawContextBar(s) {
    const nx = nextStep(s), step = s.kbdToPi || s.promptKind === P.ALARM || s.on ? 0 : nx.f, pm = passMode(s.mode), side = [];
    let txt = s.prompt || '', lab = s.kbdToPi ? 'the keypad types on the big screen' : kwModeHint(s.mode), main = ['', '', 0, SURF, FAINT];
    if (step) {
      const isX = step === FD.XOUT || step === FD.XIN, ro = cyc(s), name = fieldName(s, step).replace(/[a-z]/g, (c) => c.toUpperCase());
      const [go, tip] = step === FD.START ? ['Drive to the start corner', s.mode === 3 ? (s.aux ? 'over the Ø, where the taper starts' : 'in the bore, where the taper starts') : s.aux || s.mode === 5 ? 'over the Ø, just off the face' : 'in the bore, just off the face']
        : step === FD.THREAD ? ['Which thread?', 'it sets the pitch, both Ø and passes'] : step === ro[0] ? ['Drive off the face', 'or type Z']
          : step === ro[1] ? [s.mode === 5 ? 'How far in Z?' : 'Drive to the end', 'or type it'] : step === ro[2] ? ['Drive to the outside Ø', 'or type it']
            : step === FD.THICK ? [s.aux ? 'Which thick end Ø?' : 'Which narrow end Ø?', 'gives the length; or set end Z'] : s.mode === 3 ? (s.aux ? ['Which thin end Ø?', 'at start Z, 0 = a sharp point'] : ['Which wide end Ø?', 'at start Z']) : [s.mode === 5 ? 'To which Ø? 0 = centre' : s.mode === 6 ? 'How deep? Bottom Ø' : 'Which final Ø?', 'type it or drive there'];
      txt = s.numActive ? 'Is this right?' : go; lab = `step ${nx.n} of ${nx.of}: ${tip}`;
      const X = kwFmtLen(2 * Math.abs(s.x.posDu), s.measure, 3), Z = kwFmtLen(s.z.posDu, s.measure, 3);
      if (step === FD.THREAD) main = ['CHOOSE', 'metric, UN or G', U.PICK, BLUE, WHITE];
      else if (step === FD.START) main = ['SET START HERE', `Ø${X}   Z ${Z}`, KW.FIELD_HERE + FD.START, BLUE, WHITE];
      else if (s.numActive) { const n = step === FD.THICK ? taperLen(s, s.numDu) : -1; main = [`${name} = ${s.numText}`, n > 0 ? `${kwFmtLen(Math.round(n), s.measure, 3)} long` : 'or # on the keypad', KW.FIELD_SET + step, BLUE, WHITE]; side.push(['.', 'point', KW.DOT, SURF2, TXT]); }
      else if (step === FD.THICK) { main = [s.aux ? 'UP TO THE BAR' : 'DOWN TO THE HOLE', thickSub(s), KW.FIELD_HERE + step, BLUE, WHITE]; side.push(['TYPE', '123', U.FIELD + step, SURF2, TXT]); }
      else { main = [`SET ${name} HERE`, isX ? `Ø${X}` : `Z ${Z}`, KW.FIELD_HERE + step, BLUE, WHITE]; side.push(['TYPE', '123', U.FIELD + step, SURF2, TXT]); }
    } else if (s.hold === 2) { main = ['START', 'goes on', K.ON, GREEN, WHITE]; side.push(['STOP', 'end it', K.OFF, RED_DK, WHITE]); }
    else if (s.on) {
      main = ['STOP', s.sync ? 'waiting for the spindle mark' : pm || s.mode === 9 ? 'end it' : 'stop the feed', K.OFF, RED, WHITE];
      if (s.mode !== 7 && s.mode !== 9) side.push(['+', 'feed', K.PLUS, SURF2, TXT], ['-', 'feed', K.MINUS, SURF2, TXT]);
    } else if (s.promptKind !== P.ALARM) {
      const none = s.mode === 9 && !s.progCount, off = !!s.spinWait && pm, miss = pm && cyc(s).slice(s.mode === 6 ? 2 : 0).some((f) => !fieldStop(s, f).has), dull = none || miss || off;
      main = ['START', none ? 'send a program first' : miss ? 'sizes are missing' : off ? 'the spindle is off' : pm ? (s.setupIndex > 0 ? 'run it' : 'first shows the approach') : s.mode === 9 ? (s.setupIndex > 0 ? 'run it' : 'first a check, then it runs') : 'feed', none || miss ? 0 : K.ON, dull ? SURF2 : GREEN, dull ? DIM : WHITE];
    }
    const sig = side.length * 7 + (main[2] ? 1 : 0);
    if (sig !== this.ctxSig || this.full) { if (!this.full) this.out(`fill 0,${BAR},${PX - 8},${H - BAR},${BG}`); for (let i = 41; i <= 45; i++) this.cache[i] = null; this.ctxSig = sig; }
    this.button(40, PX, BAR, PW, BARH, main[3], main[4], F.M, main[0], main[1], main[2]);
    let x = PX - 8;
    side.forEach((b, i) => { x -= 104; this.button(41 + i, x, BAR, 104, BARH, b[3], b[4], b[0].length === 1 ? F.L : F.M, b[0], b[1], b[2]); x -= 8; });
    const pw = x - M, bg = s.promptKind === P.ALARM ? RED_DK : SURF, fg = !step && (s.promptKind === P.WARN || s.hold) ? AMBER : TXT;
    if (this.dirty(45, `c${pw}|${bg}|${fg}|${lab}|${txt}`)) {
      this.rrect(M, BAR, pw, BARH, 10, bg);
      this.xstr(M + 14, BAR + 6, pw - 24, 22, F.S, DIM, bg, 0, lab); this.xstr(M + 14, BAR + 32, pw - 24, 40, F.M, fg, bg, 0, clean(txt));
    }
  }

  drawModes(s) {
    const main8 = [4, 5, 7, 6, 3, 0, 1, 9], rare = [2, 8, 12];
    const codes = [K.MODE_GEARS, K.MODE_XGEAR, K.MODE_ASYNC, K.MODE_CONE, K.MODE_TURN, K.MODE_FACE, K.MODE_CUT, K.MODE_THREAD, K.MODE_ELLIPSE, K.MODE_GCODE, K.MODE_Y, K.MODE_JOYSTICK, K.MODE_SLOT];
    this.drawHeader(50, this.more ? 'Rarely used' : 'What do you want to do?');
    this.button(60, 484, M, 150, 56, SURF2, TXT, F.M, this.more ? 'MAIN' : 'MORE', '', U.MORE);
    (this.more ? rare : main8).forEach((m, i) => { const cur = m === s.mode; this.button(52 + i, M + (i % 2) * 396, LY + Math.floor(i / 2) * LS, 388, LH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, F.M, kwModeName(m), kwModeHint(m), codes[m]); });
  }

  drawPick(s) {
    const t = this.pickTab;
    ['FEED', 'METRIC', 'INCH, G'].forEach((l, i) => this.button(50 + i, M + i * 128, M, 120, 56, t === i ? BLUE_DK : SURF2, t === i ? WHITE : TXT, F.M, l, '', U.TAB_FEED + i));
    if (t > 0) this.button(53, 484, M, 150, 56, SURF2, this.pickLeft ? AMBER : TXT, F.M, this.pickLeft ? 'LEFT' : 'RIGHT', '', U.PICK_HAND);
    this.button(55, 642, M, 150, 56, SURF2, TXT, F.M, 'BACK', '', U.MAIN);
    const from = [0, 12, 28][t], cnt = t === 0 ? 12 : 16;
    for (let i = 0; i < cnt; i++) {
      const q = PICKS[from + i], cur = Math.round(q.pitch * 10000) === Math.abs(s.duprDu) && (q.dia === 0 ? s.mode !== 7 : s.mode === 7 && s.pick === from + i);
      this.button(56 + i, M + (i % 4) * 198, LY + Math.floor(i / 4) * LS, 190, LH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, F.M, q.label, q.sub, KW.PICK + (q.dia && this.pickLeft ? 100 : 0) + from + i);
    }
    if (t === 0) this.button(68, M, LY + 3 * LS, W - 2 * M, LH, SURF2, TXT, F.M, 'ANOTHER FEED', 'type it', U.FIELD + FD.FEED);
  }

  drawProgs(s) {
    const pages = Math.floor((s.progCount + 7) / 8);
    if (this.progPage >= pages) this.progPage = Math.max(0, pages - 1);
    this.drawHeader(50, 'Which program?');
    if (pages > 1) {
      this.button(60, 484, M, 71, 56, SURF2, this.progPage > 0 ? TXT : FAINT, F.M, '<', '', this.progPage > 0 ? U.PROG_PREV : 0);
      this.button(61, 563, M, 71, 56, SURF2, this.progPage < pages - 1 ? TXT : FAINT, F.M, '>', '', this.progPage < pages - 1 ? U.PROG_NEXT : 0);
    }
    if (!s.progCount) { this.text(62, M + 8, 200, W - 2 * M - 16, 60, F.M, DIM, BG, 1, 'Nothing here yet: send a program from the big screen'); return; }
    for (let i = 0; i < 8; i++) {
      const idx = this.progPage * 8 + i, nm = s.progAll ? s.progAll[idx] : s.progPage === this.progPage ? s.progs[i] : null, cur = nm && idx === s.progIndex;
      if (idx < s.progCount) this.button(52 + i, M + (i % 2) * 396, LY + Math.floor(i / 2) * LS, 388, LH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, F.M, nm || '...', cur ? 'chosen now' : '', nm ? KW.PROG + idx : 0);
      else this.cache[52 + i] = null;
    }
  }

  drawSettings(s) {
    this.drawHeader(50, 'Menu');
    const w = 388, x2 = M + 396;
    this.tile(52, M, LY, w, LH, 'units', s.measure === 0 ? 'mm' : s.measure === 1 ? 'inch' : 'TPI', F.M, K.MEASURE, ST.SET);
    this.tile(53, x2, LY, w, LH, 'X is shown as', this.xDia ? 'diameter' : 'radius', F.M, KW.XDIA_TOGGLE, ST.SET);
    this.tile(54, M, LY + LS, w, LH, 'arrow key step', kwFmtLen(s.stepDu, s.measure, 3), F.M, K.STEP, ST.SET);
    this.tile(55, x2, LY + LS, w, LH, 'thread starts', String(s.starts), F.M, K.MULTISTART, ST.SET);
    this.tile(56, M, LY + 2 * LS, w, LH, 'network address', s.ip || 'no network', F.M, 0, ST.READ);
    this.tile(57, x2, LY + 2 * LS, w, LH, 'big screen', s.piConnected ? 'connected' : 'not connected', F.M, 0, ST.READ);
    this.tile(58, M, LY + 3 * LS, w, LH, 'firmware', s.fw || '', F.M, 0, ST.READ);
    this.tile(59, x2, LY + 3 * LS, w, LH, 'old NanoELS screens', 'switch', F.M, KW.UI_CLASSIC, ST.SET);
  }

  drawAxisPage(s, isX) {
    const a = isX ? s.x : s.z, w = 388, x2 = M + 396;
    this.drawHeader(90, isX ? 'X, cross slide' : 'Z, carriage');
    this.tile(92, M, LY, W - 2 * M, LH, isX ? (this.xDia ? 'now, Ø' : 'now, radius') : 'now', a.active && a.enabled ? kwFmtLen(isX && this.xDia ? 2 * Math.abs(a.posDu) : a.posDu, s.measure, 3) : '-', F.XL, 0, ST.SET);
    this.button(93, M, LY + LS, w, LH, SURF2, TXT, F.M, isX ? 'ZERO HERE' : 'THE FACE IS HERE', isX ? 'X = 0, the tool is on the centre line' : 'Z = 0', isX ? K.X : K.Z);
    this.button(94, x2, LY + LS, w, LH, SURF2, TXT, F.M, isX ? 'MEASURED Ø' : 'Z IS...', 'type it', U.NUM_OPEN);
    this.button(95, M, LY + 2 * LS, w, LH, SURF2, a.hasStopB ? AMBER : TXT, F.M, isX ? 'START Ø' : 'START Z', a.hasStopB ? 'clear' : 'set here', isX ? K.STOPD : K.STOPR);
    this.button(96, x2, LY + 2 * LS, w, LH, SURF2, a.hasStopA ? AMBER : TXT, F.M, isX ? 'END Ø' : 'END Z', a.hasStopA ? 'clear' : 'set here', isX ? K.STOPU : K.STOPL);
    this.button(97, M, LY + 3 * LS, w, LH, SURF2, a.enabled ? TXT : AMBER, F.M, a.enabled ? 'MOTOR OFF' : 'MOTOR ON', a.enabled ? 'to move it by hand' : 'now it is off', isX ? K.X_ENA : K.Z_ENA);
    this.button(98, x2, LY + 3 * LS, w, LH, a.hasGuide ? SURF2 : SURF, a.hasGuide ? TXT : FAINT, F.M, 'DROP THE TARGET', a.hasGuide ? 'sent from the big screen' : 'there is none', a.hasGuide ? KW.GUIDE_CLEAR : 0);
  }

  // typing a number: always the same page (value on top, keypad on the left, what to do with it on the right)
  entry(s, title, label, value, back) {
    this.drawHeader(50, title, back);
    this.tile(52, M, LY, W - 2 * M, LH, s.numActive ? 'typed' : label, s.numActive ? s.numText : value, F.XL, 0, s.numActive ? ST.SET : ST.READ);
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'DEL', '0', '.'].forEach((l, i) => this.button(54 + i, M + (i % 3) * 124, 172 + Math.floor(i / 3) * 75, 116, 67, SURF2, TXT, i === 9 ? F.M : F.L, l, '', [49, 50, 51, 52, 53, 54, 55, 56, 57, K.BACKSPACE, 48, KW.DOT][i]));
    if (this.dirty(66, s.numActive ? 'n' : 'p')) { if (!this.full) this.out(`fill 384,172,${W - 384},300,${BG}`); for (let i = 67; i < 80; i++) this.cache[i] = null; }
  }

  drawTaper(s) {
    this.entry(s, 'Which taper?', `now ${taperName(s.coneE5 / 1e5)}, half angle`, `${halfAngle(s.coneE5 / 1e5).toFixed(3)}°`, 0);
    if (s.numActive) {
      this.button(67, EX, EY, EW, EH + ES, BLUE, WHITE, F.M, 'HALF ANGLE', 'degrees, as on the compound slide, or #', KW.TAPER_HALF);
      this.button(68, EX, EY + 2 * ES, EW, EH, SURF2, TXT, F.M, 'FULL ANGLE', 'degrees, both sides', KW.TAPER_FULL);
      this.button(69, EX, EY + 3 * ES, EW, EH, SURF2, TXT, F.M, '1 : N', '1 mm on the Ø per N mm', KW.TAPER_RATIO);
      return;
    }
    TAPERS.forEach((t, i) => { const cur = Math.abs(Math.round(t.ratio * 1e5) - s.coneE5) <= 1; this.button(67 + i, EX + (i % 3) * 134, EY + Math.floor(i / 3) * ES, 128, EH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, F.M, t.label, t.sub, KW.TAPER + i); });
  }

  drawField(s) {
    const f = this.fieldId, thick = f === FD.THICK, stop = (f >= 1 && f <= 4) || thick, isX = f === FD.XOUT || f === FD.XIN || thick; let { has, du } = stop && !thick ? fieldStop(s, f) : { has: false, du: 0 };
    if (thick) { const [a, b, , e] = cyc(s).map((q) => fieldStop(s, q)); has = a.has && b.has && e.has; if (has) du = s.coneEndDu >= 0 ? s.coneEndDu / 2 : Math.round(Math.abs(e.du) + (s.aux ? 0.5 : -0.5) * (b.du - a.du) * s.coneE5 / 100000); }
    const v = stop ? (has ? kwFmtLen(isX ? 2 * Math.abs(du) : du, s.measure, 3) : '-') : f === FD.PASSES ? String(s.passes) : kwFmtPitch(Math.abs(s.duprDu), s.measure);
    this.entry(s, fieldName(s, f).replace(/^[a-z]/, (c) => c.toUpperCase()), stop ? (isX ? 'now, Ø' : 'now, from the face') : f === FD.PASSES ? 'now' : 'now, mm per rev', v, 0);
    if (!stop) { this.button(67, EX, EY, EW, EH + ES, s.numActive ? BLUE : SURF, s.numActive ? WHITE : FAINT, F.M, s.numActive ? 'SET' : 'TYPE A NUMBER', s.numActive ? 'or # on the keypad' : 'here or on the keypad', s.numActive ? KW.FIELD_SET + f : 0); return; }
    const sub = `the tool is at ${isX ? 'Ø' : 'Z '}${kwFmtLen(isX ? 2 * Math.abs(s.x.posDu) : s.z.posDu, s.measure, 3)}`;
    if (thick) {
      const bar = s.aux ? 'UP TO THE BAR' : 'DOWN TO THE HOLE', sb = thickSub(s), n = taperLen(s, s.numDu);
      if (s.numActive) {
        this.button(67, EX, EY, EW, EH + ES, BLUE, WHITE, F.M, 'SET THE NUMBER', n > 0 ? `the taper is ${kwFmtLen(Math.round(n), s.measure, 3)} long` : s.aux ? 'more than the thin end' : 'less than the wide end', KW.FIELD_SET + f);
        this.button(68, EX, EY + 2 * ES, EW, EH, SURF2, TXT, F.M, bar, sb, KW.FIELD_HERE + f);
      } else {
        this.button(67, EX, EY, EW, EH + ES, BLUE, WHITE, F.M, bar, sb, KW.FIELD_HERE + f);
        this.button(68, EX, EY + 2 * ES, EW, EH, SURF, FAINT, F.M, 'OR TYPE A NUMBER', '', 0);
      }
    } else if (s.numActive) {
      this.button(67, EX, EY, EW, EH + ES, BLUE, WHITE, F.M, 'SET THE NUMBER', 'or # on the keypad', KW.FIELD_SET + f);
      this.button(68, EX, EY + 2 * ES, EW, EH, SURF2, TXT, F.M, 'SET HERE', sub, KW.FIELD_HERE + f);
    } else {
      this.button(67, EX, EY, EW, EH + ES, BLUE, WHITE, F.M, 'SET HERE', sub, KW.FIELD_HERE + f);
      this.button(68, EX, EY + 2 * ES, EW, EH, SURF, FAINT, F.M, 'OR TYPE A NUMBER', '', 0);
    }
    this.button(69, EX, EY + 3 * ES, EW, EH, has ? SURF2 : SURF, has ? TXT : FAINT, F.M, has ? 'CLEAR' : 'NOT SET', has ? 'only this one' : '', has ? KW.FIELD_CLEAR + f : 0);
  }

  drawNum(s) {
    this.entry(s, 'What is this number?', 'type a number', '-', s.numActive ? KW.NUM_CANCEL : 0);
    const pm = passMode(s.mode), ro = pm ? cyc(s) : [FD.ZR, FD.ZL, FD.XOUT, FD.XIN], bs = [];
    if (pm || s.mode !== 0) for (const f of ro.slice(2)) bs.push([fieldName(s, f), 'Ø', KW.FIELD_SET + f]);
    if (pm ? s.mode !== 6 : s.mode !== 1) for (const f of ro.slice(0, 2)) bs.push([fieldName(s, f), 'from the face', KW.FIELD_SET + f]);
    bs.push([s.mode === 7 ? 'pitch' : 'feed', 'mm per rev', KW.FIELD_SET + FD.FEED]);
    if (pm) bs.push(['passes', 'how many', KW.FIELD_SET + FD.PASSES]);
    bs.push(['measured Ø', 'sets X here', K.DIAMETER], ['Z here', 'the tool is there', KW.ZIS]);
    for (let i = 0; i < 8; i++) {
      if (i >= bs.length) { this.cache[67 + i] = null; continue; }
      this.button(67 + i, EX + (i % 2) * 202, EY + Math.floor(i / 2) * ES, 194, EH, s.numActive ? SURF2 : SURF, s.numActive ? TXT : FAINT, F.M, bs[i][0], bs[i][1], s.numActive ? bs[i][2] : 0);
    }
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
    progAll: (st.sim && st.sim.progs) || [], progCount: st.gc ? st.gc.count : 0, progIndex: st.gc ? st.gc.index : -1,
    coneEndDu: st.thick !== undefined && st.thick !== null ? Math.round(st.thick * 1e4) : -1, coneE5: Math.round((st.cone || 0) * 1e5), rpm: st.rpm, spinManual: !!st.sp && st.sp.auto === false, spinWait: (st.sp && st.sp.wait) || 0, hold: st.on ? st.hold || 0 : 0, override: st.sp && st.sp.run && st.sp.ctl ? st.sp.ov : 0, angleDeg: st.angle, turns: st.turns, x: ax(st.x, st.guide, 'x'), z: ax(st.z, st.guide, 'z'),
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
