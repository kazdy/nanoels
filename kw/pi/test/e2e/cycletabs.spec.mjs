// U3c: the cycle tabs are calm and the same everywhere: three groups in the same places, targets of 48 px and more, text of 16 px and more, nothing scrolls,
// one wording. A picture of every tab and state when SHOTS=<dir> (or SHEETS=all attaches them to the report).
import { test, expect } from './app.mjs';
import fs from 'node:fs';

const SHOTS = process.env.SHOTS, TABS = ['Turn', 'Bore', 'Face', 'Groove', 'Cutoff', 'Thread', 'Taper', 'Chamfer'];
const tab = (page, n) => page.locator('.ltabs').getByRole('button', { name: n, exact: true }).click().then(() => expect(page.locator('.ltabs .on')).toHaveText(n)).then(() => expect.poll(() => page.evaluate(() => kwApp.lathe.busy)).toBe(false));
const way = async (page) => { const w = page.locator('.lathe .side [data-way="tool"]'); if (await w.count()) { await w.click(); await page.waitForTimeout(300); } };
const side = (page) => page.locator('.lathe .side');
const bar = (page, d = 25) => page.evaluate((d) => { kwApp.sim.guide = null; kwApp.setMaterial('c45'); kwApp.points.part.fresh(); kwApp.points.change([], '', d, 0); kwApp.sim.x = -30; kwApp.sim.z = -6; }, d);
const shot = async (page, info, name) => { await page.waitForTimeout(250); if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } else if (process.env.SHEETS === 'all') await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' }); };
// the numbers of every tab, as the ELS holds them
const FILL = {
  Turn: { zr: -2, zl: 30, xo: -12.5, xi: -10 }, Bore: { zr: -2, zl: 15, xo: -12, xi: -10 }, Face: { zr: 0, zl: 1, xo: -12.5, xi: 0 }, Groove: { zr: 10, zl: 10, xo: -12.5, xi: -8 }, Cutoff: { zr: 0, zl: 0, xo: -12.5, xi: 0, len: 20 },
};
async function fill(page, t) {
  if (t === 'Taper') { await page.evaluate(async () => { const E = kwApp.els; await E.setup({ mode: 3, aux: true, cone: 0.2 }); const S = kwApp.sim; S.setStop('xo', -5); S.setStop('zr', 0); S.setStop('zl', 50); }); return; }
  if (t === 'Chamfer') { await side(page).locator('[data-chip="1"]').click(); return; }
  if (t === 'Thread') { await side(page).locator('button[data-size="thread"]').click(); await page.locator('#layer .ptile', { hasText: 'M10' }).first().click(); await page.waitForTimeout(300); await page.evaluate(() => { kwApp.sim.setStop('zr', -3); kwApp.sim.setStop('zl', 20); }); return; }
  await page.evaluate(async ([f, t]) => { const E = kwApp.els; if (t === 'Cutoff') await E.setup({ mode: 6, cutoff: true, len: f.len }); for (const [k, v] of Object.entries(f)) if (k !== 'len') kwApp.sim.setStop(k, v); }, [FILL[t], t]);
}
// every rule of the column, on what is on the screen now
const rules = (page, what) => page.evaluate(() => {
  const S = document.querySelector('.lathe .side'), bad = [], R = (e) => e.getBoundingClientRect(); if (!S) return ['no column'];
  const vis = (e) => { const r = R(e), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden]'); };
  for (const b of S.querySelectorAll('button')) { if (!vis(b)) continue; const r = R(b), t = b.innerText.replace(/\s+/g, ' ').trim().slice(0, 24); if (r.height < 47.5) bad.push(`target ${Math.round(r.height)} px high: ${t}`); if (r.width < 47.5) bad.push(`target ${Math.round(r.width)} px wide: ${t}`); if (r.bottom > 720.5 || r.top < 0) bad.push(`outside the screen: ${t}`); }
  for (const e of S.querySelectorAll('*')) { if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !vis(e)) continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < 15.95) bad.push(`text ${f}px: ${e.textContent.trim().slice(0, 24)}`); }
  const body = S.querySelector('.cutbody'); if (body && body.scrollHeight > body.clientHeight + 1) bad.push(`the column scrolls: ${body.scrollHeight} in ${body.clientHeight}`);
  if (body) for (const c of body.children) { const r = R(c), q = R(body); if (r.top < q.top - 1 || r.bottom > q.bottom + 1) bad.push(`a group is cut by the column: ${c.className}`); }
  for (const b of S.querySelectorAll('.cutbar button')) { if (!vis(b)) continue; const r = R(b); if (r.height < 51.5) bad.push(`row button ${Math.round(r.height)} px: ${b.innerText.trim()}`); if (parseFloat(getComputedStyle(b).fontSize) < 17.95) bad.push(`row button text: ${b.innerText.trim()}`); }
  return bad;
});
const spots = (page) => page.evaluate(() => { const S = document.querySelector('.lathe .side'), R = (s) => { const e = S.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }; return { sizes: R('.cutg.sizes'), bar: R('.cutbar'), set: R('.cutset'), foot: R('.lact') }; });

