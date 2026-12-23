// The "?" button: what is this page for, and how to use it in a few steps. The numbers of the steps stand on the real buttons.
// A step is [text, where]: where = a regular expression for the text of a button, or a CSS selector inside the open page.
import { h, clear } from './ui.js';

const MAIN = '.lmain', PIC = 'canvas';
const PRESS = ['Press START on the panel: once to check, again to cut', '#line'];
const cut = (what, ...steps) => ({ what, steps: [...steps, PRESS] });
export const HELP = {
  dro: { title: 'DRO', what: 'Turn by hand and see where you are. The lathe does nothing by itself here.', steps: [
    ['Touch the bar with the tool, measure it, type its Ø', /^MEASURED/], ['Touch the end of the bar: that is Z 0', /^Z = 0/], ['Add the corners of your part: drive there and press, or type them', /^POINT/], ['Your part and the tool. The metal disappears where the tool cuts', PIC], ['How much is left to the line of the part', '.dval'], ['More: new bar, measure an angle, sound, saved shapes', /^MORE/]] },
  points: { title: 'Lathe: Points', what: 'Draw a simple part from its corners, then let the lathe cut it.', steps: [
    ['Drive to a corner and press, or type it. The points join by themselves', MAIN], ['Your part. Tap a line to make it a step or a slope', PIC], ['How thick is the bar now?', /^bar Ø/], ['The lathe cuts the shape in passes', /^CUT THIS/], ['Start again with no points', /^CLEAR ALL/]] },
  turn: { title: 'Lathe: Turn', ...cut('Makes the bar thinner.', ['Drive to the start corner: on the Ø, at the end of the bar. Press the blue button', MAIN], ['Do the same for the end of the cut, or tap a size on the drawing and type it', PIC], ['Then type the Ø you want', PIC], ['How many passes, and how deep each one is', /^passes/i]) },
  bore: { title: 'Lathe: Bore', ...cut('Makes a hole wider. The hole must be there already.', ['Drive to the edge of the hole, just off the face, and press', MAIN], ['Set how deep, then the Ø you want', PIC], ['How many passes', /^passes/i]) },
  face: { title: 'Lathe: Face', ...cut('Makes the end of the bar flat.', ['Drive to the edge of the bar, just off the end, and press', MAIN], ['End Ø 0 = to the centre. End Z = how much comes off', PIC]) },
  groove: { title: 'Lathe: Groove', ...cut('Cuts straight in, where the tool stands.', ['Drive over the place. Z is the side of the blade next to the chuck', MAIN], ['Then the Ø at the bottom of the groove', PIC]) },
  cutoff: { title: 'Lathe: Cutoff', ...cut('Cuts the part off the bar.', ['Type how long the part is. The width of the blade is added for you', PIC], ['How wide is the blade?', /^blade/i], ['Go back now and then to break the chip', /^(chip|peck)/i]) },
  thread: { title: 'Lathe: Thread', ...cut('Cuts a thread with a threading tool.', ['Choose the thread. Pitch, both Ø and the passes are set', MAIN], ['Turn the bar to this Ø first', /^first/i], ['Drive off the face for the start, then set the end', PIC]) },
  taper: { title: 'Lathe: Taper', ...cut('Turns a cone.', ['Choose the taper or type the angle', /^taper/i], ['Set the start corner, the small end Ø (0 = a point) and the big end Ø. The length comes out by itself', PIC], ['From a bar it cuts steps first, then the cone', /^from a|already/i]) },
  chamfer: { title: 'Lathe: Chamfer', ...cut('Breaks an edge at 45°.', ['Set the edge and the size', PIC]) },
  feed: { title: 'Lathe: Feed', ...cut('Moves the carriage while the chuck turns, like the old gearbox.', ['The feed for one turn', /^feed/i], ['Limits, if it should stop by itself', PIC]) },
  program: { title: 'Lathe: Program', what: 'Runs a whole part. The program switches the spindle on and off.', steps: [
    ['Choose the program', /^CHOOSE|another/i], ['The part, drawn live while it runs', PIC], ['Tap a cut to run it again, for example 0.01 smaller', '.lop'], PRESS] },
  start: { title: 'Part', what: 'Make a whole part from several cuts. The lathe does them one after another.', steps: [
    ['Start with a bar and add cuts', /^New part/], ['Or take a ready one and change its sizes', /^Ready made/], ['What you saved before', /^My parts/], ['The shape you drew with points', /^From my/]] },
  shape: { title: 'Part, step 1: Shape', what: 'Say what the part looks like. Nothing moves yet.', steps: [
    ['The cuts, in the order the lathe makes them. Tap one', '.p-ops'], ['Add a cut: turn, groove, thread, part off …', /^\+ ADD/], ['Tap a size on the drawing to change it', PIC], ['Tool, sizes and more for the chosen cut. ⋯ deletes it', '.p-title'], ['A new part, or another one', '.p-other'], ['Next: see if anything hits', /^NEXT/]] },
  check: { title: 'Part, step 2: Check', what: 'Plays the program on a model of your lathe and looks for hits.', steps: [
    ['Say how the bar is held and how far it sticks out', '.p-page:not([hidden]) button'], ['Play it. Drag the slider to look at one place', PIC], ['Next: send it to the lathe', /^NEXT/]] },
  send: { title: 'Part, step 3: Send', what: 'Gives the part to the lathe. It still waits for START on the panel.', steps: [
    ['The program makes all cuts and stops for each tool', /^WHOLE PART|^SEND ANYWAY/], ['One cut at a time, you measure in between', /^CUT BY CUT/]] },
  library: { title: 'Library', what: 'Parts and programs.', steps: [
    ['What you saved', /^My parts/], ['Ready parts: choose one, change the sizes', /^Ready made/], ['G-code from CAM on a USB stick', /^USB/], ['Programs that are in the lathe control now', /^On the lathe/]] },
  tools: { title: 'Tools', what: 'Tell the lathe which tool is in the holder, and where its tip is.', steps: [
    ['Tap the tool that is in the holder', '.t-tool'], ['Add your own: choose it from standard tools', '.t-tool.add'], ['Touch the Ø and the face with it once. After that it can come and go', '.t-touch'], ['What is in the tailstock: drill, tap, centre', '.t-tail']] },
  settings: { title: 'Settings', what: 'Facts about your lathe. Set them once.', steps: [
    ['Speeds, power and sizes', /^Lathe/], ['Chucks', /^Holding/], ['Light or dark screen', /^Screens/], ['What this lathe control cannot do', /^Known limits/]] },
  zeros: { title: 'Zeros and limits', what: 'Do this once for each bar. Then the tool can never run into the chuck.', steps: [
    ['Touch the bar and type its Ø', /^TYPE THE/], ['Touch the end of the bar', /^Z = 0 HERE/], ['Drive close to the jaws and press. Nothing passes this place', /CHUCK LIMIT/]] },
};
export const ORDER = [['dro', 'DRO', 'turn by hand'], ['lathe', 'Lathe', 'one cut now'], ['part', 'Part', 'the whole part'], ['library', 'Library', 'saved and ready parts'], ['tools', 'Tools', 'what is in the holder']];

