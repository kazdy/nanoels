// Plain script, no imports: loaded into every page by e2e/app.mjs.
// no text may be wider or higher than its button or tile (the owner's "cut off on both sides"): every visible button and tile, on every screen and in every dialog.
// What is checked is the box of the text itself (Range) against the box of the button; a cut that nobody sees (an ancestor that scrolls) is no cut.
if (!window.clipped) window.clipped = (() => {
const CLIP_SEL = 'button, .lt, .ptile, .choice, .lchip, .tile, [role="button"], .p-field, .knob';
return (root = document) => {
  const bad = [], seen = new Set();
  for (const b of root.querySelectorAll(CLIP_SEL)) {
    const cs = getComputedStyle(b); if (cs.visibility === 'hidden' || cs.display === 'none' || b.closest('[hidden]') || (!b.offsetParent && cs.position !== 'fixed')) continue;
    const r = b.getBoundingClientRect(); if (r.width < 3 || r.height < 3) continue;
    const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n, worst = null;
    while ((n = walk.nextNode())) {
      if (!n.nodeValue.trim()) continue; const pe = n.parentElement, ps = getComputedStyle(pe); if (ps.visibility === 'hidden' || ps.display === 'none' || pe.closest('[hidden]') || ps.position === 'absolute' && !pe.offsetParent) continue;
      const g = document.createRange(); g.selectNodeContents(n); const q = g.getBoundingClientRect(); if (q.width < 1) continue;
      const tolY = 0.25 * parseFloat(ps.fontSize), over = { left: r.left - q.left, right: q.right - r.right, top: r.top - q.top - tolY, bottom: q.bottom - r.bottom - tolY };
      const m = Math.max(over.left, over.right, over.top, over.bottom); if (m > 1.5 && (!worst || m > worst.m)) worst = { m, side: Object.entries(over).sort((a, b) => b[1] - a[1])[0][0], text: n.nodeValue.trim().slice(0, 40) };
    }
    if (worst) { const key = `${b.className}|${worst.text}`; if (seen.has(key)) continue; seen.add(key); bad.push(`"${b.innerText.replace(/\s+/g, ' ').trim().slice(0, 36)}" is cut off at the ${worst.side} (${Math.round(worst.m)} px): ${worst.text}`); }
  }
  return bad;
};
})();
// no tile or button may be partly hidden: by a scroll box that cuts it, or by another element lying on it. List rows (.lpt, .lpts) scroll on purpose.
if (!window.hiddenParts) window.hiddenParts = (() => {
const SEL = 'button, .lt, .ptile, .choice, .lchip, .tile, [role="button"], .sz';
const scrolls = (e) => { const s = getComputedStyle(e); return /(auto|scroll|hidden)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 || /(auto|scroll|hidden)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1; };
return (root = document) => {
  const bad = [];
  for (const b of root.querySelectorAll(SEL)) {
    const cs = getComputedStyle(b); if (cs.visibility === 'hidden' || cs.display === 'none' || b.closest('[hidden]') || (!b.offsetParent && cs.position !== 'fixed') || b.closest('.lpts, .lpt, .swiped, .dlist .lpt, canvas')) continue;
    const r = b.getBoundingClientRect(); if (r.width < 6 || r.height < 6 || r.bottom < 0 || r.top > innerHeight) continue; const name = `"${b.innerText.replace(/\s+/g, ' ').trim().slice(0, 30)}"`;
    for (let a = b.parentElement; a && a !== document.body; a = a.parentElement) { if (!scrolls(a)) continue; const q = a.getBoundingClientRect(), cut = Math.max(q.top - r.top, r.bottom - q.bottom, q.left - r.left, r.right - q.right); if (cut > 1.5 && cut < Math.min(r.height, r.width) - 1.5) { bad.push(`${name} is partly hidden by a scroll box (${Math.round(cut)} px)`); break; } }
    const pts = [[0.5, 0.5], [0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8]]; let covered = 0, by = null; for (const [fx, fy] of pts) { const x = r.left + r.width * fx, y = r.top + r.height * fy; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue; const e = document.elementFromPoint(x, y); if (e && e !== b && !b.contains(e) && !e.contains(b)) { covered++; by = e; } }
    if (covered && covered < pts.length) bad.push(`${name} is partly covered by ${by.tagName.toLowerCase()}${by.className ? '.' + String(by.className).split(' ')[0] : ''}`);
  }
  return [...new Set(bad)];
};
})();
