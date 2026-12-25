// MEASURE: from one place to another, each one a point, an edge or where the tool stands. ΔØ, ΔZ, angle and taper; USE AS TAPER opens Taper with it.
import { h, toast } from '../ui.js';
import { MODE, num, short, dia } from '../views/lathe/model.js';
import { between } from '../views/lathe/free.js';

export function measure(ed) {
  const { app } = ed, place = () => ({ d: dia(app.els.st.x.pos), z: app.els.st.z.pos }); let M = null;
  const now = () => (M && M.a ? between(M.a, M.b || place()) : null);
  async function useTaper() {
    const q = now(), a = M.a, b = M.b || place(), out = (b.z - a.z) * (b.d - a.d) >= 0, L = app.lathe; if (!q || !q.n) return; M = null; ed.paint(); if (app.go('lathe') === false) return; await L.openTab('taper'); app.els.setup({ mode: MODE.TAPER, cone: 1 / q.n, aux: out }).then(() => toast(`Taper 1 : ${short(q.n, 2)}, ${q.half.toFixed(3)}° half angle`, 'ok')).catch(L.err);
  }
  return {
    get on() { return !!M; }, get model() { return M && [M.a, M.b]; }, live: null,
    open() { M = { a: null, b: null }; ed.paint(); }, close() { M = null; ed.paint(); },
    // a place on the drawing: { d, z, name }
    mark(q) { if (!M.a || M.b) M = { a: q, b: null }; else M = { a: M.a, b: q }; ed.paint(); },
    paint(side) {
      const live = h('div.lrows.tight.meas'), R = ['Ø', 'Z', 'length', 'half angle', 'full angle', 'taper'].map((l) => { const b = h('b'); live.append(h('div.lr', {}, h('span', {}, l), b)); return b; }), use = h('button.big', { onclick: useTaper }, 'USE AS TAPER');
      this.live = () => { const q = now(); use.disabled = !q || !q.n || q.half > 80; const T = !q ? R.map(() => '—') : [num(q.dd), num(q.dz), num(q.len), `${q.half.toFixed(3)}°`, `${q.full.toFixed(3)}°`, q.n ? `1 : ${short(q.n, 2)}` : 'none']; R.forEach((b, i) => { if (b.textContent !== T[i]) b.textContent = T[i]; }); };
      side.append(h('div.lhead', {}, h('b.dmt', {}, 'MEASURE'), h('div.sp'), h('button', { onclick: () => this.close() }, 'CLOSE')), h('div.dhint', {}, !M.a ? 'Touch one end with the tool, or tap a point' : M.b ? `${M.a.name || 'Start'} to ${M.b.name || 'here'}` : `From ${M.a.name || 'the start'} to the tool. Drive to the other end, or tap a point`), live, h('div.sp'),
        h('div.lpair', {}, h('button.big' + (M.a ? '' : '.primary'), { onclick: () => { M = { a: place(), b: null }; ed.paint(); } }, M.a ? 'START AGAIN' : 'START HERE'), use)); this.live();
    },
  };
}
