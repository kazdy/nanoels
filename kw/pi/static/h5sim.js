// In-browser H5 simulator: protocol v2 (kw/docs/interfejs.md) without a lathe.
// Used by the app's demo mode and by the interactive mockup. It imitates the firmware closely enough to try the UI:
// jogging with stops and guide targets, zeroing, modes, number entry, programs in "flash", running a program with M0
// pauses (START comes from the simulated machine panel only), the spindle pot with program override, and the C axis.

import { PICKS, rootDia, boreDia, threadPasses, cycleFields, passMode, TAPERS, ratioOf, checkSize, OTHER, pairOk, prepDia, MAX_DIA, taperEnd, taperLen } from './threads.js';

export const B = {
  LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, STOPL: 65, STOPR: 68, STOPU: 87, STOPD: 83,
  MULTISTART: 84, STEP: 64, MEASURE: 77, REVERSE: 82, DIAMETER: 79, BACKSPACE: 28, X: 88, Z: 90, X_ENA: 67, Z_ENA: 81,
  MODE_GEARS: 97, MODE_TURN: 98, MODE_FACE: 99, MODE_CONE: 100, MODE_CUT: 101, MODE_THREAD: 102, MODE_ASYNC: 103,
  MODE_ELLIPSE: 104, MODE_GCODE: 105, MODE_Y: 106, MODE_JOYSTICK: 108, MODE_XGEAR: 109, MODE_SLOT: 110,
};
export const MODE_BY_CODE = { 97: 0, 109: 1, 103: 2, 100: 3, 98: 4, 99: 5, 101: 6, 102: 7, 104: 8, 105: 9, 106: 10, 108: 11, 110: 12 };
export const MODE_NAMES = ['FEED', 'FEED X', 'ASYNC', 'TAPER', 'TURN', 'FACE', 'GROOVE', 'THREAD', 'ELLIPSE', 'PROGRAM', 'Y AXIS', 'JOYSTICK', 'SLOT'];
const PASS_MODES = [3, 4, 5, 6, 7, 8, 12];
const LAST_SETUP = { 3: 3, 4: 3, 5: 3, 6: 3, 7: 4, 8: 3, 9: 2, 12: 3 };
const STEPS = [0.001, 0.01, 0.1, 1.0];
const JOG_MM_S = 6, RAPID_MM_S = 25, C_DEG_S = 180, MAX_RPM = 2000;
const NAME_RE = /^[A-Za-z0-9_-]{2,40}$/;

export class H5Sim {
  constructor(opts = {}) {
    this.speed = opts.speed || 1;          // simulation time factor for programs
    this.listeners = new Set();
    this.x = -15; this.z = 2; this.c = 0; this.cZero = 0; this.angle = 0; this.turns = 0;
    this.on = false; this.mode = 4; this.measure = 0; this.pitch = 0.1; this.starts = 1; this.stepI = 2;
    this.stops = { x: [null, null], z: [null, null] }; this.ena = { x: true, z: true };
    this.held = null; this.guide = null; this.guideHit = 0;
    this.pick = -1; this.cone = 0.1; this.thick = null; this.num = null; this.setup = 0; this.passes = 3; this.op = 0; this.aux = true;
    this.kbd = 'els'; this.ui = 'kw'; this.estop = 0; this.seq = 0;
    this.progs = new Map(opts.programs || []); this.progIndex = 0; this.upload = null;
    this.run = null; this.paused = false; this.pausing = false; this.pauseMsg = '';
    // spindle: pot 0..1, F/0/R switch, program override anchored at takeover
    this.pot = 0.45; this.spinSwitch = 1; this.sp = { prog: null, css: 0, cap: 0, off: false, frozenUntil: 0 };
    this.kn = { was: false, rel: false, anchor: 0, base: 1, rpm0: 0, last: 0, lastOv: 1, frozen: false };   // KwSpindle in the firmware
    this.spAuto = true; this.spRun = true; this.perm = true; this.power = true;   // SPINDLE AUTO / MANUAL switch, ELS alive
    this.rpm = 0; this.live = false;
    this.lastStatus = ''; this.t = performance.now();
    this.timer = setInterval(() => this.tick(), 20);
  }

