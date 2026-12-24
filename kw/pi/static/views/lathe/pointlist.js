// The list of points, one for the whole app: the DRO and the Points tab of Lathe show and change the same one. It knows how to ask for a
// point, how to change it, what can be undone and how it looks on the drawing (sceneOf). The geometry is in shape.js.
import { h, numpad, sheet, toast, undoToast, textInput, clear } from '../../ui.js';
import { num, short, dia } from './model.js';
import { shapeOf, makeEven, complete } from './shape.js';
import { sectionsOf, sectionAt } from '../../editor/sections.js';
import { history } from '../../history.js';
import { MAX_DIA } from '../../threads.js';
import { PartModel, taperOf } from '../../part-model.js';

const KEY = 'kw-dro-points', PART = 'kw-part', SAVED = 'kw-shapes';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sandboxed page: kept until reload */ } };
const pic = (kind) => h('div', { html: `<svg viewBox="0 0 60 40" width="96" height="64"><path d="M4 4h52M56 4V14${{ step: 'H22V34H4', here: 'H40V34H4', taper: 'H40L20 34H4' }[kind]}V4" fill="rgba(127,178,229,.35)" stroke="currentColor" stroke-width="2"/><circle cx="40" cy="14" r="4" fill="#52AEFF"/><circle cx="20" cy="34" r="4" fill="#52AEFF"/></svg>` });
const r3 = (v) => Math.round(v * 1000) / 1000;
const val = (v, here) => (v === 'here' ? +here.toFixed(3) : typeof v === 'number' ? v : null);

