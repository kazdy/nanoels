// CUTOFF: part length from the face, the ELS drives the blade there, cuts in steps, takes it out. One cut on the one editor: bar Ø, part length, end Ø (0 = the part falls off).
import { h, numpad } from '../../ui.js';
import { MAX_DIA } from '../../threads.js';
import { MODE, num, short, dia, stopOf, jobStep, roles, check } from './model.js';
import { main, cap, startCap } from './cycle.js';
import { advice } from './pickers.js';
import { paintCut } from '../../editor/cut.js';
import { settingsOf } from './settings.js';
import { runButtons, awayCap } from './runbits.js';
import { toolFor, limitsOf, chuckOf, onPart } from './scene.js';
import { originZ } from '../../tooldraw.js';
import { contourAt } from '../../draw.js';

export function cutoffPanel(L) {
  const { app } = L, set = (o) => app.els.setup({ mode: MODE.CUT, cutoff: true, ...o }).catch(L.err), blade = (st) => st.blade || 2;
  const askLen = async () => { const st = L.st, v = await numpad({ title: 'How long is the part?', unit: 'mm', value: st.len ?? '', hint: 'from the face to the cut', check: (q) => (q <= 0 ? 'More than 0, please' : st.lim && st.lim.chuck != null && q + blade(st) > st.lim.chuck ? `Too near to the chuck: ${short(st.lim.chuck - blade(st))} at most` : q > 550 ? 'Longer than the lathe' : null), here: { label: 'SET HERE', pos: () => `Z ${num(L.st.z.pos)}` } }); if (v === 'here') app.els.code(322).catch(L.err); else if (v > 0) set({ len: v }); };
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
    if (a && st.rpm > 0 && Math.abs(st.rpm - Math.min(a.rpm, 800)) > 0.4 * Math.min(a.rpm, 800)) return `Set SPEED to ${Math.min(a.rpm, 800)} rpm`;
    return '';
  }
  const busy = (st) => st.on || st.paused;
  // the blade and the chip break take the two places that a cut with passes uses for depth and passes
  const extra = (st) => ({ blade: { label: 'blade', value: short(blade(st)), sub: 'mm wide', tap: busy(st) ? null : askBlade }, peck: { label: 'chip break', value: st.peck > 0 ? short(st.peck) : 'no', sub: st.peck > 0 ? 'mm, then back' : 'cuts straight', tap: busy(st) ? null : askPeck } });
  const lenNumber = (st) => ({ k: 'len', label: 'part length', value: st.len == null ? null : num(st.len), edit: !busy(st), tap: askLen, pull: () => (busy(L.st) || L.st.len == null ? null : { value: L.st.len, step: 0.1, min: 0.1, max: 550, set: (q) => { const s = L.st; if (s.lim && s.lim.chuck != null && q + blade(s) > s.lim.chuck) return false; set({ len: q }); return true; } }) });
  const stopNumber = (st, i) => {
    const k = roles(st)[i], v = stopOf(st, k), val = v === null ? null : dia(v);
    return { k, label: i === 2 ? 'bar Ø' : 'end Ø', value: val === null ? null : num(val), sub: i === 3 && val === 0 ? 'the centre' : '', edit: !busy(st), tap: () => L.typeSize(k), pull: () => (busy(L.st) || val === null ? null : { value: val, step: 0.1, min: i === 3 ? 0 : 0.1, max: MAX_DIA, set: (q) => { if (check(L.st, k, q)) return false; L.set(k, -q / 2); return true; } }) };
  };
  const model = (st) => { const numbers = [lenNumber(st), stopNumber(st, 2), stopNumber(st, 3)], miss = [['bar Ø', stopOf(st, roles(st)[2]) === null], ['part length', st.len == null], ['end Ø', stopOf(st, roles(st)[3]) === null]].filter((q) => q[1]).map((q) => q[0]);
    const more = st.edge === 'tail' ? [{ k: 'edge', label: 'face touched with', value: 'right edge', edit: !busy(st), tap: () => app.els.code(384).catch(L.err) }] : [];
    return { numbers, more, miss, tell: miss.length ? `Set ${miss.length === 1 ? miss[0] : `${miss.slice(0, -1).join(', ')} and ${miss[miss.length - 1]}`}` : '' }; };
  return {
    key: (st) => JSON.stringify([planTurned(st), st.pitch, st.x.stopA, st.x.stopB, st.len, st.blade, st.peck, st.edge, st.setup, st.done, st.end, st.sp && st.sp.wait, app.active, app.workMaterial, Math.round((st.rpm || 0) / 25), st.lim && st.lim.ok, L.noMetal(st), st.away, st.state, st.deep && [st.deep.need, st.deep.peck, st.deep.once, st.deep.limit, st.deep.ask]]),
    paint(side, st) {
      const M = model(st), no = L.noMetal(st), rd = !M.miss.length && !jobStep(st), w = no || (!rd && M.tell ? '' : hint(st));
      if (rd && st.done > 0) { side.append(h('div.lhead', {}, h('b.secname', {}, 'Cutoff')), h('div.lsay.done', {}, h('b', {}, 'Done.'), h('i', {}, 'The next one: pull the bar out, touch the face')), h('div.lact', {}, main('NEXT PART', 'the same length', () => app.els.code(342).then(() => { if (app.points) app.points.fresh(true); }).catch(L.err), '.two'))); return; }
      const say = w || rd && !no ? h('div.lsay', {}, h('b', {}, rd ? `Part ${num(st.len)} long` : ''), w ? h('i.warn', {}, w) : h('i', {}, 'Catch the part. Keep your fingers away')) : null;
      const big = !rd ? cap('white', 'SET THE NUMBERS', M.miss.length > 2 ? `${M.miss.length} more` : M.miss.join(', ')) : awayCap(st) || (no ? main('CHANGE THE LENGTH', `${short(st.len)} mm`, askLen) : L.panels.cycle.deepButton(st) || startCap(st, L));
      paintCut(L.ed, side, { id: 'cutoff', name: 'Cutoff', info: { warn: false }, numbers: M.numbers, bar: runButtons(L, st), more: M.more, settings: settingsOf(L, st, extra(st)),
        foot: [...(say ? [say] : []), h('div.lact', {}, h('button.ltype', { onclick: () => L.clearSizes().then(() => set({ len: null })).catch(() => {}) }, 'CLEAR', h('span', {}, 'sizes')), big)] });
    },
    scene(st) {
      const f0 = L.bar().z0, [vs, ve] = ends(st), on = !!st.on, R = vs === null ? Math.max(4, Math.min(125, Math.abs(st.x.pos))) : Math.abs(vs), re = ve === null ? 0 : Math.abs(ve), w = blade(st), len = st.len ?? null, at = len ?? Math.max(1, st.z.pos), T = toolFor(st, app.tool(app.active.tool));
      const s = L.plainScene(st, { bar: 2 * Math.max(R, L.bar().part ? L.bar().part.max() / 2 : 0) }), state = (v) => (on ? 'read' : v === null ? 'empty' : 'set'), T2 = { ...T, kind: 'groove', width: w, reach: Math.max(Number(T.reach) || 0, 14) }, zt = st.edge === 'tail' ? st.z.pos : originZ(T2, st.z.pos);
      const lo = Math.max(at, f0 + 1); s.room = { z0: Math.min(-2, f0 - 2), z1: Math.max(lo + w + Math.max(4, lo * 0.18), 12), r: s.bar.d / 2 }; s.bar = { ...s.bar, z0: f0 }; onPart(s, L.bar().part);
      s.final = len === null || st.done || len <= f0 ? null : [{ z: f0, r: R }, { z: len, r: R }, { z: len, r: re }, { z: len + w, r: re }, { z: len + w, r: R }, { z: len + w + 1, r: R }];
      if (len !== null && !st.done) s.path = [{ x0: R + 1.5, z0: len + w / 2, x1: re, z1: len + w / 2, kind: 'cut', pass: 1 }];
      const [ko, ki] = [roles(st)[2], roles(st)[3]];
      s.dims = [{ id: ko, type: 'dia', z: lo + w + (s.room.z1 - lo - w) * 0.5, r: R, label: 'bar Ø', value: vs === null ? null : num(dia(vs)), from: vs !== null && !on && L.auto.from(st).has(ko), state: state(vs) }, { id: ki, type: 'dia', z: lo + w / 2, r: re, label: 'end Ø', value: ve === null ? null : num(dia(ve)), state: state(ve) },
        { id: 'len', type: 'len', z0: 0, z1: at, label: 'part length', value: len === null ? null : num(len), state: state(len) }];
      s.tool = { x: st.x.pos, z: zt, at: st.z.pos, shape: T2 }; s.limits = limitsOf(st); s.chuck = chuckOf(st); return s;
    },
    onDim(id) { if (id === 'len') askLen(); else L.typeSize(id); },
    number(id) { const st = L.st, r = roles(st); if (id === 'len') return lenNumber(st).pull(); const i = r.indexOf(id); return i === 2 || i === 3 ? stopNumber(st, i).pull() : null; },
    line(st) { const M = model(st); return M.tell && !st.on && !st.done && !st.cl ? { own: { state: 'SET UP', cls: 'idle', line: M.tell, kind: '' } } : null; },
  };
}
