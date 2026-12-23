// Shapes of tools, drawn the way they look on this lathe: the operator looks down, the chuck is on the left, the tool post is
// below the part (operator's side), the tailstock is on the right.
//
// Tool frame, mm: [a, c], the tip is at (0, 0), a grows to the right (towards the tailstock), c grows down (away from the axis).
//   toolShape(tool) -> { kind, cut:'left'|'front'|'right', insert:[[a,c]..], holder:[[a,c]..], screw:{a,c,r}|null, box:{a0,a1,c0,c1}, turned?:[..] }
//   drawTool(ctx, tool, scale, x, y, opts) draws it with the tip at (x, y); scale = px per mm.
//      opts: { ghost:true (outline only), minInsert: px (small scales keep the insert readable), len: mm of holder shown, live:'axial'|'radial'|'angle', ang: degrees for 'angle', half:true }
//   toolIcon(canvas, tool, opts) fits one tool into a small canvas (buttons, cards)
//   drawFront(ctx, {...}) front view of the part for work with the live tool: angle C, holes / flats / keyway, the cutter
// Kinds: turn, face, bore, groove (= part), thread, chamfer; mill / drill = live tool (axial or radial);
//        tailstock: centredrill, drill (slot 'tail'), endmill, reamer, tap, die (d, pitch, od, h), livecentre, deadcentre.

const RAD = Math.PI / 180;
export const TAIL_KINDS = ['centredrill', 'drill', 'endmill', 'reamer', 'tap', 'die', 'livecentre', 'deadcentre'];
export const TAIL_NAMES = { empty: 'Empty', centredrill: 'Centre drill', drill: 'Drill', endmill: 'End mill', reamer: 'Reamer', tap: 'Tap', die: 'Die', livecentre: 'Live centre', deadcentre: 'Dead centre' };
export const isTail = (t) => !!t && (t.slot === 'tail' || (TAIL_KINDS.includes(t.kind) && t.kind !== 'drill'));
export const isLive = (t) => !!t && !isTail(t) && (t.kind === 'mill' || t.kind === 'drill');

const C = {
  insert: ['#FFE9A3', '#E9B93A'], insertEdge: '#8A6412', holder: ['#A9B4C0', '#5B6672'], holderEdge: '#1B222A', dark: ['#59636F', '#2B323B'], screw: '#2A2F36',
  hss: ['#E2E8EE', '#8593A1'], body: ['#75818E', '#333C46'], ring: '#58A6FF',
};

// ---------------------------------------------------------------- shapes
const angleOf = (t) => {
  const code = String(t.insert || '').trim().toUpperCase(), all = `${t.name || ''} ${t.holder || ''}`;
  const m = all.match(/(35|55|60|80|90)\s*°/); if (m) return Number(m[1]);
  return { C: 80, W: 80, D: 55, V: 35, T: 60, S: 90, K: 55 }[code[0]] || (/finish/i.test(all) ? 35 : 80);
};
const rot = (pts, deg) => { const s = Math.sin(deg * RAD), k = Math.cos(deg * RAD); return pts.map(([a, c]) => [a * k - c * s, a * s + c * k]); };
const mirror = (pts) => pts.map(([a, c]) => [a, -c]);

