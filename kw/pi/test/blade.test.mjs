// node kw/pi/test/blade.test.mjs : the metal that driving by hand takes off the part (part-model.js) lies exactly under the insert that the drawing shows, for every tool that can turn, bore, groove or part
// (the tools of the app and every tool of the library, both hands). A blade shows its chuck-side edge as Z: the insert reaches from there towards the tailstock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIB, makeTool, insertsFor } from '../static/toollib.js';
import { toolShape } from '../static/tooldraw.js';
import { PartModel } from '../static/part-model.js';
import { plainScene } from '../static/views/lathe/scene.js';

const mine = JSON.parse(readFileSync(new URL('../static/data/tools-default.json', import.meta.url))).tools.filter((t) => ['turn', 'bore', 'groove', 'part'].includes(t.kind)), tools = [...mine.map((t) => [t.id, t]), ['T3 as part', { ...mine.find((t) => t.kind === 'groove'), kind: 'part' }]];
for (const item of LIB.tools) if (['turn', 'bore', 'groove'].includes(item.kind)) for (const s of Object.values(item.shanks).flat()) for (const hand of item.hand === 'N' ? ['N'] : ['R', 'L']) {
  const i = s.seat ? insertsFor({ seat: s.seat })[0].insert : null; tools.push([`${s.code} ${hand}`, makeTool(item, s, { insert: i, hand })]);
}
// the lowest and the highest c of a polygon at a (edges cut by the vertical line)
const span = (P, a) => { const c = []; for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length], lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]); if (a < lo - 1e-9 || a > hi + 1e-9) continue; if (hi - lo < 1e-9) c.push(p[1], q[1]); else c.push(p[1] + (q[1] - p[1]) * (a - p[0]) / (q[0] - p[0])); } return c.length ? [Math.min(...c), Math.max(...c)] : null; };
const R0 = 30, DZ = 0.05;
// the cells that the drawn insert must clear: tool tip at radius r, shown at z. inside: the hole wall is pushed out to the outer edge of the insert
function expected(shape, origin, r, inside, hole) {
  const I = shape.insert, a0 = Math.min(...I.map((p) => p[0])), a1 = Math.max(...I.map((p) => p[0])), cells = new Set();
  for (let a = a0; a <= a1 + 1e-9; a += 0.01) { const sp = span(I, a); if (!sp) continue; const z = origin - a, ok = inside ? r + sp[1] > hole + 1e-3 : r + sp[0] < R0 - 1e-3; if (ok) cells.add(Math.round(z / DZ)); }
  return cells;
}
const near = (set, k, tol = 2) => { for (let d = -tol; d <= tol; d++) if (set.has(k + d)) return true; return false; };
let n = 0, grooves = 0;
for (const [name, t] of tools) {
  const S = toolShape(t); if (S.turned) continue;
  const inside = !!S.inside, hole = 4;
  for (const mode of ['plunge', 'along']) {
    const st = { mode: 1, aux: !inside, x: { pos: -10 }, z: { pos: 0 } };
    const F = new PartModel().setBar({ d: 2 * R0, bore: inside ? 2 * hole : 0 }); F.setTool(t); if (!F.edge) continue;
    const before = F.r.slice(), beforeB = F.ri.slice(), drawn = (z) => plainScene({ ...st, z: { pos: z } }, { tool: t, bar: 2 * R0 }).tool.z, r = inside ? 12 : 18;
    const want = new Set(), rr = inside && mode === 'plunge' ? 20 : r, put = (z) => { for (const k of expected(S, drawn(z), rr, inside, hole)) want.add(k); };
    if (mode === 'plunge') { const r1 = inside ? 20 : 35, walk = (a, b) => { for (let k = 0; k <= 10; k++) F.hand(-(a + (b - a) * k / 10), 40); }; walk(r1, r); walk(r, r1); put(40); } else { F.hand(-r, 52); for (let z = 52; z >= 28; z -= 0.05) { F.hand(-r, z); put(z); } }
    const got = new Set(); for (let i = 0; i < F.n; i++) if (inside ? F.ri[i] > beforeB[i] + 1e-4 : F.r[i] < before[i] - 1e-4) got.add(Math.round(F.zAt(i) / DZ));
    for (const k of got) assert.ok(near(want, k), `${name} ${mode}: Z ${(k * DZ).toFixed(1)} is cleared but no insert is drawn there`);
    for (const k of want) assert.ok(near(got, k), `${name} ${mode}: the insert is drawn at Z ${(k * DZ).toFixed(1)} but nothing is cleared`);
    assert.ok(got.size > 0, `${name} ${mode}: nothing cleared`); n++; if (S.kind === 'groove') grooves++;
  }
}
console.log(`blade OK: ${tools.length} tools, ${n} runs, ${grooves} of them blades`);
