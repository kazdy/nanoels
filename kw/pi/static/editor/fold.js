// MORE / LESS: a part of a column that is folded, and remembered. Every column asks for its own key; the answer is the same the next time.
import { h } from '../ui.js';

const KEY = 'kw-folds';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
export const isOpen = (id) => !!load()[id];
export const setOpen = (id, v) => { const o = load(); if (v) o[id] = 1; else delete o[id]; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* sandboxed page: kept until reload */ } };
// the button and the part under it; again() paints the column anew when it is tapped
export function fold(id, body, again) {
  const open = isOpen(id);
  return [h('button.fold' + (open ? '.on' : ''), { 'data-fold': id, 'aria-expanded': String(open), onclick: () => { setOpen(id, !open); again(); } }, open ? 'LESS' : 'MORE'), ...(open ? [body] : [])];
}
