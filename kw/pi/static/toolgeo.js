// Real shapes of the tools from the library: insert form, nose angle, entering angle and shank come from tool.geo
//   geo: { form: C D V T S W | E (threading) | G (grooving) | 'solid', eps: nose angle, kappa: entering angle, ic: inscribed circle, shank: width,
//          f: tip to the far side of the shank, shape: straight bent offset broad facing side parting boring corner pointed hook blank, group }
// geoShape(tool) returns the same object as toolShape() of tooldraw.js: mm from the tip, a = to the right (tailstock), c = away from the axis.
// drawGeo(ctx, tool, k, x, y, opts) draws it; geoIcon(canvas, tool) fits it into a small picture. insertIcon(canvas, insert) = only the insert.
const RAD = Math.PI / 180, S = Math.sin, K = Math.cos;
const boxOf = (ps) => { const q = ps.flat(); return { a0: Math.min(...q.map((p) => p[0])), a1: Math.max(...q.map((p) => p[0])), c0: Math.min(...q.map((p) => p[1])), c1: Math.max(...q.map((p) => p[1])) }; };
const dir = (deg, l = 1) => [S(deg * RAD) * l, K(deg * RAD) * l];                     // 0 = straight away from the axis, 90 = to the tailstock

// corners of an insert around its centre, the first is the tip that cuts, on the -y side
export function insertPoly(form, ic, eps) {
  const r = ic / 2;
  if (form === 'T') { const R = 2 * r; return [0, 120, 240].map((q) => [R * S(q * RAD), -R * K(q * RAD)]); }
  if (form === 'W') { const R = r / S(40 * RAD), R2 = r / S(80 * RAD); return [0, 60, 120, 180, 240, 300].map((q, i) => { const l = i % 2 ? R2 : R; return [l * S(q * RAD), -l * K(q * RAD)]; }); }
  if (form === 'R') return Array.from({ length: 24 }, (_, i) => [r * S(i * 15 * RAD), -r * K(i * 15 * RAD)]);
  const a = (form === 'S' ? 90 : eps || 80) / 2, L = ic / S(2 * a * RAD), h = L * K(a * RAD), w = L * S(a * RAD); return [[0, -h], [w, 0], [0, h], [-w, 0]];
}
const turnTo = (pts, deg, tip) => pts.map(([x, y]) => [x - tip[0], y - tip[1]]).map(([x, y]) => [x * K(deg * RAD) + y * S(deg * RAD), -x * S(deg * RAD) + y * K(deg * RAD)]);

