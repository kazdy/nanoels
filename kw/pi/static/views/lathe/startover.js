// START OVER: one button in the same corner of the drawing in every tab of Lathe and in the DRO. A new bar with the same sizes, the
// sizes of this job, or everything. Zeros, limits and tools always stay. And the one sentence that says what a tab does.
import { h, sheet, toast, undoToast } from '../../ui.js';
import { B } from '../../els.js';
import { icon } from '../../icons.js';
import { MODE, TABS, KEYS, stopOf, outside, passMode, tabOf, short } from './model.js';

const running = (st) => !!(st && (st.on || st.paused));
export function overButton(app) {
  const why = h('i'), b = h('button.overbtn', { 'data-k': 'over', onclick: () => startOver(app) }, icon('undo'), why, h('b', {}, 'START OVER'));
  return { el: b, paint(st) { const no = !st ? 'no link' : running(st) ? 'after STOP' : ''; if (why.textContent !== no) why.textContent = no; b.disabled = !!no; } };
}

// BACK TO DRO: a cut that was opened from the DRO (a section, an edge) brings the operator back to it with one tap; L.backTo says where from
export function backButton(app) {
  const b = h('button.backbtn', { 'data-k': 'back', onclick: () => { const L = app.lathe, to = L && L.backTo; if (L) L.backTo = null; if (to) app.go(to); } }, icon('dro'), h('b', {}, 'BACK TO DRO'));
  return { el: b, paint(st) { const on = !!(app.lathe && app.lathe.backTo) && !!st; if (b.hidden === on) b.hidden = !on; } };
}

// BAR: stacked above START OVER, says where the bar starts and how thick it is; a tap opens the sheet that sets both
export function barButton(app) {
  const lab = h('span', {}, 'BAR'), d = h('b'), z = h('i'), b = h('button.barbtn', { 'data-k': 'bar', onclick: () => app.points && app.points.barSheet() }, lab, d, z); let hooked = false, last = null;
  const paint = (st) => {
    last = st; const P = app.points; if (!P) return; if (!hooked) { hooked = true; P.on(() => paint(last)); }
    const D = P.bar ? `Ø${short(P.bar)}` : 'Ø auto', Z = `from Z ${short(P.faceZ())}`, no = !st || running(st);
    if (d.textContent !== D) d.textContent = D; if (z.textContent !== Z) z.textContent = Z; if (b.disabled !== no) b.disabled = no;
  };
  return { el: b, paint };
}

const NAME = { ...Object.fromEntries(TABS), tap: 'Tap / die' }, up = (t) => (NAME[t] || t).toUpperCase();
// everything that makes the present job, as one setup command
const jobOf = (st) => {
  const o = {}; for (const k of KEYS) if (stopOf(st, k) !== null) o[k] = stopOf(st, k); if (!Object.keys(o).length || st.cutoff && Object.keys(o).length === 1 && o.xi === 0) return null;
  return { mode: st.mode, aux: outside(st), pitch: st.pitch, passes: st.passes, starts: st.starts || 1, pick: st.pick, ...(st.mode === MODE.TAPER ? { cone: st.cone, ...(st.rough ? { rough: st.rough } : {}) } : {}), ...(st.cutoff ? { cutoff: true, ...(st.len != null ? { len: st.len } : {}) } : {}), ...o, ...(st.thick != null ? { thick: st.thick } : {}) };
};

