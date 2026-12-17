# Maxwell Line：ロゴの「二枚扉」と同じ、太さの均一な線だけで組んだ幾何学的なオリジナル書体（英数字・記号）
# 骨格（線の中心）を定義し、shapely で線に太さを付けて輪郭にし、fontTools で WOFF にする。
# 使い方: python build/make_font.py public/fonts-original
import math, sys, os
from shapely.geometry import LineString, Point, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely.geometry.polygon import orient
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM, CAP, XH, ASC, DESC = 1000, 700, 470, 720, -220

def arc(cx, cy, rx, a0, a1, ry=None, n=None):
    ry = rx if ry is None else ry
    n = n or max(8, int(abs(a1 - a0) / 6))
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def circ(cx, cy, r, ry=None): return arc(cx, cy, r, 0, 360, ry, 72)
def P(*pts): return list(pts)
def dot(x, y): return [(x, y)]  # 点（丸）

G = {}
# ---- 大文字 ----
G['A'] = [P((0, 0), (280, 700), (560, 0)), P((95, 235), (465, 235))]
G['B'] = [P((0, 0), (0, 700), (260, 700)) + arc(260, 532, 168, 90, -90) + P((0, 364)), P((0, 364), (285, 364)) + arc(285, 182, 182, 90, -90) + P((0, 0))]
G['C'] = [arc(350, 350, 350, 45, 315)]
G['D'] = [P((0, 0), (0, 700), (240, 700)) + arc(240, 350, 350, 90, -90) + P((0, 0))]
G['E'] = [P((500, 700), (0, 700), (0, 0), (500, 0)), P((0, 350), (420, 350))]
G['F'] = [P((500, 700), (0, 700), (0, 0)), P((0, 370), (420, 370))]
G['G'] = [arc(350, 350, 350, 42, 360) + P((400, 350))]
G['H'] = [P((0, 0), (0, 700)), P((540, 0), (540, 700)), P((0, 350), (540, 350))]
G['I'] = [P((0, 0), (0, 700))]
G['J'] = [P((320, 700), (320, 180)) + arc(160, 180, 160, 0, -180)]
G['K'] = [P((0, 0), (0, 700)), P((500, 700), (0, 240)), P((175, 400), (520, 0))]
G['L'] = [P((0, 700), (0, 0), (440, 0))]
G['M'] = [P((0, 0), (0, 700), (330, 110), (660, 700), (660, 0))]
G['N'] = [P((0, 0), (0, 700), (540, 0), (540, 700))]
G['O'] = [circ(350, 350, 350)]
G['P'] = [P((0, 0), (0, 700), (285, 700)) + arc(285, 520, 180, 90, -90) + P((0, 340))]
G['Q'] = [circ(350, 350, 350), P((430, 180), (700, -70))]
G['R'] = [P((0, 0), (0, 700), (285, 700)) + arc(285, 520, 180, 90, -90) + P((0, 340)), P((250, 340), (520, 0))]
G['S'] = [arc(265, 530, 170, 28, 270) + arc(265, 180, 180, 90, -148)]
G['T'] = [P((0, 700), (560, 700)), P((280, 700), (280, 0))]
G['U'] = [P((0, 700), (0, 260)) + arc(270, 260, 270, 180, 360) + P((540, 700))]
G['V'] = [P((0, 700), (280, 0), (560, 700))]
G['W'] = [P((0, 700), (190, 0), (380, 700), (570, 0), (760, 700))]
G['X'] = [P((0, 700), (520, 0)), P((520, 700), (0, 0))]
G['Y'] = [P((0, 700), (270, 340), (540, 700)), P((270, 340), (270, 0))]
G['Z'] = [P((20, 700), (520, 700), (0, 0), (520, 0))]
# ---- 小文字（一階建ての a など幾何学的な形） ----
o = lambda cx=235: circ(cx, 235, 235)
G['a'] = [o(), P((470, 470), (470, 0))]
G['b'] = [P((0, 720), (0, 0)), o()]
G['c'] = [arc(235, 235, 235, 48, 312)]
G['d'] = [o(), P((470, 720), (470, 0))]
G['e'] = [P((0, 235), (470, 235)) + arc(235, 235, 235, 0, 318)]
G['f'] = [P((110, 0), (110, 560)) + arc(250, 560, 140, 180, 40), P((0, 470), (300, 470))]
G['g'] = [o(), P((470, 470), (470, -20)) + arc(255, -20, 215, 0, -160)]
G['h'] = [P((0, 720), (0, 0)), P((0, 260)) + arc(225, 260, 225, 180, 0) + P((450, 0))]
G['i'] = [P((0, 0), (0, 470)), dot(0, 640)]
G['j'] = [P((150, 470), (150, -60)) + arc(0, -60, 150, 0, -160), dot(150, 640)]
G['k'] = [P((0, 720), (0, 0)), P((400, 470), (0, 170)), P((135, 270), (420, 0))]
G['l'] = [P((0, 720), (0, 0))]
G['m'] = [P((0, 470), (0, 0)), P((0, 280)) + arc(190, 280, 190, 180, 0) + P((380, 0)), P((380, 280)) + arc(570, 280, 190, 180, 0) + P((760, 0))]
G['n'] = [P((0, 470), (0, 0)), P((0, 260)) + arc(225, 260, 225, 180, 0) + P((450, 0))]
G['o'] = [o()]
G['p'] = [P((0, 470), (0, -220)), o()]
G['q'] = [o(), P((470, 470), (470, -220))]
G['r'] = [P((0, 470), (0, 0)), P((0, 250)) + arc(230, 250, 230, 180, 75)]
G['s'] = [arc(195, 355, 118, 30, 270) + arc(195, 120, 117, 90, -148)]
G['t'] = [P((120, 640), (120, 0)), P((0, 470), (270, 470))]
G['u'] = [P((0, 470), (0, 210)) + arc(225, 210, 225, 180, 360) + P((450, 470)), P((450, 470), (450, 0))]
G['v'] = [P((0, 470), (230, 0), (460, 470))]
G['w'] = [P((0, 470), (160, 0), (330, 470), (500, 0), (660, 470))]
G['x'] = [P((0, 470), (430, 0)), P((430, 470), (0, 0))]
G['y'] = [P((0, 470), (230, 0)), P((460, 470), (140, -220))]
G['z'] = [P((10, 470), (420, 470), (0, 0), (420, 0))]
# ---- 数字 ----
G['0'] = [circ(260, 350, 260, 350)]
G['1'] = [P((40, 560), (210, 700), (210, 0))]
G['2'] = [arc(250, 470, 230, 158, -36) + P((0, 0), (500, 0))]
G['3'] = [arc(240, 530, 170, 155, -90) + arc(240, 180, 180, 90, -158)]
G['4'] = [P((380, 0), (380, 700), (0, 200), (520, 200))]
G['5'] = [P((460, 700), (90, 700), (65, 395)) + arc(265, 220, 240, 140, -150)]
G['6'] = [P((370, 700), (55, 320)), circ(250, 225, 225)]
G['7'] = [P((0, 700), (500, 700), (150, 0))]
G['8'] = [circ(250, 535, 165), circ(250, 185, 185)]
G['9'] = [circ(250, 475, 225), P((445, 380), (130, 0))]
# ---- 記号 ----
G['.'] = [dot(0, 0)]
G[','] = [P((40, 0), (0, -120))]
G[':'] = [dot(0, 0), dot(0, 400)]
G[';'] = [P((40, 0), (0, -120)), dot(40, 400)]
G['!'] = [P((0, 700), (0, 200)), dot(0, 0)]
G['?'] = [arc(200, 530, 170, 165, -70) + P((200, 200)), dot(200, 0)]
G['-'] = [P((0, 300), (300, 300))]
G['_'] = [P((0, -110), (500, -110))]
G['/'] = [P((0, -120), (380, 760))]
G['\\'] = [P((0, 760), (380, -120))]
G['('] = [arc(330, 320, 330, 125, 235, 480)]
G[')'] = [arc(-130, 320, 330, 55, -55, 480)]
G['['] = [P((200, 760), (0, 760), (0, -120), (200, -120))]
G[']'] = [P((0, 760), (200, 760), (200, -120), (0, -120))]
G["'"] = [P((0, 700), (0, 520))]
G['"'] = [P((0, 700), (0, 520)), P((150, 700), (150, 520))]
G['+'] = [P((0, 300), (440, 300)), P((220, 80), (220, 520))]
G['='] = [P((0, 400), (440, 400)), P((0, 200), (440, 200))]
G['*'] = [P((180, 700), (180, 420)), P((50, 640), (310, 480)), P((50, 480), (310, 640))]
G['#'] = [P((150, 0), (230, 700)), P((380, 0), (460, 700)), P((40, 470), (560, 470)), P((20, 230), (540, 230))]
G['%'] = [circ(120, 580, 120), circ(520, 120, 120), P((560, 700), (80, 0))]
G['&'] = [P((560, 0), (130, 470)) + arc(240, 580, 140, 210, -40) + P((90, 230)) + arc(250, 210, 210, 150, 300) + P((560, 300))]
G['@'] = [arc(400, 300, 400, -20, 340, 400), circ(400, 300, 170), P((570, 470), (570, 200)) + arc(680, 200, 110, 180, 340)]
G['<'] = [P((440, 560), (0, 300), (440, 40))]
G['>'] = [P((0, 560), (440, 300), (0, 40))]
G['~'] = [arc(110, 300, 110, 180, 0, 90) + arc(330, 300, 110, 180, 360, 90)]
G['$'] = [arc(265, 530, 170, 28, 270) + arc(265, 180, 180, 90, -148), P((265, 790), (265, -90))]
G['|'] = [P((0, 760), (0, -120))]
G['^'] = [P((0, 450), (200, 700), (400, 450))]
G['`'] = [P((0, 720), (120, 600))]
G['{'] = [P((240, 760)) + arc(240, 640, 120, 90, 180) + P((120, 400), (0, 320), (120, 240)) + arc(240, 0, 120, 180, 270)]
G['}'] = [P((0, 760)) + arc(0, 640, 120, 90, 0) + P((120, 400), (240, 320), (120, 240)) + arc(0, 0, 120, 0, -90)]
G['·'] = [dot(0, 300)]   # ・（中黒）
G['’'] = [P((40, 700), (0, 560))]
G['“'] = [P((40, 560), (0, 700)), P((190, 560), (150, 700))]
G['”'] = [P((40, 700), (0, 560)), P((190, 700), (150, 560))]
G['—'] = [P((0, 300), (800, 300))]
G['–'] = [P((0, 300), (500, 300))]
G['©'] = [circ(380, 350, 380), arc(380, 350, 190, 45, 315)]

