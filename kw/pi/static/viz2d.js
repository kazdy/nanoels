// 2D section of the part, as the operator looks down on the lathe: chuck on the left, tailstock on the right, the tool on
// the operator's side, so BELOW the part. Only that half is drawn: the axis is near the top edge, everything else would repeat it. +r is drawn downwards; rectangles that start at the larger r get a negative height.
// Shows stock, material left after the simulated moves, tool path, the tool, DRO guide target and stops, and lets
// the operator drag contour points with a finger.

const COL = {
  bg: '#0D1117', grid: '#1B222C', axis: '#30363D', stock: '#2A313B', steel: ['#9AA6B2', '#5E6A76'], cut: '#3FB950',
  rapid: '#58A6FF', thread: '#D29922', live: '#BC8CFF', tool: '#F0F6FC', guide: '#D29922', stop: '#DA3633', jaw: '#3A4250',
  removed: 'rgba(63,185,80,0.10)', dim: '#8B949E', handle: '#1F6FEB',
};
const MAT_TINT = { brass: ['#E3C26B', '#9C7B2E'], bronze: ['#C9935A', '#7D5530'], alu: ['#C9D1D9', '#7D8590'], plastic: ['#E6E6E0', '#A0A098'], cast: ['#6E7681', '#3D444D'] };

export function tintFor(materialId) {
  if (/mosiadz|brass/.test(materialId)) return MAT_TINT.brass;
  if (/braz|bronze/.test(materialId)) return MAT_TINT.bronze;
  if (/pa\d|alu/.test(materialId)) return MAT_TINT.alu;
  if (/pom|pa6|plast/.test(materialId)) return MAT_TINT.plastic;
  if (/zeliwo|cast/.test(materialId)) return MAT_TINT.cast;
  return COL.steel;
}

