// Generator G-code i planu ręcznego dla H5 (NanoELS, fork KW).
// Wyjście: tylko to, co firmware KW wykonuje: G21 G90 G18, G94/G95, G0/G1, G32, S/M3/M5 (zalecenie / override),
// M0 (pauza z komunikatem), Y = oś C w stopniach (serwo wrzeciona w trybie pozycyjnym), M2.
//
// Układ współrzędnych ELS:
//  - X to promień ze znakiem. Po zerowaniu ze średnicy narzędzie po stronie operatora ma X = -Ø/2.
//  - Z0 = czoło detalu. Ruch do uchwytu ma w NanoELS znak + (zSign w konfiguracji maszyny).
//  - Z of a grooving blade is its CHUCK-SIDE edge (the one that touches the face), like the CUTOFF mode of the panel:
//    touch the face, Z = 0, for every tool the same.
// Wymiary wejściowe w mm: średnice jako Ø, z = odległość od czoła w stronę uchwytu.
//
// Safe moves (T/review/reports/machinist.md 7, 8): between tools and operations X goes out first, then Z, then X in;
// inside a hole X goes to the axis, then Z out, and after a pause Z out in front of the face comes first. Before a tool change: X out, spindle off (M5), then to the change place
// (machine.toolChange, default Ø + 80 and Z -60). After a pause every move has one axis only until the tool is
// back at a known place: nobody knows where it was left after touching off.
//
// Lines only for the apps, the firmware skips them: (@part ...), (@op 2 contour T1 Turn), (@pause tool id=T3 ...).
// The pause format is described in stock.js (parseTag, pauseInfo) and T/review/build-P/notes.md.

import { THREADS, TAP_RPM, isTapDie, labelOf, barFor, tapRpm, turnsFor, g84 } from './tapdie.js';
import { applyTo } from './rerun.js';
import OPS from './data/ops.json' with { type: 'json' };
import { cutting, powerAt, evenPasses, threadDepths, undercutFor } from './cutting.js';
import { parseGcode, timeMoves, START_POS } from './stock.js';
import * as TH from './threads.js';

export { OPS };

const r3 = (v) => Math.round(v * 1000) / 1000;
export const fmt = (v) => { const s = r3(v).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

// ------------------------------------------------------------------ geometria konturu
// points: [{d, z, c?, r?}] od czoła. Zwraca rozwinięte punkty (fazki i promienie zamienione na odcinki).
// The first point may have a chamfer or radius too: its other side is the face.
export function expandContour(points, inside = false) {
  const P = points.map((p) => ({ y: Number(p.d) / 2, x: Number(p.z), c: Number(p.c) || 0, r: Number(p.r) || 0 }));
  const out = [], front = P.length > 1 && (P[0].c || P[0].r);
  if (front) P.unshift({ y: inside ? P[0].y + 3 * (P[0].c || P[0].r) : 0, x: P[0].x, c: 0, r: 0 });
  // how much of its two sides every corner takes; two corners on a short side share it instead of crossing
  const take = P.map((p, i) => {
    if (i === 0 || i === P.length - 1 || (!p.c && !p.r)) return 0; if (p.c) return p.c;
    const v1 = norm(P[i - 1].x - p.x, P[i - 1].y - p.y), v2 = norm(P[i + 1].x - p.x, P[i + 1].y - p.y); return p.r / Math.tan(Math.acos(Math.max(-1, Math.min(1, v1.x * v2.x + v1.y * v2.y))) / 2);
  });
  const fit = take.map(() => 1);
  for (let i = 1; i < P.length; i++) { const l = Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y), s = take[i - 1] + take[i]; if (s > l) { const k = 0.999 * l / s; fit[i - 1] = Math.min(fit[i - 1], k); fit[i] = Math.min(fit[i], k); } }
  for (let i = front ? 1 : 0; i < P.length; i++) {
    const p = P[i];
    if (i === 0 || i === P.length - 1 || (!p.c && !p.r)) { out.push({ d: 2 * p.y, z: p.x }); continue; }
    const a = P[i - 1], b = P[i + 1];
    const v1 = norm(a.x - p.x, a.y - p.y), v2 = norm(b.x - p.x, b.y - p.y);
    const l1 = Math.hypot(a.x - p.x, a.y - p.y), l2 = Math.hypot(b.x - p.x, b.y - p.y);
    if (p.c) {
      const c = Math.min(p.c * fit[i], l1, l2);
      out.push({ d: 2 * (p.y + v1.y * c), z: p.x + v1.x * c }, { d: 2 * (p.y + v2.y * c), z: p.x + v2.x * c });
    } else {
      const cosA = v1.x * v2.x + v1.y * v2.y, ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
      const t = Math.min(take[i] * fit[i], l1, l2);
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

const SHRINK = (inside) => (inside ? 'grows' : 'shrinks');
export function checkContour(points, stockD, inside = false) {
  if (!points || points.length < 2) return 'needs at least one step';
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!(p.d >= 0) || !(p.z >= 0)) return `point ${i + 1}: Ø and Z must be 0 or more`;
    if (!inside && p.d > stockD + 1e-6) return `Ø${fmt(p.d)} is bigger than the bar Ø${fmt(stockD)}`;
    if (i > 0 && p.z < points[i - 1].z - 1e-6) return `step ${i}: Z must grow towards the chuck`;
    if (i > 0 && (inside ? p.d > points[i - 1].d + 1e-6 : p.d < points[i - 1].d - 1e-6)) return `Ø ${SHRINK(inside)} towards the chuck at Z ${fmt(p.z)} (undercut): ${inside ? 'the bar cannot get there' : 'use Groove there'}`;
  }
  return null;
}

// Steps <-> points of a Turn or Bore operation. step: { d, z0, z, d1 (Ø at the chuck side when it is a taper),
// edge: { c | r } (its corner at the tailstock side), corner: r in the shoulder at its chuck side }; last: Ø where the cut ends.
export function stepsOf(points) {
  const S = [], P = points.map((p) => ({ ...p, d: Number(p.d), z: Number(p.z), c: Number(p.c) || 0, r: Number(p.r) || 0 }));
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1], b = P[i];
    if (b.z - a.z < 1e-6) continue;
    S.push({ d: a.d, z0: a.z, z: b.z, d1: b.d, i0: i - 1, i1: i, edge: a.c ? { c: a.c } : a.r ? { r: a.r } : null, corner: b.r && P[i + 1] && Math.abs(P[i + 1].z - b.z) < 1e-6 ? b.r : 0 });
  }
  return { steps: S, last: P.length ? P[P.length - 1].d : 0 };
}
export function pointsOf({ steps, last }) {
  const P = []; let z = 0;
  for (const s of steps) {
    const a = { d: s.d, z }; if (s.edge && s.edge.c) a.c = s.edge.c; else if (s.edge && s.edge.r) a.r = s.edge.r;
    const b = { d: s.d1 ?? s.d, z: s.z }; if (s.corner) b.r = s.corner;
    const p = P[P.length - 1]; if (p && Math.abs(p.d - a.d) < 1e-6 && Math.abs(p.z - a.z) < 1e-6) { if (a.c) p.c = a.c; if (a.r) p.r = a.r; } else P.push(a);
    P.push(b); z = s.z;
  }
  if (last !== undefined && last !== null && P.length && Math.abs(P[P.length - 1].d - last) > 1e-6) P.push({ d: last, z });
  return P;
}
export const angleOfStep = (s) => Math.atan2(Math.abs((s.d1 ?? s.d) - s.d) / 2, s.z - s.z0) * 180 / Math.PI;

// Path of the programmed tool point so that the round nose (radius nr) touches the contour: each piece moves by
// nr x (normal + the corner of the tool), then neighbours are joined again. Without it a 0.5 chamfer comes out 0.27 with R0.4.
// off: keep this distance from the contour (semi-finish cut).
export function noseShift(ex, nr, inside = false, off = 0) {
  if (!(nr + off > 0) || ex.length < 2) return ex.map((p) => ({ ...p }));
  const g = inside ? -1 : 1, P = ex.map((p) => ({ z: p.z, r: g * p.d / 2 })).filter((p, i, a) => !i || Math.hypot(p.z - a[i - 1].z, p.r - a[i - 1].r) > 1e-6);
  if (P.length < 2) return ex.map((p) => ({ ...p }));
  const L = [];
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1], b = P[i], l = Math.hypot(b.z - a.z, b.r - a.r), tz = (b.z - a.z) / l, tr = (b.r - a.r) / l;   // outward normal (-tr, tz)
    const oz = nr - (nr + off) * tr, or = (nr + off) * tz - nr;
    L.push({ z: a.z + oz, r: a.r + or, z1: b.z + oz, r1: b.r + or, tz, tr });
  }
  const out = [{ z: L[0].z, r: L[0].r }];
  for (let i = 1; i < L.length; i++) {
    const p = L[i - 1], q = L[i], det = p.tz * q.tr - p.tr * q.tz;
    if (Math.abs(det) < 1e-6) { out.push({ z: q.z, r: q.r }); continue; }
    const t = ((q.z - p.z) * q.tr - (q.r - p.r) * q.tz) / det;
    out.push({ z: p.z + p.tz * t, r: p.r + p.tr * t });
  }
  const e = L[L.length - 1]; out.push({ z: e.z1, r: e.r1 });
  for (let i = 1; i < out.length; i++) { out[i].z = Math.max(out[i].z, out[i - 1].z); out[i].r = Math.max(out[i].r, out[i - 1].r); }   // never back, also at tiny pieces
  const zl = ex[ex.length - 1].z - off;                          // the tool never goes deeper than the contour
  return out.map((p) => ({ d: Math.max(inside ? 0 : -2 * nr, 2 * g * p.r), z: Math.min(zl, p.z) })   /* a ball end: the point of a round nose goes past the centre */);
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

// how far the contour of a hole is at least as big as y (radius), from the face
function zReachIn(ex, y) {
  let z = -1;
  if (ex[0].d / 2 < y - 1e-9) return z;
  z = ex[0].z;
  for (let i = 1; i < ex.length; i++) {
    const a = ex[i - 1], b = ex[i];
    if (b.d / 2 >= y - 1e-9) { z = b.z; continue; }
    return Math.abs(b.d - a.d) < 1e-9 ? z : a.z + (b.z - a.z) * (a.d / 2 - y) / (a.d / 2 - b.d / 2);
  }
  return z;
}

// ------------------------------------------------------------------ threads
// Ø at the bottom (bolt) or at the tip of the tool (nut), one rule with the panel: threads.js / h5/kw_ui.cpp.
// sharp = 60 degree tip with R 0.05 (AG60, ground tool): 0.7578 P - 0.05 per side outside, 0.6495 P - 0.05 inside.
export function threadEnd(d, p, { sharp = false, inside = false } = {}) {
  const k = { label: '', dia: Number(d), pitch: Number(p) };
  return inside ? TH.tipDia(k, sharp) : TH.rootDia(k, sharp);
}
export const threadHole = (d, p) => Math.round(TH.boreDia({ label: '', dia: Number(d), pitch: Number(p) }) * 100) / 100;
// bar for an outside thread: the same rule as on the panel and in Lathe (threads.js prepDia, 0.1 P under the nominal size),
// inside 6g from M3 to M24 (M16: 15.8, limits 15.682 to 15.962 in the Ganter table)
export const threadBar = (d, p) => TH.prepDia({ label: '', dia: Number(d), pitch: Number(p) }, true);
export const isSharp = (tool) => !!tool && (tool.sharp ?? /A[G]?60|A60|ground/i.test(`${tool.insert || ''} ${tool.name || ''}`));

