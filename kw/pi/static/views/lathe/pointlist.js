// The list of points, one for the whole app: the DRO and the Points tab of Lathe show and change the same one. It knows how to ask for a
// point, how to change it, what can be undone and how it looks on the drawing (sceneOf). The geometry is in shape.js.
import { h, numpad, sheet, toast, undoToast, textInput, clear } from '../../ui.js';
import { num, short, dia } from './model.js';
import { shapeOf, makeEven, complete } from './shape.js';
import { MAX_DIA } from '../../threads.js';

const KEY = 'kw-dro-points', BAR = 'kw-shape-bar', SAVED = 'kw-shapes';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sandboxed page: kept until reload */ } };
const pic = (kind) => h('div', { html: `<svg viewBox="0 0 60 40" width="96" height="64"><path d="M4 4h52M56 4V14${{ step: 'H22V34H4', here: 'H40V34H4', taper: 'H40L20 34H4' }[kind]}V4" fill="rgba(127,178,229,.35)" stroke="currentColor" stroke-width="2"/><circle cx="40" cy="14" r="4" fill="#52AEFF"/><circle cx="20" cy="34" r="4" fill="#52AEFF"/></svg>` });
const val = (v, here) => (v === 'here' ? +here.toFixed(3) : typeof v === 'number' ? v : null);

