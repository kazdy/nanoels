// JS port of h5/kw_ui.cpp (the Nextion UI the firmware draws), line for line: same layout, same Nextion commands
// (fill / cirs / xstr), same touch codes. The mockup feeds it the H5 status and paints the commands on a canvas.
// When kw_ui.cpp changes, change this file the same way.

export const K = {
  LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, STOPL: 65, STOPR: 68, STOPU: 87, STOPD: 83,
  MULTISTART: 84, STEP: 64, MEASURE: 77, REVERSE: 82, DIAMETER: 79, D0: 48, BACKSPACE: 28, X: 88, Z: 90, X_ENA: 67, Z_ENA: 81,
  MODE_GEARS: 97, MODE_TURN: 98, MODE_FACE: 99, MODE_CONE: 100, MODE_CUT: 101, MODE_THREAD: 102, MODE_ASYNC: 103,
  MODE_ELLIPSE: 104, MODE_GCODE: 105, MODE_Y: 106, MODE_JOYSTICK: 108, MODE_XGEAR: 109, MODE_SLOT: 110,
};
export const KW = { NUM_CANCEL: 301, UI_CLASSIC: 302, XDIA_TOGGLE: 303, GUIDE_CLEAR: 304 };
const U = { MAIN: 1001, MODES: 1002, SETTINGS: 1003, AXIS_X: 1004, AXIS_Z: 1005, NUM_PAD: 1006, NUM_GRID: 1007, NUM_OPEN: 1008 };
const P = { INFO: 0, ASK: 1, WARN: 2, ALARM: 3, PI: 4 };
const CTX = { PITCH: 0, PASSES: 1, STARTS: 2, DIRECTION: 3, PROGRAM: 4, NONE: 5 };
const F = { S: 0, M: 1, L: 2, XL: 3, XXL: 4 };
const PAGE = { MAIN: 0, MODES: 1, NUM: 2, AXIS_X: 3, AXIS_Z: 4, SETTINGS: 5 };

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