export function geoShape(t) {
  const g = t && t.geo; if (!g) return null; const b = Number(g.shank) || 12, eps = Number(g.eps) || 80, lead = (Number(g.kappa) || 90) - 90, inside = t.kind === 'bore' || !!t.inside, left = t.hand === 'L';
  let O = null;
  if (g.form === 'solid') O = solid(t, g, b, eps, lead);
  else if (g.form === 'E') {                                                            // lay-down threading insert, one of three corners cuts
    const ic = g.ic || 9.525, e = (ic * Math.sqrt(3) - 2 * 1.2), h = e * K(30 * RAD), tip = 1.1; const f = g.f || b;
    O = { cut: 'front', insert: [[0, 0], [tip * 0.58, tip], [1.4, tip + 0.25], [e / 2 + 1.2, tip + 0.4], [1.2 + e * 0.02, h + 0.4], [-0.9, h + 0.4], [-e / 2 + 1.2, tip + 0.4], [-1.4, tip + 0.25], [-tip * 0.58, tip]], screw: { a: 0.4, c: h * 0.4 + 0.8, r: ic * 0.15 },
      holder: [[-e / 2 + 0.6, 2.6], [e / 2 + 1.6, 2.6], [Math.max(f - b * 0.35, e / 2 + 1.6), h + 5], [f - b * 0.35, 80], [f - b * 1.35, 80], [f - b * 1.35, h + 6]] };
  } else if (g.form === 'G') {
    const w = Number(t.width) || 2, reach = Number(t.reach) || 14;
    O = { cut: 'front', insert: [[-w, 0], [0, 0], [-0.1 * w, Math.min(6, reach * 0.5)], [-0.9 * w, Math.min(6, reach * 0.5)]], blade: [[-0.9 * w, 3], [-0.1 * w, 3], [-0.1 * w, reach + 2], [-0.9 * w, reach + 2]],
      holder: t.lib === 'SPB' ? [[-0.88 * w, reach * 0.6], [-0.12 * w, reach * 0.6], [-0.12 * w, reach + 4], [b, reach + 4], [b, 80], [-w - 5, 80], [-w - 5, reach + 4], [-0.88 * w, reach + 4]] : [[-w, reach], [b * 0.6 - w, reach], [b - w, reach + 6], [b - w, 80], [-w, 80]], screw: t.lib === 'SPB' ? null : { a: b / 2 - w, c: reach + 9, r: 1.6 } };
  } else {
    const ic = g.ic || 9.525, P = insertPoly(g.form, ic, eps), I = turnTo(P, lead + eps / 2, P[0]), ctr = turnTo([[0, 0]], lead + eps / 2, P[0])[0], n = I.length, e1 = I[n - 1], e2 = I[1], deep = Math.max(...I.map((p) => p[1])), wide = Math.max(...I.map((p) => p[0]));
    const f = g.f ?? (t.hand === 'N' ? b / 2 : b + 4), a1 = f, a0 = f - b, q = (p, m) => [p[0] * m, p[1] * m];
    O = { cut: 'left', angle: eps, insert: I, screw: { a: ctr[0], c: ctr[1], r: ic * 0.17 }, body: { a0, a1 },
      holder: [[q(e1, 0.45)[0] + 0.7, q(e1, 0.45)[1] + 0.3], [q(e2, 0.45)[0] - 0.3, q(e2, 0.45)[1] + 0.8], [Math.max(e2[0] + 0.8, 1), e2[1] + 0.8], [Math.max(a1, wide + 0.6), deep + 3], [a1, deep + 8], [a1, 80], [a0, 80], [a0, deep + 7], [Math.min(e1[0] + 0.7, a0 + b * 0.6), Math.max(e1[1] * 0.98, 2)]] };
  }
  if (inside && !O.round) {                                                            // the same tip on a bar that comes from the right and cuts the wall on the operator's side
    const bd = Number(t.dia) || b, f = g.f || bd / 2 + 2, up = (p) => [p[0], -p[1]], I = O.insert.map(up), far = Math.max(...I.map((p) => p[0])), low = Math.min(...I.map((p) => p[1])), top = -(f - bd / 2), bot = top - bd, th = g.form === 'E' || g.form === 'G';
    O = { ...O, inside: true, round: true, insert: I, blade: O.blade && O.blade.map(([a, c]) => [a, -Math.min(c, f - bd / 2 + 1)]), screw: O.screw && { ...O.screw, c: -O.screw.c },
      holder: g.form === 'solid' ? [[Math.min(2, far * 0.4), top], [far + 2, top], [90, top], [90, bot], [8, bot], [1.5, bot * 0.75]] : [[th ? -2 : I[I.length - 1][0] * 0.5 + 0.8, Math.min(top, -1.4)], [Math.max(far * 0.8, 3), Math.min(top, -0.9)], [far + 4, top], [90, top], [90, bot], [3, bot], [th ? -2 : Math.max(0.8, I[I.length - 1][0] + 0.8), Math.max(bot * 0.8, low * 1.05)]] };
  }
  if (left) { const m = (L) => L && L.map(([a, c]) => [-a, c]); O = { ...O, insert: m(O.insert), holder: m(O.holder), blade: m(O.blade), screw: O.screw && { ...O.screw, a: -O.screw.a }, cut: O.cut === 'left' ? 'right' : O.cut }; }
  return { kind: inside ? 'bore' : t.kind, ...O, geo: true, box: boxOf([O.insert, O.holder]) };
}

