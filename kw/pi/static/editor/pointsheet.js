// One point, held for a moment on the drawing or in the list: everything about it in one place. The same questions as everywhere (points.js), nothing moves the machine.
import { h, clear, sheet, textInput, toast } from '../ui.js';
import { num } from '../views/lathe/model.js';

export function pointSheet(ed, i) {
  const { P, S } = ed, box = h('div.ptsheet', { 'data-k': 'pointsheet' }), v = (q) => (q === null || q === undefined || q === '' ? 'add' : num(Number(q))), sel = P.pts[i]; if (!sel) return null; let name = sel.name;
  const at = () => P.pts.findIndex((p) => p.name === name), tile = (k, label, val, fn) => h('button.pttile', { 'data-pt': k, onclick: fn }, h('span', {}, label), h('b', {}, val));
  const rename = async () => { const n = await textInput({ title: `New name of ${name}`, value: name, placeholder: 'seat' }); if (!n || n.trim() === name) return; const no = P.rename(at(), n); if (no) toast(no, 'warn'); else name = n.trim().slice(0, 10); paint(); };
  const ask = (k) => async () => { await P.askInto(at(), k); paint(); };
  const paint = () => {
    const p = P.pts[at()]; if (!p) { close(); return; }
    clear(box).append(h('div.ptgrid', {}, tile('name', 'name', p.name, rename), tile('d', 'Ø', v(p.d), ask('d')), tile('z', 'Z', v(p.z), ask('z'))),
      h('div.row.end', {}, h('button.big.ghost.danger', { onclick: () => { const n = at(); close(); if (ed.app.lathe && ed.app.lathe.go && ed.app.lathe.go.pt !== undefined) ed.app.lathe.disarm(); P.remove(n); } }, 'DELETE'), S.go ? h('button.big', { onclick: () => { const n = at(); close(); S.go(n); } }, 'GO THERE') : null, h('button.big.primary', { onclick: () => close() }, 'OK')));
  };
  const close = sheet({ title: 'Point', width: 760, body: () => box }); paint(); return close;
}
