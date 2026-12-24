// Material removal model shared by the 2D section view and the 3D part.
// Turning: a radius height field r(z). Live tool work: a cylindrical grid R(z, θ) on top of it (flats, keyways,
// cross holes) plus marks on the face (holes, slots). Threads are recorded as bands and drawn, not cut.
// z is measured from the finished face toward the chuck (positive), d is a diameter, like in gen.js.

// READING ANY PROGRAM FOR THE LIVE DRAWING (wizard programs, CAM imports, programs read back from the ELS):
//   const rd = readProgram(gcode, { tools, machine });   // bar, final contour, bore, threads, path, ops, pauses, time
//   const pl = new Player(rd);                           // material disappears by position
//   pl.follow({ x, z, progress, cmd });                  // machine coordinates from the status, call on every status
//   pl.model / pl.at / pl.t / pl.op ; pl.seek(index, fraction) ; pl.time(seconds) ; pl.reset()
// r in contours and paths is a radius, + on the operator's side (the machine X is -r). See readProgram() below.
//
// PAUSES: `(@pause <what> key=value ...)` on its own line, then `M0 (text for the operator)`. pauseInfo() reads the pair.

import { tapSeconds } from './tapdie.js';
export const DZ = 0.05;                      // one cell of the model along Z
export const TIP = 0.3;                      // length of a 118 degree drill point: 0.3 x diameter

export class StockModel {
  constructor(stock, opts = {}) {
    this.d = stock.d; this.len = stock.len || 60;
    this.zMin = -(opts.faceStock || 0) - 2;
    this.zMax = this.len + 2;
    this.n = Math.ceil((this.zMax - this.zMin) / DZ) + 1;
    this.r = new Float32Array(this.n);       // outside radius, 0 = no material
    this.ri = new Float32Array(this.n);      // radius of the hole, 0 = solid
    const zFace = -(opts.faceStock || 0), bore = (stock.bore || 0) / 2;
    for (let i = 0; i < this.n; i++) if (this.zAt(i) >= zFace - 1e-9) { this.r[i] = this.d / 2; this.ri[i] = bore; }
    this.threads = []; this.faceHoles = []; this.radialHoles = []; this.keyways = []; this.faceSlots = []; this.holes = []; this.angled = [];
    this.flats = null; this.last = null; this.applied = 0;
  }
  clone() { const m = Object.assign(Object.create(StockModel.prototype), this); m.r = this.r.slice(); m.ri = this.ri.slice(); for (const k of ['threads', 'faceHoles', 'radialHoles', 'keyways', 'faceSlots', 'holes', 'angled']) m[k] = (this[k] || []).map((q) => ({ ...q })); m.last = null; return m; }
  zAt(i) { return this.zMin + i * DZ; }
  idx(z) { return Math.round((z - this.zMin) / DZ); }
  rAt(z) { const i = this.idx(z); return i < 0 || i >= this.n ? 0 : this.r[i]; }
  get rev() { return this.applied; }
  boreAt(z) { return this.riAt(z); }
  riAt(z) { const i = this.idx(z); return i < 0 || i >= this.n ? 0 : this.ri[i]; }

  cutCells(z0, z1, rad) {
    let a = this.idx(Math.min(z0, z1)), b = this.idx(Math.max(z0, z1));
    a = Math.max(0, a); b = Math.min(this.n - 1, b); if (rad < 0) rad = 0;
    for (let i = a; i <= b; i++) if (this.r[i] > rad) this.r[i] = rad <= this.ri[i] ? 0 : rad;
  }
  boreCells(z0, z1, rad) {
    let a = this.idx(Math.min(z0, z1)), b = this.idx(Math.max(z0, z1));
    a = Math.max(0, a); b = Math.min(this.n - 1, b);
    for (let i = a; i <= b; i++) if (this.r[i] > 0 && this.ri[i] < rad) { this.ri[i] = rad; if (rad >= this.r[i]) this.r[i] = this.ri[i] = 0; }
  }
  // the round nose of a turning or boring tool whose programmed point is (z, rad): the last nr of travel stays round
  nose(z, rad, nr, inside) {
    for (let i = Math.max(0, this.idx(z - nr)); i <= Math.min(this.n - 1, this.idx(z)); i++) {
      const u = Math.min(nr, Math.max(0, this.zAt(i) - (z - nr))), lift = nr - Math.sqrt(Math.max(0, nr * nr - u * u));
      if (inside) this.boreCells(this.zAt(i), this.zAt(i), rad - lift); else this.cutCells(this.zAt(i), this.zAt(i), rad + lift);
    }
  }
  // a hole from the tailstock, z = depth of the full diameter (centre drill: depth of the whole tool point)
  hole(h) {
    const same = this.holes.find((q) => q.kind === h.kind && q.d === h.d); if (same) same.z = Math.max(same.z, h.z); else this.holes.push({ ...h });
    if (h.kind === 'centredrill') {          // pilot h.d, then a 60 degree cone
      const pilot = Math.min(h.z, h.d * 1.2);
      for (let i = 0; i < this.n; i++) { const z = this.zAt(i); if (z > h.z || z < this.zMin) continue; const back = h.z - pilot - z; this.boreCells(z, z, h.d / 2 + Math.max(0, back) * Math.tan(Math.PI / 6)); }
      return;
    }
    if (h.kind === 'tap' || h.kind === 'die') {   // by hand at once, driven by the ELS turn by turn: the same thread gets longer
      const ins = h.kind === 'tap', t = this.threads.find((q) => q.tail === h.kind && q.d === h.d); if (t) { t.zEnd = Math.max(t.zEnd, h.z); return; } if (!(h.z > 0)) return;
      this.threads.push({ zStart: 0, zEnd: h.z, dMajor: ins ? h.d : 2 * this.rAt((h.all || h.z) * 0.75) || h.d, dMinor: ins ? 2 * this.riAt((h.all || h.z) / 2) || h.d - 1.0825 * (h.p || 1) : h.d - 1.2269 * (h.p || 1), pitch: h.p || 1, inside: ins, left: !!h.left, tail: h.kind, d: h.d }); return;
    }
    this.boreCells(this.zMin, h.z, h.d / 2);
    if (h.kind === 'drill') for (let i = this.idx(h.z); i < this.n && this.zAt(i) < h.z + TIP * h.d; i++) this.boreCells(this.zAt(i), this.zAt(i), h.d / 2 * (1 - (this.zAt(i) - h.z) / (TIP * h.d)));
  }