// how far the bar stands out of the chuck; null when the chuck limit was not set, or not confirmed after switching on: then nothing is claimed
export const stickOut = (st, z0) => (st && st.lim && Number.isFinite(st.lim.chuck) && st.lim.ok !== false && st.lim.chuck > z0 + 0.5 ? { z0, z1: st.lim.chuck } : null);
export const taperText = (t) => `1 : ${short(t.n, 2)}, ${t.half.toFixed(3)}° half angle`;
export function pointList(app) {
  if (app.points) return app.points;
  const fns = new Set(), part = new PartModel(), P = app.points = { part, pts: load(KEY, []).map((p) => ({ ...p })), name: load('kw-shape-name', ''), shown: [], on(f) { fns.add(f); }, get bar() { return part.d; }, get face() { return part.face; } };
  // the part in the chuck lives here, for every screen: a reload finds it as it was. An older version kept only the bar
  const st = () => app.els.st, hereD = () => dia(st().x.pos), hereZ = () => st().z.pos, tell = () => { for (const f of fns) f(); };
  const text = () => { try { return localStorage.getItem(PART); } catch { return null; } }; if (!part.unpack(text())) { const d = load('kw-shape-bar', 0), f = load('kw-shape-face', null); if (d || f !== null) part.setBar({ ...(d ? { d } : {}), ...(f !== null ? { face: f } : {}) }); }
  let saved = part.applied, savedAt = 0; P.savePart = (now = false) => { if (saved === part.applied || !now && performance.now() - savedAt < 700) return; saved = part.applied; savedAt = performance.now(); try { localStorage.setItem(PART, part.pack()); } catch { /* sandboxed page: kept until reload */ } };
  if (typeof document !== 'undefined') addEventListener('pagehide', () => P.savePart(true));
  const moved = (p, d) => (p.z === null || p.z === undefined || p.z === '' || !Number.isFinite(Number(p.z)) ? p : { ...p, z: r3(Number(p.z) + d) });
  // a start of the bar that nobody gave: Z 0, or the first point when that lies further out
  const start = () => { if (part.face !== null) return; const z = Math.min(part.touched ? part.start : 0, ...P.pts.filter(complete).map((p) => Number(p.z))); if (z !== part.start) part.setBar({ start: z }); };
  const store = () => { start(); save(KEY, P.pts); save('kw-shape-name', P.name); P.savePart(true); P.shape = shapeOf(P.pts, part.d, part.face); }; start(); P.shape = shapeOf(P.pts, part.d, part.face);
  // the metal goes back only when nothing was cut since: undoing a point or the bar never brings metal back that the lathe has taken off
  const hold = () => ({ snap: part.snap(), cuts: part.cuts }), back = ({ snap: s, cuts }) => { if (part.cuts === cuts) part.restore(s); else if (s.gen === part.gen && (s.d !== part.d || s.face !== part.face || s.shape !== part.shape || s.bore !== part.bore)) part.setBar({ d: s.d, seen: s.seen, face: s.face, shape: s.shape, bore: s.bore }); };
  P.hist = history(() => ({ pts: P.pts, name: P.name, metal: hold() }), (q) => { P.pts = q.pts; P.name = q.name; back(q.metal); store(); tell(); }); const keep = P.hist.keep;
  // bar = its Ø (0 = not known), face = where it starts (null = not given), more = { shape, bore } of a bar that is not straight. What was cut stays cut.
  P.change = (next, text = '', bar = part.d, face = part.face, more = null) => { keep(); P.pts = next; if (bar !== part.d || face !== part.face || more) part.setBar({ ...(bar !== part.d ? { d: bar } : {}), ...(face !== part.face ? { face } : {}), ...more }); store(); tell(); if (text) undoToast(text, P.undo); };
  P.undo = P.hist.undo;
  P.set = (list, bar = 0) => P.change(list.map((p, i) => ({ name: `P${i + 1}`, ...p })), '', bar);
  // where the metal starts in Z. The only source for every drawing and hint.
  P.faceZ = () => part.faceZ();
  P.tell = () => { store(); tell(); };
  // a new zero never moves the bar against the tool: the part and every point go with it. d = new Z - old Z of the tool. Returns what puts it back.
  P.shiftZero = (d) => {
    if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return () => {}; const given = part.face !== null, go = (e) => { P.hist.each((q) => ({ ...q, pts: q.pts.map((p) => moved(p, e)), metal: { ...q.metal, snap: PartModel.moved(q.metal.snap, e) } })); part.shift(e); P.pts = P.pts.map((p) => moved(p, e)); };
    if (!given) part.face = part.start; go(d); store(); tell(); return () => { go(-d); if (!given) part.face = null; store(); tell(); };
  };
  // the bar starts at this Z (the tool touched its face); returns what puts it back
  P.setFace = (z) => { const was = hold(); part.setBar({ face: r3(z) }); store(); tell(); return () => { back(was); store(); tell(); }; };
  // NEW PART and START OVER, the only things that clear the metal: a new bar of the same Ø. face = where it starts is not known any more
  P.fresh = (face = true) => { const was = hold(); part.fresh({ keepBar: true, keepFace: !face }); store(); tell(); return () => { back(was); store(); tell(); }; };
  const name = () => { let n = 1; while (P.pts.some((p) => p.name === `P${n}`)) n++; return `P${n}`; };
  P.canUndo = P.hist.canUndo;
  P.addHere = () => { if (st()) P.change([...P.pts, { name: name(), d: +hereD().toFixed(3), z: +hereZ().toFixed(3) }]); };
  P.askD = (v = '', extra = {}) => numpad({ title: 'Ø of the point', unit: 'mm', value: v ?? '', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'More than 0, please' : null), here: { label: 'Ø HERE', pos: () => `Ø${num(hereD())}` }, ...extra }).then((q) => val(q, hereD()));
  P.askZ = (v = '', extra = {}) => numpad({ title: 'Z of the point', unit: 'mm', allowNeg: true, value: v ?? '', hint: 'from the face, + towards the chuck', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null), here: { label: 'Z HERE', pos: () => `Z ${num(hereZ())}` }, ...extra }).then((q) => val(q, hereZ()));
  P.addTyped = async () => { const d = await P.askD('', { hint: 'Cancel = a point without a Ø' }), z = await P.askZ('', { hint: 'from the face. Cancel = a point without Z' }); if (d === null && z === null) return; P.change([...P.pts, { name: name(), d, z }]); };
  P.put = (i, o) => P.change(P.pts.map((p, n) => (n === i ? { ...p, ...o } : p)));
  P.askInto = async (i, k) => { const v = await (k === 'd' ? P.askD(P.pts[i][k]) : P.askZ(P.pts[i][k])); if (v !== null) P.put(i, { [k]: v }); };
  // The bar: where it starts in Z and how thick it is. One sheet for both, it stays open so both can be set; the values follow the tool.
  P.barSheet = () => {
    const big = (cls, label, val, fn) => h('button.big' + cls, { onclick: fn, style: { flex: '1 1 0', minHeight: '86px', flexDirection: 'column', gap: '2px' } }, h('span', {}, label), val);
    const zHere = h('b'), dHere = h('b'), zNow = h('span.dim'), dNow = h('span.dim'), box = h('div.col', { 'data-k': 'barsheet' });
    const askZ = async () => { const v = await numpad({ title: 'Where does the bar start?', unit: 'mm', allowNeg: true, value: P.face ?? '', hint: 'Z of its front end, + towards the chuck', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null) }); if (typeof v === 'number') P.change(P.pts, '', P.bar, v); };
    const askBarD = async () => { const v = await numpad({ title: 'How thick is the bar?', unit: 'mm', value: P.bar || '', hint: 'the Ø before you start', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'More than 0, please' : null) }); if (v > 0) { part.seen = false; P.change(P.pts, '', v); } };
    const row = (title, ...bs) => h('div.col', { style: { gap: '8px' } }, h('div.label', {}, title), h('div.row', { style: { gap: '10px', alignItems: 'stretch' } }, ...bs));
    const sm = (txt, fn, label) => h('button.big.ghost', { 'aria-label': label || txt, style: { minWidth: '110px' }, onclick: fn }, txt);
    const paint = () => {
      const s2 = app.els.st; if (s2) { zHere.textContent = `Z ${num(hereZ())}`; dHere.textContent = `Ø${num(hereD())}`; }
      zNow.textContent = P.face === null ? `not given: Z ${short(P.faceZ())}` : `now Z ${short(P.face)}`; dNow.textContent = P.bar ? `now Ø${short(P.bar)}` : 'not given';
    };
    box.append(row('Where does it start?', big('.primary', 'BAR STARTS HERE', zHere, () => { if (app.els.st) P.change(P.pts, '', P.bar, +hereZ().toFixed(3)); }), sm('TYPE', askZ), sm('✕', () => P.change(P.pts, '', P.bar, null), 'Clear the start of the bar')), h('div.dim.small', { 'data-k': 'zsay' }, zNow),
      row('How thick is it? You can leave this out', big('', 'BAR Ø IS HERE', dHere, () => { const d = app.els.st ? +hereD().toFixed(3) : 0; if (d > 0 && d <= MAX_DIA) { part.seen = false; P.change(P.pts, '', d); } }), sm('TYPE', askBarD), sm('✕', () => P.change(P.pts, '', 0), 'Clear the bar Ø')), h('div.dim.small', { 'data-k': 'dsay' }, dNow));
    // a bar that is not straight: the tool touches its taper in two places, the ELS works out the line. The pairs of a step are points: Points tab
    const T = [null, null], inside = { v: !!(app.els.st && app.els.st.mode === 3 && app.els.st.aux === false) }, live = h('b'), live2 = h('b'), say = h('span.dim'), side = h('button.big.ghost', { style: { minWidth: '110px' }, onclick: () => { inside.v = !inside.v; tapers(); } }), touch = (i, b) => big(i ? '' : '', `TOUCH ${i + 1}`, b, () => { if (!app.els.st) return; T[i] = { z: r3(hereZ()), d: r3(hereD()) }; tapers(); if (T[0] && T[1]) P.taperFrom(T[0], T[1], inside.v); });
    const tapers = () => { const t = part.taper(inside.v); side.textContent = inside.v ? 'HOLE' : 'OUTSIDE'; say.textContent = T[0] && T[1] ? (taperOf(T[0], T[1]) ? taperText(taperOf(T[0], T[1])) : 'Both places are the same Ø: that is not a taper') : T[0] || T[1] ? 'Now touch the taper in another place, as far away as you can' : t ? `now ${taperText(t)}` : 'touch it with the tool in two places'; };
    box.append(row('Is there a taper on it already?', touch(0, live), touch(1, live2), side, sm('✕', () => { T[0] = T[1] = null; P.change(P.pts, '', part.d, part.face, { shape: null }); tapers(); }, 'Clear the taper')), h('div.dim.small', { 'data-k': 'tsay' }, say)); tapers();
    const both = () => { const s2 = app.els.st; [live, live2].forEach((b, i) => { b.textContent = T[i] ? `Ø${num(T[i].d)}  Z ${num(T[i].z)}` : s2 ? `Ø${num(hereD())}  Z ${num(hereZ())}` : ''; b.style.opacity = T[i] ? 1 : 0.6; }); };
    const f = () => { if (!box.isConnected) { fns.delete(f); clearInterval(tick); return; } paint(); both(); }; fns.add(f); const tick = setInterval(f, 120); paint(); both();
    sheet({ title: 'The bar', sub: 'Press the buttons at the place, or type the numbers', width: 900, body: () => box });
  };
  // two places of a taper that is on the bar already -> the bar has that shape. true = it is one
  P.taperFrom = (a, b, inside = false) => { const t = taperOf(a, b); if (!t) { toast('Both places have the same Ø: that is not a taper', 'warn', 5000); return false; } P.change(P.pts, '', part.d, part.face, { shape: { inside, pts: [[t.z0, t.d0], [t.z1, t.d1]] }, ...(part.d || inside ? {} : { d: Math.max(t.d0, t.d1), seen: true }) }); toast(`The taper is ${taperText(t)}`, 'ok', 5000); return true; };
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
    const paint = () => { const A = all(), names = Object.keys(A).sort((a, b) => A[b].at - A[a].at); clear(box).append(h('div.pick-list', { style: { maxHeight: '360px' } }, names.length ? names.map((n) => h('div.row', {}, h('button.pick-item.grow' + (n === P.name ? '.on' : ''), { onclick: () => { close(); keep(); P.name = n; P.pts = A[n].pts; if (A[n].bar || A[n].face != null) part.setBar({ ...(A[n].bar ? { d: A[n].bar } : {}), ...(A[n].face != null ? { face: A[n].face } : {}) }); store(); tell(); undoToast(`${n} is here`, P.undo); } }, h('div', {}, n), h('div.dim.small', {}, `${A[n].pts.length} points${A[n].bar ? `, bar Ø${short(A[n].bar)}` : ''}${A[n].face != null ? `, from Z ${num(A[n].face)}` : ''}`)), h('button.big.ghost.danger', { 'aria-label': `Delete ${n}`, onclick: () => { const q = all(), old = q[n]; delete q[n]; save(SAVED, q); paint(); undoToast(`${n} is deleted`, () => { const r = all(); r[n] = old; save(SAVED, r); if (box.isConnected) paint(); }); } }, '✕'))) : h('div.lempty', {}, h('b', {}, 'No saved shapes yet.'), h('span', {}, 'A shape keeps its points and the bar.'))),
      h('div.row.end', {}, h('button.big.primary', { disabled: P.pts.length ? null : true, onclick: async () => { const n = await textInput({ title: 'Name of the shape', value: P.name || '', placeholder: 'bearing seat' }); if (!n) return; const q = all(); q[n] = { pts: P.pts, bar: P.bar, face: P.face, at: Date.now() }; save(SAVED, q); P.name = n; store(); tell(); if (box.isConnected) paint(); toast(`${n} is saved`, 'ok'); } }, 'SAVE THIS SHAPE'))); };
    close = sheet({ title: 'My shapes', width: 760, body: (done) => { close = done; paint(); return box; } });
  };

  // ---------------------------------------------------------------- on the drawing
  // fields for PartView: the line of the part, the points, the segments that a tap changes. sizes:true = tags with Ø and Z
  P.sceneOf = (base, sel, { sizes = true, names = true } = {}) => {
    const S = P.shape, pts = P.pts, s = { ...base, front: true, icons: null, rays: null, hot: hot(), lit: P.held && P.held.moved ? null : sectionsOf(P)[P.section] || null, stick: stickOut(st(), P.faceZ()) }; P.shown = pts.map((p, i) => i).filter((i) => complete(pts[i]));
    const f0 = P.faceZ(), zs = P.shown.map((i) => Number(pts[i].z)), tz = base.tool ? [base.tool.at ?? base.tool.z] : [], rs = P.shown.map((i) => Number(pts[i].d) / 2);
    s.marks = P.shown.map((i) => ({ z: Number(pts[i].z), r: Number(pts[i].d) / 2, label: names || i === sel ? pts[i].name : '', on: i === sel }));
    if (S.loose.length) s.rays = S.loose.map((i) => (pts[i].z === null ? { r: Number(pts[i].d) / 2, label: `${pts[i].name} Ø${short(Number(pts[i].d))}` } : { z: Number(pts[i].z), label: `${pts[i].name} Z ${short(Number(pts[i].z))}` }));
    const lo = Math.min(f0, ...zs, ...tz), hi = Math.max(...zs, ...tz, f0), br = base.room || {}, far = (S.end || 0) + Math.max(6, (S.end || 0) * 0.2);
    s.bar = { ...(base.bar || {}), d: 2 * Math.max(base.bar ? base.bar.d / 2 : 0, part.at(S.end || hi) / 2, S.max / 2, ...rs), z0: f0 };
    s.room = { z0: Math.min(-2, br.z0 ?? -2, lo - 2), z1: Math.max(br.z1 ?? 0, hi + 3), r: Math.max(br.r || 0, s.bar.d / 2) };
    if (!S.nodes.length) return s;
    s.final = S.outline; s.room = { z0: Math.min(-2, lo - 2), z1: Math.max(far, Math.min(br.z1 ?? 0, (S.end || 0) * 1.6), hi + 3), r: s.bar.d / 2 };
    s.icons = S.segs.filter((q) => q.from !== null && Math.abs(q.pts[0][1] - q.pts[q.pts.length - 1][1]) > 0.2 && ['taper', 'step', 'here'].includes(q.kind)).map((q) => { const [a, b] = q.kind === 'here' ? q.pts.slice(1) : q.pts; return { z: (a[0] + b[0]) / 2, r: (a[1] + b[1]) / 4, kind: q.kind === 'taper' ? 'slope' : 'step', span: Math.abs(b[0] - a[0]) }; });
    s.dims = sizes ? tags(pts, S, sel) : []; return s;
  };
  // a finger on a point: tap -> tap(i), drag -> the point follows
  P.onMark = (n, to, how, { tap, drag = true }) => {
    const i = P.shown[n]; if (i === undefined) return; if (how === 'tap') { tap(i); return; }
    if (how === 'end') { P.grab = false; return; } if (!drag) return; if (!P.grab) { P.grab = true; keep(); }
    P.pts = P.pts.map((p, q) => (q === i ? { ...p, z: +to.z.toFixed(3), d: +(2 * to.r).toFixed(3) } : p)); store(); tell();
  };
  // A finger on a line of the part takes the whole line along: a cylinder changes its Ø, a shoulder its Z, a slope moves as it is. Steps of 0.5 mm.
  // Two ends that differ only by what a hand can feel (0.1 mm) become one Ø or one Z.
  P.lineAt = ({ z, r }, k) => {
    let best = null, bd = 24;
    for (const q of P.shape.segs) for (let n = 1; n < q.pts.length; n++) {
      const [a, b] = [q.pts[n - 1], q.pts[n]], dx = b[0] - a[0], dy = (b[1] - a[1]) / 2, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((z - a[0]) * dx + (r - a[1] / 2) * dy) / l)) : 0, e = Math.hypot(a[0] + dx * u - z, a[1] / 2 + dy * u - r) * k; if (e >= bd) continue; bd = e;
      const flat = Math.abs(a[1] - b[1]) <= 0.1, square = Math.abs(dx) <= 0.05, three = q.pts.length > 2, both = q.from === null ? [q.to] : [q.from, q.to];
      best = { kind: flat ? 'flat' : square ? 'square' : 'slope', ids: !three ? both : q.kind === 'step' ? [n === 1 ? q.from : q.to] : [n === 1 ? q.from : q.to], a, b };
    }
    return best;
  };
  P.onLine = (q, how, by, k) => {
    if (how === 'hit') { P.held = P.lineAt(q, k); return !!P.held; }
    const G = P.held; if (how !== 'move') { P.held = null; if (G && G.moved) tell(); return; } if (!G) return;
    if (!G.moved) { keep(); G.moved = true; G.was = P.pts; const o = P.pts.map((p, i) => ({ i, z: Number(p.z) })).filter((p) => complete(P.pts[p.i]) && !G.ids.includes(p.i)), zs = G.ids.map((i) => Number(P.pts[i].z)), lo = Math.min(...zs), hi = Math.max(...zs); G.min = Math.max(-Infinity, ...o.filter((p) => p.z <= lo + 0.05).map((p) => p.z)) - lo; G.max = Math.min(Infinity, ...o.filter((p) => p.z >= hi - 0.05).map((p) => p.z)) - hi; }
    const half = (v) => Math.round(v * 2) / 2, W = G.was, d0 = Number(W[G.ids[0]].d), z0 = Number(W[G.ids[0]].z), dMin = Math.min(...G.ids.map((i) => Number(W[i].d)));
    const shift = Math.max(-dMin, G.kind === 'slope' ? half(2 * by.dr) : half(d0 + 2 * by.dr) - d0), dz = Math.max(G.min, Math.min(G.max, G.kind === 'slope' ? half(by.dz) : half(z0 + by.dz) - z0));
    P.pts = W.map((p, i) => (!G.ids.includes(i) ? p : G.kind === 'flat' ? { ...p, d: r3(d0 + shift) } : G.kind === 'square' ? { ...p, z: r3(z0 + dz) } : { ...p, d: r3(Number(p.d) + shift), z: r3(Number(p.z) + dz) })); store(); tell();
  };
  const hot = () => {
    const G = P.held; if (!G || !G.moved) return null; const W = G.was, p = P.pts[G.ids[0]], dd = Number(p.d) - Number(W[G.ids[0]].d), dz = Number(p.z) - Number(W[G.ids[0]].z), flat = G.kind === 'flat', sq = G.kind === 'square';
    return { pts: [G.a, G.b].map(([z, d]) => ({ z: flat ? z : z + dz, r: Math.max(0, flat ? Number(p.d) : sq ? d : d + dd) / 2 })), label: flat ? `Ø${num(Number(p.d))}` : sq ? `Z ${num(Number(p.z))}` : `Ø ${dd < 0 ? '−' : '+'}${short(Math.abs(dd))}   Z ${dz < 0 ? '−' : '+'}${short(Math.abs(dz))}` };
  };
  // the section that is lit, -1 = none. Any change of the points lets it go when it is not there any more
  P.section = -1; P.light = (i) => { P.section = i ?? -1; tell(); };
  // a finger on the drawing: the round button on a line changes slope <-> step, everywhere else on the part the section lights up; beside the part it goes out
  P.tap = (q, view) => {
    const icon = (view.s.icons || []).some((c) => c.at && Math.hypot(c.at[0] - q.px, c.at[1] - q.py) < 22); if (icon) return P.tapLine(q, view.k);
    const i = sectionAt(P, q.z, q.r); if (i === null && P.section < 0) return false; P.light(i === P.section ? -1 : i); return true;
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

// the sizes on the drawing: one Ø per point or cylinder above, one Z per corner below, both in the order of the part. The drawing keeps the
// selected one and as many others as fit (opt = may be left out when there is no room)
const group = (pts, ids) => { const i = [...ids].sort((a, b) => a - b), n = pts.length; if (i.length === 1) return pts[i[0]].name; if (i.length === 2) return `${pts[i[0]].name}, ${pts[i[1]].name}`; return i.every((q, k) => !k || q === i[k - 1] + 1) ? `${pts[i[0]].name} to ${pts[i[i.length - 1]].name}` : `${i.length} points`; };
function tags(pts, S, sel) {
  const top = [], bottom = [], P = S.order.map((i) => ({ i, d: Number(pts[i].d), z: Number(pts[i].z) })), on = (ids) => ids.includes(sel);
  for (let n = 0; n < P.length; n++) {
    const first = n === 0, g = [P[n]]; while (n + 1 < P.length && Math.abs(P[n + 1].d - g[0].d) < 1e-6) g.push(P[++n]);
    const a = first ? S.start : g[0].z, b = g[g.length - 1].z, ids = g.map((q) => q.i); top.push({ id: `d${g[0].i}`, type: 'dia', z: g.length > 1 || first && Math.abs(b - a) > 1e-6 ? (a + b) / 2 : b, r: g[0].d / 2, label: group(pts, ids), value: num(g[0].d), state: 'set', ids, opt: true, keep: on(ids) });
  }
  for (const p of P) { const q = bottom[bottom.length - 1]; if (q && Math.abs(p.z - q.z) <= 0.05) { q.ids.push(p.i); q.label = group(pts, q.ids); q.keep = on(q.ids); } else bottom.push({ id: `z${p.i}`, type: 'z', z: p.z, r: p.d / 2, label: pts[p.i].name, value: num(Number(pts[p.i].z)), state: 'set', plain: true, ids: [p.i], opt: true, keep: p.i === sel }); }
  return [...top, ...bottom];
}