const seen = (e) => { if (!e || !e.offsetParent) return false; const r = e.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.right > 100 && r.left < 1280 && r.bottom > 0 && r.top < 720; };
function pageOf(app, view) {
  const t = (s) => (view.querySelector(s) || {}).textContent || '';
  if (app.current === 'lathe') { if (seen(view.querySelector('.zerobtn.on'))) return 'zeros'; for (const b of view.querySelectorAll('button.on')) { const k = b.textContent.trim().toLowerCase(); if (HELP[k]) return k; } return 'points'; }
  if (app.current === 'part') { if (seen(view.querySelector('.p-start'))) return 'start'; return ['shape', 'check', 'send'].find((k) => new RegExp(k, 'i').test(t('.p-steps .on'))) || 'shape'; }
  return HELP[app.current] ? app.current : 'dro';
}
function find(view, at) {
  if (at === '#line') return document.querySelector('#line, #top .topline') || document.querySelector('#top');
  if (at instanceof RegExp) return [...view.querySelectorAll('button')].find((b) => { const t = b.textContent.trim(); return seen(b) && at.test(t) && !HELP[t.toLowerCase()]; });      // never the tab itself
  const all = [...view.querySelectorAll(at)].filter(seen); return at === PIC ? all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] : all[0];
}

let open = null;
export function closeHelp() { if (open) { open.remove(); open = null; } }
export function toggleHelp(app) {
  if (open) { closeHelp(); return; } const view = document.querySelector('.view.on'); if (!view) return;
  const H = HELP[pageOf(app, view)], used = [], marks = [];
  const box = open = h('div.help', { onclick: (e) => { if (e.target === box) closeHelp(); } });
  const rows = H.steps.map(([text, at], i) => { const e = find(view, at); let n = null;
    if (e) { const r = e.getBoundingClientRect(), same = used.filter((q) => q === e).length; used.push(e); const pic = e.tagName === 'CANVAS', x = pic ? r.left + 14 + 50 * same : r.left - 14 + same * 46, y = pic ? r.top + r.height * 0.42 : r.top - 16;
      n = h('i.hmark', { style: { left: `${Math.min(1236, Math.max(98, x))}px`, top: `${Math.min(676, Math.max(4, y))}px` } }, String(i + 1)); marks.push([r, n, pic]); }
    return h('li', {}, h('i', {}, String(i + 1)), h('span', {}, text)); });
  const card = h('div.hcard', {}, h('div.hhead', {}, h('h2', {}, H.title), h('button.x.ghost', { 'aria-label': 'Close help', onclick: closeHelp }, '✕')), h('p', {}, H.what), h('ol', {}, rows),
    h('div.hall', {}, ORDER.map(([v, l, s]) => h('button' + (v === app.current ? '.on' : ''), { onclick: () => { closeHelp(); app.go(v); setTimeout(() => toggleHelp(app), 350); } }, h('b', {}, l), h('span', {}, s)))));
  box.append(...marks.map(([r]) => h('div.hring', { style: { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` } })), ...marks.map(([, n]) => n), card); document.body.append(box);
  // the card goes where it covers the fewest marks
  const w = card.offsetWidth, hh = card.offsetHeight; let best = null;
  for (const x of [106, (1280 + 96 - w) / 2, 1270 - w]) for (const y of [76, 714 - hh]) { let c = 0; for (const [r, n, pic] of marks) { const mx = parseFloat(n.style.left), my = parseFloat(n.style.top); if (mx > x - 44 && mx < x + w && my > y - 44 && my < y + hh) c += pic ? 0.5 : 10; c += (pic ? 1 : 4) * Math.max(0, Math.min(r.right, x + w) - Math.max(r.left, x)) * Math.max(0, Math.min(r.bottom, y + hh) - Math.max(r.top, y)) / (r.width * r.height); } if (!best || c < best.c - 1e-6) best = { c, x, y }; }
  const Y = Math.max(74, best.y); card.style.left = `${best.x}px`; card.style.top = `${Y}px`;
  // a number on a drawing moves out from under the card
  for (const [r, n, pic] of marks) if (pic) { const mx = parseFloat(n.style.left), my = parseFloat(n.style.top); if (mx > best.x - 44 && mx < best.x + w && my > Y - 44 && my < Y + hh) { const q = [[mx, r.bottom - 60], [mx, r.top + 14], [r.right - 60 - (mx - r.left), my], [r.right - 60 - (mx - r.left), r.bottom - 60], [r.right - 60 - (mx - r.left), r.top + 14]].find(([a, b]) => !(a > best.x - 44 && a < best.x + w && b > Y - 44 && b < Y + hh)); if (q) { n.style.left = `${q[0]}px`; n.style.top = `${q[1]}px`; } } }
}