  // m: { k: G0|G1|G32|C|pause, d (signed: negative = past the centre), z, tk: tool kind, tw: blade width, nr: nose radius, td, live, c, f }
  apply(m) {
    const prev = this.last;
    if (m.k === 'pause') { this.applied++; if (m.hole) this.hole(m.hole); return; }
    if (m.k === 'TAP') { if (m.hole) this.hole({ ...m.hole, z: m.hole.z * (m.part ?? 1), all: m.hole.z }); if ((m.part ?? 1) >= 1) this.applied++; return; }   // G84.1, part = 0..1 of the depth
    if (m.k === 'C') { this.applied++; return; }
    if (m.d === undefined) return;
    this.last = m; this.applied++;
    if (!prev || m.k === 'G0') return;
    if (m.k === 'G32') {
      const inside = m.tk === 'threadin' || (this.riAt((prev.z + m.z) / 2) > 0 && Math.abs(m.d) / 2 < this.rAt((prev.z + m.z) / 2) - 1e-3 && m.inside === true);
      const t = this.threads.find((t) => !!t.inside === inside && (Math.abs(t.zStart - prev.z) < 1e-6 || Math.abs(t.zEnd - m.z) < 1e-6));
      if (t) { if (inside) t.dMajor = Math.max(t.dMajor, m.d); else t.dMinor = Math.min(t.dMinor, m.d); if (Math.abs(m.z - t.zStart) > Math.abs(t.zEnd - t.zStart)) t.zEnd = m.z; }
      else { const zm = Math.max(0.2, (Math.max(prev.z, 0) + m.z) / 2); this.threads.push(inside ? { zStart: prev.z, zEnd: m.z, dMajor: m.d, dMinor: 2 * this.riAt(zm), pitch: m.f, inside, left: m.z < prev.z } : { zStart: prev.z, zEnd: m.z, dMajor: 2 * this.rAt(zm), dMinor: m.d, pitch: m.f, inside, left: m.z < prev.z }); }
      return;
    }
    if (m.live) return this.applyLive(prev, m);
    // turning, boring or grooving: sample the segment
    const width = m.tk === 'groove' ? (m.tw || 2) : 0, bore = m.tk === 'bore', nr = m.tk === 'turn' || bore ? m.nr || 0 : 0;
    const flat = Math.abs(m.d - prev.d) < 1e-9, radial = Math.abs(m.z - prev.z) < 1e-6 && m.d < prev.d;
    if (flat && !width) {                                                     // along Z: one go
      const zMax = Math.max(m.z, prev.z), zb = nr && m.z > prev.z ? zMax - nr : zMax, za = Math.min(m.z, prev.z) - nr;
      if (zb >= za) (bore ? this.boreCells(za, zb, m.d / 2) : this.cutCells(za, zb, m.d / 2));
      if (nr) this.nose(zMax, m.d / 2, nr, bore);
      return;
    }
    const steps = Math.max(1, Math.ceil(Math.hypot((m.d - prev.d) / 2, m.z - prev.z) / (DZ / 2)));
    const only = radial && !nr ? steps : 1;                                   // straight in: the last sample cuts everything
    for (let s = only; s <= steps; s++) {
      const t = s / steps, z = prev.z + (m.z - prev.z) * t, rad = (prev.d + (m.d - prev.d) * t) / 2;
      if (width) this.cutCells(z - width + DZ / 2, z, rad);                    // z = chuck-side edge of the blade
      else if (bore) { if (nr) this.nose(z, rad, nr, true); else this.boreCells(z, z, rad); }
      else if (radial && m.tk === 'turn') { if (s === steps) { this.cutCells(this.zMin, nr ? z - nr : z, rad); if (nr) this.nose(z, rad, nr, false); } }   // facing: the end edge clears what is in front
      else if (nr) this.nose(z, rad, nr, false); else this.cutCells(z, z, rad);
    }
  }

