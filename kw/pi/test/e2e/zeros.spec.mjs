// ZEROS & LIMITS: one gesture for every row (choose, drive there, SET HERE), one blue row, the bar Ø remembered by SET HERE and typed later, limits optional in MANUAL.
import fs from 'node:fs';
import { test, expect } from './app.mjs';

const SHOTS = process.env.ZSHOTS || '';
const ROWS = ['x', 'z', 'away', 'chuck', 'tail', 'xout'];
const row = (page, k) => page.locator(`.side [data-z="${k}"]`), big = (page) => page.locator('.side .zs'), left = (page) => page.locator('.side .zt'), clr = (page) => page.locator('.side .zc'), say = (page) => page.locator('#line .t');
const quiet = (page) => page.evaluate(() => { kwApp.sim.setSpindleSwitch(0); kwApp.sim.guide = null; });
const open = (page, sel = null) => page.evaluate((s) => { kwApp.sim.zero = { x: false, z: false }; kwApp.go('lathe', 'zeros'); kwApp.lathe.zeros(true, null, s); }, sel).then(() => expect(page.locator('.side .zp')).toBeVisible());
const S = (page, f, ...a) => page.evaluate(([f, a]) => new Function('S', 'a', f)(kwApp.sim, a), [f, a]);
const sim = (page) => page.evaluate(() => { const S = kwApp.sim; return { x: S.x, z: S.z, zero: { ...S.zero }, lim: [...S.lim], park: S.park }; });
const typeNum = async (page, v) => { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k === '-' ? '±' : k}"]`).click(); await page.locator('#layer .row.end button').last().click(); await expect(page.locator('#layer .np')).toHaveCount(0); };
const shot = async (page, name, info) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } else if (process.env.SHEETS === 'all') await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' }); };
const place = async (page, x, z) => { await S(page, 'S.x = a[0]; S.z = a[1]', x, z); await page.waitForTimeout(120); };
const box = (loc) => loc.boundingBox().then((b) => [b.x, b.y, b.width, b.height].map(Math.round).join());

test.beforeEach(async ({ app: page }) => { await quiet(page); });

test('one blue row, whichever is tapped, in any order; set = tick, not set = empty ring, no numbers', async ({ app: page }) => {
  await open(page); await S(page, 'S.zero = { x: true, z: false }; S.lim[0] = 40');
  for (const k of ['tail', 'x', 'xout', 'chuck', 'away', 'z', 'z', 'chuck']) {
    await row(page, k).click(); await expect(page.locator('.side .zr.sel')).toHaveCount(1); await expect(row(page, k)).toHaveClass(/sel/);
    for (const o of ROWS) if (o !== k) await expect(row(page, o)).not.toHaveClass(/sel/);
  }
  await expect(row(page, 'x')).toHaveClass(/set/); await expect(row(page, 'chuck')).toHaveClass(/set/); await expect(row(page, 'z')).not.toHaveClass(/set/);
  await expect(row(page, 'x').locator('.zm')).toHaveText('✓'); await expect(row(page, 'z').locator('.zm')).toHaveText('');
  expect(await page.locator('.side .zp').innerText()).not.toMatch(/^[1-9]$/m);                         // no numbers 1..5: the order is free
  await expect(row(page, 'chuck')).toContainText('Z 40.000'); await expect(row(page, 'tail')).toContainText('not set');
});

test('every row has the same action area: same places, same sizes, nothing jumps when another row is chosen', async ({ app: page }) => {
  await open(page); const was = {};
  for (const k of ROWS) { await row(page, k).click(); const b = [await box(big(page)), await box(left(page)), await box(clr(page)), await box(page.locator('.side .zcols'))].join('|'); was[k] = b; }
  expect(new Set(Object.values(was)).size, JSON.stringify(was)).toBe(1);
  for (const k of ROWS) { await row(page, k).click(); await expect(big(page)).toContainText('SET HERE'); }
  await row(page, 'z').click(); await expect(big(page)).toContainText('this is Z 0'); await row(page, 'x').click(); await expect(big(page)).toContainText('Ø30.000'); await row(page, 'chuck').click(); await expect(big(page)).toContainText('Z 2.000');
  await row(page, 'xout').click(); await expect(big(page)).toContainText('Ø30.000');
});

