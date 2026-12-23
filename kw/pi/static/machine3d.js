// The HBM 250x550 in WebGL, for the Dry run view and the mockup page. Sizes come from the Fusion model
// "Tokarka HBM 250x550" (bed, headstock, tailstock, saddle) and from the Foremka toolpost project (cross slide,
// solid eccentric base, Multifix); the workholding (3-jaw, 4-jaw, faceplate, between centres) and the carriage
// bodies are the same ones dryrun.js checks for collisions, so what you see is what is checked.
// World: X along the bed (headstock at 0), Y depth (operator at -Y), Z up, spindle axis at Y 0 / Z 296.
import { CENTRE_Z, NOSE_X, carriageBodies, resolveSetup, tailBodies } from './dryrun.js';

const VS = `attribute vec3 p; attribute vec3 n; uniform mat4 vp, model; varying vec3 vn; varying vec3 vw;
void main(){ vn = mat3(model) * n; vec4 w = model * vec4(p, 1.0); vw = w.xyz; gl_Position = vp * w; }`;
const FS = `precision mediump float; varying vec3 vn; varying vec3 vw; uniform vec3 col; uniform vec3 eye; uniform float shine;
void main(){ vec3 N = normalize(vn); vec3 V = normalize(eye - vw); if (dot(N, V) < 0.0) N = -N;
 vec3 L = normalize(vec3(-0.35, -0.6, 0.75)); float d = max(dot(N, L), 0.0); float back = max(dot(N, -L), 0.0) * 0.18;
 float s = pow(max(dot(N, normalize(L + V)), 0.0), 40.0) * shine;
 gl_FragColor = vec4(col * (0.30 + 0.72 * d + back) + vec3(s), 1.0); }`;
const LVS = `attribute vec3 p; attribute vec3 c; attribute float i; uniform mat4 vp; uniform float upto; varying vec3 vc; varying float va;
void main(){ vc = c; va = i <= upto ? 1.0 : 0.28; gl_Position = vp * vec4(p, 1.0); gl_Position.z -= 0.0004 * gl_Position.w; }`;
const LFS = `precision mediump float; varying vec3 vc; varying float va; void main(){ gl_FragColor = vec4(vc * va + vec3(0.05) * (1.0 - va), 1.0); }`;

// ---- matrices (column-major)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const RX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
function persp(f, asp, n, fa) { const t = 1 / Math.tan(f / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]; }
function lookAt(e, c, u) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = nrm(sub(e, c)), x = nrm(cr(u, z)), y = cr(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
}
// tool frame (a, c, h) -> world, tip at world (tipX, x, CENTRE_Z); a -> -X, c -> -Y, h -> +Z
const toolM = (tipX, y) => [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, tipX, y, CENTRE_Z, 1];

