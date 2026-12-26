// TAPER: one cut on the one editor. The tab only says what a taper is: four numbers (small end Ø, big end Ø, length, angle; three given, the fourth is calc),
// where it starts and the bar. The column, the numbers, the settings and the sizes on the drawing are made by editor/ (cut.js, taper.js, setup.js).
// The screen keeps the numbers (S); the ELS gets what it can keep: the angle, the Ø at the start, and the far Ø or the end Z.
import { h, numpad } from '../../ui.js';
import { MAX_DIA, MAX_Z } from '../../threads.js';
import { MODE, SIDE, num, short, dia, stopOf, roles, outside, jobStep, cycleMinutes, minutes, taperName, LONG } from './model.js';
import { blank, edit, followOf, solve, fit, pullable, given, NAMES, ratioOfDeg, deg, dimsOf } from '../../editor/taper.js';
import { paintCut } from '../../editor/cut.js';
import { fromChip } from '../../editor/sizes.js';
import { advice, pickTaper, sameAngle, pickRough, pickFinish } from './pickers.js';
import { cap, main, hint, startCap } from './cycle.js';
import { settingsOf } from './settings.js';
import { runButtons, awayCap } from './runbits.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
export function taperPanel(L) {
  const { app } = L; let S = blank(), seen = null, busy = false, queued = false, zsPushed = null, closed = null;
  const keys = (st) => { const r = roles(st); return { zs: r[0], ze: r[1], bar: r[2], near: r[3] }; };
  // what the ELS holds of the numbers: the angle, the Ø at the start, the far Ø (the end Z follows) or the end Z. The start Z and the bar Ø are not numbers of the taper
  const sigOf = (st) => { const K = keys(st), thick = st.thick ?? null; return JSON.stringify([outside(st), st.ratioSet === false ? null : st.cone, thick, stopOf(st, K.near), stopOf(st, K.ze), thick === null && stopOf(st, K.ze) !== null ? stopOf(st, K.zs) : 0]); };
  function read(st) {
    const K = keys(st), zs = stopOf(st, K.zs), ze = stopOf(st, K.ze), xe = stopOf(st, K.near), v = { near: xe === null ? null : r3(dia(xe)), far: null, len: null, ratio: st.ratioSet === false ? null : st.cone };
    if (st.thick != null) v.far = st.thick; else if (zs !== null && ze !== null) v.len = r3(ze - zs); return v;
  }
  const adopt = (st) => { seen = sigOf(st); S = solve({ ...blank(), v: read(st), age: S.age, tick: S.tick, calc: S.calc }, outside(st)); };
  const ctx = (st) => {
    const K = keys(st), xs = stopOf(st, K.bar), zs = stopOf(st, K.zs), lim = st.lim && st.lim.ok !== false && Number.isFinite(st.lim.chuck) ? st.lim.chuck : null, bar = xs !== null ? dia(xs) : L.bar().d || 0;
    return { K, zs, bar, room: lim !== null && zs !== null ? lim - zs : null };
  };
  const problem = (st) => { const c = ctx(st); return S.bad || fit(S, outside(st), c); };

  // ---------------------------------------------------------------- to the ELS
  const wait = async (st0, want) => { await L.until((s) => want(s), 800); seen = sigOf(L.st); };
  async function push() {
    if (busy) { queued = true; return; } busy = true;
    try {
      do {
        queued = false; const st = L.st; if (!st || st.on || st.paused) break; const { K, zs } = ctx(st), o = outside(st), v = S.v, E = app.els, bad = problem(st), full = given(S).length === 4;
        if (v.ratio !== null) await E.setup({ mode: MODE.TAPER, aux: o, cone: v.ratio, passes: st.passes });
        if (v.near !== null) await E.stopSet(SIDE[K.near][0], SIDE[K.near][1], -v.near / 2);
        const [za, zb] = SIDE[K.ze];
        if (bad) { if (stopOf(L.st, K.ze) !== null || L.st.thick != null) await E.stopSet(za, zb, null); }      // the ELS must not keep a cut that does not fit: START has nothing to run
        else if (full && S.calc !== 'far') await E.setup({ thick: v.far, aux: o, passes: L.st.passes });
        else if (v.len !== null && zs !== null) await E.stopSet(za, zb, zs + v.len);
        zsPushed = zs; await wait(st, (s) => (v.near === null || stopOf(s, K.near) !== null) && (bad || !full && v.len === null || stopOf(s, K.ze) !== null || s.thick != null));
      } while (queued);
    } catch (e) { L.err(e); seen = null; } finally { busy = false; if (L.shown) L.repaint(); }
  }
  const change = (k, x) => { S = edit(S, k, x, outside(L.st)); push(); L.repaint(); L.draw(); };
  const follow = (k) => { S = followOf(S, k, outside(L.st)); push(); L.repaint(); L.draw(); };
  function sync(st) {
    if (busy) return; const sig = sigOf(st); if (sig !== seen) { adopt(st); return; }
    const zs = stopOf(st, keys(st).zs); if (zs !== zsPushed && given(S).length && !st.on) { zsPushed = zs; if (zs !== null) push(); }      // the start Z came after the numbers
  }

  // ---------------------------------------------------------------- numbers: a tap types, a pull changes
  const spec = (st, k) => {
    const o = outside(st), N = NAMES(o), { bar } = ctx(st), here = () => `Ø${num(dia(L.st.x.pos))}`;
    if (k === 'len') return { title: 'How long is the taper?', unit: 'mm', hint: 'from the start Z along the part', min: 0.1, max: MAX_Z, step: 0.1, check: (q) => (q > 0.01 && q <= MAX_Z ? null : `Between 0.01 and ${MAX_Z}`) };
    return { title: N[k], unit: 'mm', hint: k === 'far' ? 'the length follows from the angle' : 'the Ø at the start Z', min: 0.1, max: MAX_DIA, step: 0.1, check: (q) => (q > 0 && q <= MAX_DIA ? null : `Between 0 and ${MAX_DIA}`), here: { label: 'SET HERE', pos: here }, chips: k === 'far' && bar > 0 ? [{ label: `${o ? 'up to the bar' : 'down to the hole'}, Ø${short(bar)}`, value: bar }] : [] };
  };
  const type = async (k) => {
    const st = L.st; if (!st || st.on || st.paused) return;
    if (k === 'ratio') { pickTaper(L, async (cone, o) => { if (o !== outside(L.st)) { await app.els.setup({ mode: MODE.TAPER, aux: o, cone }).catch(L.err); return; } change('ratio', cone); }); return; }
    const sp = spec(st, k), cur = S.v[k]; let v = await numpad({ title: sp.title, unit: sp.unit, value: cur === null ? '' : short(cur), hint: sp.hint, chips: sp.chips || [], check: sp.check, here: sp.here || null }); if (v === null || v === undefined) return;
    if (v === 'here') v = r3(dia(L.st.x.pos)); if (typeof v === 'number' && Number.isFinite(v) && L.sameJob(st)) change(k, v);
  };
  const pull = (k) => () => {
    const st = L.st; if (!st || st.on || st.paused || !pullable(S, k)) return null;
    if (k === 'ratio') return { value: r3(deg(S.v.ratio)), step: 0.1, min: 0.1, max: 80, set: (v) => { change('ratio', ratioOfDeg(v)); return true; } };
    const sp = spec(st, k); return { value: S.v[k], step: sp.step, min: sp.min, max: sp.max, set: (v) => { change(k, v); return true; } };
  };
  // the start Z and the bar are stops of the ELS: the same tap (type, here, from the part) and a pull
  const stopNumber = (st, k, label, f) => {
    const v = stopOf(st, k), val = v === null ? null : f(v); let lastSet = null;
    return { k, label, value: val === null ? null : num(val), edit: true, tap: () => L.typeSize(k), pull: () => (st.on || st.paused || val === null ? null : { value: val, step: 0.1, min: k[0] === 'z' ? -MAX_Z : 0.1, max: k[0] === 'z' ? MAX_Z : MAX_DIA, set: (q) => { lastSet = q; L.set(k, k[0] === 'x' ? -q / 2 : q); return true; } }) };
  };

  // ---------------------------------------------------------------- what the column says
  function model(st) {
    const o = outside(st), N = NAMES(o), K = keys(st), c = ctx(st), bad = problem(st), all = given(S).length === 4 && !S.bad, t = L.bar().part && L.bar().part.taper(!o);
    const numTile = (k) => ({ k, label: N[k], value: S.v[k] === null ? null : k === 'ratio' ? `${num(deg(S.v[k]))}°` : num(S.v[k]), sub: k === 'ratio' && S.v.ratio !== null ? taperName(S.v.ratio) : '', calc: S.calc === k && all, edit: !st.on && !st.paused, tap: () => type(k), pull: pull(k), make: all && S.calc !== k && !st.on ? () => follow(k) : null });
    const numbers = ['near', 'far', 'len', 'ratio'].map(numTile), ask = [K.zs, K.bar].filter((k) => stopOf(st, k) === null), tail = [stopNumber(st, K.zs, 'start Z', (v) => v), stopNumber(st, K.bar, o ? 'bar Ø' : 'hole Ø', dia)];
    const tell = S.bad ? S.bad : bad ? bad : given(S).length < 3 ? `give ${3 - given(S).length} more number${given(S).length === 2 ? '' : 's'}, the fourth follows` : ask.length ? `Set the ${ask.length === 2 ? 'start Z and the bar Ø' : ask[0] === K.zs ? 'start Z' : o ? 'bar Ø' : 'hole Ø'}` : '';
    const more = [...(ask.length ? [] : tail), ...(st.rough ? [{ k: 'rough', label: 'cut from', value: st.rough === 'steps' ? 'a bar' : 'roughed', edit: true, tap: () => pickRough(L) }] : []), { k: 'last', label: 'last pass', value: st.finish > 0 ? `Ø ${short(2 * st.finish)}` : 'none', edit: true, tap: () => pickFinish(L) },
      { k: 'side', label: 'taper on', value: o ? 'outside' : 'inside', edit: true, tap: () => app.els.setup({ mode: MODE.TAPER, aux: !o, ...(S.v.ratio !== null ? { cone: S.v.ratio } : {}) }).catch(L.err) }];
    return { o, K, c, bad, all, t, ask, numbers: [...numbers, ...(ask.length ? tail.filter((q) => stopOf(st, q.k) === null) : [])], more, tell };
  }
  const dataOf = (st, M) => ({ S: { v: S.v, calc: S.calc, bad: S.bad }, tell: M.tell, o: M.o, on: !!(st.on || st.paused), t: M.t ? [M.t.n, M.t.d0, M.t.d1] : null, sel: [stopOf(st, M.K.zs), stopOf(st, M.K.bar)], done: st.done, take: st.take, deep: st.deep && [st.deep.need, st.deep.peck, st.deep.once, st.deep.limit, st.deep.ask], wait: st.sp && st.sp.wait, setup: st.setup, end: st.end, finish: st.finish, rough: st.rough, passes: st.passes, pitch: st.pitch, rpm: Math.round((st.rpm || 0) / 25), away: st.away, state: st.state, a: app.active, mat: app.workMaterial, plan: (L.auto.plan(st) || {}).doc, no: L.noMetal(st), hint: hint(L, st), fit: M.c.room, lim: st.lim && st.lim.ok, ready: jobStep(st) === null });

  return {
    key(st) { sync(st); return JSON.stringify(dataOf(st, model(st))); },
    paint(side, st) {
      const M = model(st), P = L.panels.cycle;
      if (!jobStep(st) && st.done > 0 && !M.bad) { side.append(h('div.lhead', {}, h('b.secname', {}, 'Taper'))); P.done(side, st); return; }
      // the one message of the column is the top line (line(st)); the button says the reason in two words, the rest of the column only shows numbers
      const no = L.noMetal(st), w = no || (jobStep(st) && M.tell ? '' : hint(L, st)), ti = cycleMinutes(st, st.rpm || (advice(app, st) || {}).rpm), stopped = ['stopped', 'estop', 'error'].includes(st.end), ready = jobStep(st) === null && M.all && !M.bad, long = ready && !no && ti > LONG;
      const say = ti && !no && ready || w || stopped && ready ? h('div.lsay', {}, h('b.time', {}, ti && !no && ready ? minutes(ti) : ''), stopped && !no && ready ? h('i.warn', {}, 'Stopped. All passes begin again') : long ? h('i.warn', {}, 'Long: deeper pass or bigger feed') : w ? h('i.warn', {}, w) : null) : null;
      const why = S.bad ? 'check the numbers' : M.bad ? (/fit|more than/.test(M.bad) ? 'does not fit' : 'check the numbers') : given(S).length < 3 ? `${3 - given(S).length} more` : M.ask.length ? (M.ask.length === 2 ? 'start Z, bar Ø' : 'start Z or bar Ø') : '';
      const big = ready ? awayCap(st) || (no ? main('CHANGE THE END Ø', `Ø${short(S.v.near)}`, () => type('near')) : P.deepButton(st) || startCap(st, L)) : cap('white', 'SET THE NUMBERS', why);
      const acts = [], same = M.t ? [h('button.cutact.same', { 'data-k': 'same', onclick: () => sameAngle(L) }, 'SAME ANGLE', h('span', {}, `1 : ${short(M.t.n, 2)}`))] : [];
      paintCut(L.ed, side, { id: 'taper', name: `Taper ${M.o ? 'outside' : 'inside'}`, info: { warn: !!(M.bad || S.bad) }, numbers: M.numbers, actions: acts, bar: [...same, ...runButtons(L, st)], more: M.more, settings: settingsOf(L, st),
        foot: [...(say ? [say] : []), h('div.lact', {}, h('button.ltype', { onclick: () => { L.clearSizes(); } }, 'CLEAR', h('span', {}, 'sizes')), big)] });
    },
    scene(st) {
      const M = model(st), s = L.cycleScene(st), c = M.c, f0 = L.bar().z0, R = (s.room && s.room.r) || 10;
      s.dims = dimsOf(S, M.o, { zs: c.zs, f0, bar: c.bar, R, keys: { zs: M.K.zs, bar: M.K.bar }, lock: !!(st.on || st.paused) });
      if (M.bad && s.final) s.final = s.finalIn = null; return s;
    },
    onDim(id) { const st = L.st; if (['near', 'far', 'len', 'ratio'].includes(id)) type(id); else L.typeSize(id); },
    number(id) { const st = L.st; if (['near', 'far', 'len', 'ratio'].includes(id)) return pull(id)(); const K = keys(st), v = stopOf(st, id); if (id !== K.zs && id !== K.bar) return null; return stopNumber(st, id, '', id === K.zs ? (q) => q : dia).pull(); },
    line(st) { const M = model(st), t = M.bad || M.tell; return t && !st.on && !st.done && !st.cl ? { own: { state: 'SET UP', cls: 'idle', line: t[0].toUpperCase() + t.slice(1), kind: M.bad ? 'warn' : undefined } } : null; },
    reset() { S = blank(); seen = null; },
  };
}