  close() { clearInterval(this.timer); }
  onMessage(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(obj) { const s = JSON.stringify(obj); queueMicrotask(() => { for (const fn of this.listeners) fn(s); }); }

  // ---------------------------------------------------------------- machine panel (physical buttons, mockup only)
  panel(code, press = true) {
    if (code === B.ON) { if (press) this.start(); return; }
    this.action(code, press);
  }
  // panel keypad 4x4: digits, * delete, # confirm, A step, B reverse, C measured diameter, D units.
  // While the Pi has captured the keypad (kbd = pi) digits, * and # go to the Pi screen instead.
  keypad(k) {
    if (this.kbd === 'pi' && /^[0-9*#]$/.test(k)) { this.emit({ t: 'key', k: k === '*' ? 'bksp' : k === '#' ? 'enter' : k }); return; }
    if (k === '#') { if (this.num) this.start(); return; }        // # only confirms a typed number, it never starts anything
    const map = { '*': B.BACKSPACE, A: B.STEP, B: B.REVERSE, C: B.DIAMETER, D: B.MEASURE };
    if (/^[0-9]$/.test(k)) this.panel(48 + +k); else if (map[k]) this.panel(map[k]);
  }
  // PAUSE stops the feed at once and START goes on from there. Only a thread finishes its pass first and waits retracted.
  feedHold() { if (!this.run || this.paused) return; if (this.run.cycle && this.mode === 7) this.pausing = true; else { this.paused = true; this.pauseMsg = this.run.cycle ? `in pass ${this.op}` : 'Feed hold'; } }
  spinHint() { return this.spinSwitch ? 'Spindle off: press RESET' : 'Set F or R, then RESET'; }
  // RESET / STOP next to SPEED are the "hard" pair (relays on the KW-IO board, +24 V from the Pilz): STOP takes the permit
  // away, RESET gives it back and runs the spindle the way F/0/R points. After an E-stop the first RESET only arms the Pilz.
  // START / PAUSE / STOP of the cycle never touch the spindle. SPINDLE AUTO / MANUAL: same rules, MANUAL works without the ELS.
  setSpindleAuto(on) { if (this.spAuto !== on) { this.spAuto = on; this.spRun = this.perm = false; } }
  spindleStop() { this.spRun = this.perm = this.spJog = 0; }
  machineReset() {
    if (this.estop) { this.setEstop(false); return; }
    this.perm = this.spAuto || this.spinSwitch !== 0;
    if (this.perm && this.spinSwitch && !this.spJog && !(this.spAuto && this.spLock) && (this.power || !this.spAuto)) this.spRun = true;
  }
  // waiting for RESET (like KwSpinRun in the firmware): 1 / -1 direction picked, 2 F/0/R is at 0
  spinWaiting() { return this.spRun || this.estop || (this.spAuto && (this.spLock || !this.power)) ? 0 : this.spinSwitch || 2; }
  // the ELS dies / comes back: no motion, no screens, no spindle outputs; MANUAL keeps turning
  setPower(on) { this.power = on; if (!on && this.spAuto) this.spRun = false; if (!on) { this.stopAll(); this.guide = null; this.num = null; } this.lastStatus = ''; }
  setSpindleJog(v) { this.spJog = this.perm && !this.spRun && !this.estop ? Math.sign(v) : 0; }   // own spring-return switch: 1 F, -1 R, 0
  setSpindleLock(on) { this.spLock = on; if (on) this.spRun = false; }
  setPot(v) { this.pot = Math.max(0, Math.min(1, v)); }
  setSpindleSwitch(v) { if (this.spinSwitch !== v) { this.spinSwitch = v; this.spRun = false; if (!this.spAuto) this.perm = false; } }
  setEstop(on) { this.estop = on ? 1 : 0; this.spRun = this.perm = this.spJog = 0; if (on) this.stopAll(); }

  // ---------------------------------------------------------------- protocol
  send(text) {
    let j;
    try { j = JSON.parse(text); } catch { return; }
    if (!this.power) return;
    const ok = () => j.id !== undefined && this.emit({ t: 'ok', id: j.id });
    const err = (msg) => this.emit({ t: 'err', id: j.id, msg });
    switch (j.t) {
      case 'hello': this.lastStatus = ''; this.emit({ t: 'hello', v: 2, fw: 'kw-sim' }); return;
      case 'ping': return;
      case 'act':
        if (j.code === B.ON) return err('start only on the machine');
        this.action(j.code, j.press !== false); return ok();
      case 'stop': this.action(B.OFF, true); return ok();
      case 'num':
        if (this.on) return err('mode is on');
        { const v = j.raw !== undefined ? j.raw / 1000 : Math.abs(j.value); this.num = { text: String(Math.round(v * 1000) / 1000) }; this.numSync(); }
        return ok();
      case 'prog': return this.prog(j, ok, err);
      case 'progs': {
        const list = [...this.progs].map(([name, g]) => ({ name, size: new TextEncoder().encode(g).length }));
        const used = list.reduce((a, p) => a + p.size, 0);
        return this.emit({ t: 'progs', id: j.id, free: 7_000_000 - used, list });
      }
      case 'progdel':
        if (!this.idle()) return err('ELS is busy');
        return this.progs.delete(j.name) ? ok() : err('no such program');
      case 'czero': this.cZero = this.angle; return ok();
      case 'select': {
        if (this.on) return err('mode is on');
        const names = [...this.progs.keys()].sort();
        const i = names.indexOf(j.name);
        if (i < 0) return err('no such program');
        this.mode = 9; this.progIndex = i; this.setup = 1; return ok();
      }
      case 'guide':
        if (!j.axis) { this.guide = null; return ok(); }
        if (this.on) return err('mode is on');
        if (j.axis === 'x') {
          const target = j.dia !== undefined ? (this.x <= 0 ? -1 : 1) * Math.abs(j.dia) / 2 : j.pos;
          this.guide = { axis: 'x', target };
        } else this.guide = { axis: 'z', target: j.pos };
        this.guideHit = 0; return ok();
      case 'pos':                                                    // this place has this position (X: radius with sign)
        if (this.on || this.num) return err(this.on ? 'mode is on' : 'busy, try again');
        if (!['x', 'z'].includes(j.axis) || typeof j.pos !== 'number') return err('pos: axis x|z and pos');
        this.shiftOrigin(j.axis, j.pos); return ok();
      case 'stopset': {
        if (this.on) return err('mode is on');
        const s = this.stops[j.axis]; if (!s) return err('stopset: axis x|z, side a|b');
        { const k = j.axis === 'z' ? (j.side === 'a' ? 'zl' : 'zr') : j.side === 'a' ? 'xi' : 'xo'; if (j.pos === undefined || j.pos === null) { if (k === 'zl') this.thick = null; this.setStop(k, null); } else { const e = this.tryStop(k, j.pos); if (e) return err(e); } return ok(); }
      }
      case 'setup': {
        if (this.on || this.num) return err(this.on ? 'mode is on' : 'busy, try again');
        if (j.zr !== undefined && j.zl !== undefined && j.zl <= j.zr) return err('end Z must be larger than start Z');
        if (j.xo !== undefined && j.xi !== undefined && Math.abs(j.xo) <= Math.abs(j.xi)) return err('the outer diameter must be larger than the inner one');
        if (Math.abs(j.xo || 0) > MAX_DIA / 2 || Math.abs(j.xi || 0) > MAX_DIA / 2) return err(`the lathe swings ${MAX_DIA} mm at most`);
        this.setup = 0; this.guide = null;
        if (j.mode !== undefined) this.mode = j.mode;
        if (j.pitch !== undefined) this.pitch = j.pitch;
        if (j.aux !== undefined) this.aux = j.aux;
        if (j.cone !== undefined) { if (!(j.cone > 0 && j.cone <= 12)) return err('taper out of range'); this.cone = j.cone; }
        if (j.passes !== undefined) this.passes = j.passes;
        this.starts = j.starts || 1; this.pick = j.pick ?? -1;
        for (const k of ['zr', 'zl', 'xo', 'xi']) if (j[k] !== undefined) { const o = OTHER[k]; if (j[o] === undefined && this.getStop(o) !== null && !pairOk(k, j[k], this.getStop(o))) this.setStop(o, null); this.setStop(k, j[k]); }
        if (typeof j.thick === 'number') { const e = this.tryThick(j.thick); if (e) return err(e); } else if (j.zl !== undefined) this.thick = null;
        return ok();
      }
      case 'kbd': this.kbd = j.capture ? 'pi' : 'els'; return ok();
      case 'ui': this.ui = j.screen === 'classic' ? 'classic' : 'kw'; return ok();
      default: return err('unknown command');
    }
  }

  prog(j, ok, err) {
    if (this.on) { this.upload = null; return err('ELS is busy: upload only while the machine is stopped'); }
    if (!j.part || j.part === 'begin') {
      if (!NAME_RE.test(j.name || '')) return err('name: 2-40 chars a-z 0-9 - _');
      const size = j.part ? j.size : new TextEncoder().encode(j.gcode || '').length;
      if (size < 2) return err('program too short');
      this.upload = { name: j.name, size, text: '' };
      if (j.part === 'begin') return ok();
      j.part = 'end';
    }
    if (!this.upload) return err('no upload in progress');
    if (j.gcode) this.upload.text += j.gcode;
    if (j.part === 'end') {
      const got = new TextEncoder().encode(this.upload.text).length;
      if (got !== this.upload.size) { this.upload = null; return err('incomplete program'); }
      this.progs.set(this.upload.name, this.upload.text); this.upload = null; return ok();
    }
    return ok();
  }

  idle() { return !this.on && !this.paused; }   // same rule as kwIdle() in the firmware

  action(code, press) {
    if (!this.power) return;
    if (MODE_BY_CODE[code] !== undefined) { if (press && !this.on) { this.mode = MODE_BY_CODE[code]; this.setup = 0; } return; }
    if ([B.LEFT, B.RIGHT, B.UP, B.DOWN].includes(code)) {
      if (press) {
        this.held = code; this.guideHit = 0;
        if (this.num && !this.on) { this.jogBy(code, this.num.value); this.num = null; this.held = null; }
      } else if (this.held === code) this.held = null;
      return;
    }
    if (!press) return;
    if (code >= 48 && code <= 57) {      // digit from the keypad: typed number in mm (3 decimals), like the firmware
      if (this.on) return;
      const t = this.num ? this.num.text : '';
      if (/\.\d{3}$/.test(t) || t.replace('.', '').length >= 7) return;
      this.num = { text: (t === '0' ? '' : t) + (code - 48) }; this.numSync();
      return;
    }
    if (code === 301) { this.num = null; return; }                 // KW_NUM_CANCEL
    if (code === 304) { this.guide = null; return; }               // KW_GUIDE_CLEAR
    if (code >= 310) { this.screenAction(code); return; }
    if (code === B.MEASURE && this.num) { this.screenAction(341); return; }   // D while typing = decimal point
    const pos = { x: this.x, z: this.z };
    switch (code) {
      case B.OFF: this.stopAll(); break;
      case B.X: this.shiftOrigin('x', this.num ? -this.num.value : 0); this.num = null; break;
      case B.Z: this.shiftOrigin('z', this.num ? -this.num.value : 0); this.num = null; break;
      case B.DIAMETER: if (this.num) { this.shiftOrigin('x', -this.num.value / 2); this.num = null; } break;
      case B.STEP: this.stepI = (this.stepI + 1) % STEPS.length; break;
      case B.MEASURE: this.measure = (this.measure + 1) % 3; break;
      case B.REVERSE: this.pitch = -this.pitch; break;
      case B.MULTISTART: this.starts = this.starts >= 8 ? 1 : this.starts + 1; break;
      case B.PLUS: case B.MINUS: {
        const d = code === B.PLUS ? 1 : -1;
        if (PASS_MODES.includes(this.mode) && this.setup === 1) this.passes = Math.max(1, this.passes + d);
        else if (this.mode === 9 && this.setup === 1) this.progIndex = Math.max(0, Math.min(this.progs.size - 1, this.progIndex + d));
        else this.pitch = Math.round((this.pitch + d * 0.01) * 1000) / 1000;
        break;
      }
      case B.STOPL: this.toggleStop('z', 0, pos.z); break;
      case B.STOPR: this.toggleStop('z', 1, pos.z); break;
      case B.STOPU: this.toggleStop('x', 0, pos.x); break;
      case B.STOPD: this.toggleStop('x', 1, pos.x); break;
      case B.X_ENA: this.ena.x = !this.ena.x; break;
      case B.Z_ENA: this.ena.z = !this.ena.z; break;
      case B.BACKSPACE: if (this.num) { const t = this.num.text.slice(0, -1); if (t) { this.num = { text: t }; this.numSync(); } else this.num = null; } break;
      default: break;
    }
    if (this.num && [B.PLUS, B.MINUS].includes(code)) this.num = null;
  }

  numSync() { const v = parseFloat(this.num.text) || 0; this.num.value = v; this.num.raw = Number(this.num.text.replace('.', '')) || 0; }

  say(t) { this.note = { text: t, until: performance.now() + 5000 }; }
  // a size typed or taken from the tool position, with the checks of kwTryStop()
  // TAPER: the Ø of the far end was given, so end Z follows from the angle, start Z and the other Ø (kwThickFollow in kw_glue.h)
  thickFollow() {
    if (this.thick === null || this.on) return;
    if (this.mode !== 3) { this.thick = null; return; }
    const [zs, , , xe] = cycleFields(3, 1, this.aux).map((k) => this.getStop(k)); if (zs === null || xe === null) return;
    const len = taperLen(2 * Math.abs(xe), this.thick, this.cone, this.aux);
    if (!len || zs + len > 600) { this.thick = null; this.setStop('zl', null); this.say(len ? 'The taper is longer than the lathe' : this.aux ? 'thick end Ø: more than thin end Ø' : 'narrow end Ø: less than wide end Ø'); } else this.setStop('zl', r4(zs + len));
  }
  tryThick(d) {
    const [zs, , xs, xe] = cycleFields(3, 1, this.aux).map((k) => this.getStop(k)), a = this.aux, thin = 2 * Math.abs(xe), bar = 2 * Math.abs(xs);
    const no = (t) => { this.say(t); return t; };
    if (zs === null || xe === null) return no(a ? 'Set the thin end Ø first' : 'Set the wide end Ø first');
    if (d === null) { if (xs === null) return no('Set the Ø first'); d = bar; }
    if (a ? d <= thin : d >= thin) return no(a ? 'thick end Ø: more than thin end Ø' : 'narrow end Ø: less than wide end Ø');
    if (xs !== null && (a ? d > bar : d < bar)) return no(a ? 'thick end Ø: more than the bar has' : 'narrow end Ø: the hole is larger');
    this.thick = d; this.thickFollow(); return null;
  }

  tryStop(k, v) {
    if (k === 'zl') this.thick = null;
    const N = passMode(this.mode) ? FIELD_NAMES(this.mode, this.pitch, this.aux) : { zr: 'start Z', zl: 'end Z', xo: 'start Ø', xi: 'end Ø' };
    const c = checkSize(k, v, (q) => this.getStop(q), this.mode, this.pitch, this.aux, (q) => N[q]);
    if (c && c.error) { this.say(c.error); return c.error; }
    if (c && c.clear) this.setStop(c.clear, null);
    this.setStop(k, v); return null;
  }

  // stops by name: zr / zl / xo / xi
  setStop(k, v) { this.stops[k[0]][k === 'zl' || k === 'xi' ? 0 : 1] = v; }
  getStop(k) { return this.stops[k[0]][k === 'zl' || k === 'xi' ? 0 : 1]; }

  // actions of the KW Nextion screens (codes from h5/kw_ui.h), same meaning as in kw_glue.h
  screenAction(code) {
    if (!this.power) return;
    const F = ['', 'zr', 'zl', 'xo', 'xi'];
    if (code === 341) { if (this.on) return; if (!this.num) this.num = { text: '0.' }; else if (!this.num.text.includes('.')) this.num.text += '.'; this.numSync(); return; }
    if (code >= 400 && code < 600) { this.applyPick((code - 400) % 100, code >= 500); return; }
    if (this.on) return;
    this.setup = 0;
    if (code >= 600) { this.mode = 9; this.progIndex = Math.min(code - 600, this.progs.size - 1); this.setup = 0; return; }
    if (code === 347) { if (this.num) { const v = this.num.value; this.num = null; this.shiftOrigin('z', v); } return; }
    if (code === 346) {                                              // before the thread: the bar or the hole on size
      const p = PICKS[this.pick]; if (!p || !p.dia) return;
      this.mode = 4; this.pitch = 0.1; this.starts = 1; this.passes = 3; this.setStop(this.aux ? 'xo' : 'xi', null); this.setStop(this.aux ? 'xi' : 'xo', -prepDia(p, this.aux) / 2); return;
    }
    if (code >= 350) {                                               // TAPER: typed half angle / full angle / 1 : n, or a ready one
      const v = this.num ? this.num.value : 0; this.num = null;
      const q = code >= 360 ? TAPERS[code - 360].ratio : !(v > 0) ? 0 : code === 350 ? ratioOf.half(v) : code === 351 ? ratioOf.full(v) : ratioOf.n(v);
      if (q > 0 && q <= 12) { this.cone = q; this.mode = 3; }
      return;
    }
    if (code === 340) { this.aux = !this.aux; if (this.mode === 7 && this.pick >= 0) this.threadSizes(PICKS[this.pick]); return; }
    if (code >= 330) { if (code === 339) code = 332; if (code === 330 || code === 332) this.thick = null; for (const k of F.slice(1)) if (code === 330 || k === F[code - 330]) this.setStop(k, null); return; }
    const f = code % 10, typed = code < 320, n = this.num;
    if (typed) this.num = null;
    if (typed && !n) return;
    if (f === 5) { if (n && n.value >= 1) this.passes = Math.min(999, Math.round(n.value)); return; }
    if (f === 6) { if (n && n.value > 0 && n.value <= 25.4) { this.pitch = n.value * (this.pitch < 0 ? -1 : 1); if (this.mode === 7) this.pick = -1; } return; }
    if (f === 7) { const r = cycleFields(this.mode, this.pitch, this.aux); this.tryStop(r[0], this.z); this.tryStop(r[2], this.x); return; }
    if (f === 9) { this.tryThick(typed ? n.value : null); return; }
    const k = F[f]; if (!k) return;
    this.tryStop(k, typed ? (k[0] === 'z' ? n.value : -n.value / 2) : this[k[0]]);
  }
  applyPick(i, left) {
    const p = PICKS[i]; if (!p) return;
    if (!p.dia) { if (this.on && this.mode === 7) return; if (this.mode === 7) this.mode = 4; this.pitch = p.pitch * (this.pitch < 0 ? -1 : 1); return; }
    if (this.on) return;
    this.mode = 7; this.pitch = left ? -p.pitch : p.pitch; this.starts = 1; this.setup = 0; this.pick = i; this.threadSizes(p);
  }
  threadSizes(p) { this.setStop('xo', -p.dia / 2); this.setStop('xi', -(this.aux ? rootDia(p) : boreDia(p)) / 2); this.passes = threadPasses(p); }

  // the pass cycles (TURN, FACE, CUT, THREAD) as moves between the stops, like modeTurn() / modeCut()
  cycleGcode() {
    const [zs, ze, xs, xe] = cycleFields(this.mode, this.pitch, this.aux).map((k) => this.getStop(k));
    const f = Math.abs(this.pitch), n = this.passes, out = ['G95 G90'], sgn = Math.sign(xe - xs) || 1, safe = 0.5;
    if (this.mode === 6) {
      out.push(`G0 X${xs}`);
      for (let i = 1; i <= n; i++) out.push(`(PASS ${i})`, `G1 X${xs + (xe - xs) * i / n} F${f}`, `G0 X${xs}`);
    } else if (this.mode === 5) {
      const dz = Math.sign(ze - zs) || 1;
      out.push(`G0 X${xs}`, `G0 Z${zs}`);
      for (let i = 1; i <= n; i++) { const z = zs + (ze - zs) * i / n; out.push(`(PASS ${i})`, `G0 Z${z}`, `G1 X${xe} F${f}`, `G0 Z${z - dz * safe}`, `G0 X${xs}`); }
    } else if (this.mode === 3) {
      out.push(`G0 X${xs}`, `G0 Z${zs}`);
      for (let i = 1; i <= n; i++) {
        const x = xe - (xe - xs) * (1 - i / n), e = taperEnd(zs, ze, xs, x, this.cone, this.aux);
        out.push(`(PASS ${i})`, `G0 X${x}`, `G1 X${e.x} Z${e.z} F${f}`, `G0 X${xs - sgn * safe}`, `G0 Z${zs}`);
      }
    } else {
      out.push(`G0 X${xs}`, `G0 Z${zs}`);
      for (let i = 1; i <= n; i++) {
        const k = 1 - i / n, x = xe - (xe - xs) * (this.mode === 7 ? k * k : k);
        out.push(`(PASS ${i})`, `G0 X${x}`, `${this.mode === 7 ? 'G32' : 'G1'} Z${ze} F${f}`, `G0 X${(this.mode === 7 ? xs : x) - sgn * safe}`, `G0 Z${zs}`);
      }
    }
    return out.join('\n');
  }

  toggleStop(ax, i, p) { const s = this.stops[ax]; s[i] = s[i] === null ? (this.num ? p + (i === 0 ? 1 : -1) * this.num.value : p) : null; this.num = null; }

  shiftOrigin(ax, newPos) {
    // zeroing moves the displayed origin: stops and guide keep their physical place
    const d = this[ax] - newPos;
    this[ax] = newPos;
    for (let i = 0; i < 2; i++) if (this.stops[ax][i] !== null) this.stops[ax][i] -= d;
    if (this.guide && this.guide.axis === ax) this.guide.target -= d;
  }

  jogBy(code, dist) {
    const ax = code === B.LEFT || code === B.RIGHT ? 'z' : 'x';
    const sign = code === B.LEFT || code === B.UP ? 1 : -1;
    this.moveTo = { [ax]: this[ax] + sign * dist };
  }

  // START from the machine panel
  start() {
    if (!this.power) return;
    if (this.estop) return;
    if (this.run && this.pausing) { this.pausing = false; return; }
    if (this.run && this.paused) { if ((this.run.cycle || this.needsSpindle()) && !this.spRun) return; this.paused = false; this.pauseMsg = ''; return; }
    if (this.mode === 9) {
      if (this.on) return;
      if (this.setup < LAST_SETUP[9]) { this.setup = this.progs.size ? 2 : 0; return; }
      const names = [...this.progs.keys()].sort();
      const name = names[this.progIndex];
      if (!name) return;
      this.on = true; this.setup = 0; this.run = new GRun(this.progs.get(name), name); this.guide = null;
      return;
    }
    if (this.num) {   // # on the keypad: the number goes where the screen is asking for it
      const f = this.fieldFor ? this.fieldFor() : 0;
      if (f) { this.screenAction(310 + f); return; }
    }
    const last = LAST_SETUP[this.mode] || 0;
    if (passMode(this.mode)) {
      const need = this.mode === 6 ? ['xo', 'xi'] : ['zr', 'zl', 'xo', 'xi'];
      if (need.some((k) => this.getStop(k) === null)) return;       // beep: sizes missing
      if (!this.on && !this.spRun) return;                          // beep: the screen says what the spindle needs
      if (!this.on && this.setup < last) { this.setup = last; return; }   // first START shows the approach, second one runs
      if (this.on) return;
      this.on = true; this.setup = 0; this.op = 0; this.guide = null;
      this.run = new GRun(this.cycleGcode(), 'cycle'); this.run.cycle = true;
      return;
    }
    if (this.num) { this.pitch = this.num.value * (this.pitch < 0 ? -1 : 1); this.num = null; return; }
    if (!this.on && this.setup < last) { this.setup++; return; }
    this.on = true; this.setup = 0; this.op = 1;
  }

  stopAll() {
    this.on = false; this.run = null; this.paused = false; this.pausing = false; this.pauseMsg = ''; this.setup = 0; this.held = null; this.moveTo = null;
    this.spProgEnd(); this.live = false;
  }

  // ---------------------------------------------------------------- physics
  clampMove(ax, cur, nxt, sign) {
    const [a, b] = this.stops[ax];
    if (a !== null && nxt > a) nxt = Math.max(cur, a);
    if (b !== null && nxt < b) nxt = Math.min(cur, b);
    if (this.guide && this.guide.axis === ax && !this.on) {
      const t = this.guide.target;
      if (this.guideHit === sign) return cur;
      if ((cur < t && t <= nxt) || (cur > t && t >= nxt)) { this.guideHit = sign; return t; }
    }
    return nxt;
  }

  tick() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.t) / 1000); this.t = now;
    if (!this.estop && this.power) {
      // manual jog
      if (this.held && !this.on) {
        const ax = this.held === B.LEFT || this.held === B.RIGHT ? 'z' : 'x';
        const sign = this.held === B.LEFT || this.held === B.UP ? 1 : -1;
        if (this.ena[ax]) this[ax] = this.clampMove(ax, this[ax], this[ax] + sign * JOG_MM_S * dt, sign);
      } else if (this.moveTo && !this.on) {
        for (const ax of Object.keys(this.moveTo)) {
          const t = this.moveTo[ax], d = t - this[ax], sign = Math.sign(d);
          const nxt = Math.abs(d) < JOG_MM_S * dt ? t : this[ax] + sign * JOG_MM_S * dt;
          const c = this.clampMove(ax, this[ax], nxt, sign);
          if (c === this[ax] || c === t) delete this.moveTo[ax];
          this[ax] = c;
        }
        if (!Object.keys(this.moveTo).length) this.moveTo = null;
      }
      if (this.run) this.runTick(dt * this.speed);
      else if (this.on && [0, 1].includes(this.mode)) {           // FEED, FEED X: the axis follows the spindle
        const d = this.rpm / 60 * dt * this.speed * this.pitch, k = this.mode === 1 ? 'x' : 'z';
        if (d) this[k] = this.clampMove(k, this[k], this[k] + d, Math.sign(d));
      }
    }
    // a thread pitch must not stay as the feed of the next mode
    if (this.wasMode === 7 && this.mode !== 7 && Math.abs(this.pitch) > 0.5) this.pitch = (this.lastFeed || 0.1) * Math.sign(this.pitch);
    if (this.mode !== 7) this.lastFeed = Math.abs(this.pitch);
    this.wasMode = this.mode;
    this.thickFollow();
    this.spindleTick(dt);
    // spindle stopped by hand during a program: hold the feed until RESET (spindle) and START (program)
    if (!this.spRun && this.needsSpindle() && !this.paused) { this.paused = true; this.pauseMsg = 'Spindle stopped'; }
    this.status();
  }