import { geoShape, drawGeo, geoIcon } from './toolgeo.js';      // tools of the standard library have their real geometry in tool.geo
export function toolShape(tool = {}) {
  const t = tool, kind = t.kind === 'part' ? 'groove' : t.kind || 'turn';
  if (isTail(t)) return tailShape(t);
  if (t.geo) { const g = geoShape(t); if (g) return g; }
  if (kind === 'mill' || kind === 'drill') return liveShape(t, t.live || 'radial');
  const inside = kind === 'bore' || t.inside;
  let S;
  if (kind === 'groove') {
    const w = Number(t.width) || 2, reach = Number(t.reach) || 14, sh = Math.max(12, w + 8);
    S = { cut: 'front', insert: [[-w, 0], [0, 0], [-0.12 * w, Math.min(7, reach * 0.5)], [-0.88 * w, Math.min(7, reach * 0.5)]],
      blade: [[-0.9 * w, 3], [-0.1 * w, 3], [-0.1 * w, reach + 2], [-0.9 * w, reach + 2]], holder: [[-w, reach], [sh * 0.55 - w, reach], [sh - w, reach + 7], [sh - w, 80], [-w, 80]], screw: { a: sh / 2 - w, c: reach + 10, r: 1.5 } };
  } else if (kind === 'thread') {
    const h = 2.6, w = h * Math.tan(30 * RAD);
    S = { cut: 'front', insert: [[0, 0], [w, h], [3.3, h + 0.5], [6.6, 11.4], [5.8, 12.4], [-2.6, 12.4], [-3.3, 11.6], [-3, h + 0.6], [-w, h]],
      holder: [[-3.8, 5.6], [5, 5.6], [10, 12], [10, 80], [-2.4, 80], [-2.4, 16], [-3.8, 13.4]], screw: { a: 1, c: 8.4, r: 1.5 } };
  } else if (kind === 'chamfer') {
    const L = 9; S = { cut: 'left', insert: rot([[0, 0], [L, 0], [L, L], [0, L]], 45).map(([a, c]) => [a, c]), holder: [[-4.6, 7], [4.6, 7], [8, 12], [8, 80], [-6, 80], [-6, 12]], screw: { a: 0, c: 6.4, r: 1.6 } };
  } else if (/hss/i.test(t.material || '') && !String(t.insert || '').match(/[A-Z]{2}/)) {
    S = { cut: 'left', hss: true, insert: [[0, 0], [8.6, 1.2], [9.6, 3], [9.6, 26], [1.4, 26], [1.4, 14]], holder: [[-1.5, 20], [12.5, 20], [12.5, 80], [-1.5, 80]], screw: null };
  } else {
    const w = angleOf(t), lead = w >= 80 ? 5 : 3, ic = w <= 40 ? 6.35 : 9.5, L = Math.min(11.5, ic / Math.sin(w * RAD));
    const e1 = [Math.sin(lead * RAD), Math.cos(lead * RAD)], e2 = [Math.sin((lead + w) * RAD), Math.cos((lead + w) * RAD)];
    const P1 = e1.map((v) => v * L), P3 = e2.map((v) => v * L), P2 = [P1[0] + P3[0], P1[1] + P3[1]], low = Math.max(P1[1], P2[1]);
    S = { cut: 'left', angle: w, insert: [[0, 0], P1, P2, P3], screw: { a: P2[0] / 2, c: P2[1] / 2, r: ic * 0.17 },
      holder: [[P1[0] * 0.5 + 0.9, P1[1] * 0.5], [P3[0] * 0.55, P3[1] * 0.55 + 1], [P3[0] + 1.2, P3[1] + 0.8], [Math.max(14.4, P2[0] + 1.6), low + 5], [Math.max(14.4, P2[0] + 1.6), 80], [2.3, 80], [2.3, low + 5], [P1[0] + 0.5, P1[1] + 1]] };
    if (P1[0] + 0.5 > 2.3) S.holder[7] = [2.3, P1[1] + 2];
  }
  if (inside) {        // a bar that goes into the hole from the tailstock side; it cuts the wall on the operator's side
    const bd = Number(t.dia) || 10, k = Math.min(0.62, bd / 16), ins = mirror(S.insert).map(([a, c]) => [a * k, c * k]);
    S = { ...S, inside: true, insert: ins, blade: null, screw: S.screw && { a: S.screw.a * k, c: -S.screw.c * k, r: S.screw.r * k }, round: true,
      holder: [[ins[1][0] + 0.7 * k, -0.9], [9, -0.9], [12, -0.6], [90, -0.6], [90, -bd - 0.6], [2.4, -bd - 0.6], [1.2, -bd * 0.8]] };
  }
  return { kind: inside ? 'bore' : kind, ...S, box: boxOf([S.insert, S.holder]) };
}
// Z that the drawing needs for the origin of a tool shape, from the Z the readouts show. A turning tool shows its tip. A blade (grooving, parting)
// shows its chuck-side edge, and its insert reaches from there towards the tailstock: the origin is that far from the shown Z. One place for the
// drawing (draw.js, scene.js) and for the material that the tool takes away (free.js).
export function originZ(tool, z) {
  if (!tool || (tool.kind !== 'groove' && tool.kind !== 'part')) return z;
  const I = toolShape(tool).insert, a0 = Math.min(...I.map((p) => p[0])); return z + a0;
}
const boxOf = (ps) => { const q = ps.flat(); return { a0: Math.min(...q.map((p) => p[0])), a1: Math.max(...q.map((p) => p[0])), c0: Math.min(...q.map((p) => p[1])), c1: Math.max(...q.map((p) => p[1])) }; };