// ---- geometry: flat arrays [px, py, pz, nx, ny, nz] per vertex
function quad(v, a, b, c, d, n) { for (const p of [a, b, c, a, c, d]) v.push(p[0], p[1], p[2], n[0], n[1], n[2]); }
export function box(x0, x1, y0, y1, z0, z1, v = []) {
  quad(v, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  quad(v, [x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [0, 1, 0]);
  quad(v, [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0]);
  quad(v, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]);
  quad(v, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  quad(v, [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [0, 0, -1]);
  return v;
}
// cylinder / frustum along an axis ('x' | 'y' | 'z'), centred at (u, w) on the other two axes (in x,y,z order),
// from t0 (radius r0) to t1 (radius r1); rFn(theta, r) may shrink the radius per angle (clipped cone)
export function cyl(axis, u, w, t0, t1, r0, r1 = r0, seg = 40, rFn = null, v = []) {
  const P = (t, a, r) => { const cu = u + r * Math.cos(a), cw = w + r * Math.sin(a); return axis === 'x' ? [t, cu, cw] : axis === 'y' ? [cu, t, cw] : [cu, cw, t]; };
  const N = (a, nt, nr) => { const cu = nr * Math.cos(a), cw = nr * Math.sin(a); return axis === 'x' ? [nt, cu, cw] : axis === 'y' ? [cu, nt, cw] : [cu, cw, nt]; };
  const R = (a, r) => (rFn ? rFn(a, r) : r);
  const dl = Math.hypot(t1 - t0, r1 - r0) || 1, nt = (r0 - r1) / dl, nr = (t1 - t0) / dl;
  for (let k = 0; k < seg; k++) {
    const a0 = k / seg * 2 * Math.PI, a1 = (k + 1) / seg * 2 * Math.PI, am = (a0 + a1) / 2;
    const A = P(t0, a0, R(a0, r0)), B = P(t1, a0, R(a0, r1)), C = P(t1, a1, R(a1, r1)), D = P(t0, a1, R(a1, r0));
    const n = N(am, nt, nr); quad(v, A, D, C, B, n);
    const c0 = P(t0, 0, 0), c1 = P(t1, 0, 0), n0 = N(0, -Math.sign(t1 - t0), 0), n1 = N(0, Math.sign(t1 - t0), 0);
    for (const p of [c0, D, A]) v.push(...p, ...n0);
    for (const p of [c1, B, C]) v.push(...p, ...n1);
  }
  return v;
}
// solid of revolution about the spindle axis from a profile [[x, r], ...] (x increasing)
function revolve(profile, seg = 56, v = []) {
  for (let i = 0; i < profile.length - 1; i++) {
    const [xa, ra] = profile[i], [xb, rb] = profile[i + 1];
    if (ra <= 0 && rb <= 0) continue;
    cyl('x', 0, CENTRE_Z, xa, xb, ra, rb, seg, null, v);
  }
  return v;
}

// carriage primitive (tool frame) -> mesh in tool frame (x = a, y = c, z = h)
function primMesh(p, v = []) {
  if (p.t === 'box') return box(p.a[0], p.a[1], p.c[0], p.c[1], p.h[0], p.h[1], v);
  if (p.t === 'acyl') return cyl('x', p.c, p.h, p.a[0], p.a[1], p.r, p.r, 32, null, v);
  if (p.t === 'ccyl') return cyl('y', p.a, p.h, p.c[0], p.c[1], p.r, p.r, 32, null, v);
  if (p.t === 'tcyl') {                                         // a cylinder along x, turned towards the operator
    const n0 = v.length, S = Math.sin(p.ang), K = Math.cos(p.ang); cyl('x', 0, 0, p.s[0], p.s[1], p.r, p.r, 32, null, v);
    for (let i = n0; i < v.length; i += 3) { const s = v[i], w = v[i + 1], n = (i - n0) % 6 === 3; v[i] = -s * K + w * S + (n ? 0 : p.a); v[i + 1] = s * S + w * K + (n ? 0 : p.c); if (!n) v[i + 2] += p.h; }
    return v;
  }
  let rFn = null;
  if (p.clip) {
    const dx = p.clip.a - p.a, dy = p.clip.c - p.c, R2 = p.clip.r ** 2, d2 = dx * dx + dy * dy;
    rFn = (a, r) => { const du = dx * Math.cos(a) + dy * Math.sin(a); return Math.min(r, du + Math.sqrt(Math.max(0, R2 - d2 + du * du))); };
  }
  return cyl('z', p.a, p.c, p.h[0], p.h[1], p.r, p.r1 ?? p.r, 72, rFn, v);
}

const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const NAVY = hex('#22306B'), NAVY2 = hex('#1A2556'), STEEL = hex('#9EA5AF'), DARK = hex('#17191D'), GRAY = hex('#5C626B'), RED = hex('#FF3B30');

export class Machine3D {
  constructor(canvas, { panel = false } = {}) {
    this.cv = canvas;
    const gl = this.gl = canvas.getContext('webgl', { antialias: true });
    this.ok = !!gl;
    if (!gl) return;
    const prog = (vs, fs) => { const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }; const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
    this.pr = prog(VS, FS); this.lp = prog(LVS, LFS);
    const L = (p, a, u) => Object.fromEntries([...a.map((n) => [n, gl.getAttribLocation(p, n)]), ...u.map((n) => [n, gl.getUniformLocation(p, n)])]);
    this.L = L(this.pr, ['p', 'n'], ['vp', 'model', 'col', 'eye', 'shine']);
    this.LL = L(this.lp, ['p', 'c', 'i'], ['vp', 'upto']);
    gl.enable(gl.DEPTH_TEST);
    this.meshes = {}; this.groups = { fixed: [], spin: [], tool: [], saddle: [], part: [], marks: [] };
    this.pose = { x: -20, z: -5, angle: 0 }; this.highlightId = null; this.follow = false; this.pathN = 0; this.upto = 1e9;
    this.yaw = 0.5; this.pitch = 0.42; this.dist = 1300; this.target = [420, 0, 270];
    this.panel = panel;
    this.buildFixed();
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (!drag) return; this.yaw = drag.yaw - (e.clientX - drag.x) * 0.006; this.pitch = Math.max(-0.2, Math.min(1.55, drag.pitch + (e.clientY - drag.y) * 0.005)); this.draw(); });
    canvas.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = Math.max(120, Math.min(2600, this.dist * (1 + Math.sign(e.deltaY) * 0.08))); this.draw(); }, { passive: false });
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(canvas);
  }

  mesh(name, data, color, shine = 0.15) {
    const gl = this.gl, old = this.meshes[name], b = old ? old.buf : gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    this.meshes[name] = { buf: b, n: data.length / 6, color, shine, name };
    return name;
  }

  buildFixed() {
    const v = (...parts) => [].concat(...parts);
    this.mesh('bed', v(box(0, 150, -80, 80, 0, 110), box(850, 1000, -80, 80, 0, 110), box(0, 1000, -70, 70, 100, 150), box(0, 1000, -80, -40, 150, 171), box(0, 1000, 40, 80, 150, 171)), NAVY);
    this.mesh('head', v(box(-135, NOSE_X, -158, 158, 18, 171), box(-135, NOSE_X, -120, 120, 171, 420), cyl('x', 0, CENTRE_Z, 122, NOSE_X, 55, 55, 40)), NAVY2);
    this.mesh('screw', cyl('x', -72, 92, NOSE_X - 10, 1000, 10, 10, 18), STEEL, 0.5);
    this.groups.fixed = ['bed', 'head', 'screw'];
    if (this.panel) {
      this.mesh('panel', v(box(-60, 80, -128, -120, 190, 412), box(-25, 0, 90, 115, 420, 640), box(-160, 120, 60, 80, 600, 760)), DARK);
      this.mesh('screens', v(box(-40, 72, -130, -127, 330, 400), box(-150, 110, 57, 60, 612, 748)), hex('#2A6BC4'), 0.3);
      this.groups.fixed.push('panel', 'screens');
    }
  }

  // workholding + tailstock from a setup (dryrun.resolveSetup)
  setSetup(setup, machine = {}) {
    if (!this.ok) return;
    const S = this.S = resolveSetup(setup, machine);
    const H = S.H, gR = S.gripR, spin = [], fixed = [];
    const nose = S.rot.find((o) => o.name.startsWith('spindle'));
    this.mesh('nose', cyl('x', 0, CENTRE_Z, nose.x0, nose.x1, nose.r, nose.r, 56), GRAY, 0.35); spin.push('nose');
    const at = (ang, r, w, x0, x1, r0, r1) => { // box between radii r0..r1 at angle ang, width w, as triangles rotated about the axis
      const b = box(x0, x1, -w / 2, w / 2, r0, r1), c = Math.cos(ang), s = Math.sin(ang), out = [];
      for (let i = 0; i < b.length; i += 6) { const y = b[i + 1], z = b[i + 2], ny = b[i + 4], nz = b[i + 5]; out.push(b[i], y * c - z * s, CENTRE_Z + y * s + z * c, b[i + 3], ny * c - nz * s, ny * s + nz * c); }
      return out;
    };
    if (S.hold === '3jaw' || S.hold === '4jaw') {
      const body = S.rot.find((o) => o.name === 'chuck body'), jaw = S.rot.find((o) => o.name === 'chuck jaws');
      this.mesh('chuck', revolve([[body.x0, body.r - 4], [body.x0 + 4, body.r], [body.x1 - 3, body.r], [body.x1, body.r - 3]], 64), GRAY, 0.4);
      const n = S.hold === '4jaw' ? 4 : 3, w = S.hold === '4jaw' ? 24 : 20, jv = [];
      for (let k = 0; k < n; k++) {
        const a = k * 2 * Math.PI / n + Math.PI / 2;
        jv.push(...at(a, 0, w, jaw.x0, jaw.x1, gR, gR + H.jawOut * 0.55), ...at(a, 0, w, jaw.x0, jaw.x1 - H.jawL * 0.45, gR + H.jawOut * 0.55 - 0.1, jaw.r));
        jv.push(...at(a, 0, w * 0.7, body.x1 - 6, jaw.x0, gR + 2, Math.min(body.r - 4, jaw.r)));
      }
      this.mesh('jaws', jv, STEEL, 0.55);
      spin.push('chuck', 'jaws');
    } else if (S.hold === 'faceplate') {
      const fp = S.rot.find((o) => o.name === 'faceplate'), cl = S.rot.find((o) => o.name === 'clamps');
      this.mesh('chuck', revolve([[fp.x0, fp.r - 3], [fp.x0 + 3, fp.r], [fp.x1 - 2, fp.r], [fp.x1, fp.r - 2]], 72), GRAY, 0.35);
      const slots = [], clamps = [];
      for (let k = 0; k < 4; k++) slots.push(...at(k * Math.PI / 2 + Math.PI / 4, 0, 14, fp.x1 - 0.2, fp.x1 + 0.3, 40, fp.r - 12));
      for (let k = 0; k < 3; k++) { const a = k * 2 * Math.PI / 3 + 0.3; clamps.push(...at(a, 0, 22, fp.x1, cl.x1 - 8, gR - 6, cl.r), ...at(a, 0, 14, fp.x1, cl.x1, cl.r - 12, cl.r - 4)); }
      this.mesh('slots', slots, DARK); this.mesh('jaws', clamps, hex('#B8892E'), 0.4);
      spin.push('chuck', 'slots', 'jaws');
    } else {
      const dp = S.rot.find((o) => o.name === 'drive plate'), hc = S.rot.find((o) => o.name === 'headstock centre'), dog = S.rot.find((o) => o.name === 'lathe dog');
      this.mesh('chuck', revolve([[dp.x0, dp.r - 3], [dp.x0 + 3, dp.r], [dp.x1, dp.r]], 64).concat(revolve([[hc.x0, 12], [hc.x1 - 3, 6], [hc.x1, 0.5]], 32)), GRAY, 0.4);
      this.mesh('jaws', revolve([[dog.x0 + 2, gR + 8], [dog.x1 - 6, gR + 8]], 40).concat(at(0, 0, 12, dog.x0 - 4, dog.x1 - 8, gR + 4, dog.r), at(0.0, 0, 8, dp.x1, dog.x0 + 4, dog.r - 12, dog.r - 4)), hex('#8D949E'), 0.45);
      spin.push('chuck', 'jaws');
    }
    this.groups.spin = spin; this.groups.hold = fixed; this.tailKey = null;
    this.setTail(S.tail ? 'support' : null, setup.tailTool);
    this.setLimits(this.limits);
    this.draw();
  }

  // tailstock: 'support' = the centre holds the part, a tool { kind, d, out, z: depth } = drilling, null = parked at the bed end
  setTail(what, centre = null) {
    if (!this.ok || !this.S) return;
    const S = this.S, sup = what === 'support', tool = sup ? centre || this.centre || { kind: 'livecentre' } : what; if (centre) this.centre = centre;
    const key = JSON.stringify([sup, tool]); if (key === this.tailKey) return; this.tailKey = key;
    const L = tool ? tailBodies(S.T, tool, S.faceX + (sup ? S.rawFaceX - S.faceX : 0) - (sup ? 0 : tool.z || 0)) : null, tsX = L ? L.find((o) => o.box).x0 : 837;
    this.mesh('tail', [].concat(box(tsX + 42, tsX + 152, -60, 60, 171, 212), box(tsX, tsX + 152, -45, 45, 212, 322), cyl('x', 0, CENTRE_Z, tsX + 152, tsX + 205, 22, 22, 24), cyl('x', 0, CENTRE_Z, tsX + 205, tsX + 221, 50, 50, 36)), NAVY);
    let q;
    if (L) {
      q = revolve(L.filter((o) => !o.box).map((o) => [[o.x0, o.r], [o.x1, o.r]]).flat());
      if (tool.kind === 'drill') { const f = L[0], tip = 0.3 * 2 * f.r; q = q.concat(revolve([[f.x0 - tip, 0.05], [f.x0, f.r]], 32)); }
    } else q = revolve([[tsX - 37, 16], [tsX, 16]]).concat(revolve([[tsX - 52, 0.5], [tsX - 37, 10]], 32));
    this.mesh('quill', q, STEEL, 0.5); this.groups.hold = ['tail', 'quill'];
    this.draw();
  }

  // limits set on the machine: a red ring around the chuck side that the tool may not pass (z of the program frame)
  setLimits(lim) {
    this.limits = lim; if (!this.ok || !this.S) return; const v = [], f = this.S.faceX;
    if (lim && typeof lim.chuck === 'number') { const x = f - lim.chuck, R = this.S.H.bodyD ? this.S.H.bodyD / 2 + 12 : 75; for (let k = 0; k < 48; k += 2) { const a = k / 48 * 2 * Math.PI, b = (k + 1) / 48 * 2 * Math.PI, P = (q, t, xx) => [xx, q * Math.cos(t), CENTRE_Z + q * Math.sin(t)]; quad(v, P(R, a, x), P(R, b, x), P(R + 7, b, x), P(R + 7, a, x), [1, 0, 0]); } }
    this.mesh('limits', v, RED, 0.2); this.groups.limits = ['limits'];
  }

  // carriage bodies for the current tool (tool library entry) and live tool position
  setTool(tool, live = null) {
    if (!this.ok) return;
    const bodies = carriageBodies(tool, live), toolNames = [], saddle = [];
    for (const b of bodies) {
      const v = []; for (const p of b.prims) primMesh(p, v);
      this.mesh('b-' + b.id, v, hex(b.color), b.id === 'insert' ? 0.7 : 0.3);
      this.meshes['b-' + b.id].bodyId = b.id;
      (b.absC ? saddle : toolNames).push('b-' + b.id);
    }
    // apron and handwheels (looks only)
    this.mesh('apron', [].concat(box(-176.6, 30.4, 54, 100, -246, -125)), NAVY2);
    this.mesh('wheel', cyl('y', -1.6, -212, 124, 142, 50, 50, 40).concat(cyl('y', -1.6, -212, 100, 124, 24, 24, 28)), STEEL, 0.4);
    this.mesh('xwheel', cyl('y', -63.6, -88, 158, 168, 32, 32, 36).concat(cyl('y', -63.6, -88, 133, 158, 12, 12, 20)), STEEL, 0.4);
    saddle.push('apron', 'wheel'); toolNames.push('xwheel');
    this.groups.tool = toolNames; this.groups.saddle = saddle;
    this.draw();
  }

  // the part from a StockModel (stock.js): z from Z0 toward the chuck
  setStock(model, max = 1600) {
    if (!this.ok || !this.S) return;
    this.stockModel = model;
    const faceX = this.S.faceX, v = [], NT = 48;
    const zs = [];
    let prev = -1;
    const hasLive = model.flats || model.keyways.length || model.radialHoles.length || (model.angled && model.angled.length);
    for (let i = 0; i < model.n; i++) {
      const r = model.r[i];
      if (r <= 0) { prev = r; continue; }
      const z = model.zAt(i);
      if (prev <= 0 || Math.abs(r - prev) > 1e-4) { if (prev > 0) zs.push([z, prev]); zs.push([z, r]); }
      else if (hasLive && i % 10 === 0) zs.push([z, r]);
      prev = r;
    }
    if (prev > 0) zs.push([model.zAt(model.n - 1), prev]);
    if (zs.length > max) { const k = Math.ceil(zs.length / max); for (let i = zs.length - 2; i > 0; i--) if (i % k && zs[i][0] !== zs[i + 1][0] && zs[i][0] !== zs[i - 1][0]) zs.splice(i, 1); }
    const rad = (z, r, th) => (hasLive ? model.radius(z, -th * 180 / Math.PI) : r);         // seen from the tailstock C grows clockwise, th counts the other way
    for (let i = 0; i < zs.length - 1; i++) {
      const [za, ra] = zs[i], [zb, rb] = zs[i + 1];
      for (let k = 0; k < NT; k++) {
        const a0 = k / NT * 2 * Math.PI, a1 = (k + 1) / NT * 2 * Math.PI;
        const P = (z, r, a) => { const rr = Math.abs(za - zb) < 1e-9 ? r : rad(z + (z === za ? 0.001 : -0.001), r, a); return [faceX - z, rr * Math.cos(a), CENTRE_Z + rr * Math.sin(a)]; };
        const dr = rb - ra, dz = zb - za, l = Math.hypot(dr, dz) || 1, am = (a0 + a1) / 2;
        quad(v, P(za, ra, a0), P(za, ra, a1), P(zb, rb, a1), P(zb, rb, a0), [dr / l, dz / l * Math.cos(am), dz / l * Math.sin(am)]);
      }
    }
    if (zs.length) {    // face
      const [z0, r0] = zs[0];
      for (let k = 0; k < NT; k++) {
        const a0 = k / NT * 2 * Math.PI, a1 = (k + 1) / NT * 2 * Math.PI;
        const ra0 = rad(z0 + 0.01, r0, a0), ra1 = rad(z0 + 0.01, r0, a1);
        for (const p of [[faceX - z0, 0, CENTRE_Z], [faceX - z0, ra0 * Math.cos(a0), CENTRE_Z + ra0 * Math.sin(a0)], [faceX - z0, ra1 * Math.cos(a1), CENTRE_Z + ra1 * Math.sin(a1)]]) v.push(...p, 1, 0, 0);
      }
    }
    this.mesh('part', v, this.partColor || hex('#B9C0C9'), 0.6);
    this.groups.part = ['part'];
    this.draw();
  }

  // toolpath from dryRun segments
  setPath(segs) {
    if (!this.ok || !this.S) return;
    const gl = this.gl, f = this.S.faceX, p = [], c = [], idx = [];
    const col = { G0: [0.9, 0.33, 0.29], G1: [1.0, 0.83, 0.36], G32: [1.0, 0.83, 0.36] };   // same colours as in the drawing: rapid red, cut yellow
    for (const s of segs) {
      if (s.k === 'pause' || s.k === 'C' || s.k === 'TAP') continue;
      const cc = col[s.k] || col.G1;
      p.push(f - s.z0, s.x0, CENTRE_Z, f - s.z1, s.x1, CENTRE_Z); c.push(...cc, ...cc); idx.push(s.i, s.i);
    }
    if (!this.lbuf) this.lbuf = { p: gl.createBuffer(), c: gl.createBuffer(), i: gl.createBuffer() };
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lbuf.p); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lbuf.c); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(c), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lbuf.i); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(idx), gl.STATIC_DRAW);
    this.pathN = p.length / 3;
    this.draw();
  }

  // red markers where something hits (events with x, z)
  setMarks(events) {
    if (!this.ok || !this.S) return;
    const v = [], f = this.S.faceX;
    for (const e of events) {
      if (e.x === undefined) continue;
      const X = f - e.z, Y = e.x, Z = CENTRE_Z, s = 3.2;
      const pts = [[X + s, Y, Z], [X - s, Y, Z], [X, Y + s, Z], [X, Y - s, Z], [X, Y, Z + s], [X, Y, Z - s]];
      for (const [a, b, c] of [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]) {
        const A = pts[a], B = pts[b], C = pts[c], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
        for (const P of [A, B, C]) v.push(...P, n[0] / l, n[1] / l, n[2] / l);
      }
    }
    this.mesh('marks', v, RED, 0.5); this.groups.marks = ['marks'];
    this.draw();
  }

  setPose({ x, z, angle = this.pose.angle }) {
    this.pose = { x, z, angle };
    if (this.follow && this.S) this.target = [this.S.faceX - z, x * 0.5, CENTRE_Z];
    this.draw();
  }
  highlight(bodyId) { this.highlightId = bodyId || null; this.draw(); }
  setUpto(i) { this.upto = i; this.draw(); }

  frame(view) {
    const S = this.S, tipX = S ? S.faceX - this.pose.z : 400;
    const V = {
      overview: [0.5, 0.42, 1300, [430, 0, 270]],
      tool: [0.55, 0.55, 260, [tipX, this.pose.x * 0.5, CENTRE_Z]],
      top: [0.0, 1.52, 520, [tipX + 20, -40, CENTRE_Z]],
      front: [0.02, 0.12, 640, [tipX, 0, CENTRE_Z]],
      setup: [0.62, 0.36, S ? Math.max(330, Math.min(620, 250 + 2 * S.stickOut)) : 620, [S ? S.holdFace + S.stickOut * 0.45 : 300, -18, CENTRE_Z - 14]],
      panel: [-0.6, 0.22, 900, [40, -60, 330]],
    }[view];
    if (!V) return;
    this.follow = view === 'tool';
    [this.yaw, this.pitch, this.dist, this.target] = V; this.target = [...this.target]; this.draw();
  }

  draw() {
    const gl = this.gl; if (!gl) return;
    const w = this.cv.clientWidth, h = this.cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (this.cv.width !== Math.round(w * dpr) || this.cv.height !== Math.round(h * dpr)) { this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr); }
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const t = this.target, cp = Math.cos(this.pitch);
    const e = [t[0] + this.dist * cp * Math.sin(this.yaw), t[1] - this.dist * cp * Math.cos(this.yaw), t[2] + this.dist * Math.sin(this.pitch)];
    const up = this.pitch > 1.45 ? [-Math.sin(this.yaw), Math.cos(this.yaw), 0] : [0, 0, 1];
    const vp = mul(persp(0.62, w / h, 10, 8000), lookAt(e, t, up));
    gl.useProgram(this.pr);
    gl.uniform3fv(this.L.eye, e); gl.uniformMatrix4fv(this.L.vp, false, vp);
    const draw = (name, model = I4()) => {
      const m = this.meshes[name]; if (!m || !m.n) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
      gl.enableVertexAttribArray(this.L.p); gl.vertexAttribPointer(this.L.p, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(this.L.n); gl.vertexAttribPointer(this.L.n, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(this.L.model, false, model);
      gl.uniform3fv(this.L.col, m.bodyId && m.bodyId === this.highlightId ? RED : m.color); gl.uniform1f(this.L.shine, m.shine);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    };
    for (const n of this.groups.fixed) draw(n);
    for (const n of this.groups.hold || []) draw(n);
    const spin = mul(T(0, 0, CENTRE_Z), mul(RX(this.pose.angle * Math.PI / 180), T(0, 0, -CENTRE_Z)));
    for (const n of this.groups.spin) draw(n, spin);
    for (const n of this.groups.part) draw(n, spin);
    if (this.S) {
      const tipX = this.S.faceX - this.pose.z;
      for (const n of this.groups.tool) draw(n, toolM(tipX, this.pose.x));
      for (const n of this.groups.saddle) draw(n, toolM(tipX, 0));
    }
    for (const n of this.groups.limits || []) draw(n);
    for (const n of this.groups.marks) draw(n);
    if (this.pathN) {
      gl.useProgram(this.lp);
      gl.uniformMatrix4fv(this.LL.vp, false, vp); gl.uniform1f(this.LL.upto, this.upto);
      const at = (b, l, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
      at(this.lbuf.p, this.LL.p, 3); at(this.lbuf.c, this.LL.c, 3); at(this.lbuf.i, this.LL.i, 1);
      gl.drawArrays(gl.LINES, 0, this.pathN);
      gl.disableVertexAttribArray(this.LL.c); gl.disableVertexAttribArray(this.LL.i);
    }
  }
}
