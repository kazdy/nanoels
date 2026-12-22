// Generator G-code i planu ręcznego dla H5 (NanoELS, fork KW).
// Wyjście: tylko to, co firmware KW wykonuje: G21 G90 G18, G94/G95, G0/G1, G32, S/M3/M5 (zalecenie / override),
// M0 (pauza z komunikatem), Y = oś C w stopniach (serwo wrzeciona w trybie pozycyjnym), M2.
//
// Układ współrzędnych ELS:
//  - X to promień ze znakiem. Po zerowaniu ze średnicy narzędzie po stronie operatora ma X = -Ø/2.
//  - Z0 = czoło detalu. Ruch do uchwytu ma w NanoELS znak + (zSign w konfiguracji maszyny).
// Wymiary wejściowe w mm: średnice jako Ø, z = odległość od czoła w stronę uchwytu.

import OPS from './data/ops.json' with { type: 'json' };
import { cutting } from './cutting.js';

export { OPS };

const r3 = (v) => Math.round(v * 1000) / 1000;
export const fmt = (v) => { const s = r3(v).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

// ------------------------------------------------------------------ geometria konturu
// points: [{d, z, c?, r?}] od czoła. Zwraca rozwinięte punkty (fazki i promienie zamienione na odcinki).
export function expandContour(points) {
  const P = points.map((p) => ({ y: Number(p.d) / 2, x: Number(p.z), c: Number(p.c) || 0, r: Number(p.r) || 0 }));
  const out = [];
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    if (i === 0 || i === P.length - 1 || (!p.c && !p.r)) { out.push({ d: 2 * p.y, z: p.x }); continue; }
    const a = P[i - 1], b = P[i + 1];
    const v1 = norm(a.x - p.x, a.y - p.y), v2 = norm(b.x - p.x, b.y - p.y);
    const l1 = Math.hypot(a.x - p.x, a.y - p.y), l2 = Math.hypot(b.x - p.x, b.y - p.y);
    if (p.c) {
      const c = Math.min(p.c, l1 * 0.9, l2 * 0.9);
      out.push({ d: 2 * (p.y + v1.y * c), z: p.x + v1.x * c }, { d: 2 * (p.y + v2.y * c), z: p.x + v2.x * c });
    } else {
      const cosA = v1.x * v2.x + v1.y * v2.y, ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
      const t = Math.min(p.r / Math.tan(ang / 2), l1 * 0.9, l2 * 0.9);
      const r = t * Math.tan(ang / 2);
      const t1 = { x: p.x + v1.x * t, y: p.y + v1.y * t }, t2 = { x: p.x + v2.x * t, y: p.y + v2.y * t };
      const bis = norm(v1.x + v2.x, v1.y + v2.y), dc = r / Math.sin(ang / 2);
      const cx = p.x + bis.x * dc, cy = p.y + bis.y * dc;
      let a1 = Math.atan2(t1.y - cy, t1.x - cx), a2 = Math.atan2(t2.y - cy, t2.x - cx);
      let da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 18)));
      for (let k = 0; k <= n; k++) { const aa = a1 + da * k / n; out.push({ d: 2 * (cy + r * Math.sin(aa)), z: cx + r * Math.cos(aa) }); }
    }
  }
  return out;
}
function norm(x, y) { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; }

export function checkContour(points, stockD) {
  if (!points || points.length < 2) return 'contour needs at least 2 points';
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!(p.d >= 0) || !(p.z >= 0)) return `point ${i + 1}: Ø and Z must be ≥ 0`;
    if (p.d > stockD + 1e-6) return `point ${i + 1}: Ø${fmt(p.d)} is larger than the stock Ø${fmt(stockD)}`;
    if (i > 0 && p.z < points[i - 1].z - 1e-6) return `point ${i + 1}: Z must increase toward the chuck`;
    if (i > 0 && p.d < points[i - 1].d - 1e-6) return `point ${i + 1}: Ø shrinks toward the chuck (undercut): cut it with a Groove operation`;
  }
  return null;
}

