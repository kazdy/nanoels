// Pi server API. When the page is opened without the server (the mockup, a static copy), everything falls back to
// localStorage and the bundled defaults, so the app still works for trying it out.
const LS = 'kw-els:';
let offline = null;

async function probe() {
  if (offline !== null) return offline;
  if (window.name === 'kwEmbed') return (offline = true);   // inside the mockup page: no server
  try { const r = await fetch('/api/config', { cache: 'no-store' }); offline = !r.ok; } catch { offline = true; }
  return offline;
}

async function req(method, path, body) {
  const r = await fetch(path, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

const lsGet = (k, d) => { try { const v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : d; } catch { return mem[k] ?? d; } };
const mem = {};   // when the browser blocks storage (sandboxed page) things last until reload
const lsSet = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch { mem[k] = v; } };
const data = async (f) => (await fetch(new URL(`./data/${f}`, import.meta.url))).json();

// Same rules as migrate_tools() in server.py: older tool lists get a slot, the insert tip and the tools of the tailstock.
const TAIL = ['centredrill', 'reamer', 'tap', 'die', 'endmill', 'livecentre', 'deadcentre'];
export function migrateTools(t, defaults) {
  if (!t || !Array.isArray(t.tools) || (t.version || 1) >= 2) return t;
  const tools = t.tools.map((q) => {
    const x = { ...q, slot: q.slot || (TAIL.includes(q.kind) ? 'tail' : 'post') }, code = `${x.insert || ''} ${x.name || ''}`;
    if (x.kind === 'thread' && x.sharp === undefined) x.sharp = /AG?\s?60|60\s?°|ground|HSS/i.test(code) || !/\d(\.\d+)?\s?ISO/i.test(code);
    for (const k of ['offX', 'offZ']) if (k in x && typeof x[k] !== 'number') delete x[k];
    return x;
  });
  const ids = new Set(tools.map((x) => x.id));
  if (!tools.some((x) => x.slot === 'tail')) for (const d of (defaults && defaults.tools) || []) if (d.slot === 'tail') { const x = { ...d }; let n = 20; while (ids.has(x.id)) x.id = `T${n++}`; ids.add(x.id); tools.push(x); }
  return { ...t, version: 2, tools };
}

export const api = {
  get offline() { return offline; },
  probe,
  async config() { return (await probe()) ? lsGet('config', { h5: 'demo', agentModel: 'claude-opus-5-5', agentEffort: 'medium' }) : req('GET', '/api/config'); },
  async saveConfig(c) { if (await probe()) { const v = { ...lsGet('config', {}), ...c }; delete v.anthropicApiKey; lsSet('config', v); return v; } return req('PUT', '/api/config', c); },
  async machine() { return (await probe()) ? lsGet('machine', null) || data('machine-default.json') : req('GET', '/api/machine'); },
  async saveMachine(m) { if (await probe()) { lsSet('machine', m); return m; } return req('PUT', '/api/machine', m); },
  async tools() { if (!(await probe())) return req('GET', '/api/tools'); const d = await data('tools-default.json'), t = lsGet('tools', null); return t ? migrateTools(t, d) : d; },
  async saveTools(t) { t = { version: 2, ...t }; if (await probe()) { lsSet('tools', t); return t; } return req('PUT', '/api/tools', t); },
  async materials() { return data('materials.json'); },
  async programs() {
    if (await probe()) { const all = lsGet('programs', {}); return Object.values(all).map((p) => ({ name: p.name, title: p.title || p.name, kind: p.kind || 'wizard', material: p.material || '', updated: p.updated || 0 })).sort((a, b) => b.updated - a.updated); }
    return req('GET', '/api/programs');
  },
  async program(name) { if (await probe()) { const p = lsGet('programs', {})[name]; if (!p) throw new Error('no such program'); return p; } return req('GET', `/api/programs/${encodeURIComponent(name)}`); },
  // fresh: refuse to replace a program with this name (error 'name exists')
  async saveProgram(name, p, { fresh = false } = {}) {
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(name)) throw new Error('name: 2-40 characters a-z 0-9 - _');
    if (await probe()) { const all = lsGet('programs', {}); if (fresh && all[name]) throw new Error('name exists'); all[name] = { ...p, name, updated: Math.floor(Date.now() / 1000) }; lsSet('programs', all); return { ok: true }; }
    return req('PUT', `/api/programs/${encodeURIComponent(name)}${fresh ? '?new=1' : ''}`, p);
  },
  async deleteProgram(name) { if (await probe()) { const all = lsGet('programs', {}); delete all[name]; lsSet('programs', all); return { ok: true }; } return req('DELETE', `/api/programs/${encodeURIComponent(name)}`); },
  async usb() {
    if (await probe()) { const up = lsGet('uploads', {}); return { media: '(no USB in demo)', files: Object.keys(up).map((n) => ({ path: 'local:' + n, name: n, source: 'upload', size: up[n].length, mtime: 0, dir: '' })) }; }
    return req('GET', '/api/usb');
  },
  async file(path) { if (await probe()) { const up = lsGet('uploads', {}); return { path, text: up[path.replace(/^local:/, '')] || '' }; } return req('GET', `/api/file?path=${encodeURIComponent(path)}`); },
  async upload(name, text) {
    if (await probe()) { const up = lsGet('uploads', {}); up[name] = text; lsSet('uploads', up); return { path: 'local:' + name, name }; }
    const r = await fetch(`/api/upload?name=${encodeURIComponent(name)}`, { method: 'POST', body: text });
    const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
  },
  async agentStatus() { if (await probe()) return { available: false, reason: 'the assistant runs on the Pi server (this is an offline copy)' }; return req('GET', '/api/agent/status'); },
  agentPost(action, body) { return req('POST', `/api/agent/${action}`, body); },
  async localStatus() { if (await probe()) return { supported: false, why: 'local AI runs on the Pi server (this is an offline copy)' }; return req('GET', '/api/local/status'); },
  localPost(action, body) { return req('POST', `/api/local/${action}`, body); },
  async stt(blob, lang, busy) {
    const r = await fetch(`/api/voice/stt?lang=${lang || ''}&busy=${busy ? 1 : 0}`, { method: 'POST', body: blob });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'speech recognition failed'); return j;
  },
  async tts(text, busy) {
    const r = await fetch('/api/voice/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, busy }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'voice failed'); }
    return r.blob();
  },
};
