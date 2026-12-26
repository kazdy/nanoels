// The settings of a cut that the ELS makes by itself, the same before "ELS cuts it" and before START of a stored program: three ready levels, and every number of them can be
// typed. They belong to the program (program.cut), so the next run has them too. make(program) -> what gen.js gives; changed(program) is called with the new one.
import { h, clear, numpad, textInput, toast, sheet, undoToast, holdable } from '../ui.js';
import { short } from '../views/lathe/model.js';
import { pickTool, pickMaterial } from '../views/lathe/pickers.js';
import { deepestPass, LEVELS } from '../views/lathe/depth.js';
import { setupTiles } from './setup.js';
import { speedsOf, rangeText } from '../speed.js';

const TURNS = ['contour', 'bore', 'face'], SAYS = { LIGHT: 'careful: slower, thinner', NORMAL: 'from the material', HEAVY: 'thick chips, stiff part' };
export const levelOf = (p) => { const c = p.cut || {}; return c.name || (c.rpm > 0 || c.f > 0 || c.ff > 0 || c.doc > 0 ? 'OWN' : c.level || 'NORMAL'); };
// the operator's own settings: kept with the lathe (machine.presets), made here or in Settings. An empty number = worked out from the material
export const presetsOf = (app) => app.machine.presets || [], FIELDS = ['rpm', 'f', 'ff', 'doc', 'spring'];
export const savePresets = async (app, list) => { app.machine.presets = list; await app.saveMachine(app.machine); };
// what the operator should know before START, or ''
export const heavyText = (r) => ((r.warnings || []).find((w) => /too much for the spindle/.test(w)) || '').replace(/^\d+\. [^:]*: /, '');
export const presetText = (q) => [q.rpm > 0 ? `${q.rpm} rpm` : '', q.f > 0 ? `feed ${short(q.f)}` : '', q.doc > 0 ? `Ø ${short(2 * q.doc, 2)}` : '', q.spring > 0 ? `${q.spring} spring` : ''].filter(Boolean).join(', ') || 'all auto';
export async function askPresetName(app, now = '') { const v = await textInput({ title: 'Name of these settings', value: now, placeholder: 'aluminium, fine' }); const n = v && v.trim().slice(0, 24); if (!n || n === now) return null; if (LEVELS.concat('OWN').includes(n.toUpperCase()) || presetsOf(app).some((q) => q.name.toLowerCase() === n.toLowerCase() && q.name !== now)) { toast('That name is taken', 'warn'); return null; } return n; }
const typed = (c) => Object.fromEntries(FIELDS.filter((k) => c[k] > 0).map((k) => [k, c[k]]));
// the numbers of the program as they come out: of its longest turning cut
export function numbersOf(p) { const q = p.ops.find((o) => o.op === 'contour') || p.ops.find((o) => TURNS.includes(o.op)), v = q && q._resolved || {}; return { f: v.f, ff: v.ff, doc: v.doc }; }
export async function askSpeed(app, now) {
  const sp = app.machine.spindle, most = sp.maxRpm, least = sp.minRpm || 50, v = await numpad({ title: 'How fast does the chuck turn?', unit: 'rpm', int: true, hint: 'SPEED on the panel still changes it while it cuts, 50 to 150 %', value: now || '', chips: [500, 800, 1200, 1600].filter((q) => q < most), clearLabel: now ? 'auto' : '', check: (q) => (q < least ? `At least ${least} rpm` : q > most ? `This lathe turns ${most} rpm at most` : null) });
  return v === 'clear' ? 0 : typeof v === 'number' && v > 0 ? Math.round(v) : null;
}
export function cutSettings({ app, get, gcode, changed, tool = null, guess = false }) {
  const box = h('div.cutown'), L = app.lathe;
  const put = (o) => { const p = get(), cut = { ...(p.cut || {}), name: '', ...o }; for (const k of Object.keys(cut)) if (!cut[k] || cut[k] === 'NORMAL') delete cut[k]; const q = { ...p, cut }; if (!Object.keys(cut).length) delete q.cut; changed(q); };
  // the choice of a tool or a material opens over this one; after it the numbers are worked out again
  const after = (open, then) => { open(); const n = document.querySelectorAll('#layer .overlay').length, t = setInterval(() => { if (!box.isConnected) { clearInterval(t); return; } if (document.querySelectorAll('#layer .overlay').length < n) { clearInterval(t); then(); } }, 120); };
  // an own set held for a moment
  holdable(box, '[data-preset]', (el) => {
    const q = presetsOf(app).find((x) => x.name === el.dataset.preset); if (!q) return; const store = async (l) => { try { await savePresets(app, l); } catch (e) { toast(e.message, 'err'); } }, act = (f) => () => { close(); f(); }, mine = () => (get().cut || {}).name === q.name;
    const close = sheet({ title: q.name, sub: presetText(q), width: 480, body: () => h('div.col', {}, h('button.big', { onclick: act(async () => { const n = await askPresetName(app, q.name); if (!n) return; const on = mine(); await store(presetsOf(app).map((x) => (x === q ? { ...q, name: n } : x))); if (on) put({ name: n }); else paint(); }) }, 'RENAME'),
      h('button.big.danger', { onclick: act(async () => { const was = presetsOf(app), on = mine(); await store(was.filter((x) => x !== q)); if (on) put({}); else paint(); undoToast(`${q.name} is deleted`, async () => { await store(was); paint(); }); }) }, 'DELETE')) });
  });
  const paint = () => {
    const p = get(), c = p.cut || {}, at = levelOf(p), N = numbersOf(p), m = app.material(p.material), t = tool && tool(), own = (k) => (c[k] > 0 ? 'typed' : 'auto'), most = deepestPass(m, 'turn', app.els.st && app.els.st.passLim), v = rangeText(speedsOf(gcode()), app.machine.spindle.maxRpm);
    const ask = async (k, o, mul = 1) => { const q = await numpad({ unit: 'mm', clearLabel: c[k] > 0 ? 'auto' : '', ...o }); if (q === null) return; put({ [k]: q === 'clear' ? 0 : q * mul }); };
    clear(box).append(h('div.lvls', {}, LEVELS.map((l) => h('button.choice' + (at === l ? '.on' : ''), { 'data-level': l, onclick: () => put({ level: l, rpm: 0, f: 0, ff: 0, doc: 0 }) }, h('b', {}, l), h('span', {}, SAYS[l])))),
      h('div.mine', {}, presetsOf(app).map((q) => h('button' + (at === q.name ? '.on' : ''), { 'data-preset': q.name, onclick: () => put({ level: '', rpm: 0, f: 0, ff: 0, doc: 0, spring: 0, ...typed(q), name: q.name }) }, q.name)),
        Object.keys(typed(c)).length && !c.name ? h('button.save', { onclick: async () => { const n = await askPresetName(app); if (!n) return; await savePresets(app, [...presetsOf(app), { name: n, ...typed(c) }]); put({ name: n }); toast(`${n} is saved. You find it in Settings, Feeds & speeds`, 'ok', 4000); } }, '+ SAVE THESE') : presetsOf(app).length ? null : h('span.dim', {}, 'Change a number below, then you can save the set under your own name')),
      h('div.setcol', {}, setupTiles({ ...(t ? { tool: { value: t.id, sub: t.name.replace(/\(.*\)/, '').trim(), word: true, tap: () => after(() => pickTool(L), () => changed(get())) } } : {}),
        material: { value: m ? m.name.split(' ')[0] : 'choose', sub: guess && !app.workMaterial ? 'not chosen yet' : '', warn: true, word: true, tap: () => after(() => pickMaterial(L), () => { if (app.workMaterial) changed({ ...get(), material: app.workMaterial }); }) },
        ...(N.f ? { feed: { value: short(N.f), sub: own('f'), tap: () => ask('f', { title: 'Feed, mm per turn', value: short(N.f), chips: [0.05, 0.1, 0.15, 0.2], check: (x) => (x > 0 && x <= 1 ? null : 'Between 0 and 1') }) } } : {}),
        ...(v ? { speed: { value: v.replace(' rpm', ''), sub: c.rpm > 0 ? 'rpm, typed' : 'rpm, auto', tap: async () => { const q = await askSpeed(app, c.rpm || 0); if (q !== null) put({ rpm: q }); } } } : {}),
        ...(N.doc ? { depth: { value: `Ø ${short(2 * N.doc, 2)}`, sub: own('doc'), tap: () => ask('doc', { title: 'Depth per pass, on the Ø', value: short(2 * N.doc, 2), chips: [0.5, 1, 2, 3].filter((x) => x <= most), check: (x) => (x > 0 && x <= most ? null : `Ø ${short(most)} at most`) }, 0.5) } } : {}),
        ...(N.ff ? { finish: { value: short(N.ff), sub: own('ff'), tap: () => ask('ff', { title: 'Feed of the last pass, mm per turn', value: short(N.ff), chips: [0.03, 0.05, 0.08, 0.1], check: (x) => (x > 0 && x <= 1 ? null : 'Between 0 and 1') }) }, spring: { value: c.spring > 0 ? String(c.spring) : 'none', sub: 'tap: once more', tap: () => put({ spring: ((c.spring || 0) + 1) % 4 }) } } : {}) })));
  };
  return { el: box, paint };
}
