// The editor of a part, the only one: a drawing with its lines, points, helper lines and sizes, what fingers do on it, undo, and the column beside it. The screens
// say what is on, never how it works:
//
//   const ed = editor(place, { app, look, still, big, who, one, go, may, locked, line, names, repaint, corner, head, foot, hint, more, whole });
//     look    only a picture, nothing can be changed; still: not even zoomed (a picture on a button)
//     big     big X and Z stand above it (DRO): cross at the tool, distance axes, no sizes until something is chosen
//     who     'els' = the ELS cuts it (CUT THIS SHAPE), 'hand' = the operator drives
//     one()   the one cut that is set now { onDim(id), number(id) }: a tap on a size goes to it, a pull on it changes it (number = what pullNumber wants), the shape is not touched. null = the shape is edited
//     goStep()  the same for the next step of the stairs on the chosen slope (handsteps.js)
//     go(i)   the point becomes the target of the readouts. Nothing moves by itself
//     may()   false while the machine runs; locked(): true = pulling is off, tapping works; line(): false = the line of the part is hidden; names(): beside the points
//     head(b), foot(model), hint     what the screen adds above the list, and what stands in the place under it while nothing is chosen (none = the list is that much taller); more(id) = sizes that are not of the shape ('stick')
//
//     repaint()  the screen paints its column again
//
// ed = { view, key(), paintIn(side), scene(base), live, acts(), measure }
import { h, toast } from '../ui.js';
import { PartView } from '../draw.js';
import { num, short } from '../views/lathe/model.js';
import { gestures } from './gestures.js';
import { sceneOf, litOf } from './scene.js';
import { sectionsOf, sectionAt, wallsOf, cornersOf, edgeOf, sectionName } from './sections.js';
import { pullLine, pullPoint, nameOf } from './solve.js';
import { askSize, pullSize } from './sizes.js';
import { panelModel, paintPanel, letStop } from './panel.js';
import { pointRows } from './list.js';
import { pointSheet } from './pointsheet.js';
import { measure } from './measure.js';
import { complete } from './shape.js';

const FINGER = 22, NEAR = 37, IN_METAL = 16, AWAY = 26, DEAD = 12, SAME = (a, b) => JSON.stringify(a) === JSON.stringify(b), r3 = (v) => Math.round(v * 1000) / 1000;
const SIZES = ['face', 'chain', 'off'], SAYS = { face: 'Ø and Z of every point', chain: 'Ø and the length of every piece', off: 'none, only of what is chosen' };