  inProgram() { return !!(this.run && !this.run.cycle); }          // a G-code program, running or paused
  spProgEnd() { if (this.sp.off) this.spRun = false; Object.assign(this.sp, { prog: null, css: 0, cap: 0, off: false }); }   // after M5 only RESET runs it again
  // the program needs a turning spindle: feed per revolution or an S word; not after M5 (live tool, C axis, last retract)
  needsSpindle() { return this.inProgram() && !this.sp.off && !this.live && !!(this.run.perRev || this.sp.prog || this.sp.css); }
  axesWait() { return this.needsSpindle() && Math.abs(this.rpm) < 30; }

  spindleTick(dt) {
    const s = this.sp;
    const k = this.kn, pot = this.pot, inProg = this.inProgram(), hasS = !!(s.prog || s.css > 0);
    let progRpm = s.prog || 0;
    if (s.css > 0) progRpm = Math.min(1000 * s.css / (Math.PI * Math.max(2 * Math.abs(this.x), 5)), s.cap || MAX_RPM, MAX_RPM);
    let cmd, ov = 1;
    const frozen = now() < s.frozenUntil;
    if (!this.spAuto) { cmd = progRpm || MAX_RPM * pot; k.was = k.rel = false; k.last = cmd; }   // the program can only recommend
    else if (inProg) {        // knob = override of speed AND feed, its position at program start is 100 %
      if (!k.was) { k.anchor = pot; k.base = 1; k.rel = false; k.rpm0 = k.last; k.lastOv = 1; k.frozen = false; }
      if (k.frozen && !frozen) { k.anchor = pot; k.base = k.lastOv; }
      ov = pot >= k.anchor ? (k.anchor >= 0.999 ? k.base : k.base + (1.5 - k.base) * (pot - k.anchor) / (1 - k.anchor))
        : (k.anchor <= 0.001 ? k.base : k.base - (k.base - 0.5) * (k.anchor - pot) / k.anchor);
      if (frozen) ov = k.lastOv;
      k.frozen = frozen; k.was = true; k.lastOv = ov;
      cmd = hasS ? progRpm * ov : k.rpm0 > 0 ? k.rpm0 * ov : MAX_RPM * pot * pot;
      k.last = cmd;
      if (s.off) cmd = 0;
    } else {
      if (k.was) { k.was = false; k.rel = true; k.anchor = pot; k.rpm0 = k.last; }     // program over: no jump, the knob goes on from here
      if (k.rel) {
        cmd = pot >= k.anchor ? (k.anchor >= 0.999 ? k.rpm0 : k.rpm0 + (MAX_RPM - k.rpm0) * (pot - k.anchor) / (1 - k.anchor)) : k.rpm0 * pot / k.anchor;
        if (pot <= 0.005 || pot >= 0.995) k.rel = false;
      } else cmd = MAX_RPM * pot * pot;
      if (cmd < 0.01 * MAX_RPM) cmd = 0;
      k.last = cmd;
    }
    this.ov = ov;
    this.spCmd = Math.round(Math.min(cmd, MAX_RPM)); this.spOv = Math.round(ov * 100);
    if (this.estop) { this.spRun = false; this.spJog = 0; }
    let target = !this.spRun ? 0 : !this.spAuto ? (!this.estop ? MAX_RPM * this.pot * Math.sign(this.spinSwitch) : 0) : !this.power ? 0 : this.live || this.spinSwitch === 0 || this.estop || this.spLock ? 0 : this.spCmd * Math.sign(this.spinSwitch);
    if (this.spAuto && this.power && this.spJog && !this.on && !this.estop && !this.spLock && target === 0) target = 30 * this.spJog;   // JOG: slow turn while held
    const a = 4000 * dt;
    this.rpm += Math.max(-a, Math.min(a, target - this.rpm));
    if (Math.abs(this.rpm) < 1 && target === 0) this.rpm = 0;
    this.angle = ((this.angle + this.rpm * 6 * dt) % 360 + 360) % 360;
    this.turns += Math.abs(this.rpm) / 60 * dt;
    if (this.cTarget !== undefined) {
      const d = this.cTarget - this.c, step = C_DEG_S * dt;
      this.c = Math.abs(d) <= step ? this.cTarget : this.c + Math.sign(d) * step;
      this.angle = ((this.cZero + this.c) % 360 + 360) % 360;
      if (this.c === this.cTarget) this.cTarget = undefined;
    }
  }

