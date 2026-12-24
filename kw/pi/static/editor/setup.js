// The settings of a cut, the same tiles in the same order wherever something is cut: tool, material, feed, speed, depth per pass. What they show and what a
// tap does comes from the caller as { tool, material, feed, speed, depth }, each { value, sub, tap, warn }; without tap a tile is only read.
import { h } from '../ui.js';

const ORDER = [['tool', 'tool'], ['material', 'material'], ['feed', 'feed, mm per turn'], ['speed', 'speed'], ['depth', 'depth per pass']];
export const setupTiles = (S) => ORDER.filter(([k]) => S[k]).map(([k, label]) => { const q = S[k]; return h('button.lt' + (q.word ? '.word' : '') + (q.tap ? '' : '.read'), { 'data-set': k, ...(q.tap ? { onclick: q.tap } : { disabled: true }) }, h('span', {}, label), h('b', {}, q.value), q.sub ? h('i' + (q.warn ? '.warn' : ''), {}, q.sub) : null); });
