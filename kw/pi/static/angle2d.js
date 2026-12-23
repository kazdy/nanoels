// Live tool turned between the chuck and the operator, and the height of the live tool: pictures for the 2D views.
//   drawTilted(ctx, tool, k, x, y, ang, opts)      the live tool with its tip at (x, y), the body goes to the right and down by `ang` from the axis
//   angledHoles(view, ctx)                         holes at an angle of view.s.model in a PartView
//   class PartViewA extends PartView               draws both (until draw.js does it itself)
//   heightPicture(canvas, { d, y, tool, shape, depth, width })   seen from the tailstock: how high the tool stands
import { PartView } from './draw.js';
import { drawTool } from './tooldraw.js';
import { high } from './gen.js';

const RAD = Math.PI / 180, FONT = '"Roboto Condensed", system-ui';
export function drawTilted(ctx, tool, k, x, y, ang, opts = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang * RAD); drawTool(ctx, { ...tool, slot: 'post' }, k, 0, 0, { ...opts, live: 'axial' }); ctx.restore();
  if (opts.arrow === false) return; const c = Math.cos(ang * RAD), s = Math.sin(ang * RAD), side = opts.arrowSide ?? -1, w = Math.max(26, 19 * k * 0.8), px = x - s * w * side + c * 58, py = y + c * w * side + s * 58, ex = px - c * 46, ey = py - s * 46;   // which way it feeds
  ctx.save(); ctx.strokeStyle = ctx.fillStyle = opts.color || '#3FC172'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex + c * 12, ey + s * 12); ctx.stroke(); const a = Math.atan2(-s, -c); ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(a - 0.5) * 20, ey - Math.sin(a - 0.5) * 20); ctx.lineTo(ex - Math.cos(a + 0.5) * 20, ey - Math.sin(a + 0.5) * 20); ctx.closePath(); ctx.fill(); ctx.restore();
}
export function angledHoles(v, c) {
  const m = v.s.model; if (!m || !m.angled) return;
  for (const h of m.angled) {
    const A = h.ang * RAD, uz = -Math.cos(A), ux = Math.sin(A), z = h.z, r0 = h.d / 2, sg = h.inside ? -1 : 1; let s = 0; while (s < 200) { const zz = z + uz * s, rr = Math.abs(r0 + ux * s); if (zz < -2 || (h.inside ? rr < (m.riAt(zz) || 0) - 0.01 : rr > m.rAt(zz) + 0.01)) break; s += 0.1; }
    const x = v.X(z), y = v.Y(sg * r0), dx = Math.cos(A), dy = Math.sin(A) * sg, w = h.dia / 2 * v.k, L = (s + h.dia * 0.5) * v.k; c.save(); c.beginPath(); let first = true; for (let zz = -1; zz <= m.len + 0.5; zz += 0.25) { const q = m.rAt(zz); if (first) { c.moveTo(v.X(zz), v.oy); first = false; } c.lineTo(v.X(zz), v.Y(q)); } c.lineTo(v.X(m.len + 0.5), v.oy); c.closePath(); c.clip();
    c.beginPath(); c.moveTo(x - dy * w, y + dx * w); c.lineTo(x - dy * w + dx * L, y + dx * w + dy * L); c.lineTo(x + dy * w + dx * L, y - dx * w + dy * L); c.lineTo(x + dy * w, y - dx * w); c.closePath(); c.fillStyle = 'rgba(12,20,30,.62)'; c.fill(); c.strokeStyle = v.P.rim; c.lineWidth = 1.2; c.stroke(); c.restore();
  }
}
export class PartViewA extends PartView {
  features(c) { super.features(c); angledHoles(this, c); }
  drawToolAt(c, t) {
    if (t.live !== 'angle') { super.drawToolAt(c, t); return; } const W = this.w - this.right, H = this.h - 30; c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
    drawTilted(c, t.shape || { kind: 'drill', dia: 5 }, this.k, this.X(t.z), this.Y(Math.abs(t.x)), (t.ang || 45) * (t.x < 0 ? -1 : 1), { arrow: !!t.feed, arrowSide: 1, color: this.P.go }); c.restore();
  }
}
export function heightPicture(cv, { d = 30, y = 0, tool = null, shape = 'cross', depth = 0, width = 0 } = {}) {
  const w = parseFloat(cv.style.width) || cv.clientWidth, hh = parseFloat(cv.style.height) || cv.clientHeight, dpr = Math.max(1, globalThis.devicePixelRatio || 1); if (!w || !hh) return; cv.width = w * dpr; cv.height = hh * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
  const R = Math.min(w * 0.24, hh * 0.36), k = R / (d / 2), cx = w * 0.68, cy = hh * 0.52, ty = cy - y * k, td = (tool && tool.dia) || 5, g = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05); g.addColorStop(0, '#A9CCEE'); g.addColorStop(0.65, '#6C9FD0'); g.addColorStop(1, '#3C6690');
  c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fillStyle = g; c.fill(); c.clip(); c.fillStyle = '#101418'; const top = Math.sqrt(Math.max(0, R * R - (y * k) ** 2)), W = Math.max(td, width || 0) * k, L = depth > 0 ? (shape === 'cross' ? R - top + depth * k : depth * k) : 2 * R; if (shape === 'slot') c.fillRect(cx - R, ty - W / 2, 2 * R, W); else if (shape !== 'flat') c.fillRect(cx - R - 1, ty - W / 2, L + 1, W); c.restore(); c.strokeStyle = '#DCEBFA'; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
  c.strokeStyle = '#8FA3B8'; c.setLineDash([12, 4, 3, 4]); c.beginPath(); c.moveTo(6, cy); c.lineTo(cx + R + 12, cy); c.moveTo(cx, cy - R - 12); c.lineTo(cx, cy + R + 12); c.stroke(); c.setLineDash([]);
  if (tool) { c.save(); c.beginPath(); c.rect(0, 0, w, hh); c.clip(); c.translate(cx - R - 7, ty); c.scale(-1, 1); drawTool(c, { ...tool, slot: 'post' }, k, 0, 0, { live: 'axial', len: 60 }); c.restore(); }
  if (Math.abs(y) * k > 5) { const x = cx - R + 6, col = '#FFDB73'; c.strokeStyle = c.fillStyle = col; c.lineWidth = 2; c.beginPath(); c.moveTo(x, cy); c.lineTo(x, ty); c.stroke(); const s = Math.sign(ty - cy); c.beginPath(); c.moveTo(x, ty); c.lineTo(x - 5, ty - s * 9); c.lineTo(x + 5, ty - s * 9); c.fill(); }
  c.font = `600 ${Math.max(20, Math.min(34, hh * 0.12))}px ${FONT}`; c.fillStyle = '#FFDB73'; c.textAlign = 'left'; c.textBaseline = 'top'; c.fillText(high(y), 8, 6); c.font = `400 18px ${FONT}`; c.fillStyle = '#B1BAC4'; c.fillText(y > 0 ? 'above the centre line' : y < 0 ? 'below the centre line' : 'on the centre line', 8, 10 + Math.max(20, Math.min(34, hh * 0.12)));
}