// Round things on their own axis: parts { s0, s1, r0, r1, look } along s from the tip. 'tail' and 'axial' point left, 'radial' points up.
function tailShape(t) {
  const d = Number(t.d ?? t.dia) || 10, r = d / 2, out = Math.max(6, Number(t.out) || Math.max(12, Math.min(Number(t.len) || 60, 6 * d))), T = [];
  let end = out;
  if (t.kind === 'die') {                                       // a cup with the round die in front; it slides on a bar in the tailstock
    const G = dieGeo(t), L = G.L + 30;
    return { kind: 'die', die: G, cut: 'left', axis: 'tail', turned: [{ s0: 0, s1: G.L, r0: G.R, r1: G.R, look: 'body' }, { s0: G.L, s1: L, r0: G.rs, r1: G.rs, look: 'steel' }], insert: [[0, -G.od / 2], [G.h, -G.od / 2], [G.h, G.od / 2], [0, G.od / 2]], holder: [[0, -G.R], [G.L, -G.R], [G.L, G.R], [0, G.R]], screw: null, box: { a0: -0.34 * G.R, a1: G.L + 14, c0: -G.R, c1: G.R } };
  }
  if (t.kind === 'centredrill') {
    const b = Math.max(r, 3.15), p = Math.max(0.8, b * 0.32), c0 = p * 1.2, c1 = c0 + (b - p) / Math.tan(30 * RAD);
    T.push({ s0: 0, s1: p * 0.5, r0: 0, r1: p, look: 'hss' }, { s0: p * 0.5, s1: c0, r0: p, r1: p, look: 'hss' }, { s0: c0, s1: c1, r0: p, r1: b, look: 'hss', flutes: 1 }, { s0: c1, s1: Math.max(out, c1 + 6), r0: b, r1: b, look: 'hss' }); end = Math.max(out, c1 + 6);
  } else if (t.kind === 'livecentre' || t.kind === 'deadcentre') {
    const live = t.kind === 'livecentre', body = live ? Math.max(12, (Number(t.bodyD) || (Number(t.d) > 20 ? Number(t.d) : 44)) / 2) : 0, tip = live ? 7 : 9, L = tip / Math.tan(30 * RAD);
    T.push({ s0: 0, s1: L, r0: 0, r1: tip, look: 'steel' }, { s0: L, s1: L + (live ? 5 : 8), r0: tip, r1: tip, look: 'steel' });
    if (live) T.push({ s0: L + 5, s1: L + 9, r0: body * 0.8, r1: body, look: 'body' }, { s0: L + 9, s1: L + 45, r0: body, r1: body, look: 'body', ring: L + 15 }, { s0: L + 45, s1: L + 110, r0: 9, r1: 8, look: 'steel' });
    else T.push({ s0: L + 8, s1: L + 80, r0: 9, r1: 8, look: 'steel' });
    return { kind: t.kind, cut: 'left', axis: 'tail', turned: T, insert: [[0, 0], [L, tip], [L, -tip]], holder: [[L, -tip], [L + 60, -tip], [L + 60, tip], [L, tip]], screw: null, box: { a0: 0, a1: L + (live ? 60 : 50), c0: -Math.max(tip, body), c1: Math.max(tip, body) } };
  } else {
    const point = t.kind === 'drill' ? r / Math.tan(59 * RAD) : t.kind === 'endmill' ? 0 : r * 0.35, cutL = Math.min(out * 0.82, Math.max(6 * d, 14));
    if (point) T.push({ s0: 0, s1: point, r0: t.kind === 'drill' ? 0 : r * 0.7, r1: r, look: 'hss' });
    T.push({ s0: point, s1: cutL, r0: r, r1: r, look: 'hss', helix: t.kind === 'drill' ? 5.6 * d : t.kind === 'endmill' ? 4.2 * d : 0, straight: t.kind === 'reamer' ? 6 : t.kind === 'tap' ? 3 : 0, teeth: t.kind === 'tap' ? Math.max(0.5, Number(t.pitch) || d * 0.15) : 0 },
      { s0: cutL, s1: out, r0: t.kind === 'reamer' || t.kind === 'tap' ? r * 0.82 : r, r1: t.kind === 'reamer' || t.kind === 'tap' ? r * 0.82 : r, look: 'hss' });
  }
  // drill chuck
  const q = Math.max(15, r + 6);
  T.push({ s0: end, s1: end + 7, r0: r + 2.5, r1: q * 0.72, look: 'steel', jaws: true }, { s0: end + 7, s1: end + 19, r0: q * 0.78, r1: q, look: 'body' }, { s0: end + 19, s1: end + 36, r0: q, r1: q, look: 'body', knurl: true }, { s0: end + 36, s1: end + 100, r0: 8, r1: 8, look: 'steel' });
  return { kind: t.kind, chuckAt: end, cut: 'left', axis: 'tail', turned: T, insert: [[0, 0], [r, r], [end, r], [end, -r], [r, -r]], holder: [[end, -q], [end + 40, -q], [end + 40, q], [end, q]], screw: null, box: { a0: 0, a1: end + 40, c0: -Math.max(q, r), c1: Math.max(q, r) } };
}