export class Section2D {
  constructor(canvas, opts = {}) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.scene = {}; this.onChange = opts.onChange || null; this.editable = !!opts.editable;
    this.drag = null; this.sel = null; this.zoom = 1; this.pan = 0;
    this.resize();
    // a scene set while the view was hidden was fitted to a zero-size canvas: fit again once it has a size
    new ResizeObserver(() => { const hidden = this.w <= 10; this.resize(); if (hidden && this.w > 10) this.fit(); this.draw(); }).observe(canvas);
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
  }

  resize() {
    const r = this.cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    this.w = Math.max(10, r.width); this.h = Math.max(10, r.height);
    this.cv.width = this.w * dpr; this.cv.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  set(scene) { Object.assign(this.scene, scene); this.fit(); this.draw(); }

  fit() {
    const s = this.scene, st = s.stock || { d: 30, len: 60 }, pad = s.pad || 0;      // pad: covered at the bottom (buttons)
    const zFront = -(s.faceStock || 0) - 6, zBack = (st.len || 60) + 10, top = 30;
    const room = Math.max(8, st.d * 0.22);                                          // below the bar: jaw, tool, labels
    this.k = Math.min((this.w - 70) / (zBack - zFront), (this.h - top - pad - 8) / (st.d / 2 + room));
    // face (z=0) toward the right, chuck on the left; a short part stays in the middle with a short piece of the chuck
    const used = (zBack + 16 - zFront) * this.k;
    this.ox = this.w - Math.max(30, (this.w - used) / 2) - (0 - zFront) * this.k;
    this.oy = top + 0.3 * Math.max(0, this.h - top - pad - 8 - (st.d / 2 + room) * this.k);
  }
  X(z) { return this.ox - z * this.k; }
  Y(r) { return this.oy + r * this.k; }
  toZ(px) { return (this.ox - px) / this.k; }
  toR(py) { return (py - this.oy) / this.k; }

  draw() {
    this.half();
  }
  // everything is drawn as a full section, then the far half is covered: the part ends at its axis
  half() {
    const c = this.ctx;
    this.full();
    if (!this.scene.whole) {
      c.fillStyle = COL.bg; c.fillRect(0, 0, this.w, this.oy - 1);
      c.strokeStyle = COL.dim; c.lineWidth = 1.5; c.setLineDash([14, 5, 3, 5]); c.beginPath(); c.moveTo(0, this.oy - 0.5); c.lineTo(this.w, this.oy - 0.5); c.stroke(); c.setLineDash([]);
      c.fillStyle = COL.dim; c.font = '12px Inter, system-ui'; c.fillText(this.scene.label || 'axis', 10, this.oy - 9);
    }
  }
  full() {
    const c = this.ctx, s = this.scene, st = s.stock || { d: 30, len: 60 };
    c.fillStyle = COL.bg; c.fillRect(0, 0, this.w, this.h);
    // grid every 5 mm
    c.strokeStyle = COL.grid; c.lineWidth = 1;
    for (let z = -10; z <= st.len + 10; z += 5) { c.beginPath(); c.moveTo(this.X(z), 0); c.lineTo(this.X(z), this.h); c.stroke(); }
    for (let r = -st.d; r <= st.d; r += 5) { c.beginPath(); c.moveTo(0, this.Y(r)); c.lineTo(this.w, this.Y(r)); c.stroke(); }
    // chuck jaws (not on a plain DRO: there the bar is unknown)
    const jawZ = st.len + 1;
    if (s.bare) { c.strokeStyle = COL.dim; c.lineWidth = 1; c.setLineDash([12, 4, 2, 4]); c.beginPath(); c.moveTo(0, this.Y(0)); c.lineTo(this.w, this.Y(0)); c.moveTo(this.X(0), 0); c.lineTo(this.X(0), this.h); c.stroke(); c.setLineDash([]); } else {
    c.fillStyle = COL.jaw;
    c.fillRect(this.X(jawZ + 14), this.Y(st.d / 2 + 9), 14 * this.k, -9 * this.k);
    c.fillRect(this.X(jawZ + 14), this.Y(-st.d / 2), 14 * this.k, -9 * this.k);
    c.fillStyle = '#2A313B'; c.fillRect(Math.max(0, this.X(jawZ + 44)), 0, this.X(jawZ + 14) - Math.max(0, this.X(jawZ + 44)), this.Y(st.d / 2 + 12));
    // stock outline
    c.strokeStyle = COL.stock; c.setLineDash([4, 4]);
    c.strokeRect(this.X(st.len), this.Y(st.d / 2), st.len * this.k + (s.faceStock || 0) * this.k, -st.d * this.k);
    c.setLineDash([]);
    }
    // material
    const m = s.model;
    if (m) {
      const tint = s.tint || COL.steel;
      const g = c.createLinearGradient(0, this.Y(st.d / 2), 0, this.Y(-st.d / 2));
      g.addColorStop(0, tint[1]); g.addColorStop(0.3, tint[0]); g.addColorStop(0.55, tint[0]); g.addColorStop(1, tint[1]);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(this.X(m.zMin), this.Y(0));
      for (let i = 0; i < m.n; i += 2) c.lineTo(this.X(m.zAt(i)), this.Y(m.r[i]));
      for (let i = m.n - 1; i >= 0; i -= 2) c.lineTo(this.X(m.zAt(i)), this.Y(-m.r[i]));
      c.closePath(); c.fill();
      // removed material (between stock and part)
      c.fillStyle = COL.removed;
      c.beginPath();
      c.moveTo(this.X(-(s.faceStock || 0)), this.Y(st.d / 2));
      for (let i = 0; i < m.n; i += 2) { const z = m.zAt(i); if (z >= -(s.faceStock || 0) - 1e-6 && z <= st.len) c.lineTo(this.X(z), this.Y(m.r[i])); }
      c.lineTo(this.X(st.len), this.Y(st.d / 2)); c.closePath(); c.fill();
      // centre line
      c.strokeStyle = COL.axis; c.setLineDash([12, 4, 2, 4]);
      c.beginPath(); c.moveTo(0, this.Y(0)); c.lineTo(this.w, this.Y(0)); c.stroke(); c.setLineDash([]);
      // threads
      c.strokeStyle = COL.thread; c.lineWidth = 1.5;
      for (const t of m.threads) {
        const z0 = Math.min(t.zStart, t.zEnd), z1 = Math.max(t.zStart, t.zEnd), p = Math.max(0.5, t.pitch);
        for (const sgn of [1, -1]) {
          c.beginPath();
          for (let z = z0, k = 0; z <= z1 + 1e-6; z += p / 2, k++) c.lineTo(this.X(z), this.Y(sgn * (k % 2 ? t.dMinor : t.dMajor) / 2));
          c.stroke();
        }
      }
      // keyways and cross holes (section marks)
      c.fillStyle = 'rgba(188,140,255,0.35)';
      for (const k of m.keyways) c.fillRect(this.X(k.z1 + k.width / 2), this.Y(m.rAt((k.z0 + k.z1) / 2)), (k.z1 - k.z0 + k.width) * this.k, -(m.rAt((k.z0 + k.z1) / 2) - k.dBottom / 2) * this.k);
      for (const hh of m.radialHoles) c.fillRect(this.X(hh.z + hh.dia / 2), this.Y(m.rAt(hh.z)), hh.dia * this.k, -(m.rAt(hh.z) - Math.max(0, hh.dBottom / 2)) * this.k);
      for (const fh of m.faceHoles) c.fillRect(this.X(fh.depth), this.Y(fh.rad + fh.dia / 2), fh.depth * this.k, -fh.dia * this.k);
      if (m.flats) { const f = m.flats; c.strokeStyle = COL.live; c.setLineDash([3, 3]); c.strokeRect(this.X(f.z1), this.Y(f.af / 2), (f.z1 - f.z0) * this.k, -f.af * this.k); c.setLineDash([]); }
    }
    // tool path
    if (s.moves && s.showPath !== false) this.drawPath(s.moves, s.upto ?? s.moves.length);
    // editable contour
    if (s.points && this.editable) this.drawContour(s.points);
    // stops and guide (Z positions in machine sign are converted by the caller to z-from-face)
    if (s.stops) for (const zz of s.stops) { if (zz === null || zz === undefined) continue; c.strokeStyle = COL.stop; c.lineWidth = 2; c.beginPath(); c.moveTo(this.X(zz), 8); c.lineTo(this.X(zz), this.h - 8); c.stroke(); }
    if (s.marks) this.drawMarks(s.marks);
    if (s.guide) this.drawGuide(s.guide);
    if (s.tool) this.drawTool(s.tool);
  }

  drawPath(moves, upto) {
    const c = this.ctx;
    let prev = null;
    c.lineWidth = 1.4;
    for (let i = 0; i < Math.min(upto, moves.length); i++) {
      const m = moves[i];
      if (m.d === undefined) continue;
      if (prev) {
        c.strokeStyle = m.live ? COL.live : m.k === 'G0' ? COL.rapid : m.k === 'G32' ? COL.thread : COL.cut;
        c.globalAlpha = m.k === 'G0' ? 0.55 : 0.95;
        c.setLineDash(m.k === 'G0' ? [5, 5] : []);
        c.beginPath(); c.moveTo(this.X(prev.z), this.Y(prev.d / 2)); c.lineTo(this.X(m.z), this.Y(m.d / 2)); c.stroke();
      }
      prev = m;
    }
    c.globalAlpha = 1; c.setLineDash([]);
  }

  drawContour(pts) {
    const c = this.ctx;
    c.strokeStyle = '#F0F6FC'; c.lineWidth = 2;
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo : c.moveTo).call(c, this.X(p.z), this.Y(p.d / 2))); c.stroke();
    c.font = '600 15px Inter, system-ui'; c.textAlign = 'center';
    pts.forEach((p, i) => {
      const x = this.X(p.z), y = this.Y(p.d / 2), on = this.sel === i;
      c.fillStyle = on ? '#F0F6FC' : COL.handle;
      c.beginPath(); c.arc(x, y, on ? 13 : 10, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#0D1117'; c.lineWidth = 2; c.stroke();
      if (p.c || p.r) { c.fillStyle = COL.thread; c.fillText(p.c ? `C${p.c}` : `R${p.r}`, x, y - 20); }
      // diameter label for each step
      if (i < pts.length - 1 && Math.abs(pts[i + 1].d - p.d) < 1e-6 && pts[i + 1].z - p.z > 2) {
        const xm = (x + this.X(pts[i + 1].z)) / 2;
        c.fillStyle = '#C9D1D9'; c.fillText(`Ø${+p.d.toFixed(2)}`, xm, y + 24);
      }
    });
    if (this.drag !== null && this.sel !== null) {
      const p = pts[this.sel];
      c.fillStyle = '#F0F6FC'; c.textAlign = 'left';
      c.fillText(`Ø ${p.d.toFixed(2)}   Z ${p.z.toFixed(2)}`, this.X(p.z) + 18, this.Y(p.d / 2) + 32);
    }
    c.textAlign = 'left';
  }

  drawMarks(marks) {
    const c = this.ctx; c.font = '600 14px Inter, system-ui'; c.lineWidth = 2;
    for (const m of [...marks].sort((a, b) => a.on - b.on)) {
      const x = this.X(m.z), y = this.Y(m.d / 2);
      c.strokeStyle = m.on ? COL.guide : 'rgba(88,166,255,.75)'; c.beginPath(); c.arc(x, y, m.on ? 9 : 4, 0, Math.PI * 2); c.stroke();
      if (m.label) { c.fillStyle = m.on ? '#F2CC60' : '#8CB8F0'; c.fillText(m.label, x + 12, y + 18); }
    }
  }

  drawGuide(g) {
    const c = this.ctx;
    c.strokeStyle = COL.guide; c.lineWidth = 2; c.setLineDash([8, 6]);
    c.beginPath();
    if (g.axis === 'x') { c.moveTo(0, this.Y(g.d / 2)); c.lineTo(this.w, this.Y(g.d / 2)); }
    else { c.moveTo(this.X(g.z), 0); c.lineTo(this.X(g.z), this.h); }
    c.stroke(); c.setLineDash([]);
  }

  drawTool(t) {
    const c = this.ctx, x = this.X(t.z), y = this.Y(t.d / 2);
    if (t.cross) { c.strokeStyle = 'rgba(63,220,107,.55)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, this.h); c.moveTo(0, y); c.lineTo(this.w, y); c.stroke(); }
    if (t.live) {
      c.fillStyle = COL.live;
      if (t.live === 'axial') c.fillRect(x - 2, y - (t.td || 4) * this.k / 2, 40, (t.td || 4) * this.k);
      else c.fillRect(x - (t.td || 4) * this.k / 2, y, (t.td || 4) * this.k, 40);
      return;
    }
    // insert: 55° diamond tip pointing at the cut, shank towards the operator
    c.fillStyle = COL.tool; c.strokeStyle = '#0D1117'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 14, y + 26); c.lineTo(x + 30, y + 22); c.lineTo(x + 8, y + 4); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#6E7681'; c.fillRect(x + 12, y + 24, 22, 46);
  }

  // contour dragging
  hit(e) {
    const r = this.cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const pts = this.scene.points || [];
    let best = null, bd = 30;
    pts.forEach((p, i) => { const d = Math.hypot(this.X(p.z) - px, this.Y(p.d / 2) - py); if (d < bd) { bd = d; best = i; } });
    return { i: best, px, py };
  }
  down(e) {
    if (!this.editable || !this.scene.points) return;
    const h = this.hit(e);
    this.sel = h.i; this.drag = h.i;
    if (h.i !== null) this.cv.setPointerCapture(e.pointerId);
    if (this.onSelect) this.onSelect(h.i);
    this.draw();
  }
  move(e) {
    if (this.drag === null || this.drag === undefined) return;
    const r = this.cv.getBoundingClientRect(), pts = this.scene.points, i = this.drag;
    const snap = (v) => Math.round(v * 2) / 2;   // 0.5 mm while dragging; exact values with the number pad
    let z = snap(this.toZ(e.clientX - r.left)), d = snap(2 * this.toR(e.clientY - r.top));
    const st = this.scene.stock;
    const zLo = i > 0 ? pts[i - 1].z : 0, zHi = i < pts.length - 1 ? pts[i + 1].z : st.len;
    const dLo = i > 0 ? pts[i - 1].d : 0, dHi = i < pts.length - 1 ? pts[i + 1].d : st.d;
    if (i === 0) z = 0;
    pts[i] = { ...pts[i], z: Math.min(zHi, Math.max(zLo, z)), d: Math.min(Math.min(dHi, st.d), Math.max(dLo, d, 0)) };
    if (this.onChange) this.onChange(pts, true);
    this.draw();
  }
  up() { if (this.drag !== null && this.onChange) this.onChange(this.scene.points, false); this.drag = null; this.draw(); }
}