  // outline as few points as possible: [{z, r}] of the outside ('r') or the hole ('ri')
  outline(which = 'r', eps = 0.02) {
    const a = this[which], P = [];
    for (let i = 0; i < this.n; i++) {
      if (which === 'ri' ? this.r[i] <= 0 : a[i] <= 0) continue;
      const p = P[P.length - 1], z = Math.min(this.zAt(i) - (p ? 0 : DZ), this.len);          // the first cell was cleared up to its edge
      if (p && Math.abs(a[i] - p.r) > 0.15) P.push({ z: (p.z + z) / 2, r: p.r }, { z: (p.z + z) / 2, r: a[i] });
      P.push({ z, r: a[i] });
    }
    if (P.length < 3) return P;
    const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
    const st = [[0, P.length - 1]];
    while (st.length) {
      const [i, j] = st.pop(), dz = P[j].z - P[i].z, dr = P[j].r - P[i].r, l = Math.hypot(dz, dr) || 1; let best = eps, k = -1;
      for (let q = i + 1; q < j; q++) { const e = Math.abs((P[q].z - P[i].z) * dr - (P[q].r - P[i].r) * dz) / l; if (e > best) { best = e; k = q; } }
      if (k > 0) { keep[k] = 1; st.push([i, k], [k, j]); }
    }
    return P.filter((_, i) => keep[i]).map((p) => ({ z: Math.round(p.z * 1000) / 1000, r: Math.round(p.r * 1000) / 1000 }));
  }

  applyLive(prev, m) {
    const td = m.td || 4, c = m.c || 0;
    if (this.opTypes && this.opTypes[m.op] === 'flats') return;   // drawn from result.flats
    if (m.live === 'radial' && this.rAt(m.z) <= 0 && this.rAt(prev.z) <= 0) return;  // in front of the part
    if (m.live === 'axial') {
      // tool along Z on the face: a hole (plunge) or a slot (travel in X through the centre)
      if (Math.abs(m.d - prev.d) < 1e-6 && m.z > prev.z && m.z > 0.01) {
        const h = this.faceHoles.find((h) => Math.abs(h.rad - m.d / 2) < 1e-6 && Math.abs(h.c - c) < 1e-6);
        if (h) h.depth = Math.max(h.depth, m.z); else this.faceHoles.push({ rad: m.d / 2, c, dia: td, depth: m.z });
      } else if (Math.abs(m.d - prev.d) > 1e-6 && m.z > 0.01) {
        const s = this.faceSlots.find((s) => Math.abs(s.c - c) < 1e-6);
        if (s) s.depth = Math.max(s.depth, m.z); else this.faceSlots.push({ c, width: td, depth: m.z });
      }
    } else if (m.live === 'angle') {                          // along a tilted tool: remember the deepest place of the tip
      if (Math.abs(m.z - prev.z) < 1e-6 || m.z < prev.z) return; const A = m.ang || 45, sx = m.d < 0 && prev.d < 0 ? -1 : 1;
      const h = this.angled.find((q) => Math.abs(q.c - c) < 1e-6 && Math.abs(q.ang - A) < 1e-6 && Math.abs((m.z - q.z) * Math.sin(A * Math.PI / 180) + (m.d - q.d) / 2 * Math.cos(A * Math.PI / 180)) < 0.02);
      if (h) { if (m.z > h.z) { h.z = m.z; h.d = m.d; } } else this.angled.push({ z: m.z, d: m.d, ang: A, c, dia: td, z0: prev.z, d0: prev.d, inside: sx < 0 });
    } else {
      // tool along X on the OD: a cross hole (plunge) or a keyway (travel in Z at depth); y = height above the centre line
      const y = m.y || 0;
      if (Math.abs(m.z - prev.z) < 1e-6 && m.d < prev.d) {
        if (this.rAt(m.z) <= 0) return;
        const h = this.radialHoles.find((h) => Math.abs(h.z - m.z) < 1e-6 && Math.abs(h.c - c) < 1e-6 && (h.y || 0) === y);
        if (h) h.dBottom = Math.min(h.dBottom, m.d); else this.radialHoles.push({ z: m.z, c, y, dia: td, dBottom: m.d });
      } else if (Math.abs(m.z - prev.z) > 1e-6) {
        const z0 = Math.min(prev.z, m.z), z1 = Math.max(prev.z, m.z);
        const k = this.keyways.find((k) => Math.abs(k.c - c) < 1e-6 && (k.y || 0) === y && k.z0 <= z1 + td && k.z1 >= z0 - td);
        if (k) { k.z0 = Math.min(k.z0, z0); k.z1 = Math.max(k.z1, z1); k.dBottom = Math.min(k.dBottom, m.d); }
        else this.keyways.push({ c, y, z0, z1, width: td, dBottom: m.d });
      }
    }
  }

