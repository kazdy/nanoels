// The one column beside the drawing. What it shows is a plain object first (panelModel): the key of the panel is that object as text, so the column is painted
// again exactly when something in it changed, also when it comes from the part. paintPanel puts the same object on the screen.
import { h, toast, numpad } from '../ui.js';
import { num, short, dia } from '../views/lathe/model.js';
import { undoButtons } from './history.js';
import { complete, SAME_Z } from './shape.js';
import { lineOf, locksOf, tieOf, setLine, setLock, lockPoint, angleOf, nextOf, movedText } from './solve.js';
import { sectionName, cutsFor, edgeCuts, edgeOf, cut } from './sections.js';
import { litOf } from './scene.js';
import { sizeOf, askSize, pullSize } from './sizes.js';
import { pullNumber, swipe } from './gestures.js';

const deg = (a) => `${short(a, a < 10 ? 2 : 1)}°`, val = (v) => (v === null || v === undefined ? 'add' : num(Number(v)));
export function panelModel(ed) {
  const { P, app, S } = ed, st = app.els.st, F = P.shape, head = { undo: P.hist.size, line: P.lines.length }; if (ed.measure.on) return { is: 'measure', m: ed.measure.model }; if (ed.asking) return { is: 'choose', items: ed.asking.map((q) => [q.name, q.sub]) }; if (ed.adding) return { is: 'line' };
  const bad = bads(P), e = P.sel && P.sel.edge, q = e ? edgeOf(P, e) : null;
  if (e && e.pt !== undefined && P.pts[e.pt]) return { is: 'list', head, open: pointModel(ed, e.pt, q), rows: rows(ed), even: null, bad };
  if (q) return { is: 'edge', name: q.line ? 'Helper line' : q.name, info: q.line ? 'It cuts nothing. Pull it, or tap its size' : q.wall ? `Ø${short(q.lo)} to Ø${short(q.hi)}` : `Ø${short(q.d)}`, id: q.line ? `ln-${q.line.id}` : null, line: q.line || null, size: q.line ? (q.line.z !== undefined ? ['Z', num(q.line.z)] : ['Ø', num(q.line.d)]) : null, strip: q.wall ? stripOf(P, q.wall.a, q.wall.step) : null, cuts: edgeCuts(q, P), s: q.z === null ? null : { z0: q.z, z1: q.z, d0: q.d, d1: q.d, before: q.lo } };
  const s = litOf(P); if (s) return { is: 'section', ...sectionModel(ed, s, st) };
  return { is: 'list', head, open: null, rows: rows(ed), even: F.even ? { to: F.even.to, names: F.even.points.map((i) => P.pts[i].name).join(', ') } : null, cut: S.who === 'els' ? F.nodes.length > 0 : null, ok: !bad, bad, empty: !P.pts.length };
}
const armed = (app, i) => !!(app.lathe && app.lathe.go && app.lathe.go.pt === i);      // GO THERE is on at this point (a tap alone only shows the way)
const rows = ({ P, app }) => P.pts.map((p, i) => ({ i, name: p.name, d: p.d === null || p.d === '' ? null : num(Number(p.d)), z: p.z === null || p.z === '' ? null : num(Number(p.z)), go: armed(app, i), ok: complete(p) }));
const pointModel = ({ P, app }, i, e) => { const p = P.pts[i]; return { i, name: p.name, d: val(p.d), z: val(p.z), ld: !!p.ld, lz: !!p.lz, c: p.c || 0, go: armed(app, i), cuts: e ? edgeCuts(e, P) : [], s: e ? { name: p.name, z0: e.z, z1: e.z, d0: Math.max(e.d, e.hi), d1: Math.max(e.d, e.hi), before: e.lo } : null }; };
// what is wrong with the whole shape, said at once and not only when it is cut: the first fault and how many there are (shape.js faults)
function bads(P) { const F = P.shape.nodes.length ? P.faults() : []; return F.length ? { text: F[0].text, n: F.length } : null; }
// STEP and SLOPE between two points: a = the point the line starts at. Not offered for a cylinder (same Ø) or a shoulder (same Z): there both are the same
function stripOf(P, a, step) {
  const i = a ?? step; if (i === null || i === undefined) return null; const b = nextOf(P.pts, i); if (b < 0) return null; const p = P.pts[i], q = P.pts[b];
  if (Math.abs(Number(p.d) - Number(q.d)) < 1e-6 || Math.abs(Number(q.z) - Number(p.z)) <= SAME_Z) return null;
  return { a: i, falls: Number(q.d) < Number(p.d), now: p.join === 'here' || p.join === 'step' ? p.join : 'slope' };
}
function sectionModel(ed, s, st) {
  const { P } = ed, len = s.z1 === null ? null : s.z1 - s.z0, L = st && st.lim, line = s.a !== undefined && s.a !== null, K = line ? locksOf(P.pts, s.a, s.b) : null, two = s.stretch && s.pts, slope = s.kind === 'slope', a = slope && len ? angleOf(s.d0, s.d1, len) : 0, can = (id) => !!sizeOf(ed, id), O = s.own || {}, lockD = (i) => i !== null && i !== undefined && !!(P.pts[i] || {}).ld;
  const T = (k, label, v, lock) => ({ k, label, v, edit: s.kind === 'bar' || can(`sec-${k}`), lock: lock ?? null, calc: slope && !!K && K.calc === k }), D = (k, i) => (s.kind === 'bar' || s.real || i === null || i === undefined ? null : lockD(i));
  const len0 = len === null ? null : T('len', two || s.stretch ? 'ΔZ' : 'length', num(len), K ? K.len : two ? !!tieOf(P.pts, ...s.pts) : !s.stretch && O.z0 === null && O.z1 !== undefined ? !!P.pts[O.z1].lz : null);
  const sizes = s.kind === 'bar' ? [T('d0', 'bar Ø', num(s.d0))] : two ? [T('d0', `Ø ${s.names[0]}`, num(s.d0), D('d0', s.pts[0])), T('d1', `Ø ${s.names[1]}`, num(s.d1), D('d1', s.pts[1])), ...(len > 0.05 ? [len0] : []), T('dd', 'ΔØ', num(s.d1 - s.d0), !!tieOf(P.pts, ...s.pts, 'd'))]
    : !slope ? [T('d0', 'Ø', num(s.d0), D('d0', O.d0)), ...(len0 ? [len0] : [])] : [T('d0', 'Ø right', num(s.d0), D('d0', O.d0)), T('d1', 'Ø left', num(s.d1), D('d1', O.d1)), len0, T('angle', 'angle', `${a.toFixed(2)}°`, K ? K.angle : null)].filter(Boolean);
  const over = L && L.ok !== false && Number.isFinite(L.chuck) && s.z1 !== null && s.z1 > L.chuck + 0.005 ? `Does not fit: ${short(s.z1 - L.chuck, 2)} mm too long` : '', big = !s.real && s.kind !== 'bar' && !s.inside && P.bar && Math.max(s.d0, s.d1) > P.bar + 1e-6 ? `More than the bar, Ø${short(P.bar)}` : '';
  const info = s.z1 === null ? (L && Number.isFinite(L.chuck) && L.ok !== false ? `from Z ${num(s.z0)}, ${short(L.chuck - s.z0, 2)} to the chuck limit` : `from Z ${num(s.z0)} ${s.inside ? 'inwards' : 'to the chuck'}`) : slope ? `${deg(a)} to the axis, whole cone ${deg(2 * a)}` : `Z ${num(s.z0)} to ${num(s.z1)}, ${short(len)} long`;
  return { name: s.stretch ? s.names.join(' to ') : s.thread ? `Thread Ø${short(s.d0)}` : sectionName(s), info, warn: over || big || (slope && !s.inside && !s.real && s.d1 < s.d0 - 0.1 && !s.stretch ? 'Red: no turning tool gets in here' : ''), sizes, ends: line ? [s.a, s.b] : two ? s.pts : null, tie: !!two, flat: !slope, own: O, strip: s.real || s.stretch || s.inside ? null : stripOf(P, s.a, s.step), swap: ed.swap && line && ed.swap.after === P.pts && ed.swap.a === s.a ? { other: ed.swap.other } : null, s: { ...s, own: undefined }, cuts: cutsFor(s, P) };
}

