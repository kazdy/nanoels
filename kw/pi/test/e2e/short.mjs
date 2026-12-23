// one summary line, at most 15 lines of findings
export default class Short {
  constructor() { this.bad = []; this.n = 0; this.t0 = Date.now(); }
  onTestEnd(test, r) { this.n++; if (r.status === 'passed' || r.status === 'skipped') return; const m = (r.error?.message || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => l.trim() && !/^\s*(\d+ \||>|at |Error Context|attachment|Call log)/.test(l) && !/Expected: ""/.test(l)); this.bad.push(`${test.title}: ${m.slice(0, 4).map((l) => l.trim().replace(/^Received: "/, '')).join(' | ').slice(0, 300)}`); }
  onEnd(res) { for (const l of this.bad.slice(0, 15)) console.log(l); if (this.bad.length > 15) console.log(`... and ${this.bad.length - 15} more`); console.log(`${this.n} tests, ${this.bad.length} failed, ${((Date.now() - this.t0) / 1000).toFixed(0)} s${this.bad.length ? ', pictures of the wrong states: test-results/' : ''}`); }
  onStdOut(c) { if (process.env.DEBUG) process.stdout.write(c); }
  printsToStdio() { return true; }
}
