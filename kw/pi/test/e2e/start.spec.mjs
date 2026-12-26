// How many times START: a program that begins with the pause for its tool asks for it at once (START, then START cuts); with that tool in the holder, touched on the Ø and
// the face, ONE START cuts; any other program asks first. The ELS holds the word and says what START does (prg.* of the status): the screen shows its words, the START does that.
import { test, expect } from './app.mjs';
const SHOTS = process.env.ZSHOTS || '', shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png` }); };
const S = (page, js) => page.evaluate(`(() => { const S = kwApp.sim; ${js} })()`);
// a template part, made and sent like "ELS cuts it"; z = the Z the first pause asks for (the raw face), '' = none
const send = (page, name = 'part1', z = '') => page.evaluate(async ([name, z]) => {
  const { TEMPLATES, fromTemplate } = await import('./templates.js'), { generate } = await import('./gen.js'), { firstPauseTag } = await import('./toolin.js');
  const p = fromTemplate(TEMPLATES[0]); kwApp.setProgram(p); let g = generate(p, kwApp.ctx()).gcode; if (z !== '') g = g.replace(/(\(@pause tool [^)]*?) z=\S+/, `$1 z=${z}`);
  await kwApp.sendToEls(name, g, { ask: false, program: p }); kwApp.go('lathe', 'program'); const t = firstPauseTag(g); return { id: t.id, z: Number(t.z || 0), tools: kwApp.tools.map((q) => q.id) };
}, [name, z]);
// Ø and face touched with this tool (what SET Ø and SET Z do), after it was put in
const touch = (page, id, { x = 20, z = 0 } = {}) => page.evaluate(async ([id, x, z]) => { await kwApp.setActive({ tool: id }); await kwApp.touchOff('x', x, { quiet: true, scope: 'all' }); await kwApp.touchOff('z', z, { quiet: true, scope: 'all' }); }, [id, x, z]);
const line = (page) => page.locator('#line .t'), prompt = (page) => page.evaluate(() => kwApp.els.st.prompt);
const state = (page) => S(page, 'return { on: S.on, paused: S.m0, toolIn: S.toolIn };');
const press = async (page) => { await S(page, 'S.start(); S.step(400);'); };      // START on the panel, and the machine goes on for a moment
const finish = (page) => S(page, 'for (let i = 0; i < 40 && S.end !== "done"; i++) { S.step(30000); if (S.m0) S.start(); } return S.end;');      // to the end: every later pause (the next tool) is answered with START
const settle = (page) => expect.poll(() => page.evaluate(() => { const s = kwApp.els.st; return !!s && s.prg && s.prg.pause !== undefined; })).toBe(true);
const says = async (page, words) => { await expect(line(page)).toContainText(words); expect(await prompt(page)).toContain(words); };      // the screen says what the ELS says

test.describe('START of a program', () => {
  test('a template part, nothing touched: START goes to the pause for the tool, the second START cuts', async ({ app: page }) => {
    const { id } = await send(page); await settle(page);
    await says(page, `START asks for ${id}, the chuck stays off`); await expect(page.locator('.side .lact')).toContainText('goes to the pause'); await shot(page, 'start-pause-first');
    await press(page); expect(await state(page)).toMatchObject({ paused: true }); await expect(line(page)).toContainText(`Mount ${id}`);
    await press(page); expect(await state(page)).toMatchObject({ paused: false, on: true });
  });
  test('touched with the right tool: one START cuts, and the screen says so', async ({ app: page }) => {
    const { id, z } = await send(page); await settle(page); await touch(page, id, { z });
    await expect.poll(() => page.evaluate(() => kwApp.els.st.prg.toolIn)).toBe(true);
    const words = `${id} is in: START cuts now.`; await expect(line(page)).toContainText(words, { timeout: 9000 }); expect(await prompt(page)).toContain(words); await expect(line(page)).toContainText('The chuck will turn at'); await expect(page.locator('.side .lact')).toContainText('cuts now'); await shot(page, 'start-tool-in');
    await press(page); expect(await state(page)).toMatchObject({ paused: false, on: true, toolIn: false });
    expect(await finish(page)).toBe('done');
  });
  test('touched with another tool: START asks for the pause again', async ({ app: page }) => {
    const { id, z, tools } = await send(page); await settle(page); const other = tools.find((t) => t !== id); expect(other).toBeTruthy(); await touch(page, other, { z });
    await page.waitForTimeout(600); expect(await S(page, 'return S.toolIn;')).toBe(false); await says(page, `START asks for ${id}, the chuck stays off`);
    await press(page); expect(await state(page)).toMatchObject({ paused: true });
    await press(page); expect(await state(page)).toMatchObject({ paused: false, on: true });
  });
  test('Ø touched but not the face, or the face but not the Ø: START asks', async ({ app: page }) => {
    const { id, z } = await send(page); await settle(page);
    await page.evaluate(async (id) => { await kwApp.setActive({ tool: id }); await kwApp.touchOff('x', 20, { quiet: true, scope: 'all' }); }, id); await page.waitForTimeout(600); expect(await S(page, 'return S.toolIn;')).toBe(false);
    await page.evaluate(async (z) => { await kwApp.touchOff('z', z, { quiet: true, scope: 'all' }); }, z); await expect.poll(() => S(page, 'return S.toolIn;')).toBe(true);
    await page.evaluate(() => kwApp.points.fresh(true)); await expect.poll(() => S(page, 'return S.toolIn;')).toBe(false);      // a new bar (START OVER) ends it
    await says(page, `START asks for ${id}, the chuck stays off`);
  });
  test('the program asks for a raw face at another Z: touched at Z 0 it asks, touched at that Z one START cuts', async ({ app: page }) => {
    const { id } = await send(page, 'part1', '5'); await settle(page); await touch(page, id, { z: 0 }); await page.waitForTimeout(600); expect(await S(page, 'return S.toolIn;')).toBe(false);
    await says(page, `START asks for ${id}, the chuck stays off`); await press(page); expect(await state(page)).toMatchObject({ paused: true });
    await S(page, 'S.stop();'); await S(page, 'S.step(300);');
    await touch(page, id, { z: 5 }); await expect.poll(() => S(page, 'return S.toolIn;')).toBe(true); await says(page, `${id} is in: START cuts now.`);
    await press(page); expect(await state(page)).toMatchObject({ paused: false, on: true });
  });
  for (const [what, js] of [['E-STOP', 'S.setEstop(true);'], ['a servo alarm', 'S.setAlarm(true);'], ['a lost link', '']]) test(`touched, then ${what}: the place may be lost, so START asks for the tool again`, async ({ app: page }) => {
    const { id, z } = await send(page); await settle(page); await touch(page, id, { z }); await expect.poll(() => page.evaluate(() => kwApp.els.st.prg.toolIn)).toBe(true);
    if (js) { await S(page, js); await page.waitForTimeout(500); await S(page, 'S.releaseEstop(); S.machineReset(); S.machineReset();'); } else await page.evaluate(() => { kwApp.els.setConn(false); kwApp.sim.toolIn = false; });
    await page.waitForTimeout(1200); expect(await page.evaluate(() => !!kwApp.els.st && !kwApp.els.st.estop && !kwApp.els.st.alarm)).toBe(true); expect(await S(page, 'return S.toolIn;')).toBe(false);
    await touch(page, id, { z }); await expect.poll(() => S(page, 'return S.toolIn;')).toBe(true);      // touched again: one START cuts
  });
  test('the second run after DONE asks for the pause again: two STARTs', async ({ app: page }) => {
    const { id, z } = await send(page); await settle(page); await touch(page, id, { z }); await expect.poll(() => S(page, 'return S.toolIn;')).toBe(true);
    await press(page); expect(await finish(page)).toBe('done');
    await page.waitForTimeout(700); expect(await S(page, 'return S.toolIn;')).toBe(false);
    await press(page); expect(await state(page)).toMatchObject({ paused: true });
    await press(page); expect(await state(page)).toMatchObject({ paused: false, on: true });
  });
  test('a program that does not begin with a pause: the question, then START runs it (as always)', async ({ app: page }) => {
    await page.evaluate(async () => { await kwApp.sendToEls('cam1', 'G21 G90 G95\nG97 S900 M3\nG0 X40 Z-5\nG0 X30\nG1 Z10 F0.1\nG0 X40\nM5\nM2\n', { ask: false }); kwApp.go('lathe', 'program'); });
    await settle(page); await expect(line(page)).toContainText('START asks first, the second START runs cam1'); expect(await prompt(page)).toBe('Ready');
    await press(page); expect(await state(page)).toMatchObject({ paused: false, on: false }); await expect(line(page)).toContainText('START runs cam1 now'); expect(await prompt(page)).toContain('Run cam1?');
    await press(page); expect(await state(page)).toMatchObject({ on: true });
  });
});
