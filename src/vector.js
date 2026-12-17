// ベクター図形：データ構造・描画・当たり判定・変形・SVG・paper.js 連携
import paper from 'paper/dist/paper-core.js';
import { cssFamily, familyOf, isBundled, isRegistered, registerFamily } from './fonts.js';

let _sid = 1;
export const shapeId = () => 's' + (_sid++) + '_' + Math.random().toString(36).slice(2, 6);

paper.setup(document.createElement('canvas'));

const K = 0.5522847498;
const pt = (x, y, ix = 0, iy = 0, ox = 0, oy = 0) => ({ x, y, ix, iy, ox, oy });

export function baseStyle(st = {}) {
  return {
    fill: st.fill === undefined ? '#4a90e2' : st.fill,
    stroke: st.stroke === undefined ? null : st.stroke,
    sw: st.sw ?? 2, cap: st.cap || 'round', join: st.join || 'round', dash: st.dash || '',
    opacity: st.opacity ?? 1, rule: st.rule || 'nonzero',
  };
}
export function pathShape(subpaths, st) { return { id: shapeId(), type: 'path', subpaths, ...baseStyle(st) }; }

export function rectShape(x, y, w, h, r, st) {
  if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
  r = Math.min(r || 0, w / 2, h / 2);
  if (r <= 0) return pathShape([{ closed: true, pts: [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)] }], st);
  const k = r * K;
  return pathShape([{
    closed: true, pts: [
      pt(x + r, y, -k, 0, 0, 0), pt(x + w - r, y, 0, 0, k, 0),
      pt(x + w, y + r, 0, -k, 0, 0), pt(x + w, y + h - r, 0, 0, 0, k),
      pt(x + w - r, y + h, k, 0, 0, 0), pt(x + r, y + h, 0, 0, -k, 0),
      pt(x, y + h - r, 0, k, 0, 0), pt(x, y + r, 0, 0, 0, -k),
    ],
  }], st);
}
export function ellipseShape(cx, cy, rx, ry, st) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  const kx = rx * K, ky = ry * K;
  return pathShape([{
    closed: true, pts: [
      pt(cx, cy - ry, -kx, 0, kx, 0), pt(cx + rx, cy, 0, -ky, 0, ky),
      pt(cx, cy + ry, kx, 0, -kx, 0), pt(cx - rx, cy, 0, ky, 0, -ky),
    ],
  }], st);
}
export function polygonShape(cx, cy, r, n, rot, st) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = rot + (i / n) * Math.PI * 2 - Math.PI / 2; pts.push(pt(cx + Math.cos(a) * r, cy + Math.sin(a) * r)); }
  return pathShape([{ closed: true, pts }], st);
}
export function starShape(cx, cy, r1, r2, n, rot, st) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? r2 : r1;
    pts.push(pt(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return pathShape([{ closed: true, pts }], st);
}
export function lineShape(x1, y1, x2, y2, st) {
  return pathShape([{ closed: false, pts: [pt(x1, y1), pt(x2, y2)] }], { ...st, fill: null });
}
export function textShape(x, y, text, st = {}) {
  return {
    id: shapeId(), type: 'text', x, y, text, font: st.font || 'sans-serif', size: st.size || 48,
    weight: st.weight || 'normal', italic: !!st.italic, align: st.align || 'left', lh: 1.2, rot: 0,
    fill: st.fill === undefined ? '#000000' : st.fill, stroke: st.stroke ?? null, sw: st.sw ?? 1,
    cap: 'round', join: 'round', dash: '', opacity: 1,
  };
}

// ---- Path2D ----
export function buildPath(s) {
  const p = new Path2D();
  for (const sp of s.subpaths) {
    const P = sp.pts; if (!P.length) continue;
    p.moveTo(P[0].x, P[0].y);
    for (let i = 1; i < P.length; i++) seg(p, P[i - 1], P[i]);
    if (sp.closed && P.length > 1) { seg(p, P[P.length - 1], P[0]); p.closePath(); }
  }
  return p;
}
function seg(p, a, b) {
  if (!a.ox && !a.oy && !b.ix && !b.iy) p.lineTo(b.x, b.y);
  else p.bezierCurveTo(a.x + a.ox, a.y + a.oy, b.x + b.ix, b.y + b.iy, b.x, b.y);
}

export function fontString(s, scale = 1) {
  return `${s.italic ? 'italic ' : ''}${s.weight} ${s.size * scale}px ${cssFamily(s.font)}`;
}
// 同梱フォントがまだ読み込まれていなければ読み込み、終わったら描き直してもらう
let onFontLoad = null;
export function setFontLoadHook(fn) { onFontLoad = fn; }
const _fontPending = new Set();
function needFont(s) {
  if (typeof document === 'undefined' || !document.fonts) return;
  const fam = familyOf(s.font);
  if (!isBundled(fam)) return;
  const spec = fontString({ ...s, size: 32 }), text = String(s.text || 'A').slice(0, 2000);
  if (isRegistered(fam)) { let ok = true; try { ok = document.fonts.check(spec, text); } catch { /* 判定できない */ } if (ok) return; }
  const key = spec + '|' + text;
  if (_fontPending.has(key)) return;
  _fontPending.add(key);
  registerFamily(fam).then(() => document.fonts.load(spec, text)).catch(() => {}).then(() => { _tm.clear(); onFontLoad?.(); });
}
const _mc = document.createElement('canvas').getContext('2d');
// 行頭に来てはいけない文字・行末に来てはいけない文字（禁則）
const NO_START = '、。，．,.・：；？！?!ー〜～）)」』】〕］]｝}〉》ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々゛゜';
const NO_END = '（(「『【〔［[｛{〈《';
function wrapLine(text, maxW) {
  const out = []; let cur = '', curW = 0;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i], w = _mc.measureText(cur + ch).width;
    if (w <= maxW || !cur) { cur += ch; curW = w; continue; }
    // 英単語の途中なら単語の頭まで戻る
    if (/[A-Za-z0-9]/.test(ch)) {
      const k = cur.search(/[A-Za-z0-9'’\-]+$/);
      if (k > 0) { out.push(cur.slice(0, k).replace(/\s+$/, '')); cur = cur.slice(k) + ch; continue; }
    }
    if (NO_START.includes(ch)) { cur += ch; out.push(cur); cur = ''; continue; } // ぶら下げ
    if (NO_END.includes(cur[cur.length - 1]) && cur.length > 1) { out.push(cur.slice(0, -1)); cur = cur[cur.length - 1] + ch; continue; }
    out.push(cur.replace(/\s+$/, '')); cur = ch === ' ' ? '' : ch;
  }
  out.push(cur);
  return out;
}
const _tm = new Map();
export function textMetrics(s) {
  const key = `${fontString(s)}|${s.ls || 0}|${s.boxW || 0}|${s.lh}|${s.text}`;
  const hit = _tm.get(key); if (hit) return hit;
  needFont(s);
  _mc.font = fontString(s);
  _mc.letterSpacing = (s.ls || 0) * s.size + 'px';
  let lines = String(s.text).split('\n');
  if (s.boxW > 0) lines = lines.flatMap(l => wrapLine(l, s.boxW));
  let w = 0;
  for (const l of lines) w = Math.max(w, _mc.measureText(l || ' ').width);
  if (s.boxW > 0) w = s.boxW;
  const m = _mc.measureText('Mgあ');
  const asc = m.fontBoundingBoxAscent ?? s.size * 0.8;
  _mc.letterSpacing = '0px';
  const r = { lines, w, h: lines.length * s.size * s.lh, asc, lineH: s.size * s.lh };
  if (_tm.size > 500) _tm.clear();
  _tm.set(key, r);
  return r;
}

function applyStroke(g, s) {
  g.lineWidth = s.sw; g.lineCap = s.cap; g.lineJoin = s.join; g.miterLimit = 10;
  g.setLineDash(s.dash ? s.dash.split(/[ ,]+/).map(Number).filter(n => n >= 0) : []);
  g.strokeStyle = s.stroke;
}

export function drawShape(g, s) {
  g.save();
  g.globalAlpha *= s.opacity ?? 1;
  if (s.type === 'path') {
    const p = buildPath(s);
    if (s.fill) { g.fillStyle = s.fill; g.fill(p, s.rule || 'nonzero'); }
    if (s.stroke && s.sw > 0) { applyStroke(g, s); g.stroke(p); }
  } else if (s.type === 'text') {
    const m = textMetrics(s);
    g.translate(s.x, s.y); g.rotate(s.rot || 0);
    g.font = fontString(s); g.textBaseline = 'alphabetic'; g.textAlign = s.align;
    if (s.ls) g.letterSpacing = s.ls * s.size + 'px';
    const ax = s.align === 'center' ? m.w / 2 : s.align === 'right' ? m.w : 0;
    m.lines.forEach((l, i) => {
      const y = m.asc + i * m.lineH;
      if (s.fill) { g.fillStyle = s.fill; g.fillText(l, ax, y); }
      if (s.stroke && s.sw > 0) { applyStroke(g, s); g.strokeText(l, ax, y); }
    });
  }
  g.restore();
}
export function drawShapes(g, shapes, hideId) { for (const s of shapes) if (s.id !== hideId) drawShape(g, s); }

// ---- 境界 ----
function cubicAt(a, b, t) {
  const p0x = a.x, p0y = a.y, p1x = a.x + a.ox, p1y = a.y + a.oy, p2x = b.x + b.ix, p2y = b.y + b.iy, p3x = b.x, p3y = b.y;
  const u = 1 - t;
  return {
    x: u * u * u * p0x + 3 * u * u * t * p1x + 3 * u * t * t * p2x + t * t * t * p3x,
    y: u * u * u * p0y + 3 * u * u * t * p1y + 3 * u * t * t * p2y + t * t * t * p3y,
  };
}
export function textCorners(s) {
  const m = textMetrics(s);
  const c = Math.cos(s.rot || 0), n = Math.sin(s.rot || 0);
  return [[0, 0], [m.w, 0], [m.w, m.h], [0, m.h]].map(([x, y]) => ({ x: s.x + x * c - y * n, y: s.y + x * n + y * c }));
}
export function shapeBounds(s) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p) => { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; };
  if (s.type === 'text') textCorners(s).forEach(add);
  else for (const sp of s.subpaths) {
    const P = sp.pts;
    P.forEach(add);
    const n = sp.closed ? P.length : P.length - 1;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      if (a.ox || a.oy || b.ix || b.iy) for (let t = 1; t < 16; t++) add(cubicAt(a, b, t / 16));
    }
  }
  if (x1 < x0) return null;
  const pad = s.stroke ? s.sw / 2 : 0;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}
