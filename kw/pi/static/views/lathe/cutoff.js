// CUTOFF: part length from the face, the ELS drives the blade there, cuts in steps, takes it out. Own sizes, apart from Groove.
import { h, numpad } from '../../ui.js';
import { MODE, num, short, dia, stopOf, jobStep, roles } from './model.js';
import { tile, main, startCap, toolTiles, liveWarn } from './cycle.js';
import { pickFeed, pickMaterial, advice } from './pickers.js';
import { toolFor, limitsOf, chuckOf, onPart } from './scene.js';
import { originZ } from '../../tooldraw.js';
import { contourAt } from '../../draw.js';

export function cutoffPanel(L) {
  const { app } = L, set = (o) => app.els.setup({ mode: MODE.CUT, cutoff: true, ...o }).catch(L.err), blade = (st) => st.blade || 2;
  const askLen = async () => { const st = L.st, v = await numpad({ title: 'How long is the part?', unit: 'mm', value: st.len ?? '', hint: 'from the face to the cut', check: (q) => (q <= 0 ? 'More than 0, please' : st.lim && st.lim.chuck != null && q + blade(st) > st.lim.chuck ? `Too near to the chuck: ${short(st.lim.chuck - blade(st))} at most` : q > 550 ? 'Longer than the lathe' : null), here: { label: 'THE PART ENDS HERE', pos: () => `Z ${num(L.st.z.pos)}` } }); if (v === 'here') app.els.code(322).catch(L.err); else if (v > 0) set({ len: v }); };
  const askBlade = async () => { const v = await numpad({ title: 'How wide is the blade?', unit: 'mm', value: blade(L.st), chips: [1.5, 2, 2.5, 3], check: (q) => (q > 8 ? 'Wider than 8 mm is not a parting blade' : null) }); if (v > 0) set({ blade: v }); };
  const askPeck = async () => { const v = await numpad({ title: 'Back out to break the chip?', unit: 'mm', value: L.st.peck || '', hint: 'it goes back a little after every n mm', chips: [{ label: 'no', value: 0 }, 0.5, 1, 2, 3] }); if (typeof v === 'number') set({ peck: v }); };
  const ends = (st) => { const r = roles(st); return [stopOf(st, r[2]), stopOf(st, r[3])]; };
  // the shape of the part is planned but not turned yet: the cutoff works from the real metal, so it says so, in one line
  const planTurned = (st) => { const P = app.points, part = L.bar().part; if (!P || !part || st.len == null || !P.shape || !P.shape.nodes.length) return ''; const f = L.bar().z0; for (let z = f + 0.2; z < Math.min(st.len, P.shape.end || 0); z += 0.25) { const want = contourAt(P.shape.outline, z); if (Number.isFinite(want) && part.rAt(z) > want + 0.05) return 'The shape is planned, not turned yet. Turn it first, then cut off'; } return ''; };
  function hint(st) {
    const [xs] = ends(st), t = app.tool(app.active.tool), D = xs === null ? 0 : dia(xs), a = advice(app, st);
    const pl = planTurned(st); if (pl) return pl;
    if (st.len != null && D && st.len + blade(st) > 3 * D) return `${short((st.len + blade(st)) / D, 1)} times the Ø out of the chuck: it will chatter. Part nearer to the chuck`;
    if (t && t.kind === 'groove' && t.reach && D && D / 2 > Number(t.reach)) return `This blade reaches ${short(Number(t.reach))} mm, the bar needs ${short(D / 2)}`;
    if (a && st.rpm > 0 && Math.abs(st.rpm - Math.min(a.rpm, 800)) > 0.4 * Math.min(a.rpm, 800)) return `${a.name}, ${t && t.material === 'hss' ? 'HSS' : 'carbide'}: SPEED to about ${Math.min(a.rpm, 800)} rpm`;
    return '';
  }
  return {
    key: (st) => JSON.stringify([planTurned(st), st.pitch, st.x.stopA, st.x.stopB, st.len, st.blade, st.peck, st.edge, st.setup, st.done, st.end, st.sp && st.sp.wait, app.active, app.workMaterial, Math.round((st.rpm || 0) / 25), st.lim && st.lim.ok, L.noMetal(st)]),
    paint(side, st) {
      const step = jobStep(st), no = L.noMetal(st), w = no || hint(st), m = app.material(app.workMaterial), a = advice(app, st), t = app.tool(app.active.tool);
      side.append(h('div.ltiles', {}, tile('feed, mm per turn', num(Math.abs(st.pitch), 3).replace(/0$/, ''), 'half below Ø5', () => pickFeed(L)), tile('chip break', st.peck > 0 ? short(st.peck) : 'no', st.peck > 0 ? 'mm, then back' : 'in one go', askPeck, st.peck > 0 ? '' : '.word.none'),
        tile('blade', `${short(blade(st))} mm`, 'wide', askBlade), st.edge === 'tail' ? tile('face touched with', 'right edge', 'tap: chuck side', () => app.els.code(384).catch(L.err), '.word') : toolTiles(L, st)[1],
        toolTiles(L, st)[0], tile('material', m ? m.name.split(' ')[0] : 'choose', a ? `${Math.min(a.rpm, 800)} rpm` : 'for the speed', () => pickMaterial(L), m ? '.word' : '.word.none')));
      const type = (fn, l = 'TYPE') => h('button.ltype', { onclick: fn }, l), say = (t2, x) => h('div.lsay', {}, h('span', {}, `step ${step.n} of ${step.of}`), h('b', {}, t2), x ? h('i.warn', {}, x) : null);
      if (step) {
        if (step.k === 'len') { const b = main('THE PART ENDS HERE', '', () => app.els.code(322).catch(L.err)); L.live((s) => { b.lastChild.textContent = `Z ${num(s.z.pos)}`; }); const sy = say('How long is the part?', w); liveWarn(L, sy, (s) => (s.z.pos <= L.bar().z0 ? 'The blade is in front of the face: drive it to where the part ends' : ''), (t) => { b.disabled = !!t; }); side.append(sy, h('div.lact', {}, type(askLen), b)); }
        else if (step.role === 2) { const b = main('BAR Ø IS HERE', '', () => L.setHere(step)); L.live((s) => { b.lastChild.textContent = `Ø${num(dia(s.x.pos))}`; }); side.append(say('Touch the bar', w), h('div.lact', {}, type(() => L.typeSize(step.k)), b)); }
        else side.append(say('How deep?', w), h('div.lact', {}, type(() => L.typeSize(step.k)), main('TO THE CENTRE', 'the part falls off', () => L.set(step.k, 0), '.two')));
        return;
      }
      if (st.done > 0) { side.append(h('div.lsay', {}, h('b', {}, 'Done.'), h('i', {}, 'The next one: pull the bar out, touch the face')), h('div.lact', {}, main('NEXT PART', 'the same length', () => app.els.code(342).then(() => { if (app.points) app.points.fresh(true); }).catch(L.err), '.two'))); return; }
      side.append(h('div.lsay', {}, h('b', {}, `Part ${num(st.len)} long`), w ? h('i.warn', {}, w) : h('i', {}, 'Catch the part. Keep your fingers away')), h('div.lact', {}, h('button.ltype', { onclick: () => L.clearSizes().then(() => set({ len: null })).catch(() => {}) }, 'CLEAR', h('span', {}, 'sizes')), no ? main('CHANGE THE LENGTH', `${short(st.len)} mm`, askLen) : startCap(st)));
    },
    scene(st) {
      const f0 = L.bar().z0, [vs, ve] = ends(st), step = jobStep(st), on = !!st.on, R = vs === null ? Math.max(4, Math.min(125, Math.abs(st.x.pos))) : Math.abs(vs), re = ve === null ? 0 : Math.abs(ve), w = blade(st), len = st.len ?? null, askL = step && step.k === 'len', at = len ?? Math.max(1, st.z.pos), typed = st.num && st.num.active ? st.num.text : '', T = toolFor(st, app.tool(app.active.tool));
      const s = L.plainScene(st, { bar: 2 * Math.max(R, L.bar().part ? L.bar().part.max() / 2 : 0) }), state = (v, a) => (on ? 'read' : a ? 'ask' : v === null ? 'empty' : 'set'), T2 = { ...T, kind: 'groove', width: w, reach: Math.max(Number(T.reach) || 0, 14) }, zt = st.edge === 'tail' ? st.z.pos : originZ(T2, st.z.pos);
      const lo = Math.max(at, f0 + 1); s.room = { z0: Math.min(-2, f0 - 2), z1: Math.max(lo + w + Math.max(4, lo * 0.18), 12), r: s.bar.d / 2 }; s.bar = { ...s.bar, z0: f0 }; onPart(s, L.bar().part);
      s.final = len === null || st.done || len <= f0 ? null : [{ z: f0, r: R }, { z: len, r: R }, { z: len, r: re }, { z: len + w, r: re }, { z: len + w, r: R }, { z: len + w + 1, r: R }];
      if (len !== null && !st.done) s.path = [{ x0: R + 1.5, z0: len + w / 2, x1: re, z1: len + w / 2, kind: 'cut', pass: 1 }];
      s.dims = [{ id: 'xs', type: 'dia', z: lo + w + (s.room.z1 - lo - w) * 0.5, r: R, label: step && step.role === 2 ? 'bar Ø?' : 'bar Ø', value: step && step.role === 2 && typed ? typed : num(dia(vs ?? st.x.pos)), live: vs === null, from: vs !== null && !on && L.auto.from(st).has(roles(st)[2]), state: state(vs, step && step.role === 2) }, { id: 'xe', type: 'dia', z: lo + w / 2, r: re, label: step && step.role === 3 ? 'end Ø?' : 'end Ø', value: ve === null ? (typed && step && step.role === 3 ? typed : null) : num(dia(ve)), state: state(ve, step && step.role === 3) },
        { id: 'len', type: 'len', z0: 0, z1: at, label: askL ? 'part length?' : 'part length', value: askL ? typed || num(st.z.pos) : len === null ? null : num(len), live: askL && !typed, state: state(len, askL) }];
      s.tool = { x: st.x.pos, z: zt, at: st.z.pos, shape: T2 }; s.limits = limitsOf(st); s.chuck = chuckOf(st); return s;
    },
    onDim(id) { if (id === 'len') askLen(); else L.typeSize(roles(L.st)[id === 'xs' ? 2 : 3]); },
  };
}
