// Dry run: plays a G-code program (the subset the H5 runs) against a model of the lathe and the setup, and reports
// what would hit what. Pure logic, no DOM: the Dry run view and the 3D model use it, test/dryrun.test.mjs checks it.
//
// Geometry
//  - Program frame: z from the finished face (Z0), + toward the chuck; x = signed radius, operator side negative.
//  - World frame (Fusion model "Tokarka HBM 250x550"): X along the bed (headstock at 0, chuck face toward +X),
//    Y depth (operator at -Y), Z up, spindle axis at Y 0 / Z 296.
//  - Tool frame (a, c, h) for the carriage: a = along the axis toward the chuck, c = across, away from the axis
//    (toward the operator), h = up from centre height; the tool tip is at (0, 0, 0).
// Carriage, solid toolpost base and Multifix come from the Foremka project "Toolpost baza mimośród"
// (kaz_works_/toolpost/toolpost-baza-mimosrod.fmk): cross slide top 71.8 mm under the axis, flange Ø124 x 16.24,
// eccentric cone around the post axis 20 mm toward the chuck (Ø160 at 16.24 to Ø56 at 40, clipped to Ø120),
// collar Ø46 x 10, Multifix head Ø48 x 37, holder 31.4 x 29.6 x 60, 12 mm tool; the tip sits 1.6 mm ahead of
// the cross slide's chuck-side edge. Simplified on purpose: boxes and cylinders, checked against the rotating
// envelope (chuck, jaws, part) and the tailstock as solids of revolution.
import { StockModel, parseGcode, timeMoves, toolOf as findTool, applyOf, holeOf, START_POS } from './stock.js';
import { geoShape } from './toolgeo.js';
export { parseGcode };

export const CENTRE_Z = 296;           // world height of the spindle axis
export const NOSE_X = 132;             // spindle nose (front of the headstock)
const BACKPLATE_X = 174;               // back of the chuck / plate

export const HOLD_DEFAULTS = {
  '3jaw': { name: 'SANOU K11-125 3-jaw', bodyD: 125, bodyL: 58, jawL: 26, jawOut: 15, jaws: 3, maxRpm: 3000 },
  '4jaw': { name: '4-jaw independent Ø160 (measure yours)', bodyD: 160, bodyL: 75, jawL: 30, jawOut: 18, jaws: 4, maxRpm: 1500 },
  faceplate: { name: 'Faceplate Ø200 (measure yours)', plateD: 200, plateT: 20, clampH: 30, clampReach: 25, maxRpm: 600 },
  centers: { name: 'Drive plate + lathe dog', plateD: 160, plateT: 15, dogL: 20, dogOut: 28, centreOut: 10, maxRpm: 1200 },
};
export const TAILSTOCK_DEFAULT = { liveCentreD: 44, liveCentreL: 45, quillD: 32, quillOut: 75 };
export const liveOut = (t) => Number(t && t.out) || Math.max(14, Math.min(26, 2.4 * ((t && t.dia) || 6)));   // cutter out of the collet, same as the drawing (tooldraw.js)
export const HOLD_NAMES = { '3jaw': '3-jaw chuck', '4jaw': '4-jaw chuck', faceplate: 'Faceplate', centers: 'Between centres' };

// ---------------------------------------------------------------- carriage bodies (tool frame)
// prim: box {a:[a0,a1], c:[c0,c1], h:[h0,h1]}; vcyl {a, c, r, r1?, h:[h0,h1], clip?:{a,c,r}} (vertical axis,
// r at h0 -> r1 at h1); acyl {c, h, r, a:[a0,a1]} (axis along a); ccyl {a, h, r, c:[c0,c1]} (axis along c).
// absC: c is measured from the spindle axis (the saddle does not move across).
const POST = { a: -44.1, c: 48 };      // Multifix post axis relative to the tip of the reference 12 mm tool
const BASE = { a: -64.1, c: 48 };      // axis of the Ø124 flange (= cross slide centre)