// promień konturu w odległości z od czoła (rozwinięte punkty)
function radAt(ex, z) {
  if (z <= ex[0].z) return ex[0].d / 2;
  for (let i = 1; i < ex.length; i++) {
    const a = ex[i - 1], b = ex[i];
    if (z <= b.z + 1e-9) {
      if (b.z - a.z < 1e-9) return Math.max(a.d, b.d) / 2;
      return (a.d + (b.d - a.d) * (z - a.z) / (b.z - a.z)) / 2;
    }
  }
  return ex[ex.length - 1].d / 2;
}
// pierwsze z, w którym kontur osiąga promień y (od czoła), albo koniec konturu
function zReach(ex, y) {
  if (ex[0].d / 2 >= y - 1e-9) return ex[0].z;
  for (let i = 1; i < ex.length; i++) {
    const a = ex[i - 1], b = ex[i];
    if (b.d / 2 >= y - 1e-9) {
      if (Math.abs(b.d - a.d) < 1e-9) return a.z;
      return a.z + (b.z - a.z) * (y - a.d / 2) / (b.d / 2 - a.d / 2);
    }
  }
  return ex[ex.length - 1].z;
}

// ------------------------------------------------------------------ ścieżka
class Path {
  constructor(cfg) { this.cfg = cfg; this.moves = []; this.pos = null; this.c = 0; this.feedMode = null; }
  emit(m) { m.op = this.op; m.tk = this.tk; m.tw = this.tw; m.td = this.td; this.moves.push(m); if (m.d !== undefined) this.pos = { d: m.d, z: m.z }; }
  rapid(d, z) { this.emit({ k: 'G0', d, z, c: this.c, live: this.live }); }
  cut(d, z, f) { this.emit({ k: 'G1', d, z, f, c: this.c, live: this.live }); }
  thread(z, pitch) { this.emit({ k: 'G32', d: this.pos.d, z, f: pitch, c: this.c }); }
  raw(text) { this.moves.push({ k: 'raw', text }); }
  note(text) { this.moves.push({ k: 'note', text }); }
  pause(text) { this.moves.push({ k: 'pause', text, op: this.op }); }
  mode(m) { if (this.feedMode !== m) { this.raw(m); this.feedMode = m; } }
  spindle(rpm) { if (rpm > 0) this.raw(`G97 S${Math.round(rpm)} M3`); }
  index(deg) {
    deg = ((deg % 360) + 360) % 360;
    this.c = deg;
    if (this.cfg.cMode === 'manual') this.pause(`KW C${fmt(deg)} turn the chuck to C=${fmt(deg)} deg and lock`);
    else this.moves.push({ k: 'C', c: deg, f: this.cfg.cFeed });
  }
}

const getP = (o) => {
  const p = {};
  for (const [k, , , def] of OPS[o.op].params) {
    const v = o.p ? o.p[k] : undefined;
    p[k] = v !== undefined && v !== '' && v !== 'auto' ? Number(v) : def;
  }
  return p;
};

// uzupełnia "auto" z danych skrawania
function auto(p, key, value) { if (p[key] === 'auto' || p[key] === undefined || Number.isNaN(p[key])) p[key] = value; }

function cutFor(ctx, o, kind, dia, tool) {
  if (!ctx.material) return null;
  return cutting({ material: ctx.material, toolMat: tool ? tool.material : 'carbide', kind, dia, machine: ctx.machine,
    toolDia: tool ? tool.dia : 0, flutes: tool ? tool.flutes || 2 : 2 });
}

const FALLBACK = { doc: 0.8, f: 0.12, ff: 0.06, fg: 0.04, fd: 0.08, fm: 120, rpm: 600 };

