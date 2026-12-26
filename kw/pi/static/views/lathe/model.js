// What the machine is doing and what comes next, in the operator's words. Pure functions of the ELS status, no DOM:
// the top line, the state word, the steps of a cycle, the names of the sizes, pass depths, times and the scene of the drawing.
import { MODE, PICKS, passMode, cycleFields, halfAngle, taperName, taperEnd, taperLen, checkSize, prepDia, passLeft } from '../../threads.js';

MODE.TAP ??= 13;                                                // tap or die in the tailstock, the ELS turns the chuck
export { MODE, passMode, cycleFields };
export const num = (v, d = 3) => (Number.isFinite(v) ? (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d).replace('-', '−') : '');
export const short = (v, d = 3) => (Number.isFinite(v) ? num(v, d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') || '0' : '');
export const dia = (r) => 2 * Math.abs(r);
// What the nearest START does for a program that begins with a pause, in the words of the ELS (kwToolInSays / kwPauseSays in h5/kw_glue.h), from prg.* of the status:
// pause = it begins with M0, id = the tool of that pause, toolIn = the ELS holds the word "it is in and touched", chuck = the first START only says that no chuck limit is set. '' = another program.
export function pauseWords(st) {
  const S = st && st.prg; if (!S || !S.pause) return '';
  const ask = S.id ? `asks for ${S.id}, the chuck stays off` : 'goes to the pause, the chuck stays off';
  if (S.toolIn) return S.chuck ? `${S.id} is in. START says the chuck limit is not set, the next START cuts` : `${S.id} is in: START cuts now${S.spindle ? `. ${S.rpm > 0 ? `The chuck will turn at ${S.rpm}` : 'No speed in the program: use SPEED knob'}` : ''}`;
  return S.chuck ? `START says the chuck limit is not set, the next START ${ask}` : `START ${ask}`;
}
export const stopOf = (st, k) => { const a = st && st[k[0]], v = a ? a[k === 'zl' || k === 'xi' ? 'stopA' : 'stopB'] : null; return v === undefined ? null : v; };
export const SIDE = { zr: ['z', 'b'], zl: ['z', 'a'], xo: ['x', 'b'], xi: ['x', 'a'] };
export const KEYS = ['zr', 'zl', 'xo', 'xi'];
export const outside = (st) => (st.mode === MODE.FACE ? true : st.mode === MODE.CUT ? !(st.pitch < 0) : st.aux !== false);

export const TABS = [['points', 'Points'], ['turn', 'Turn'], ['bore', 'Bore'], ['face', 'Face'], ['groove', 'Groove'], ['cutoff', 'Cutoff'], ['thread', 'Thread'], ['taper', 'Taper'], ['chamfer', 'Chamfer'], ['feed', 'Feed'], ['program', 'Program']];
export const TAB_MODE = { turn: MODE.TURN, bore: MODE.TURN, face: MODE.FACE, groove: MODE.CUT, cutoff: MODE.CUT, thread: MODE.THREAD, taper: MODE.TAPER, chamfer: MODE.TAPER, feed: MODE.FEED, program: MODE.PROGRAM };
export const tabOf = (st, chamfer = false) => ({ [MODE.TURN]: outside(st) ? 'turn' : 'bore', [MODE.FACE]: 'face', [MODE.CUT]: st.cutoff ? 'cutoff' : 'groove', [MODE.THREAD]: 'thread', [MODE.TAP]: 'thread', [MODE.TAPER]: chamfer ? 'chamfer' : 'taper', [MODE.FEED]: 'feed', [MODE.XFEED]: 'feed', [MODE.PROGRAM]: 'program' }[st.mode] || null);
export const MODE_WORD = (st) => ({ [MODE.TURN]: outside(st) ? 'TURN' : 'BORE', [MODE.FACE]: 'FACE', [MODE.CUT]: st.cutoff ? 'CUTOFF' : 'GROOVE', [MODE.THREAD]: 'THREAD', [MODE.TAP]: 'TAP / DIE', [MODE.TAPER]: 'TAPER', [MODE.FEED]: 'FEED', [MODE.XFEED]: 'FEED', [MODE.PROGRAM]: 'PROGRAM' }[st.mode] || st.modeName || '');

// names of [Z start, Z end, X start, X end] in the present mode
export function names(st) {
  const o = outside(st);
  return { [MODE.TURN]: ['start Z', 'end Z', o ? 'start Ø' : 'hole Ø', 'end Ø'], [MODE.FACE]: ['start Z', 'end Z', 'start Ø', 'end Ø'], [MODE.CUT]: st.cutoff ? ['Z', '', 'bar Ø', 'end Ø'] : ['Z', '', 'start Ø', 'bottom Ø'],
    [MODE.THREAD]: ['start Z', 'end Z', o ? 'thread Ø' : 'hole Ø', o ? 'root Ø' : 'thread Ø'], [MODE.TAPER]: ['start Z', 'end Z', o ? 'bar Ø' : 'hole Ø', o ? 'small end Ø' : 'big end Ø'],
    [MODE.FEED]: ['start Z', 'end Z', 'start Ø', 'end Ø'], [MODE.XFEED]: ['start Z', 'end Z', 'start Ø', 'end Ø'] }[st.mode] || ['start Z', 'end Z', 'start Ø', 'end Ø'];
}
export const farName = (st) => (outside(st) ? 'big end Ø' : 'small end Ø');
export const roles = (st) => cycleFields(st.mode, st.pitch, outside(st));
export const nameOf = (st, k) => (k === 'start' ? 'start' : k === 'thick' ? farName(st) : k === 'thread' ? 'thread' : k === 'len' ? 'part length' : k === 'ratio' ? 'taper' : names(st)[roles(st).indexOf(k)]);

// next thing to set: { k: field | 'start' | 'thread' | 'thick' | 'ratio', role, n, of }, null = everything is there
export function jobStep(st) {
  if (st.on || !passMode(st.mode)) return null;
  const r = roles(st), has = r.map((k) => stopOf(st, k) !== null), S = (k, n, of, role) => ({ k, n, of, role });
  if (st.mode === MODE.CUT && st.cutoff) return !has[2] ? S(r[2], 1, 3, 2) : st.len === null || st.len === undefined ? S('len', 2, 3) : !has[3] ? S(r[3], 3, 3, 3) : null;
  if (st.mode === MODE.CUT) return !has[2] ? S(r[2], 1, 2, 2) : !has[3] ? S(r[3], 2, 2, 3) : null;
  if (st.mode === MODE.THREAD) return !has[2] || !has[3] || st.pick < 0 && Math.abs(st.pitch) < 0.2 ? S('thread', 1, 3) : !has[0] ? S(r[0], 2, 3, 0) : !has[1] ? S(r[1], 3, 3, 1) : null;
  if (st.mode === MODE.TAPER) {
    if (st.ratioSet === false) return S('ratio', 1, 4);
    return !has[0] && !has[2] ? S('start', 2, 4) : !has[0] ? S(r[0], 2, 4, 0) : !has[2] ? S(r[2], 2, 4, 2) : !has[3] ? S(r[3], 3, 4, 3) : !has[1] ? S('thick', 4, 4) : null;
  }
  if (!has[0] && !has[2]) return S('start', 1, 3);      // only the start size that is missing is asked for
  if (!has[0] || !has[2]) return has[0] ? S(r[2], 1, 3, 2) : S(r[0], 1, 3, 0);
  const a = st.mode === MODE.FACE ? 3 : 1, b = st.mode === MODE.FACE ? 1 : 3;
  return !has[a] ? S(r[a], 2, 3, a) : !has[b] ? S(r[b], 3, 3, b) : null;
}
export function stepWords(st, step) {
  const o = outside(st), M = st.mode;
  if (step.k === 'start') return M === MODE.TAPER ? 'Drive to where the taper starts' : o ? 'Drive to the start corner: on the Ø, in front of the face' : 'Drive to the mouth of the hole: on its Ø, in front of the face';
  if (step.k === 'thread') return 'Which thread?'; if (step.k === 'ratio') return 'Which taper?';
  if (step.k === 'len') return 'How long is the part? Type it, or drive the blade there';
  if (st.cutoff && step.role === 3) return 'How deep? 0 = to the centre';
  if (step.k === 'thick') return `Which ${farName(st)}? The length follows from the angle`;
  if (M === MODE.THREAD && st.pitch < 0 && step.role < 2) return step.role ? 'Left hand: drive to the end, off the face' : 'Left hand: drive to the start, in the relief at the chuck side';
  if (step.role === 0 && M === MODE.TAPER) return 'Drive to where the taper starts, level with the face';
  if (step.role === 0) return `Drive ${M === MODE.THREAD ? `${short(Math.max(2, 2 * Math.abs(st.pitch)), 1)} mm or more ` : ''}off the face`;
  if (step.role === 1) return M === MODE.FACE ? 'How far does the face go? Drive there' : 'Drive to the end of the cut';
  if (step.role === 2) return o ? 'Drive to the outside of the bar' : 'Drive to the wall of the hole';
  return M === MODE.FACE ? 'Drive to where facing stops (0 = centre)' : M === MODE.CUT ? 'How deep? Drive to the bottom or type it' : M === MODE.TAPER ? `Which ${names(st)[3]}? It is at start Z` : 'Which end Ø?';
}
// a sentence when the number makes no sense
export function check(st, k, v) {
  const lab = Object.fromEntries(roles(st).map((q, i) => [q, names(st)[i]])), c = checkSize(k, k[0] === 'x' ? -Math.abs(v) / 2 : v, (q) => stopOf(st, q), st.mode, st.pitch, outside(st), (q) => lab[q] || q);
  return c && c.error ? c.error : null;
}
// the sentence for a button that would set a size where the tool stands now, '' when the place is good
export function whyNot(st, k) {
  if (!st) return ''; const x = k[0] === 'x', e = check(st, k, x ? dia(st.x.pos) : st.z.pos); if (!e) return '';
  const here = `The tool is at ${x ? `Ø${short(dia(st.x.pos))}` : `Z ${short(st.z.pos)}`}`, m = e.match(/^(.*): (more|less) than (.*)$/); if (!m) return `${here}: ${e}`;
  const nm = names(st), i = nm.indexOf(m[3]), o = i < 0 ? null : stopOf(st, roles(st)[i]);
  return `${here}: ${m[1]} must be ${m[2]} than ${m[3]}${o === null ? '' : ` ${short(i < 2 ? o : dia(o))}`}`;
}

// ---------------------------------------------------------------- passes
export const depthOf = (st) => { const r = roles(st), i = st.mode === MODE.FACE ? 0 : 2, a = stopOf(st, r[i]), b = stopOf(st, r[i + 1]); return a === null || b === null ? null : Math.abs(a - b); };
// what is still left after pass i of n, the law of the firmware; D = whole depth
export const leftAfter = (st, i, D) => passLeft(st.mode, i, Math.max(1, st.passes), D, st.mode === MODE.THREAD ? 0 : st.finish || 0);
export const finishOf = (st, D) => (st.mode !== MODE.THREAD && st.mode !== MODE.CUT && st.finish > 0 && D > 2 * st.finish && st.passes > 1 ? st.finish : 0);
export function deepest(st) { const D = depthOf(st); if (!D) return null; let m = 0; for (let i = 1; i <= st.passes; i++) m = Math.max(m, (leftAfter(st, i - 1, D) - leftAfter(st, i, D)) * D); return m; }

const RAPID = 1500;                                                    // mm/min, for the estimate only
const cutLen = (st) => { const r = roles(st), a = stopOf(st, r[st.mode === MODE.FACE || st.mode === MODE.CUT ? 2 : 0]), b = stopOf(st, r[st.mode === MODE.FACE || st.mode === MODE.CUT ? 3 : 1]); return a === null || b === null ? null : Math.abs(a - b); };
export function cycleMinutes(st, rpm) {
  const L = cutLen(st), n = Math.max(1, st.passes) * (st.starts || 1), f = Math.abs(st.pitch), v = f * Math.max(30, rpm || 0);
  return L === null || !(v > 0) ? null : st.mode === MODE.CUT ? L / v + n * L / RAPID : n * (L / v + L / RAPID + 0.03);
}
export const minutes = (m) => (!Number.isFinite(m) || m === null ? '' : m < 1 ? `about ${Math.max(5, Math.round(m * 12) * 5)} s` : m >= 90 ? `about ${m < 360 ? short(Math.round(m / 30) / 2, 1) : Math.round(m / 60)} h` : `about ${m < 10 ? short(Math.round(m * 2) / 2, 1) : Math.round(m)} min`);
// a cycle of more than an hour: the line says what to change
export const LONG = 60;
export const clock = (min) => { const s = Math.max(0, Math.round(min * 60)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function taperInfo(st) {
  const o = outside(st), [zs, ze, xs, xe] = cycleFields(MODE.TAPER, 1, o).map((k) => stopOf(st, k)); if (zs === null || xe === null || st.ratioSet === false) return {};      // without an angle there is no taper
  const toBar = xs === null ? 0 : taperLen(dia(xe), dia(xs), st.cone, o); if (ze === null) return { toBar };
  const e = taperEnd(zs, ze, xs ?? (o ? -500 : 0), xe, st.cone, o);
  return { toBar, d: st.thick ?? dia(e.x), len: (st.thick === undefined && e.out ? e.z : ze) - zs, z: e.out ? e.z : ze };
}
export const threadName = (st) => { const p = PICKS[st.pick]; return p && p.dia && Math.abs(p.pitch - Math.abs(st.pitch)) < 1e-3 ? p.label : `pitch ${short(Math.abs(st.pitch))}`; };
export const pickOf = (st) => { const p = PICKS[st.pick]; return p && p.dia ? p : null; };
const taperLabel = (r) => taperName(r).replace(/\.0+$/, '');
export { prepDia, halfAngle, taperLabel as taperName };

// ---------------------------------------------------------------- the word and the line at the top
// -> { state:'IDLE'|'READY'|'RUNNING'|'PAUSED'|'DONE'|'ALARM'|'NO LINK', cls, line, kind:'', 'warn', 'ask' }
// what the Carriage Lock stops: everything that moves along Z. A groove and feed X go on
export const needsZ = (st) => [MODE.FEED, MODE.PROGRAM, MODE.TAPER, MODE.TURN, MODE.FACE, MODE.THREAD].includes(st.mode) || st.mode === MODE.CUT && !!st.cutoff;
// the zero that START still waits for: 'x', 'z' or null. The same rule as kwZeroRefused in h5/kw_glue.h: cycles and programs need the zeros, a groove only X. It is said before the spindle: a zero can be set while it stands
export const noZero = (st) => { const q = st && st.zero, prog = st && st.mode === MODE.PROGRAM; if (!q || q.skip || st.on || st.paused || !(prog || passMode(st.mode))) return null; return !q.x ? 'x' : (prog || st.mode !== MODE.CUT || st.cutoff) && !q.z ? 'z' : null; };
export const ZERO_SAYS = { x: 'X has no zero. Touch the bar, then SET Ø', z: 'Z has no zero. Touch the face, then SET Z' };
export const zeroLine = (st) => { const k = noZero(st); return k ? { state: 'SET UP', cls: 'idle', line: `${ZERO_SAYS[k]}. START waits for it`, kind: 'warn' } : null; };
const progTitle = (st) => (st.gc && st.gc.prog) || '';
function describeBase(st, connected = true, x = {}) {
  if (!connected || !st) return { state: 'NO LINK', cls: 'nolink', line: 'No link to the lathe control. The machine works on its own panel: use START and STOP there.', kind: 'warn' };
  const alarm = st.alarm || (st.estop ? st.prompt || 'E-STOP is pressed' : '');
  if (alarm) return { state: 'ALARM', cls: 'alarm', line: alarm, kind: 'alarm' };
  const M = MODE_WORD(st), S = st.sp || {}, D = (state, cls, line, kind = '') => ({ state, cls, line, kind }), spin = S.wait === 2 ? 'The spindle is off. Set the switch to F or R, press RESET' : 'The spindle is off. Press RESET';
  if (st.mode === MODE.TAP && (st.on || st.paused)) return tapLine(st);
  if (st.on || st.paused) {
    if (st.cl && st.paused && needsZ(st)) return D('PAUSED', 'pause', 'Carriage Lock is on. Release it, then START goes on', 'warn');
    if (st.mode === MODE.PROGRAM) {
      if (st.tap && st.tap.phase && !/^Pause: /.test(st.prompt || '')) return tapLine(st, null, progTitle(st));
      if (st.paused) return D('PAUSED', 'pause', st.reset || S.wait && /spindle|RESET/i.test(st.prompt) ? 'The machine is off: press RESET, then START. The program goes on' : /^(Paused|Feed hold)\b/.test(st.prompt || 'Paused') ? 'Paused. START goes on, STOP ends the program' : (st.prompt || 'Paused. START goes on').replace(/^Pause: (KW )?/, '').replace(/\.?\s*START = continue$/, ''), 'warn');
      return D('RUNNING', 'run', x.progLine || `${progTitle(st)}: the program is cutting`);
    }
    if (st.paused || st.hold === 2) return D('PAUSED', 'pause', S.wait ? `${spin}, then START: the cut goes on` : `Paused${st.op ? ` in pass ${st.op}` : ''}. START goes on, STOP ends the cycle`, 'warn');
    if (st.hold === 1) return D('RUNNING', 'run', 'Pausing: the tool comes out after this pass', 'warn');
    if (!passMode(st.mode)) return D('RUNNING', 'run', `Feeding along ${st.mode === MODE.XFEED ? 'X' : 'Z'}, ${short(Math.abs(st.pitch))} mm per turn. STOP ends it`);
    return D('RUNNING', 'run', `${M}${goal(st)}. ${st.cutoff ? `Part ${short(st.len)} long` : `Pass ${Math.max(1, st.op)} of ${st.passes * (st.starts || 1)}`}`);
  }
  if (st.num && st.num.active) return D('IDLE', 'idle', `${st.num.text} is typed on the panel. # puts it into ${x.asked || 'the size that glows'}`, 'ask');
  if (st.promptKind === 2 && st.prompt && !/^(Set the sizes|No programs yet|Spindle|Set F or R|F\/0\/R is at 0|Ended by E-STOP|Touch the (bar|face) first)/.test(st.prompt)) return /RESET/.test(st.prompt) && (st.mode === MODE.PROGRAM ? progTitle(st) : !jobStep(st)) && st.done !== 1 && zeroLine(st) || D('IDLE', 'idle', st.prompt, 'warn');
  if (st.guide) return D('IDLE', 'idle', guideSays(st.guide), 'ask');
  if (st.cl && needsZ(st)) return D('SET UP', 'idle', 'Carriage Lock is on: the carriage cannot move. Release it on the panel', 'warn');
  if (st.mode === MODE.PROGRAM) {
    const n = progTitle(st); if (!n) return D('IDLE', 'idle', 'START does nothing yet: choose a program first'); const zero = zeroLine(st); if (zero) return zero;
    if (S.wait && st.setup >= 2) return D('READY', 'ready', `${spin}, then START runs ${n}`, 'warn');
    const pw = pauseWords(st); if (pw) return D('READY', 'ready', pw, st.setup >= 2 ? 'ask' : '');
    return D('READY', 'ready', st.setup >= 2 ? `START runs ${n} now` : `START asks first, then it runs ${n}`);
  }
  if (st.mode === MODE.TAP) return tapLine(st);
  if (!passMode(st.mode)) return S.wait ? D('IDLE', 'idle', `${spin}, then START feeds along ${st.mode === MODE.XFEED ? 'X' : 'Z'}`, 'warn') : D('READY', 'ready', `START feeds along ${st.mode === MODE.XFEED ? 'X' : 'Z'}, ${short(Math.abs(st.pitch))} mm per turn, until STOP${stopOf(st, 'zl') !== null ? ' or the end Z' : ''}`);
  const lim = !x.manual && st.lim && st.lim.ok === false && (st.lim.chuck != null || st.lim.tail != null || st.lim.xout != null);
  const step = jobStep(st);
  if (step) return D('SET UP', 'idle', `START does nothing yet. ${stepWords(st, step)}`);
  if (st.deep && st.done !== 1) return D('SET UP', 'idle', st.deep.ask, 'warn');      // the ELS would refuse START: a pass deeper than the machine allows. It says how many passes (or which peck) would do
  if (st.done !== 1) { const zero = zeroLine(st); if (zero) return zero; }
  if (st.done === 2) return D('READY', 'ready', !(st.take > 0) ? 'START cuts one more pass at the same size' : st.mode === MODE.THREAD ? `START cuts one more pass, ${short(st.take / 2)} mm deeper` : `${short(st.take)} mm still to take off the Ø. START does it in one pass`);
  if (st.done === 1 || (st.done === undefined && st.end === 'done')) return D('DONE', 'done', st.mode === MODE.THREAD ? 'Done. Try the nut and leave the part in the chuck' : st.cutoff ? 'Done. The part is off' : 'Done. Measure it before you take it out');
  if (lim) return D('SET UP', 'idle', 'Is the chuck limit still right? Open ZEROS & LIMITS', 'warn');
  if (S.wait) return D('READY', 'ready', `${spin}, then START`, 'warn');
  if (st.maxRpm > 0 && st.rpm > st.maxRpm) return D('SET UP', 'idle', `Too fast for this pitch: turn SPEED below ${st.maxRpm} rpm`, 'warn');
  const r = roles(st), xs = stopOf(st, r[2]), zs = st.mode === MODE.CUT ? null : stopOf(st, r[0]), n = st.cutoff ? 'the part off' : `${st.passes} ${st.passes === 1 ? 'pass' : 'passes'}`;
  const back = st.end === 'stopped' || st.end === 'estop' || st.end === 'error' ? 'Stopped, not finished. ' : '';
  if (st.pbp && st.pbp.next != null && st.pbp.take > 0) return D('READY', 'ready', `${back}START cuts ${st.pbp.last ? 'the last pass' : `pass ${st.pbp.n + 1}`}, to ${st.mode === MODE.FACE ? 'Z' : 'Ø'}${short(st.pbp.next)}${st.setup ? '' : '. The first START shows the way'}`);
  return D('READY', 'ready', st.setup ? `START: the tool goes to Ø${short(dia(xs))}${zs === null ? '' : `, Z ${short(zs)}`}, cuts ${n}. Is the way clear?` : `${back}START shows the way, START again cuts ${n}`);
}
// The same words as the Nextion (kwPhase in h5/kw_glue.h): READY, CUTTING 2 of 5, GOING BACK, NEXT PASS?, TOOL AWAY, STOPPED. The sentence stays the screen's own,
// except while the tool is away or asks before it moves: then it is the sentence of the ELS.
const PHASE_CLS = { cutting: 'run', approach: 'run', back: 'run', away: 'pause', held: 'pause', next: 'ready', ready: 'ready', done: 'done', stopped: 'idle' };
export function describe(st, connected = true, x = {}) {
  const d = describeBase(st, connected, x); if (!connected || !st || !passMode(st.mode) || st.mode === MODE.TAP || typeof st.state !== 'string' || !st.state) return d;
  const a = st.away || {}; if (!['READY', 'RUNNING', 'PAUSED', 'DONE', 'IDLE'].includes(d.state) && !(d.state === 'SET UP' && (a.on || a.ask))) return d;
  const kind = a.on || a.ask ? 'ask' : d.kind, line = (a.on || a.ask || st.trip) && st.prompt ? st.prompt : d.line;
  return { ...d, state: st.state, cls: PHASE_CLS[st.phase] || d.cls, kind, line };
}
// TAP / DIE, by itself or as G84.1 of a program: the same words everywhere. q = { kind, d, pitch, known } when the tailstock tool is known
const turn = (v) => `${short(v, 2)} ${v === 1 ? 'turn' : 'turns'}`;
export function tapLine(st, q = null, prog = '') {
  const t = st.tap || {}, S = st.sp || {}, D = (state, cls, line, kind = '') => ({ state, cls, line, kind }), it = q ? q.kind : 'tool', back = t.back > 0 ? `, ${short(t.back, 2)} back` : '', of = t.turns != null ? ` of ${short(t.turns, 1)}` : '', head = prog ? `${prog}: ` : '';
  if (st.on || st.paused) {
    const hold = t.phase === 'hold' || st.paused, go = t.go || 'in';
    if (t.stuck) return D('PAUSED', 'pause', `The spindle does not turn: is the ${it} stuck? BACK OUT turns it back`, 'warn');
    if (hold) return D('PAUSED', 'pause', st.reset ? 'The machine is off: press RESET, then START goes on or BACK OUT takes it out' : go === 'out' ? 'Paused on the way out. START goes on' : `Paused, ${num(Math.max(0, t.at || 0), 1)}${of} turns in. START goes on, BACK OUT takes it out`, 'warn');
    if (t.phase === 'out') return D('RUNNING', 'run', `${head}${t.turns != null && t.at > t.turns - 1 ? 'Full depth. ' : ''}Backing out: go back with the tailstock`);
    return D('RUNNING', 'run', t.phase === 'back' ? `${head}A little back, the chip breaks` : `${head}${num(Math.max(0, t.at || 0), 1)}${of} turns in. Follow with the tailstock`);
  }
  if (!st.pitch) return D('SET UP', 'idle', 'START does nothing yet. Pick the tap or the die');
  if (S.auto === false) return D('SET UP', 'idle', 'Set the SPINDLE switch to ELS: here the ELS turns the chuck', 'warn');
  if (st.reset) return D('READY', 'ready', 'The machine is off: press RESET once, then START', 'warn');
  if (t.ask === 'out') return D('READY', 'ready', 'START turns the chuck backwards: the tool comes out', 'ask');
  if (t.ask) return D('READY', 'ready', `START: the chuck turns ${short(t.fwd, 2)} forward${back} at ${t.rpm}. Tailstock free?`, 'ask');
  if (t.at > 0.3) return D('READY', 'ready', `Stopped with the ${it} ${turn(Math.round(t.at * 10) / 10)} in the thread. BACK OUT takes it out`, 'warn');
  if (st.end === 'done') return D('DONE', 'done', `Done, the ${it} is out. START cuts the next one`);
  return D('READY', 'ready', `START asks first, the second START turns the chuck ${short(t.fwd, 2)} forward${back}`);
}
function goal(st) {
  const r = roles(st), xe = stopOf(st, r[3]), ze = stopOf(st, r[1]);
  if (st.mode === MODE.THREAD) return ` ${threadName(st)}`; if (xe === null) return '';
  if (st.mode === MODE.FACE) return ze === null ? '' : ` to Z ${short(ze)}`;
  return ` to Ø${short(dia(xe))}`;
}

// the ELS stops an axis at a place by itself (GO THERE, GO TO): the top line of Lathe and DRO says so
export const guideSays = (g) => `Drive ${g.axis.toUpperCase()}: it stops by itself at ${g.axis === 'x' ? `Ø${short(dia(g.target))}` : `Z ${short(g.target)}`}`;
