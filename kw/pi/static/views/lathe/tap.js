// TAP / DIE (mode 13 of the ELS): the chuck turns forward and a little back, the operator follows with the tailstock. X and Z stand.
// The ELS knows the pitch, the hand, the turns and the length; whether it is a tap or a die and which Ø comes from the tailstock tool.
// wayPanel = the Thread tab begins with two pictures: with a tool, or with a tap or a die.
import { h, numpad, toast } from '../../ui.js';
import { METRIC } from '../../threads.js';
import { MODE, num, short, stopOf, KEYS, pickOf, tapLine } from './model.js';
import { main, cap } from './cycle.js';
import { pickMaterial } from './pickers.js';
import { paintCut } from '../../editor/cut.js';
import { chuckOf } from './scene.js';
import { toolIcon } from '../../tooldraw.js';
import { editor } from '../../editor/editor.js';
import { pickThreadTool } from '../threadpick.js';
import { TAP_RPM, isTapDie, tapTool, tapRpm, labelOf, drillFor, barFor, turnsFor } from '../../tapdie.js';

const KEY = 'kw-tap', same = (a, b) => Math.abs(a - b) < 2e-3, t2 = (v) => short(Math.round(v * 100) / 100, 2);
const RPM_FOR = [['steel', { iso: 'P' }], ['stainless', { iso: 'M' }], ['aluminium', { iso: 'N' }]];