const BUILD = {
  face(P, p, c, ctx, tool) {
    const d0 = ctx.stock.d, cd = cutFor(ctx, null, 'rough', d0, tool);
    auto(p, 'doc', cd ? Math.min(cd.ap, 1) : FALLBACK.doc); auto(p, 'f', cd ? cd.f : FALLBACK.f);
    if (!(p.depth > 0 && p.doc > 0 && p.f > 0)) return 'parameters must be > 0';
    if (p.di < 0 || p.di >= d0) return 'inner Ø out of range';
    const dSafe = d0 + 2 * c.clearX;
    P.mode('G95'); P.spindle(cd ? cd.rpm : FALLBACK.rpm);
    P.rapid(dSafe, -c.clearZ);
    let z = -p.depth;
    while (z < -1e-6) {
      z = Math.min(0, z + p.doc);
      P.rapid(dSafe, z); P.cut(p.di, z, p.f); P.cut(p.di + 1, z - c.clearZ / 2, p.f); P.rapid(dSafe, z - c.clearZ / 2);
    }
    P.rapid(dSafe, -c.clearZ);
    return null;
  },
  contour(P, p, c, ctx, tool) {
    const pts = (ctx.op.points || []).map((q) => ({ d: Number(q.d), z: Number(q.z), c: Number(q.c) || 0, r: Number(q.r) || 0 }));
    const e = checkContour(pts, ctx.stock.d); if (e) return e;
    const cr = cutFor(ctx, null, 'rough', ctx.stock.d, tool), cf = cutFor(ctx, null, 'finish', pts[0].d, tool);
    auto(p, 'doc', cr ? cr.ap : FALLBACK.doc); auto(p, 'f', cr ? cr.f : FALLBACK.f); auto(p, 'ff', cf ? cf.f : FALLBACK.ff);
    if (!(p.doc > 0 && p.f > 0 && p.ff > 0)) return 'parameters must be > 0';
    const ex = expandContour(pts), zs = -c.clearZ, R = ctx.stock.d / 2, dSafe = ctx.stock.d + 2 * c.clearX;
    const minY = Math.min(...ex.map((q) => q.d / 2));
    P.mode('G95');
    if (!p.finishOnly) {
      P.spindle(cr ? cr.rpm : FALLBACK.rpm);
      P.rapid(dSafe, zs);
      // przejścia wzdłuż Z na promieniu y, do miejsca, gdzie kontur (+ naddatek) wychodzi ponad y
      let y = R;
      const yMin = minY + p.allow;
      while (y > yMin + 1e-6) {
        y = Math.max(yMin, y - p.doc);
        const zEnd = zReach(ex, y - p.allow) - p.allow;
        if (zEnd <= 0.05) continue;
        P.rapid(2 * y, zs); P.cut(2 * y, zEnd, p.f);
        P.cut(2 * (y + c.clearX), Math.max(zEnd - c.clearX, 0), p.f);   // odejście pod 45° od odsadzenia
        P.rapid(2 * (y + c.clearX), zs);
      }
    }
    // wykańczanie po konturze
    P.spindle(cf ? cf.rpm : FALLBACK.rpm);
    const first = ex[0];
    P.rapid(Math.max(first.d - 2 * c.clearZ, 0), zs);
    P.cut(first.d, first.z, p.ff);
    for (let i = 1; i < ex.length; i++) P.cut(ex[i].d, ex[i].z, p.ff);
    const last = ex[ex.length - 1];
    if (last.d < ctx.stock.d) P.cut(ctx.stock.d, last.z, p.ff);
    P.cut(dSafe, last.z, p.ff); P.rapid(dSafe, zs);
    ctx.profile = ex;
    return null;
  },
  groove(P, p, c, ctx, tool) {
    const tw = tool && tool.width ? tool.width : 2;
    const cd = cutFor(ctx, null, 'groove', p.d, tool);
    auto(p, 'f', cd ? cd.f : FALLBACK.fg);
    if (!(p.d > 0 && p.dg >= 0 && p.w > 0 && p.f > 0)) return 'parameters must be > 0';
    if (p.dg >= p.d) return 'bottom Ø must be smaller than the part Ø';
    if (tw > p.w + 1e-6) return `tool ${fmt(tw)} mm is wider than the groove`;
    P.mode('G95'); P.spindle(cd ? cd.rpm : FALLBACK.rpm);
    const dSafe = p.d + 2 * c.clearX, zRight = p.z - p.w;
    const plunges = [];
    for (let zz = zRight + tw; zz < p.z - 1e-6; zz += tw * 0.8) plunges.push(zz);
    plunges.push(p.z);
    P.rapid(dSafe, -c.clearZ);
    for (const zl of plunges) {
      const zt = zl - tw;   // prawa krawędź noża
      P.rapid(dSafe, zt);
      let d = p.d; const step = p.peck > 0 ? 2 * p.peck : p.d - p.dg;
      while (d > p.dg + 1e-6) { d = Math.max(p.dg, d - step); P.cut(d, zt, p.f); if (d > p.dg) P.rapid(d + 0.2, zt); }
      P.rapid(dSafe, zt);
    }
    P.rapid(dSafe, -c.clearZ);
    return null;
  },
  cutoff(P, p, c, ctx, tool) {
    const tw = tool && tool.width ? tool.width : 2;
    const cd = cutFor(ctx, null, 'groove', p.d, tool);
    auto(p, 'f', cd ? cd.f * 0.8 : FALLBACK.fg);
    if (!(p.d > 0 && p.z > 0 && p.f > 0)) return 'parameters must be > 0';
    P.mode('G95'); P.spindle(cd ? Math.min(cd.rpm, 800) : 400);
    const dSafe = p.d + 2 * c.clearX, zt = p.z;   // prawa krawędź noża na długości detalu
    P.rapid(dSafe, -c.clearZ); P.rapid(dSafe, zt);
    let d = p.d; const step = p.peck > 0 ? 2 * p.peck : p.d;
    while (d > p.dEnd + 1e-6) { d = Math.max(p.dEnd, d - step); P.cut(d, zt, p.f); if (d > p.dEnd) { P.rapid(d + 0.5, zt); P.cut(d, zt, p.f * 2); } }
    P.rapid(dSafe, zt); P.rapid(dSafe, -c.clearZ);
    void tw;
    return null;
  },
  thread(P, p, c, ctx, tool) {
    if (!(p.d > 0 && p.p > 0 && p.len > 0 && p.first > 0 && p.minDoc > 0)) return 'parameters must be > 0';
    const depth = 0.6134 * p.p;
    if (p.first > depth) return 'first pass is deeper than the thread';
    const cd = cutFor(ctx, null, 'thread', p.d, tool);
    const zs = -Math.max(c.clearZ, 2 * p.p), dSafe = p.d + 2 * c.clearX;
    const depths = [];
    for (let i = 1; i < 300; i++) {
      let dd = p.first * Math.sqrt(i);
      if (depths.length && dd - depths[depths.length - 1] < p.minDoc) dd = depths[depths.length - 1] + p.minDoc;
      if (dd >= depth - 1e-6) { depths.push(depth); break; }
      depths.push(dd);
    }
    for (let s = 0; s < (p.spring | 0); s++) depths.push(depth);
    P.note(`Thread M${fmt(p.d)}x${fmt(p.p)} L${fmt(p.len)}, depth ${fmt(depth)}, ${depths.length} passes`);
    P.mode('G95'); P.spindle(cd ? cd.rpm : 300);
    P.rapid(dSafe, zs);
    for (const dd of depths) { const d = p.d - 2 * dd; P.rapid(d, zs); P.thread(p.len, p.p); P.rapid(dSafe, p.len); P.rapid(dSafe, zs); }
    return null;
  },
  drillFace(P, p, c, ctx, tool) {
    if (!(p.pcd >= 0 && p.n >= 1 && p.depth > 0)) return 'parameters must be > 0';
    const td = tool && tool.dia ? tool.dia : 5;
    if (p.pcd / 2 + td / 2 > ctx.stock.d / 2) return 'holes run off the face';
    const cd = cutFor(ctx, null, tool && tool.kind === 'mill' ? 'mill' : 'drill', td, tool);
    const f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'axial', cd);
    for (let k = 0; k < p.n; k++) {
      P.index(p.a0 + k * 360 / p.n);
      P.rapid(p.pcd, -c.clearZ);
      let z = 0; const step = p.peck > 0 ? p.peck : p.depth;
      while (z < p.depth - 1e-6) { z = Math.min(p.depth, z + step); P.cut(p.pcd, z, f); P.rapid(p.pcd, -c.clearZ); }
    }
    return null;
  },
  drillRadial(P, p, c, ctx, tool) {
    if (!(p.d > 0 && p.n >= 1)) return 'parameters must be > 0';
    const td = tool && tool.dia ? tool.dia : 5;
    const cd = cutFor(ctx, null, tool && tool.kind === 'mill' ? 'mill' : 'drill', td, tool);
    const f = cd ? cd.feedMmMin : FALLBACK.fm;
    const dEnd = p.depth > 0 ? p.d - 2 * p.depth : -td * 0.6;   // na wylot: za oś o ~0,3 średnicy wiertła
    startLive(P, ctx, tool, 'radial', cd);
    const dSafe = p.d + 2 * c.clearX;
    for (let k = 0; k < p.n; k++) {
      P.index(p.a0 + k * 360 / p.n);
      P.rapid(dSafe, p.z);
      let d = p.d; const step = p.peck > 0 ? 2 * p.peck : p.d;
      while (d > dEnd + 1e-6) { d = Math.max(dEnd, d - step); P.cut(d, p.z, f); P.rapid(dSafe, p.z); }
    }
    return null;
  },
  keyway(P, p, c, ctx, tool) {
    if (!tool || tool.kind !== 'mill') return 'needs an end mill from the library (keyway width = mill Ø)';
    if (!(p.d > 0 && p.t > 0 && p.z1 > p.z0 && p.doc > 0)) return 'invalid parameters';
    const cd = cutFor(ctx, null, 'mill', tool.dia, tool), f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'radial', cd);
    const dSafe = p.d + 2 * c.clearX;
    for (let k = 0; k < p.n; k++) {
      P.index(p.a0 + k * 360 / p.n);
      let t = 0;
      while (t < p.t - 1e-6) {
        t = Math.min(p.t, t + p.doc);
        const d = p.d - 2 * t;
        P.rapid(dSafe, p.z0); P.cut(d, p.z0, f / 2); P.cut(d, p.z1, f); P.rapid(dSafe, p.z1);
      }
      P.rapid(dSafe, p.z0);
    }
    return null;
  },
  flats(P, p, c, ctx, tool) {
    if (!tool || tool.kind !== 'mill') return 'needs an end mill from the library';
    if (!(p.d > 0 && p.af > 0 && p.af < p.d && p.n >= 1 && p.z1 > p.z0 && p.doc > 0)) return 'invalid parameters';
    const w = 2 * Math.sqrt((p.d / 2) ** 2 - (p.af / 2) ** 2);
    if (tool.dia < w + 0.5) return `end mill Ø${fmt(tool.dia)} too narrow: the flat is ${fmt(w)} mm wide, needs ≥ Ø${fmt(Math.ceil(w + 0.5))} (no Y axis for a sideways step)`;
    const cd = cutFor(ctx, null, 'mill', tool.dia, tool), f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'radial', cd);
    const dSafe = p.d + 2 * c.clearX;
    for (let k = 0; k < p.n; k++) {
      P.index(p.a0 + k * 360 / p.n);
      let r = p.d / 2;
      while (r > p.af / 2 + 1e-6) {
        r = Math.max(p.af / 2, r - p.doc);
        P.rapid(dSafe, p.z0 - (p.z0 <= 0 ? tool.dia / 2 + c.clearZ : 0));
        P.cut(2 * r, P.pos.z, f / 2); P.cut(2 * r, p.z1, f); P.rapid(dSafe, p.z1);
      }
    }
    ctx.flats = { af: p.af, n: p.n, a0: p.a0, z0: p.z0, z1: p.z1 };
    return null;
  },
  slotFace(P, p, c, ctx, tool) {
    if (!tool || tool.kind !== 'mill') return 'needs an end mill from the library';
    if (!(p.d > 0 && p.depth > 0 && p.doc > 0)) return 'invalid parameters';
    const cd = cutFor(ctx, null, 'mill', tool.dia, tool), f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'axial', cd);
    const reach = p.d + tool.dia + 2 * c.clearX;   // średnica „za krawędzią” z obu stron
    const angles = p.cross ? [p.a0, p.a0 + 90] : [p.a0];
    for (const a of angles) {
      P.index(a);
      let z = 0;
      while (z < p.depth - 1e-6) {
        z = Math.min(p.depth, z + p.doc);
        P.rapid(reach, -c.clearZ); P.rapid(reach, z);
        P.cut(-reach, z, f);                        // przez oś na drugą stronę (X > 0)
        P.rapid(-reach, -c.clearZ); P.rapid(reach, -c.clearZ);
      }
    }
    return null;
  },
};