export function carriageBodies(tool, live = null) {
  const kind = live ? 'live-' + live : tool && tool.kind === 'thread' && tool.inside ? 'bore' : (tool && tool.kind) || 'turn', lo = live ? liveOut(tool) : 0;
  const tw = (tool && tool.width) || 2, td = (tool && tool.dia) || 6, reach = (tool && tool.reach) || 12;
  let d = { a: 0, c: 0 }, cut = [], shank = [];
  if (kind === 'groove') {
    // blade reach = deepest groove before the holder meets the part (tool library field "reach", 12 if unknown)
    cut = [{ t: 'box', a: [-tw, 0], c: [0, reach], h: [-3, 0] }];             // the tip is the chuck-side edge of the blade
    shank = [{ t: 'box', a: [-12, 0], c: [reach, 88], h: [-12, 0] }];
  } else if (kind === 'thread') {
    cut = [{ t: 'box', a: [-4, 4], c: [0, 9], h: [-4, 0] }];
    shank = [{ t: 'box', a: [-10, 2], c: [9, 88], h: [-12, 0] }];
  } else if (kind === 'live-radial') {
    cut = [{ t: 'ccyl', a: 0, h: 0, r: td / 2, c: [0, lo] }];
    shank = [{ t: 'ccyl', a: 0, h: 0, r: 9, c: [lo, lo + 17] }, { t: 'ccyl', a: 0, h: 0, r: 17, c: [lo + 17, lo + 86] }];
    d = { a: 0, c: 40 };
  } else if (kind === 'live-axial') {
    cut = [{ t: 'acyl', c: 0, h: 0, r: td / 2, a: [-lo, 0] }];
    shank = [{ t: 'acyl', c: 0, h: 0, r: 9, a: [-lo - 17, -lo] }, { t: 'acyl', c: 0, h: 0, r: 17, a: [-lo - 86, -lo - 17] }];
    d = { a: -70, c: 30 };
  } else if (kind === 'live-angle') {                        // turned between the chuck and the operator: 0 = along the axis, 90 = across it
    const A = (Number(tool && tool.ang) || 45) * Math.PI / 180, cyl = (s0, s1, r) => ({ t: 'tcyl', a: 0, c: 0, h: 0, ang: A, s: [s0, s1], r });
    cut = [cyl(0, lo, td / 2)]; shank = [cyl(lo, lo + 17, 9), cyl(lo + 17, lo + 86, 17)];
    d = { a: -70 * Math.cos(A), c: 30 * Math.cos(A) + 40 * Math.sin(A) };                     // the holder turns with it on the post: a guess
  } else if (kind === 'bore') {
    // a round bar parallel to the axis, the tip cuts the wall on the operator's side; the holder grips it behind the reach
    const bd = (tool && tool.dia) || 8, len = (tool && tool.reach) || 40;
    cut = [{ t: 'box', a: [-3, 0], c: [-2.5, 0], h: [-3, 0] }];
    shank = [{ t: 'acyl', c: -(tool && tool.geo && tool.geo.f ? Math.max(tool.geo.f, bd / 2) : bd / 2 + 0.3), h: 0, r: bd / 2, a: [-len - 50, -1] }];
    d = { a: -(len + 6.5), c: -28 - bd / 2 };
  } else {
    // 95° holder (SCLCR / SVJCR): the insert corner stands about 2 mm proud of the shank side
    cut = [{ t: 'box', a: [-9, 0], c: [0, 8], h: [-4, 0] }];
    shank = [{ t: 'box', a: [-14, -2], c: [8, 88], h: [-12, 0] }];
  }
  // a tool from the library: its real insert and the shank where it really is
  const G = !live && tool && tool.geo && kind !== 'bore' && tool.geo.form !== 'G' ? geoShape(tool) : null;
  if (G) { const at = (i) => G.insert.map((p) => p[i]), sh = G.holder.filter((p) => p[1] === 80).map((p) => p[0]), deep = Math.max(...at(1)); cut = [{ t: 'box', a: [-Math.max(...at(0)), -Math.min(...at(0))], c: [0, deep], h: [-4, 0] }]; if (sh.length > 1) shank = [{ t: 'box', a: [-Math.max(...sh), -Math.min(...sh)], c: [deep + 2, 88], h: [-(tool.geo.shank || 12), 0] }]; }
  if (live && tool && tool.y) for (const p of [...cut, ...shank]) p.h += tool.y;           // the height slide: the spindle goes up, the carriage stays
  const P = (p) => shift(p, d);
  const pa = POST.a, pc = POST.c, ba = BASE.a, bc = BASE.c;
  return [
    { id: 'insert', name: live ? 'Live tool' : 'Tool tip', part: false, color: '#E8C547', prims: cut },
    { id: 'shank', name: live ? 'Live spindle' : 'Tool shank', part: true, color: live ? '#2B2F36' : '#3A3F46', prims: shank },
    { id: 'holder', name: 'Multifix holder', part: true, color: '#D9CF9A', prims: [
      P({ t: 'box', a: [-31.4, 0.5], c: [18, 78], h: [-19, 10.6] }),
      P({ t: 'vcyl', a: -8, c: 70, r: 5, h: [10.6, 20] }) ] },             // height adjusting nut
    { id: 'multifix', name: 'Multifix head', part: true, color: '#C8CCD2', prims: [
      P({ t: 'vcyl', a: pa, c: pc, r: 24, h: [-21.8, 15.2] }),
      P({ t: 'vcyl', a: pa, c: pc, r: 7, h: [15.2, 27] }),                  // clamping nut
      P({ t: 'box', a: [pa - 3, pa + 3], c: [pc, pc + 46], h: [21, 27] }) ] }, // lever
    { id: 'base', name: 'Toolpost base', part: true, color: '#AEB6C1', prims: [
      P({ t: 'vcyl', a: pa, c: pc, r: 23, h: [-31.8, -21.8] }),             // collar Ø46
      P({ t: 'vcyl', a: pa, c: pc, r: 80, r1: 28, h: [-55.56, -31.8], clip: { a: ba + d.a, c: bc + d.c, r: 60 } }),
      P({ t: 'vcyl', a: ba, c: bc, r: 62, h: [-71.8, -55.56] }) ] },        // flange Ø124
    { id: 'slide', name: 'Cross slide', part: true, color: '#22306B', prims: [P({ t: 'box', a: [-126.6, -1.6], c: [-117, 133], h: [-101, -71.8] })] },
    { id: 'saddle', name: 'Saddle', part: true, absC: true, color: '#1B275A', prims: [{ t: 'box', a: [-171.6 + d.a, 3.4 + d.a], c: [-80, 120], h: [-125, -101] }] },   // Fusion body "Sanie" 175 x 200 x 24
  ];
}