const dieGeo = (t) => { const d = Number(t.d) || 8, p = Number(t.pitch) || d * 0.15, od = Math.max(Number(t.od) || 25, d + 6), h = Number(t.h) || 9; return { d, p, od, h, R: od / 2 + 5, L: h + 16, rs: Math.max(9, d / 2 + 4) }; };
// Seen a little from the front, so that the die in it can be read; section: cut open along the axis, the bar can be seen going in.
function drawDie(ctx, t, k, { section = false } = {}) {
  const G = dieGeo(t), { d, p, od, h, R, L, rs } = G, r = d / 2, X = (v) => v * k, HATCH = 'rgba(20,28,36,.35)';
  const bar = (s0, s1, r0, r1, col, lw = 1) => { for (const q of [-1, 1]) { ctx.beginPath(); ctx.rect(X(s0), q < 0 ? -X(r1) : X(r0), X(s1 - s0), X(r1 - r0)); ctx.fillStyle = grad(ctx.createLinearGradient(0, -X(r1), 0, X(r1)), col); ctx.fill(); ctx.strokeStyle = C.holderEdge; ctx.lineWidth = lw; ctx.stroke(); } };
  if (section) {
    bar(L, L + 34, r + 1, rs, C.holder); bar(h, L, r + 1, R, C.body); bar(0, h, od / 2, R, C.body);
    for (const q of [-1, 1]) {                                  // the die itself, teeth on the inside, one of the holes for the chips
      ctx.beginPath(); ctx.moveTo(0, q * X(od / 2)); ctx.lineTo(X(h), q * X(od / 2)); ctx.lineTo(X(h), q * X(r)); const n = Math.max(1, Math.round(h / p)), st = h / n, dp = 0.61 * p; for (let i = n; i > 0; i--) { ctx.lineTo(X((i - 0.5) * st), q * X(r - dp)); ctx.lineTo(X((i - 1) * st), q * X(r)); } ctx.lineTo(0, q * X(r + 0.8 * p)); ctx.closePath();
      ctx.fillStyle = grad(ctx.createLinearGradient(0, q * X(r), 0, q * X(od / 2)), C.insert); ctx.fill(); ctx.strokeStyle = C.insertEdge; ctx.lineWidth = 1.2; ctx.stroke();
      const a = r + (od / 2 - r) * 0.22, b = r + (od / 2 - r) * 0.62; ctx.fillStyle = 'rgba(40,28,4,.45)'; ctx.fillRect(0, q > 0 ? X(a) : -X(b), X(h), X(b - a));
      ctx.fillStyle = '#1B222A'; ctx.fillRect(X(h / 2 - 1.4), q > 0 ? X(od / 2 - 0.6) : -X(R), X(2.8), X(R - od / 2 + 0.6));      // the screw that holds it
      ctx.strokeStyle = HATCH; ctx.lineWidth = 1; ctx.save(); ctx.beginPath(); ctx.rect(X(h), q > 0 ? X(r + 1) : -X(R), X(L - h), X(R - r - 1)); ctx.clip(); ctx.beginPath(); for (let s = -X(R); s < X(L + R); s += 9) { ctx.moveTo(s, -X(R)); ctx.lineTo(s + 2 * X(R), X(R)); } ctx.stroke(); ctx.restore();
    }
    return;
  }
  const e = 0.34, ell = (x, ry, col, w = 1, stroke = C.holderEdge) => { ctx.beginPath(); ctx.ellipse(X(x), 0, X(ry) * e, X(ry), 0, 0, 7); if (col) { ctx.fillStyle = col; ctx.fill(); } if (w) { ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke(); } };
  const tube = (s0, s1, q, col, ribs) => { ctx.beginPath(); ctx.moveTo(X(s0), -X(q)); ctx.lineTo(X(s1), -X(q)); ctx.ellipse(X(s1), 0, X(q) * e, X(q), 0, -Math.PI / 2, Math.PI / 2); ctx.lineTo(X(s0), X(q)); ctx.closePath(); ctx.fillStyle = grad(ctx.createLinearGradient(0, -X(q), 0, X(q)), col); ctx.fill(); ctx.strokeStyle = C.holderEdge; ctx.lineWidth = 1.2; ctx.stroke(); if (ribs) { ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(16,22,28,.5)'; ctx.lineWidth = 1; for (let s = X(s1 - ribs); s < X(s1) + X(q); s += 4) { ctx.beginPath(); ctx.ellipse(s, 0, X(q) * e, X(q), 0, -Math.PI / 2, Math.PI / 2); ctx.stroke(); } ctx.restore(); } };
  tube(L, L + 60, rs, C.holder); tube(0, L, R, C.body, 9); ell(0, R, '#8996A4', 1.2);
  const g = ctx.createLinearGradient(0, -X(od / 2), 0, X(od / 2)); g.addColorStop(0, C.insert[0]); g.addColorStop(1, C.insert[1]); ell(0, od / 2, g, 1.4, C.insertEdge);
  const dark = '#20262D', a = r + (od / 2 - r) * 0.34, ch = Math.max(0.17 * od / 2, (od / 2 - r) * 0.3); for (let i = 0; i < 4; i++) { const w = (45 + 90 * i) * RAD; ctx.beginPath(); ctx.ellipse(X(a * Math.cos(w)) * e, X(a * Math.sin(w)), X(ch) * e, X(ch), 0, 0, 7); ctx.fillStyle = dark; ctx.fill(); }
  ell(0, r, dark, Math.max(1.2, X(0.35 * p)), C.insertEdge); ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, X(0.7)); ctx.beginPath(); ctx.moveTo(0, -X(od / 2)); ctx.lineTo(0, -X(a + ch)); ctx.stroke();
}

// live tool: a small spindle in a Multifix holder with an ER11 nut. axial = works on the face, radial = works on the Ø.
export function liveShape(t, pos = 'radial') {
  const d = Number(t.dia ?? t.d) || 6, r = d / 2, drill = t.kind === 'drill', out = Math.max(14, Math.min(26, 2.4 * d)), p = drill ? r / Math.tan(59 * RAD) : 0;
  const T = [];
  if (p) T.push({ s0: 0, s1: p, r0: 0, r1: r, look: 'hss' });
  T.push({ s0: p, s1: out * 0.8, r0: r, r1: r, look: 'hss', helix: (drill ? 5.6 : 4.2) * d }, { s0: out * 0.8, s1: out, r0: r, r1: r, look: 'hss' },
    { s0: out, s1: out + 3, r0: 6, r1: 8, look: 'steel' }, { s0: out + 3, s1: out + 13, r0: 8, r1: 8, look: 'steel', hex: true }, { s0: out + 13, s1: out + 17, r0: 9.5, r1: 9.5, look: 'steel' },
    { s0: out + 17, s1: out + 20, r0: 15, r1: 17, look: 'body' }, { s0: out + 20, s1: out + 86, r0: 17, r1: 17, look: 'body', ring: out + 27, led: out + 33 }, { s0: out + 86, s1: out + 94, r0: 6, r1: 5, look: 'dark' });
  const ax = pos !== 'radial', q = (s, w) => (ax ? [s, w] : [w, s]);
  return { kind: t.kind, live: pos, axis: ax ? 'axial' : 'radial', cut: ax ? 'left' : 'front', turned: T, insert: [q(0, 0), q(r, r), q(out, r), q(out, -r), q(r, -r)], holder: [q(out, -17), q(out + 86, -17), q(out + 86, 17), q(out, 17)], screw: null,
    box: ax ? { a0: 0, a1: out + 90, c0: -17, c1: 17 } : { a0: -17, a1: 17, c0: 0, c1: out + 90 } };
}

// ---------------------------------------------------------------- drawing
const grad = (g, [a, b]) => { g.addColorStop(0, b); g.addColorStop(0.28, a); g.addColorStop(0.5, a); g.addColorStop(1, b); return g; };
const LOOK = { hss: C.hss, steel: C.holder, body: C.body, dark: C.dark };

function poly(ctx, pts, f) { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = f(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); }
function roundPoly(ctx, pts, f, r) {
  const P = pts.map(f), n = P.length, mid = [(P[0][0] + P[n - 1][0]) / 2, (P[0][1] + P[n - 1][1]) / 2];
  ctx.beginPath(); ctx.moveTo(...mid);
  for (let i = 0; i < n; i++) ctx.arcTo(...P[i], ...P[(i + 1) % n], r);
  ctx.closePath();
}

// turned things: s along the axis from the tip, w across. The context is moved so that s goes right (or down for 'radial').
function drawTurned(ctx, T, k, opts) {
  const maxS = opts.len || 1e9;
  for (const p of T) {
    if (p.s0 >= maxS) continue;
    const s0 = p.s0 * k, s1 = Math.min(p.s1, maxS) * k, r0 = Math.max(p.r0 * k, p.r0 > 0 ? 0.6 : 0), r1 = Math.max(p.r1 * k, 0.6), R = Math.max(r0, r1);
    ctx.beginPath(); ctx.moveTo(s0, -r0); ctx.lineTo(s1, -r1); ctx.lineTo(s1, r1); ctx.lineTo(s0, r0); ctx.closePath();
    ctx.fillStyle = grad(ctx.createLinearGradient(0, -R, 0, R), LOOK[p.look] || C.holder); ctx.fill();
    ctx.save(); ctx.clip();
    if (p.helix && R > 2) {                                   // two flutes as dark bands around the core
      const L = p.helix * k, band = L * 0.2; ctx.fillStyle = 'rgba(28,36,46,.62)';
      for (let q = -1; q * L / 2 < s1 - s0 + L; q++) {
        ctx.beginPath();
        for (let a = -90; a <= 90; a += 15) ctx.lineTo(s0 + q * L / 2 + (a / 360) * L, -R * Math.sin(a * RAD));
        for (let a = 90; a >= -90; a -= 15) ctx.lineTo(s0 + q * L / 2 + (a / 360) * L + band, -R * Math.sin(a * RAD));
        ctx.closePath(); ctx.fill();
      }
    }
    if (p.straight) { ctx.strokeStyle = 'rgba(28,36,46,.6)'; ctx.lineWidth = Math.max(1, R * 0.16); for (let i = 1; i < p.straight; i++) { const w = -R + 2 * R * i / p.straight; ctx.beginPath(); ctx.moveTo(s0, w); ctx.lineTo(s1, w); ctx.stroke(); } }
    if (p.flutes && R > 3) { ctx.fillStyle = 'rgba(28,36,46,.45)'; ctx.fillRect(s0, -R * 0.12, s1 - s0, R * 0.5); }
    if (p.hex) { ctx.strokeStyle = 'rgba(20,26,33,.7)'; ctx.lineWidth = 1; for (const w of [-0.5, 0.5]) { ctx.beginPath(); ctx.moveTo(s0, w * R); ctx.lineTo(s1, w * R); ctx.stroke(); } }
    if (p.knurl) { ctx.strokeStyle = 'rgba(20,26,33,.55)'; ctx.lineWidth = 1; for (let s = s0 + 3; s < s1; s += 4) { ctx.beginPath(); ctx.moveTo(s, -R); ctx.lineTo(s, R); ctx.stroke(); } }
    if (p.jaws) { ctx.strokeStyle = 'rgba(20,26,33,.7)'; ctx.lineWidth = 1.2; for (const w of [-0.28, 0.28]) { ctx.beginPath(); ctx.moveTo(s0, w * r0); ctx.lineTo(s1, w * r1); ctx.stroke(); } }
    if (p.ring) { ctx.fillStyle = 'rgba(10,14,18,.6)'; ctx.fillRect(p.ring * k, -R, Math.max(1.5, 1.2 * k), 2 * R); }
    if (p.led) { ctx.fillStyle = C.ring; ctx.fillRect(p.led * k, -R, Math.max(2, 1.6 * k), 2 * R); }
    ctx.restore();
    if (p.teeth) {                                              // tap: thread teeth on both edges
      const pt = Math.max(3, p.teeth * k), h = pt * 0.55; ctx.fillStyle = C.hss[1]; ctx.beginPath();
      for (const sg of [-1, 1]) { ctx.moveTo(s0, sg * R); for (let s = s0; s < s1 - pt; s += pt) { ctx.lineTo(s + pt / 2, sg * (R + h)); ctx.lineTo(s + pt, sg * R); } ctx.closePath(); }
      ctx.fill();
    }
    ctx.strokeStyle = C.holderEdge; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s0, -r0); ctx.lineTo(s1, -r1); ctx.lineTo(s1, r1); ctx.lineTo(s0, r0); ctx.closePath(); ctx.stroke();
  }
}

