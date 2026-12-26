// The state matrix (kw/matrix/matrix.json): the generated firmware header and the simulator module are current, every cell is well formed,
// STOP / PAUSE / E-STOP and viewing are never gated, a sentence fits on a Nextion button, and the sim and firmware use the same stage names.
import { readFileSync } from 'node:fs';
import { build } from '../../matrix/gen.mjs';
import { STAGES, KINDS, MX_FN, MX_START, COND_NAMES } from '../static/matrix.js';

const root = new URL('../../../', import.meta.url).pathname, bad = [];
const { h, j } = build();
if (readFileSync(root + 'h5/kw_matrix.h', 'utf8') !== h) bad.push('h5/kw_matrix.h is not current: node kw/matrix/gen.mjs');
if (readFileSync(root + 'kw/pi/static/matrix.js', 'utf8') !== j) bad.push('kw/pi/static/matrix.js is not current: node kw/matrix/gen.mjs');
const cells = [...Object.entries(MX_FN).flatMap(([f, c]) => c.map((x, i) => [`${f}/${STAGES[i]}`, x])), ...COND_NAMES.flatMap((n) => MX_START[n].map((x, i) => [`${n}/${KINDS[i]}`, x]))];
for (const [where, c] of cells) {
  if (!/^[+\-XWR]( .+)?$/.test(c) || ('XWR'.includes(c[0]) !== (c.length > 1))) bad.push(`${where}: bad cell "${c}"`);
  if (c.length > 2 && c.length - 2 > 42) bad.push(`${where}: "${c}" is too long for a button`);
}
for (const f of ['stop', 'view']) if (!MX_FN[f].every((c) => c === '+')) bad.push(`${f} must work in every state`);
if (MX_START.estop.some((c) => c[0] !== 'R')) bad.push('E-STOP must refuse every kind of START in red');
if (MX_FN.start[STAGES.indexOf('estop')][0] !== 'X') bad.push('START with E-STOP on is refused');
for (const n of COND_NAMES) if (MX_START[n].every((c) => c[0] === '+' || c[0] === '-')) bad.push(`${n}: never matters`);
// limits are optional in MANUAL: never refuse, never warn
for (const n of ['confirm', 'chuck']) for (const k of ['feed', 'thread']) if (!'+-'.includes(MX_START[n][KINDS.indexOf(k)][0])) bad.push(`${n}/${k}: limits are optional in MANUAL`);
console.log(bad.length ? bad.join('\n') : `matrix: ${cells.length} cells, ${STAGES.length} stages, ${COND_NAMES.length} conditions`);
process.exit(bad.length ? 1 : 0);
