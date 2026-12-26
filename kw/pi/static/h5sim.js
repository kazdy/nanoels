// In-browser H5 simulator: protocol v2 (kw/docs/interfejs.md) without a lathe. Used by the demo mode and by the interactive mockup.
// It has to behave like the firmware (h5/kw_glue.h + h5.ino): kw/pi/test/fw.test.mjs plays kw/sim/fw_scenarios.txt on both and
// compares every state, prompt and the path of the tool. Change the firmware first, then this file, then run that test.
// Extra here: the C axis (Y words), the live tool and a time factor for programs.

import { MX_FN, MX_START, STAGES, KINDS, COND_NAMES } from './matrix.js';
import { PICKS, rootDia, boreDia, tipDia, threadPasses, cycleFields, passMode, TAPERS, ratioOf, checkSize, OTHER, pairOk, prepDia, MAX_DIA, passLeft, stairPasses, tapRpm } from './threads.js';

export const B = {
  LEFT: 21, RIGHT: 22, UP: 23, DOWN: 24, MINUS: 60, PLUS: 95, ON: 30, OFF: 27, STOPL: 65, STOPR: 68, STOPU: 87, STOPD: 83,
  MULTISTART: 84, STEP: 64, MEASURE: 77, REVERSE: 82, DIAMETER: 79, BACKSPACE: 28, X: 88, Z: 90, X_ENA: 67, Z_ENA: 81,
  MODE_GEARS: 97, MODE_TURN: 98, MODE_FACE: 99, MODE_CONE: 100, MODE_CUT: 101, MODE_THREAD: 102, MODE_ASYNC: 103,
  MODE_ELLIPSE: 104, MODE_GCODE: 105, MODE_Y: 106, MODE_JOYSTICK: 108, MODE_XGEAR: 109, MODE_SLOT: 110,
};
const MODE_LOCK = Symbol('MODE lever');
const manCode = (c) => c === 297 || c === 299 || c === 300 || c === 309 || c === 399 || (c >= 353 && c <= 369) || c === 398 || (c > 1200 && c <= 1261);
const manClamp = (k, v) => Math.min(k === 'x' ? 0.3 : 0.5, Math.max(0.01, r4(v)));
const frontOf = (z) => (z > -10 ? 0 : z);           // the face is Z 0, unless the work begins far in front of it
const WAY_ESTOP = 'E-STOP: the way back is gone. Check X and Z', WAY_MOTOR = 'A motor was off: the way back is gone. Check X and Z', WAY_LOST = 'The way back is gone. Check X and Z';
const CL_START = 'Carriage Lock is on: release it', CL_HOLD = 'Release Carriage Lock, then START';
export const MODE_BY_CODE = { 97: 0, 109: 1, 103: 2, 100: 3, 98: 4, 99: 5, 101: 6, 102: 7, 104: 8, 105: 9, 106: 10, 108: 11, 110: 12 };
export const MODE_NAMES = ['FEED', 'FEED X', 'ASYNC', 'TAPER', 'TURN', 'FACE', 'GROOVE', 'THREAD', 'ELLIPSE', 'PROGRAM', 'Y AXIS', 'JOYSTICK', 'SLOT', 'TAP'];
const LAST_SETUP = { 3: 3, 4: 3, 5: 3, 6: 3, 7: 4, 8: 3, 9: 2, 12: 3, 13: 1 };
const TWO_SIDES = [3, 4, 6, 7];
const JOG_MM_S = 4, RAPID_MM_S = 32, C_DEG_S = 180, MAX_RPM = 2000, SAFE = 0.5, STEP = 0.005;   // STEP: one motor step
const SCREW_Z_MM = 4;      // the Z screw, DEFAULT_SCREW_Z_DU in the firmware
const NAME_RE = /^[A-Za-z0-9_-]{2,40}$/;
const F = ['', 'zr', 'zl', 'xo', 'xi'], KEYS = ['zr', 'zl', 'xo', 'xi'], LIM = ['chuck', 'tail', 'xout'], LIM_NAME = ['chuck limit', 'tailstock limit', 'X limit'];
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000, r4 = (v) => Math.round(v * 10000) / 10000;
const same = (a, b) => Math.abs(a - b) < 1e-9;
const byteLen = (s) => new TextEncoder().encode(s).length;
export const MAX_PAUSE_BYTES = 127;              // KW_PAUSE_MAX in the firmware, without the ending 0
const cutBytes = (s, n) => { let out = '', k = 0; for (const c of s) { k += byteLen(c); if (k > n) break; out += c; } return out; };

export class H5Sim {
  constructor(opts = {}) {
    this.task = 'main';
    this.speed = opts.speed || 1;                // time factor for programs and cycles
    this.listeners = new Set();
    this.clock = 0; this.clockAt = performance.now();
    this.x = -15; this.z = 2; this.org = { x: 0, z: 0 };      // org: shown + org = place in the machine, no zero moves it
    this.c = 0; this.cZero = 0; this.angle = 0; this.turns = 0;
    this.on = false; this.m0 = false; this.hold = false; this.held2 = false; this.mode = 4; this.measure = 0; this.pitch = 0.1; this.starts = 1;
    this.stops = { x: [null, null], z: [null, null] }; this.typed = { zr: true, zl: true, xo: true, xi: true }; this.ena = { x: true, z: true };
    this.held = null; this.jogMul = 1; this.jogStopped = false; this.guide = null; this.guideHit = 0; this.moveTo = null;
    this.pick = -1; this.pickLeft = false; this.sharp = true; this.finish = 0.1; this.cone = 1; this.ratioSet = false; this.rough = true; this.thick = null; this.num = null;
    this.pbp = false; this.pbpTake = 0; this.pbpDone = 0; this.pbpDepth = 0; this.pbpEach = 0; this.pbpN = 0; this.pbpSaved = 0; this.pbpRun = this.pbpRest = false;   // PASS BY PASS (du): kwPbp* in the firmware
    // TOOL AWAY (kw_away.h): tripOn = on the way out, awayOn = waits there and goes on with pass awayOp; tripAsk = what START answers: 1 away, 2 back (program)
    this.tripOn = this.awayOn = this.tripWant = this.tripBack = this.awayStill = this.awayZNew = false; this.tripAsk = 0; this.awayOp = this.resOp = 1; this.awayCut = this.awaySurf = this.resSurf = -1;
    this.grooveZ = null; this.awayPhase = 0; this.threadShift = 0; this.endX = this.endZ = null; this.gcPause = { x: 0, z: 0 }; this.wayGone = null; this.park = null; this.way = {};
    this.setup = 0; this.passes = 3; this.once = 0; this.take = 0; this.done = 0; this.end = ''; this.errText = ''; this.op = 0; this.aux = true;
    this.cutoff = false; this.blade = 2; this.peck = 0; this.len = null; this.edgeTail = false;
    this.still = 0; this.stillSig = '';      // TAPER / TURN: how much Ø is still on (the Pi says it for a cone that is there already); valid for these sizes and this taper only
    this.passLim = [4, 6]; this.alu = false;      // the depth guard: most Ø per pass in steel and in aluminium (Face: half, in mm); aluminium only when the job says so
    this.lim = [null, null, null]; this.limitsOk = true; this.zero = { x: false, z: false }; this.skip = false; this.latch = null; this.chuckSaid = false; this.parkStage = 0; this.parkTypedX = 0;
    this.kbd = 'els'; this.kbdAt = 0; this.ui = 'kw'; this.seq = 0; this.note = null;
    this.jobs = new Map(); this.jobAt = 4; this.lastIn = {};
    this.progs = new Map(opts.programs || []); this.wanted = ''; this.scan = null; this.upload = null;
    this.toolIn = false; this.toolInOrg = [0, 0]; this.toolInGen = 0; this.progGen = 1; this.toolPass = false; this.pauseNo = 0; this.chuckJust = false;      // the tool of the first pause is in (the app said so): kwToolIn
    this.run = null; this.trace = null; this.watch = null;      // watch(x0, z0, move, run): a test looks at every move
    // panel: SPEED 0..1, F/0/R, the Pilz with its relays
    this.pot = 0.45; this.spinSwitch = 1; this.spAuto = true; this.spLock = false; this.spJog = 0; this.power = true;
    this.pilz = true; this.estopDown = false; this.alarmed = false; this.perm = true; this.handRun = true; this.trip = 0; this.taken = false; this.spDir = 1;
    this.sp = { dir: 0, rpm: 0, css: 0, cap: 0, frozenUntil: -1e9, cmdAt: 0 };
    this.kn = { was: false, anchor: 0, base: 1, last: 0, lastOv: 1, frozen: false };   // KwSpindle in the firmware
    this.rpm = 0; this.live = false;
    this.tap = new Tap(); this.tapSet = { fwd: 2, back: 0.5, rpm: 60 }; this.tapLen = null; this.tapAsk = false; this.g84 = false; this.spinScale = 1; this.spun = 0;   // spinScale 0: the tap is stuck
    this.lastStatus = '';
    // MANUAL (the MODE lever closed): feed Z, feed X, thread and one stop per axis (kwMan in the firmware). Stops are kept as the place in the machine (shown + org)
    this.mn = { sel: 'z', fz: 0.1, fx: 0.05, pitch: 1.5, left: false, inside: false, pick: -1, dir: 1, stop: { x: null, z: null }, side: { x: 0, z: 0 }, seen: -1, mirror: 0.1, hx: null }; this.mnRun = null;   // hx: the remembered thread, angle (spun) and place in the machine (z + org) of its first START
    // scales (h5/kw_scale.h). dev: how far a slide really is from where the motor thinks; ref: the same when its scale started, so the scale reads pos + dev - ref
    this.sc = { x: { on: false, mm: 200, rev: false }, z: { on: false, mm: 200, rev: false }, sep: false, limit: 0.5, wait: 200, nut: false }; this.scErr = '';      // nut: "I use the half nut"
    this.sl = Object.fromEntries(['x', 'z'].map((k) => [k, { dev: 0, ref: 0, free: false, moved: false, bad: false, want: -1e9, ran: -1e9, held: -1e9, servo: true }]));
    this.nutOpen = false; this.slips = { x: false, z: false };      // the machine: open half nut; the motor turns but the slide stands
    if (!opts.manual) this.timer = setInterval(() => { const t = performance.now(), dt = Math.min(100, t - this.clockAt); this.clockAt = t; this.step(dt); }, 20);
  }