export function drawTool(ctx, tool, scale, x, y, opts = {}) {
  if (!tool || tool.kind === 'empty') return null;
  if (tool.geo && !opts.live && !isTail(tool)) return drawGeo(ctx, tool, scale, x, y, opts);
  const S = opts.live && !isTail(tool) && (tool.kind === 'mill' || tool.kind === 'drill') ? liveShape(tool, opts.live) : toolShape(tool);
  let k = scale;
  const ins = boxOf([S.insert]), size = Math.max(ins.a1 - ins.a0, S.kind === 'groove' ? 6 : ins.c1 - ins.c0);
  if (opts.minInsert && !S.turned) k = Math.max(k, opts.minInsert / size);
  if (opts.maxInsert && !S.turned) k = Math.min(k, opts.maxInsert / size);
  ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round';
  if (opts.ghost) ctx.globalAlpha *= 0.4;
  if (S.turned) {
    if (opts.half) { ctx.beginPath(); ctx.rect(-4, 0, 1e5, 1e5); ctx.clip(); }
    if (S.axis === 'radial') ctx.rotate(Math.PI / 2); else if (opts.live === 'angle') ctx.rotate((opts.ang || 45) * RAD);      // 0 = from the front, 90 = from the side
    if (S.die) drawDie(ctx, tool, k, { section: !!opts.section }); else drawTurned(ctx, S.turned, k, opts);
    ctx.restore(); return { shape: S, k };
  }
  const f = ([a, c]) => [a * k, c * k], L = opts.len ? Math.min(80, opts.len) : 80;
  const hold = S.holder.map(([a, c]) => (S.inside ? [Math.min(a, L), c] : [a, Math.min(c, L)]));
  const hb = boxOf([hold]);
  // holder
  const g = S.inside ? ctx.createLinearGradient(0, hb.c0 * k, 0, hb.c1 * k) : ctx.createLinearGradient(hb.a0 * k, 0, hb.a1 * k, 0);
  poly(ctx, hold, f); ctx.fillStyle = S.inside ? grad(g, C.holder) : (g.addColorStop(0, '#8592A0'), g.addColorStop(0.16, '#B9C4CF'), g.addColorStop(0.24, '#7F8B98'), g.addColorStop(1, '#5A6571'), g); ctx.fill();
  ctx.strokeStyle = C.holderEdge; ctx.lineWidth = 1.2; ctx.stroke();
  if (S.blade) { poly(ctx, S.blade, f); ctx.fillStyle = '#6F7B88'; ctx.fill(); ctx.stroke(); }
  // insert
  const ib = boxOf([S.insert]), gi = ctx.createLinearGradient(ib.a0 * k, ib.c0 * k, ib.a1 * k, ib.c1 * k), pal = S.hss ? C.hss : C.insert;
  gi.addColorStop(0, pal[0]); gi.addColorStop(1, pal[1]);
  const nose = Math.max(0.6, Math.min(S.kind === 'thread' ? 0.8 : 3, (Number(tool.noseR) || 0.4) * k));
  if (S.kind === 'thread' || S.kind === 'groove') poly(ctx, S.insert, f); else roundPoly(ctx, S.insert, f, nose);
  ctx.fillStyle = gi; ctx.fill(); ctx.strokeStyle = C.insertEdge; ctx.lineWidth = 1.2; ctx.stroke();
  if (S.insert.length === 4 && !S.hss && S.kind !== 'groove' && k * size > 26) {          // chip breaker line
    const m = [(S.insert[0][0] + S.insert[2][0]) / 2, (S.insert[0][1] + S.insert[2][1]) / 2];
    roundPoly(ctx, S.insert.map(([a, c]) => [m[0] + (a - m[0]) * 0.78, m[1] + (c - m[1]) * 0.78]), f, nose); ctx.strokeStyle = 'rgba(138,100,18,.55)'; ctx.lineWidth = 1; ctx.stroke();
  }
  if (S.screw) {
    const sx = S.screw.a * k, sy = S.screw.c * k, r = S.screw.r * k;
    if (r > 1) { ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fillStyle = C.screw; ctx.fill(); ctx.strokeStyle = '#B9C4CF'; ctx.lineWidth = Math.max(0.8, r * 0.18); if (r > 2.5) { ctx.beginPath(); ctx.arc(sx, sy, r * 0.62, 0, 7); ctx.stroke(); } }
  }
  ctx.restore();
  return { shape: S, k };
}

