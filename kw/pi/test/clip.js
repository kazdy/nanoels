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