function shift(p, d) {
  if (!d.a && !d.c) return p;
  const q = { ...p };
  if (Array.isArray(p.a)) q.a = [p.a[0] + d.a, p.a[1] + d.a]; else q.a = p.a + d.a;
  if (Array.isArray(p.c)) q.c = [p.c[0] + d.c, p.c[1] + d.c]; else if (p.c !== undefined) q.c = p.c + d.c;
  if (p.clip) q.clip = { ...p.clip };
  return q;
}

const ROUND = [8, 30, 60, 82].map((q) => [Math.cos(q * Math.PI / 180), Math.sin(q * Math.PI / 180)]);   // a circle as boxes with their corners on it
// cross-section of a primitive at axial position a: rectangles [c0, c1, h0, h1]
function primRects(p, a, out) {
  if (p.t === 'box') { if (a >= p.a[0] && a <= p.a[1]) out.push([p.c[0], p.c[1], p.h[0], p.h[1]]); return; }
  if (p.t === 'acyl') { if (a >= p.a[0] && a <= p.a[1]) { for (const [u, v] of ROUND) out.push([p.c - p.r * u, p.c + p.r * u, p.h - p.r * v, p.h + p.r * v]); } return; }
  if (p.t === 'ccyl') { const da = a - p.a; if (Math.abs(da) < p.r) { const w = Math.sqrt(p.r * p.r - da * da); out.push([p.c[0], p.c[1], p.h - w, p.h + w]); } return; }
  if (p.t === 'tcyl') {                                         // axis from (a, c) outwards: (-cos, +sin) of the angle
    const S = Math.sin(p.ang), K = Math.cos(p.ang), da = a - p.a;
    for (const [u, v] of ROUND) { const w = p.r * u; let c0 = (-w - da * S) / K, c1 = (w - da * S) / K; c0 = Math.max(c0, (p.s[0] + da * K) / S); c1 = Math.min(c1, (p.s[1] + da * K) / S); if (c1 > c0) out.push([p.c + c0, p.c + c1, p.h - p.r * v, p.h + p.r * v]); }
    return;
  }
  // vcyl / cone, sliced in height
  const n = p.r1 !== undefined ? 8 : 1, dh = (p.h[1] - p.h[0]) / n;
  for (let k = 0; k < n; k++) {
    const r = p.r1 !== undefined ? p.r + (p.r1 - p.r) * (k / n) : p.r;   // radius at the slice bottom (the larger one)
    const da = a - p.a; if (Math.abs(da) >= r) continue;
    const w = Math.sqrt(r * r - da * da);
    let c0 = p.c - w, c1 = p.c + w;
    if (p.clip) { const db = a - p.clip.a; if (Math.abs(db) >= p.clip.r) continue; const w2 = Math.sqrt(p.clip.r ** 2 - db * db); c0 = Math.max(c0, p.clip.c - w2); c1 = Math.min(c1, p.clip.c + w2); if (c1 <= c0) continue; }
    out.push([c0, c1, p.h[0] + k * dh, p.h[0] + (k + 1) * dh]);
  }
}

function primARange(p) {
  if (Array.isArray(p.a)) return p.a;
  if (p.t === 'tcyl') { const S = Math.sin(p.ang), K = Math.cos(p.ang); return [p.a - p.s[1] * K - p.r * S, p.a - p.s[0] * K + p.r * S]; }
  const r = p.t === 'vcyl' ? Math.max(p.r, p.r1 || 0) : p.r;
  return [p.a - r, p.a + r];
}

// precompute 1 mm slices of each body
export function prepareBodies(bodies) {
  for (const b of bodies) {
    let a0 = Infinity, a1 = -Infinity;
    for (const p of b.prims) { const [x, y] = primARange(p); a0 = Math.min(a0, x); a1 = Math.max(a1, y); }
    b.a0 = Math.floor(a0); b.a1 = Math.ceil(a1);
    b.slices = [];
    let c0 = Infinity, c1 = -Infinity, h0 = Infinity, h1 = -Infinity;
    for (let a = b.a0; a <= b.a1; a++) {
      const rs = [];
      for (const p of b.prims) primRects(p, Math.min(Math.max(a, b.a0 + 0.01), b.a1 - 0.01), rs);
      b.slices.push(rs);
      for (const r of rs) { c0 = Math.min(c0, r[0]); c1 = Math.max(c1, r[1]); h0 = Math.min(h0, r[2]); h1 = Math.max(h1, r[3]); }
    }
    b.bound = [c0, c1, h0, h1];
  }
  return bodies;
}

