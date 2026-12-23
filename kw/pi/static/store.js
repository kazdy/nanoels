// A page in a sandbox (the mockup, a private window) may have no localStorage. Then the app keeps its data in memory until reload,
// instead of losing the program that was just sent. Imported first by app.js.
let ok = false; try { localStorage.setItem('kw-test', '1'); localStorage.removeItem('kw-test'); ok = true; } catch { /* blocked */ }
if (!ok) {
  const m = new Map();
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } } });
}
