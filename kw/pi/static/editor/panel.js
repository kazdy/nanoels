// The one column beside the drawing. What it shows is a plain object first (panelModel): the key of the panel is that object as text, so the column is painted
// again exactly when something in it changed, also when it comes from the part. paintPanel puts the same object on the screen.
import { h, toast, numpad, sheet } from '../ui.js';
import { num, short, dia } from '../views/lathe/model.js';
import { undoButtons } from './history.js';
import { complete, SAME_Z } from './shape.js';
import { locksOf, tieOf, setLine, setLock, lockPoint, angleOf, nextOf, nameOf, movedText } from './solve.js';
import { sectionName, cutsFor, edgeCuts, edgeOf, cut } from './sections.js';
import { litOf, pairOf } from './scene.js';
import { sizeOf, askSize, pullSize } from './sizes.js';
import { slopeOf, setStairs, stepTo, sizeText, autoSize } from './handsteps.js';
import { pullNumber } from './gestures.js';
import { fixModel, leftModel, fixArea, faultStrip, leftStrip } from './fixes.js';

const deg = (a) => `${short(a, a < 10 ? 2 : 1)}°`, val = (v) => (v === null || v === undefined ? 'add' : num(Number(v)));
export function panelModel(ed) {
  const { P, app, S } = ed, st = app.els.st, F = P.shape, run = !ed.may(), head = { undo: P.hist.size, line: P.lines.length }; if (ed.measure.on) return { is: 'measure', m: ed.measure.model }; if (ed.asking) return { is: 'choose', items: ed.asking.map((q) => [q.name, q.sub]) }; if (ed.adding) return { is: 'line', run };
  const e = P.sel && P.sel.edge, q = e && e.pt === undefined ? edgeOf(P, e) : null, two = pairOf(P);
  if (q) return { is: 'edge', run, name: q.line ? 'Helper line' : q.name, info: q.line ? 'It cuts nothing. Pull it, or tap its size' : q.wall ? `Ø${short(q.lo)} to Ø${short(q.hi)}` : `Ø${short(q.d)}`, id: q.line ? `ln-${q.line.id}` : null, line: q.line || null, size: q.line ? (q.line.z !== undefined ? ['Z', num(q.line.z)] : ['Ø', num(q.line.d)]) : null, strip: q.wall ? stripOf(P, q.wall.a, q.wall.step) : null, cuts: edgeCuts(q, P), s: q.z === null ? null : { z0: q.z, z1: q.z, d0: q.d, d1: q.d, before: q.lo } };
  const s = two ? null : litOf(P); if (s) return { is: 'section', run, ...sectionModel(ed, s, st) };
  const FL = P.shape.nodes.length ? P.faults() : [], fix = fixModel(ed, FL), i = P.picked(), [a, b] = two ? two.map((n) => P.pts[n]) : [];
  return { is: 'list', run, head, own: !!P.route(), rows: rows(P, fix), sel: i, fix, focus: fix ? P.order().find((n) => fix.points.includes(n)) ?? null : null, from: two ? two[0] : -1, point: i < 0 ? null : pointModel(ed, i, edgeOf(P, { pt: i })), pair: two ? { from: nameOf(P.pts, two[0]), dz: num(Number(b.z) - Number(a.z)), dd: num(Number(b.d) - Number(a.d)) } : null,
    even: F.even && i < 0 ? { to: F.even.to, names: F.even.points.map((n) => P.pts[n].name).join(', ') } : null, cut: S.who === 'els' ? F.nodes.length > 0 : null, ok: !FL.length, bad: FL.length ? { n: FL.length } : null, left: FL.length ? null : leftModel(ed) };
}
const armed = (app, i) => !!(app.lathe && app.lathe.go && app.lathe.go.pt === i);      // GO THERE is on at this point (a tap alone only shows the way)
// the rows in the order of the drawing or of the owner (points.js: P.order); what is not on the drawing yet stands at the end
const rows = (P, fix) => P.order().map((i) => { const p = P.pts[i], v = (q) => (q === null || q === undefined || q === '' ? null : num(Number(q))); return { i, name: nameOf(P.pts, i), d: v(p.d), z: v(p.z), ok: complete(p), ...(fix && fix.points.includes(i) ? { bad: true } : {}) }; });
const pointModel = ({ P, app }, i, e) => { const p = P.pts[i], miss = p.z === null || p.z === '' ? 'add Z first' : 'add Ø first'; return { i, name: nameOf(P.pts, i), d: val(p.d), z: val(p.z), ld: !!p.ld, lz: !!p.lz, c: p.c || 0, go: armed(app, i), cuts: e ? edgeCuts(e, P) : ['chamfer', 'groove', 'cutoff'].map((k) => [k, k.toUpperCase(), miss]), s: e ? { name: e.name, z0: e.z, z1: e.z, d0: Math.max(e.d, e.hi), d1: Math.max(e.d, e.hi), before: e.lo } : null }; };
// STEP and SLOPE between two points: a = the point the line starts at. Not offered for a cylinder (same Ø) or a shoulder (same Z): there both are the same
function stripOf(P, a, step) {
  const i = a ?? step; if (i === null || i === undefined) return null; const b = nextOf(P.pts, i); if (b < 0) return null; const p = P.pts[i], q = P.pts[b];
  if (Math.abs(Number(p.d) - Number(q.d)) < 1e-6 || Math.abs(Number(q.z) - Number(p.z)) <= SAME_Z) return null;
  return { a: i, falls: Number(q.d) < Number(p.d), now: p.join === 'here' || p.join === 'step' ? p.join : 'slope' };
}
function sectionModel(ed, s, st) {
  const { P } = ed, len = s.z1 === null ? null : s.z1 - s.z0, L = st && st.lim, line = s.a !== undefined && s.a !== null, K = line ? locksOf(P.pts, s.a, s.b) : null, two = s.stretch && s.pts, slope = s.kind === 'slope', a = slope && len ? angleOf(s.d0, s.d1, len) : 0, can = (id) => !!sizeOf(ed, id), O = s.own || {}, lockD = (...A) => A.some((i) => i !== null && i !== undefined && !!(P.pts[i] || {}).ld);
  const T = (k, label, v, lock) => ({ k, label, v, edit: s.kind === 'bar' || can(`sec-${k}`), lock: lock ?? null, calc: slope && !!K && K.calc === k }), D = (k, i, j) => (s.kind === 'bar' || s.real || i === null || i === undefined ? null : lockD(i, j));
  const inOrder = (A) => (s.flip ? [...A].reverse() : A), len0 = len === null ? null : T('len', two || s.stretch ? 'ΔZ' : 'length', num(s.flip ? -len : len), K ? K.len : two ? !!tieOf(P.pts, ...s.pts) : !s.stretch && O.z0 === null && O.z1 !== undefined ? !!P.pts[O.z1].lz : null);
  const sizes = s.kind === 'bar' ? [T('d0', 'bar Ø', num(s.d0))] : two ? [...inOrder([T('d0', `Ø ${s.names[0]}`, num(s.d0), D('d0', s.pts[0])), T('d1', `Ø ${s.names[1]}`, num(s.d1), D('d1', s.pts[1]))]), ...(len > 0.05 ? [len0] : []), T('dd', 'ΔØ', num(s.flip ? s.d0 - s.d1 : s.d1 - s.d0), !!tieOf(P.pts, ...s.pts, 'd'))]
    : !slope ? [T('d0', 'Ø', num(s.d0), D('d0', O.d0, O.d1)), ...(len0 ? [len0] : [])] : [T('d0', 'Ø right', num(s.d0), D('d0', O.d0)), T('d1', 'Ø left', num(s.d1), D('d1', O.d1)), len0, T('angle', 'angle', `${a.toFixed(2)}°`, K ? K.angle : null)].filter(Boolean);
  const ends = two ? s.pts : s.real || O.z0 === null || O.z1 === null || O.z0 === undefined || O.z1 === undefined ? null : [O.z0, O.z1];
  const over = L && L.ok !== false && Number.isFinite(L.chuck) && s.z1 !== null && s.z1 > L.chuck + 0.005 ? `Does not fit: ${short(s.z1 - L.chuck, 2)} mm too long` : '', big = !s.real && s.kind !== 'bar' && !s.inside && P.bar && Math.max(s.d0, s.d1) > P.bar + 1e-6 ? `More than the bar, Ø${short(P.bar)}` : '';
  const info = s.z1 === null ? (L && Number.isFinite(L.chuck) && L.ok !== false ? `from Z ${num(s.z0)}, ${short(L.chuck - s.z0, 2)} to the chuck limit` : `from Z ${num(s.z0)} ${s.inside ? 'inwards' : 'to the chuck'}`) : slope ? `${deg(a)} to the axis, whole cone ${deg(2 * a)}` : `Z ${num(s.z0)} to ${num(s.z1)}, ${short(len)} long`;
  return { name: s.stretch ? inOrder(s.names).join(' to ') : s.thread ? `Thread Ø${short(s.d0)}` : sectionName(s), info, warn: over || big || (slope && !s.inside && !s.real && s.d1 < s.d0 - 0.1 && !s.stretch ? 'Red: no turning tool gets in here' : ''), sizes, ends: line ? [s.a, s.b] : two ? s.pts : null, between: ends && len > 0.2 ? ends : null, tie: !!two, flat: !slope, own: O, strip: s.real || s.stretch || s.inside ? null : stripOf(P, s.a, s.step), swap: ed.swap && line && ed.swap.after === P.pts && ed.swap.a === s.a ? { other: ed.swap.other } : null, s: { ...s, own: undefined }, cuts: cutsFor(s, P), stair: ed.S.who === 'hand' ? stairModel(ed) : null };
}