// distance from the spindle axis (at c = axisC, h = 0) to a rectangle
const rectDist = (r, axisC) => { const dc = Math.max(r[0] - axisC, 0, axisC - r[1]), dh = Math.max(r[2], 0, -r[3]); return Math.hypot(dc, dh); };

const rectFar = (r, axisC) => Math.hypot(Math.max(Math.abs(r[0] - axisC), Math.abs(r[1] - axisC)), Math.max(Math.abs(r[2]), Math.abs(r[3])));

// ---------------------------------------------------------------- setup -> rotating and static obstacles
export function defaultSetup(stock = { d: 30, len: 60 }, opts = {}) {
  const d = stock.d || 30, stickOut = Math.ceil(((opts.needZ || stock.len || 40) + 8) / 5) * 5;
  return { hold: '3jaw', stockD: d, stockLen: stickOut + Math.max(20, Math.round(d * 0.8)), stickOut, allowance: opts.allowance ?? 1, tailstock: false, start: null };
}

// the tailstock with a tool in it, tip (or face of the centre hole) at world X = x: solids of revolution, then the block
// on the bed (Fusion bodies "Korpus" and "Podstawa": the body overhangs the foot by 42 mm toward the chuck)
export function tailBodies(T, tool, x) {
  const L = [], k = tool.kind; let e = x;
  const add = (len, rad, name) => { L.push({ x0: e, x1: e + len, r: rad, name }); e += len; };
  if (k === 'livecentre') { for (let q = 0; q < 4; q++) add(2.4, 5 + 1.35 * q, 'tailstock centre'); add(6, 9, 'tailstock centre'); add(tool.len || T.liveCentreL, (tool.d || T.liveCentreD) / 2, 'live centre'); }
  else if (k === 'deadcentre') { for (let q = 0; q < 4; q++) add(2, 5 + 1.2 * q, 'tailstock centre'); add(tool.len || 30, (tool.d || 17.8) / 2, 'tailstock centre'); }
  else if (k === 'die') { add((tool.h || 9) + 16, (tool.od || 25) / 2 + 5, 'die holder'); add(Math.max(20, tool.out || 45), 11, 'die holder'); }      // a cup that slides on a bar in the tailstock
  else { add(tool.out || 60, (tool.d || 8) / 2, 'drill'); add(40, Math.max(18, (tool.d || 8) / 2 + 6), 'drill chuck'); }
  add(T.quillOut, T.quillD / 2, 'tailstock quill');
  L.push({ x0: e, x1: e + 152, box: { y: [-45, 45], h: [-84, 26] }, name: 'tailstock' }, { x0: e + 42, x1: e + 152, box: { y: [-60, 60], h: [-125, -84] }, name: 'tailstock' });
  return L;
}

export function resolveSetup(setup, machine = {}) {
  const hold = setup.hold || '3jaw';
  const H = { ...HOLD_DEFAULTS[hold], ...((machine.workholding || {})[hold] || {}) };
  const T = { ...TAILSTOCK_DEFAULT, ...(machine.tailstock || {}), ...(setup.quillOut !== undefined ? { quillOut: setup.quillOut } : {}) };
  const gripR = setup.stockD / 2, allow = setup.allowance || 0;
  const rot = [{ x0: -1e4, x1: NOSE_X, r: 1e4, name: 'headstock' }, { x0: NOSE_X, x1: BACKPLATE_X, r: hold === '4jaw' ? 70 : 62.5, name: 'spindle nose / backplate' }];
  let holdFace, partEnd;   // world X of the holding face (part sticks out from here) and of the part's back end
  if (hold === '3jaw' || hold === '4jaw') {
    rot.push({ x0: BACKPLATE_X, x1: BACKPLATE_X + H.bodyL, r: H.bodyD / 2, name: 'chuck body' });
    holdFace = BACKPLATE_X + H.bodyL + H.jawL;
    rot.push({ x0: holdFace - H.jawL, x1: holdFace, r: Math.max(gripR + H.jawOut, 18), name: 'chuck jaws' });
  } else if (hold === 'faceplate') {
    holdFace = BACKPLATE_X + H.plateT;
    rot.push({ x0: BACKPLATE_X, x1: holdFace, r: H.plateD / 2, name: 'faceplate' });
    rot.push({ x0: holdFace, x1: holdFace + H.clampH, r: Math.min(H.plateD / 2, gripR + H.clampReach), name: 'clamps' });
  } else {
    rot.push({ x0: BACKPLATE_X, x1: BACKPLATE_X + H.plateT, r: H.plateD / 2, name: 'drive plate' });
    partEnd = BACKPLATE_X + H.plateT + H.centreOut;
    rot.push({ x0: BACKPLATE_X + H.plateT, x1: partEnd, r: 8, name: 'headstock centre' });
    rot.push({ x0: partEnd, x1: partEnd + H.dogL, r: gripR + H.dogOut, name: 'lathe dog' });
    holdFace = partEnd + H.dogL;
  }
  const stickOut = hold === 'centers' ? setup.stockLen - H.dogL : setup.stickOut;
  const rawFaceX = holdFace + stickOut;                   // world X of the raw end of the bar
  const faceX = rawFaceX - allow;                         // world X of program Z0
  const stat = [];
  const tail = setup.tailstock || hold === 'centers', tailTool = setup.tailTool && /centre$/.test(setup.tailTool.kind) ? setup.tailTool : { kind: 'livecentre' };
  if (tail) stat.push(...tailBodies(T, tailTool, rawFaceX));
  return { hold, H, T, rot, stat, faceX, rawFaceX, holdFace, partEnd: partEnd ?? (holdFace - (setup.stockLen - stickOut)), stickOut, gripR, allow, tail,
    stockModelLen: stickOut - allow + (hold === '3jaw' || hold === '4jaw' ? H.jawL : 10) };
}

