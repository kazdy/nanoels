// LATHE: one screen for all work at the machine. X and Z always on top, below them the job tabs and the drawing with the sizes on
// it, on the right what belongs to the job and the one big button. While something runs, only what works stays touchable.
// Panels live in lathe/*.js; each one is { key(st), paint(side), scene(st), onDim(id), live(st) }.
import { aimOf, stepTo } from '../editor/handsteps.js';
import { h, clear, numpad, toast, undoToast } from '../ui.js';
import { B } from '../els.js';
import { MAX_DIA, METRIC, checkSize } from '../threads.js';
import { undercutFor } from '../cutting.js';
import { autoSizes } from './lathe/auto.js';
import { nothingToCut } from './lathe/frompart.js';
import { MODE, TABS, TAB_MODE, tabOf, passMode, MODE_WORD, num, short, dia, stopOf, KEYS, SIDE, roles, names, nameOf, farName, jobStep, check, taperInfo, outside, cycleMinutes, leftAfter, depthOf, noZero, zeroLine } from './lathe/model.js';
import { planOf } from '../editor/scene.js';
import { geometry, jobKey, cycleScene, plainScene, toolFor, NOBAR } from './lathe/scene.js';
import { cyclePanel, runPanel, feedPanel } from './lathe/cycle.js';
import { chamferPanel } from './lathe/chamfer.js';
import { pointsPanel, pointsEditor } from './lathe/points.js';
import { pointList } from '../editor/points.js';
import { programPanel } from './lathe/program.js';
import { stepsPanel } from './lathe/steps.js';
import { cutoffPanel } from './lathe/cutoff.js';
import { taperPanel } from './lathe/taper.js';
import { passPanel } from './lathe/pass.js';
import { zerosPanel, zerosButton, askLimits } from './lathe/zeros.js';
import { tapPanel, wayPanel } from './lathe/tap.js';
import { pauseCard, alarmCard } from './lathe/cards.js';
import { prepSetup } from './lathe/pickers.js';
import { overButton, barButton, backButton, helpFor } from './lathe/startover.js';
import { readout, axisKeys } from '../readout.js';

const ARRIVE = 0.0051, WAIT = 4000;

