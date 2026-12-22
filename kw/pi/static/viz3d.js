// 3D view of the finished (or partly machined) part: a revolved mesh built from StockModel.radius(z, θ), so flats,
// keyways and cross holes are real geometry; face holes and slots are dark marks on the face. Plain WebGL 1.

const VS = `attribute vec3 p; attribute vec3 n; attribute float m;
uniform mat4 mvp; uniform mat4 rot; varying vec3 vn; varying float vm; varying vec3 vp;
void main(){ vec4 w = rot * vec4(p,1.0); vp = w.xyz; vn = (rot * vec4(n,0.0)).xyz; vm = m; gl_Position = mvp * w; }`;
const FS = `precision mediump float; varying vec3 vn; varying float vm; varying vec3 vp;
uniform vec3 c0; uniform vec3 c1;
void main(){ vec3 N = normalize(vn); vec3 L = normalize(vec3(0.4,0.8,0.6)); vec3 V = vec3(0.0,0.0,1.0);
 float d = max(dot(N,L),0.0); float s = pow(max(dot(reflect(-L,N),V),0.0), 24.0);
 float band = 0.5 + 0.5*sin(vp.x*0.0); vec3 base = mix(c1, c0, 0.35 + 0.65*d);
 if (vm > 0.5) base = vec3(0.10,0.11,0.13);
 gl_FragColor = vec4(base*(0.35+0.75*d) + vec3(0.9)*s*0.55*(1.0-vm), 1.0); }`;

function hex(c) { const v = parseInt(c.slice(1), 16); return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; }

