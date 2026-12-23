// Arrow keys = the joystick of the mockup, Shift = 4x faster. Both documents (the mockup page and the Pi app in its iframe)
// run watchKeys(); the app forwards what it sees to the page, the page keeps the list of keys held (joyKeys).
export const ARROWS = { ArrowLeft: 21, ArrowRight: 22, ArrowUp: 23, ArrowDown: 24 };
const PLAIN = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'file', 'color']);
// the focus is somewhere that uses the arrows itself: a text field, a select, a slider (the SPEED knob too)
export function takesArrows(el) {
  if (!el || el.nodeType !== 1) return false;
  const t = el.tagName;
  return t === 'TEXTAREA' || t === 'SELECT' || (t === 'INPUT' && !PLAIN.has((el.type || '').toLowerCase())) || el.isContentEditable || el.id === 'knob' || /^(slider|textbox|spinbutton|combobox|listbox)$/.test(el.getAttribute('role') || '');
}
// emit({ key, down }) for an arrow, ({ shift }) for Shift, ({ release: true }) when this document cannot know any more
export function watchKeys(doc, emit) {
  const win = doc.defaultView, off = () => emit({ release: true });
  const plain = (e) => !(e.ctrlKey || e.altKey || e.metaKey);
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Shift') { emit({ shift: true }); return; }
    if (!(e.key in ARROWS) || !plain(e) || takesArrows(doc.activeElement) || takesArrows(e.target)) return;
    e.preventDefault(); if (!e.repeat) emit({ key: e.key, down: true });
  }, true);
  doc.addEventListener('keyup', (e) => { if (e.key === 'Shift') emit({ shift: false }); else if (e.key in ARROWS) emit({ key: e.key, down: false }); }, true);       // always: a release is never lost to the focus
  win.addEventListener('blur', off); doc.addEventListener('visibilitychange', () => { if (doc.hidden) off(); });
  // after the mouse used a select or a slider the arrows are the joystick again
  let mouse = 0;
  doc.addEventListener('pointerdown', () => { mouse = performance.now(); }, true);
  doc.addEventListener('pointerup', (e) => { const el = e.target.closest && e.target.closest('#knob,[role=slider],input[type=range]'); if (el) setTimeout(() => el.blur(), 0); }, true);
  doc.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' && performance.now() - mouse < 4000) setTimeout(() => e.target.blur(), 0); }, true);
}
// the page side: the arrows held (the last one wins), Shift; on() gets the code to drive now (or 0) and the speed factor
export function joyKeys(on) {
  const held = []; let shift = false, now = 0;
  const apply = () => { const top = held.length ? ARROWS[held[held.length - 1]] : 0; on(top, top && shift ? 4 : 1, now); now = top; };
  return (m) => {
    if (m.release) { held.length = 0; shift = false; } else if ('shift' in m) shift = m.shift;
    else { const i = held.indexOf(m.key); if (i >= 0) held.splice(i, 1); if (m.down) held.push(m.key); }
    apply();
  };
}
