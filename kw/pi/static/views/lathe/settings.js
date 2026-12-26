// The settings of the cut that is set now, as editor/setup.js wants them: the same six, in the same order, on every tab of Lathe. What a cut does not have is
// { off: 'why' } and stays grey.
import { MODE, short, num } from './model.js';
import { advice, pickTool, pickMaterial, pickFeed, pickDepth, pickPasses } from './pickers.js';
import { fits } from './scene.js';
import { pbpSettings } from './runbits.js';

// what the depth means in passes: 14 passes + finish
const depthSub = (st, p) => { if (st.done === 2) return 'only this one'; if (p.total === null || !(p.total > 0)) return 'the passes follow'; const f = p.fin && st.passes > 1, n = st.passes - (f ? 1 : 0), w = p.job === 'groove' ? 'step' : 'pass'; return `${n} ${w}${n === 1 ? '' : w === 'pass' ? 'es' : 's'}${f ? ' + finish' : ''}`; };
export function settingsOf(L, st) {
  const { app } = L, t = app.tool(app.active.tool), m = app.material(app.workMaterial), a = advice(app, st), p = L.auto.plan(st), wrong = !!t && st.mode !== MODE.PROGRAM && !fits(st, t), thread = st.mode === MODE.THREAD, cutoff = !!st.cutoff, chamfer = !!L.chamfer && st.mode === MODE.TAPER;
  const S = {
    tool: { value: t ? t.id : '—', sub: wrong ? 'not for this' : t ? t.name.replace(/\(.*\)/, '').trim() : 'choose', warn: wrong || !t, word: true, tap: () => pickTool(L) },
    material: { value: m ? m.name.split(' ')[0] : 'choose', sub: m ? '' : 'for speed and feed', warn: !m, word: true, tap: () => pickMaterial(L) },
    feed: thread ? { value: short(Math.abs(st.pitch), 3), sub: 'thread pitch' } : { value: short(Math.abs(st.pitch), 3), sub: cutoff ? 'half below Ø5' : 'mm per turn', tap: () => pickFeed(L) },
    speed: a ? { value: `${cutoff ? Math.min(a.rpm, 800) : a.rpm} rpm`, sub: st.rpm > 0 && Math.abs(st.rpm - (cutoff ? Math.min(a.rpm, 800) : a.rpm)) > 0.4 * a.rpm ? `now ${st.rpm}` : 'from the material' } : { off: 'choose a material' },
    depth: chamfer ? { off: 'cut in steps of 0.5' } : p ? { value: `${p.unit}${short(p.doc, 2)}`, sub: depthSub(st, p), tap: () => pickDepth(L) } : { off: thread ? 'the thread sets it' : cutoff ? 'it cuts in steps' : 'this cut has no passes' },
    passes: chamfer ? { value: num(st.passes, 0), sub: 'from the size' } : p || thread ? { value: num(st.passes, 0), sub: thread ? (st.starts > 1 ? `${st.starts} starts` : 'lighter each time') : p.fin > 0 && st.passes > 1 ? '+ last pass' : 'equal', tap: () => pickPasses(L) } : { off: cutoff ? 'one cut' : 'this cut has no passes' },
  };
  if (st.pbp) Object.assign(S, pbpSettings(L, st));
  return S;
}
