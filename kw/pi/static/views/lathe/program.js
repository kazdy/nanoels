// PROGRAM: the part drawn from the program, the material going away with the real tool, the operations with their progress, the next
// stop and the time that is left. The program can be chosen here or on the Nextion: the drawing follows by itself.
import { originZ } from '../../tooldraw.js';
import { h, sheet, toast } from '../../ui.js';
import { MODE, short, clock, tapLine, noZero } from './model.js';
import { readProgram, Player, findPause } from '../../stock.js';
import { stateBefore, withWear } from '../../rerun.js';
import { againPart, badge } from './again.js';
import { cap, startCap } from './cycle.js';
import { setupTiles } from '../../editor/setup.js';
import { generate } from '../../gen.js';
import { speedsOf, capText, uncapped, rangeText } from '../../speed.js';
import { cutSettings, heavyText, numbersOf, levelOf, askSpeed } from '../../editor/cutset.js';
import { gcodeEditor } from '../../editor/gcodeedit.js';
import { limitsOf, chuckOf } from './scene.js';
import { contourAt } from '../../draw.js';

// a thread ends where its undercut begins
const threadEnd = (t, rd) => { if (t.inside) return t.z1; for (let z = Math.max(0.5, t.z0); z < t.z1; z += 0.1) if (z > t.z0 + 2 && contourAt(rd.final, z) < t.d / 2 - 0.1) return z; return t.z1; };
export const tidy = (rd) => { rd.threads = rd.threads.map((t) => ({ ...t, z0: Math.max(0, t.z0), z1: threadEnd(t, rd) })); return rd; };
const TAIL = /^(tail|tailtool|support)$/;
export function programPanel(L) {
  const { app } = L, part = () => app.points.part; let name = null, src = null, rd = null, pl = null, was = false, view = '2d', wait = null, holding = false, clean = false, begun = null;
  async function load(n) {
    name = n; src = rd = pl = ready = idle = null; wait = n; if (!n) { wait = null; return; }
    const p = await app.programOf(n).catch(() => null); if (name !== n) return; wait = null; src = p;
    let before = null; if (p && p.rerun) { const o = await app.programOf(p.rerun.of).catch(() => null); if (name !== n) return; if (o) try { before = stateBefore(withWear(o.text, app.tools, app.machine), p.rerun.done ?? p.rerun.op, { after: p.rerun.done !== undefined, tools: app.tools, machine: app.machine }); } catch (e) { console.warn('rerun', e); } }
    if (p) try { rd = tidy(readProgram(p.text, { tools: app.tools, machine: app.machine, before })); rd.bar.d > 0 && (pl = new Player(rd, () => part().ready(rd))); } catch (e) { console.warn('program', n, e); rd = null; }
    L.repaint(); L.draw();
  }
  const again = againPart(L, () => ({ name, src, rd })), note = () => (src && src.rerun ? src.rerun.note.replace(/Ø /g, 'Ø\u00a0') : ''), whole = new Set(); let ready = null, idle = null;
  const prog = (st) => (st.gc && st.gc.prog) || '';
  const isPause = (st) => { if (!st.paused || tapping(st)) return null; const t = String(st.prompt || '').replace(/^Pause:\s*/i, '').replace(/\.?\s*START = continue.*$/i, '').replace(/\s*\(now C.*\)$/, ''), w = st.sp && st.sp.wait && /spindle|RESET|set F|machine is off/i.test(t); if (!t || w || /^(Feed hold|Paused|Pause in the program|Spindle stopped)/i.test(t)) return null; return (rd && findPause(rd, t)) || { ...pauseInfo(null, t.replace(/^KW /, '')), line: -1 }; };
  const next = () => (rd && pl ? rd.pauses.find((p) => p.at > pl.at || (p.at === pl.at && !holding && !was)) : null);
  const left = () => (rd && pl ? Math.max(0, rd.time - pl.t) : null);
  const toolNow = () => { const s = rd && pl ? rd.path[Math.min(pl.at, rd.path.length - 1)] : null; return s ? { t: app.tool(s.tool) || { kind: 'turn' }, live: s.live, ang: s.ang } : { t: app.tool(app.active.tool), live: null }; };

  async function choose() {
    const r = await app.els.progs().catch((e) => { L.err(e); return null; }); if (!r) return; const list = r.list || [];
    sheet({ title: 'Which program?', sub: 'stored in the ELS', width: 760, body: (done) => h('div.pick-list', {}, list.length ? list.map((p) => h('button.pick-item' + (p.name === name ? '.on' : ''), { onclick: () => { done(); app.els.select(p.name).then(() => { L.tab = 'program'; }).catch(L.err); } }, h('div', {}, p.name), h('div.dim.small', {}, `${(p.size / 1024).toFixed(1)} kB`))) : h('div.lempty', {}, h('b', {}, 'No programs on the lathe yet.'), h('span', {}, 'Make a part or take a ready one and send it.')), h('div.row.end', {}, h('button.big' + (list.length ? '' : '.primary'), { onclick: () => { done(); app.go('library'); } }, 'LIBRARY'))) });
  }
  // G84.1: the ELS turns the chuck for a tap or a die, X and Z stand
  const tapping = (st) => !!(st.tap && st.tap.phase && (st.on || st.paused)), tapInfo = () => { const p = rd && pl ? rd.pauses.filter((q) => q.what === 'tail' && q.els && q.at <= pl.at).pop() : null; return p ? { kind: p.kind, d: Number(p.d), pitch: Number(p.p), z: Number(p.z), turns: Number(p.turns) || Number(p.z) / Number(p.p), tool: app.tool(p.id) || { ...p, slot: 'tail', pitch: Number(p.p) } } : null; };
  const own = (st) => { const i = tapInfo(); return i ? { ...st, tap: { ...st.tap, turns: i.turns, len: i.z } } : st; };      // the turns of this program, not the ones set in Thread
  const what = (p) => (!p ? '' : p.what === 'tool' ? `${p.id || 'next tool'}` : TAIL.test(p.what) ? 'tailstock' : p.what === 'measure' ? 'measure' : p.what === 'turn' ? `turn to C ${short(Number(p.c))}` : p.what === 'live' ? (p.off ? 'live tool off' : 'live tool') : 'a stop');

  return {
    track(st) {
      const n = st.mode === MODE.PROGRAM ? prog(st) : name; if (st.mode === MODE.PROGRAM && n !== name && n !== wait) load(n);
      const on = st.mode === MODE.PROGRAM && (st.on || st.paused); if (st.mode === MODE.PROGRAM && !on && st.end === 'done') whole.add(n); if (on && !was) { whole.delete(n); clean = false; begun = null;  L.freshTicks?.(); } was = on; holding = !!st.paused;
      if (!on) begun = null; else if (pl && begun !== pl) { begun = pl; part().program(rd); pl.reset(); app.points.tell(); }
      if (on && pl && !st.paused) pl.follow({ x: st.x.pos, z: st.z.pos, progress: st.gc ? st.gc.progress : null, cmd: st.gc ? st.gc.cmd : '' });
      const G = rd && pl ? rd.path[pl.at] : null; if (on && G && G.kind === 'tap' && tapping(st) && tapInfo()) pl.seek(pl.at, Math.max(pl.f, Math.min(0.999, Math.max(0, st.tap.at / tapInfo().turns))));
      else if (!on && pl && st.end !== 'stopped' && st.end !== 'done' && st.end !== 'estop' && st.end !== 'error' && pl.at > 0) pl.reset();
    },
    fresh() { clean = true; whole.delete(name); if (pl) pl.reset(); }, choose,                                 // START OVER: the drawing of an uncut bar
    changed(n) { if (n === name) load(n); }, reload() { if (name) load(name); }, again,
    finished: (n) => whole.has(n), get rd() { return rd; }, get player() { return pl; },
    pause: isPause,
    line(st) {
      const S = st.prg || {}, sp = st.sp || {}, n = prog(st); if (tapping(st) && !isPause(st)) return { own: tapLine(own(st), tapInfo(), n) }; if (st.on || st.paused) { const o = rd && pl ? rd.ops.find((q) => q.i === pl.op) : null; return { progLine: o ? `${n}. ${o.name}: ${rd.ops.indexOf(o) + 1} of ${rd.ops.length}` : `${n} is running` }; }
      if (!n || st.alarm || st.estop || (st.num && st.num.active) || st.guide || st.promptKind === 2 && !/spindle|RESET|F or R|No programs/i.test(st.prompt)) return {};
      const D = (state, cls, line, kind = '') => ({ own: { state, cls, line, kind } }), rpm = S.rpm > 0 ? S.rpm : firstRpm();
      if (sp.auto === false && S.spindle !== false) return D('SET UP', 'idle', 'Set the SPINDLE switch to ELS: this program runs the spindle itself', 'warn');
      if (st.reset) return D('READY', 'ready', `The machine is off: press RESET once, then START runs ${n}`, 'warn');
      if (st.end === 'done' && !clean && !(st.setup >= 2)) return D('DONE', 'done', `${n} is finished. START runs it again`);
      const no = clean ? '' : st.end === 'stopped' || st.end === 'estop' || st.end === 'error' ? 'Stopped before the end. ' : '';
      if (note() && S.spindle !== false) return D('READY', 'ready', `${no}START${st.setup >= 2 ? '' : ' twice'}: ${note()}. The chuck will turn${rpm ? ` at ${rpm}` : ''}`, st.setup >= 2 ? 'ask' : '');
      const fs = firstStop(); if (fs) return D('READY', 'ready', st.setup >= 2 ? `START again: it asks for ${fs.id || 'the first step'}, the chuck stays off` : `${no}START twice: first it asks for ${fs.id || 'the first step'}, the chuck stays off`, st.setup >= 2 ? 'ask' : '');
      if (S.spindle === false) return D('READY', 'ready', st.setup >= 2 ? `START runs ${n} now` : `${no}START asks first, the second START runs ${n}`);
      return D('READY', 'ready', st.setup >= 2 ? `START runs ${n} now. The chuck will turn${rpm ? ` at ${rpm}` : ', SPEED sets how fast'}` : `${no}START asks first, the second START runs ${n} and turns the chuck${rpm ? ` at ${rpm}` : ', SPEED sets how fast'}`, st.setup >= 2 ? 'ask' : '');
    },
    strip(st) { const o = rd ? rd.ops : [], i = pl ? o.findIndex((q) => q.i === pl.op) : -1, c = o[i]; return { text: c ? `${i + 1} of ${o.length}: ${c.name}` : name || 'Program', n: o.length || 1, w: o.length ? o.map((q) => Math.max(1, q.t1 - q.t0)) : [1], i: Math.max(0, i), f: c ? (pl.t - c.t0) / Math.max(1, c.t1 - c.t0) : st.gc ? st.gc.progress : 0 }; },
    key: (st) => JSON.stringify([clean, again.key(), src && src.stale, name, !!rd, wait, st.on, st.paused, st.setup, st.end, st.sp && st.sp.wait, st.sp && st.sp.auto, st.reset, st.prg, pl && pl.op, tapping(st) && [st.tap.phase, st.tap.go, st.tap.stuck], view, app.active, st.on ? 0 : st.prompt]),
    paint(side, st) {
      const run = st.on || st.paused;
      if (!name) { side.append(h('div.lempty', {}, h('b', {}, 'No program is chosen.'), h('span', {}, 'Choose one that is on the lathe, or make a part and send it.')), h('div.sp'), h('div.lact', {}, h('button.lmain.primary.two', { onclick: () => choose() }, h('span', {}, 'CHOOSE A PROGRAM'), h('b', {}, 'on the lathe')))); return; }
      if (!run && again.on) { again.paint(side); return; }
      const head = h('div.lprog.wide', {}, rd ? h('div.v23', {}, [['2d', 'SIDE'], ['3d', '3D']].map(([k, l]) => h('button' + (view === k ? '.on' : ''), { 'data-view': k, onclick: () => { view = k; L.repaint(); L.draw(); } }, l))) : null, h('b', {}, note() ? note().replace(/^./, (c) => c.toUpperCase()) : (src && src.program && src.program.title) || name), h('span', {}, note() ? `from ${src.rerun.of}` : src && src.hand && !run ? 'changed by hand' : rd ? (run ? `bar Ø${short(rd.bar.d)}` : `Ø${short(rd.bar.d)} × ${short(rd.bar.len)}, ${clock(rd.time / 60)} min`) : wait ? 'reading…' : 'Drawing not available: it was not sent from this screen'));
      const ops = h('div.lops.scroll'), cur = pl ? pl.op : -1, active = run || pl && pl.at > 0;
      const A = again.list(), row = (o, cls, ...k) => (run || !A ? h('div.lop' + cls, {}, ...k) : h('button.lop' + cls, { 'aria-label': `${o.name}: run it again`, onclick: () => again.open(o.i) }, ...k));
      if (rd) rd.ops.forEach((o, i) => { const sv = A && A.find((q) => q.id === o.i); const done = active && cur > o.i || st.end === 'done' && !run && !clean, on = run && cur === o.i, t = app.tool(o.tool), nx = rd.pauses.find((p) => p.op === o.i && TAIL.test(p.what)); ops.append(row(o, on ? '.on' : done ? '.done' : '', h('i', {}, done ? '✓' : String(i + 1)), h('b', {}, o.name), sv ? badge(sv.corr, sv.sizes.some((q) => q.inside)) : null, h('span', {}, nx ? 'tailstock' : t ? t.id : o.tool || ''), on ? h('u', {}) : null)); });
      side.append(head, ops); const u = ops.querySelector('.on u'); if (u) { const o = rd.ops.find((q) => q.i === cur); L.live(() => { u.style.width = `${Math.round(100 * Math.max(0, Math.min(1, (pl.t - o.t0) / Math.max(1, o.t1 - o.t0))))}%`; }); requestAnimationFrame(() => { const e = ops.querySelector('.on'); if (e) ops.scrollTop = Math.max(0, e.offsetTop - ops.offsetTop - 60); }); }
      if (run && tapping(st)) { ops.remove(); L.panels.tap.paintRun(side, own(st), tapInfo()); return; }
      if (run) {
        const a = h('b', {}, ''), b = h('b', {}, ''); side.append(h('div.lrows.tight', {}, h('div.lr', {}, h('span', {}, 'time left'), a), h('div.lr', {}, h('span', {}, 'next stop'), b)));
        L.live((s) => { const l = left(), f = s.sp && s.sp.ov ? s.sp.ov / 100 : 1; a.textContent = l === null ? `${Math.round(100 * ((s.gc && s.gc.progress) || 0))} %` : clock(l / 60 / f); const q = next(); b.textContent = q ? `${what(q)} in ${clock(Math.max(0, q.t - pl.t) / 60 / f)}` : rd ? 'the end' : '…'; });
        const w = st.sp && st.sp.wait || st.reset; if (st.paused) side.append(h('div.lact', {}, w ? cap('white', 'RESET, then START', 'on the panel') : cap('green', 'START on the panel', 'the program goes on'))); else side.append(h('div.lact', {}, h('div.lcap', {}, h('div.knob.yellow'), h('div.knob.black'), h('div', {}, h('b', {}, 'PAUSE and STOP'), h('span', {}, 'SPEED now ', L.live2((s) => `${(s.sp && s.sp.ov) || 100} %`))))));
        return;
      }
      const cutOff = A && !clean && ['stopped', 'estop', 'error'].includes(st.end) && pl && pl.at > 0 && rd.ops.find((o) => o.i === pl.op);
      if (cutOff) side.append(h('button.hintbtn', { onclick: () => again.open(cutOff.i, 'from') }, h('b', {}, 'GO ON'), h('span', {}, `from ${rd.ops.indexOf(cutOff) + 1}. ${cutOff.name}`)));
      else if (src && src.stale) side.append(h('button.hintbtn', { onclick: () => again.resend().catch(L.err) }, h('b', {}, 'SEND AGAIN'), h('span', {}, 'the correction is new')));
      else if (src && src.rerun) side.append(h('button.hintbtn', { onclick: () => app.els.select(src.rerun.of).catch(L.err) }, h('b', {}, 'WHOLE PROGRAM'), h('span', {}, `back to ${src.rerun.of}`)));
      else if (st.end === 'done' && !clean && part().touched) side.append(h('button.hintbtn', { onclick: () => { app.points.fresh(true); this.fresh(); L.repaint(); L.draw(); } }, h('b', {}, 'NEW PART'), h('span', {}, 'a new bar is in the chuck')));
      else if (A && A.length) side.append(h('div.lhint', {}, 'Tap an operation to run it again or to correct it'));
      if (src && !(again.on)) side.append(h('div.progset', {}, speedTile(), h('button.gcbtn', { 'data-k': 'gcode', onclick: () => code() }, 'G-CODE', h('span', {}, src.hand ? 'by hand' : 'see, change'))));
      side.append(h('div.lact', {}, h('button.ltype', { onclick: () => choose() }, 'CHOOSE', h('span', {}, 'another')), st.sp && st.sp.auto === false && !(st.prg && st.prg.spindle === false) ? cap('white', 'SPINDLE to ELS', 'then RESET and START') : noZero(st) ? startCap(st, L) : st.reset ? cap('white', 'RESET on the panel', 'once, then START') : cap('green', 'START on the panel', firstStop() ? 'the chuck stays off' : st.setup >= 2 ? 'the chuck will turn' : 'asks first')));
    },
    scene(st, small) {
      if (!rd || !pl) return small ? null : { ...L.plainScene(st, {}), title: name || '' };
      const run = st.on || st.paused, M = part(), real = run || M.known, T = toolNow(), seg = rd.path[pl.at], passes = seg ? rd.path.filter((q) => q.op === seg.op) : [], near = passes.length > 240 ? passes.slice(Math.max(0, rd.path.indexOf(seg) - rd.path.indexOf(passes[0]) - 60), rd.path.indexOf(seg) - rd.path.indexOf(passes[0]) + 160) : passes;
      const sup = rd.support && app.tool(rd.support), tail = sup || (app.tool(app.active.tail));
      return { noTool: false, bar: { d: Math.max(rd.bar.d, M.max()), len: rd.bar.len, bore: rd.bar.bore, z0: real ? M.faceZ() : -(rd.bar.face || 0) }, model: !run && !M.touched && view === '3d' && !small ? ready || (ready = rd.model()) : real ? M.view({ len: rd.bar.len }) : idle || (idle = rd.fresh()), final: rd.final.length ? rd.final : null, finalIn: rd.bore.length ? rd.bore : null, threads: !run && !M.touched ? rd.threads : M.threads.map((t) => ({ z0: Math.max(0, Math.min(t.zStart, t.zEnd)), z1: threadEnd({ z0: Math.min(t.zStart, t.zEnd), z1: Math.max(t.zStart, t.zEnd), d: t.dMajor, inside: t.inside }, rd), d: t.dMajor, root: t.dMinor, pitch: t.pitch, inside: !!t.inside, left: !!t.left })), chuck: chuckOf(st).jawZ ? chuckOf(st) : { jawZ: rd.bar.len }, limits: limitsOf(st), rays: null, marks: null, points: null, guide: null, section: false,
        pass: seg && (run || pl.at) ? seg.pass : null, path: tapping(st) ? null : run || pl.at ? near.filter((q) => seg && (q.pass === seg.pass || q.kind !== 'rapid' && q.pass > seg.pass && q.pass <= seg.pass + 2)) : null, upto: null, finish: 0.0, lens: null, dims: !run && !small && again.on && view !== '3d' ? again.dims() : [], room: { z0: -rd.bar.face - 2, z1: 0, r: rd.bar.d / 2 }, title: small ? (src && src.program && src.program.title) || name : '', time: '', view: view === '3d' && !small ? '3d' : 'side', angle: st.angle, machine: app.machine,
        tool: tapping(st) ? null : { x: st.x.pos, z: originZ(T.t, st.z.pos), at: st.z.pos, shape: T.t, live: T.live, ang: T.ang, feed: T.live && seg && seg.kind === 'cut' ? [seg.z1 - seg.z0, seg.x1 - seg.x0] : null }, tailstock: tapping(st) && tapInfo() ? { ...tapInfo().tool, z: st.tap.at * tapInfo().pitch } : tail && tail.kind !== 'empty' && /centre$/.test(tail.kind) ? { ...tail, z: 0 } : null, tint: null };
    },
    onDim: (id) => again.onDim(id),
    leave() { L.stageBtns.replaceChildren(); },
  };
  // FEEDS & SPEEDS of the chosen program, before START. A part made here: the same settings as before "ELS cuts it", the program is made again and sent. G-code from CAM:
  // its feeds are its own, only the speed can be made lower
  function speedTile() {
    const q = speedsOf(src.text), most = app.machine.spindle.maxRpm, p = src.program && src.program.ops && !src.rerun ? src.program : null, txt = rangeText(q, most); if (!txt) return null; const idle = () => { const st = L.st; return st && !st.on && !st.paused; };
    if (p) {
      let N = {}; try { generate(p, app.ctx()); N = numbersOf(p); } catch (e) { console.warn('settings', e); }
      return h('button.lt.wide', { 'data-set': 'speed', onclick: () => { if (idle()) settings(p); } }, h('span', {}, `feeds & speeds, ${p.cut && p.cut.name || levelOf(p).toLowerCase()}`), h('b', {}, txt), h('i', {}, [N.f ? `F ${short(N.f)}` : '', N.doc ? `Ø ${short(2 * N.doc, 2)} a pass` : '', p.cut && p.cut.spring ? `${p.cut.spring} spring` : ''].filter(Boolean).join(', ')));
    }
    const change = async () => { if (!idle()) return; const v = await askSpeed(app, q.set ? q.hi : 0); if (v !== null) await app.sendToEls(name, v ? capText(src.text, v) : uncapped(src.text), { ask: false, meta: keep() }); };
    return setupTiles({ speed: { value: txt, sub: q.perMin ? 'it feeds per minute: change it in CAM' : q.set ? 'lowered by you' : 'from the program', tap: q.perMin ? null : () => change().catch(L.err) } })[0];
  }
  function keep() { return { ...(src.rerun ? { rerun: src.rerun } : {}), ...(src.hand ? { hand: true, made: src.made } : {}) }; }
  // the text that the ELS runs; changed by hand it is no longer worked out from the part, the part stays beside it to go back to
  function code() {
    const n = name, s = src, made = s.hand ? s.made : s.program && s.program.ops && !s.rerun ? s.program : null;
    gcodeEditor({ app, name: n, text: s.text, use: (t) => app.sendToEls(n, t, { ask: false, meta: { ...(s.rerun ? { rerun: s.rerun } : {}), hand: true, made } }), back: s.hand && made ? async () => { const r = generate(JSON.parse(JSON.stringify(made)), app.ctx()); if (r.errors.length) { toast(r.errors[0], 'err'); return false; } return app.sendToEls(n, r.gcode, { ask: false, program: made }); } : null });
  }
  function settings(p0) {
    const n = name; let p = JSON.parse(JSON.stringify(p0)), r = generate(p, app.ctx()); const sub = h('p.dim', { 'data-k': 'cutsub' }), say = () => { const hv = heavyText(r); sub.textContent = r.errors.length ? r.errors[0] : hv || `about ${Math.max(1, Math.round(r.stats.timeMin))} min`; sub.classList.toggle('warn', !!(hv || r.errors.length)); };
    const C = cutSettings({ app, get: () => p, gcode: () => r.gcode, changed: (q) => { p = q; r = generate(p, app.ctx()); say(); C.paint(); } }); say(); C.paint();
    const use = async (done) => {
      if (r.errors.length) { toast(r.errors[0], 'err', 5000); return; } done(); if (!(await app.sendToEls(n, r.gcode, { ask: false, program: p }))) return;
      const A = app.program; if (A && A.name === n && A.ops && A.ops.length === p.ops.length) { if (p.cut) A.cut = p.cut; else delete A.cut; A.material = p.material; app.programChanged(); }
    };
    sheet({ title: 'Feeds & speeds', width: 1000, body: (done) => h('div.cutshape', {}, sub, C.el, h('div.row.end', {}, h('button.big.ghost', { onclick: () => done() }, 'Cancel'), h('button.big.primary', { onclick: () => use(done).catch(L.err) }, 'USE THESE'))) });
  }
  // what the next START really does: a program that begins with a pause (put the tool in) turns nothing yet
  function firstStop() { const p = rd && rd.pauses[0]; return p && !(p.at > 0) ? p : null; }
  function firstRpm() { const m = src && src.text.match(/^[^(\n]*\bS(\d+)/m); return m ? Number(m[1]) : 0; }
}
