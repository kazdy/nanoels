// Material removal model shared by the 2D section view and the 3D part.
// Turning: a radius height field r(z). Live tool work: a cylindrical grid R(z, θ) on top of it (flats, keyways,
// cross holes) plus marks on the face (holes, slots). Threads are recorded as bands and drawn, not cut.
// z is measured from the finished face toward the chuck (positive), d is a diameter, like in gen.js.

const DZ = 0.05;

export class StockModel {
  constructor(stock, opts = {}) {
    this.d = stock.d; this.len = stock.len || 60;
    this.zMin = -(opts.faceStock || 0) - 2;
    this.zMax = this.len + 2;
    this.n = Math.ceil((this.zMax - this.zMin) / DZ) + 1;
    this.r = new Float32Array(this.n);
    const zFace = -(opts.faceStock || 0);
    for (let i = 0; i < this.n; i++) this.r[i] = this.zAt(i) >= zFace - 1e-9 ? this.d / 2 : 0;
    this.threads = []; this.faceHoles = []; this.radialHoles = []; this.keyways = []; this.faceSlots = [];
    this.flats = null; this.last = null; this.applied = 0;
  }
  zAt(i) { return this.zMin + i * DZ; }
  idx(z) { return Math.round((z - this.zMin) / DZ); }
  rAt(z) { const i = this.idx(z); return i < 0 || i >= this.n ? 0 : this.r[i]; }

  cutCells(z0, z1, rad) {
    let a = this.idx(Math.min(z0, z1)), b = this.idx(Math.max(z0, z1));
    a = Math.max(0, a); b = Math.min(this.n - 1, b);
    for (let i = a; i <= b; i++) if (this.r[i] > rad) this.r[i] = Math.max(0, rad);
  }

  apply(m) {
    const prev = this.last;
    if (m.k === 'C' || m.k === 'pause') { this.applied++; return; }
    if (m.d === undefined) return;
    this.last = m; this.applied++;
    if (!prev || m.k === 'G0') return;
    if (m.k === 'G32') {
      const t = this.threads.find((t) => Math.abs(t.zStart - prev.z) < 1e-6 || Math.abs(t.zEnd - m.z) < 1e-6);
      if (t) t.dMinor = Math.min(t.dMinor, m.d);
      else this.threads.push({ zStart: prev.z, zEnd: m.z, dMajor: this.rAt((prev.z + m.z) / 2) * 2, dMinor: m.d, pitch: m.f });
      return;
    }
    if (m.live) return this.applyLive(prev, m);
    // turning or grooving: sample the segment
    const steps = Math.max(1, Math.ceil(Math.hypot((m.d - prev.d) / 2, m.z - prev.z) / (DZ / 2)));
    const width = m.tk === 'groove' ? (m.tw || 2) : 0;
    const radial = Math.abs(m.z - prev.z) < 1e-6 && m.d < prev.d;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, z = prev.z + (m.z - prev.z) * t, rad = (prev.d + (m.d - prev.d) * t) / 2;
      if (width) this.cutCells(z, z + width, rad);
      else if (radial && m.tk === 'turn') this.cutCells(this.zMin, z, rad);   // facing: the end edge clears what is in front
      else this.cutCells(z, z, rad);
    }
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
    } else {
      // tool along X on the OD: a cross hole (plunge) or a keyway (travel in Z at depth)
      if (Math.abs(m.z - prev.z) < 1e-6 && m.d < prev.d) {
        if (this.rAt(m.z) <= 0) return;
        const h = this.radialHoles.find((h) => Math.abs(h.z - m.z) < 1e-6 && Math.abs(h.c - c) < 1e-6);
        if (h) h.dBottom = Math.min(h.dBottom, m.d); else this.radialHoles.push({ z: m.z, c, dia: td, dBottom: m.d });
      } else if (Math.abs(m.z - prev.z) > 1e-6) {
        const z0 = Math.min(prev.z, m.z), z1 = Math.max(prev.z, m.z);
        const k = this.keyways.find((k) => Math.abs(k.c - c) < 1e-6 && k.z0 <= z1 + td && k.z1 >= z0 - td);
        if (k) { k.z0 = Math.min(k.z0, z0); k.z1 = Math.max(k.z1, z1); k.dBottom = Math.min(k.dBottom, m.d); }
        else this.keyways.push({ c, z0, z1, width: td, dBottom: m.d });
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
    for (const k of this.keyways) {
      if (z < k.z0 - k.width / 2 || z > k.z1 + k.width / 2) continue;
      const ang = angDist(th, k.c) * Math.PI / 180, lateral = r * Math.sin(ang);
      if (Math.cos(ang) <= 0 || Math.abs(lateral) > k.width / 2) continue;
      let zc = z < k.z0 ? k.z0 : z > k.z1 ? k.z1 : z;  // round ends
      if (Math.hypot(z - zc, lateral) > k.width / 2) continue;
      r = Math.min(r, (k.dBottom / 2) / Math.cos(ang));
    }
    for (const h of this.radialHoles) {
      const ang = angDist(th, h.c) * Math.PI / 180;
      if (Math.cos(ang) <= 0) continue;
      if (Math.hypot(z - h.z, r * Math.sin(ang)) < h.dia / 2) r = Math.min(r, Math.max(h.dBottom / 2, 0.3));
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
    this.radialHoles = this.radialHoles.filter((h) => !this.keyways.some((k) => Math.abs(angDist(k.c, h.c)) < 1e-6 && h.z >= k.z0 - 1e-6 && h.z <= k.z1 + 1e-6));
    return this;
  }

  faceZ() { for (let i = 0; i < this.n; i++) if (this.r[i] > 0) return this.zAt(i); return 0; }
}

const angDist = (a, b) => { const d = ((a - b) % 360 + 540) % 360 - 180; return d; };

// run a generate() result up to move index `upto` (all when omitted)
export function simulate(result, program, upto) {
  const faceOp = program.ops.find((o) => o.op === 'face');
  const faceStock = faceOp ? Number(faceOp.p && faceOp.p.depth) || 1 : 0;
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