function startLive(P, ctx, tool, position, cd) {
  P.mode('G94');
  if (ctx.livePos !== position) {
    const rpm = cd ? cd.rpm : 0;
    P.raw('M5');
    P.pause(`KW live tool ${position === 'axial' ? 'AXIAL (face)' : 'RADIAL (OD)'}: ${tool ? tool.id + ' ' + tool.name : 'tool'}, live spindle ~${rpm} rpm`);
    if (ctx.cfg.cMode !== 'manual' && !ctx.cReady) { P.pause('KW Spindle Lock on (position mode) and zero C'); ctx.cReady = true; }
    ctx.livePos = position;
  }
  P.live = position;
}

// ------------------------------------------------------------------ program
// program = { name, title, material, stock:{d,len,faceAllow}, ops:[{op, tool, p, points?}] }
// ctxIn = { machine, materials:[...], tools:[...] }
export function generate(program, ctxIn = {}) {
  const machine = ctxIn.machine || DEFAULT_MACHINE;
  const g = machine.gcode || {};
  const cfg = { zSign: g.zSign || 1, clearX: g.clearX ?? 1, clearZ: g.clearZ ?? 2, cMode: (machine.cAxis && machine.cAxis.mode) || 'axis', cFeed: 1800 };
  const material = (ctxIn.materials || []).find((m) => m.id === program.material) || null;
  const tools = ctxIn.tools || [];
  const stock = { d: Number(program.stock && program.stock.d) || 30, len: Number(program.stock && program.stock.len) || 60 };
  const P = new Path(cfg);
  const errors = [], warnings = [];
  const ctx = { machine, material, stock, cfg, profile: null, flats: null, livePos: null, cReady: false };
  if (!material) warnings.push('no material: feeds and speeds use fallback values');
  let lastTool = null;
  program.ops.forEach((o, i) => {
    if (!OPS[o.op]) { errors.push(`${i + 1}. unknown operation ${o.op}`); return; }
    const tool = tools.find((t) => t.id === o.tool) || null;
    if (OPS[o.op].toolKinds && tool && !OPS[o.op].toolKinds.includes(tool.kind)) warnings.push(`${i + 1}. ${OPS[o.op].name}: tool ${tool.id} (${tool.kind}) does not fit`);
    P.note(`${i + 1}. ${OPS[o.op].name}${tool ? ' - ' + tool.id + ' ' + tool.name : ''}`);
    if (!OPS[o.op].live) { P.live = null; if (ctx.livePos) { P.pause('KW live tool done: Spindle Lock off, live spindle off'); ctx.livePos = null; ctx.cReady = false; } }
    if (tool && tool.id !== lastTool) {
      const off = tool.offX !== undefined || tool.offZ !== undefined;
      P.pause(`KW ${tool.id} ${tool.name}: ${off ? 'mount (offsets from library)' : 'mount, touch off and zero X and Z'}`);
      lastTool = tool.id;
    }
    ctx.op = o; ctx.tool = tool;
    P.op = i; P.tk = tool ? tool.kind : (OPS[o.op].toolKinds || ['turn'])[0]; P.tw = tool ? tool.width : undefined; P.td = tool ? tool.dia : undefined;
    const p = getP(o);
    const err = BUILD[o.op](P, p, cfg, ctx, tool);
    if (err) errors.push(`${i + 1}. ${OPS[o.op].name}: ${err}`);
    o._resolved = p;
  });

  // G-code
  const lines = [`(${(program.title || program.name || 'program').replace(/[()]/g, '')} - kaz_works ELS)`];
  if (material) lines.push(`(material ${material.name.replace(/[()]/g, '')}, stock D${fmt(stock.d)} x ${fmt(stock.len)})`);
  lines.push('G21 G90 G18');
  let len = 0, timeMin = 0, last = null, curTool = null, rpm = 600;
  const sim = [];
  for (const m of P.moves) {
    if (m.k === 'note') { lines.push(`(${m.text.replace(/[()]/g, '')})`); continue; }
    if (m.k === 'raw') { lines.push(m.text); const s = m.text.match(/S(\d+)/); if (s) rpm = Number(s[1]); continue; }
    if (m.k === 'pause') { lines.push(`M0 (${m.text.replace(/[()]/g, '')})`); sim.push({ k: 'pause', text: m.text, op: m.op, line: lines.length }); continue; }
    if (m.k === 'C') { lines.push(`G0 Y${fmt(m.c)} F${m.f}`); sim.push({ k: 'C', c: m.c, op: m.op, line: lines.length }); continue; }
    const tool = curTool;
    const X = -m.d / 2, Z = cfg.zSign * m.z;
    if (m.k === 'G32') lines.push(`G32 Z${fmt(Z)} F${fmt(m.f)}`);
    else if (m.k === 'G0') lines.push(`G0 X${fmt(X)} Z${fmt(Z)}`);
    else lines.push(`G1 X${fmt(X)} Z${fmt(Z)} F${m.f < 5 ? fmt(m.f) : Math.round(m.f)}`);
    if (last) {
      const dl = Math.hypot((m.d - last.d) / 2, m.z - last.z);
      len += dl;
      if (m.k === 'G0') timeMin += dl / 1500;
      else if (m.k === 'G32') timeMin += dl / (m.f * rpm);
      else timeMin += m.f < 5 ? dl / (m.f * rpm) : dl / m.f;
    }
    sim.push({ k: m.k, d: m.d, z: m.z, c: m.c, live: m.live || null, f: m.f, op: m.op, tk: m.tk, tw: m.tw, td: m.td, line: lines.length });
    last = m;
    void tool;
  }
  lines.push('M5', 'M2');
  return { gcode: lines.join('\n') + '\n', moves: sim, errors, warnings, stats: { len, timeMin, lines: lines.length }, stock, profile: ctx.profile, flats: ctx.flats, cfg };
}

