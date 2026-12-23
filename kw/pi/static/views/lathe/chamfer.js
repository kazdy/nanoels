// CHAMFER: one edge, one number. Touch the Ø next to the edge, choose the size, START. The ELS does it with its taper cycle at 45°:
// it starts 1 mm in the air on the same line, so the tool never plunges into the edge.
import { h, numpad } from '../../ui.js';
import { MODE, num, short, dia } from './model.js';
import { tile, main, startCap, toolTiles } from './cycle.js';
import { pickFeed } from './pickers.js';
import { limitsOf, chuckOf, toolFor } from './scene.js';
const AIR = 1, key = 'kw-chamfer';

export function chamferPanel(L) {
  const { app } = L; let C = { d: null, z: 0, c: null, out: true }; try { C = { ...C, ...JSON.parse(localStorage.getItem(key)), d: null, c: null }; } catch { /* first time */ }
  const put = async (o) => {
    C = { ...C, ...o }; try { localStorage.setItem(key, JSON.stringify(C)); } catch { /* sandboxed page */ } L.repaint(); L.draw(); if (C.d === null || !C.c) return;
    const a = C.d - 2 * (C.c + AIR), near = C.out ? Math.max(0, a) : C.d + 2 * (C.c + AIR), back = C.out && a < 0 ? C.c + AIR - C.d / 2 : 0, zr = C.z - AIR + back;      // Ø at the start of the line, in front of the edge
    const s = { mode: MODE.TAPER, cone: 2, aux: C.out, zr, zl: C.z + C.c, passes: Math.max(1, Math.ceil(C.c / 0.5 - 1e-6)), pitch: 0.1, rough: 'along' }; if (C.out) { s.xo = -C.d / 2; s.xi = -near / 2; } else { s.xi = -C.d / 2; s.xo = -near / 2; }
    app.els.setup(s).catch(L.err);
  };
  const askD = async () => { const v = await numpad({ title: C.out ? 'Ø at the edge' : 'Hole Ø', unit: 'mm', value: C.d ?? '', here: { label: 'IT IS HERE', pos: () => `Ø${num(dia(L.st.x.pos))}` } }); if (v === 'here') put({ d: +dia(L.st.x.pos).toFixed(3) }); else if (v > 0) put({ d: v }); };
  const askC = async () => { const v = await numpad({ title: 'How big is the chamfer?', unit: 'mm', value: C.c ?? '', check: (q) => (C.d && C.out && q > C.d / 2 ? 'More than the part has' : q > 20 ? 'Use Taper for that' : null) }); if (v > 0) put({ c: v }); };
  const askZ = async () => { const v = await numpad({ title: 'Z of the edge', unit: 'mm', allowNeg: true, value: C.z, hint: '0 = the face of the part', chips: [{ label: '0 = face', value: 0 }], here: { label: 'IT IS HERE', pos: () => `Z ${num(L.st.z.pos)}` } }); if (v === 'here') put({ z: +L.st.z.pos.toFixed(3) }); else if (typeof v === 'number') put({ z: v }); };
  const set = (st) => C.d !== null && C.c > 0 && st.mode === MODE.TAPER;
  return {
    get value() { return C; }, put, fresh() { C = { ...C, d: null, c: null }; L.repaint(); L.draw(); },
    line: (st) => (C.d !== null && C.c && C.z < L.bar().z0 - 0.05 && !st.on ? { own: { state: 'SET UP', cls: 'idle', line: `Nothing to cut here: the bar starts at Z ${short(L.bar().z0)}. Is that right? Tap BAR`, kind: 'warn' } } : C.d !== null && C.c || st.alarm || st.estop || st.num && st.num.active ? null : { own: { state: 'SET UP', cls: 'idle', line: `START does nothing yet. ${C.d === null ? `Touch the ${C.out ? 'Ø' : 'hole'} next to the edge` : 'How big is the chamfer?'}`, kind: '' } }),
    key: (st) => JSON.stringify([C, st.pitch, st.passes, st.setup, st.sp && st.sp.wait, st.done, st.end, app.active]),
    paint(side, st) {
      side.append(h('div.lchips.five', {}, [0.3, 0.5, 1, 2].map((v) => h('button.lchip' + (C.c === v ? '.on' : ''), { onclick: () => put({ c: v }) }, short(v))), h('button.lchip' + (C.c && ![0.3, 0.5, 1, 2].includes(C.c) ? '.on' : ''), { onclick: askC }, 'TYPE')),
        h('div.ltiles', {}, tile('which edge', C.out ? 'outside' : 'hole', C.out ? 'of the part' : 'the mouth', () => put({ out: !C.out, d: null }), '.word'), tile('feed, mm per turn', num(Math.abs(st.pitch), 2), '', () => pickFeed(L)), toolTiles(L, { ...st, aux: C.out })));
      if (C.d === null) { const b = main(C.out ? 'THE Ø IS HERE' : 'THE HOLE IS HERE', '', () => put({ d: +dia(L.st.x.pos).toFixed(3) })); L.live((s) => { b.lastChild.textContent = `Ø${num(dia(s.x.pos))}`; }); side.append(h('div.lsay', {}, h('span', {}, 'step 1 of 2'), h('b', {}, `Touch the ${C.out ? 'Ø' : 'hole'} next to the edge`)), h('div.lact', {}, h('button.ltype', { onclick: askD }, 'TYPE'), b)); return; }
      if (!C.c) { side.append(h('div.lsay', {}, h('span', {}, 'step 2 of 2'), h('b', {}, 'How big?')), h('div.lact', {}, main('1 × 45°', 'or choose above', () => put({ c: 1 }), '.two'))); return; }
      if (st.done === 1) { side.append(h('div.lsay.done', {}, h('b', {}, 'Done.'), h('i', {}, 'Bigger? Choose above, then START')), h('div.lact', {}, main('NEXT EDGE', 'its Ø, then START', () => app.lathe.openChamfer(), '.two'))); return; }
      side.append(h('div.lsay', {}, h('b', {}, st.done ? 'Done.' : `${short(C.c)} × 45°, ${st.passes} ${st.passes === 1 ? 'pass' : 'passes'}`)), h('div.lact', {}, h('button.ltype', { onclick: () => app.lathe.openChamfer() }, 'NEXT', h('span', {}, 'edge')), startCap(st)));
    },
    scene(st) {
      const f0 = L.bar().z0, d = C.d ?? dia(st.x.pos), c = C.c || 0, R = C.out ? d / 2 : d / 2 + Math.max(6, d * 0.35), span = Math.max(6, 5 * (c || 1)), T = app.tool(app.active.tool);
      const s = { ...L.plainScene(st, { bar: 2 * R }), bar: { d: 2 * R, bore: C.out ? 0 : d, z0: f0 }, room: { z0: Math.min(C.z, f0) - 2, z1: Math.max(C.z + span, f0 + 4), r: R }, section: !C.out, limits: limitsOf(st), chuck: chuckOf(st), dims: [{ id: 'd', type: 'dia', z: Math.max(f0, C.z + span * 0.62), r: d / 2, label: C.d === null ? (C.out ? 'Ø at the edge?' : 'hole Ø?') : C.out ? 'Ø at the edge' : 'hole Ø', value: num(d), live: C.d === null, state: C.d === null ? 'ask' : 'set' }, { id: 'c', type: 'dia', z: C.z + c / 2, r: C.out ? d / 2 - c / 2 : d / 2 + c / 2, label: C.d !== null && !c ? 'chamfer?' : 'chamfer', value: c ? num(c, 2) : null, state: C.d !== null && !c ? 'ask' : c ? 'set' : 'empty' }, { id: 'z', type: 'z', z: C.z, label: 'edge at Z', value: num(C.z), state: 'set' }], tool: { x: st.x.pos, z: st.z.pos, shape: toolFor({ ...st, aux: C.out, mode: MODE.TAPER }, T) } };
      // an edge somewhere in the bar: in front of it the part must be thinner (outside) or the hole wider, otherwise there is no edge. How much is not known: drawn a little clear of the chamfer
      const mid = C.z > f0 + 0.05, neck = C.out ? Math.max(0.5, d / 2 - 2 * c - Math.max(1, 0.06 * d)) : Math.min(R - 0.5, d / 2 + 2 * c + Math.max(1, 0.06 * d));
      if (mid) s.model = { zMin: f0 - 1000, len: 1e6, rev: `${f0},${C.z},${neck},${R},${C.out}`, rAt: (z) => (z < f0 - 1e-9 ? 0 : C.out && z < C.z ? neck : R), boreAt: (z) => (z < f0 - 1e-9 || C.out ? 0 : z < C.z ? neck : d / 2) };
      if (c) { const near = C.out ? d / 2 - c : d / 2 + c, front = mid ? [{ z: f0, r: neck }, { z: C.z, r: neck }] : []; if (C.out) s.final = [...front, { z: C.z, r: near }, { z: C.z + c, r: d / 2 }, { z: C.z + c + 0.01, r: d / 2 }]; else s.finalIn = [...front, { z: C.z, r: near }, { z: C.z + c, r: d / 2 }]; } if (st.done || st.on) { if (L.stock) s.model = L.stock; if (st.done) s.final = s.finalIn = null; } if (!st.done) s.lens = { z: C.z + c / 2, r: C.out ? d / 2 - c / 2 : d / 2 + c / 2, mm: c, px: 56 };
      return s;
    },
    onDim: (id) => ({ d: askD, c: askC, z: askZ }[id]()),
  };
}