  // radius at (z, θ in degrees) including live tool features; used by the 3D mesh
  radius(z, th) {
    let r = this.rAt(z);
    if (r <= 0) return 0;
    const f = this.flats;
    if (f && z >= f.z0 - 1e-6 && z <= f.z1 + 1e-6) {
      for (let k = 0; k < f.n; k++) {
        const a = (f.a0 + k * 360 / f.n) * Math.PI / 180, d = Math.cos(th * Math.PI / 180 - a);
        if (d > 1e-6) r = Math.min(r, (f.af / 2) / d);
      }
    }
    // along the ray at th: inside a slot of half width hw at the height y the metal ends at x = dB / 2, or where the ray leaves the slot
    const ray = (a, y, hw, dB) => {
      const co = Math.cos(a), si = Math.sin(a), x = r * co, l = r * si; if (Math.abs(l - y) > hw || x < dB / 2) return;
      let lo = dB > 0 ? dB / 2 / Math.max(co, 1e-3) : 0.3; if (Math.abs(y) > hw && Math.abs(si) > 1e-6) lo = Math.max(lo, (Math.abs(y) - hw) / Math.abs(si));
      if (lo < r) r = Math.max(0.3, lo);
    };
    for (const k of this.keyways) {
      if (z < k.z0 - k.width / 2 || z > k.z1 + k.width / 2) continue;
      const zc = z < k.z0 ? k.z0 : z > k.z1 ? k.z1 : z, hw = Math.sqrt(Math.max(0, (k.width / 2) ** 2 - (z - zc) ** 2));   // round ends
      ray(angDist(th, k.c) * Math.PI / 180, k.y || 0, hw, k.dBottom);
    }
    for (const h of this.radialHoles) if (Math.abs(z - h.z) < h.dia / 2) ray(angDist(th, h.c) * Math.PI / 180, h.y || 0, Math.sqrt((h.dia / 2) ** 2 - (z - h.z) ** 2), h.dBottom);
    for (const h of this.angled || []) {
      const a = angDist(th, h.c) * Math.PI / 180, uz = -Math.cos(h.ang * Math.PI / 180), ux = Math.sin(h.ang * Math.PI / 180), co = Math.cos(a), si = Math.sin(a);
      const inHole = (q) => { const wz = z - h.z, wx = q * co - h.d / 2, wy = q * si, s = wz * uz + wx * ux; return s > 0 && wz * wz + wx * wx + wy * wy - s * s < (h.dia / 2) ** 2; };
      while (r > 0.3 && inHole(r)) r = Math.max(0.3, r - 0.2);
    }
    return r;
  }

  // is the face point (radius, θ) inside a face hole or slot
  faceMark(rad, th) {
    for (const h of this.faceHoles) {
      const a = h.c * Math.PI / 180, t = th * Math.PI / 180;
      if (Math.hypot(rad * Math.cos(t) - h.rad * Math.cos(a), rad * Math.sin(t) - h.rad * Math.sin(a)) < h.dia / 2) return true;
    }
    for (const s of this.faceSlots) {
      const a = s.c * Math.PI / 180, t = th * Math.PI / 180;
      if (Math.abs(rad * Math.sin(t - a)) < s.width / 2) return true;
    }
    return false;
  }

  // a plunge that turned into a keyway is not a cross hole
  finish() {
    this.radialHoles = this.radialHoles.filter((h) => !this.keyways.some((k) => Math.abs(angDist(k.c, h.c)) < 1e-6 && (k.y || 0) === (h.y || 0) && h.z >= k.z0 - 1e-6 && h.z <= k.z1 + 1e-6));
    return this;
  }

  faceZ() { for (let i = 0; i < this.n; i++) if (this.r[i] > 0) return this.zAt(i); return 0; }
}

const angDist = (a, b) => { const d = ((a - b) % 360 + 540) % 360 - 180; return d; };

// run a generate() result up to move index `upto` (all when omitted)
export function simulate(result, program, upto) {
  const faceOp = program.ops.find((o) => o.op === 'face');
  const faceStock = result.stock.face ?? (faceOp ? Number(faceOp.p && faceOp.p.depth) || 1 : 0);
  const m = new StockModel(result.stock, { faceStock });
  m.opTypes = program.ops.map((o) => o.op);
  const moves = result.moves;
  const n = upto === undefined ? moves.length : Math.min(upto, moves.length);
  for (let i = 0; i < n; i++) m.apply(moves[i]);
  if (result.flats && (upto === undefined || n >= firstOpMove(moves, program, 'flats'))) m.flats = result.flats;
  return m.finish();
}

function firstOpMove(moves, program, op) {
  const idx = program.ops.findIndex((o) => o.op === op);
  const i = moves.findIndex((m) => m.op === idx && m.k === 'G1');
  return i < 0 ? Infinity : i;
}

// ---------------------------------------------------------------- pauses
const num = (v) => (v !== '' && v !== undefined && !Number.isNaN(Number(v)) ? Number(v) : v);
export function parseTag(comment) {                       // '@pause tool id=T3 w=2' -> { tag: 'pause', what: 'tool', id: 'T3', w: 2 }
  const m = String(comment || '').match(/^@(\w+)\s*(\S*)\s*(.*)$/); if (!m) return null;
  const o = { tag: m[1] }; let rest = m[3];
  if (m[2].includes('=')) rest = m[2] + ' ' + rest; else o.what = m[2];
  for (const q of rest.matchAll(/(\w+)=(\S+)/g)) o[q[1]] = q[1] === 'id' || q[1] === 'name' ? q[2] : num(q[2]);
  o.rest = rest.replace(/\w+=\S+/g, '').trim();
  return o;
}
// what the operator has to do: the text of M0 with its tag, cut into steps for a card
export function pauseInfo(tag, text) {
  const t = typeof tag === 'string' ? parseTag(tag.replace(/^\(|\)$/g, '')) : tag, what = t && t.what ? t.what : /tool|mount/i.test(text) ? 'tool' : 'free';
  const steps = String(text || '').replace(/[.,]? then START$/i, '').split(/\. |, then /i).flatMap((p) => p.split(/, (?=touch|lock|zero|clear|measure|tailstock|type)/i)).map((p) => p.replace(/^then /i, '').replace(/\.$/, '').trim()).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1));
  return { ...(t || {}), what, text: text || '', steps };
}
// the pause that is on the screen now; the ELS sends "Pause: <text>. START = continue" or only the text
export function findPause(rd, prompt) {
  const s = String(prompt || '').replace(/^Pause:\s*/i, '').replace(/\.?\s*START = continue.*$/i, '').replace(/(\.\.\.|…)$/, '').trim();
  if (!s) return null;
  return rd.pauses.find((p) => p.text && (p.text.startsWith(s) || s.startsWith(p.text))) || null;
}

