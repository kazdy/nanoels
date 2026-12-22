#!/usr/bin/env python3
"""Rysuje komendy Nextion (fill, cirs, xstr) do PNG 800x480. Przyblizenie czcionek HMI:
sans (Inter w HMI) i mono (JetBrains Mono w HMI) -> czcionki systemowe albo podane w KW_SIM_SANS / KW_SIM_MONO."""
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

FONTS = {0: ('sans', 20), 1: ('sans', 28), 2: ('mono', 40), 3: ('mono', 64), 4: ('mono', 80)}
CAND = {
    'sans': [os.environ.get('KW_SIM_SANS', ''), '/System/Library/Fonts/Supplemental/Arial.ttf',
             '/System/Library/Fonts/Helvetica.ttc', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],
    'mono': [os.environ.get('KW_SIM_MONO', ''), '/System/Library/Fonts/Menlo.ttc',
             '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'],
}
_cache = {}


def font(fid):
    kind, h = FONTS[fid]
    if fid not in _cache:
        path = next(p for p in CAND[kind] if p and os.path.exists(p))
        _cache[fid] = ImageFont.truetype(path, int(h / 1.2))
    return _cache[fid]


def c565(v):
    v = int(v)
    r, g, b = (v >> 11) & 31, (v >> 5) & 63, v & 31
    return (r * 255 // 31, g * 255 // 63, b * 255 // 31)


XSTR = re.compile(r'^xstr (-?\d+),(-?\d+),(\d+),(\d+),(\d+),(\d+),(\d+),(\d),(\d),(\d),"(.*)"$')


def render(cmds, out, base=None):
    img = base.copy() if base else Image.new('RGB', (800, 480), (0, 0, 0))
    d = ImageDraw.Draw(img)
    n = 0
    for line in cmds:
        line = line.rstrip('\n')
        if not line:
            continue
        n += 1
        if line.startswith('fill '):
            x, y, w, h, c = map(int, line[5:].split(','))
            d.rectangle([x, y, x + w - 1, y + h - 1], fill=c565(c))
        elif line.startswith('cirs '):
            x, y, r, c = map(int, line[5:].split(','))
            d.ellipse([x - r, y - r, x + r, y + r], fill=c565(c))
        elif line.startswith('xstr '):
            m = XSTR.match(line)
            if not m:
                raise SystemExit('zla komenda: ' + line)
            x, y, w, h, f, fg, bg, xc, yc, sta = map(int, m.groups()[:10])
            t = m.group(11)
            if sta == 1:
                d.rectangle([x, y, x + w - 1, y + h - 1], fill=c565(bg))
            fo = font(f)
            bb = d.textbbox((0, 0), t, font=fo)
            tw, th = bb[2] - bb[0], FONTS[f][1]
            tx = x if xc == 0 else (x + (w - tw) // 2 if xc == 1 else x + w - tw)
            ty = y if yc == 0 else (y + (h - th) // 2 if yc == 1 else y + h - th)
            if tw > w:
                print('UWAGA tekst szerszy niz pole (%d > %d): %s' % (tw, w, t), file=sys.stderr)
            crop = Image.new('RGB', (w, h), c565(bg))
            cd = ImageDraw.Draw(crop)
            cd.text((tx - x, ty - y + (th - (fo.getmetrics()[0] + fo.getmetrics()[1])) // 2), t, font=fo, fill=c565(fg))
            img.paste(crop, (x, y))
        else:
            raise SystemExit('nieznana komenda: ' + line)
    img.save(out)
    return n


if __name__ == '__main__':
    d = sys.argv[1]
    for fn in sorted(os.listdir(d)):
        if fn.endswith('.cmds') and not fn.startswith('inc'):
            n = render(open(os.path.join(d, fn), encoding='utf-8'), os.path.join(d, fn[:-5] + '.png'))
            size = os.path.getsize(os.path.join(d, fn))
            print('%-34s %4d komend, %6d B (%.0f ms przy 921600, %.0f ms przy 115200)' % (
                fn, n, size, (size + 3 * n) * 10 / 921600 * 1000, (size + 3 * n) * 10 / 115200 * 1000))
    for fn in ('inc.cmds', 'inc2.cmds'):
        p = os.path.join(d, fn)
        if os.path.exists(p):
            lines = open(p, encoding='utf-8').read().splitlines()
            print('%s: %d komend, %d B' % (fn, len(lines), sum(len(l) + 3 for l in lines)))
