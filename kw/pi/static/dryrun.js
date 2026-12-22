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
import { StockModel } from './stock.js';

export const CENTRE_Z = 296;           // world height of the spindle axis
export const NOSE_X = 132;             // spindle nose (front of the headstock)
const BACKPLATE_X = 174;               // back of the chuck / plate

export const HOLD_DEFAULTS = {
  '3jaw': { name: 'SANOU K11-125 3-jaw', bodyD: 125, bodyL: 58, jawL: 26, jawOut: 15, jaws: 3, maxRpm: 3000 },
  '4jaw': { name: '4-jaw independent Ø160 (measure yours)', bodyD: 160, bodyL: 75, jawL: 30, jawOut: 18, jaws: 4, maxRpm: 1500 },
  faceplate: { name: 'Faceplate Ø200 (measure yours)', plateD: 200, plateT: 20, clampH: 30, clampReach: 25, maxRpm: 600 },
  centers: { name: 'Drive plate + lathe dog', plateD: 160, plateT: 15, dogL: 20, dogOut: 28, centreOut: 10, maxRpm: 1200 },
};
export const TAILSTOCK_DEFAULT = { liveCentreD: 44, liveCentreL: 45, quillD: 32, quillOut: 40 };
export const HOLD_NAMES = { '3jaw': '3-jaw chuck', '4jaw': '4-jaw chuck', faceplate: 'Faceplate', centers: 'Between centres' };

// ---------------------------------------------------------------- carriage bodies (tool frame)
// prim: box {a:[a0,a1], c:[c0,c1], h:[h0,h1]}; vcyl {a, c, r, r1?, h:[h0,h1], clip?:{a,c,r}} (vertical axis,
// r at h0 -> r1 at h1); acyl {c, h, r, a:[a0,a1]} (axis along a); ccyl {a, h, r, c:[c0,c1]} (axis along c).
// absC: c is measured from the spindle axis (the saddle does not move across).
const POST = { a: -44.1, c: 48 };      // Multifix post axis relative to the tip of the reference 12 mm tool
const BASE = { a: -64.1, c: 48 };      // axis of the Ø124 flange (= cross slide centre)