  close() { clearInterval(this.timer); }
  onMessage(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(obj) { const s = JSON.stringify(obj); queueMicrotask(() => { for (const fn of this.listeners) fn(s); }); }
  // simulated time: the timer calls it, a test calls it itself (opts.manual)
  step(ms) { for (let left = ms; left > 1e-9; left -= 20) this.tick(Math.min(20, left)); }

  // names the app and the mockup read
  get locked() { return this.on || this.m0; }
  get inside() { return this.mode === 6 ? this.pitch < 0 : TWO_SIDES.includes(this.mode) && !this.aux; }
  get estop() { return this.pilz && !this.alarmed ? 0 : 1; }
  get paused() { return this.m0 || this.holdState() === 2; }
  get pausing() { return this.holdState() === 1; }
  get pauseMsg() { return this.m0 ? this.m0Msg || 'M0' : this.hold ? (this.spinOff() || this.trip ? 'Spindle stopped' : 'Feed hold') : ''; }
  get spRun() { return this.runDir() !== 0; }

  // ---------------------------------------------------------------- operator panel
  panel(code, press = true) { if (code >= 48 && code <= 57 && !press) return; this.action(code, press); }
  // panel keypad 4x4: digits, * delete, # confirm, B reverse (FEED), C measured Ø, D point. While the Pi has captured it (kbd = pi) all of it goes to the Pi.
  keypad(k) {
    if (!this.power) return;
    if (this.kbd === 'pi' && !this.on) { this.kbdAt = this.clock; const t = k === '*' ? 'bksp' : k === '#' ? 'enter' : k === 'D' || k === '.' ? '.' : /^\d$/.test(k) ? k : null; if (t) this.emit({ t: 'key', k: t }); return; }
    if (this.on) return;                                          // while it runs the keypad changes nothing
    if (k === 'A') return;
    if (k === 'B') { if ([0, 1].includes(this.mode) && !this.num) this.action(B.REVERSE, true); return; }
    if (k === 'D' || k === '.') return this.screenAction(341);
    if (k === 'C') { if (this.num) this.screenAction(348); else this.say('Type the measured Ø, then C'); return; }
    if (k === '*') { if (this.num) this.action(B.BACKSPACE, true); return; }
    if (k === '#') { if (this.num) this.action(B.ON, true); return; }        // # only confirms a typed number, it never starts anything
    if (/^\d$/.test(k)) this.action(48 + +k, true);
  }
  // PAUSE holds at once, only a thread finishes its pass first and waits outside. FEED just ends.
  feedHold() {
    if (!this.power || !this.on) return;
    if (this.mode === 9 || this.mode === 13 || (passMode(this.mode) && this.mode < 8)) this.hold = true;
    else if ([0, 1].includes(this.mode)) { this.finishRun('stopped'); this.say('Feed stopped. START feeds again'); }
  }
  // RESET / STOP next to SPEED: the hard pair (relays). STOP takes the permit away, RESET gives it back and, when no program runs the
  // spindle, runs it the way F/0/R points. After an E-stop the first RESET only arms the Pilz. The cycle buttons never do that.
  setSpindleAuto(on) { if (this.spAuto !== on) { this.spAuto = on; this.perm = this.handRun = false; this.spJog = 0; } }
  spindleStop() { this.perm = this.handRun = false; this.spJog = 0; this.toolIn = false; }
  machineReset() {
    this.estopDown = false; this.toolIn = false;
    if (this.alarmed || !this.pilz) { this.alarmed = false; this.pilz = true; this.perm = false; this.lastStatus = ''; return; }
    this.perm = this.spAuto || this.spinSwitch !== 0;
    if (this.taken || !this.perm || !this.spinSwitch || this.spJog || (this.spAuto && this.spLock) || !(this.power || !this.spAuto)) return;
    this.handRun = true; this.spDir = this.spinSwitch;
  }
  setPower(on) {                                 // the ELS dies / comes back; BYPASS keeps turning
    this.power = on;
    if (!on) { if (this.spAuto) this.handRun = false; this.stopAll(); this.setGuide(null); this.num = null; this.kbd = 'els'; } else { this.mn.hx = null; this.zero = { x: false, z: false }; this.limitsOk = this.lim.every((l) => l === null); this.scaleFresh('x'); this.scaleFresh('z'); }
    this.lastStatus = '';
  }
  setSpindleJog(v) { if (v && !this.spAuto && this.power) this.say('Set SPINDLE to ELS'); this.spJog = this.permit() && !this.spRun && !this.taken ? Math.sign(v) : 0; }   // own spring-return switch: 1 F, -1 R, 0
  // MODE lever on the panel: 'manual' = feeding by hand (FEED), 'auto' = cycles and programs. Nothing starts by it; while something runs it waits for the end.
  // null = a panel without the lever (the firmware does not send it yet)
  setMode(v) { this.md = v === 'manual' || v === 'auto' ? v : null; if (!this.md) this.mdNow = null; this.modeSync(); this.lastStatus = ''; }
  modeSync() {
    if (!this.md || this.md === this.mdNow || this.locked) return; const first = !this.mdNow; this.mdNow = this.md; this.setGuide(null); this.num = null; this.mdMove = true;
    if (this.md === 'manual') { this.mdJob = [this.mode, this.inside, this.cutoff]; this.mn.seen = -1; if (this.mode > 1) this.goJob(0, false); }
    else if (!first && this.mode < 2) { const [m, inside, cut] = this.mdJob && this.mdJob[0] > 1 ? this.mdJob : [4, false, false]; this.goJob(m, inside, false, cut); }
    this.mdMove = false;
  }
  // Carriage Lock: the carriage is clamped. What needs Z does not start, and holds like after PAUSE when the lever is thrown while it runs. Grooves and feed X go on.
  setCarriage(on) { this.carLock = !!on; this.lastStatus = ''; }
  needsZ() { return this.mode === 0 || this.mode === 9 || this.mode === 3 || this.mode === 4 || this.mode === 5 || this.mode === 7 || (this.mode === 6 && (this.cutoff || this.tripOn || this.tripAsk === 1 || (this.grooveZ !== null && (!this.on || this.op < 1)))); }
  clBlocks() { return !!this.carLock && this.needsZ() && !this.tapOn(); }
  setSpindleLock(on) { if (on && !this.spAuto && this.power) this.say('Set SPINDLE to ELS'); if (on && (this.spRun || !this.permitRelay() || !this.spAuto)) return; this.spLock = on; }
  setPot(v) { this.pot = Math.max(0, Math.min(1, v)); }
  setSpindleSwitch(v) {
    if (this.spinSwitch === v) return;
    this.spinSwitch = v;
    if (this.taken) { if ((this.tapOn() ? this.tapDir : this.sp.dir && this.sp.dir !== 5) && !this.trip) this.trip = 2; } else this.handRun = false;
    if (!this.spAuto && !v) this.perm = false;
  }
  setEstop(on) { if (on) { this.estopDown = true; this.pilz = this.perm = this.handRun = false; this.spJog = 0; this.blocked(); } else { this.estopDown = false; this.pilz = true; } this.lastStatus = ''; }
  releaseEstop() { this.estopDown = false; }     // let go of the button: the Pilz still waits for RESET
  setAlarm(on) { this.alarmed = on; if (on) this.blocked(); }
  blocked() {
    this.spLock = false; if (this.tripOn && this.mode !== 9) this.tripOver('estop'); else if (this.locked) this.finishRun('estop'); if (this.awayOn) { this.end = 'estop'; this.awayForget(WAY_ESTOP); } this.mn.hx = null; this.held = null;
    if (!this.sc.x.on) this.latchDrop('X may have moved');      // kwPosUnsure(0) comes before the keypad's own check
    for (const [k, l] of [['x', [2]], ['z', [0, 1]]]) if (!this.sc[k].on) { this.zero[k] = false; if (l.some((i) => this.lim[i] !== null)) this.limitsOk = false; }      // with a scale the ELS knows where the slide went
  }
  // ---------------------------------------------------------------- scales and the hand on the handles
  hand(ax, d) { const s = this.sl[ax]; if (s.servo && !(ax === 'z' && this.nutOpen)) return false; s.dev += d; return true; }      // the crank moves a slide; false = the servo holds it
  setNut(open) { this.nutOpen = open; }
  // half nut ("I use it"): Z feeds and threads with the nut open or closed, the screw turns on; with a Z scale the place, the chuck limit and the stop come from the scale
  nutRun() { return !!(this.on && this.mnRun && this.mnRun.nut); }
  nutFree() { return this.nutRun() && (this.mnRun.proved || !this.sc.z.on); }      // the scale has proved itself (or there is none): the limits and the stop are not the motor's
  nutShown() { return this.sc.nut && this.sc.z.on && this.manual(); }
  scaleAt(k) { const s = this.sl[k]; return this[k] + s.dev - s.ref + ((s.gain ?? 1) - 1) * (this[k] - (s.gainP ?? 0)); }
  setGlass(k, n) { const s = this.sl[k]; s.gain = n / this.sc[k].mm; s.gainP = this[k]; }      // what the scale on the machine gives: counts per mm (- = the other way, 0 = cable off), only a test knob
  manAt(k) { return k === 'z' && this.sc.nut && this.sc.z.on ? this.scaleAt('z') : this[k]; }
  manTol(k) { return k === 'z' && this.sc.nut && this.sc.z.on ? Math.max(STEP, 1 / this.sc.z.mm) : 0; }
  nutFits() { const p = this.mn.pitch, q = Math.round(SCREW_Z_MM / p * 1e6) / 1e6; return p > 0 && Math.abs(q - Math.round(q)) < 1e-6; }
  scaleSet(ax, { on, mm, rev }) {
    const c = this.sc[ax]; if (mm > 0 && (mm < 10 || mm > 5000)) return 'Scale: 10 to 5000 counts per mm';
    if (mm > 0) c.mm = mm; if (rev !== undefined) c.rev = rev; if (on !== undefined) c.on = on;
    this.scaleFresh(ax); return null;
  }
  scaleFresh(ax) { const s = this.sl[ax]; s.ref = s.dev; s.gainP = this[ax]; s.moved = s.bad = false; }
  scaleSetAll({ sep, limit, wait, nut }) {
    if (limit !== undefined && (limit < 0.2 || limit > 5)) return 'Scale limit: 0.2 to 5 mm';
    if (wait > 2000) return 'Servo wait: 0 to 2000 ms';
    if (sep !== undefined) this.sc.sep = sep; if (limit !== undefined) this.sc.limit = limit; if (wait !== undefined) this.sc.wait = wait; if (nut !== undefined) this.sc.nut = !!nut;
    return null;
  }
  scaleRuns(ax) { return this.on && this.mode !== 13 && (this.mode > 1 || ax === (this.mnRun ? this.mnRun.k : this.mode === 1 ? 'x' : 'z')); }
  heldAxis() { return this.held ? (this.held <= B.RIGHT ? 'z' : 'x') : null; }
  scaleRefused() {
    for (const k of ['x', 'z']) if (this.sc[k].on && !this.ena[k] && this.mode !== 13 && !(this.mode < 2 && k !== (this.mode === 1 ? 'x' : 'z'))) { this.say(`The ${k.toUpperCase()} motor is off`); return true; }
    return false;
  }
  scaleTick() {
    const both = this.sc.x.on && this.sc.z.on, t = this.clock;
    for (const k of ['x', 'z']) {
      const s = this.sl[k], c = this.sc[k], run = this.scaleRuns(k), busy = run || (this.heldAxis() === k && this.ena[k]);
      if (busy || (this.manWait && this.manWait.k === k)) s.want = t;
      const loose = c.on && this.sc.sep && !busy && this.manual() && t - s.want >= 500 && !(k === 'z' && this.mn.hx && this.mn.sel === 't');
      s.servo = !this.estop && !loose && (this.sc.sep ? this.ena[k] : !(both && !this.ena.x && !this.ena.z));
      if (!c.on) { s.free = false; continue; }
      if (!this.ena[k] || this.estop || loose) { s.free = true; s.held = t; }
      const off = s.dev - s.ref, follow = () => { this[k] += off; s.dev -= off; };
      if (s.free) { follow(); s.moved = false; s.ran = t; if (t - s.held >= this.sc.wait) s.free = false; continue; }
      if (busy) {
        s.moved = false; s.ran = t;
        if (!s.bad && !(k === 'z' && this.nutRun()) && Math.abs(off) > this.sc.limit + 1e-9) {
          s.bad = true; if ((k === 'x' ? [2] : [0, 1]).some((i) => this.lim[i] !== null)) this.limitsOk = false;
          const v = this.sc.limit * (k === 'z' ? 1 : 2), n = this.measure ? `${(v / 25.4).toFixed(3)} in` : `${v.toFixed(1)} mm`;
          if (this.held) this.jogStopped = true;
          const e = k === 'z' ? `Z stopped: ${n} off its scale. Half nut open?` : `X stopped: Ø ${n} off its scale. Did it slip?`, gc = this.mode === 9 && this.on;
          if (this.tripOn && this.mode !== 9) this.tripOver('error'); else if (this.on) this.finishRun('error');
          this.scErr = e; if (gc) this.errText = e;
        }
      } else if (t - s.ran >= 300 && (s.moved || Math.abs(off) > this.sc.limit * 0.4)) { s.moved = true; follow(); }
      if (!busy && !this.jogStopped) s.bad = false;
    }
  }

  // ---------------------------------------------------------------- protocol
  send(text) { try { return this.sendIt(text); } catch (e) { if (e !== MODE_LOCK) throw e; let id; try { id = JSON.parse(text).id; } catch { /* no id */ } this.emit({ t: 'err', id, msg: this.modeWord() }); } }
  sendIt(text) {
    let j;
    try { j = JSON.parse(text); } catch { return; }
    if (!this.power) return;
    const ok = () => j.id !== undefined && this.emit({ t: 'ok', id: j.id });
    const err = (msg) => { this.emit({ t: 'err', id: j.id, msg }); };
    const busy = 'mode is on';
    switch (j.t) {
      case 'hello': this.lastStatus = ''; this.emit({ t: 'hello', v: 2, fw: 'kw-sim' }); return;
      case 'ping': return;
      case 'act': {
        const c = j.code;
        if (!(c >= 1) || (c > 255 && !(c >= 290 && c <= 296) && c !== 301 && c !== 304 && !(c >= 1291 && c <= 1300) && !(c >= 1305 && c <= 1313) && !manCode(c) && (c < 310 || c >= 600))) return err('unknown action code');
        if (c === B.ON || (c >= 354 && c <= 358)) return err('start only on the machine');
        if (c >= B.LEFT && c <= B.DOWN) return err('the axes move only on the machine');
        this.panel(c, j.press !== false); return ok();
      }
      case 'stop': this.action(B.OFF, true); return ok();
      case 'num': {
        const k = this.measure ? 4 : 3, raw = Math.round(j.raw !== undefined ? j.raw : Math.abs(j.value) * 10 ** k);
        if (this.on) return err(busy);
        if (!(raw > 0 && raw <= 9999999)) return err('number out of range');
        this.hush(); this.num = { d: String(raw), f: k }; this.numSync(); return ok();
      }
      case 'prog': return this.prog(j, ok, err);
      case 'progs': {
        const list = this.names().map((name) => ({ name, size: byteLen(this.progs.get(name)) }));
        return this.emit({ t: 'progs', id: j.id, free: 7_000_000 - list.reduce((a, p) => a + p.size, 0), list });
      }
      case 'progdel':
        if (!this.idle()) return err('ELS is busy');
        if (!this.progs.delete(j.name)) return err('no such program');
        this.progsChanged(); return ok();
      case 'czero': if (!this.spAuto) return err('Set SPINDLE to ELS'); this.cZero = this.angle; return ok();
      case 'toolin': {                                     // the tool of the first pause of the chosen program is in and touched: START cuts without the pause. name '' = no
        if (!j.name) { this.toolIn = false; return ok(); }
        if (this.locked) return err(busy);
        const no = this.alarm() || (this.ui !== 'kw' || this.mode !== 9 || j.name !== this.wanted ? 'not the chosen program' : !this.scan.pauseFirst || !j.tool || j.tool !== this.scan.firstId ? 'the first pause is not for this tool' : null);
        this.toolIn = !no;                                  // in doubt: no
        if (!no) { this.toolInOrg = [this.org.x, this.org.z]; this.toolInGen = this.progGen; }
        return no ? err(no) : ok();
      }
      case 'select':
        if (this.locked) return err(busy);
        if (!NAME_RE.test(j.name || '')) return err('bad name');
        if (!this.progs.has(j.name)) return err('no such program');
        this.hush(); this.choose(j.name); return ok();
      case 'guide':
        if (!j.axis) { this.setGuide(null); return ok(); }
        if (this.locked) return err(busy);
        if (j.axis === 'x' && (j.dia !== undefined || j.pos !== undefined)) this.setGuide({ axis: 'x', target: j.dia !== undefined ? (this.x <= 0 ? -1 : 1) * Math.abs(j.dia) / 2 : j.pos });
        else if (j.axis === 'z' && j.pos !== undefined) this.setGuide({ axis: 'z', target: j.pos });
        else return err('guide: axis x (dia|pos) or z (pos)');
        return ok();
      case 'pos':                                                    // this place has this position (X: radius with sign); also in an M0 pause
        if (!['x', 'z'].includes(j.axis) || typeof j.pos !== 'number') return err('pos: axis x|z and pos');
        if (this.on || this.num) return err(this.on ? busy : 'busy, try again');
        this.hush(); this.setup = 0; this.shiftOrigin(j.axis, j.pos); return ok();
      case 'stopset': {
        if (!['x', 'z'].includes(j.axis) || !['a', 'b'].includes(j.side)) return err('stopset: axis x|z, side a|b');
        if (this.locked) return err(busy);
        const k = j.axis === 'z' ? (j.side === 'a' ? 'zl' : 'zr') : j.side === 'a' ? 'xi' : 'xo';
        this.hush(); this.setup = 0;
        if (j.pos === undefined || j.pos === null) { if (k === 'zl') this.thick = null; this.clearStop(k); return ok(); }
        const e = this.tryStop(k, j.pos, !j.here); return e ? err(e) : ok();
      }
      case 'limit': {
        const i = LIM.indexOf(j.which);
        if (i < 0 || (!j.here && !j.clear && typeof j.pos !== 'number')) return err('limit: which chuck|tail|xout, here, pos or clear');
        if (this.locked) return err(busy);
        this.hush();
        if (j.clear) { this.limClear(i); return ok(); }
        const e = this.limSet(i, j.here ? this[i === 2 ? 'x' : 'z'] : j.pos); return e ? err(e) : ok();
      }
      case 'park': {
        const x = j.x, z = j.z;
        if (!j.here && !j.clear && !(x > 0 && typeof z === 'number')) return err('park: here, x (Ø) and z, or clear'); if (x > 250) return err('park: here, x (Ø) and z, or clear');
        if (this.locked && !this.m0) return err(busy);
        this.hush(); if (j.clear) { this.parkKey(false); return ok(); }
        const done = j.here ? this.parkPut(this.x, this.z) : this.parkPut(-x / 2, z); return done ? ok() : err(this.note ? this.note.text : 'refused');
      }
      case 'latch': this.hush(); if (j.on === false) this.latch = null; else this.barHere(); return ok();
      case 'limitok': this.hush(); this.limitsOk = true; return ok();
      case 'passlimit': {
        const v = (q) => (typeof q === 'number' && q >= 0 ? q : -1), a = v(j.steel), b = v(j.alu);
        if ((a < 0 && b < 0) || (a >= 0 && (a < 0.2 || a > 20)) || (b >= 0 && (b < 0.2 || b > 20))) return err('passlimit: steel and / or alu, Ø 0.2 to 20');
        if (this.locked) return err(busy);
        if (a >= 0) this.passLimSet(0, r4(a)); if (b >= 0) this.passLimSet(1, r4(b));
        return ok();
      }
      case 'scales': {
        if (this.locked) return err(busy);
        const per = ['x', 'z'].map((k) => (typeof j[k] === 'number' && j[k] >= 0 ? j[k] : undefined)), n = (v) => (typeof v === 'number' && v >= 0 ? v : undefined);
        if (per.some((v) => v && (v < 10 || v > 5000))) return err('scales: x and z 10 to 5000 counts per mm, 0 = no scale');
        const no = this.scaleSetAll({ sep: j.sep, limit: n(j.limit), wait: n(j.wait), nut: j.nut }); if (no) return err(no);
        ['x', 'z'].forEach((k, i) => { if (per[i] !== undefined || j[`${k}rev`] !== undefined) this.scaleSet(k, { on: per[i] === undefined ? undefined : per[i] > 0, mm: per[i], rev: j[`${k}rev`] }); });
        return ok();
      }
      case 'pbp': {                                                  // PASS BY PASS: on, take (Ø, FACE: mm; THREAD: 0 = ELS suggests)
        const take = typeof j.take === 'number' ? j.take : undefined, on = typeof j.on === 'boolean' ? j.on : undefined;
        if (this.locked) return err(busy);
        if (on === undefined && take === undefined) return err('pbp: on and / or take');
        if (take !== undefined && (take < 0 || take > 20)) return err('pbp: take 0 to 20 mm');
        if (take !== undefined && take < 0.01 && take !== 0) return err('pbp: take at least 0.01 mm');
        if (![4, 5, 7].includes(this.mode)) return err('pass by pass is for Turn, Bore, Face and Thread');
        if (take === 0 && this.mode !== 7) return err('pbp: take at least 0.01 mm');
        this.pbpApply(on, take === undefined ? -1 : Math.round(take * 1e4)); return ok();
      }
      case 'deepok': this.deepOk(); return ok();
      case 'setup': return this.setupCmd(j, ok, err);
      case 'kbd': if (j.capture && this.on) return err(busy); this.kbd = j.capture ? 'pi' : 'els'; this.kbdAt = this.clock; return ok();
      case 'ui': if ((j.screen === 'classic') !== (this.ui === 'classic')) this.mn.hx = null; this.ui = j.screen === 'classic' ? 'classic' : 'kw'; return ok();
      default: return err('unknown command');
    }
  }

  setupCmd(j, ok, err) {
    const has = (k) => typeof j[k] === 'number';
    if (this.locked || this.num) return err(this.locked ? 'mode is on' : 'busy, try again');
    if (has('mode') && (j.mode < 0 || j.mode > 13)) return err('mode 0..13');
    if (has('zr') && has('zl') && j.zl <= j.zr) return err('end Z must be larger than start Z');
    if ((has('xo') && j.xo > 0) || (has('xi') && j.xi > 2)) return err('X is negative on the operator side');
    if (has('xo') && has('xi') && j.xo >= j.xi) return err('the outer diameter must be larger than the inner one');
    if (Math.abs(j.xo || 0) > MAX_DIA / 2 || Math.abs(j.xi || 0) > MAX_DIA / 2) return err('the lathe swings 250 mm at most');
    if (has('cone') && !(j.cone > 0 && j.cone <= 12)) return err('taper out of range');
    if (has('pitch') && (j.pitch === 0 || Math.abs(j.pitch) > 25.4)) return err('pitch out of range');
    if ((j.blade > 0 && (j.blade < 0.5 || j.blade > 6)) || (j.peck > 0 && j.peck < 0.2) || j.len > 600) return err('blade 0.5..6, peck 0 or 0.2.., len up to 600');
    const tk = has('tapFwd') || has('tapBack') || has('tapRpm') || has('tapLen') || j.tapLen === null, ts = this.tapSet, tp = has('pitch') ? Math.abs(j.pitch) : this.mode === 13 ? Math.abs(this.pitch) : 0;
    if (tk && (has('mode') ? j.mode : this.mode) !== 13) return err('tap keys need mode 13');
    if (tk && !tapOk(j.tapFwd ?? ts.fwd, j.tapBack ?? ts.back)) return err('tapFwd 0.25..20, tapBack 0..10 and less than tapFwd');
    if (has('tapRpm') && (j.tapRpm < 10 || j.tapRpm > 200)) return err('tapRpm 10..200');
    if (j.tapLen > 0 && !tp) return err('tapLen needs the thread pitch');
    if (j.tapLen > 0 && j.tapLen > 200 * tp) return err('tapLen: up to 200 turns');
    if (has('starts') && (j.starts < 1 || j.starts > 124)) return err('starts out of range');
    if (has('passes') && (j.passes < 1 || j.passes > 999)) return err('passes out of range');
    if ('material' in j && j.material && !['steel', 'alu', 'aluminium', 'aluminum'].includes(j.material)) return err('material: steel or alu');
    if ('still' in j && !(j.still >= 0.05 && j.still <= 250)) return err('still: 0.05 to 250');
    if ('still' in j && ![3, 4].includes(has('mode') ? j.mode : this.mode)) return err('still: Taper and Turn only');
    this.hush(); this.still = 0; this.setup = 0; this.setGuide(null);
    const m = has('mode') ? j.mode : this.mode, sameMode = m === this.mode, aux = typeof j.aux === 'boolean' ? j.aux : null;
    const inside = !TWO_SIDES.includes(m) ? false : m === 6 ? (has('pitch') ? j.pitch < 0 : sameMode && this.inside) : aux !== null ? !aux : sameMode ? !this.aux : m !== 4 && !!this.lastIn[m];
    const sizes = KEYS.some(has), cutoff = typeof j.cutoff === 'boolean' ? j.cutoff && m === 6 : sameMode && !has('mode') && this.cutoff;
    const keep = sameMode && (!has('pitch') || Math.abs(j.pitch - this.pitch) < 1e-5);          // the same mode and pitch: the thread stays chosen
    if (this.slot(m, inside, cutoff) !== this.jobAt || !sameMode) this.goJob(m, inside, sizes, cutoff);
    if (this.manual() && this.mode < 2) this.manSyncMode();
    this.jobNew();
    if (aux !== null && !TWO_SIDES.includes(m)) this.aux = aux;
    if (has('pitch')) this.pitch = j.pitch;
    if (has('starts') || has('mode') || has('pitch')) this.starts = j.starts || 1;
    if (has('cone')) { this.cone = j.cone; this.ratioSet = true; }
    if (has('passes')) this.passes = j.passes;
    const pick = j.pick >= 0 ? j.pick : keep ? this.pick : -1;
    this.pick = pick;
    if (pick >= 12 && has('pitch')) this.pickLeft = j.pitch < 0;
    for (const k of KEYS) if (has(k)) { const o = this.getStop(OTHER[k]); if (!has(OTHER[k]) && o !== null && !pairOk(k, j[k], o)) this.clearStop(OTHER[k]); this.setStop(k, j[k]); }
    if (m === 13) {
      if (has('pitch') && !(keep && tk)) this.tapPick(pick, j.pitch < 0, j.pitch);
      this.tapSet = { fwd: j.tapFwd ?? ts.fwd, back: j.tapBack ?? ts.back, rpm: has('tapRpm') ? Math.round(j.tapRpm) : this.tapSet.rpm };
      if (has('tapLen') || j.tapLen === null) this.tapLen = j.tapLen > 0 ? j.tapLen : null;
    }
    if (has('thick')) this.thick = j.thick; else if (has('zl')) this.thick = null;
    if (j.len >= 0) this.len = j.len;
    if (j.blade > 0) this.blade = j.blade;
    if (j.peck >= 0) this.peck = j.peck;
    if (j.rough === 'steps' || j.rough === 'along') this.rough = j.rough === 'steps';
    if ('material' in j) this.alu = ['alu', 'aluminium', 'aluminum'].includes(j.material); else if (has('mode')) this.alu = false;      // the Pi says the material with the job; not known = steel
    this.thickFollow();
    if (has('still') && [3, 4].includes(this.mode)) { this.still = Math.round(j.still * 1e4) / 1e4; this.stillSig = this.stillSigNow(); }
    return ok();
  }

  prog(j, ok, err) {
    if (!this.idle()) { this.upload = null; return err('ELS is busy: upload only while the machine is stopped'); }
    if (!j.part || j.part === 'begin') {
      if (!NAME_RE.test(j.name || '')) return err('name: 2-40 chars a-z 0-9 - _');
      const size = j.part ? j.size : byteLen(j.gcode || '');
      if (size < 2) return err('program too short');
      this.upload = { name: j.name, size, text: '' };
      if (j.part === 'begin') return ok();
      j.part = 'end';
    }
    if (!this.upload) return err('no upload in progress');
    if (j.gcode) this.upload.text += j.gcode;
    if (j.part === 'end') {
      const u = this.upload; this.upload = null;
      if (byteLen(u.text) !== u.size) return err('incomplete program');
      this.progs.set(u.name, u.text); this.progsChanged(); return ok();
    }
    return ok();
  }

  idle() { return !this.locked && !(this.held && !this.jogStopped && !this.offHeld && !(this.guide && this.guideHit)) && !this.moveTo; }   // same rule as kwIdle() in the firmware; held at the target = it stands
  names() { return [...this.progs.keys()].sort((a, b) => (a < b ? -1 : 1)); }
  get progIndex() { return Math.max(0, this.names().indexOf(this.wanted)); }
  set progIndex(i) { const n = this.names()[i]; if (n) { this.wanted = n; this.scan = scanProgram(this.progs.get(n)); } }
  choose(name) {
    if (this.mode !== 9) this.goJob(9, false);
    this.toolIn = false;
    this.setup = 0;
    if (!this.progs.has(name)) return this.say('The program is not on the ELS');
    this.wanted = name; this.errText = ''; this.end = ''; this.scan = scanProgram(this.progs.get(name));
  }
  progsChanged() { this.progsNew = true; this.progGen++; }
  progCheck() {
    if (!this.progsNew || this.mode !== 9 || this.locked || !this.wanted) return;
    this.progsNew = false;
    if (this.progs.has(this.wanted)) { this.scan = scanProgram(this.progs.get(this.wanted)); return; }
    this.wanted = ''; this.setup = 0; this.say('The program was deleted: choose again');
  }

  // ---------------------------------------------------------------- actions 1..255 (keys, Nextion, Pi)
  action(code, press) { try { return this.act(code, press); } catch (e) { if (e !== MODE_LOCK) throw e; this.say(this.modeWord()); } }
  act(code, press) {
    if (!this.power) return;
    if (code >= 256) { if (press) this.screenAction(code); return; }
    if (code >= B.LEFT && code <= B.DOWN) {                      // here the arrows are the joystick
      if (press) { this.held = code; this.guideHit = 0; const c = MX_FN.joy[STAGES.indexOf(this.stage())]; if (this.stage() !== 'estop' && c[0] === 'X') this.say(c.slice(2)); } else if (this.held === code) { this.held = null; this.jogStopped = false; this.mark(); }
      return;
    }
    if (!press) { if (code === B.OFF) this.offHeld = false; return; }
    this.hush();
    const gear = [0, 1].includes(this.mode), locked = this.locked;
    if (code !== B.ON && code !== B.OFF) this.tripAsk = 0;
    if (code === B.OFF) { this.offHeld = false; this.stop(); return; }
    if (code === B.ON) { this.start(); return; }
    if (MODE_BY_CODE[code] !== undefined) { if (!locked) { const m = MODE_BY_CODE[code]; this.goJob(m, m !== 4 && !!this.lastIn[m]); } else this.lockedBy('mode'); return; }
    if (code === B.REVERSE) {
      if (gear && !this.m0) this.pitch = -this.pitch;
      else if (!locked && this.mode === 6) this.sideKey();
      else if (!locked && (this.mode === 5 || this.mode === 7)) { this.setup = 0; this.jobNew(); this.pitch = -this.pitch; if (this.mode === 7) this.pickLeft = this.pitch < 0; }
      return;
    }
    if (code === B.PLUS || code === B.MINUS) { if (!this.m0 && !(this.on && [7, 9].includes(this.mode)) && this.mode !== 7 && this.mode !== 13) this.pitchStep(code === B.PLUS); return; }
    const digit = code >= 48 && code <= 57;
    if (locked && !(this.m0 && (digit || [B.BACKSPACE, B.X, B.Z, B.DIAMETER].includes(code)))) { this.lockedBy('zero'); return; }   // zeros may be set in an M0 pause
    if (digit) {
      const n = this.num || { d: '', f: -1 };
      if (n.d.length >= 7 || (n.f >= 0 && n.f >= (this.measure ? 4 : 3))) return;
      this.num = { d: n.d + (code - 48), f: n.f >= 0 ? n.f + 1 : -1 }; this.numSync(); return;
    }
    const st = { [B.STOPR]: 'zr', [B.STOPL]: 'zl', [B.STOPD]: 'xo', [B.STOPU]: 'xi' }[code];
    if (st) { this.setup = 0; if (this.getStop(st) !== null) this.clearStop(st); else this.tryStop(st, this[st[0]], false); return; }
    switch (code) {
      case B.BACKSPACE: if (this.num) { let { d, f } = this.num; if (f === 0) f = -1; else { if (f > 0) f--; d = d.slice(0, -1); } this.num = d || f >= 0 ? { d, f } : null; if (this.num) this.numSync(); } break;
      case B.X: this.num = null; this.shiftOrigin('x', 0); break;
      case B.Z: this.num = null; this.shiftOrigin('z', 0); break;
      case B.DIAMETER: this.measured(); break;
      case B.MEASURE: this.measure = this.measure ? 0 : 1; break;
      case B.MULTISTART: this.starts = this.starts >= 8 ? 1 : this.starts + 1; break;
      case B.X_ENA: case B.Z_ENA: { const a = code === B.X_ENA ? 'x' : 'z'; this.ena[a] = !this.ena[a]; if (a === 'z') this.mn.hx = null; if (this.sc[a].on) break; this.zero[a] = false; if (this.lim.some((l) => l !== null)) this.limitsOk = false; this.awayForget(WAY_MOTOR); break; }
      default: break;
    }
  }

  // typed number: digits and how many of them are behind the point (-1 = no point), like numpadDigits[] and kwNumFrac
  numSync() {
    const n = this.num, raw = Number(n.d || 0), v = raw / 10 ** Math.max(0, n.f);
    n.raw = raw; n.n = v; n.value = r4(this.measure ? v * 25.4 : v);
    n.text = n.f < 0 ? String(raw) : n.f === 0 ? `${raw}.` : v.toFixed(n.f);
  }
  takeNum() { const n = this.num; this.num = null; return n; }
  hush() { this.note = null; this.scErr = ''; }
  say(t, spin = false, danger = false) {
    if (this.quiet()) { this.quietPut(t, danger ? 'R' : 'X'); return t; }
    this.note = { text: t, until: this.clock + 5000, spin, danger }; return t;
  }
  quiet() { return !!this.q && this.q.by === this.task; }       // kwQuiet(): only the task that asks is quiet; a message of another task is said (this.task = who runs now)
  warn(t) { if (this.quiet()) this.quietPut(t, 'W'); else this.note = { text: t, until: this.clock + 5000, spin: false, danger: false }; }
  quietPut(t, lvl) { const q = this.q; if (q.lvl === 'X' || q.lvl === 'R' || (q.lvl === 'W' && lvl === 'W')) return; q.text = t; q.lvl = lvl; }
  // what START would say now, without saying it (kwStartNo): a plain refusal makes the button of the Nextion grey with this sentence
  startNo() {
    if (this.locked || this.alarm() || this.manual() || !this.power) return null;
    this.q = { by: this.task, lvl: '', cond: null, text: '' };
    let no = false;
    try { no = this.startRefused(); } catch (e) { if (e !== MODE_LOCK) throw e; no = true; this.q.cond = null; } finally { var q = this.q; this.q = null; }
    return no && q.lvl === 'X' && ['lock', 'lever', 'dir', 'rpm'].includes(q.cond) ? q.text : null;
  }
  // ---- the state matrix (kw/matrix/matrix.json, h5/kw_matrix.h): what works when (table A), what START needs (table B)
  stage() {                                          // kwStageNow()
    if (this.alarm()) return 'estop';
    if (this.m0) return 'm0';
    if (this.mnRun && this.on) return 'feed';
    if (!this.on) return 'still';
    if (this.hold) return 'held';
    return this.mode === 13 ? 'tap' : this.mode === 9 ? 'program' : 'cycle';
  }
  kind() { return this.mode === 13 ? 'tap' : this.mode === 9 ? 'program' : this.manual() ? (this.mn.sel === 't' ? 'thread' : 'feed') : passMode(this.mode) ? 'cycle' : 'feed'; }   // kwKindNow()
  busy(fn) {                                         // kwBusy(): true = not now, the sentence of the table is said
    const c = MX_FN[fn][STAGES.indexOf(this.stage())];
    if (c[0] === '+' || c[0] === 'W') { if (c[0] === 'W') this.say(c.slice(2)); return false; }
    this.say(c[0] === 'X' && c[1] === ' ' ? c.slice(2) : 'Not now'); return true;
  }
  lockedBy(fn) { if (!this.locked) return false; if (!this.busy(fn)) this.say('Press STOP first'); return true; }      // kwLockedBy()
  cond(name, kind, own, spin = false) {              // kwCond(): true = START stops here. A refusal never changes a state
    const c = MX_START[name][KINDS.indexOf(kind)], t = own || (c[1] === ' ' ? c.slice(2) : 'Not now');
    if (c[0] === '+' || c[0] === '-') return false;
    if (c[0] === 'W') { this.warn(t); return false; }
    if (this.quiet()) this.q.cond = name;
    this.say(t, spin, c[0] === 'R'); if (name === 'estop' && this.note) this.note.estop = true; return true;
  }

  pitchStep(plus) {
    const a = Math.abs(this.pitch), list = PICKS.slice(0, 12).map((p) => p.pitch), next = plus ? Math.min(...list.filter((p) => p > a + 1e-9)) : Math.max(...list.filter((p) => p < a - 1e-9));
    if (Number.isFinite(next)) { this.pitch = this.pitch < 0 ? -next : next; this.setup = 0; }
  }

  // ---------------------------------------------------------------- jobs: every mode and side remembers its own sizes (kwGoJob)
  slot(m, inside, cutoff) { return m === 13 ? 27 : cutoff && m === 6 ? 26 : m + (inside && TWO_SIDES.includes(m) ? 13 : 0); }
  jobNew() { if (this.once) { this.passes = this.once; this.once = 0; } this.done = 0; this.take = 0; this.pbpDone = 0; this.pbpN = 0; this.awayOp = 1; this.awayCut = this.awaySurf = this.resSurf = -1; this.awayStill = false; }
  passesSet(n) { const d = this.pbpDone, k = this.pbpN; this.jobNew(); this.passes = n; if (d > 0) { this.pbpDone = d; this.pbpN = k; if (this.pbpOn()) { this.done = 2; this.take = this.mode === 7 ? 0 : this.pbpTake / 1e4; } } }      // another number of passes does not forget what is cut
  jobSave() {
    const o = { pitch: this.pitch, passes: this.once || this.passes, pick: this.pick, left: this.pickLeft, starts: this.starts, cone: this.cone, ratioSet: this.ratioSet, thick: this.thick, len: this.len, sharp: this.sharp, at: {}, typed: { ...this.typed } };
    for (const k of KEYS) { const v = this.getStop(k); o.at[k] = v === null ? null : this.typed[k] ? v : v + this.org[k[0]]; }   // typed = the number, SET HERE = the place
    this.jobs.set(this.jobAt, o);
  }
  jobStop(k, o) { const v = o ? o.at[k] : null; if (v === null || v === undefined) this.clearStop(k); else this.setStop(k, o.typed[k] ? v : r4(v - this.org[k[0]]), o.typed[k]); }
  // the MODE lever decides: feeding only in MANUAL, cycles and programs only in AUTO. Refused before anything is changed
  modeWord() { return this.mdNow === 'manual' ? 'Turn MODE to AUTO for this' : 'Turn MODE to MANUAL to feed'; }
  goJob(m, inside, fresh = false, cutoff = false) {
    if (this.mdNow && !this.mdMove && (m < 2) !== (this.mdNow === 'manual')) throw MODE_LOCK;
    const to = this.slot(m, inside, cutoff), from = this.jobAt;
    if (to === from && this.mode === m) return;
    this.jobNew(); this.still = 0; this.grooveZ = null;
    if (this.awayOn) { this.awayForget(null); this.say('The way back is gone: another job'); }
    if (from === this.slot(this.mode, this.inside, this.cutoff)) this.jobSave();
    this.jobAt = to; this.lastIn[m] = to >= 13 && to < 26; this.mode = m; this.setup = 0; this.cutoff = to === 26;
    const j = this.jobs.get(to), was = this.jobs.get(from), wm = from === 27 ? 13 : from === 26 ? 6 : from % 13, pass = passMode(m);
    let f = null;
    if (was && passMode(wm) && pass) {
      f = { at: { ...was.at }, typed: was.typed }; f.at.zl = null; f.at[inside ? 'xo' : 'xi'] = null;
      if (m === 7 || wm === 7 || (from >= 13 && from < 26) !== (to >= 13 && to < 26)) f.at.xo = f.at.xi = null;
    }
    if (TWO_SIDES.includes(m) && m !== 6) this.aux = !inside; else if (!j) this.aux = true;
    if (j && !fresh) {
      for (const k of KEYS) this.jobStop(k, j);
      Object.assign(this, { thick: j.thick, len: j.len, passes: j.passes, pick: j.pick, pickLeft: j.left, ratioSet: j.ratioSet, pitch: j.pitch, cone: j.cone, starts: j.starts });
      if (m === 7 && j.pick >= 12 && j.sharp !== this.sharp) this.applyThread(j.pick);
    } else {
      for (const k of KEYS) this.jobStop(k, f);
      this.thick = this.len = null;
      if (to === 26) this.setStop('xi', 0);
      if (m === 7) this.pick = -1;
      if (m === 3) this.ratioSet = false;
      if (pass) this.passes = m === 6 ? 5 : 3;
      if (m === 13) { this.pick = -1; this.pickLeft = false; }
      this.pitch = m === 13 ? 0 : m === 6 ? (inside ? -0.04 : 0.04) : 0.1; this.starts = 1;
    }
  }
  sideKey() {
    if (this.lockedBy('mode') || !TWO_SIDES.includes(this.mode) || this.cutoff) return;
    const inside = !this.inside, m = this.mode, { pick, pickLeft, ratioSet, pitch, cone, starts } = this, o = this.jobs.get(this.slot(m, inside, false));
    const keep = !!o && (m === 7 ? o.pick === pick && same(o.pitch, pitch) : m === 3 ? same(o.cone, cone) || !ratioSet : true);
    this.goJob(m, inside, !keep);
    if (keep) return;
    if (m === 7) { Object.assign(this, { pick, pickLeft, pitch, starts }); if (pick >= 12) this.applyThread(pick); }
    if (m === 3) Object.assign(this, { ratioSet, cone });
  }

  // ---------------------------------------------------------------- sizes. Stops by name: zr / zl / xo / xi
  setStop(k, v, typed = true) { this.typed[k] = typed; this.stops[k[0]][k === 'zl' || k === 'xi' ? 0 : 1] = v === null ? null : quant(v); }
  getStop(k) { return this.stops[k[0]][k === 'zl' || k === 'xi' ? 0 : 1]; }
  clearStop(k) { this.jobNew(); this.setStop(k, null); }
  roles() { return cycleFields(this.mode, this.pitch, this.aux); }
  tryStop(k, v, typed = true) {
    const N = fieldNames(this.mode, this.pitch, this.aux, this.cutoff), c = checkSize(k, v, (q) => this.getStop(q), this.mode, this.pitch, this.aux, (q) => N[q]);
    if (c && c.error) return this.say(c.error);
    if (c && c.clear) this.clearStop(c.clear);
    if (k === 'zl') this.thick = null;
    this.jobNew(); this.setStop(k, v, typed); return null;
  }
  // TAPER: the Ø of the far end was given, so end Z follows from the angle, start Z and the other Ø (kwThickFollow)
  thickFollow() {
    if (this.thick === null || this.locked) return;
    if (this.mode !== 3) { this.thick = null; return; }
    const zs = this.getStop('zr'), xe = this.getStop(this.aux ? 'xi' : 'xo');
    if (zs === null || xe === null || !(this.cone > 0)) return;
    const thin = 2 * Math.abs(xe), key = [zs, thin, this.cone, this.aux, this.thick].join();
    if (key === this.thickKey) return;
    this.thickKey = key;
    const len = (this.thick - thin) * (this.aux ? 1 : -1) / this.cone, keep = this.thick;
    if (len <= 0 || zs + len > 600) { this.thick = null; this.clearStop('zl'); this.say(len > 0 ? 'The taper is longer than the lathe' : this.aux ? 'big end Ø: more than small end Ø' : 'small end Ø: less than big end Ø'); } else { this.jobNew(); this.setStop('zl', zs + len); this.thick = keep; }
  }
  tryThick(d) {
    const a = this.aux, zs = this.getStop('zr'), xs = this.getStop(a ? 'xo' : 'xi'), xe = this.getStop(a ? 'xi' : 'xo'), thin = 2 * Math.abs(xe), bar = 2 * Math.abs(xs);
    if (zs === null || xe === null) return this.say(zs === null ? 'Set start Z first' : a ? 'Set the small end Ø first' : 'Set the big end Ø first');
    if (d === null) { if (xs === null) return this.say(a ? 'Set the bar Ø first' : 'Set the hole Ø first'); d = bar; }
    if (a ? d <= thin : d >= thin) return this.say(a ? 'big end Ø: more than small end Ø' : 'small end Ø: less than big end Ø');
    if (xs !== null && (a ? d > bar : d < bar)) return this.say(a ? 'big end Ø: more than the bar has' : 'small end Ø: the hole is larger');
    this.thick = d; this.thickKey = ''; this.thickFollow(); return null;
  }
  applyThread(i) {
    const p = PICKS[i]; this.jobNew();
    this.setStop('xo', -(this.aux ? p.dia : tipDia(p, this.sharp)) / 2); this.setStop('xi', -(this.aux ? rootDia(p, this.sharp) : boreDia(p)) / 2);
    this.passes = threadPasses(p); this.pick = i;
  }
  // TAP: the thread gives the speed (about 1.5 m/min) and how many turns the length has
  tapPick(i, left, pitch) { this.pitch = left ? -Math.abs(pitch) : Math.abs(pitch); this.pick = i; this.pickLeft = left; this.setup = 0; if (i >= 12) this.tapSet.rpm = tapRpm(PICKS[i].dia); }
  tapTurns() { return this.tapLen > 0 && this.pitch ? this.tapLen / Math.abs(this.pitch) : 0; }
  tapOn() { return (this.mode === 13 && this.on) || !!this.g84; }
  tapNumber(code) {
    if (this.locked || this.mode !== 13) return;
    const n = this.takeNum(); if (!n) return;
    const s = this.tapSet, v = n.n, p = Math.abs(this.pitch); this.setup = 0;
    if (code === 291) { if (tapOk(v, s.back)) s.fwd = v; else this.say(v <= s.back ? 'Forward has to be more than back' : 'Forward: 0.25 to 20 turns'); }
    else if (code === 292) { if (tapOk(s.fwd, v)) s.back = v; else this.say('Back has to be less than forward'); }
    else if (code === 293) { if (v >= 10 && v <= 200) s.rpm = Math.round(v); else this.say('Speed: 10 to 200 for taps and dies'); }
    else if (!n.value) this.tapLen = null;
    else if (!p) this.say('Which thread? Pick it first');
    else if (n.value > 200 * p || n.value < p) this.say('Length: 1 to 200 turns');
    else this.tapLen = n.value;
  }
  tapRefused(out = false) {
    const bc = this.progCond(), kind = 'tap';
    if (bc) { this.cond(bc, kind, this.progBlock(), true); return true; }
    if (this.runDir() || Math.abs(this.rpm) > 0) { this.cond('spin', kind); return true; }
    if (this.tap.at > 0.1 && !out && !(this.tapAsk && this.setup)) { this.cond('inhole', kind); return true; }
    return false;
  }
  tapOutKey() {                                  // BACK OUT: running or paused at once, on a stopped machine it asks and START starts it
    if (this.tapOn()) {
      if (this.hold) { const t = this.progBlock(); if (t) return void this.say(t, true); this.trip = 0; }
      this.tap.backOut(); this.hold = false; return;
    }
    if (this.mode !== 13 || this.lockedBy('mode')) return;
    this.num = null; if (this.tapRefused(true)) return;
    this.tapAsk = true; this.setup = 1;
  }
  tapPrompt() {
    const t = this.tap, p = t.phase();
    if (this.hold) return this.progBlock() ? { text: this.progBlock(), kind: 1 } : t.stuck ? { text: t.stuck === 2 ? 'The spindle turns the wrong way' : 'The spindle does not turn: is the tap stuck?', kind: 2 } : { text: this.trip === 2 ? 'F/0/R was moved. START continues' : 'Paused', kind: 1 };
    return { text: p === 'back' ? 'Back: breaking the chip' : p === 'out' ? (t.full ? 'Full depth. Backing out' : 'Backing out') : 'Forward: follow with the tailstock', kind: 0 };
  }
  tapView() {
    if (this.mode !== 13 && !this.g84) return null;
    const g = this.g84, s = g || this.tapSet, on = this.tapOn(), p = on ? this.tap.phase() : '', q = p === 'done' ? '' : p, turns = g ? g.turns : this.tapTurns();
    return { fwd: r2(s.fwd), back: r2(s.back), rpm: Math.trunc(s.rpm), len: g ? null : this.tapLen, turns: turns ? r2(turns) : null, at: r2(this.tap.at), phase: q && this.hold ? 'hold' : q, go: q, left: g ? g.left : this.pickLeft, stuck: !!(q && this.hold && this.tap.stuck), ask: this.on || this.mode !== 13 || this.setup !== 1 ? '' : this.tapAsk ? 'out' : 'start' };
  }
  applyPick(i, left) {
    const p = PICKS[i]; if (!p) return;
    if (!p.dia) { if (this.m0 || this.mode === 13 || (this.on && [7, 9].includes(this.mode))) return; if (this.mode === 7) this.goJob(4, false); this.pitch = this.pitch < 0 ? -p.pitch : p.pitch; return; }
    if (this.lockedBy('mode')) return;
    if (this.mode === 13) return void this.tapPick(i, left, p.pitch);
    if (this.mode !== 7) this.goJob(7, !!this.lastIn[7], true);
    this.pickLeft = left; this.pitch = left ? -p.pitch : p.pitch; this.starts = 1; this.setup = 0; this.applyThread(i);
  }

  // ---------------------------------------------------------------- codes of the KW screens (h5/kw_ui.h)
  screenAction(code) { try { return this.screenIt(code); } catch (e) { if (e !== MODE_LOCK) throw e; this.say(this.modeWord()); } }
  screenIt(code) {
    if (!this.power) return;
    if (code < 256) return this.action(code, true);
    if (code !== 397) { this.hush(); if (code !== 1291) this.tripAsk = 0; }
    if (code === 1291) return void this.awayKey();
    if (code === 1292 || code === 1293) return void this.parkKey(code === 1292);
    if (code === 1305) { this.skip = true; return; }
    if (code === 1306) return void this.barHere();
    if (code === 1307) { this.latch = null; return; }
    if (code >= 1310 && code <= 1312) { if (this.on || !this.num) return; return void this.limNumber(code - 1310, this.takeNum().value); }
    if (code === 1313) return void this.parkNumber();
    if (code === 1294) return void this.pbpApply(!this.pbp, -1);
    if (code === 1295) { if (this.lockedBy('mode')) return; const n = this.takeNum(); if (!n) return; if (n.value < 0.01 || n.value > 20) return void this.say('A pass takes 0.01 to 20 mm'); return void this.pbpApply(undefined, Math.round(n.value * 1e4)); }
    if (code >= 1296 && code <= 1299) return void this.pbpApply(undefined, [500, 1000, 2000, 5000][code - 1296]);
    if (code === 1300) { if (this.mode === 7) this.pbpApply(undefined, 0); return; }
    if (manCode(code)) return this.manAction(code);
    if (this.mdNow === 'manual' && ((code >= 400 && code < 600) || code === 340)) { if (code === 340) this.manInside(!this.mn.inside); else this.manPick((code - 400) % 100, code >= 500); return; }
    if (code === 301) { this.num = null; this.parkStage = 0; return; }
    if (code === 304) { this.setGuide(null); return; }
    if (code === 341) { if (this.on) return; const n = this.num; this.num = !n ? { d: '', f: 0 } : n.f < 0 ? { d: n.d, f: 0 } : n; this.numSync(); return; }
    if (code === 347) { if (!this.on && this.num) { this.setup = 0; this.shiftOrigin('z', this.takeNum().value); } return; }
    if (code === 348) return void this.measured();
    if (code === 379) { this.limitsOk = true; return; }
    if (code === 1264) return void this.deepOk();
    if (code === 1262 || code === 1263) { if (this.lockedBy('mode')) return; const n = this.takeNum(); if (!n) return; this.setup = 0; return void this.passLimSet(code - 1262, n.value); }
    if (code >= 1265 && code <= 1268) {                  // SCALES: counts per mm X and Z, the limit, the wait
      if (this.lockedBy('mode')) return; const n = this.takeNum(); if (!n) return;
      const no = code < 1267 ? (n.n > 0 ? this.scaleSet(code === 1265 ? 'x' : 'z', { mm: n.n }) : 'Scale: 10 to 5000 counts per mm') : this.scaleSetAll(code === 1267 ? { limit: n.value } : { wait: Math.trunc(n.n) });
      if (no) this.say(no); return;
    }
    if (code >= 1269 && code <= 1274) {
      if (this.lockedBy('mode')) return;
      if (code === 1274) { this.sc.nut = !this.sc.nut; return; }
      const k = code % 2 ? 'x' : 'z', c = this.sc[k];
      if (code === 1273) this.sc.sep = !this.sc.sep; else this.scaleSet(k, code < 1271 ? { on: !c.on } : { rev: !c.rev }); return;
    }
    if (code >= 400 && code < 600) return void this.applyPick((code - 400) % 100, code >= 500);
    if (code === 295) return void this.tapOutKey();
    if (this.lockedBy(code === 342 ? 'startover' : (code >= 370 && code <= 372) || (code >= 375 && code <= 377) ? 'limits' : code >= 600 ? 'program' : 'mode')) return;
    if (code === 290) return void this.goJob(13, false);
    if (code >= 291 && code <= 294) return void this.tapNumber(code);
    if (code === 296) { if (this.mode === 13) { this.setup = 0; this.pickLeft = !this.pickLeft; this.pitch = this.pitch ? -this.pitch : 0; } return; }
    if (code >= 600) { const n = this.names()[code - 600]; if (n) this.choose(n); return; }
    if (code >= 385 && code < 397) return void this.taper(TAPERS[code - 385].ratio);
    if (code >= 350 && code <= 352) { const v = this.num ? this.num.n : 0; this.num = null; return void this.taper(!(v > 0) ? 0 : code === 350 ? (v <= 80 ? ratioOf.half(v) : 0) : code === 351 ? (v <= 160 ? ratioOf.full(v) : 0) : ratioOf.n(v)); }
    if (code >= 370 && code <= 372) return void this.limSet(code - 370, this[code === 372 ? 'x' : 'z']);
    if (code >= 375 && code <= 377) return void this.limClear(code - 375);
    if (code >= 381 && code <= 383) return void this.cutNumber(code);
    if (code >= 310 && code < 340) return void this.fieldAction(Math.floor(code / 10) - 31, code % 10);
    if (code !== 380 && code !== 340 && code !== 346) this.setup = 0;
    if (code === 340) this.sideKey();
    else if (code === 342) { this.jobNew(); this.still = 0; this.mn.hx = null; }
    else if (code === 343) this.onePass(0);
    else if (code === 344) this.onePass(0.05);
    else if (code === 345) { this.sharp = !this.sharp; if (this.mode === 7 && this.pick >= 12) this.applyThread(this.pick); }
    else if (code === 346) this.prep();
    else if (code === 349) this.finish = { 0: 0.05, 0.05: 0.1, 0.1: 0.2, 0.2: 0 }[this.finish] ?? 0.1;
    else if (code === 378) this.rough = !this.rough;
    else if (code === 380) this.goJob(6, false, false, true);
    else if (code === 384) this.edgeTail = !this.edgeTail;
  }
  fieldAction(kind, f) {                          // 0 = typed number, 1 = here, 2 = clear
    if (kind === 2) { if (f === 9) f = 2; if (f === 0 || f === 2) this.thick = null; if (f === 0) this.len = null; this.setup = 0; for (const k of KEYS) if (f === 0 || k === F[f]) this.clearStop(k); return; }
    const typed = kind === 0, n = typed ? this.takeNum() : null;
    if (typed && !n) return;
    this.setup = 0;
    if (f === 5) { const v = typed ? Math.round(n.n) : 0; if (v > 0) this.passesSet(Math.min(999, v)); return; }
    if (f === 6) {
      if (this.mode === 13) { if (typed && n.value > 0 && n.value <= 25.4) this.tapPick(-1, this.pickLeft, n.value); return; }
      if (typed && this.mode !== 7 && n.value > 1) return void this.say('Too much: feed is up to 1 mm per rev');
      if (typed && n.value > 0 && n.value <= 25.4) { this.pitch = this.pitch < 0 ? -n.value : n.value; if (this.mode === 7) this.pick = -1; }
      return;
    }
    if (f === 7 && !typed) { const r = this.roles(); if (!this.tryStop(r[2], this.x, false)) this.tryStop(r[0], this.z, false); return; }
    if (f === 9) return void this.tryThick(typed ? n.value : null);
    if (f < 1 || f > 4) return;
    if (this.cutoff && f <= 2) { const len = typed ? n.value : r4(this.z - (this.edgeTail ? 0 : this.blade)); if (len < 0) this.say('The part has no length here'); else { this.jobNew(); this.len = len; } return; }
    this.tryStop(F[f], typed ? (f <= 2 ? n.value : -n.value / 2) : this[F[f][0]], typed);
  }
  cutNumber(code) {
    const n = this.takeNum(); if (!n) return;
    this.setup = 0; const v = n.value;
    if (code === 381) { if (v < 0.5 || v > 6) this.say('The blade is 0.5 to 6 mm wide'); else this.blade = v; } else if (code === 383) { if (v > 0 && v < 0.2) this.say('At least 0.2 mm, or 0 for none'); else this.peck = v; } else if (this.cutoff) { if (v > 600) this.say('Z is outside the lathe'); else { this.jobNew(); this.len = v; } }
  }
  taper(q) { this.num = null; this.setup = 0; if (!(q > 0 && q <= 12)) return; if (this.mode !== 3) this.goJob(3, !!this.lastIn[3]); this.jobNew(); this.cone = q; this.ratioSet = true; }
  prep() {                                         // before the thread: the bar or the hole on size
    const i = this.pick, p = PICKS[i]; if (!p || !p.dia) return;
    const ext = [4, 7].includes(this.mode) ? this.aux : true, left = this.pickLeft;
    if (this.mode === 4) this.jobAt = -1;
    this.goJob(4, !ext, true); this.setStop(ext ? 'xi' : 'xo', -prepDia(p, ext) / 2); this.pick = i; this.pickLeft = left;
  }
  // ---- PASS BY PASS (kwPbp* in h5/kw_glue.h). Depth is the radius (FACE: Z) in du
  pbpOn() { return this.pbp && [4, 5, 7].includes(this.mode); }
  // how much is gone: before the first pass the Pi says it (still), later only the passes (kwPbpGone). A finished pass ends still, a stopped first one does not
  pbpGone(depth) { const on = Math.trunc(Math.round(this.stillNow() * 1e4) / 2); return this.pbpDone > 0 ? this.pbpDone : on > 0 && on < depth ? depth - on : 0; }
  onNow() { const z = this.pbpDone > 0 && this.pbpSizes(); return z && this.pbpDone < z.depth ? 2 * (z.depth - this.pbpDone) / 1e4 : this.stillNow(); }
  pbpAll() { return Math.max(1, this.pbpRun ? this.pbpSaved : this.passes); }
  pbpSuggest(depth) {                                // THREAD: the depth ELS suggests, the plan of all passes counted from what is cut
    const n = this.pbpAll(), g = this.pbpGone(depth), c = g / depth;
    for (let k = 1; k <= n; k++) { const cum = k >= n ? 1 : 1 - Math.pow(1 - k / n, 1.25); if (cum > c + 0.004) return Math.max(1, Math.round(cum * depth) - g); }
    return Math.max(1, depth - g);
  }
  pbpEachFn(depth) {                                 // radius (FACE: Z) of the next pass; a rest below 0.005 goes in the same pass
    const rem = depth - this.pbpGone(depth); if (rem <= 0) return 0;
    let e = this.mode === 7 ? (this.pbpTake > 0 ? Math.trunc(this.pbpTake / 2) : this.pbpSuggest(depth)) : this.mode === 5 ? this.pbpTake : Math.trunc(this.pbpTake / 2);
    e = Math.max(1, Math.min(e, rem));
    return rem - e < 50 ? rem : e;
  }
  pbpApply(on, take) {
    this.hush();
    if (this.lockedBy('mode') || ![4, 5, 7].includes(this.mode)) return;
    if (on !== undefined && on !== this.pbp) {
      this.pbp = on; this.setup = 0; if (on) this.awayPbp();
      if (!on && this.done === 2) { this.done = 0; this.take = 0; } else if (on && this.done === 0 && this.end === '') this.take = 0;
    }
    if (take >= 0) { this.pbpTake = take; if (this.done === 2 && this.mode !== 7) this.take = take / 1e4; this.setup = 0; }
  }
  pbpEnd(run, done, n, ok) {
    if (run) { this.passes = this.pbpSaved; this.pbpRun = false; }
    const rest = this.pbpRest; this.pbpRest = false;
    if (!run && !rest) return;
    const depth = this.pbpDepth;
    if (ok) { done = run ? (done > 0 ? done : this.pbpGone(depth)) + this.pbpEach : depth; n++; if (!run || depth - done <= 50) return; this.end = 'pass'; }
    this.pbpDone = done; this.pbpN = n;
    if (done > 0 && this.pbpOn()) { this.done = 2; this.take = this.mode === 7 ? 0 : this.pbpTake / 1e4; if (ok && this.mode === 7) this.pbpTake = 0; }
  }
  pbpSizes() {                                       // kwJobSizes(): start, end and depth of the cycle, null when a size is missing
    if (![4, 5, 7].includes(this.mode)) return null;
    const du = (v) => Math.round(v * 1e4), r = this.roles(), g = r.map((k) => this.getStop(k));
    if (g.some((q) => q === null)) return null;
    const v = g.map((q, i) => (i >= 2 ? Math.abs(du(q)) : du(q))), face = this.mode === 5, depth = face ? Math.abs(v[1] - v[0]) : Math.abs(v[2] - v[3]);
    if (depth <= 0) return null;
    return { start: face ? v[0] : 2 * v[2], fin: face ? v[1] : 2 * v[3], depth, face, thread: this.mode === 7 };
  }
  pbpNextText() {
    const z = this.pbpSizes(); if (!z) return 'Next pass?';
    const each = this.pbpEachFn(z.depth), sign = z.fin < z.start ? -1 : 1, k = z.face ? 1 : 2, done = Math.min(this.pbpGone(z.depth), z.depth), last = each >= z.depth - done;
    const tv = z.start + sign * k * (done + each), to = this.dia(z.face ? tv : Math.abs(tv)), off = this.dia(k * each);
    return `${last ? 'Last pass: ' : 'Next pass: '}${z.face ? '' : 'Ø '}${off}${z.thread ? ' deeper' : ' off'}${z.thread && this.pbpTake <= 0 ? ' (suggested)' : ''}, to ${z.face ? 'Z ' : 'Ø '}${to}`;
  }
  pbpView() {
    if (!this.pbpOn()) return null;
    const z = this.pbpSizes();
    let at = null, next = null, left = null, suggest = null, last = false;
    if (z) {
      const done = Math.min(this.pbpGone(z.depth), z.depth), each = this.pbpEachFn(z.depth), sign = z.fin < z.start ? -1 : 1, k = z.face ? 1 : 2;
      at = r4((z.start + sign * k * done) / 1e4); left = r4(Math.abs(z.fin - z.start - sign * k * done) / 1e4);
      if (each > 0 && (z.thread || this.pbpTake > 0)) next = r4((z.start + sign * k * (done + each)) / 1e4);
      if (z.thread && each > 0) suggest = r4(k * this.pbpSuggest(z.depth) / 1e4);
      last = each >= z.depth - done && z.depth > done && (z.thread || this.pbpTake > 0);
    }
    return { take: r4(this.pbpTake / 1e4), n: this.pbpN, at, next, left, suggest, last };
  }
  phase() {                                          // kwPhase(): the state of a pass cycle in words
    if (this.mode === 9) return this.tripOn ? ['away', 'GOING AWAY'] : this.tripBack ? ['approach', 'GOING BACK'] : this.awayOn ? ['away', 'TOOL AWAY'] : ['', ''];
    if (![3, 4, 5, 6, 7].includes(this.mode)) return ['', ''];
    const total = this.opTotal();
    if (this.locked) {
      if (this.tripOn) return ['away', 'GOING AWAY'];
      const seg = this.run && this.run.cycle ? (this.run.seg || this.run.segs[this.run.i]) : null;
      if (this.holdState() === 2) return ['held', 'PAUSED'];
      if (seg && seg.kind === 'cut' && seg.op <= total) return ['cutting', this.pbpRun ? `CUTTING ${this.pbpN + 1}` : `CUTTING ${seg.op} of ${total}`];
      if (seg && (seg.kind === 'out' || seg.kind === 'back')) return ['back', 'GOING BACK'];
      return ['approach', 'GOING IN'];
    }
    if (this.awayOn) return ['away', 'TOOL AWAY'];
    if (this.end === 'estop') return ['stopped', 'STOPPED'];
    if (this.end === 'stopped' || this.end === 'error') return ['stopped', 'STOPPED'];
    if (this.done === 2) return ['next', 'NEXT PASS?'];
    if (this.done === 1) return ['done', 'DONE'];
    return ['ready', 'READY'];
  }
  onePass(deeper) {
    if (!this.done || (deeper && this.mode !== 7) || this.cutoff || (this.pbpOn() && this.done === 2)) return;
    if (deeper) { const k = this.roles()[3]; this.setStop(k, this.getStop(k) + (k === 'xi' ? deeper : -deeper)); }
    if (!this.once) this.once = this.passes;
    this.passes = 1; this.take = 2 * deeper; this.done = 2; this.setup = 0;
  }
  measured() {
    if (this.on || !this.num) return;
    const d = this.takeNum().value; this.setup = 0;
    if (!(d > 0 && d <= MAX_DIA)) return void this.say('That Ø is not possible');
    if (this.latch) { const at = this.latch.at; this.latch = null; this.shiftOrigin('x', this.x - (at - this.org.x + d / 2)); return; }      // the zero comes from the REMEMBERED place
    if (this.awayMeasured(d)) return;
    const there = same(this.mach('x'), this.endX);
    if (!(this.done && (this.mode === 4 || (this.mode === 6 && !this.cutoff)) && !(this.awayOn && !there))) {      // driven off the park place: a new tool touches the Ø
      if ((this.done || this.awayOn) && same(this.x + this.org.x, this.endX)) return void this.say('Touch the Ø with the tool, then type it');
      this.shiftOrigin('x', -d / 2); return;
    }
    const k = this.roles()[3], out = k === 'xi', fin = 2 * Math.abs(this.getStop(k)), left = (d - fin) * (out ? 1 : -1);
    const between = this.pbpOn() && this.mode === 4 && this.done === 2 && this.pbpDone > 0 && !this.once;       // measured between the passes
    const st = 2 * Math.abs(this.getStop(this.roles()[2])), at = between ? st + (out ? -2 : 2) * this.pbpDone / 1e4 : fin;
    if (Math.abs(d - at) > 2) return void this.say('More than 2 mm off: measure again');
    this.typed.xo = this.typed.xi = true;          // the sizes keep their numbers, only the place of X changes
    this.shiftOrigin('x', quant(this.x + (at - d) / 2));
    if (between && left > 0.005) { this.pbpDone = Math.max(0, Math.trunc(Math.round((out ? st - d : d - st) * 1e4) / 2)); this.take = this.pbpTake / 1e4; } else if (left > 0.005) { this.onePass(0); this.take = r4(left); } else { this.jobNew(); this.done = 1; this.say(left < -0.005 ? 'Too much came off: Ø is under size' : 'On size'); }
  }
  // a new zero: typed sizes keep their number, sizes set with SET HERE, the guide target and the limits keep their place
  shiftOrigin(ax, newPos) {
    const d = quant(this[ax] - newPos), still = this.awayOn && this.awayStill;
    if (ax === 'x') { this.skip = false; this.latchDrop('X was set again'); }
    this.wayGone = null; if (ax === 'z' && this.awayOn) this.awayZNew = true;
    this[ax] = r4(this[ax] - d); this.org[ax] = r4(this.org[ax] + d); this.zero[ax] = true;
    for (const k of KEYS) if (k[0] === ax && this.getStop(k) !== null && !this.typed[k]) this.setStop(k, this.getStop(k) - d, false);
    if (this.guide && this.guide.axis === ax) this.guide.target -= d;
    if (still) this.stillSig = this.stillSigNow();
  }

  // ---------------------------------------------------------------- TOOL AWAY / BACK TO CUT (h5/kw_away.h). Depths in du, places in the machine (shown + org)
  mach(ax) { return r4(this[ax] + this.org[ax]); }
  gcTripping() { return this.mode === 9 && (this.awayOn || this.tripOn || this.tripBack); }
  parkPlan(outer, front, inside) {
    const lims = this.lim.some((l) => l !== null), own = this.park;
    if (lims && !this.limitsOk) return this.lim[0] !== null ? 'Is the chuck limit still right?' : 'Are the limits still right?';
    if (own && !(this.zero.x && this.zero.z)) return 'PARK is counted from the zeros: set X and Z first';
    if (own && own.z > front) return 'PARK is behind the face: set PARK HERE again';
    let z = own ? own.z : front - 50, x = own ? own.x : outer - 5;
    if (this.lim[1] !== null) z = Math.max(z, this.limShown(1));
    if (inside && z > front - 2) return 'No room in front of the hole: the tailstock limit is too close';
    if (!inside) x = Math.min(x, outer - SAFE);
    if (this.lim[2] !== null) x = Math.max(x, this.limShown(2));
    if (!inside && x > outer - SAFE + 0.006) return 'No room to take X out: the X limit is too close';
    const m = (ax, v) => r4(quant(v) + this.org[ax]);
    Object.assign(this.way, { z: m('z', z), x: m('x', x), front: m('z', front), goX: !inside || !!own });
    return '';
  }
  wayPlan() {
    const needZ = this.mode !== 6, inside = this.inside, g = (k) => this.getStop(k);
    if (['xo', 'xi', ...(needZ ? ['zr', 'zl'] : [])].some((k) => g(k) === null)) return 'Set the sizes first';
    if (!needZ && inside && !this.zero.z) return 'Where is the face? Set Z first';
    const zr = needZ ? g('zr') : this.z; const front = !this.zero.z ? zr : needZ ? frontOf(zr) : 0;
    const no = this.parkPlan(g('xo'), front, inside); if (no) return no;
    const w = this.way; w.kind = inside ? 'in' : this.mode === 5 ? 'face' : 'out';
    if (this.mode === 5) w.first = r4(quant(this.aux ? zr - SAFE : g('zl') + SAFE) + this.org.z);
    if (inside) {
      if (this.z > front + 0.1 && this.x < g('xo') - 0.1) return 'The tool is outside the hole: drive it in front of the face first';
      w.first = r4(quant(g('xi') + SAFE) + this.org.x);
    }
    return '';
  }
  wayText() { const w = this.way; return `Ø ${this.dia(Math.round(2e4 * Math.abs((w.goX ? w.x : this.mach('z') > w.front ? Math.max(w.first, this.mach('x')) : this.mach('x')) - this.org.x)))} Z ${this.dia(Math.round(1e4 * (w.z - this.org.z)))}`; }
  tripRefused() {
    if (this.estop) return 'Machine is off: press RESET';
    if (this.carLock) return CL_START;
    if (!this.ena.x) return 'The X motor is off';
    if (!this.ena.z) return 'The Z motor is off';
    return this.mode === 9 ? this.gcWay() : this.wayPlan();
  }
  awayForget(why) {                                // the way back is gone: it says why, until the next job
    if (!this.awayOn && !this.tripOn) return;
    this.awayOn = this.tripOn = false; this.tripAsk = 0; this.awayOp = 1; this.awayCut = this.resSurf = -1; this.awayZNew = false; this.grooveZ = null;
    if (this.mode === 9 && this.m0) this.finishRun('stopped');
    this.wayGone = why;
  }
  opTotal() { return this.mode === 6 ? this.passes : this.passes * this.starts; }
  depthAll() { const g = (k) => Math.round(this.getStop(k) * 1e4); return this.mode === 5 ? Math.abs(g('zl') - g('zr')) : Math.abs(g('xi') - g('xo')); }
  depthAt(op) {                                    // how much is off after that many passes
    const d = this.depthAll(), n = this.passes;
    if (this.mode === 6) return Math.round(d * Math.min(op, n) / Math.max(1, n));
    const p = op <= 0 ? 0 : Math.floor((op + this.starts - 1) / this.starts);
    return p >= n && !this.pbpRun ? d : Math.round(d * (1 - this.leftAfter(p)));
  }
  tripBook() {                                     // the cycle is broken off: what is cut, and with which pass it goes on
    const total = this.opTotal(), r = this.run, s = r.seg || r.segs[r.i], op = s ? s.op : total + 1, cutting = !!s && (s.kind === 'cut' && (this.mode !== 7 || this.starts > 1 || s.synced)), over = !!s && ['out', 'back'].includes(s.kind);
    const full = op >= 1 && op <= total && over && !r.redo, next = op < 1 ? 1 : full ? op + 1 : Math.min(op, total + 1), last = next > total, run = this.pbpRun, once = this.once > 0;
    let cut = op < 1 ? -1 : this.depthAt(full || last || ((cutting || over) && this.mode !== 6) ? Math.min(op, total) : op - 1), surf = this.depthAt(next - 1);
    if (this.mode === 6 && op >= 1 && !full && !last) cut = Math.max(cut, Math.round(Math.abs(this.x - this.getStop(this.roles()[2])) * 1e4));      // the groove is as deep as the blade stands
    if (op < 1 || cut <= 0) cut = -1;
    const thin = !full && op >= 1 && op === this.resOp && this.resSurf >= 0; if (thin) surf = Math.min(surf, this.resSurf);
    const pd = this.pbpDone, pn = this.pbpN;
    this.hold = this.held2 = false; this.hush();
    if (once && !last) this.done = 2;
    else { this.jobNew(); this.done = last ? 1 : 0; this.pbpEnd(run, pd, pn, last); if (last) this.still = 0; }
    this.end = 'away';
    const pass = !run && !once && !last;
    this.awayOp = pass ? next : 1; this.awayCut = pass ? cut : -1; this.awaySurf = pass ? surf : -1;
    this.awayTyped(op >= 1);
    if (thin && pass) this.resSurf = Math.max(0, surf);
  }
  awayTyped(inCut) {                               // from now on the sizes are numbers: they go with a new zero
    if (this.grooveZ === null || inCut) this.grooveZ = r4(this.z);
    this.awayStill = this.stillNow() > 0; this.awayZNew = false; this.awayPhase = this.org.z; this.resSurf = -1;
    if (this.mode !== 6 || this.cutoff) this.grooveZ = null;
    for (const k of KEYS) this.typed[k] = true;
  }
  tripMoves() {                                    // first off the metal, then along; never two axes at once
    const w = this.way, segs = [], s = { x: w.x - this.org.x, z: w.z - this.org.z, first: w.first - this.org[w.kind === 'face' ? 'z' : 'x'], front: w.front - this.org.z }, e = 1e-6; let x = this.x, z = this.z;
    const go = (to) => { segs.push({ op: this.op, kind: 'away', ...to }); if (to.x !== undefined) x = to.x; if (to.z !== undefined) z = to.z; };
    if (w.kind === 'face' && x > s.x + e && (this.aux ? z > s.first + e : z < s.first - e)) go({ z: s.first });
    if (w.kind === 'in' && z > s.front + e && x < s.first - e) go({ x: s.first });
    if (w.kind !== 'in' && x > s.x + e) go({ x: s.x });
    go({ z: s.z });
    if (w.goX) go({ x: s.x });
    const c = new Cycle(segs, this.op); c.trip = 'away'; return c;
  }
  tripGo() { this.tripBook(); this.tripWant = false; this.tripOn = true; this.run = this.tripMoves(); this.mark(); }
  tripOver(end = '') {
    this.on = this.tripOn = false; this.tripWant = this.hold = this.held2 = false; this.run = null; this.setup = 0; this.note = null; this.endX = this.mach('x'); this.awayOn = true; this.end = 'away';
    if (end) { this.end = end; this.awayForget(end === 'estop' ? WAY_ESTOP : WAY_LOST); }
  }
  backOp() { return !this.awayOn ? 1 : this.done === 1 ? this.opTotal() + 1 : this.done === 2 ? 1 : Math.max(1, this.awayOp); }
  backText() {                                     // "pass 3 of 5 to Ø 28.4"
    if (this.done === 1) return 'nothing left to cut';
    if (this.done === 2 && this.once) return this.take > 0 ? `one pass, Ø ${this.fmtLen(this.take, 3)} off` : 'one pass at the same size';
    if (this.done === 2) { const t = this.pbpNextText(); return t[0].toLowerCase() + t.slice(1); }
    const op = this.backOp(), r = `pass ${op} of ${this.opTotal()}`; if (this.mode === 3) return r;
    this.pbpRest = this.pbpDone > 0; const at = this.depthAt(op); this.pbpRest = false;
    const du = (k) => Math.round(this.getStop(k) * 1e4);
    if (this.mode === 5) return `${r} to Z ${this.dia(this.aux ? du('zr') + at : du('zl') - at)}`;
    const k = this.roles()[2]; return `${r} to Ø ${this.dia(2 * Math.abs(du(k) + (k === 'xo' ? at : -at)))}`;
  }
  backRefused() {
    if (!this.awayOn || !passMode(this.mode)) return false;
    const inside = this.inside, needZ = this.mode !== 6, g = (k) => this.getStop(k);
    if (g('xo') === null || g('xi') === null || (!inside && !needZ) || (needZ && g('zr') === null)) return false;
    if (this.z <= (needZ ? g('zr') : 0) + 0.1) return false;
    if (inside ? this.x >= g('xi') - 0.1 : this.x <= g('xo') + 0.1) return false;
    this.say(inside ? 'The tool is outside the hole: drive it in front of the face first' : 'The tool is over the part: drive X out first'); return true;
  }
  awayMeasured(d) {                                // the measured Ø of the last cut while the tool is away: the place of X, and the pass that comes next
    if (!this.awayOn || this.done || this.awayCut < 0 || !same(this.mach('x'), this.endX) || !(this.mode === 4 || (this.mode === 6 && !this.cutoff))) return false;
    const r = this.roles(), out = r[3] === 'xi', D = Math.round(d * 1e4), at = 2 * Math.abs(Math.round(this.getStop(r[2]) * 1e4)) + (out ? -2 : 2) * this.awayCut;
    if (Math.abs(D - at) > 20000) { this.say('More than 2 mm off: measure again'); return true; }
    const more = Math.trunc((out ? D - at : at - D) / 2), cut = this.awayCut - more, surf = this.awaySurf - more, total = this.opTotal(), lim = Math.round(this.passLim[this.alu ? 1 : 0] * 1e4); let op = this.awayOp;
    this.pbpRest = this.pbpDone > 0; while (op > 1 && 2 * (this.depthAt(op) - surf) > lim) op--; while (op <= total && this.depthAt(op) <= surf + 25) op++; this.pbpRest = false;
    this.shiftOrigin('x', quant(this.x + (at - D) / 2e4));
    if (op > total) { this.jobNew(); this.done = 1; this.say(cut > this.depthAll() + 25 ? 'Too much came off: Ø is under size' : 'On size'); return true; }
    this.awayOp = op; this.awayCut = cut; this.awaySurf = surf; this.resSurf = Math.max(0, surf); return true;
  }
  awayPbp() {                                      // PASS BY PASS on while the cycle waits: on from what is cut
    if (!this.awayOn || this.done || this.awaySurf <= 0 || this.awayOp <= 1) return;
    this.pbpDone = this.awaySurf; this.pbpN = this.awayOp - 1; this.done = 2; this.take = this.mode === 7 ? 0 : this.pbpTake / 1e4; this.awayOp = 1; this.awayCut = this.awaySurf = -1;
  }
  tripStands() { const s = this.run && this.run.seg; return !this.on || (this.hold && (this.mode === 9 ? this.holdState() === 2 : this.held2 || this.spinOff() || !!(s && s.wait !== undefined && !s.synced))); }
  awayCan() { return !this.tripOn && (this.mode === 9 ? this.locked && !this.g84 : passMode(this.mode) && this.mode < 8 && !this.manual()); }
  awayKey() {
    if (this.tripAsk) { this.tripAsk = 0; return; }
    if (this.tripOn) return void this.say('On the way out. STOP stops it');
    if (!this.awayCan()) return void this.say(this.mode === 9 ? 'The program is not running' : 'TOOL AWAY is for cycles and programs');
    if (this.mdNow === 'manual') throw MODE_LOCK;
    if (this.awayOn && !this.on) {
      if (this.mode === 9) { if (!this.gcBackRefused()) this.tripAsk = 2; return; }
      if (this.setup) this.setup = 0; else if (!this.startRefused()) { if ((this.mode === 6 ? ['xo', 'xi'] : KEYS).some((k) => this.getStop(k) === null)) this.say('Set the sizes first'); else if (!this.num) this.askStart(); }
      return;
    }
    const no = this.tripRefused(); if (no) return void this.say(no);
    if (!this.tripStands()) { this.tripWant = true; return; }
    this.setup = 0; this.tripAsk = 1;
  }
  tripPress(on) {
    if (!this.tripAsk) return false;
    const ask = this.tripAsk;
    if (!this.tripStands() || !this.awayCan()) { this.tripAsk = 0; return false; }
    if (!on || ask === 2) { if (!on) this.tripAsk = 0; return !on; }
    this.tripAsk = 0;
    const no = this.tripRefused(); if (no) { this.say(no); return true; }
    if (this.on) { this.tripWant = true; this.hold = this.held2 = false; } else if (this.mode === 9) this.gcGo(1);
    else { this.wayGone = null; this.on = true; this.op = 0; this.setup = 0; this.hold = this.held2 = false; if (!this.awayOn) this.awayTyped(false); this.tripOn = true; this.run = this.tripMoves(); if (this.trace) this.trace = [[this.x, this.z]]; }
    return true;
  }
  parkPut(x, z) {                                  // kwParkPut: false = refused, the reason is said
    const no = (t) => { this.say(t); return false; };
    if (!this.zero.x || !this.zero.z) return no('PARK is counted from the zeros: set X and Z first');
    if (z > -2) return no('PARK has to be in front of the face, at least Z -2');
    if (x > 0) return no('PARK has to be on your side of the centre');
    if (-2 * x > MAX_DIA) return no('Ø 250 is the maximum');
    if (z < -600) return no('Z is outside the lathe');
    this.park = { x: r4(x), z: r4(z) }; return true;
  }
  parkKey(here) {
    if (this.on && !this.m0) return;
    this.parkStage = 0;
    if (!here) { this.park = null; return; }
    this.parkPut(this.x, this.z);
  }
  parkNumber() {                                   // TYPE for TOOL AWAY: first the Ø, then the distance in front of the face
    if (this.on || !this.num) return;
    const d = this.takeNum().value; if (this.on && !this.m0) { this.parkStage = 0; return; }
    if (!this.parkStage) { if (!(d > 0 && d <= MAX_DIA)) return void this.say('That Ø is not possible'); this.parkTypedX = d; this.parkStage = 1; return; }
    this.parkStage = 0; this.parkPut(-this.parkTypedX / 2, -d);
  }
  // SET HERE on the bar (kwBarHere): X is remembered; MEASURED Ø then counts the zero from that place. Dropped with a message when it is worth nothing
  barHere() {
    if (this.lockedBy('zero')) return;
    if (this.alarm()) return void this.say(this.alarm());
    if (!this.ena.x && !this.sc.x.on) return void this.say('The X motor is off');
    this.latch = { at: this.mach('x'), org: this.org.x };
  }
  latchDrop(why) { if (!this.latch) return; this.latch = null; this.say(`The remembered X is dropped: ${why}`); }
  latchTick() {
    if (!this.latch) return;
    if (this.alarm()) this.latchDrop('the machine stopped');
    else if (this.on || this.m0) this.latchDrop(this.on ? 'a cycle started' : 'the tool changed');
    else if (this.org.x !== this.latch.org) this.latchDrop('X was set again');
    else if (!this.ena.x && !this.sc.x.on) this.latchDrop('X may have moved');
  }
  limNumber(i, d) {                                // kwLimNumber: typed limit
    if (this.lockedBy('limits')) return;
    if (i === 2 ? !(d > 0 && d <= MAX_DIA) : d > 600) return void this.say(i === 2 ? 'That Ø is not possible' : 'Z is outside the lathe');
    this.limSet(i, i === 2 ? -d / 2 : i === 0 ? d : -d);
  }
  // ---- the program: back along its own trail to an open place, from there X out, Z to the park place, and the same way back
  gcMovedOff() { return !same(this.mach('x'), this.gcPause.x) || !same(this.mach('z'), this.gcPause.z); }
  gcResumed(g) { if (this.gcMovedOff() || g.stuck || !g.pts.length) { g.pts = [{ x: this.x, z: this.z }]; g.chkPt = 0; g.stuck = false; } g.feeding = false; }
  gcWay() {
    const g = this.gcRun(); if (this.g84) return 'Not while the tap is in';
    if (this.m0 && (this.gcMovedOff() || g.stuck) && !g.open(this)) return 'Drive the tool in front of the face first';
    this.way.kind = 'out'; return this.parkPlan(Math.min(g.outer ?? this.x, 0), frontOf(g.front), false);
  }
  gcRun() { return this.run && this.run.g ? this.run.g : this.run; }
  gcTrip(g, segs, trip) { for (const s of segs) { s.op = this.op; if (s.x !== undefined) s.x = Math.max(quant(s.x), this.limShown(2) ?? -1e9); if (s.z !== undefined) s.z = Math.max(quant(s.z), this.limShown(1) ?? -1e9); } const c = new Cycle(segs, this.op); Object.assign(c, { trip, g, cmd: g.cmd, perRev: g.perRev, progress: () => g.progress() }); return c; }
  gcLeave() {
    const g = this.gcRun(), no = this.gcWay(), segs = []; if (no) this.say(no);
    if (this.sp.dir !== 5 && (this.progBlock() || this.trip || this.spinOff())) this.gcM5();
    this.tripWant = false; this.tripOn = true; this.hold = false; g.move = null; g.queue = [];
    let i = g.pts.length - 1;
    for (; i >= 0; i--) { segs.push({ kind: 'away', ...g.pts[i] }); if (i <= g.chkPt && g.open(g.pts[i])) break; }
    g.openPt = Math.max(i, 0);
    if (i >= 0 && !no) { const wx = this.way.x - this.org.x, wz = this.way.z - this.org.z, xp = Math.min(wx, g.pts[i].x); segs.push({ kind: 'away', x: xp }, { kind: 'away', z: wz }, { kind: 'away', x: wx }); }
    this.run = this.gcTrip(g, segs, 'away');
  }
  gcM5() { this.sp.dir = 5; this.sp.cmdAt = this.clock; this.sp.rpm = this.sp.css = 0; }
  gcOver(trip) {                                   // the program tool is at the park place, or back in front of its cut
    const g = this.run.g; this.run = g;
    if (trip === 'away') { this.tripOn = false; if (this.sp.dir !== 5) this.gcM5(); this.hold = false; this.hush(); this.awayOn = true; this.awayZNew = false; this.endX = this.mach('x'); this.endZ = this.mach('z'); this.on = false; this.m0 = true; this.mark(); return; }
    this.tripBack = false; g.restore(); g.pts.length = g.chkPt + 1;
  }
  gcGo(what) {
    const g = this.gcRun(), s = g.chk;
    if (what === 1) { this.gcResumed(g); g.chk = g.snap(this); g.chkPt = g.pts.length - 1; }
    else { Object.assign(this.sp, { dir: s.sp.dir, rpm: s.sp.rpm, css: s.sp.css, cap: s.sp.cap }); this.awayOn = false; }
    this.tripAsk = 0; this.trip = 0; this.sp.cmdAt = this.clock; this.mark(); this.m0 = false; this.on = true;
    if (what === 1) return void this.gcLeave();
    this.tripBack = true;
    const segs = [], o = g.pts[g.openPt];
    if (g.open(o)) { const xp = Math.min(this.way.x - this.org.x, this.x, o.x); segs.push({ kind: 'rapid', x: xp }, { kind: 'rapid', z: o.z }); }
    for (let i = g.openPt; i <= g.chkPt; i++) segs.push({ kind: 'rapid', ...g.pts[i] });
    this.run = this.gcTrip(g, segs, 'back');
  }
  gcBackRefused() {
    const g = this.gcRun(), s = g.chk, spin = [3, 4].includes(s.sp.dir) && this.progBlock(), no = this.carLock ? CL_START : !this.ena.x ? 'The X motor is off' : !this.ena.z ? 'The Z motor is off' : spin;
    if (no) { this.say(no, no === spin); return true; }
    const open = g.open(g.pts[g.openPt]);
    if (open && (this.z <= g.front + 0.006 || this.x <= this.way.x - this.org.x + 0.006 || (g.outer !== null && this.x < g.outer - 0.1))) return false;
    if (!open && same(this.mach('x'), this.endX) && same(this.mach('z'), this.endZ)) return false;
    this.say(open ? 'Drive the tool in front of the face first' : 'Drive the tool back to where it stopped first'); return true;
  }
  awayPrompt() {
    const P = (text, kind = 0) => ({ text, kind }), gc = this.mode === 9, pass = passMode(this.mode); if (!pass && !gc) return null;
    if (this.tripOn && !this.hold) return P(`Tool away to ${this.wayText()}`);
    if (this.tripWant && this.on) return P(gc ? 'Tool away after this cut' : 'Tool away');
    if (this.tripBack && !this.hold) return P('Back to the cut');
    if (this.tripAsk === 1) return P(`Tool away to ${this.wayText()}. START?`, 1);
    if (this.tripAsk === 2) { const g = this.gcRun(); return P(`Back to line ${g.backLine()}${[3, 4].includes(g.chk.sp.dir) ? ', the chuck will turn' : ''}. START?`, 1); }
    if (this.on) return null;
    if (this.wayGone && !this.awayOn && !this.setup) return P(this.wayGone, 2);
    if (!this.awayOn || this.num) return null;
    if (gc) return P(`Measure or change the tool. Next: line ${this.gcRun().backLine()}`, 1);
    if (this.setup) {
      if (this.spinOff()) return null;
      if (this.mode === 7 && this.awayZNew) return P('Z was set again: check the tip is in the groove. START?', 2);
      const r = this.roles(); return P(`Back to Ø${this.fmtLen(2 * Math.abs(this.getStop(r[2])), 2)} Z${this.fmtLen(this.mode === 6 ? this.cutZ() ?? this.z : this.getStop(r[0]), 2)}, ${this.backText()}`, 1);
    }
    return this.spinOff() ? P(`Measure. Next: ${this.backText()}`) : P(`Stop the spindle to measure. Next: ${this.backText()}`, 1);
  }
  awayView() {
    const pass = passMode(this.mode), r = pass && this.mode !== 9 ? this.roles() : null, st = r && this.getStop(r[2]), pk = this.park;
    return { on: this.awayOn, trip: this.tripOn || this.tripWant, ask: this.tripAsk === 1 ? 'away' : this.tripAsk === 2 || (this.awayOn && this.setup) ? 'back' : '', can: this.awayCan(), op: this.awayOn && pass ? this.backOp() : 0,
      cut: this.awayOn && !this.done && this.awayCut >= 0 && [4, 6].includes(this.mode) && st !== null ? r4(2 * Math.abs(st + (r[2] === 'xo' ? 1 : -1) * this.awayCut / 1e4)) : null, park: pk ? [r3(-2 * pk.x), r3(pk.z)] : null };
  }

  // ---------------------------------------------------------------- limits of the machine: 0 chuck Z, 1 tailstock Z, 2 X out
  limShown(i) { return this.lim[i] === null ? null : r4(this.lim[i] - this.org[i === 2 ? 'x' : 'z']); }
  limSet(i, v) {
    const at = quant(v) + this.org[i === 2 ? 'x' : 'z'];
    if (i < 2 && this.lim[1 - i] !== null && (i === 0 ? at <= this.lim[1] : at >= this.lim[0])) return this.say(i === 0 ? 'The chuck limit must be left of the tailstock limit' : 'The tailstock limit must be right of the chuck limit');
    this.lim[i] = at; if (i === 0) this.chuckSaid = false; if (this.lim.every((l, k) => k === i || l === null)) this.limitsOk = true; this.setup = 0; return null;
  }
  limClear(i) { this.lim[i] = null; if (i === 0) this.chuckSaid = false; if (this.lim.every((l) => l === null)) this.limitsOk = true; this.setup = 0; }
  // every motion goes through this: nothing passes a limit, away from it is free
  limStep(ax, from, to) {
    const hi = ax === 'z' ? this.limShown(0) : null, lo = this.limShown(ax === 'z' ? 1 : 2);
    if (hi !== null && to > hi && to > from) return Math.max(hi, from);
    if (lo !== null && to < lo && to < from) return Math.min(lo, from);
    return to;
  }
  limPast(what, ax, v) {
    const say = (d, t) => `${what} is ${this.len1(d)} ${t}`, c = this.limShown(0), t = this.limShown(1), x = this.limShown(2);
    if (ax === 'z' && c !== null && v > c + 0.006) return say(v - c, 'behind the chuck limit');
    if (ax === 'z' && t !== null && v < t - 0.006) return say(t - v, 'past the tailstock limit');
    if (ax === 'x' && x !== null && v < x - 0.006) return say(x - v, 'past the X limit');
    return '';
  }
  len1(d) { const v = Math.round((d + 0.0499) * 10) / 10; return `${trim(this.measure ? v / 25.4 : v, 1)} ${this.measure ? 'in' : 'mm'}`; }
  cutZ() { if (this.mode === 6 && !this.cutoff) return this.grooveZ === null ? null : quant(this.grooveZ); return this.cutoff && this.mode === 6 && this.len !== null ? quant(this.len + (this.edgeTail ? 0 : this.blade)) : null; }
  limitRefused() {
    if ((!passMode(this.mode) && this.mode !== 9) || this.lim.every((l) => l === null)) return false;
    if (!this.limitsOk) return this.cond('confirm', this.kind(), this.lim[0] !== null ? 'Is the chuck limit still right?' : 'Are the limits still right?');
    let t = '';
    if (this.mode === 9) {
      const s = this.scan; if (!this.wanted || !s) return false;
      t = (s.hi && this.limPast(`Line ${s.hi.line}: Z`, 'z', s.hi.v)) || (s.lo && this.limPast(`Line ${s.lo.line}: Z`, 'z', s.lo.v)) || (s.out && this.limPast(`Line ${s.out.line}: X`, 'x', s.out.v)) || '';
    } else {
      const N = fieldNames(this.mode, this.pitch, this.aux, this.cutoff), g = (k) => this.getStop(k), r = this.roles();
      if (this.mode !== 6) t = (g('zl') !== null && this.limPast(N.zl, 'z', g('zl'))) || (g('zr') !== null && this.limPast(N.zr, 'z', g('zr') - (this.mode === 5 && this.aux ? SAFE : 0))) || '';
      if (!t && this.cutZ() !== null) t = this.limPast('The blade', 'z', this.cutZ() + (this.cutoff && this.edgeTail ? this.blade : 0));
      if (!t && g('xo') !== null) t = this.limPast(N.xo, 'x', g('xo') - (r[2] === 'xo' && this.mode !== 5 && (this.mode !== 6 || this.cutoff) ? SAFE : 0));
    }
    return !!t && this.cond('path', this.kind(), t);       // the way runs past a limit: danger, the red band
  }


  // how much Ø is still on, 0 = not known: only for these sizes, this taper and this mode (kwStillNow)
  stillSigNow() { return JSON.stringify([this.mode, this.aux, Math.round(this.cone * 1e5), KEYS.map((k) => (this.getStop(k) === null ? null : r4(this.getStop(k) + this.org[k[0]])))]); }
  stillNow() { return this.still > 0 && (this.mode === 3 || this.mode === 4) && this.stillSig === this.stillSigNow() ? this.still : 0; }

  // ---------------------------------------------------------------- the depth guard (kwPassGuard in kw_ui.cpp): START refuses a pass deeper than the machine allows
  // Ø per pass, Face in mm. A plunge of GROOVE or CUTOFF without pecking is no pass depth: the blade width and the feed decide the load there.
  guard() {
    const m = this.mode, co = m === 6 && this.cutoff, du = (v) => Math.round(v * 1e4);
    if (m < 3 || m > 7) return null;
    const r = this.roles(), v = r.map((k, i) => (this.getStop(k) === null ? null : i >= 2 ? Math.abs(du(this.getStop(k))) : du(this.getStop(k))));
    if (co && !(this.len > 0 && this.blade > 0)) return null;
    if (v.some((q, i) => q === null && !(m === 6 && i < 2))) return null;
    let depth = m === 5 ? Math.abs(v[1] - v[0]) : Math.abs(v[2] - v[3]); const sd = m === 6 ? 0 : du(this.onNow()); if (sd > 0 && sd < 2 * depth) depth = Math.trunc(sd / 2);
    const base = du(this.passLim[this.alu ? 1 : 0]), face = m === 5;
    if (depth <= 0 || base <= 0) return null;
    const lim = face ? Math.trunc(base / 2) : base, fin = du(this.finish);
    const each = (k) => { const e = m === 7 ? (k > 1 ? depth * (1 - Math.pow(1 - 1 / k, 1.25)) : depth) : m !== 6 && k > 1 && fin > 0 && depth > 2 * fin ? (depth - fin) / (k - 1) : depth / k; return Math.round(face ? e : 2 * e); };
    const g = { each: 0, limit: lim, need: 0, peck: 0, once: false, face };
    const pb = this.pbpOn() && m !== 7 && !this.once, dn = pb ? 2 : this.done, tk = pb ? this.pbpTake : du(this.take);
    if (dn === 2) {
      if (m === 7 || !(tk > 0)) return null;
      g.once = true; g.each = tk; return g.each > lim ? g : null;
    }
    const pk = du(this.peck), n = co ? (pk > 0 ? Math.min(999, Math.trunc((depth + pk - 1) / pk)) : 1) : this.passes > 0 ? this.passes : 1;
    if ((co && pk <= 0) || (m === 6 && !co && n <= 1)) return null;
    g.each = each(n); g.n = n;
    if (g.each <= lim) return null;
    if (co) { g.peck = Math.trunc(lim / 2); return g; }
    g.need = 999;
    for (let k = n + 1; k <= 999; k++) if (each(k) <= lim) { g.need = k; break; }
    return g;
  }
  dia(du) { return trim(this.measure ? du / 254000 : du / 10000, this.measure ? 3 : 2); }       // kwDia
  deepText(g) { return `${g.face ? '' : 'Ø '}${this.dia(g.each)}${g.face ? (this.measure ? ' in' : ' mm') : ''} ${g.once || g.n === 1 ? 'in one pass' : 'per pass'} is too much`; }
  deepAsk(g) { return this.deepText(g) + (g.once ? '' : g.peck > 0 ? `. Peck every ${this.dia(g.peck)} ${this.measure ? 'in' : 'mm'}?` : `. ${g.need} passes?`); }
  deepView() {
    const g = !this.locked && this.mode !== 9 ? this.guard() : null;
    return g ? { each: g.each / 1e4, limit: g.limit / 1e4, need: g.need, peck: g.peck / 1e4, once: g.once, face: g.face, ask: this.deepAsk(g) } : null;
  }
  deepRefused() { const g = this.guard(); if (!g) return false; this.say(this.deepAsk(g)); return true; }
  deepOk() {                                       // one tap after the refusal: as many passes as it takes (CUTOFF: the peck)
    if (this.lockedBy('mode')) return;
    const g = this.guard(); if (!g || g.once) return;
    this.setup = 0;
    if (g.peck > 0) this.peck = g.peck / 1e4; else this.passesSet(Math.min(999, g.need));
  }
  passLimSet(i, v) {
    if (!(v >= 0.2 && v <= 20)) return void this.say('Pass limit: Ø 0.2 to Ø 20');
    this.passLim[i] = v;
  }

  // ---------------------------------------------------------------- START and STOP (buttonOnOffPress)
  spinOff() { return !this.runDir(); }
  spinHint() { return this.spLock ? 'Spindle Lock is on: press it' : this.spinWaiting() === 2 ? 'Set F, then press RESET' : 'Spindle off: press RESET'; }
  progBlock() { return !this.spAuto ? 'Set SPINDLE to ELS' : this.spLock ? 'Spindle Lock is on: press it' : this.permitRelay() ? '' : 'Machine is off: press RESET'; }
  required() { return this.sp.dir !== 5 && !this.live && (this.sp.dir !== 0 || !!(this.run && this.run.perRev) || this.sp.rpm > 0 || this.sp.css > 0); }
  // why the cycle or program may not start now (kwStartRefused): it says it
  startRefused() {
    if (this.locked) return false;
    if (!this.quiet()) this.chuckJust = false;
    const pass = passMode(this.mode), gear = [0, 1].includes(this.mode), no = (t, spin) => { this.say(t, spin); return true; }, kind = this.kind();
    if (this.alarm() && this.cond('estop', kind, this.alarm())) return true;
    if (this.mdNow && (this.mode < 2) !== (this.mdNow === 'manual')) throw MODE_LOCK;
    if (this.scaleRefused()) return true;
    if (this.clBlocks()) return no(CL_START);
    if ((pass || gear) && this.spinOff() && this.cond(this.spLock ? 'lock' : 'permit', kind, this.spinHint(), true)) return true;
    if (pass && this.runDir() < 0 && this.cond('dir', kind)) return true;
    if (this.mode === 7 && this.pitch) { const mx = Math.min(9999, Math.floor(RAPID_MM_S * 60 / (Math.abs(this.pitch) * this.starts))); if (Math.abs(this.rpm) > mx && this.cond('rpm', kind, `Too fast: ${Math.floor(mx / 10) * 10} rpm at most for this pitch`)) return true; }
    if (this.mode === 9 && this.wanted && this.scan.spindle && this.progBlock() && this.cond(this.progCond(), kind, this.progBlock(), true)) return true;
    if (this.mode === 13) return this.tapRefused();
    if (this.limitRefused()) return true;
    if (this.zeroRefused(kind)) return true;
    if ((pass || this.mode === 9) && this.lim[0] === null && !this.chuckSaid) { this.cond('chuck', kind); if (!this.quiet()) this.chuckSaid = this.chuckJust = true; }
    if (this.cutoff && this.len === null) return no('How long is the part? Type it');
    if (this.mode === 3 && !(this.ratioSet && this.cone > 0)) return no('Which taper? Pick one first');
    if (this.pbpOn() && this.mode !== 7 && !this.once && this.pbpTake <= 0) return no(this.mode === 5 ? 'How much to take? Set the depth per pass' : 'How much to take? Set Ø per pass');
    return this.deepRefused() || this.backRefused();
  }
  // table B, "Ø and face touched" (kwZeroRefused): AUTO cycles and programs; SKIP is the operator's answer, MANUAL never asks
  zeroRefused(kind) {
    if (this.skip || !(passMode(this.mode) || this.mode === 9)) return false;
    if (!this.zero.x) return this.cond('touched', kind, 'Touch the bar first');
    if ((this.mode === 9 || this.mode !== 6 || this.cutoff) && !this.zero.z) return this.cond('touched', kind, 'Touch the face first');
    return false;
  }
  progCond() { return !this.spAuto ? 'lever' : this.spLock ? 'lock' : this.permitRelay() ? '' : 'permit'; }
  // straight to the last step: passes and side are on the screen
  askStart() {
    if ((this.mode === 4 || this.mode === 3) && this.pitch < 0) this.pitch = -this.pitch;
    if (this.mode === 3) this.starts = 1;
    if (this.mode === 7) this.cone = 0;            // threads are straight; TAPER keeps its own angle in its job
    if (this.cutoff) this.passes = this.peck > 0 ? Math.min(999, Math.ceil((this.getStop('xi') - this.getStop('xo')) / this.peck - 1e-6)) : 1;
    this.setup = LAST_SETUP[this.mode];
  }
  start() {
    if (!this.power) return;
    if (this.num) return void this.numOn();
    const pass = passMode(this.mode), no = (t, spin) => void this.say(t, spin);
    if (this.estop) return void this.cond("estop", this.kind(), this.alarm());
    if (this.mdNow === 'manual' && !this.locked) return void this.manStart(this.mn.sel, this.mn.dir);
    if (this.tripPress(true) || this.startRefused()) return;
    if (this.locked && this.clBlocks() && (!this.on || this.hold) && !(this.m0 && this.awayOn)) { if (!this.on) no(CL_START); return; }
    if (this.hold) {
      if (this.tripOn) { this.hold = false; return; }
      if (this.tapOn() || (this.mode === 9 && this.required())) { if (!this.progBlock()) { this.trip = 0; this.sp.cmdAt = this.clock; this.hold = false; } } else if (this.spinOff() && this.mode !== 9) { /* the screen says what to do */ } else if (pass && this.runDir() < 0) no('Cycles cut with F, not R'); else this.hold = false;
      return;
    }
    if (this.on) return no('Already running');
    if (this.m0) {
      if (this.awayOn) { if (this.gcBackRefused()) this.tripAsk = 0; else if (this.tripAsk !== 2) this.tripAsk = 2; else this.gcGo(2); return; }
      if (this.required() && this.sp.dir && this.progBlock()) return no(this.progBlock(), true);
      this.resumeM0(); return;
    }
    if (pass && (this.mode === 6 ? ['xo', 'xi'] : KEYS).some((k) => this.getStop(k) === null)) return;
    if (this.mode === 9) {
      if (!this.wanted) return no('Choose a program first');
      if (this.setup < 2) { this.setup = 2; if (!(this.scan.pauseFirst && !this.chuckJust)) return; }      // a program that begins with a pause: no question, straight to it (or over it)
      const text = this.progs.get(this.wanted); if (text === undefined) return;
      this.pauseNo = 0; if (this.toolIn && this.toolInGone()) this.toolIn = false; this.toolPass = this.toolIn && this.scan.pauseFirst;      // kwProgBegin()
      this.begin(); this.run = new GRun(text, this.wanted); return;
    }
    if (pass && !this.setup) return void this.askStart();
    if (this.mode === 13 && !this.setup) { this.tapAsk = false; this.setup = 1; return; }
    this.begin();
    if (this.mode === 13) { this.tap.start({ ...this.tapSet, turns: this.tapTurns(), left: this.pickLeft, out: this.tapAsk }); this.tapAsk = false; }
    if (pass) this.run = this.cycle();
  }
  resumeM0() { this.gcResumed(this.run); this.trip = 0; this.sp.cmdAt = this.clock; this.mark(); this.m0 = false; this.on = true; }
  // the first pause when the tool is in: the same as START in it (kwGcodeOnOff), so the zeros, the first rapid, G29.1 and the spindle go on the same way
  passPause() {
    if (this.clBlocks()) return void this.say(CL_START);
    if (this.required() && this.sp.dir && this.progBlock()) return void this.say(this.progBlock(), true);
    this.resumeM0();
  }
  toolInGone() { return this.ui !== 'kw' || this.mode !== 9 || this.locked || !!this.alarm() || this.toolInGen !== this.progGen || this.org.x !== this.toolInOrg[0] || this.org.z !== this.toolInOrg[1]; }
  begin() {
    this.toolIn = false; if (this.mode !== 9) this.toolPass = false;
    const fin = this.awayOn && this.done === 1; this.resOp = this.backOp();
    if (this.awayOn) this.threadShift += this.awayPhase - this.org.z; else if (!this.done && !this.pbpDone) this.threadShift = 0;
    this.awayOn = false; this.wayGone = null; this.tripAsk = 0; this.tripWant = false;
    this.pbpRun = this.pbpOn() && !this.once && !fin; this.pbpRest = !this.pbpRun && this.pbpDone > 0 && !this.once && passMode(this.mode) && !fin;
    if (this.pbpRun) { this.pbpSaved = this.passes; this.passes = 1; }
    this.on = true; this.setup = 0; this.op = 0; this.end = ''; this.errText = ''; this.done = 0; this.hold = this.held2 = false; this.sp = { dir: 0, rpm: 0, css: 0, cap: 0, frozenUntil: -1e9, cmdAt: 0 }; this.live = false;
    if (this.trace) this.trace = [[this.x, this.z]];
  }
  // # or START with an open number: it goes into the field the screen asks for, never into the feed
  numOn() {
    if (this.on) { this.num = null; return; }
    const f = this.fieldFor ? this.fieldFor() : this.askedField();
    if (!f) return void this.say('What is this number? Tap it');
    this.screenAction(310 + f);
  }
  // KwUi::field() on the main page of the Nextion (the mockup asks its own Nextion instead)
  askedField() {
    if (this.manual()) return 53;                                  // MANUAL: the feed or the pitch of what is chosen (KW_MAN_FEED - 310)
    if (!this.locked && this.done === 1 && (this.mode === 4 || (this.mode === 6 && !this.cutoff))) return 38;
    if (this.locked || !passMode(this.mode) || this.guide) return 0;
    if (!this.zero.x && !this.done && !this.alarm() && this.kbd !== 'pi') return 38;      // no zero since power on: first touch the bar and type its Ø
    const r = this.roles(), has = r.map((k) => this.getStop(k) !== null), id = (k) => F.indexOf(k), m = this.mode;
    if (this.cutoff) return !has[2] ? id(r[2]) : !(this.blade > 0) ? 71 : !(this.len > 0) ? 72 : !has[3] ? id(r[3]) : 0;
    if (m === 6) return !has[2] ? id(r[2]) : !has[3] ? id(r[3]) : 0;
    if (m === 7) {
      const p = PICKS[this.pick], tab = !!p && p.dia > 0 && same(p.pitch, Math.abs(this.pitch));
      if (!tab && Math.abs(this.pitch) < 0.25) return 0;
      if (!has[2] || !has[3]) return tab ? 0 : has[2] ? id(r[3]) : id(r[2]);
      return !has[0] ? id(r[0]) : !has[1] ? id(r[1]) : 0;
    }
    if (m === 3 && !this.ratioSet) return 0;
    if (!has[0] && !has[2]) return 0;
    if (!has[0] || !has[2]) return id(r[has[0] ? 2 : 0]);      // only the start size that is missing
    if (m === 3) return !has[3] ? id(r[3]) : !has[1] ? 9 : 0;
    const a = m === 5 ? 3 : 1, b = m === 5 ? 1 : 3;
    return !has[a] ? id(r[a]) : !has[b] ? id(r[b]) : 0;
  }
  stop() {
    this.num = null;
    if (this.tripPress(false)) return;
    if (this.tripOn && this.mode !== 9) return void this.tripOver();
    const c = this.run && this.run.cycle ? this.run : null;
    if (this.on && this.mode === 7 && c && c.seg && (c.seg.kind === 'cut' || c.seg.kind === 'out') && (!c.leaving || this.tripWant)) {   // the tool first leaves the thread
      if (this.tripWant) { this.tripWant = false; return; }
      c.leaving = true; if (c.seg.kind === 'cut') c.skipTo('out'); return;
    }
    if (this.m0) { this.finishRun('stopped'); if (this.held) this.jogStopped = true; return; }
    if (this.held && !this.on) { this.jogStopped = true; return; }
    if (this.on) { if (this.held) this.jogStopped = true; this.finishRun('stopped'); return; }
    this.setup = 0;
  }
  finishRun(end) {
    const was = this.locked; this.toolPass = false;
    if (this.gcTripping() && end === 'estop') this.wayGone = WAY_ESTOP;
    if (was) { this.tripOn = this.awayOn = this.tripBack = this.tripWant = false; this.grooveZ = null; } this.tripAsk = 0;
    this.on = this.m0 = this.g84 = false; this.run = null; this.hold = this.held2 = false; this.setup = 0;
    if (!was) return;
    const run = this.pbpRun, pd = this.pbpDone, pn = this.pbpN;
    this.end = end; this.jobNew(); this.note = null; this.endX = this.x + this.org.x;
    this.done = end === 'done' && passMode(this.mode) ? 1 : 0;
    this.pbpEnd(run, pd, pn, end === 'done');
    if (this.end === 'done' || this.end === 'pass') this.still = 0;
  }
  stopAll() { this.finishRun('stopped'); this.held = null; this.moveTo = null; this.live = false; }
  holdState() {
    if (this.m0) return 2;
    if (!this.on || !this.hold) return 0;
    if (this.mode === 13) return 2;
    if (this.mode === 9) return this.run && this.run.tail && !this.spinOff() ? 1 : 2;
    return this.held2 || this.spinOff() ? 2 : 1;
  }

  // the part of the depth that is left after pass p (kwPassLeft)
  leftAfter(p) {
    const m = this.mode, n = this.passes, dd = this.depthAll(), depth = dd / 1e4, fin = m === 7 ? 0 : this.finish, rem = Math.max(0, dd - this.pbpGone(dd));
    if (this.pbpRun && dd > 0) { this.pbpDepth = dd; if (p <= 0) return rem / dd; this.pbpEach = this.pbpEachFn(dd); return Math.max(0, rem - this.pbpEach) / dd; }
    if (this.pbpRest && dd > this.pbpDone) { this.pbpDepth = dd; return passLeft(m, p, n, rem / 1e4, fin) * rem / dd; }
    const sn = m === 3 || m === 4 ? this.stillNow() : 0, sc = sn > 0 && sn / 2 < depth ? sn / 2 / depth : 1;
    return p <= 0 && this.once && m !== 7 && depth > 0 ? Math.min(1, (this.take / 2 + 0.2) / depth) : sc * passLeft(m, p, n, sc < 1 ? sn / 2 : depth, fin);
  }
  rapidTo(i, prev, s, e) {                         // fast only to the measured surface (kwRapidLimit)
    if (this.resSurf < 0 || i !== this.resOp) return prev;
    const d = this.depthAll(), at = d <= 0 ? s : s + (e - s) * Math.min(this.resSurf, d) / d;
    return e > s ? Math.min(prev, at) : Math.max(prev, at);
  }
  // ---------------------------------------------------------------- the pass cycles: modeTurn() and kwCutCycle() as straight moves
  cycle() {
    const m = this.mode, [zs, ze, xs, xe] = this.roles().map((k) => this.getStop(k)), segs = [], face = m === 5;
    const go = (op, kind, to, more = {}) => segs.push({ op, kind, ...to, ...more });
    const n = this.passes, sgn = (v) => Math.sign(v) || 1;
    if (m === 6) {
      const dir = sgn(xe - xs), away = this.cutoff ? xs - dir * SAFE : xs, over = xs - dir * SAFE, z = this.cutZ(), at = (i) => quant(xs + (xe - xs) * i / n);
      if (z !== null) { if (dir > 0 ? this.x > over : this.x < over) go(0, 'rapid', { x: over }); go(0, 'rapid', { z }); }
      go(0, 'rapid', { x: xs });
      for (let i = this.resOp; i <= n; i++) {
        if (i > 1) { const q = this.rapidTo(i, at(i - 1), xs, xe) - dir * 0.1; go(i, 'rapid', { x: (q - xs) * dir < 0 ? xs : q }); }
        const slow = this.cutoff && Math.abs(xs) > 2.5 && Math.abs(at(i)) < 2.5 && Math.abs(at(i - 1)) > 2.5;      // half the feed below Ø 5
        if (slow) go(i, 'cut', { x: -2.5 }, { stay: true });
        go(i, 'cut', { x: at(i) }, { slow: this.cutoff && Math.abs(at(i)) < 2.5, stay: true });
        go(i, 'back', { x: i === n ? away : this.cutoff ? at(i) - dir * 0.3 : xs });
      }
      return new Cycle(segs, n + 1);
    }
    // main axis = along the cut, aux axis = the depth
    const [M, A] = face ? ['x', 'z'] : ['z', 'x'], [ms, me, as, ae] = face ? [xs, xe, zs, ze] : [zs, ze, xs, xe], out = -sgn(ae - as), away = as + out * SAFE;
    const depth = Math.abs(ae - as), fin = m === 7 ? 0 : this.finish, starts = this.starts, total = n * starts;
    const sn = m === 3 || m === 4 ? this.stillNow() : 0, sc = sn > 0 && sn / 2 < depth ? sn / 2 / depth : 1;      // a taper that is there already: the passes count from the metal, none cuts air
    const at = (p) => ae - (ae - as) * this.leftAfter(p);
    const stairs = m === 3 && this.rough && !this.once && sc === 1 ? stairPasses(n, depth, fin) : 0, k = m === 3 ? out * this.cone / 2 : 0;   // the taper: aux per mm of main
    if (out > 0 ? this[A] < away : this[A] > away) go(0, 'rapid', { [A]: away });
    go(0, 'rapid', { [M]: ms }); go(0, 'rapid', { [A]: as });
    for (let i = this.resOp; i <= total; i++) {
      const p = Math.ceil(i / starts), a = quant(at(p)), prev = quant(this.rapidTo(i, at(p - 1), as, ae));
      if (m === 7) go(i, 'rapid', { [A]: a });
      else { if (!same(as, prev)) go(i, 'rapid', { [A]: prev }); go(i, 'feed', { [A]: a }); }
      let e = { [M]: me };
      if (m === 3 && p <= stairs) { const to = ms + (a - at(stairs + 1)) / k; e = { [M]: quant(Math.min(me, to)) }; } else if (m === 3) { const x = a + k * (me - ms); e = out * (x - as) >= 0 ? { [M]: ms + (as - a) / k, [A]: as } : { [M]: me, [A]: x }; }
      go(i, 'cut', e, { thread: m === 7 });
      go(i, 'out', { [A]: m === 7 || m === 3 ? away : a + out * SAFE });
      go(i, 'back', { [M]: ms }, { last: i });
    }
    go(total + 1, 'back', { [A]: as });
    return new Cycle(segs, total + 1);
  }

  // ---------------------------------------------------------------- physics
  // the target goes or changes while the joystick still holds the tool at it: the axis stays until the joystick was in the middle. The same target again changes nothing
  setGuide(g) {
    const was = this.guide; if (g && was && g.axis === was.axis && same(g.target, was.target)) return;
    if (was && this.guideHit && this.held) this.jogStopped = true; this.guide = g; this.guideHit = 0;
  }
  clampJog(ax, cur, nxt, sign) {
    if (this.jogStopped || this.offHeld) return cur;
    if (ax === 'z' && this.carLock && nxt !== cur) { if (this.limNoted !== 3 || this.clock - (this.limAt || -1e9) > 2000) { this.say(CL_START); this.limAt = this.clock; this.limNoted = 3; } return cur; }
    const to = this.limStep(ax, cur, nxt);
    if (to !== nxt) { nxt = to; if (same(to, cur)) { const i = ax === 'x' ? 2 : sign > 0 ? 0 : 1; if (this.limNoted !== i || this.clock - (this.limAt || -1e9) > 2000) { this.say(`At the ${LIM_NAME[i]}`); this.limAt = this.clock; this.limNoted = i; } } }
    if (!passMode(this.mode)) {                    // in FEED the sizes stop the joystick, from outside it may go anywhere
      const [a, b] = this.stops[ax];
      if (a !== null && sign > 0 && cur <= a && nxt > a) nxt = a;
      if (b !== null && sign < 0 && cur >= b && nxt < b) nxt = b;
    }
    if (this.guide && this.guide.axis === ax && !this.on) {
      const t = this.guide.target;
      if (same(cur, t) && this.guideHit === sign) return cur;
      if ((cur < t && t <= nxt) || (cur > t && t >= nxt)) { this.guideHit = sign; return t; }
    }
    return nxt;
  }
  jogRefused(i, t) { if (this.limNoted !== i || this.clock - (this.limAt || -1e9) > 2000) { this.say(t); this.limAt = this.clock; this.limNoted = i; } }
  clampMove(ax, cur, nxt, sign) { return this.clampJog(ax, cur, nxt, sign); }

  tick(ms) {
    this.clock += ms;
    this.latchTick();
    if (this.toolIn && this.toolInGone()) this.toolIn = false;
    const dt = ms / 1000;
    if (this.kbd === 'pi' && this.clock - this.kbdAt > 30000) this.kbd = 'els';
    const was = { x: this.x, z: this.z };
    if (this.power) {
      const at = this.slot(this.mode, this.inside, this.cutoff && this.mode === 6);
      if (!this.locked && at !== this.jobAt) { this.cutoff = at === 26; this.jobAt = at; }   // the mockup sets the mode directly: take it as it is
      this.modeSync(); this.manTick(); this.progCheck(); this.thickFollow(); this.scaleTick(); was.x = this.x; was.z = this.z;
      if (!this.estop) {
        if (!this.held) { this.jogStopped = false; this.guideHit = 0; this.jogMul = 1; }
        else if (!this.on || [0, 1].includes(this.mode)) {
          const ax = this.held <= B.RIGHT ? 'z' : 'x', sign = this.held === B.LEFT || this.held === B.UP ? 1 : -1;
          if (this.sc[ax].on && !this.ena[ax]) this.jogRefused(ax === 'x' ? 5 : 6, `The ${ax.toUpperCase()} motor is off`);
          else if (this.ena[ax] && !this.sl[ax].free) { if (this.sc[ax].on && !this.jogStopped) this.scErr = ''; this[ax] = this.clampJog(ax, this[ax], this[ax] + sign * JOG_MM_S * this.jogMul * dt, sign); }
        }
        if (this.on && this.clBlocks()) { if (this.mode < 2) { this.finishRun('stopped'); this.say('Feed ended: Carriage Lock is on'); } else this.hold = true; }
        if (this.manWait && !this.sl[this.manWait.k].free) { const w = this.manWait; this.manWait = null; this.manStart(w.ax, w.d); }
        if (this.run) { if (!(this.sl.x.free || this.sl.z.free) || this.mode === 13) this.runTick(dt * this.speed); }
        else if (this.on && [0, 1].includes(this.mode)) this.feedTick(dt * this.speed);
        for (const k of ['x', 'z']) if (this.slips[k] || (k === 'z' && this.nutOpen)) this.sl[k].dev -= this[k] - was[k];      // the motor turned, the slide did not go with it
      }
    }
    this.spindleTick(dt);
    if (this.power) this.status();
  }
  // the Z scale in a half nut run: it has to follow the motor (0.5 mm, right way, within the scale limit) before it may hold the limits and the stop; a scale that stands while the motor turns is said on the screen
  nutWatch(mr) {
    const half = 0.5, tol = this.sc.limit, two = 2, q = 0.25, S = this.scaleAt('z'), dm = this.z - mr.p0, ds = S - mr.s0;
    if (Math.abs(S - mr.mS) >= q) { mr.mS = S; mr.mP = this.z; mr.stand = false; } else if (Math.abs(this.z - mr.mP) > two) mr.stand = true;
    if (!mr.proved) {
      const bad = Math.abs(dm) >= half && ds * dm < 0 && Math.abs(ds) > q ? 'Z scale counts the wrong way: check its direction' : Math.abs(ds) > Math.abs(dm) + tol ? 'Z scale counts more than the motor moved: check its setting' : null;
      if (bad) { this.scErr = bad; this.finishRun('error'); mr.stand = false; return true; }
      if (Math.abs(dm) >= half && Math.abs(ds) >= half && ds * dm > 0 && Math.abs(ds - dm) <= tol * 0.4) mr.proved = true;
    }
    return false;
  }
  feedTick(dt) {
    const mr = this.mnRun;
    if (this.spinOff() && !(mr && mr.thread)) { this.finishRun('stopped'); this.say('Feed ended: the spindle stopped'); return; }
    const k = mr ? mr.k : this.mode === 1 ? 'x' : 'z', d = mr && mr.thread ? this.manThreadStep(mr) : this.rpm / 60 * dt * this.pitch, i = k === 'x' ? (d < 0 ? 2 : -1) : d > 0 ? 0 : 1;
    if (!d) return;
    const [a, b] = this.stops[k], cur = this[k];
    if (mr && mr.nut) {                    // half nut: the scale has to prove itself first (nutWatch), then the stop and the limits are the scale's
      if (!this.sc.z.on) { this[k] = cur + d; return; }
      if (this.nutWatch(mr)) return;
      if (mr.proved) {
        const S = this.scaleAt('z'), bd = mr.bound, lz = d > 0 ? 0 : 1, dir = d > 0 ? 1 : -1;
        if (bd && (S + bd.dir * 0.02 - bd.at) * bd.dir >= 0) { this.mn.side.z = bd.dir; this.finishRun('stopped'); this.say('At the stop'); return; }
        if (this.lim[lz] !== null && (S + dir * 0.02 - this.limShown(lz)) * (lz ? -1 : 1) >= 0) { this.finishRun('stopped'); this.say(`At the ${LIM_NAME[lz]}`); return; }      // 0.02 mm early: the braking must not take the scale past the limit
        let to = cur + d;
        const cap = (v) => { const t = cur + (v - S) - dir * 0.02; to = dir > 0 ? Math.min(to, t) : Math.max(to, t); };      // the motor goes as far as the scale would with it
        if (this.lim[lz] !== null) cap(this.limShown(lz)); if (bd && bd.dir === dir) cap(bd.at);
        this.stops.z = [null, null];      // the motor's stop that follows the scale is inside, the screen does not show it
        this[k] = to;
        return;
      }
    }
    let to = this.limStep(k, cur, cur + d);
    if (a !== null) to = Math.min(to, a); if (b !== null) to = Math.max(to, b);
    const bd = mr && mr.bound;
    if (bd && (bd.dir > 0 ? to >= bd.at : to <= bd.at)) {               // arrived at the stop, from either side
      this[k] = bd.at; this.mn.side[k] = bd.dir; this.finishRun('stopped'); this.say('At the stop'); return;
    }
    this[k] = to;
    if (i >= 0 && this.lim[i] !== null && same(this[k], this.limShown(i))) { this.finishRun('stopped'); this.say(`At the ${LIM_NAME[i]}`); }
  }

  // ---------------------------------------------------------------- MANUAL (kwMan* in h5/kw_glue.h)
  manual() { return this.mdNow === 'manual'; }
  manF(sel) { return sel === 'x' ? this.mn.fx : this.mn.fz; }
  manDupr() { const m = this.mn; return m.sel === 't' ? (m.left ? -m.pitch : m.pitch) : m.dir * this.manF(m.sel); }
  manPush() { this.pitch = this.mn.mirror = this.manDupr(); this.starts = 1; }
  manFree() { this.stops = { x: [null, null], z: [null, null] }; }          // the old FEED stops are not in MANUAL: the joystick is free
  manChoose(sel) {
    this.mn.sel = sel; const m = sel === 'x' ? 1 : 0;
    if (this.mode !== m) this.goJob(m, false);
    this.mn.seen = this.mode; this.manFree(); this.manPush();
  }
  manSyncMode() { const m = this.mn; m.seen = this.mode; if (this.mode === 1) m.sel = 'x'; else if (m.sel === 'x') m.sel = 'z'; this.manFree(); this.manPush(); }
  manShown(k) { const v = this.mn.stop[k]; return v === null ? null : r4(v - this.org[k]); }
  manTick() {
    const m = this.mn;
    if (this.mdNow !== 'manual') { this.mnRun = null; return; }
    for (const k of ['x', 'z']) if (m.stop[k] !== null && m.side[k] && Math.abs(m.stop[k] - (this.manAt(k) + this.org[k])) > Math.max(STEP / 2, this.manTol(k))) m.side[k] = 0;
    if (this.mnRun) { if (!this.on) { this.mnRun = null; this.manFree(); this.manPush(); } return; }
    if (this.on || this.mode > 1) return;
    if (this.mode !== m.seen) this.manSyncMode();
    else if (m.sel !== 't' && this.pitch !== 0 && Math.abs(this.pitch - m.mirror) > 1e-9) {          // changed on the old FEED screen: +, -, typed, B
      const f = manClamp(m.sel, Math.abs(this.pitch)); m.dir = this.pitch < 0 ? -1 : 1; m[m.sel === 'x' ? 'fx' : 'fz'] = f; this.pitch = m.mirror = m.dir * f;
    }
  }
  manStart(ax, d) {
    const m = this.mn, no = (t, spin) => void this.say(t, spin);
    if (!this.manual()) { if (this.mdNow) throw MODE_LOCK; return; }
    const kind = ax === 't' ? 'thread' : 'feed';
    if (this.estop) return void this.cond('estop', kind, this.alarm());
    if (this.on) return void this.say(MX_FN.start[1].slice(2));
    if (this.m0) return no('The program waits: START goes on with it');
    if (ax !== 'x' && this.carLock) return no(CL_START);
    if (this.spinOff() && this.cond(this.spLock ? 'lock' : 'permit', kind, this.spinHint(), true)) return;
    const S = this.runDir() < 0 ? -1 : 1;
    if (S < 0) this.cond('dir', kind);
    if (ax === 't') { const mx = Math.min(9999, Math.floor(RAPID_MM_S * 60 / m.pitch)); if (Math.abs(this.rpm) > mx && this.cond('rpm', kind, `Too fast: ${Math.floor(mx / 10) * 10} rpm at most for this pitch`)) return; }
    const D = ax === 't' ? S * (m.left ? -1 : 1) : d, k = ax === 'x' ? 'x' : 'z', nut = k === 'z' && this.sc.nut, noStop = nut && !this.sc.z.on, at = noStop ? null : this.manShown(k), cur = this.manAt(k);
    if (this.sc[k].on && !this.ena[k]) return no(`The ${k.toUpperCase()} motor is off`);
    if (this.sl[k].free) { this.manWait = { k, ax, d }; return; }                 // the servo comes on first
    const onStop = at !== null && Math.abs(at - cur) < Math.max(STEP / 2, this.manTol(k));
    if (onStop && m.side[k] === D) return no('At the stop. Clear it or go back');
    this.manChoose(ax);
    m.dir = D;
    const bound = at !== null && !onStop && (at - (nut ? this.z : cur)) * D > 0 ? { at, dir: D } : null;      // until the scale proves itself the motor's place holds, as without the setting
    this.pitch = ax === 't' ? (m.left ? -m.pitch : m.pitch) : D * S * this.manF(ax);
    if (!onStop) m.side[k] = 0;
    this.begin(); this.mnRun = { k, bound, thread: ax === 't', nut, proved: false, stand: false, p0: this.z, s0: this.sc.z.on ? this.scaleAt('z') : 0, mP: this.z, mS: this.sc.z.on ? this.scaleAt('z') : 0 };
    if (ax === 't') this.manThreadOn(this.mnRun);
    if (bound) this.stops[k][bound.dir > 0 ? 0 : 1] = bound.at;          // the firmware shows the stop of the run as the old stop of that axis
  }
  // The thread is remembered from its first START: the next one, from any Z, waits for the angle of the same groove (at most one turn). wait: turns past it, 0..1
  manThreadOn(r) {
    const m = this.mn, at = this.z + this.org.z;
    r.spun = this.spun; r.z = this.z; r.wait = null;
    if (!m.hx || m.hx.pitch !== this.pitch) { m.hx = { spun: this.spun, z: at, pitch: this.pitch }; return; }
    const p = this.spun - m.hx.spun - (at - m.hx.z) / this.pitch;
    r.wait = p - Math.floor(p);
    if (r.wait * 2400 < 1) this.manThreadGo(r, r.wait);
  }
  manThreadGo(r, turns) { r.wait = null; r.z = this.z + turns * this.pitch; }
  // how far Z goes now. r.z = where the thread wants Z; the joystick moves it by whole turns
  manThreadStep(r) {
    const d = this.spun - r.spun; r.spun = this.spun;
    if (r.wait !== null) { r.wait += d; if (r.wait >= 1) this.manThreadGo(r, r.wait - 1); else if (r.wait * 2400 < 1) this.manThreadGo(r, r.wait); else return 0; return r.z - this.z; }
    if (this.held) { r.z += d * this.pitch; r.jog = true; return d * this.pitch; }
    if (r.jog) { r.jog = false; r.z += Math.round((this.z - r.z) / this.pitch) * this.pitch; }
    r.z += d * this.pitch;
    return r.z - this.z;
  }
  manSetThread(pitch, left, inside, pick) {         // another thread = a new one; the same choice again changes nothing
    const m = this.mn;
    if (Math.abs(pitch - m.pitch) > 1e-9 || left !== m.left || inside !== m.inside || pick !== m.pick) m.hx = null;
    Object.assign(m, { pitch, left, inside, pick });
  }
  manInside(v) { if (this.on) return; this.manSetThread(this.mn.pitch, this.mn.left, v, this.mn.pick); }
  manPick(i, left) {
    const p = PICKS[i], m = this.mn; if (!p || this.on) return;
    if (!p.dia) { const sel = m.sel === 'x' ? 'x' : 'z'; if (m.sel === 't') this.manChoose('z'); m[sel === 'x' ? 'fx' : 'fz'] = manClamp(sel, p.pitch); }
    else { if (p.pitch < 0.25 || p.pitch > 6) return void this.say('Pitch: 0.25 to 6 mm'); this.manSetThread(p.pitch, left, m.inside, i); this.manChoose('t'); }
    this.manPush();
  }
  manFeedKey(code) {
    const m = this.mn, t = m.sel === 't';
    if (code === 363) {
      if (!this.num) return;
      const du = Math.round(this.takeNum().value * 10000);
      if (t) { if (this.on) return; if (du < 2500 || du > 60000) return void this.say('Pitch: 0.25 to 6 mm'); this.manSetThread(du / 10000, m.left, m.inside, -1); }
      else { const f = manClamp(m.sel, du / 10000); if (Math.abs(f * 10000 - du) > 0.5) return void this.say(m.sel === 'x' ? 'Feed X: 0.01 to 0.3 mm per turn' : 'Feed Z: 0.01 to 0.5 mm per turn'); m[m.sel === 'x' ? 'fx' : 'fz'] = f; }
    } else {
      if (t) return;
      m[m.sel === 'x' ? 'fx' : 'fz'] = manClamp(m.sel, this.manF(m.sel) + (code === 364 ? 0.01 : -0.01));
    }
    if (this.on) this.pitch = (this.pitch < 0 ? -1 : 1) * this.manF(m.sel); else this.manPush();
  }
  manSetFeed(n) {                       // the slider, FINE / NORMAL / ROUGH: the feed of the chosen axis, n hundredths of a mm per turn
    const m = this.mn;
    if (m.sel === 't') return;
    m[m.sel === 'x' ? 'fx' : 'fz'] = manClamp(m.sel, n / 100);
    if (this.on) this.pitch = (this.pitch < 0 ? -1 : 1) * this.manF(m.sel); else this.manPush();
  }
  manStopSet(k, typed, neg) {
    if (this.on) return;
    if (k === 'z' && this.sc.nut && !this.sc.z.on) return void this.say('Z is not measured: no stop point');
    let v = this.manAt(k);
    if (typed) {
      if (!this.num) return;
      const n = this.takeNum(), du = Math.round(n.value * 10000);
      if (k === 'x' && du > 2500000) return void this.say('Ø 250 is the maximum');
      if (k === 'z' && du > 6000000) return void this.say('Z is outside the lathe');
      v = quant(k === 'x' ? (this.x <= 0 ? -1 : 1) * Math.trunc(du / 2) / 10000 : neg ? -du / 10000 : du / 10000);
    }
    this.mn.stop[k] = r4(v + this.org[k]); this.mn.side[k] = 0;
  }
  manAction(c) {
    const m = this.mn;
    if (!this.manual()) { if (this.mdNow === 'auto') this.say(this.modeWord()); return; }
    switch (c) {
      case 354: return this.manStart('x', 1);
      case 355: return this.manStart('x', -1);
      case 356: return this.manStart('z', 1);
      case 357: return this.manStart('z', -1);
      case 358: return this.manStart('t', 0);
      case 359: if (this.on) this.stop(); return;
      case 360: case 361: case 362: if (this.lockedBy('mode')) return; return this.manChoose(c === 361 ? 'x' : c === 362 ? 't' : 'z');
      case 363: case 364: case 365: return this.manFeedKey(c);
      case 366: return this.manStopSet('x', false); case 367: return this.manStopSet('z', false);
      case 368: return this.manStopSet('x', true); case 369: return this.manStopSet('z', true, false); case 398: return this.manStopSet('z', true, true);
      case 297: case 299: if (this.lockedBy('targets')) return; m.stop[c === 297 ? 'x' : 'z'] = null; return;
      case 300: case 309: if (this.lockedBy('mode')) return; this.manSetThread(m.pitch, c === 309, m.inside, m.pick); if (m.sel === 't') this.manPush(); return;
      case 399: return this.manInside(false);
      case 353: return this.manInside(true);
      case 1261: if (this.lockedBy('startover')) return; m.hx = null; return;
      default: if (c > 1200 && c <= 1260) this.manSetFeed(c - 1200); return;
    }
  }
  manView() {
    const m = this.mn, r = this.mnRun, sx = this.manShown('x');
    return { sel: m.sel, fz: m.fz, fx: m.fx, pitch: m.pitch, pick: m.pick, left: m.left, in: m.inside, sx: sx === null ? null : r4(-2 * sx), sz: this.manShown('z'), dir: m.dir, same: !!m.hx,
      togo: this.on && r && r.bound ? r2(Math.abs(r.bound.at - (r.nut ? this.scaleAt('z') : this[r.k])) * (r.k === 'x' ? 2 : 1)) : null, ...(this.sc.nut ? { nut: true, fits: this.nutFits(), stand: !!(this.nutRun() && r.stand), proved: !!(this.nutRun() && r.proved) } : {}) };
  }
  mark() { if (this.trace) this.trace.push([this.x, this.z]); }

  runTick(dt) {
    if (this.m0) return;
    let budget = dt;
    const full = dt;                                // this.spun is updated after the run: the angle now is further by what this tick has used
    while (budget > 1e-12 && this.run) {
      const r = this.run, cyc = r.cycle;
      if (cyc) {
        if (!r.seg && !r.next() && r.trip) { this.mark(); if (r.g) { this.gcOver(r.trip); if (this.m0) return; continue; } this.tripOver(); return; }
        if (this.tripWant && !r.trip && this.mode !== 9) {
          const q = r.seg;
          if (this.mode === 7 && q && (q.kind === 'out' || (q.kind === 'cut' && (q.synced || this.starts > 1))) && !r.leaving) { r.leaving = true; if (q.kind === 'cut') { r.redo = true; r.skipTo('out'); } }
          else if (!r.leaving) { this.tripGo(); continue; }
        }
        if (!r.seg) { this.op = r.ops; this.mark(); this.finishRun('done'); return; }
        const s = r.seg; this.op = s.op;
        const thread = this.mode === 7 && (s.kind === 'cut' || s.kind === 'out');
        if (this.spinOff() && !r.trip) this.hold = true;
        if (thread && s.kind === 'cut' && this.hold && this.spinOff() && Math.abs(this.rpm) < 1) { r.redo = true; r.skipTo('out'); continue; }   // the spindle stopped in the thread: out of it, later the same pass again
        this.held2 = this.hold && !thread;
        if (this.held2) return;
        if (thread && s.kind === 'cut' && !s.synced && this.starts === 1 && this.pitch) {      // the cut starts when the spindle is at the angle of the groove: z - pitch * turns is the same every time
          if (s.wait === undefined) s.wait = (((this.z + this.org.z + this.threadShift) / this.pitch - this.spun - Math.abs(this.rpm) / 60 * (full - budget)) % 1 + 1) % 1;
          const n = Math.abs(this.rpm) / 60;
          if (s.wait > n * budget) { s.wait -= n * budget; return; }
          budget -= n > 0 ? s.wait / n : 0; s.synced = true;
          if (budget <= 1e-12) return;
        }
      } else {
        if (r.tap) {                               // G84.1: the spindle of the program stops first, then the tap or die
          if (r.tap === true) { if (this.tap.done()) { this.g84 = false; r.tap = null; continue; } } else if (!this.hold && this.rpm === 0) { this.tap.start(r.tap); this.g84 = r.tap; r.tap = true; }
          return;
        }
        if (this.tripWant && r.move && r.move.kind !== 'C' && !r.tail && !r.stuck) { this.mark(); this.gcLeave(); continue; }
        if (r.move && (this.hold && !(r.tail && !this.spinOff()))) return;
        if (!r.move) {
          if (this.hold && !r.tail) return;
          if (!r.exec(this)) { if (this.run === r && this.on) { this.mark(); this.finishRun('done'); } return; }
          if (this.m0 || !this.on) return;
          continue;
        }
        if (this.waits()) return;
      }
      const s = cyc ? r.seg : r.move;
      if (s.kind === 'C') { this.cTarget = s.c; if (Math.abs(this.c - s.c) < 1e-6) r.move = null; return; }
      const x = s.x ?? this.x, z = s.z ?? this.z, dx = x - this.x, dz = z - this.z, dist = Math.hypot(dx, dz), v = Math.max(1e-6, this.rate(s));
      const main = s.thread && s.kind !== 'rapid' && Math.abs(dz) > 1e-9 ? Math.abs(dz) : dist, step = v * budget;
      if (cyc && r.leaving && s.kind === 'out') this.z += Math.min(budget, main / v) * Math.abs(this.rpm) / 60 * this.pitch * this.starts;   // Z still follows the thread
      const x0 = this.x, z0 = this.z;
      if (step >= main) { this.x = x; this.z = z; budget -= main / v; this.mark(); if (this.watch) this.watch(x0, z0, s, r); if (cyc) r.done(this); else { r.moved(this, s); r.move = null; } if (cyc && !this.run) return; } else { const q = step / main; this.x += dx * q; this.z += dz * q; budget = 0; if (this.watch) this.watch(x0, z0, s, r); }
    }
  }
  rate(s) {
    const n = Math.abs(this.rpm) / 60, f = Math.abs(this.pitch);
    if (s.kind === 'cut') return n * f * (s.slow ? 0.5 : 1) * (s.thread ? this.starts : 1);
    if (s.kind === 'feed') return Math.min(RAPID_MM_S, Math.max(1, n) * f);
    if (s.kind === 'g') return s.thread || s.perRev ? n * s.f : s.f / 60 * this.ov;
    return s.f ? Math.min(RAPID_MM_S, s.f / 60) : RAPID_MM_S;            // G0: with G95 at the speed of the joystick, with G94 at F like NanoELS
  }
  // the program waits for the spindle: it has to turn, and for a cut it has to reach 80 % of the speed (at most 6 s)
  waits() {
    if (!this.required()) return false;
    const rapid = this.run.move && this.run.move.kind === 'rapid', rpm = Math.abs(this.rpm);
    if ((this.sp.dir || !rapid) && rpm < 30) return true;
    return !rapid && !this.run.move.thread && [3, 4].includes(this.sp.dir) && this.clock - this.sp.cmdAt < 6000 && rpm < 0.8 * this.spCmd;
  }

  // ---------------------------------------------------------------- spindle (KwSpinRun and KwSpindle)
  permitRelay() { return this.perm && this.pilz && !this.alarmed; }
  permit() { return this.permitRelay() && !this.spLock; }
  runDir() { return this.power || !this.spAuto ? (this.taken ? this.progDir || 0 : this.handRun ? this.spDir : 0) : 0; }
  spinWaiting() { return this.taken ? (this.trip && !this.permitRelay() ? 1 : 0) : this.handRun || this.estop || (this.spAuto && (this.spLock || !this.power)) ? 0 : this.spinSwitch || 2; }
  inProgram() { return (this.locked && this.mode === 9) || this.tapOn(); }
  spinRun() {
    const s = this.sp, cmd = this.tapOn() ? this.tapDir : s.dir === 3 ? 1 : s.dir === 4 ? -1 : s.dir === 5 ? 0 : 2;
    if (this.inProgram() && cmd !== 2) {           // the program runs the spindle, RESET and F/0/R do not
      if (!this.taken) { this.taken = true; this.trip = 0; this.progDir = this.handRun ? this.spDir : 0; this.handRun = false; }
      if (cmd && (!this.permit() || !this.spAuto)) this.trip = 1;
      let want = this.trip || !this.permit() || !this.spAuto ? 0 : cmd;
      if (want && this.lastDir && this.lastDir !== want && Math.abs(this.rpm) >= 30) want = 0;       // through zero
      if (want) this.lastDir = want;
      this.progDir = want;
      if (this.on && (cmd || this.tapOn()) && (this.trip || this.progBlock()) && !this.tripOn) this.hold = true;
    } else if (this.taken) { this.taken = false; this.trip = 0; this.progDir = 0; this.handRun = false; }   // after a program only RESET
    if (!this.permit() || !this.spinSwitch) this.handRun = false;
    if (this.handRun) this.lastDir = this.spDir;
  }
  spindleTick(dt) {
    this.tapDir = this.tap.step({ at: this.spun, on: this.tapOn(), run: !this.hold, ov: this.ov || 1, ms: this.clock });
    if (this.tapOn() && this.tap.stuck) this.hold = true;
    if (this.mode === 13 && this.on && this.tap.done()) { this.finishRun('done'); this.tapDir = 0; }
    this.spinRun();
    const s = this.sp, k = this.kn, pot = this.pot, inProg = this.inProgram(), hasS = !!(s.rpm || s.css > 0);
    let progRpm = s.rpm || 0;
    if (s.css > 0) progRpm = Math.min(1000 * s.css / (Math.PI * Math.max(2 * Math.abs(this.x), 2)), s.cap || MAX_RPM, MAX_RPM);
    let cmd, ov = 1;
    const frozen = inProg && this.on && this.clock < s.frozenUntil;
    if (!this.spAuto) { cmd = progRpm || MAX_RPM * pot; k.was = false; k.last = cmd; }   // the program can only recommend
    else if (inProg) {        // knob = override of speed AND feed, its position at program start is 100 %; no S = the knob is the speed
      if (!k.was) { k.anchor = pot; k.base = 1; k.lastOv = 1; k.frozen = false; }
      if (k.frozen && !frozen) { k.anchor = pot; k.base = k.lastOv; }
      ov = pot >= k.anchor ? (k.anchor >= 0.999 ? k.base : k.base + (1.5 - k.base) * (pot - k.anchor) / (1 - k.anchor))
        : (k.anchor <= 0.001 ? k.base : k.base - (k.base - 0.5) * (k.anchor - pot) / k.anchor);
      if (frozen) ov = k.lastOv;
      k.frozen = frozen; k.was = true; k.lastOv = ov;
      cmd = hasS ? progRpm * ov : MAX_RPM * pot * pot;
      k.last = cmd;
      if (s.dir === 5) cmd = 0;
      if (this.tapOn()) cmd = this.tap.rpm;
    } else {
      k.was = false; cmd = MAX_RPM * pot * pot;        // after a program the spindle stands, so the knob means what it shows
      if (cmd < 0.01 * MAX_RPM) cmd = 0;
      k.last = cmd;
    }
    this.ov = ov;
    this.spCmd = Math.round(Math.min(cmd, MAX_RPM)); this.spOv = Math.round(ov * 100);
    if (!this.permit()) this.spJog = 0;
    const dir = this.live ? 0 : this.runDir();
    let target = !this.spAuto ? (this.perm && this.pilz ? MAX_RPM * pot * this.spinSwitch : 0) * (this.handRun ? 1 : 0) : dir * this.spCmd;
    if (this.spAuto && this.power && this.spJog && !this.locked && !dir) target = 30 * this.spJog;   // JOG: slow turn while held
    const a = 4000 * dt;
    this.rpm += Math.max(-a, Math.min(a, target - this.rpm));
    if (Math.abs(this.rpm) < 1 && target === 0) this.rpm = 0;
    this.spun += this.rpm / 60 * dt * this.spinScale;
    this.angle = ((this.angle + this.rpm * 6 * dt) % 360 + 360) % 360;
    this.turns += Math.abs(this.rpm) / 60 * dt;
    if (this.cTarget !== undefined) {
      const d = this.cTarget - this.c, step = C_DEG_S * dt;
      this.c = Math.abs(d) <= step ? this.cTarget : this.c + Math.sign(d) * step;
      this.angle = ((this.cZero + this.c) % 360 + 360) % 360;
      if (this.c === this.cTarget) this.cTarget = undefined;
    }
  }

  // ---------------------------------------------------------------- what the screens say (kwBuildPrompt)
  alarm() { return !this.pilz ? (this.estopDown ? 'E-STOP: release it, then press RESET' : 'Machine is off: press RESET') : this.alarmed ? 'Servo alarm: press RESET to clear it' : null; }
  fmtLen(v, max) { return trim(this.measure ? v / 25.4 : v, max); }
  prompt() {
    let p = this.basePrompt();
    const spin = this.mode === 9 || this.mode === 13 ? this.progBlock() : this.spinOff() ? this.spinHint() : '';
    if (this.note && this.note.estop && !this.alarm()) this.note = null;
    if (this.note && this.note.spin && !spin) this.note = null;
    if (this.note && this.clock < this.note.until) p = { text: this.note.spin ? spin : this.note.text, kind: 2 };
    else if (this.scErr) p = { text: this.scErr, kind: 2 };
    else if (!this.spAuto && this.power && (p.kind === 0 || !p.text)) p = { text: 'Spindle on BYPASS: the ELS does not control it', kind: 2 };      // the yellow band of table D
    if (this.kbd === 'pi') p = { text: p.text || 'Typing on the Pi screen', kind: 4 };
    return p;
  }
  // what the nearest START does for a program that begins with a pause (the words of kwToolInSays / kwPauseSays)
  progSpinSays() { const s = this.scan; return !s.spindle ? '' : s.rpm > 0 ? `The chuck will turn at ${s.rpm}` : 'No speed in the program: use SPEED knob'; }
  chuckPending() { return this.ui === 'kw' && this.lim[0] === null && !this.chuckSaid; }
  toolInSays() { const t = this.scan.firstId; return this.chuckPending() ? `${t} is in. START says the chuck limit is not set, the next START cuts` : `${t} is in: START cuts now${this.scan.spindle ? `. ${this.progSpinSays()}` : ''}`; }
  startSays(lead) { return this.scan.pauseFirst ? lead + (this.toolIn ? this.toolInSays() : this.pauseSays()) : ''; }
  pauseSays() { const w = this.scan.firstId ? `asks for ${this.scan.firstId}, the chuck stays off` : 'goes to the pause, the chuck stays off'; return this.chuckPending() ? `START says the chuck limit is not set, the next START ${w}` : `START ${w}`; }
  basePrompt() {
    const P = (text, kind = 0) => ({ text, kind }), g = (k) => this.getStop(k), aw = this.awayPrompt();
    if (aw) return aw;
    if (this.mode === 9) {
      if (this.m0) { const t = this.m0Msg || 'Pause in the program', i = t.indexOf('C'); return P(this.m0Msg && i >= 0 && /[\d.-]/.test(t[i + 1] || '') ? `${t} (now C${(((this.angle - this.cZero) % 360 + 360) % 360).toFixed(1)})` : t, 1); }
      if (this.on) {
        if (this.g84) return this.tapPrompt();
        if (this.hold && this.holdState() === 1) return P('Pause after this pass', 1);
        if (this.hold) return P(this.carLock ? CL_HOLD : this.required() && this.progBlock() ? this.progBlock() : this.trip === 2 ? 'F/0/R was moved. START continues' : 'Paused', 1);
        if (this.run && this.run.move && this.waits()) return P('Waiting for the spindle', 1);
        if (!this.spAuto && this.sp.rpm && Math.abs(Math.abs(this.rpm) - this.spCmd) > 0.15 * this.spCmd) return P(`Set speed ~${this.spCmd} (now ${Math.round(Math.abs(this.rpm))})`, 2);
        return P(this.run ? this.run.cmd.slice(0, 30) : '');
      }
      if (this.setup === 2 && this.wanted) return P(`Run ${this.wanted}?${this.scan.pauseFirst ? ` ${this.toolIn ? this.toolInSays() : this.pauseSays()}` : this.scan.spindle ? ` ${this.progSpinSays()}` : ''}`, 1);
      const t = this.errText || (!this.progs.size ? 'No programs yet' : !this.wanted ? 'Choose a program' : { done: `Finished${this.startSays('. ')}`, estop: 'Ended by E-STOP: touch off again', stopped: `Stopped before the end${this.startSays('. ')}` }[this.end] || (this.scan.pauseFirst ? this.startSays('') : 'Ready'));
      return P(t, this.errText || this.end === 'estop' ? 2 : 0);
    }
    if (this.mode === 13) {
      const s = this.tapSet, t = this.progBlock();
      if (this.on) return this.tapPrompt();
      if (this.setup) return P(this.tapAsk ? 'The chuck will turn BACKWARDS to take the tool out. START?' : `The chuck will turn ${trim(s.fwd, 2)} forward, ${trim(s.back, 2)} back at ${s.rpm}. Tailstock free?`, 1);
      return t ? P(t, 2) : P(this.tap.at > 0.1 ? 'Stopped. BACK OUT takes the tool out' : this.end === 'done' && this.tap.at < -1.5 ? 'Done. The tool is out' : !this.pitch ? 'Which thread? Pick it' : 'Ready');
    }
    if (passMode(this.mode)) {
      const missing = (this.mode === 6 ? ['xo', 'xi'] : KEYS).some((k) => g(k) === null), [zs, , xs] = this.roles();
      if (!this.num && missing && !this.on) return this.guide ? P('Drive to the target', 4) : P('Set the sizes', 2);
      if (!this.on && this.setup && this.spinOff()) return P(this.spinHint(), 2);
      if (!this.on && this.setup) {
        const z = this.mode === 6 ? this.cutZ() ?? this.z : g(zs), x = g(xs);
        return P(Math.abs(z - this.z) < STEP / 2 && Math.abs(x - this.x) < STEP / 2 ? 'Way clear?' : `To Ø${this.fmtLen(2 * Math.abs(x), 2)} Z${this.fmtLen(z, 2)}`, 1);
      }
      if (this.on && this.hold) return P(this.clBlocks() && this.holdState() === 2 ? CL_HOLD : this.spinOff() ? (this.cutoff && this.op > 0 ? 'Blade in the cut. RESET, then START' : this.spinHint()) : this.holdState() === 1 ? 'Pause after this pass' : 'Paused', 1);
      if (!this.on && !missing && this.spinOff()) return P(this.spinHint(), 2);
      if (this.on) return P(this.pbpRun ? `Pass ${this.pbpN + 1}` : `Pass ${Math.max(this.op, this.resOp)} of ${Math.max(this.op, this.passes * this.starts)}`);
      if (this.done === 1) return P(this.mode === 7 ? 'Try it. Do not move the part' : this.cutoff ? 'Done. The part is off' : 'Done. Measure it');
      if (this.done === 2 && this.pbpOn() && !this.once) return P(this.pbpNextText());
      if (this.done === 2) return P(this.take > 0 ? `One pass: ${this.fmtLen(this.take, 3)} off the Ø` : 'One pass at the same size');
      return P(this.end === 'stopped' ? 'Stopped. START begins again' : this.end === 'estop' ? 'Ended by E-STOP: check X and Z' : 'Ready', this.end === 'estop' ? 2 : 0);
    }
    return P('');
  }

  status() {
    const ax = (a) => ({ pos: r4(a === 'z' && this.nutShown() ? this.scaleAt('z') : this[a]), origin: r4(this.org[a]), act: true, ena: this.ena[a], stopA: this.stops[a][0], stopB: this.stops[a][1], ...(this.sc[a].on ? { scale: r4(this.scaleAt(a)), free: this.sl[a].free } : { scale: null }) });
    const p = this.prompt(), alarm = this.alarm(), names = this.names(), hold = this.holdState(), prg = this.mode === 9 && this.wanted && this.scan && this.scan.spindle, pf = this.ui === 'kw' && this.mode === 9 && this.wanted && this.scan && this.scan.pauseFirst;
    const st = {
      t: 'st', on: this.locked, sync: this.on && this.mnRun && this.mnRun.wait ? Math.max(1, Math.floor(this.mnRun.wait * 2400)) : 0, mode: this.mode, modeName: MODE_NAMES[this.mode], measure: this.measure,
      pitch: this.pitch, starts: this.starts, step: 1, rpm: Math.round(Math.abs(this.rpm)),
      angle: r2(this.angle), turns: r2(this.turns), x: ax('x'), z: ax('z'), y: null,
      setup: this.setup, lastSetup: LAST_SETUP[this.mode] || 0, passes: this.passes, pick: this.pick, op: this.op, aux: this.aux, cone: Math.round(this.cone * 1e5) / 1e5, ...(this.thick !== null ? { thick: r4(this.thick) } : {}),
      num: { active: !!this.num, raw: this.num ? this.num.raw : 0, value: this.num ? this.num.value : 0, text: this.num ? this.num.text : '' },
      end: this.end, done: this.done, take: this.done === 2 ? r4(this.take) : 0, phase: this.phase()[0], state: this.phase()[1], pbp: this.pbpView(), away: this.awayView(), left: this.pickLeft, sharp: this.sharp, finish: this.finish,
      maxRpm: (this.mode === 7 || (this.manual() && this.mn.sel === 't' && this.mode < 2)) && this.pitch ? Math.min(9999, Math.floor(RAPID_MM_S * 60 / (Math.abs(this.pitch) * this.starts))) : 0, ratioSet: this.ratioSet && this.cone > 0,
      ...(this.sc.x.on || this.sc.z.on || this.sc.nut ? { sc: { x: this.sc.x.mm, z: this.sc.z.mm, xrev: this.sc.x.rev, zrev: this.sc.z.rev, sep: this.sc.sep, limit: this.sc.limit, wait: this.sc.wait, nut: this.sc.nut } } : {}),
      ...(alarm ? { alarm } : {}), stage: this.stage(), ...(this.startNo() ? { startNo: this.startNo() } : {}), ...(this.note && this.note.danger && this.clock < this.note.until ? { danger: this.note.text } : {}), ...(this.carLock ? { cl: true } : {}), ...(this.md ? { md: this.md, mdNow: this.mdNow } : {}), ...(this.manual() ? { man: this.manView() } : {}),
      lim: { chuck: this.limShown(0), tail: this.limShown(1), xout: this.limShown(2), ok: this.limitsOk }, zero: { ...this.zero, skip: this.skip }, latch: this.latch ? { x: r4(this.latch.at - this.org.x), d: r4(-2 * (this.latch.at - this.org.x)) } : null, rough: this.rough ? 'steps' : 'along',
      cutoff: this.cutoff && this.mode === 6, blade: this.blade, peck: this.peck, len: this.len, edge: this.edgeTail ? 'tail' : 'chuck',
      passLim: { steel: this.passLim[0], alu: this.passLim[1] }, material: this.alu ? 'alu' : 'steel', still: this.stillNow(), deep: this.deepView(),
      prg: { spindle: !!prg, rpm: prg ? this.scan.rpm : 0, pause: !!pf, id: pf ? this.scan.firstId : '', toolIn: !!pf && this.toolIn, chuck: this.mode === 9 && !!this.wanted && this.chuckPending() }, reset: !this.permitRelay(), tap: this.tapView(),
      promptKind: alarm ? 3 : p.kind, ctx: 0, prompt: p.text,
      gc: this.mode === 9 ? { index: this.progIndex, count: names.length, progress: this.run && this.locked ? r3(this.run.progress()) : 0, prog: this.wanted, cmd: this.run && this.locked ? this.run.cmd : '' } : null,
      guide: this.guide ? { axis: this.guide.axis, target: r4(this.guide.target), dist: r4(this.guide.target - this[this.guide.axis]) } : null,
      c: r2(((this.angle - this.cZero) % 360 + 360) % 360), hold, paused: hold === 2, idle: this.idle(), io: { ok: true, err: 0 },
      sp: { auto: this.spAuto, wait: this.estop ? 0 : this.spinWaiting(), cmd: this.spCmd || 0, ov: this.spOv || 100, prog: this.tapOn() || (this.inProgram() && !!(this.sp.rpm || this.sp.css)), run: this.inProgram(), perm: this.permitRelay(), frozen: this.clock < this.sp.frozenUntil,
        rel: false, ctl: this.spAuto, css: this.sp.css, cap: this.sp.cap, max: MAX_RPM },
      kbd: this.kbd, estop: 0, ui: this.ui, fw: 'kw-sim', ip: 'demo',
      // simulator extras (not sent by the firmware): for the mockup
      sim: { power: this.power, pot: this.pot, sw: this.spinSwitch, live: this.live, cAxis: r2(this.c), lock: !!this.spLock, progs: names },
    };
    this.st = st;
    const key = JSON.stringify(st);
    if (key === this.lastStatus && this.clock - (this.sentAt || 0) < 1000) return;   // at least once a second, like the firmware
    this.lastStatus = key; this.sentAt = this.clock;
    this.emit({ ...st, seq: ++this.seq });
  }
}

// a pass cycle as a list of straight moves. kind: rapid, feed (into the material), cut, out (leaves the cut), back
class Cycle {
  constructor(segs, ops) { this.cycle = true; this.segs = segs; this.i = 0; this.seg = null; this.ops = ops; this.leaving = this.redo = false; }
  progress() { return this.i / Math.max(1, this.segs.length); }
  next() { this.seg = this.segs[this.i] || null; return this.seg; }
  skipTo(kind) { while (this.segs[this.i] && this.segs[this.i].kind !== kind) this.i++; this.next(); }
  done(sim) {
    const s = this.seg;
    if (this.leaving && s.kind === 'out') { if (sim.tripWant) { this.i++; this.seg = null; this.leaving = false; sim.tripGo(); } else sim.finishRun('stopped'); return; }
    this.i++; this.seg = null;
    if (this.redo && s.last) { this.redo = false; this.i = this.segs.findIndex((q) => q.op === s.last); }
  }
}

// one G-code command after another, the way h5.ino splits and runs them: a line is cut before every G and M
class GRun {
  constructor(text, name) { this.name = name; this.text = text.endsWith('\n') ? text : text + '\n'; this.p = 0; this.line = 1; this.cmd = ''; this.buf = ''; this.perRev = false; this.f = 0; this.fr = 0; this.modal = 0; this.abs = true; this.inch = false; this.move = null; this.queue = []; this.tail = 0; this.comment = null; this.rel = {}; this.pts = []; this.chkPt = this.openPt = 0; this.stuck = this.feeding = false; this.front = 0; this.outer = null; this.next = { p: 0, line: 1 }; }
  progress() { return this.p / Math.max(1, this.text.length); }
  // the trail for TOOL AWAY (kwGc*): places since the last open one, and where the program goes on: the start of the cuts that are in work
  snap(sim) { return { ...this.next, abs: this.abs, inch: this.inch, perRev: this.perRev, f: this.f, fr: this.fr, modal: this.modal, first: this.first, rel: { ...this.rel }, live: sim.live, sp: { ...sim.sp } }; }
  restore() { const { sp, live, ...s } = this.chk; Object.assign(this, s, { rel: { ...s.rel }, buf: '', queue: [], move: null, feeding: false, tail: 0 }); this.next = { p: s.p, line: s.line }; }
  open(p) { return p.z <= this.front + 0.006 || (this.outer !== null && p.x < this.outer - 0.1); }
  trail(sim, feed, thread) {
    if (!this.pts.length) this.pts.push({ x: sim.x, z: sim.z });
    if (!feed || !this.feeding) { this.chk = this.cur; this.chkPt = this.pts.length - 1; }
    if (thread) this.stuck = true;
    this.feeding = feed;
  }
  moved(sim, m) {
    if (m.kind === 'C') return;
    const p = { x: sim.x, z: sim.z }, q = this.pts.at(-1) || p;
    if (same(p.x, q.x) && same(p.z, q.z)) return;
    if (m.kind === 'g') { this.front = Math.min(this.front, p.z, q.z); this.outer = Math.min(this.outer ?? 1e9, p.x, q.x); } else if (this.open(p)) { this.pts = [p]; this.chkPt = 0; this.stuck = false; return; }
    if (this.pts.length >= 256) this.stuck = true; else this.pts.push(p);
  }
  backLine() { let p = this.chk.p, line = this.chk.line; while (p < this.text.length && this.text[p] <= ' ') if (this.text[p++] === '\n') line++; return line; }
  // runs commands until one of them moves, pauses or ends the program; false = the end
  exec(sim) {
    if (this.queue.length) { this.move = this.queue.shift(); return true; }
    let brace = false, semi = false;
    while (this.p < this.text.length) {
      const c = this.text[this.p++];
      if (brace) { if (c === ')') { brace = false; const lt = this.comment.match(/^\s*@pause live\b(.*)/); if (lt) sim.live = !/\boff=1\b/.test(lt[1]); } else if (c === '\n') { this.line++; return this.fail(sim, 'a comment without )', 'is not closed', 1); } else this.comment += c; continue; }
      if (c === '(') { brace = true; this.comment = ''; continue; }
      if (c === ';') { semi = true; continue; }
      if (semi && c !== '\n') continue;
      if (c === '\r' || c === '%') continue;
      const cut = c === 'G' || c === 'M', run = c === '\n' ? this.buf.length > 1 : cut;
      if (c === '\n') semi = false;
      if (!run) { if (c === '\n') { this.line++; this.buf = ''; } else this.buf += c; continue; }
      const cmd = this.buf.trim(); this.buf = cut ? c : '';
      const go = cmd ? this.one(sim, cmd) : 0;
      if (c === '\n') this.line++;
      if (go === 'end') return false;
      if (go) return true;
    }
    return false;
  }
  fail(sim, what, why = 'is not supported', back = 0) { const w = [...what.slice(0, 24)].map((c) => (c >= ' ' && c <= '~' ? c : '?')).join('').trim(); sim.finishRun('error'); sim.errText = `Stopped at line ${this.line - back}: ${w ? w + ' ' : ''}${why}`; return false; }
  one(sim, cmd) {
    this.cur = this.snap(sim); this.next = { p: this.p - 1, line: this.line };
    let c = cmd; if (c[0] === 'N' && c.indexOf(' ') > 0) c = c.slice(c.indexOf(' ') + 1);
    this.cmd = c.slice(0, 40);
    const has = (l) => c.indexOf(l) >= 0, num = (l) => { const m = c.slice(c.indexOf(l) + 1).match(/^[\d.-]+/); return m ? parseFloat(m[0]) || 0 : 0; }, code = c[0], op = Math.trunc(num(code)), u = this.inch ? 25.4 : 1, s = sim.sp;
    if (!(code === 'G' && op === 32) && has('F')) { const f = num('F'); if (f > 0) { if (this.perRev) this.fr = f * u; else this.f = f * u; } }
    if (code !== 'M' || op > 1) this.old = this.comment, this.comment = null;
    if (code === 'G' && op === 29) {              // G29.1 P1 Q1: the tool goes away from the material from where it stands, kwG29(). A limit makes it shorter, it is no error
      const p = has('P') ? num('P') * u : 0, q = has('Q') ? num('Q') * u : 0, no = !has('.1') ? 'is not supported' : !(has('P') || has('Q')) || Math.abs(p) > 5 || q < 0 || q > 5 ? 'P and Q: 5 mm at most' : ''; if (no) { this.fail(sim, c, no); return 1; }
      const lt = sim.limShown(1), lx = sim.limShown(2); let x = sim.x - p, z = sim.z - q; if (p < 0 && x > 0) x = Math.max(0, sim.x); if (p > 0 && lx !== null) x = Math.max(x, Math.min(sim.x, lx)); if (lt !== null) z = Math.max(z, Math.min(sim.z, lt));
      if (this.tail) this.tail = this.tail === 1 ? 2 : 0; this.first = true; if (same(x, sim.x) && same(z, sim.z)) return 0; this.trail(sim, false, false); this.queue.push({ kind: 'rapid', f: this.perRev ? 0 : this.f || 120, x: r4(x), z: r4(z) }); this.move = this.queue.shift(); return 1;
    }
    if (code === 'G' && op === 84) {              // G84.1 P2 Q0.5 R16 S60 [K-1]: the tap or die in the tailstock, backs out by itself
      const w = (l, d) => (has(l) ? num(l) : d), t = { fwd: w('P', 2), back: w('Q', 0.5), rpm: w('S', 60), turns: w('R', 0), left: w('K', 1) < 0, out: false };
      const no = !has('.1') ? 'is not supported' : !(t.turns > 0 && t.turns <= 200) ? 'R: 1 to 200 turns' : !tapOk(t.fwd, t.back) ? 'P has to be more than Q' : t.rpm < 10 || t.rpm > 200 ? 'S: 10 to 200' : '';
      if (no) { this.fail(sim, c, no); return 1; }
      s.dir = 5; s.rpm = s.css = 0; this.tap = t; return 1;
    }
    if (code === 'G' && op === 96) { s.css = has('S') ? num('S') : s.css; } else if (code === 'G' && op === 97) { s.css = 0; if (has('S')) s.rpm = num('S'); } else if (code === 'G' && op === 50) { if (has('S')) s.cap = num('S'); } else if (has('S')) { s.cmdAt = sim.clock; if (s.css > 0) s.css = num('S'); else s.rpm = num('S'); }
    const note = this.old || ''; if (/LIVE TOOL (AXIAL|RADIAL)/i.test(note)) sim.live = true; if (/LIVE TOOL DONE/i.test(note)) sim.live = false;
    if (code === 'S' || code === 'F' || code === 'T') return 0;
    if (code === 'M') {
      if ([3, 4, 5].includes(op)) { s.dir = op; s.cmdAt = sim.clock; if (op === 5) s.rpm = s.css = 0; return 0; }
      if (op === 0 || op === 1) {
        // the last comment read so far, like kwComment in the firmware: on the same line or right before M0, never the next line
        sim.m0Msg = cutBytes(this.comment || '', MAX_PAUSE_BYTES); this.comment = null;
        if (/LIVE TOOL (AXIAL|RADIAL)/i.test(sim.m0Msg)) sim.live = true; if (/LIVE TOOL DONE/i.test(sim.m0Msg)) sim.live = false;
        sim.hold = false; sim.hush(); this.first = true; this.rel = { x: sim.x, z: sim.z }; sim.gcPause = { x: sim.mach('x'), z: sim.mach('z') }; if (sim.tripWant) { sim.tripWant = false; sim.tripAsk = 1; } sim.on = false; sim.m0 = true; sim.mark();
        if (++sim.pauseNo === 1 && sim.toolPass) { sim.toolPass = false; sim.passPause(); }
        sim.toolPass = false; return 1;
      }
      if (op === 2 || op === 30) return 'end';
      this.fail(sim, c); return 1;
    }
    if (code !== 'G' && !'XZY'.includes(code)) { this.fail(sim, c); return 1; }
    const g = code === 'G' ? op : 0;
    if (![0, 1, 32].includes(g)) {
      if (g === 20 || g === 21) this.inch = g === 20; else if (g === 90 || g === 91) this.abs = g === 90; else if (g === 94 || g === 95) { this.perRev = g === 95; if (this.perRev) this.f = 0; else this.fr = 0; } else if (![96, 97, 50, 18].includes(g)) { this.fail(sim, c); return 1; }
      return 0;
    }
    if (g === 32) { s.frozenUntil = sim.clock + 1500; this.tail = 1; if (!s.dir) { s.dir = 3; s.cmdAt = sim.clock; } } else { if (this.tail) this.tail = this.tail === 1 ? 2 : 0; if (code === 'G') this.modal = g; }
    const rapid = g !== 32 && this.modal === 0;
    if (!rapid && g !== 32 && !s.dir && sim.required()) { s.dir = 3; s.cmdAt = sim.clock; }
    if (g === 32 && !(num('F') > 0 && has('F'))) { this.fail(sim, '', 'G32 requires positive F pitch'); return 1; }
    const at = (a) => { const l = a.toUpperCase(); if (!has(l)) return undefined; const v = num(l) * u; if (this.abs) return v; const base = this.rel[a] ?? sim[a]; return base + v; };
    const x = at('x'), z = at('z');
    if (!this.abs) { if (x !== undefined) delete this.rel.x; if (z !== undefined) delete this.rel.z; }
    const past = (z !== undefined && !same(z, sim.z) && sim.limPast('Z', 'z', z)) || (x !== undefined && !same(x, sim.x) && sim.limPast('X', 'x', x));
    if (past) { this.fail(sim, '', past); return 1; }
    if (x !== undefined || z !== undefined) this.trail(sim, !rapid, g === 32);
    if (has('Y')) this.queue.push({ kind: 'C', c: num('Y') });
    if (x !== undefined || z !== undefined) {
      const m = rapid ? { kind: 'rapid', f: this.perRev ? 0 : this.f || 120 } : { kind: 'g', f: g === 32 ? num('F') * u : this.perRev ? this.fr : this.f || 120, perRev: this.perRev, thread: g === 32 };
      if (this.first && rapid && x !== undefined && z !== undefined) { const a = { ...m, x }, b = { ...m, z }; this.queue.push(...(x < sim.x ? [a, b] : [b, a])); } else this.queue.push({ ...m, x, z });   // after a pause never diagonal
      this.first = false;
    }
    if (!this.queue.length) return 0;
    this.move = this.queue.shift(); return 1;
  }
}

// One look through a program (kwScanProgram): does it turn the spindle, the first speed, and how far X and Z go up to the first M0
export function scanProgram(text) {
  const o = { spindle: false, rpm: 0, hi: null, lo: null, out: null, ...pauseFirst(text) };
  let abs = true, inch = false, perRev = false, css = false, dir = 0, g = 0, sv = 0, cap = 0, px = null, pz = null, paused = false;
  text.split('\n').forEach((raw, i) => {
    let mx = null, mz = null, ms = null, m50 = false, g84 = false;
    for (const [, l, v0] of raw.replace(/\([^)]*\)?/g, ' ').replace(/;.*/, '').matchAll(/([A-Z])\s*(-?[\d.]*)/g)) {
      const v = parseFloat(v0) || 0, n = Math.trunc(v);
      if (l === 'G') { if ([0, 1, 32].includes(n)) g = n; else if (n === 20 || n === 21) inch = n === 20; else if (n === 90 || n === 91) abs = n === 90; else if (n === 94 || n === 95) perRev = n === 95; else if (n === 96 || n === 97) css = n === 96; else if (n === 50) m50 = true; else if (n === 84) g84 = true; } else if (l === 'M') { if (n >= 3 && n <= 5) { dir = n; if (n === 5) sv = 0; else o.spindle = true; } else if (n <= 1) paused = true; } else if (l === 'X') mx = v; else if (l === 'Z') mz = v; else if (l === 'S') ms = v;
    }
    if (g84) { o.spindle = true; if (!o.rpm) o.rpm = ms !== null ? Math.trunc(ms) : 60; sv = 0; dir = 5; }
    else if (ms !== null) { if (m50) cap = ms; else sv = ms; }
    const u = inch ? 25.4 : 1;
    if (mx !== null) px = abs ? mx * u : px === null ? null : px + mx * u;
    if (mz !== null) pz = abs ? mz * u : pz === null ? null : pz + mz * u;
    if ((mx !== null || mz !== null) && g !== 0 && dir !== 5 && (perRev || sv > 0 || g === 32)) o.spindle = true;
    if (!o.rpm && o.spindle && sv > 0) { let r = css ? (px ? sv * 1000 / (Math.PI * 2 * Math.abs(px)) : 0) : sv; if (css && cap > 0 && (!r || r > cap)) r = cap; o.rpm = Math.trunc(Math.min(r, MAX_RPM)); }
    if (paused) return;
    if (mz !== null && pz !== null) { if (!o.hi || pz > o.hi.v) o.hi = { v: pz, line: i + 1 }; if (!o.lo || pz < o.lo.v) o.lo = { v: pz, line: i + 1 }; }
    if (mx !== null && px !== null && (!o.out || px < o.out.v)) o.out = { v: px, line: i + 1 };
  });
  return o;
}