test('every cycle tab: three groups, big targets, readable text, no scroll, no clipped text, in every state', async ({ app: page }, info) => {
  test.setTimeout(180000); const all = {}, bad = [];
  for (const t of TABS) {
    await bar(page); await tab(page, t); if (t === 'Thread') await way(page); const at = (s) => rules(page, s).then((b) => b.forEach((x) => bad.push(`${t} ${s}: ${x}`))), clip = async (s) => (await page.evaluate(() => window.clipped())).forEach((x) => bad.push(`${t} ${s}: ${x}`));
    await expect(side(page).locator('.cutg.sizes')).toBeVisible(); await at('empty'); await clip('empty'); await shot(page, info, `${t}-empty`); all[t] = { empty: await spots(page) };
    await fill(page, t); await page.waitForTimeout(400); await at('set'); await clip('set'); await shot(page, info, `${t}-set`); all[t].set = await spots(page);
    const f = side(page).locator('.fold'); if (await f.count()) { await f.click(); await at('more'); await clip('more'); await shot(page, info, `${t}-more`); await expect(side(page).locator('.cutset')).toHaveCount(0); await f.click(); await expect(side(page).locator('.cutset')).toHaveCount(1); }
    const pb = side(page).locator('[data-k="pbp"]'); if (await pb.count()) { await pb.click(); await expect.poll(() => page.evaluate(() => !!kwApp.els.st.pbp)).toBe(true); await at('pass by pass'); await clip('pass by pass'); await shot(page, info, `${t}-pbp`); await pb.click(); await expect.poll(() => page.evaluate(() => !!kwApp.els.st.pbp)).toBe(false); }
  }
  expect(bad).toEqual([]);
  // the same thing at the same spot: the settings and the foot stand where they stand on every tab (the sizes group grows downwards, the rest is fixed)
  for (const s of ['empty', 'set']) for (const k of ['set', 'foot']) { const v = TABS.map((t) => all[t][s][k]).filter(Boolean); for (const q of v) expect(Math.abs(q[1] - v[0][1]), `${k} bottom in ${s}: ${JSON.stringify(v)}`).toBeLessThanOrEqual(3); }
});

test('the states of a running cycle keep the same column: cutting, paused, tool away', async ({ app: page }, info) => {
  test.setTimeout(120000); await bar(page); await tab(page, 'Turn'); await fill(page, 'Turn'); await expect(side(page).getByText('START on the panel')).toBeVisible();
  await page.evaluate(() => { const S = kwApp.sim; S.speed = 60; S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; S.x = -13; S.z = -2; S.start(); });
  await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on; })).toBe(true); await page.waitForTimeout(400); await shot(page, info, 'Turn-cutting');
  const bad = []; const at = async (s) => (await rules(page, s)).forEach((x) => bad.push(`${s}: ${x}`)); await at('cutting');
  await side(page).locator('[data-k="away"]').click(); await page.waitForTimeout(300); await shot(page, info, 'Turn-going-away'); await at('going away');
  await expect.poll(() => page.evaluate(() => { const a = kwApp.els.st.away; return a && a.on; }), { timeout: 30000 }).toBe(true); await page.waitForTimeout(300); await shot(page, info, 'Turn-away'); await at('away');
  expect(bad).toEqual([]);
});

