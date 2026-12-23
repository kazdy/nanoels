// PROGRAM: the part drawn from the program, the material going away with the real tool, the operations with their progress, the next
// stop and the time that is left. The program can be chosen here or on the Nextion: the drawing follows by itself.
import { h, sheet, toast } from '../../ui.js';
import { MODE, short, clock } from './model.js';
import { readProgram, Player, findPause, pauseInfo } from '../../stock.js';
import { startCap, cap } from './cycle.js';
import { limitsOf, chuckOf } from './scene.js';
import { contourAt } from '../../draw.js';

// a thread ends where its undercut begins
const threadEnd = (t, rd) => { if (t.inside) return t.z1; for (let z = Math.max(0.5, t.z0); z < t.z1; z += 0.1) if (z > t.z0 + 2 && contourAt(rd.final, z) < t.d / 2 - 0.1) return z; return t.z1; };
export const tidy = (rd) => { rd.threads = rd.threads.map((t) => ({ ...t, z0: Math.max(0, t.z0), z1: threadEnd(t, rd) })); return rd; };
const TAIL = /^(tail|tailtool|support)$/;
export function programPanel(L) {
  const { app } = L; let name = null, src = null, rd = null, pl = null, was = false, view = '2d', wait = null, holding = false;
  async function load(n) {
    name = n; src = rd = pl = null; wait = n; if (!n) { wait = null; return; }
    const p = await app.programOf(n).catch(() => null); if (name !== n) return; wait = null; src = p;
    if (p) try { rd = tidy(readProgram(p.text, { tools: app.tools, machine: app.machine })); pl = new Player(rd); } catch (e) { console.warn('program', n, e); rd = null; }
    L.repaint(); L.draw();
  }
  const prog = (st) => (st.gc && st.gc.prog) || '';
  const isPause = (st) => { if (!st.paused) return null; const t = String(st.prompt || '').replace(/^Pause:\s*/i, '').replace(/\.?\s*START = continue.*$/i, '').replace(/\s*\(now C.*\)$/, ''), w = st.sp && st.sp.wait && /spindle|RESET|set F|machine is off/i.test(t); if (!t || w || /^(Feed hold|Paused|Pause in the program|Spindle stopped)/i.test(t)) return null; return (rd && findPause(rd, t)) || { ...pauseInfo(null, t.replace(/^KW /, '')), line: -1 }; };
  const next = () => (rd && pl ? rd.pauses.find((p) => p.at > pl.at || (p.at === pl.at && !holding && !was)) : null);
  const left = () => (rd && pl ? Math.max(0, rd.time - pl.t) : null);
  const toolNow = () => { const s = rd && pl ? rd.path[Math.min(pl.at, rd.path.length - 1)] : null; return s ? { t: app.tool(s.tool) || { kind: 'turn' }, live: s.live } : { t: app.tool(app.active.tool), live: null }; };

  async function choose() {
    const r = await app.els.progs().catch((e) => { L.err(e); return null; }); if (!r) return; const list = r.list || [];
    sheet({ title: 'Which program?', sub: 'stored in the ELS', width: 760, body: (done) => h('div.pick-list', {}, list.length ? list.map((p) => h('button.pick-item' + (p.name === name ? '.on' : ''), { onclick: () => { done(); app.els.select(p.name).then(() => { L.tab = 'program'; }).catch(L.err); } }, h('div', {}, p.name), h('div.dim.small', {}, `${(p.size / 1024).toFixed(1)} kB`))) : h('div.lempty', {}, h('b', {}, 'No programs on the lathe yet.'), h('span', {}, 'Make a part or take a ready one and send it.')), h('div.row.end', {}, h('button.big' + (list.length ? '' : '.primary'), { onclick: () => { done(); app.go('library'); } }, 'LIBRARY'))) });
  }
  const what = (p) => (!p ? '' : p.what === 'tool' ? `${p.id || 'next tool'}` : TAIL.test(p.what) ? 'tailstock' : p.what === 'measure' ? 'measure' : p.what === 'turn' ? `turn to C ${short(Number(p.c))}` : p.what === 'live' ? (p.off ? 'live tool off' : 'live tool') : 'a stop');

  return {
    track(st) {
      const n = st.mode === MODE.PROGRAM ? prog(st) : name; if (st.mode === MODE.PROGRAM && n !== name && n !== wait) load(n);
      const on = st.mode === MODE.PROGRAM && (st.on || st.paused); if (on && !was) { if (pl) pl.reset(); L.freshTicks?.(); } was = on; holding = !!st.paused;
      if (on && pl && !st.paused) pl.follow({ x: st.x.pos, z: st.z.pos, progress: st.gc ? st.gc.progress : null, cmd: st.gc ? st.gc.cmd : '' });
      else if (!on && pl && st.end !== 'stopped' && st.end !== 'done' && st.end !== 'estop' && st.end !== 'error' && pl.at > 0) pl.reset();
    },
    get rd() { return rd; }, get player() { return pl; },
    pause: isPause,
    line(st) {
      const S = st.prg || {}, sp = st.sp || {}, n = prog(st); if (st.on || st.paused) { const o = rd && pl ? rd.ops.find((q) => q.i === pl.op) : null; return { progLine: o ? `${n}. ${o.name}: ${rd.ops.indexOf(o) + 1} of ${rd.ops.length}` : `${n} is running` }; }
      if (!n || st.alarm || st.estop || (st.num && st.num.active) || st.guide || st.promptKind === 2 && !/spindle|RESET|F or R|No programs/i.test(st.prompt)) return {};
      const D = (state, cls, line, kind = '') => ({ own: { state, cls, line, kind } }), rpm = S.rpm > 0 ? S.rpm : firstRpm();
      if (st.reset) return D('READY', 'ready', `The machine is off: press RESET once, then START runs ${n}`, 'warn');
      if (sp.auto === false && S.spindle !== false) return D('SET UP', 'idle', 'Set the SPINDLE switch to AUTO: this program runs the spindle itself', 'warn');
      if (st.end === 'done') return D('DONE', 'done', `${n} is finished. START runs it again`);
      const no = st.end === 'stopped' || st.end === 'estop' || st.end === 'error' ? 'Stopped before the end. ' : '';
      if (S.spindle === false) return D('READY', 'ready', st.setup >= 2 ? `START runs ${n} now` : `${no}START asks first, the second START runs ${n}`);
      return D('READY', 'ready', st.setup >= 2 ? `START runs ${n} now. The chuck will turn${rpm ? ` at ${rpm}` : ', SPEED sets how fast'}` : `${no}START asks first, the second START runs ${n} and turns the chuck${rpm ? ` at ${rpm}` : ', SPEED sets how fast'}`, st.setup >= 2 ? 'ask' : '');
    },
    strip(st) { const o = rd ? rd.ops : [], i = pl ? o.findIndex((q) => q.i === pl.op) : -1, c = o[i]; void st; return { text: c ? `${i + 1} of ${o.length}: ${c.name}` : name || 'Program', n: o.length || 1, w: o.length ? o.map((q) => Math.max(1, q.t1 - q.t0)) : [1], i: Math.max(0, i), f: c ? (pl.t - c.t0) / Math.max(1, c.t1 - c.t0) : st.gc ? st.gc.progress : 0 }; },
    key: (st) => JSON.stringify([name, !!rd, wait, st.on, st.paused, st.setup, st.end, st.sp && st.sp.wait, st.sp && st.sp.auto, st.reset, st.prg, pl && pl.op, view, app.active, st.on ? 0 : st.prompt]),
    paint(side, st) {
      const run = st.on || st.paused;
      if (!name) { side.append(h('div.lempty', {}, h('b', {}, 'No program is chosen.'), h('span', {}, 'Choose one that is on the lathe, or make a part and send it.')), h('div.sp'), h('div.lact', {}, h('button.lmain.primary.two', { onclick: () => choose() }, h('span', {}, 'CHOOSE A PROGRAM'), h('b', {}, 'on the lathe')))); return; }
      const head = h('div.lprog.wide', {}, rd ? h('div.v23', {}, [['2d', 'SIDE'], ['3d', '3D']].map(([k, l]) => h('button' + (view === k ? '.on' : ''), { 'data-view': k, onclick: () => { view = k; L.repaint(); L.draw(); } }, l))) : null, h('b', {}, (src && src.program && src.program.title) || name), h('span', {}, rd ? (run ? `bar Ø${short(rd.bar.d)}` : `Ø${short(rd.bar.d)} × ${short(rd.bar.len)}, ${clock(rd.time / 60)} min`) : wait ? 'reading…' : 'Drawing not available: it was not sent from this screen'));
      const ops = h('div.lops.scroll'), cur = pl ? pl.op : -1, active = run || pl && pl.at > 0;
      if (rd) rd.ops.forEach((o, i) => { const done = active && cur > o.i || st.end === 'done' && !run, on = run && cur === o.i, t = app.tool(o.tool), nx = rd.pauses.find((p) => p.op === o.i && TAIL.test(p.what)); ops.append(h('div.lop' + (on ? '.on' : done ? '.done' : ''), {}, h('i', {}, done ? '✓' : String(i + 1)), h('b', {}, o.name), h('span', {}, nx ? 'tailstock' : t ? t.id : o.tool || ''), on ? h('u', {}) : null)); });
      side.append(head, ops); const u = ops.querySelector('.on u'); if (u) { const o = rd.ops.find((q) => q.i === cur); L.live(() => { u.style.width = `${Math.round(100 * Math.max(0, Math.min(1, (pl.t - o.t0) / Math.max(1, o.t1 - o.t0))))}%`; }); requestAnimationFrame(() => { const e = ops.querySelector('.on'); if (e) ops.scrollTop = Math.max(0, e.offsetTop - ops.offsetTop - 60); }); }
      if (run) {
        const a = h('b', {}, ''), b = h('b', {}, ''); side.append(h('div.lrows.tight', {}, h('div.lr', {}, h('span', {}, 'time left'), a), h('div.lr', {}, h('span', {}, 'next stop'), b)));
        L.live((s) => { const l = left(), f = s.sp && s.sp.ov ? s.sp.ov / 100 : 1; a.textContent = l === null ? `${Math.round(100 * ((s.gc && s.gc.progress) || 0))} %` : clock(l / 60 / f); const q = next(); b.textContent = q ? `${what(q)} in ${clock(Math.max(0, q.t - pl.t) / 60 / f)}` : rd ? 'the end' : '…'; });
        const w = st.sp && st.sp.wait || st.reset; if (st.paused) side.append(h('div.lact', {}, w ? cap('white', 'RESET, then START', 'on the panel') : cap('green', 'START on the panel', 'the program goes on'))); else side.append(h('div.lact', {}, h('div.lcap', {}, h('div.knob.yellow'), h('div.knob.black'), h('div', {}, h('b', {}, 'PAUSE and STOP'), h('span', {}, 'SPEED now ', L.live2((s) => `${(s.sp && s.sp.ov) || 100} %`))))));
        return;
      }
      side.append(h('div.lact', {}, h('button.ltype', { onclick: () => choose() }, 'CHOOSE', h('span', {}, 'another')), st.reset ? cap('white', 'RESET on the panel', 'once, then START') : st.sp && st.sp.auto === false ? startCap({ ...st, sp: {} }) : cap('green', 'START on the panel', st.setup >= 2 ? 'the chuck will turn' : 'asks first')));
    },
    scene(st, small) {
      if (!rd || !pl) return small ? null : { ...L.plainScene(st, {}), title: name || '' };
      const run = st.on || st.paused, T = toolNow(), seg = rd.path[pl.at], model = run || pl.at > 0 ? pl.model : pl.model, passes = seg ? rd.path.filter((q) => q.op === seg.op) : [], near = passes.length > 240 ? passes.slice(Math.max(0, rd.path.indexOf(seg) - passes[0].line * 0 - rd.path.indexOf(passes[0]) - 60), rd.path.indexOf(seg) - rd.path.indexOf(passes[0]) + 160) : passes;
      const sup = rd.support && app.tool(rd.support), tail = sup || (app.tool(app.active.tail)), i0 = near.length ? rd.path.indexOf(near[0]) : 0; void model;
      return { noTool: false, bar: { d: rd.bar.d, len: rd.bar.len, bore: rd.bar.bore, z0: -(rd.bar.face || 0) }, model: pl.model, final: rd.final.length ? rd.final : null, finalIn: rd.bore.length ? rd.bore : null, threads: !run && !pl.at ? rd.threads : pl.model.threads.map((t) => ({ z0: Math.max(0, Math.min(t.zStart, t.zEnd)), z1: threadEnd({ z0: Math.min(t.zStart, t.zEnd), z1: Math.max(t.zStart, t.zEnd), d: t.dMajor, inside: t.inside }, rd), d: t.dMajor, root: t.dMinor, pitch: t.pitch, inside: !!t.inside, left: !!t.left })), chuck: chuckOf(st).jawZ ? chuckOf(st) : { jawZ: rd.bar.len }, limits: limitsOf(st), rays: null, marks: null, points: null, guide: null, section: false,
        pass: seg && (run || pl.at) ? seg.pass : null, path: run || pl.at ? near.filter((q) => seg && (q.pass === seg.pass || q.kind !== 'rapid' && q.pass > seg.pass && q.pass <= seg.pass + 2)) : null, upto: null, finish: 0.0, lens: null, dims: [], room: { z0: -rd.bar.face - 2, z1: 0, r: rd.bar.d / 2 }, title: small ? (src && src.program && src.program.title) || name : '', time: '', view: view === '3d' && !small ? '3d' : 'side', angle: st.angle, machine: app.machine,
        tool: { x: st.x.pos, z: st.z.pos - (T.t && T.t.kind === 'groove' ? Number(T.t.width) || 2 : 0), at: st.z.pos, shape: T.t, live: T.live, feed: T.live && seg && seg.kind === 'cut' ? [seg.z1 - seg.z0, seg.x1 - seg.x0] : null }, tailstock: tail && tail.kind !== 'empty' && /centre$/.test(tail.kind) ? { ...tail, z: 0 } : null, tint: null };
    },
    leave() { L.stageBtns.replaceChildren(); },
  };
  function firstRpm() { const m = src && src.text.match(/^[^(\n]*\bS(\d+)/m); return m ? Number(m[1]) : 0; }
}
void toast;
