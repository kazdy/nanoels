// The G-code of a program as the ELS will run it, and changes by hand: line by line, for a finger. The same editor in Program and in Part.
// use(text) -> true when the changed text was taken; back() = the program as it was made (only when it was changed by hand before).
import { h, clear, sheet, textInput, toast, confirmBox } from '../ui.js';
import { checkLines, upper } from '../gcodecheck.js';
import { dryRun, defaultSetup } from '../dryrun.js';
import { readProgram } from '../stock.js';

const ROW = 44;
// what the collision check finds in the text; null = it could not look
function crashes(app, text) {
  try { const rd = readProgram(text, { tools: app.tools, machine: app.machine }), need = Math.max(5, ...rd.path.filter((q) => q.kind !== 'rapid').map((q) => q.z1)); return dryRun(text, defaultSetup({ d: rd.bar.d, len: need }, { needZ: Math.max(need, rd.bar.len - 8), allowance: rd.bar.face }), { machine: app.machine, tools: app.tools }).events.filter((e) => e.level === 'crash').map((e) => e.text); } catch (e) { console.warn('check', e); return null; }
}
export function gcodeEditor({ app, name, text, useLabel = 'SEND TO THE LATHE', use, back = null }) {
  const start = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n'), hist = []; let lines = start.slice(), at = 0, bad = new Map(), busy = false;
  const list = h('div.gc-in'), box = h('div.gc.scroll', { onscroll: () => rows() }, list), say = h('p.gc-say'), bar = h('div.gc-bar'), foot = h('div.row.end');
  const changed = () => lines.length !== start.length || lines.some((l, i) => l !== start[i]);
  const put = (next, i) => { hist.push([lines, at]); lines = next; at = Math.max(0, Math.min(lines.length - 1, i)); paint(); show(); };
  const show = () => { const y = at * ROW; if (y < box.scrollTop) box.scrollTop = y; else if (y + ROW > box.scrollTop + box.clientHeight) box.scrollTop = y + ROW - box.clientHeight; rows(); };
  function rows() {
    const a = Math.max(0, Math.floor(box.scrollTop / ROW) - 4), b = Math.min(lines.length, a + Math.ceil((box.clientHeight || 440) / ROW) + 8); list.style.height = `${lines.length * ROW}px`;
    clear(list).append(...lines.slice(a, b).map((l, k) => { const i = a + k; return h('button.gc-l' + (i === at ? '.on' : '') + (bad.has(i) ? '.bad' : '') + (/^\s*\(/.test(l) ? '.cm' : ''), { 'data-line': i + 1, style: { top: `${i * ROW}px` }, onclick: () => { if (i === at) edit(); else { at = i; paint(); } } }, h('i', {}, String(i + 1)), h('span', {}, l || ' ')); }));
  }
  async function edit(add = false) {
    const v = await textInput({ title: add ? `New line after ${at + 1}` : `Line ${at + 1}`, value: add ? '' : lines[at], placeholder: 'G1 X-10 Z5 F0.1', code: true }); if (v === null) return; const t = upper(v); if (add ? !t : t === lines[at]) return;
    const n = lines.slice(); if (add) n.splice(at + 1, 0, t); else n[at] = t; put(n, add ? at + 1 : at);
  }
  function paint() {
    bad = checkLines(lines.join('\n'), { maxRpm: app.machine.spindle.maxRpm }); rows(); const first = [...bad.keys()][0], ch = changed();
    say.textContent = bad.has(at) ? `Line ${at + 1}: ${bad.get(at)}` : bad.size ? `Line ${first + 1}: ${bad.get(first)}` : ch ? 'Changed by hand, not on the lathe yet' : 'X is the radius with a minus, Z goes to the chuck. Tap a line, tap it again to change it'; say.classList.toggle('warn', !!bad.size);
    clear(bar).append(h('button', { onclick: () => edit() }, 'CHANGE LINE'), h('button', { onclick: () => edit(true) }, '+ LINE BELOW'), h('button', { disabled: lines.length < 2, onclick: () => put(lines.filter((_, i) => i !== at), at) }, 'DELETE LINE'), h('button', { disabled: !hist.length, onclick: () => { [lines, at] = hist.pop(); paint(); show(); } }, 'UNDO'), ...(bad.size ? [h('button.warnbtn', { onclick: () => { at = [...bad.keys()].find((k) => k > at) ?? first; paint(); show(); } }, `ERRORS: ${bad.size}`)] : []));
    clear(foot).append(...(back ? [h('button.big.ghost', { onclick: async () => { if (await confirmBox({ title: 'Back to the program as it was made?', text: 'All changes by hand are lost.', ok: 'BACK' }) && await back()) close(); } }, 'WITHOUT MY CHANGES')] : []), h('button.big.ghost', { onclick: () => quit() }, ch ? 'Cancel' : 'Close'), h('button.big.primary', { disabled: !ch || !!bad.size, onclick: () => send() }, useLabel));
  }
  async function quit() { if (changed() && !(await confirmBox({ title: 'Leave without your changes?', text: 'The program stays as it is.', ok: 'LEAVE' }))) return; close(); }
  async function send() {
    if (busy) return; busy = true;
    try {
      const t = `${lines.join('\n')}\n`, was = crashes(app, start.join('\n')) || [], now = crashes(app, t), more = now && now.filter((e) => !was.includes(e));
      if (more === null || more.length) { if (!(await confirmBox({ title: more ? 'The check found a problem' : 'The check can not read this program', text: `${more ? `${more[0]}. ` : ''}Take it anyway?`, ok: 'TAKE IT' }))) return; }
      if (await use(t)) close();
    } catch (e) { toast(e.message, 'err'); } finally { busy = false; }
  }
  const close = sheet({ title: 'G-code', sub: `${name}, ${lines.length} lines`, width: 1080, cls: 'gcs', body: () => h('div.gc-page', {}, box, say, bar, foot) });
  paint(); return close;
}
