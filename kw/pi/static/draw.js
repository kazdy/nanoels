// Drawing engine of the big screen: the part to scale, as the operator sees it from above. Chuck on the left, axis near the top,
// only the operator's half of the part, the tool below it. Shaded steel for what stays, hatched section for what will be cut,
// real threads, pass lines, finish band, scales on the edges and sizes that can be tapped. It only draws: fingers are in editor/gestures.js, which
// asks tagAt(x, y) and moves the picture with zoomBy() / panBy() / whole().
//
//   const v = new PartView(canvas);
//   v.set(scene)      merges the given fields into the scene and draws on the next frame (null removes a field)
//   v.resize()        only needed when the canvas was hidden; a ResizeObserver does the rest
//
// Scene (all optional, mm; r = radius, z = from the face, positive to the chuck):
//   bar:{d,len,bore,z0}          z0 = raw face (negative when there is stock in front of the finished face)
//   model                        what is left now: anything with rAt(z), optional boreAt(z) and rev (bump it after a change)
//   final:[{z,r}..]              finished outside contour, finalIn:[{z,r}..] finished bore
//   threads:[{z0,z1,d,root,pitch,starts,inside,left,depth(0..1)}], holes (from a StockModel: faceHoles, radialHoles, keyways, flats are taken from model)
//   chuck:{jawZ} | null          jawZ missing = the place is not known: a break line is drawn in the bar; open: no chuck limit is set, yellow jaws
//   noChuck                      the sign beside them that says it; a tap on it or on the jaws is the tag 'stick', like the length out of the chuck
//   tailstock:{kind,d,len,out,z} z = where its tip is (0 = touching the face)
//   tool:{x,z,shape:tool,live:'axial'|'radial'|'angle',ang,feed:[dz,dx],at}    x = radius (sign ignored); at = displayed Z when the shape is drawn
//                                beside it (a blade is drawn at z = Z - width, because Z is its chuck-side edge)
//   path:[{x0,z0,x1,z1,kind:'rapid'|'cut'|'thread',pass}], pass: current one, upto: index of the current segment
//   finish: mm of the last pass, section:true = always a section view, tint: '#rrggbb' of the material
//   dims:[{id,type:'dia'|'z'|'len'|'angle',z|z0,z1,r,label,value,state:'set'|'ask'|'empty'|'read',lock}]
//   ghost:{x,z,shape,from:{x,z}} a see-through tool where to drive, with a blue arrow from the tool (x = radius, z = tip)
//   guide:{x,z}                  target of "go to", marks:[{z,r,label,on}], rays:[{r}|{z}, label] thin dashed lines
//   limits:{chuck,tail,xout,ok}  the tool may not go behind chuck (z), beyond tail (z) or outside xout (r): red hatched zones; ok:false = not confirmed
//   room:{z0,z1,r}               this much must be visible (z0 right, z1 left), zeroMark, scales, title, time, view:'side'|'3d'
//   front:true                   the contour, the points and their names stay above the tool, which turns see-through
//   signs:[{z,r,text,span}]      what holds a line of the shape: ═ ⊥ 45°; bad:[{segs,at,open}] the faults of the shape (scene.js badOf)
//   helpers:[{id,z|r,label,on}]  helper lines: they cut nothing, a chip with the size and ✕ on each
//   lit:{z0,z1,d0,d1,kind,read}  the chosen section or stretch with its sizes on it, edge:{z,r,lo} the chosen edge, hot:{pts,label,stop} what a finger holds
//   scale: px per mm             fixed scale around the tool instead of the whole part; pad: px kept free at the bottom (buttons)
//   axes:true ticks on the centre line and at Z 0, cross:true points as crosshairs, over:true red where less is left than the line
import { drawTool, toolShape } from './tooldraw.js';
import { angledHoles } from './angle2d.js';

const PALS = {
  dark: { bg: '#101418', grid: 'rgba(150,175,200,.07)', line: '#4A5563', lab: '#ADB6C6', txt: '#F7FBFF', touch: '#293442', touchLine: '#3E4C5E', ask: '#52AEFF', askbg: '#103052', act: '#1065E7',
    steel: ['#A4CCF0', '#CBE5FB', '#7FB2E5', '#4B7BAA', '#24415E'], sec: '#5E93C6', hatch: 'rgba(214,234,252,.42)', cut: '#33526E', cutHatch: 'rgba(168,205,238,.55)', edge: 'rgba(8,16,26,.8)', rim: '#D9ECFC',
    contour: '#FFD35C', finish: '#58E0A0', rapid: '#E5534B', path: '#FFD35C', thread: '#FFD35C', axis: '#8FA3B8', chuck: ['#6A7480', '#A4AFBB', '#4D5661', '#2A3038'], jaw: ['#8C97A3', '#C5CED7', '#5C6672'], warn: '#F7AE18', go: '#3FC172' },
  light: { bg: '#F7FBFF', grid: 'rgba(40,70,100,.10)', line: '#8C96A5', lab: '#42515A', txt: '#080C10', touch: '#FFFFFF', touchLine: '#8C96A5', ask: '#1059CE', askbg: '#CEE3FF', act: '#1059CE',
    steel: ['#8FBDE6', '#BFDDF7', '#6FA5DA', '#4576A8', '#2B4D70'], sec: '#7DB0E0', hatch: 'rgba(255,255,255,.65)', cut: '#C9DFF3', cutHatch: 'rgba(60,110,160,.6)', edge: 'rgba(10,25,40,.8)', rim: '#1D3550',
    contour: '#C98A00', finish: '#1FA96A', rapid: '#D0342C', path: '#B57900', thread: '#B57900', axis: '#4C6076', chuck: ['#8E99A5', '#C6CFD8', '#6B7581', '#4A535E'], jaw: ['#A9B4BF', '#DDE4EA', '#7B8692'], warn: '#B26B00', go: '#18713A' },
};
export const drawPalette = () => PALS[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'];
const FONT = '"Roboto Condensed", system-ui, sans-serif';
const TAG = { h: 66, pad: 14, lab: 20, val: 38, gap: 10 }, SCALE_B = 28, SCALE_R = 46;
const nice = (mm) => { for (const s of [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100]) if (s >= mm) return s; return 200; };
let ids = 0; const refs = new WeakMap();
const sig = (v) => { if (v === null || typeof v !== 'object') return String(v); if (Array.isArray(v) && v.length <= 60) return JSON.stringify(v); if (!Array.isArray(v) && !v.rAt) return JSON.stringify(v); if (!refs.has(v)) refs.set(v, ++ids); return `#${refs.get(v)}:${v.length ?? v.rev ?? v.applied ?? 0}`; };
const STATIC = ['bar', 'final', 'finalIn', 'threads', 'chuck', 'tailstock', 'path', 'finish', 'section', 'tint', 'scales', 'zeroMark', 'room', 'lens', 'rays', 'limits', 'scale', 'axes', 'pad', 'over'];

// radius of a contour [{z,r}] at z; before its first point 0 (cut away), after the last one Infinity (not touched)
export function contourAt(P, z, out = Infinity) {
  if (!P || !P.length) return out;
  if (z < P[0].z - 1e-9) return 0;
  for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if (z <= b.z + 1e-9 && b.z - a.z > 1e-9) return a.r + (b.r - a.r) * Math.max(0, z - a.z) / (b.z - a.z); }
  return out;
}

