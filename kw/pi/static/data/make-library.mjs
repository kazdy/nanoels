// Tool library and insert library from the compact tables below.
//   node kw/pi/static/data/make-library.mjs        writes tool-library.json and insert-library.json
// test/toollib.test.mjs checks that the two files are up to date. `src` = keys of SRC. A row with a "?" was not found in a
// catalogue: the app says "check on the tool". Read on 2026-12-23.
import { writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = {
  sum: 'Sumitomo General Catalogue, chapters C, D, E, F (my.c.misumi-ec.com/book/SED1_ENG_T01)', kor: 'Korloy catalogue, Boring Bars B204-B215 and Turning Inserts B24-B99 (cutwel.co.uk)', hof: 'Hoffmann / HOLEX data sheets (hoffmann-group.com, zoro.com)',
  tun: 'Tungaloy External Toolholders 2021-2022', fmt: 'FORMAT catalogue 23-24, pages 2/88-2/92, Wilke tools (wemag.de)', var: 'Vargus Thread Turning Holders (cutwel.co.uk)', car: 'Carmex holders (protool-ltd.co.uk)', dor: 'Dormer Pramet, product page of DCLNR 1616H09', cut: 'Cutwel, product page of MGEHL 1212-2', sec: 'Seco / Pramet, product pages of DWLNR 1616H06',
};
const LEN = { D: 60, E: 70, F: 80, H: 100, J: 110, K: 125, M: 150, N: 160, P: 170, Q: 180, R: 200, S: 250, T: 300 };

// ---- holders with inserts. id | jobs | κ entering angle | form | sentence | sizes: shank code:seat:f(?)@sources
const HOLD = `
SCLCR|turn,face|95|C|95°, for turning and facing with one tool|10 1010H06:CC0602:12@sum 12 1212F09:CC09T3:16@sum,hof 12 1212H09:CC09T3:16@sum 16 1616H09:CC09T3:20@sum,tun
MWLNR|turn,face|95|W|95°, strong, six cutting corners, takes heavy cuts|16 1616H06:WN0604:20@sec
DCLNR|turn,face|95|C|95°, strong double clamp, for heavier cuts|16 1616H09:CN0903:20@dor
PCLNR|turn,face|95|C|95°, lever clamp, the big CNMG 1204 insert|16 1616H12:CN1204:20@tun
SDJCR|finish,copy|93|D|93°, slim insert: finishing, shoulders and shallow shapes|10 1010H07:DC0702:12@sum 12 1212H11:DC11T3:16@sum 12 1212F07:DC0702:16@hof 16 1616H11:DC11T3:20@sum,tun
SVJCR|finish,copy|93|V|93°, very slim insert: finishing and copying close to a centre|10 1010H11:VC1103:10@sum 12 1212F11:VC1103:12@sum 16 1616H11:VC1103:20? 16 1616H16:VC1604:20@tun
SVJBR|copy|93|V|93°, slim insert with 5° clearance, stronger than VCMT|16 1616H16:VB1604:20?
SVVCN|copy|72.5|V|neutral, for copying to the left and to the right|12 1212F11:VC1103:6@hof 16 1616H11:VC1103:8?
SDNCN|copy|62.5|D|neutral, for shapes and slopes on both sides|12 1212F07:DC0702:6@hof 12 1212H11:DC11T3:6@hof 16 1616H11:DC11T3:8?
SSDCN|chamfer,turn|45|S|45° both ways, for chamfers and strong rough cuts|12 1212F09:SC09T3:6@hof 16 1616H09:SC09T3:8?
SCMCN|turn|50|C|neutral, roughing towards both sides|12 1212F09:CC09T3:6? 16 1616H09:CC09T3:8?
STGCR|turn|91|T|91°, three corners, for turning up to a shoulder|10 1010F09:TC0902:12? 12 1212F11:TC1102:16? 16 1616H16:TC16T3:20?
SCGCR|turn|90|C|90°, for turning up to a square shoulder|12 1212F09:CC09T3:16? 16 1616H09:CC09T3:20?`;

// ---- boring bars. id | jobs | κ | form | sentence | bar Ø: code:seat:smallest bore:f:reach (?)@sources. The bigger bore of the catalogues.
const BARS = `
SCLCR|bore|95|C|95°, bores and faces the bottom, the usual first bar|8 S08K:CC0602:11:6:32@sum,kor 10 S10K:CC0602:13:7:40@sum,kor 12 S12M:CC0602:16:9:48@sum,kor 16 S16R:CC09T3:20:11:64@sum,kor
SDUCR|bore,copy|93|D|93°, slim insert, for shapes inside|10 S10M:DC0702:13:7:40@sum,kor 12 S12M:DC0702:16:9:48@sum,kor 16 S16R:DC0702:20:11:64@sum,kor
SDQCR|bore,copy|107.5|D|107.5°, cuts back behind a small step|10 S10M:DC0702:13:7:40@sum,kor 12 S12M:DC0702:16:9:48@sum,kor 16 S16R:DC0702:20:11:64@sum,kor
STUPR|bore|93|T|93°, for small bores with a flat bottom|8 S08K:TP0802:10:4:32@kor 10 C10K:TP1103:12:6:60@kor 12 C12M:TP1103:15:8:72@kor
STFCR|bore|90|T|90°, through bores and square bottoms|10 S10M:TC0902:13:7:40@kor 12 S12M:TC1102:16:9:48@kor 16 S16R:TC1102:20:11:64@kor
SCFCR|bore|90|C|90°, for square shoulders inside|10 S10K:CC0602:13:7:40? 12 S12M:CC0602:16:9:48?`;

// ---- threading: outside code:insert size:f, inside bar:insert size:smallest hole:reach
const THREAD_OUT = `10 SER 1010H11:11:12@car 12 SER 1212H16:16:16@car 16 SER 1616H16:16:16@sum,car`;
const THREAD_IN = `10 SIR 0010K11:11:13:25@var,car 12 SIR 0012M11:11:15:36? 16 SIR 0016M16:16:20:40@var,sum`;
// ---- grooving and parting: shank code:blade width:reach
const GROOVE = `10 MGEHR 1010-1.5:1.5:10? 10 MGEHR 1010-2:2:12? 12 MGEHR 1212-1.5:1.5:12? 12 MGEHR 1212-2:2:14@cut 12 MGEHR 1212-3:3:14? 16 MGEHR 1616-2:2:16? 16 MGEHR 1616-3:3:18? 16 MGEHR 1616-4:4:18?`;
const GROOVE_IN = `16 MGIVR 2016-2:2:20:4? 16 MGIVR 2016-3:3:20:4?`;
const BLADES = `12 SPB 226 blade in a holder:2:32? 12 SPB 326 blade in a holder:3:38?`;

// ---- brazed carbide, ISO 1-10. no | DIN | jobs | κ | nose angle | shape | name | sentence | sizes by the height of the shank: h x b:length(:smallest bore or blade)
const BRAZED = `
1|4971|turn|75|90|straight|Straight turning tool|roughing along the bar, 75°|10 10x10:90 12 12x12:100 16 16x16:110
2|4972|turn,chamfer|45|90|bent|Bent turning tool|45°, turns, faces and breaks edges|10 10x10:90 12 12x12:100 16 16x16:110
3|4978|turn,face,finish|93|80|offset|Offset corner tool|turns up to a shoulder and faces|12 12x12:100 16 16x10:110
4|4976|finish|0|180|broad|Broad finishing tool|wide straight edge for fine, slow finishing|10 10x10:90 12 12x12:100 16 16x16:110
5|4977|face|0|80|facing|Offset facing tool|for the face, cuts towards the centre|10 10x10:90 16 16x16:110
6|4980|turn,face,finish|90|80|side|Offset side tool|90°, turns up to a square shoulder, the one for every day|10 10x10:90 12 12x12:100 16 16x16:110
7|4981|part,groove|90|90|parting|Parting tool|grooves and parts off|12 12x8:100:3 16 16x10:110:4
8|4973|bore|75|90|boring|Boring tool|for a hole that goes right through|8 8x8:125:14 10 10x10:150:18 12 12x12:180:21 16 16x16:210:27
9|4974|bore|92|80|corner|Boring tool for corners|for a bore with a bottom or a shoulder|8 8x8:125:14 10 10x10:150:18 12 12x12:180:21 16 16x16:210:27
10|4975|finish,copy|50|80|pointed|Pointed tool|neutral, for fine turning both ways and for shapes|16 16x10:110`;
// ---- HSS, ready ground, the same way
const HSS = `
4951|turn|75|90|straight|Straight turning tool|roughing along the bar|10 10x10:100 12 12x12:110 16 16x16:140
4952|turn,chamfer|45|90|bent|Bent turning tool|45°, turns, faces and breaks edges|10 10x10:100 12 12x12:110 16 16x16:140
4953|bore|75|90|boring|Boring tool|for a hole that goes right through|8 8x8:140:14 10 10x10:160:18 12 12x12:180:21 16 16x16:180:27
4954|bore|92|80|corner|Boring tool for corners|for a bore with a bottom or a shoulder|8 8x8:140:14 10 10x10:160:18 12 12x12:180:21 16 16x16:180:27
4955|finish,copy|50|80|pointed|Pointed tool|neutral, fine turning both ways and shapes|10 10x10:100 12 12x12:110 16 16x16:140
4956|finish|0|180|broad|Broad finishing tool|wide straight edge for fine, slow finishing|10 10x10:100 12 12x12:110 16 16x16:140
4960|turn,face,finish|90|80|side|Offset side tool|90°, turns up to a square shoulder|10 10x10:100 12 12x12:110 16 16x16:140
4961|part,groove|90|90|parting|Parting tool|grooves and parts off|12 12x8:100:3 16 16x10:125:3
4963|groove|90|90|hook|Hook tool|grooves inside a hole|10 10x10:160:20 12 12x12:180:22 16 16x16:210:25
4965|face|0|80|facing|Offset facing tool|for the face, cuts towards the centre|12 12x12:110 16 16x16:140`;

const rows = (t) => t.trim().split('\n').map((l) => l.split('|')), sizes = (s) => s.split(/ (?=\d+ [A-Z\d])/).map((q) => q.trim());
const tail = (s) => { const m = s.match(/^(.*?)(?:(\?)|@([a-z,]+))?$/); return { v: m[1], ...(m[3] ? { src: m[3].split(',') } : { assumed: true }) }; };

export function build() {
  const items = [], sh = (list) => list.reduce((o, [k, v]) => ((o[k] = o[k] || []).push(v), o), {});
  for (const [id, jobs, kappa, form, say, S] of rows(HOLD)) items.push({ id, group: 'insert', std: 'ISO 5608', kind: 'turn', name: `${id} ${kappa}°`, jobs: jobs.split(','), kappa: +kappa, form, hand: id.endsWith('N') ? 'N' : 'R', say, shanks: sh(sizes(S).map((q) => { const [, b, r] = q.match(/^(\d+) (.*)$/), { v, ...x } = tail(r), [c, seat, f] = v.split(':'); return [b, { code: `${id} ${c}`, h: +b, b: +b, l: LEN[c[4]], seat, f: +f, ...x }]; })) });
  for (const [id, jobs, kappa, form, say, S] of rows(BARS)) items.push({ id: `S-${id}`, group: 'insert', std: 'ISO 6261', kind: 'bore', name: `${id} bar ${kappa}°`, jobs: jobs.split(','), kappa: +kappa, form, hand: 'R', say, shanks: sh(sizes(S).map((q) => { const [, b, r] = q.match(/^(\d+) (.*)$/), { v, ...x } = tail(r), [c, seat, minD, f, reach] = v.split(':'); return [b, { code: `${c}-${id}${seat.slice(2, 4)}`, bar: +b, l: LEN[c[3]], seat, minD: +minD, f: +f, reach: +reach, ...x }]; })) });
  const list = (s, fn) => sh(sizes(s).map((q) => { const [, b, r] = q.match(/^(\d+) (.*)$/), { v, ...x } = tail(r); return [b, { ...fn(v.split(':'), +b), ...x }]; }));
  items.push({ id: 'SER', group: 'insert', std: 'laydown threading', kind: 'thread', name: 'Outside threading holder', jobs: ['thread'], kappa: 90, form: 'E', hand: 'R', say: 'lay-down insert, for bolts', shanks: list(THREAD_OUT, ([c, z, f], b) => ({ code: c, h: b, b, l: 100, seat: `ER${z}`, f: +f })) },
    { id: 'SIR', group: 'insert', std: 'laydown threading', kind: 'thread', inside: true, name: 'Inside threading bar', jobs: ['threadin'], kappa: 90, form: 'E', hand: 'R', say: 'lay-down insert, for nuts', shanks: list(THREAD_IN, ([c, z, d, reach], b) => ({ code: c, bar: b, l: LEN[c[8]], seat: `IR${z}`, minD: +d, reach: +reach, f: b / 2 + 2.3 })) },
    { id: 'MGEHR', group: 'insert', std: 'maker standard', kind: 'groove', name: 'Grooving and parting holder', jobs: ['groove', 'part'], kappa: 90, form: 'G', hand: 'R', say: 'grooves and parts off with MGMN inserts', shanks: list(GROOVE, ([c, w, reach], b) => ({ code: c, h: b, b, l: 100, seat: `MG${(+w * 100).toFixed(0)}`, width: +w, reach: +reach })) },
    { id: 'SPB', group: 'insert', std: 'maker standard', kind: 'groove', name: 'Parting blade 26 mm', jobs: ['part'], kappa: 90, form: 'G', hand: 'N', say: 'deep parting, the blade slides in its own holder', shanks: list(BLADES, ([c, w, reach]) => ({ code: c, h: 26, b: 12, l: 110, seat: `MG${(+w * 100).toFixed(0)}`, width: +w, reach: +reach })) },
    { id: 'MGIVR', group: 'insert', std: 'maker standard', kind: 'groove', inside: true, name: 'Inside grooving bar', jobs: ['groove'], kappa: 90, form: 'G', hand: 'R', say: 'grooves inside a hole. Part cuts grooves only outside', shanks: list(GROOVE_IN, ([c, w, d, depth], b) => ({ code: c, bar: b, l: 150, seat: `MG${(+w * 100).toFixed(0)}`, width: +w, minD: +d, reach: +depth })) });
  const solid = (T, group, std, name, src) => { for (const [no, ...r] of rows(T)) { const [din, jobs, kappa, eps, shape, nm, say, S] = group === 'brazed' ? r : [no, ...r];
    items.push({ id: group === 'brazed' ? `ISO${no}` : `DIN${no}`, group, ...(group === 'brazed' ? { iso: +no } : {}), din: +din, std: std(no, din), kind: /bore/.test(jobs) ? 'bore' : /part|groove/.test(jobs) ? 'groove' : 'turn', inside: /boring|corner|hook/.test(shape) || undefined, name: nm, jobs: jobs.split(','), kappa: +kappa, eps: +eps, shape, form: 'solid', hand: /pointed|broad/.test(shape) ? 'N' : 'R', say, src,
      shanks: sh(sizes(S).map((q) => { const [, b, r2] = q.match(/^(\d+) (.*)$/), [hb, l, x] = r2.split(':'), [hh, bb] = hb.split('x').map(Number), ins = /boring|corner|hook/.test(shape); return [b, { code: name(no, `${String(hh).padStart(2, '0')}${String(bb).padStart(2, '0')}`), h: hh, b: bb, l: +l, ...(ins ? { minD: +x, reach: Math.round(bb * 4) } : x ? { width: +x, reach: Math.round(bb * 1.5) } : {}), src }]; })) }); } };
  solid(BRAZED, 'brazed', (no, din) => `ISO ${no} / DIN ${din}`, (no, s) => `ISO ${no} R ${s}`, ['fmt', 'hof']);
  solid(HSS, 'hss', (no) => `DIN ${no}`, (no, s) => `DIN ${no} R ${s}`, ['fmt', 'hof']);
  items.push({ id: 'BLANK', group: 'hss', std: 'DIN 4964', kind: 'turn', name: 'Blank, ground by you', jobs: ['turn', 'finish', 'face', 'copy', 'chamfer'], kappa: 92, eps: 75, shape: 'blank', form: 'solid', hand: 'R', say: 'a square bar of HSS, you give it the shape', src: ['hof'],
    shanks: sh([[8, 100], [10, 100], [12, 100], [16, 160]].map(([b, l]) => [b, { code: `DIN 4964 ${b}x${b}`, h: b, b, l, src: ['hof'] }])) });

  return { tools: { version: 1, note: 'Made by make-library.mjs, do not edit. shank sizes: h x b, l = length, f = tip to the far side of the shank, seat = shape + clearance + size of the insert, minD = smallest hole, assumed = not found in a catalogue', sources: SRC, items }, inserts: inserts() };
}

// ------------------------------------------------------------------ inserts
const IC = { C: { '06': 6.35, '09': 9.525, 12: 12.7 }, D: { '07': 6.35, 11: 9.525, 15: 12.7 }, V: { 11: 6.35, 16: 9.525 }, T: { '08': 4.76, '09': 5.56, 11: 6.35, 16: 9.525 }, S: { '09': 9.525 }, W: { '04': 6.35, '06': 9.525, '08': 12.7 } };
const THICK = { '02': 2.38, '03': 3.18, T3: 3.97, '04': 4.76 }, CLEAR = { N: 0, B: 5, C: 7, P: 11 };
// Korloy B26-B93: shape breaker | size corner:feed min-max/depth min-max ... V = finishing (VF or the nearest), M = medium (MP), R = roughing (RM), A = aluminium, ground and polished (AK)
const INS = `
CCMT V|060202:0.03-0.12/0.1-1.5 060204:0.1-0.25/0.3-1 09T302:0.04-0.16/0.8-1.5 09T304:0.05-0.2/0.3-1.5 09T308:0.1-0.25/0.3-1.5 120404:0.07-0.22/0.1-2
CCMT M|060202:0.04-0.12/0.2-1.5 060204:0.05-0.15/0.3-1.5 060208:0.07-0.15/0.5-2 09T302:0.07-0.15/0.3-2 09T304:0.08-0.25/0.5-2.5 09T308:0.1-0.3/0.5-2.5 120404:0.1-0.3/0.5-3.5 120408:0.15-0.35/0.8-3.5
CCGT A|060202:0.01-0.12/0.05-3 060204:0.02-0.15/0.1-3 09T302:0.02-0.2/0.05-3 09T304:0.02-0.3/0.1-5 09T308:0.03-0.5/0.1-5 120404:0.03-0.5/0.1-5
DCMT V|070202:0.03-0.12/0.1-1.5 070204:0.06-0.17/0.2-2.3 11T302:0.04-0.22/0.1-2 11T304:0.08-0.23/0.3-3 11T308:0.1-0.3/0.5-3
DCMT M|070202:0.04-0.12/0.12-1.8 070204:0.05-0.15/0.3-1.8 070208:0.08-0.22/0.3-1.8 11T302:0.04-0.15/0.3-2 11T304:0.08-0.2/0.5-2.3 11T308:0.1-0.3/0.5-2.3
DCGT A|070202:0.01-0.2/0.05-3 070204:0.02-0.3/0.1-4 11T302:0.02-0.3/0.05-4 11T304:0.03-0.5/0.1-5 11T308:0.03-0.5/0.1-5
VCMT V|110302:0.02-0.18/0.1-1? 110304:0.03-0.18/0.15-1.2 160404:0.04-0.2/0.15-1.5 160408:0.05-0.2/0.3-1.5
VCMT M|160404:0.08-0.18/0.3-2 160408:0.1-0.23/0.5-2.3
VCGT A|110302:0.02-0.2/0.05-3 110304:0.02-0.25/0.1-4 160402:0.02-0.3/0.05-5 160404:0.03-0.4/0.1-5 160408:0.03-0.5/0.1-5
VBMT V|160404:0.05-0.2/0.3-1 160408:0.1-0.25/0.3-1
VBMT M|160404:0.08-0.2/0.3-2 160408:0.1-0.25/0.5-2.3
TCMT V|110202:0.03-0.13/0.06-0.7 110204:0.05-0.2/0.3-1.2 16T304:0.05-0.2/0.3-1.5
TCMT M|090204:0.05-0.18/0.1-1 110202:0.03-0.12/0.2-1.5 110204:0.05-0.15/0.2-1.5 110208:0.1-0.28/0.25-2 16T304:0.08-0.2/0.3-2.5 16T308:0.1-0.3/0.5-2.5
TCGT A|090202:0.01-0.12/0.05-3 090204:0.02-0.15/0.1-4 110202:0.02-0.2/0.05-4 110204:0.03-0.3/0.1-4 16T304:0.03-0.4/0.1-5.5
TPMT M|080204:0.04-0.12/0.2-1? 110304:0.05-0.15/0.2-1.5? 110308:0.1-0.25/0.3-2?
SCMT V|09T304:0.05-0.2/0.3-1.5
SCMT M|09T304:0.05-0.25/0.3-2.8 09T308:0.1-0.3/0.5-2.8
WCMT M|040208:0.05-0.12/0.3-2? 06T308:0.06-0.15/0.5-3?
WNMG V|060404:0.07-0.3/0.5-1.5 060408:0.1-0.4/0.5-1.5 080404:0.07-0.3/0.5-1.5 080408:0.1-0.4/0.5-1.5
WNMG M|060404:0.1-0.4/0.4-2.8 060408:0.15-0.45/0.5-3 080404:0.1-0.4/0.4-4 080408:0.15-0.45/0.5-4.5 080412:0.15-0.5/0.8-5
WNMG R|060408:0.15-0.55/1.5-3 080408:0.15-0.55/2-4 080412:0.2-0.6/2-4
CNMG V|090304:0.07-0.3/0.5-1.5 120404:0.07-0.3/0.5-1.5 120408:0.1-0.4/0.5-1.5
CNMG M|090304:0.1-0.4/0.4-3.8 090308:0.15-0.4/0.5-4 120404:0.1-0.4/0.4-4 120408:0.15-0.45/0.5-4.5 120412:0.15-0.5/0.8-5
CNMG R|120408:0.15-0.55/2-6 120412:0.2-0.6/2-6
TNMG V|160404:0.07-0.3/0.5-1.5 160408:0.1-0.4/0.5-1.5
TNMG M|160404:0.1-0.4/0.4-3.5 160408:0.15-0.45/0.5-4
DNMG V|110404:0.07-0.3/0.5-1.5 150404:0.07-0.3/0.5-1.5 150408:0.1-0.4/0.5-1.5
DNMG M|110404:0.1-0.4/0.4-3.8 110408:0.15-0.4/0.5-4 150404:0.1-0.4/0.4-4 150408:0.15-0.45/0.5-4.5`;
const BREAK = { V: 'finishing', M: 'medium', R: 'roughing', A: 'aluminium' };
// Sumitomo F54, F55 (16 mm size, tip radius of the partial profiles as listed). 11 mm: the same pitches up to 1.5, not found as a table
const PARTIAL = `A60 60 0.5-1.5 0.09 0.09|AG60 60 0.5-3 0.1 0.1|G60 60 2-3 0.2 0.18|AG55 55 0.53-3.2 0.08 0.08`;
const ISO = [[0.5, 0.06], [0.75, 0.09], [1, 0.14], [1.25, 0.15], [1.5, 0.2], [1.75, 0.23], [2, 0.26], [2.5, 0.33], [3, 0.41]], ISO_IN = { 0.5: 0.03, 0.75: 0.04, 1: 0.06, 1.25: 0.07, 1.5: 0.09, 1.75: 0.1, 2: 0.13, 2.5: 0.15, 3: 0.19 };
const PART = [[150, 1.5, 0.15, 0.03, 0.08], [200, 2, 0.2, 0.04, 0.12], [300, 3, 0.4, 0.06, 0.18], [400, 4, 0.4, 0.08, 0.22]];

function inserts() {
  const items = [];
  for (const [head, S] of rows(INS)) { const [type, b] = head.split(' ');
    for (const q of S.split(' ')) { const m = q.match(/^(\w{2})(\w{2})(\d{2}):([\d.]+)-([\d.]+)\/([\d.]+)-([\d.]+)(\??)$/), [, l, t, c, f0, f1, a0, a1, un] = m;
      items.push({ code: `${type} ${l}${t}${c}`, id: `${type}${l}${t}${c}-${b}`, kind: 'turn', form: type[0], clear: CLEAR[type[1]], ground: type[2] === 'G', seat: `${type[0]}${type[1]}${l}${t}`, ic: IC[type[0]][l], t: THICK[t], r: +c / 10, breaker: BREAK[b], groups: b === 'A' ? ['N'] : b === 'R' ? ['P', 'K'] : ['P', 'M', 'K'], coated: b !== 'A', f: [+f0, +f1], ap: [+a0, +a1], ...(un ? { assumed: true } : { src: ['kor'] }) }); } }
  for (const size of [16, 11]) for (const side of ['E', 'I']) {
    for (const p of PARTIAL.split('|')) { const [n, ang, range, re, ri] = p.split(' '), [p0, p1] = range.split('-').map(Number); if (size === 11 && /^A?G/.test(n)) continue; items.push({ code: `${size}${side}R ${n}`, id: `${size}${side}R-${n}`, kind: 'thread', form: 'E', side, seat: `${side}R${size}`, ic: size === 16 ? 9.525 : 6.35, ang: +ang, pitch: [p0, p1], sharp: true, r: side === 'E' ? +re : +ri, groups: ['P', 'M', 'K', 'N'], coated: true, ...(size === 16 ? { src: ['sum'] } : { assumed: true }) }); }
    for (const [p, r] of ISO) { if (size === 11 && p > 2) continue; items.push({ code: `${size}${side}R ${p.toFixed(2).replace(/0$/, '')} ISO`, id: `${size}${side}R-${p}ISO`, kind: 'thread', form: 'E', side, seat: `${side}R${size}`, ic: size === 16 ? 9.525 : 6.35, ang: 60, pitch: [p, p], sharp: false, r: side === 'E' ? r : ISO_IN[p], groups: ['P', 'M', 'K', 'N'], coated: true, ...(size === 16 && p > 0.5 ? { src: ['sum'] } : { assumed: true }) }); }
  }
  for (const [n, w, r, f0, f1] of PART) items.push({ code: `MGMN ${n}`, id: `MGMN${n}`, kind: 'groove', form: 'G', seat: `MG${n}`, width: w, r, breaker: 'medium', groups: ['P', 'M', 'K'], coated: true, f: [f0, f1], assumed: true }, { code: `MGGN ${n}`, id: `MGGN${n}`, kind: 'groove', form: 'G', seat: `MG${n}`, width: w, r: 0.2, breaker: 'aluminium', ground: true, groups: ['N'], coated: false, f: [f0, f1 * 1.3], assumed: true });
  return { version: 1, note: 'Made by make-library.mjs, do not edit. f = feed mm/rev, ap = depth on the radius (Korloy catalogue, per breaker and corner). assumed = not found in a catalogue: check on the box', sources: SRC, items };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { tools, inserts: ins } = build(), put = (f, o) => writeFileSync(new URL(f, import.meta.url), JSON.stringify(o, null, 0).replace(/\{"(id|code)":/g, '\n{"$1":') + '\n');
  put('tool-library.json', tools); put('insert-library.json', ins); console.log(`${tools.items.length} tools, ${tools.items.reduce((n, t) => n + Object.values(t.shanks).flat().length, 0)} sizes, ${ins.items.length} inserts`);
}
