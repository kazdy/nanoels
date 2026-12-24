// UNDO and REDO, one way for every place where a shape is changed (Points, DRO, Part; later the common editor). It keeps whole states: get() gives the
// present one, set(state) puts one back. keep() is called BEFORE a change, or note() AFTER it when the change was made in place.
import { h } from '../ui.js';

export function history(get, set, max = 100) {
  const past = [], future = []; let now = null;
  const H = {
    keep() { past.push(get()); if (past.length > max) past.shift(); future.length = 0; },
    note() { const s = get(); if (s === now) return; if (now !== null) { past.push(now); if (past.length > max) past.shift(); future.length = 0; } now = s; },
    undo() { if (!past.length) return false; future.push(get()); const s = past.pop(); now = s; set(s); return true; },
    redo() { if (!future.length) return false; past.push(get()); const s = future.pop(); now = s; set(s); return true; },
    canUndo: () => past.length > 0, canRedo: () => future.length > 0, get size() { return `${past.length}/${future.length}`; },
    clear() { past.length = future.length = 0; now = get(); },
    each(f) { for (const A of [past, future]) A.forEach((s, i) => { A[i] = f(s); }); },      // another zero: the old states get the new numbers too
  };
  return H;
}
// the two buttons, the same everywhere; before = what has to be let go first
export const undoButtons = (H, before = () => {}) => ['UNDO', 'REDO'].map((t) => { const u = t === 'UNDO'; return h('button.undobtn', { disabled: (u ? H.canUndo() : H.canRedo()) ? null : true, onclick: () => { before(); (u ? H.undo : H.redo)(); } }, t); });