export class PartView {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.free = null; this.still = false;      // free = { k, ox, oy } while the operator has zoomed, still = a finger moves something: the picture stands still under it
    this.s = {}; this.tags = []; this.base = document.createElement('canvas'); this.k = 5; this.ox = 0; this.oy = 60; this.w = 0; this.h = 0;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    if (document.fonts) document.fonts.load(`600 20px ${FONT}`).then(() => this.touch()).catch(() => {});
  }
  set(scene) {
    if (scene) Object.assign(this.s, scene);
    if (this.s.view === '3d') this.ensure3d(); else if (this.m3) this.m3box.style.display = 'none';
    this.ask(); return this;
  }
  clear() { this.s = {}; this.free = null; return this; }
  touch() { this.key = ''; this.ask(); }
  ask() {                                                      // one drawing per frame; the timer helps when the browser holds frames back
    if (this.raf) return; const go = () => { cancelAnimationFrame(this.raf); clearTimeout(this.slow); this.raf = 0; this.draw(); };
    this.raf = requestAnimationFrame(go); this.slow = setTimeout(go, 90);
  }
  resize() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight, dpr = Math.max(1, Math.min(2, globalThis.devicePixelRatio || 1));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    if (w > 10 && h > 10) for (const c of [this.cv, this.base]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    this.key = ''; this.draw();                                  // at once: a new size has emptied the canvas
  }
  X(z) { return this.ox - z * this.k; }
  Y(r) { return this.oy + r * this.k; }
  toZ(x) { return (this.ox - x) / this.k; }
  toR(y) { return (y - this.oy) / this.k; }

  // ---------------------------------------------------------------- layout: scale and origin
  layout() {
    if (this.still && this.k0) return; this.k0 = true; this.place(); this.fitK = this.k; if (this.free) Object.assign(this, this.free);
  }
  // The break line in the bar says "a piece is left out here": right of it the scale is true, left of it is not. So the tool never goes over it: the break and the jaws stay
  // in front of the tool (in steps of 10 mm, the picture does not run with it), up to the true place of the jaws when the chuck limit is known.
  reachOf(s) { const t = s.tool; return s.chuck && t && !s.noTool && Number.isFinite(t.z) ? Math.max(0, Math.ceil((t.z + 4) / 10) * 10) : 0; }
  place() {
    const s = this.s, dims = s.dims || [], bar = s.bar || {}, zs = [], rs = [(bar.d || 0) / 2];
    for (const P of [s.final, s.finalIn, s.plan && s.plan.outline]) for (const p of P || []) { zs.push(p.z); rs.push(p.r); }
    for (const d of dims) { for (const z of [d.z, d.z0, d.z1]) if (Number.isFinite(z) && d.state !== 'ask') zs.push(z); if (Number.isFinite(d.r) && d.state !== 'ask') rs.push(d.r); }
    for (const t of s.threads || []) zs.push(t.z0, t.z1);
    zs.push(bar.z0 ?? 0);
    // The part decides the picture: the room kept for a tool (or for the bar) may add a margin, never more. A tool that stands far away does not shrink the part
    // to a strip, it is an arrow at the edge with its distance (drawToolAt)
    const room = s.room || {}, solid = !!((s.plan && s.plan.outline && s.plan.outline.length) || (s.final && s.final.length) || (s.finalIn && s.finalIn.length) || (s.marks && s.marks.length) || s.model), cz1 = Math.max(6, ...zs), cz0 = Math.min(0, ...zs), cR = Math.max(4, ...rs), span = cz1 - cz0, wide = solid ? Math.max(10, 0.35 * span) : Infinity;
    this.core = { z0: cz0, z1: cz1, r: cR };
    if (room.r) rs.push(solid ? Math.min(room.r, cR + Math.max(6, 0.35 * cR)) : room.r);
    let work = Math.max(6, ...zs, Math.min(room.z1 ?? 0, cz1 + wide)), right = Math.min(0, ...zs, Math.max(room.z0 ?? 0, cz0 - wide)), R = Math.max(4, ...rs);
    const dia = dims.some((d) => d.type === 'dia' || d.type === 'angle'), bot = dims.some((d) => d.type === 'z' || d.type === 'len');
    this.topBand = dia ? TAG.h + 12 : s.title ? 40 : 14; this.botBand = (s.scales === false ? 6 : SCALE_B) + (bot ? TAG.h + 26 : 6) + (s.pad || 0);
    this.right = s.scales === false ? 8 : SCALE_R;
    const oy = this.topBand + 16, H = this.h - oy - this.botBand, W = this.w - this.right, jawZ = s.chuck && Number.isFinite(s.chuck.jawZ) ? s.chuck.jawZ : null;
    const reach = this.reach = this.reachOf(s); if (reach > work - 3) work = Math.max(work, jawZ === null ? reach : Math.min(reach, Math.max(jawZ, s.tool.z)));
    const chuckPx = s.chuck === null || s.chuck === undefined ? 14 : Math.min(116, W * 0.15);
    const toolPx = s.noTool ? 26 : Math.min(110, H * 0.3);
    let z1 = work + (jawZ === null ? 3 : 0), broken = s.chuck && jawZ === null;
    if (jawZ !== null) { if (jawZ - work > 0.6 * (work - right) + 14) broken = true; else z1 = Math.max(work, jawZ); }
    const z0 = right - (s.noTool ? 4 : 0);
    const rightPx = s.noTool ? 18 : Math.min(120, W * 0.15);
    const k = Math.max(0.2, Math.min((W - chuckPx - rightPx) / Math.max(4, z1 - z0), (H - toolPx) / R, 26));
    if (s.scale) {                                                // fixed scale: the picture moves when the tool comes near its edge
      const t = s.tool || { x: 0, z: 0 }, r = Math.abs(t.x), n = this.near = { z: t.z, r }; Object.assign(this, { k: s.scale, z1, broken: !!broken, jawZ, R, work });
      this.ox = Math.round(W / 2 + n.z * this.k); this.oy = Math.round(Math.min(oy, this.topBand + H * 0.45 - n.r * this.k)); return;
    }
    const used = (z1 - z0) * k + chuckPx + rightPx, spare = Math.max(0, W - used);
    this.k = k; this.oy = Math.round(oy); this.ox = Math.round(W - rightPx - spare * 0.4 + z0 * k); this.z1 = z1; this.broken = !!broken; this.jawZ = jawZ; this.R = R; this.work = work;
  }

  // ---------------------------------------------------------------- frame
  draw() {
    if (this.w < 10 || this.h < 10) return;
    const s = this.s, P = this.P = drawPalette(), t0 = performance.now();
    if (s.view === '3d' && this.m3 && this.m3.ok) { this.draw3d(); return; }
    if (s.scale && s.tool && this.near && !this.free) { const x = this.X(s.tool.z), y = this.Y(Math.abs(s.tool.x)), W = this.w - this.right, H = this.h - this.botBand; if (x < W * 0.16 || x > W * 0.84 || y > H * 0.88 || (y < H * 0.12 && this.oy < 0)) this.key = ''; }
    if (this.reach !== this.reachOf(s) && !this.still) this.key = '';
    const rev = s.model ? sig(s.model) : '', key = STATIC.map((f) => sig(s[f])).join('|') + `|${this.dims4()}|${this.w}x${this.h}@${this.dpr}|${P === PALS.light}|${s.pass ?? ''}|${this.corner || 0}`;
    if (key !== this.key || (rev !== this.rev && t0 - (this.baseAt || 0) > 70)) {
      this.layout(); if (![this.k, this.ox, this.oy].every(Number.isFinite) || this.k <= 0) { console.error('PartView: the scene has a number that is not one', JSON.stringify({ k: this.k, ox: this.ox, bar: s.bar, room: s.room, dims: s.dims, final: s.final, threads: s.threads })); return; }
      this.key = key; this.rev = rev; this.baseAt = t0; this.renderBase();
    } else if (rev !== this.rev) { clearTimeout(this.late); this.late = setTimeout(() => this.ask(), 80); }
    const c = this.ctx; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.base, 0, 0); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (s.plan) this.drawPlan(c, s.plan);
    if (s.lit) this.drawLit(c, s.lit);
    if (s.guide) this.drawGuide(c, s.guide);
    this.badge = null; this.badgeBox = null; if (s.ghost) this.drawGhost(c, s.ghost); if (s.tool) this.drawToolAt(c, s.tool);
    if (s.front && s.final && s.final.length) this.contour(c, s.final);
    if (s.stairs) for (const q of s.stairs) this.drawStairs(c, q);
    if (s.bad) this.drawBad(c, s.bad); if (s.edge) this.drawEdge(c, s.edge);
    this.lines = []; this.drawDims(c, s.dims || []); if (s.helpers) this.drawHelpers(c, s.helpers); if (s.lit) this.drawLitSizes(c); if (s.stick) this.drawStick(c, s.stick);
    if (s.signs) this.drawSigns(c, s.signs);
    if (s.hot) this.drawHot(c, s.hot);
    if (s.marks) this.drawMarks(c, s.marks); if (s.lit) this.sayAngle(c); if (s.noChuck && !s.stick) this.drawNoChuck(c);      // last: it takes only the room that is left
    if (this.badge) this.drawBadge(c);
    this.drawTitle(c);
    this.ms = performance.now() - t0;
  }
  // sizes that change the scale (a live "asked" size does not)
  dims4() { return (this.s.dims || []).map((d) => (d.state === 'ask' ? `${d.type}?` : `${d.type}${d.z ?? ''},${d.z0 ?? ''},${d.z1 ?? ''},${d.r ?? ''}`)).join(';'); }

  renderBase() {
    const c = this.bc = this.base.getContext('2d'), P = this.P, s = this.s;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.fillStyle = P.bg; c.fillRect(0, 0, this.w, this.h);
    this.makeInk();
    const W = this.w - this.right, H = this.h - (s.scales === false ? 0 : SCALE_B);
    c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
    if (s.scales !== false) this.grid(c, W, H);
    if (s.chuck) this.drawChuck(c);
    this.material(c);
    if (s.tailstock && s.tailstock.kind && s.tailstock.kind !== 'empty') { c.save(); c.beginPath(); c.rect(0, this.oy, W, H); c.clip(); drawTool(c, { slot: 'tail', ...s.tailstock }, this.k, this.X(s.tailstock.z ?? 0), this.oy, { section: true }); c.restore(); }
    if (s.path) this.drawPath(c, s.path);
    if (s.rays) this.drawRays(c, s.rays, W, H);
    this.axis(c, W);
    if (s.limits) this.zones(c, s.limits, W, H);
    this.lens(c);
    c.restore();
    if (s.scales !== false) this.scalesOn(c, W, H);
    if (s.zeroMark !== false) this.zero(c);
  }

  makeInk() {
    const P = this.P, key = `${P === PALS.light}${this.dpr}${this.s.tint || ''}`; if (this.inkKey === key) return; this.inkKey = key;
    const mk = (w, h) => { const q = document.createElement('canvas'); q.width = w; q.height = h; return q; };
    // steel of a cylinder from the axis (0) to its edge (1)
    const col = mk(1, 256), g = col.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256), st = this.s.tint ? tinted(this.s.tint) : P.steel;
    [0, 0.2, 0.48, 0.82, 1].forEach((p, i) => gr.addColorStop(p, st[i])); g.fillStyle = gr; g.fillRect(0, 0, 1, 256); this.steel = col;
    // hollow: the far wall of a bore
    const cv = mk(1, 256), g2 = cv.getContext('2d'), gh = g2.createLinearGradient(0, 0, 0, 256); gh.addColorStop(0, '#4C6E8F'); gh.addColorStop(0.55, '#34526E'); gh.addColorStop(1, '#1A2C3E'); g2.fillStyle = gh; g2.fillRect(0, 0, 1, 256); this.hollow = cv;
    const red = this.P === PALS.light ? 'rgba(189,36,41,.75)' : 'rgba(255,92,84,.72)', amb = this.P === PALS.light ? 'rgba(178,107,0,.8)' : 'rgba(247,174,24,.65)';
    const hatch = (color, step, lw) => { const n = Math.round(step * this.dpr), q = mk(n, n), a = q.getContext('2d'); a.strokeStyle = color; a.lineWidth = lw * this.dpr; a.beginPath(); for (const o of [-n, 0, n]) { a.moveTo(o - 2, n + 2); a.lineTo(o + n + 2, -2); } a.stroke(); const p = this.bc.createPattern(q, 'repeat'); p.setTransform(new DOMMatrix().scale(1 / this.dpr)); return p; };
    this.hatchSec = hatch(P.hatch, 13, 1.3); this.hatchCut = hatch(P.cutHatch, 9, 1.1); this.hatchRed = hatch(red, 14, 3.4); this.hatchAmb = hatch(amb, 14, 3.4);
  }

  // ---------------------------------------------------------------- material, column by column at device resolution
  rNow(z) { const m = this.s.model, b = this.s.bar || { d: 0 }, z0 = b.z0 ?? 0; if (m) return m.rAt(Math.max(m.zMin ?? -1e9, Math.min(z, (m.len ?? 1e9) - 0.1))); return z >= z0 - 1e-9 ? (b.d || 0) / 2 : 0; }
  bNow(z) { const m = this.s.model, b = this.s.bar || {}; if (m && m.boreAt) return m.boreAt(z); return z >= (b.z0 ?? 0) && (b.boreLen === undefined || z <= b.boreLen) ? (b.bore || 0) / 2 : 0; }
  material(c, xa = 0, xb = this.w - this.right) {
    const s = this.s, P = this.P, dpr = this.dpr, k = this.k, oy = this.oy; if (!s.bar && !s.model) return;
    const fin = s.final && s.final.length ? s.final : null, fIn = s.finalIn && s.finalIn.length ? s.finalIn : null, band = Math.max(s.finish || 0, s.finish > 0 ? 4 / k : 0);
    const cutK = s.showCut !== false;
    const cols = []; let last = null, anyBore = !!s.section;
    for (let i = Math.max(0, Math.floor(xa * dpr)); i < Math.min(xb, this.w - this.right) * dpr; i++) {
      const z = this.toZ((i + 0.5) / dpr), ro = this.rNow(z), ri = Math.min(ro, this.bNow(z));
      let fo = fin ? contourAt(fin, z) : Infinity, fi = fIn ? (z < fIn[0].z ? 0 : Math.max(0, contourAt(fIn, z, 0))) : 0, bo = fo, bi = fi;
      if (band && fin) for (const dz of [-band, -band / 2, band / 2, band]) bo = Math.max(bo, contourAt(fin, z + dz)); if (band && fin && Number.isFinite(fo)) bo += band;
      if (band && fIn && fi > 0) { bi = fi; for (const dz of [-band, band]) bi = Math.min(bi, contourAt(fIn, z + dz, 0)); bi = Math.max(0, bi - band); }
      if (fi > 0 || ri > 0) anyBore = true;
      const v = [ro, ri, fo, fi, bo, bi];
      if (last && v.every((q, n) => q === last.v[n] || Math.abs(q - last.v[n]) < 1e-4)) last.b = i + 1; else cols.push(last = { a: i, b: i + 1, v });
    }
    // a small centre hole in a solid part is shown where it is; the rest stays a shaft. A real bore turns the whole picture into a section.
    let deep = 0, wide = 0; for (const q of cols) if (q.v[1] > 0 || q.v[3] > 0) { deep = Math.max(deep, this.toZ(q.a / dpr)); wide = Math.max(wide, q.v[1], q.v[3]); } const local = !s.section && anyBore && deep < 14 && wide < 6; if (local) anyBore = false;
    const box = (q, r0, r1) => { if (r1 - r0 < 1e-4) return; c.fillRect(q.a / dpr, oy + r0 * k, (q.b - q.a) / dpr, (r1 - r0) * k); };
    for (const q of cols) {
      const [ro, ri, fo, fi, bo, bi] = q.v, so = Math.min(ro, fo), si = Math.min(so, Math.max(ri, fi)), x = q.a / dpr, w = (q.b - q.a) / dpr;
      if (ro <= 0) continue;
      if (anyBore || (local && (ri > 0 || fi > 0))) {
        if (ri > 0) c.drawImage(this.hollow, 0, 0, 1, 256, x, oy, w, ri * k);
        c.fillStyle = P.sec; box(q, si, so); c.fillStyle = this.hatchSec; box(q, si, so);
      } else if (so > 0) c.drawImage(this.steel, 0, 0, 1, 256, x, oy, w, so * k);
      if (cutK && ro > fo) { c.fillStyle = P.cut; box(q, fo, ro); c.fillStyle = this.hatchCut; box(q, fo, ro); if (bo > fo) { c.fillStyle = P.finish; c.globalAlpha = 0.85; box(q, fo, Math.min(ro, bo)); c.globalAlpha = 1; } }
      if (cutK && fi > ri) { const top = Math.min(fi, ro); c.fillStyle = P.cut; box(q, ri, top); c.fillStyle = this.hatchCut; box(q, ri, top); if (bi < fi) { c.fillStyle = P.finish; c.globalAlpha = 0.85; box(q, Math.max(ri, bi), top); c.globalAlpha = 1; } }
    }
    this.cols = cols;
    // outlines
    const line = (get, color, lw) => {
      c.beginPath(); let open = false, prev = 0;
      for (const q of cols) { const r = get(q.v); if (r <= 0 || !Number.isFinite(r)) { if (open && prev) c.lineTo(q.a / dpr, oy); open = false; prev = 0; continue; } const y = oy + r * k; if (!open) { c.moveTo(q.a / dpr, y); open = true; } else c.lineTo(q.a / dpr, y); c.lineTo(q.b / dpr, y); prev = r; }
      if (open && cols.length) c.lineTo(cols[cols.length - 1].b / dpr, oy);
      c.strokeStyle = color; c.lineWidth = lw; c.lineJoin = 'round'; c.stroke();
    };
    if (s.over && fin) {                                       // cut too deep: red, at least 3 px
      c.fillStyle = '#FF5C54'; for (const q of cols) { const z = this.toZ((q.a + q.b) / 2 / dpr); if (z < ((s.bar && s.bar.z0) ?? 0)) continue; const f = Math.min(q.v[2], contourAt(fin, z - 0.12), contourAt(fin, z + 0.12)); if (Number.isFinite(f) && q.v[0] < f - 0.008) c.fillRect(q.a / dpr, oy + q.v[0] * k, (q.b - q.a) / dpr, Math.max(3, (f - q.v[0]) * k)); }
    }
    this.shoulders = [];
    if (!anyBore) {                                            // edges across the part: a line only at a real shoulder (the Ø jumps at one Z), never where a slope meets a cylinder
      c.fillStyle = P.edge; let p = null; const at = (z) => Math.min(this.rNow(z), fin ? contourAt(fin, z) : Infinity), DZ = 0.05, half = 1.5 / (k * dpr) + DZ;
      // a shoulder: the Ø changes within 0.2 mm of Z and hardly at all beside it. A slope, however steep, goes on beside it
      const step = (a, b) => Math.abs(at(b) - at(a)), jumps = (zb) => { for (let z = zb - half; z <= zb + half; z += DZ) { const m = step(z - 0.1, z + 0.1); if (m > 0.05 && m > 3 * Math.max(step(z - 0.3, z - 0.1), step(z + 0.1, z + 0.3))) return true; } return false; };
      for (const q of cols) {
        const r = Math.min(q.v[0], q.v[2]);
        if (p && Math.abs(r - p.r) > 0.02) { const zb = this.toZ(q.a / dpr); if (jumps(zb)) { const h = Math.max(r, p.r) * k; if (h > 0 && Math.min(r, p.r) > 0) { this.shoulders.push({ z: zb, r0: p.r, r1: r }); c.globalAlpha = 0.55; c.fillRect(q.a / dpr - 0.6, oy, 1.2, h); c.globalAlpha = 0.18; c.fillRect(q.a / dpr + (r > p.r ? -7 : 0), oy, 7, Math.min(r, p.r) * k); c.globalAlpha = 1; } } }
        p = { r };
      }
    }
    for (const t of s.threads || []) this.thread(c, t, anyBore);
    line((v) => v[0], P.rim, 1.4);
    if (anyBore || local) line((v) => (v[1] > 0 ? v[1] : 0), P.rim, 1.2);
    if (fin && cutK) this.contour(c, fin);
    if (fIn && cutK) this.contour(c, fIn);
    this.features(c);
  }
  contour(c, pts) {
    const P = this.P, b = pts[pts.length - 1], over = this.rNow(b.z + 0.2);
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(this.X(p.z), this.Y(p.r)) : c.moveTo(this.X(p.z), this.Y(p.r))));
    if (pts === this.s.final && Number.isFinite(over) && over > b.r + 1e-3) c.lineTo(this.X(b.z), this.Y(over));
    if (pts === this.s.finalIn) c.lineTo(this.X(b.z), this.Y(Math.min(b.r, this.bNow(b.z + 0.2))));
    c.strokeStyle = P.contour; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
  }
  // work of the live tool that a StockModel knows about
  features(c) {
    const m = this.s.model; if (!m) return;
    const dark = 'rgba(12,20,30,.62)', r = (z) => m.rAt(z); c.fillStyle = dark; c.strokeStyle = this.P.rim; c.lineWidth = 1.2;
    const box = (z0, z1, r0, r1) => { const x = this.X(Math.max(z0, z1)), w = Math.abs(z1 - z0) * this.k; c.fillRect(x, this.Y(r0), w, (r1 - r0) * this.k); c.strokeRect(x, this.Y(r0), w, (r1 - r0) * this.k); };
    for (const q of m.keyways || []) box(q.z0 - q.width / 2, q.z1 + q.width / 2, q.dBottom / 2, r((q.z0 + q.z1) / 2));
    for (const h of m.radialHoles || []) box(h.z - h.dia / 2, h.z + h.dia / 2, Math.max(0, h.dBottom / 2), r(h.z));
    for (const h of m.faceHoles || []) box(0, h.depth, Math.max(0, h.rad - h.dia / 2), h.rad + h.dia / 2);
    angledHoles(this, c);
    if (m.flats) { const f = m.flats, x = this.X(f.z1), w = (f.z1 - f.z0) * this.k; c.fillStyle = 'rgba(203,229,251,.30)'; c.fillRect(x, this.oy, w, f.af / 2 * this.k); c.strokeRect(x, this.oy, w, f.af / 2 * this.k); }
  }

  // a thread with real flanks: crests and roots are helix lines between the axis and the silhouette
  thread(c, t, sec) {
    const P = this.P, k = this.k, oy = this.oy, z0 = Math.min(t.z0, t.z1), z1 = Math.max(t.z0, t.z1), pk = t.pitch * k, dep = t.depth === undefined ? 1 : Math.max(0, Math.min(1, t.depth));
    const R = t.d / 2, root = t.inside ? (t.root ?? t.d - 1.0825 * t.pitch) / 2 : R - (R - (t.root ?? t.d - 1.2269 * t.pitch) / 2) * dep;
    const x0 = this.X(z1), x1 = this.X(z0); if (x1 - x0 < 2 || pk <= 0) return;
    const step = pk < 4 ? Math.ceil(4 / pk) : 1, p = pk * step, dir = (t.left ? -1 : 1) * (t.starts || 1);
    c.save();
    if (t.inside) {                                            // nut: teeth cut into the wall of the bore, helix on the far wall
      const rr = root, RR = root + (R - root) * dep;
      c.beginPath(); c.rect(x0, oy, x1 - x0, RR * k + 2); c.clip();
      c.fillStyle = '#26405A'; c.beginPath();
      for (let x = x1 + p; x > x0 - p; x -= p) { c.moveTo(x, oy + rr * k); c.lineTo(x - p / 2, oy + RR * k); c.lineTo(x - p, oy + rr * k); } c.fill();
      c.strokeStyle = P.rim; c.lineWidth = 1.3; c.beginPath(); c.moveTo(x1, oy + rr * k); for (let x = x1; x > x0 - p; x -= p) { c.lineTo(x - p / 2, oy + RR * k); c.lineTo(x - p, oy + rr * k); } c.stroke();
      c.strokeStyle = 'rgba(200,225,248,.35)'; c.lineWidth = Math.max(1, p * 0.12);
      for (let x = x1 + p; x > x0 - p; x -= p) { c.beginPath(); for (let a = 0; a <= 90; a += 15) c.lineTo(x + dir * p * a / 360, oy + rr * k * Math.sin(a * Math.PI / 180)); c.stroke(); }
      c.restore(); return;
    }
    if (dep <= 0) { c.restore(); return; }
    c.beginPath(); c.rect(x0, oy - 1, x1 - x0, R * k + 3); c.clip();
    if (sec) {
      c.fillStyle = P.bg; c.beginPath(); for (let x = x1 + p / 2; x > x0 - p; x -= p) { c.moveTo(x, oy + R * k + 2); c.lineTo(x - p / 2, oy + root * k); c.lineTo(x - p, oy + R * k + 2); } c.fill(); c.restore(); return;
    }
    c.fillStyle = P.bg; c.fillRect(x0, oy + root * k, x1 - x0, (R - root) * k + 3);
    c.drawImage(this.steel, 0, 0, 1, 256, x0, oy, x1 - x0, root * k);
    const crest = p * 0.11, A = []; for (let a = 0; a <= 90; a += 10) A.push([dir * p * a / 360, Math.sin(a * Math.PI / 180)]);
    const strip = (dxa, ra, dxb, rb, x, col) => { c.beginPath(); for (const [sx, sy] of A) c.lineTo(x + dxa + sx, oy + ra * k * sy); for (let i = A.length - 1; i >= 0; i--) c.lineTo(x + dxb + A[i][0], oy + rb * k * A[i][1]); c.closePath(); c.fillStyle = col; c.fill(); };
    const S = this.s.tint ? tinted(this.s.tint) : P.steel;
    for (let x = x1 + 2 * p; x > x0 - 2 * p; x -= p) { strip(-crest, R, -p / 2, root, x, S[3]); strip(crest, R, p / 2, root, x, S[1]); strip(-crest, R, crest, R, x, S[0]); }
    const g = c.createLinearGradient(0, oy, 0, oy + R * k); g.addColorStop(0, 'rgba(8,20,34,.10)'); g.addColorStop(0.22, 'rgba(255,255,255,.16)'); g.addColorStop(0.5, 'rgba(8,20,34,.12)'); g.addColorStop(1, 'rgba(6,14,24,.62)');
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(x0, oy, x1 - x0, R * k);
    c.globalCompositeOperation = 'source-over';
    // silhouette
    c.strokeStyle = P.rim; c.lineWidth = 1.3; c.lineJoin = 'round'; c.beginPath(); const sx = dir * p / 4;
    for (let x = x1 + 2 * p; x > x0 - 2 * p; x -= p) { c.lineTo(x + crest + sx, oy + R * k); c.lineTo(x - crest + sx, oy + R * k); c.lineTo(x - p / 2 + sx, oy + root * k); } c.stroke();
    c.restore();
    c.fillStyle = P.edge; c.globalAlpha = 0.5; c.fillRect(x0 - 0.6, oy, 1.2, R * k); c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- chuck, axis, scales, workpiece zero
  drawChuck(c) {
    const P = this.P, r = (this.s.bar && this.s.bar.d / 2) || 10, x = this.broken || this.jawZ === null ? this.X(this.z1) - 34 : this.X(this.jawZ);
    const k = this.broken || this.jawZ === null ? Math.max(3, Math.min(5.5, this.k)) : this.k, yb = this.Y(r), oy = this.oy;
    const box = (x0, y0, x1, y1, col, vert) => { const g = vert ? c.createLinearGradient(x0, 0, x1, 0) : c.createLinearGradient(0, y0, 0, y1), n = col.length - 1; col.forEach((q, i) => g.addColorStop(i / n, q)); c.fillStyle = g; c.fillRect(x0, y0, x1 - x0, y1 - y0); c.strokeStyle = P.edge; c.lineWidth = 1.2; c.strokeRect(x0, y0, x1 - x0, y1 - y0); };
    const jl = 26 * k, body = x - jl;
    box(-2, oy, body, Math.min(this.h, Math.max(oy + 62 * k, yb + 22 * k)), P.chuck);
    c.fillStyle = 'rgba(255,255,255,.10)'; c.fillRect(body - 3, oy, 3, 62 * k);
    const open = !!(this.s.chuck && this.s.chuck.open), jaw = open ? ['#B97A00', '#FFC64A', '#C98500'] : P.jaw; box(body, yb, x - 13 * k, yb + 15 * k, jaw); box(x - 13 * k, yb, x, yb + 8 * k, jaw);
    if (open) {                                                  // like a warning tape: nothing stops the tool in front of them
      c.save(); c.beginPath(); c.rect(body, yb, jl - 13 * k, 15 * k); c.rect(x - 13 * k, yb, 13 * k, 8 * k); c.clip(); c.strokeStyle = 'rgba(16,20,24,.8)'; c.lineWidth = 7; c.beginPath(); for (let q = body - 16 * k; q < x; q += 20) { c.moveTo(q, yb + 16 * k); c.lineTo(q + 16 * k, yb); } c.stroke(); c.restore();
    }
    c.strokeStyle = 'rgba(10,16,22,.5)'; c.lineWidth = 1; for (let q = x - 2.2 * k; q > x - 12 * k; q -= 2.2 * k) { c.beginPath(); c.moveTo(q, yb); c.lineTo(q, yb + 2.2 * k); c.stroke(); }
    c.fillStyle = '#1A2027'; c.beginPath(); c.arc(body + (jl - 13 * k) / 2, yb + 9 * k, 2.6 * k, 0, 7); c.fill();
    this.jawX = x; this.jawK = k;
    if (this.broken) this.brk = { x: x + 17, r };
  }
  axis(c, W) {
    const P = this.P;
    if (this.s.chuck && this.broken && this.brk) {              // broken bar: the length to the chuck is not to scale
      const { x, r } = this.brk, y0 = this.oy - 4, y1 = this.Y(r) + 7, n = 6;
      const wave = (dx) => { for (let i = 0; i <= n; i++) { const y = y0 + (y1 - y0) * i / n, xx = x + dx + (i % 2 ? 5 : -5); i ? c.lineTo(xx, y) : c.moveTo(xx, y); } };
      c.beginPath(); wave(-6); for (let i = n; i >= 0; i--) c.lineTo(x + 6 + (i % 2 ? 5 : -5), y0 + (y1 - y0) * i / n); c.closePath(); c.fillStyle = P.bg; c.fill();
      c.strokeStyle = P.rim; c.lineWidth = 1.4; c.beginPath(); wave(-6); c.stroke(); c.beginPath(); wave(6); c.stroke();
    }
    c.fillStyle = P.bg; c.fillRect(0, 0, W, this.oy); 
    c.strokeStyle = P.axis; c.lineWidth = 1.5; c.setLineDash([22, 5, 4, 5]); c.beginPath(); c.moveTo(0, this.oy - 0.5); c.lineTo(W, this.oy - 0.5); c.stroke(); c.setLineDash([]);
    if (this.s.axes) {                                           // the crossing axes of the workspace with ticks, like a DRO shows them
      const s = nice(14 / this.k), x0 = this.X(0), H = this.h - SCALE_B, tick = (i) => (i % 10 ? (i % 5 ? 4 : 7) : 11); c.strokeStyle = P.ask; c.lineWidth = 1.4; c.globalAlpha = 0.75; c.beginPath(); c.moveTo(0, this.oy); c.lineTo(W, this.oy); c.moveTo(x0, this.oy); c.lineTo(x0, H);
      for (let i = Math.ceil(this.toZ(W) / s), m = 0; m < 400; i++, m++) { const x = this.X(i * s); if (x < 0) break; c.moveTo(x, this.oy - tick(i)); c.lineTo(x, this.oy + tick(i)); }
      for (let i = 1; i < 2000; i++) { const y = this.Y(i * s); if (y > H) break; if (y < 0) continue; c.moveTo(x0 - tick(i), y); c.lineTo(x0 + tick(i), y); } c.stroke(); c.globalAlpha = 1;
    }
  }
  // where the tool may not go
  zones(c, L, W, H) {
    const ok = L.ok !== false, col = ok ? '#FF5C54' : this.P.warn, box = (x0, y0, x1, y1, ex, ey) => {
      x0 = Math.max(0, x0); y0 = Math.max(this.oy, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1); if (x1 - x0 < 1 || y1 - y0 < 1) return;
      c.fillStyle = ok ? 'rgba(206,40,41,.13)' : 'rgba(247,174,24,.09)'; c.fillRect(x0, y0, x1 - x0, y1 - y0); c.fillStyle = ok ? this.hatchRed : this.hatchAmb; c.fillRect(x0, y0, x1 - x0, y1 - y0);
      c.strokeStyle = col; c.lineWidth = 3; if (!ok) c.setLineDash([10, 7]); c.beginPath(); if (ex !== null) { c.moveTo(ex, y0); c.lineTo(ex, y1); } else { c.moveTo(x0, ey); c.lineTo(x1, ey); } c.stroke(); c.setLineDash([]);
    };
    const under = this.Y((this.s.bar && this.s.bar.d / 2) || 0) + 1;
    if (Number.isFinite(L.chuck) && !(this.broken && L.chuck > this.z1)) box(0, under, this.X(L.chuck), H, this.X(L.chuck), null);
    if (Number.isFinite(L.tail)) box(this.X(L.tail), this.oy, W, H, this.X(L.tail), null);
    if (Number.isFinite(L.xout)) box(0, this.Y(Math.abs(L.xout)), W, H, null, this.Y(Math.abs(L.xout)));
  }
  nearLimit(c, t) {                                             // closer than 5 mm: say how far
    const L = this.s.limits, r = Math.abs(t.x); if (!L) return; const D = [];
    if (Number.isFinite(L.chuck)) D.push([L.chuck - (t.at ?? t.z), 'chuck limit']); if (Number.isFinite(L.tail)) D.push([(t.at ?? t.z) - L.tail, 'tailstock limit']); if (Number.isFinite(L.xout)) D.push([Math.abs(L.xout) - r, 'X limit']);
    const d = D.sort((a, b) => a[0] - b[0])[0]; if (!d || d[0] > 5) return;
    const at = d[0] <= 0.02, txt = at ? `at the ${d[1]}` : `${d[0].toFixed(1)} mm to the ${d[1]}`; c.font = `600 24px ${FONT}`; const w = c.measureText(txt).width + 28, W = this.w - this.right, x = Math.max(6, Math.min(W - w - 6, this.X(t.z) + 26)), y = Math.max(this.oy + 8, Math.min(this.h - this.botBand - 48, this.Y(r) + 62));
    c.beginPath(); c.roundRect(x, y, w, 40, 8); c.fillStyle = at ? '#CE2829' : '#F7AE18'; c.fill(); c.fillStyle = at ? '#FFF' : '#000'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(txt, x + 14, y + 21);
  }
  drawRays(c, rays, W, H) {
    c.font = `600 20px ${FONT}`; c.textBaseline = 'middle'; c.strokeStyle = this.P.lab; c.lineWidth = 1.5;
    for (const q of rays) { const v = Number.isFinite(q.z), x = v ? this.X(q.z) : 0, y = v ? 0 : this.Y(q.r); c.setLineDash([9, 7]); c.beginPath(); if (v) { c.moveTo(x, this.oy); c.lineTo(x, H); } else { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); c.setLineDash([]);
      if (q.label) { const w = c.measureText(q.label).width + 12, lx = v ? x + 6 : W - w - 6, ly = v ? H - 30 : y + 4; c.fillStyle = 'rgba(8,12,16,.75)'; c.fillRect(lx, ly, w, 26); c.fillStyle = '#F7FBFF'; c.textAlign = 'left'; c.fillText(q.label, lx + 6, ly + 14); } }
  }
  grid(c, W, H) {
    const s = nice(70 / this.k), d = nice(90 / this.k); c.strokeStyle = this.P.grid; c.lineWidth = 1; c.beginPath();
    for (let z = Math.ceil(this.toZ(W) / s) * s; this.X(z) > 0; z += s) { if (this.broken && z > this.z1) break; const x = Math.round(this.X(z)) + 0.5; c.moveTo(x, this.oy); c.lineTo(x, H); }
    for (let r = d / 2; this.Y(r) < H; r += d / 2) { const y = Math.round(this.Y(r)) + 0.5; c.moveTo(0, y); c.lineTo(W, y); } c.stroke();
  }
  scalesOn(c, W, H) {
    const P = this.P, s = nice(70 / this.k), n = 5, d = nice(76 / this.k); c.fillStyle = P.bg; c.fillRect(0, H, this.w, SCALE_B); c.fillRect(W, 0, this.right, this.h);
    c.strokeStyle = P.line; c.fillStyle = P.lab; c.lineWidth = 1; c.font = `500 18px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.beginPath(); c.moveTo(0, H + 0.5); c.lineTo(W + 0.5, H + 0.5); c.lineTo(W + 0.5, this.oy);
    for (let i = Math.ceil(this.toZ(W) / (s / n)), m = 0; m < 600; i++, m++) { const z = i * s / n, x = this.X(z); if (x < 0 || (this.broken && z > this.z1)) break; c.moveTo(Math.round(x) + 0.5, H); c.lineTo(Math.round(x) + 0.5, H + (i % n ? 4 : 8)); }
    for (let i = 0; i < 600; i++) { const y = this.Y(i * d / n / 2); if (y > H) break; c.moveTo(W, Math.round(y) + 0.5); c.lineTo(W + (i % n ? 4 : 8), Math.round(y) + 0.5); }
    c.stroke();
    for (let i = Math.ceil(this.toZ(W - 14) / s), m = 0; m < 200; i++, m++) { const x = this.X(i * s); if (x < 16 + (this.corner ? this.corner + 4 : 0) || (this.broken && i * s > this.z1)) break; c.fillText(num(i * s), x, H + 18); }
    c.textAlign = 'left'; for (let i = 1; i < 200; i++) { const y = this.Y(i * d / 2); if (y > H - 26) break; c.fillText(num(i * d), W + 11, y + 1); }
    c.fillStyle = P.txt; c.font = `600 18px ${FONT}`; c.fillText('Ø', W + 14, this.oy + 1); c.fillText('Z', W + 14, H + 17);
  }
  zero(c) {
    const x = this.X(0), y = this.oy, r = 11, P = this.P; if (x < 0 || x > this.w - this.right) return;
    c.save(); c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = '#fff'; c.fill(); c.fillStyle = '#0A0F14';
    for (const a of [0, Math.PI]) { c.beginPath(); c.moveTo(x, y); c.arc(x, y, r, a, a + Math.PI / 2); c.closePath(); c.fill(); }
    c.strokeStyle = '#0A0F14'; c.lineWidth = 1; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.strokeStyle = P.txt; c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, r + 4, 0, 7); c.moveTo(x - r - 10, y); c.lineTo(x - r - 4, y); c.moveTo(x + r + 4, y); c.lineTo(x + r + 10, y); c.moveTo(x, y + r + 4); c.lineTo(x, y + r + 10); c.stroke(); c.restore();
  }

  // ---------------------------------------------------------------- tool path
  drawPath(c, path) {
    const P = this.P, s = this.s, cur = s.pass, up = s.upto, dense = path.length > 260;
    const arrow = (x, y, a, z) => { c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.cos(a - 0.42) * z, y - Math.sin(a - 0.42) * z); c.lineTo(x - Math.cos(a + 0.42) * z, y - Math.sin(a + 0.42) * z); c.closePath(); c.fill(); };
    path.forEach((m, i) => {
      const on = cur !== undefined && cur !== null && m.pass === cur, done = up !== undefined && up !== null ? i < up : cur ? m.pass < cur : false, rapid = m.kind === 'rapid';
      const x0 = this.X(m.z0), y0 = this.Y(Math.abs(m.x0)), x1 = this.X(m.z1), y1 = this.Y(Math.abs(m.x1)), L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.5) return;
      c.strokeStyle = c.fillStyle = rapid ? P.rapid : m.kind === 'thread' ? P.thread : P.path; c.lineWidth = on ? 2.6 : dense ? 1 : 1.5; c.globalAlpha = done ? 0.22 : on ? 1 : cur ? 0.5 : dense ? 0.6 : 0.85;
      c.setLineDash(rapid ? [7, 5] : []); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]);
      if (!done && L > (dense ? 90 : 34)) arrow(x0 + (x1 - x0) * 0.56, y0 + (y1 - y0) * 0.56, Math.atan2(y1 - y0, x1 - x0), on ? 12 : 9);
    });
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- detail: a loupe for steps too small to see
  lens(c) {
    const L = this.s.lens; this.lensOn = null; if (!L || L === true) return;
    const f = Math.max(2, Math.min(12, (L.px || 34) / Math.max(1e-3, L.mm * this.k))); if (L.mm * this.k > 24) return;
    const rad = Math.min(84, (this.h - this.botBand - this.oy) * 0.36), cx = rad + 10 + (this.corner || 0), cy = this.h - this.botBand - rad - 4, keep = [this.k, this.ox, this.oy, this.brk], sx = this.X(L.z), sy = this.Y(L.r), oldCols = this.cols;
    c.save(); c.strokeStyle = this.P.lab; c.lineWidth = 1.2; c.beginPath(); c.arc(sx, sy, 15, 0, 7); c.moveTo(sx - 14, sy + 5); c.lineTo(cx + rad * 0.93, cy - rad * 0.36); c.stroke();
    c.beginPath(); c.arc(cx, cy, rad, 0, 7); c.clip(); c.fillStyle = this.P.bg; c.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
    const k2 = keep[0] * f; this.k = k2; this.ox = cx + L.z * k2 + (L.dx || 0); this.oy = cy - L.r * k2;
    this.lensOn = { cx, cy, rad, k: k2, ox: this.ox, oy: this.oy };
    this.material(c, cx - rad, cx + rad); if (this.s.path) this.drawPath(c, this.s.path);
    c.restore(); [this.k, this.ox, this.oy, this.brk] = keep; this.cols = oldCols;
    c.strokeStyle = this.P.rim; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, rad, 0, 7); c.stroke();
    c.fillStyle = this.P.lab; c.font = `600 18px ${FONT}`; c.textAlign = 'center'; c.fillStyle = 'rgba(8,12,16,.75)'; c.fillRect(cx - 24, cy + rad - 30, 48, 22); c.fillStyle = '#F7FBFF'; c.textBaseline = 'middle'; c.fillText(`×${f < 3 ? f.toFixed(1) : Math.round(f)}`, cx, cy + rad - 18);
  }

  // ---------------------------------------------------------------- moving things
  // The size of the insert in px. A fixed scale (5:1, 1:1, 1:5) is true for the tool too. FIT keeps it readable, and from there it grows and shrinks with the picture
  insertPx() { const q = this.fitK > 0 ? this.k / this.fitK : 1; return this.s.scale ? {} : { minInsert: 38 * q, maxInsert: 84 * q }; }
  drawToolAt(c, t) {
    const W = this.w - this.right, H = this.h - (this.s.scales === false ? 0 : SCALE_B), r = Math.abs(t.x), x = this.X(t.z), xz = this.X(t.at ?? t.z), y = this.Y(r), P = this.P, tool = t.shape || t.tool || { kind: 'turn' };
    c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
    c.strokeStyle = P.ask; c.globalAlpha = 0.4; c.lineWidth = 1; c.setLineDash([5, 5]); c.beginPath(); c.moveTo(xz, this.oy); c.lineTo(xz, H); c.moveTo(x, y); c.lineTo(W, y); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    this.toolAway = 0; this.badge = null;
    if (x > -10 && x < W + 12 && y < H + 4) {
      const opt = { ...this.insertPx(), live: t.live, ang: t.ang }, veil = this.s.front && (this.s.marks || []).some((m) => { const mx = this.X(m.z), my = this.Y(m.r); return mx > x - 24 && mx < x + 110 && my > y - 20; });
      if (veil) { const q = this.veil || (this.veil = document.createElement('canvas')); q.width = this.cv.width; q.height = this.cv.height; const g = q.getContext('2d'); g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); drawTool(g, tool, this.k, x, y, opt); c.globalAlpha = 0.65; c.drawImage(q, 0, 0, this.w, this.h); c.globalAlpha = 1; }
      else { const q = drawTool(c, tool, this.k, x, y, opt); this.toolK = q && q.k; }                         // toolK: px per mm of the tool itself
      if (t.feed) this.feedArrow(c, x, y, t, tool);
    } else {                                                    // outside the picture: say where it is
      const ax = Math.max(24, Math.min(W - 24, x)), ay = Math.max(this.oy + 24, Math.min(H - 24 - (this.s.pad || 0), y)), a = Math.atan2(y - ay, x - ax), K = this.core, away = K ? Math.hypot(Math.max(0, K.z0 - t.z, t.z - K.z1), Math.max(0, r - K.r)) : 0; this.toolAway = away;
      c.fillStyle = '#FFDB73'; c.save(); c.translate(ax, ay); c.rotate(a); c.beginPath(); c.moveTo(16, 0); c.lineTo(-10, -13); c.lineTo(-10, 13); c.closePath(); c.fill(); c.restore();
      if (away > 0.5) { const q = `${away >= 10 ? Math.round(away) : Math.round(away * 10) / 10} mm`; c.font = `600 22px ${FONT}`; const w = c.measureText(q).width + 14, bx = Math.max(4, Math.min(W - w - 4, ax - w / 2 - Math.cos(a) * 44)), by = Math.max(this.oy + 2, Math.min(H - 30 - (this.s.pad || 0), ay - 15 - Math.sin(a) * 36)); this.badge = { q, w, bx, by }; }
    }
    c.restore(); this.nearLimit(c, t);
    if (this.lensOn) { const q = this.lensOn, lx = q.ox - t.z * q.k, ly = q.oy + r * q.k; if (Math.hypot(lx - q.cx, ly - q.cy) < q.rad * 1.5) { c.save(); c.beginPath(); c.arc(q.cx, q.cy, q.rad - 1, 0, 7); c.clip(); drawTool(c, tool, Math.min(q.k, 12), lx, ly, {}); c.restore(); } }
    if (this.s.scales !== false) {                              // where the tool is, on both scales
      c.fillStyle = '#FFDB73'; if (xz > 0 && xz < W) { c.beginPath(); c.moveTo(xz, H + 1); c.lineTo(xz - 7, H + 12); c.lineTo(xz + 7, H + 12); c.closePath(); c.fill(); } if (y < H) { c.beginPath(); c.moveTo(W + 1, y); c.lineTo(W + 12, y - 7); c.lineTo(W + 12, y + 7); c.closePath(); c.fill(); }
    }
  }
  // a see-through tool where the operator has to drive, and an arrow to it from the tool that stands now
  drawGhost(c, g) {
    const W = this.w - this.right, H = this.h - (this.s.scales === false ? 0 : SCALE_B), P = this.P, x = this.X(g.z), y = this.Y(Math.abs(g.x)), tool = g.shape || { kind: 'turn' };
    c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
    if (x > -10 && x < W + 12 && y < H + 4) { c.globalAlpha = 0.42; drawTool(c, tool, this.k, x, y, this.insertPx()); c.globalAlpha = 1; }
    const f = g.from, fx = f ? this.X(f.z) : x, fy = f ? this.Y(Math.abs(f.x)) : y, L = Math.hypot(x - fx, y - fy);
    if (f && L > 46) { const ux = (x - fx) / L, uy = (y - fy) / L, a = Math.atan2(uy, ux), sx = fx + ux * 22, sy = fy + uy * 22, ex = x - ux * 14, ey = y - uy * 14; c.strokeStyle = c.fillStyle = P.ask; c.lineWidth = 5; c.lineCap = 'round'; c.setLineDash([]); c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex - ux * 14, ey - uy * 14); c.stroke(); c.beginPath(); c.moveTo(ex, ey); c.lineTo(ex - Math.cos(a - 0.45) * 26, ey - Math.sin(a - 0.45) * 26); c.lineTo(ex - Math.cos(a + 0.45) * 26, ey - Math.sin(a + 0.45) * 26); c.closePath(); c.fill(); c.lineCap = 'butt'; }
    c.restore();
  }
  feedArrow(c, x, y, t, tool) {
    const [dz, dx] = t.feed, L = Math.hypot(dz, dx); if (L < 1e-9) return;
    const ux = -dz / L, uy = dx / L, live = t.live, off = live === 'axial' ? 30 : live ? 34 : 22;
    const sx = x + (Math.abs(ux) > 0.5 ? 0 : -off) + ux * 4, sy = y + (Math.abs(ux) > 0.5 ? off : 0) + uy * 4;
    c.strokeStyle = c.fillStyle = this.P.go; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + ux * 34, sy + uy * 34); c.stroke();
    const a = Math.atan2(uy, ux), ex = sx + ux * 50, ey = sy + uy * 50; c.beginPath(); c.moveTo(ex, ey); c.lineTo(ex - Math.cos(a - 0.5) * 20, ey - Math.sin(a - 0.5) * 20); c.lineTo(ex - Math.cos(a + 0.5) * 20, ey - Math.sin(a + 0.5) * 20); c.closePath(); c.fill(); c.lineCap = 'butt';
  }
  drawGuide(c, g) {
    const W = this.w - this.right, H = this.h - SCALE_B; c.strokeStyle = this.P.ask; c.lineWidth = 2; c.setLineDash([10, 6]); c.beginPath();
    if (Number.isFinite(g.z)) { c.moveTo(this.X(g.z), this.oy); c.lineTo(this.X(g.z), H); } if (Number.isFinite(g.x)) { c.moveTo(0, this.Y(Math.abs(g.x))); c.lineTo(W, this.Y(Math.abs(g.x))); } c.stroke(); c.setLineDash([]);
    if (Number.isFinite(g.z) && Number.isFinite(g.x)) { c.lineWidth = 3; c.beginPath(); c.arc(this.X(g.z), this.Y(Math.abs(g.x)), 10, 0, 7); c.stroke(); }
  }
  // points with their names. A name stands beside its own point and never touches a line, a size, the tool, a dot, the edge or another name. When every name
  // finds such a place all are shown, when not only the first and the last point along the part and the chosen ones (zoom in and the others come back). While a
  // finger holds something the set of names stays as it was. In a crowd the dots get smaller. A name is a part of its point for the finger: nameBoxes
  drawMarks(c, marks) {
    c.font = `600 20px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; this.nameBoxes = [];
    const tl = this.s.tool, tbox = tl ? [[this.X(tl.z) - 24, this.Y(Math.abs(tl.x)) - 10, 130, 130]] : [];
    const W = this.w - this.right, H = this.h - (this.s.scales === false ? 0 : SCALE_B) - (this.s.pad || 0), cross = !!this.s.cross;
    const P = marks.map((m, i) => ({ m, i, x: this.X(m.z), y: this.Y(m.r), w: m.label ? c.measureText(m.label).width + 8 : 0 })).filter((q) => q.x >= 0 && q.x <= W);
    // crowd: the dots get smaller as the nearest neighbour comes closer than 16 px, a cross closer than 34 (the middle one of all decides, so a few close ones change nothing)
    const nn = P.map((q) => Math.min(...P.filter((p) => p !== q).map((p) => Math.hypot(p.x - q.x, p.y - q.y)))).sort((a, b) => a - b), sc = P.length > 2 ? Math.max(0.5, Math.min(1, nn[nn.length >> 1] / (cross ? 34 : 16))) : 1;
    this.dotScale = sc; const rad = (m) => (m.on ? (sc < 1 ? 7 : 10) : (m.bad ? 7 : 5) * sc);
    const reach = (m) => (cross ? (m.on ? 26 : 17 * sc) : rad(m));
    const used = [...(this.lines || []), ...this.tags.map((t) => [t.x, t.y, t.w, t.h]), ...P.map((q) => [q.x - reach(q.m) - 2, q.y - reach(q.m) - 2, 2 * reach(q.m) + 4, 2 * reach(q.m) + 4]), ...(this.s.signs || []).filter((q) => q.at).map((q) => [q.at[0] - q.w / 2, q.at[1] - 14, q.w, 28]), ...tbox], F = this.s.final || [];
    for (let i = 1; i < F.length; i++) { const x0 = this.X(F[i - 1].z), y0 = this.Y(F[i - 1].r), x1 = this.X(F[i].z), y1 = this.Y(F[i].r), n = Math.min(80, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6)); for (let k = 0; k <= n; k++) used.push([x0 + (x1 - x0) * k / n - 1, y0 + (y1 - y0) * k / n - 1, 2, 2]); }
    const solid = [...this.tags.map((t) => [t.x, t.y, t.w, t.h]), ...tbox, ...P.filter((q) => q.m.on).map((q) => [q.x - 9, q.y - 9, 18, 18])];      // over a line a name can still be read, over a size, a chosen point or another name never
    const hit = (U, a, b, w, h) => 40 * solid.filter(([u, v, uw, uh]) => a < u + uw && a + w > u && b < v + uh && b + h > v).length + U.reduce((n, [u, v, uw, uh]) => n + (a < u + uw && a + w > u && b < v + uh && b + h > v), 0) + (b < this.oy || a < 2 || a + w > W || b + h > H ? 9 : 0);
    const dot = (m, x, y) => {
      const r = rad(m);
      if (cross) { c.strokeStyle = m.bad ? '#FF5C54' : m.on ? this.P.go : this.P.txt; c.lineWidth = m.on ? 3 : sc < 1 ? 1.2 : 1.8; c.beginPath(); c.arc(x, y, m.on ? 13 : 9 * sc, 0, 7); const q = m.on ? 26 : 17 * sc; c.moveTo(x - q, y); c.lineTo(x + q, y); c.moveTo(x, y - q); c.lineTo(x, y + q); c.stroke(); }
      else { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = m.bad ? 'rgba(255,92,84,.35)' : m.on ? 'rgba(82,174,255,.25)' : this.P.bg; c.fill(); c.strokeStyle = m.bad ? '#FF5C54' : m.on ? this.P.ask : this.P.rim; c.lineWidth = sc < 1 ? 1.6 : 2.5; c.stroke(); }
    };
    const tag = (m, lx, ly, w) => { c.fillStyle = 'rgba(8,12,16,.72)'; c.fillRect(lx, ly, w, 24); c.fillStyle = m.on ? '#9CD0FF' : '#F7FBFF'; c.fillText(m.label, lx + 4, ly + 13); };
    // the places beside a point, the best first. A chosen name may be pushed in from the edge (clamp)
    const place = (U, { x, y, w, m }, clamp) => {
      const o = reach(m) + 4, dn = reach(m) + 4, up = reach(m) + 30, spots = [[x + o, y + 5], [x - w - o, y + 5], [x + o, y - 28], [x - w - o, y - 28], [x + o + 2, y - 12], [x - w - o - 2, y - 12], [x - w / 2, y + dn], [x - w / 2, y - up], [x + 8, y + dn + 10], [x - w - 8, y + dn + 10], [x + 8, y - up - 10], [x - w - 8, y - up - 10], [x + o, y + 30], [x - w - o, y + 30], [x - w / 2, y + dn + 24], [x - w / 2, y - up - 24]];
      let best = null; for (const s of clamp ? [...spots, ...spots.map(([a, b]) => [Math.max(2, Math.min(W - w - 2, a)), Math.max(this.oy + 2, Math.min(H - 26, b))])] : spots) { const n = hit(U, s[0] - 2, s[1] - 2, w + 4, 28); if (!best || n < best.n) best = { n, lx: s[0], ly: s[1] }; if (!n) break; }
      return best;
    };
    const named = P.filter((q) => q.m.label), chosen = named.filter((q) => q.m.on), rest = named.filter((q) => !q.m.on);
    let show = null, key = named.map((q) => q.m.label).join();
    if (this.still && this.nameSet && this.nameKey === key) show = this.nameSet;                       // a finger holds something: the names stay as they were
    else {
      const U = used.slice(); let all = true; for (const q of [...chosen, ...rest]) { const b = place(U, q, false); if (b.n) { all = false; break; } U.push([b.lx - 2, b.ly - 2, q.w + 4, 28]); }
      const along = [...named].sort((a, b) => a.m.z - b.m.z); show = new Set(all ? named.map((q) => q.m.label) : [...chosen, ...(along.length ? [along[0], along[along.length - 1]] : [])].map((q) => q.m.label)); this.nameSet = show; this.nameKey = key;
    }
    for (const q of [...P].sort((a, b) => !!a.m.on - !!b.m.on)) dot(q.m, q.x, q.y);
    for (const q of [...chosen, ...named.filter((q) => !q.m.on && show.has(q.m.label))]) {
      const b = place(used, q, true); used.push([b.lx - 2, b.ly - 2, q.w + 4, 28]); solid.push([b.lx - 2, b.ly - 2, q.w + 4, 28]); tag(q.m, b.lx, b.ly, q.w); this.nameBoxes.push({ label: q.m.label, x: b.lx, y: b.ly, w: q.w, h: 24, px: q.x, py: q.y, i: q.i, id: q.m.id });
    }
  }
  // what holds a line of the shape, on the line
  drawSigns(c, signs) {
    const P = this.P; c.font = `600 19px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const q of signs) { q.at = null; if (q.span * this.k < 26) continue; const x = this.X(q.z), y = this.Y(q.r), w = q.w = Math.max(28, c.measureText(q.text).width + 14); if (x < w / 2 || x > this.w - this.right - w / 2 || this.tags.some((t) => /^sec/.test(t.id) && x + w / 2 > t.x && x - w / 2 < t.x + t.w && y + 13 > t.y && y - 13 < t.y + t.h)) continue; q.at = [x, y]; c.beginPath(); c.roundRect(x - w / 2, y - 13, w, 26, 13); c.fillStyle = P.touch; c.fill(); c.strokeStyle = P.contour; c.lineWidth = 1.8; c.stroke(); c.fillStyle = P.txt; c.fillText(q.text, x, y + 1); }
  }
  // the faults of the shape: a calm red stretch and a small circle on each, the open one stronger. bad = [{ segs:[[{z,r},{z,r}]], at:{z,r}, open }]
  drawBad(c, bad) {
    c.lineCap = 'round'; c.strokeStyle = '#FF5C54'; for (const f of [...bad].sort((a, b) => !!a.open - !!b.open)) {
      c.globalAlpha = f.open ? 1 : 0.65; c.lineWidth = f.open ? 7 : 3.5; for (const [a, b] of f.segs) { c.beginPath(); c.moveTo(this.X(a.z), this.Y(a.r)); c.lineTo(this.X(b.z), this.Y(b.r)); c.stroke(); }
      c.beginPath(); c.arc(this.X(f.at.z), this.Y(f.at.r), f.open ? 15 : 9, 0, 7); c.lineWidth = f.open ? 4 : 2.5; if (f.open) { c.fillStyle = 'rgba(255,92,84,.25)'; c.fill(); } c.stroke();
    }
    c.globalAlpha = 1; c.lineCap = 'butt';
  }
  drawEdge(c, q) { const x = this.X(q.z); c.strokeStyle = this.P.ask; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, this.Y(Math.min(q.lo, q.r - 6 / this.k))); c.lineTo(x, this.Y(q.r)); c.stroke(); c.lineCap = 'butt'; }
  // helper lines: another colour, they cut nothing. Each one has a chip: its size (type or pull it) and ✕
  // the distance of a tool that stands outside the picture: a pill beside the arrow that keeps off every size and mark (they are drawn first)
  drawBadge(c) {
    const { q, w, bx } = this.badge, H = this.h - this.botBand, W = this.w - this.right, free = (x, y) => ![...this.tags.map((t) => [t.x, t.y, t.w, t.h]), ...(this.lines || [])].some((r) => r && x < r[0] + r[2] + 4 && x + w > r[0] - 4 && y < r[1] + r[3] + 4 && y + 28 > r[1] - 4);
    let x = bx, y = this.badge.by, ok = free(x, y); for (let n = 1; !ok && n <= 24; n++) { for (const [dx, dy] of [[0, -n * 14], [0, n * 14], [-n * 20, 0], [-n * 20, -n * 14], [-n * 20, n * 14]]) { const X = Math.max(4, Math.min(W - w - 4, bx + dx)), Y = Math.max(this.oy + 2, Math.min(H - 30 - (this.s.pad || 0), this.badge.by + dy)); if (free(X, Y)) { x = X; y = Y; ok = true; break; } } }
    this.badgeBox = [x, y, w, 28]; c.save(); c.font = `600 22px ${FONT}`; c.beginPath(); c.roundRect(x, y, w, 28, 7); c.fillStyle = this.P.bg; c.fill(); c.strokeStyle = '#FFDB73'; c.lineWidth = 1.5; c.stroke(); c.fillStyle = '#FFDB73'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(q, x + w / 2, y + 15); c.restore();
  }
  // What is only PLANNED (the points of the part, drawn on every screen that draws the part): a thin dashed outline and a light hatch where metal is still to go,
  // quieter than what a cycle shows. Marks and helper lines of the plan are drawn faint, below the sizes of the screen
  drawPlan(c, plan) {
    const k = this.k, W = this.w - this.right, f = plan.outline;
    if (f && f.length) {
      c.save(); c.globalAlpha = 0.5; c.fillStyle = this.hatchCut; for (let x = 0; x < W; x += 2) { const z = this.toZ(x + 1), ro = this.rNow(z), fo = contourAt(f, z); if (Number.isFinite(fo) && ro > fo + 1e-3 && fo >= 0) c.fillRect(x, this.Y(fo), 2, (ro - fo) * k); } c.restore();
      // the outline: a dark edge under a dashed plan-yellow line, so it reads on the light and on the dark of the bar
      c.save(); c.beginPath(); f.forEach((p, i) => (i ? c.lineTo(this.X(p.z), this.Y(p.r)) : c.moveTo(this.X(p.z), this.Y(p.r)))); c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = 'rgba(8,12,18,0.85)'; c.lineWidth = 5; c.setLineDash([]); c.stroke(); c.strokeStyle = '#FFD24A'; c.lineWidth = 2.6; c.setLineDash([10, 6]); c.stroke(); c.restore();
    }
    if (plan.helpers && plan.helpers.length) { c.save(); c.globalAlpha = 0.7; this.drawHelpers(c, plan.helpers); c.restore(); }
    if (plan.marks && plan.marks.length) { c.save(); c.globalAlpha = 0.95; this.drawMarks(c, plan.marks); c.restore(); }
  }
  // stairs for driving by hand (editor/handsteps.js): what they leave, a dot at every corner, the next one with a ring, the ones that are cut green
  drawStairs(c, { path, corners, next }) {
    const line = (w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); path.forEach((p, i) => (i ? c.lineTo(this.X(p.z), this.Y(p.r)) : c.moveTo(this.X(p.z), this.Y(p.r)))); c.stroke(); };
    c.save(); c.setLineDash([]); c.lineJoin = 'miter'; line(4.5, 'rgba(8,12,18,.8)'); line(2, '#9CD0FF');
    corners.forEach((q, i) => { const x = this.X(q.z), y = this.Y(q.r), on = i === next; c.beginPath(); c.arc(x, y, on ? 7 : 4, 0, 7); c.fillStyle = q.done ? this.P.go : on ? this.P.ask : '#F7FBFF'; c.fill(); c.strokeStyle = 'rgba(8,12,18,.9)'; c.lineWidth = 1.5; c.stroke(); if (on) { c.beginPath(); c.arc(x, y, 13, 0, 7); c.strokeStyle = this.P.ask; c.lineWidth = 3; c.stroke(); } });
    c.restore();
  }
  drawHelpers(c, H) {
    const col = '#BC8CFF', W = this.w - this.right, bot = this.h - this.botBand; let row = 0;
    for (const q of [...H].sort((a, b) => (b.z ?? 0) - (a.z ?? 0))) {
      const v = q.z !== undefined, x = v ? this.X(q.z) : 0, y = v ? 0 : this.Y(q.r); if (v ? x < 0 || x > W : y < this.oy || y > bot) continue; c.strokeStyle = col; c.lineWidth = q.on ? 4 : 2.2; c.setLineDash([12, 6]); c.beginPath(); if (v) { c.moveTo(x, Math.max(0, this.oy)); c.lineTo(x, bot); } else { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); c.setLineDash([]);
      c.font = `600 24px ${FONT}`; const w = c.measureText(q.label).width + 22, all = w + 42, lo = (this.corner || 0) + 6, cx = v ? Math.max(lo, Math.min(W - all - 4, x - all / 2)) : W - all - 6, cy = v ? bot - 44 - (row++ % 2) * 46 : Math.min(bot - 44, y + 4);
      c.beginPath(); c.roundRect(cx, cy, all, 40, 8); c.fillStyle = this.P.touch; c.fill(); c.strokeStyle = col; c.lineWidth = q.on ? 3 : 1.6; c.stroke(); c.beginPath(); c.moveTo(cx + w, cy + 5); c.lineTo(cx + w, cy + 35); c.stroke(); c.fillStyle = this.P.txt; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(q.label, cx + 11, cy + 21); c.textAlign = 'center'; c.fillText('✕', cx + w + 21, cy + 21);
      this.tags.push({ id: `ln-${q.id}`, x: cx, y: cy, w, h: 40, state: 'set' }, { id: `lx-${q.id}`, x: cx + w, y: cy, w: 42, h: 40, state: 'set' });
    }
  }
  // its sizes stand on the drawing: the length under it between two arrows, the Ø on it, the angle of a slope. They can be tapped and pulled
  drawLitSizes(c) {
    this.angle = null; const L = this.litSizes; if (!L) return; const { q, x0, x1 } = L, P = this.P, W = this.w - this.right, R = Math.max((this.s.bar && this.s.bar.d / 2) || 0, q.d0 / 2, q.d1 / 2), y = Math.min(this.h - this.botBand - 26, this.Y(R) + 30), f = (v) => (Math.round(v * 1000) / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    c.strokeStyle = P.ask; c.fillStyle = P.ask; c.lineWidth = 2; c.beginPath(); for (const [x, d] of [[x0, q.d0], [x1, q.d1]]) { c.moveTo(x, this.Y(d / 2)); c.lineTo(x, y + 8); } c.moveTo(x1, y); c.lineTo(x0, y); c.stroke();
    if (x0 - x1 > 30) for (const [x, s] of [[x0, 1], [x1, -1]]) { c.beginPath(); c.moveTo(x, y); c.lineTo(x - 11 * s, y - 5); c.lineTo(x - 11 * s, y + 5); c.closePath(); c.fill(); }
    const chip = (id, t, cx, cy) => { c.font = `600 30px ${FONT}`; const w = Math.max(64, c.measureText(t).width + 22), x = Math.max(4, Math.min(W - w - 4, cx - w / 2)); c.beginPath(); c.roundRect(x, cy - 21, w, 42, 8); c.fillStyle = q.read ? P.bg : P.askbg; c.fill(); c.strokeStyle = P.ask; c.lineWidth = q.read ? 1 : 2; c.stroke(); c.fillStyle = P.txt; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x + w / 2, cy + 1); if (!q.read) this.tags.push({ id, x, y: cy - 21, w, h: 42, state: 'set' }); return [x, w]; };
    chip('sec-len', f(q.z1 - q.z0), (x0 + x1) / 2, y); const wide = x0 - x1, yy = (d) => Math.max(this.oy + 26, Math.min(this.Y(d / 2) - (this.s.signs && this.s.signs.length ? 38 : 26), this.oy + 60));
    // the Ø of a slope never covers a point: without room it is only in the panel
    const clear = (cx, cy) => !(this.s.marks || []).some((m) => Math.abs(this.X(m.z) - cx) < 50 && Math.abs(this.Y(m.r) - cy) < 30), side = (id, d, cx) => { const cy = [yy(q.d1), this.oy + 26].find((y) => clear(cx, y)); if (cy !== undefined) chip(id, `Ø${f(d)}`, cx, cy); };
    if (q.kind === 'flat') chip('sec-d0', `Ø${f(q.d0)}`, (x0 + x1) / 2, yy(q.d0)); else if (wide > 190) { side('sec-d1', q.d1, x1 + 50); side('sec-d0', q.d0, x0 - 50); }
    if (q.kind === 'slope' && wide > 60) this.drawAngle(c, q, x0, x1);
  }
  // the angle to the axis, at the end where the slope is thin
  drawAngle(c, q, x0, x1) {
    const P = this.P, up = q.d1 > q.d0, x = up ? x0 : x1, y = this.Y(Math.min(q.d0, q.d1) / 2), a = Math.atan2(Math.abs(q.d1 - q.d0) / 2 * this.k, x0 - x1), R = Math.min(70, (x0 - x1) * 0.6), t = `${(a * 180 / Math.PI).toFixed(a < 0.17 ? 2 : 1).replace(/\.0+$/, '')}°`, s = up ? -1 : 1;
    c.strokeStyle = P.ask; c.lineWidth = 2; c.setLineDash([6, 5]); c.beginPath(); c.moveTo(x, y); c.lineTo(x + s * (R + 14), y); c.stroke(); c.setLineDash([]); c.beginPath(); if (up) c.arc(x, y, R, Math.PI - a, Math.PI); else c.arc(x, y, R, 0, a); c.stroke();
    this.angleBox = null; if (R >= 34) this.angle = { q, t, x, y, R, up };
  }
  // its number, where nothing else stands; without room it is only in the panel
  sayAngle(c) {
    const A = this.angle; if (!A) return; const P = this.P, { q, t, x, y, R, up } = A; c.font = `600 24px ${FONT}`; const w = c.measureText(t).width + 16, h = 32, s = up ? -1 : 1, B = [...this.tags, ...(this.nameBoxes || []), ...(this.s.signs || []).filter((g) => g.at).map((g) => ({ x: g.at[0] - g.w / 2, y: g.at[1] - 14, w: g.w, h: 28 })), ...(this.s.marks || []).map((m) => ({ x: this.X(m.z) - 7, y: this.Y(m.r) - 7, w: 14, h: 14 }))];
    const at = [[R + 8, -34], [R + 8, -70], [R + 16, 6], [R + 40, -34], [30, -48], [30, -84]].map(([dx, dy]) => [x + s * dx - (up ? w : 0), y + dy]).find(([u, v]) => u > 2 && u + w < this.w - this.right && v > this.oy + 2 && !B.some((b) => u < b.x + b.w + 3 && u + w + 3 > b.x && v < b.y + b.h + 3 && v + h + 3 > b.y)); if (!at) return;
    this.angleBox = { x: at[0], y: at[1], w, h }; c.beginPath(); c.roundRect(at[0], at[1], w, h, 7); c.fillStyle = q.read || q.stretch ? P.bg : P.askbg; c.fill(); c.strokeStyle = P.ask; c.lineWidth = 1.5; c.stroke(); c.fillStyle = P.txt; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, at[0] + w / 2, at[1] + h / 2 + 1); if (!q.read && !q.stretch) this.tags.push({ id: 'sec-angle', x: at[0], y: at[1], w, h, state: 'set' });
  }
  // how far the bar stands out: from its front to the chuck limit. Only known when the chuck limit is set; a broken bar is measured to the jaws as they are drawn
  drawStick(c, q) {
    const P = this.P, W = this.w - this.right, R = (this.s.bar && this.s.bar.d / 2) || 0, y = Math.min(this.h - this.botBand - 22, this.Y(R) + (this.s.lit && this.litSizes ? 84 : 30)), x0 = this.X(q.z0), x1 = Math.max(4, this.broken && q.z1 > this.z1 ? this.jawX ?? 20 : this.X(q.z1)); if (x0 - x1 < 40) return;
    c.strokeStyle = c.fillStyle = P.txt; c.lineWidth = 1.6; c.beginPath(); for (const x of [x0, x1]) { c.moveTo(x, this.Y(R) + 2); c.lineTo(x, y + 8); } c.moveTo(x1, y); c.lineTo(x0, y); c.stroke();
    for (const [x, s] of [[x0, 1], [x1, -1]]) { c.beginPath(); c.moveTo(x, y); c.lineTo(x - 11 * s, y - 5); c.lineTo(x - 11 * s, y + 5); c.closePath(); c.fill(); }
    const t = `${(Math.round((q.z1 - q.z0) * 100) / 100).toString().replace('-', '−')} out of the chuck`; c.font = `600 24px ${FONT}`; const w = c.measureText(t).width + 22, x = Math.max((this.corner || 0) + 10, Math.min(W - w - 4, (x0 + x1) / 2 - w / 2)); c.beginPath(); c.roundRect(x, y - 18, w, 36, 8); c.fillStyle = P.touch; c.fill(); c.strokeStyle = P.touchLine; c.stroke();
    c.fillStyle = P.txt; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(t, x + 11, y + 1); this.tags.push({ id: 'stick', x, y: y - 18, w, h: 36, state: 'set' });
  }
  // no chuck limit: the sign stands beside the yellow jaws, where the length out of the chuck will be. It never covers the tip of the tool, a point, a name or a size (all of
  // them can be tapped), and lies on the shape of the part (its sections are tapped too) only when there is no other room: it looks for a free place near the jaws, and with no room for the words it is only the triangle and SET. It stays where it is as long as that is free
  drawNoChuck(c) {
    const W = this.w - this.right, H = this.h - this.botBand, yb = this.Y((this.s.bar && this.s.bar.d / 2) || 0), h = 40, T = this.s.tool, left = (this.corner || 0) + 10, lo = Math.max(6, this.oy + 4), hi = H - h - 4, set = 'SET';
    c.font = `700 22px ${FONT}`; const sw = c.measureText(set).width + 22, wide = (t) => 44 + (t ? c.measureText(t).width + 12 : 0) + sw, B = this.tags.map((t) => [t.x, t.y, t.x + t.w, t.y + t.h]);
    if (T) { const x = this.X(T.z), y = this.Y(Math.abs(T.x)); B.push([x - 12, y - 10, x + 70, this.h]); }
    for (const m of this.s.marks || []) { const x = this.X(m.z), y = this.Y(m.r); B.push([x - 24, y - 24, x + 24, y + 24]); } for (const n of (this.s.marks && this.nameBoxes) || []) if (Number.isFinite(n.x)) B.push([n.x - 4, n.y - 4, n.x + n.w + 4, n.y + n.h + 4]);
    const jaws = this.jawX > 8 ? { id: 'stick', x: 0, y: yb, w: this.jawX, h: Math.min(15 * this.jawK, H - yb), state: 'set' } : null; if (jaws && jaws.h > 0) B.push([0, yb, jaws.w + 4, yb + jaws.h + 4]);
    const F = this.s.final || [], part = F.length ? [[this.X(Math.max(...F.map((q) => q.z))), 0, this.X(Math.min(...F.map((q) => q.z))), this.Y(Math.max(...F.map((q) => q.r))) + 4]] : [];
    const free = (x, y, w, U = [...B, ...part]) => x >= left && x + w <= W - 4 && y >= lo && y <= hi && !U.some((b) => b[2] > x && b[0] < x + w && b[3] > y && b[1] < y + h), at = Math.max(left, Math.min(W - 60, (this.brk ? this.brk.x : 0) + 14));
    let q = this.signAt && free(this.signAt.x, this.signAt.y, wide(this.signAt.t)) && this.signAt.k === this.k && this.signAt.t ? this.signAt : null;
    if (!q) search: for (const [t, U] of [['NO CHUCK LIMIT'], [''], ['', B]]) { const w = wide(t), xs = [at], ys = [yb + 12, yb - h - 12]; for (let x = left; x + w <= W - 4; x += 20) xs.push(x); for (let y = lo; y <= hi; y += 20) ys.push(y); xs.sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
      for (const x of xs) for (const y of ys) if (free(x, y, w, U)) { q = { x, y, t, k: this.k }; break search; } }
    this.signAt = q; if (q) {
      const { x, y, t } = q, w = wide(t);
      c.beginPath(); c.roundRect(x, y, w, h, 8); c.fillStyle = '#F7AE18'; c.fill(); c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 1.5; c.stroke(); c.lineJoin = 'round';
      c.fillStyle = '#101418'; c.beginPath(); c.moveTo(x + 24, y + 8); c.lineTo(x + 37, y + 31); c.lineTo(x + 11, y + 31); c.closePath(); c.fill(); c.fillStyle = '#F7AE18'; c.fillRect(x + 22.5, y + 15, 3, 8); c.fillRect(x + 22.5, y + 25, 3, 3);
      c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#101418'; c.fillText(t, x + 44, y + h / 2 + 1); c.beginPath(); c.roundRect(x + w - sw - 5, y + 5, sw, h - 10, 6); c.fill(); c.fillStyle = '#FFC64A'; c.fillText(set, x + w - sw + 6, y + h / 2 + 1);
      this.tags.push({ id: 'stick', x, y, w, h, state: 'set' });
    }
    if (jaws && jaws.h > 0) this.tags.push(jaws);
  }
  // the chosen section of the part: lit from the axis to its surface
  drawLit(c, q) {
    const x0 = this.X(q.z0), x1 = q.z1 === null ? 0 : Math.max(0, this.X(q.z1)); c.beginPath(); c.moveTo(x0, this.oy); c.lineTo(x0, this.Y(q.d0 / 2)); c.lineTo(x1, this.Y(q.d1 / 2)); c.lineTo(x1, this.oy); c.closePath();
    c.fillStyle = 'rgba(82,174,255,.42)'; c.fill(); c.strokeStyle = this.P.ask; c.lineWidth = 4; c.lineJoin = 'round'; c.stroke(); this.litSizes = q.z1 === null ? null : { q, x0, x1 };
  }
  // the line that a finger holds, and its size in large digits beside it
  drawHot(c, q) {
    const P = this.P, [a, b = a] = q.pts, x0 = this.X(a.z), y0 = this.Y(a.r), x1 = this.X(b.z), y1 = this.Y(b.r); c.strokeStyle = P.ask; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.lineCap = 'butt';
    c.font = `600 34px ${FONT}`; const w = c.measureText(q.label).width + 28, W = this.w - this.right, x = Math.max(6, Math.min(W - w - 6, (x0 + x1) / 2 - w / 2)), my = (y0 + y1) / 2, free = (y) => y > this.oy + 4 && y + 46 < this.h - this.botBand + 40 && !this.tags.some((t) => x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + 46 > t.y), y = [my - 76, my + 36, my - 122, my + 82].find(free) ?? (my - 76 > this.oy + 4 ? my - 76 : my + 36);
    c.beginPath(); c.roundRect(x, y, w, 46, 8); c.fillStyle = q.stop ? '#5A3A00' : P.askbg; c.fill(); c.strokeStyle = q.stop ? P.warn : P.ask; c.lineWidth = 2; c.stroke(); c.fillStyle = q.stop ? '#FFE2A8' : P.txt; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(q.label, x + 14, y + 25);
  }
  drawTitle(c) {
    const s = this.s, P = this.P; if (!s.title && !s.time) return; if (this.topBand > 50) return;
    c.textBaseline = 'middle'; c.textAlign = 'left'; c.font = `600 22px ${FONT}`; c.fillStyle = P.txt; let x = 12;
    if (s.title) { const max = this.w - this.right - 190; let t = s.title; while (t.length > 4 && c.measureText(t).width > max) t = `${t.slice(0, -2)}…`; c.fillText(t, x, 20); x += c.measureText(t).width + 18; }
    if (s.time) { c.font = `500 22px ${FONT}`; c.fillStyle = P.lab; c.fillText(s.time, x, 20); }
  }

  // ---------------------------------------------------------------- sizes on the drawing
  drawDims(c, dims) {
    const P = this.P, W = this.w - this.right, H = this.h - (this.s.scales === false ? 0 : SCALE_B); this.tags = []; this.tagVs = {};
    for (const row of ['top', 'bottom']) {
      let D = dims.filter((d) => (d.type === 'dia' || d.type === 'angle') === (row === 'top')); if (!D.length) continue;
      let vs = TAG.val; const mk = () => D.map((d) => {
        const empty = d.value === null || d.value === undefined || d.value === '';
        c.font = `600 ${vs}px ${FONT}`; const v = (empty ? 0 : c.measureText(String(d.value)).width) + (d.from ? 78 : 0); c.font = `500 ${TAG.lab}px ${FONT}`;
        const w = Math.max(96, v, c.measureText(d.label || '').width) + 2 * TAG.pad, z = d.type === 'len' ? (d.z0 + d.z1) / 2 : d.z;
        return { d, w, ax: Math.max(2, Math.min(W - 2, this.X(z))), empty };
      });
      let T = mk(); const lo = 4 + (row === 'bottom' ? this.corner || 0 : 0), hi = W - 4, wide = () => T.reduce((a, t) => a + t.w + TAG.gap, 0) > hi - lo;
      for (;;) {
        while (wide() && vs > 26) { vs -= 3; T = mk(); }
        if (!wide()) break;
        // no room even with the smallest numbers: optional sizes (a long list of points) are left out, the selected one stays, the rest keeps its spread
        const cand = T.filter((t) => t.d.opt && !t.d.keep); if (!cand.length) break;
        const srt = [...T].sort((a, b) => a.ax - b.ax); let drop = null, gap = Infinity; for (const t of cand) { const i = srt.indexOf(t), g = (srt[i + 1] ? srt[i + 1].ax : W) - (srt[i - 1] ? srt[i - 1].ax : 0); if (g < gap) { gap = g; drop = t; } }
        D = D.filter((d) => d !== drop.d); vs = TAG.val; T = mk(); if (!T.length) break;
      }
      if (!T.length) continue;
      T.sort((a, b) => a.ax - b.ax || (a.d.r || 0) - (b.d.r || 0));
      // side by side, as near to their place as possible
      T.forEach((t) => { t.x = t.ax - t.w / 2; });
      for (let n = 0; n < 60; n++) { let moved = false; for (let i = 0; i < T.length - 1; i++) { const o = T[i].x + T[i].w + TAG.gap - T[i + 1].x; if (o > 0.5) { T[i].x -= o / 2; T[i + 1].x += o / 2; moved = true; } } if (T[0].x < lo) { T[0].x = lo; } const e = T[T.length - 1]; if (e.x + e.w > hi) e.x = hi - e.w; if (!moved) break; }
      for (let i = 1; i < T.length; i++) T[i].x = Math.max(T[i].x, T[i - 1].x + T[i - 1].w + TAG.gap);
      for (let i = T.length - 1, m = hi; i >= 0; i--) { T[i].x = Math.min(T[i].x, m - T[i].w); m = T[i].x - TAG.gap; }
      const y = row === 'top' ? 6 : H - TAG.h - 6 - (this.s.pad || 0);
      const order = [...T].sort((a, b) => (a.d.state === 'ask') - (b.d.state === 'ask'));
      order.forEach((t) => this.dimLine(c, t, y, row, T.indexOf(t)));
      (this.tagVs ||= {})[row] = vs;
      for (const t of T) { this.tag(c, t, y, vs); this.tags.push({ id: t.d.id, x: t.x, y, w: t.w, h: TAG.h, state: t.d.state }); }
    }
  }
  dimLine(c, t, y, row, level) {
    const P = this.P, d = t.d, ask = d.state === 'ask', col = ask ? P.ask : P.txt, x = t.ax, inTag = Math.max(t.x + 14, Math.min(t.x + t.w - 14, x)); if (d.state === 'empty' && d.z === undefined) return;
    c.save(); c.strokeStyle = c.fillStyle = col; c.lineWidth = ask ? 3 : 1.6; if (ask) { c.shadowColor = P.ask; c.shadowBlur = 14; } if (d.state === 'empty') c.globalAlpha = 0.45;
    const head = (hx, hy, a, z = 13) => { c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx - Math.cos(a - 0.32) * z, hy - Math.sin(a - 0.32) * z); c.lineTo(hx - Math.cos(a + 0.32) * z, hy - Math.sin(a + 0.32) * z); c.closePath(); c.fill(); };
    c.setLineDash([]);
    if (row === 'top') {
      const yr = this.Y(d.r || 0), y0 = y + TAG.h; this.lines && this.lines.push([x - 2, y0, 4, yr - y0]); c.beginPath(); c.moveTo(inTag, y0); if (inTag !== x) c.lineTo(x, y0 + 9); 
      c.lineTo(x, yr - (d.type === 'dia' && yr - y0 > 16 ? 4 : 0)); c.stroke();
      if (d.type === 'dia') { if (yr - this.oy > 5) head(x, yr, Math.PI / 2); c.lineWidth = ask ? 3 : 1.4; const edge = this.rNow(this.toZ(x)); if (ask || Math.abs(edge - d.r) > 0.02) { c.setLineDash(ask ? [] : [5, 4]); c.beginPath(); c.moveTo(x - (ask ? 46 : 26), yr); c.lineTo(x + (ask ? 46 : 26), yr); c.stroke(); } }
      else { c.beginPath(); c.arc(x, yr, 4, 0, 7); c.fill(); }
    } else {
      const ends = d.type === 'len' ? [d.z0, d.z1] : [d.z], yl = y - 10 - (d.plain ? 0 : (level % 2) * 7);
      for (const z of ends) { const ex = this.X(z), top = d.r !== undefined ? this.Y(d.r) : this.Y(Math.max(0, this.rNow(z + 0.05), this.rNow(z - 0.05))); this.lines && this.lines.push([ex - 2, Math.min(top + 5, yl), 4, yl - top]); c.beginPath(); c.moveTo(ex, ask ? this.oy + 2 : Math.min(top + 5, yl)); c.lineTo(ex, yl + 5); c.stroke(); }
      const a = this.X(d.type === 'len' ? d.z0 : 0), b = this.X(d.type === 'len' ? d.z1 : d.z), dir = Math.sign(b - a) || -1;
      if (!d.plain && Math.abs(b - a) > 3) { c.beginPath(); c.moveTo(a, yl); c.lineTo(b, yl); c.stroke(); if (Math.abs(b - a) > 18) { head(b, yl, dir > 0 ? 0 : Math.PI); if (d.type === 'len') head(a, yl, dir > 0 ? Math.PI : 0); else { c.beginPath(); c.arc(a, yl, 3.5, 0, 7); c.fill(); } } }
      const m = d.type === 'len' ? (a + b) / 2 : b; c.beginPath(); c.moveTo(m, yl); c.lineTo(Math.max(t.x + 14, Math.min(t.x + t.w - 14, m)), y); c.stroke();
    }
    c.restore();
  }
  tag(c, t, y, vs) {
    const P = this.P, d = t.d, st = d.state || 'set', x = t.x, w = t.w, h = TAG.h; c.save();
    c.beginPath(); c.roundRect(x, y, w, h, 10);
    if (st === 'ask') { c.shadowColor = P.ask; c.shadowBlur = 22; c.fillStyle = P.askbg; c.fill(); c.shadowBlur = 0; c.strokeStyle = P.ask; c.lineWidth = 3; c.stroke(); }
    else if (st === 'read') { c.fillStyle = P.bg; c.globalAlpha = 0.86; c.fill(); c.globalAlpha = 1; c.strokeStyle = P.line; c.lineWidth = 1; c.stroke(); }
    else { c.fillStyle = P.touch; c.fill(); c.strokeStyle = P.touchLine; c.lineWidth = 1.5; c.stroke(); }
    c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.font = `500 ${TAG.lab}px ${FONT}`; c.fillStyle = st === 'ask' ? P.ask : P.lab; c.fillText(d.label || '', x + TAG.pad, y + 22);
    if (t.empty) { c.font = `500 26px ${FONT}`; c.fillStyle = P.lab; c.textAlign = 'right'; c.fillText(d.none || 'not set', x + w - TAG.pad, y + h - 12); }
    else {
      const m = String(d.value).match(/^(.*?)(\.?0*)$/), keep = st === 'ask' || d.live || !String(d.value).includes('.'), a = keep ? String(d.value) : m[1], b = keep ? '' : m[2]; c.font = `600 ${vs}px ${FONT}`; c.textAlign = 'right';
      const wb = b ? c.measureText(b).width : 0; if (b) { c.fillStyle = P.lab; c.fillText(b, x + w - TAG.pad, y + h - 10); } c.fillStyle = st === 'ask' && d.live ? P.ask : P.txt; c.fillText(a, x + w - TAG.pad - wb, y + h - 10);
    }
    if (d.lock) this.lockOn(c, x + w - 24, y + 8);
    if (d.from && !t.empty) { c.font = `500 17px ${FONT}`; c.textAlign = 'left'; c.fillStyle = P.sec; c.fillText('from part', x + TAG.pad, y + h - 12); }
    c.restore();
  }
  lockOn(c, x, y) { c.strokeStyle = this.P.contour; c.fillStyle = this.P.contour; c.lineWidth = 2; c.beginPath(); c.arc(x + 7, y + 6, 4, Math.PI, 0); c.stroke(); c.fillRect(x, y + 6, 14, 10); }
  tagOf(id) { return this.tags.find((t) => t.id === id) || null; }

  // ---------------------------------------------------------------- the picture under two fingers (editor/gestures.js)
  tagAt(x, y, more = 0) { return this.tags.find((t) => x >= t.x - more && x <= t.x + t.w + more && y >= t.y - more && y <= t.y + t.h + more) || null; }
  zoomBy(f, px, py) { const z = this.toZ(px), r = this.toR(py), k = Math.max(this.fitK * 0.5, Math.min(160, this.k * f)); this.move(k, px + z * k, py - r * k); }
  panBy(dx, dy) { this.move(this.k, this.ox + dx, this.oy + dy); }
  // some of the part always stays in the picture
  move(k, ox, oy) { const W = this.w - this.right, H = this.h - this.botBand; this.free = { k, ox: Math.max(20 + Math.min(0, this.z1) * k, Math.min(W - 20 + this.work * k, ox)), oy: Math.max(20 - this.R * k, Math.min(H - 20, oy)) }; Object.assign(this, this.free); this.touch(); }
  whole() { if (!this.free) return false; this.free = null; this.touch(); return true; }

  // ---------------------------------------------------------------- 3D: the lathe of machine3d.js over the same place
  async ensure3d() {
    if (this.m3) { this.m3box.style.display = ''; return; }
    if (this.m3wait) return; this.m3wait = true;
    try {
      const { Machine3D } = await import('./machine3d.js'); const q = document.createElement('canvas'); q.className = 'pv3d'; q.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
      this.cv.parentElement.append(q); this.m3box = q; this.m3 = new Machine3D(q); if (this.s.view !== '3d') q.style.display = 'none'; this.ask();
    } catch (e) { console.warn('3D view not available', e); this.s.view = 'side'; } finally { this.m3wait = false; }
  }
  draw3d() {
    const s = this.s, m = this.m3, c = this.ctx, bar = s.bar || { d: 30, len: 60 }, P = this.P; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const g = c.createLinearGradient(0, 0, 0, this.h); g.addColorStop(0, '#26313D'); g.addColorStop(1, P.bg); c.fillStyle = g; c.fillRect(0, 0, this.w, this.h); this.tags = []; this.topBand = 0; this.drawTitle(c);
    const allow = -(bar.z0 ?? 0), stick = (s.chuck && s.chuck.jawZ ? s.chuck.jawZ : (bar.len || 60) + 8) + allow, tail = !!(s.tailstock && /centre$/.test(s.tailstock.kind || ''));
    const k = JSON.stringify([bar.d, bar.len, stick, allow, tail]); if (k !== this.m3key) { this.m3key = k; m.partColor = [0.5, 0.7, 0.9]; m.setSetup({ hold: '3jaw', stockD: bar.d, stockLen: stick + 20, stickOut: stick, allowance: allow, tailstock: tail }, s.machine || {}); this.m3tool = this.m3rev = null; const S = m.S; m.yaw = 0.42; m.pitch = 0.78; m.dist = Math.max(300, 3.2 * stick + 2.2 * bar.d); m.target = [(S.holdFace + S.rawFaceX) / 2, -bar.d * 0.3, 292]; }
    const t = s.tool || {}, tk = JSON.stringify([t.shape && t.shape.id, t.live]); if (tk !== this.m3tool) { this.m3tool = tk; m.setTool(t.shape, t.live || null); }
    const r = s.model ? sig(s.model) : '', now = performance.now(); if (s.model && s.model.zAt && r !== this.m3rev && now - (this.m3at || 0) > 250) { this.m3rev = r; this.m3at = now; m.setStock(s.model); }
    if (s.tool) m.setPose({ x: -Math.abs(t.x), z: t.z, angle: s.angle ?? 0 }); else m.draw();
  }
}
const num = (v) => { const s = (Math.round(v * 1000) / 1000).toString(); return s === '-0' ? '0' : s.replace('-', '−'); };
function tinted(hex) { const n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255], f = (q) => `rgb(${c.map((v) => Math.round(q > 1 ? v + (255 - v) * (q - 1) : v * q)).join(',')})`; return [f(1.1), f(1.5), f(1), f(0.6), f(0.3)]; }
export { toolShape, drawTool };
