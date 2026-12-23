// Which tap, which die: the usual sizes M3 to M12 as tiles, coarse and fine, right or left hand. One tap and it is chosen.
// pickThreadTool(app, { kind, d, pitch, left }, { kinds: both kinds can be chosen, title }) -> { kind, d, pitch, left } | null
import { h, clear, sheet } from '../ui.js';
import { THREADS, drillFor, barFor, dieSize, labelOf } from '../tapdie.js';
import { toolIcon } from '../tooldraw.js';
import { numpad } from './create.js';

export function pickThreadTool(app, now = {}, { kinds = false, title = '' } = {}) {
  return new Promise((resolve) => {
    let kind = now.kind === 'die' ? 'die' : 'tap', left = !!now.left, out = null, close = null; const box = h('div.tp'), done = (d, pitch) => { out = { kind, d, pitch, left }; close(); };
    const own = (d, p) => app.tools.some((t) => t.kind === kind && Math.abs(t.d - d) < 1e-3 && Math.abs((t.pitch || 0) - p) < 2e-3 && !!t.left === left);
    const need = (d, p) => (kind === 'die' ? `bar Ø${barFor(d, p)}` : `drill Ø${drillFor(d, p)}`);
    const seg = (L, get, set) => h('div.seg', {}, L.map(([k, l]) => h('button' + (get() === k ? '.on' : ''), { onclick: () => { set(k); paint(); } }, l)));
    const pic = () => { const cv = h('canvas'); requestAnimationFrame(() => toolIcon(cv, { slot: 'tail', kind, d: 8, pitch: 1.25, ...dieSize(8, 1.25), out: 60 }, { pad: 2 })); return cv; };
    const tiles = (L) => h('div.tp-grid', {}, L.map((t) => h('button.ptile' + (now.d && Math.abs(t.d - now.d) < 1e-3 && Math.abs(t.pitch - now.pitch) < 2e-3 && kind === (now.kind || kind) && left === !!now.left ? '.on' : ''), { 'data-thread': t.label, onclick: () => done(t.d, t.pitch) }, h('b', {}, t.label), h('span', {}, need(t.d, t.pitch)), kind === 'die' ? h('span', {}, `die Ø${t.od}`) : null, own(t.d, t.pitch) ? h('i', {}, 'in Tools') : null)));
    async function other() {
      const d = await numpad({ title: `${kind === 'die' ? 'Die' : 'Tap'}: thread Ø`, unit: 'mm', value: now.d || '', check: (q) => (q >= 1 && q <= 30 ? null : 'from 1 to 30') }); if (!(d > 0)) return;
      const p = await numpad({ title: `Pitch of ${labelOf(d, 0).replace(/×.*/, '')}`, unit: 'mm', chips: [0.5, 0.75, 1, 1.25, 1.5, 2], check: (q) => (q > 0 && q <= d / 3 ? null : 'not a usual pitch for this Ø') }); if (p > 0) done(d, p);
    }
    const paint = () => { clear(box).append(h('div.row', {}, kinds ? seg([['tap', 'Tap, in a hole'], ['die', 'Die, on a bar']], () => kind, (v) => { kind = v; }) : h('span.dim', {}, kind === 'die' ? 'the die cuts on a bar that is a little thinner' : 'the tap cuts in a drilled hole'), h('div.sp'), pic(), seg([[false, 'Right'], [true, 'Left']], () => left, (v) => { left = v; })),
      h('div.label', {}, 'Coarse, the usual one'), tiles(THREADS.filter((t) => !t.fine)), h('div.label', {}, 'Fine'), tiles(THREADS.filter((t) => t.fine)), h('div.row.end', {}, h('button.big', { onclick: () => other() }, 'OTHER SIZE'))); };
    close = sheet({ title: title || (kinds ? 'Which tap or die?' : kind === 'die' ? 'Which die?' : 'Which tap?'), width: 1100, body: () => { paint(); return box; }, onClose: () => resolve(out) });
  });
}