export class Part3D {
  constructor(canvas) {
    this.cv = canvas;
    const gl = this.gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) { this.failed = true; return; }
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    this.loc = { p: gl.getAttribLocation(pr, 'p'), n: gl.getAttribLocation(pr, 'n'), m: gl.getAttribLocation(pr, 'm'),
      mvp: gl.getUniformLocation(pr, 'mvp'), rot: gl.getUniformLocation(pr, 'rot'), c0: gl.getUniformLocation(pr, 'c0'), c1: gl.getUniformLocation(pr, 'c1') };
    this.buf = { p: gl.createBuffer(), n: gl.createBuffer(), m: gl.createBuffer(), i: gl.createBuffer() };
    this.yaw = -0.6; this.pitch = 0.35; this.spin = 0; this.auto = true; this.count = 0; this.tint = ['#9AA6B2', '#5E6A76'];
    let last = null;
    canvas.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; this.auto = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (!last) return; this.yaw += (e.clientX - last[0]) * 0.01; this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + (e.clientY - last[1]) * 0.01)); last = [e.clientX, e.clientY]; this.draw(); });
    canvas.addEventListener('pointerup', () => { last = null; });
    const loop = () => { if (this.auto && this.count && this.visible()) { this.spin += 0.006; this.draw(); } this.raf = requestAnimationFrame(loop); };
    loop();
  }

  visible() { return this.cv.offsetParent !== null; }

  build(model, tint) {
    if (this.failed || !model) return;
    if (tint) this.tint = tint;
    const NT = 96;
    const zs = [];
    const zFace = model.faceZ();
    for (let i = 0; i < model.n; i += 2) { const z = model.zAt(i); if (z >= zFace - 1e-6 && z <= model.len) zs.push(z); }
    // keep edges sharp: add the exact sample at every radius change
    const P = [], N = [], M = [], I = [];
    const rows = zs.length;
    for (let a = 0; a < rows; a++) {
      for (let t = 0; t <= NT; t++) {
        const th = t * 360 / NT, r = model.radius(zs[a], th), ang = th * Math.PI / 180;
        P.push(-zs[a], r * Math.cos(ang), r * Math.sin(ang)); M.push(0);
      }
    }
    // normals by finite differences on the grid
    const at = (a, t) => [P[(a * (NT + 1) + t) * 3], P[(a * (NT + 1) + t) * 3 + 1], P[(a * (NT + 1) + t) * 3 + 2]];
    for (let a = 0; a < rows; a++) for (let t = 0; t <= NT; t++) {
      const pa = at(Math.min(rows - 1, a + 1), t), pb = at(Math.max(0, a - 1), t), pc = at(a, (t + 1) % (NT + 1) || 1), pd = at(a, t === 0 ? NT - 1 : t - 1);
      const u = [pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]], v = [pc[0] - pd[0], pc[1] - pd[1], pc[2] - pd[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const p = at(a, t), radial = [0, p[1], p[2]];
      if (n[0] * radial[0] + n[1] * radial[1] + n[2] * radial[2] < 0) n = n.map((x) => -x);
      const l = Math.hypot(...n) || 1; N.push(n[0] / l, n[1] / l, n[2] / l);
    }
    for (let a = 0; a < rows - 1; a++) for (let t = 0; t < NT; t++) {
      const i0 = a * (NT + 1) + t, i1 = i0 + 1, i2 = i0 + NT + 1, i3 = i2 + 1;
      I.push(i0, i2, i1, i1, i2, i3);
    }
    // face cap with marks, polar grid
    const base = P.length / 3, NR = 24, r0 = model.radius(zFace + 0.06, 0) || model.rAt(zFace + 0.06);
    for (let k = 0; k <= NR; k++) for (let t = 0; t <= NT; t++) {
      const th = t * 360 / NT, rr = Math.min(k / NR * r0, model.radius(zFace + 0.06, th)), ang = th * Math.PI / 180;
      P.push(-zFace + 0.001, rr * Math.cos(ang), rr * Math.sin(ang)); N.push(1, 0, 0); M.push(model.faceMark(rr, th) ? 1 : 0);
    }
    for (let k = 0; k < NR; k++) for (let t = 0; t < NT; t++) {
      const i0 = base + k * (NT + 1) + t, i1 = i0 + 1, i2 = i0 + NT + 1, i3 = i2 + 1;
      I.push(i0, i1, i2, i1, i3, i2);
    }
    const gl = this.gl;
    this.ext = gl.getExtension('OES_element_index_uint');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.p); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.n); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(N), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.m); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(M), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buf.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(I), gl.STATIC_DRAW);
    this.count = I.length;
    this.size = Math.max(model.len, model.d * 1.3);
    this.center = -(zFace + model.len) / 2;
    this.draw();
  }

  draw() {
    if (this.failed || !this.count) return;
    const gl = this.gl, cv = this.cv, dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth * dpr, h = cv.clientHeight * dpr;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.051, 0.067, 0.09, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.pr);
    const s = 1.7 / this.size, asp = w / h;
    // rotation: spin about the part axis (X), then view yaw/pitch
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const ca = Math.cos(this.spin), sa = Math.sin(this.spin);
    const spin = [1, 0, 0, 0, 0, ca, sa, 0, 0, -sa, ca, 0, 0, 0, 0, 1];
    const tr = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -this.center, 0, 0, 1];
    const yaw = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
    const pit = [1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1];
    const rot = mul(pit, mul(yaw, mul(tr, spin)));
    const proj = [s / asp, 0, 0, 0, 0, s, 0, 0, 0, 0, -s * 0.5, 0, 0, 0, 0, 1];
    gl.uniformMatrix4fv(this.loc.mvp, false, new Float32Array(proj));
    gl.uniformMatrix4fv(this.loc.rot, false, new Float32Array(rot));
    gl.uniform3fv(this.loc.c0, hex(this.tint[0])); gl.uniform3fv(this.loc.c1, hex(this.tint[1]));
    const attr = (b, l, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
    attr(this.buf.p, this.loc.p, 3); attr(this.buf.n, this.loc.n, 3); attr(this.buf.m, this.loc.m, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buf.i);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
  }
}

// column-major 4x4 multiply: a*b
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