export function unionBounds(list) {
  let r = null;
  for (const b of list) {
    if (!b) continue;
    if (!r) r = { ...b };
    else { const x1 = Math.max(r.x + r.w, b.x + b.w), y1 = Math.max(r.y + r.h, b.y + b.h); r.x = Math.min(r.x, b.x); r.y = Math.min(r.y, b.y); r.w = x1 - r.x; r.h = y1 - r.y; }
  }
  return r;
}

// ---- 当たり判定 ----
export function hitShape(s, x, y, tol) {
  if (s.type === 'text') {
    const c = textCorners(s); const p = new Path2D();
    p.moveTo(c[0].x, c[0].y); c.slice(1).forEach(q => p.lineTo(q.x, q.y)); p.closePath();
    return _mc.isPointInPath(p, x, y);
  }
  const p = buildPath(s);
  if (s.fill && _mc.isPointInPath(p, x, y, s.rule || 'nonzero')) return true;
  _mc.save(); _mc.lineWidth = Math.max((s.stroke ? s.sw : 0), tol * 2); _mc.lineCap = 'round'; _mc.lineJoin = 'round';
  const r = _mc.isPointInStroke(p, x, y); _mc.restore();
  return r;
}

// ---- 変形 ----
export function transformShape(s, m) {
  const o = structuredClone(s);
  if (s.type === 'text') {
    const p = m.transformPoint({ x: s.x, y: s.y });
    o.x = p.x; o.y = p.y;
    const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    o.size = Math.max(1, s.size * k);
    if (s.boxW) o.boxW = s.boxW * k;
    o.rot = (s.rot || 0) + Math.atan2(m.b, m.a);
    return o;
  }
  for (const sp of o.subpaths) for (const q of sp.pts) {
    const p = m.transformPoint({ x: q.x, y: q.y });
    const ix = m.a * q.ix + m.c * q.iy, iy = m.b * q.ix + m.d * q.iy;
    const ox = m.a * q.ox + m.c * q.oy, oy = m.b * q.ox + m.d * q.oy;
    q.x = p.x; q.y = p.y; q.ix = ix; q.iy = iy; q.ox = ox; q.oy = oy;
  }
  return o;
}

