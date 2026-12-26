// The settings of a cut, the same tiles in the same order wherever something is cut: tool, material, feed, speed, depth per pass, passes. What they show and what
// a tap does comes from the caller as { tool, material, feed, speed, depth, passes }, each { value, sub, tap, warn, off }; without tap a tile is only read.
// A cut that never has one leaves it out (the next tiles move up, the order stays); { off: 'why' } is for one that is only missing for now (no material yet): grey, in its place.
// A cut may use a place for what matters to it: { label: 'blade', ... } (Cutoff: blade and chip break).
import { h } from '../ui.js';

const ORDER = [['tool', 'tool'], ['material', 'material'], ['feed', 'feed'], ['speed', 'speed'], ['depth', 'depth per pass'], ['passes', 'passes'], ['finish', 'finish feed'], ['spring', 'spring passes']];
export const setupTiles = (S) => ORDER.filter(([k]) => S[k]).map(([k, label]) => {
  const q = S[k], off = !!q.off;
  return h('button.lt' + (q.word ? '.word' : '') + (q.tap && !off ? '' : '.read') + (off ? '.off' : ''), { 'data-set': k, ...(q.tap && !off ? { onclick: q.tap } : { disabled: true }) }, h('span', {}, q.label || label), h('b', {}, off ? '—' : q.value), q.sub || off ? h('i' + (q.warn ? '.warn' : ''), {}, off ? q.off : q.sub) : null);
});