export function mount(el, app) {
  const L = { app, el, st: null, tab: 'points', chamfer: false, shown: false, mode: { x: 'abs', z: 'abs' }, inc: { x: 0, z: 0 }, go: null, from: {}, runs: null, waits: new Set() };
  L.err = (e) => toast(e.message || String(e), 'err', 4000);
  app.lathe = L;

  // ---------------------------------------------------------------- readouts
  const axis = (k) => {
    const m = h('i', {}, 'ABS'), lab = h('button.axl', { 'aria-label': `${k.toUpperCase()}: absolute or from here`, onclick: () => toggleInc(k) }, h('b', {}, k.toUpperCase()), h('span', {}, k === 'x' ? 'Ø mm' : 'mm'), m);
    const keys = axisKeys(L, k), val = readout(L, k);
    return { root: h('div.ax', { 'data-axis': k }, lab, val.root, keys.root), m, val, keys };
  };
  const ax = { x: axis('x'), z: axis('z') };
  const zb = zerosButton(L), dro = h('div.ldro', {}, ax.x.root, ax.z.root, zb);
  const tabs = h('div.ltabs', {}, TABS.map(([k, l]) => h('button', { 'data-t': k, onclick: () => openTab(k) }, l)));
  const strip = h('div.lstrip', {}, h('b', {}, ''), h('div.segs'));
  const tools2 = h('div.stagebtns'), stage = h('div.stage', {}, tools2), side = h('div.side');
  const again = overButton(app), barb = barButton(app), backb = backButton(app), help = h('div.lhelp'), col = h('div.lcolumn', {}, stage, help, backb.el, barb.el, again.el), body = h('div.lbody', {}, col, side), over = h('div.lover');
  const root = h('div.lathe', {}, dro, tabs, strip, body, over);
  el.append(root);
  // the drawing of this screen. In Points it edits the shape; in the other tabs one cut is set and its sizes go to the panel of that cut
  pointList(app); const ed = L.ed = pointsEditor(L, stage); L.view = ed.view;
  L.stageBtns = tools2;

  L.toggleInc = toggleInc; L.first = first;
  function toggleInc(k) { if (!L.st) return; L.mode[k] = L.mode[k] === 'abs' ? 'inc' : 'abs'; if (L.mode[k] === 'inc') L.inc[k] = L.st[k].pos; numbers(); }
  function first(k, back = null) { if (L.mode[k] === 'inc') { L.inc[k] = L.st[k].pos; numbers(); } else L.openZeros(k, back); }
  L.openZeros = (sel = null, back = null) => { if (!L.st || locked()) return; if (back) app.go('lathe', 'zeros'); L.zeros(true, back, sel); };
  L.measured = async (title = 'Which Ø is here?', hint = 'touch the part with the tool, measure it, type the Ø') => {
    if (locked()) return; const v = await numpad({ title, unit: 'mm', hint, check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'The Ø must be more than 0' : null) });
    if (v > 0) return app.touchOff('x', v); return false;
  };
  const locked = () => { const s = L.st; return !s || (s.on || s.paused) && !(s.mode === MODE.PROGRAM && s.paused); };
  L.locked = locked; L.askGo = (k) => askGo(k);
  async function askGo(k) {
    if (locked()) return; const v = await numpad(k === 'x' ? { title: 'Stop at which Ø?', unit: 'mm', hint: 'drive X with the joystick: it stops there', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) } : { title: 'Stop at which Z?', unit: 'mm', allowNeg: true, hint: 'drive Z with the joystick: it stops there', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null) });
    if (typeof v === 'number') L.goTo({ [k]: k === 'x' ? Math.abs(v) : v, one: true });
  }
  // The target of both readouts is what is chosen: a point (P.sel; a tap only shows the way, nothing is armed and nothing goes to the ELS) or a typed GO TO.
  // L.go is the armed part: { x: Ø, z, pt? } the ELS stops the axis that is being moved there; free: only the countdown; one: over when it is reached; pt: the point GO THERE was pressed at
  const ok = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  L.picked = () => app.points.picked();                                  // the last point that was tapped: of two the second one
  L.chosen = () => (app.current === 'dro' || L.tab === 'points' ? L.picked() : -1);                // a point chosen for a cycle's drawing is no target of the readouts
  // the stairs on the chosen slope (editor/handsteps.js), only while driving by hand in the DRO: their next step is the target, GO THERE adds the stop
  L.stair = () => (app.current === 'dro' && app.points ? aimOf(app.points) : null);
  L.goStep = () => { if (L.go && L.go.sub) { dropGo(); return; } const q = L.stair(); if (q && q.to && L.st && !L.st.on) L.goTo({ x: q.to.d, z: q.to.z, sub: true, name: q.name }); };
  L.goal = (k) => {                                                    // { v, name } where axis k is to go, or null; a typed GO TO wins over the point
    const g = L.go; if (g && g[k] !== undefined) return { v: g[k], name: g.pt !== undefined && app.points.pts[g.pt] ? app.points.pts[g.pt].name : g.sub ? g.name : null };
    const q = L.stair(); if (q) { const s = L.st; return q.to && s && !s.on && !s.paused ? { v: k === 'x' ? q.to.d : q.to.z, name: q.name } : null; }
    const p = app.points.pts[L.chosen()], s = L.st, v = p && (k === 'x' ? p.d : p.z); return p && s && !s.on && !s.paused && ok(v) ? { v: Number(v), name: p.name } : null;
  };
  L.goTo = (t) => { L.go = t; L.from = {}; L.arrived = 0; const k = t.x !== undefined && (t.z === undefined || Math.abs(toGo('x')) > ARRIVE * 2) ? 'x' : 'z'; guard(k); numbers(); draw(); };
  // GO THERE: the stop of the ELS at point i, on top of the countdown that the tap already shows. Again = off
  L.goThere = (i, o = {}) => {
    const p = app.points.pts[i]; if (!p || !L.st || L.st.on) return; if (L.go && L.go.pt === i) { L.cancelGo(); return; } if (L.picked() !== i) app.points.choose({ edge: { pt: i } });
    L.arm(i, o); L.repaint();
  };
  L.arm = (i, o = {}) => { const p = app.points.pts[i]; L.goTo({ ...(ok(p.d) ? { x: Number(p.d) } : {}), ...(ok(p.z) ? { z: Number(p.z) } : {}), pt: i, ...o }); };
  // CANCEL: a typed GO TO goes; a point is let go of (then the stop goes with it, see below). Everything shows plain positions again
  L.cancelGo = (k) => {
    const own = !!L.go && L.go.pt === undefined && !L.go.sub && (k === undefined || L.go[k] !== undefined); if (own) dropGo();
    if (k === undefined || !own) { if (L.go) dropGo(); if (L.picked() >= 0 || L.stair()) app.points.choose(null); }
    L.repaint();
  };
  L.disarm = () => dropGo();
  const dropGo = (any) => { if (!L.go && !any) return; L.go = null; L.goOff = performance.now(); app.els.clearGuide().catch(() => {}); };      // the screen lets go of its target: the ELS must not keep the line
  L.dropGo = dropGo;
  const guard = (k) => { L.axis = k; L.from[k] = null; const t = L.go; if (t.free) return; (k === 'x' ? app.els.guideXPos(-t.x / 2) : app.els.guideZ(t.z)).catch(L.err); };
  const toGo = (k) => (k === 'x' ? L.go.x - dia(L.st.x.pos) : L.go.z - L.st.z.pos);

  // what a readout shows now: the place, the way from here (INC) or the way still to go; used by readout.js for both screens
  L.fromKey = {};
  L.read = (k) => {
    const st = L.st, g = st ? L.goal(k) : null, has = !!g, inc = L.mode[k] === 'inc'; if (!st) return { has: false, inc, v: null };
    const abs = k === 'x' ? dia(st.x.pos) : st.z.pos, now = `${k === 'x' ? 'Ø' : 'Z '}${num(abs)}`; if (!has) { L.fromKey[k] = null; return { has, inc, abs, now, hit: false, v: inc ? (k === 'x' ? 2 * (Math.abs(st.x.pos) - Math.abs(L.inc.x)) : st.z.pos - L.inc.z) : abs }; }
    if (L.fromKey[k] !== g.v) { L.fromKey[k] = g.v; L.from[k] = null; }                // a new target: the bar starts empty
    let v = g.v - abs; const hit = Math.abs(v) <= ARRIVE * (k === 'x' ? 2 : 1); if (hit) v = 0; if (!L.from[k]) L.from[k] = Math.max(Math.abs(v), 0.5); return { has, inc, abs, now, hit, v, name: g.name, goal: k === 'x' ? `Ø${num(g.v)}` : `Z ${num(g.v)}` };
  };
  function numbers() {
    for (const k of ['x', 'z']) {
      const A = ax[k], R = A.val.paint(); A.root.classList.toggle('inc', R.inc); A.m.textContent = R.inc ? 'INC' : 'ABS'; A.keys.paint(R);
    }
  }

  // ---------------------------------------------------------------- zeros and limits
  L.zeros = (v, back = null, sel = null) => { if (!v && L.zerosOpen) L.zDrop('the page was closed'); if (!v && L.zerosBack) { const q = L.zerosBack; L.zerosBack = null; app.go(q); } else if (v) { if (!L.zerosOpen || back) L.zerosBack = back; if (!L.zerosOpen || sel) P.zeros.open(sel); } L.zerosOpen = v; body.classList.toggle('zeros', !!v); requestAnimationFrame(() => L.view.resize()); L.repaint(); draw(); if (app.paintTop) app.paintTop(); };

  // ---------------------------------------------------------------- jobs
  async function openTab(t) {
    const st = L.st; if (!st || st.on || st.paused) return; L.backTo = null; L.grooveAt = null; if (L.steps && t !== L.tab) { if (t !== 'points') L.endSteps(); }
    if (L.zerosOpen) L.zeros(false);
    L.busy = true; app.ui.line.say({ done: true });
    const was = L.tab, cham = L.chamfer; if (t !== was && !L.steps) dropGo(!!st.guide); L.tab = t; L.chamfer = t === 'chamfer'; L.quick = t === 'points' ? L.quick : false; L.want = t === 'points' ? null : { tab: t, chamfer: t === 'chamfer', until: 0 }; if (t === 'points' && was !== t) L.stay = performance.now() + 1500; L.repaint();
    try {
      if (t === 'points') return;
      const m = TAB_MODE[t];
      if (t === 'turn' || t === 'bore') { const aux = t === 'turn'; if (st.mode !== m || outside(st) !== aux) await enterSide(m, aux); }
      else if (t === 'feed') { if (![MODE.FEED, MODE.XFEED].includes(st.mode)) await app.els.tap(B.MODE_GEARS); }
      else if (t === 'cutoff') { if (!st.cutoff || st.mode !== m) await app.els.code(380); }
      else if (t === 'thread') {                                          // the tab begins with two pictures: with a tool, or with a tap or a die
        if (was === t) { L.askWay = true; L.repaint(); return; } if (![MODE.THREAD, MODE.TAP].includes(st.mode)) await enterThread(L.lastWay);
        L.askWay = L.st.mode === MODE.TAP ? !L.st.pitch : !KEYS.some((k) => stopOf(L.st, k) !== null);
      }
      else if (t === 'groove') { if (st.cutoff || st.mode !== m) await app.els.tap(B.MODE_CUT); }
      else if (t === 'chamfer') { if (!cham) { if (st.mode !== m) { await app.els.tap(B.MODE_CONE); await L.until((s) => s.mode === m, 700); } L.taperKept = taperSizes(L.st); await wipe(); P.chamfer.fresh(); } }
      else if (t === 'taper' && st.mode === m) { if (cham) { await wipe(); if (L.taperKept) await app.els.setup(L.taperKept); L.taperKept = null; } }
      else if (st.mode !== m) await app.els.tap({ [MODE.FACE]: B.MODE_FACE, [MODE.CUT]: B.MODE_CUT, [MODE.THREAD]: B.MODE_THREAD, [MODE.TAPER]: B.MODE_CONE, [MODE.PROGRAM]: B.MODE_GCODE }[m]);
      const want = t === 'feed' ? null : t; if (want) await L.until((s) => tabOf(s, L.chamfer) === want, 700);
    } catch (e) { L.tab = was; L.want = null; L.err(e); } finally { L.busy = false; if (L.want) L.want.until = performance.now() + WAIT; L.repaint(); }
  }
  const enterThread = async (way) => { const m = way === 'tap' ? MODE.TAP : MODE.THREAD; await (way === 'tap' ? app.els.code(290) : app.els.tap(B.MODE_THREAD)); await L.until((s) => s.mode === m, 700); };
  L.way = async (to) => { try { L.busy = true; await enterThread(to); if (to === 'tap') await P.tap.enter(); L.lastWay = to; } catch (e) { L.err(e); } finally { L.busy = false; L.askWay = false; L.repaint(); L.draw(); } };
  // Chamfer borrows the taper cycle: the sizes of the taper are put aside, so START never runs the wrong one
  const taperSizes = (st) => { const o = {}; for (const k of KEYS) if (stopOf(st, k) !== null) o[k] = stopOf(st, k); return Object.keys(o).length ? { mode: MODE.TAPER, cone: st.cone, aux: outside(st), passes: st.passes, pitch: st.pitch, ...(st.rough ? { rough: st.rough } : {}), ...o, ...(st.thick != null ? { thick: st.thick } : {}) } : null; };
  const wipe = async () => { for (const k of KEYS) if (stopOf(L.st, k) !== null) await app.els.stopSet(SIDE[k][0], SIDE[k][1], null); await L.until((s) => KEYS.every((k) => stopOf(s, k) === null), 700); };
  // Turn and Bore are the same cycle seen from two sides: the sizes of one mean nothing to the other
  async function enterSide(m, aux) {
    const st = L.st; if (st.mode !== m) { await app.els.tap(B.MODE_TURN); await L.until((s) => s.mode === m, 700); }
    if (outside(L.st) !== aux) { await app.els.setup({ mode: m, aux }); await L.until((s) => outside(s) === aux, 700); }      // the ELS keeps separate sizes for both
  }
  L.openTab = openTab;
  L.openChamfer = async () => { await wipe().catch(L.err); P.chamfer.fresh(); };
  // wait for a status that shows something, or for the time to pass
  L.until = (f, ms = 600) => new Promise((resolve) => { const w = { f, done: (v) => { clearTimeout(w.t); L.waits.delete(w); resolve(v); } }; w.t = setTimeout(() => w.done(false), ms); L.waits.add(w); });

  // a new start size clears an end size that makes no sense (the rule of the ELS): say so, and undo puts both back
  L.set = async (k, v, here = false) => {
    const st = L.st, c = v === null || !st ? null : checkSize(k, v, (q) => stopOf(st, q), st.mode, st.pitch, outside(st)), o = c && c.clear, was = stopOf(st, k), gone = o ? stopOf(st, o) : null; let ok = true;
    await app.els.stopSet(SIDE[k][0], SIDE[k][1], v, here).catch((e) => { ok = false; L.err(e); });
    if (ok && o && gone !== null) { const f = (q, w) => (q[0] === 'x' ? short(dia(w)) : short(w)); undoToast(`${nameOf(st, o)} ${f(o, gone)} is cleared: ${nameOf(st, k)} is now ${f(k, v)}`, async () => { await L.set(k, was); await L.set(o, gone); }); }
  };
  L.setFeed = (v) => app.els.setup({ ...(L.st.mode === MODE.THREAD ? { mode: MODE.TURN } : {}), pitch: v * (L.st.pitch < 0 ? -1 : 1), aux: outside(L.st), ...(passMode(L.st.mode) ? { passes: L.st.passes } : {}) }).catch(L.err);
  L.setPasses = (n) => { const p = L.auto.plan(L.st); return app.els.setup({ passes: Math.max(1, Math.round(n)), aux: outside(L.st), pick: L.st.pick, starts: L.st.starts || 1, ...(p && p.still ? { still: p.still } : {}) }).catch(L.err); };      // a taper that is there already: how much Ø is still on goes with it
  L.clearSizes = async () => {
    const st = L.st, old = KEYS.map((k) => stopOf(st, k)), thick = st.thick; for (const k of KEYS) if (stopOf(st, k) !== null) await L.set(k, null);
    undoToast('All sizes of this job are cleared', async () => { const o = {}; KEYS.forEach((k, i) => { if (old[i] !== null) o[k] = old[i]; }); if (thick !== undefined && thick !== null) o.thick = thick; app.els.setup({ mode: st.mode, aux: outside(st), passes: st.passes, pick: st.pick, ...o }).catch(L.err); });
  };
  L.auto = autoSizes(L);
  // tap a size on the drawing: type it, take it from the tool, or clear it
  L.typeSize = async (k) => {
    const st = L.st; if (!st || st.on || st.paused) return; if (k === 'thick') return typeFar();
    const isX = k[0] === 'x', cur = stopOf(st, k), kn = L.auto.known(st, k), name = passMode(st.mode) ? nameOf(st, k) : { zr: 'start Z', zl: 'end Z', xo: 'start Ø', xi: 'end Ø' }[k];
    const v = await numpad({ check: (q) => (isX && q < 0 ? 'A Ø is never negative' : check(L.st, k, q)), title: name, unit: 'mm', value: cur === null ? '' : short(isX ? dia(cur) : cur), allowNeg: !isX, hint: isX ? 'type the Ø' : 'measured from the face, + towards the chuck',
      chips: k === roles(st)[3] && (st.mode === MODE.FACE || st.cutoff) ? [{ label: 'to the centre', value: 0 }] : k === roles(st)[3] && st.mode === MODE.CUT && outside(st) && !st.cutoff ? undercutChips(dia(stopOf(st, roles(st)[2]) ?? 0)) : [], here: { label: 'SET HERE', pos: () => (isX ? `Ø${num(dia(L.st.x.pos))}` : `Z ${num(L.st.z.pos)}`) }, clearLabel: cur === null || L.auto.from(st).has(k) ? '' : kn !== undefined ? `FROM THE PART: ${isX ? 'Ø' : 'Z '}${short(isX ? dia(kn) : kn)}` : `Clear ${name}` });
    if (v === null || !L.sameJob(st)) return;
    if (v === 'here') L.set(k, isX ? L.st.x.pos : L.st.z.pos, true);
    else if (v === 'clear') { await L.set(k, null); undoToast(`${name} is cleared`, () => L.set(k, cur)); }
    else if (typeof v === 'number') L.set(k, isX ? -Math.abs(v) / 2 : v);
  };
  // the bottom of a groove in front of a thread: the usual metric thread for this Ø
  const undercutChips = (d) => { const p = METRIC.filter((q) => q.dia <= d + 0.3 && q.dia > d - 1.6).sort((a, b) => b.dia - a.dia || b.pitch - a.pitch)[0], u = p && undercutFor(p.dia, p.pitch); return u ? [{ label: `for ${p.label}: Ø${short(u.dg)}, ${short(u.w)} wide`, value: u.dg }] : []; };
  async function typeFar() {
    const st = L.st, o = outside(st), [, , xs, xe] = roles(st).map((k) => stopOf(st, k)); if (xe === null) { toast(`Set the ${names(st)[3]} first`, 'warn'); return; }
    const near = dia(xe), bar = xs === null ? null : dia(xs), t = taperInfo(st), name = farName(st);
    const v = await numpad({ title: name, unit: 'mm', value: t.d === undefined ? '' : short(t.d), hint: 'the length follows from the angle', chips: bar ? [{ label: `up to the ${o ? 'bar' : 'hole'}, Ø${short(bar)}`, value: bar }] : [], clearLabel: t.d === undefined ? '' : 'Clear',
      check: (q) => ((o ? q <= near : q >= near) ? `Must be ${o ? 'more' : 'less'} than Ø${short(near)}` : bar && (o ? q > bar : q < bar) ? `The ${o ? 'bar' : 'hole'} is Ø${short(bar)}` : null) });
    if (v === null || !L.sameJob(st)) return; if (v === 'clear') L.set('zl', null); else if (typeof v === 'number') L.setFar(v);
  }
  L.setFar = (d) => app.els.setup({ thick: d, aux: outside(L.st), passes: L.st.passes }).catch(L.err);
  L.thread = (p) => app.els.setup(prepSetup(p, outside(L.st))).catch(L.err);

  // ---------------------------------------------------------------- what is on the screen now
  const P = { cycle: cyclePanel(L), pass: passPanel(L), run: runPanel(L), feed: feedPanel(L), chamfer: chamferPanel(L), points: pointsPanel(L), program: programPanel(L), steps: stepsPanel(L), cutoff: cutoffPanel(L), taper: taperPanel(L), zeros: zerosPanel(L), tap: tapPanel(L), way: wayPanel(L) };
  L.panels = P;
  const card = pauseCard(L), alarm = alarmCard(L);
  const running = (st) => st.on || st.paused;
  function choose(st) {
    if (st.mode === MODE.PROGRAM && (running(st) || L.tab === 'program' && !L.zerosOpen)) return P.program;
    if (running(st) && st.mode === MODE.TAP) return P.tap;
    if (running(st)) return passMode(st.mode) ? P.run : P.feed;
    if (L.zerosOpen) return P.zeros;
    if (L.steps) return P.steps; if (L.tab === 'points') return P.points;
    if (L.tab === 'chamfer') return P.chamfer; if (st.mode === MODE.FEED || st.mode === MODE.XFEED) return P.feed;
    if (L.tab === 'thread' && L.askWay) return P.way; if (st.mode === MODE.TAP) return P.tap;
    if (st.mode === MODE.CUT && st.cutoff) return P.cutoff;
    if (st.mode === MODE.TAPER) return P.taper;
    return passMode(st.mode) ? P.pass : P.points;
  }
  let sig = '', overSig = '';
  // The panel or the Nextion changed the job: this screen shows the same one. An open dialog stays open; what it was asked for is
  // only sent when the job is still the same (sameJob). In Points a job counts as chosen there when a size or its kind changes.
  let jobWas = null; const jobSign = (st) => JSON.stringify([st.passes, st.pick, st.len ?? null, ...KEYS.map((k) => stopOf(st, k) !== null)]);
  // A tab that was opened by hand waits for the lathe to say the same: a slow link (a Raspberry under load) still delivers statuses of the old mode after the tap, and they must not
  // take the tab back (Chamfer is the TAPER cycle: an old Turn or Thread status turned it into Turn or Thread). After WAIT the lathe is right again.
  function follow(st) {
    const w = L.want; if (w && !L.busy) { if (tabOf(st, w.chamfer) === w.tab || performance.now() > w.until) L.want = null; } if (L.want) return;
    if (st.mode !== MODE.TAPER && !L.busy) L.chamfer = false; const t = tabOf(st, L.chamfer), j = jobSign(st), was = jobWas; jobWas = { t, j };
    if (L.tab === 'points' && performance.now() < (L.stay || 0)) return;      // back to Points while the sizes of the tab that was just left still arrive: that is no new job
    if (!t || L.steps || L.busy || !was) return; if (L.tab === 'points' ? was.t !== t || was.j !== j && !L.zerosOpen : t !== L.tab) { L.tab = t; L.askWay = false; dropGo(!!st.guide); }
  }
  L.sameJob = (st) => { if (tabOf(L.st || {}, L.chamfer) === tabOf(st, L.chamfer)) return true; toast(`The lathe is in ${MODE_WORD(L.st)} now: nothing was set`, 'warn', 5000); return false; };
  L.repaint = () => { sig = ''; overSig = ''; if (L.st) { numbers(); paint(); } };
  function paint() {
    const st = L.st, p = choose(st); if (p !== L.panel) { L.panel && L.panel.leave && L.panel.leave(); L.panel = p; sig = ''; clear(tools2); L.view.clear(); L.view.touch(); }
    // cards over the work: alarm, or a program that waits for the operator
    const al = st.alarm || (st.estop ? 'E-STOP' : ''), cardOn = !al && st.mode === MODE.PROGRAM && st.paused && P.program.pause(st);
    const os = al ? `a${al}${st.prompt}` : cardOn ? card.key(st, cardOn) : ''; if (os !== overSig) { overSig = os; clear(over); if (al) alarm.paint(over, al); else if (cardOn) card.paint(over, st, cardOn); }
    over.classList.toggle('on', !!os); over.classList.toggle('full', !!al); if (cardOn) card.live(st);
    // tabs, or how far the work is
    const k = p.key(st) + (noZero(st) || ''), busy = running(st), tip = helpFor(L, st); if (help.textContent !== tip) { help.textContent = tip; col.classList.toggle('helped', !!tip); L.view.resize(); } again.paint(st); barb.paint(st); backb.paint(busy || L.steps ? null : st); tabs.style.display = busy || L.zerosOpen ? 'none' : ''; root.classList.toggle('zopen', !!(!busy && L.zerosOpen)); zb.classList.toggle('on', !!L.zerosOpen); zb.classList.toggle('check', askLimits(st, app.mode !== 'manual')); strip.style.display = busy ? '' : 'none';
    body.classList.toggle('ways', p === P.way); root.classList.toggle('busy', busy && !(st.mode === MODE.PROGRAM && st.paused));
    for (const b of tabs.children) { b.classList.toggle('on', b.dataset.t === (L.steps ? 'points' : L.tab)); if (b.dataset.t === 'feed') b.style.display = app.mode === 'auto' ? 'none' : ''; }      // feeding belongs to MANUAL if (busy) progress(st, p);
    if (k !== sig) { sig = k; if (p !== P.points) clear(side); L.lives = []; p.paint(side, st); }
    for (const f of L.lives || []) f(st);
  }
  L.live = (f) => { L.lives.push(f); f(L.st); return f; };
  L.live2 = (f) => { const e = h('em'); L.live((s) => { const t = f(s); if (e.textContent !== t) e.textContent = t; }); return e; };
  function progress(st, p) {
    const s = p.strip ? p.strip(st) : passMode(st.mode) ? { text: st.cutoff ? 'Cutting the part off' : `Pass ${Math.max(1, st.op)} of ${st.passes * (st.starts || 1)}`, n: st.passes * (st.starts || 1), i: Math.max(1, st.op) - 1, f: L.runs ? L.runs.f : 0 } : { text: 'Feeding', n: 0 };
    strip.firstChild.textContent = s.text; const box = strip.lastChild, w = s.w || Array(Math.min(60, s.n)).fill(1);
    if (box.childElementCount !== w.length) { clear(box); w.forEach((g) => box.append(h('div', { style: { flex: `${Math.max(0.05, g)} 1 0` } }, h('i')))); }
    [...box.children].forEach((e, i) => { e.firstChild.style.width = `${i < s.i ? 100 : i === s.i ? Math.round(100 * Math.max(0.02, s.f || 0)) : 0}%`; });
  }

  // everything that takes metal off writes into the one part: a cycle, feeding, driving by hand. Programs do it in program.js. And the time left.
  function track(st) {
    const P = app.points, part = P && P.part; if (!part) return; if (part.run && !st.on && !st.done) part.end(); P.savePart();
    if (!passMode(st.mode)) { L.runs = null; if (st.mode !== MODE.PROGRAM || !st.on && !st.paused) byHand(st, part); return; }
    if (!st.on) byHand(st, part); else part.hands = null;
    const g = geometry(st, toolFor(st, app.tool(app.active.tool)), L.bar()), key = jobKey(st), left = (i) => leftAfter(st, i, depthOf(st) || 0); if (!g) { L.runs = null; return; }
    if (st.on && (!part.run || L.runKey !== key)) { part.begin(g); L.runKey = key; L.runOp = 0; P.tell(); }
    if (st.done !== 1) { part.doneKey = ''; } else if (part.doneKey !== key) { if (!part.run) part.begin(g); part.missed(st.passes, left); part.doneZ = part.run.zs; part.end(); part.doneKey = key; P.tell(); }      // also a cycle that ended while this page was closed
    if (!st.on) { L.runs = null; return; }
    const op = Math.max(1, Math.ceil((st.op || 1) / (st.starts || 1))); if (op - 1 > L.runOp) { L.runOp = op - 1; if (st.done !== 2 && !st.take) part.missed(op - 1, left); } if (!st.paused) part.follow(st);
    const side = st.mode === MODE.CUT || st.mode === MODE.FACE, a = side ? g.xs : g.zs, b = side ? g.xe : g.ze, p = side ? Math.abs(st.x.pos) : st.z.pos, f = Math.max(0, Math.min(1, (p - a) / (b - a || 1))), n = st.passes * (st.starts || 1);
    const r = L.runs = L.runs && L.runs.op === st.op ? L.runs : { op: st.op, f: 0, rpm: L.runs ? L.runs.rpm : 0 }; r.f = Math.max(r.f, f); if (!st.paused && !(st.sp && st.sp.wait)) r.rpm = st.rpm || r.rpm; r.toGo = Math.abs(b - p);
    const all = cycleMinutes(st, r.rpm); r.left = all === null ? null : all * (1 - (Math.max(1, st.op) - 1 + r.f) / n);
  }
  // A standing spindle cuts nothing: then driving moves only the tool. The bar must be known, or at least the shape: otherwise driving in the air would be cutting. A new zero (app.zeroing) is no motion
  function byHand(st, part) {
    if (!(Math.abs(st.rpm) >= 1) || st.paused || st.on && st.mode > 1 || app.zeroing || !part.known && !(app.points.shape.max > 0)) { part.hands = null; return; } part.setTool(app.tool(app.active.tool) || { kind: 'turn' }); part.hand(st.x.pos, st.z.pos);
  }

  function draw() {
    if (!L.shown || !L.st || !L.panel) return; const s = L.panel.scene ? L.panel.scene(L.st) : null; if (s) { if (!s.front && !s.plan) s.plan = planOf(app.points); L.view.set(s); }
  }
  L.draw = draw;
  // what is known about the bar, for every drawing: where it starts, how thick it is at a Z
  L.bar = () => { const P = app.points; return P ? { z0: P.faceZ(), given: P.face !== null || P.part.faced !== null, d: P.bar, at: (z) => P.part.at(z), part: P.part } : NOBAR; };
  L.cycleScene = (st, x = {}) => cycleScene(st, { bar: L.bar(), tool: app.tool(app.active.tool), tail: app.tool(app.active.tail), from: L.auto.from(st), ...x });
  const aim = () => { const x = L.goal('x'), z = L.goal('z'); return x || z ? { ...(x ? { x: x.v / 2 } : {}), ...(z ? { z: z.v } : {}) } : null; };      // what the drawing marks as the target
  L.plainScene = (st, x = {}) => plainScene(st, { face: L.bar().z0, part: L.bar().part, tool: app.tool(app.active.tool), tail: app.tool(app.active.tail), target: aim(), ...x });

  // '' or one sentence: every size is there, but there is no metal to take off
  L.noMetal = (st) => (st.on || st.paused || st.done || st.alarm || st.estop || st.num && st.num.active || !passMode(st.mode) || jobStep(st) || !app.points || L.tab === 'points' || L.tab === 'chamfer' ? '' : nothingToCut(app.points.part, st, toolFor(st, app.tool(app.active.tool))));

  // The owner's own order of the points (points.js: P.route): driven to the chosen point, the readouts go on to the next one. Not when the tool stood there already (the point
  // is being changed), and not with GO THERE: going on would take the stop away under a joystick that is still held. AUTO of the DRO does it itself
  let foot = null;
  setInterval(() => climb(L.st), 150);
  // One step is reached: the next one. With GO THERE only when the tool has been driven back past the next corner: else the stop would go away under a joystick that is still held,
  // or stop the way back
  function climb(st) {
    const P = app.points, q = L.stair(), g = L.go, held = g && g.sub; if (held && (!q || !q.to)) { dropGo(); return; } if (!q || !q.to || !st || st.on || st.paused || g && !held) { foot = null; return; }
    if (held && (g.x !== q.to.d || g.z !== q.to.z)) { L.goTo({ x: q.to.d, z: q.to.z, sub: true, name: q.name }); foot = null; return; }
    const key = `${q.a}/${q.n}/${q.to.d}/${q.to.z}`, now = performance.now(); if (!foot || foot.key !== key) foot = { key, at: 0, here: false }; const hit = ['x', 'z'].every((k) => L.read(k).hit); if (hit) { foot.here = true; foot.at = foot.at || now; } else foot.at = 0;
    const next = q.list[q.n + 1], z = next ? next.z : q.to.z, way2 = Math.sign((next || (q.p.d < q.q.d ? q.p : q.q)).z - q.to.z);
    if (held ? foot.here && (st.z.pos - z) * way2 > 0.3 : hit && now - foot.at > 600) stepTo(P, q, q.n + 1);
  }
  let way = null;
  setInterval(() => goOn(L.st), 150);      // not with the state: a lathe that stands sends nothing new
  function goOn(st) {
    const P = app.points, R = P && P.route(), i = R ? L.chosen() : -1; if (!R || !st || i < 0 || !P.sel.edge || L.go || L.follows || st.on || st.paused || L.zerosOpen || document.getElementById('layer').childElementCount) { way = null; return; }
    const ks = ['x', 'z'].filter((k) => L.goal(k)), key = JSON.stringify([i, ks.map((k) => L.goal(k).v)]); if (!way || way.key !== key) way = { key, away: !!(way && way.went), at: 0 };
    if (!ks.length || !ks.every((k) => L.read(k).hit)) { way.away = true; way.at = 0; return; } if (!way.away) return; const now = performance.now(); way.at = way.at || now; if (now - way.at < 600) return;
    const n = R[R.indexOf(i) + 1]; if (n !== undefined) { way.went = true; P.choose({ edge: { pt: n } }); }
  }

  // ---------------------------------------------------------------- status
  let last = null;
  function status(st) {
    L.st = st; for (const w of [...L.waits]) if (w.f(st)) w.done(true);
    if (askLimits(st, app.mode !== 'manual') && !L.asked && !st.on && !st.alarm && !st.estop) { L.asked = true; if (!L.zerosOpen) L.zeros(true); } else if (st.lim && st.lim.ok) L.asked = false;      // after switching on: ask once by itself
    if (st.on && L.zerosOpen) L.zeros(false);
    follow(st); track(st); L.auto.track(st);
    if (L.go) {                                                          // the other axis is being moved: guard that one
      if (st.on) { dropGo(); } else {
        for (const k of ['x', 'z']) if (L.go[k] !== undefined && k !== L.axis && last && Math.abs(st[k].pos - last[k]) > 0.004) { guard(k); break; }
        const ks = ['x', 'z'].filter((k) => L.go[k] !== undefined), all = ks.every((k) => Math.abs(toGo(k)) <= ARRIVE * 2); if (!all) L.arrived = 0; else if (!L.arrived) L.arrived = performance.now(); else if (L.go.one && performance.now() - L.arrived > 2500) L.cancelGo();
      }
    }
    else if (st.guide && !L.steps && !st.on && !st.paused && performance.now() - (L.goOff || 0) > 600) {      // a target this screen did not set (page reloaded, the tour): show it, count down, CANCEL
      const g = st.guide; L.go = g.axis === 'x' ? { x: dia(g.target), one: true } : { z: g.target, one: true }; L.from = {}; L.arrived = 0; L.axis = g.axis;
    }
    last = { x: st.x.pos, z: st.z.pos };
    P.tap.track(st); P.program.track(st); P.steps.track(st);
    if (L.shown) { numbers(); paint(); draw(); }
    L.was = !!st.on;
  }

  return {
    status,
    conn(ok) { if (!ok) { L.zDrop('the link to the lathe was lost'); L.st = null; numbers(); clear(over); overSig = ''; over.classList.add('on', 'full'); alarm.paint(over, 'NO LINK'); } else { overSig = '?'; } },
    show(sub) { L.shown = true; L.backTo = null; if (sub === 'program') { if (L.zerosOpen) L.zeros(false); if (L.steps) L.endSteps(); L.tab = 'program'; if (L.st && L.st.mode !== MODE.PROGRAM) openTab('program'); } else if (sub === 'points') { L.tab = 'points'; } requestAnimationFrame(() => { L.view.resize(); if (L.st) status(L.st); }); },
    hide() { L.shown = false; },
    started(st) { L.quick = false; const t = tabOf(st, L.chamfer); if (t && !L.steps) L.tab = t; },
    line(st) { const s = L.panel, x = { asked: null, manual: app.mode === 'manual' }; if (st.num && st.num.active) { const q = jobStep(st); x.asked = q ? nameOf(st, q.k) : null; } if (st.mode === MODE.PROGRAM) Object.assign(x, P.program.line(st)); else if (L.steps && !st.on && !st.alarm && !st.estop) Object.assign(x, P.steps.line(st)); else if (s && s.line && !st.on) Object.assign(x, s.line(st) || {}); if (x.own && x.own.state === 'READY') x.own = zeroLine(st) || x.own; if (!x.own && !L.steps) { const no = L.noMetal(st); if (no) x.own = { state: 'SET UP', cls: 'idle', line: no, kind: 'warn' }; } return x; },
    again(op, tries = 20) { const A = P.program.again.list(); if (A && A.length) P.program.again.open((A[Math.min(op, A.length) - 1] || A[0]).id ?? op); else if (tries) setTimeout(() => this.again(op, tries - 1), 250); },
    active() { L.repaint(); draw(); }, programChanged(name) { P.program.changed(name); },
    theme() { L.view.touch(); },
    steps(p, o) { P.steps.load(p, o); },
    get L() { return L; },
  };
}
