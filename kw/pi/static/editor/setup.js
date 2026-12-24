// The settings of a cut, the same tiles in the same order wherever something is cut: tool, material, feed, speed, depth per pass, passes. What they show and what
// a tap does comes from the caller as { tool, material, feed, speed, depth, passes }, each { value, sub, tap, warn, off }; without tap a tile is only read.
// A cut that does not have one leaves it out, or says { off: 'why' }: the tile stays, grey, in its place.
import { h } from '../ui.js';

const ORDER = [['tool', 'tool'], ['material', 'material'], ['feed', 'feed'], ['speed', 'speed'], ['depth', 'depth per pass'], ['passes', 'passes']];
export const setupTiles = (S) => ORDER.filter(([k]) => S[k]).map(([k, label]) => {
  const q = S[k], off = !!q.off;
  return h('button.lt' + (q.word ? '.word' : '') + (q.tap && !off ? '' : '.read') + (off ? '.off' : ''), { 'data-set': k, ...(q.tap && !off ? { onclick: q.tap } : { disabled: true }) }, h('span', {}, label), h('b', {}, off ? '—' : q.value), q.sub || off ? h('i' + (q.warn ? '.warn' : ''), {}, off ? q.off : q.sub) : null);
});
