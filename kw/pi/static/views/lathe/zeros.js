// ZEROS & LIMITS: where the part is and where the tool may never go. Drive there, press one button, a tick. The ELS keeps the limits
// (they belong to the carriage, not to the zeros) and stops every motion at them; after switching on it asks once if they still fit.
import { h, undoToast, toast } from '../../ui.js';
import { num, short, dia } from './model.js';
import { icon } from '../../icons.js';

const has = (v) => v !== null && v !== undefined;
export function zerosPanel(L) {
  const { app } = L, NAME = { chuck: 'chuck limit', tail: 'tailstock limit', xout: 'X limit' };
  const val = (st, k) => (st.lim && has(st.lim[k]) ? st.lim[k] : null), show = (k, v) => (k === 'xout' ? `Ø${num(dia(v))}` : `Z ${num(v)}`);
  const put = async (k) => { const was = val(L.st, k); try { await app.els.limit(k); } catch (e) { L.err(e); return; } if (was === null) toast(`The ELS stops at the ${NAME[k]} from now on`, 'ok', 4000); else undoToast(`The ${NAME[k]} is new`, () => app.els.limit(k, { pos: was }).catch(L.err)); };
  const drop = async (k) => { const was = val(L.st, k); try { await app.els.limit(k, { clear: true }); } catch (e) { L.err(e); return; } undoToast(`The ${NAME[k]} is cleared`, () => app.els.limit(k, { pos: was }).catch(L.err)); };
  const steps = (st) => {
    const z = st.zero || {}, t = app.tool(app.active.tool), who = t ? ` with ${t.name.replace(/\(.*\)/, '').trim()}` : '';
    return [{ k: 'x', text: 'Touch the bar, type its Ø', sub: z.x ? `X is set${who}` : 'measure it where the tool stands', ok: !!z.x, btn: 'TYPE THE Ø', fn: () => L.measured() },
      { k: 'z', text: 'Touch the face', sub: z.z ? 'Z is set, 0 = the face' : 'the tool tip on the end of the part', ok: !!z.z, btn: 'Z = 0 HERE', fn: () => app.touchOff('z', 0) },
      ...[['chuck', 'Drive close to the jaws', 'the tool never goes nearer to the chuck', 'SET CHUCK LIMIT HERE'], ['tail', 'Drive close to the tailstock', 'only if you use it', 'SET TAILSTOCK LIMIT'], ['xout', 'Drive X out to the end', 'only if something is in the way there', 'SET X LIMIT HERE']].map(([k, text, sub, btn], i) => { const v = val(st, k); return { k, text, sub: v === null ? sub : show(k, v), ok: v !== null, opt: i > 0, btn: v === null ? btn : 'SET AGAIN HERE', fn: () => put(k), clr: v === null ? null : () => drop(k) }; })];
  };
  return {
    key: (st) => JSON.stringify([st.lim, st.zero, app.active, st.alarm]),
    paint(side, st) {
      const S = steps(st), set = st.lim && ['chuck', 'tail', 'xout'].some((k) => val(st, k) !== null), ask = set && st.lim.ok === false, now = ask ? -1 : S.findIndex((s) => !s.ok && !s.opt);
      side.append(h('div.lzh', {}, h('b', {}, 'ZEROS & LIMITS'), h('span', {}, ''), h('button', { onclick: () => L.zeros(false) }, 'CLOSE')));
      if (!st.lim) side.append(h('div.lempty', {}, h('span', {}, 'This version of the ELS has no limits yet. The zeros work.')));
      if (ask) side.append(h('div.lzask', {}, h('div', {}, h('b', {}, `Is the ${val(st, 'chuck') !== null ? 'chuck' : 'old'} limit still right?`), h('span', {}, 'The lathe was off. An axis may have been moved by hand')), h('button', { onclick: () => app.els.limitOk().then(() => { toast('Good. The limits are on', 'ok'); }).catch(L.err) }, 'STILL RIGHT'), h('button', { onclick: () => drop('chuck') }, 'SET AGAIN')));
      S.forEach((s, i) => { if (!st.lim && i > 1) return; side.append(h('div.lz' + (s.ok ? '.done' : i === now ? '.now' : ''), { 'data-z': s.k }, h('i', {}, s.ok ? '✓' : String(i + 1)), h('div', {}, h('b', {}, s.text), h('span', {}, s.sub)), s.clr ? h('button.clr', { 'aria-label': `Clear the ${NAME[s.k]}`, onclick: s.clr }, '✕') : null, h('button' + (i === now ? '.primary' : ''), { onclick: () => s.fn() }, s.ok && i < 2 ? 'AGAIN' : s.btn))); });
    },
    scene(st) {
      const lim = st.lim || {}, far = Math.max(st.z.pos + 12, has(lim.chuck) ? lim.chuck + 6 : 0, 30), right = Math.min(-6, has(lim.tail) ? lim.tail - 6 : 0, st.z.pos < -4 ? st.z.pos - 6 : 0), z = st.zero || {}, s = L.plainScene(st, {});
      return { ...s, room: { z0: Math.floor(right / 5) * 5, z1: Math.ceil(far / 10) * 10, r: s.bar.d / 2 }, dims: [{ id: 'x', type: 'dia', z: Math.max(4, st.z.pos + 4), r: Math.abs(st.x.pos), label: z.x ? 'Ø here' : 'Ø here?', value: num(dia(st.x.pos)), state: 'read', live: true }, ...(has(lim.chuck) ? [{ id: 'chuck', type: 'z', z: lim.chuck, label: 'chuck limit', value: num(lim.chuck), state: 'read', plain: true }] : []), ...(has(lim.tail) ? [{ id: 'tail', type: 'z', z: lim.tail, label: 'tailstock limit', value: num(lim.tail), state: 'read', plain: true }] : []), { id: 'z', type: 'z', z: st.z.pos, label: 'tool at Z', value: num(st.z.pos), state: 'read', live: true, plain: true }] };
    },
    onDim() {}, line: () => null,
  };
}
// the button beside X and Z
export const zerosButton = (L) => h('button.zerobtn', { 'aria-label': 'Zeros and limits', onclick: () => L.zeros(!L.zerosOpen) }, icon('zeros'), h('span', {}, 'ZEROS & LIMITS'));
export const askLimits = (st) => !!(st.lim && st.lim.ok === false && (has(st.lim.chuck) || has(st.lim.tail) || has(st.lim.xout)));

// Does a whole program stay inside the limits? -> '' or the sentence that says what is wrong. moves: x = signed radius, z.
export function programInLimits(moves, lim) {
  if (!lim) return ''; let z1 = -Infinity, z0 = Infinity, r = 0; for (const m of moves) { if (Number.isFinite(m.z)) { z1 = Math.max(z1, m.z); z0 = Math.min(z0, m.z); } if (Number.isFinite(m.x)) r = Math.max(r, Math.abs(m.x)); }
  const over = (v) => short(Math.round(v * 100) / 100, 2);
  if (has(lim.chuck) && z1 > lim.chuck + 0.005) return `The program goes to Z ${short(z1)}: ${over(z1 - lim.chuck)} mm behind the chuck limit`;
  if (has(lim.tail) && z0 < lim.tail - 0.005) return `The program goes to Z ${short(z0)}: ${over(lim.tail - z0)} mm past the tailstock limit`;
  if (has(lim.xout) && r > Math.abs(lim.xout) + 0.005) return `The program goes out to Ø${short(2 * r)}: past the X limit`;
  return '';
}