// brazed carbide and HSS tools: the head is one piece with the shank. insert = the brazed tip, or the ground head of an HSS tool
function solid(t, g, b, eps, lead) {
  const hss = g.group === 'hss', L = Math.max(7, b * 0.85), T = 0.42 * b, e1 = dir(lead, L), e2 = dir(lead + eps, L), poly = (p, x = {}) => ({ hss, screw: null, cut: 'left', ...p, ...x });
  const inner = [e1[0] * 0.98 + e2[0] * (T / L), e1[1] * 0.98 + e2[1] * (T / L)], tip = [[0, 0], e1, inner, [e2[0] * 0.95 + e1[0] * 0.35, e2[1] * 0.95 + e1[1] * 0.35], [e2[0], e2[1]]];
  switch (g.shape) {
    case 'straight': return poly({ insert: [[0, 0], dir(-15, L), [dir(-15, L)[0] + T, L], [b * 0.72, T * 1.05], [b * 0.72, 1.6]], holder: [[dir(-15, L)[0] + 0.4, L * 0.8], [b * 0.7, 2.6], [b + dir(-15, L)[0], 5], [b + dir(-15, L)[0], 80], [dir(-15, L)[0], 80], [dir(-15, L)[0], L]] });
    case 'bent': { const u = dir(-45, L), v = dir(45, L), n = b * 0.7; return poly({ insert: [[0, 0], u, [u[0] + T * 0.7, u[1] + T * 0.7], [v[0] * 0.45 + 0.3, v[1] * 0.45 + T], [v[0] * 0.5, v[1] * 0.5]], holder: [[u[0] + 0.6, u[1] * 0.96], [v[0] * 0.5, v[1] * 0.5 + 0.4], [v[0], v[1] + 0.4], [u[0] + n + b * 1.45, u[1] + n + b * 0.9], [u[0] + n + b * 1.45, 80], [u[0] + n + b * 0.45, 80], [u[0] + n + b * 0.45, u[1] + n + b * 0.6], [u[0], u[1] + 0.4]] }); }
    case 'side': case 'offset': return poly({ insert: tip, holder: [[e1[0] + 0.2, L * 0.7], [e2[0], e2[1] + 0.2], [e2[0] + b * 0.55, e2[1] + b * 0.55], [b * 1.35, L * 1.5], [b * 1.35, 80], [b * 0.35, 80], [b * 0.35, L * 1.9], [e1[0], L * 1.05]] });
    case 'facing': return poly({ insert: [[0, 0], [0.6, L * 0.4], [L * 0.75, L * 0.55], [L, L * 0.2]].map(([a, c]) => [a, c]), holder: [[0.6, L * 0.3], [L, L * 0.2], [L * 1.1 + b * 0.2, L * 0.9], [b * 1.3, L * 1.8], [b * 1.3, 80], [b * 0.3, 80], [b * 0.3, L * 1.8], [0.5, L * 0.9]] }, { cut: 'front' });
    case 'broad': return poly({ insert: [[-b / 2, 0], [b / 2, 0], [b / 2 - 0.5, T], [-b / 2 + 0.5, T]], holder: [[-b / 2 + 0.3, T * 0.8], [b / 2 - 0.3, T * 0.8], [b / 2, L * 1.6], [b / 2, 80], [-b / 2, 80], [-b / 2, L * 1.6]] }, { cut: 'front' });
    case 'pointed': return poly({ insert: [[0, 0], dir(-40, L), [0, L * 0.95 + T * 0.4], dir(40, L)], holder: [dir(-40, L * 0.9), dir(40, L * 0.9), [b / 2, L * 1.35], [b / 2, 80], [-b / 2, 80], [-b / 2, L * 1.35]] });
    case 'parting': case 'hook': { const w = Number(t.width) || 3, reach = Number(t.reach) || 1.5 * b; return poly({ insert: [[-w, 0], [0, 0], [-0.12 * w, T], [-0.88 * w, T]], blade: [[-0.92 * w, T * 0.7], [-0.08 * w, T * 0.7], [-0.14 * w, reach], [-0.86 * w, reach]], holder: [[-w, reach], [b * 0.4 - w, reach], [b - w, reach + b * 0.6], [b - w, 80], [-w, 80]] }, { cut: 'front' }); }
    case 'boring': return poly({ insert: [[0, 0], dir(-15, L * 0.75), [dir(-15, L * 0.75)[0] + T, L * 0.75], [b * 0.6, T]], holder: [[0, 1], [b, 1], [b, 80], [0, 80]] });
    case 'corner': return poly({ insert: tip.map(([a, c]) => [a * 0.8, c * 0.8]), holder: [[0, 1], [b, 1], [b, 80], [0, 80]] });
    default: return poly({ insert: [[0, 0], dir(3, b * 0.9), [b * 0.35, b * 2.2], [b * 1.02, b * 2.2], dir(82, b * 1.02)], holder: [[0.2, b * 1.9], [b * 1.02, b * 1.9], [b * 1.02, 80], [0.2, 80]] });
  }
}