// ---------------------------------------------------------------- on the screen
const lockIcon = (on) => { const e = h('i.lk' + (on ? '.on' : '')); e.innerHTML = `<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="${on ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V7a4 4 0 0 1 7.6-1.7'}"/></svg>`; return e; };
// a number: tap = type it, pull = change it, the lock beside it
function sizeTile(ed, id, t, onLock) {
  const b = h('button', { 'data-size': t.k, disabled: t.edit ? null : true, onclick: () => askSize(ed, id).catch(ed.err) }, h('span', {}, t.label, t.calc ? h('em', {}, 'calc') : null), h('b', {}, t.v)); if (t.edit) pullNumber(b, () => pullSize(ed, id));
  return h('div.sz' + (t.calc ? '.calc' : '') + (t.lock !== null && t.lock !== undefined && onLock ? '.has' : ''), {}, b, t.lock !== null && t.lock !== undefined && onLock ? h('button.szlock', { 'data-lock': t.k, 'data-noswipe': 1, 'aria-label': `${t.lock ? 'Unlock' : 'Lock'} ${t.label}`, onclick: onLock }, lockIcon(t.lock)) : null);
}
const cutGrid = (ed, s, cuts, cls = '') => h('div.secgrid' + cls, {}, cuts.map(([k, t, no]) => h('button.big', { 'data-cut': k, disabled: no ? true : null, onclick: async () => { ed.P.choose(null); try { await cut(ed.app, k, s); } catch (e) { toast(e.message || String(e), 'err', 5000); } } }, h('b', {}, t), no ? h('span', {}, no) : null)));
// the two shapes of a line between two points, each with a little drawing of it, the way the part lies on the screen: the chuck left, the Ø grows down.
// A STEP shows where its wall stands: here = at the point nearer the face, on the right
const SHAPES = { here: 'M3 20 H25 V7', step: 'M3 20 V7 H25', slope: 'M3 20 L25 7' };
function strip(ed, q) {
  const { P } = ed, put = (how) => { P.apply((p) => setLine(p, q.a, how)); ed.paint(); }, pic = (k) => { const e = h('i.shp'); e.innerHTML = `<svg viewBox="0 0 28 26"><path d="${SHAPES[k]}"${q.falls ? ' transform="matrix(1 0 0 -1 0 27)"' : ''}/></svg>`; return e; };
  return h('div.strip', { 'data-k': 'strip' }, h('button' + (q.now !== 'slope' ? '.on' : ''), { 'data-line': 'step', 'data-wall': q.now === 'step' ? 'b' : 'a', onclick: () => put(q.now === 'here' ? 'step' : 'here') }, pic(q.now === 'step' ? 'step' : 'here'), 'STEP'),
    h('button' + (q.now === 'slope' ? '.on' : ''), { 'data-line': 'slope', onclick: () => { if (q.now !== 'slope') put('free'); } }, pic('slope'), 'SLOPE'));
}

