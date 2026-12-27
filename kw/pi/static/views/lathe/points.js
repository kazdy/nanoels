// POINTS: the editor of the part (editor/editor.js) as the way into the cycles: every section and edge opens its cut, "Cut this shape" makes a program out of it,
// a chosen point is what the readouts count down to, GO THERE adds the stop of the ELS. The DRO shows the same editor for driving by hand.
import { h, sheet } from '../../ui.js';
import { icon } from '../../icons.js';
import { editor } from '../../editor/editor.js';
import { cutShape } from '../../editor/cutshape.js';
import { MODE, MODE_WORD, num, dia, jobStep, passMode } from './model.js';
import { main } from './cycle.js';
import { noChuck } from './zeros.js';

export function pointsEditor(L, stage) {
  const { app } = L, inPoints = () => !L.panel || L.panel === L.panels.points, P = app.points;
  const more = () => { const close = sheet({ title: 'More', width: 960, body: () => h('div.dmores.three', {}, L.ed.acts().map(([ic, t, sub, fn, off]) => h('button.dmore', { disabled: off ? true : null, onclick: () => { close(); fn(); } }, icon(ic), h('b', {}, t), h('span', {}, sub)))) }); };
  return editor(stage, { app, who: 'els', corner: 128, may: () => !(L.st && (L.st.on || L.st.paused)), repaint: () => { L.repaint(); L.draw(); }, go: (i) => L.goThere(i), one: () => (inPoints() ? null : { onDim: (id) => (id === 'steps' ? null : L.panel.onDim ? L.panel.onDim(id) : L.typeSize(id)), number: (id) => (L.panel.number ? L.panel.number(id) : null), tap: (q) => (L.panel.tap ? L.panel.tap(q) : null) }),
    more: (id) => { if (id !== 'stick' || !inPoints()) return false; L.zeros(true, null, noChuck(L.st) ? 'chuck' : null); return true; }, head: (b) => b('MORE', more), hint: 'Drive somewhere and add the point. Points with Ø and Z are joined to the line of your part.',
    foot: (M) => { const b = main('ADD POINT HERE', '', P.addHere, '.two'); L.live((s) => { b.lastChild.textContent = `Ø${num(dia(s.x.pos))}  Z ${num(s.z.pos)}`; }); return [h('div.addrow', {}, h('button.ltype', { onclick: P.addTyped }, 'TYPE', h('span', {}, 'a point')), b), h('button.cutit' + (M.cut && M.ok ? '.go' : ''), { disabled: M.cut ? null : true, onclick: () => cutShape(L.ed).catch(L.err) }, 'CUT THIS SHAPE')]; } });
}

export function pointsPanel(L) {
  const { app, ed } = L, P = app.points;
  // what is chosen is the target (lathe.js: L.goal). GO THERE only adds the stop: it follows the chosen point, and goes when the point is let go of or deleted
  P.on(() => {
    const g = L.go; if (g && g.pt !== undefined) {
      const p = P.pts[g.pt], has = (v) => v !== null && v !== undefined && v !== '' ? Number(v) : undefined; if (!p || L.picked() !== g.pt) L.dropGo(true); else if (has(p.d) !== g.x || has(p.z) !== g.z) L.arm(g.pt, { free: g.free });
    }
    if (L.shown && L.panel === L.panels.points) { L.repaint(); L.draw(); }
  });
  return {
    get points() { return P.pts; }, get shape() { return P.shape; }, set: P.set,
    key: (st) => JSON.stringify([ed.key(), !!st.on]), paint(side) { ed.paintIn(side); if (ed.live) L.live(() => ed.live && ed.live()); },
    scene(st) {
      const prog = st.mode === MODE.PROGRAM && !P.pts.length ? L.panels.program.scene(st, true) : null; if (prog) return prog;
      return ed.scene(L.plainScene(st, { bar: Math.max(P.part.max(), P.shape.max) }));
    },
    line(st) {
      if (L.go || st.num && st.num.active || st.promptKind === 2 && st.prompt) return null; const O = (line, kind = '') => ({ own: { state: 'IDLE', cls: 'idle', line, kind } }), S = P.shape;
      if (passMode(st.mode) && !jobStep(st)) return O(`Points. Careful: START cuts the ${MODE_WORD(st)} that is set, not these points`, 'warn');
      return O(!P.pts.length ? 'Drive to a place on the part and add the point' : S.nodes.length && S.end > 0 ? 'Tap a section, an edge or a point, or cut this shape' : 'Tap a point to change it or to go there');
    },
  };
}