  runTick(dt) {
    const r = this.run;
    if (this.paused) return;
    let budget = dt;
    while (budget > 0 && this.run) {
      if (!r.move) {
        const cmd = r.held || r.next(); r.held = null;
        if (cmd && cmd.pass) { if (this.pausing) { this.pausing = false; this.paused = true; this.pauseMsg = `after pass ${this.op}`; r.held = cmd; return; } this.op = cmd.pass; continue; }
        if (!cmd) { this.on = false; this.run = null; this.spProgEnd(); return; }
        this.applyCmd(cmd);
        if (this.paused || !r.move) { if (this.paused) return; continue; }
      }
      if (this.axesWait()) return;
      const m = r.move;
      if (m.kind === 'C') { this.cTarget = m.c; if (Math.abs(this.c - m.c) < 1e-6) r.move = null; return; }
      let speed;
      if (m.rapid) speed = RAPID_MM_S;
      else if (m.perRev || m.thread) speed = Math.abs(this.rpm) / 60 * m.f;     // per revolution: follows the spindle by itself
      else speed = m.f / 60 * this.ov;                                          // mm/min: the same knob scales it
      const dx = m.x - this.x, dz = m.z - this.z, dist = Math.hypot(dx, dz);
      const step = speed * budget;
      if (step >= dist) { this.x = m.x; this.z = m.z; budget -= dist / (speed || 1); r.move = null; }
      else { this.x += dx / dist * step; this.z += dz / dist * step; budget = 0; }
    }
  }