export function paintPanel(ed, side, M) {
  const { P, app, S } = ed, gone = () => app.lathe && app.lathe.go && app.lathe.go.pt !== undefined && app.lathe.disarm(), closeBtn = () => h('button.secx', { 'aria-label': 'Let it go', onclick: () => ed.let() }, '✕');
  if (M.is === 'measure') { ed.measure.paint(side); return; }
  if (M.is === 'choose') { side.append(h('div.secpanel', { 'data-k': 'choose' }, h('div.lhead', {}, h('b.secname', {}, 'Which one?'), h('div.sp'), closeBtn()), h('div.chooser.scroll', {}, ed.asking.map((q) => h('button.big', { onclick: () => ed.take(q.sel) }, h('b', {}, q.name), h('span', {}, q.sub)))))); return; }
  if (M.is === 'line') { const add = (o) => { ed.adding = false; P.setLine(null, o); P.choose({ edge: { ln: P.lines[P.lines.length - 1].id } }); }, st = app.els.st, mid = ed.middle(), T = (t, sub, o) => h('button.big', { onclick: () => add(o()) }, h('b', {}, t), sub); const z = h('span'), d = h('span'); ed.live = () => { const s = app.els.st; if (!s) return; z.textContent = `Z ${num(s.z.pos)}`; d.textContent = `Ø${num(dia(s.x.pos))}`; }; if (st) ed.live();
    side.append(h('div.secpanel', { 'data-k': 'addline' }, h('div.lhead', {}, h('b.secname', {}, 'Helper line'), h('div.sp'), closeBtn()), h('div.secinfo', {}, 'Cuts nothing. A section or a cut can start and end at it'), h('div.secgrid', {}, T('ON Z', h('span', {}, 'then pull it'), () => ({ z: mid.z })), T('ON Ø', h('span', {}, 'then pull it'), () => ({ d: mid.d })), T('Z OF THE TOOL', z, () => ({ z: +app.els.st.z.pos.toFixed(3) })), T('Ø OF THE TOOL', d, () => ({ d: +dia(app.els.st.x.pos).toFixed(3) }))))); return; }
  if (M.is === 'edge') {
    side.append(h('div.secpanel', { 'data-k': 'edge' }, h('div.lhead', {}, h('b.secname', {}, M.name), h('div.sp'), closeBtn()), h('div.secinfo', {}, M.info), M.size ? h('div.secsizes', {}, sizeTile(ed, M.id, { k: 'line', label: M.size[0], v: M.size[1], edit: true })) : null, M.line ? h('div.row2', {}, h('button', { onclick: () => P.setLine(M.line.id, M.line.z !== undefined ? { z: +app.els.st.z.pos.toFixed(3) } : { d: +dia(app.els.st.x.pos).toFixed(3) }) }, 'TO THE TOOL'), h('button', { onclick: () => P.dropLine(M.line.id) }, '✕ REMOVE')) : null, M.strip ? strip(ed, M.strip) : null, M.cuts.length ? cutGrid(ed, M.s, M.cuts, '.three') : null,
      M.cuts.length ? h('div.dhint.low', {}, 'Tap a second edge for the stretch between them') : null)); return;
  }
  if (M.is === 'section') {
    const lock = (t) => () => { const [a, b] = M.ends || []; if (t.k === 'dd') { P.apply((q) => lockTie(q, a, b, 'd', !t.lock)); return; } if (M.flat && t.k === 'd0') { P.apply((q) => lockPoint(q, [...new Set([M.own.d0 ?? a, M.own.d1 ?? b])], 'ld', !t.lock)); return; } if (!M.ends) { P.apply((q) => lockPoint(q, [M.own.z1], 'lz', !t.lock)); return; } P.apply((q) => (M.tie && t.k === 'len' ? lockTie(q, a, b, 'z', !t.lock) : setLock(q, a, b, t.k, !t.lock))); };
    side.append(h('div.secpanel', { 'data-k': 'section' }, h('div.lhead', {}, h('b.secname', {}, M.name), h('div.sp'), closeBtn()), h('div.secinfo' + (M.warn ? '.warn' : ''), {}, M.warn || M.info), h('div.secsizes', {}, M.sizes.map((t) => sizeTile(ed, `sec-${t.k}`, t, lock(t)))), M.strip ? strip(ed, M.strip) : null,
      M.swap ? h('button.swap', { onclick: () => { const w = ed.swap, other = !w.other, r = setLine(w.was, w.a, w.how, { other, name: w.name }); if (P.apply(() => r, { text: r.pts ? movedText(w.was, r.pts) : '' })) ed.swap = { ...w, other, after: P.pts }; ed.paint(); } }, 'OTHER END STAYS') : null, cutGrid(ed, M.s, M.swap ? M.cuts.filter((q) => !q[2]) : M.cuts, '.three'))); return;
  }
  // the list of points. A tap opens a point in its row, a row pulled aside is gone
  const O = M.open, list = h('div.lpts.scroll'), add = (i, k) => h('button.add', { 'data-noswipe': 1, onclick: () => P.askInto(i, k) }, `add ${k === 'd' ? 'Ø' : 'Z'}`), hb = (t, fn, off) => h('button', { disabled: off ? true : null, onclick: fn }, t);
  side.append(h('div.lhead.even', {}, undoButtons(P.hist, gone), hb('LINE', () => { ed.adding = true; ed.paint(); }), S.head ? S.head(hb) : null)); if (M.empty) list.append(h('div.lempty', {}, h('b', {}, 'No points yet.'), h('span', {}, S.hint || 'Drive to a corner of the part and add the point, or type its Ø and Z.')));
  M.rows.forEach((r) => {
    const open = O && O.i === r.i, row = h('div.lpt' + (r.go ? '.on' : '') + (open ? '.open' : '') + (r.ok ? '' : '.loose'), { 'data-i': r.i }, h('button.pgo', { onclick: () => (open ? P.choose(null) : ed.take({ edge: { pt: r.i } })) }, h('i', {}, r.name), r.d === null ? null : h('b', {}, `Ø${r.d}`), r.z === null ? null : h('b', {}, `Z ${r.z}`)), r.d === null ? add(r.i, 'd') : r.z === null ? add(r.i, 'z') : null); swipe(row, () => { gone(); P.remove(r.i); }); list.append(row);
    if (open) list.append(pointBox(ed, O, gone));
  });
  side.append(list); if (M.bad) side.append(h('div.shapebad', { 'data-k': 'faults' }, h('span', {}, M.bad.text), M.bad.n > 1 ? h('b', {}, `1 of ${M.bad.n}`) : null)); if (O) { requestAnimationFrame(() => { const e = list.querySelector('.open'), b = list.querySelector('.lbox'); if (!e) return; const R = (q) => q.getBoundingClientRect(); list.scrollTop += R(e).top - R(list).top; if (b && R(b).bottom > R(list).bottom) list.scrollTop += Math.min(R(b).bottom - R(list).bottom, Math.max(0, R(e).top - R(list).top)); }); return; }
  if (M.even) side.append(h('button.hintbtn', { onclick: P.even }, h('b', {}, `Make them Ø${short(M.even.to)}`), h('span', {}, M.even.names))); if (S.foot) side.append(...S.foot(M).filter(Boolean));
  const go = M.rows.findIndex((r) => r.go); requestAnimationFrame(() => { const e = go >= 0 ? list.querySelector('.on') : null; list.scrollTop = e ? Math.max(0, e.offsetTop - list.offsetTop - 60) : S.last && M.rows.length ? list.scrollHeight : 0; });
}
const lockTie = (q, a, b, f, on) => { const v = Number(q[b][f]) - Number(q[a][f]), n = q[b].name, m = q[a].name; return { pts: q.map((p, i) => { if (i !== a && i !== b) return p; const t = (p.t || []).filter((w) => w.f !== f || w.to !== (i === a ? n : m)); if (i === a && on) t.push({ to: n, f, v: Math.round(v * 1000) / 1000 }); const { t: _, ...rest } = p; return t.length ? { ...rest, t } : rest; }) }; };
function pointBox(ed, O, gone) {
  const { P, app, S } = ed, lk = (f, k, on) => () => P.apply((q) => lockPoint(q, [O.i], f, !on));
  return h('div.lbox', { 'data-k': 'point', 'data-noswipe': 1 }, h('div.secsizes', {}, sizeTile(ed, 'pt-d', { k: 'd', label: 'Ø', v: O.d, edit: true, lock: O.d === 'add' ? null : O.ld }, lk('ld', 'd', O.ld)), sizeTile(ed, 'pt-z', { k: 'z', label: 'Z', v: O.z, edit: true, lock: O.z === 'add' ? null : O.lz }, lk('lz', 'z', O.lz))),
    h('div.row2', {}, h('button.gothere' + (O.go ? '.on' : ''), { onclick: () => S.go(O.i) }, O.go ? 'CANCEL' : 'GO THERE'), h('button.edgec', { onclick: async () => { const v = await numpad({ title: `Chamfer at ${O.name}`, unit: 'mm', value: O.c || '', chips: [{ label: 'none', value: 0 }, 0.3, 0.5, 1, 2], check: (q) => (q > 20 ? 'Use a slope for that' : null) }); if (typeof v === 'number') P.put(O.i, { c: v }); } }, h('span', {}, 'edge'), O.c ? `${short(O.c)} × 45°` : 'sharp')), O.cuts.length ? cutGrid(ed, O.s, O.cuts, '.three') : null);
}
