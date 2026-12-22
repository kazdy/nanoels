// Quick choice of a feed or a thread: big tiles, one tap. A thread sets THREAD mode, pitch, both diameters and passes.
import { h, clear, fmt, numpad } from '../ui.js';
import { FEEDS, METRIC, INCH, MODE, rootDia, boreDia, threadPasses, prepDia } from '../threads.js';
import { cutting } from '../cutting.js';

// what the ELS gets for a thread: Z sizes stay as they are
export const threadSetup = (p, { left = false, aux = true } = {}) => ({ mode: MODE.THREAD, pitch: left ? -p.pitch : p.pitch, starts: 1, passes: threadPasses(p), aux, pick: p.i, xo: -p.dia / 2, xi: -(aux ? rootDia(p) : boreDia(p)) / 2 });

// before the thread: the bar turned to 0.1 pitch under the nominal Ø, or the hole bored; the thread is remembered
export const prepSetup = (p, aux) => ({ mode: MODE.TURN, pitch: 0.1, starts: 1, passes: 3, aux, pick: p.i, [aux ? 'xi' : 'xo']: -prepDia(p, aux) / 2 });

export function openPicker(app, tab, { onFeed, onThread }) {
  const st = app.els.st || {};
  let left = st.pitch < 0 && st.mode === MODE.THREAD, aux = st.aux !== false;
  const back = h('div.overlay'), body = h('div.picktiles', {}), info = h('div.dim.small', { style: { minHeight: '20px' } }, '');
  const close = () => back.remove();
  const tabs = h('div.seg', {}, ...[['feed', 'Feed'], ['metric', 'Metric thread'], ['inch', 'Inch / G thread']].map(([k, l]) => h('button', { 'data-k': k, onclick: () => { tab = k; paint(); } }, l)));
  const hand = h('button', { onclick: () => { left = !left; paint(); } }), side = h('button', { onclick: () => { aux = !aux; paint(); } });
  const type = h('button', { onclick: async () => { const v = await numpad({ title: tab === 'feed' ? 'Feed' : 'Thread pitch', unit: 'mm/rev', value: Math.abs(st.pitch || 0) }); if (v > 0) { close(); onFeed(v, tab !== 'feed'); } } }, 'Type it');
  function paint() {
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.k === tab);
    hand.style.display = side.style.display = tab === 'feed' ? 'none' : '';
    hand.textContent = left ? 'Left hand' : 'Right hand'; hand.classList.toggle('on', left);
    side.textContent = aux ? 'Outside (bolt)' : 'Inside (nut)'; side.classList.toggle('on', !aux);
    clear(body);
    if (tab === 'feed') {
      const mat = app.material((app.program && app.program.material) || 'c45'), dia = Math.max(10, 2 * Math.abs(st.x ? st.x.pos : 15));
      const cd = (kind) => { const c = mat && cutting({ material: mat, kind, dia, machine: app.machine }); return c && !c.error ? c.f : null; };
      const rough = cd('rough'), fin = cd('finish'), near = (v) => FEEDS.reduce((a, b) => (Math.abs(b.pitch - v) < Math.abs(a.pitch - v) ? b : a));
      for (const p of FEEDS) {
        const ra = p.pitch * p.pitch / (31.2 * 0.4) * 1000;      // theoretical Ra in µm for a 0.4 mm nose
        const tag = fin && p === near(fin) ? 'finishing' : rough && p === near(rough) ? 'roughing' : '';
        body.append(h('button.picktile' + (Math.abs(Math.abs(st.pitch) - p.pitch) < 1e-6 && st.mode !== MODE.THREAD ? '.on' : ''), { onclick: () => { close(); onFeed(p.pitch); } },
          h('b', {}, p.pitch.toFixed(2)), h('span', {}, `Ra ~${ra < 10 ? ra.toFixed(1) : Math.round(ra)} µm`), tag ? h('i', {}, `${tag} ${mat.name.split(' ')[0]}`) : h('i.off', {}, p.sub)));
      }
      info.textContent = 'mm per spindle turn. Ra is for a 0.4 mm nose radius.';
    } else {
      for (const p of tab === 'metric' ? METRIC : INCH) body.append(h('button.picktile' + (st.mode === MODE.THREAD && st.pick === p.i ? '.on' : ''), { onclick: () => { close(); onThread(p, { left, aux }); } },
        h('b', {}, p.label), h('span', {}, `pitch ${fmt(p.pitch)}`), h('i.off', {}, aux ? `Ø${fmt(p.dia, 2)} → ${fmt(rootDia(p), 2)}` : `bore ${fmt(boreDia(p), 2)}`)));
      info.textContent = aux ? 'The bar has to be on size first: after picking, "First: the bar" turns it.' : 'The hole has to be on size first: after picking, "First: the hole" bores it.';
    }
  }
  paint();
  back.append(h('div.dialog', { style: { width: '1000px', maxWidth: '1000px' } }, h('div.row', {}, tabs, h('div.sp'), hand, side, type, h('button.ghost', { onclick: close }, '✕')), body, info));
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.getElementById('layer').append(back);
}