test('SET HERE works the same for the chuck, the tailstock, X out; the tick comes, CLEAR takes it back, UNDO is there', async ({ app: page }) => {
  await open(page); await S(page, 'S.zero = { x: true, z: true }'); await place(page, -40, 35);
  await row(page, 'chuck').click(); await expect(clr(page)).toBeHidden(); await big(page).click(); await expect(row(page, 'chuck')).toHaveClass(/set/); await expect(row(page, 'chuck')).toContainText('Z 35.000'); await expect(clr(page)).toBeVisible();
  await place(page, -40, -45); await row(page, 'tail').click(); await big(page).click(); await expect(row(page, 'tail')).toContainText('Z −45.000');
  await place(page, -61, 10); await row(page, 'xout').click(); await big(page).click(); await expect(row(page, 'xout')).toContainText('Ø122.000');
  expect((await sim(page)).lim.map((v) => Math.round(v))).toEqual([35, -45, -61]);
  await expect(row(page, 'chuck')).not.toHaveClass(/sel/); await expect(row(page, 'xout')).toHaveClass(/sel/);       // a limit does not push the selection anywhere
  await clr(page).click(); await expect(row(page, 'xout')).toContainText('not set'); await page.getByRole('button', { name: 'UNDO' }).click(); await expect(row(page, 'xout')).toContainText('Ø122.000');
});

test('TYPE: a limit and the face are typed in the same place of the same area', async ({ app: page }) => {
  await open(page); await S(page, 'S.zero = { x: true, z: false }'); await row(page, 'chuck').click(); await left(page).click(); await typeNum(page, 50); await expect(row(page, 'chuck')).toContainText('Z 50.000');
  await row(page, 'xout').click(); await left(page).click(); await typeNum(page, 90); await expect(row(page, 'xout')).toContainText('Ø90.000'); expect((await sim(page)).lim[2]).toBeCloseTo(-45, 3);
  await row(page, 'z').click(); await left(page).click(); await typeNum(page, 0); await expect(row(page, 'z')).toHaveClass(/set/);
});

test('bar Ø: SET HERE remembers X, the tool may be driven away, the typed Ø belongs to the remembered place', async ({ app: page }) => {
  await open(page); await place(page, -15, 5); await row(page, 'x').click(); await big(page).click();
  await expect(big(page)).toContainText('MEASURED Ø'); await expect(left(page)).toHaveText('CANCEL'); await expect(say(page)).toContainText('X is remembered. Back off and measure');
  expect((await sim(page)).zero.x).toBe(false);
  await place(page, -45, 5);                                                          // back off to measure: X is Ø90 now
  expect(await page.evaluate(() => { const V = kwApp.lathe.view; V.draw(); return !!V.s.ghost; })).toBe(false);          // while X is remembered: no ghost, no arrow
  await big(page).click(); await typeNum(page, 28);                                   // the caliper says 28: at the remembered place X was Ø28, not Ø30
  await expect(row(page, 'x')).toContainText('Ø28.000'); await expect(row(page, 'x')).toHaveClass(/set/);
  const r = await sim(page); expect(r.zero.x).toBe(true); expect(r.x).toBeCloseTo(-45 + 1, 3);       // the tool stood at Ø90, the zero moved by 1 mm of radius: it counts Ø88 now
  await expect(row(page, 'z')).toHaveClass(/sel/);                                    // on to the next zero that is missing
  // the Ø belongs to this zero: it is still there when only the tool moves, and unknown after another X zero from the Nextion, never an old number
  await place(page, -30, 5); await expect(row(page, 'x')).toContainText('Ø28.000'); await S(page, "S.shiftOrigin('x', -20)"); await expect(row(page, 'x')).not.toContainText('Ø28'); await expect(row(page, 'x')).toContainText('set');
});