// One tool in a small canvas. opts: { live, pad, bg }
export function toolIcon(cv, tool, opts = {}) {
  if (tool && tool.geo && !opts.live && !isTail(tool)) return geoIcon(cv, tool, opts);
  const dpr = Math.max(1, globalThis.devicePixelRatio || 1), w = cv.clientWidth || cv.width, h = cv.clientHeight || cv.height;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  if (!tool || tool.kind === 'empty') { ctx.strokeStyle = '#8B949E'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.strokeRect(w * 0.28, h * 0.3, w * 0.44, h * 0.4); ctx.setLineDash([]); return; }
  const S = opts.live ? liveShape(tool, opts.live) : toolShape(tool), pad = opts.pad ?? 6, B = S.box;
  let a0 = B.a0, a1 = B.a1, c0 = B.c0, c1 = B.c1;
  if (S.turned) { const show = S.axis === 'radial' ? Math.min(c1, 58) : Math.min(a1, S.live ? 58 : S.chuckAt ? S.chuckAt + 14 : a1); if (S.axis === 'radial') c1 = show; else a1 = show; } else if (S.inside) a1 = 34; else c1 = Math.max(24, 24 * (w ? h / w : 1) * 0.9);
  const k = Math.min((w - 2 * pad) / (a1 - a0), (h - 2 * pad) / (c1 - c0));
  const x = (w - (a1 - a0) * k) / 2 - a0 * k, y = (h - (c1 - c0) * k) / 2 - c0 * k;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  if (opts.live === 'angle') { const q = Math.min(w, h) / 70; drawTool(ctx, tool, q, w * 0.16, h * 0.16, { live: 'angle', ang: opts.ang, len: 100 }); ctx.restore(); return; }
  drawTool(ctx, tool, k, x, y, { live: opts.live, len: S.turned ? (S.axis === 'radial' ? c1 : a1) : S.inside ? a1 : c1 });
  ctx.restore();
}