const C = { insert: ['#FFE9A3', '#E9B93A'], alu: ['#F1F5F9', '#AEBAC6'], carbide: ['#8D98A5', '#454F5A'], hss: ['#E2E8EE', '#8593A1'], holder: ['#A9B4C0', '#5B6672'], edge: '#1B222A', ie: '#8A6412' };
function path(ctx, P, k, r = 0) { const n = P.length; ctx.beginPath(); if (r > 0.3) { ctx.moveTo((P[0][0] + P[n - 1][0]) / 2 * k, (P[0][1] + P[n - 1][1]) / 2 * k); for (let i = 0; i < n; i++) ctx.arcTo(P[i][0] * k, P[i][1] * k, P[(i + 1) % n][0] * k, P[(i + 1) % n][1] * k, r); } else P.forEach((p, i) => (i ? ctx.lineTo(p[0] * k, p[1] * k) : ctx.moveTo(p[0] * k, p[1] * k))); ctx.closePath(); }
export function drawGeo(ctx, tool, k, x, y, opts = {}) {
  const Sh = geoShape(tool); if (!Sh) return null; const g = tool.geo, B = Sh.box, solidTool = g.form === 'solid', look = tool.coated === false && !solidTool ? C.alu : Sh.hss ? C.hss : solidTool ? C.carbide : C.insert;
  ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round'; if (opts.ghost) ctx.globalAlpha *= 0.4;
  if (opts.half) { ctx.beginPath(); ctx.rect(-1e4, -1e4, 2e4, 1e4 + (opts.len || 1e4) * k); ctx.clip(); }
  const gr = Sh.inside ? ctx.createLinearGradient(0, B.c0 * k, 0, B.c1 * k) : ctx.createLinearGradient(B.a0 * k, 0, B.a1 * k, 0), H = Sh.hss ? C.hss : C.holder; gr.addColorStop(0, H[1]); gr.addColorStop(0.2, H[0]); gr.addColorStop(0.55, H[0]); gr.addColorStop(1, H[1]);
  path(ctx, Sh.holder, k); ctx.fillStyle = gr; ctx.fill(); ctx.strokeStyle = C.edge; ctx.lineWidth = 1.2; ctx.stroke();
  if (Sh.blade) { path(ctx, Sh.blade, k); ctx.fillStyle = '#6F7B88'; ctx.fill(); ctx.stroke(); }
  const b = boxOf([Sh.insert]), ig = ctx.createLinearGradient(b.a0 * k, b.c0 * k, b.a1 * k, b.c1 * k); ig.addColorStop(0, look[0]); ig.addColorStop(1, look[1]);
  path(ctx, Sh.insert, k, g.form === 'E' || solidTool ? 0 : Math.max(0, Number(tool.noseR) || 0) * k); ctx.fillStyle = ig; ctx.fill(); ctx.strokeStyle = Sh.hss || solidTool || tool.coated === false ? '#38424D' : C.ie; ctx.lineWidth = Math.max(1, k * 0.14); ctx.stroke();
  if (Sh.screw && Sh.screw.r * k > 1.4) { ctx.beginPath(); ctx.arc(Sh.screw.a * k, Sh.screw.c * k, Sh.screw.r * k, 0, 7); ctx.fillStyle = '#2A2F36'; ctx.fill(); ctx.beginPath(); ctx.arc(Sh.screw.a * k, Sh.screw.c * k, Sh.screw.r * k * 0.5, 0, 7); ctx.fillStyle = '#6B7682'; ctx.fill(); }
  ctx.restore(); return { shape: Sh, k };
}
function fit(cv) { const w = parseFloat(cv.style.width) || cv.clientWidth, h = parseFloat(cv.style.height) || cv.clientHeight, d = Math.max(1, globalThis.devicePixelRatio || 1); cv.width = w * d; cv.height = h * d; const c = cv.getContext('2d'); c.scale(d, d); return [c, w, h]; }
export function geoIcon(cv, tool, { pad = 6, show = 0 } = {}) {
  const [c, w, h] = fit(cv), Sh = geoShape(tool); if (!Sh) return; const B = Sh.box, len = show || (Sh.inside ? 40 : 34), a0 = B.a0, a1 = Sh.inside ? Math.min(B.a1, len) : B.a1, c0 = B.c0, c1 = Sh.inside ? B.c1 : Math.min(B.c1, len), k = Math.min((w - 2 * pad) / (a1 - a0), (h - (Sh.inside ? 2 * pad : pad)) / (c1 - c0));
  drawGeo(c, tool, k, Sh.inside ? pad - a0 * k : (w - (a1 + a0) * k) / 2, Sh.inside ? (h - (c1 + c0) * k) / 2 : pad - c0 * k);
}
export function insertIcon(cv, i, { pad = 8 } = {}) {
  const [c, w, h] = fit(cv), look = i.coated ? C.insert : C.alu, max = 18; c.lineJoin = 'round';
  if (i.kind === 'groove') { const k = (h - 2 * pad) / 10, W = Math.max(i.width, 1.2) * k, x = w / 2, L = Math.min(w - 2 * pad, 8 * k); void L; const g = c.createLinearGradient(x - W, 0, x + W, h); g.addColorStop(0, look[0]); g.addColorStop(1, look[1]); c.fillStyle = g; c.strokeStyle = i.coated ? C.ie : '#38424D'; c.lineWidth = 1.5; path(c, [[x - W / 2, pad], [x + W / 2, pad], [x + W / 2 - W * 0.12, h * 0.45], [x + W / 2 - W * 0.12, h * 0.55], [x + W / 2, h - pad], [x - W / 2, h - pad], [x - W / 2 + W * 0.12, h * 0.55], [x - W / 2 + W * 0.12, h * 0.45]], 1); c.fill(); c.stroke(); return; }
  if (i.kind === 'thread') { const R = Math.min(w, h * 1.12) / 2 - pad, x = w / 2, y = h * 0.56, P = []; for (let n = 0; n < 3; n++) { const a = n * 120, u = (r, d) => [x + r * S((a + d) * RAD), y - r * K((a + d) * RAD)]; P.push(u(R * 0.8, -14), u(i.sharp ? R : R * 0.95, i.sharp ? 0 : -3), ...(i.sharp ? [] : [u(R * 0.95, 3)]), u(R * 0.8, 14), u(R * 0.52, 60)); } const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, look[0]); g.addColorStop(1, look[1]); path(c, P, 1, 1); c.fillStyle = g; c.fill(); c.strokeStyle = C.ie; c.lineWidth = 1.5; c.stroke(); c.beginPath(); c.arc(x, y, R * 0.2, 0, 7); c.fillStyle = '#2A2F36'; c.fill(); return; }
  const P = insertPoly(i.form, i.ic, { C: 80, D: 55, V: 35, S: 90, K: 55 }[i.form] || 80), tall = i.form === 'V' || i.form === 'D', Q = tall ? P.map(([a, b]) => [b, a]) : i.form === 'C' ? turnTo(P, 45, [0, 0]) : P, B = boxOf([Q]), k = Math.min((w - 2 * pad) / Math.max(B.a1 - B.a0, max * 0.55), (h - 2 * pad) / Math.max(B.c1 - B.c0, max * 0.5)), ox = w / 2 - (B.a0 + B.a1) / 2 * k, oy = h / 2 - (B.c0 + B.c1) / 2 * k;
  c.translate(ox, oy); const g = c.createLinearGradient(B.a0 * k, B.c0 * k, B.a1 * k, B.c1 * k); g.addColorStop(0, look[0]); g.addColorStop(1, look[1]); path(c, Q, k, Math.max(1.5, i.r * k)); c.fillStyle = g; c.fill(); c.strokeStyle = i.coated ? C.ie : '#38424D'; c.lineWidth = 1.8; c.stroke();
  if (i.breaker === 'medium' || i.breaker === 'roughing' || i.breaker === 'finishing') { c.save(); const m = i.breaker === 'roughing' ? 0.62 : i.breaker === 'medium' ? 0.72 : 0.82; path(c, Q.map(([a, b]) => [a * m, b * m]), k, i.r * k * 0.8); c.strokeStyle = 'rgba(80,55,10,.45)'; c.lineWidth = 1.3; c.stroke(); c.restore(); }
  c.beginPath(); c.arc(0, 0, i.ic * 0.21 * k, 0, 7); c.fillStyle = '#2A2F36'; c.fill(); c.beginPath(); c.arc(0, 0, i.ic * 0.13 * k, 0, 7); c.fillStyle = '#0B0F13'; c.fill();
}