export function editor(place, S = {}) {
  const cv = h('canvas'); place.prepend(cv); const view = new PartView(cv); view.corner = S.corner || 0; if (S.look) { if (!S.still) gestures(view, {}); return { view, set: (s) => view.set(s) }; }
  const { app } = S, P = app.points, KEY = S.big ? 'kw-sizes-big' : 'kw-sizes2-job', err = (e) => toast(e.message || String(e), 'err', 4000); let sizes = null, held = null, before = null, said = 0; try { sizes = localStorage.getItem(KEY); } catch { /* sandboxed page */ } if (!SIZES.includes(sizes)) sizes = 'off';
  const one = () => (S.one ? S.one() : null), may = () => !S.may || S.may(), shows = () => !S.line || S.line();
  const ed = { app, P, S, view, err, may, asking: null, adding: false, swap: null, live: null, get dims() { return view.s.dims; }, paint: () => S.repaint(), let() { if (ed.asking) { ed.asking = null; ed.paint(); return; } if (ed.open) { ed.open = null; ed.paint(); return; } ed.adding = false; const s = P.sel; if (s && s.open) P.choose({ edges: s.edges }); else if (s) P.choose(null); else ed.paint(); }, take(sel) { ed.asking = null; pick(sel); }, middle: () => ({ z: Math.round(P.shape.end ? (P.faceZ() + P.shape.end) / 2 : P.faceZ() + 10), d: Math.max(2, Math.round((P.shape.max || P.bar || 20) * 0.75)) }) };
  ed.measure = measure(ed); ed.list = pointRows(ed, () => letStop(app)); let at = null; P.on(() => { if (P.sel !== at) { at = P.sel; ed.asking = null; ed.adding = false; ed.open = null; } });
  // the place of the list of faults that is open (panel.js fixes.js): { n, sel } or null. Choosing anything lets it go; with no fault left it is closed. -> the index in P.faults() or null
  ed.open = null; ed.leftN = 0; ed.fixN = () => { const o = ed.open; if (!o) return null; const F = P.shape.nodes.length ? P.faults() : []; if (o.sel !== P.sel || !F.length) { ed.open = null; return null; } return Math.max(0, Math.min(o.n, F.length - 1)); };
  ed.openFault = (n = 0) => { if (ed.measure.on) ed.measure.close(); ed.adding = false; ed.asking = null; P.choose(null); ed.open = { n, sel: P.sel }; ed.paint(); };
  ed.walk = (d) => { const o = ed.fixN(); if (o !== null) { ed.open = { n: o + d, sel: P.sel }; ed.paint(); } };

  // ---------------------------------------------------------------- what is under the finger. Points first, then upright lines and helper lines, then the section
  // how far a point is from the finger: its dot or its name, whichever is nearer (a name is a target too, when it is shown)
  const away = (q, i, name = true) => { const p = P.pts[i], b = name && (view.nameBoxes || []).find((n) => n.id === i), d = Math.hypot(view.X(Number(p.z)) - q.px, view.Y(Number(p.d) / 2) - q.py); return b ? Math.min(d, Math.hypot(Math.max(b.x - q.px, 0, q.px - b.x - b.w), Math.max(b.y - q.py, 0, q.py - b.y - b.h))) : d; };
  // the points under the finger, the nearest first: up to 37 px, in the metal away from the line only 16 (there the finger means the section). Two on one pixel: the first
  const pointsAt = (q) => { const r = sectionAt(P, q.z, q.r) !== null && !lineAt(q, AWAY) ? IN_METAL : NEAR; return P.shape.order.map((i) => ({ i, p: P.pts[i], e: away(q, i) })).filter((o) => o.e <= r).sort((a, b) => a.e - b.e); };
  const near = (q) => {
    const out = [], pts = pointsAt(q).slice(0, 1);
    for (const o of pts) out.push({ sel: { edge: { pt: o.i } }, e: o.e, name: o.p.name, sub: `Ø${num(Number(o.p.d))}  Z ${num(Number(o.p.z))}` });
    wallsOf(P).forEach((w, n) => { const lo = Math.min(w.d0, w.d1) / 2, hi = Math.max(w.d0, w.d1) / 2, tall = (hi - lo) * view.k, e = Math.abs(view.X(w.z) - q.px); if (e < FINGER && q.r > lo - 4 / view.k && q.r < hi + 4 / view.k && (tall < 2 * FINGER || !pts.length)) out.push({ sel: { edge: { wall: n } }, e: e + 1, name: `Shoulder Z ${short(w.z)}`, sub: `Ø${short(w.d0)} to Ø${short(w.d1)}` }); });
    for (const z of cornersOf(P)) { const o = edgeOf(P, { at: z }); if (!o) continue; const dx = view.X(z) - q.px, face = Math.abs(z - P.faceZ()) < 0.05, on = face ? dx < 10 && dx > -FINGER - 6 && q.r > -2 / view.k && q.r < o.d / 2 + 8 / view.k : Math.abs(dx) < FINGER && q.r > Math.min(o.lo, o.hi) / 2 - FINGER / view.k && q.r < o.d / 2 + FINGER / view.k; if (on) out.push({ sel: { edge: { at: z } }, e: Math.abs(dx) + 2, name: face ? 'The face' : `Edge Z ${short(z)}`, sub: `Ø${short(o.d)}` }); }
    const f = P.shape.order.find((i) => Math.abs(Number(P.pts[i].z) - P.faceZ()) < 0.05); if (f !== undefined && !out.length) { const dx = view.X(P.faceZ()) - q.px; if (dx < 10 && dx > -FINGER - 6 && q.r > -2 / view.k && q.r < Number(P.pts[f].d) / 2) out.push({ sel: { edge: { pt: f } }, e: Math.abs(dx) + 2, name: P.pts[f].name, sub: 'the face' }); }
    for (const l of P.lines) { const e = l.z !== undefined ? Math.abs(view.X(l.z) - q.px) : Math.abs(view.Y(l.d / 2) - q.py); if (e < 14) out.push({ sel: { edge: { ln: l.id } }, e: e + 3, name: 'Helper line', sub: l.z !== undefined ? `Z ${num(l.z)}` : `Ø${num(l.d)}` }); }
    return out.sort((a, b) => a.e - b.e);
  };
  const edgeAt = (z) => { const i = P.shape.order.find((n) => Math.abs(Number(P.pts[n].z) - z) < 0.06), w = wallsOf(P).findIndex((q) => Math.abs(q.z - z) < 0.06); return w >= 0 ? { wall: w } : i !== undefined ? { pt: i } : { at: z }; };
  // the points at the ends of a section are its edges when it has them: then the stretch can be changed
  const endsOf = (s, sel) => (sel.edges ? sel.edges : [s.own && s.own.z0 !== null && s.own.z0 !== undefined && s.a !== undefined ? { pt: s.a } : edgeAt(s.z0), s.b !== undefined ? { pt: s.b } : s.own && s.own.z1 !== null && s.own.z1 !== undefined ? { pt: s.own.z1 } : edgeAt(s.z1)]);
  // the rules of choosing, for the drawing and the list: the same again = that one is let go (of two the other one stays), an edge and another edge = the distance between
  // them, a third one is measured from the one before it, a section and the next one = both
  const chosen = () => (!P.sel ? [] : P.sel.edge ? [P.sel.edge] : P.sel.joined ? [] : P.sel.edges || []);
  function pick(sel) {
    const now = P.sel; before = now; if (!sel || SAME(sel, now)) { ed.let(); return; }
    if (sel.edge) {
      const A = chosen(), k = A.findIndex((e) => SAME(e, sel.edge)), last = A[A.length - 1]; if (k >= 0) { P.choose(A.length > 1 ? { edge: A[1 - k] } : null); return; }
      if (last) { const a = edgeOf(P, last), b = edgeOf(P, sel.edge), two = last.pt !== undefined && sel.edge.pt !== undefined; if (a && b && (two || a.z !== b.z || a.d !== b.d) && (a.z !== null || b.z !== null)) { P.choose({ edges: [last, sel.edge] }); return; } }
    }
    if (sel.sec !== undefined && now && !now.edge) { const A = sectionsOf(P), t = A[sel.sec], s = litOf(P); if (s && t && !s.inside && !t.inside && s.z1 !== null && t.z1 !== null) { const E = endsOf(s, now), T = endsOf(t, sel); if (Math.abs(t.z0 - s.z1) < 0.06) { P.choose({ edges: [E[0], T[1]], joined: true }); return; } if (Math.abs(t.z1 - s.z0) < 0.06) { P.choose({ edges: [T[0], E[1]], joined: true }); return; } } }
    P.choose(sel);
  }
  function tap(q) {
    if (ed.measure.on) { const o = near(q)[0], e = o && edgeOf(P, o.sel.edge); if (e && e.z !== null) ed.measure.mark({ d: e.d, z: e.z, name: e.name }); return; }
    if (one()) { const o = one(); if (o.tap) o.tap(q); return; } if (!shows()) return; const E = near(q), i = sectionAt(P, q.z, q.r);
    // a point or an edge is chosen already: the next tap on it lets it go, on another one it is the second end of the stretch, at once. Face and point near each other: the point
    const A = chosen(); if (A.length && !ed.asking) { const o = E[0] && A.some((e) => SAME(e, E[0].sel.edge)) ? E[0] : E.find((x) => x.sel.edge.pt !== undefined && x.sub !== 'the face') || E.find((x) => x.sel.edge.ln === undefined) || E[0]; if (o) { pick(o.sel); return; } } const pt = E.find((o) => o.sel.edge.pt !== undefined && o.sub !== 'the face'), on = pt && pt.e > FINGER && E.find((o) => o.sel.edge.ln !== undefined && o.e < 10); if (on) { ed.asking = null; ed.adding = false; pick(on.sel); return; } if (pt) { ed.asking = null; ed.adding = false; pick(pt.sel); return; }      // a point is never asked about: its neighbours are the rows of the list
    if (E.length > 1 && !(E[0].e < 10 && E[1].e > FINGER * 0.8)) { before = at = P.sel; ed.asking = [...E.slice(0, 5), ...(i !== null && E.length < 5 ? [{ sel: { sec: i }, name: sectionName(sectionsOf(P)[i]), sub: 'the section' }] : [])]; ed.paint(); return; }
    ed.asking = null; ed.adding = false; if (E.length) pick(E[0].sel); else if (i !== null) pick({ sec: i }); else { before = P.sel; ed.let(); }
  }

  // ---------------------------------------------------------------- pulling: a point, a whole line, a helper line
  const lineAt = ({ z, r }, bd = 24) => {
    let best = null;
    for (const q of P.shape.segs) for (let n = 1; n < q.pts.length; n++) {
      const [a, b] = [q.pts[n - 1], q.pts[n]], dx = b[0] - a[0], dy = (b[1] - a[1]) / 2, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((z - a[0]) * dx + (r - a[1] / 2) * dy) / l)) : 0, e = Math.hypot(a[0] + dx * u - z, a[1] / 2 + dy * u - r) * view.k; if (e >= bd) continue; bd = e;
      const flat = Math.abs(a[1] - b[1]) <= 0.1, square = Math.abs(dx) <= 0.05, both = q.from === null ? [q.to] : [q.from, q.to]; best = { e, kind: flat ? 'flat' : square ? 'square' : 'slope', ids: q.pts.length === 2 ? both : q.kind === 'step' ? [n === 1 ? q.from : q.to] : [n === 1 ? q.from : q.to] };
    }
    return best;
  };
  // steps of 0.5 mm (0.1 when it is zoomed in), and onto other edges, helper lines, the bar and the tool
  const snap = (v, f, not = []) => { const k = f === 'z' ? view.k : view.k / 2, st = app.els.st, A = f === 'z' ? [P.faceZ(), ...P.lines.filter((l) => l.z !== undefined).map((l) => l.z), ...cornersOf(P), st && st.z.pos] : [P.bar, ...P.lines.filter((l) => l.d !== undefined).map((l) => l.d)], B = P.pts.filter((p, i) => !not.includes(i) && complete(p)).map((p) => Number(p[f])), w = view.k > 45 ? 0.1 : 0.5, at = [...A, ...B].filter((q) => Number.isFinite(q) && (f === 'z' || q > 0) && Math.abs(q - v) < Math.min(7 / k, 0.6)).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0]; return r3(at ?? Math.round(v / w) * w); };
  const half = (v) => { const w = view.k > 45 ? 0.1 : 0.5; return r3(Math.round(v / w) * w); };
  // as far as it goes: when the last step is too far the finger gets the one before it
  const far = (f, by, d0, z0) => { let r = f(by), n = 0; while (!r.pts && !(r.bad || []).length && n++ < 80) { const s = (v, o) => { if (Math.abs(v) <= 0.5) return 0; const q = o === null ? v - 0.5 * Math.sign(v) : (v > 0 ? Math.ceil((o + v) * 2 - 1.001) : Math.floor((o + v) * 2 + 1.001)) / 2 - o; return q * v <= 0 ? 0 : q; }; by = { dd: s(by.dd, d0), dz: s(by.dz, z0) }; if (!by.dd && !by.dz) return { r: null, by }; r = f(by); } return { r, by, stop: n > 0 }; };
  // no pull may carry a point in front of the face of the bar that was not there before
  const inFront = (r) => { if (!r.pts) return r; const f = P.faceZ(); const i = r.pts.findIndex((p, n) => n < P.pts.length && complete(p) && Number(p.z) < f - 1e-6 && Number(P.pts[n].z) >= f - 1e-6); return i < 0 ? r : { bad: [], text: `${r.pts[i].name} would be in front of the face` }; };
  function grab(q) {
    if (one() || !shows() || !may() || ed.measure.on) return null; const E = near(q), line = lineAt(q), mine = chosen().filter((e) => e.pt !== undefined).map((e) => ({ i: e.pt, e: away(q, e.pt) })).filter((o) => o.e <= NEAR).sort((a, b) => a.e - b.e)[0], dot = P.shape.order.map((i) => ({ i, e: away(q, i, false) })).filter((o) => o.e < FINGER && (o.e < 13 || !line || line.e > 7)).sort((a, b) => a.e - b.e)[0], pt = mine ? { sel: { edge: { pt: mine.i } }, e: mine.e } : dot && { sel: { edge: { pt: dot.i } }, e: dot.e }, ln = E.find((o) => o.sel.edge.ln !== undefined), G = pt && !(ln && ln.e < pt.e && P.sel && SAME(P.sel, ln.sel)) ? { pt: pt.sel.edge.pt } : ln ? { ln: ln.sel.edge.ln } : line; if (!G) return null;
    const off = S.locked && S.locked() && G.ln === undefined, was = P.pts, live = {}; if (off) return { move() { if (performance.now() - said > 4000) { said = performance.now(); toast('LOCK is on: MORE, then LOCK lets you pull points and lines', 'warn', 5000); } } };
    const c = (d, z) => ({ z, r: Math.max(0, d) / 2 }), show = (f) => { held = { moved: true, get hot() { return f(); } }; };      // read when the picture is made: always the points as they are now
    if (P.sel && P.sel.edge === undefined) held = null;
    return {
      move({ dz, dr }) {
        if (G.ln !== undefined) { const l = P.lines.find((o) => o.id === G.ln); if (!l) return; G.from ??= l; const z = l.z !== undefined, v = z ? snapLine(G.from.z + dz, 'z', l.id) : Math.max(1, snapLine(G.from.d + 2 * dr, 'd', l.id)); if (v !== (z ? l.z : l.d)) P.setLine(l.id, z ? { z: v } : { d: v }, live); return; }
        if (G.pt !== undefined) { const p = was[G.pt], to = { d: Math.max(0, snap(Number(p.d) + 2 * dr, 'd', [G.pt])), z: snap(Number(p.z) + dz, 'z', [G.pt]) }; show(() => { const n = P.pts[G.pt]; return { pts: [c(Number(n.d), Number(n.z))], label: `Ø${num(Number(n.d))}   Z ${num(Number(n.z))}` }; }); if (!P.apply(() => pullPoint(was, G.pt, to), { live })) ed.paint(); return; }
        const p0 = was[G.ids[0]], dead = (v) => (Math.abs(v) * view.k < DEAD ? 0 : v), ez = dead(dz), er = dead(dr), by = G.kind === 'flat' ? { dd: er ? snap(Number(p0.d) + 2 * er, 'd', G.ids) - Number(p0.d) : 0, dz: ez ? snap(Number(p0.z) + ez, 'z', G.ids) - Number(p0.z) : 0 } : G.kind === 'square' ? { dd: er ? half(2 * er) : 0, dz: ez ? snap(Number(p0.z) + ez, 'z', G.ids) - Number(p0.z) : 0 } : { dd: half(2 * dr), dz: half(dz) }, sl = G.kind === 'slope', o = far((b) => inFront(pullLine(was, G, b)), by, null, null); const back = o.r || (live.on ? { pts: was } : null);
        show(() => { const A = G.ids.map((i) => P.pts[i]), n = A[0], dd = Number(n.d) - Number(p0.d), dq = Number(n.z) - Number(p0.z), sg = (v) => `${v < 0 ? '−' : '+'}${short(Math.abs(v))}`, L = A.length > 1 ? A.map((a) => c(Number(a.d), Number(a.z))) : [c(Number(n.d), G.kind === 'flat' ? P.shape.start : Number(n.z)), c(Number(n.d), Number(n.z))];
        return { pts: L, stop: !!(o.stop || o.r && !o.r.pts), label: o.r && !o.r.pts && o.r.text ? o.r.text : (!back || !back.pts) && (by.dd || by.dz) ? 'Held by its set angle' : G.kind === 'flat' ? `Ø${num(Number(n.d))}   Z ${sg(dq)}` : G.kind === 'square' ? `Z ${num(Number(n.z))}   Ø ${sg(dd)}` : `Ø ${sg(dd)}   Z ${sg(dq)}` }; }); if (!back || !P.apply(() => back, { live })) ed.paint();
      },
      end() { held = null; if (G.ln === undefined) P.settle(live); ed.paint(); },
    };
  }
  // a helper line goes to full millimetres and to the edges of the part
  const snapLine = (v, f, id) => { const k = f === 'z' ? view.k : view.k / 2, A = [...P.pts.filter(complete).map((p) => Number(p[f])), ...(f === 'z' ? [P.faceZ(), ...cornersOf(P)] : [P.bar]), ...P.lines.filter((l) => l.id !== id && l[f] !== undefined).map((l) => l[f])], at = A.filter((q) => Math.abs(q - v) < Math.min(9 / k, 1)).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0]; return r3(at ?? Math.round(v)); };

  // ---------------------------------------------------------------- sizes on the drawing
  const size = (id) => {
    if (S.more && S.more(id)) return; const p = one(); if (p) { p.onDim(id); return; } if (!may()) return;
    if (id.startsWith('lx-')) { P.dropLine(+id.slice(3)); return; } if (id.startsWith('ln-') && !(P.sel && P.sel.edge && P.sel.edge.ln === +id.slice(3))) P.choose({ edge: { ln: +id.slice(3) } });
    const s = litOf(P); if (id === 'sec-d0' && s && s.kind === 'bar') { P.barSheet(); return; } askSize(ed, id).catch(err);
  };
  gestures(view, { size, number: (id) => (one() ? (one().number ? one().number(id) : null) : !may() || id.startsWith('lx-') ? null : pullSize(ed, id)), grab, tap, hold(q) { if (one() || !shows() || !may() || ed.measure.on) return false; const i = near(q).find((o) => o.sel.edge.pt !== undefined); if (!i) return false; pointSheet(ed, i.sel.edge.pt); return true; }, twice() { if (P.sel || before) { P.choose(before); before = null; } if (S.whole) S.whole(); } });

  // ---------------------------------------------------------------- for the screen
  ed.key = () => JSON.stringify([panelModel(ed), P.name]);
  ed.paintIn = (side) => { ed.live = null; paintPanel(ed, side, panelModel(ed)); if (ed.measure.on) ed.live = () => ed.measure.live && ed.measure.live(); };
  ed.scene = (base) => sceneOf(P, base, app.els.st, { sizes, names: !S.names || S.names(), line: shows(), held, hand: S.who === 'hand', open: ed.fixN() });
  // what is not needed all the time: [icon, name, what it does, function, off]
  ed.acts = () => [['trash', P.picked() < 0 ? 'DELETE' : `DELETE ${nameOf(P.pts, P.picked())}`, P.picked() < 0 ? 'tap a point first' : 'or pull its row aside', () => { letStop(app); P.remove(P.picked()); }, P.picked() < 0 || !may()], ['rows', 'ORDER', P.route() ? 'as on the drawing again' : 'pull a row by its left end', P.asDrawn, !P.route() || !may()], ['measure', 'MEASURE', 'distance, angle, taper', () => { ed.asking = null; ed.adding = false; P.choose(null); ed.measure.open(); }], ['library', 'MY SHAPES', P.name || 'save and load', P.shapes, !may()], ['list', 'SIZES', SAYS[sizes], () => { sizes = SIZES[(SIZES.indexOf(sizes) + 1) % SIZES.length]; try { localStorage.setItem(KEY, sizes); } catch { /* sandboxed page */ } toast(`Sizes on the drawing: ${SAYS[sizes]}`, 'info'); ed.paint(); }, false, 'stay'], ['erase', 'CLEAR ALL', 'points and helper lines', () => { if (app.lathe && app.lathe.point >= 0) app.lathe.cancelGo(); P.sel = null; P.clear(); }, !may() || !P.pts.length && !P.lines.length]];
  return ed;
}
