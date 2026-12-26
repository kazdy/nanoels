// What the ELS says about a cycle and what it offers in every cycle, in the words of the Nextion (h5/kw_ui.cpp): the state (status field state / phase),
// PASS BY PASS (status pbp: the size of the next pass) and TOOL AWAY / BACK TO CUT (status away). Used by every cut column and by the run column.
import { h, numpad } from '../../ui.js';
import { MODE, short } from './model.js';
import { cap } from './cycle.js';

export const canPbp = (st) => [MODE.TURN, MODE.FACE, MODE.THREAD].includes(st.mode) && !st.cutoff;
const away = (st) => st.away || { on: false, trip: false, ask: '', can: false, op: 0, cut: null, park: null };
// the word of the machine for the top line: READY, CUTTING 2 of 5, GOING BACK, NEXT PASS?, TOOL AWAY ... '' = the screen has its own
export const stateWord = (st) => (typeof st.state === 'string' ? st.state : '');
export const stateClass = (st) => ({ cutting: 'run', approach: 'run', back: 'run', away: 'pause', held: 'pause', next: 'ready', ready: 'ready', done: 'done', stopped: 'idle' }[st.phase] || 'idle');

// the size of the next pass in pass by pass: Ø off (Face: mm along Z; Thread: Ø deeper, 0 = the ELS suggests)
export async function askTake(L) {
  const st = L.st, face = st.mode === MODE.FACE, thr = st.mode === MODE.THREAD, p = st.pbp || {};
  const v = await numpad({ title: face ? 'How deep is the next pass?' : thr ? 'How much deeper is the next pass?' : 'How much off the Ø in the next pass?', unit: 'mm', value: p.take > 0 ? short(p.take) : '', hint: p.at != null ? `${face ? 'now Z' : 'now Ø'} ${short(p.at)}` : '', chips: [...(thr ? [{ label: `suggested${p.suggest ? ` ${short(p.suggest, 3)}` : ''}`, value: 0 }] : []), 0.05, 0.1, 0.2, 0.5], check: (q) => (q > 20 ? 'A pass takes 0.01 to 20 mm' : q < 0.01 && !(thr && q === 0) ? 'A pass takes 0.01 to 20 mm' : null) });
  if (typeof v === 'number' && L.sameJob(st)) L.app.els.pbp({ take: v }).catch(L.err);
}
// the depth and passes tiles of the settings while pass by pass is on: the next pass instead of the plan
export function pbpSettings(L, st) {
  const p = st.pbp, face = st.mode === MODE.FACE, u = face ? '' : 'Ø ', run = st.on || st.paused;
  return { depth: { value: p.take > 0 ? `${u}${short(p.take, 3)}` : st.mode === MODE.THREAD && p.suggest ? `${short(p.suggest, 3)}` : 'set', sub: p.take > 0 ? (p.last ? 'the last pass' : 'next pass') : st.mode === MODE.THREAD ? 'suggested' : 'next pass', warn: !(p.take > 0 || st.mode === MODE.THREAD), tap: run ? null : () => askTake(L) },
    passes: { value: `pass ${p.n + 1}`, sub: p.next != null ? `to ${face ? 'Z' : 'Ø'} ${short(p.next)}` : 'one at a time' } };
}
// the two buttons of the bar under the numbers: PASS BY PASS (on = one pass per START) and TOOL AWAY / BACK TO CUT. Short words: they share the row with MORE
export function runButtons(L, st) {
  const { app } = L, out = [], a = away(st), run = st.on || st.paused, b = (k, cls, text, o = {}) => h(`button.cutact${cls}`, { 'data-k': k, 'aria-label': o.say || text, ...o.on }, text);
  if (canPbp(st)) out.push(b('pbp', st.pbp ? '.sel' : '', st.pbp ? '✓ PASS BY PASS' : 'PASS BY PASS', { say: st.pbp ? 'Pass by pass is on: tap for all passes' : 'Pass by pass: one pass for every START', on: { disabled: run ? true : null, onclick: () => app.els.pbp({ on: !st.pbp }).catch(L.err) } }));
  if (a.on) out.push(b('away', '.go', 'BACK TO CUT', { on: { onclick: () => app.els.away().catch(L.err) } }));
  else if (a.trip) out.push(b('away', '', 'GOING AWAY…', { on: { disabled: true } }));
  else if (a.ask) out.push(b('away', '.sel', a.ask === 'back' ? 'BACK TO CUT' : 'TOOL AWAY', { say: 'waits for START on the panel', on: { disabled: true } }));
  else out.push(b('away', '', 'TOOL AWAY', { on: { disabled: a.can || run ? null : true, onclick: () => app.els.away().catch(L.err) } }));
  return out;
}
// what the big button says while the ELS waits: the tool is away, or it asks before it moves
export function awayCap(st) {
  const a = away(st); if (a.ask === 'away') return cap('green', 'START on the panel', 'the tool drives away. Is the way clear?'); if (a.ask === 'back' || a.on && st.setup) return cap('green', 'START on the panel', `back to the cut${a.op ? `, pass ${a.op}` : ''}. Is the way clear?`);
  if (a.on) return cap('white', 'TOOL AWAY', 'measure, then BACK TO CUT'); return null;
}
