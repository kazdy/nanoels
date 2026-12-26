// the cut tabs on the one editor (U3b): Turn, Bore, Face, Groove, Cutoff, Thread, Chamfer. Real buttons and real fingers, the simulated lathe is the machine
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

const tab = (page, n) => page.locator('.ltabs').getByRole('button', { name: n, exact: true }).click().then(() => expect(page.locator('.ltabs .on')).toHaveText(n)).then(() => expect.poll(() => page.evaluate(() => kwApp.lathe.busy)).toBe(false));
const type = async (page, v) => { for (const k of String(v)) await (k === '-' ? page.locator('#layer .np-sign') : page.locator(`#layer .np-key[data-k="${k}"]`)).click(); await page.locator('#layer .row.end button').last().click(); await expect(page.locator('#layer .np')).toHaveCount(0); };
const side = (page) => page.locator('.lathe .side'), num = (page, k) => side(page).locator(`button[data-size="${k}"]`);
const bar = (page, d, face = 0) => page.evaluate(([d, face]) => { kwApp.sim.guide = null; kwApp.points.part.fresh(); kwApp.points.change([], '', d, face); kwApp.sim.x = -30; kwApp.sim.z = -6; }, [d, face]);
const steel = (page) => page.evaluate(() => kwApp.setMaterial('c45'));
const stops = (page) => page.evaluate(() => ['zr', 'zl', 'xo', 'xi'].map((k) => { const v = kwApp.sim.getStop(k); return v === null ? null : Math.round(v * 1000) / 1000; }));
const set = async (page, k, v) => { await num(page, k).click(); await type(page, v); };
const shot = async (page, info, name) => { await page.waitForTimeout(200); await page.screenshot({ path: info.outputPath(`${name}.png`) }); expect(await page.evaluate(() => window.clipped()), `text cut off in the picture ${name}`).toEqual([]); };
const val = (page, k) => num(page, k).locator('b').innerText();
const view = (page) => page.evaluate(() => { const V = kwApp.lathe.view; V.draw(); return { dims: V.s.dims.map((d) => [d.id, d.value, d.state]), final: !!(V.s.final && V.s.final.length), finalIn: !!(V.s.finalIn && V.s.finalIn.length) }; });
const noSteps = async (page) => { const t = await side(page).innerText(); expect(t, 'no steps and no SET .. HERE buttons any more').not.toMatch(/step \d of|SET .* HERE|PICK THE THREAD/); };
const message = (page) => page.locator('#line .t');

for (const [name, tabName, nums, mode] of [['Turn', 'Turn', ['zr', 'zl', 'xo', 'xi'], 'outside'], ['Bore', 'Bore', ['zr', 'zl', 'xo', 'xi'], 'inside'], ['Face', 'Face', ['zr', 'zl', 'xo', 'xi'], 'face']]) test(`${name}: four numbers on the one editor, a tap types, a pull changes, no steps`, async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, tabName); await expect(side(page).locator(`[data-cut="${tabName.toLowerCase()}"]`)).toBeVisible();
  for (const k of nums) await expect(num(page, k)).toBeVisible(); await noSteps(page); await expect(side(page).locator('.sz')).toHaveCount(4);
  await expect(side(page).locator('[data-set]')).toHaveCount(6); expect(await side(page).locator('[data-set]').evaluateAll((e) => e.map((q) => q.dataset.set))).toEqual(['tool', 'material', 'feed', 'speed', 'depth', 'passes']);
  expect(await side(page).evaluate((e) => e.scrollHeight <= e.clientHeight + 2 || [...e.querySelectorAll('.cutbody')].every((b) => b.scrollHeight <= b.clientHeight + 2)), 'everything in the column is visible without scrolling').toBe(true);
  await shot(page, info, `${name}-empty`);
  if (mode === 'face') { await set(page, 'xi', 4); await set(page, 'zr', -1); await set(page, 'zl', 1); } else if (mode === 'inside') { await page.evaluate(() => { kwApp.points.part.fresh(); kwApp.points.change([], '', 40, 0); }); await set(page, 'xi', 20); await set(page, 'xo', 24); await set(page, 'zr', -2); await set(page, 'zl', 15); } else { await set(page, 'xi', 20); await set(page, 'zr', -2); await set(page, 'zl', 30); }
  const E = mode === 'inside' ? 'xo' : 'xi', s = await stops(page); expect(s.every((v) => v !== null), `stops ${s}`).toBeTruthy(); await expect(num(page, E)).toContainText(mode === 'face' ? '4.000' : mode === 'inside' ? '24.000' : '20.000');
  await expect.poll(() => view(page).then((v) => v.final || v.finalIn)).toBe(true); await expect(side(page).getByText('START on the panel')).toBeVisible(); await shot(page, info, `${name}-set`);
  // a pull on the tile changes the number, the others stay
  const was = Number(await val(page, E)), keep = await stops(page); await hands(page, 'turn').drag(num(page, E), 40); await expect.poll(async () => Number(await val(page, E))).not.toBe(was); expect((await stops(page))[1]).toBe(keep[1]);
  await expect(page.locator('#layer .np')).toHaveCount(0);
  // a tap on its size on the drawing types it, the same as the tile
  await hands(page, 'turn').size('zl'); await type(page, 12); await expect(num(page, 'zl')).toContainText('12.000'); await expect.poll(async () => (await stops(page))[1]).toBe(12);
});