export function pointList(app) {
  if (app.points) return app.points;
  const fns = new Set(), past = [], P = app.points = { pts: load(KEY, []).map((p) => ({ ...p })), bar: load(BAR, 0), name: load('kw-shape-name', ''), shown: [], on(f) { fns.add(f); } };
  const st = () => app.els.st, hereD = () => dia(st().x.pos), hereZ = () => st().z.pos, tell = () => { for (const f of fns) f(); };
  const store = () => { save(KEY, P.pts); save(BAR, P.bar); save('kw-shape-name', P.name); P.shape = shapeOf(P.pts, P.bar); }; P.shape = shapeOf(P.pts, P.bar);
  const keep = () => { past.push([P.pts, P.bar, P.name]); if (past.length > 40) past.shift(); };
  P.change = (next, text = '', bar = P.bar) => { keep(); P.pts = next; P.bar = bar; store(); tell(); if (text) undoToast(text, P.undo); };
  P.undo = () => { const q = past.pop(); if (!q) return; [P.pts, P.bar, P.name] = q; store(); tell(); };
  P.set = (list, bar = 0) => P.change(list.map((p, i) => ({ name: `P${i + 1}`, ...p })), '', bar);
  const name = () => { let n = 1; while (P.pts.some((p) => p.name === `P${n}`)) n++; return `P${n}`; };
  P.canUndo = () => past.length > 0;
  P.addHere = () => { if (st()) P.change([...P.pts, { name: name(), d: +hereD().toFixed(3), z: +hereZ().toFixed(3) }]); };
  P.askD = (v = '', extra = {}) => numpad({ title: 'Ø of the point', unit: 'mm', value: v ?? '', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'More than 0, please' : null), here: { label: 'Ø HERE', pos: () => `Ø${num(hereD())}` }, ...extra }).then((q) => val(q, hereD()));
  P.askZ = (v = '', extra = {}) => numpad({ title: 'Z of the point', unit: 'mm', allowNeg: true, value: v ?? '', hint: 'from the face, + towards the chuck', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null), here: { label: 'Z HERE', pos: () => `Z ${num(hereZ())}` }, ...extra }).then((q) => val(q, hereZ()));
  P.addTyped = async () => { const d = await P.askD('', { hint: 'Cancel = a point without a Ø' }), z = await P.askZ('', { hint: 'from the face. Cancel = a point without Z' }); if (d === null && z === null) return; P.change([...P.pts, { name: name(), d, z }]); };
  P.put = (i, o) => P.change(P.pts.map((p, n) => (n === i ? { ...p, ...o } : p)));
  P.askInto = async (i, k) => { const v = await (k === 'd' ? P.askD(P.pts[i][k]) : P.askZ(P.pts[i][k])); if (v !== null) P.put(i, { [k]: v }); };
  P.askBar = async () => { const v = await numpad({ title: 'Bar Ø', unit: 'mm', value: P.bar || '', hint: 'the Ø before you start', clearLabel: P.bar ? 'Clear' : '', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) }); if (v === 'clear') P.change(P.pts, '', 0); else if (v > 0) P.change(P.pts, '', v); };
  P.clear = () => { P.name = ''; P.change([], 'All points are cleared'); };
  P.even = () => { const e = P.shape.even; if (e) P.change(makeEven(P.pts, e), `${e.points.map((i) => P.pts[i].name).join(', ')} are Ø${short(e.to)} now`); };
  P.edit = (i, gone = () => {}) => {
    const p = P.pts[i], tile = (label, value, fn, cls = '') => h('button.lt' + cls, { onclick: fn }, h('span', {}, label), h('b', {}, value)), seg = P.shape.segs.find((q) => q.from === i && q.kind !== 'flat' && q.kind !== 'shoulder');
    sheet({ title: `Point ${p.name}`, width: 860, body: (done) => h('div.col', {}, h('div.g3', {}, tile('Ø', p.d === null ? 'add' : num(Number(p.d)), () => { done(); P.askInto(i, 'd'); }), tile('Z', p.z === null ? 'add' : num(Number(p.z)), () => { done(); P.askInto(i, 'z'); }),
      tile('chamfer on this edge', p.c ? `${short(p.c)} × 45°` : 'none', async () => { const v = await numpad({ title: 'Chamfer', unit: 'mm', chips: [{ label: 'none', value: 0 }, 0.3, 0.5, 1, 2] }); if (typeof v === 'number') { done(); P.put(i, { c: v }); } }, p.c ? '' : '.word')),
      seg ? h('div', {}, h('div.label', {}, 'How does the line go on to the next point?'), h('div.g3.joins', {}, [['taper', 'straight'], ['step', 'step at the next Z'], ['here', 'step at this Z']].map(([k, l]) => h('button' + ((p.join || 'taper') === k ? '.on' : ''), { onclick: () => { done(); P.put(i, { join: k === 'taper' ? undefined : k }); } }, pic(k), l)))) : null,
      h('div.row.end', {}, h('button.big.danger', { onclick: () => { done(); gone(); P.change(P.pts.filter((q, n) => n !== i), `${p.name} is deleted`); } }, 'DELETE THIS POINT'))) });
  };
  // one row of the list: go there, add what is missing, change
  P.row = (i, { on = false, go, gone }) => { const p = P.pts[i]; return h('div.lpt' + (on ? '.on' : '') + (complete(p) ? '' : '.loose'), { 'data-i': i }, h('button.pgo', { onclick: () => go(i) }, h('i', {}, p.name), p.d === null ? null : h('b', {}, `Ø${num(Number(p.d))}`), p.z === null ? null : h('b', {}, `Z ${num(Number(p.z))}`)),
    p.d === null ? h('button.add', { onclick: () => P.askInto(i, 'd') }, 'add Ø') : p.z === null ? h('button.add', { onclick: () => P.askInto(i, 'z') }, 'add Z') : null, h('button.edit', { 'aria-label': `Change ${p.name}`, onclick: () => P.edit(i, gone) }, '…')); };

  // shapes with a name: points and bar together
  P.shapes = () => {
    const box = h('div.col'); let close; const all = () => load(SAVED, {});
    const paint = () => { const A = all(), names = Object.keys(A).sort((a, b) => A[b].at - A[a].at); clear(box).append(h('div.pick-list', { style: { maxHeight: '360px' } }, names.length ? names.map((n) => h('div.row', {}, h('button.pick-item.grow' + (n === P.name ? '.on' : ''), { onclick: () => { close(); keep(); P.name = n; P.pts = A[n].pts; P.bar = A[n].bar; store(); tell(); undoToast(`${n} is here`, P.undo); } }, h('div', {}, n), h('div.dim.small', {}, `${A[n].pts.length} points${A[n].bar ? `, bar Ø${short(A[n].bar)}` : ''}`)), h('button.big.ghost.danger', { 'aria-label': `Delete ${n}`, onclick: () => { const q = all(), old = q[n]; delete q[n]; save(SAVED, q); paint(); undoToast(`${n} is deleted`, () => { const r = all(); r[n] = old; save(SAVED, r); if (box.isConnected) paint(); }); } }, '✕'))) : h('div.lempty', {}, h('b', {}, 'No saved shapes yet.'), h('span', {}, 'A shape keeps its points and the bar Ø.'))),
      h('div.row.end', {}, h('button.big.primary', { disabled: P.pts.length ? null : true, onclick: async () => { const n = await textInput({ title: 'Name of the shape', value: P.name || '', placeholder: 'bearing seat' }); if (!n) return; const q = all(); q[n] = { pts: P.pts, bar: P.bar, at: Date.now() }; save(SAVED, q); P.name = n; store(); tell(); if (box.isConnected) paint(); toast(`${n} is saved`, 'ok'); } }, 'SAVE THIS SHAPE'))); };
    close = sheet({ title: 'My shapes', width: 760, body: (done) => { close = done; paint(); return box; } });
  };

  // ---------------------------------------------------------------- on the drawing
  // fields for PartView: the line of the part, the points, the segments that a tap changes. sizes:true = tags with Ø and Z
  P.sceneOf = (base, sel, { sizes = true, names = true } = {}) => {
    const S = P.shape, pts = P.pts, s = { ...base, front: true, icons: null, rays: null }; P.shown = pts.map((p, i) => i).filter((i) => complete(pts[i]));
    s.marks = P.shown.map((i) => ({ z: Math.max(0, Number(pts[i].z)), r: Number(pts[i].d) / 2, label: names || i === sel ? pts[i].name : '', on: i === sel }));
    if (S.loose.length) s.rays = S.loose.map((i) => (pts[i].z === null ? { r: Number(pts[i].d) / 2, label: `${pts[i].name} Ø${short(Number(pts[i].d))}` } : { z: Number(pts[i].z), label: `${pts[i].name} Z ${short(Number(pts[i].z))}` }));
    if (!S.nodes.length) return s;
    s.bar = { d: 2 * Math.max(P.bar / 2, S.max / 2) }; s.final = S.outline; s.room = { z0: -2, z1: Math.max(S.end + Math.max(6, S.end * 0.2), Math.min((base.room || {}).z1 ?? 0, S.end * 1.6)), r: s.bar.d / 2 };
    s.icons = S.segs.filter((q) => q.from !== null && Math.abs(q.pts[0][1] - q.pts[q.pts.length - 1][1]) > 0.2 && ['taper', 'step', 'here'].includes(q.kind)).map((q) => { const [a, b] = q.kind === 'here' ? q.pts.slice(1) : q.pts; return { z: (a[0] + b[0]) / 2, r: (a[1] + b[1]) / 4, kind: q.kind === 'taper' ? 'slope' : 'step', span: Math.abs(b[0] - a[0]) }; });
    s.dims = sizes ? tags(pts, S, sel) : []; return s;
  };
  // a finger on a point: tap -> tap(i), drag -> the point follows
  P.onMark = (n, to, how, { tap, drag = true }) => {
    const i = P.shown[n]; if (i === undefined) return; if (how === 'tap') { tap(i); return; }
    if (how === 'end') { P.grab = false; return; } if (!drag) return; if (!P.grab) { P.grab = true; keep(); }
    P.pts = P.pts.map((p, q) => (q === i ? { ...p, z: +to.z.toFixed(3), d: +(2 * to.r).toFixed(3) } : p)); store(); tell();
  };
  // a tap on the line between two points: slope <-> step
  P.tapLine = ({ z, r }, k) => {
    let best = null, bd = 22;
    for (const q of P.shape.segs) { if (q.from === null || q.kind === 'flat' || q.kind === 'shoulder') continue; for (let n = 1; n < q.pts.length; n++) { const [a, b] = [q.pts[n - 1], q.pts[n]], dx = b[0] - a[0], dy = (b[1] - a[1]) / 2, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((z - a[0]) * dx + (r - a[1] / 2) * dy) / l)) : 0, e = Math.hypot(a[0] + dx * u - z, a[1] / 2 + dy * u - r) * k; if (e < bd) { bd = e; best = q; } } }
    if (best) { const p = P.pts[best.from]; P.put(best.from, { join: p.join ? undefined : 'step' }); toast(p.join ? 'Straight from point to point' : 'Step. Tap the line again for a slope', 'info'); }
    return !!best;
  };
  return P;
}