// ---------------------------------------------------------------- G-code (subset of the H5) -> moves
export function parseGcode(text) {
  const moves = [];
  const st = { abs: true, inch: false, perRev: true, mode: 0, x: null, z: null, c: 0, f: 0, s: 0, css: false, vmax: 0, spin: false, dir: 3, tool: null, live: null, lastTool: null, td: null, y: 0 };
  let op = null, tag = null, part = null; const meta = {};
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n], cm = raw.match(/\(([^)]*)\)/), comment = cm ? cm[1] : '';
    const code = raw.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '').toUpperCase();
    const words = [...code.matchAll(/([A-Z])\s*([-+]?\d*\.?\d+)/g)].map((m) => [m[1], Number(m[2])]);
    if (comment[0] === '@') {
      const t = parseTag(comment);
      if (t && t.tag === 'op') op = { i: Number(t.what) - 1, op: t.rest.split(' ')[0], tool: t.rest.split(' ')[1], name: t.rest.split(' ').slice(2).join(' ') };
      else if (t && t.tag === 'part') part = t; else if (t && (t.tag === 'corr' || t.tag === 'wear')) (meta[t.tag] = meta[t.tag] || {})[t.what] = t; else if (t && t.tag === 'rerun') meta.rerun = t; else if (t && t.tag === 'mounted') { st.tool = st.lastTool = t.id; st.live = t.what === 'live' ? t.pos : null; st.td = t.kind ? t : null; } else if (t && t.tag === 'pause') tag = t;
    }
    if (!words.length) continue;
    if (words.some(([L, v]) => L === 'G' && Math.abs(v - 84.1) < 1e-6)) {          // tap or die in the tailstock, the ELS turns the chuck: P forward, Q back, R turns, S rpm, K-1 left
      const w = Object.fromEntries(words), i = st.tail || {}; moves.push({ k: 'TAP', fwd: w.P ?? 2, back: w.Q ?? 0.5, turns: w.R || 0, s: w.S || 60, left: w.K < 0, info: i, hole: i.d ? { kind: i.kind, d: i.d, z: i.z, p: i.p, left: w.K < 0 } : null, line: n + 1, tool: st.tool, live: null, op, spin: false, dir: st.dir, perRev: st.perRev }); st.spin = false; continue;
    }
    let tx = null, tz = null, tc = null, motion = null;
    for (const [L, v] of words) {
      if (L === 'G') {
        if (v === 0 || v === 1 || v === 32 || v === 33) motion = v === 33 ? 32 : v;
        else if (v === 90) st.abs = true; else if (v === 91) st.abs = false;
        else if (v === 20) st.inch = true; else if (v === 21) st.inch = false;
        else if (v === 94) st.perRev = false; else if (v === 95) st.perRev = true;
        else if (v === 96) st.css = true; else if (v === 97) st.css = false;
      } else if (L === 'M') {
        if (v === 3 || v === 4) { st.spin = true; st.dir = v; } else if (v === 5) st.spin = false;
        else if (v === 0 || v === 1) {
          const info = pauseInfo(tag, comment); tag = null;
          if (info.tag) {
            if (info.what === 'tool') { st.tool = st.lastTool = info.id; st.live = null; st.td = info; }
            if (info.what === 'live') { st.live = info.off ? null : info.pos; st.y = 0; st.tool = info.off ? st.lastTool : info.id; if (!info.off) st.td = info; }
            if (info.what === 'tail') st.tail = info;
            if (info.what === 'height') st.y = Number(info.y) || 0;
          } else {                                        // older programs: the tool is only in the text
            const t = comment.match(/\bT(\d+)\b/i), lv = comment.match(/live tool\s+(AXIAL|RADIAL)/i);
            if (lv) { st.live = lv[1].toLowerCase(); if (t) st.tool = 'T' + Number(t[1]); } else if (/live tool done/i.test(comment)) { st.live = null; st.tool = st.lastTool; }
            else if (t) { st.tool = 'T' + Number(t[1]); st.lastTool = st.tool; st.live = null; st.td = null; info.id = st.tool; info.what = 'tool'; }
          }
          moves.push({ k: 'pause', line: n + 1, text: comment, tool: st.tool, live: st.live, info, op, spin: st.spin, dir: st.dir, s: st.s, css: st.css ? st.vc : 0, vmax: st.vmax, perRev: st.perRev });
        }
      } else if (L === 'T') { st.tool = 'T' + Math.floor(v >= 100 ? v / 100 : v); st.lastTool = st.tool; st.td = null; }
      else if (L === 'S') { if (st.css) st.vc = v; else if (words.some(([a, b]) => a === 'G' && b === 50)) st.vmax = v; else st.s = v; }
      else if (L === 'F') st.f = st.inch ? v * 25.4 : v;
      else if (L === 'X') tx = st.inch ? v * 25.4 : v;
      else if (L === 'Z') tz = st.inch ? v * 25.4 : v;
      else if (L === 'Y' || L === 'C') tc = v;
    }
    if (motion !== null) st.mode = motion;
    if (tc !== null) { st.c = st.abs ? tc : st.c + tc; if (tx === null && tz === null) moves.push({ k: 'C', c: st.c, f: st.f, line: n + 1, tool: st.tool, live: st.live, op }); }
    if (tx === null && tz === null) continue;
    const x = tx === null ? st.x : (st.abs || st.x === null ? tx : st.x + tx);
    const z = tz === null ? st.z : (st.abs || st.z === null ? tz : st.z + tz);
    st.x = x; st.z = z;
    const k = st.mode === 0 ? 'G0' : st.mode === 32 ? 'G32' : 'G1';
    moves.push({ k, x, z, c: st.c, f: st.f, perRev: st.perRev, s: st.s, css: st.css ? st.vc : 0, vmax: st.vmax, spin: st.spin, dir: st.dir, w: (tx === null ? '' : 'x') + (tz === null ? '' : 'z'), tool: st.tool, live: st.live, td: st.td, ...(st.live && st.y ? { y: st.y } : {}), ...(st.live === 'angle' && st.td ? { ang: Number(st.td.ang) || 45 } : {}), line: n + 1, op });
  }
  moves.part = part; moves.meta = meta; moves.lines = lines.length;
  return moves;
}