test('Face: the end Ø has the chip "to the centre"; Groove: start Ø, bottom Ø and the blade Z; the blade is driven to a Z', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Face'); await num(page, 'xi').click(); await expect(page.locator('#layer .np')).toContainText('to the centre'); await page.locator('#layer .np').getByText('to the centre').click(); await expect.poll(async () => (await stops(page))[3]).toBe(0); await expect(page.locator('#layer .np')).toHaveCount(0);
  await tab(page, 'Groove'); await page.evaluate(() => { kwApp.sim.x = -30; kwApp.sim.z = 12; }); for (const k of ['xo', 'xi', 'zpos']) await expect(num(page, k)).toBeVisible(); await expect(num(page, 'zpos')).toContainText('12.000'); await noSteps(page);
  await expect(num(page, 'xo')).toContainText('25.000'); await set(page, 'xi', 18); await expect(side(page).getByText('START on the panel')).toBeVisible(); await expect(page.locator('#line')).not.toContainText('Set '); await shot(page, info, 'groove');
  await num(page, 'zpos').click(); await expect(page.locator('#layer .np')).toBeVisible(); await page.keyboard.press('Escape'); await page.locator('#layer .np .row.end button').first().click().catch(() => {});
});

test('Cutoff: bar Ø, part length and end Ø are numbers; the length is pulled; to the centre is a chip', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Cutoff'); for (const k of ['xo', 'len', 'xi']) await expect(num(page, k)).toBeVisible(); await noSteps(page); await shot(page, info, 'cutoff-empty'); await expect(message(page)).toContainText('Set part length');
  await set(page, 'len', 20); await num(page, 'xi').click(); await page.locator('#layer .np').getByText('to the centre').click(); await expect.poll(async () => (await stops(page))[3]).toBe(0);
  await expect(num(page, 'xo')).toContainText('25.000'); await expect(side(page).getByText('START on the panel')).toBeVisible(); await shot(page, info, 'cutoff-set');
  await hands(page, 'cutoff').drag(num(page, 'len'), 40); await expect.poll(async () => Number(await val(page, 'len'))).toBeGreaterThan(20); expect(await page.evaluate(() => kwApp.sim.len)).toBeGreaterThan(20);
  await hands(page, 'cutoff').size('len'); await type(page, 15); await expect(num(page, 'len')).toContainText('15.000');
});

test('Thread: the thread, start Z and end Z are numbers, both Ø are under MORE; the BAR tile does not cover the text of the two ways', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Thread'); await expect(page.locator('.waycard')).toHaveCount(2);
  const over = await page.evaluate(() => { const b = document.querySelector('.barbtn').getBoundingClientRect(); return [...document.querySelectorAll('.waycard b, .waycard > span')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top; }).map((e) => e.textContent); }); expect(over, 'the BAR tile covers no text').toEqual([]); await shot(page, info, 'ways');
  await page.locator('.waycard[data-way="tool"]').click(); await expect(side(page).locator('[data-cut="thread"]')).toBeVisible(); for (const k of ['thread', 'zr', 'zl']) await expect(num(page, k)).toBeVisible(); await noSteps(page); await expect(message(page)).toContainText('Set thread');
  await num(page, 'thread').click(); await page.locator('#layer .ptile', { hasText: 'M10' }).first().click(); await expect.poll(async () => (await stops(page))[2]).toBe(-5); await expect(num(page, 'thread')).toContainText('M10'); await expect(num(page, 'xo')).toHaveCount(0);
  await set(page, 'zr', -3); await set(page, 'zl', 20); await expect(side(page).getByText('START on the panel')).toBeVisible(); await shot(page, info, 'thread-set');
  await side(page).locator('.fold').click(); await expect(num(page, 'xo')).toContainText('10.000'); await expect(num(page, 'xi')).toBeVisible(); await shot(page, info, 'thread-more');
});

test('Chamfer: edge Ø, edge Z and size are numbers; a chip sets the size; a tap on the Chamfer tab opens it also when the statuses come late', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Chamfer'); for (const k of ['d', 'z', 'c', 'side']) await expect(num(page, k)).toBeVisible(); await noSteps(page); await expect(num(page, 'd')).toContainText('25.000'); await expect(message(page)).toContainText('Set size');
  await side(page).locator('[data-chip="1"]').click(); await expect(num(page, 'c')).toContainText('1.00'); await expect(side(page).getByText('START on the panel')).toBeVisible(); await shot(page, info, 'chamfer');
  await hands(page, 'chamfer').drag(num(page, 'c'), 30); await expect.poll(async () => Number(await val(page, 'c'))).toBeGreaterThan(1); await hands(page, 'chamfer').size('d'); await type(page, 20); await expect(num(page, 'd')).toContainText('20.000');
});

