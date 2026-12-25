// The settings of the cut that is set now, as editor/setup.js wants them: the same six, in the same order, on every tab of Lathe. What a cut does not have is
// { off: 'why' } and stays grey.
import { MODE, short, num } from './model.js';
import { advice, pickTool, pickMaterial, pickFeed, pickDepth, pickPasses } from './pickers.js';
import { fits } from './scene.js';

export function settingsOf(L, st) {
  const { app } = L, t = app.tool(app.active.tool), m = app.material(app.workMaterial), a = advice(app, st), p = L.auto.plan(st), wrong = !!t && st.mode !== MODE.PROGRAM && !fits(st, t), thread = st.mode === MODE.THREAD;
  return {
    tool: { value: t ? t.id : '—', sub: wrong ? 'not for this' : t ? t.name.replace(/\(.*\)/, '').trim() : 'choose', warn: wrong || !t, word: true, tap: () => pickTool(L) },
    material: { value: m ? m.name.split(' ')[0] : 'choose', sub: m ? '' : 'for speed and feed', warn: !m, word: true, tap: () => pickMaterial(L) },
    feed: { value: short(Math.abs(st.pitch), 3), sub: 'mm per turn', tap: () => pickFeed(L) },
    speed: a ? { value: `${a.rpm} rpm`, sub: st.rpm > 0 && Math.abs(st.rpm - a.rpm) > 0.4 * a.rpm ? `now ${st.rpm}` : 'from the material' } : { off: 'choose a material' },
    depth: p ? { value: `${p.unit}${short(p.doc, 2)}`, sub: p.typed ? 'typed' : 'auto', tap: () => pickDepth(L) } : { off: 'this cut has no passes' },
    passes: p ? { value: num(st.passes, 0), sub: p.fin > 0 && st.passes > 1 ? '+ last pass' : 'equal', tap: () => pickPasses(L) } : { off: 'this cut has no passes' },
  };
}