  applyCmd(c) {
    const r = this.run;
    if (c.live !== undefined) this.live = c.live;
    if (c.pause) { this.paused = true; this.pauseMsg = c.pause; return; }
    if (c.s !== undefined && !c.css) { this.sp.prog = c.s; }
    if (c.css) { this.sp.css = c.s; }
    if (c.g97) this.sp.css = 0;
    if (c.cap !== undefined) this.sp.cap = c.cap;
    if (c.m3) this.sp.off = false;
    if (c.m5) { this.sp.prog = null; this.sp.css = 0; this.sp.off = true; }
    if (c.thread) this.sp.frozenUntil = now() + 1500;
    if (c.feedMode !== undefined) r.perRev = c.feedMode;
    if (c.c !== undefined) { r.move = { kind: 'C', c: c.c }; return; }
    if (c.x !== undefined || c.z !== undefined) {
      r.move = { x: c.x ?? this.x, z: c.z ?? this.z, rapid: c.rapid, f: c.f ?? r.f, perRev: r.perRev, thread: c.thread };
    }
  }

  // ---------------------------------------------------------------- status
  prompt() {
    if (this.note && performance.now() < this.note.until && !this.estop) return { text: this.note.text, kind: 2 };
    if (this.estop) return { text: 'Release E-STOP, press RESET', kind: 3 };
    if (this.num) return { text: this.num.text, kind: 0 };
    const names9 = [...this.progs.keys()];
    if (this.mode === 9) {
      if (this.paused && this.needsSpindle() && !this.spRun) return { text: this.spinHint(), kind: 1 };
      if (this.paused && this.pauseMsg === 'Spindle stopped') return { text: 'Paused: START = continue', kind: 1 };
      if (this.paused) return { text: `Pause: ${this.pauseMsg}. START = continue`, kind: 1 };
      if (this.on) {
        if (this.axesWait()) return { text: 'Waiting for the spindle', kind: 1 };
        if (!this.spAuto && this.sp.prog && Math.abs(Math.abs(this.rpm) - this.spCmd) > 0.15 * this.spCmd) return { text: `Set speed ~${this.spCmd} (now ${Math.round(Math.abs(this.rpm))})`, kind: 2 };
        return { text: this.run ? this.run.cmd : '', kind: 0 };
      }
      if (this.setup === 1) {
        const names = [...this.progs.keys()].sort();
        return names.length ? { text: `${names[this.progIndex]} (${this.progIndex + 1} of ${names.length})`, kind: 1 } : { text: 'No programs yet', kind: 2 };
      }
      if (this.setup === 2) return Math.abs(this.rpm) < 5 && this.live === false ? { text: this.spinHint(), kind: 2 } : { text: 'Checked: run it?', kind: 1 };
      return names9.length ? { text: 'Ready', kind: 0 } : { text: 'No programs yet', kind: 2 };
    }
    if (PASS_MODES.includes(this.mode)) {
      if (!this.on && this.setup && !this.spRun) return { text: this.spinHint(), kind: 2 };
      if (this.on && this.paused) return { text: this.spRun ? `Paused ${this.pauseMsg}: START = continue` : this.spinHint(), kind: 1 };
      if (this.on && this.pausing) return { text: 'Pausing after this pass', kind: 1 };
      if (this.on) return { text: `Pass ${this.op} of ${this.passes * this.starts}`, kind: 0 };
      if (this.setup) {
        const [zs, , xs] = cycleFields(this.mode, this.pitch, this.aux).map((k) => this.getStop(k));
        const dz = this.mode === 6 || zs === null ? 0 : zs - this.z, dx = xs === null ? 0 : xs - this.x;
        return { text: `Approach${Math.abs(dz) > 0.004 ? ` Z${dz.toFixed(2)}` : ''}${Math.abs(dx) > 0.004 ? ` X${dx.toFixed(2)}` : ''}, start?`, kind: 1 };
      }
      if (this.stops.x[0] === null || this.stops.x[1] === null || (this.mode !== 6 && (this.stops.z[0] === null || this.stops.z[1] === null))) return this.guide ? { text: 'Drive to the target', kind: 4 } : { text: 'Set the sizes', kind: 2 };
      if (!this.spRun) return { text: this.spinHint(), kind: 2 };
      return { text: 'Ready', kind: 0 };
    }
    return { text: '', kind: 0 };
  }

