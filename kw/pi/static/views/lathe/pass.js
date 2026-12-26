// TURN, BORE, FACE, GROOVE, THREAD: the cuts that run between stops of the ELS, one cut on the one editor. The tab only says what the cut is: its numbers are the
// stops (start Z, end Z, start Ø, end Ø), a tap types one (with HERE, or from the part), a pull changes it. The column, the settings and the sizes on the drawing
// are made by editor/ (cut.js, setup.js); PASS BY PASS and TOOL AWAY are the ELS's own (runbits.js).
import { h, toast } from '../../ui.js';
import { MAX_DIA, MAX_Z } from '../../threads.js';
import { MODE, num, short, dia, stopOf, roles, names, outside, jobStep, check, cycleMinutes, minutes, LONG, threadName, pickOf, prepDia } from './model.js';
import { paintCut } from '../../editor/cut.js';
import { advice, pickThread, pickFinish, pickTool } from './pickers.js';
import { cap, main, hint, startCap } from './cycle.js';
import { groovePlace } from './frompart.js';
import { settingsOf } from './settings.js';
import { runButtons, awayCap } from './runbits.js';

const NAME = (st) => (st.mode === MODE.THREAD ? 'Thread' : st.mode === MODE.CUT ? 'Groove' : st.mode === MODE.FACE ? 'Face' : outside(st) ? 'Turn' : 'Bore');
export function passPanel(L) {
  const { app } = L;
  const busy = (st) => !st || st.on || st.paused;
  // ---------------------------------------------------------------- numbers: a tap types, a pull changes
  const stopNumber = (st, i) => {
    const k = roles(st)[i], x = k[0] === 'x', v = stopOf(st, k), val = v === null ? null : x ? dia(v) : v;
    return { k, label: names(st)[i], value: val === null ? null : num(val), edit: !busy(st), tap: () => L.typeSize(k),
      pull: () => { const s = L.st; if (busy(s) || val === null) return null; return { value: val, step: 0.1, min: x ? 0.1 : -MAX_Z, max: x ? MAX_DIA : MAX_Z, set: (q) => { if (check(L.st, k, q)) return false; L.set(k, x ? -q / 2 : q); return true; } }; } };
  };
  // the blade of a groove stands where it stands: the Z is the chuck side edge of the blade, driven to, never typed into the ELS
  const grooveAt = (st) => { const q = L.grooveAt; if (!q || st.mode !== MODE.CUT || st.cutoff) return null; const t = app.tool(app.active.tool), w = t && t.width ? Number(t.width) : 2; return { z: Math.round((q.z + (st.edge === 'tail' ? 0 : w)) * 1000) / 1000, at: q.z, sub: `the chuck side of ${q.name}`, what: q.name }; };
  const place = (st) => (st.mode === MODE.CUT && !st.cutoff && !st.done && !L.go && !st.guide && L.bar().part ? (grooveAt(st) && Math.abs(st.z.pos - grooveAt(st).z) > 0.01 ? grooveAt(st) : grooveAt(st) ? null : groovePlace(L.bar().part, st)) : null);
  const bladeZ = (st) => ({ k: 'zpos', label: 'blade Z, chuck edge', value: num(st.z.pos), edit: !busy(st), tap: () => L.askGo('z') });

  function model(st) {
    const m = st.mode, r = roles(st), step = jobStep(st), o = outside(st), pk = pickOf(st), known = !step || step.k !== 'thread';
    let numbers; const more = [];
    if (m === MODE.CUT) numbers = [bladeZ(st), stopNumber(st, 2), stopNumber(st, 3)];
    else if (m === MODE.THREAD) {      // the thread sets both Ø: they only stand in the column while one is missing, otherwise under MORE
      const dd = [2, 3].map((i) => stopNumber(st, i)), gap = [2, 3].some((i) => stopOf(st, r[i]) === null);
      numbers = [{ k: 'thread', label: 'thread', value: known ? threadName(st) : null, edit: !busy(st), tap: () => pickThread(L) }, stopNumber(st, 0), stopNumber(st, 1), ...(gap && known ? dd : [])]; if (!gap) more.push(...dd);      // before a thread is chosen the two Ø are only blanks: the thread brings them
    }
    else numbers = [0, 1, 2, 3].map((i) => stopNumber(st, i));
    if (m !== MODE.THREAD && m !== MODE.CUT) more.push({ k: 'last', label: 'last pass', value: st.finish > 0 ? (m === MODE.FACE ? short(st.finish) : `Ø ${short(2 * st.finish)}`) : 'none', edit: !busy(st), tap: () => pickFinish(L) });
    if (m === MODE.CUT) { const t = app.tool(app.active.tool); more.push({ k: 'blade', label: 'blade', value: `${short(t && t.width ? Number(t.width) : 2)} mm`, edit: !busy(st), tap: () => pickTool(L) }); }
    if (m === MODE.THREAD && pk) more.push({ k: 'prep', label: o ? 'first: bar Ø' : 'first: hole Ø', value: short(prepDia(pk, o), 2), edit: !busy(st), tap: () => { L.thread(pk); toast(`Turn the ${o ? 'bar' : 'hole'} to size first. ${pk.label} stays remembered`, 'ok', 5000); } });
    if (m === MODE.THREAD) more.push(L.panels.tap.wayTile('tap'));
    const ask = r.map((k, i) => [k, i]).filter(([k, i]) => (m === MODE.CUT ? i >= 2 : true) && !(m === MODE.THREAD && !known && i >= 2) && stopOf(st, k) === null).map(([, i]) => names(st)[i]);
    const miss = m === MODE.THREAD && !known ? ['thread', ...ask] : ask;
    const tell = miss.length ? `Set ${miss.length === 1 ? miss[0] : `${miss.slice(0, -1).join(', ')} and ${miss[miss.length - 1]}`}` : '';
    return { numbers, more, miss, tell, o, pl: place(st) };
  }
  const ready = (st, M) => !jobStep(st) && !M.miss.length;
  const dataOf = (st, M) => ({ id: [st.mode, M.o, st.cutoff], v: M.numbers.map((q) => q.value), more: M.more.map((q) => q.value), tell: M.tell, on: !!(st.on || st.paused), done: st.done, take: st.take, deep: st.deep && [st.deep.need, st.deep.peck, st.deep.once, st.deep.limit, st.deep.ask], wait: st.sp && st.sp.wait, setup: st.setup, end: st.end, finish: st.finish, passes: st.passes, pitch: st.pitch, starts: st.starts, pick: st.pick, edge: st.edge, left: st.left, sharp: st.sharp, rpm: Math.round((st.rpm || 0) / 25), a: app.active, mat: app.workMaterial,
    plan: (L.auto.plan(st) || {}).doc, no: L.noMetal(st), hint: hint(L, st), lim: st.lim && st.lim.ok, pbp: st.pbp, away: st.away, state: st.state, grooveAt: L.grooveAt && L.grooveAt.z, pl: M.pl && M.pl.z, zpos: st.mode === MODE.CUT ? Math.round(st.z.pos * 100) : 0 });

  return {
    key: (st) => JSON.stringify(dataOf(st, model(st))),
    paint(side, st) {
      const M = model(st), P = L.panels.cycle, rd = ready(st, M);
      if (rd && (st.done === 1 || st.done === 2 && !st.pbp)) { side.append(h('div.lhead', {}, h('b.secname', {}, NAME(st)))); P.done(side, st); return; }
      const no = L.noMetal(st), w = no || (!rd && M.tell ? '' : hint(L, st)), ti = cycleMinutes(st, st.rpm || (advice(app, st) || {}).rpm), stopped = ['stopped', 'estop', 'error'].includes(st.end), long = rd && !no && ti > LONG;
      const say = ti && !no && rd || w || stopped && rd ? h('div.lsay', {}, h('b.time', {}, ti && !no && rd ? minutes(ti) : ''), stopped && !no && rd ? h('i.warn', {}, 'Stopped. All passes begin again') : long ? h('i.warn', {}, 'Long: deeper pass or bigger feed') : w ? h('i.warn', {}, w) : null) : null;
      const why = M.miss.length ? (M.miss.length > 2 ? `${M.miss.length} more` : M.miss.join(', ')) : '';
      const take = st.pbp && !(st.pbp.take > 0) && st.mode !== MODE.THREAD;
      const end = roles(st)[st.mode === MODE.FACE ? 1 : 3], endTxt = stopOf(st, end) === null ? '' : st.mode === MODE.FACE ? `Z ${short(stopOf(st, end))}` : `Ø${short(dia(stopOf(st, end)))}`;
      const goTo = () => (M.pl ? main(`GO TO Z ${short(M.pl.z)}`, M.pl.sub || 'the shoulder', () => L.goTo({ z: M.pl.z, one: true }), '.two') : main('GO TO Z', 'type where the groove is', () => L.askGo('z'), '.two'));
      const big = !rd ? cap('white', 'SET THE NUMBERS', why) : take ? cap('white', 'NEXT PASS', 'tap the depth') : awayCap(st) || (no ? (st.mode === MODE.CUT ? goTo() : main(`CHANGE END ${st.mode === MODE.FACE ? 'Z' : 'Ø'}`, endTxt, () => L.typeSize(end))) : P.deepButton(st) || startCap(st, L));
      // a groove asked for at a point, an edge or a shoulder: the blade is driven beside it, on the chuck side
      const acts = M.pl && st.mode === MODE.CUT && !busy(st) ? [h('button.cutgo', { 'data-k': 'goplace', onclick: () => L.goTo({ z: M.pl.z, one: true }) }, h('b', {}, M.pl.what ? `GO TO ${M.pl.what}` : `GO TO Z ${short(M.pl.z)}`), h('span', {}, M.pl.what ? `${M.pl.sub}, Z ${short(M.pl.z)}` : 'the shoulder: drive Z, it stops there'))] : [];
      paintCut(L.ed, side, { id: NAME(st).toLowerCase(), actions: acts, name: `${NAME(st)}${st.mode === MODE.THREAD ? ` ${M.o ? 'outside' : 'inside'}` : ''}`, info: { warn: false }, numbers: M.numbers, bar: runButtons(L, st), more: M.more, settings: settingsOf(L, st),
        foot: [...(say ? [say] : []), h('div.lact', {}, h('button.ltype', { onclick: () => { L.clearSizes(); } }, 'CLEAR', h('span', {}, 'sizes')), big)] });
    },
    scene: (st) => L.cycleScene(st),
    onDim(id) { if (id === 'zpos') L.askGo('z'); else L.typeSize(id); },
    number(id) { const st = L.st, r = roles(st), i = r.indexOf(id); if (i < 0 || st.mode === MODE.CUT && i < 2) return null; return stopNumber(st, i).pull(); },
    line(st) { const M = model(st), t = !ready(st, M) && M.tell; return t && !st.on && !st.done && !st.cl ? { own: { state: 'SET UP', cls: 'idle', line: t, kind: '' } } : null; },
  };
}