// kwScanProgram, the pause part: does the program begin with M0, with no axis move, M3 / M4, G29 / G84 / G32, live tool or C move before it (pauseFirst), and the tool of that pause
// from the tag right before it, (@pause tool id=T1 ...). Letters are read like the firmware reads them: capitals only, words cut at a letter, comments skipped.
export function pauseFirst(text) {
  const out = { pauseFirst: false, firstId: '' }, limit = Math.min(text.length, 262144);
  let seen = false, blocked = false, axis = false, just = false, tagTool = false, tagId = '', brace = false, semi = false, cm = '', letter = '', w = '';
  const tag = () => {
    if (seen) return;
    if (cm.startsWith('@pause')) { tagTool = /^@pause tool( |$)/.test(cm); tagId = ''; const m = cm.match(/ id=([A-Za-z0-9_.-]{0,15})/); if (tagTool && m) tagId = m[1]; if (cm.startsWith('@pause live')) blocked = true; }
    if (/LIVE TOOL (AXIAL|RADIAL)/i.test(cm)) blocked = true;
  };
  const word = () => {
    if (!letter) return;
    const o = Math.trunc(parseFloat(w) || 0), ax = letter === 'X' || letter === 'Y' || letter === 'Z';
    if (!seen && (ax || (letter === 'G' && [29, 32, 84].includes(o)) || (letter === 'M' && (o === 3 || o === 4)))) blocked = true;
    if (ax) axis = true;
    if (letter === 'M' && (o === 0 || o === 1) && !seen) seen = just = true;
    letter = ''; w = '';
  };
  for (let i = 0; i < limit; i++) {
    const c = text[i];
    if (c === '\n') { word(); if (just) { just = false; out.pauseFirst = !blocked && !axis; out.firstId = out.pauseFirst && tagTool ? tagId : ''; } axis = semi = brace = false; continue; }
    if (semi || c === '\r') continue;
    if (brace) { if (c === ')') { brace = false; tag(); } else if (cm.length < 95) cm += c; continue; }
    if (c === '(') { word(); brace = true; cm = ''; } else if (c === ';') { word(); semi = true; } else if (c >= 'A' && c <= 'Z') { word(); letter = c; w = ''; } else if (letter && /[-0-9.]/.test(c) && w.length < 15) w += c;
  }
  return out;
}