// ---------------------------------------------------------------- the run
const fmt = (v) => { const s = (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

export function dryRun(gcode, setup, { machine = {}, tools = [], limits = null, model = null } = {}) {
  const S = resolveSetup(setup, machine);
  const moves = parseGcode(gcode);
  const known = new Map();                                     // tool as the program describes it (its tag), completed from Tools
  const toolOf = (id) => known.get(id) || tools.find((t) => t.id === id) || null;
  const bodyCache = new Map();
  const bodiesFor = (toolId, live, y = 0) => {
    const tl = toolOf(toolId), key = `${toolId}|${live}|${tl && tl.ang}|${y}`;
    if (!bodyCache.has(key)) bodyCache.set(key, prepareBodies(carriageBodies(y ? { ...tl, y } : tl, live)));
    return bodyCache.get(key);
  };
  const fresh = () => (model ? model.clone() : new StockModel({ d: setup.stockD, len: S.stockModelLen }, { faceStock: S.allow })), stock = fresh();   // model: the part as it is now, for a program that cuts something again
  const events = [], segs = [];
  const ev = (level, code, text, seg, extra = {}) => {
    const same = seg && events.find((e) => e.code === code && e.key === (extra.key ?? text) && e.seg !== undefined);
    if (same) { if (seg.i - same.segLast > 1) same.count++; same.segLast = seg.i; if (same.lines.length < 6 && !same.lines.includes(seg.line)) same.lines.push(seg.line); return; }
    extra = { key: text, ...extra, lines: seg ? [seg.line] : [] };
    if (events.length < 300) events.push({ level, code, text, seg: seg ? seg.i : undefined, segLast: seg ? seg.i : undefined, line: seg ? seg.line : undefined, t: seg ? seg.t0 : 0, count: 1, ...extra });
  };

  // setup checks
  const d = setup.stockD, gripped = setup.stockLen - S.stickOut;
  if ((S.hold === '3jaw' || S.hold === '4jaw')) {
    if (gripped < Math.min(S.H.jawL * 0.6, d * 0.5)) ev('warn', 'grip', `Short grip: ${fmt(gripped)} mm of the bar in the jaws (jaws are ${S.H.jawL} mm long)`);
    if (S.gripR + S.H.jawOut > S.H.bodyD / 2 + 25) ev('warn', 'jaws', `Ø${fmt(d)} is past the normal jaw range of the ${S.H.name}: reversed jaws, and check the jaws against the cross slide`);
    const held = S.tail || moves.some((m) => m.info && m.info.what === 'support');            // now or later in the program
    if (!held && S.stickOut / d > 5) ev('warn', 'stickout', `Stick-out ${fmt(S.stickOut)} mm is ${fmt(S.stickOut / d)}× the diameter: the part will bend and chatter. Support it with the tailstock`);
    else if (!held && S.stickOut / d > 3) ev('info', 'stickout', `Stick-out ${fmt(S.stickOut / d)}× the diameter: light cuts, or use the tailstock`);
  }
  if (S.hold === 'faceplate') ev('info', 'faceplate', `Faceplate: balance the part, ${S.H.maxRpm} rpm max for this setup`);

  const start = setup.start || START_POS(d, S.allow), time = timeMoves(moves, machine, start);   // the same clock as in Part and Lathe
  let pos = start, spinSeen = false, overRpm = false, zDeep = -Infinity, text = '', tailIn = S.tail || !!(moves.part && moves.part.support);
  const baseStat = S.stat;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i], t = m.t0;
    if (m.k === 'pause') {
      const o = m.info || {}, seg = { i: segs.length, k: 'pause', line: m.line, text: m.text, info: o, x0: pos.x, z0: pos.z, x1: pos.x, z1: pos.z, t0: t, t1: t, tool: m.tool, live: m.live, op: m.op, tail: tailIn, ap: { k: 'pause', hole: holeOf(o) } };
      text = m.text;
      if ((o.what === 'tool' || o.what === 'live') && o.id) known.set(o.id, findTool(o.id, tools, o.kind ? o : null, m.text));
      if (o.what === 'support') { const tl = tools.find((q) => q.id === o.id) || { kind: o.kind || 'livecentre' }; tailIn = true; seg.tail = true; seg.tailTool = tl; S.stat = tailBodies(S.T, tl, S.faceX); }
      if (o.what === 'tailout') { tailIn = false; S.stat = []; }
      if (o.what === 'tail' && (!['tap', 'die'].includes(o.kind) || o.els)) {           // room for the drill: the tailstock comes to the depth while the carriage waits beside the part
        const tl = { ...(tools.find((q) => q.id === o.id) || {}), kind: o.kind, d: o.d, ...(o.out ? { out: o.out } : {}), ...(o.od ? { od: o.od } : {}) }, keep = S.stat;
        seg.tailTool = tl; S.stat = tailBodies(S.T, tl, S.faceX - o.z).filter((q) => q.name !== 'drill');
        const hitT = collide(bodiesFor(seg.tool, null).filter((b) => b.part), { ...S, rot: [] }, stock, pos.x, pos.z);
        if (hitT) ev('warn', 'room', `${hitT.body} is in the way of the ${hitT.obstacle} when you ${{ reamer: 'ream', tap: 'tap', die: 'cut with the die' }[o.kind] || 'drill'}: more quill out, or move the carriage towards the chuck`, seg, { key: 'room' });
        if (o.z > S.stickOut - S.allow + S.H.jawL && (S.hold === '3jaw' || S.hold === '4jaw') && o.z > setup.stockLen) ev('info', 'through', 'The drill goes right through the bar', seg);
        S.stat = keep;
      }
      segs.push(seg); stock.apply(seg.ap); continue;
    }
    if (m.k === 'TAP') {                                       // the ELS turns the chuck, the tap or die goes in and out by hand; the carriage stands
      const last = segs[segs.length - 1], seg = { i: segs.length, k: 'TAP', line: m.line, x0: pos.x, z0: pos.z, x1: pos.x, z1: pos.z, t0: t, t1: m.t1, tool: m.tool, live: null, rpm: m.s, spin: true, c: 0, op: m.op, tail: tailIn, info: m.info, turns: m.turns, tailTool: last && last.tailTool, ap: { k: 'TAP', hole: m.hole } };
      if (m.s < 10 || m.s > 200) ev('warn', 'taprpm', `${fmt(m.s)} rpm for a tap or a die: 10 to 200`, seg); segs.push(seg); stock.apply(seg.ap); continue;
    }
    if (m.k === 'C') { const seg = { i: segs.length, k: 'C', line: m.line, x0: pos.x, z0: pos.z, x1: pos.x, z1: pos.z, t0: t, t1: m.t1, tool: m.tool, live: m.live, rpm: 0, c: m.c, op: m.op, tail: tailIn, ap: { k: 'C', c: m.c } }; segs.push(seg); stock.apply(seg.ap); continue; }
    if (!known.has(m.tool) && m.tool) known.set(m.tool, findTool(m.tool, tools, m.td, text));
    const x0 = m.x0, z0 = m.z0, x1 = m.x1, z1 = m.z1;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const rpm = m.rpm;
    if (m.spin) spinSeen = true;
    if (rpm > (S.H.maxRpm || 1e9) && !overRpm) { overRpm = true; ev('warn', 'rpm', `S${Math.round(rpm)} is over the ${S.H.maxRpm} rpm allowed for ${{ '3jaw': 'the 3-jaw chuck', '4jaw': 'the 4-jaw chuck', faceplate: 'the faceplate', centers: 'work between centres' }[S.hold]}`, { i: segs.length, line: m.line, t0: t }); }
    const seg = { i: segs.length, k: m.k, line: m.line, x0, z0, x1, z1, t0: t, t1: m.t1, tool: m.tool, live: m.live, rpm, spin: !!m.spin, c: m.c, y: m.y || 0, op: m.op, tail: tailIn, ap: applyOf(m, toolOf(m.tool) || { kind: 'turn' }) };
    segs.push(seg);

    // samples along the move, checked against the stock as it was before this move
    const bodies = bodiesFor(m.tool, m.live, m.y || 0);
    const n = Math.max(1, Math.ceil(len / 0.5));
    let hit = null, rapidIn = false, touched = false, maxAp = 0, heavy = 0, sideLoad = false, pastCentre = false;
    const kind = m.live ? 'live' : ((toolOf(m.tool) || {}).kind || 'turn');
    const tl = toolOf(m.tool) || {}, inside = kind === 'bore' || (kind === 'thread' && tl.inside);
    const cutting = m.k !== 'G0' && m.k !== 'G32' && !m.live;
    const lim = kind === 'groove' ? 25 : 3;   // mm on radius
    for (let s = 1; s <= n && !hit; s++) {
      const f = s / n, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
      const rTip = Math.abs(x), rPart = Math.min(stock.rAt(z - 0.06), stock.rAt(z + 0.06)), rHole = Math.max(stock.riAt(z - 0.06), stock.riAt(z + 0.06));
      if (m.k === 'G0' && !m.live && rTip < rPart - 0.05 && rTip > rHole - (rHole > 0 ? -0.05 : 1) && !inThread(stock, z, rTip)) rapidIn = { x, z };
      if (m.k !== 'G0' && !m.live) {
        if (inside ? rTip > rHole + 0.02 && rPart > 0 : rTip < rPart - 0.02) touched = true;
        const ap = rPart <= 0 ? 0 : inside ? rTip - rHole : rPart - rTip; if (m.k === 'G1' && Math.abs(z1 - z0) >= Math.abs(x1 - x0) && ap > 0.02) { maxAp = Math.max(maxAp, ap); if (ap > lim) heavy += len / n; }
        if (inside && ap > 4 && rPart > 0) ev('crash', 'solid', `The boring bar runs into solid material at Z${fmt(z)}: the hole ends there`, seg, { key: 'solid', x, z });
        if (kind === 'groove' && Math.abs(z1 - z0) > 0.05 && ap > 0.5) sideLoad = true;
        if (x > 0.9 + (tl.noseR || 0) && rPart > 0) pastCentre = true;
      }
      hit = collide(bodies, S, stock, x, z);
      // the cut happens as the tool goes: remove material up to this sample before checking the next one
      if (cutting) stock.apply({ ...seg.ap, d: -2 * x, z });
    }
    if (hit) {
      const tl2 = toolOf(m.tool) || {};
      const why = hit.obstacle === 'part' && hit.bodyId === 'shank' && kind === 'groove' ? ` (blade reach ${tl2.reach || 12} mm: change it in Tools if yours is longer)` : '';
      const why2 = /tailstock|quill|live centre/.test(hit.obstacle) && hit.bodyId !== 'insert' ? ' (more quill out, or a shorter live centre)' : '';
      ev('crash', 'hit', `${hit.body} hits the ${hit.obstacle}${why}${why2}`, seg, { key: hit.body + hit.obstacle, x: hit.x, z: hit.z, body: hit.bodyId });
    }
    if (rapidIn) ev('crash', 'rapid', `Rapid (G0) into the material at Ø${fmt(2 * Math.abs(rapidIn.x))} Z${fmt(rapidIn.z)}`, seg, { x: rapidIn.x, z: rapidIn.z });
    // the program runs the spindle: a cut without M3 S is a mistake of the program, not something the operator should fix with a knob
    if (m.k !== 'G0' && !m.live && touched && !(m.spin && (rpm > 0))) ev('crash', 'spin', spinSeen ? 'Cuts with the spindle off (after M5): M3 is missing' : 'Cuts with the spindle off: the program never starts it with M3 S', seg, { key: 'spin' });
    if (cutting && maxAp > 0.02) {

      // a finishing pass meets the shoulder wall for its last few tenths: only a real length of deep cut counts
      if (heavy > 1.2) ev('warn', 'ap', `Heavy cut: ${fmt(maxAp)} mm deep in one pass`, seg, { key: 'ap' });
      if (sideLoad) ev('warn', 'side', 'Grooving blade moving sideways in the cut: side load on the blade', seg, { key: 'side' });
      if (pastCentre) ev('warn', 'centre', 'Tool goes past the centre line while cutting', seg, { key: 'centre' });
      zDeep = Math.max(zDeep, Math.max(z0, z1));
    }
    if (Math.abs(x1) > ((machine.swingMm || 250) / 2)) ev('warn', 'travel', `X beyond the swing (Ø${fmt(2 * Math.abs(x1))})`, seg, { key: 'travel' });
    if (!cutting || hit) stock.apply(seg.ap);
    pos = { x: x1, z: z1 };
  }
  for (const e of checkLimits(moves, limits, { zSign: (machine.gcode && machine.gcode.zSign) || 1 })) events.push({ ...e, seg: segs.findIndex((q) => q.line === e.line), t: (segs.find((q) => q.line === e.line) || { t1: 0 }).t1 - 1e-6, count: 1, lines: [e.line] });
  if (zDeep > S.stickOut - S.allow) ev('crash', 'reach', `The program cuts to Z${fmt(zDeep)} but only ${fmt(S.stickOut - S.allow)} mm stick out past Z0`, null);
  S.stat = baseStat;
  const crashes = events.filter((e) => e.level === 'crash').length, warns = events.filter((e) => e.level === 'warn').length;
  return { setup: S, segs, events, stats: { time, crashes, warns, moves: segs.length }, tools: [...new Set(moves.map((m) => m.tool).filter(Boolean))], bodiesFor, toolOf, model: stock, fresh };
}