// セグメント上の最近点 (アンカー追加用)
export function nearestOnPath(s, x, y) {
  let best = null;
  s.subpaths.forEach((sp, si) => {
    const P = sp.pts, n = sp.closed ? P.length : P.length - 1;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      for (let k = 0; k <= 40; k++) {
        const t = k / 40, q = cubicAt(a, b, t), d = Math.hypot(q.x - x, q.y - y);
        if (!best || d < best.d) best = { d, si, i, t };
      }
    }
  });
  return best;
}
export function splitAt(s, si, i, t) {
  const sp = s.subpaths[si], P = sp.pts, a = P[i], b = P[(i + 1) % P.length];
  const L = (p, q) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const p0 = a, p1 = { x: a.x + a.ox, y: a.y + a.oy }, p2 = { x: b.x + b.ix, y: b.y + b.iy }, p3 = b;
  const q0 = L(p0, p1), q1 = L(p1, p2), q2 = L(p2, p3), r0 = L(q0, q1), r1 = L(q1, q2), m = L(r0, r1);
  const straight = !a.ox && !a.oy && !b.ix && !b.iy;
  if (!straight) {
    a.ox = q0.x - a.x; a.oy = q0.y - a.y; b.ix = q2.x - b.x; b.iy = q2.y - b.y;
  }
  const np = straight ? pt(m.x, m.y) : pt(m.x, m.y, r0.x - m.x, r0.y - m.y, r1.x - m.x, r1.y - m.y);
  P.splice(i + 1, 0, np);
}