// One clock for Part, Check and Lathe: seconds of every move at 100 % on the SPEED knob, without the time of the pauses.
export const START_POS = (d, face = 0) => ({ x: -(d / 2 + 5), z: -face - 5 });
export function timeMoves(moves, machine = {}, start = { x: -20, z: -5 }) {
  const ax = machine.axes || {}, vx = ((ax.x && ax.x.maxFeedMmMin) || 2000) / 60, vz = ((ax.z && ax.z.maxFeedMmMin) || 4500) / 60;
  const maxRpm = (machine.spindle && machine.spindle.maxRpm) || 2000;
  let t = 0, rpmNow = 0, x = start.x, z = start.z;
  for (const m of moves) {
    m.x0 = x; m.z0 = z; m.t0 = t; m.rpm = 0;
    if (m.k === 'pause') { m.t1 = t; continue; }
    if (m.k === 'C') { t += 1.5; m.t1 = t; continue; }
    if (m.k === 'TAP') { t += tapSeconds({ ...m, rpm: m.s }); m.rpm = m.s; m.x1 = x; m.z1 = z; m.t1 = t; continue; }
    const x1 = m.x ?? x, z1 = m.z ?? z, len = Math.hypot(x1 - x, z1 - z), dia = Math.abs(x + x1);
    if (m.spin) { m.rpm = m.css ? 1000 * m.css / (Math.PI * Math.max(dia, 1)) : m.s; if (m.css && m.vmax) m.rpm = Math.min(m.rpm, m.vmax); if (m.css) m.rpm = Math.min(m.rpm, maxRpm); rpmNow = m.rpm || rpmNow; }
    if (m.k === 'G0') t += Math.max(Math.abs(x1 - x) / vx, Math.abs(z1 - z) / vz);
    else {
      const rpm = m.rpm || rpmNow || 300, v = Math.min(m.k === 'G32' || m.perRev ? m.f * rpm / 60 : m.f / 60, Math.max(vx, vz));
      t += len / Math.max(v, 0.05);
      if (m.k === 'G32') t += 30 / rpm;                    // waits for the spindle mark, half a turn on average
    }
    m.x1 = x1; m.z1 = z1; m.t1 = t; x = x1; z = z1;
  }
  return t;
}
export const mmss = (s) => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const about = (s) => (s < 60 ? `about ${Math.max(5, Math.round(s / 5) * 5)} s` : `about ${mmss(s)} min`);

// ---------------------------------------------------------------- tool data for the removal model
const GUESS = [[/BOR(E|ING)|WYTACZ/i, 'bore'], [/THREAD|GWINT|16ER|16IR/i, 'thread'], [/GROOV|PART|CUT.?OFF|MGMN|PRZECIN/i, 'groove'], [/DRILL|WIERT/i, 'drill']];
export function toolOf(id, tools = [], tag = null, text = '') {
  const lib = tools.find((t) => t.id === id);
  if (tag && tag.kind) return { ...(lib || {}), id, kind: tag.kind, ...(tag.w ? { width: tag.w } : {}), ...(tag.d ? { dia: tag.d } : {}), ...(tag.nr !== undefined ? { noseR: tag.nr } : {}), ...(tag.inside ? { inside: true } : {}), ...(tag.ang ? { ang: tag.ang } : {}) };
  if (lib) return lib;
  const g = GUESS.find(([re]) => re.test(text)); const w = text.match(/(\d+(?:\.\d+)?)\s*MM/i);
  return { id, kind: g ? g[1] : 'turn', guessed: true, ...(g && g[1] === 'groove' ? { width: w ? Number(w[1]) : 2 } : {}), ...(g && g[1] === 'drill' ? { dia: w ? Number(w[1]) : 8 } : {}) };
}
export const applyOf = (m, tl) => (m.k === 'TAP' ? { k: 'TAP', hole: m.hole } : { k: m.k, d: -2 * m.x1, z: m.z1, f: m.f, c: m.c, live: m.live, ...(m.y ? { y: m.y } : {}), ...(m.ang ? { ang: m.ang } : {}), tk: tl.kind === 'thread' && tl.inside ? 'threadin' : tl.kind, tw: tl.width, td: tl.dia, nr: tl.kind === 'turn' || tl.kind === 'bore' ? tl.noseR || 0 : 0 });
export const holeOf = (info) => (info && info.what === 'tail' && !info.els ? { kind: info.kind, d: info.d, z: info.z, p: info.p } : null);

