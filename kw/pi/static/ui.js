// Small DOM helpers and touch dialogs: number pad, on-screen keyboard, pick list, confirm, toast.

export function h(tag, attrs = {}, ...kids) {
  const [head, ...cls] = tag.split('.');
  const [name, id] = head.split('#');
  const el = document.createElement(name || 'div');
  if (id) el.id = id;
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };
export const fmt = (v, d = 3) => { if (v === null || v === undefined || Number.isNaN(Number(v))) return '—'; const s = Number(v).toFixed(d).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

// Dialogs open under the top bar: STOP CYCLE is never covered. When the machine starts, closeDialogs() cancels them all.
const cancels = new Set();
function overlay(cls = '', cancel = null) {
  const back = h('div.overlay' + (cls ? '.' + cls : ''));
  document.getElementById('layer').append(back);
  if (cancel) cancels.add(cancel);
  return { back, close: () => { back.remove(); cancels.delete(cancel); } };
}
export function closeDialogs() { for (const f of [...cancels]) f(); cancels.clear(); clear(document.getElementById('layer')); }

// a plain dialog: body(close) gives the content
export function sheet({ title, sub = '', width = 760, cls = '', body, onClose = null }) {
  const done = () => { o.close(); if (onClose) onClose(); }, o = overlay('', done);
  o.back.addEventListener('pointerdown', (e) => { if (e.target === o.back) done(); });
  o.back.append(h('div.dialog.sheet' + (cls ? '.' + cls : ''), { style: { width: `${width}px`, maxWidth: `${width}px` } }, h('div.np-head', {}, h('div', {}, h('h2', {}, title), sub ? h('div.dim.small', {}, sub) : null), h('button.ghost.x', { 'aria-label': 'Close', onclick: done }, '✕')), body(done)));
  return done;
}

// Messages appear in the top line (app.js takes them over with setNotifier), so they never cover the numbers or the main button.
// action: { label, fn } puts a button next to the text, e.g. UNDO.
let notifier = null;
export const setNotifier = (f) => { notifier = f; };
export function toast(text, kind = 'info', ms = 0, action = null) {
  ms = Math.max(ms, 2600, String(text).length * 60);
  if (notifier) { notifier({ text: String(text), kind, ms, action }); return; }
  const t = h('div.toast.' + kind, {}, text), box = document.getElementById('toasts');
  box.append(t); setTimeout(() => t.remove(), ms);
}
export const undoToast = (text, fn, ms = 10000, also = null) => toast(text, 'info', ms, { label: 'UNDO', fn, ...(also ? { also } : {}) });

export function confirmBox({ title, text, ok = 'OK', cancel = 'Cancel', danger = false, extra = null }) {
  return new Promise((resolve) => {
    const done = (v) => { o.close(); resolve(v); }, o = overlay('', () => done(false));
    o.back.append(h('div.dialog.ask', {},
      h('h2', {}, title), text ? h('p.dim', {}, text) : null, extra,
      h('div.row.end', {}, h('button.big.ghost', { onclick: () => done(false) }, cancel),
        h('button.big' + (danger ? '.danger-fill' : '.primary'), { onclick: () => done(true) }, ok))));
  });
}

// Number pad: big keys, unit, optional "auto" value, quick chips. Resolves to a number, 'auto', or null (cancel).
// The panel's 4x4 keypad can type into an open numpad: the app asks the ELS to forward the keys (protocol: kbd capture).
export const keySource = { els: null };

// here: { label, pos: () => text } adds a big "set it where the tool stands" button (resolves 'here');
// clearLabel adds a button that removes just this value (resolves 'clear').
// check(v): a sentence when the number makes no sense; it is shown and OK does nothing.
export function numpad({ title, value = '', unit = '', auto = null, chips = [], allowNeg = false, int = false, hint = '', here = null, clearLabel = '', check = null }) {
  return new Promise((resolve) => {
    const o = overlay('', () => done(null));
    const els = keySource.els && keySource.els.connected ? keySource.els : null;
    let offKey = null, renew = 0;
    if (els) {
      els.kbd(true).catch(() => {});
      renew = setInterval(() => { if (els.connected) els.kbd(true).catch(() => {}); }, 5000);      // the ELS lets the keypad go after a while: ask again
      offKey = els.on('key', (k) => { if (/^[0-9]$/.test(k)) press(k); else if (k === '.' || k === 'D' || k === 'dot') press('.'); else if (k === '-') press('±'); else if (k === 'bksp') press('del'); else if (k === 'enter') ok(); else if (k === 'esc') done(null); });
    }
    let txt = value === 'auto' || value === null || value === undefined ? '' : String(value);
    let fresh = true, tick = 0, hereBtn = null;
    const empty = () => txt === '' || txt === '-' || Number.isNaN(Number(txt));
    const disp = h('div.np-value', {}), warn = h('div.np-warn', {}, ''), okBtn = h('button.big.primary.wide', { onclick: () => ok() }, here ? 'SET TYPED' : 'OK');
    const bad = () => (check && !empty() ? check(Number(txt)) : null);
    const show = () => { disp.textContent = txt.replace('-', '−') || 'type a number'; disp.classList.toggle('none', !txt); disp.classList.toggle('old', fresh && !!txt); const b = fresh ? null : bad(); warn.textContent = b || ''; disp.classList.toggle('bad', !!b); okBtn.disabled = empty(); if (hereBtn) { hereBtn.classList.toggle('quiet', !fresh); okBtn.classList.toggle('primary', !fresh); } };
    const done = (v) => { clearInterval(tick); clearInterval(renew); o.close(); document.removeEventListener('keydown', onKey); if (offKey) { offKey(); els.kbd(false).catch(() => {}); } resolve(v); };
    const press = (k) => {
      if (fresh && k === '±') { txt = ''; }                                // the old number is grey: minus begins a new one
      if (fresh && /[\d.]/.test(k)) txt = '';
      fresh = false;
      if (k === 'del') txt = txt.slice(0, -1);
      else if (k === '±') txt = txt.startsWith('-') ? txt.slice(1) : '-' + txt;
      else if (k === '.') { if (!int && !txt.includes('.')) txt = (txt === '-' || !txt ? txt + '0' : txt) + '.'; }
      else if (txt.replace(/[-.]/g, '').length < 9 && !/\.\d{4}$/.test(txt)) txt = (txt === '0' ? '' : txt === '-0' ? '-' : txt) + k;
      show();
    };
    const ok = () => { if (empty()) return; const b = bad(); if (b) { warn.textContent = b; disp.classList.add('bad'); return; } done(Number(txt)); };
    const onKey = (e) => {
      if (/^[\d.]$/.test(e.key)) press(e.key); else if (e.key === ',') press('.'); else if (e.key === '-' && allowNeg) press('±'); else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') ok(); else if (e.key === 'Escape') done(null);
    };
    document.addEventListener('keydown', onKey);
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', int ? '' : '.'];                    // the order of the panel keypad: * is delete, D the point
    const where = here ? h('span', {}, here.pos()) : null; hereBtn = here ? h('button.np-here', { onclick: () => done('here') }, h('b', {}, here.label), where, h('i', {}, 'where the tool stands now')) : null;
    if (here) tick = setInterval(() => { where.textContent = here.pos(); }, 100);
    const side = here ? h('div.np-side', {},
      hereBtn,
      clearLabel ? h('button.np-clear', { onclick: () => done('clear') }, clearLabel) : null) : null;
    o.back.append(h('div.dialog.np' + (here ? '.wide' : '') + (chips.length || auto !== null ? '.chips' : ''), {}, side, h('div.np-main', {},
      h('div.np-head', {}, h('div', {}, h('h2', {}, title), hint ? h('div.dim.small', {}, hint) : null), h('button.ghost.x', { 'aria-label': 'Close', onclick: () => done(null) }, '✕')),
      h('div.np-show', {}, allowNeg ? h('button.np-sign', { onclick: () => press('±') }, '±') : null, disp, h('span.np-unit', {}, unit)), warn,
      chips.length || auto !== null ? h('div.np-chips', {},
        auto !== null ? h('button.chip.auto', { onclick: () => done('auto') }, `auto ${auto}`) : null,
        chips.map((c) => (c && typeof c === 'object' ? h('button.chip', { onclick: () => done(c.value) }, c.label) : h('button.chip', { onclick: () => done(c) }, String(c))))) : null,
      h('div.np-grid', {}, keys.map((k) => k ? h('button.np-key' + (k === 'del' ? '.fn' : ''), { 'data-k': k, onclick: () => press(k) }, k === 'del' ? '⌫' : k) : h('span'))),
      els ? h('div.dim.small.np-panel', {}, 'The panel keypad works too: D = point, * = delete, # = OK') : null,
      h('div.row.end', {}, !here && clearLabel ? h('button.big.ghost', { onclick: () => done('clear') }, clearLabel) : null, h('button.big.ghost', { onclick: () => done(null) }, 'Cancel'), okBtn))));
    show();
  });
}

// On-screen keyboard. Mounted inside `host` (the assistant drawer) or as a dialog when host is null.
export function keyboard(host, { onKey, onEnter, enter = 'Send' } = {}) {
  let shift = false, sym = false;
  const rowsAbc = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const rowsSym = ['1234567890', '-/:;()°Ø@', '.,?!\'"+×'];
  const kb = h('div.kbd');
  const render = () => {
    clear(kb);
    const rows = sym ? rowsSym : rowsAbc;
    rows.forEach((r, i) => {
      const row = h('div.kbd-row');
      if (i === 2) row.append(h('button.kbd-key.fn', { onclick: () => { shift = !shift; render(); } }, shift ? '⇧' : '⇧'));
      for (const ch of r) { const c = shift ? ch.toUpperCase() : ch; row.append(h('button.kbd-key', { onclick: () => { onKey(c); if (shift) { shift = false; render(); } } }, c)); }
      if (i === 2) row.append(h('button.kbd-key.fn', { onclick: () => onKey('\b') }, '⌫'));
      kb.append(row);
    });
    kb.append(h('div.kbd-row', {},
      h('button.kbd-key.fn.w2', { onclick: () => { sym = !sym; render(); } }, sym ? 'ABC' : '123'),
      h('button.kbd-key.space', { onclick: () => onKey(' ') }, 'space'),
      h('button.kbd-key.fn.w2.go', { onclick: () => onEnter() }, enter)));
  };
  render();
  host.append(kb);
  return kb;
}

export function textInput({ title, value = '', placeholder = '' }) {
  return new Promise((resolve) => {
    const o = overlay('', () => done(null));
    let txt = value;
    const field = h('div.ti-field', {}, txt || h('span.dim', {}, placeholder));
    const show = () => { clear(field); field.append(txt || h('span.dim', {}, placeholder), h('span.caret')); };
    const done = (v) => { o.close(); resolve(v); };
    const box = h('div.dialog.ti', {}, h('div.np-head', {}, h('h2', {}, title), h('button.ghost', { onclick: () => done(null) }, '✕')), field);
    keyboard(box, { onKey: (k) => { txt = k === '\b' ? txt.slice(0, -1) : txt + k; show(); }, onEnter: () => done(txt.trim()), enter: 'OK' });
    o.back.append(box); show();
  });
}

export function pick({ title, items, value }) {
  return new Promise((resolve) => {
    const done = (v) => { o.close(); resolve(v); }, o = overlay('', () => done(null));
    o.back.append(h('div.dialog.pick', {}, h('div.np-head', {}, h('h2', {}, title), h('button.ghost', { onclick: () => done(null) }, '✕')),
      h('div.pick-list', {}, items.map((it) => h('button.pick-item' + (it.value === value ? '.on' : ''), { onclick: () => done(it.value) },
        h('div', {}, it.label), it.sub ? h('div.dim.small', {}, it.sub) : null)))));
  });
}