// the tool sits in a thread groove it has cut (G32 passes are not removed from the model, only recorded)
const inThread = (stock, z, r) => stock.threads.some((t) => z >= Math.min(t.zStart, t.zEnd) - 0.1 && z <= Math.max(t.zStart, t.zEnd) + 0.1 && (t.inside ? r <= t.dMajor / 2 + 0.05 : r >= t.dMinor / 2 - 0.05));

// first collision of any carriage body with the rotating envelope, the tailstock or (except the cutting edge) the part
export function collide(bodies, S, stock, x, z) {
  const tipX = S.faceX - z;
  for (const b of bodies) {
    const axisC = b.absC ? 0 : x;
    const bnd = rectDist(b.bound, axisC);
    const wx0 = tipX - b.a1, wx1 = tipX - b.a0;
    for (const list of [S.rot, S.stat]) for (const o of list) {
      if (o.x1 <= wx0 || o.x0 >= wx1) continue;
      if (o.box) {   // static block: world Y = (absC ? 0 : x) - c
        const y0 = b.absC ? 0 : x, aLo = Math.max(b.a0, Math.ceil(tipX - o.x1)), aHi = Math.min(b.a1, Math.floor(tipX - o.x0));
        for (let a = aLo; a <= aHi; a++) for (const r of b.slices[a - b.a0]) {
          if (y0 - r[0] > o.box.y[0] && y0 - r[1] < o.box.y[1] && r[3] > o.box.h[0] && r[2] < o.box.h[1]) return { body: b.name, bodyId: b.id, obstacle: o.name, x, z };
        }
        continue;
      }
      if (bnd >= o.r) continue;
      const aLo = Math.max(b.a0, Math.ceil(tipX - o.x1)), aHi = Math.min(b.a1, Math.floor(tipX - o.x0));
      for (let a = aLo; a <= aHi; a++) {
        for (const r of b.slices[a - b.a0]) if (rectDist(r, axisC) < o.r - 0.05) return { body: b.name, bodyId: b.id, obstacle: o.name, x, z };
      }
    }
    if (b.part && bnd < stock.d / 2) {
      for (let a = b.a0; a <= b.a1; a++) {
        const rp = stock.rAt(z + a), ri = stock.riAt(z + a); if (rp <= 0) continue;
        for (const r of b.slices[a - b.a0]) if (rectDist(r, axisC) < rp - 0.05 && (ri <= 0 || rectFar(r, axisC) > ri + 0.05)) return { body: b.name, bodyId: b.id, obstacle: 'part', x, z };
      }
    }
  }
  return null;
}