export function tapPanel(L) {
  const { app } = L; let T = { kind: 'tap', d: 8, pitch: 1.25, left: false }, deep = 0, wasOn = false; try { T = { ...T, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* first time */ }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(T)); } catch { /* sandboxed page */ } };
  const set = (o) => app.els.setup({ ...(L.st && L.st.mode === MODE.TAP ? {} : { mode: MODE.TAP }), ...o }).catch(L.err), mat = () => app.material(app.workMaterial);
  // what is in the tailstock and what the ELS is set to, as one thing. The ELS is right about the pitch.
  function now(st) {
    const p = Math.abs(st.pitch) || 0, own = app.tool(app.active.tail), k = pickOf(st), left = st.tap ? !!st.tap.left : st.pitch < 0;
    if (isTapDie(own) && (!p || same(own.pitch, p)) && (!k || same(k.dia, own.d))) return { known: p > 0, tool: own, kind: own.kind, d: own.d, pitch: p || own.pitch, left };
    if (p && k && !(same(T.pitch, p) && same(T.d, k.dia))) return { known: true, tool: null, kind: T.kind, d: k.dia, pitch: p, left };
    return { known: p > 0, tool: null, kind: T.kind, d: T.d, pitch: p || T.pitch, left, odd: p > 0 && !same(T.pitch, p) };
  }
  const shape = (q) => q.tool || tapTool(q.kind, q.d, q.pitch, { left: q.left }), name = (q) => `${q.kind === 'die' ? 'Die' : 'Tap'} ${labelOf(q.d, q.pitch)}`;
  async function use(q) {
    T = { kind: q.kind, d: q.d, pitch: q.pitch, left: !!q.left }; store(); deep = 0;
    const own = app.tools.find((t) => t.kind === q.kind && same(t.d, q.d) && same(t.pitch || 0, q.pitch) && !!t.left === !!q.left); await app.setActive({ tail: own ? own.id : null });
    const k = METRIC.find((m) => same(m.dia, q.d) && same(m.pitch, q.pitch)); await set({ pitch: q.left ? -q.pitch : q.pitch, ...(k ? { pick: k.i } : {}), tapRpm: tapRpm(q.d, mat()) }); L.repaint(); L.draw();
  }
  const pick = async () => { const st = L.st, q = await pickThreadTool(app, now(st), { kinds: true }); if (q && L.sameJob(st)) await use(q); };
  // the tap or the die that stands in the tailstock already is the one, when nothing else is chosen yet
  const enter = async () => { const own = app.tool(app.active.tail); if (isTapDie(own) && L.st.mode === MODE.TAP && !L.st.pitch) await use({ kind: own.kind, d: own.d, pitch: own.pitch || 1.25, left: !!own.left }); };

  const ask = async (o, key, f = (v) => v) => { const st = L.st, v = await numpad(o); if (v !== null && L.sameJob(st)) set({ [key]: v === 'clear' ? 0 : f(v) }); };
  const askFwd = () => ask({ title: 'How many turns forward?', unit: 'turns', value: t2(L.st.tap.fwd), chips: [1, 1.5, 2, 3, 5], hint: 'then a little back to break the chip', check: (v) => (v < 0.25 || v > 20 ? 'From 0.25 to 20 turns' : v <= L.st.tap.back ? `More than ${t2(L.st.tap.back)}, the turns back` : null) }, 'tapFwd');
  const askBack = () => ask({ title: 'How many turns back?', unit: 'turns', value: t2(L.st.tap.back), chips: [{ label: 'none', value: 0 }, 0.25, 0.5, 1], hint: 'none: for brass, cast iron and thin parts', check: (v) => (v >= L.st.tap.fwd ? `Less than ${t2(L.st.tap.fwd)}, the turns forward` : v > 10 ? '10 turns at most' : null) }, 'tapBack');
  const askRpm = () => { const q = now(L.st), m = mat(); ask({ title: 'How fast?', unit: 'rpm', int: true, value: String(L.st.tap.rpm), chips: m ? [{ label: `${m.name.split(' ')[0]}: ${tapRpm(q.d, m)}`, value: tapRpm(q.d, m) }] : RPM_FOR.map(([l, k]) => ({ label: `${l} ${tapRpm(q.d, k)}`, value: tapRpm(q.d, k) })), hint: 'slow, with oil. SPEED on the panel changes it on the way', check: (v) => (v < TAP_RPM[0] || v > TAP_RPM[1] ? `From ${TAP_RPM[0]} to ${TAP_RPM[1]} rpm for taps and dies` : null) }, 'tapRpm'); };
  const askLen = () => { const q = now(L.st), t = L.st.tap; if (!q.known) { pick(); return; } ask({ title: q.kind === 'die' ? 'How long is the thread?' : 'How deep is the thread?', unit: 'mm', value: t.len ?? '', chips: [1, 1.5, 2].map((n) => ({ label: `${n} × Ø`, value: n * q.d })), clearLabel: t.len == null ? '' : 'No length', hint: 'then it backs out by itself. Counted from START', check: (v) => (v > 0 && (v < q.pitch || v > 200 * q.pitch) ? `From ${short(q.pitch)} to ${short(200 * q.pitch)} mm` : null) }, 'tapLen'); };
  const out = () => app.els.code(295).catch(L.err);

  const inside = (st) => st.tap && st.tap.at > 0.3;                    // stopped while the tap is still in the thread
  function hint(st, q) {
    const t = st.tap, want = tapRpm(q.d, mat()), tl = shape(q);
    if (q.odd) return 'Which Ø? Pick the tap or the die';
    if (t.rpm > want * 1.4) return `${t.rpm} rpm is fast here: about ${want}`;
    if (q.kind === 'tap' && q.tool && t.len > tl.len) return `This tap has ${short(tl.len)} mm of thread`;
    if (t.len == null) return 'No length: it turns until you press BACK OUT';
    return '';
  }
  // two small pictures side by side, the way to the other method
  const wayTile = (to) => { const cv = h('canvas'); requestAnimationFrame(() => toolIcon(cv, to === 'tap' ? { slot: 'tail', kind: 'die', d: 8, pitch: 1.25, od: 25, h: 9 } : { kind: 'thread', insert: '16ER AG60' }, { pad: 3 })); return h('button.lt.pic', { 'data-k': 'way', onclick: () => L.way(to) }, cv, h('div', {}, h('span', {}, 'or cut it'), h('em', {}, to === 'tap' ? 'tap or die' : 'with a tool'))); };

  // ---------------------------------------------------------------- while it turns; also used by a program at G84.1
  function paintRun(side, st, prog = null) {               // prog = { kind, d, pitch, z }: a program does it
    const t = st.tap, hold = t.phase === 'hold', go = hold ? t.go || 'in' : t.phase, n = h('b', {}), of = h('span', {}), dep = h('b', {}), sp = h('b', {});
    side.append(h('div.tapnow', {}, n, of), h('div.tapphase', {}, [['in', 'IN'], ['back', 'BACK'], ['out', 'OUT']].map(([k, l]) => h('div' + (k === go ? hold ? '.held' : '.on' : ''), {}, l))),
      h('div.lrows.tight', {}, h('div.lr', {}, h('span', {}, (prog || now(st)).kind === 'die' ? 'thread so far' : 'depth now'), dep), hold ? null : h('div.lr', {}, h('span', {}, 'speed'), sp)));
    L.live((s) => { const k = s.tap; if (!k) return; n.textContent = num(k.at, 1); const tn = prog ? prog.turns : k.turns; of.textContent = tn != null ? `of ${t2(tn)} turns` : 'turns'; const z = Math.max(0, k.at) * (prog ? prog.pitch : Math.abs(s.pitch)), all = prog ? prog.z : k.len; dep.textContent = all != null ? `${num(z, 1)} of ${short(all, 1)}` : num(z, 1); sp.textContent = `${s.rpm} rpm`; });
    const b = h('button.tapout' + (hold ? '.primary' : ''), { onclick: out }, h('b', {}, 'BACK OUT'), h('span', {}, 'turns it out again'));
    if (hold) {
      side.append(h('div.lpause', {}, h('b', {}, t.stuck ? 'The spindle does not turn' : st.reset ? 'The machine is off' : 'Paused'), h('span', {}, t.stuck ? 'Is it stuck? BACK OUT turns it back' : st.reset ? 'press RESET first' : go === 'out' ? 'it was on the way out' : 'START goes on, or take it out')),
        h('div.lact', {}, go === 'out' ? null : b, cap(st.reset ? 'white' : 'green', st.reset ? 'RESET' : 'START', st.reset ? 'on the panel' : 'goes on')));
    } else side.append(h('div.sp'), go === 'out' ? h('div.lsay.done', {}, h('b', {}, 'Coming out'), h('i', {}, 'Follow it back with the tailstock')) : h('div.lact', {}, b));
  }

  const P = {
    get T() { return T; }, use, enter, wayTile, now, name, paintRun,
    empty: (st) => st.mode === MODE.TAP && !st.pitch, reset() { deep = 0; },
    async clear() { deep = 0; const len = L.st.tap && L.st.tap.len; await set({ tapLen: 0 }); toast('The length is cleared. The thread stays', 'info', 5000, len ? { label: 'UNDO', fn: () => set({ tapLen: len }) } : null); },
    track(st) { const t = st.tap; if (st.on && !wasOn && t && t.at < 0.5) deep = 0; wasOn = !!st.on; if (!t || !st.on && !st.paused) return; deep = Math.max(deep, t.at); const q = now(st), P = app.points; if (st.mode === MODE.TAP && q.known && deep > 0.3 && P) P.part.tapped({ kind: q.kind, d: q.d, p: q.pitch, left: q.left, z: deep * q.pitch, drill: q.kind === 'die' ? barFor(q.d, q.pitch) : drillFor(q.d, q.pitch) }); },
    get deep() { return deep; },
    key: (st) => { const t = st.tap || {}; return JSON.stringify([st.on, st.paused, st.reset, t.fwd, t.back, t.rpm, t.len, t.phase, t.go, t.stuck, t.ask, t.left, st.pitch, st.pick, st.end, inside(st), st.sp && st.sp.auto, app.active, app.workMaterial, T]); },
    paint(side, st) {
      const t = st.tap; if (!t) return; if (st.on || st.paused) { paintRun(side, st); return; } const q = now(st), m = mat(), w = q.known ? hint(st, q) : '', stuck = q.known && inside(st) && !t.ask;
      // the same column as every cut: the numbers, one row, the settings, the foot
      const N = (k, label, value, tap, sub) => ({ k, label, value, sub, edit: true, tap });
      const numbers = [N('tapdie', q.kind === 'die' ? 'die' : 'tap', q.known ? `${labelOf(q.d, q.pitch)}${q.left ? ' left' : ''}` : null, pick), N('tlen', q.kind === 'die' ? 'thread length' : 'thread depth', t.len == null ? 'open' : short(t.len), askLen), N('fwd', 'turns forward', t2(t.fwd), askFwd), N('back', 'turns back', t.back > 0 ? t2(t.back) : 'none', askBack)];
      const settings = { material: { value: m ? m.name.split(' ')[0] : 'choose', sub: m ? '' : 'for the speed', warn: !m, word: true, tap: () => pickMaterial(L) }, feed: { label: 'pitch', value: q.known ? short(q.pitch, 3) : '—', sub: 'mm per turn' }, speed: { value: `${t.rpm} rpm`, sub: `about ${tapRpm(q.d, m)}`, warn: t.rpm > tapRpm(q.d, m) * 1.4, tap: askRpm } };
      const out2 = h('button.tapout.primary', { onclick: out }, h('b', {}, 'BACK OUT'), h('span', {}, stuck ? 'asks first' : 'turns the chuck now'));
      const say = !q.known ? h('div.lsay', {}, h('i', {}, 'Which tap or die? It gives the pitch, the speed and the drill')) : stuck ? h('div.lsay', {}, h('i.warn', {}, `Stopped ${num(t.at, 1)} turns in the thread`)) : h('div.lsay', {}, h('b', {}, q.kind === 'die' ? `Bar Ø${barFor(q.d, q.pitch)}` : `Drill Ø${drillFor(q.d, q.pitch)}`), w ? h('i.warn', {}, w) : h('i', {}, 'chamfer, oil, clamp open'));
      const big = !q.known ? main('PICK THE THREAD', 'M3 to M12', pick, '.two') : stuck ? out2 : st.sp && st.sp.auto === false ? cap('white', 'SPINDLE to ELS', 'then START') : st.reset ? cap('white', 'RESET on the panel', 'once, then START') : cap('green', t.ask ? 'START turns the chuck' : 'START on the panel', t.ask === 'out' ? 'backwards' : t.ask ? `${t2(t.fwd)} forward, ${t.back > 0 ? `${t2(t.back)} back` : 'not back'}` : 'asks first');
      paintCut(L.ed, side, { id: 'tap', name: q.known ? name(q) : 'Tap or die', info: { warn: false }, numbers, bar: [h('button.cutact', { 'data-k': 'way', onclick: () => L.way('tool') }, 'CUT WITH A TOOL')], more: [], settings,
        foot: [say, h('div.lact', {}, inside(st) || t.ask === 'out' ? (stuck ? null : out2) : null, big)] });
    },
    strip(st) { const t = st.tap || {}, f = t.turns ? Math.max(0, Math.min(1, t.phase === 'out' || t.go === 'out' ? 1 : t.at / t.turns)) : 0, q = now(st); return { text: name(q), n: t.turns ? 1 : 0, i: 0, f }; },
    line: (st) => ({ own: tapLine(st, now(st)) }),
    // the hole with the tap in it, or the bar with the die on it, cut open; the thread is there as far as it has been cut
    scene(st) {
      const q = now(st), t = st.tap || {}, tl = shape(q), die = q.kind === 'die', p = q.pitch, run = st.on || st.paused, at = t.at || 0, len = t.len ?? null, want = len ?? Math.max(1.5 * q.d, 8), bore = drillFor(q.d, p) / 2, bar = barFor(q.d, p) / 2, in2 = inside(st), done = st.end === 'done' && !run && deep > 0.3;
      const R = die ? bar : Math.max(0.95 * q.d, q.d / 2 + 5), hole = want + Math.max(3, 0.6 * q.d), z1 = run || in2 ? Math.max(0, deep, at) * p : done ? deep * p : want, zt = run || in2 ? at * p : -0.45 * q.d - 2, wide = die ? tl.od / 2 + 5 : R;
      const model = die ? null : { rAt: (z) => (z >= 0 ? R : 0), boreAt: (z) => (z < 0 ? 0 : z <= hole ? bore : z < hole + 0.6 * bore ? bore * (1 - (z - hole) / (0.6 * bore)) : 0), rev: q.d * 1000 + hole, zMin: -1, len: hole + 60 };
      const D = [{ id: 'thread', type: 'dia', z: want * 0.72, r: q.d / 2, label: 'thread', value: q.known ? `${labelOf(q.d, p)}${q.left ? ' L' : ''}` : null, state: run ? 'read' : q.known ? 'set' : 'empty', none: 'choose' }, q.known && { id: 'prep', type: 'dia', z: want * 0.25, r: die ? bar : bore, label: die ? 'bar Ø' : 'drill Ø', value: die ? num(2 * bar, 1) : num(2 * bore, 1), state: 'read' },
        { id: 'len', type: 'z', z: want, label: die ? 'length' : 'depth', none: 'open', value: len === null ? null : num(len, 1), state: run ? 'read' : len === null ? 'empty' : 'set' }].filter(Boolean);
      if (run || in2) D.push({ id: 'now', type: 'z', z: Math.max(0, at) * p, label: 'now', value: num(Math.max(0, at) * p, 1), state: 'read', live: true });
      return { noTool: true, bar: { d: 2 * R }, model, final: null, finalIn: null, threads: q.known && z1 > 0.05 ? [{ z0: 0, z1: Math.max(z1, 0.1), d: q.d, root: q.d - (die ? 1.2269 : 1.0825) * p, pitch: p, inside: !die, left: q.left, depth: 1 }] : null, path: null, pass: null, upto: null, finish: 0, guide: null, marks: null, lens: null, title: '', time: '', view: 'side', section: !die, points: null, chuck: chuckOf(st), limits: null, rays: null, tint: null, icons: null,
        room: { z0: -Math.max(14, die ? 34 : 1.6 * q.d + 16), z1: hole + 4, r: wide }, dims: D, tool: null, tailstock: { ...tl, z: zt } };
    },
    onDim: (id) => (L.st.on || L.st.paused ? null : id === 'len' ? askLen() : id === 'thread' ? pick() : null),
  };
  return P;
}

