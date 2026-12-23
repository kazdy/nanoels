#!/usr/bin/env python3
"""Rysuje komendy Nextion (fill, line, cirs, xstr) do PNG 800x480 prawdziwa czcionka HMI (kw/docs/fonts) i liczy bajty.
Znaki stoja co pelny piksel, jak w czcionkach ZI. Napis szerszy albo wyzszy niz jego pole to blad (kod wyjscia 1).
render.py KATALOG            wszystkie ekrany z list.txt
render.py KATALOG arkusz.png arkusz z miniaturami (przeglad)"""
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../docs/fonts/RobotoCondensed-Medium.ttf')
FH = [26, 34, 46, 68, 92]            # S M L XL XXL, jak w kw_ui.cpp i nextion-hmi.md
EM = [222, 290, 393, 580, 785]       # em w 0,1 px (wysokosc / 1,172)
_fonts, _adv = {}, {}
bad = []


def font(f):
    if f not in _fonts:
        _fonts[f] = ImageFont.truetype(FONT, EM[f] / 10)
    return _fonts[f]


def adv(f, ch):
    if (f, ch) not in _adv:
        _adv[f, ch] = max(1, int(ImageFont.truetype(FONT, 1000).getlength(ch) * EM[f] / 10000 + 0.5))
    return _adv[f, ch]


def c565(v):
    v = int(v)
    r, g, b = (v >> 11) & 31, (v >> 5) & 63, v & 31
    return (r * 255 // 31, g * 255 // 63, b * 255 // 31)


XSTR = re.compile(r'^xstr (-?\d+),(-?\d+),(\d+),(\d+),(\d+),(\d+),(\d+),(\d),(\d),(\d),"(.*)"$')


def render(cmds, out, base=None, name=''):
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
            if x < 0 or y < 0 or w < 1 or h < 1 or x + w > 800 or y + h > 480:
                bad.append('%s poza ekranem: %s' % (name, line))
            d.rectangle([x, y, x + w - 1, y + h - 1], fill=c565(c))
        elif line.startswith('line '):
            x, y, x2, y2, c = map(int, line[5:].split(','))
            d.line([x, y, x2, y2], fill=c565(c))
        elif line.startswith('cirs '):
            x, y, r, c = map(int, line[5:].split(','))
            d.ellipse([x - r, y - r, x + r, y + r], fill=c565(c))
        elif line.startswith('xstr '):
            m = XSTR.match(line)
            if not m:
                raise SystemExit('zla komenda: ' + line)
            x, y, w, h, f, fg, bg, xc, yc, sta = map(int, m.groups()[:10])
            t = m.group(11)
            tw, th = sum(adv(f, c) for c in t), FH[f]
            if tw > w or th > h or x < 0 or y < 0 or x + w > 800 or y + h > 480:
                bad.append('%s napis nie miesci sie w polu (%dx%d w %dx%d): %s' % (name, tw, th, w, h, t))
            if re.search(r'null|undefined|nan|\?\?', t.replace('NaN', 'nan')):
                bad.append('%s podejrzany napis: %s' % (name, t))
            crop = img.crop((x, y, x + w, y + h)) if sta == 3 else Image.new('RGB', (w, h), c565(bg))
            cd = ImageDraw.Draw(crop)
            fo = font(f)
            tx = 0 if xc == 0 else ((w - tw) // 2 if xc == 1 else w - tw)
            ty = 0 if yc == 0 else ((h - th) // 2 if yc == 1 else h - th)
            for ch in t:
                cd.text((tx, ty + th * 0.79), ch, font=fo, fill=c565(fg), anchor='ls')
                tx += adv(f, ch)
            img.paste(crop, (x, y))
        else:
            raise SystemExit('nieznana komenda: ' + line)
    if out:
        img.save(out)
    return img, n


def names(d):
    return sorted(set(l + '.cmds' for l in open(os.path.join(d, 'list.txt')).read().split()))


def sheet(d, out, cols=4):
    fs = [f for f in names(d) if not f.startswith('inc')]
    if len(sys.argv) > 3:
        fs = [f for f in fs if re.search(sys.argv[3], f)]
    w, h = 480, 288
    s = Image.new('RGB', (cols * (w + 8), ((len(fs) + cols - 1) // cols) * (h + 26)), (90, 90, 90))
    dd = ImageDraw.Draw(s)
    for i, f in enumerate(fs):
        im, _ = render(open(os.path.join(d, f), encoding='utf-8'), None, name=f)
        x, y = i % cols * (w + 8), i // cols * (h + 26)
        s.paste(im.resize((w, h), Image.LANCZOS), (x + 4, y + 22))
        dd.text((x + 6, y + 1), f[:-5], font=ImageFont.truetype(FONT, 17), fill=(255, 255, 255))
    s.save(out)


def ms(b, baud):
    return b * 10 / baud * 1000


if __name__ == '__main__':
    d = sys.argv[1]
    if len(sys.argv) > 2:
        sheet(d, sys.argv[2])
        sys.exit(0)
    tot = []
    for fn in names(d):
        if not fn.startswith('inc'):
            _, n = render(open(os.path.join(d, fn), encoding='utf-8'), os.path.join(d, fn[:-5] + '.png'), name=fn)
            size = os.path.getsize(os.path.join(d, fn)) + 2 * n        # znak konca wiersza = pierwszy z trzech 0xFF
            tot.append(size)
            print('%-34s %4d komend, %5d B, %4.0f ms przy 115200, %3.0f ms przy 921600' % (fn[:-5], n, size, ms(size, 115200), ms(size, 921600)))
    if tot:
        print('caly ekran: srednio %d B (%.0f / %.0f ms), najwiecej %d B (%.0f / %.0f ms)' % (sum(tot) / len(tot), ms(sum(tot) / len(tot), 115200), ms(sum(tot) / len(tot), 921600), max(tot), ms(max(tot), 115200), ms(max(tot), 921600)))
    for fn in [f for f in names(d) if f.startswith('inc')]:
        lines = open(os.path.join(d, fn), encoding='utf-8').read().splitlines()
        b = sum(len(l.encode()) + 3 for l in lines)
        print('zmiana %-27s %4d komend, %5d B, %4.1f ms przy 115200, %4.1f ms przy 921600' % (fn[4:-5], len(lines), b, ms(b, 115200), ms(b, 921600)))
    for b in bad:
        print('BLAD', b)
    sys.exit(1 if bad else 0)
