// In-browser H5 simulator: protocol v2 (kw/docs/interfejs.md) without a lathe.
// Used by the app's demo mode and by the interactive mockup. It imitates the firmware closely enough to try the UI:
// jogging with stops and guide targets, zeroing, modes, number entry, programs in "flash", running a program with M0
// pauses (START comes from the simulated machine panel only), the spindle pot with program override, and the C axis.

export const B = {
  LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, STOPL: 65, STOPR: 68, STOPU: 87, STOPD: 83,
  MULTISTART: 84, STEP: 64, MEASURE: 77, REVERSE: 82, DIAMETER: 79, BACKSPACE: 28, X: 88, Z: 90, X_ENA: 67, Z_ENA: 81,
  MODE_GEARS: 97, MODE_TURN: 98, MODE_FACE: 99, MODE_CONE: 100, MODE_CUT: 101, MODE_THREAD: 102, MODE_ASYNC: 103,
  MODE_ELLIPSE: 104, MODE_GCODE: 105, MODE_Y: 106, MODE_JOYSTICK: 108, MODE_XGEAR: 109, MODE_SLOT: 110,
};
export const MODE_BY_CODE = { 97: 0, 109: 1, 103: 2, 100: 3, 98: 4, 99: 5, 101: 6, 102: 7, 104: 8, 105: 9, 106: 10, 108: 11, 110: 12 };
export const MODE_NAMES = ['FEED', 'FEED X', 'ASYNC', 'TAPER', 'TURN', 'FACE', 'CUT', 'THREAD', 'ELLIPSE', 'PROGRAM', 'Y AXIS', 'JOYSTICK', 'SLOT'];
const PASS_MODES = [4, 5, 6, 7, 8, 12];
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
    this.num = null; this.setup = 0; this.passes = 3; this.op = 0; this.aux = true;
    this.kbd = 'els'; this.ui = 'kw'; this.estop = 0; this.seq = 0;
    this.progs = new Map(opts.programs || []); this.progIndex = 0; this.upload = null;
    this.run = null; this.paused = false; this.pauseMsg = '';
    // spindle: pot 0..1, F/0/R switch, program override anchored at takeover
    this.pot = 0.45; this.spinSwitch = 1; this.sp = { prog: null, css: 0, cap: 0, base: null, frozenUntil: 0 };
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
    const map = { '*': B.BACKSPACE, '#': B.ON, A: B.STEP, B: B.REVERSE, C: B.DIAMETER, D: B.MEASURE };
    if (/^[0-9]$/.test(k)) this.panel(48 + +k); else if (map[k]) this.panel(map[k]);
  }
  feedHold() { if (this.run && !this.paused) { this.paused = true; this.pauseMsg = 'Feed hold'; } }
  setSpindleJog(on) { this.spJog = on; }
  setSpindleLock(on) { this.spLock = on; }
  setPot(v) { this.pot = Math.max(0, Math.min(1, v)); }
  setSpindleSwitch(v) { this.spinSwitch = v; }
  setEstop(on) { this.estop = on ? 1 : 0; if (on) this.stopAll(); }

  // ---------------------------------------------------------------- protocol
  send(text) {
    let j;
    try { j = JSON.parse(text); } catch { return; }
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
        this.num = j.raw !== undefined ? { raw: Math.round(j.raw), value: j.raw } : { raw: Math.round(Math.abs(j.value) * 1000), value: Math.abs(j.value) };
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
      case 'stopset': {
        if (this.on) return err('mode is on');
        const s = this.stops[j.axis]; if (!s) return err('stopset: axis x|z, side a|b');
        s[j.side === 'a' ? 0 : 1] = j.pos === undefined || j.pos === null ? null : j.pos; return ok();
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
      const raw = (this.num ? this.num.raw : 0) * 10 + (code - 48);
      if (raw < 1e8) this.num = { raw, value: raw / 1000 };
      return;
    }
    if (code === 301) { this.num = null; return; }                 // KW_NUM_CANCEL
    if (code === 304) { this.guide = null; return; }               // KW_GUIDE_CLEAR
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
      case B.BACKSPACE: if (this.num) { const r = Math.floor(this.num.raw / 10); this.num = r ? { raw: r, value: r / 1000 } : null; } break;
      default: break;
    }
    if (this.num && [B.PLUS, B.MINUS].includes(code)) this.num = null;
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
    if (this.estop) return;
    if (this.mode === 9) {
      if (this.run && this.paused) { this.paused = false; this.pauseMsg = ''; return; }
      if (this.on) return;
      if (this.setup < LAST_SETUP[9]) { this.setup++; if (this.setup === 1 && !this.progs.size) this.setup = 0; return; }
      const names = [...this.progs.keys()].sort();
      const name = names[this.progIndex];
      if (!name) return;
      this.on = true; this.setup = 0; this.run = new GRun(this.progs.get(name), name); this.guide = null;
      return;
    }
    const last = LAST_SETUP[this.mode] || 0;
    if (!this.on && this.setup < last) {
      if (this.setup === 1 && this.num && PASS_MODES.includes(this.mode)) { this.passes = this.num.raw; this.num = null; }
      this.setup++; return;
    }
    this.on = true; this.setup = 0; this.op = 1;
  }

  stopAll() {
    this.on = false; this.run = null; this.paused = false; this.pauseMsg = ''; this.setup = 0; this.held = null; this.moveTo = null;
    this.sp.prog = null; this.sp.css = 0; this.sp.base = null; this.live = false;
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
    if (!this.estop) {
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
    }
    this.spindleTick(dt);
    this.status();
  }

  spindleTick(dt) {
    const s = this.sp;
    const potRpm = this.pot < 0.01 ? 0 : MAX_RPM * this.pot * this.pot;
    let cmd = potRpm, ov = 1;
    let progRpm = s.prog;
    if (s.css > 0) {
      const dia = Math.max(2 * Math.abs(this.x), 5);
      progRpm = Math.min(1000 * s.css / (Math.PI * dia), s.cap || MAX_RPM, MAX_RPM);
    }
    if (progRpm) {
      if (s.base === null) s.base = this.pot;
      const b = Math.min(0.98, Math.max(0.02, s.base));
      ov = this.pot >= b ? 1 + 0.5 * (this.pot - b) / (1 - b) : 1 - 0.5 * (b - this.pot) / b;
      if (now() < s.frozenUntil) ov = s.frozenOv ?? ov; else s.frozenOv = ov;
      cmd = progRpm * ov;
    }
    this.spCmd = Math.round(Math.min(cmd, MAX_RPM)); this.spOv = Math.round(ov * 100);
    let target = this.live || this.spinSwitch === 0 || this.estop || this.spLock ? 0 : this.spCmd * Math.sign(this.spinSwitch);
    if (this.spJog && !this.on && !this.estop && !this.spLock && target === 0) target = 30;   // JOG: slow turn while held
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
        const cmd = r.next();
        if (!cmd) { this.on = false; this.run = null; this.sp.prog = null; this.sp.css = 0; this.sp.base = null; return; }
        this.applyCmd(cmd);
        if (this.paused || !r.move) { if (this.paused) return; continue; }
      }
      const m = r.move;
      if (m.kind === 'C') { this.cTarget = m.c; if (Math.abs(this.c - m.c) < 1e-6) r.move = null; return; }
      let speed;
      if (m.rapid) speed = RAPID_MM_S;
      else if (m.perRev) speed = Math.max(1, Math.abs(this.rpm)) / 60 * m.f;
      else speed = m.f / 60;
      if (m.thread) speed = Math.max(1, Math.abs(this.rpm)) / 60 * m.f;
      const dx = m.x - this.x, dz = m.z - this.z, dist = Math.hypot(dx, dz);
      const step = speed * budget;
      if (step >= dist) { this.x = m.x; this.z = m.z; budget -= dist / speed; r.move = null; }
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
    if (c.m5) { this.sp.prog = null; this.sp.css = 0; this.sp.base = null; }
    if (c.thread) this.sp.frozenUntil = now() + 1500;
    if (c.feedMode !== undefined) r.perRev = c.feedMode;
    if (c.c !== undefined) { r.move = { kind: 'C', c: c.c }; return; }
    if (c.x !== undefined || c.z !== undefined) {
      r.move = { x: c.x ?? this.x, z: c.z ?? this.z, rapid: c.rapid, f: c.f ?? r.f, perRev: r.perRev, thread: c.thread };
    }
  }

  // ---------------------------------------------------------------- status
  prompt() {
    if (this.estop) return { text: 'Release the E-stop and press RESET', kind: 3 };
    if (this.num) return { text: `${this.num.value}`, kind: 0 };
    if (this.mode === 9) {
      if (this.paused) return { text: `Pause: ${this.pauseMsg}. START = continue`, kind: 1 };
      if (this.on) {
        if (!this.sp.ctl && this.sp.prog && Math.abs(Math.abs(this.rpm) - this.spCmd) > 0.15 * this.spCmd) return { text: `Set speed ~${this.spCmd} (now ${Math.round(Math.abs(this.rpm))})`, kind: 2 };
        return { text: this.run ? this.run.cmd : '', kind: 0 };
      }
      if (this.setup === 1) {
        const names = [...this.progs.keys()].sort();
        return names.length ? { text: `${names[this.progIndex]} (${this.progIndex + 1} of ${names.length})`, kind: 1 } : { text: 'No programs: send one from the Pi', kind: 2 };
      }
      if (this.setup === 2) return Math.abs(this.rpm) < 5 && this.live === false && this.spinSwitch === 0 ? { text: 'Start the spindle', kind: 2 } : { text: 'Spindle running. Start?', kind: 1 };
      return { text: 'START: select program', kind: 0 };
    }
    if (PASS_MODES.includes(this.mode)) {
      if (this.on) return { text: `Pass ${this.op} of ${this.passes * this.starts}`, kind: 0 };
      if (this.setup === 1) return { text: `${this.passes} passes?`, kind: 1 };
      if (this.setup === 2) return { text: this.aux ? 'External?' : 'Internal?', kind: 1 };
      if (this.setup === 3) return { text: 'Approach ready. Start?', kind: 1 };
      if (this.stops.x[0] === null || this.stops.x[1] === null) return { text: 'Set X and Z stops', kind: 2 };
      return { text: 'START: mode setup', kind: 0 };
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
      setup: this.setup, lastSetup: LAST_SETUP[this.mode] || 0, passes: this.passes, op: this.op, aux: this.aux, cone: 0,
      num: { active: !!this.num, raw: this.num ? this.num.raw : 0, value: this.num ? this.num.value : 0 },
      promptKind: this.kbd === 'pi' ? 4 : p.kind, ctx: this.mode === 9 ? 4 : 0, prompt: p.text,
      gc: this.mode === 9 ? { index: this.progIndex, count: names.length, progress: this.run ? r3(this.run.progress()) : 0,
        prog: this.run ? this.run.name : (names[this.progIndex] || ''), cmd: this.run ? this.run.cmd : '' } : null,
      guide: this.guide ? { axis: this.guide.axis, target: r4(this.guide.target), dist: r4(this.guide.target - this[this.guide.axis]) } : null,
      c: r2(((this.angle - this.cZero) % 360 + 360) % 360), paused: this.paused, idle: this.idle(),
      sp: { cmd: this.spCmd || 0, ov: this.spOv || 100, prog: !!(this.sp.prog || this.sp.css), frozen: now() < this.sp.frozenUntil,
        rel: false, ctl: false, css: this.sp.css, cap: this.sp.cap, max: MAX_RPM },
      kbd: this.kbd, estop: this.estop, ui: this.ui, fw: 'kw-sim', ip: 'demo',
      // simulator extras (not sent by the firmware): for the mockup
      sim: { pot: this.pot, sw: this.spinSwitch, live: this.live, cAxis: r2(this.c), lock: !!this.spLock },
    };
    const key = JSON.stringify(st);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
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

const now = () => performance.now();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000, r4 = (v) => Math.round(v * 10000) / 10000;