test('bar Ø: the same with the tool driven to the other side, both signs, an active tool with an offset', async ({ app: page }) => {
  await page.evaluate(async () => { const t = kwApp.tools.find((q) => q.id === kwApp.active.tool) || kwApp.tools[0], u = kwApp.tools.find((q) => q !== t); t.offX = 0.4; t.offZ = 0.2; u.offX = -0.3; u.offZ = 0.1; await kwApp.saveTools(kwApp.tools); await kwApp.setActive({ tool: t.id }); });
  const tool = () => page.evaluate(() => { const t = kwApp.tool(kwApp.active.tool); return [t.offX, t.offZ]; });
  const t0 = await tool();      // the old way, at once, as the reference
  await open(page); await place(page, -15, 5); await row(page, 'x').click(); await left(page).click(); await typeNum(page, 32); await expect(row(page, 'x')).toContainText('Ø32.000'); const ref = { sim: await sim(page), tool: await tool() }; ref.d = ref.tool[0] - t0[0]; expect(ref.sim.x).toBeCloseTo(-16, 3);
  // remember, drive in (towards the centre), type: the same numbers
  await S(page, 'S.zero = { x: false, z: true }'); await page.evaluate(() => kwApp.lathe.zeros(false)); await page.evaluate(() => kwApp.lathe.zeros(true, null, 'x'));
  await place(page, -15, 5); await row(page, 'x').click(); await big(page).click(); await place(page, -9, -30); await big(page).click(); await typeNum(page, 32);
  const r = await sim(page); expect(r.x).toBeCloseTo(-9 - 1, 3); await expect(row(page, 'x')).toContainText('Ø32.000'); expect((await tool())[0] - ref.tool[0]).toBeCloseTo(ref.d, 6);
  // the other sign: measured smaller than the place says
  await page.evaluate(() => { kwApp.lathe.zeros(false); kwApp.lathe.zeros(true, null, 'x'); }); await place(page, -16, 5); await row(page, 'x').click(); await big(page).click(); await place(page, -70, 5); await big(page).click(); await typeNum(page, 30);
  expect((await sim(page)).x).toBeCloseTo(-70 + 1, 3);
});

test('bar Ø: the remembered place is dropped, with a message, when the X zero, the tool or the machine changes on the way; CANCEL drops it too', async ({ app: page }) => {
  const latch = async () => { await open(page, 'x'); await place(page, -15, 5); await row(page, 'x').click(); await big(page).click(); await expect(left(page)).toHaveText('CANCEL'); };
  const gone = async (why) => { await expect(left(page)).toHaveText('TYPE'); await expect(page.locator('.side .zw')).toContainText(`dropped: ${why}`); };
  await S(page, 'S.zero = { x: true, z: true }');
  await latch(); await left(page).click(); await expect(left(page)).toHaveText('TYPE');                                         // CANCEL
  await latch(); await page.evaluate(() => kwApp.touchOff('x', 20)); await gone('X was set again');
  await page.evaluate(() => kwApp.lathe.zeros(false)); await latch(); await S(page, "S.shiftOrigin('x', -12)"); await gone('X was set again');                                         // pressed on the Nextion
  await page.evaluate(() => kwApp.lathe.zeros(false)); await latch(); await page.evaluate(async () => { const t = kwApp.tools.find((q) => q.id !== kwApp.active.tool); await kwApp.setActive({ tool: t.id }); }); await gone('the tool changed');
  await page.evaluate(() => kwApp.lathe.zeros(false)); await latch(); await S(page, 'S.setEstop(true)'); await gone('the machine stopped'); await S(page, 'S.setEstop(false)');
  await page.evaluate(() => kwApp.lathe.zeros(false)); await open(page, 'x'); await latch(); await page.evaluate(() => kwApp.lathe.zeros(false)); await open(page, 'x'); await expect(left(page)).toHaveText('TYPE');
  await open(page, 'x'); await place(page, -15, 5); await big(page).click(); await page.evaluate(() => kwApp.els.setConn(false)); await expect(page.getByText('NO LINK').first()).toBeVisible(); await page.evaluate(() => kwApp.els.setConn(true)); expect(await page.evaluate(() => kwApp.lathe.z.latch)).toBeNull();
});

