// THE readout of an axis, one for DRO and Lathe: the big number is where the tool is, or, once there is a target, how much is left to it (blue, green on
// target) with "to go to P3 · Z 1.478" above it, "now Z 1.512" beside it and a bar below that fills as the tool arrives. The target is decided by Lathe (L.read):
// the point that is chosen, or a typed GO TO. Without a target there is no bar at all, so moving Z can never move anything under X.
import { h } from './ui.js';
import { num } from './views/lathe/model.js';

// The two buttons beside a readout, one component for both screens: SET Ø / SET Z (ZERO in INC) and GO TO, which is CANCEL while the axis has a target: it lets go of the
// chosen point (of both when two are chosen) or of the typed place. from = the screen ZEROS goes back to; after = that screen paints again
export function axisKeys(lathe, k, { from = null, after = () => {} } = {}) {
  const get = () => (typeof lathe === 'function' ? lathe() : lathe), set = h('button.kset', { onclick: () => { get().first(k, from); after(); } }), go = h('button.kgo', { onclick: () => { const L = get(); if (L.goal(k)) L.cancelGo(k); else L.askGo(k); after(); } }, 'GO TO');
  const put = (b, t) => { if (b.textContent !== t) b.textContent = t; };
  return { root: h('div.axk', {}, set, go), paint(R) { put(set, R.inc ? 'ZERO' : k === 'x' ? 'SET Ø' : 'SET Z'); put(go, R.has ? 'CANCEL' : 'GO TO'); go.disabled = !R.has && get().locked(); } };
}
// L: Lathe or a function that gives it (the DRO is built before it); big: the large size of the DRO; type: a tap on the digits (then the readout is a button)
export function readout(lathe, k, { big = false, type = null } = {}) {
  const get = () => (typeof lathe === 'function' ? lathe() : lathe), left = h('span'), right = h('span'), n = h('b.rdn', {}, '—'), fill = h('i'), K = k.toUpperCase();
  const root = h((type ? 'button.dval' : 'div') + '.rd' + (big ? '.big' : ''), type ? { 'aria-label': `Type ${K}`, onclick: type } : {}, h('div.rdt', {}, left, right), n, h('div.rdb', {}, fill));
  const set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  return {
    root,
    paint() {                                                              // returns what L.read said, the screens need it for their keys
      const L = get(), st = L.st, R = L.read(k); if (!st) { set(n, '—'); set(left, ''); set(right, ''); root.className = `rd${big ? ' big' : ''}`; fill.style.width = 0; return R; }
      const { has, inc } = R, off = st[k].ena === false, t = num(R.v);
      set(left, has ? (R.hit ? `on ${R.name || 'target'}` : `to go to ${R.name ? R.name + (big ? ` · ${R.goal}` : '') : R.goal}`) : inc ? 'from here' : ''); set(right, has || inc ? `now ${R.now}` : off ? 'axis is off' : '');
      root.className = `rd${big ? ' big' : ''}${has && !R.hit ? ' aim' : ''}${R.hit ? ' here' : ''}${has || inc || off ? ' top' : ''}`;
      fill.style.width = has ? `${Math.round(100 * (1 - Math.min(1, Math.abs(R.v) / L.from[k])))}%` : '0%'; set(n, t); n.className = `rdn${t.length === 7 ? ' long' : t.length > 7 ? ' xlong' : ''}`; return R;
    },
  };
}