// ------------------------------------------------------------------ pause texts: the action first, 120 characters at most
const plain = (s) => String(s || '').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
const bytes = (s) => new TextEncoder().encode(s).length;
const cutTo = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, ''));
export const toolWords = (t) => {
  if (!t) return 'the tool';
  if (t.kind === 'groove') return `grooving ${fmt(t.width || 2)} mm`;
  if (t.kind === 'thread') return t.inside ? 'inside threading' : 'threading 60°';
  if (t.kind === 'mill') return `${fmt(t.dia || 6)} mm end mill`;
  if (t.kind === 'drill' && t.slot !== 'tail') return `${fmt(t.dia || 5)} mm drill`;
  return cutTo(plain(t.name), 34);
};
const TAIL_WORDS = { centredrill: 'centre drill', drill: 'drill', reamer: 'reamer', tap: 'tap', endmill: 'end mill', livecentre: 'live centre', deadcentre: 'dead centre', die: 'die' };
export const tailWords = (t) => (t.kind === 'livecentre' || t.kind === 'deadcentre' ? TAIL_WORDS[t.kind] : `${TAIL_WORDS[t.kind] || 'tool'} ${isTapDie(t) ? `${labelOf(t.d, t.pitch || threadPitch(t.d)).replace('×', 'x')}${t.left ? ' left' : ''}` : `Ø${fmt(t.d)}`}`);
const TOUCH = {                                             // zf: Z of the face the tool can touch now
  groove: (t, zf) => (zf ? `Touch the Ø. Chuck side of the blade on the raw face: type Z ${fmt(zf)}` : 'Touch the Ø, touch the face with the chuck side of the blade'),
  thread: (t, zf) => `Touch the ${t.inside ? 'hole' : 'Ø'}. Tip level with the face: Z ${fmt(zf)}`,
  bore: (t, zf) => `Touch the hole, measure it. Touch the face: Z ${fmt(zf)}`,
  turn: (t, zf) => (zf ? `Touch the Ø. Touch the raw face: type Z ${fmt(zf)}` : 'Touch the Ø, touch the face'),
};
export const high = (y) => `${y > 0 ? '+' : ''}${(y || 0).toFixed(3)}`;   // height above the centre line, always with its sign
const tag = (what, o) => `@pause ${what} ${Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${typeof v === 'number' ? fmt(v) : String(v).replace(/[\s()=]+/g, '_')}`).join(' ')}`.trim();
export const TEXT = {
  tool: (t, zf) => `Mount ${t.id}: ${toolWords(t)}. ${(TOUCH[t.kind] || TOUCH.turn)(t, zf)}${(t.kind === 'turn' || t.kind === 'groove') && !zf ? ', then START' : '. Then START'}`,
  live: (t, side, rpm, ang) => `Mount the live tool ${side === 'front' ? 'from the front' : side === 'angle' ? `turned ${fmt(ang)}° between the chuck and you` : 'from the side'}: ${toolWords(t)}${rpm ? `, ${rpm} rpm` : ''}. Tip on centre, then START`,
  height: (y) => `Set the height to ${high(y)}, ${y > 0 ? 'above' : y < 0 ? 'below' : 'on'} the centre line, then START`,
};

// ------------------------------------------------------------------ path
// The start after a touch-off (the owner, 2026-12-26): the tool touches the material and only the ELS knows where, so it first goes away from there, 1 mm out and 1 mm to the
// tailstock (G29.1, never past a limit; in a hole to the centre line), then to bar Ø + 2 and in front of the face, one axis at a time, and only there the spindle starts.
export const awayLine = (inside = false, support = false) => `G29.1 P${inside ? -0.5 : 1} Q${support ? 0.3 : 1}`;
class Path {
  constructor(cfg, stockD) { this.cfg = cfg; this.moves = []; this.pos = null; this.c = 0; this.feedMode = null; this.out = stockD + 2 * cfg.clearX; }
  emit(m) { m.op = this.op; m.tk = this.tk; m.tw = this.tw; m.td = this.td; m.nr = this.nr; if (this.live) { m.y = this.hy || 0; if (this.live === 'angle') m.ang = this.ang; } this.moves.push(m); if (m.d !== undefined) this.pos = { d: m.d, z: m.z }; }
  rapid(d, z, only) { if (!only && this.pos && Math.abs(this.pos.d - d) < 1e-9 && Math.abs(this.pos.z - z) < 1e-9) return; this.emit({ k: 'G0', d, z, only, c: this.c, live: this.live }); }
  cut(d, z, f) { this.emit({ k: 'G1', d, z, f, c: this.c, live: this.live }); }
  thread(z, pitch) { this.emit({ k: 'G32', d: this.pos.d, z, f: pitch, c: this.c }); }
  raw(text) { this.moves.push({ k: 'raw', text }); }
  note(text) { this.moves.push({ k: 'note', text }); }
  pause(text, what, o = {}, hole = null) { this.moves.push({ k: 'pause', text: plain(text), tag: tag(what, { ...o, op: this.op + 1 }), op: this.op, hole, info: { what, ...o } }); }
  tap(o, hole) { this.moves.push({ k: 'TAP', ...o, hole, op: this.op }); this.spin = false; }
  mode(m) { if (this.feedMode !== m) { this.raw(m); this.feedMode = m; } }
  spindle(rpm) { if (this.top > 0) rpm = Math.min(rpm, this.top); if (rpm > 0) { this.raw(`G97 S${Math.round(rpm)} M3`); this.spin = true; } }
  // the speed of an operation: the tool still at the material = the spindle waits until it is away, see found()
  turn(rpm) { if (this.lost || !this.pos) this.wait = rpm; else this.spindle(rpm); }
  begin() { if (this.wait) { const w = this.wait; this.wait = 0; this.spindle(w); } }
  stop() { this.wait = 0; if (this.spin !== false) { this.raw('M5'); this.spin = false; } }
  // Height of the live tool above the centre line. The slide has no motor: the operator sets it. A motor later = a move here instead of the pause.
  height(y) { y = r3(y || 0); if (y === (this.hy || 0)) return; if (this.pos && !this.lost) this.rapid(Math.max(this.out, this.pos.d), this.pos.z); this.pause(TEXT.height(y), 'height', { y }); this.hy = y; this.lost = true; }
  // X out, along Z, X in. `lost`: after a pause only X is known to be safe to move first.
  to(d, z) {
    const wide = Math.max(d, this.out, this.lost || !this.pos ? 0 : this.pos.d);
    if (this.lost || !this.pos) this.found(z);
    else if (Math.abs(this.pos.z - z) > 1e-9) { if (this.pos.d < wide - 1e-9) this.rapid(wide, this.pos.z); this.rapid(wide, z); }
    this.rapid(d, z);
  }
  // the operator left the tool somewhere: X and Z in one line, the ELS goes one axis at a time then (X first when the tool is inside the bar Ø, else Z first)
  leave(inside = false) { if (this.touched || !this.pos) this.raw(awayLine(inside, this.support)); this.touched = false; }
  found(z) {
    if (this.live) { const far = Math.max(this.cfg.change.d, this.out); this.rapid(far, this.pos ? this.pos.z : z, 'x'); this.rapid(far, z, 'z'); this.lost = false; return; }
    if (this.spin) this.stop(); this.leave(); const front = Math.min(z, this.support ? -0.5 : -this.cfg.clearZ); this.rapid(this.out, front, 'xz'); this.lost = false; this.begin(); this.rapid(this.out, z);
  }
  // into a hole: Z in front of the face first, then X, never diagonal
  toHole(d, z) {
    if (this.lost || !this.pos) { this.leave(true); this.rapid(this.pos ? this.pos.d : this.out, z, 'z'); this.begin(); this.rapid(d, z, 'x'); this.lost = false; return; }   // the bar may still be in the hole: Z out first
    if (Math.abs(this.pos.z - z) > 1e-9) this.rapid(this.pos.d, z);
    this.rapid(d, z);
  }
  // away for a tool change; tail = room for the tailstock instead: the carriage stays beside the part
  park(tail = false) {
    const p = this.cfg.change, z = tail || this.support ? 0 : p.z, d = Math.max(p.d, this.out);
    if (this.pos) { if (this.lost) { this.rapid(d, this.pos.z, 'x'); this.lost = false; } else if (this.pos.d < d) this.rapid(d, this.pos.z); this.stop(); this.rapid(d, z); } else this.stop();
  }
  index(deg) {
    deg = ((deg % 360) + 360) % 360;
    this.c = deg;
    if (this.cfg.cMode === 'manual') this.pause(`Turn the chuck to C ${fmt(deg)} and lock it, then START`, 'turn', { c: deg });
    else this.moves.push({ k: 'C', c: deg, f: this.cfg.cFeed, op: this.op });
  }
}

const getP = (o) => {
  const p = {};
  for (const [k, , , def] of OPS[o.op].params) {
    const v = o.p ? o.p[k] : undefined;
    p[k] = v !== undefined && v !== null && v !== '' && v !== 'auto' ? Number(v) : def;
  }
  return p;
};

// uzupełnia "auto" z danych skrawania
function auto(p, key, value) { if (p[key] === 'auto' || p[key] === undefined || Number.isNaN(p[key])) p[key] = value; }

// The settings of the whole program: program.cut = { level: 'LIGHT' | 'HEAVY', rpm, f, ff, doc, spring }. A level moves speed, feed and depth of the turning together. A typed
// number is meant for turning; in a hole it can only make the cut lighter, and a drill, a groove and a thread never turn faster than the typed speed.
const LEVEL_K = { LIGHT: { v: 0.8, f: 0.7, ap: 0.5 }, HEAVY: { v: 1, f: 1.2, ap: 1.4 } };
// spring passes: the last pass once more at the same size, for the metal that the tool and the part gave way to
const springs = (ctx) => Math.max(0, Math.min(3, Math.round((ctx.cut && ctx.cut.spring) || 0)));
function ownCut(ctx, kind, cd, dia, inside) {
  const C = ctx.cut; if (!C) return; const sp = ctx.machine.spindle, most = Math.min(sp.maxRpm, ctx.machine.chuck ? ctx.machine.chuck.maxRpm : sp.maxRpm), turn = kind === 'rough' || kind === 'finish', k = LEVEL_K[C.level], rpm0 = cd.rpm;
  if (turn && k) { cd.rpm = Math.floor(Math.max(sp.minRpm, Math.min(most, cd.rpm * k.v)) / 10) * 10; cd.f = Math.round(cd.f * k.f * 1000) / 1000; cd.ap *= k.ap; }
  if (C.rpm > 0) cd.rpm = turn ? Math.min(most, C.rpm) : Math.min(cd.rpm, C.rpm);
  if (kind === 'rough') { if (C.f > 0) cd.f = inside ? Math.min(cd.f, C.f) : C.f; }
  if (kind === 'finish' && C.ff > 0) cd.f = inside ? Math.min(cd.f, C.ff) : C.ff;
  if (cd.rpm !== rpm0) { cd.vc = Math.round(cd.rpm * Math.PI * dia / 1000); if (!turn) cd.feedMmMin = Math.round(cd.feedMmMin * cd.rpm / rpm0); }
  // never deeper than the spindle can turn at this speed and feed; a typed depth is the operator's, the ELS still has its own limit
  if (turn && cd.ap > 0) { const kc = ctx.material.kc11 * Math.pow(Math.max(cd.f, 0.02), -ctx.material.mc), soft = ['N', 'O'].includes(ctx.material.iso), full = Math.min(sp.powerKw * (sp.efficiency ?? 0.8), 0.95 * (sp.torqueNm || sp.powerKw * 9550 / sp.maxRpm) * cd.rpm / 9550), most1 = (kw) => kw * 60000 / (cd.f * Math.max(1, cd.vc) * kc);
    cd.ap = Math.min(cd.ap, most1(C.level === 'HEAVY' ? full : Math.min(full, powerAt(ctx.machine, cd.rpm))), soft ? 3 : 2);
    if (kind === 'rough' && C.doc > 0) { cd.ap = inside ? Math.min(cd.ap, C.doc) : C.doc; if (cd.ap > most1(full) * 1.01 && ctx.warn) ctx.warn(`Ø ${Math.round(200 * cd.ap) / 100} per pass is too much for the spindle, about Ø ${Math.max(0.1, Math.floor(20 * most1(full)) / 10)} is the most at this speed and feed`); }
  }
  cd.ap = Math.round(cd.ap * 100) / 100;
}
function cutFor(ctx, o, kind, dia, tool, x = {}) {
  if (!ctx.material) return null;
  const cd = cutting({ material: ctx.material, toolMat: tool ? tool.material : 'carbide', kind, dia, machine: ctx.machine,
    toolDia: tool ? tool.dia ?? tool.d : 0, flutes: tool ? tool.flutes || 2 : 2, inside: !!tool && (tool.kind === 'bore' || !!tool.inside), tool, ...x });
  if (!cd || cd.error) return null;
  if (!x.live) ownCut(ctx, kind, cd, dia, !!(x.inside || tool && (tool.kind === 'bore' || tool.inside)));
  if (ctx.holdRpm && !x.live && cd.rpm > ctx.holdRpm) { cd.rpm = ctx.holdRpm; cd.vc = Math.round(cd.rpm * Math.PI * cd.dia / 1000); }
  return cd;
}

const FALLBACK = { doc: 0.8, f: 0.12, ff: 0.06, fg: 0.04, fd: 0.08, fm: 120, rpm: 600 };
const minBore = (t) => Number(t && t.minD) || Math.round(((t && t.dia) || 8) * 1.15 * 10) / 10;
const CHIP = { back: 0.3, gap: 0.1 };                        // between pecks: back 0.3 mm to break the chip, rapid to 0.1 mm above the bottom, never feed through air

function contourPoints(ctx) { return (ctx.op.points || []).map((q) => ({ d: Number(q.d), z: Number(q.z), c: Number(q.c) || 0, r: Number(q.r) || 0 })); }

// plunges of a blade between the walls z - w and z; positions of the chuck-side edge
function plungeAt(z, w, tw) { const n = Math.max(0, Math.ceil((w - tw) / (tw * 0.8) - 1e-6)), a = z - w; return Array.from({ length: n + 1 }, (_, i) => r3(n ? a + tw + (w - tw) * i / n : z)); }
function plunge(P, dSafe, d0, dEnd, zt, peck, f, slowBelow = -1) {
  if (dSafe !== null) P.rapid(dSafe, zt); else dSafe = d0 + 2;
  let d = d0; const step = peck > 0 ? 2 * peck : d0 - dEnd;
  while (d > dEnd + 1e-6) {
    const from = d; d = Math.max(dEnd, d - step); if (dEnd < d && d - dEnd < step * 0.25) d = dEnd;     // no tiny last peck
    if (from > slowBelow && d < slowBelow) { P.cut(slowBelow, zt, f); P.cut(d, zt, f / 2); } else P.cut(d, zt, from <= slowBelow + 1e-9 ? f / 2 : f);
    if (d > dEnd) { P.rapid(d + 2 * CHIP.back, zt); P.rapid(d + 2 * CHIP.gap, zt); }
  }
  P.rapid(dSafe, zt);
}

// do straight passes leave stairs worth an own cut? Small edges and radii (1 mm) do not: the finish cut takes them
const stairs = (ex) => { let h = 0, big = 0; for (let i = 1; i < ex.length; i++) { const dr = Math.abs(ex[i].d - ex[i - 1].d) / 2, sl = dr > 1e-6 && ex[i].z - ex[i - 1].z > 1e-6; h = sl ? h + dr : 0; big = Math.max(big, h); } return big > 1; };
// one cut along a whole outside contour (tool path N), with a straight lead-in on the line of its first piece
function along(P, N, f, c, ctx, near, dSafe, zs) {
  const a = N[0], b = N[1], lead = ctx.support ? 0.3 : c.clearZ, slope = b.z - a.z > 1e-6 ? (b.d - a.d) / (b.z - a.z) : 0, d1 = Math.max(near, a.d - Math.min(slope, 2.2) * (lead + a.z), 0);   // beside a centre there is no room for a long lead-in
  const z1 = ctx.support ? -lead : zs;
  if (P.lost || P.pos.d > d1 + 2 * c.clearX) P.to(d1, z1); else P.rapid(d1, z1);
  P.cut(a.d, a.z, f);
  for (let i = 1; i < N.length; i++) if (Math.abs(N[i].d - N[i - 1].d) > 1e-6 || Math.abs(N[i].z - N[i - 1].z) > 1e-6) P.cut(N[i].d, N[i].z, f);
  P.cut(dSafe, N[N.length - 1].z, f); P.rapid(dSafe, zs);
}
function alongHole(P, N, f, c, dIn, zs) {
  const a = N[0], b = N[1], slope = b.z - a.z > 1e-6 ? (a.d - b.d) / (b.z - a.z) : 0;
  P.rapid(a.d + Math.min(slope, 2.2) * (c.clearZ + a.z), zs); P.cut(a.d, a.z, f);
  for (let i = 1; i < N.length; i++) if (Math.abs(N[i].d - N[i - 1].d) > 1e-6 || Math.abs(N[i].z - N[i - 1].z) > 1e-6) P.cut(N[i].d, N[i].z, f);
  P.cut(dIn, N[N.length - 1].z, f); P.rapid(dIn, zs);
}

const BUILD = {
  face(P, p, c, ctx, tool) {
    const d0 = ctx.stock.d, cd = cutFor(ctx, null, 'rough', d0, tool), nr = (tool && tool.noseR) || 0;
    auto(p, 'doc', cd ? Math.max(0.1, Math.min(cd.ap, 1)) : FALLBACK.doc); auto(p, 'f', cd ? Math.min(cd.f, 0.15) : FALLBACK.f);
    if (!(p.depth > 0 && p.doc > 0 && p.f > 0)) return 'all sizes must be more than 0';
    if (p.di < 0 || p.di >= d0) return 'end Ø must be smaller than the bar';
    if (ctx.support && p.di < CENTRE_FACE) ctx.warn(`the centre is in: face to Ø${CENTRE_FACE} at most, or take the centre out`, { key: 'di', value: CENTRE_FACE });
    const dSafe = d0 + 2 * c.clearX, dEnd = p.di > 0 ? p.di : ctx.hole ? Math.max(0, ctx.hole.d - 1) : -2 * nr;   // a round nose must pass the centre by its radius
    P.mode('G95'); P.turn(cd ? cd.rpm : FALLBACK.rpm);
    P.to(dSafe, -p.depth - c.clearZ);
    for (const q of evenPasses(p.depth, p.doc)) {
      const z = q - p.depth;
      P.rapid(dSafe, z); P.cut(dEnd, z, p.f); P.cut(dEnd + 1, z - c.clearZ / 2, p.f); P.rapid(dSafe, z - c.clearZ / 2);
    }
    P.rapid(dSafe, -c.clearZ);
    return null;
  },

  contour(P, p, c, ctx, tool) {
    const pts = contourPoints(ctx), e = checkContour(pts, ctx.stock.d); if (e) return e;
    const cr = cutFor(ctx, null, 'rough', ctx.stock.d, tool), cf = cutFor(ctx, null, 'finish', Math.max(pts[0].d, pts[pts.length - 1].d / 2), tool);
    auto(p, 'doc', cr ? cr.ap : FALLBACK.doc); auto(p, 'f', cr ? cr.f : FALLBACK.f); auto(p, 'ff', cf ? cf.f : FALLBACK.ff);
    if (!(p.doc > 0 && p.f > 0 && p.ff > 0)) return 'all sizes must be more than 0';
    if (p.allow > 0 && p.allow < 0.05) { p.allow = 0.05; ctx.warn('the finish cut takes at least 0.05 mm: thinner chips only rub'); }
    const ex = expandContour(pts), zs = ctx.support ? -0.5 : -c.clearZ, R = ctx.stock.d / 2, dSafe = ctx.stock.d + 2 * c.clearX, near = ctx.support ? CENTRE_FACE : 0;
    const minY = Math.min(...ex.map((q) => q.d / 2));
    if (ctx.hole && 2 * minY < ctx.hole.d) return `Ø${fmt(2 * minY)} is smaller than the hole Ø${fmt(ctx.hole.d)}`;
    P.mode('G95');
    P.turn((p.finishOnly ? cf : cr) ? (p.finishOnly ? cf : cr).rpm : FALLBACK.rpm);
    P.to(dSafe, zs);
    if (!p.finishOnly) {
      // passes along Z at radius y, up to where the contour (+ allowance) rises above y
      const yMin = minY + p.allow;
      if (R - yMin > 1e-6) for (const q of evenPasses(R - yMin, p.doc)) {
        const y = R - q, zEnd = zReach(ex, y - p.allow) - p.allow;
        if (zEnd <= 0.3) continue;                              // the finish cut takes the last bit of an edge
        P.rapid(2 * y, zs); P.cut(2 * y, zEnd, p.f);
        P.cut(2 * (y + c.clearX), Math.max(zEnd - c.clearX, 0), p.f);   // away from the shoulder at 45 degrees
        P.rapid(2 * (y + c.clearX), zs);
      }
      if (p.allow > 0 && stairs(ex)) along(P, noseShift(ex, tool && tool.kind === 'turn' ? tool.noseR || 0 : 0, false, p.allow), p.f, c, ctx, near, dSafe, zs);   // semi-finish: takes the stairs off tapers and corners
      if (p.measure > 0 && p.allow > 0) {
        const cyl = stepsOf(pts).steps.find((s) => Math.abs(s.d1 - s.d) < 1e-6) || { d: pts[0].d };
        P.park(); P.pause(`Measure the Ø: it should be ${fmt(cyl.d + 2 * p.allow)}. Type what you measured, then START`, 'measure', { d: cyl.d + 2 * p.allow }); P.lost = true;
      }
    }
    // finish cut along the contour; the round nose is allowed for
    P.turn(cf ? cf.rpm : FALLBACK.rpm);
    for (let i = 0; i <= springs(ctx); i++) along(P, noseShift(ex, tool && tool.kind === 'turn' ? tool.noseR || 0 : 0), p.ff, c, ctx, near, dSafe, zs);
    ctx.profile = ex;
    return null;
  },

  bore(P, p, c, ctx, tool) {
    const pts = contourPoints(ctx), e = checkContour(pts, ctx.stock.d, true); if (e) return e;
    auto(p, 'd0', ctx.hole ? ctx.hole.d : 0);
    const h0 = p.d0, bar = tool ? tool.dia || 8 : 8, need = minBore(tool), ex = expandContour(pts, true), zEnd = ex[ex.length - 1].z, big = Math.max(...ex.map((q) => q.d));
    if (!(h0 > 0)) return 'there is no hole yet: add Drill before it, or type the hole Ø';
    if (h0 < need) return `the hole Ø${fmt(h0)} is too small for this bar, it needs Ø${fmt(need)}`;
    if (big >= ctx.stock.d) return `Ø${fmt(big)} is bigger than the bar`;
    if (Math.min(...ex.map((q) => q.d)) < h0 - 1e-6) return `the hole is already Ø${fmt(h0)}: every step must be bigger`;
    if (ctx.hole && ctx.hole.z < zEnd - 1e-6 && ctx.hole.z < ctx.stock.len) return `the hole is only ${fmt(ctx.hole.z)} deep, the bore goes to Z ${fmt(zEnd)}`;
    if (tool && tool.reach && zEnd > tool.reach) return `the bar reaches ${fmt(tool.reach)} mm, the bore is ${fmt(zEnd)} deep`;
    if (zEnd > 4 * bar) ctx.warn(`${fmt(zEnd)} deep is more than 4 x the bar Ø${fmt(bar)}: light cuts, it will sing`);
    if (ctx.support) return 'the tailstock centre is in the way: bore before the centre goes in';
    const cr = cutFor(ctx, null, 'rough', big, tool, { inside: true }), cf = cutFor(ctx, null, 'finish', big, tool, { inside: true });
    auto(p, 'doc', cr ? Math.max(0.05, cr.ap) : 0.3); auto(p, 'f', cr ? cr.f : 0.06); auto(p, 'ff', cf ? Math.max(0.03, cf.f) : 0.04);
    if (!(p.doc > 0 && p.f > 0 && p.ff > 0)) return 'all sizes must be more than 0';
    if (p.allow > 0 && p.allow < 0.05) p.allow = 0.05;
    const zs = -c.clearZ, back = Math.min(0.5, (h0 - bar) / 2 * 0.6), dIn = h0 - 2 * back, top = big / 2 - p.allow;   // stay inside the raw hole when moving along Z
    P.mode('G95'); P.turn(cr ? cr.rpm : FALLBACK.rpm);
    P.toHole(dIn, zs);
    if (top - h0 / 2 > 1e-6) for (const q of evenPasses(top - h0 / 2, p.doc)) {
      const y = h0 / 2 + q, zE = zReachIn(ex, y + p.allow) - (Math.abs(zReachIn(ex, y + p.allow) - zEnd) < 1e-6 && ctx.hole && ctx.hole.z > zEnd + 1 ? 0 : p.allow);
      if (zE <= 0.05) continue;
      P.rapid(2 * y, zs); P.cut(2 * y, zE, p.f); P.cut(2 * (y - Math.min(back, 0.4)), zE, p.f); P.rapid(2 * (y - Math.min(back, 0.4)), zs);
    }
    if (p.allow > 0 && stairs(ex)) alongHole(P, noseShift(ex, (tool && tool.noseR) || 0, true, p.allow), p.f, c, dIn, zs);
    if (p.measure > 0 && p.allow > 0) {
      P.rapid(dIn, zs); P.park(); P.pause(`Measure the hole: it should be ${fmt(pts[0].d - 2 * p.allow)}. Type what you measured, then START`, 'measure', { d: pts[0].d - 2 * p.allow, inside: 1 }); P.lost = true;
      P.toHole(dIn, zs);
    }
    P.turn(cf ? cf.rpm : FALLBACK.rpm);
    for (let i = 0; i <= springs(ctx); i++) alongHole(P, noseShift(ex, (tool && tool.noseR) || 0, true), p.ff, c, dIn, zs);
    ctx.hole = { d: Math.min(...ex.map((q) => q.d)), z: ctx.hole ? ctx.hole.z : ctx.stock.len };
    return null;
  },

  chamfer(P, p, c, ctx, tool) {
    const ins = p.inside > 0, cd = cutFor(ctx, null, 'finish', p.d, tool), t = Math.tan(p.a * Math.PI / 180), nr = (tool && tool.noseR) || 0, g = ins ? -1 : 1;
    auto(p, 'f', cd ? cd.f : FALLBACK.ff);
    if (!(p.d > 0 && p.c > 0 && p.f > 0 && p.a > 5 && p.a < 85 && p.z >= 0)) return 'all sizes must be more than 0';
    if (!ins && p.d - 2 * p.c * t < 0) return 'the chamfer is bigger than the part';
    if (ins && !(tool && tool.kind === 'bore')) return 'an edge of a hole needs a boring bar';
    if (ctx.support && p.z < 1e-6 && p.d - 2 * p.c * t < CENTRE_FACE) return 'the tailstock centre is in the way';
    const lead = p.z > 0 ? 0.4 : 1, dSafe = ins ? Math.max(0, p.d - 4) : ctx.stock.d + 2 * c.clearX, zs = -c.clearZ;
    P.mode('G95'); P.turn(cd ? cd.rpm : FALLBACK.rpm);
    ins ? P.toHole(dSafe, zs) : P.to(dSafe, zs);
    const n = Math.max(1, Math.ceil(p.c * Math.min(1, t) / 0.5 - 1e-6));
    for (let k = 1; k <= n; k++) {
      const ck = p.c * k / n, e = [{ d: p.d - g * 2 * (ck + lead) * t, z: p.z - lead }, { d: p.d + g * 2 * lead * t, z: p.z + ck + lead }], N = noseShift(e.map((q) => ({ ...q, d: Math.max(0, q.d) })), nr, ins);
      ins ? P.rapid(N[0].d, N[0].z) : P.rapid(dSafe, N[0].z); P.rapid(N[0].d, N[0].z); P.cut(N[1].d, N[1].z, p.f);
      if (ins) { P.rapid(dSafe, N[1].z); P.rapid(dSafe, zs); } else P.rapid(dSafe, N[1].z);
    }
    P.rapid(dSafe, zs);
    return null;
  },

  groove(P, p, c, ctx, tool) {
    const tw = tool && tool.width ? tool.width : 2, cd = cutFor(ctx, null, 'groove', p.d, tool);
    auto(p, 'f', cd ? cd.f : FALLBACK.fg);
    if (!(p.d > 0 && p.dg >= 0 && p.w > 0 && p.f > 0)) return 'all sizes must be more than 0';
    if (p.dg >= p.d) return 'bottom Ø must be smaller than the part Ø';
    if (tw > p.w + 1e-6) return `the blade is ${fmt(tw)} mm wide, the groove only ${fmt(p.w)}`;
    if (p.z - p.w < -1e-6) return 'the groove starts in front of the face';
    if (ctx.hole && ctx.hole.z > p.z - p.w && p.dg <= ctx.hole.d + 0.5) return `the groove would cut into the hole Ø${fmt(ctx.hole.d)}`;
    ctx.thin = Math.min(ctx.thin ?? 1e9, p.dg);
    if (tool && tool.reach && (p.d - p.dg) / 2 > tool.reach) return `the blade reaches ${fmt(tool.reach)} mm, the groove is ${fmt((p.d - p.dg) / 2)} deep`;
    P.mode('G95'); P.turn(cd ? cd.rpm : FALLBACK.rpm);
    const dSafe = p.d + 2 * c.clearX, at = plungeAt(p.z, p.w, tw);
    P.to(dSafe, at[0]);
    for (const zt of at) plunge(P, dSafe, p.d, p.dg, zt, p.peck, p.f);
    P.rapid(P.out, at[at.length - 1]); P.rapid(P.out, -c.clearZ);
    return null;
  },

  undercut(P, p, c, ctx, tool) {
    const u = undercutFor(p.d, p.p), need = 2 * TH_DEPTH(p.d, p.p, ctx);
    auto(p, 'dg', Math.min(u.dg, Math.floor((p.d - need - 0.1) * 10) / 10)); auto(p, 'w', Math.min(u.w, p.z));
    if (p.dg > p.d - need) return `bottom Ø must be under Ø${fmt(p.d - need)}, below the thread`;
    if (p.w < 1.5 * p.p) ctx.warn(`the groove is only ${fmt(p.w)} wide: the thread needs ${fmt(1.5 * p.p)} to end in it`);
    const cyl = (ctx.program.ops.find((o) => o.op === 'contour') || {}).points || [];
    const d = Math.min(...cyl.filter((q) => Number(q.d) >= p.d - 0.6 && Number(q.z) <= p.z).map((q) => Number(q.d)), p.d);
    return BUILD.groove(P, Object.assign(p, { d }), c, ctx, tool);
  },

  // the same numbers as the CUTOFF mode of the panel: part length from the face, blade behind it, half feed under Ø5
  cutoff(P, p, c, ctx, tool) {
    const cd = cutFor(ctx, null, 'groove', p.d, tool), tw = tool && tool.width ? tool.width : 2, ch = p.ch > 0 ? p.ch : 0;
    auto(p, 'f', cd ? Math.min(0.04, cd.f) : FALLBACK.fg);
    if (!(p.d > 0 && p.z > 0 && p.f > 0 && p.dEnd >= 0 && p.dEnd < p.d)) return 'all sizes must be more than 0';
    if (tool && tool.reach && (p.d - p.dEnd) / 2 > tool.reach) return `the blade reaches ${fmt(tool.reach)} mm, this needs ${fmt((p.d - p.dEnd) / 2)}`;
    if (ctx.support) ctx.warn('the centre is in: take it out before the part comes off, it will jam the blade');
    if (p.z > 3 * p.d) ctx.warn(`Ø${fmt(p.d)} is parted off ${fmt(p.z)} from the face: close to the chuck it chatters less`);
    P.mode('G95'); P.turn(cd ? Math.min(cd.rpm, 800) : 400);
    const dSafe = p.d + 2 * c.clearX, dEnd = ctx.hole && ctx.hole.z >= p.z ? Math.max(p.dEnd, ctx.hole.d - 0.4) : p.dEnd, zt = p.z + tw;
    P.to(dSafe, zt);
    let d0 = p.d;
    if (ch) {                                                  // slot first, then the part side of the blade breaks the edge
      d0 = p.d - 2 * (ch + 0.5); if (d0 <= dEnd) return 'the chamfer is too big for this part';
      P.cut(d0, zt, p.f); P.rapid(dSafe, zt); P.rapid(p.d + 0.4, zt - ch - 0.2); P.cut(p.d - 2 * ch, zt, p.f / 2); P.rapid(d0 + 2 * CHIP.gap, zt);
    } else P.rapid(p.d + 0.4, zt);
    plunge(P, null, d0, dEnd, zt, p.peck, p.f, p.slow > 0 ? 5 : -1);
    P.rapid(P.out, zt); P.rapid(P.out, -c.clearZ);
    return null;
  },

  thread(P, p, c, ctx, tool) {
    const ins = p.inside > 0, sharp = isSharp(tool);
    if (p.len === 'auto') { const g = relief(ctx.program, p.d, ins); p.len = g ? r3(g.z - Math.min(g.w / 2, 1.2 * p.p)) : Math.min(20, ctx.stock.len / 2); }
    if (!(p.d > 0 && p.p > 0 && p.len > 0)) return 'all sizes must be more than 0';
    if (ins && !(tool && tool.inside)) return 'an inside thread needs an inside threading tool';
    if (ctx.support && ins) return 'the tailstock centre is in the way';
    const hole = threadHole(p.d, p.p), end = threadEnd(p.d, p.p, { sharp, inside: ins }), h = Math.abs(ins ? end - hole : p.d - end) / 2;
    const cd = cutFor(ctx, null, 'thread', p.d, tool, { pitch: p.p }), zs = -Math.max(c.clearZ, 2 * p.p);
    if (p.passes === 'auto') p.passes = threadDepths(h).length;
    const depths = threadDepths(h, { passes: p.passes, spring: p.spring | 0 });
    if (ins) {
      if (!ctx.hole) return 'there is no hole yet: add Drill before it';
      if (ctx.hole.d < hole - 0.35) ctx.warn(`the hole should be Ø${fmt(hole)} before M${fmt(p.d)}x${fmt(p.p)}, it is Ø${fmt(ctx.hole.d)}`);
      if (tool.minD && ctx.hole.d < tool.minD) return `the hole Ø${fmt(ctx.hole.d)} is too small for this tool, it needs Ø${fmt(tool.minD)}`;
    } else {
      const at = cylinderAt(ctx.program, p.d, p.len), want = threadBar(p.d, p.p);
      if (at && (at.d > p.d - 0.02 * p.p || at.d < p.d - 0.17 * p.p - 0.05)) ctx.warn(`turn the step to Ø${fmt(want)} for M${fmt(p.d)}, it is Ø${fmt(at.d)}`, { op: at.op, from: at.d, to: want });
      const g = relief(ctx.program, p.d, false);
      if (g && p.len > g.z - 0.3) ctx.warn(`the thread runs into the shoulder: end Z ${fmt(r3(g.z - g.w / 2))} lies in the middle of the groove`, { key: 'len', value: r3(g.z - g.w / 2) });
      if (!g && shoulderAfter(ctx.program, p.d, p.len)) ctx.warn('no groove at the shoulder: the thread ends too close to it. Add Thread undercut');
    }
    const dSafe = ins ? hole - Math.min(1.5, hole * 0.1) : p.d + 2 * c.clearX, base = ins ? hole : p.d;
    P.note(`Thread ${ins ? 'inside ' : ''}M${fmt(p.d)}x${fmt(p.p)} to Z ${fmt(p.len)}, depth ${fmt(h)} ${sharp ? 'sharp tip' : 'full form'}, ${depths.length} passes`);
    P.mode('G95'); P.turn(cd ? cd.rpm : 300);
    ins ? P.toHole(dSafe, zs) : P.to(dSafe, zs);
    for (const dd of depths) { P.rapid(base + (ins ? 2 : -2) * dd, zs); P.thread(p.len, p.p); P.rapid(dSafe, p.len); P.rapid(dSafe, zs); }
    return null;
  },

  // ---- tailstock: the program stops, the operator drills
  centredrill(P, p, c, ctx, tool) {
    const d = (tool && tool.d) || 3.15, body = d <= 1.6 ? 4 : d <= 2 ? 5 : d <= 2.5 ? 6.3 : d <= 3.15 ? 8 : d <= 4 ? 10 : 12.5;
    auto(p, 'z', Math.round((d * 1.2 + 0.66 * (body - d) / 2 / Math.tan(Math.PI / 6)) * 10) / 10);
    return tailOp(P, p, ctx, tool, `Drill the centre ${fmt(p.z)} deep`, 'centredrill', { d, z: p.z });
  },
  drill(P, p, c, ctx, tool) {
    const d = (tool && tool.d) || 8; auto(p, 'peck', p.z > 3 * d ? Math.round(d) : 0);
    const wall = Math.min(ctx.thin ?? 1e9, ...(ctx.profile || []).map((q) => (q.z < p.z ? q.d : 1e9)));
    if (d > wall - 1 && d < ctx.stock.d) return `drill Ø${fmt(d)} leaves no wall: the part is only Ø${fmt(wall)} there`;
    if (d >= ctx.stock.d) return `drill Ø${fmt(d)} is bigger than the bar`;
    const e = tailOp(P, p, ctx, tool, `Drill Ø${fmt(d)}, ${fmt(p.z)} deep${p.peck > 0 ? `, clear the chips every ${fmt(p.peck)}` : ''}`, 'drill', { d, z: p.z, peck: p.peck || undefined });
    if (!e) { if (!ctx.centred && !ctx.hole) ctx.warn('no centre hole before the drill: it will wander. Add Centre drill'); ctx.hole = { d, z: Math.max(p.z, ctx.hole && ctx.hole.d === d ? ctx.hole.z : 0) }; }
    return e;
  },
  ream(P, p, c, ctx, tool) {
    const d = (tool && tool.d) || 8; if (!ctx.hole) return 'there is no hole yet: add Drill before it';
    if (d - ctx.hole.d < 0.05 || d - ctx.hole.d > 0.6) ctx.warn(`for a Ø${fmt(d)} reamer drill Ø${fmt(d - 0.2)}, the hole is Ø${fmt(ctx.hole.d)}`);
    if (p.z > ctx.hole.z) return `the hole is only ${fmt(ctx.hole.z)} deep`;
    const e = tailOp(P, p, ctx, tool, `Ream Ø${fmt(d)}, ${fmt(p.z)} deep, with oil`, 'reamer', { d, z: p.z }); if (!e) ctx.hole = { d, z: ctx.hole.z }; return e;
  },
  tap(P, p, c, ctx, tool) {
    const d = (tool && tool.d) || 8, pt = (tool && tool.pitch) || 1.25, want = threadHole(d, pt);
    if (!ctx.hole) return 'there is no hole yet: add Drill before it';
    if (Math.abs(ctx.hole.d - want) > 0.35) ctx.warn(`M${fmt(d)}x${fmt(pt)} needs a hole Ø${fmt(want)}, it is Ø${fmt(ctx.hole.d)}`);
    if (p.z > ctx.hole.z - 1) ctx.warn(`the hole is ${fmt(ctx.hole.z)} deep: the tap needs a few mm of room below ${fmt(p.z)}`);
    return byTap(P, p, ctx, tool, 'tap', d, pt);
  },
  // an outside thread with a die from the tailstock: the step has to be there, a little thinner than the thread, with a chamfer in front
  die(P, p, c, ctx, tool) {
    const d = (tool && tool.d) || 8, pt = (tool && tool.pitch) || 1.25, want = barFor(d, pt), at = cylinderAt(ctx.program, d, p.z);
    if (ctx.hole && ctx.hole.d > d - 3 * pt) return `the hole Ø${fmt(ctx.hole.d)} leaves no wall under an M${fmt(d)} thread`;
    if (!at && ctx.stock.d > d) return `turn a step to Ø${fmt(want)} first, ${fmt(p.z)} long or more`;
    if (at && (at.d > d - 0.02 * pt || at.d < d - 0.2 * pt - 0.05)) ctx.warn(`turn the step to Ø${fmt(want)} for the die ${labelOf(d, pt).replace('×', 'x')}, it is Ø${fmt(at.d)}`, { op: at.op, from: at.d, to: want });
    if (at && p.z > at.z + 1e-6) return `the step ends at Z ${fmt(at.z)}: the die cannot go to ${fmt(p.z)}`;
    if (at && p.z > at.z - 1.5 * pt && at.z < ctx.stock.len && Math.max(ctx.stock.d, ...ctx.program.ops[at.op].points.map((q) => Number(q.d))) > at.d + 0.5) ctx.warn(`the die needs room in front of the shoulder: ${fmt(r3(Math.floor(10 * (at.z - 2 * pt)) / 10))} at most`, { key: 'z', value: r3(Math.floor(10 * (at.z - 2 * pt)) / 10) });
    if (at && !ctx.program.ops.some((o) => o.op === 'chamfer' && Number(o.p && o.p.z) < 0.01) && !((o) => o && Number((o.points || [])[0]?.c) > 0)(ctx.program.ops[at.op])) ctx.warn('no chamfer on the edge: a die does not start without one');
    return byTap(P, p, ctx, tool, 'die', d, pt);
  },
  support(P, p, c, ctx, tool) {
    if (!ctx.centred) ctx.warn('the part needs a centre hole first: add Centre drill');
    if (ctx.hole && ctx.hole.d > 14) return `a centre does not hold in a hole Ø${fmt(ctx.hole.d)}`;
    P.park(true); P.pause(`Put the ${tool ? tailWords(tool) : 'centre'} in, lock the tailstock and the quill, then START`, 'support', { id: tool && tool.id, kind: tool && tool.kind, out: tool && tool.out });
    P.lost = true; P.support = true; ctx.support = tool || { kind: 'livecentre' };
    return null;
  },

  drillFace(P, p, c, ctx, tool) {
    if (!(p.pcd >= 0 && p.n >= 1 && p.depth > 0)) return 'all sizes must be more than 0';
    const td = tool && tool.dia ? tool.dia : 5;
    if (p.pcd / 2 + td / 2 > ctx.stock.d / 2) return 'holes run off the face';
    const cd = cutFor(ctx, null, tool && tool.kind === 'mill' ? 'mill' : 'drill', td, tool, { live: true });
    const f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'axial', cd);
    for (let k = 0; k < p.n; k++) {
      P.index(p.a0 + k * 360 / p.n);
      P.to(p.pcd, -c.clearZ);
      let z = 0; const step = p.peck > 0 ? p.peck : p.depth;
      while (z < p.depth - 1e-6) { z = Math.min(p.depth, z + step); P.cut(p.pcd, z, f); P.rapid(p.pcd, -c.clearZ); }
    }
    return null;
  },
  drillRadial(P, p, c, ctx, tool) {
    if (!(p.d > 0 && p.n >= 1)) return 'all sizes must be more than 0';
    const td = tool && tool.dia ? tool.dia : 5, e = offCentre(P, ctx, p.h, p.d, td); if (e) return e;
    const cd = cutFor(ctx, null, tool && tool.kind === 'mill' ? 'mill' : 'drill', td, tool, { live: true });
    const f = cd ? cd.feedMmMin : FALLBACK.fm;
    const top = 2 * Math.sqrt(Math.max(0, (p.d / 2) ** 2 - p.h ** 2)), dEnd = p.depth > 0 ? top - 2 * p.depth : p.h ? -top - td * 0.6 : -td * 0.6;   // through: past the centre by 0.3 x the drill; off centre right to the other side
    startLive(P, ctx, tool, 'radial', cd); P.height(p.h);
    const dSafe = p.d + 2 * c.clearX;
    for (let k = 0; k < p.n; k++) {
      P.index(p.a0 + k * 360 / p.n);
      P.to(dSafe, p.z);
      let d = p.h ? top : p.d; const step = p.peck > 0 ? 2 * p.peck : 1e9;
      while (d > dEnd + 1e-6) { d = Math.max(dEnd, d - step); P.cut(d, p.z, f); P.rapid(dSafe, p.z); }
    }
    return null;
  },
  drillAngle(P, p, c, ctx, tool) { return angled(P, p, c, ctx, tool, 'drill'); },
  sinkAngle(P, p, c, ctx, tool) { return angled(P, p, c, ctx, tool, 'mill'); },
  keyway(P, p, c, ctx, tool) {
    if (!tool || tool.kind !== 'mill') return 'choose an end mill: the keyway is as wide as the mill';
    if (!(p.d > 0 && p.t > 0 && p.z1 > p.z0 && p.doc > 0)) return 'check the sizes: they must be more than 0 and end Z bigger than start Z';
    if (p.w > 0 && p.w < tool.dia - 1e-6) return `the mill is Ø${fmt(tool.dia)}, the keyway only ${fmt(p.w)} wide`;
    const e = offCentre(P, ctx, p.h, p.d, tool.dia); if (e) return e; if (p.w > tool.dia + 1e-6 && !slide(ctx)) return `a ${fmt(tool.dia)} mm mill cuts ${fmt(tool.dia)} wide: wider needs a height slide (Settings, Live tool)`;
    const cd = cutFor(ctx, null, 'mill', tool.dia, tool, { live: true }), f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'radial', cd);
    const dSafe = p.d + 2 * c.clearX;
    for (const y of rowsOf(p.w, tool.dia, p.h)) {              // one row per height; a row per angle inside it, so the height is set as seldom as possible
      P.height(y);
      for (let k = 0; k < p.n; k++) {
        P.index(p.a0 + k * 360 / p.n);
        let t = 0;
        while (t < p.t - 1e-6) {
          t = Math.min(p.t, t + p.doc);
          const d = p.d - 2 * t;
          P.to(dSafe, p.z0); P.cut(d, p.z0, f / 2); P.cut(d, p.z1, f); P.rapid(dSafe, p.z1);
        }
        P.rapid(dSafe, p.z0);
      }
    }
    return null;
  },
  flats(P, p, c, ctx, tool) {
    if (!tool || tool.kind !== 'mill') return 'choose an end mill';
    if (!(p.d > 0 && p.af > 0 && p.af < p.d && p.n >= 1 && p.z1 > p.z0 && p.doc > 0)) return 'check the sizes: they must be more than 0 and end Z bigger than start Z';
    const w = 2 * Math.sqrt((p.d / 2) ** 2 - (p.af / 2) ** 2);
    if (tool.dia < w + 0.5 && !slide(ctx)) return `end mill Ø${fmt(tool.dia)} is too narrow: the flat is ${fmt(w)} mm wide, it needs Ø${fmt(Math.ceil(w + 0.5))} or more, or a height slide`;
    const cd = cutFor(ctx, null, 'mill', tool.dia, tool, { live: true }), f = cd ? cd.feedMmMin : FALLBACK.fm;
    startLive(P, ctx, tool, 'radial', cd);
    const dSafe = p.d + 2 * c.clearX;
    for (const y of tool.dia < w + 0.5 ? rowsOf(w + 0.5, tool.dia, 0) : [0]) {
      P.height(y);
      for (let k = 0; k < p.n; k++) {
        P.index(p.a0 + k * 360 / p.n);
        let r = p.d / 2;
        while (r > p.af / 2 + 1e-6) {
          r = Math.max(p.af / 2, r - p.doc);
          P.to(dSafe, p.z0 - (p.z0 <= 0 ? tool.dia / 2 + c.clearZ : 0));
          P.cut(2 * r, P.pos.z, f / 2); P.cut(2 * r, p.z1, f); P.rapid(dSafe, p.z1);
        }
      }
    }
    ctx.flats = { af: p.af, n: p.n, a0: p.a0, z0: p.z0, z1: p.z1 };
    return null;
  },
  slotFace(P, p, c, ctx, tool) {
    if (!tool || tool.kind !== 'mill') return 'choose an end mill';
    if (!(p.d > 0 && p.depth > 0 && p.doc > 0)) return 'check the sizes: they must be more than 0 and end Z bigger than start Z';
    const cd = cutFor(ctx, null, 'mill', tool.dia, tool, { live: true }), f = cd ? cd.feedMmMin : FALLBACK.fm;
    const e = offCentre(P, ctx, p.h, p.d, tool.dia); if (e) return e; if (p.h && p.cross) return 'a cross slot goes through the centre: height 0';
    startLive(P, ctx, tool, 'axial', cd); P.height(p.h);
    const reach = p.d + tool.dia + 2 * c.clearX;   // średnica „za krawędzią” z obu stron
    const angles = p.cross ? [p.a0, p.a0 + 90] : [p.a0];
    for (const a of angles) {
      P.index(a);
      let z = 0;
      while (z < p.depth - 1e-6) {
        z = Math.min(p.depth, z + p.doc);
        P.to(reach, -c.clearZ); P.rapid(reach, z);
        P.cut(-reach, z, f);                        // przez oś na drugą stronę (X > 0)
        P.rapid(-reach, -c.clearZ); P.rapid(reach, -c.clearZ);
      }
    }
    return null;
  },
};


// ---- live tool at an angle, and off the centre line
const slide = (ctx) => !!(ctx.machine.liveTool && ctx.machine.liveTool.height === 'slide');
function offCentre(P, ctx, y, d, td) {
  if (!y) return null; if (!slide(ctx)) return 'off centre needs a height slide for the live tool (Settings, Live tool)';
  const max = (ctx.machine.liveTool && Number(ctx.machine.liveTool.heightMax)) || 20; if (Math.abs(y) > max) return `the height slide goes ${fmt(max)} mm up and down`;
  return Math.abs(y) >= d / 2 ? `height ${high(y)} is outside the part Ø${fmt(d)}` : Math.abs(y) + td / 2 > d / 2 && ctx.warn(`the cutter runs off the side of Ø${fmt(d)} at height ${high(y)}`), null;
}
// heights of the rows that cut a width w with a mill Ø td around the height y, 0.8 x the mill apart
export function rowsOf(w, td, y = 0) { const half = (w - td) / 2; if (!(half > 1e-6)) return [r3(y)]; const n = Math.ceil(2 * half / (0.8 * td) - 1e-6); return Array.from({ length: n + 1 }, (_, i) => r3(y - half + 2 * half * i / n)); }
// Ø of the turned part at z, as far as the program knows it
function surfaceAt(ctx, z) { const c = ctx.profile; if (!c || z > c[c.length - 1].z || z < c[0].z) return null; for (let i = 1; i < c.length; i++) if (z <= c[i].z + 1e-9 && c[i].z > c[i - 1].z) return c[i - 1].d + (c[i].d - c[i - 1].d) * (z - c[i - 1].z) / (c[i].z - c[i - 1].z); return null; }
// Along the tool: from the point (d, z) on the surface, `depth` deep, the tool turned `ang` from the axis of the lathe: 0 would be "from the
// front", 90 "from the side". Z grows and the Ø gets smaller on the way in. An edge of a hole is cut behind the centre (Ø negative).
export const angleStart = (p, td) => { const a = p.ang * Math.PI / 180, s = Math.sin(a), k = Math.cos(a), ins = p.inside > 0, d = ins ? -p.d : p.d, clear = Math.max(2, ins ? (td / 2 * s + 0.5) / k : (td / 2 * k + 0.5) / s); return { at: (t) => ({ d: d - 2 * t * s, z: p.z + t * k }), clear }; };
function angled(P, p, c, ctx, tool, kind) {
  if (!tool) return 'choose a drill or an end mill for the live tool';
  if (!(p.d > 0 && p.z >= 0 && p.depth > 0 && p.n >= 1)) return 'all sizes must be more than 0';
  if (!(p.ang >= 5 && p.ang <= 85)) return 'the angle is between 5 and 85°: for 0 and 90° use the front or the side';
  const td = tool.dia || 5, L = angleStart(p, td), q = surfaceAt(ctx, p.z), peck = p.peck > 0 ? p.peck : p.depth;
  if (kind === 'drill' && q !== null && Math.abs(q - p.d) > 0.3) ctx.warn(`the part is Ø${fmt(q)} at Z ${fmt(p.z)}`, { key: 'd', value: r3(q) });
  if (p.inside > 0 && !ctx.hole) return 'there is no hole yet: add Drill before it';
  if (ctx.support && (p.inside > 0 || p.z < 5)) return 'the tailstock centre is in the way';
  const cd = cutFor(ctx, null, tool.kind === 'mill' ? 'mill' : 'drill', td, tool, { live: true }), f = cd ? (kind === 'mill' ? cd.feedMmMin / 2 : cd.feedMmMin) : FALLBACK.fm;
  startLive(P, ctx, tool, 'angle', cd, p.ang); P.height(0);
  const s0 = L.at(-L.clear), chip = L.at(-0.5);
  for (let k = 0; k < p.n; k++) {
    P.index(p.a0 + k * 360 / p.n);
    P.to(s0.d, s0.z); P.rapid(chip.d, chip.z);
    let t = 0; while (t < p.depth - 1e-6) { t = Math.min(p.depth, t + peck); const q2 = L.at(t); P.cut(q2.d, q2.z, f); P.rapid(chip.d, chip.z); }
    P.rapid(s0.d, s0.z);
  }
  P.rapid(P.out, s0.z);
  return null;
}
const CENTRE_FACE = 12;                                      // Ø around a centre where the tool has no room
const TH_DEPTH = (d, p, ctx) => { const t = ctx.program.ops.find((o) => o.op === 'thread'), tl = t && ctx.tools.find((q) => q.id === t.tool); return (d - threadEnd(d, p, { sharp: isSharp(tl) })) / 2; };
// the groove in front of the shoulder where this thread ends
function relief(program, d) {
  const o = program.ops.find((q) => q.op === 'undercut' && Math.abs(Number(q.p && q.p.d) - d) < 1e-6) || program.ops.find((q) => q.op === 'groove' && Number(q.p && q.p.d) <= d + 0.01 && Number(q.p && q.p.d) >= d - 0.6 && Number(q.p && q.p.dg) < d - 1);
  if (!o) return null;
  const p = getP(o), u = undercutFor(p.d, p.p || 1); return { z: p.z, w: p.w === 'auto' ? Math.min(u.w, p.z) : p.w };
}
function cylinderAt(program, d, z) {
  for (let i = 0; i < program.ops.length; i++) {
    const o = program.ops[i]; if (o.op !== 'contour') continue;
    const s = stepsOf(o.points || []).steps.find((q) => q.z0 < z - 0.01 && Math.abs(q.d - q.d1) < 1e-6 && Math.abs(q.d - d) < 1); if (s) return { op: i, d: s.d, z: s.z };
  }
  return null;
}
function shoulderAfter(program, d, len) { const s = cylinderAt(program, d, len); if (!s) return false; const pts = program.ops[s.op].points, big = Math.max(...pts.map((p) => Number(p.d))); return big > d && len > s.z - 1; }

function tailOp(P, p, ctx, tool, say, kind, o) {
  if (!(p.z > 0)) return 'the depth must be more than 0';
  if (ctx.support) return 'the tailstock centre is in: drill before it goes in';
  if (!tool) return 'choose a tool of the tailstock';
  if (tool.len && p.z > tool.len) return `this tool is ${fmt(tool.len)} mm long`;
  const cd = cutFor(ctx, null, kind === 'reamer' ? 'ream' : kind, o.d, { ...tool, dia: o.d }); auto(p, 'rpm', cd ? cd.rpm : 500);
  P.park(true);
  P.pause(`Put ${tool.id} in the tailstock: ${tailWords(tool)}. Then START`, 'tailtool', { id: tool.id, kind, d: o.d, out: tool.out });
  P.spindle(p.rpm);
  P.pause(`${say}, ${Math.round(p.rpm)} rpm. Tailstock back, then START`, 'tail', { id: tool.id, kind, ...o, rpm: Math.round(p.rpm), out: tool.out }, { kind, d: o.d, z: o.z });
  P.stop(); P.lost = true;
  if (kind === 'centredrill') ctx.centred = true;
  return null;
}

// Tap or die: the program turns the chuck forward and back with G84.1 while the operator follows with the tailstock, or it stops
// with the spindle off and the thread is cut by hand.
function byTap(P, p, ctx, tool, kind, d, pitch) {
  if (!(p.z > 0)) return 'the depth must be more than 0';
  if (ctx.support) return 'the tailstock centre is in: cut this thread before it goes in';
  if (tool && tool.len && kind === 'tap' && p.z > tool.len) ctx.warn(`this tap has ${fmt(tool.len)} mm of thread`);
  auto(p, 'rpm', tapRpm(d, ctx.material)); const name = tool ? tailWords(tool) : `${kind} M${fmt(d)}`, turns = turnsFor(p.z, pitch), long = kind === 'die' ? 'long' : 'deep', left = !!(tool && tool.left), info = { id: tool && tool.id, kind, d, p: pitch, z: p.z, od: kind === 'die' && tool ? tool.od : undefined, out: tool && tool.out };
  P.park(true);
  if (!(p.els > 0)) {
    P.pause(`${name[0].toUpperCase()}${name.slice(1)} by hand, ${fmt(p.z)} ${long}, spindle off. Take the ${kind} off, tailstock back, then START`, 'tail', info, { kind, d, p: pitch, z: p.z, left }); P.lost = true; return null;
  }
  if (!(p.fwd > p.back && p.fwd >= 0.25 && p.fwd <= 20 && p.back >= 0 && p.back <= 10)) return 'turns forward must be more than turns back';
  if (!(p.rpm >= TAP_RPM[0] && p.rpm <= TAP_RPM[1])) return `the speed must be ${TAP_RPM[0]} to ${TAP_RPM[1]} rpm`;
  if (turns < 1 || turns > 200) return 'the thread must be 1 to 200 turns long';
  P.pause(`Put ${tool ? tool.id : 'it'} in the tailstock: ${name}. Oil, clamp open, hold it at the ${kind === 'die' ? 'bar' : 'hole'}. The chuck will turn after START`, 'tail', { ...info, els: 1, fwd: p.fwd, back: p.back, rpm: Math.round(p.rpm), turns, left: left ? 1 : undefined });
  P.tap({ fwd: p.fwd, back: p.back, turns, rpm: Math.round(p.rpm), left }, { kind, d, p: pitch, z: p.z, left });
  P.pause(`The ${kind} is off the thread. Take the tailstock back, then START`, 'tailout', {}); P.lost = true;
  return null;
}
const threadPitch = (d) => (THREADS.find((t) => t.d === Number(d) && !t.fine) || { pitch: Math.round(d * 0.15 * 100) / 100 }).pitch;

// position 'axial' = from the front (cutter along Z), 'radial' = from the side (cutter along X)
export const MOUNT = {
  axial: { side: 'front', title: 'From the front', text: 'Mount it pointing at the chuck, tip on the centre line' },
  radial: { side: 'side', title: 'From the side', text: 'Mount it pointing at the part from your side, tip on the centre line' },
  angle: { side: 'angle', title: 'At an angle', text: 'Turn the live tool {a}° between the chuck and you, tip on the centre line' },
};
function startLive(P, ctx, tool, position, cd, ang) {
  const id = tool ? tool.id : 'tool';
  if (ctx.livePos !== position || ctx.liveId !== id || ctx.liveAng !== ang) {
    const rpm = cd ? cd.rpm : 0;
    P.park();
    P.pause(TEXT.live(tool || { kind: 'mill', dia: 6 }, MOUNT[position].side, rpm, ang), 'live', { pos: position, ang, side: MOUNT[position].side, id, kind: tool ? tool.kind : 'mill', d: tool ? tool.dia : 6, rpm });
    if (ctx.cfg.cMode !== 'manual' && !ctx.cReady) { P.pause('Turn the Spindle Lock on and set C = 0, then START', 'lock', {}); ctx.cReady = true; }
    ctx.livePos = position; ctx.liveId = id; ctx.liveAng = ang; P.hy = 0; P.ang = ang; P.lost = true;
  }
  P.mode('G94');
  P.live = position;
}

// ------------------------------------------------------------------ program
// program = { name, title, material, stock:{d,len,bore?}, ops:[{op, tool, p, points?}], setup? }
// ctxIn = { machine, materials:[...], tools:[...] }
export function generate(program, ctxIn = {}) {
  const machine = ctxIn.machine || DEFAULT_MACHINE;
  const g = machine.gcode || {}, stock = { d: Number(program.stock && program.stock.d) || 30, len: Number(program.stock && program.stock.len) || 60, bore: Number(program.stock && program.stock.bore) || 0 };
  const chg = machine.toolChange || {}, swing = machine.swingMm || 250;
  const cfg = { zSign: g.zSign || 1, clearX: g.clearX ?? 1, clearZ: g.clearZ ?? 2, cMode: (machine.cAxis && machine.cAxis.mode) || 'axis', cFeed: 1800,
    change: { d: Math.min(stock.d + (chg.clearD ?? 80), swing - 10), z: -(chg.z ?? 60) } };
  const material = (ctxIn.materials || []).find((m) => m.id === program.material) || null;
  const tools = ctxIn.tools || [], ops = program.ops || [];
  const faceOp = ops.find((o) => o.op === 'face'), face = faceOp ? getP(faceOp).depth : 0;
  const hold = program.setup && program.setup.hold, H = hold && machine.workholding && machine.workholding[hold];
  const P = new Path(cfg, stock.d); P.top = (program.cut && program.cut.rpm) || 0;
  const errors = [], warnings = [], fixes = [];
  const ctx = { machine, material, stock, cfg, tools, program: { ...program, ops }, profile: null, flats: null, livePos: null, cReady: false, hole: stock.bore ? { d: stock.bore, z: stock.len + 1 } : null, support: null, centred: false, holdRpm: H ? H.maxRpm : 0, cut: program.cut || null };
  if (!material) warnings.push('no material: feeds and speeds are only a guess');
  let lastTool = null, zf = -face;                             // zf: Z of the face now, so the touch-off text says the right number
  if (stock.d > 0) P.pos = null;
  ops.forEach((o, i) => {
    if (!OPS[o.op]) { errors.push(`${i + 1}. unknown operation ${o.op}`); return; }
    const def = OPS[o.op], tool = tools.find((t) => t.id === o.tool) || null, where = `${i + 1}. ${def.name}: `;
    ctx.op = o; ctx.tool = tool; ctx.warn = (t, fix) => { warnings.push(where + t); if (fix) fixes.push({ op: i, text: t, ...fix, for: i }); };
    if (def.toolKinds && tool && (!def.toolKinds.includes(tool.kind) || !!def.tail !== (tool.slot === 'tail'))) warnings.push(`${where}${tool.id} ${tool.name || tool.kind} does not fit here, choose another tool`);
    if (!def.live && !def.tail && !tool) warnings.push(`${where}no tool chosen`);
    P.op = i;
    P.raw(`(@op ${i + 1} ${o.op} ${tool ? tool.id : '-'} ${def.name})`);
    if (!def.live && ctx.livePos) { P.park(); P.live = null; P.pause('Spindle Lock off, live tool done and out of the holder, then START', 'live', { off: 1 }); ctx.livePos = null; ctx.liveId = null; ctx.cReady = false; P.lost = true; lastTool = null; }
    if (!def.live) P.live = null;
    if (!def.live && !def.tail && tool && tool.id !== lastTool) {
      P.park();
      P.pause(TEXT.tool(tool, zf), 'tool', { id: tool.id, kind: tool.kind, w: tool.kind === 'groove' ? tool.width || 2 : undefined, d: tool.kind === 'bore' ? tool.dia : undefined, nr: tool.noseR, inside: tool.inside ? 1 : undefined, sharp: tool.kind === 'thread' ? (isSharp(tool) ? 1 : 0) : undefined,
        z: zf || undefined, off: tool.offX !== undefined && tool.offZ !== undefined ? 1 : 0, away: 1 });
      P.lost = P.touched = true; lastTool = tool.id;
    }
    P.tk = tool ? (tool.kind === 'thread' && tool.inside ? 'threadin' : tool.kind) : (def.toolKinds || ['turn'])[0]; P.tw = tool ? tool.width : undefined; P.td = tool ? tool.dia ?? tool.d : undefined;
    P.nr = tool && (tool.kind === 'turn' || tool.kind === 'bore') ? tool.noseR || 0 : 0;
    const p = getP(o), far = def.live ? 0 : Math.max(0, ...(def.points ? (o.points || []).map((q) => Number(q.z) || 0) : []), ...(['groove', 'undercut', 'cutoff', 'chamfer'].includes(o.op) ? [p.z + (o.op === 'cutoff' ? (tool && tool.width) || 2 : 0)] : []), o.op === 'thread' && p.len !== 'auto' ? p.len : 0);
    const err = far > stock.len + 1e-6 ? `goes to Z ${fmt(far)}, only ${fmt(stock.len)} mm are out of the chuck` : BUILD[o.op](P, p, cfg, ctx, tool);
    if (err) errors.push(`${where}${err}`); else if (o.op === 'face') zf = 0;
    Object.defineProperty(o, '_resolved', { value: p, enumerable: false, configurable: true, writable: true });
  });
  if (P.pos) { if (P.live) P.live = null; if (P.pos.d < P.out) P.rapid(P.out, P.pos.z); }

  // G-code
  const lines = [`(${plain(program.title || program.name || 'program')} - kaz_works ELS)`];
  lines.push(`(${tag('x', { name: program.name || 'part', d: stock.d, len: stock.len, bore: stock.bore || undefined, face, mat: program.material }).replace('@pause x', '@part')})`);
  if (material) lines.push(`(material ${plain(material.name)}, bar D${fmt(stock.d)}, ${fmt(stock.len)} out of the chuck)`);
  lines.push('G21 G90 G18');
  let len = 0, last = null;
  const sim = [];
  for (const m of P.moves) {
    if (m.k === 'note') { lines.push(`(${plain(m.text)})`); continue; }
    if (m.k === 'raw') { lines.push(m.text); continue; }
    if (m.k === 'pause') { lines.push(`(${m.tag})`, `M0 (${m.text})`); sim.push({ k: 'pause', text: m.text, hole: m.hole, info: m.info, op: m.op, line: lines.length }); continue; }
    if (m.k === 'C') { lines.push(`G0 Y${fmt(m.c)} F${m.f}`); sim.push({ k: 'C', c: m.c, op: m.op, line: lines.length }); continue; }
    if (m.k === 'TAP') { lines.push(g84(m)); sim.push({ k: 'TAP', hole: m.hole, op: m.op, line: lines.length }); continue; }
    const X = -m.d / 2, Z = cfg.zSign * m.z;
    if (m.k === 'G32') lines.push(`G32 Z${fmt(Z)} F${fmt(m.f)}`);
    else if (m.k === 'G0') {                                 // one axis moves: one word, so nothing is ever cut diagonally by surprise
      const only = m.only || (last && !m.live ? (Math.abs(last.z - m.z) < 1e-9 ? 'x' : Math.abs(last.d - m.d) < 1e-9 ? 'z' : '') : '');
      lines.push(`G0${only === 'z' ? '' : ` X${fmt(X)}`}${only === 'x' ? '' : ` Z${fmt(Z)}`}`);
    }
    else lines.push(`G1 X${fmt(X)} Z${fmt(Z)} F${m.f < 5 ? fmt(m.f) : Math.round(m.f)}`);
    if (last) len += Math.hypot((m.d - last.d) / 2, m.z - last.z);
    sim.push({ k: m.k, d: m.d, z: m.z, c: m.c, live: m.live || null, ...(m.y ? { y: m.y } : {}), ...(m.ang ? { ang: m.ang } : {}), f: m.f, op: m.op, tk: m.tk, tw: m.tw, td: m.td, nr: m.nr, line: lines.length });
    last = m;
  }
  lines.push('M5', 'M2');
  let gcode = lines.join('\n') + '\n', parsed = parseGcode(gcode);
  // corrections saved with the program after measuring a part: op.corr = { dia, len }, see rerun.js
  const corr = Object.fromEntries(ops.map((o, i) => [i, o.corr]).filter(([, q]) => q && (q.dia || q.len)));
  if (Object.keys(corr).length && !errors.length) {
    gcode = applyTo(gcode, { corr, machine }).text; parsed = parseGcode(gcode); timeMoves(parsed, machine, START_POS(stock.d, face));
    if (parsed.length === sim.length) sim.forEach((m, i) => { const q = parsed[i]; m.line = q.line; if (m.d !== undefined && q.x1 !== undefined) { m.d = -2 * q.x1; m.z = cfg.zSign * q.z1; } });
  }
  const time = timeMoves(parsed, machine, START_POS(stock.d, face));
  return { gcode, moves: sim, errors, warnings, fixes, pauses: sim.filter((m) => m.k === 'pause'), stats: { len, time, timeMin: time / 60, lines: gcode.split('\n').length - 1 }, stock: { ...stock, face }, profile: ctx.profile, flats: ctx.flats, cfg };
}

// Steps for working cut by cut with the big readout (Lathe). Every step has one target, so the app can move on by
// itself when the tool gets there. style 'cycle': the ELS cuts each cylinder / thread by itself between stops the app
// sets (one START); 'hand': the operator feeds every pass.
// step: { op, title, phase: tool|move|cut|retract|cycle|measure|index|tail|note, axis?, dia|pos|c?, text, pass?, passes?, feed?, rpm?, setup? }
export function guidePlan(program, ctxIn = {}, { style = 'cycle' } = {}) {
  const machine = ctxIn.machine || DEFAULT_MACHINE, zSign = (machine.gcode && machine.gcode.zSign) || 1, clearX = 1, clearZ = 2;
  const material = (ctxIn.materials || []).find((m) => m.id === program.material) || null, tools = ctxIn.tools || [];
  const stock = { d: Number(program.stock && program.stock.d) || 30 }, ctx = { machine, material, stock, cut: program.cut || null };
  generate(program, ctxIn);                               // fills _resolved: the same auto values as in the program
  const steps = [];
  let lastTool = null, faced = !program.ops.some((o) => o.op === 'face'), holeD = Number(program.stock && program.stock.bore) || 0;
  program.ops.forEach((o, op) => {
    if (!OPS[o.op]) return;
    const p = { ...getP(o), ...(o._resolved || {}) }, tool = tools.find((t) => t.id === o.tool) || null, title = OPS[o.op].name;
    const add = (phase, text, x = {}) => steps.push({ op, title, phase, text, ...x });
    const z = (v) => ({ axis: 'z', pos: zSign * v }), xd = (d) => ({ axis: 'x', dia: d });
    if (OPS[o.op].tail) {
      if (o.op === 'support') add('tail', 'Put the centre in and lock the tailstock', { tool: tool && tool.id });
      else {
        add('tail', `${o.op === 'tap' || o.op === 'die' ? `${o.op === 'tap' ? 'Tap' : 'Die'} ${tool ? labelOf(tool.d, tool.pitch || threadPitch(tool.d)) : ''} from the tailstock` : `${title} Ø${fmt(tool ? tool.d : 0)} (${tool ? tool.id : '-'})`}, ${fmt(p.z === 'auto' ? 0 : p.z)} deep`, { tool: tool && tool.id, depth: p.z, rpm: p.rpm > 0 ? p.rpm : undefined, ...(isTapDie(tool) ? { tap: true } : {}) });
        if (tool && (o.op === 'drill' || o.op === 'ream')) holeD = tool.d;
      }
      return;
    }
    if (tool && tool.id !== lastTool && !OPS[o.op].live) { add('tool', TEXT.tool(tool, faced ? 0 : -getP(program.ops.find((q) => q.op === 'face')).depth).replace(/[,.]? Then START$|, then START$/, ''), { tool: tool.id }); lastTool = tool.id; }
    if (o.op === 'face') faced = true;
    const roughFinish = (list, from0, inside) => {         // list of cylinders { d, z }, biggest removal first
      const big = inside ? Math.max(...list.map((s) => s.d)) : stock.d, x = inside ? { inside: true } : {};
      const cr = cutFor(ctx, o, 'rough', big, tool, x), cf = cutFor(ctx, o, 'finish', big, tool, x), doc = p.doc > 0 ? p.doc : cr ? cr.ap : FALLBACK.doc;
      const rough = { feed: p.f > 0 ? p.f : FALLBACK.f, rpm: cr ? cr.rpm : FALLBACK.rpm }, fin = { feed: p.ff > 0 ? p.ff : FALLBACK.ff, rpm: cf ? cf.rpm : FALLBACK.rpm };
      let from = from0; const FIN = Math.max(0.1, 2 * (p.allow || 0.2)), g = inside ? -1 : 1;     // left on the diameter for the finishing pass
      for (const s of list) {
        if (g * (from - s.d) <= 1e-6) continue;
        const to = inside ? Math.max(from, s.d - FIN) : Math.min(from, s.d + FIN), n = Math.max(1, Math.ceil(Math.abs(from - to) / 2 / doc - 1e-6));
        const cyc = (a, b, passes, cd) => ({ setup: { mode: 4, pitch: cd.feed, passes, aux: !inside, zr: -zSign * clearZ, zl: zSign * s.z, xo: -Math.max(a, b) / 2, xi: -Math.min(a, b) / 2 }, passes, ...cd });
        if (g * (from - s.d) > FIN + 1e-6) {
          if (style === 'cycle') add('cycle', `Rough to Ø${fmt(to)}, length ${fmt(s.z)}`, cyc(from, to, n, rough));
          else for (let k = 1; k <= n; k++) {
            const d = r3(from - (from - to) * k / n), q = { pass: k, passes: n, ...rough };
            add('move', 'In front of the face', { ...z(-clearZ), ...q }); add('move', `Infeed to Ø${fmt(d)}`, { ...xd(d), ...q });
            add('cut', `Cut to Z ${fmt(s.z)}`, { ...z(s.z), ...q }); add('retract', 'Back off', { ...xd(d + g * 2 * (inside ? 0.4 : clearX)), ...q });
          }
          add('measure', `Measure the ${inside ? 'hole' : 'part'}: it should be Ø${fmt(to)}`, { dia: to });
        }
        if (style === 'cycle') add('cycle', `Finish Ø${fmt(s.d)}, length ${fmt(s.z)}`, cyc(to, s.d, 1, fin));
        else {
          add('move', 'In front of the face', { ...z(-clearZ), ...fin }); add('move', `End Ø${fmt(s.d)}`, { ...xd(s.d), ...fin });
          add('cut', `Finish to Z ${fmt(s.z)}`, { ...z(s.z), ...fin }); add('retract', 'Back off', { ...xd(s.d + g * 2 * (inside ? 0.4 : clearX)), ...fin });
        }
        for (let i = 0; i < springs(ctx); i++) {
          if (style === 'cycle') add('note', `Spring pass: START once more at Ø${fmt(s.d)}, nothing is changed`);
          else { add('move', 'Spring pass: in front of the face', { ...z(-clearZ), ...fin }); add('move', `The same Ø${fmt(s.d)}`, { ...xd(s.d), ...fin }); add('cut', `Spring pass to Z ${fmt(s.z)}`, { ...z(s.z), ...fin }); add('retract', 'Back off', { ...xd(s.d + g * 2 * (inside ? 0.4 : clearX)), ...fin }); }
        }
        from = s.d;
      }
    };
    if (o.op === 'contour' || o.op === 'bore') {
      const inside = o.op === 'bore', S = stepsOf(o.points || []).steps; if (!S.length) return;
      const cyl = S.filter((s) => Math.abs(s.d1 - s.d) < 1e-6).map((s) => ({ d: s.d, z: s.z }));
      cyl.sort((a, b) => (inside ? a.d - b.d : b.d - a.d));
      roughFinish(cyl, inside ? (p.d0 > 0 ? p.d0 : holeD) : stock.d, inside);
      const S2 = S.filter((s) => Math.abs(s.d1 - s.d) >= 1e-6);
      if (S2.length) add('note', `Tapers with TAPER: ${S2.map((s) => `Ø${fmt(s.d)} to Ø${fmt(s.d1)}, Z ${fmt(s.z0)} to ${fmt(s.z)}`).join(', ')}`);
      const edges = (o.points || []).filter((q) => q.c > 0 || q.r > 0);
      if (edges.length) add('note', `Edges: ${edges.map((q) => `${q.c > 0 ? `chamfer ${fmt(q.c)}` : `radius ${fmt(q.r)}`} at Ø${fmt(Number(q.d))}`).join(', ')}`);
    } else if (o.op === 'chamfer') {
      add('note', `Chamfer ${fmt(p.c)} at Ø${fmt(p.d)}, Z ${fmt(p.z)}`);
    } else if (o.op === 'face') {
      const cr = cutFor(ctx, o, 'rough', stock.d, tool), cd = { feed: p.f > 0 ? p.f : FALLBACK.f, rpm: cr ? cr.rpm : FALLBACK.rpm }, n = evenPasses(p.depth, p.doc > 0 ? p.doc : FALLBACK.doc).length, out = stock.d + 2 * clearX;
      if (style === 'cycle') add('cycle', `Face ${fmt(p.depth)} mm off, to Z 0`, { setup: { mode: 5, pitch: cd.feed, passes: n, aux: true, zr: -zSign * p.depth, zl: 0, xo: -out / 2, xi: -(p.di || 0) / 2 }, passes: n, ...cd });
      else for (let k = 1; k <= n; k++) {
        const zz = r3(-p.depth + p.depth * k / n), g = { pass: k, passes: n, ...cd };
        add('move', 'Outside the bar', { ...xd(out), ...g }); add('move', `Infeed to Z ${fmt(zz)}`, { ...z(zz), ...g });
        add('cut', p.di > 0 ? `Face to Ø${fmt(p.di)}` : 'Face to the centre', { ...xd(p.di || 0), ...g }); add('retract', 'Back off', { ...z(zz - 1), ...g });
      }
    } else if (o.op === 'groove' || o.op === 'undercut' || o.op === 'cutoff') {
      const tw = tool && tool.width ? tool.width : 2, cd0 = cutFor(ctx, o, 'groove', p.d || stock.d, tool), cd = { feed: p.f > 0 ? p.f : FALLBACK.fg, rpm: cd0 ? Math.min(cd0.rpm, o.op === 'cutoff' ? 800 : 1e9) : 300 };
      const u = o.op === 'undercut' ? undercutFor(p.d, p.p) : null, safe = (p.d || stock.d) + 2 * clearX, bottom = o.op === 'cutoff' ? p.dEnd : p.dg === 'auto' ? u.dg : p.dg, w = p.w === 'auto' ? u.w : p.w;
      const zs = o.op === 'cutoff' ? [p.z + tw] : plungeAt(p.z, w, tw).map(r3);
      zs.forEach((q, k, all) => {
        const g = { pass: k + 1, passes: all.length, ...cd };
        add('move', 'Outside the part', { ...xd(safe), ...g }); add('move', `Chuck side of the blade to Z ${fmt(q)}`, { ...z(q), ...g });
        add('cut', `Plunge to Ø${fmt(bottom)}`, { ...xd(bottom), ...g }); add('retract', 'Out of the groove', { ...xd(safe), ...g });
      });
    } else if (o.op === 'thread') {
      const ins = p.inside > 0, sharp = isSharp(tool), hole = threadHole(p.d, p.p), end = threadEnd(p.d, p.p, { sharp, inside: ins }), h = Math.abs(ins ? end - hole : p.d - end) / 2;
      const cd = cutFor(ctx, null, 'thread', p.d, tool, { pitch: p.p }), n = p.passes > 0 ? p.passes : threadDepths(h).length, len = p.len === 'auto' ? 20 : p.len;
      add('cycle', `Thread M${fmt(p.d)}×${fmt(p.p)}${ins ? ' inside' : ''}, end Z ${fmt(len)}`, { setup: { mode: 7, pitch: p.p, passes: n, aux: !ins, zr: -zSign * Math.max(clearZ, 2 * p.p), zl: zSign * len, xo: -r3((ins ? end : p.d) / 2), xi: -r3((ins ? hole : end) / 2) }, passes: n, feed: p.p, rpm: cd ? cd.rpm : 300 });
      add('measure', 'Try the nut. Too tight: 0.05 DEEPER, then START', { thread: true });
    } else {
      const n = p.n || 1, a0 = p.a0 || 0, m = MOUNT[OPS[o.op].live];
      add('tool', OPS[o.op].live === 'angle' ? `Turn the live tool ${fmt(p.ang)}° between the chuck and you: ${toolWords(tool)}. Tip on the centre line` : `Mount the live tool ${m.title.toLowerCase()}: ${toolWords(tool)}. Tip on the centre line`, { tool: tool && tool.id, live: OPS[o.op].live, ang: p.ang }); lastTool = null;
      if (OPS[o.op].live === 'angle') { add('note', `${title}: X and Z have to move together along the tool. Send it as a whole part`); return; }
      if (p.h || (o.op === 'keyway' && tool && p.w > tool.dia) || (o.op === 'flats' && tool && tool.dia < 2 * Math.sqrt(Math.max(0, (p.d / 2) ** 2 - (p.af / 2) ** 2)) + 0.5)) add('note', p.h ? `Set the height of the live tool to ${high(p.h)}` : 'Several heights: send it as a whole part');
      for (let k = 0; k < n; k++) {
        const g = { pass: k + 1, passes: n }, a = a0 + k * 360 / n;
        add('index', `Turn the spindle to ${fmt(a)}°, Spindle Lock on`, { axis: 'c', c: a, ...g });
        if (o.op === 'drillFace') { if (k === 0) add('move', `To the bolt circle Ø${fmt(p.pcd)}`, { ...xd(p.pcd), ...g }); add('cut', `Drill to Z ${fmt(p.depth)}`, { ...z(p.depth), ...g }); add('retract', 'Out of the hole', { ...z(-clearZ), ...g }); }
        else if (o.op === 'drillRadial') { add('move', `Over the hole, Z ${fmt(p.z)}`, { ...z(p.z), ...g }); add('cut', 'Drill', { ...xd(p.depth > 0 ? p.d - 2 * p.depth : 0), ...g }); add('retract', 'Out of the hole', { ...xd(p.d + 2 * clearX), ...g }); }
        else if (o.op === 'keyway') { add('move', `Start of the keyway, Z ${fmt(p.z0)}`, { ...z(p.z0), ...g }); add('cut', `Depth: Ø${fmt(p.d - 2 * p.t)}`, { ...xd(p.d - 2 * p.t), ...g }); add('cut', `Mill to Z ${fmt(p.z1)}`, { ...z(p.z1), ...g }); add('retract', 'Out', { ...xd(p.d + 2 * clearX), ...g }); }
        else if (o.op === 'flats') { add('move', 'In front of the flat', { ...z(p.z0 - 5), ...g }); add('move', `Across flats: X at Ø${fmt(p.af)}`, { ...xd(p.af), ...g }); add('cut', `Mill to Z ${fmt(p.z1)}`, { ...z(p.z1), ...g }); add('retract', 'Out', { ...xd(p.d + 2 * clearX), ...g }); }
        else { add('move', 'Beside the part', { ...xd((p.d || stock.d) + 6), ...g }); add('cut', `Depth Z ${fmt(p.depth)}`, { ...z(p.depth), ...g }); add('cut', 'Across to the centre', { ...xd(0), ...g }); add('retract', 'In front of the face', { ...z(-clearZ), ...g }); }
      }
    }
  });
  return steps;
}

export const DEFAULT_MACHINE = {
  spindle: { maxRpm: 2000, minRpm: 50, powerKw: 1, efficiency: 0.8 }, chuck: { maxRpm: 3000 },
  liveTool: { maxRpm: 20000 }, cAxis: { mode: 'axis' }, gcode: { zSign: 1, clearX: 1, clearZ: 2 }, toolChange: { clearD: 80, z: 60 },
};