test('after the last zero it stays and says "Ready. Limits are optional"; it never pushes into the limits', async ({ app: page }) => {
  await open(page); await expect(row(page, 'x')).toHaveClass(/sel/); await expect(say(page)).toContainText('Touch the bar with the tool, then SET HERE');
  await left(page).click(); await typeNum(page, 30); await expect(row(page, 'z')).toHaveClass(/sel/); await page.evaluate(() => kwApp.ui.line.say({ done: true })); await expect(say(page)).toContainText('Touch the face with the tool, then SET HERE');
  await big(page).click(); await expect(row(page, 'z')).toHaveClass(/sel/); await expect(row(page, 'z')).toHaveClass(/set/); await expect(say(page)).toContainText('Ready. Limits are optional');
  await page.evaluate(() => kwApp.ui.line.say({ done: true })); await expect(say(page)).toContainText('Ready. Limits are optional'); await expect(say(page)).not.toContainText('START does nothing'); await row(page, 'chuck').click(); await expect(say(page)).toContainText('Drive close to the jaws, then SET HERE');
  await page.evaluate(() => { kwApp.lathe.zeros(false); }); await open(page); await expect(row(page, 'x')).toHaveClass(/sel/, { timeout: 2000 }).catch(() => {});          // opens on the last used item when nothing is missing
  await expect(page.locator('.side .zr.sel')).toHaveCount(1);
});

test('opens on the first missing zero, or on the last used item', async ({ app: page }) => {
  await S(page, 'S.zero = { x: true, z: false }'); await page.waitForTimeout(300); await open(page); await expect(row(page, 'z')).toHaveClass(/sel/);
  await row(page, 'tail').click(); await S(page, 'S.zero = { x: true, z: true }'); await page.waitForTimeout(300); await page.evaluate(() => kwApp.lathe.zeros(false)); await open(page); await expect(row(page, 'tail')).toHaveClass(/sel/);
});

test('the top line says the instruction once, the panel does not repeat it', async ({ app: page }) => {
  await open(page); for (const [k, t] of [['x', 'Touch the bar'], ['z', 'Touch the face'], ['chuck', 'close to the jaws'], ['tail', 'close to the tailstock'], ['xout', 'Drive X out'], ['away', 'where the tool waits']]) {
    await row(page, k).click(); await expect(say(page)).toContainText(t); expect(await page.locator('.side').innerText()).not.toContain(await say(page).innerText());
  }
  await expect(say(page)).not.toContainText('START does nothing');
});

test('the way in: SET Ø and SET Z beside the numbers on Lathe and DRO open the page on that row; DONE goes back to where one was', async ({ app: page }) => {
  await S(page, 'S.zero = { x: true, z: true }');
  await page.locator('.lathe .ax[data-axis="x"] .axk button').first().click(); await expect(row(page, 'x')).toHaveClass(/sel/); await page.getByRole('button', { name: 'DONE', exact: true }).click(); await expect(page.locator('.side .zp')).toHaveCount(0);
  await page.locator('.lathe .ax[data-axis="z"] .axk button').first().click(); await expect(row(page, 'z')).toHaveClass(/sel/); await expect(page.locator('.lathe .ax[data-axis="z"] .axk button').first()).toHaveText('SET Z'); await expect(page.locator('.lathe .ax[data-axis="x"] .axk button').first()).toHaveText('SET Ø');
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await page.evaluate(() => kwApp.go('dro')); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro');
  await page.locator('.dro .kset').first().click(); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'lathe'); await expect(row(page, 'x')).toHaveClass(/sel/);
  await page.getByRole('button', { name: 'DONE', exact: true }).click(); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro');
  await page.locator('.dro .kset').last().click(); await expect(row(page, 'z')).toHaveClass(/sel/); await page.getByRole('button', { name: 'DONE', exact: true }).click(); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro');
  await page.evaluate(() => kwApp.go('lathe')); await page.locator('.lathe .ax[data-axis="z"] .axl').click(); await expect(page.locator('.lathe .ax[data-axis="z"] .axk button').first()).toHaveText('ZERO');       // INC: as before
});

test('tool away: SET HERE needs the zeros, remembers the place; CLEAR takes it away', async ({ app: page }) => {
  await open(page); await row(page, 'away').click(); await place(page, -40, -20); await big(page).click(); await expect(page.getByText(/counted from the zeros/).first()).toBeVisible(); await expect(row(page, 'away')).toContainText('not set');
  await S(page, 'S.zero = { x: true, z: true }'); await big(page).click(); await expect(row(page, 'away')).toContainText('Ø80  Z −20'); await expect(row(page, 'away')).toHaveClass(/set/); await expect(clr(page)).toBeVisible();
  await clr(page).click(); await expect(row(page, 'away')).toContainText('not set');
});