// the stairs of a slope for driving by hand
function stairModel({ P, app }) { const q = slopeOf(P); if (!q) return null; const o = q.on, L = app.lathe; return { a: q.a, dd: q.dd, on: !!o, ...(o ? { n: o.n, of: o.list.length, size: o.size, auto: o.auto, at: o.list[o.n] ? `Ø${num(o.list[o.n].d)}   Z ${num(o.list[o.n].z)}` : '', go: !!(L && L.go && L.go.sub) } : {}) }; }

// ---------------------------------------------------------------- on the screen
const lockIcon = (on) => { const e = h('i.lk' + (on ? '.on' : '')); e.innerHTML = `<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="${on ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V7a4 4 0 0 1 7.6-1.7'}"/></svg>`; return e; };
// a number: tap = type it, pull = change it, the lock beside it
function sizeTile(ed, id, t, onLock) {
  const b = h('button', { 'data-size': t.k, disabled: t.edit ? null : true, onclick: () => askSize(ed, id).catch(ed.err) }, h('span', {}, t.label, t.calc ? h('em', {}, 'calc') : null), h('b', {}, t.v)); if (t.edit) pullNumber(b, () => pullSize(ed, id));
  return h('div.sz' + (t.calc ? '.calc' : '') + (t.lock !== null && t.lock !== undefined && onLock ? '.has' : ''), {}, b, t.lock !== null && t.lock !== undefined && onLock ? h('button.szlock', { 'data-lock': t.k, 'data-noswipe': 1, 'aria-label': `${t.lock ? 'Unlock' : 'Lock'} ${t.label}`, onclick: onLock }, lockIcon(t.lock)) : null);
}
// the cuts of a place: [key, label, why not ('' = possible), what a tap does instead of opening the cut, what stands under the label]
const cutButtons = (ed, s, cuts) => cuts.map(([k, t, no, fn, sub]) => h('button.big', { 'data-cut': k, disabled: no ? true : null, onclick: fn || (async () => { ed.P.choose(null); try { await cut(ed.app, k, s); } catch (e) { toast(e.message || String(e), 'err', 5000); } }) }, h('b', {}, t), no || sub ? h('span', {}, no || sub) : null));
const cutGrid = (ed, s, cuts, cls = '') => h('div.secgrid' + cls, {}, cutButtons(ed, s, cuts));
// the two shapes of a line between two points, each with a little drawing of it, the way the part lies on the screen: the chuck left, the Ø grows down.
// A STEP shows where its wall stands: here = at the point nearer the face, on the right
const SHAPES = { here: 'M3 20 H25 V7', step: 'M3 20 V7 H25', slope: 'M3 20 L25 7' };
function strip(ed, q, more) {
  const { P } = ed, put = (how) => { P.apply((p) => setLine(p, q.a, how)); ed.paint(); }, pic = (k) => { const e = h('i.shp'); e.innerHTML = `<svg viewBox="0 0 28 26"><path d="${SHAPES[k]}"${q.falls ? ' transform="matrix(1 0 0 -1 0 27)"' : ''}/></svg>`; return e; };
  return h('div.strip', { 'data-k': 'strip' }, h('button' + (q.now !== 'slope' ? '.on' : ''), { 'data-line': 'step', 'data-wall': q.now === 'step' ? 'b' : 'a', onclick: () => put(q.now === 'here' ? 'step' : 'here') }, pic(q.now === 'step' ? 'step' : 'here'), 'STEP'),
    h('button' + (q.now === 'slope' ? '.on' : ''), { 'data-line': 'slope', onclick: () => { if (q.now !== 'slope') put('free'); } }, pic('slope'), 'SLOPE'), more);
}
function stairArea(ed, q, M) {
  const { P, S } = ed, again = () => slopeOf(P).on;
  if (!q.on) return h('button.stairs', { 'data-k': 'stairs', onclick: () => { setStairs(P, q.a, true); if (!again().list.length) { setStairs(P, q.a, false); toast('The slope is too small for stairs', 'warn'); } } }, h('b', {}, 'STAIRS BY HAND'), h('span', {}, 'where to drive to, step by step'));
  const size = async () => { const v = await numpad({ title: 'How high is one step, on the Ø?', unit: 'mm', value: q.auto ? '' : q.size, chips: [0.5, 1, 2, 3].filter((x) => x < q.dd), clearLabel: `auto ${short(autoSize(q.dd), 2)}`, check: (x) => (x >= 0.05 && x < q.dd ? null : `Between 0.05 and ${short(q.dd, 2)}`) }); if (v === 'clear') setStairs(P, q.a, true); else if (typeof v === 'number') setStairs(P, q.a, v); };
  const end = q.n >= q.of; return h('div.stairbox', { 'data-k': 'stairs' }, h('div.stairhead', {}, h('b', {}, end ? `All ${q.of} steps are done` : `Step ${q.n + 1} of ${q.of}`), h('span', {}, end ? 'now the slope itself' : q.at)),
    h('div.stairrow', {}, h('button', { 'aria-label': 'The step before', 'data-k': 'stepback', disabled: q.n ? null : true, onclick: () => stepTo(P, again(), q.n - 1) }, '‹'), end ? cutButtons(ed, M.s, M.cuts.filter((c) => c[0] === 'taper' && !c[2])) : h('button' + (q.go ? '.on' : '.primary'), { 'data-k': 'stepgo', onclick: () => S.goStep() }, q.go ? 'CANCEL' : 'GO THERE'), h('button', { 'aria-label': 'The next step', 'data-k': 'stepnext', disabled: end ? true : null, onclick: () => stepTo(P, again(), q.n + 1) }, '›')),
    h('div.stairrow.two', {}, h('button', { 'data-k': 'stepsize', onclick: size }, sizeText(q)), h('button', { 'data-k': 'stairsoff', onclick: () => setStairs(P, q.a, false) }, 'NO STAIRS')));
}
const between = (ed, q) => (q ? h('button', { 'data-k': 'addbetween', onclick: () => ed.P.addBetween(q[0], q[1]) }, 'ADD BETWEEN') : null);

