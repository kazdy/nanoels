// The list of points beside the drawing, in the order of the drawing: the first row is the point next to the chuck (left), points without Ø or Z stand at the end.
// A row is pulled up or down by its grip: the owner's own order (points.js: P.reorder).
// It is ONE element that stays: a refresh changes what is different in it and never scrolls it. It scrolls by itself only to show something that is new to the eye:
//   a point chosen on the drawing (with its neighbours above and below), a new point (lit for a moment), what UNDO brought back. A tap on a row moves only the
//   part of that row that was cut off. Letting go moves nothing, not even when the column gets taller: then an empty tail keeps the rows where they are.
import { h, holdable } from '../ui.js';
import { pointSheet } from './pointsheet.js';
import { swipe, reorder } from './gestures.js';

const LIT = 1600;
export function pointRows(ed, gone) {
  const { P } = ed, root = h('div.lpts.scroll'), tail = h('div.ltail'), E = new Map(); root.append(tail); holdable(root, '.pgo', (el) => { const e = el.closest('.lpt'); if (e && ed.may()) pointSheet(ed, e.i); });
  let R = [], top = 0, seen = null, todo = null, due = false, tailOk = false, byRow = false;
  const add = (e, k, off) => h('button.add', { 'data-noswipe': 1, disabled: off ? true : null, onclick: () => P.askInto(e.i, k) }, `add ${k === 'd' ? 'Ø' : 'Z'}`);
  const make = () => { const e = h('div.lpt'); reorder(root, e, '.grip', { may: () => ed.may(), rows: () => R.filter((r) => r.ok).map((r) => E.get(r.key)), put: (k) => P.reorder(e.i, k) }); swipe(e, () => { if (!ed.may()) return; gone(); P.remove(e.i); }); return e; };
  const fill = (e, r, off) => {
    const s = JSON.stringify([r.name, r.d, r.z, r.ok, off]); e.i = r.i; e.dataset.i = r.i; if (e.sig === s) return; e.sig = s; if (off) e.dataset.noswipe = 1; else delete e.dataset.noswipe;
    e.replaceChildren(...(r.ok ? [h('span.grip' + (off ? '.off' : ''), { 'data-noswipe': 1, 'aria-label': `Pull ${r.name} to another place` })] : []), h('button.pgo', { onclick: () => { byRow = true; ed.take({ edge: { pt: e.i } }); byRow = false; } }, h('i', {}, r.name), r.d === null ? null : h('b', {}, `Ø${r.d}`), r.z === null ? null : h('b', {}, `Z ${r.z}`)), ...(r.d === null ? [add(e, 'd', off)] : r.z === null ? [add(e, 'z', off)] : []));
  };
  const light = (k) => { const e = E.get(k); if (!e) return; e.classList.remove('fresh'); void e.offsetWidth; e.classList.add('fresh'); clearTimeout(e.lit); e.lit = setTimeout(() => e.classList.remove('fresh'), LIT); };
  root.addEventListener('scroll', () => { if (!root.clientHeight) return; top = root.scrollTop; const t = Math.max(0, Math.round(top + root.clientHeight - high())); if (t < tail.offsetHeight) tail.style.height = `${t}px`; });
  const high = () => R.length * (E.size ? E.values().next().value.offsetHeight : 0);
  return {
    root,
    // M = the model of the panel (panel.js): rows, sel and from = the indexes of the target and of the point it is measured from, run, undo
    show(M, hint) {
      if (root.isConnected && root.clientHeight) top = root.scrollTop; const names = {}, was = seen, key = (r) => { const n = names[r.name] = (names[r.name] || 0) + 1; return n > 1 ? `${r.name}#${n}` : r.name; };
      root.classList.toggle('own', M.own); R = M.rows.map((r) => ({ ...r, key: key(r) })); const on = new Set(R.map((r) => r.key)); for (const [k, e] of E) if (!on.has(k)) { e.remove(); E.delete(k); }
      root.querySelector('.lempty')?.remove(); if (!R.length) root.prepend(h('div.lempty', {}, h('b', {}, 'No points yet.'), h('span', {}, hint)));
      R.forEach((r, n) => { let e = E.get(r.key); if (!e) E.set(r.key, e = make()); fill(e, r, M.run); e.classList.toggle('sel', r.i === M.sel); e.classList.toggle('from', r.i === M.from); e.classList.toggle('loose', !r.ok); e.classList.toggle('bad', !!r.bad); if (root.children[n] !== e) root.insertBefore(e, root.children[n] || tail); });
      const of = (i) => R.find((r) => r.i === i)?.key ?? null, val = Object.fromEntries(R.map((r) => [r.key, `${r.d} ${r.z}`])), rank = Object.fromEntries(R.map((r, n) => [r.key, n])), redo = M.head.undo.split('/')[1]; const fx = M.fix ? `${M.fix.n}|${M.fix.kind}|${M.fix.points.join()}` : ''; seen = { sel: of(M.sel), from: of(M.from), val, rank, redo, n: R.length, fx }; due = true; tailOk = !was || seen.n >= was.n; const goFix = M.fix && M.focus !== null && M.focus !== undefined && fx !== (was ? was.fx : '') ? of(M.focus) : null;
      if (!was) { todo = goFix ? { key: goFix, near: true } : seen.sel ? { key: seen.sel, near: true } : null; return; }
      const fresh = R.filter((r) => !(r.key in was.val)), other = R.filter((r) => was.val[r.key] !== val[r.key]), sel = seen.sel;
      if (fresh.length === 1) { todo = { key: fresh[0].key, near: true }; light(fresh[0].key); } else if (redo !== was.redo && !sel && other.length && other.length <= 3) { todo = { key: other[0].key, near: true }; for (const r of other) light(r.key); }
      if (sel && sel !== was.sel && sel !== was.from) todo = { key: sel, near: !byRow }; else if (sel && sel === was.sel && was.val[sel] !== val[sel] && was.rank[sel] !== rank[sel]) todo = { key: sel, near: true }; if (goFix) todo = { key: goFix, near: true };      // a new Z took it to another place
    },
    // after the column is laid out: the list stays where it was, or shows what there is to show
    settle() {
      const H = root.clientHeight; if (!due || !H) return; due = false; const all = high(), h1 = all / (R.length || 1), k = todo ? R.findIndex((r) => r.key === todo.key) : -1; let want = top;
      if (k >= 0) { const a = h1 * (todo.near ? Math.max(0, k - 1) : k), b = h1 * (todo.near ? Math.min(R.length, k + 2) : k + 1); if (b - a > H + 1) want = Math.max(0, h1 * (k + 0.5) - H / 2); else if (a < want) want = a; else if (b > want + H) want = b - H; } todo = null;
      if (!tailOk) want = Math.min(want, Math.max(0, all - H)); tail.style.height = `${want > 0 ? Math.max(0, Math.round(want + H - all)) : 0}px`; if (Math.abs(root.scrollTop - want) > 0.5) root.scrollTop = want; top = root.scrollTop;
    },
  };
}
