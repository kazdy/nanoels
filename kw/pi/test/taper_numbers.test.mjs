// The four numbers of a taper (editor/taper.js): three are given, the fourth follows; the one that is set stays; nothing is guessed.
import assert from 'node:assert/strict';
import { blank, edit, followOf, solve, fit, pullable, given, ratioOfDeg, deg } from '../static/editor/taper.js';

const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
// nothing is worked out from two numbers (Image 66: Ø5, Ø60, end Z 100 must not become 1 : 1)
let S = blank(); S = edit(S, 'near', 5, true); S = edit(S, 'far', 60, true); assert.equal(S.v.len, null); assert.equal(S.v.ratio, null); assert.equal(S.miss, 2); assert.equal(S.calc, null);
S = edit(S, 'len', 100, true); assert.equal(S.calc, 'ratio'); near(S.v.ratio, 0.55); assert.equal(S.bad, ''); near(deg(S.v.ratio), 15.37, 0.01);
// a changed number stays, the calc one follows
S = edit(S, 'len', 50, true); assert.equal(S.v.len, 50); assert.equal(S.calc, 'ratio'); near(S.v.ratio, 1.1); assert.equal(S.v.near, 5); assert.equal(S.v.far, 60);
// the calc one is typed: it stays, the one that was set the longest ago follows
S = edit(S, 'ratio', 0.5, true); assert.equal(S.v.ratio, 0.5); assert.equal(S.calc, 'near'); near(S.v.near, 60 - 0.5 * 50); assert.equal(S.v.far, 60); assert.equal(S.v.len, 50);
// tap chooses which follows
S = followOf(S, 'len', true); assert.equal(S.calc, 'len'); near(S.v.len, (60 - 35) / 0.5); assert.ok(!pullable(S, 'len')); assert.ok(pullable(S, 'far'));
// inside: the mouth is the big end
let I = blank(); I = edit(I, 'near', 30, false); I = edit(I, 'ratio', 0.1, false); I = edit(I, 'len', 40, false); near(I.v.far, 26); assert.equal(I.calc, 'far');
I = edit(I, 'far', 31, false); assert.equal(I.calc, 'near'); near(I.v.near, 35); I = edit(edit(blank(), 'near', 30, false), 'far', 35, false); I = edit(I, 'len', 10, false); assert.match(I.bad, /small end Ø must be less/); I = edit(blank(), 'near', 30, false); I = edit(I, 'far', 26, false); I = edit(I, 'len', 40, false); near(I.v.ratio, 0.1);
// MT2 Ø20 to Ø40 is 400 mm long, and it does not fit
let M = blank(); M = edit(M, 'near', 20, true); M = edit(M, 'ratio', 1 / 20.02, true); M = edit(M, 'far', 40, true); near(M.v.len, 400.4, 0.01);
assert.match(fit(M, true, { bar: 50, room: 100 }), /Does not fit: 300\.4 mm too long/); assert.match(fit(M, true, { bar: 25, room: null }), /more than the bar, Ø25/); assert.equal(fit(M, true, { bar: 50, room: 500 }), '');
// a taper that does not exist is said
let B = edit(edit(blank(), 'near', 40, true), 'far', 20, true); B = edit(B, 'ratio', 0.1, true); assert.match(B.bad, /big end Ø must be more/);
let R = edit(edit(edit(blank(), 'near', 10, true), 'far', 20, true), 'len', 0.5, true); assert.match(R.bad, /not possible/);
assert.equal(ratioOfDeg(45), 2 * Math.tan(Math.PI / 4)); near(deg(2), 45, 1e-9); assert.deepEqual(given(blank()), []);
console.log('taper numbers OK');