export function wayPanel(L) {
  // the same bar twice: once with the thread tool beside it, once with the tap in front of it
  const card = (to, title, sub, scenes) => { const box = h('div.waypics', {}); requestAnimationFrame(() => { for (const s of scenes) { const w = h('div'); box.append(w); requestAnimationFrame(() => editor(w, { look: true, still: true }).set({ scales: false, zeroMark: false, dims: [], chuck: null, ...s })); } }); return h('button.waycard', { 'data-way': to, onclick: () => L.way(to) }, box, h('b', {}, title), h('span', {}, sub)); };
  const thr = (o) => ({ z0: 0, z1: 13, d: 10, root: 8.1, pitch: 1.5, inside: false, depth: 1, ...o });
  return {
    key: (st) => `way${st.mode}${app(L).theme}`,
    paint(side) {
      side.append(card('tool', 'Cut with a tool', 'Every size and length. The ELS makes many light passes', [{ bar: { d: 10 }, threads: [thr({ z1: 16 })], room: { z0: -5, z1: 19, r: 5 }, tool: { x: -4.4, z: 7, shape: { kind: 'thread', insert: '16ER AG60' } } }]),
        card('tap', 'Tap or die', 'M3 to M12 from the tailstock. The chuck turns, you follow by hand', [{ noTool: true, section: true, bar: { d: 17 }, model: { rAt: (z) => (z >= 0 ? 8.5 : 0), boreAt: (z) => (z < 0 ? 0 : z < 20 ? 4.25 : 0), rev: 1, zMin: -1, len: 60 }, threads: [thr({ z1: 9, root: 8.5, inside: true })], room: { z0: -10, z1: 21, r: 9 }, tailstock: { slot: 'tail', kind: 'tap', d: 10, pitch: 1.5, len: 60, out: 70, z: 9 } }, { noTool: true, bar: { d: 9.8 }, threads: [thr({ z1: 11 })], room: { z0: -12, z1: 20, r: 19 }, tailstock: { ...tapTool('die', 10, 1.5), z: 11 } }]));
    },
    scene: () => null,
    line: () => ({ own: { state: 'SET UP', cls: 'idle', line: 'How do you want to cut the thread?', kind: '' } }),
  };
}
const app = (L) => L.app; void KEYS; void stopOf; void toast;