export class KwUi {
  constructor(sink) { this.sink = sink; this.full = true; this.xDia = true; this.numPad = false; this.numOpenedByTouch = false;
    this.lastNumActive = false; this.lastAlarm = false; this.ctxSig = -1; this.page = PAGE.MAIN; this.drawnPage = PAGE.MAIN;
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
        case KW.XDIA_TOGGLE: this.xDia = !this.xDia; this.full = true; r.code = KW.XDIA_TOGGLE; this.pressedCode = 0; return r;
        default: break;
      }
      if (h.code >= K.MODE_GEARS && h.code <= K.MODE_SLOT) this.go(PAGE.MAIN);
      if (h.code === KW.NUM_CANCEL) { this.numOpenedByTouch = false; this.go(PAGE.MAIN); }
      r.code = h.code; this.pressedCode = h.code;
      return r;
    }
    return r;
  }

  render(s) {
    if (s.numActive && !this.lastNumActive && this.page !== PAGE.NUM) { this.numPad = false; this.go(PAGE.NUM); }
    if (!s.numActive && this.lastNumActive && this.page === PAGE.NUM) { this.numOpenedByTouch = false; this.go(PAGE.MAIN); }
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
      default: break;
    }
    this.drawnPage = this.page;
    this.full = false;
  }

  drawHeader(slot, title) {
    this.text(slot, M + 8, M, 600, 56, F.M, TXT, BG, 0, title);
    this.button(slot + 1, W - M - 150, M, 150, 56, SURF2, TXT, F.M, 'BACK', '', U.MAIN);
  }
  drawMain(s) { this.drawTopBar(s); this.drawAxisRow(s, true, 80); this.drawAxisRow(s, false, 200); this.drawInfoBar(s); this.drawContextBar(s); }

  drawTopBar(s) {
    const y = M, h = 64;
    if (s.alarm) { this.button(1, M, y, W - 2 * M, h, RED, WHITE, F.M, `ALARM  ${s.alarm}`, '', 0); return; }
    this.button(2, M, y, 220, h, BLUE_DK, TXT, F.M, kwModeName(s.mode), 'mode', U.MODES);
    const st = s.sync ? 'SYNC' : (s.on ? 'ON' : 'OFF');
    this.button(3, 236, y, 120, h, s.sync ? AMBER : (s.on ? GREEN : SURF2), s.on || s.sync ? WHITE : DIM, F.M, st, '', K.OFF);
    const p = kwFmtPitch(s.duprDu, s.measure);
    const v = s.starts > 1 ? `${p} ×${s.starts}` : p;
    const unit = s.measure === 0 ? 'pitch  mm/rev' : (s.measure === 1 ? 'pitch  in/rev' : 'pitch  TPI');
    this.panel(4, 364, y, 248, h, SURF, F.S, DIM, unit, F.L, TXT, v, U.NUM_OPEN);
    this.button(5, 620, y, 76, h, SURF, TXT, F.M, s.measure === 0 ? 'mm' : (s.measure === 1 ? 'in' : 'TPI'), '', K.MEASURE);
    this.button(6, 704, y, 88, h, SURF, s.piConnected ? GREEN : FAINT, F.M, 'MENU', s.piConnected ? 'Pi ok' : '', U.SETTINGS);
  }

  drawAxisRow(s, isX, y) {
    const a = isX ? s.x : s.z, base = isX ? 10 : 20, h = 112, on = a.active && a.enabled;
    this.button(base, M, y, 104, h, on ? SURF2 : BG, on ? TXT : FAINT, F.XL, isX ? 'X' : 'Z',
      !a.active ? 'none' : (!a.enabled ? 'off' : (isX ? (this.xDia ? 'Ø' : 'r') : '')), isX ? U.AXIS_X : U.AXIS_Z);
    let v = '-';
    if (on) { let du = a.posDu; if (isX && this.xDia) du = 2 * Math.abs(du); v = kwFmtLen(du, s.measure, 3); }
    let g = '';
    if (a.hasGuide && a.active) {
      let dd = a.guideDu - a.posDu;
      if (isX && this.xDia) dd = 2 * (Math.abs(a.guideDu) - Math.abs(a.posDu));
      g = `to target ${kwFmtLen(dd, s.measure, 3)}`;
    }
    if (this.dirty(base + 1, `v${y}|${v}|${g}|${on}`)) {
      this.rrect(120, y, 440, h, 12, SURF);
      if (g) this.xstr(134, y + 6, 300, 22, F.S, AMBER, SURF, 0, g);
      this.xstr(132, y + 28, 416, h - 32, F.XXL, on ? TXT : FAINT, SURF, 2, v);
    }
    this.hit(120, y, 440, h, isX ? U.AXIS_X : U.AXIS_Z, base + 1);
    for (let k = 0; k < 2; k++) {
      const has = k === 0 ? a.hasStopA : a.hasStopB, stop = k === 0 ? a.stopADu : a.stopBDu;
      const lab = isX ? (k === 0 ? 'stop X+' : 'stop X-') : (k === 0 ? 'stop left' : 'stop right');
      const code = isX ? (k === 0 ? K.STOPU : K.STOPD) : (k === 0 ? K.STOPL : K.STOPR);
      const val = has ? kwFmtLen(stop - a.posDu, s.measure, 2) : 'set';
      this.panel(base + 2 + k, 568 + k * 116, y, 108, h, has ? AMBER_DK : SURF, F.S, has ? AMBER : DIM, lab,
        has ? F.M : F.S, has ? AMBER : FAINT, val, a.active ? code : 0);
    }
  }

  drawInfoBar(s) {
    const y = 320, h = 72, w = 190;
    this.panel(30, M, y, w, h, SURF, F.S, DIM, 'rpm', F.L, TXT, String(s.rpm), 0);
    if (s.gcodeName) {
      this.panel(31, 206, y, 388, h, SURF, F.S, DIM, `program  ${s.gcodeName}`, F.M, TXT, s.gcodeCmd || '', 0);
      this.cache[32] = null;
    } else {
      this.panel(31, 206, y, w, h, SURF, F.S, DIM, 'spindle angle', F.L, TXT, `${s.angleDeg.toFixed(2)}°`, 0);
      this.panel(32, 404, y, w, h, SURF, F.S, DIM, 'turns', F.L, TXT, s.turns.toFixed(2), 0);
    }
    this.panel(33, 602, y, w, h, SURF2, F.S, DIM, 'jog step  (change)', F.L, TXT, kwFmtLen(s.stepDu, s.measure, 3), K.STEP);
  }

  drawContextBar(s) {
    const y = 400, h = 72, bs = [];
    if (s.on) bs.push({ l: 'STOP', sub: '', code: K.OFF, w: 132, bg: RED, fg: WHITE });
    else bs.push({ l: 'START', sub: '', code: K.ON, w: 132, bg: GREEN, fg: WHITE });
    switch (s.ctx) {
      case CTX.PITCH: bs.push({ l: '+', sub: 'pitch', code: K.PLUS, w: 92, bg: SURF2, fg: TXT }, { l: '-', sub: 'pitch', code: K.MINUS, w: 92, bg: SURF2, fg: TXT }); break;
      case CTX.PASSES: bs.push({ l: '+', sub: 'passes', code: K.PLUS, w: 92, bg: SURF2, fg: TXT }, { l: '-', sub: 'passes', code: K.MINUS, w: 92, bg: SURF2, fg: TXT }); break;
      case CTX.STARTS: bs.push({ l: '+', sub: 'starts', code: K.PLUS, w: 92, bg: SURF2, fg: TXT }, { l: '-', sub: 'starts', code: K.MINUS, w: 92, bg: SURF2, fg: TXT }, { l: 'FLIP', sub: 'direction', code: K.LEFT, w: 112, bg: BLUE_DK, fg: TXT }); break;
      case CTX.DIRECTION: bs.push({ l: 'FLIP', sub: 'direction', code: K.LEFT, w: 192, bg: BLUE_DK, fg: TXT }); break;
      case CTX.PROGRAM: bs.push({ l: 'NEXT', sub: 'program', code: K.DOWN, w: 112, bg: SURF2, fg: TXT }, { l: 'PREV', sub: 'program', code: K.UP, w: 112, bg: SURF2, fg: TXT }); break;
      default: break;
    }
    const sig = bs.length * 131 + s.ctx * 7 + (s.on ? 1 : 0);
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
    let lab;
    if (s.kbdToPi) lab = 'keypad: Pi screen';
    else if (!s.on && s.lastSetupIndex > 0 && s.setupIndex > 0) lab = `step ${s.setupIndex} of ${s.lastSetupIndex}`;
    else lab = kwModeHint(s.mode);
    if (this.dirty(45, `c${pw}|${bg}|${lab}|${s.prompt || ''}`)) {
      this.rrect(M, y, pw, h, 10, bg);
      this.xstr(M + 14, y + 4, pw - 28, 22, F.S, fg === TXT ? DIM : fg, bg, 0, lab);
      this.xstr(M + 14, y + 28, pw - 28, 40, F.M, fg, bg, 0, s.prompt || '');
    }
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
    let v = '-';
    if (s.numActive) {
      if (s.numTarget === 'PASSES') v = String(s.numRaw);
      else if (s.numTarget === 'TAPER') v = (s.numRaw / 100000).toFixed(5);
      else v = kwFmtPitch(s.numDu, s.measure);
    }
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
      const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '+1', 'DONE'];
      const codes = [49, 50, 51, 52, 53, 54, 55, 56, 57, 48, K.PLUS, U.NUM_GRID];
      for (let i = 0; i < 12; i++) {
        const col = i % 4, row = Math.floor(i / 4);
        this.button(74 + i, gx + col * (bw + 8), gy + row * (bh + 8) + 12, bw, bh + 10, i === 11 ? BLUE_DK : SURF2, TXT, i < 10 ? F.L : F.M, keys[i], '', codes[i]);
      }
      for (let i = 12; i < 16; i++) this.cache[74 + i] = null;
      return;
    }
    this.text(73, M + 6, 116, 600, 24, F.S, DIM, BG, 0, 'use as  (stop and move: distance from position)');
    const bs = [
      [s.numTarget || 'PITCH', 'confirm', K.ON, GREEN], ['Ø X', 'measured', K.DIAMETER, SURF2], ['ZERO X', 'here + value', K.X, SURF2],
      ['ZERO Z', 'here + value', K.Z, SURF2], ['STEP', 'jog step', K.STEP, SURF2], ['-', 'decrease', K.MINUS, SURF2], ['+', 'increase', K.PLUS, SURF2],
      ['123', 'on-screen digits', U.NUM_PAD, BLUE_DK], ['STOP LEFT', '', K.STOPL, SURF], ['STOP RIGHT', '', K.STOPR, SURF], ['STOP X+', '', K.STOPU, SURF],
      ['STOP X-', '', K.STOPD, SURF], ['MOVE LEFT', 'by value', K.LEFT, SURF], ['MOVE RIGHT', 'by value', K.RIGHT, SURF], ['MOVE X+', 'by value', K.UP, SURF],
      ['MOVE X-', 'by value', K.DOWN, SURF],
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
    this.text(59, M + 8, 400, W - 2 * M - 16, 72, F.S, FAINT, BG, 0, '4x4 keypad: digits, * delete, # confirm, A jog step, B reverse pitch, C measured Ø, D units.');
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
  const passes = st.ctx === CTX.PASSES || (st.setup === 1 && [4, 5, 6, 7, 8, 12].includes(st.mode));
  return {
    mode: st.mode, on: st.on, sync: st.sync || 0, measure: st.measure, duprDu: du(st.pitch), starts: st.starts, stepDu: du(st.step),
    rpm: st.rpm, angleDeg: st.angle, turns: st.turns, x: ax(st.x, st.guide, 'x'), z: ax(st.z, st.guide, 'z'),
    setupIndex: st.setup, lastSetupIndex: st.lastSetup, ctx: passes && st.setup === 1 ? CTX.PASSES : st.ctx,
    numActive: st.num && st.num.active, numRaw: st.num ? st.num.raw : 0, numDu: du(st.num ? st.num.value : 0),
    numTarget: passes && st.setup === 1 ? 'PASSES' : st.mode === 3 ? 'TAPER' : 'PITCH',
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
