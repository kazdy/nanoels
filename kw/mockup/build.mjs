// node kw/mockup/build.mjs <out-dir> : the mockup as one folder (page at the root, the Pi app under app/), ready to
// publish or to open from any static server. No bundling: files are copied, only the two paths change.
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), out = process.argv[2];
if (!out) { console.error('usage: node build.mjs <out-dir>'); process.exit(1); }
rmSync(join(out, 'app'), { recursive: true, force: true }); mkdirSync(join(out, 'app'), { recursive: true });
cpSync(join(here, '../pi/static'), join(out, 'app'), { recursive: true });
for (const f of ['kwui.js', 'mockup.js']) cpSync(join(here, f), join(out, f));
const html = readFileSync(join(here, 'index.html'), 'utf8').replaceAll('../pi/static/', './app/');
if (html.includes('../')) throw new Error('a path still points outside the folder');
writeFileSync(join(out, 'index.html'), html);
console.log(readdirSync(out, { recursive: true }).filter((f) => /\.\w+$/.test(f)).join('\n'));