const BARS = [3, 4, 5, 6, 8, 10, 12, 14, 15, 16, 18, 20, 22, 25, 28, 30, 32, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 110, 120, 125, 140, 150, 160, 180, 200];
export const nextBar = (d) => BARS.find((b) => b >= d - 0.01) || Math.ceil(d);

// Any program of our subset -> everything a drawing needs (fast: a few ms for a normal part, about 30 ms for 10 000 lines).
// before: StockModel to start from instead of the bar (a program that runs an operation again, see rerun.js stateBefore)
export function readProgram(gcode, { tools = [], machine = {}, stock = null, name = '', before = null } = {}) {
  const moves = parseGcode(gcode), part = moves.part, cuts = [];
  let px = null, raw = 0;
  for (const m of moves) { if (m.x === undefined || m.x === null) continue; if (m.k !== 'TAP' && m.k !== 'G0' && !m.live && px && m.z === px[1] && Math.abs(m.x) < Math.abs(px[0]) - 1) raw = Math.min(raw, m.z);   // facing: shows how far the raw face stands out
    if (m.k !== 'G0' && !m.live) cuts.push([Math.max(Math.abs(m.x), px === null ? 0 : m.z === px[1] ? Math.min(Math.abs(px[0]), Math.abs(m.x)) : Math.abs(px[0])), m.z]); px = [m.x, m.z]; }
  const zs = cuts.map((c) => c[1]).filter((z) => z !== null), fin = (v, d) => (Number.isFinite(v) ? v : d);
  const guessD = nextBar(2 * fin(cuts.reduce((a, c) => Math.max(a, c[0]), 0), 15) || 20), zMax = fin(zs.reduce((a, z) => Math.max(a, z), 0), 30);
  const bar = { d: (stock && stock.d) || (part && part.d) || guessD, len: (stock && stock.len) || (part && part.len) || Math.ceil(zMax + 5), face: (stock && stock.face) ?? (part && part.face) ?? Math.min(5, -raw), bore: (stock && stock.bore) || (part && part.bore) || 0 };
  const time = timeMoves(moves, machine, START_POS(bar.d, bar.face));
  const path = [], ops = [], pauses = [], apply = [];
  let cur = null, key = null, pass = 0, wasCut = false, tl = { kind: 'turn' }, tlKey = '';
  for (const m of moves) {
    const k2 = `${m.tool}|${m.td ? m.td.line || m.td.id + m.td.kind : ''}|${m.live}`;
    if (k2 !== tlKey) { tlKey = k2; tl = toolOf(m.tool, tools, m.td, m.k === 'pause' ? m.text : (pauses.length ? pauses[pauses.length - 1].text : '')); }
    const id = m.op ? 'o' + m.op.i : 't' + m.tool;
    if (id !== key) { key = id; pass = 0; wasCut = false; cur = { i: ops.length, src: m.op ? m.op.i : -1, op: m.op ? m.op.op : tl.kind, name: m.op ? m.op.name : opName(tl), tool: m.op ? m.op.tool : m.tool, from: path.length, to: path.length, t0: m.t0, t1: m.t1, line: m.line }; ops.push(cur); }
    cur.t1 = m.t1; m.oi = cur.i;
    if (m.k === 'pause') { const hole = holeOf(m.info); pauses.push({ ...m.info, line: m.line, t: m.t0, at: path.length, op: cur.i }); apply.push({ at: path.length, op: cur.i, src: cur.src, m: { k: 'pause', hole } }); if (!m.op && m.info.what === 'tool' && !cur.named) { cur.named = true; } continue; }
    if (m.k === 'C') { apply.push({ at: path.length, op: cur.i, src: cur.src, m: { k: 'C', c: m.c } }); continue; }
    const cut = m.k !== 'G0' && m.k !== 'TAP'; if (cut && !wasCut) pass++; wasCut = cut;
    path.push({ x0: -m.x0, z0: m.z0, x1: -m.x1, z1: m.z1, kind: m.k === 'G0' ? 'rapid' : m.k === 'G32' ? 'thread' : m.k === 'TAP' ? 'tap' : 'cut', op: cur.i, src: cur.src, pass, line: m.line, tool: m.tool, live: m.live, y: m.y, ang: m.ang, c: m.c, f: m.f, rpm: m.rpm, t0: m.t0, t1: m.t1 });
    apply.push({ at: path.length - 1, op: cur.i, src: cur.src, m: applyOf(m, tl) });
    cur.to = path.length;
  }
  const rd = { name, bar, guessed: !part && !stock, material: part ? part.mat : null, support: part ? part.support : null, path, ops: ops.filter((o) => o.to > o.from || pauses.some((p) => p.op === o.i)), pauses, time, lines: moves.lines, apply, text: gcode.split(/\r?\n/) };
  rd.opOf = (i) => rd.ops.find((o) => o.src === i) || null;   // operation i of the wizard program
  rd.meta = moves.meta; rd.moves = moves;
  rd.fresh = () => { if (before) { const m = before.clone(); m.last = { k: 'G0', d: bar.d + 10, z: -bar.face - 5 }; return m; } const m = new StockModel(bar, { faceStock: bar.face }); m.last = { k: 'G0', d: bar.d + 10, z: -bar.face - 5 }; return m; };
  let done = null;
  rd.model = () => { if (!done) { done = rd.fresh(); for (const a of apply) done.apply(a.m); const fl = flatsOf(moves, ops); if (fl) done.flats = fl; done.finish(); } return done; };
  const m = rd.model();
  rd.final = m.outline('r'); rd.bore = m.ri.some((v) => v > 0) ? m.outline('ri') : [];
  rd.threads = m.threads.map((t) => ({ z0: Math.min(t.zStart, t.zEnd), z1: Math.max(t.zStart, t.zEnd), d: t.dMajor, root: t.dMinor, pitch: t.pitch, inside: !!t.inside, left: !!t.left }));
  return rd;
}
const opName = (tl) => ({ turn: 'Turn', bore: 'Bore', groove: 'Groove', thread: 'Thread', drill: 'Drill', mill: 'Mill' }[tl.kind] || 'Cut');
function flatsOf(moves, ops) {                            // hexagons and flats from a wizard program
  const o = ops.find((q) => q.op === 'flats'); if (!o) return null;
  const c = moves.filter((m) => m.op && m.op.op === 'flats' && m.k === 'G1' && m.x !== null); if (!c.length) return null;
  const angles = [...new Set(moves.filter((m) => m.op && m.op.op === 'flats' && m.k === 'C').map((m) => m.c))];
  return { af: 2 * Math.min(...c.map((m) => Math.abs(m.x))), n: Math.max(1, angles.length), a0: angles[0] || 0, z0: Math.min(...c.map((m) => m.z0)), z1: Math.max(...c.map((m) => m.z)) };
}