// the race: the statuses of the lathe come late (a slow Raspberry): the old mode must not take the tab back
for (const from of ['Turn', 'Thread', 'Face']) test(`a tap on Chamfer from ${from} opens Chamfer although the statuses of the old mode come after the change`, async ({ app: page }) => {
  await steel(page); await bar(page, 25); await tab(page, from); if (from === 'Thread') await page.evaluate(() => { kwApp.lathe.askWay = false; kwApp.lathe.repaint(); });
  await page.evaluate(() => { const v = kwApp.views.lathe, orig = v.status.bind(v); v.status = (st) => { const c = JSON.parse(JSON.stringify(st)); setTimeout(() => orig(c), 2400); }; });
  await page.waitForTimeout(2600);      // the link is slow: what the lathe said before the tap is still on its way
  await page.evaluate(() => [...document.querySelectorAll('.ltabs button')].find((b) => b.textContent === 'Chamfer').click());
  await page.waitForTimeout(3600); await expect.poll(() => page.evaluate(() => [kwApp.lathe.busy, kwApp.lathe.tab, kwApp.lathe.chamfer].join())).toBe('false,chamfer,true'); await expect(page.locator('.ltabs .on')).toHaveText('Chamfer');
});

// the same gestures as in Points and the DRO (editor.spec) on every cut tab: two fingers zoom, and a size on the drawing is pulled
for (const [tabName, k, v] of [['Turn', 'xi', 20], ['Face', 'xi', 4], ['Cutoff', 'len', 20]]) test(`${tabName} tab: two fingers zoom and a number is pulled on the tile and on the drawing`, async ({ app: page }, info) => {
  await steel(page); await bar(page, 40); await tab(page, tabName); const H = hands(page, tabName.toLowerCase()); if (tabName === 'Turn') { await set(page, 'zr', -2); await set(page, 'zl', 30); } if (tabName === 'Cutoff') await set(page, 'xi', 0); await set(page, k, v);
  const k0 = await H.k(), k1 = await H.fingers(60, 120); expect(k1 / k0).toBeGreaterThan(1.7); await page.waitForTimeout(100); expect(await H.k()).toBeCloseTo(k1, 3); expect(await val(page, k)).toBe(`${v}.000`);
  await H.drag(num(page, k), 60); await expect.poll(() => val(page, k)).not.toBe(`${v}.000`); await expect(page.locator('#layer .np')).toHaveCount(0); await shot(page, info, `${tabName}-pulled`);
});

// PASS BY PASS and TOOL AWAY / BACK TO CUT, with the words of the Nextion
test('Turn: PASS BY PASS asks how deep, shows the next pass and the state word; TOOL AWAY and BACK TO CUT are one button', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Turn'); await set(page, 'zr', -2); await set(page, 'zl', 30); await set(page, 'xi', 20);
  await expect(page.locator('#state')).toHaveText('READY'); await side(page).locator('[data-k="pbp"]').click(); await expect.poll(() => page.evaluate(() => !!kwApp.els.st.pbp)).toBe(true);
  await expect(side(page).locator('[data-set="depth"]')).toContainText('next pass'); await expect(side(page).locator('[data-k="pbp"]')).toContainText('PASS BY PASS'); await expect(side(page)).toContainText('NEXT PASS'); await side(page).locator('[data-set="depth"]').click(); await page.locator('#layer .np').getByText('0.5', { exact: true }).click();
  await expect.poll(() => page.evaluate(() => kwApp.els.st.pbp && kwApp.els.st.pbp.take)).toBe(0.5); await expect(side(page).locator('[data-set="depth"]')).toContainText('0.5'); await expect(message(page)).toContainText('START cuts pass 1, to Ø24.5'); await shot(page, info, 'pbp');
  await side(page).locator('[data-k="pbp"]').click(); await expect.poll(() => page.evaluate(() => kwApp.els.st.pbp)).toBe(null); await expect(side(page).locator('[data-set="depth"]')).not.toContainText('next pass');
  // while it cuts: the ELS names the state and TOOL AWAY goes at once
  await page.evaluate(() => { const S = kwApp.sim; S.speed = 60; S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; S.x = -13; S.z = -2; S.start(); });
  await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on; })).toBe(true); await expect(page.locator('#state')).toContainText(/CUTTING|GOING IN/);
  await side(page).locator('[data-k="away"]').click(); await expect.poll(() => page.evaluate(() => { const a = kwApp.els.st.away; return a && (a.trip || a.on); })).toBeTruthy(); await expect(page.locator('#state')).toContainText(/GOING AWAY|TOOL AWAY/); await shot(page, info, 'away-trip');
  await expect.poll(() => page.evaluate(() => { const a = kwApp.els.st.away; return a && a.on; }), { timeout: 30000 }).toBe(true); await expect(page.locator('#state')).toHaveText('TOOL AWAY');
  await tab(page, 'Turn').catch(() => {}); await expect(side(page).locator('[data-k="away"]')).toContainText('BACK TO CUT'); await shot(page, info, 'away-on');
});
