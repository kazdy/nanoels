// The column of ONE CUT beside the drawing (a tab of Lathe: Taper, Turn ...). The same column everywhere: the numbers of the cut (a tap types, a pull changes,
// the one that is worked out says calc), what is not needed all the time folded under MORE, the settings of every cut in the same order (setup.js), and the
// one big button at the bottom. The tab only says WHAT the cut is; it makes no field, no picture of its own.
//   C = { id, name, info: { text, warn }, numbers: [N], actions: [element], bar: [button] (beside MORE), more: [N | element], settings: { tool, material, feed, speed, depth, passes }, foot: [element] }
//   N = { k, label, value, sub, calc, edit, tap(), pull() -> { value, step, min, max, set(v), end() } | null, make() = the badge: this number follows }
import { h } from '../ui.js';
import { setupTiles } from './setup.js';
import { fold } from './fold.js';
import { pullNumber } from './gestures.js';

export function numberTile(t) {
  const b = h('button', { 'data-size': t.k, disabled: t.edit === false ? true : null, onclick: t.tap }, h('span', {}, t.label, t.calc ? h('em', {}, 'calc') : null), h('b', {}, t.value ?? 'not set'), t.sub ? h('i', {}, t.sub) : null);
  if (t.edit !== false && t.pull) pullNumber(b, t.pull);
  return h('div.sz' + (t.calc ? '.calc' : '') + (t.make ? '.has' : '') + (t.value === null || t.value === undefined ? '.blank' : ''), {}, b, t.make ? h('button.szlock.follow', { 'data-calc': t.k, 'data-noswipe': 1, 'aria-label': `Work out ${t.label} from the others`, onclick: t.make }, 'calc') : null);
}

// three calm groups, always in this order and place: the sizes (with what belongs to them), the row of buttons (MORE, PASS BY PASS, TOOL AWAY), the settings. MORE
// takes the place of the settings while it is open, so nothing is ever half visible. The foot (one line, CLEAR, the big button) is the same on every tab.
export function paintCut(ed, side, C) {
  const foot = C.foot || [], body = h('div.cutbody.scroll'), again = () => ed.paint(), bar = C.bar || [];
  const sizes = h('div.cutg.sizes', {}, h('div.secinfo' + (C.info.warn ? '.warn' : ''), { 'data-k': 'cutinfo' }, h('b', {}, C.name), C.info && C.info.text ? ` \u00b7 ${C.info.text}` : ''), h('div.secsizes' + (C.numbers.length > 4 && !C.numbers.some((n) => n.make) ? '.many' : ''), {}, C.numbers.map(numberTile)), ...(C.actions || []));
  let third = h('div.ltiles.cutset', {}, setupTiles(C.settings || {})), row = bar;
  if (C.more && C.more.length) { const [b, ...rest] = fold(`cut-${C.id}`, h('div.secsizes' + (C.more.length > 4 ? '.many' : ''), {}, C.more.map((q) => (q.nodeType ? q : numberTile(q)))), again); row = [b, ...bar]; if (rest.length) third = h('div.cutg.more', {}, ...rest); }
  body.append(sizes, ...(row.length ? [h('div.cutbar', {}, ...row)] : []), third);
  side.append(h('div.secpanel.cut', { 'data-k': 'cut', 'data-cut': C.id }, body, ...(foot.some((e) => e && e.classList && e.classList.contains('lsay')) ? [] : [h('div.lsay.none')]), ...foot));
}
