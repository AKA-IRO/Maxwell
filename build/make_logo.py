# 使い方: python build/make_logo.py <出力フォルダ>  （PIL が必要。icon.svg / logo.svg / icon-*.png / icon.ico を作る）
# Maxwell ロゴ：二枚の扉（左は閉、右はわずかに開く）と、その間を通る一粒
import sys
from PIL import Image, ImageDraw
INK = (244, 241, 234, 255); BG = (21, 23, 28, 255); DOT = (255, 107, 61, 255)
LEFT = [(13, 12), (29, 12), (29, 52), (13, 52)]
RIGHT = [(35, 12), (49, 16), (49, 48), (35, 52)]
LH = [(25.5, 29.5), (25.5, 35)]
RH = [(45.5, 29.5), (45.5, 34.5)]
DOTC, DOTR = (32, 41), 2.0

def svg(bg, sw, ink, dot):
    pts = lambda P: ' '.join(f'{x},{y}' for x, y in P)
    s = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">']
    if bg: s.append(f'<rect width="64" height="64" rx="14" fill="{bg}"/>')
    s.append(f'<g fill="none" stroke="{ink}" stroke-width="{sw}" stroke-linejoin="round" stroke-linecap="round">')
    s.append(f'<polygon points="{pts(LEFT)}"/><polygon points="{pts(RIGHT)}"/>')
    s.append(f'<line x1="{LH[0][0]}" y1="{LH[0][1]}" x2="{LH[1][0]}" y2="{LH[1][1]}"/><line x1="{RH[0][0]}" y1="{RH[0][1]}" x2="{RH[1][0]}" y2="{RH[1][1]}"/></g>')
    s.append(f'<circle cx="{DOTC[0]}" cy="{DOTC[1]}" r="{DOTR}" fill="{dot}"/></svg>')
    return '\n'.join(s)

def png(size, bg=True, sw=2.6):
    S = 8; k = size * S / 64
    im = Image.new('RGBA', (size * S, size * S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if bg: d.rounded_rectangle([0, 0, size * S - 1, size * S - 1], radius=14 * k, fill=BG)
    w = max(1, round(sw * k)); sc = lambda P: [(x * k, y * k) for x, y in P]
    for P in (LEFT, RIGHT): d.line(sc(P + [P[0], P[1]]), fill=INK, width=w, joint='curve')
    for P in (LH, RH):
        d.line(sc(P), fill=INK, width=w)
        for x, y in sc(P): d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=INK)
    cx, cy = DOTC[0] * k, DOTC[1] * k; r = DOTR * k * (1.25 if size <= 32 else 1)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=DOT)
    return im.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
open(f'{out}/logo.svg', 'w').write(svg(None, 2.6, 'currentColor', '#ff6b3d'))
open(f'{out}/icon.svg', 'w').write(svg('#15171c', 2.6, '#f4f1ea', '#ff6b3d'))
png(512).save(f'{out}/icon-512.png'); png(192).save(f'{out}/icon-192.png'); png(256).save(f'{out}/icon.png')
sizes = [16, 24, 32, 48, 64, 128, 256]
imgs = [png(s, sw=2.6 if s >= 48 else 3.4) for s in sizes]
imgs[-1].save(f'{out}/icon.ico', sizes=[(s, s) for s in sizes], append_images=imgs[:-1])
# プレビュー
pv = Image.new('RGBA', (760, 280), (240, 240, 240, 255)); x = 10
for s in (256, 128, 64, 48, 32, 16):
    im = png(s, sw=2.6 if s >= 48 else 3.4); pv.paste(im, (x, 10), im); x += s + 14
pv.save(f'{out}/preview.png')