SB = 70  # 左右の余白

def outline(strokes, sw):
    geoms = []
    for s in strokes:
        if len(s) == 1: geoms.append(Point(s[0]).buffer(sw * 0.62, 16))
        else: geoms.append(LineString(s).buffer(sw / 2, 16, cap_style=1, join_style=1))
    return unary_union(geoms)

def build(weight, sw, style, path):
    order = ['.notdef', 'space'] + [f'uni{ord(c):04X}' for c in G]
    cmap = {32: 'space'}
    glyphs, metrics = {}, {}
    pen = TTGlyphPen(None)
    # .notdef：二枚扉
    for (x0, x1) in ((60, 260), (300, 500)):
        pen.moveTo((x0, 0)); pen.lineTo((x0, 700)); pen.lineTo((x1, 700)); pen.lineTo((x1, 0)); pen.closePath()
        pen.moveTo((x0 + 40, 40)); pen.lineTo((x1 - 40, 40)); pen.lineTo((x1 - 40, 660)); pen.lineTo((x0 + 40, 660)); pen.closePath()
    glyphs['.notdef'] = pen.glyph(); metrics['.notdef'] = (560, 60)
    glyphs['space'] = TTGlyphPen(None).glyph(); metrics['space'] = (300, 0)
    for c, strokes in G.items():
        name = f'uni{ord(c):04X}'; cmap[ord(c)] = name
        g = outline(strokes, sw)
        minx, miny, maxx, maxy = g.bounds
        dx = SB - minx
        pen = TTGlyphPen(None)
        polys = list(g.geoms) if isinstance(g, MultiPolygon) else [g]
        for poly in polys:
            poly = orient(poly, sign=-1.0)  # TrueType：外側は時計回り
            for ring in [poly.exterior, *poly.interiors]:
                pts = [(round(x + dx), round(y)) for x, y in list(ring.coords)[:-1]]
                clean = [p for i, p in enumerate(pts) if p != pts[i - 1]]
                if len(clean) < 3: continue
                pen.moveTo(clean[0])
                for p in clean[1:]: pen.lineTo(p)
                pen.closePath()
        glyphs[name] = pen.glyph()
        metrics[name] = (round(maxx - minx + SB * 2), SB)
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-260)
    fb.setupNameTable({'familyName': 'Maxwell Line', 'styleName': style, 'copyright': 'Maxwell Line - original typeface for Maxwell (free to use)', 'version': 'Version 1.0'})
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-260, sTypoLineGap=0, usWinAscent=1000, usWinDescent=300, usWeightClass=weight, sxHeight=XH, sCapHeight=CAP, fsType=0)
    fb.setupPost()
    fb.font.flavor = 'woff'
    fb.save(path)

out = sys.argv[1] if len(sys.argv) > 1 else 'public/fonts-original'
os.makedirs(out, exist_ok=True)
for w, sw, st in ((300, 38, 'Light'), (400, 66, 'Regular'), (700, 108, 'Bold')):
    build(w, sw, st, os.path.join(out, f'maxwell-line-{st.lower()}.woff'))
print('Maxwell Line を作りました：', out, len(G), '文字 × 3 太さ')