export function startOver(app) {
  const L = app.lathe, st = app.els.st, inDro = app.current === 'dro', P = app.points; if (!L || !st || running(st)) return;
  const t = inDro || L.steps ? 'points' : L.tab === 'thread' && st.mode === MODE.TAP ? 'tap' : L.tab, say = (e) => toast(e.message || String(e), 'err', 5000);

  // a bar that nobody has cut yet, everywhere it is drawn
  const fresh = (face = false) => { L.panels.tap.reset(); const back = P.fresh(face); L.panels.program.fresh(); L.repaint(); L.draw(); return () => { back(); L.repaint(); L.draw(); }; };
  async function bar() { const back = fresh(true); if (st.done) await app.els.code(342); undoToast('A new bar. The sizes are still there', back); }

  async function sizes() {
    if (t === 'points') { const old = P.pts.length || P.bar; L.cancelGo(); fresh(); if (old) P.clear(); return; }
    if (t === 'chamfer') { fresh(); await L.openChamfer(); toast('The edge is cleared', 'info'); return; }
    if (t === 'tap') { fresh(); await L.panels.tap.clear(); return; }
    const job = jobOf(app.els.st), back = fresh(); await app.els.code(330); undoToast(`The sizes of ${up(t)} are cleared`, async () => { try { if (job) await app.els.setup(job); back(); } catch (e) { say(e); } });
  }

  // the ELS keeps own sizes for every job: go through them, remember them for UNDO, clear them, come back
  async function all(tell) {
    const E = app.els, was = E.st, tab = L.tab, jobs = [], back = fresh(), empty = (s) => KEYS.every((k) => stopOf(s, k) === null || s.cutoff && k === 'xi');
    L.busy = true; if (L.steps) L.endSteps(); L.cancelGo();
    const one = async (word, go, there) => { tell(word); await go(); if (!(await L.until(there, 1200))) return; const j = jobOf(E.st); if (j) jobs.push(j); await E.code(330); await L.until(empty, 700); };
    const both = async (word, m, code) => { await one(word, () => E.tap(code), (s) => s.mode === m); const aux = !outside(E.st); await one(word, () => E.setup({ mode: m, aux }), (s) => s.mode === m && outside(s) === aux); };
    const plain = async () => { const s = E.st; if (tab === 'program' || tab === 'points' || s.mode !== was.mode || s.cutoff !== was.cutoff || outside(s) !== outside(was)) await E.setup(passMode(was.mode) && was.mode !== MODE.TAP ? { mode: was.mode, aux: outside(was), ...(was.cutoff ? { cutoff: true } : {}) } : { mode: MODE.TURN, aux: true }); };
    try {
      await one('TURN', () => E.setup({ mode: MODE.TURN, aux: true }), (s) => s.mode === MODE.TURN && outside(s)); await one('BORE', () => E.setup({ mode: MODE.TURN, aux: false }), (s) => s.mode === MODE.TURN && !outside(s));
      await one('FACE', () => E.tap(B.MODE_FACE), (s) => s.mode === MODE.FACE); await one('GROOVE', () => E.tap(B.MODE_CUT), (s) => s.mode === MODE.CUT && !s.cutoff); await one('CUTOFF', () => E.code(380), (s) => !!s.cutoff);
      await both('THREAD', MODE.THREAD, B.MODE_THREAD); await both('TAPER', MODE.TAPER, B.MODE_CONE); await one('FEED', () => E.setup({ mode: MODE.FEED }), (s) => s.mode === MODE.FEED);
      await plain(); await L.until((s) => s.mode === (passMode(was.mode) && was.mode !== MODE.TAP ? was.mode : MODE.TURN), 700);
    } finally { L.busy = false; }
    L.panels.chamfer.fresh(); L.panels.tap.reset(); L.chamfer = tab === 'chamfer'; if (P.pts.length || P.bar || P.face !== null) { P.name = ''; P.change([], '', 0, null); jobs.points = true; }
    L.tab = tab === 'program' || was.mode === MODE.TAP ? 'points' : tabOf(E.st, L.chamfer) === tab ? tab : 'points'; L.repaint(); L.draw(); const home = { ...{ mode: E.st.mode, aux: outside(E.st) }, ...(E.st.cutoff ? { cutoff: true } : {}) };
    undoToast('Everything is cleared. Zeros, limits and tools are still there', async () => { L.busy = true; try { for (const j of jobs) await E.setup(j); const h2 = jobs.find((j) => j.mode === home.mode && j.aux === home.aux && !!j.cutoff === !!home.cutoff); await E.setup(h2 || home); if (jobs.points) P.undo(); back(); } catch (e) { say(e); } finally { L.busy = false; L.repaint(); } });
  }

  const word = t === 'points' ? 'the points' : t === 'program' ? '' : `the sizes of ${up(t)}`, c = (ic, b, s, fn, cls = '') => h('button.ochoice' + cls, { onclick: fn }, icon(ic), h('div', {}, h('b', {}, b), h('span', {}, s)));
  const close = sheet({ title: 'Start over', sub: 'Zeros, limits and tools stay as they are', width: 760, body: () => {
    const box = h('div.col'), run = (f) => async () => { close(); try { await f(); } catch (e) { say(e); } };
    box.append(c('bar', 'New bar, same sizes', 'the drawing shows an uncut bar, sizes and passes stay', run(bar)),
      t === 'program' ? c('programs', 'Another program', 'choose one that is on the lathe', run(() => L.panels.program.choose())) : c('erase', `Clear ${word}`, t === 'points' ? 'all points and the drawn bar' : t === 'tap' ? 'the length and the drawn thread. The tap or die stays' : t === 'cutoff' ? 'bar Ø and end Ø. The part length stays until you type a new one' : 'only this tab, the other tabs keep theirs', run(sizes)),
      c('trash', 'Clear everything', 'sizes of all tabs, points, the drawn bar. Programs stay stored', async () => { const msg = h('b', {}, ''); box.replaceChildren(h('div.lempty', {}, h('b', {}, 'Clearing'), msg)); try { await all((w) => { msg.textContent = w; }); } catch (e) { say(e); } close(); }, '.danger'));
    return box; } });
}