// ed.live also later: a list painted while its screen is hidden has no height yet
export function paintPanel(ed, side, M) {
  if (M.is === 'list') { lay(side, listParts(ed, M)); ed.live = ed.list.settle; ed.live(); } else { side.replaceChildren(); paintOther(ed, side, M); }
  if (M.run) for (const b of side.querySelectorAll('button:not(.pgo):not(.secx):not([data-k="pair"])')) b.disabled = true;      // the machine runs: choosing and reading work, changes wait
}
// the same elements stay where they are: a list that is not taken out keeps its scroll, also under a finger
function lay(side, parts) { for (const c of [...side.childNodes]) if (!parts.includes(c)) c.remove(); parts.forEach((p, i) => { if (side.childNodes[i] !== p) side.insertBefore(p, side.childNodes[i] || null); }); }
function paintOther(ed, side, M) {
  const { P, app } = ed, closeBtn = () => h('button.secx', { 'aria-label': 'Let it go', onclick: () => ed.let() }, '✕');
  if (M.is === 'measure') { ed.measure.paint(side); return; }
  if (M.is === 'choose') { side.append(h('div.secpanel', { 'data-k': 'choose' }, h('div.lhead', {}, h('b.secname', {}, 'Which one?'), h('div.sp'), closeBtn()), h('div.chooser.scroll', {}, ed.asking.map((q) => h('button.big', { onclick: () => ed.take(q.sel) }, h('b', {}, q.name), h('span', {}, q.sub)))))); return; }
  if (M.is === 'line') { const add = (o) => { ed.adding = false; P.setLine(null, o); P.choose({ edge: { ln: P.lines[P.lines.length - 1].id } }); }, st = app.els.st, mid = ed.middle(), T = (t, sub, o) => h('button.big', { onclick: () => add(o()) }, h('b', {}, t), sub); const z = h('span'), d = h('span'); ed.live = () => { const s = app.els.st; if (!s) return; z.textContent = `Z ${num(s.z.pos)}`; d.textContent = `Ø${num(dia(s.x.pos))}`; }; if (st) ed.live();
    side.append(h('div.secpanel', { 'data-k': 'addline' }, h('div.lhead', {}, h('b.secname', {}, 'Helper line'), h('div.sp'), closeBtn()), h('div.secinfo', {}, 'Cuts nothing. A section or a cut can start and end at it'), h('div.secgrid', {}, T('ON Z', h('span', {}, 'then pull it'), () => ({ z: mid.z })), T('ON Ø', h('span', {}, 'then pull it'), () => ({ d: mid.d })), T('Z OF THE TOOL', z, () => ({ z: +app.els.st.z.pos.toFixed(3) })), T('Ø OF THE TOOL', d, () => ({ d: +dia(app.els.st.x.pos).toFixed(3) }))))); return; }
  if (M.is === 'edge') {
    side.append(h('div.secpanel', { 'data-k': 'edge' }, h('div.lhead', {}, h('b.secname', {}, M.name), h('div.sp'), closeBtn()), h('div.secinfo', {}, M.info), M.size ? h('div.secsizes', {}, sizeTile(ed, M.id, { k: 'line', label: M.size[0], v: M.size[1], edit: true })) : null, M.line ? h('div.row2', {}, h('button', { onclick: () => P.setLine(M.line.id, M.line.z !== undefined ? { z: +app.els.st.z.pos.toFixed(3) } : { d: +dia(app.els.st.x.pos).toFixed(3) }) }, 'TO THE TOOL'), h('button', { onclick: () => P.dropLine(M.line.id) }, '✕ REMOVE')) : null, M.strip ? strip(ed, M.strip) : null, M.cuts.length ? cutGrid(ed, M.s, M.cuts, '.three') : null,
      M.cuts.length ? h('div.dhint.low', {}, 'Tap a second edge for the stretch between them') : null)); return;
  }
  if (M.is === 'section') {
    const lock = (t) => () => { const [a, b] = M.ends || []; if (t.k === 'dd') { P.apply((q) => lockTie(q, a, b, 'd', !t.lock)); return; } if (M.flat && !M.tie && t.k === 'd0') { P.apply((q) => lockPoint(q, [...new Set([M.own.d0 ?? a, M.own.d1 ?? b])], 'ld', !t.lock)); return; } if (!M.ends) { P.apply((q) => lockPoint(q, [M.own.z1], 'lz', !t.lock)); return; } P.apply((q) => (M.tie && t.k === 'len' ? lockTie(q, a, b, 'z', !t.lock) : setLock(q, a, b, t.k, !t.lock))); };
    side.append(h('div.secpanel', { 'data-k': 'section' }, h('div.lhead', {}, h('b.secname', {}, M.name), h('div.sp'), closeBtn()), h('div.secinfo' + (M.warn ? '.warn' : ''), {}, M.warn || M.info), h('div.secsizes', {}, M.sizes.map((t) => sizeTile(ed, `sec-${t.k}`, t, lock(t)))), M.strip ? strip(ed, M.strip, between(ed, M.between)) : M.between ? h('div.strip', {}, between(ed, M.between)) : null,
      M.swap ? h('button.swap', { onclick: () => { const w = ed.swap, other = !w.other, r = setLine(w.was, w.a, w.how, { other, name: w.name }); if (P.apply(() => r, { text: r.pts ? movedText(w.was, r.pts) : '' })) ed.swap = { ...w, other, after: P.pts }; ed.paint(); } }, 'OTHER END STAYS') : null, M.stair && M.stair.on ? h('div.sp') : cutGrid(ed, M.s, M.swap || M.stair ? M.cuts.filter((q) => !q[2]) : M.cuts, '.three'), M.stair ? stairArea(ed, M.stair, M) : null)); return;
  }
}