export function carriageBodies(tool, live = null) {
  const kind = live ? 'live-' + live : (tool && tool.kind) || 'turn';
  const tw = (tool && tool.width) || 2, td = (tool && tool.dia) || 6, reach = (tool && tool.reach) || 12;
  let d = { a: 0, c: 0 }, cut = [], shank = [];
  if (kind === 'groove') {
    // blade reach = deepest groove before the holder meets the part (tool library field "reach", 12 if unknown)
    cut = [{ t: 'box', a: [0, tw], c: [0, reach], h: [-3, 0] }];
    shank = [{ t: 'box', a: [tw - 12, tw], c: [reach, 88], h: [-12, 0] }];
  } else if (kind === 'thread') {
    cut = [{ t: 'box', a: [-4, 4], c: [0, 9], h: [-4, 0] }];
    shank = [{ t: 'box', a: [-10, 2], c: [9, 88], h: [-12, 0] }];
  } else if (kind === 'live-radial') {
    cut = [{ t: 'ccyl', a: 0, h: 0, r: td / 2, c: [0, 14] }];
    shank = [{ t: 'ccyl', a: 0, h: 0, r: 8, c: [14, 30] }, { t: 'ccyl', a: 0, h: 0, r: 17, c: [30, 112] }];
    d = { a: 0, c: 40 };
  } else if (kind === 'live-axial') {
    cut = [{ t: 'acyl', c: 0, h: 0, r: td / 2, a: [-14, 0] }];
    shank = [{ t: 'acyl', c: 0, h: 0, r: 8, a: [-30, -14] }, { t: 'acyl', c: 0, h: 0, r: 17, a: [-112, -30] }];
    d = { a: -70, c: 30 };
  } else {
    // 95° holder (SCLCR / SVJCR): the insert corner stands about 2 mm proud of the shank side
    cut = [{ t: 'box', a: [-9, 0], c: [0, 8], h: [-4, 0] }];
    shank = [{ t: 'box', a: [-14, -2], c: [8, 88], h: [-12, 0] }];
  }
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

// cross-section of a primitive at axial position a: rectangles [c0, c1, h0, h1]
function primRects(p, a, out) {
  if (p.t === 'box') { if (a >= p.a[0] && a <= p.a[1]) out.push([p.c[0], p.c[1], p.h[0], p.h[1]]); return; }
  if (p.t === 'acyl') { if (a >= p.a[0] && a <= p.a[1]) { const r = p.r, s = r * 0.71; out.push([p.c - r, p.c + r, p.h - s, p.h + s], [p.c - s, p.c + s, p.h - r, p.h + r]); } return; }
  if (p.t === 'ccyl') { const da = a - p.a; if (Math.abs(da) < p.r) { const w = Math.sqrt(p.r * p.r - da * da); out.push([p.c[0], p.c[1], p.h - w, p.h + w]); } return; }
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

// ---------------------------------------------------------------- setup -> rotating and static obstacles
export function defaultSetup(stock = { d: 30, len: 60 }, opts = {}) {
  const d = stock.d || 30, stickOut = Math.ceil(((opts.needZ || stock.len || 40) + 8) / 5) * 5;
  return { hold: '3jaw', stockD: d, stockLen: stickOut + Math.max(20, Math.round(d * 0.8)), stickOut, allowance: opts.allowance ?? 1, tailstock: false, start: null };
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
  const tail = setup.tailstock || hold === 'centers';
  if (tail) {
    const x = rawFaceX;
    stat.push({ x0: x, x1: x + 6, r: 6, name: 'tailstock centre' }, { x0: x + 6, x1: x + 18, r: 14, name: 'tailstock centre' },
      { x0: x + 18, x1: x + 18 + T.liveCentreL, r: T.liveCentreD / 2, name: 'live centre' },
      { x0: x + 18 + T.liveCentreL, x1: x + 18 + T.liveCentreL + T.quillOut, r: T.quillD / 2, name: 'tailstock quill' });
    // the tailstock itself is a block on the bed (Fusion bodies "Korpus" and "Podstawa"): the body overhangs the
    // foot by 42 mm toward the chuck
    const tx = x + 18 + T.liveCentreL + T.quillOut;
    stat.push({ x0: tx, x1: tx + 152, box: { y: [-45, 45], h: [-84, 26] }, name: 'tailstock' }, { x0: tx + 42, x1: tx + 152, box: { y: [-60, 60], h: [-125, -84] }, name: 'tailstock' });
  }
  return { hold, H, T, rot, stat, faceX, rawFaceX, holdFace, partEnd: partEnd ?? (holdFace - (setup.stockLen - stickOut)), stickOut, gripR, allow, tail,
    stockModelLen: stickOut - allow + (hold === '3jaw' || hold === '4jaw' ? H.jawL : 10) };
}

// ---------------------------------------------------------------- G-code (H5 subset) -> moves
export function parseGcode(text) {
  const moves = [];
  const st = { abs: true, inch: false, perRev: true, mode: 0, x: null, z: null, c: 0, f: 0, s: 0, css: false, vmax: 0, spin: false, tool: null, live: null, lastTool: null };
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    let raw = lines[n];
    const cm = raw.match(/\(([^)]*)\)/); const comment = cm ? cm[1] : '';
    const code = raw.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '').toUpperCase();
    const words = [...code.matchAll(/([A-Z])\s*([-+]?\d*\.?\d+)/g)].map((m) => [m[1], Number(m[2])]);
    if (!words.length) continue;
    let tx = null, tz = null, tc = null, motion = null;
    for (const [L, v] of words) {
      if (L === 'G') {
        if (v === 0 || v === 1 || v === 32 || v === 33) motion = v === 33 ? 32 : v;
        else if (v === 90) st.abs = true; else if (v === 91) st.abs = false;
        else if (v === 20) st.inch = true; else if (v === 21) st.inch = false;
        else if (v === 94) st.perRev = false; else if (v === 95) st.perRev = true;
        else if (v === 96) st.css = true; else if (v === 97) st.css = false;
      } else if (L === 'M') {
        if (v === 3 || v === 4) st.spin = true; else if (v === 5) st.spin = false;
        else if (v === 0 || v === 1) {
          const t = comment.match(/\bKW\s+T(\d+)/i), lv = comment.match(/live tool\s+(AXIAL|RADIAL)/i);
          if (lv) { st.live = lv[1].toLowerCase(); const lt = comment.match(/\bT(\d+)\b/); if (lt) st.tool = 'T' + Number(lt[1]); }
          else if (/live tool done/i.test(comment)) { st.live = null; st.tool = st.lastTool; }
          else if (t) { st.tool = 'T' + Number(t[1]); st.lastTool = st.tool; st.live = null; }
          moves.push({ k: 'pause', line: n + 1, text: comment, tool: st.tool, live: st.live });
        }
      } else if (L === 'T') { st.tool = 'T' + Math.floor(v >= 100 ? v / 100 : v); st.lastTool = st.tool; }
      else if (L === 'S') { if (st.css) st.vc = v; else if (words.some(([a, b]) => a === 'G' && b === 50)) st.vmax = v; else st.s = v; }
      else if (L === 'F') st.f = st.inch ? v * 25.4 : v;
      else if (L === 'X') tx = st.inch ? v * 25.4 : v;
      else if (L === 'Z') tz = st.inch ? v * 25.4 : v;
      else if (L === 'Y' || L === 'C') tc = v;
    }
    if (motion !== null) st.mode = motion;
    if (tc !== null) st.c = st.abs ? tc : st.c + tc;
    if (tx === null && tz === null) continue;
    const x = tx === null ? st.x : (st.abs || st.x === null ? tx : st.x + tx);
    const z = tz === null ? st.z : (st.abs || st.z === null ? tz : st.z + tz);
    st.x = x; st.z = z;
    const k = st.mode === 0 ? 'G0' : st.mode === 32 ? 'G32' : 'G1';
    moves.push({ k, x, z, c: st.c, f: st.f, perRev: st.perRev, s: st.s, css: st.css ? st.vc : 0, vmax: st.vmax, spin: st.spin, tool: st.tool, live: st.live, line: n + 1 });
  }
  return moves;
}