// Front view for the live tool: you look from the tailstock at the chuck, the operator (and a radial cutter) is on the left.
// { x, y, r (px of the part), d (mm), c (present angle), cutter:{ d, pos:'radial'|'axial', pcd }, active, done, features:[{ type:'hole'|'cross'|'flat'|'keyway'|'slot', angle, pcd, dia, af, width, depth }] }
// Turning the chuck forward (C grows) brings the feature with angle = C to the cutter.
export function drawFront(ctx, o) {
  const { x, y, r } = o, d = o.d || 30, k = r / (d / 2), c = o.c || 0, F = o.features || [];
  const at = (a) => (180 - a + c) * RAD, P = (a, rad) => [x + Math.cos(at(a)) * rad * k, y - Math.sin(at(a)) * rad * k];
  ctx.save(); ctx.lineJoin = 'round';
  // part
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05); g.addColorStop(0, '#A9CCEE'); g.addColorStop(0.65, '#6C9FD0'); g.addColorStop(1, '#3C6690');
  ctx.save(); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  const bg = o.bg || '#101418';
  for (const f of F) {
    ctx.fillStyle = bg;
    if (f.type === 'flat' && f.af) { ctx.save(); ctx.translate(x, y); ctx.rotate(-at(f.angle)); ctx.fillRect(f.af / 2 * k, -r, r, 2 * r); ctx.restore(); }
    if (f.type === 'keyway') { ctx.save(); ctx.translate(x, y); ctx.rotate(-at(f.angle)); const w = (f.width || 6) * k; ctx.fillRect(r - (f.depth || 3) * k, -w / 2, r, w); ctx.restore(); }
    if (f.type === 'slot') { ctx.save(); ctx.translate(x, y); ctx.rotate(-at(f.angle)); const w = Math.max(3, (f.width || 1.5) * k); ctx.fillRect(-r, -w / 2, 2 * r, w); ctx.restore(); }
    if (f.type === 'cross') { ctx.save(); ctx.translate(x, y); ctx.rotate(-at(f.angle)); const w = (f.dia || 5) * k; ctx.globalAlpha = 0.55; ctx.fillRect(r - (f.depth || d / 2) * k, -w / 2, r, w); ctx.restore(); }
  }
  ctx.restore();
  ctx.strokeStyle = '#DCEBFA'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  // pitch circle, holes, centre lines
  ctx.strokeStyle = 'rgba(12,20,30,.55)'; ctx.lineWidth = 1; ctx.setLineDash([12, 4, 3, 4]); ctx.beginPath(); ctx.moveTo(x - r - 10, y); ctx.lineTo(x + r + 10, y); ctx.moveTo(x, y - r - 10); ctx.lineTo(x, y + r + 10); ctx.stroke();
  const pcd = (F.find((f) => f.pcd) || {}).pcd; if (pcd) { ctx.beginPath(); ctx.arc(x, y, pcd / 2 * k, 0, 7); ctx.stroke(); } ctx.setLineDash([]);
  for (const f of F) if (f.type === 'hole') { const [hx, hy] = P(f.angle, (f.pcd || 0) / 2); ctx.beginPath(); ctx.arc(hx, hy, Math.max(4, (f.dia || 5) / 2 * k), 0, 7); ctx.fillStyle = bg; ctx.fill(); ctx.strokeStyle = '#DCEBFA'; ctx.lineWidth = 1.2; ctx.stroke(); }
  // C = 0 mark on the rim: it turns with the chuck
  const [zx, zy] = P(0, d / 2), n = [Math.cos(at(0)), -Math.sin(at(0))];
  ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.moveTo(zx + n[0] * 3, zy + n[1] * 3); ctx.lineTo(zx + n[0] * 16 - n[1] * 8, zy + n[1] * 16 + n[0] * 8); ctx.lineTo(zx + n[0] * 16 + n[1] * 8, zy + n[1] * 16 - n[0] * 8); ctx.closePath(); ctx.fill();
  const font = (s) => { ctx.font = `600 ${s}px "Roboto Condensed", system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; };
  if (Math.abs((((c % 360) + 540) % 360) - 180) > 20 || !(o.cutter && o.cutter.pos === 'radial')) { font(18); ctx.fillText('C 0', zx + n[0] * 34, zy + n[1] * 28); }
  // numbers
  F.forEach((f, i) => {
    const rad = f.type === 'hole' ? (f.pcd || 0) / 2 + (pcd && pcd / 2 * k > 46 ? -((f.dia || 5) / 2 + 13 / k) : (f.dia || 5) / 2 + 13 / k) : d / 2 - Math.min(d * 0.2, 20 / k) - (f.type === 'keyway' ? (f.depth || 3) : f.type === 'flat' ? Math.max(0, d / 2 - f.af / 2) : 0);
    const [nx, ny] = P(f.angle, Math.max(0, rad)), on = o.active === i, done = o.done !== undefined && i < o.done;
    ctx.beginPath(); ctx.arc(nx, ny, 13, 0, 7); ctx.fillStyle = on ? '#1065E7' : done ? '#18793A' : 'rgba(8,12,16,.8)'; ctx.fill();
    ctx.fillStyle = '#FFFFFF'; font(18); ctx.fillText(done && !on ? '✓' : String(i + 1), nx, ny + 1);
  });
  // cutter: radial from the operator's side, axial = its circle on the face
  if (o.cutter) {
    const cd = (o.cutter.d || 5) * k;
    if (o.cutter.pos === 'radial') drawToolLeft(ctx, o.cutter.tool || { kind: 'mill', dia: o.cutter.d }, k, x - r - (o.cutter.gap ?? 6), y);
    else { const px = x - (o.cutter.pcd ?? pcd ?? 0) / 2 * k; ctx.beginPath(); ctx.arc(px, y, Math.max(6, cd / 2), 0, 7); ctx.strokeStyle = '#FFDB73'; ctx.lineWidth = 3; ctx.stroke(); ctx.beginPath(); ctx.moveTo(px - 12 - cd / 2, y); ctx.lineTo(px + 12 + cd / 2, y); ctx.moveTo(px, y - 12 - cd / 2); ctx.lineTo(px, y + 12 + cd / 2); ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  ctx.restore();
}
// a live tool that points right (front view: the operator is on the left)
function drawToolLeft(ctx, tool, k, x, y) { ctx.save(); ctx.translate(x, y); ctx.scale(-1, 1); drawTurned(ctx, liveShape(tool, 'axial').turned, k, { len: 60 }); ctx.restore(); }
