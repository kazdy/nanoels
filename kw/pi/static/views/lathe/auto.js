// What a job gets without anybody typing it: the start sizes that the part knows, and the number of passes that follows from the depth of one pass.
// A size that somebody typed for this part is never changed. A size left from another bar, or used up by a cut that is done, follows the part.
import { MODE, KEYS, SIDE, stopOf, roles, outside, depthOf, passMode, tabOf, dia, taperInfo } from './model.js';
import { checkSize } from '../../threads.js';
import { fromPart } from './frompart.js';
import { depthFor, deepestPass, passesFor, depthOfPasses, lastPass, unitOf } from './depth.js';

const JOBS = ['turn', 'bore', 'face', 'taper', 'groove'], same = (a, b, e = 6e-4) => Math.abs(a - b) <= e, load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sandboxed page: kept until reload */ } };
export function autoSizes(L) {
  const { app } = L, part = () => app.points.part, own = load('kw-own', {}), dep = { level: 'NORMAL', doc: {}, ...load('kw-depth', {}) }; let shift = 0, sig = '', busy = false, seen = null, before = {}, was = null, sent = null, wasDone = false, sentMat = null;
  const barD = () => (part().known ? Math.round(part().d * 1000) / 1000 : 0), tool = () => app.tool(app.active.tool), jobOf = (st) => (L.chamfer ? null : tabOf(st));
  const calm = (st) => !st.on && !st.paused && !st.alarm && !st.estop && !st.setup && !st.done && !(st.num && st.num.active) && !L.steps && !L.busy && passMode(st.mode);

  // ---------------------------------------------------------------- start sizes from the part
  // whose is each size: 'part' = filled in here, 'you' = typed, taken by HERE or set on the panel; d = the bar Ø it was meant for (null = nobody knows), used = the part that was cut from it
  function note(st, job) {
    const O = own[job] ||= {}, d = barD(), fresh = seen !== job, old = seen === null ? null : before, stale = (k, v) => fresh && (!old || old[k] !== undefined && old[k] !== null && same(old[k], v)); seen = job; let ch = false;      // stale: the page was opened, or the ELS took this start along from the job before
    for (const k of KEYS) { const v = stopOf(st, k), r = O[k]; if (v === null) { if (r) { delete O[k]; ch = true; } } else if (!r) { O[k] = { v, by: 'you', d: stale(k, v) ? null : d }; ch = true; } else if (!same(r.v, v)) { O[k] = shift && k[0] === 'z' && same(r.v + shift, v) ? { ...r, v } : { v, by: 'you', d }; ch = true; } }
    before = Object.fromEntries(KEYS.map((k) => [k, stopOf(st, k)])); if (ch) save('kw-own', own);
  }
  function wanted(st, job) {
    const P = app.points, O = own[job] || {}, d = barD(), mine = (r, k) => r && r.by === 'you' && r.d !== null && (k[0] === 'z' || r.used !== part().gen && (r.d === d || r.d === 0 && part().seen)), W = fromPart(part(), st, { tool: tool(), given: P.face !== null }), out = {};
    for (const k of Object.keys(W)) { const cur = stopOf(st, k), r = O[k]; if (cur !== null && mine(r, k)) continue; if (cur !== null && same(cur, W[k])) { if (r && r.by !== 'part') { O[k] = { v: cur, by: 'part', d }; save('kw-own', own); } continue; } out[k] = W[k]; }
    // never over a typed end: then the hint says what is wrong
    const at = (q) => (out[q] !== undefined ? out[q] : stopOf(st, q)); for (const k of Object.keys(out)) if (checkSize(k, out[k], at, st.mode, st.pitch, outside(st))) delete out[k];
    return out;
  }
  async function fill(st, job, W) {
    busy = true; try { for (const k of Object.keys(W)) { if (!L.st || !calm(L.st) || jobOf(L.st) !== job) break; await app.els.stopSet(SIDE[k][0], SIDE[k][1], W[k]); (own[job] ||= {})[k] = { v: W[k], by: 'part', d: barD() }; save('kw-own', own); await L.until((s) => stopOf(s, k) !== null && same(stopOf(s, k), W[k]), 500); } } catch { /* refused: asked again when something changes */ } finally { busy = false; if (L.shown) L.repaint(); }
  }

  // ---------------------------------------------------------------- how deep, how many
  const hss = () => { const t = tool(); return !!t && t.material === 'hss'; };
  // everything about the passes of this job: all in the numbers the operator reads (Ø, for Face mm)
  function plan(st, level = dep.level) {
    const job = jobOf(st); if (!JOBS.includes(job)) return null; const u = unitOf(job), D = depthOf(st), r = roles(st), xs = stopOf(st, r[2]), xe = stopOf(st, r[3]), P = part(), mat = app.material(app.workMaterial), lim = st.lim && st.lim.ok !== false && Number.isFinite(st.lim.chuck) ? st.lim.chuck : null, tail = app.tool(app.active.tail);
    const hint = depthFor({ mat, hss: hss(), kind: job, level, d: xs !== null ? dia(xs) : P.at() || dia(st.x.pos), thin: xe !== null && outside(st) ? dia(xe) : 0, stick: lim === null ? 0 : lim - P.faceZ(), centre: !!tail && /centre$/.test(tail.kind), machine: app.machine, tool: tool(), lim: st.passLim }), cap = deepestPass(mat, job, st.passLim), typed = dep.doc[job], doc = Math.min(cap, typed || hint.doc);
    const fin = job === 'groove' ? 0 : (st.finish || 0) * u, total = D === null ? null : D * u, thin = job === 'taper' ? overTaper(st) : null, still = thin !== null && total !== null && total > thin + 0.05 ? Math.ceil(thin * 100) / 100 : null, once = still !== null && still - fin <= doc + 1e-6;      // a taper that is there already: the ELS gets how much is still on (Ø), the passes start there, none in the air
    const eff = still ?? total;
    return { job, unit: job === 'face' ? '' : 'Ø ', total, doc, typed: !!typed, level, hint, cap, mat, fin: eff === null ? fin : lastPass(eff, fin), n: eff === null ? null : passesFor(eff, doc, fin), once, still, eff };
  }
  // the thickest metal above the taper that is set, on the Ø; null = not known
  function overTaper(st) {
    const P = part(), [zs, ze, , xe] = roles(st).map((k) => stopOf(st, k)); if (zs === null || ze === null || xe === null || !P.known && outside(st)) return null; const t = taperInfo(st); if (!t.len || !P.taper(!outside(st))) return null; const k = (t.d - dia(xe)) / t.len; let m = 0;
    for (let z = Math.max(zs, P.faceZ()) + 0.1; z < ze; z += 0.25) { const d = dia(xe) + k * (z - zs); m = Math.max(m, outside(st) ? P.at(z) - d : d - (P.wall(z) || d)); } return m > 0.01 ? m : null;
  }
  // the ELS does not know how much is still on (it forgets it with the sizes and when a cycle is done): says it again
  const stillOff = (st, p) => st.still !== undefined && Math.abs((st.still || 0) - (p.still || 0)) > 5e-4;
  function passes(st) {
    const job = jobOf(st), now = { job, n: st.passes, geo: JSON.stringify(KEYS.map((k) => stopOf(st, k))) }, w = was; was = now; if (!JOBS.includes(job)) return; let p = plan(st); if (p.total === null || !(p.total > 0)) return;
    // set on the small screen, or by a job that came with its own passes: that is a depth too
    if ((!w || w.job === job && w.n !== st.passes) && st.passes !== p.n && st.passes !== sent) { if (!p.once) { dep.doc[job] = Math.min(p.cap, depthOfPasses(p.eff, st.passes, p.fin)); save('kw-depth', dep); } p = plan(st); }
    if ((p.n !== st.passes || stillOff(st, p)) && !busy && !st.guide) { sent = p.n; busy = true; L.setPasses(p.n).finally(() => { busy = false; }); }
  }

  return {
    get level() { return dep.level; }, get busy() { return busy; }, plan,
    // what a status changes; not while something runs, is armed or is typed
    track(st) {
      const job = jobOf(st); if (st.done || st.on) { if (st.done && job && !wasDone) { wasDone = true; for (const k of ['xo', 'xi']) if (own[job] && own[job][k]) own[job][k].used = part().gen; save('kw-own', own); } if (was) was = { ...was, n: null }; return; } wasDone = false; if (!job || busy || !calm(st) || st.mode === MODE.TAP) return; note(st, job); shift = 0;
      // the ELS has its own depth limit for aluminium: it learns the material with a setup, so after another material one goes out at once (once per material)
      const mat = app.els.material ? app.els.material() : null; if (st.material === mat) sentMat = null; else if (st.material && mat && sentMat !== mat) { sentMat = mat; busy = true; L.setPasses(st.passes).finally(() => { busy = false; }); return; }
      if (was && was.n === null) was = { ...was, n: st.passes }; if (L.tab !== job || st.guide) return;
      const W = wanted(st, job), s = JSON.stringify([job, barD(), W, KEYS.map((k) => stopOf(st, k) === null)]); if (s !== sig) { sig = s; if (Object.keys(W).length) { fill(st, job, W); return; } } passes(st);
    },
    shifted(d) { shift += d; },
    // what the part says about one size, undefined = nothing
    known: (st, k) => fromPart(part(), st, { tool: tool(), given: app.points.face !== null })[k],
    // the sizes that somebody gave for this bar: nothing here may change them
    typed(st) { const O = own[jobOf(st)] || {}; return new Set(KEYS.filter((k) => O[k] && O[k].by === 'you' && O[k].d !== null && stopOf(st, k) !== null)); },
    // the sizes of this job that came from the part
    from(st) { const O = own[jobOf(st)] || {}; return new Set(KEYS.filter((k) => O[k] && O[k].by === 'part' && stopOf(st, k) !== null)); },
    // Ø (Face: mm) of one pass, null = by itself again; a level sets depth, feed and last pass together
    async depth(v) { const job = jobOf(L.st); if (v === null) delete dep.doc[job]; else dep.doc[job] = v; save('kw-depth', dep); sent = null; const p = plan(L.st); if (p.n && (p.n !== L.st.passes || stillOff(L.st, p))) { sent = p.n; await L.setPasses(p.n); } L.repaint(); },
    async setLevel(level, finish) { dep.level = level; const p = plan(L.st, level); delete dep.doc[p.job]; save('kw-depth', dep); await L.setFeed(p.hint.feed); if (p.job !== 'groove') await finish(p.hint.fin); await this.depth(null); },
  };
}