// ---------------------------------------------------------------- what a tab does, shown while nothing is set in it
export const HELP = {
  points: 'Remembers places on the part. Drive to a corner and add the point. Tap a point later: change it, or GO THERE and the readouts lead you back to it.',
  turn: 'Makes the bar thinner. Give start Z, end Z and the end Ø: tap a number to type it or pull it, SET HERE takes the tool\'s place. START cuts it in passes.',
  bore: 'Makes a hole bigger. Give start Z, end Z, the hole Ø and the end Ø: tap a number to type it or pull it, SET HERE takes the tool\'s place. START cuts it in passes.',
  face: 'Makes the end of the bar flat. Give where it starts and ends in Z, and the Ø it goes to (0 = the centre). Tap a number to type it or pull it.',
  groove: 'Cuts one groove, as wide as the blade. Drive the blade to its place, give the start Ø and the bottom Ø. Tap a number to type it or pull it.',
  cutoff: 'Cuts the finished part off the bar. Give the bar Ø and the part length (tap a number, or SET HERE where the part ends). START drives the blade there.',
  thread: 'Cuts a thread with the thread tool, in many light passes. Turn the bar to size first. Then pick the thread and give its start Z and end Z.',
  tap: 'Cuts a thread with a tap or a die in the tailstock. The chuck turns forward and a little back by itself, you follow with the tailstock.',
  taper: 'Cuts a cone. Give three of the four numbers: small end, big end, length, angle. The fourth is worked out. Tap calc to choose which.',
  chamfer: 'Takes the sharp edge off, at 45°. Give the Ø at the edge (SET HERE takes it from the tool), then tap how big.',
  feed: 'Moves the tool evenly while the bar turns. Choose the feed and the direction. START goes until STOP or until a limit.',
  program: 'Cuts a whole part by itself. Make it in Part or take a ready one from Library and send it to the lathe, then START.',
};
export function helpFor(L, st) {
  if (running(st) || L.zerosOpen || L.steps || st.done) return ''; const t = L.tab === 'thread' && st.mode === MODE.TAP && !L.askWay ? 'tap' : L.tab;
  if (t === 'points') return L.app.points.pts.length ? '' : HELP.points; if (t === 'program') return st.gc && st.gc.prog ? '' : HELP.program;
  if (t === 'chamfer') { const C = L.panels.chamfer.value; return C.d === null && !C.c ? HELP.chamfer : ''; } if (t === 'tap') return L.panels.tap.empty(st) ? HELP.tap : '';
  const own = L.auto.from(st); return KEYS.some((k) => stopOf(st, k) !== null && !own.has(k) && !(st.cutoff && k === 'xi')) ? '' : HELP[t] || '';
}
