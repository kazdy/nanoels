// the hands of the operator for every screen of the one editor: Points, the DRO and the cycle tabs. Places are given as Z and Ø on the part
import { expect } from './app.mjs';

export const VIEW = `const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view, r = V.cv.getBoundingClientRect();`;
// the hands of the operator: places are given as Z and Ø on the part
export const hands = (page, w) => {
  const ev = (f, a) => page.evaluate(([w, f, a]) => new Function('w', 'a', f)(w, a), [w, VIEW + f, a]);
  const at = (z, d) => ev('V.draw(); return [r.left + V.X(a[0]), r.top + V.Y(a[1] / 2)];', [z, d]);
  const H = {
    side: page.locator('.view.on').locator('.side, .dlist'), pts: () => page.evaluate(() => kwApp.points.pts.map((p) => [Number(p.d), Number(p.z)])), marks: () => ev('V.draw(); return (V.s.signs || []).map((q) => q.text);'), k: () => ev('return V.k;'), says: page.locator('#line .t'),
    async open(set, bar = 30, face = 0) {
      await page.evaluate(async ([w, set, bar, face]) => { const S = kwApp.sim; S.setSpindleSwitch(0); S.guide = null; const P = kwApp.points; P.part.fresh(); P.change(set.map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', bar, face, { lines: [] }); P.choose(null); S.x = -30; S.z = -25; if (w === 'dro') kwApp.go('dro'); else { kwApp.go('lathe'); await kwApp.lathe.openTab(w === 'points' ? 'points' : w); } }, [w, set, bar, face]);
      await expect.poll(() => ev('V.draw(); return !!V.s.marks && V.s.marks.length;')).toBe(set.length); await page.waitForTimeout(250);
    },
    async tap(z, d) { await page.mouse.click(...await at(z, d)); await page.waitForTimeout(60); }, async apart() { await page.waitForTimeout(340); },      // two taps in a row are one double tap
    async pull(z, d, dz, dd, shot) { const a = await at(z, d), b = await at(z + dz, d + dd); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 5 }); await page.mouse.move(...b, { steps: 5 }); if (shot) await shot(); await page.mouse.up(); await page.waitForTimeout(60); },
    async size(id) { const p = await ev('V.draw(); const t = V.tags.find((q) => q.id === a); return t && [r.left + t.x + t.w / 2, r.top + t.y + t.h / 2];', id); expect(p, `size ${id} on the drawing`).toBeTruthy(); await page.mouse.click(...p); },
    async drag(loc, dx) { const b = await loc.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(80); },
    async type(v) { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click(); await expect(page.locator('#layer .np')).toHaveCount(0); },
    line: (k) => H.side.locator(`[data-line="${k}"]`).click(), num: (k) => H.side.locator(`button[data-size="${k}"]`), lock: (k) => H.side.locator(`[data-lock="${k}"]`), cut: (k) => H.side.locator(`[data-cut="${k}"]`), panel: (k) => H.side.locator(`[data-k="${k}"]`), btn: (n) => H.side.getByRole('button', { name: n, exact: true }),
    // two fingers: from one distance to another, and moved
    fingers: (from, to, move = [0, 0]) => ev(`V.draw(); const cx = r.left + V.X(20), cy = r.top + V.Y(7), f = (t, id, x, y) => V.cv.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: y, bubbles: true, button: 0 })), [d0, d1, m] = a; f('pointerdown', 51, cx - d0, cy); f('pointerdown', 52, cx + d0, cy);
      for (let i = 1; i <= 6; i++) { const d = d0 + (d1 - d0) * i / 6; f('pointermove', 51, cx - d + m[0] * i / 6, cy + m[1] * i / 6); f('pointermove', 52, cx + d + m[0] * i / 6, cy + m[1] * i / 6); } f('pointerup', 51, 0, 0); f('pointerup', 52, 0, 0); V.draw(); return V.k;`, [from, to, move]),
    machine: () => page.evaluate(() => { const S = kwApp.sim; return [S.x, S.z, S.mode, S.passes, JSON.stringify(S.guide || null), JSON.stringify(S.stops)]; }),
  }; return H;
};