// ---- SVG ----
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n) => +n.toFixed(3);
export function pathD(s) {
  let d = '';
  for (const sp of s.subpaths) {
    const P = sp.pts; if (!P.length) continue;
    d += `M${f(P[0].x)} ${f(P[0].y)}`;
    const segD = (a, b) => (!a.ox && !a.oy && !b.ix && !b.iy) ? `L${f(b.x)} ${f(b.y)}` :
      `C${f(a.x + a.ox)} ${f(a.y + a.oy)} ${f(b.x + b.ix)} ${f(b.y + b.iy)} ${f(b.x)} ${f(b.y)}`;
    for (let i = 1; i < P.length; i++) d += segD(P[i - 1], P[i]);
    if (sp.closed && P.length > 1) d += segD(P[P.length - 1], P[0]) + 'Z';
  }
  return d;
}
function styleAttrs(s) {
  let a = ` fill="${s.fill || 'none'}"`;
  if (s.type === 'path' && s.rule === 'evenodd') a += ' fill-rule="evenodd"';
  if (s.stroke && s.sw > 0) {
    a += ` stroke="${s.stroke}" stroke-width="${f(s.sw)}" stroke-linecap="${s.cap}" stroke-linejoin="${s.join}"`;
    if (s.dash) a += ` stroke-dasharray="${esc(s.dash)}"`;
  }
  if ((s.opacity ?? 1) < 1) a += ` opacity="${f(s.opacity)}"`;
  return a;
}
export function shapeToSVG(s) {
  if (s.type === 'path') return `<path d="${pathD(s)}"${styleAttrs(s)}/>`;
  const m = textMetrics(s);
  const anchor = s.align === 'center' ? 'middle' : s.align === 'right' ? 'end' : 'start';
  const ax = s.align === 'center' ? m.w / 2 : s.align === 'right' ? m.w : 0;
  const tsp = m.lines.map((l, i) => `<tspan x="${f(ax)}" y="${f(m.asc + i * m.lineH)}">${esc(l)}</tspan>`).join('');
  return `<text transform="translate(${f(s.x)} ${f(s.y)}) rotate(${f((s.rot || 0) * 180 / Math.PI)})" font-family="${esc(s.font)}" font-size="${f(s.size)}" font-weight="${s.weight}"${s.italic ? ' font-style="italic"' : ''}${s.ls ? ` letter-spacing="${f(s.ls * s.size)}"` : ''} text-anchor="${anchor}" xml:space="preserve"${styleAttrs(s)}>${tsp}</text>`;
}