// The limits set on the machine (status `lim`: chuck, tail, xout in the coordinates on the display, X as the machine sends
// it: radius with sign). The firmware refuses such a program at START, so it is said here, before sending.
export function checkLimits(moves, lim, { zSign = 1 } = {}) {
  const out = []; if (!lim) return out;
  const has = (v) => typeof v === 'number' && Number.isFinite(v), worst = {};
  const see = (which, over, m, text) => { if (over > 0.0005 && (!worst[which] || over > worst[which].over + 1e-6)) worst[which] = { over, line: worst[which] ? worst[which].line : m.line, worstLine: m.line, text, x: m.x, z: m.z }; };
  for (const m of moves) {
    if (m.k === 'pause' || m.k === 'C' || m.k === 'TAP' || m.x === undefined) continue;
    if (has(lim.chuck) && m.z !== null) see('chuck', zSign * (m.z - lim.chuck), m, 'behind the chuck limit');
    if (has(lim.tail) && m.z !== null) see('tail', zSign * (lim.tail - m.z), m, 'past the tailstock limit');
    if (has(lim.xout) && m.x !== null) see('xout', Math.abs(m.x) - Math.abs(lim.xout), m, 'past the X limit');
  }
  for (const [code, q] of Object.entries(worst)) out.push({ level: 'crash', code: 'limit-' + code, key: 'limit-' + code, limit: code, over: q.over, line: q.line, x: q.x, z: q.z, text: `Goes ${q.over < 0.1 ? q.over.toFixed(3) : fmt(Math.round(q.over * 10) / 10)} mm ${q.text} at line ${q.line}` });
  return out;
}

// tool position at time t (for playback)
export function poseAt(run, t) {
  const segs = run.segs;
  let lo = 0, hi = segs.length - 1;
  if (hi < 0) return null;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (segs[mid].t0 <= t) lo = mid; else hi = mid - 1; }
  const s = segs[lo], f = s.t1 > s.t0 ? Math.min(1, Math.max(0, (t - s.t0) / (s.t1 - s.t0))) : 1;
  return { i: lo, seg: s, x: s.x0 + (s.x1 - s.x0) * f, z: s.z0 + (s.z1 - s.z0) * f, f };
}

// stock state after segment index i (inclusive), for playback
export function stockAt(run, setupIn, i) {
  const S = run.setup, st = run.fresh ? run.fresh() : new StockModel({ d: setupIn.stockD, len: S.stockModelLen }, { faceStock: S.allow });
  for (let k = 0; k <= i && k < run.segs.length; k++) st.apply(run.segs[k].ap);
  return st;
}
