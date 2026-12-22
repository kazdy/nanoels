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

let layer;
function overlay(cls = '') {
  layer = layer || document.getElementById('layer');
  const back = h('div.overlay' + (cls ? '.' + cls : ''));
  layer.append(back);
  return { back, close: () => back.remove() };
}

export function toast(text, kind = 'info', ms = 2600) {
  const t = h('div.toast.' + kind, {}, text);
  const box = document.getElementById('toasts');
  while (box.children.length > 1) box.firstChild.remove();      // at most two: they must not cover the readouts
  box.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export function confirmBox({ title, text, ok = 'OK', cancel = 'Cancel', danger = false, extra = null }) {
  return new Promise((resolve) => {
    const o = overlay();
    const done = (v) => { o.close(); resolve(v); };
    o.back.append(h('div.dialog', {},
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
    const o = overlay();
    const els = keySource.els && keySource.els.connected ? keySource.els : null;
    let offKey = null;
    if (els) {
      els.kbd(true).catch(() => {});
      offKey = els.on('key', (k) => { if (/^[0-9.]$/.test(k)) press(k); else if (k === '-') press('±'); else if (k === 'bksp') press('del'); else if (k === 'enter') ok(); else if (k === 'esc') done(null); });
    }
    let txt = value === 'auto' || value === null || value === undefined ? '' : String(value);
    let fresh = true;
    const disp = h('div.np-value.mono', {}, txt || '0');
    const warn = h('div.np-warn', {}, '');
    const bad = () => (check && txt !== '' && !Number.isNaN(Number(txt)) ? check(Number(txt)) : null);
    const show = () => { disp.textContent = txt || '0'; const b = fresh ? null : bad(); warn.textContent = b || ''; disp.classList.toggle('bad', !!b); };
    let tick = 0;
    const done = (v) => { clearInterval(tick); o.close(); document.removeEventListener('keydown', onKey); if (offKey) { offKey(); els.kbd(false).catch(() => {}); } resolve(v); };
    const press = (k) => {
      if (fresh && /[\d.]/.test(k)) { txt = ''; fresh = false; }
      fresh = false;
      if (k === 'del') txt = txt.slice(0, -1);
      else if (k === '±') txt = txt.startsWith('-') ? txt.slice(1) : '-' + txt;
      else if (k === '.') { if (!int && !txt.includes('.')) txt = (txt || '0') + '.'; }
      else if (txt.replace(/[-.]/g, '').length < 9) txt += k;
      show();
    };
    const ok = () => { const v = Number(txt); if (txt === '' || Number.isNaN(v)) return done(null); const b = bad(); if (b) { warn.textContent = b; disp.classList.add('bad'); return; } done(v); };
    const onKey = (e) => {
      if (/^[\d.]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') ok(); else if (e.key === 'Escape') done(null);
    };
    document.addEventListener('keydown', onKey);
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', int ? '' : '.', '0', 'del'];
    const where = here ? h('span.mono', {}, here.pos()) : null;
    if (here) tick = setInterval(() => { where.textContent = here.pos(); }, 100);
    const side = here ? h('div.np-side', {},
      h('button.np-here', { onclick: () => done('here') }, h('i', {}, 'the tool stands here'), where, h('b', {}, here.label)),
      clearLabel ? h('button.np-clear', { onclick: () => done('clear') }, clearLabel) : null) : null;
    o.back.append(h('div.dialog.np' + (here ? '.wide' : ''), {}, side, h('div.np-main', {},
      h('div.np-head', {}, h('div', {}, h('h2', {}, title), hint || els ? h('div.dim.small', {}, [hint, els ? 'or type on the panel keypad (* delete, # OK)' : ''].filter(Boolean).join(' · ')) : null), h('button.ghost', { onclick: () => done(null) }, '✕')),
      h('div.np-show', {}, allowNeg ? h('button.np-sign', { onclick: () => press('±') }, '±') : null, disp, h('span.np-unit', {}, unit)), check ? warn : null,
      chips.length || auto !== null ? h('div.np-chips', {},
        auto !== null ? h('button.chip.auto', { onclick: () => done('auto') }, `auto  ${auto}`) : null,
        chips.map((c) => h('button.chip', { onclick: () => done(c) }, String(c)))) : null,
      h('div.np-grid', {}, keys.map((k) => k ? h('button.np-key' + (k === 'del' ? '.fn' : ''), { onclick: () => press(k) }, k === 'del' ? '⌫' : k) : h('span'))),
      h('div.row.end', {}, h('button.big.ghost', { onclick: () => done(null) }, 'Cancel'), h('button.big.primary.wide', { onclick: ok }, here ? 'Set typed' : 'OK')))));
  });
}

// On-screen keyboard. Mounted inside `host` (the assistant drawer) or as a dialog when host is null.
export function keyboard(host, { onKey, onEnter } = {}) {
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
      h('button.kbd-key.fn.w2.go', { onclick: () => onEnter() }, 'Send')));
  };
  render();
  host.append(kb);
  return kb;
}

export function textInput({ title, value = '', placeholder = '' }) {
  return new Promise((resolve) => {
    const o = overlay();
    let txt = value;
    const field = h('div.ti-field', {}, txt || h('span.dim', {}, placeholder));
    const show = () => { clear(field); field.append(txt || h('span.dim', {}, placeholder), h('span.caret')); };
    const done = (v) => { o.close(); resolve(v); };
    const box = h('div.dialog.ti', {}, h('div.np-head', {}, h('h2', {}, title), h('button.ghost', { onclick: () => done(null) }, '✕')), field);
    keyboard(box, { onKey: (k) => { txt = k === '\b' ? txt.slice(0, -1) : txt + k; show(); }, onEnter: () => done(txt.trim()) });
    o.back.append(box); show();
  });
}

export function pick({ title, items, value }) {
  return new Promise((resolve) => {
    const o = overlay();
    const done = (v) => { o.close(); resolve(v); };
    o.back.append(h('div.dialog.pick', {}, h('div.np-head', {}, h('h2', {}, title), h('button.ghost', { onclick: () => done(null) }, '✕')),
      h('div.pick-list', {}, items.map((it) => h('button.pick-item' + (it.value === value ? '.on' : ''), { onclick: () => done(it.value) },
        h('div', {}, it.label), it.sub ? h('div.dim.small', {}, it.sub) : null)))));
  });
}