// ---- paper.js 連携 ----
export function toPaper(s) {
  const kids = s.subpaths.map(sp => new paper.Path({
    segments: sp.pts.map(p => new paper.Segment(new paper.Point(p.x, p.y), new paper.Point(p.ix, p.iy), new paper.Point(p.ox, p.oy))),
    closed: sp.closed, insert: false,
  }));
  const it = kids.length === 1 ? kids[0] : new paper.CompoundPath({ children: kids, insert: false });
  it.fillRule = s.rule || 'nonzero';
  return it;
}
function paperSubpaths(item) {
  const paths = item instanceof paper.CompoundPath ? item.children : [item];
  return paths.filter(p => p.segments && p.segments.length).map(p => {
    const m = p.globalMatrix;
    return {
      closed: p.closed,
      pts: p.segments.map(sg => {
        const P = m.transform(sg.point);
        const I = m.transform(sg.point.add(sg.handleIn)).subtract(P);
        const O = m.transform(sg.point.add(sg.handleOut)).subtract(P);
        return pt(P.x, P.y, I.x, I.y, O.x, O.y);
      }),
    };
  });
}
export function fromPaper(item, style) { return pathShape(paperSubpaths(item), style); }

export function booleanOp(shapes, op) {
  if (shapes.length < 2) return null;
  let acc = toPaper(shapes[0]);
  for (let i = 1; i < shapes.length; i++) {
    const b = toPaper(shapes[i]);
    if (op === 'subtract') acc = acc.subtract(b, { insert: false });
    else acc = acc[op](b, { insert: false });
  }
  // 前面を背面から引く（前面の図形で型抜き）：先頭(背面)から後続を引く
  return fromPaper(acc, shapes[0]);
}

export function simplifyPoints(points, tol, style, closed) {
  const p = new paper.Path({ segments: points.map(q => new paper.Point(q.x, q.y)), insert: false });
  if (points.length > 2) p.simplify(tol);
  if (closed) p.closed = true;
  return fromPaper(p, style);
}

function colorHex(c) {
  if (!c) return null;
  if (c.type === 'gradient') { const st = c.gradient.stops[0]; return st ? st.color.toCSS(true) : '#000000'; }
  return c.alpha === 0 ? null : c.toCSS(true);
}
export function importSVGString(str) {
  const shapes = [];
  const root = paper.project.importSVG(str, { insert: false, expandShapes: true, applyMatrix: true });
  const walk = (it, op) => {
    if (!it.visible) return;
    const o = op * (it.opacity ?? 1);
    if (it instanceof paper.Path || it instanceof paper.CompoundPath) {
      if (it.clipMask) return;
      const sub = paperSubpaths(it);
      if (!sub.length) return;
      shapes.push(pathShape(sub, {
        fill: colorHex(it.fillColor), stroke: colorHex(it.strokeColor), sw: it.strokeWidth * Math.sqrt(Math.abs(it.globalMatrix.a * it.globalMatrix.d - it.globalMatrix.b * it.globalMatrix.c)) || 1,
        cap: it.strokeCap || 'butt', join: it.strokeJoin || 'miter', dash: (it.dashArray || []).join(' '),
        opacity: o, rule: it.fillRule || 'nonzero',
      }));
    } else if (it instanceof paper.PointText) {
      const m = it.globalMatrix, P = m.transform(it.point);
      const sc = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
      const s = textShape(0, 0, it.content, {
        font: it.fontFamily || 'sans-serif', size: (it.fontSize || 16) * sc, weight: it.fontWeight || 'normal',
        fill: colorHex(it.fillColor), stroke: colorHex(it.strokeColor), sw: it.strokeWidth,
        align: it.justification || 'left',
      });
      const tm = textMetrics(s);
      s.rot = Math.atan2(m.b, m.a);
      s.x = P.x - Math.sin(-s.rot) * 0 - (s.align === 'center' ? tm.w / 2 : s.align === 'right' ? tm.w : 0) * Math.cos(s.rot) + tm.asc * Math.sin(s.rot);
      s.y = P.y - (s.align === 'center' ? tm.w / 2 : s.align === 'right' ? tm.w : 0) * Math.sin(s.rot) - tm.asc * Math.cos(s.rot);
      s.opacity = o;
      shapes.push(s);
    }
    if (it.children && !(it instanceof paper.CompoundPath)) for (const c of it.children) walk(c, o);
  };
  walk(root, 1);
  let w = 0, h = 0;
  const vb = root.view ? null : null; // eslint-disable-line no-unused-vars
  const b = root.bounds; w = Math.ceil(b.right); h = Math.ceil(b.bottom);
  return { shapes, w, h };
}