// ---------------------------------------------------------------- the run
const fmt = (v) => { const s = (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

export function dryRun(gcode, setup, { machine = {}, tools = [] } = {}) {
  const S = resolveSetup(setup, machine);
  const moves = parseGcode(gcode);
  const toolOf = (id) => tools.find((t) => t.id === id) || null;
  const bodyCache = new Map();
  const bodiesFor = (toolId, live) => {
    const key = `${toolId}|${live}`;
    if (!bodyCache.has(key)) bodyCache.set(key, prepareBodies(carriageBodies(toolOf(toolId), live)));
    return bodyCache.get(key);
  };
  const stock = new StockModel({ d: setup.stockD, len: S.stockModelLen }, { faceStock: S.allow });
  const events = [], segs = [];
  const vx = ((machine.axes && machine.axes.x && machine.axes.x.maxFeedMmMin) || 2000) / 60;
  const vz = ((machine.axes && machine.axes.z && machine.axes.z.maxFeedMmMin) || 4500) / 60;
  const maxRpm = Math.min((machine.spindle && machine.spindle.maxRpm) || 2000, S.H.maxRpm || 1e9);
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
    if (!S.tail && S.stickOut / d > 5) ev('warn', 'stickout', `Stick-out ${fmt(S.stickOut)} mm is ${fmt(S.stickOut / d)}× the diameter: the part will bend and chatter. Support it with the tailstock`);
    else if (!S.tail && S.stickOut / d > 3) ev('info', 'stickout', `Stick-out ${fmt(S.stickOut / d)}× the diameter: light cuts, or use the tailstock`);
  }
  if (S.hold === 'faceplate') ev('info', 'faceplate', `Faceplate: balance the part, ${S.H.maxRpm} rpm max for this setup`);

  let pos = setup.start || { x: -(d / 2 + 5), z: -S.allow - 5 };
  let t = 0, rpmNow = 0, spinSeen = false, overRpm = false, cutWithoutSpin = false, zDeep = -Infinity;
  const rpmOf = (m, dia) => {
    if (m.css) { let r = 1000 * m.css / (Math.PI * Math.max(dia, 1)); if (m.vmax) r = Math.min(r, m.vmax); return Math.min(r, maxRpm); }
    return m.s;
  };

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.k === 'pause') { segs.push({ i: segs.length, k: 'pause', line: m.line, text: m.text, x0: pos.x, z0: pos.z, x1: pos.x, z1: pos.z, t0: t, t1: t, tool: m.tool, live: m.live }); stock.apply({ k: 'pause' }); continue; }
    const x0 = pos.x, z0 = pos.z, x1 = m.x ?? x0, z1 = m.z ?? z0;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const rpm = m.spin ? rpmOf(m, 2 * Math.abs(x1)) : 0;
    if (m.spin) spinSeen = true;
    if (rpm > (S.H.maxRpm || 1e9) && !overRpm) { overRpm = true; ev('warn', 'rpm', `S${Math.round(rpm)} is over the ${S.H.maxRpm} rpm limit of the ${HOLD_NAMES[S.hold].toLowerCase()} setup`, { i: segs.length, line: m.line, t0: t }); }
    let dt;
    if (m.k === 'G0') dt = Math.max(Math.abs(x1 - x0) / vx, Math.abs(z1 - z0) / vz);
    else {
      const r = rpm || rpmNow || 300;
      const v = m.k === 'G32' ? m.f * r / 60 : m.perRev ? m.f * r / 60 : m.f / 60;
      dt = len / Math.max(v, 0.05);
    }
    rpmNow = rpm || rpmNow;
    const seg = { i: segs.length, k: m.k, line: m.line, x0, z0, x1, z1, t0: t, t1: t + dt, tool: m.tool, live: m.live, rpm, c: m.c };
    segs.push(seg);
    t += dt;

    // samples along the move, checked against the stock as it was before this move
    const bodies = bodiesFor(m.tool, m.live);
    const n = Math.max(1, Math.ceil(len / 0.5));
    let hit = null, rapidIn = false, maxAp = 0, heavy = 0, sideLoad = false, pastCentre = false;
    const kind = m.live ? 'live' : ((toolOf(m.tool) || {}).kind || 'turn');
    const tk = kind === 'groove' ? 'groove' : 'turn', tl = toolOf(m.tool) || {};
    const cutting = m.k !== 'G0' && m.k !== 'G32' && !m.live;
    const lim = kind === 'groove' ? 25 : 3;   // mm on radius
    for (let s = 1; s <= n && !hit; s++) {
      const f = s / n, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
      const rTip = Math.abs(x), rPart = Math.min(stock.rAt(z - 0.06), stock.rAt(z + 0.06));
      if (m.k === 'G0' && !m.live && rTip < rPart - 0.05 && !inThread(stock, z, rTip)) rapidIn = { x, z };
      if (m.k !== 'G0' && !m.live) {
        const ap = rPart - rTip; if (m.k === 'G1' && Math.abs(z1 - z0) >= Math.abs(x1 - x0) && ap > 0.02) { maxAp = Math.max(maxAp, ap); if (ap > lim) heavy += len / n; }
        if (kind === 'groove' && Math.abs(z1 - z0) > 0.05 && ap > 0.5) sideLoad = true;
        if (x > 0.3 && rPart > 0) pastCentre = true;
      }
      hit = collide(bodies, S, stock, x, z);
      // the cut happens as the tool goes: remove material up to this sample before checking the next one
      if (cutting) stock.apply({ k: m.k, d: 2 * rTip, z, f: m.f, tk, tw: tl.width, c: m.c });
    }
    if (hit) {
      const tl2 = toolOf(m.tool) || {};
      const why = hit.obstacle === 'part' && hit.bodyId === 'shank' && kind === 'groove' ? ` (blade reach ${tl2.reach || 12} mm: set "reach" in Tools if yours is longer)` : '';
      const why2 = /tailstock|quill|live centre/.test(hit.obstacle) && hit.bodyId !== 'insert' ? ' (more quill out, or a shorter live centre)' : '';
      ev('crash', 'hit', `${hit.body} hits the ${hit.obstacle}${why}${why2}`, seg, { key: hit.body + hit.obstacle, x: hit.x, z: hit.z, body: hit.bodyId });
    }
    if (rapidIn) ev('crash', 'rapid', `Rapid (G0) into the material at Ø${fmt(2 * Math.abs(rapidIn.x))} Z${fmt(rapidIn.z)}`, seg, { x: rapidIn.x, z: rapidIn.z });
    if (cutting && maxAp > 0.02) {
      if (!spinSeen && !cutWithoutSpin) { cutWithoutSpin = true; ev('warn', 'spin', 'Cutting before any M3: start the spindle before the first cut', seg); }
      // a finishing pass meets the shoulder wall for its last few tenths: only a real length of deep cut counts
      if (heavy > 1.2) ev('warn', 'ap', `Heavy cut: ${fmt(maxAp)} mm deep in one pass`, seg, { key: 'ap' });
      if (sideLoad) ev('warn', 'side', 'Grooving blade moving sideways in the cut: side load on the blade', seg, { key: 'side' });
      if (pastCentre) ev('warn', 'centre', 'Tool goes past the centre line while cutting', seg, { key: 'centre' });
      zDeep = Math.max(zDeep, Math.max(z0, z1));
    }
    if (Math.abs(x1) > ((machine.swingMm || 250) / 2)) ev('warn', 'travel', `X beyond the swing (Ø${fmt(2 * Math.abs(x1))})`, seg, { key: 'travel' });
    if (!cutting || hit) stock.apply({ k: m.k, d: 2 * Math.abs(x1), z: z1, f: m.f, live: m.live, tk, tw: tl.width, td: tl.dia, c: m.c });
    pos = { x: x1, z: z1 };
  }
  if (zDeep > S.stickOut - S.allow) ev('crash', 'reach', `The program cuts to Z${fmt(zDeep)} but only ${fmt(S.stickOut - S.allow)} mm stick out past Z0`, null);
  const crashes = events.filter((e) => e.level === 'crash').length, warns = events.filter((e) => e.level === 'warn').length;
  return { setup: S, segs, events, stats: { time: t, crashes, warns, moves: segs.length }, tools: [...new Set(moves.map((m) => m.tool).filter(Boolean))], bodiesFor };
}