// the sizes on the drawing: one Ø per point or cylinder above, one Z per corner below, both in the order of the part
const MAX_TAGS = 6;
const thin = (D, keep) => { while (D.length > MAX_TAGS) { let k = -1, best = Infinity; for (let i = 1; i < D.length - 1; i++) if (!keep(D[i])) { const g = D[i + 1].z - D[i - 1].z; if (g < best) { best = g; k = i; } } if (k < 0) break; D.splice(k, 1); } return D; };
function tags(pts, S, sel) {
  const name = (g) => g.map((i) => pts[i].name).join(', '), top = [], bottom = [], P = S.order.map((i) => ({ i, d: Number(pts[i].d), z: Math.max(0, Number(pts[i].z)) }));
  for (let n = 0; n < P.length; n++) {
    const g = [P[n]]; while (n + 1 < P.length && Math.abs(P[n + 1].d - g[0].d) < 1e-6) g.push(P[++n]);
    const a = n - g.length + 1 === 0 ? 0 : g[0].z, b = g[g.length - 1].z; top.push({ id: `d${g[0].i}`, type: 'dia', z: g.length > 1 || !a && b ? (a + b) / 2 : b, r: g[0].d / 2, label: name(g.map((q) => q.i)), value: num(g[0].d), state: 'set', ids: g.map((q) => q.i) });
  }
  for (const p of P) { const q = bottom[bottom.length - 1]; if (q && p.z - q.z <= 0.05) { q.ids.push(p.i); q.label = name(q.ids); } else bottom.push({ id: `z${p.i}`, type: 'z', z: p.z, label: pts[p.i].name, value: num(Number(pts[p.i].z)), state: 'set', plain: true, ids: [p.i] }); }
  const on = (q) => q.ids.includes(sel); return [...thin(top, on), ...thin(bottom, on)];
}