const tapOk = (fwd, back) => fwd >= 0.25 && fwd <= 20 && back >= 0 && back <= 10 && back < fwd;

// KwTap of the firmware (h5/kw_spindle.cpp), the same steps: turns forward, turns back, to the length, then out to 2 turns before the
// start. at = net turns, + into the material. Slows down before a change of direction and learns how far the spindle runs on.
export class Tap {
  constructor() { this.p = ''; this.at = 0; this.rpm = 0; this.stuck = 0; this.full = false; this.base = 0; this.known = false; this.set = { left: false }; this.coast = 0.01; this.was = this.held = this.limit = false; this.learn = 0; this.target = 0; }
  phase() { return this.p; }
  done() { return this.p === 'done'; }
  start(set) { this.req = set; this.p = set.out ? 'out' : 'in'; this.stuck = 0; if (!set.out) this.at = 0; }
  backOut() { this.outReq = true; }
  go(p, at, ms) {
    const s = this.set;
    if (p === 'back') this.target -= s.back; else if (p === 'in') this.target += s.fwd; else this.limit = this.known && this.at > 0;
    if (p === 'in' && s.turns > 0 && (this.target > s.turns || !(s.back > 0))) this.target = s.turns;
    if (p === 'out') this.target = -2;
    this.p = p; this.ref = at; this.refMs = ms;
  }
  step({ at: pos, on, run, ov, ms }) {
    if (on && this.req) {
      const other = this.set.left !== this.req.left, s = this.set = this.req; this.req = null;
      if (!s.out) { this.base = pos; this.known = true; this.at = 0; } else if (other) this.known = false;
      this.full = false; this.stuck = 0; this.learn = 0; this.target = 0; this.outReq = this.was = false;
      this.go(s.out ? 'out' : 'in', pos, ms);
    }
    const s = this.set, sign = s.left ? -1 : 1, zero = () => { this.rpm = 0; this.was = false; return 0; };
    this.at = this.known ? sign * (pos - this.base) : 0;
    if (!on) { if (this.wasOn) { this.wasOn = false; this.idleAt = this.at; } if (this.known && Math.abs(this.at - this.idleAt) > 5) this.known = false; if (!this.req) this.p = ''; this.outReq = false; return zero(); }
    this.wasOn = true;
    if (this.outReq) { this.outReq = false; if (this.p === 'in' || this.p === 'back') { this.full = false; this.learn = 0; this.go('out', pos, ms); } }
    if (!run || !this.p || this.p === 'done') { this.learn = 0; this.held = this.held || !run; return zero(); }
    if (this.stuck && !this.held) return 0;
    if (!this.was) { this.was = true; this.stuck = 0; this.ref = pos; this.refMs = ms; }
    if (this.learn) {
      if ((this.at - this.peak) * this.learn > 0) this.peak = this.at;
      else if ((this.peak - this.at) * this.learn > 0.03) { this.coast = Math.max(0, Math.min(0.25, this.coast + 0.6 * (this.peak - this.turnAt) * this.learn)); this.learn = 0; }
    }
    let way = this.p === 'in' ? 1 : -1, left = (this.target - this.at) * way;
    const aim = this.p === 'in' ? s.back > 0 || s.turns > 0 : this.p === 'back' || this.limit;
    if (aim && left <= this.coast) {
      if (this.p === 'out') { this.p = 'done'; return zero(); }
      this.turnAt = this.target; this.peak = this.at; this.learn = way;
      if (this.p === 'back') this.go('in', pos, ms); else if (s.turns > 0 && this.target >= s.turns - 0.001) { this.full = true; this.go('out', pos, ms); } else this.go('back', pos, ms);
      way = -way; left = (this.target - this.at) * way;
    }
    let want = Math.max(10, Math.min(200, s.rpm * ov));
    if (aim || this.limit) { const v = 60 * Math.sqrt(8 * Math.max(0, left - this.coast)); if (v < want) want = Math.max(v, Math.min(want, 15)); }
    this.rpm = want;
    const moved = (pos - this.ref) * sign * way;
    if (moved >= 0.02) { this.ref = pos; this.refMs = ms; } else if (moved < -0.5) this.stuck = 2; else if (ms - this.refMs >= 1500) this.stuck = moved < -0.1 ? 2 : 1;
    if (this.stuck) { this.held = false; return zero(); }
    return way * sign;
  }
}

const quant = (v) => r4(Math.round(v / STEP) * STEP);
// printDeciMicrons(): up to max digits, without zeros at the end
const trim = (v, max) => { let s = v.toFixed(max); if (s.includes('.')) s = s.replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
export const fieldNames = (mode, pitch, aux, cutoff = false) => {
  const gen = { zr: 'start Z', zl: 'end Z', xo: 'start Ø', xi: 'end Ø' };
  if (mode < 3 || mode > 7) return gen;
  if (mode === 6 && cutoff) return { ...gen, xo: 'bar Ø' };
  const n = mode === 3 ? (aux ? ['bar Ø', 'small end Ø'] : ['hole Ø', 'big end Ø']) : mode === 7 ? (aux ? ['thread Ø', 'root Ø'] : ['hole Ø', 'thread Ø']) : ['start Ø', 'end Ø'];
  return Object.fromEntries(cycleFields(mode, pitch, aux).map((k, i) => [k, ['start Z', 'end Z', ...n][i]])) ;
};
