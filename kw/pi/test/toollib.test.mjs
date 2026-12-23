// node kw/pi/test/toollib.test.mjs : tool and insert library, codes, seats, shapes
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../static/data/make-library.mjs';
import { LIB, readCode, seatOf, insertsFor, useInsert, makeTool, fits, epsOf, minDepth } from '../static/toollib.js';
import { geoShape } from '../static/toolgeo.js';
import { cutting } from '../static/cutting.js';
import { generate, DEFAULT_MACHINE, isSharp } from '../static/gen.js';
import { dryRun, defaultSetup } from '../static/dryrun.js';
import { TEMPLATES, fromTemplate } from '../static/templates.js';

const rd = (f) => JSON.parse(readFileSync(new URL('../static/data/' + f, import.meta.url))), mats = rd('materials.json').materials, mat = (id) => mats.find((m) => m.id === id), mine = rd('tools-default.json').tools, machine = { ...DEFAULT_MACHINE, ...rd('machine-default.json') };
{ const b = build(); assert.deepEqual(rd('tool-library.json'), JSON.parse(JSON.stringify(b.tools)), 'run make-library.mjs'); assert.deepEqual(rd('insert-library.json'), JSON.parse(JSON.stringify(b.inserts)), 'run make-library.mjs'); }

// 1. every entry: sizes, a source or "assumed", a seat with inserts, a shape without holes in it
const all = LIB.tools.flatMap((t) => Object.values(t.shanks).flat().map((s) => [t, s]));
for (const [t, s] of all) {
  assert.ok(s.src || s.assumed, `${s.code}: no source`); assert.ok(t.jobs.length && t.say && t.std);
  if (s.seat) assert.ok(insertsFor({ seat: s.seat }).length, `${s.code}: no insert for ${s.seat}`); if (t.kind === 'bore' || t.inside) assert.ok(s.minD > (s.bar || s.b) * 1.05, `${s.code}: smallest hole ${s.minD}`);
  const i = s.seat ? insertsFor({ seat: s.seat })[0].insert : null;
  for (const hand of ['R', 'L']) { const q = makeTool(t, s, { insert: i, hand }), sh = geoShape(q); assert.ok(sh && sh.insert.length >= 3, s.code); for (const p of [...sh.insert, ...sh.holder, ...(sh.blade || [])]) assert.ok(p.every(Number.isFinite), `${s.code}: ${p}`);
    if (!q.inside && q.kind !== 'bore') assert.ok(Math.min(...sh.insert.map((p) => p[1])) > -0.3, `${s.code}: the tip is the point nearest to the axis`); if (i) assert.equal(seatOf(q), s.seat); assert.ok(q.name && q.holder && !/undefined|NaN/.test(JSON.stringify(q)), JSON.stringify(q)); }
}
for (const g of ['insert', 'brazed', 'hss']) assert.ok(LIB.tools.some((t) => t.group === g)); assert.deepEqual(LIB.tools.filter((t) => t.iso).map((t) => t.iso), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
for (const [id, n] of [['ISO1', 4971], ['ISO2', 4972], ['ISO3', 4978], ['ISO4', 4976], ['ISO5', 4977], ['ISO6', 4980], ['ISO7', 4981], ['ISO8', 4973], ['ISO9', 4974], ['ISO10', 4975]]) assert.equal(LIB.tools.find((t) => t.id === id).din, n);
// right hand turning tools: the insert lies on the tailstock side of the tip or straight, and the entering angle is the real one
{ const s = geoShape(makeTool(...[all.find(([t]) => t.id === 'SCLCR')][0].slice(0, 2), { insert: insertsFor({ seat: 'CC09T3' })[0].insert })), e = s.insert.at(-1), a = Math.atan2(e[0], e[1]) * 180 / Math.PI; assert.ok(Math.abs(a - 5) < 0.01, `main edge ${a}`); assert.ok(Math.abs(Math.hypot(...e) - 9.525 / Math.sin(80 * Math.PI / 180)) < 0.01, 'edge length of a 9.525 rhombus'); }
assert.equal(epsOf('V'), 35);

// 2. codes from the box
const ok = (s, x) => { const r = readCode(s); assert.ok(r.ok, `${s}: ${r.why}`); for (const [k, v] of Object.entries(x)) assert.deepEqual(k.split('.').reduce((o, q) => (o ? o[q] : o), r), v, `${s}: ${k}`); return r; };
ok('SCLCR1212F09', { type: 'holder', seat: 'CC09T3', kappa: 95, h: 12, l: 80, 'item.id': 'SCLCR', size: '12' }); ok('sclcr 1212 h09', { l: 100, code: 'SCLCR 1212H09' }); ok('SVJCL 1616 H16', { hand: 'L', seat: 'VC1604' });
ok('S12K-SCLCR06', { type: 'bar', bar: 12, seat: 'CC0602', l: 125 }); ok('CCMT 09T304', { type: 'insert', seat: 'CC09T3', 'insert.r': 0.4, 'insert.ic': 9.525 }); ok('DCGT 11T302', { 'insert.ground': true, 'insert.r': 0.2 }); ok('WNMG080408-MP', { seat: 'WN0804', 'insert.r': 0.8 });
ok('16ER 1.5 ISO', { type: 'threadinsert', seat: 'ER16', 'insert.sharp': false, 'insert.pitch': [1.5, 1.5] }); ok('16ER150ISO', { code: '16ER 1.5 ISO' }); ok('16IR AG60', { seat: 'IR16', 'insert.sharp': true, 'insert.pitch': [0.5, 3] }); ok('11IR A60', { seat: 'IR11' }); ok('16ER AG55', { 'insert.ang': 55 });
ok('MGEHR 1212-2', { type: 'groove', width: 2, seat: 'MG200' }); ok('MGMN200-G', { seat: 'MG200' }); ok('SER1212H16', { seat: 'ER16', size: '12' }); ok('SIR0010K11', { seat: 'IR11', bar: 10 });
ok('ISO 6 R 1212', { type: 'brazed', 'item.din': 4980, size: '12' }); ok('ISO10R1610', { 'item.iso': 10 }); ok('ISO 1 R 1010', { 'item.iso': 1, size: '10' }); ok('DIN 4980 R 12x12', { 'item.iso': 6 }); ok('DIN 4951', { type: 'hss', 'item.id': 'DIN4951' });
for (const bad of ['', 'xyz', '12345', 'ISO 99', '16ER']) assert.equal(readCode(bad).ok, false, bad); assert.match(readCode('hello').why, /Examples/);

// 3. what fits what
const T1 = mine.find((t) => t.id === 'T1'); assert.equal(seatOf(T1), 'CC09T3', 'read from the holder of an old tool'); assert.equal(seatOf(mine.find((t) => t.id === 'T6')), null);
for (const t of mine.filter((t) => ['T2', 'T3', 'T4', 'T9', 'T10'].includes(t.id))) assert.ok(seatOf(t) && insertsFor(t).length, `${t.id} ${t.holder}: ${seatOf(t)}`);
{ const L = insertsFor(T1, mat('c45')); assert.ok(L.every((q) => q.insert.seat === 'CC09T3') && L.some((q) => q.insert.code === 'CCMT 09T304')); assert.ok(!L.some((q) => /CNMG|0602|DCMT/.test(q.insert.code))); const bad = L.filter((q) => !q.ok); assert.ok(bad.length && bad.every((q) => /^CCGT/.test(q.insert.code) && q.why), 'polished ones are grey for steel'); assert.ok(L.findIndex((q) => !q.ok) > L.findLastIndex((q) => q.ok), 'fitting ones first'); assert.match(insertsFor(T1, mat('pa4'))[0].insert.code, /^CCGT/); }
assert.equal(fits({ seat: 'VB1604' }, LIB.inserts.find((i) => i.code === 'VCMT 160404')), false, '5° seat, 7° insert');
{ const th = makeTool(LIB.tools.find((t) => t.id === 'SER'), LIB.tools.find((t) => t.id === 'SER').shanks['12'][0], { insert: readCode('16ER 1.5 ISO').insert }); assert.equal(th.sharp, false); assert.equal(isSharp(th), false); Object.assign(th, useInsert(th, readCode('16ER AG60').insert)); assert.equal(th.sharp, true); assert.ok(insertsFor(th, null, { pitch: 1.75 }).filter((q) => q.ok).every((q) => q.insert.pitch[0] <= 1.75 && q.insert.pitch[1] >= 1.75)); }
assert.ok(minDepth(readCode('CCMT 09T308').insert) >= 0.5 && minDepth(readCode('CCGT 09T302').insert) <= 0.1);

// 4. cutting data follow the edge: brazed and uncoated slower, HSS slower still, never outside what the insert is made for
{ const c = (t) => cutting({ material: mat('c45'), toolMat: t.material, kind: 'rough', dia: 30, machine, tool: t }), mk = (id, o) => makeTool(LIB.tools.find((t) => t.id === id), LIB.tools.find((t) => t.id === id).shanks['12'][0], o), ins = c(mk('SCLCR', { insert: readCode('CCMT 09T304').insert })), br = c(mk('ISO6')), hs = c(mk('DIN4960')); assert.ok(br.vc < ins.vc * 0.7 && hs.vc < br.vc, `${ins.vc} ${br.vc} ${hs.vc}`); const f = c(mk('SCLCR', { insert: LIB.inserts.find((i) => i.id === 'CCMT09T302-M') })).f; assert.ok(f <= 0.15, `feed ${f} for R 0.2`); }

// 5. a program with library tools: Part and Check take them
{ const p = fromTemplate(TEMPLATES.find((t) => t.id === 'shaft-thread')), item = (id) => LIB.tools.find((t) => t.id === id), tl = [{ ...makeTool(item('SCLCR'), item('SCLCR').shanks['12'][0], { insert: readCode('CCMT 09T304').insert }), id: 'T1' }, { ...makeTool(item('MGEHR'), item('MGEHR').shanks['12'][1], { insert: readCode('MGMN 200').insert }), id: 'T3' }, { ...makeTool(item('SER'), item('SER').shanks['12'][0], { insert: readCode('16ER AG60').insert }), id: 'T4' }], tools = [...tl, ...mine.filter((t) => !['T1', 'T3', 'T4'].includes(t.id))], g = generate(p, { machine, materials: mats, tools }); assert.deepEqual(g.errors, []);
  const r = dryRun(g.gcode, defaultSetup(p.stock, { needZ: p.stock.len, allowance: g.stock.face }), { machine, tools }); assert.deepEqual(r.events.filter((e) => e.level === 'crash').map((e) => e.text), []); }
console.log(`toollib OK: ${LIB.tools.length} tools in ${all.length} sizes (${all.filter(([, s]) => s.assumed).length} assumed), ${LIB.inserts.length} inserts (${LIB.inserts.filter((i) => i.assumed).length} assumed)`);