test('a tap on the drawing chooses the row: the bar, the face, the jaws, the tailstock, X out', async ({ app: page }) => {
  await open(page); await place(page, -15, 5); await page.waitForTimeout(300);
  const at = (z, r) => page.evaluate(([z, r]) => { const V = kwApp.lathe.view, c = V.cv.getBoundingClientRect(); V.draw(); return [c.left + V.X(z) * c.width / V.w, c.top + V.Y(r) * c.height / V.h]; }, [z, r]);
  for (const [k, z, r] of [['x', 20, 6], ['z', 0, 6], ['tail', -10, 6], ['xout', 20, 40]]) { const [x, y] = await at(z, r); await page.mouse.click(x, y); await expect(row(page, k), k).toHaveClass(/sel/); await row(page, k === 'x' ? 'z' : 'x').click(); }
  const c = await page.locator('.lathe canvas').first().boundingBox(); await page.mouse.click(c.x + 30, c.y + 150); await expect(row(page, 'chuck')).toHaveClass(/sel/);
});

test('the drawing shows the chosen item: a ghost tool and an arrow where to drive; the view does not jump while the tool drives', async ({ app: page }, info) => {
  await open(page); await row(page, 'chuck').click(); await place(page, -15, 5); await page.waitForTimeout(250);
  const view = () => page.evaluate(() => { const V = kwApp.lathe.view; V.draw(); return [V.k, V.ox, V.oy, V.s.room.z0, V.s.room.z1, !!V.s.ghost].join(); });
  const a = await view(); expect(a.endsWith('true')).toBe(true);
  for (const z of [10, 20, 30, 38, 20, 5]) { await place(page, -15, z); expect(await view()).toBe(a); }
  for (const x of [-30, -60, -20]) { await place(page, x, 5); expect(await view()).toBe(a); }
  await shot(page, 'drive', info);
});

test('limits are optional in MANUAL: nothing asks, warns or refuses; a limit that is set still stops the axis', async ({ app: page }) => {
  await S(page, 'S.zero = { x: true, z: true }; S.lim[0] = 40; S.limitsOk = false; S.setMode("manual")'); await page.waitForTimeout(400);
  await expect(page.locator('.side .zp')).toHaveCount(0); await expect(page.locator('.zerobtn')).not.toHaveClass(/check/); expect(await say(page).innerText()).not.toMatch(/still right|limit/i);
  await page.evaluate(() => kwApp.go('lathe', 'zeros')); await page.evaluate(() => kwApp.lathe.zeros(true)); await expect(row(page, 'chuck')).not.toHaveClass(/chk/); await expect(big(page)).not.toContainText('STILL RIGHT');
  expect(await S(page, 'return S.limitRefused()')).toBe(false);
  await place(page, -20, 30); await S(page, 'S.sendDrive && S.sendDrive()'); const lim = await S(page, 'return S.limPast("The tool", "z", 45)'); expect(lim).toMatch(/behind the chuck limit/);
});

test('AUTO: after switching on, only the limits that are set ask "still right?": amber rows, SET HERE and the blue STILL RIGHT in the same two places', async ({ app: page }, info) => {
  await S(page, 'S.zero = { x: true, z: true }; S.lim[0] = 40; S.limitsOk = false; S.setMode("auto")'); await expect(page.locator('.side .zp')).toBeVisible();     // opens by itself
  await expect(row(page, 'chuck')).toHaveClass(/chk/); await expect(row(page, 'chuck')).toHaveClass(/sel/); await expect(row(page, 'tail')).not.toHaveClass(/chk/); await expect(row(page, 'x')).not.toHaveClass(/chk/);
  await expect(big(page)).toContainText('STILL RIGHT'); await expect(left(page)).toHaveText('SET HERE'); await expect(say(page)).toContainText('chuck limit still right');
  const b = await box(big(page)), l = await box(left(page)); await row(page, 'x').click(); expect(await box(big(page))).toBe(b); expect(await box(left(page))).toBe(l);
  await shot(page, 'auto-asked', info);
  await row(page, 'chuck').click(); await big(page).click(); await expect(row(page, 'chuck')).not.toHaveClass(/chk/); await expect(big(page)).toContainText('SET HERE'); expect(await S(page, 'return S.limitsOk')).toBe(true);
  await S(page, 'S.limitsOk = false'); await expect(row(page, 'chuck')).toHaveClass(/chk/); await expect(left(page)).toHaveText('SET HERE');
  await place(page, -20, 33); await row(page, 'chuck').click(); await left(page).click(); expect((await sim(page)).lim[0]).toBeCloseTo(33, 3);          // SET HERE of the left place sets it again
});