  status() {
    const ax = (a) => ({ pos: r4(this[a]), act: true, ena: this.ena[a], stopA: this.stops[a][0], stopB: this.stops[a][1], scale: null });
    const p = this.prompt();
    const names = [...this.progs.keys()].sort();
    const st = {
      t: 'st', on: this.on, sync: 0, mode: this.mode, modeName: MODE_NAMES[this.mode], measure: this.measure,
      pitch: this.pitch, starts: this.starts, step: STEPS[this.stepI], rpm: Math.round(Math.abs(this.rpm)),
      angle: r2(this.angle), turns: r2(this.turns), x: ax('x'), z: ax('z'), y: null,
      setup: this.setup, lastSetup: LAST_SETUP[this.mode] || 0, passes: this.passes, pick: this.pick, op: this.op, aux: this.aux, cone: Math.round(this.cone * 1e5) / 1e5, ...(this.thick !== null ? { thick: r4(this.thick) } : {}),
      num: { active: !!this.num, raw: this.num ? this.num.raw : 0, value: this.num ? this.num.value : 0, text: this.num ? this.num.text : '' },
      promptKind: this.kbd === 'pi' ? 4 : p.kind, ctx: this.mode === 9 ? 4 : 0, prompt: p.text,
      gc: this.mode === 9 ? { index: this.progIndex, count: names.length, progress: this.run ? r3(this.run.progress()) : 0,
        prog: this.run ? this.run.name : (names[this.progIndex] || ''), cmd: this.run ? this.run.cmd : '' } : null,
      guide: this.guide ? { axis: this.guide.axis, target: r4(this.guide.target), dist: r4(this.guide.target - this[this.guide.axis]) } : null,
      c: r2(((this.angle - this.cZero) % 360 + 360) % 360), hold: this.on ? (this.paused ? 2 : this.pausing ? 1 : 0) : 0, paused: this.paused, idle: this.idle(),
      sp: { auto: this.spAuto, wait: this.spinWaiting(), cmd: this.spCmd || 0, ov: this.spOv || 100, prog: !!(this.sp.prog || this.sp.css), run: this.inProgram(), perm: this.perm, frozen: now() < this.sp.frozenUntil,
        rel: this.kn.rel, ctl: this.spAuto, css: this.sp.css, cap: this.sp.cap, max: MAX_RPM },
      kbd: this.kbd, estop: this.estop, ui: this.ui, fw: 'kw-sim', ip: 'demo',
      // simulator extras (not sent by the firmware): for the mockup
      sim: { power: this.power, pot: this.pot, sw: this.spinSwitch, live: this.live, cAxis: r2(this.c), lock: !!this.spLock, progs: names },
    };
    const key = JSON.stringify(st), t = performance.now();
    if (key === this.lastStatus && t - (this.sentAt || 0) < 1000) return;   // at least once a second, like the firmware
    this.lastStatus = key; this.sentAt = t;
    st.seq = ++this.seq;
    this.emit(st);
  }
}