// Plays a read program: by index, by time, or by following the real tool.
export class Player {
  // metal = () => the model to cut in: the part in the chuck (part-model.js). Without it the program cuts its own bar (Part, Check)
  constructor(rd, metal = null) { this.rd = rd; this.metal = metal; this.reset(); }
  reset() { this.model = this.metal ? this.metal() : this.rd.fresh(); this.n = 0; this.at = 0; this.f = 0; this.t = 0; this.synced = false; return this; }
  get op() { const s = this.rd.path[this.at]; return s ? s.op : 0; }
  // everything up to path[index] is done, path[index] itself up to the fraction
  seek(index, f = 1) {
    const { path, apply } = this.rd; index = Math.max(0, Math.min(path.length - 1, index));
    if (!path.length) return this;
    if (index < this.at || (index === this.at && f < this.f - 1e-9)) this.reset();
    while (this.n < apply.length && apply[this.n].at < index) this.model.apply(apply[this.n++].m);
    while (this.n < apply.length && apply[this.n].at === index && (apply[this.n].m.k === 'pause' || apply[this.n].m.k === 'C')) this.model.apply(apply[this.n++].m);
    const s = path[index], a = apply[this.n];
    if (a && a.at === index) { this.model.apply(a.m.k === 'TAP' ? { ...a.m, part: f } : { ...a.m, d: 2 * (s.x0 + (s.x1 - s.x0) * f), z: s.z0 + (s.z1 - s.z0) * f }); if (f >= 1) this.n++; }
    this.at = index; this.f = f; this.t = s.t0 + (s.t1 - s.t0) * f;
    return this;
  }
  time(t) {
    const p = this.rd.path; let lo = 0, hi = p.length - 1; if (hi < 0) return this;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (p[mid].t0 <= t) lo = mid; else hi = mid - 1; }
    const s = p[lo]; return this.seek(lo, s.t1 > s.t0 ? Math.min(1, Math.max(0, (t - s.t0) / (s.t1 - s.t0))) : 1);
  }
  // the machine is at (x, z): find the move it is in, never backwards. progress (0..1) and cmd (the running line) are hints.
  follow({ x, z, progress = null, cmd = '' }) {
    const p = this.rd.path, r = -x; if (!p.length) return this;
    const on = (s) => { const dx = s.x1 - s.x0, dz = s.z1 - s.z0, l2 = dx * dx + dz * dz, u = l2 > 0 ? Math.max(0, Math.min(1, ((r - s.x0) * dx + (z - s.z0) * dz) / l2)) : s.kind === 'tap' ? 0 : 1; return { u, e: Math.hypot(s.x0 + dx * u - r, s.z0 + dz * u - z) }; };
    const line = (s) => (this.rd.text[s.line - 1] || '').replace(/\([^)]*\)/g, '').trim();
    const c = String(cmd || '').trim(), near = progress === null ? null : progress * this.rd.lines;
    let best = -1, bu = 0;
    const range = (a, b, eps, strict) => { for (let i = Math.max(0, a); i < Math.min(p.length, b) && best < 0; i++) { if (strict && c && !line(p[i]).startsWith(c)) continue; const q = on(p[i]); if (q.e < eps && !(i === this.at && q.u < this.f - 1e-6 && this.synced && q.u < 0.999 && this.f >= 1)) { best = i; bu = q.u; } } };
    if (c) range(this.at, this.at + 200, 0.08, true);
    if (best < 0) range(this.at, this.at + 25, 0.04, false);
    if (best < 0 && near !== null) { const i0 = p.findIndex((s) => s.line >= near - 10); if (i0 >= this.at) range(i0, i0 + 40, 0.08, false); }
    if (best < 0) return this;
    this.synced = true;
    return this.seek(best, best === this.at ? Math.max(bu, this.f) : bu);
  }
}