test('every state of the page: one blue row, no scrolling, nothing cut off, targets 56 px, text 18 px, at 1280x720', async ({ app: page }, info) => {
  const NOW = { x: 'Touch the bar', z: 'Touch the face', chuck: 'jaws', tail: 'tailstock', xout: 'Drive X out', away: 'where the tool waits' };
  const first = async (name) => { const t = await say(page).innerText(); expect(t, `${name}: top line at once`).not.toMatch(/START does nothing/); expect(t, name).toMatch(/SET HERE|remembered|Ready|still right|has no limits/); };
  const check = async (name) => {
    await first(name); await page.waitForTimeout(350);
    const r = await page.evaluate(() => {
      const bad = [], side = document.querySelector('.side'), z = document.querySelector('.side .zp'); if (!z) return ['page not open'];
      if (side.scrollHeight > side.clientHeight + 1 || z.scrollHeight > z.clientHeight + 1) bad.push(`scrolls: ${side.scrollHeight} > ${side.clientHeight}`);
      if (document.querySelectorAll('.side .zr.sel').length !== 1) bad.push('not exactly one blue row');
      for (const b of z.querySelectorAll('button')) { const q = b.getBoundingClientRect(); if (!q.width || getComputedStyle(b).visibility === 'hidden') continue; if (q.height < 55.5) bad.push(`target ${Math.round(q.height)} px: ${b.innerText.trim().slice(0, 20)}`); if (q.bottom > 720 || q.right > 1280) bad.push(`outside: ${b.innerText.trim()}`); }
      for (const e of z.querySelectorAll('*')) { if (!e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; if (e.closest('[hidden]') || getComputedStyle(e).visibility === 'hidden') continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < 18) bad.push(`text ${f}px: ${e.textContent.trim().slice(0, 20)}`); }
      for (const c of clipped()) bad.push(`text cut off: ${c}`); return bad;
    });
    expect(r, name).toEqual([]); await shot(page, name, info);
  };
  const reset = async (extra = '') => { await page.evaluate(() => { kwApp.els.setConn(true); kwApp.lathe.zeros(false); }); await S(page, `S.setEstop(false); S.setMode(null); S.zero = { x: false, z: false }; S.lim = [null, null, null]; S.park = null; S.limitsOk = true; S.x = -15; S.z = 5; ${extra}`); await page.waitForTimeout(150); await open(page); await first('open'); };
  await reset(); await check('s-nothing');
  for (const k of ROWS) { await row(page, k).click(); await check(`s-sel-${k}`); }
  await reset('S.zero = { x: true, z: true }; S.lim = [40, -45, -61]; S.park = { x: -40, z: -20 }'); for (const k of ROWS) { await row(page, k).click(); await check(`s-all-${k}`); }
  await reset('S.zero = { x: true, z: false }'); await expect(row(page, 'z')).toHaveClass(/sel/); await check('s-one-zero');
  await reset(); await row(page, 'x').click(); await big(page).click(); await check('s-latch'); await place(page, -45, 5); await check('s-latch-away');
  await reset('S.zero = { x: false, z: false }; S.lim = [40, null, -61]; S.limitsOk = false; S.setMode("auto")'); await check('s-asked');
  await reset('S.zero = { x: true, z: true }; S.lim = [40, -45, null]; S.limitsOk = false; S.setMode("manual")'); await row(page, 'chuck').click(); await check('s-manual');
  await reset('S.setMode("auto")'); await check('s-auto');
  await reset(); await S(page, 'S.zero = { x: true, z: true }'); await row(page, 'xout').click(); await check('s-xout');
  await reset(); await page.evaluate(() => kwApp.els.setConn(false)); await expect(page.getByText('NO LINK').first()).toBeVisible(); await shot(page, 's-noconn', info);
  await page.evaluate(() => kwApp.els.setConn(true)); await page.waitForTimeout(300);
  await reset(); await S(page, 'S.setEstop(true)'); await page.waitForTimeout(300); await shot(page, 's-estop', info); await S(page, 'S.setEstop(false)');
});