// The list, and under it ONE place of a fixed height (152 px) for what can be done now: with the chosen point, or, when nothing is chosen, what the screen has to offer
// (S.foot; a screen without it gives the whole height to the list). Between them at most one strip: the distance of two points, or what is wrong with the shape
export const letStop = (app) => app.lathe && app.lathe.go && app.lathe.go.pt !== undefined && app.lathe.disarm();
function listParts(ed, M) {
  const { P, app, S } = ed, gone = () => letStop(app), hb = (t, fn, off) => h('button', { disabled: off ? true : null, onclick: fn }, t), foot = !M.point && !M.fix && S.foot ? S.foot(M) : null;
  ed.list.show(M, S.hint || 'Drive to a corner of the part and add the point, or type its Ø and Z.');
  return [h('div.lhead.even', {}, undoButtons(P.hist, gone), hb('LINE', () => { ed.adding = true; ed.paint(); }), S.head ? S.head(hb) : null), ed.list.root,
    M.pair ? h('div.pairrow', {}, h('button', { 'data-k': 'pair', onclick: () => P.choose({ ...P.sel, open: true }) }, h('span', {}, `from ${M.pair.from}: ΔZ ${M.pair.dz}, ΔØ ${M.pair.dd}`), h('i', {}, '›')), M.bad ? h('button.nbad', { 'data-k': 'faults', 'aria-label': `${M.bad.n} to repair`, onclick: () => ed.openFault(0) }, `! ${M.bad.n}`) : null)
      : M.bad ? faultStrip(ed, M.bad) : M.left ? leftStrip(ed, M.left) : null,
    M.even ? h('button.hintbtn', { onclick: P.even }, h('b', {}, `Make them Ø${short(M.even.to)}`), h('span', {}, M.even.names)) : null,
    M.fix ? fixArea(ed, M.fix) : M.point ? pointArea(ed, M.point) : foot ? h('div.lpact', { 'data-k': 'idle' }, ...foot) : null].filter(Boolean);
}
const lockTie = (q, a, b, f, on) => { const v = Number(q[b][f]) - Number(q[a][f]), n = q[b].name, m = q[a].name; return { pts: q.map((p, i) => { if (i !== a && i !== b) return p; const t = (p.t || []).filter((w) => w.f !== f || w.to !== (i === a ? n : m)); if (i === a && on) t.push({ to: n, f, v: Math.round(v * 1000) / 1000 }); const { t: _, ...rest } = p; return t.length ? { ...rest, t } : rest; }) }; };
function pointArea(ed, O) {
  const { P, S } = ed, lk = (f, on) => () => P.apply((q) => lockPoint(q, [O.i], f, !on));
  return h('div.lpact', { 'data-k': 'point' }, h('div.secsizes', {}, sizeTile(ed, 'pt-d', { k: 'd', label: `${O.name} Ø`, v: O.d, edit: true, lock: O.d === 'add' ? null : O.ld }, lk('ld', O.ld)), sizeTile(ed, 'pt-z', { k: 'z', label: `${O.name} Z`, v: O.z, edit: true, lock: O.z === 'add' ? null : O.lz }, lk('lz', O.lz))),
    h('div.pcuts', {}, S.go ? h('button.gothere' + (O.go ? '.on' : '.primary'), { onclick: () => S.go(O.i) }, O.go ? 'CANCEL' : 'GO THERE') : null, cutButtons(ed, O.s, O.cuts.map(([k, t, no]) => (k === 'chamfer' ? [k, t, O.c ? '' : no, () => askChamfer(ed, O), O.c ? `${short(O.c)} × 45°` : ''] : [k, t, no])))));
}
// CHAMFER at a point: how big, and then whether it belongs to the shape or is cut at once
async function askChamfer(ed, O) {
  const { P, app } = ed, v = await numpad({ title: `Chamfer at ${O.name}`, unit: 'mm', hint: 'size × 45°', value: O.c || '', chips: [...(O.c ? [{ label: 'none', value: 0 }] : []), 0.3, 0.5, 1, 2], check: (q) => (O.s && q > O.s.d0 / 2 ? 'More than the part has' : q > 20 ? 'Use a slope for that' : null) }); if (typeof v !== 'number') return; if (!v) { if (O.c) P.put(O.i, { c: 0 }); return; }
  const way = (k, t, sub, fn) => h('button.choice', { 'data-way': k, onclick: fn }, h('b', {}, t), h('span', {}, sub));
  const close = sheet({ title: `Chamfer ${short(v)} × 45° at ${O.name}`, width: 760, body: () => h('div.two', {}, way('keep', 'KEEP IN THE SHAPE', 'CUT THIS SHAPE cuts it with the rest', () => { close(); P.put(O.i, { c: v }); }), way('now', 'CUT IT NOW', 'opens Chamfer with this edge and size', () => { close(); P.choose(null); cut(app, 'chamfer', { ...O.s, c: v }).catch(ed.err); })) });
}