// ------------------------------------------------------------------ plan ręczny (prowadzenie DRO)
// step = { axis:'x'|'z'|'c', dia?, pos?, c?, text, stop?:{axis,side,pos}, stopText? }
export function manualPlan(program, ctxIn = {}) {
  const machine = ctxIn.machine || DEFAULT_MACHINE;
  const zSign = (machine.gcode && machine.gcode.zSign) || 1, clearX = 1, clearZ = 2;
  const zSide = zSign > 0 ? 'a' : 'b';
  const material = (ctxIn.materials || []).find((m) => m.id === program.material) || null;
  const tools = ctxIn.tools || [];
  const stock = { d: Number(program.stock && program.stock.d) || 30 };
  const steps = [];
  for (const o of program.ops) {
    const p = getP(o), tool = tools.find((t) => t.id === o.tool) || null;
    const ctx = { machine, material, stock };
    if (tool) steps.push({ axis: 'none', text: `Mount ${tool.id}: ${tool.name}`, tool: tool.id });
    if (o.op === 'contour') {
      const pts = o.points || [];
      if (pts.length < 2) continue;
      const cr = cutFor(ctx, o, 'rough', stock.d, tool);
      auto(p, 'doc', cr ? cr.ap : FALLBACK.doc);
      let dPrev = stock.d;
      // każdy walcowy odcinek Ø d kończący się na z: przejścia od czoła do z, od większej średnicy w dół
      const steps0 = [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (Number(pts[i + 1].d) === Number(pts[i].d) && Number(pts[i + 1].z) > Number(pts[i].z)) steps0.push({ d: Number(pts[i].d), zEnd: Number(pts[i + 1].z) });
      }
      steps0.sort((a, b) => b.d - a.d);
      for (const s of steps0) {
        steps.push({ axis: 'z', pos: -clearZ, text: `Step Ø${fmt(s.d)} to length ${fmt(s.zEnd)}: move in front of the face`,
          stop: { axis: 'z', side: zSide, pos: zSign * s.zEnd }, stopText: `Z stop at ${fmt(s.zEnd)}` });
        let d = dPrev;
        while (d > s.d + 1e-6) { d = Math.max(s.d, d - 2 * p.doc); steps.push({ axis: 'x', dia: d, text: d > s.d ? `Infeed to Ø${fmt(d)}, feed to the stop` : `Last: Ø${fmt(s.d)} (measure and correct)` }); }
        dPrev = s.d;
      }
    } else if (o.op === 'face') {
      steps.push({ axis: 'x', dia: stock.d + 2 * clearX, text: 'Move outside the stock diameter' });
      let z = -p.depth;
      while (z < -1e-6) { z = Math.min(0, z + (p.doc === 'auto' || !(p.doc > 0) ? 0.5 : p.doc)); steps.push({ axis: 'z', pos: zSign * z, text: `Infeed Z ${fmt(z)}, face to center` }); }
    } else if (o.op === 'groove') {
      const tw = tool && tool.width ? tool.width : 2;
      steps.push({ axis: 'z', pos: zSign * (p.z - tw), text: `Groove: tool right edge at Z ${fmt(p.z - tw)}` });
      steps.push({ axis: 'x', dia: p.dg, text: `Plunge to Ø${fmt(p.dg)}` });
      if (p.w > tw) steps.push({ axis: 'z', pos: zSign * (p.z - p.w), text: `Widen the groove to Z ${fmt(p.z - p.w)}` });
    } else if (o.op === 'cutoff') {
      steps.push({ axis: 'z', pos: zSign * p.z, text: `Part off at length ${fmt(p.z)}` });
      steps.push({ axis: 'x', dia: p.dEnd, text: `Plunge to Ø${fmt(p.dEnd)}` });
    } else if (o.op === 'thread') {
      steps.push({ axis: 'z', pos: -zSign * 2 * p.p, text: `Thread: THREAD mode, pitch ${fmt(p.p)}, depth ${fmt(0.6134 * p.p)} (radial)`,
        stop: { axis: 'z', side: zSide, pos: zSign * p.len }, stopText: `Z stop at thread length ${fmt(p.len)}` });
    } else if (o.op === 'drillFace') {
      for (let k = 0; k < p.n; k++) {
        const a = p.a0 + k * 360 / p.n;
        steps.push({ axis: 'c', c: a, text: `Hole ${k + 1}/${p.n}: index to C ${fmt(a)}°` });
        if (k === 0) steps.push({ axis: 'x', dia: p.pcd, text: `X to bolt circle Ø${fmt(p.pcd)}` });
        steps.push({ axis: 'z', pos: zSign * p.depth, text: `Drill to Z ${fmt(p.depth)}` });
        steps.push({ axis: 'z', pos: -zSign * clearZ, text: 'Retract in front of the face' });
      }
    } else if (o.op === 'drillRadial' || o.op === 'keyway' || o.op === 'flats') {
      const n = p.n || 1;
      for (let k = 0; k < n; k++) {
        const a = p.a0 + k * 360 / n;
        steps.push({ axis: 'c', c: a, text: `${OPS[o.op].name} ${k + 1}/${n}: index to C ${fmt(a)}°` });
        if (o.op === 'drillRadial') steps.push({ axis: 'x', dia: p.depth > 0 ? p.d - 2 * p.depth : 0, text: 'Drill radially' });
        if (o.op === 'keyway') { steps.push({ axis: 'z', pos: zSign * p.z0, text: `Keyway start Z ${fmt(p.z0)}` }); steps.push({ axis: 'x', dia: p.d - 2 * p.t, text: `Depth: Ø${fmt(p.d - 2 * p.t)}` }); steps.push({ axis: 'z', pos: zSign * p.z1, text: `Mill to Z ${fmt(p.z1)}` }); }
        if (o.op === 'flats') { steps.push({ axis: 'x', dia: p.af, text: `Flat: X to Ø${fmt(p.af)} (across flats)` }); steps.push({ axis: 'z', pos: zSign * p.z1, text: `Mill to Z ${fmt(p.z1)}` }); }
      }
    } else if (o.op === 'slotFace') {
      steps.push({ axis: 'c', c: p.a0, text: `Slot: C ${fmt(p.a0)}°` });
      steps.push({ axis: 'z', pos: zSign * p.depth, text: `Depth Z ${fmt(p.depth)}` });
      steps.push({ axis: 'x', pos: (p.d + 4) / 2, text: 'Traverse X through the center to the far side' });
    }
  }
  return steps;
}

export const DEFAULT_MACHINE = {
  spindle: { maxRpm: 2000, minRpm: 50, powerKw: 1, efficiency: 0.8 }, chuck: { maxRpm: 3000 },
  liveTool: { maxRpm: 20000 }, cAxis: { mode: 'axis' }, gcode: { zSign: 1, clearX: 1, clearZ: 2 },
};