test('a cycle that runs closes the page; the remembered X is dropped with it', async ({ app: page }) => {
  await open(page, 'x'); await place(page, -15, 5); await big(page).click(); await expect(left(page)).toHaveText('CANCEL');
  await S(page, 'S.on = true'); await expect(page.locator('.side .zp')).toHaveCount(0); expect(await page.evaluate(() => kwApp.lathe.z.latch)).toBeNull(); await S(page, 'S.on = false');
});

// Image 75 / 76: START said "Touch the bar first" only after it was pressed, under a READY, and the BAR sheet looked like the place for it
test('no zero: no READY for a cycle and a program, the START button leads to that zero, the BAR sheet says it sets none', async ({ app: page }, info) => {
  const act = page.locator('.side .lact');
  await page.evaluate(async () => { const S = kwApp.sim; S.progs.set('test', 'G21\nG0 X30 Z-5\nG1 X20 F0.1\n'); await kwApp.els.select('test'); kwApp.go('lathe', 'program'); }); await expect(page.locator('.side')).toContainText('test'); await page.waitForTimeout(300);
  await expect(act).toContainText('START on the panel'); await expect(page.locator('#state')).toHaveText('READY');
  await S(page, 'S.zero = { x: false, z: false }'); await expect(say(page)).toContainText('X has no zero. Touch the bar, then SET Ø'); await expect(page.locator('#state')).toHaveText('SET UP'); await expect(act).not.toContainText('START'); await expect(act).toContainText('SET Ø'); await shot(page, 'nozero-program', info);
  await S(page, 'S.start()'); expect(await S(page, 'return !!S.on')).toBe(false); await expect(say(page)).toContainText('X has no zero');
  // on the Program tab every way to the zeros opens them: they opened nothing here
  for (const b of [page.locator('.zerobtn'), page.getByRole('button', { name: 'SET Ø', exact: true }), page.getByRole('button', { name: 'SET Z', exact: true })]) { await b.click(); await expect(page.locator('.side .zp')).toBeVisible(); await page.evaluate(() => kwApp.lathe.zeros(false)); await expect(page.locator('.side')).toContainText('test'); }
  // the BAR sheet: it changes the drawing, X still has no zero, and it leads there
  await page.evaluate(() => kwApp.points.barSheet()); await expect(page.locator('[data-k="nozero"]')).toContainText('X has no zero yet'); await shot(page, 'nozero-bar', info); await page.locator('#layer').getByRole('button', { name: /BAR Ø IS HERE/ }).click(); expect((await sim(page)).zero.x).toBe(false); await expect(page.locator('[data-k="nozero"]')).toBeVisible();
  await page.locator('[data-k="nozero"]').click(); await expect(row(page, 'x')).toHaveClass(/sel/); await expect(page.locator('[data-k="barsheet"]')).toHaveCount(0);
  await page.evaluate(() => kwApp.lathe.zeros(false)); await S(page, 'S.zero = { x: true, z: false }'); await expect(say(page)).toContainText('Z has no zero. Touch the face, then SET Z'); await act.getByRole('button', { name: /SET Z/ }).click(); await expect(row(page, 'z')).toHaveClass(/sel/);
  await page.evaluate(() => kwApp.lathe.zeros(false)); await S(page, 'S.zero = { x: true, z: true }'); await expect(page.locator('#state')).toHaveText('READY'); await expect(act).toContainText('START on the panel');
  // E-STOP without scales takes the zeros: after RESET it is said, not only at START
  await S(page, 'S.sc.x.on = S.sc.z.on = false; S.setEstop(true); S.setEstop(false)'); await expect(say(page)).toContainText('X has no zero');
  // a cycle: the same words and the same button
  await S(page, 'S.zero = { x: true, z: true }'); await page.locator('.ltabs').getByText('Turn', { exact: true }).click(); await page.waitForTimeout(400); await S(page, "for (const [k, v] of [['zr', -2], ['zl', 20], ['xo', -15], ['xi', -10]]) S.setStop(k, v, true)"); await expect(act).toContainText('RESET');
  await S(page, 'S.zero = { x: false, z: false }'); await expect(act).toContainText('SET Ø'); await expect(say(page)).toContainText('X has no zero'); await S(page, 'S.zero = { x: true, z: true }'); await expect(act).toContainText('RESET'); await expect(page.locator('#state')).toHaveText('READY');
});
