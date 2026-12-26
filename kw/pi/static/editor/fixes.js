// The faults of the shape (shape.js faults) on the screen, the same on Lathe > Points and on DRO: a strip over the area under the list, the place that is open there
// with its sentence, its fix buttons and ‹ 2 of 5 ›; and the quiet strip of the dips that were LEFT for a groove. What a fix does is here too: each one is ONE step of UNDO.
import { h, toast, undoToast } from '../ui.js';
import { short } from '../views/lathe/model.js';
import { setD } from './solve.js';
import { cut } from './sections.js';
import { bladePlace } from './shape.js';

// the open place for the list and the area: null when none is open
export function fixModel(ed, F) { const n = ed.fixN(); return n === null ? null : { n, of: F.length, kind: F[n].kind, text: F[n].text, points: F[n].points, fixes: F[n].fixes }; }
// the dip that the quiet strip is about (several: ed.leftN walks), null when nothing is left. thick = the metal there is still thicker than the lip
export function leftModel(ed) {
  const { P } = ed, L = P.left(); if (!L.length) return null; const k = ed.leftN % L.length, q = L[k], thick = P.part.known && P.part.max(q.z0, q.z1) > q.d + 0.05, name = q.text.replace('Left for GROOVE: ', '');
  return { n: L.length, k, lip: q.lip, z0: q.z0, z1: q.z1, d: q.d, bottom: q.bottom, name, thick, now: short(P.part.max(q.z0, q.z1)), text: thick ? `Cut first, then GROOVE: ${name}` : q.text };
}

export const faultStrip = (ed, M) => h('button.shapebad', { 'data-k': 'faults', onclick: () => ed.openFault(0) }, h('span', {}, `! ${M.n} ${M.n === 1 ? 'place' : 'places'} to repair`), h('b', {}, '›'));
export function leftStrip(ed, M) {
  // the blade goes where the dip is deepest for its width, and only to the line there: a sloped wall is never cut into. The rest of a wide dip takes more grooves
  const go = async () => { const { P, app } = ed, t = app.tool(app.active.tool), w = Math.max(t && t.width ? Number(t.width) : 2, Number(app.els.st && app.els.st.blade) || 0), at = bladePlace(P.shape, M.z0, M.z1, w);
    if (M.thick) { toast(`Cut the shape first: the metal there is Ø${M.now}, the dip is Ø${short(M.bottom)}`, 'warn', 6000); return; }
    if (!at || at.d > M.d - 0.02) { toast(`The blade is ${short(w)} mm, it does not go into ${M.name} (${short(M.z1 - M.z0)} mm at the top)`, 'warn', 6000); return; }
    P.choose(null); try { await cut(app, 'groove', { z0: at.z, z1: at.z + w, d0: M.d, d1: at.d, bottom: at.d, groove: { z: at.z, name: M.name } }); toast(`GROOVE at ${M.name}: the ${short(w)} mm blade from Z ${short(at.z)} to ${short(at.z + w)}, down to Ø${short(at.d)}`, 'info', 6000); } catch (e) { toast(e.message || String(e), 'err', 5000); } };
  return h('div.leftrow' + (M.thick ? '.thick' : ''), { 'data-k': 'left' }, h('button.leftgo', { 'data-k': 'leftgo', onclick: go }, h('span', {}, M.text), h('i', {}, '›')), M.n > 1 ? h('button', { 'data-k': 'leftnext', 'aria-label': 'Another dip', onclick: () => { ed.leftN = (M.k + 1) % M.n; ed.paint(); } }, `${M.k + 1}/${M.n}`) : null, h('button', { 'data-k': 'takeback', onclick: () => ed.P.leave(M.lip, false) }, 'TAKE BACK'));
}

export function fixArea(ed, M) {
  return h('div.lpact.fixarea', { 'data-k': 'fix', 'data-kind': M.kind }, h('div.fixhead', {}, h('button', { 'data-k': 'fixback', 'aria-label': 'The place before', disabled: M.n ? null : true, onclick: () => ed.walk(-1) }, '‹'), h('b', { 'data-k': 'fixof' }, `${M.n + 1} of ${M.of}`), h('button', { 'data-k': 'fixnext', 'aria-label': 'The next place', disabled: M.n + 1 < M.of ? null : true, onclick: () => ed.walk(1) }, '›'), h('div.sp'), h('button.secx', { 'data-k': 'fixclose', 'aria-label': 'Let it go', onclick: () => ed.let() }, '✕')),
    h('p.fixtext', { 'data-k': 'faulttext' }, M.text), h('div.fixbtns', {}, M.fixes.map((x) => h('button' + (x === M.fixes[0] ? '.primary' : ''), { 'data-fix': x.id, onclick: () => doFix(ed, x) }, x.label))));
}

// ONE change of the points or of the bar, and so ONE step of UNDO
function doFix(ed, x) {
  const { P, S } = ed, names = (x.label || '').replace(/^DELETE /, '');
  if (x.id === 'leave') P.leave(x.point, true);
  else if (x.id === 'delete') P.change(P.pts.filter((p, i) => !x.points.includes(i)), `${names} ${x.points.length > 1 ? 'are' : 'is'} deleted`);
  else if (x.id === 'fresh') { P.newBar(); undoToast('A new bar, nothing is cut. UNDO brings the metal back', P.undo); }
  else if (x.id === 'cap') P.apply((q) => setD(q, x.points, x.to, false), { text: `${x.points.map((i) => P.pts[i].name).join(', ')} ${x.points.length > 1 ? 'are' : 'is'} Ø${short(x.to)} now` });
  else if (x.id === 'bar') P.barSheet();
  else if (x.id === 'even') P.even();
  else if (x.id === 'limits') { if (S.more) S.more('stick'); }
}
