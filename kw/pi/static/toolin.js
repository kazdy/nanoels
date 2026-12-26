// "The tool of the first pause is in and touched": the word that lets START cut at once, without the pause that asks for it.
// The app knows the tools, the ELS does not: the app says it (ws toolin: program name + tool id), the ELS checks that the program is the chosen one and that its first
// pause is for this tool, holds the word, and drops it itself (a start, another program, a new zero, a reset, E-STOP, a mode, the Pi going away ...).
// So this file only decides WHEN to say it, and says it again whenever the ELS has dropped it and the conditions still hold. What START does is told by the ELS (prg.* of the
// status) and every text comes from there.
//
// The conditions, all of them (in doubt: no):
//   - the first pause of the chosen program is `(@pause tool id=T1 ...)` and T1 is the tool in the holder (app.active.tool)
//   - the Ø and the face were both touched with this tool through the app, after it was put in and after the last program or cycle began; a new bar (START OVER) ends it
//   - the face was touched at the Z the pause asks for: z= in the tag (the raw face), none = 0. SKIP of the zeros is not a touch
//   - no E-STOP, no servo alarm and no lost link since then
import { parseTag } from './stock.js';

// the tag right before the first M0 / M1 of a program: `(@pause tool id=T1 z=5)`
export function firstPauseTag(text) {
  const lines = String(text || '').split('\n'); let tag = null;
  for (const raw of lines) {
    const code = raw.replace(/\([^)]*\)?/g, ' ').replace(/;.*/, '');
    if (/\bM[01]\b/.test(code)) return tag;
    const m = raw.match(/\(\s*(@pause[^)]*)\)/); if (m) tag = parseTag(m[1]);
  }
  return null;
}

export function mountToolIn(app) {
  let T = { tool: null, x: false, z: null }, ran = false, hadIn = false, lastKey = '', lastAt = -1e9, busy = false;
  const forget = () => { T = { tool: null, x: false, z: null }; lastKey = ''; };
  const off = () => { if (app.els.connected && app.els.st && app.els.st.prg && app.els.st.prg.toolIn) app.els.toolIn('', '').catch(() => {}); };
  app.toolIn = {
    forget,
    off,
    // app.touchOff succeeded: kind 'x' = the Ø, 'z' = the Z of the face (value = the Z that the tool stands at)
    touched(kind, value) {
      const id = app.active.tool; if (T.tool !== id) forget(); T.tool = id;
      if (kind === 'x') T.x = true; else if (kind === 'z') T.z = Number(value);
    },
    get touch() { return { ...T }; },
  };
  async function consider(st) {
    const run = !!(st.on || st.paused); if (run && !ran) forget(); ran = run;                    // a program or a cycle began: what was touched is used up
    if (st.alarm || st.estop) forget();                                                          // the drives were off: the place may be lost, so it has to be touched again
    const P = st.prg || {}, name = st.gc && st.gc.prog, id = app.active.tool;
    const ok = !run && st.mode === 9 && !!name && !!P.pause && !!P.id && P.id === id && T.tool === id && T.x && T.z !== null && !st.alarm && !st.estop && app.els.connected;
    if (!ok) { if (P.toolIn) off(); hadIn = false; return; }
    if (P.toolIn) { hadIn = true; return; }
    if (hadIn) { hadIn = false; lastKey = ''; }                                                  // the ELS dropped it: say it again if all still holds
    const key = [name, id, st.x.origin, st.z.origin].join('|'), now = Date.now();
    if (busy || key === lastKey || now - lastAt < 400) return;
    busy = true;
    try {
      const p = await app.programOf(name); if (!p || p.stale) return;
      const tag = firstPauseTag(p.text); if (!tag || tag.what !== 'tool' || tag.id !== id) return;
      if (Math.abs(Number(tag.z || 0) - T.z) > 1e-6) return;                                    // the face was touched at another Z than the pause asks for
      const s = app.els.st; if (!s || s.on || s.paused || (s.gc && s.gc.prog) !== name) return;
      lastKey = key; lastAt = Date.now();
      await app.els.toolIn(name, id).catch(() => {});                                            // refused = the ELS has its reasons: no word, START asks as always
    } finally { busy = false; }
  }
  app.els.on('conn', (ok) => { if (!ok) forget(); });                                            // nobody knows what happened at the machine meanwhile
  app.els.on('status', (st) => { consider(st).catch((e) => console.warn('toolin', e)); });
}