// G-code runner for the subset the firmware executes (what gen.js and cam.js produce).
class GRun {
  constructor(text, name) {
    this.lines = text.split('\n'); this.i = 0; this.name = name; this.cmd = '';
    this.perRev = false; this.f = 100; this.modal = 0; this.move = null;
  }
  progress() { return this.i / Math.max(1, this.lines.length); }
  next() {
    while (this.i < this.lines.length) {
      const raw = this.lines[this.i++];
      let line = raw.replace(/;.*$/, '').trim();
      const comment = (line.match(/\(([^)]*)\)/) || [])[1] || '';
      line = line.replace(/\([^)]*\)/g, '').trim().toUpperCase();
      const ps = comment.match(/^PASS (\d+)$/); if (ps) return { pass: Number(ps[1]) };
      if (!line) continue;
      this.cmd = line.slice(0, 40);
      const w = {};
      for (const m of line.matchAll(/([A-Z])\s*(-?[\d.]+)/g)) {
        if (m[1] === 'G' || m[1] === 'M') (w[m[1]] = w[m[1]] || []).push(Number(m[2]));
        else w[m[1]] = Number(m[2]);
      }
      const c = {};
      for (const g of w.G || []) {
        if (g === 0 || g === 1 || g === 32) this.modal = g;
        if (g === 94) c.feedMode = false;
        if (g === 95) c.feedMode = true;
        if (g === 96) c.css = true;
        if (g === 97) c.g97 = true;
        if (g === 50 && w.S !== undefined) { c.cap = w.S; delete w.S; }
      }
      for (const m of w.M || []) {
        if (m === 0 || m === 1) c.pause = comment || 'M0';
        if (m === 5) c.m5 = true;
        if (m === 3 || m === 4) c.m3 = true;
        if (m === 2 || m === 30) return null;
      }
      if (/LIVE TOOL (AXIAL|RADIAL)/i.test(comment)) c.live = true;
      if (/LIVE TOOL DONE/i.test(comment)) c.live = false;
      if (w.S !== undefined) c.s = w.S;
      if (w.F !== undefined) { this.f = w.F; c.f = w.F; }
      if (w.Y !== undefined) c.c = w.Y;
      if (w.X !== undefined || w.Z !== undefined) {
        c.x = w.X; c.z = w.Z; c.rapid = this.modal === 0; c.thread = this.modal === 32;
        if (c.thread) c.f = w.F ?? this.f;
      }
      return c;
    }
    return null;
  }
}

const FIELD_NAMES = (mode, pitch, aux) => {
  const n = { 3: ['start Z', 'end Z', aux ? 'bar Ø' : 'hole Ø', aux ? 'thin end Ø' : 'wide end Ø'], 4: ['start Z', 'end Z', 'start Ø', 'final Ø'], 5: ['start Z', 'final Z', 'start Ø', 'end Ø'], 6: ['start Z', 'end Z', 'start Ø', 'bottom Ø'], 7: aux ? ['start Z', 'thread end Z', 'outside Ø', 'root Ø'] : ['start Z', 'thread end Z', 'bore Ø', 'thread Ø'] }[mode] || ['start Z', 'end Z', 'start Ø', 'end Ø'];
  return Object.fromEntries(cycleFields(mode, pitch, aux).map((k, i) => [k, n[i]]));
};
const now = () => performance.now();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000, r4 = (v) => Math.round(v * 10000) / 10000;