// the tool sits in a thread groove it has cut (G32 passes are not removed from the model, only recorded)
const inThread = (stock, z, r) => stock.threads.some((t) => z >= Math.min(t.zStart, t.zEnd) - 0.1 && z <= Math.max(t.zStart, t.zEnd) + 0.1 && r >= t.dMinor / 2 - 0.05);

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
        const rp = stock.rAt(z + a); if (rp <= 0) continue;
        for (const r of b.slices[a - b.a0]) if (rectDist(r, axisC) < rp - 0.05) return { body: b.name, bodyId: b.id, obstacle: 'part', x, z };
      }
    }
  }
  return null;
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
export function stockAt(run, setupIn, i, toolsList = []) {
  const S = run.setup;
  const st = new StockModel({ d: setupIn.stockD, len: S.stockModelLen }, { faceStock: S.allow });
  const toolOf = (id) => toolsList.find((t) => t.id === id) || {};
  for (let k = 0; k <= i && k < run.segs.length; k++) {
    const s = run.segs[k];
    if (s.k === 'pause') { st.apply({ k: 'pause' }); continue; }
    const tl = toolOf(s.tool);
    st.apply({ k: s.k, d: 2 * Math.abs(s.x1), z: s.z1, live: s.live, tk: tl.kind === 'groove' ? 'groove' : 'turn', tw: tl.width, td: tl.dia, c: s.c });
  }
  return st;
}