test('Taper has TOOL AWAY, and no PASS BY PASS: the ELS does not offer it there', async ({ app: page }) => {
  await bar(page); await tab(page, 'Taper'); await expect(side(page).locator('[data-k="away"]')).toBeVisible(); await expect(side(page).locator('[data-k="pbp"]')).toHaveCount(0);
  await expect(side(page).locator('[data-k="away"]')).toHaveCSS('min-height', '52px');
  // the same words as the other cycles: the ELS can go away in a taper, and says so
  await expect.poll(() => page.evaluate(() => { const a = kwApp.els.st.away; return a && typeof a.can; })).toBe('boolean');
});

test('one word: an empty number says "not set" as the drawing does; no MEASURED / Z = 0 buttons; SET HERE in every size dialog', async ({ app: page }) => {
  await bar(page); for (const t of ['Turn', 'Taper', 'Chamfer']) { await tab(page, t); const txt = await side(page).innerText(); expect(txt, t).not.toMatch(/\badd\b/i); expect(txt, t).toContain('not set'); expect(txt, t).not.toMatch(/MEASURED|Z = 0/); }
  await tab(page, 'Turn'); await side(page).locator('button[data-size="zl"]').click(); await expect(page.locator('#layer .np .np-here b')).toHaveText('SET HERE'); await page.keyboard.press('Escape'); await expect(page.locator('#layer .np')).toHaveCount(0);
  await tab(page, 'Taper'); await side(page).locator('button[data-size="near"]').click(); await expect(page.locator('#layer .np .np-here b')).toHaveText('SET HERE'); await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toContainText('MEASURED Ø'); await expect(page.locator('.dcol, .lathe').first()).not.toContainText('Z = 0');
});

test('Cutoff uses the two free places for blade and chip break, Thread leaves out what it never has; nothing is grey that can never work', async ({ app: page }) => {
  await bar(page); await tab(page, 'Cutoff'); expect(await side(page).locator('[data-set]').evaluateAll((e) => e.map((q) => q.dataset.set))).toEqual(['tool', 'material', 'feed', 'speed', 'depth', 'passes']); await expect(side(page).locator('[data-set="depth"] span')).toHaveText('blade'); await expect(side(page).locator('[data-set="passes"] span')).toHaveText('chip break');
  await side(page).locator('[data-set="depth"]').click(); await expect(page.locator('#layer .np')).toContainText('How wide is the blade'); await page.keyboard.press('Escape');
  await tab(page, 'Thread'); await way(page); await expect(side(page).locator('[data-set="depth"]')).toHaveCount(0); await expect(side(page).locator('.lt.off')).toHaveCount(0);
});

test('Thread: MORE replaces the settings, tap or die is whole and tappable', async ({ app: page }) => {
  await bar(page); await tab(page, 'Thread'); await way(page); await fill(page, 'Thread'); await page.waitForTimeout(400); await side(page).locator('.fold').click(); await expect(side(page).locator('.cutset')).toHaveCount(0); const w = side(page).locator('[data-k="way"]'); await expect(w).toBeVisible(); expect((await w.boundingBox()).height).toBeGreaterThan(47);
  await expect(side(page).locator('.cutbody')).toHaveJSProperty('scrollTop', 0); expect(await rules(page, 'more')).toEqual([]);
});

test('a hole that is already as big as the end size is said, not READY to cut; the same for a bar already thin enough', async ({ app: page }) => {
  await bar(page); await tab(page, 'Bore'); await fill(page, 'Bore'); await expect(page.locator('#line')).not.toContainText('nothing to take off');
  await page.evaluate(() => { kwApp.sim.setStop('xi', -12); kwApp.sim.setStop('xo', -10); }); await expect(page.locator('#line')).toContainText('is not smaller than the end'); await expect(page.locator('#state')).not.toHaveText('READY'); await expect(side(page)).not.toContainText('START on the panel');
  await bar(page); await tab(page, 'Turn'); await page.evaluate(() => { for (const [k, v] of [['zr', -2], ['zl', 30], ['xo', -10], ['xi', -11]]) kwApp.sim.setStop(k, v); });
  await expect(page.locator('#line')).toContainText('nothing to take off'); await expect(page.locator('#state')).not.toHaveText('READY');
});
