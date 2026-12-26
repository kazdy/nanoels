// CHAMFER: one edge, one cut on the one editor: the Ø at the edge, its Z and the size (a tap types, a pull changes, HERE takes the Ø from the tool), START. The ELS does it with its taper cycle at 45°:
// it starts 1 mm in the air on the same line, so the tool never plunges into the edge.
import { h, numpad } from '../../ui.js';
import { MODE, num, short, dia } from './model.js';
import { main, cap, startCap } from './cycle.js';
import { MAX_DIA, MAX_Z } from '../../threads.js';
import { paintCut } from '../../editor/cut.js';
import { settingsOf } from './settings.js';
import { runButtons, awayCap } from './runbits.js';
import { limitsOf, chuckOf, toolFor, onPart } from './scene.js';
const AIR = 1, key = 'kw-chamfer';

export function chamferPanel(L) {
  const { app } = L; let C = { d: null, z: 0, c: null, out: true }; try { C = { ...C, ...JSON.parse(localStorage.getItem(key)), d: null, c: null, from: false }; } catch { /* first time */ }
  const put = async (o) => {
    C = { ...C, ...o }; try { localStorage.setItem(key, JSON.stringify(C)); } catch { /* sandboxed page */ } L.repaint(); L.draw(); if (C.d === null || !C.c) return;
    const a = C.d - 2 * (C.c + AIR), near = C.out ? Math.max(0, a) : C.d + 2 * (C.c + AIR), back = C.out && a < 0 ? C.c + AIR - C.d / 2 : 0, zr = C.z - AIR + back;      // Ø at the start of the line, in front of the edge
    const s = { mode: MODE.TAPER, cone: 2, aux: C.out, zr, zl: C.z + C.c, passes: Math.max(1, Math.ceil(C.c / 0.5 - 1e-6)), pitch: 0.1, rough: 'along' }; if (C.out) { s.xo = -C.d / 2; s.xi = -near / 2; } else { s.xi = -C.d / 2; s.xo = -near / 2; }
    app.els.setup(s).catch(L.err);
  };
  // the edge that the part has: its front end first, the Ø that is really there
  const edge = () => { const part = L.bar().part, z = part ? part.faceZ() : 0, d = !part ? 0 : C.out ? part.at(z + 0.1) : part.wall(z + 0.1); return d > 0 ? { d: Math.round(d * 1000) / 1000, z } : null; };
  // '' or why there is nothing to cut at this place
  const noEdge = () => { const part = L.bar().part, f = L.bar().z0; if (C.d === null || !part) return ''; if (C.z < f - 0.05) return `Nothing to cut here: the bar starts at Z ${short(f)}. Is that right? Tap BAR`; if (!C.c || !C.out || !part.known || C.z < f + 0.05) return ''; return part.at(C.z - 0.1) >= C.d - 0.02 ? `There is no edge at Z ${short(C.z)}: the bar is Ø${short(part.at(C.z - 0.1))} in front of it too` : ''; };
  const askD = async () => { const v = await numpad({ title: C.out ? 'Ø at the edge' : 'Hole Ø', unit: 'mm', value: C.d ?? '', here: { label: 'IT IS HERE', pos: () => `Ø${num(dia(L.st.x.pos))}` } }); if (v === 'here') put({ d: +dia(L.st.x.pos).toFixed(3), from: false }); else if (v > 0) put({ d: v, from: false }); };
  const askC = async () => { const v = await numpad({ title: 'How big is the chamfer?', unit: 'mm', value: C.c ?? '', check: (q) => (C.d && C.out && q > C.d / 2 ? 'More than the part has' : q > 20 ? 'Use Taper for that' : null) }); if (v > 0) put({ c: v }); };
  const askZ = async () => { const v = await numpad({ title: 'Z of the edge', unit: 'mm', allowNeg: true, value: C.z, hint: '0 = the face of the part', chips: [{ label: '0 = face', value: 0 }], here: { label: 'IT IS HERE', pos: () => `Z ${num(L.st.z.pos)}` } }); if (v === 'here') put({ z: +L.st.z.pos.toFixed(3) }); else if (typeof v === 'number') put({ z: v }); };
  const set = (st) => C.d !== null && C.c > 0 && st.mode === MODE.TAPER;
  const busy = () => L.st && (L.st.on || L.st.paused);
  const pullOf = (k, v, min, max, step = 0.1) => () => (busy() || v === null ? null : { value: v, step, min, max, set: (q) => { put({ [k]: q, ...(k === 'd' ? { from: false } : {}) }); return true; } });
  const model = () => {
    const numbers = [{ k: 'd', label: C.out ? 'edge Ø' : 'hole Ø', value: C.d === null ? null : num(C.d), edit: !busy(), tap: askD, pull: pullOf('d', C.d, 0.1, MAX_DIA) }, { k: 'z', label: 'edge Z', value: num(C.z), edit: !busy(), tap: askZ, pull: pullOf('z', C.z, -MAX_Z, MAX_Z) },
      { k: 'c', label: 'size × 45°', value: C.c ? num(C.c, 2) : null, edit: !busy(), tap: askC, pull: pullOf('c', C.c || null, 0.1, 20, 0.1) }, { k: 'side', label: 'which edge', value: C.out ? 'outside' : 'hole', edit: !busy(), tap: flip }];
    const miss = [C.d === null && (C.out ? 'edge Ø' : 'hole Ø'), !C.c && 'size'].filter(Boolean); return { numbers, miss, tell: miss.length ? `Set ${miss.join(' and ')}` : '' };
  };
  const flip = () => { C.out = !C.out; const e = edge(); put(e ? { ...e, from: true } : { d: null, from: false }); };
  return {
    get value() { return C; }, put, fresh() { C = { ...C, d: null, c: null, from: false }; const e = edge(); if (e) C = { ...C, ...e, from: true }; L.repaint(); L.draw(); },
    line: (st) => (C.c && !st.on && !st.done && noEdge() ? { own: { state: 'SET UP', cls: 'idle', line: noEdge(), kind: 'warn' } } : C.d !== null && C.c || st.alarm || st.estop || st.num && st.num.active || st.on || st.done ? null : { own: { state: 'SET UP', cls: 'idle', line: model().tell, kind: '' } }),
    key: (st) => JSON.stringify([C, noEdge(), st.pitch, st.passes, st.setup, st.sp && st.sp.wait, st.done, st.end, app.active, app.workMaterial, st.away, st.state, st.rpm && Math.round(st.rpm / 25)]),
    paint(side, st) {
      const M = model(), ok = C.d !== null && C.c > 0, ne = ok && noEdge();
      if (ok && st.done === 1) { side.append(h('div.lhead', {}, h('b.secname', {}, 'Chamfer')), h('div.lsay.done', {}, h('b', {}, 'Done.'), h('i', {}, 'Bigger? Choose the size, then START')), h('div.lact', {}, main('NEXT EDGE', 'its Ø, then START', () => app.lathe.openChamfer(), '.two'))); return; }
      // the four usual sizes sit in the row of TOOL AWAY: the column holds a two-line warning as well
      const chips = [0.3, 0.5, 1, 2].map((v) => h('button.cutact.chipn' + (C.c === v ? '.sel' : ''), { 'data-chip': v, onclick: () => put({ c: v }) }, short(v)));
      const say = ne ? h('div.lsay', {}, h('i.warn', {}, ne)) : null;
      const big = !ok ? cap('white', 'SET THE NUMBERS', M.miss.join(', ')) : awayCap(st) || (ne ? main('WHERE IS THE EDGE?', `Z ${short(C.z)}`, askZ) : startCap(st));
      paintCut(L.ed, side, { id: 'chamfer', name: `Chamfer ${C.out ? 'outside' : 'inside'}`, info: { warn: false }, numbers: M.numbers, actions: [], bar: [...chips, ...runButtons(L, st)], more: [], settings: settingsOf(L, { ...st, aux: C.out }),
        foot: [...(say ? [say] : []), h('div.lact', {}, h('button.ltype', { onclick: () => app.lathe.openChamfer() }, 'NEXT', h('span', {}, 'edge')), big)] });
    },
    scene(st) {
      const f0 = L.bar().z0, d = C.d ?? dia(st.x.pos), c = C.c || 0, R = C.out ? d / 2 : d / 2 + Math.max(6, d * 0.35), span = Math.max(6, 5 * (c || 1)), T = app.tool(app.active.tool);
      const s = { ...L.plainScene(st, { bar: 2 * R }), bar: { d: 2 * R, bore: C.out ? 0 : d, z0: f0 }, room: { z0: Math.min(C.z, f0) - 2, z1: Math.max(C.z + span, f0 + 4), r: R }, section: !C.out, limits: limitsOf(st), chuck: chuckOf(st), dims: [{ id: 'd', type: 'dia', z: Math.max(f0, C.z + span * 0.62), r: d / 2, label: C.out ? 'edge Ø' : 'hole Ø', value: C.d === null ? null : num(d), from: !!C.from, state: C.d === null ? 'empty' : 'set' }, { id: 'c', type: 'dia', z: C.z + c / 2, r: C.out ? d / 2 - c / 2 : d / 2 + c / 2, label: 'size × 45°', value: c ? num(c, 2) : null, state: c ? 'set' : 'empty' }, { id: 'z', type: 'z', z: C.z, label: 'edge Z', value: num(C.z), state: 'set' }], tool: { x: st.x.pos, z: st.z.pos, shape: toolFor({ ...st, aux: C.out, mode: MODE.TAPER }, T) } };
      // an edge somewhere in the bar: what stands in front of it is the real part. Only a part that nobody knows is drawn a little clear of the chamfer
      const part = L.bar().part, known = part && (C.out ? part.known : part.wall(C.z + 0.2) > 0), mid = C.z > f0 + 0.05, neck = known ? (C.out ? part.at(C.z - 0.1) : part.wall(C.z - 0.1)) / 2 : C.out ? Math.max(0.5, d / 2 - 2 * c - Math.max(1, 0.06 * d)) : Math.min(R - 0.5, d / 2 + 2 * c + Math.max(1, 0.06 * d));
      s.model = null; if (part && (known || part.touched)) { s.bar = { ...s.bar, d: Math.max(2 * R, part.known ? part.max(f0, C.z + span) : 0) }; s.room.r = s.bar.d / 2; onPart(s, part, C.out ? 0 : d / 2); } else if (mid) s.model = { zMin: f0 - 1000, len: 1e6, rev: `${f0},${C.z},${neck},${R},${C.out}`, rAt: (z) => (z < f0 - 1e-9 ? 0 : C.out && z < C.z ? neck : R), boreAt: (z) => (z < f0 - 1e-9 || C.out ? 0 : z < C.z ? neck : d / 2) };
      if (c) { const near = C.out ? d / 2 - c : d / 2 + c, front = mid && !known ? [{ z: f0, r: neck }, { z: C.z, r: neck }] : [], end = [{ z: C.z, r: near }, { z: C.z + c, r: d / 2 }]; if (C.out) s.final = [...front, ...end, { z: C.z + c + 0.01, r: d / 2 }]; else s.finalIn = [...front, ...end]; } if (st.done) s.final = s.finalIn = null; if (!st.done) s.lens = { z: C.z + c / 2, r: C.out ? d / 2 - c / 2 : d / 2 + c / 2, mm: c, px: 56 };
      return s;
    },
    onDim: (id) => ({ d: askD, c: askC, z: askZ }[id]()),
    number: (id) => model().numbers.find((q) => q.k === id && id !== 'side')?.pull?.() ?? null,
  };
}
