// ツール群
import { app, vStyle } from './state.js';
import { makeCanvas, cloneCanvas, pool, alphaBounds, hexToRgb } from './doc.js';
import { snapPoint, snapRect } from './snap.js';
import {
  rectShape, ellipseShape, polygonShape, starShape, lineShape, textShape, pathShape, hitShape, shapeBounds,
  unionBounds, transformShape, nearestOnPath, splitAt, simplifyPoints, textMetrics, buildPath, fontString,
} from './vector.js';

const D = () => app.doc;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- 共通ヘルパ ----------
export function rasterTarget(quiet) {
  const L = D()?.active;
  if (!L) return null;
  if (L.locked) { if (!quiet) app.toast('レイヤーがロックされています'); return null; }
  if (L.type !== 'raster') { if (!quiet) app.toast('ベクターレイヤーには描けません。ラスターレイヤーを選ぶか「レイヤー → ラスタライズ」してください'); return null; }
  return L;
}
export function vectorTarget() {
  const doc = D();
  const L = doc.active;
  if (L && L.type === 'vector' && !L.locked) return L;
  return doc.newVector();
}
export function selectedShapes(doc = D()) {
  const L = doc.active;
  if (!L || L.type !== 'vector') return [];
  return L.shapes.filter(s => doc.selShapes.has(s.id));
}
export function maskFromPath(doc, path, feather = 0, rule = 'nonzero') {
  const c = makeCanvas(doc.w, doc.h), g = c.getContext('2d');
  if (feather > 0) g.filter = `blur(${feather}px)`;
  g.fillStyle = '#fff'; g.fill(path, rule);
  return c;
}
export function maskFromBytes(doc, m) {
  const c = makeCanvas(doc.w, doc.h), g = c.getContext('2d');
  const id = g.createImageData(doc.w, doc.h);
  for (let i = 0; i < m.length; i++) if (m[i]) { const j = i * 4; id.data[j] = id.data[j + 1] = id.data[j + 2] = 255; id.data[j + 3] = m[i]; }
  g.putImageData(id, 0, 0);
  return c;
}
export function combineSelection(doc, mask, mode, label = '選択範囲') {
  const cur = doc.selection;
  if (mode === 'new' || !cur) {
    if (mode === 'sub' || mode === 'intersect') return;
    doc.setSelection(mask);
  } else {
    const c = cloneCanvas(cur), g = c.getContext('2d');
    g.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'sub' ? 'destination-out' : 'destination-in';
    g.drawImage(mask, 0, 0);
    doc.setSelection(alphaBounds(c) ? c : null);
  }
  if (label) app.push(label);
}
function selMode(e, opt) {
  if (e.shiftKey && e.altKey) return 'intersect';
  if (e.shiftKey) return 'add';
  if (e.altKey) return 'sub';
  return opt || 'new';
}

// 塗りつぶし領域 (フラッドフィル)
export function floodMask(img, w, h, sx, sy, tol, contiguous) {
  const d = img.data, m = new Uint8Array(w * h);
  sx = Math.floor(sx); sy = Math.floor(sy);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return m;
  const i0 = (sy * w + sx) * 4, r = d[i0], g = d[i0 + 1], b = d[i0 + 2], a = d[i0 + 3];
  const ok = (i) => { const j = i * 4; return Math.abs(d[j] - r) <= tol && Math.abs(d[j + 1] - g) <= tol && Math.abs(d[j + 2] - b) <= tol && Math.abs(d[j + 3] - a) <= tol; };
  if (!contiguous) { for (let i = 0; i < w * h; i++) if (ok(i)) m[i] = 255; return m; }
  const st = [sx, sy];
  while (st.length) {
    const y = st.pop(), x0 = st.pop();
    let x = x0;
    while (x >= 0 && !m[y * w + x] && ok(y * w + x)) x--;
    x++;
    let up = false, dn = false;
    for (; x < w && !m[y * w + x] && ok(y * w + x); x++) {
      m[y * w + x] = 255;
      if (y > 0) { const u = ok((y - 1) * w + x) && !m[(y - 1) * w + x]; if (u && !up) { st.push(x, y - 1); up = true; } else if (!u) up = false; }
      if (y < h - 1) { const v = ok((y + 1) * w + x) && !m[(y + 1) * w + x]; if (v && !dn) { st.push(x, y + 1); dn = true; } else if (!v) dn = false; }
    }
  }
  return m;
}

// ---------- 変形ボックス ----------
const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
export class TransformBox {
  constructor(b, rotateAnywhere = false) {
    this.base = { x: b.x, y: b.y, w: Math.max(b.w, 0.01), h: Math.max(b.h, 0.01) };
    this.t = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0 };
    this.rotateAnywhere = rotateAnywhere;
    this.drag = null;
  }
  get center() { return { x: this.base.x + this.base.w / 2, y: this.base.y + this.base.h / 2 }; }
  matrix(t = this.t) {
    const c = this.center;
    return new DOMMatrix().translate(c.x + t.tx, c.y + t.ty).rotate(t.rot * 180 / Math.PI).scale(t.sx, t.sy).translate(-c.x, -c.y);
  }
  handlePos(hx, hy) { const c = this.center; return this.matrix().transformPoint({ x: c.x + hx * this.base.w / 2, y: c.y + hy * this.base.h / 2 }); }
  hit(p) {
    const tol = app.pxTol(7);
    for (const [hx, hy] of HANDLES) if (dist(this.handlePos(hx, hy), p) <= tol) return { kind: 'scale', hx, hy };
    const q = this.matrix().inverse().transformPoint(p), b = this.base;
    if (q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h) return { kind: 'move' };
    if (this.rotateAnywhere) return { kind: 'rotate' };
    for (const [hx, hy] of HANDLES) if (hx && hy && dist(this.handlePos(hx, hy), p) <= tol * 3.5) return { kind: 'rotate' };
    return null;
  }
  cursorFor(h) {
    if (!h) return null;
    if (h.kind === 'move') return 'move';
    if (h.kind === 'rotate') return 'alias';
    const a = (Math.atan2(h.hy, h.hx) + this.t.rot) * 180 / Math.PI;
    const k = ((Math.round(a / 45) % 4) + 4) % 4;
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
  }
  begin(h, p) { this.drag = { h, p0: p, t0: { ...this.t } }; }
  update(p, e) {
    const { h, p0, t0 } = this.drag, t = this.t, b = this.base, c = this.center;
    if (h.kind === 'move') {
      let dx = p.x - p0.x, dy = p.y - p0.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      t.tx = t0.tx + dx; t.ty = t0.ty + dy;
      // 端・中心を、ガイドや他の図形・ドキュメントの端にそろえる
      const s = snapRect(this.bounds(), e);
      if (!e.shiftKey || dx) t.tx += s.dx;
      if (!e.shiftKey || dy) t.ty += s.dy;
    } else if (h.kind === 'rotate') {
      const C = { x: c.x + t0.tx, y: c.y + t0.ty };
      let a = t0.rot + Math.atan2(p.y - C.y, p.x - C.x) - Math.atan2(p0.y - C.y, p0.x - C.x);
      if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      t.rot = a;
    } else {
      if (!t0.rot) p = snapPoint(p, e);
      const C = { x: c.x + t0.tx, y: c.y + t0.ty }, R = t0.rot;
      const vx = p.x - C.x, vy = p.y - C.y, cs = Math.cos(-R), sn = Math.sin(-R);
      const q = { x: vx * cs - vy * sn, y: vx * sn + vy * cs };
      const alt = e.altKey;
      const a = { x: alt ? 0 : -h.hx * b.w * t0.sx / 2, y: alt ? 0 : -h.hy * b.h * t0.sy / 2 };
      let sx = t0.sx, sy = t0.sy;
      if (h.hx) sx = (q.x - a.x) / (h.hx * b.w * (alt ? 0.5 : 1));
      if (h.hy) sy = (q.y - a.y) / (h.hy * b.h * (alt ? 0.5 : 1));
      if (e.shiftKey && h.hx && h.hy) {
        const kx = sx / t0.sx, ky = sy / t0.sy, k = Math.abs(kx) > Math.abs(ky) ? kx : ky;
        sx = t0.sx * k; sy = t0.sy * k;
      }
      const cl = {
        x: alt || !h.hx ? 0 : a.x + h.hx * b.w * sx / 2,
        y: alt || !h.hy ? 0 : a.y + h.hy * b.h * sy / 2,
      };
      const cR = Math.cos(R), sR = Math.sin(R);
      t.sx = sx; t.sy = sy;
      t.tx = t0.tx + cl.x * cR - cl.y * sR;
      t.ty = t0.ty + cl.x * sR + cl.y * cR;
    }
  }
  end() { this.drag = null; }
  // 変形後の外接矩形
  bounds() {
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => this.handlePos(x, y));
    const xs = P.map(q => q.x), ys = P.map(q => q.y), x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  draw(g) {
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => app.toScreen(this.handlePos(x, y)));
    g.save();
    g.strokeStyle = '#2f8cff'; g.lineWidth = 1;
    g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)); g.closePath(); g.stroke();
    g.fillStyle = '#fff';
    for (const [hx, hy] of HANDLES) { const q = app.toScreen(this.handlePos(hx, hy)); g.fillRect(q.x - 4, q.y - 4, 8, 8); g.strokeRect(q.x - 4, q.y - 4, 8, 8); }
    g.restore();
  }
}

// ---------- ラスター浮動選択（移動・自由変形） ----------
export class RasterFloat {
  constructor(doc, L) {
    this.doc = doc; this.L = L;
    const sel = doc.selection;
    const b = sel ? doc.selBounds : alphaBounds(L.canvas);
    this.empty = !b;
    this.b = b || { x: 0, y: 0, w: doc.w, h: doc.h };
    this.float = makeCanvas(this.b.w, this.b.h);
    const fg = this.float.getContext('2d');
    fg.drawImage(L.canvas, -this.b.x, -this.b.y);
    this.base = cloneCanvas(L.canvas);
    const bg = this.base.getContext('2d');
    if (sel) {
      fg.globalCompositeOperation = 'destination-in'; fg.drawImage(sel, -this.b.x, -this.b.y);
      bg.globalCompositeOperation = 'destination-out'; bg.drawImage(sel, 0, 0);
    } else bg.clearRect(0, 0, doc.w, doc.h);
    this.sel = sel;
    this.box = new TransformBox(this.b, true);
    doc.livePreview = (layer) => layer === this.L ? this.render(pool(2, doc.w, doc.h)) : null;
    doc.compDirty = true;
  }
  render(c) {
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    g.drawImage(this.base, 0, 0);
    g.setTransform(this.box.matrix());
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.float, this.b.x, this.b.y);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return c;
  }
  commit(label = '自由変形') {
    const doc = this.doc;
    const result = this.render(makeCanvas(doc.w, doc.h));
    const g = this.L.ctx();
    g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(result, 0, 0); g.restore();
    if (this.sel) {
      const s = makeCanvas(doc.w, doc.h), sg = s.getContext('2d');
      sg.setTransform(this.box.matrix()); sg.drawImage(this.sel, 0, 0);
      doc.setSelection(s);
    }
    doc.livePreview = null; doc.markDirty();
    app.float = null;
    app.push(label);
  }
  cancel() { this.doc.livePreview = null; this.doc.compDirty = true; app.float = null; app.requestRender(); }
  down(p, e) {
    const h = this.box.hit(p);
    if (h) this.box.begin(h, p);
  }
  move(p, e) { if (this.box.drag) { this.box.update(p, e); this.doc.compDirty = true; } }
  up() { this.box.end(); }
  cursor(p) { return this.box.cursorFor(this.box.hit(p)); }
  overlay(g) { this.box.draw(g); }
}

export function startFreeTransform() {
  const doc = D();
  if (!doc) return;
  if (app.float) return;
  const L = doc.active;
  if (L?.type === 'vector') {
    if (!doc.selShapes.size) L.shapes.forEach(s => doc.selShapes.add(s.id));
    app.setTool('select');
    return;
  }
  if (!rasterTarget()) return;
  app.float = new RasterFloat(doc, L);
  if (app.float.empty && !doc.selection) { app.float.cancel(); app.toast('レイヤーが空です'); return; }
  app.requestRender();
}

// ---------- ブラシ系ストローク ----------
function makeDab(size, hardness, color) {
  const r = Math.max(0.5, size / 2), d = Math.ceil(r * 2) + 2, c = makeCanvas(d, d), g = c.getContext('2d');
  const [R, G, B] = hexToRgb(color);
  const grd = g.createRadialGradient(d / 2, d / 2, Math.min(r * hardness, r - 0.01), d / 2, d / 2, r);
  grd.addColorStop(0, `rgba(${R},${G},${B},1)`); grd.addColorStop(1, `rgba(${R},${G},${B},0)`);
  g.fillStyle = grd; g.beginPath(); g.arc(d / 2, d / 2, r, 0, Math.PI * 2); g.fill();
  return c;
}
class Stroke {
  constructor(doc, L, kind, o, color) {
    this.doc = doc; this.L = L; this.kind = kind; this.o = o;
    this.onMask = kind === 'mask';
    this.buf = this.onMask ? null : makeCanvas(doc.w, doc.h);
    this.g = this.onMask ? L.mctx() : this.buf.getContext('2d');
    if (this.onMask) {
      const [r, g, b] = hexToRgb(color);
      this.maskErase = (r + g + b) / 3 < 128;
      this.g.globalCompositeOperation = this.maskErase ? 'destination-out' : 'source-over';
      this.g.globalAlpha = o.opacity;
    }
    this.dab = makeDab(o.size, kind === 'clone' || this.onMask ? (o.hardness ?? 0.8) : o.hardness, this.onMask || kind === 'clone' ? '#ffffff' : (kind === 'eraser' ? '#000000' : color));
    this.last = null;
    this.spacing = Math.max(0.5, o.size * 0.08);
    if (kind === 'clone') { this.src = cloneCanvas(L.canvas); this.tmp = makeCanvas(this.dab.width, this.dab.height); }
    if (!this.onMask) doc.livePreview = (layer, r) => layer === this.L ? this.preview(r) : null;
  }
  stamp(x, y, pr) {
    const s = this.o.pressure ? Math.max(0.05, pr) : 1, d = this.dab.width * s;
    if (this.kind === 'clone') {
      const t = this.tmp, tg = t.getContext('2d'), D0 = this.dab.width;
      tg.globalCompositeOperation = 'copy';
      tg.drawImage(this.src, -(x + this.off.x - D0 / 2), -(y + this.off.y - D0 / 2));
      tg.globalCompositeOperation = 'destination-in'; tg.drawImage(this.dab, 0, 0);
      this.g.drawImage(t, x - d / 2, y - d / 2, d, d);
    } else this.g.drawImage(this.dab, x - d / 2, y - d / 2, d, d);
    this.doc.addDirty({ x: x - d / 2 - 1, y: y - d / 2 - 1, w: d + 2, h: d + 2 });
  }
  to(x, y, pr = 1) {
    if (!this.last) { this.stamp(x, y, pr); this.last = { x, y, pr, rest: 0 }; return; }
    const L = this.last, dd = Math.hypot(x - L.x, y - L.y);
    let t = this.spacing - L.rest;
    while (t <= dd) {
      const k = t / dd;
      this.stamp(L.x + (x - L.x) * k, L.y + (y - L.y) * k, L.pr + (pr - L.pr) * k);
      t += this.spacing;
    }
    this.last = { x, y, pr, rest: dd - (t - this.spacing) };
  }
  // r: 更新範囲（null なら全体）
  maskedBuf(r) {
    if (!this.doc.selection) return this.buf;
    const m = pool(3, this.doc.w, this.doc.h), g = m.getContext('2d');
    g.save();
    if (r) { g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); }
    g.globalCompositeOperation = 'copy'; g.drawImage(this.buf, 0, 0);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(this.doc.selection, 0, 0);
    g.restore();
    return m;
  }
  preview(r) {
    if (!this.P) { this.P = cloneCanvas(this.L.canvas); r = null; }
    const g = this.P.getContext('2d');
    g.save();
    if (r) { g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); }
    g.globalCompositeOperation = 'copy'; g.drawImage(this.L.canvas, 0, 0);
    g.globalAlpha = this.o.opacity;
    g.globalCompositeOperation = this.kind === 'eraser' ? 'destination-out' : 'source-over';
    g.drawImage(this.maskedBuf(r), 0, 0);
    g.restore();
    return this.P;
  }
  commit() {
    if (this.onMask) { this.g.globalCompositeOperation = 'source-over'; this.g.globalAlpha = 1; return; }
    const src = this.maskedBuf(null);
    const g = this.L.ctx();
    g.save(); g.globalAlpha = this.o.opacity;
    g.globalCompositeOperation = this.kind === 'eraser' ? 'destination-out' : 'source-over';
    g.drawImage(src, 0, 0); g.restore();
    this.doc.livePreview = null;
  }
}

function brushTool(id, name, key, kind, icon) {
  return {
    id, name, key, icon, cursor: 'crosshair',
    options: [
      { k: 'size', label: 'サイズ', type: 'range', min: 1, max: 500, step: 1, value: kind === 'eraser' ? 40 : 20 },
      { k: 'hardness', label: '硬さ', type: 'range', min: 0, max: 1, step: 0.01, value: 0.8 },
      { k: 'opacity', label: '不透明度', type: 'range', min: 0.01, max: 1, step: 0.01, value: 1 },
      { k: 'pressure', label: '筆圧', type: 'check', value: true },
      ...(kind === 'clone' ? [{ k: 'hint', type: 'note', label: 'Alt+クリックでコピー元を指定' }] : []),
    ],
    down(p, e) {
      const doc = D(), o = app.opts[id];
      if (kind === 'clone' && e.altKey) { this.srcPt = p; this.off = null; app.toast('コピー元を設定しました'); return; }
      const L = doc.active;
      if (L && L.editMask && L.mask && kind !== 'clone') {
        this.st = new Stroke(doc, L, 'mask', o, kind === 'eraser' ? app.bg : app.fg);
      } else {
        if (!rasterTarget()) return;
        if (kind === 'clone') {
          if (!this.srcPt) { app.toast('先に Alt+クリックでコピー元を指定してください'); return; }
          if (!this.off) this.off = { x: this.srcPt.x - p.x, y: this.srcPt.y - p.y };
        }
        this.st = new Stroke(doc, L, kind, o, app.fg);
        if (kind === 'clone') this.st.off = this.off;
      }
      this.st.to(p.x, p.y, e.pressure || 0.5);
      doc.compDirty = true;
    },
    move(p, e, down) {
      this.hoverP = p;
      if (!this.st || !down) return;
      let evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; if (!evs.length) evs = [e];
      for (const ce of evs) { const q = app.toDoc(ce); this.st.to(q.x, q.y, ce.pressure || 0.5); }
      D().compDirty = true;
    },
    up() {
      if (!this.st) return;
      this.st.commit(); this.st = null;
      D().markDirty();
      app.push(name);
    },
    abort() { if (this.st) { D().livePreview = null; this.st = null; } },
    overlay(g) {
      if (!this.hoverP) return;
      const q = app.toScreen(this.hoverP), r = app.opts[id].size / 2 * app.doc.view.zoom;
      g.save(); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1;
      g.beginPath(); g.arc(q.x, q.y, Math.max(r, 1), 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(q.x, q.y, Math.max(r, 1) + 1, 0, Math.PI * 2); g.stroke();
      if (kind === 'clone' && this.srcPt && this.st && this.off) {
        const s = app.toScreen({ x: this.hoverP.x + this.off.x, y: this.hoverP.y + this.off.y });
        g.beginPath(); g.moveTo(s.x - 6, s.y); g.lineTo(s.x + 6, s.y); g.moveTo(s.x, s.y - 6); g.lineTo(s.x, s.y + 6); g.stroke();
      }
      g.restore();
    },
  };
}

// ---------- 選択ツール (V) ----------
const selectTool = {
  id: 'select', name: '選択・移動', key: 'V', icon: '➤',
  snapExclude() { return { ids: new Set(app.doc.selShapes) }; },
  options: [{ k: 'hint', type: 'note', label: 'ベクター：クリックで選択／Shiftで追加／ハンドルで拡大縮小・回転　ラスター：ドラッグで移動（選択範囲があればその部分）' }],
  activate() { this.syncBox(); },
  syncBox() {
    const sh = selectedShapes();
    this.box = sh.length ? new TransformBox(unionBounds(sh.map(shapeBounds))) : null;
  },
  hitVector(p) {
    const doc = D(), ai = doc.indexOf(doc.active), tol = app.pxTol(4);
    const activeIsVector = doc.active?.type === 'vector';
    for (let li = doc.layers.length - 1; li >= 0; li--) {
      const L = doc.layers[li];
      if (L.type !== 'vector' || !L.visible || L.locked) continue;
      if (!activeIsVector && li < ai) continue;
      for (let i = L.shapes.length - 1; i >= 0; i--) if (hitShape(L.shapes[i], p.x, p.y, tol)) return { L, s: L.shapes[i] };
    }
    return null;
  },
  down(p, e) {
    const doc = D();
    this.mode = null;
    if (this.box) {
      const h = this.box.hit(p);
      if (h && h.kind !== 'move') return this.beginXform(h, p);
    }
    const hit = this.hitVector(p);
    if (hit) {
      if (hit.L.id !== doc.activeId) { doc.setActive(hit.L.id); }
      if (e.shiftKey) { doc.selShapes.has(hit.s.id) ? doc.selShapes.delete(hit.s.id) : doc.selShapes.add(hit.s.id); }
      else if (!doc.selShapes.has(hit.s.id)) { doc.selShapes.clear(); doc.selShapes.add(hit.s.id); }
      this.syncBox(); app.refresh();
      if (this.box && doc.selShapes.has(hit.s.id)) {
        if (e.altKey) { // Alt+ドラッグで複製
          const L = doc.active, copies = selectedShapes().map(s => ({ ...structuredClone(s), id: s.id + 'c' + Math.random().toString(36).slice(2, 5) }));
          L.shapes.push(...copies); doc.selShapes = new Set(copies.map(s => s.id)); this.syncBox();
        }
        this.beginXform({ kind: 'move' }, p);
      }
      return;
    }
    const L = doc.active;
    if (L && L.type === 'raster') {
      if (!rasterTarget()) return;
      app.float = new RasterFloat(doc, L);
      if (e.altKey) app.float.base = cloneCanvas(L.canvas); // Alt で複製移動
      app.float.box.begin({ kind: 'move' }, p);
      this.mode = 'raster';
      return;
    }
    if (!e.shiftKey) doc.selShapes.clear();
    this.syncBox(); app.refresh();
    this.mode = 'marquee'; this.m0 = p; this.m1 = p;
  },
  beginXform(h, p) {
    this.mode = 'xform';
    this.orig = selectedShapes().map(s => structuredClone(s));
    this.box.begin(h, p);
  },
  move(p, e, down) {
    if (!down) return;
    const doc = D();
    if (this.mode === 'raster' && app.float) { app.float.move(p, e); return; }
    if (this.mode === 'xform') {
      this.box.update(p, e);
      const M = this.box.matrix(), L = doc.active;
      const byId = new Map(this.orig.map(s => [s.id, s]));
      L.shapes = L.shapes.map(s => byId.has(s.id) ? transformShape(byId.get(s.id), M) : s);
      doc.compDirty = true;
    }
    if (this.mode === 'marquee') this.m1 = p;
  },
  up(p) {
    const doc = D();
    if (this.mode === 'raster' && app.float) { app.float.up(); app.float.commit('移動'); }
    if (this.mode === 'xform') {
      this.box.end();
      const t = this.box.t;
      if (t.tx || t.ty || t.sx !== 1 || t.sy !== 1 || t.rot) { doc.markDirty(); app.push('変形'); }
      this.syncBox();
    }
    if (this.mode === 'marquee') {
      const r = { x: Math.min(this.m0.x, this.m1.x), y: Math.min(this.m0.y, this.m1.y), w: Math.abs(this.m1.x - this.m0.x), h: Math.abs(this.m1.y - this.m0.y) };
      const L = doc.active;
      if (L?.type === 'vector' && r.w + r.h > 1) {
        for (const s of L.shapes) {
          const b = shapeBounds(s);
          if (b && b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y) doc.selShapes.add(s.id);
        }
      }
      this.syncBox(); app.refresh();
    }
    this.mode = null;
  },
  cursor(p) {
    if (this.box) { const h = this.box.hit(p); if (h && h.kind !== 'move') return this.box.cursorFor(h); }
    return this.hitVector(p) ? 'move' : 'default';
  },
  overlay(g) {
    const doc = D();
    for (const s of selectedShapes()) outlineShape(g, s);
    if (this.box && selectedShapes().length) this.box.draw(g);
    if (this.mode === 'marquee') {
      const a = app.toScreen(this.m0), b = app.toScreen(this.m1);
      g.save(); g.strokeStyle = '#2f8cff'; g.setLineDash([4, 3]); g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); g.restore();
    }
    void doc;
  },
  onKey(e) {
    const doc = D(), sh = selectedShapes();
    if ((e.key === 'Delete' || e.key === 'Backspace') && sh.length) {
      const L = doc.active; L.shapes = L.shapes.filter(s => !doc.selShapes.has(s.id)); doc.selShapes.clear();
      this.syncBox(); doc.markDirty(); app.push('削除'); return true;
    }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && sh.length) {
      const k = e.shiftKey ? 10 : 1, [dx, dy] = arrows[e.key], M = new DOMMatrix().translate(dx * k, dy * k), L = doc.active;
      L.shapes = L.shapes.map(s => doc.selShapes.has(s.id) ? transformShape(s, M) : s);
      this.syncBox(); doc.markDirty(); app.push('移動'); return true;
    }
    return false;
  },
};

export function outlineShape(g, s, color = '#2f8cff') {
  g.save();
  const v = app.doc.view;
  g.setTransform(v.zoom * app.dpr, 0, 0, v.zoom * app.dpr, v.px * app.dpr, v.py * app.dpr);
  g.lineWidth = 1 / v.zoom; g.strokeStyle = color;
  if (s.type === 'path') g.stroke(buildPath(s));
  else { const m = textMetrics(s); g.translate(s.x, s.y); g.rotate(s.rot || 0); g.strokeRect(0, 0, m.w, m.h); }
  g.restore();
}

// ---------- ダイレクト選択 (A) ----------
function anchorsOf(L) {
  const out = [];
  for (const s of L.shapes) if (s.type === 'path') s.subpaths.forEach((sp, si) => sp.pts.forEach((q, i) => out.push({ s, si, i, q })));
  return out;
}
const akey = (a) => `${a.s.id}:${a.si}:${a.i}`;
const directTool = {
  id: 'direct', name: 'ダイレクト選択', key: 'A', icon: '⌖', snap: true,
  snapExclude() { return { ids: new Set(app.doc.selShapes) }; },
  options: [{ k: 'hint', type: 'note', label: 'アンカー/ハンドルをドラッグ（Altでハンドルを独立）。Deleteでアンカー削除。ドラッグで範囲選択' }],
  sel: new Set(),
  activate() { this.sel = new Set(); },
  findHandle(p) {
    const doc = D(), L = doc.active; if (L?.type !== 'vector') return null;
    const tol = app.pxTol(6);
    for (const a of anchorsOf(L)) {
      if (!this.sel.has(akey(a))) continue;
      const q = a.q;
      if ((q.ix || q.iy) && dist({ x: q.x + q.ix, y: q.y + q.iy }, p) < tol) return { a, which: 'i' };
      if ((q.ox || q.oy) && dist({ x: q.x + q.ox, y: q.y + q.oy }, p) < tol) return { a, which: 'o' };
    }
    return null;
  },
  findAnchor(p) {
    const doc = D(), L = doc.active; if (L?.type !== 'vector') return null;
    const tol = app.pxTol(6);
    for (const a of anchorsOf(L)) if ((doc.selShapes.has(a.s.id)) && dist(a.q, p) < tol) return a;
    return null;
  },
  down(p, e) {
    const doc = D();
    this.p0 = p; this.mode = null;
    const h = this.findHandle(p);
    if (h) { this.mode = 'handle'; this.h = h; return; }
    let a = this.findAnchor(p);
    if (!a) {
      const hit = selectTool.hitVector(p);
      if (hit) {
        if (hit.L.id !== doc.activeId) doc.setActive(hit.L.id);
        if (!e.shiftKey) { doc.selShapes.clear(); this.sel.clear(); }
        doc.selShapes.add(hit.s.id);
        a = this.findAnchor(p);
        app.refresh();
        if (!a) { this.mode = 'moveShape'; this.last = p; return; }
      }
    }
    if (a) {
      const k = akey(a);
      if (e.shiftKey) { this.sel.has(k) ? this.sel.delete(k) : this.sel.add(k); }
      else if (!this.sel.has(k)) { this.sel.clear(); this.sel.add(k); }
      this.mode = 'anchors'; this.last = p;
      return;
    }
    if (!e.shiftKey) { this.sel.clear(); doc.selShapes.clear(); app.refresh(); }
    this.mode = 'marquee'; this.m1 = p;
  },
  move(p, e, down) {
    if (!down) return;
    const doc = D(), L = doc.active;
    if (this.mode === 'handle') {
      const q = this.h.a.q, dx = p.x - q.x, dy = p.y - q.y;
      if (this.h.which === 'i') {
        q.ix = dx; q.iy = dy;
        if (!e.altKey && (q.ox || q.oy)) { const l = Math.hypot(q.ox, q.oy), m = Math.hypot(dx, dy) || 1; q.ox = -dx / m * l; q.oy = -dy / m * l; }
      } else {
        q.ox = dx; q.oy = dy;
        if (!e.altKey && (q.ix || q.iy)) { const l = Math.hypot(q.ix, q.iy), m = Math.hypot(dx, dy) || 1; q.ix = -dx / m * l; q.iy = -dy / m * l; }
      }
      doc.compDirty = true; this.changed = true;
    } else if (this.mode === 'anchors' || this.mode === 'moveShape') {
      const dx = p.x - this.last.x, dy = p.y - this.last.y; this.last = p;
      if (this.mode === 'anchors') {
        for (const a of anchorsOf(L)) if (this.sel.has(akey(a))) { a.q.x += dx; a.q.y += dy; }
      } else {
        const M = new DOMMatrix().translate(dx, dy);
        L.shapes = L.shapes.map(s => doc.selShapes.has(s.id) ? transformShape(s, M) : s);
      }
      doc.compDirty = true; this.changed = true;
    } else if (this.mode === 'marquee') this.m1 = p;
  },
  up() {
    const doc = D(), L = doc.active;
    if (this.mode === 'marquee' && L?.type === 'vector') {
      const x0 = Math.min(this.p0.x, this.m1.x), x1 = Math.max(this.p0.x, this.m1.x), y0 = Math.min(this.p0.y, this.m1.y), y1 = Math.max(this.p0.y, this.m1.y);
      for (const a of anchorsOf(L)) if (a.q.x >= x0 && a.q.x <= x1 && a.q.y >= y0 && a.q.y <= y1) { this.sel.add(akey(a)); doc.selShapes.add(a.s.id); }
      app.refresh();
    }
    if (this.changed) { doc.markDirty(); app.push('パス編集'); this.changed = false; }
    this.mode = null;
  },
  onKey(e) {
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel.size) {
      const doc = D(), L = doc.active;
      for (const s of L.shapes) if (s.type === 'path') s.subpaths.forEach((sp, si) => { sp.pts = sp.pts.filter((q, i) => !this.sel.has(`${s.id}:${si}:${i}`)); });
      L.shapes = L.shapes.filter(s => s.type !== 'path' || s.subpaths.some(sp => sp.pts.length > 1));
      L.shapes.forEach(s => { if (s.type === 'path') s.subpaths = s.subpaths.filter(sp => sp.pts.length > 0); });
      this.sel.clear(); doc.markDirty(); app.push('アンカー削除'); return true;
    }
    return false;
  },
  overlay(g) {
    const doc = D(), L = doc.active; if (L?.type !== 'vector') return;
    for (const s of L.shapes) if (doc.selShapes.has(s.id)) outlineShape(g, s);
    drawAnchors(g, L, doc, this.sel);
    if (this.mode === 'marquee') {
      const a = app.toScreen(this.p0), b = app.toScreen(this.m1);
      g.save(); g.strokeStyle = '#2f8cff'; g.setLineDash([4, 3]); g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); g.restore();
    }
  },
};
function drawAnchors(g, L, doc, sel) {
  g.save(); g.lineWidth = 1; g.strokeStyle = '#2f8cff';
  for (const a of anchorsOf(L)) {
    if (!doc.selShapes.has(a.s.id)) continue;
    const s = app.toScreen(a.q), on = sel && sel.has(akey(a));
    if (on) {
      for (const [hx, hy] of [[a.q.ix, a.q.iy], [a.q.ox, a.q.oy]]) {
        if (!hx && !hy) continue;
        const h = app.toScreen({ x: a.q.x + hx, y: a.q.y + hy });
        g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(h.x, h.y); g.stroke();
        g.beginPath(); g.arc(h.x, h.y, 3.5, 0, Math.PI * 2); g.fillStyle = '#2f8cff'; g.fill();
      }
    }
    g.fillStyle = on ? '#2f8cff' : '#fff';
    g.fillRect(s.x - 3.5, s.y - 3.5, 7, 7); g.strokeRect(s.x - 3.5, s.y - 3.5, 7, 7);
  }
  g.restore();
}

// ---------- ペン (P) ----------
const penTool = {
  id: 'pen', name: 'ペン', key: 'P', icon: '✒', snap: true,
  options: [{ k: 'hint', type: 'note', label: 'クリックで直線、ドラッグで曲線。始点クリックで閉じる／Enterで終了。選択中パス上をクリックでアンカー追加、アンカーをクリックで削除、Alt+クリックで角⇔スムーズ' }],
  cursor: 'crosshair',
  down(p, e) {
    const doc = D();
    if (this.cur) {
      const P = this.cur.subpaths[0].pts;
      if (P.length > 1 && dist(P[0], p) < app.pxTol(8)) { this.cur.subpaths[0].closed = true; this.dragIdx = 0; this.closing = true; doc.compDirty = true; return; }
      P.push({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0 }); this.dragIdx = P.length - 1; doc.compDirty = true;
      return;
    }
    const L0 = doc.active;
    if (L0?.type === 'vector' && doc.selShapes.size) {
      const tol = app.pxTol(6);
      for (const s of L0.shapes) {
        if (!doc.selShapes.has(s.id) || s.type !== 'path') continue;
        for (let si = 0; si < s.subpaths.length; si++) {
          const P = s.subpaths[si].pts;
          const i = P.findIndex(q => dist(q, p) < tol);
          if (i >= 0) {
            const q = P[i];
            if (e.altKey) {
              if (q.ix || q.iy || q.ox || q.oy) { q.ix = q.iy = q.ox = q.oy = 0; }
              else {
                const a = P[(i - 1 + P.length) % P.length], b = P[(i + 1) % P.length];
                const dx = (b.x - a.x) / 6, dy = (b.y - a.y) / 6; q.ix = -dx; q.iy = -dy; q.ox = dx; q.oy = dy;
              }
              doc.markDirty(); app.push('アンカー切替'); return;
            }
            if (P.length > 2) { P.splice(i, 1); doc.markDirty(); app.push('アンカー削除'); return; }
          }
        }
        const n = nearestOnPath(s, p.x, p.y);
        if (n && n.d < tol) { splitAt(s, n.si, n.i, n.t); doc.markDirty(); app.push('アンカー追加'); return; }
      }
    }
    const L = vectorTarget();
    this.cur = pathShape([{ closed: false, pts: [{ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0 }] }], vStyle());
    L.shapes.push(this.cur); this.layer = L;
    doc.selShapes = new Set([this.cur.id]);
    this.dragIdx = 0; doc.compDirty = true; app.refresh();
  },
  move(p, e, down) {
    this.hoverP = p;
    if (down && this.cur && this.dragIdx != null) {
      const q = this.cur.subpaths[0].pts[this.dragIdx];
      const ox = p.x - q.x, oy = p.y - q.y;
      q.ox = ox; q.oy = oy; q.ix = -ox; q.iy = -oy;
      D().compDirty = true;
    }
  },
  up() {
    this.dragIdx = null;
    if (this.closing) { this.closing = false; this.finish(); }
  },
  finish() {
    if (!this.cur) return;
    const doc = D(), s = this.cur;
    this.cur = null;
    if (s.subpaths[0].pts.length < 2) { this.layer.shapes = this.layer.shapes.filter(x => x !== s); doc.compDirty = true; return; }
    doc.markDirty(); app.push('ペンパス');
  },
  abort() { this.cur = null; },
  deactivate() { this.finish(); },
  onKey(e) { if (e.key === 'Enter' || e.key === 'Escape') { this.finish(); return true; } return false; },
  overlay(g) {
    const doc = D(), L = doc.active;
    if (L?.type === 'vector') { for (const s of L.shapes) if (doc.selShapes.has(s.id)) outlineShape(g, s); drawAnchors(g, L, doc, null); }
    if (this.cur && this.hoverP) {
      const P = this.cur.subpaths[0].pts, a = P[P.length - 1];
      const s0 = app.toScreen({ x: a.x, y: a.y }), c1 = app.toScreen({ x: a.x + a.ox, y: a.y + a.oy }), e1 = app.toScreen(this.hoverP);
      g.save(); g.strokeStyle = '#2f8cff'; g.beginPath(); g.moveTo(s0.x, s0.y); g.bezierCurveTo(c1.x, c1.y, e1.x, e1.y, e1.x, e1.y); g.stroke(); g.restore();
    }
  },
};

// ---------- 鉛筆(ベクター) (N) ----------
const vpencilTool = {
  id: 'vpencil', name: '鉛筆（ベクター）', key: 'N', icon: '✎', cursor: 'crosshair',
  options: [
    { k: 'smooth', label: 'なめらかさ', type: 'range', min: 0.5, max: 20, step: 0.5, value: 3 },
    { k: 'close', label: '閉じる', type: 'check', value: false },
  ],
  down(p) { this.pts = [p]; },
  move(p, e, down) { if (down && this.pts) { this.pts.push(p); app.requestRender(); } },
  up() {
    if (!this.pts || this.pts.length < 2) { this.pts = null; return; }
    const o = app.opts.vpencil, L = vectorTarget();
    const st = vStyle();
    const s = simplifyPoints(this.pts, o.smooth, { ...st, fill: o.close ? st.fill : null, stroke: st.stroke || app.fg, sw: app.sw }, o.close);
    L.shapes.push(s); D().selShapes = new Set([s.id]);
    this.pts = null; D().markDirty(); app.push('鉛筆');
  },
  overlay(g) {
    if (!this.pts) return;
    g.save(); g.strokeStyle = '#2f8cff'; g.beginPath();
    this.pts.forEach((q, i) => { const s = app.toScreen(q); i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y); }); g.stroke(); g.restore();
  },
};

// ---------- 図形 (U) ----------
const shapeTool = {
  id: 'shape', name: '図形', key: 'U', icon: '▭', cursor: 'crosshair', snap: true,
  options: [
    { k: 'kind', label: '形', type: 'select', value: 'rect', choices: [['rect', '長方形'], ['rrect', '角丸長方形'], ['ellipse', '楕円'], ['polygon', '多角形'], ['star', 'スター'], ['line', '直線']] },
    { k: 'radius', label: '角丸', type: 'number', min: 0, max: 1000, value: 16 },
    { k: 'sides', label: '辺/頂点', type: 'number', min: 3, max: 64, value: 5 },
    { k: 'inner', label: '内径比', type: 'range', min: 0.1, max: 0.95, step: 0.01, value: 0.5 },
    { k: 'hint', type: 'note', label: 'Shift：正方形/正円・角度固定　Alt：中心から' },
  ],
  build(a, b, e) {
    const o = app.opts.shape, st = vStyle();
    let dx = b.x - a.x, dy = b.y - a.y;
    if (o.kind === 'line') {
      if (e.shiftKey) { const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy); dx = Math.cos(ang) * l; dy = Math.sin(ang) * l; }
      return lineShape(a.x, a.y, a.x + dx, a.y + dy, { ...st, stroke: st.stroke || app.fg });
    }
    if (e.shiftKey) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m; }
    let x = a.x, y = a.y, w = dx, h = dy;
    if (e.altKey) { x = a.x - dx; y = a.y - dy; w = dx * 2; h = dy * 2; }
    if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    const cx = x + w / 2, cy = y + h / 2;
    switch (o.kind) {
      case 'rect': return rectShape(x, y, w, h, 0, st);
      case 'rrect': return rectShape(x, y, w, h, o.radius, st);
      case 'ellipse': return ellipseShape(cx, cy, w / 2, h / 2, st);
      case 'polygon': { const s = polygonShape(0, 0, 1, Math.max(3, o.sides | 0), 0, st); return fitShape(s, x, y, w, h); }
      case 'star': { const s = starShape(0, 0, 1, o.inner, Math.max(3, o.sides | 0), 0, st); return fitShape(s, x, y, w, h); }
    }
  },
  down(p) {
    this.a = p; this.L = vectorTarget(); this.tmp = null;
  },
  move(p, e, down) {
    if (!down || !this.a) return;
    const s = this.build(this.a, p, e);
    if (this.tmp) this.L.shapes = this.L.shapes.filter(x => x !== this.tmp);
    this.tmp = s; this.L.shapes.push(s); D().compDirty = true;
  },
  up(p, e) {
    if (!this.a) return;
    if (!this.tmp) { // クリックのみ → 100px で作成
      const s = this.build(this.a, { x: this.a.x + 100, y: this.a.y + 100 }, e);
      this.L.shapes.push(s); this.tmp = s;
    }
    D().selShapes = new Set([this.tmp.id]);
    this.a = null; this.tmp = null; D().markDirty(); app.push('図形');
  },
};
function fitShape(s, x, y, w, h) {
  const b = shapeBounds({ ...s, stroke: null });
  const M = new DOMMatrix().translate(x, y).scale(w / b.w, h / b.h).translate(-b.x, -b.y);
  return transformShape(s, M);
}

// ---------- テキスト (T) ----------
const textTool = {
  id: 'text', name: '文字', key: 'T', icon: 'T', cursor: 'text', snap: true,
  options: [{ k: 'hint', type: 'note', label: 'クリックで文字入力。既存の文字をクリックで再編集。Esc で確定。フォント等は右の「プロパティ」で' }],
  down(p) {
    const doc = D();
    if (this.editing) { this.commit(); return; }
    let target = null, L = null;
    for (let li = doc.layers.length - 1; li >= 0 && !target; li--) {
      const l = doc.layers[li];
      if (l.type !== 'vector' || !l.visible || l.locked) continue;
      const s = [...l.shapes].reverse().find(s => s.type === 'text' && hitShape(s, p.x, p.y, 0));
      if (s) { target = s; L = l; }
    }
    if (!target) {
      L = vectorTarget();
      target = textShape(p.x, p.y, '', { ...app.font, fill: app.fillOn ? app.fill : app.fg, stroke: app.strokeOn ? app.stroke : null, sw: app.sw });
      L.shapes.push(target); this.isNew = true;
    } else { this.isNew = false; doc.setActive(L.id); }
    doc.selShapes = new Set([target.id]);
    this.edit(L, target);
  },
  edit(L, s) {
    const doc = D();
    this.editing = { L, s };
    doc.hideShapeId = s.id; doc.compDirty = true;
    const ta = document.createElement('textarea');
    ta.className = 'text-editor'; ta.value = s.text; ta.spellcheck = false;
    app.viewportEl.appendChild(ta);
    const place = () => {
      const z = doc.view.zoom, q = app.toScreen({ x: s.x, y: s.y }), m = textMetrics({ ...s, text: ta.value || ' ' });
      Object.assign(ta.style, {
        left: q.x + 'px', top: q.y + 'px', font: fontString(s, z),
        lineHeight: s.lh, color: s.fill || '#000', textAlign: s.align, transform: `rotate(${s.rot || 0}rad)`,
        width: (s.boxW ? s.boxW * z + 4 : Math.max(m.w * z + s.size * z, 40)) + 'px', height: (m.h * z + 8) + 'px',
        letterSpacing: (s.ls || 0) * s.size * z + 'px', whiteSpace: s.boxW ? 'pre-wrap' : 'pre', overflowWrap: s.boxW ? 'anywhere' : 'normal',
      });
    };
    ta.addEventListener('input', () => { s.text = ta.value; place(); });
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); this.commit(); } });
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    place(); this.ta = ta; this.place = place;
    setTimeout(() => ta.focus(), 0);
  },
  commit() {
    if (!this.editing) return;
    const doc = D(), { L, s } = this.editing;
    s.text = this.ta.value; this.ta.remove(); this.ta = null;
    doc.hideShapeId = null;
    this.editing = null;
    if (!s.text.trim()) { L.shapes = L.shapes.filter(x => x !== s); doc.selShapes.clear(); if (!this.isNew) app.push('文字削除'); }
    else app.push(this.isNew ? '文字' : '文字編集');
    doc.markDirty(); app.refresh();
  },
  deactivate() { this.commit(); },
  abort() { if (this.editing) { this.ta.remove(); this.ta = null; D().hideShapeId = null; this.editing = null; } },
  viewChanged() { if (this.place) this.place(); },
};

// ---------- 選択範囲ツール ----------
const marqueeTool = {
  id: 'marquee', name: '選択範囲（長方形/楕円）', key: 'M', icon: '⬚', cursor: 'crosshair', snap: true,
  options: [
    { k: 'shape', label: '形', type: 'select', value: 'rect', choices: [['rect', '長方形'], ['ellipse', '楕円']] },
    { k: 'mode', label: 'モード', type: 'select', value: 'new', choices: [['new', '新規'], ['add', '追加'], ['sub', '削除'], ['intersect', '共通']] },
    { k: 'feather', label: 'ぼかし', type: 'number', min: 0, max: 200, value: 0 },
    { k: 'hint', type: 'note', label: 'Shift：追加 / Alt：削除' },
  ],
  down(p, e) { this.a = p; this.b = p; this.mode = selMode(e, app.opts.marquee.mode); },
  move(p, e, down) { if (down && this.a) this.b = p; },
  up() {
    const doc = D(), o = app.opts.marquee, a = this.a, b = this.b; this.a = null;
    if (!a) return;
    if (Math.abs(b.x - a.x) < 1 && Math.abs(b.y - a.y) < 1) { if (this.mode === 'new' && doc.selection) { doc.setSelection(null); app.push('選択解除'); } return; }
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    const path = new Path2D();
    if (o.shape === 'rect') path.rect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    else path.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    combineSelection(doc, maskFromPath(doc, path, +o.feather), this.mode);
  },
  overlay(g) {
    if (!this.a) return;
    const a = app.toScreen(this.a), b = app.toScreen(this.b);
    g.save(); g.strokeStyle = '#fff'; g.setLineDash([4, 4]);
    g.beginPath();
    if (app.opts.marquee.shape === 'rect') g.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    else g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    g.stroke(); g.strokeStyle = '#000'; g.lineDashOffset = 4; g.stroke(); g.restore();
  },
};
const lassoTool = {
  id: 'lasso', name: 'なげなわ', key: 'L', icon: '◌', cursor: 'crosshair',
  options: [
    { k: 'kind', label: '種類', type: 'select', value: 'free', choices: [['free', 'フリーハンド'], ['poly', '多角形']] },
    { k: 'mode', label: 'モード', type: 'select', value: 'new', choices: [['new', '新規'], ['add', '追加'], ['sub', '削除'], ['intersect', '共通']] },
    { k: 'feather', label: 'ぼかし', type: 'number', min: 0, max: 200, value: 0 },
  ],
  down(p, e) {
    const o = app.opts.lasso;
    if (o.kind === 'poly') {
      if (!this.pts) { this.pts = [p]; this.mode = selMode(e, o.mode); return; }
      if (dist(this.pts[0], p) < app.pxTol(8) || (e.detail >= 2)) { this.close(); return; }
      this.pts.push(p); return;
    }
    this.pts = [p]; this.mode = selMode(e, o.mode);
  },
  move(p, e, down) { this.hoverP = p; if (down && this.pts && app.opts.lasso.kind === 'free') this.pts.push(p); },
  up() { if (app.opts.lasso.kind === 'free' && this.pts) this.close(); },
  close() {
    const pts = this.pts; this.pts = null;
    if (!pts || pts.length < 3) return;
    const path = new Path2D(); pts.forEach((q, i) => i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y)); path.closePath();
    combineSelection(D(), maskFromPath(D(), path, +app.opts.lasso.feather), this.mode);
  },
  onKey(e) { if (e.key === 'Enter' && this.pts) { this.close(); return true; } if (e.key === 'Escape' && this.pts) { this.pts = null; return true; } return false; },
  deactivate() { this.pts = null; },
  overlay(g) {
    if (!this.pts) return;
    g.save(); g.strokeStyle = '#fff'; g.setLineDash([4, 4]); g.beginPath();
    this.pts.forEach((q, i) => { const s = app.toScreen(q); i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y); });
    if (app.opts.lasso.kind === 'poly' && this.hoverP) { const s = app.toScreen(this.hoverP); g.lineTo(s.x, s.y); }
    g.stroke(); g.restore();
  },
};
const wandTool = {
  id: 'wand', name: '自動選択', key: 'W', icon: '✦', cursor: 'crosshair',
  options: [
    { k: 'tol', label: '許容値', type: 'number', min: 0, max: 255, value: 32 },
    { k: 'contig', label: '隣接', type: 'check', value: true },
    { k: 'merged', label: '全レイヤー', type: 'check', value: false },
    { k: 'mode', label: 'モード', type: 'select', value: 'new', choices: [['new', '新規'], ['add', '追加'], ['sub', '削除'], ['intersect', '共通']] },
  ],
  down(p, e) {
    const doc = D(), o = app.opts.wand;
    const src = o.merged || doc.active?.type !== 'raster' ? doc.composite(makeCanvas(doc.w, doc.h)) : doc.active.canvas;
    const img = src.getContext('2d').getImageData(0, 0, doc.w, doc.h);
    const m = floodMask(img, doc.w, doc.h, p.x, p.y, +o.tol, o.contig);
    combineSelection(doc, maskFromBytes(doc, m), selMode(e, o.mode));
  },
};

// AI オブジェクト選択：物をクリック、またはドラッグで囲む（Shift で追加・Alt で削除）
const objselTool = {
  id: 'objsel', name: 'オブジェクト選択（AI）', key: 'W', icon: '◎', cursor: 'crosshair',
  options: [
    { k: 'mode', label: 'モード', type: 'select', value: 'new', choices: [['new', '新規'], ['add', '追加'], ['sub', '削除'], ['intersect', '共通']] },
    { k: 'hint', type: 'note', label: '選びたい物をクリック、またはドラッグで大まかに囲む' },
  ],
  down(p, e) { this.pts = [p]; this.mode = selMode(e, app.opts.objsel.mode); },
  move(p) { if (this.pts) { this.pts.push(p); app.requestRender(); } },
  async up() {
    const pts = this.pts; this.pts = null; app.requestRender();
    if (!pts) return;
    const a = pts[0], far = pts.some(q => Math.hypot(q.x - a.x, q.y - a.y) > app.pxTol(6));
    const { selectObject } = await import('./ai.js');
    await selectObject(D(), far ? [{ mode: 'lasso', pts }] : [{ mode: 'pos', pts: [a] }], this.mode);
  },
  overlay(g) {
    if (!this.pts || this.pts.length < 2) return;
    g.save(); g.setLineDash([5, 4]); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.shadowColor = '#000'; g.shadowBlur = 2;
    g.beginPath(); this.pts.forEach((q, i) => { const s = app.toScreen(q); i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y); }); g.closePath(); g.stroke(); g.restore();
  },
};

// ---------- 塗り・グラデーション ----------
const bucketTool = {
  id: 'bucket', name: '塗りつぶし', key: 'G', icon: '◧', cursor: 'crosshair',
  options: [
    { k: 'tol', label: '許容値', type: 'number', min: 0, max: 255, value: 32 },
    { k: 'contig', label: '隣接', type: 'check', value: true },
    { k: 'merged', label: '全レイヤー', type: 'check', value: false },
    { k: 'opacity', label: '不透明度', type: 'range', min: 0.01, max: 1, step: 0.01, value: 1 },
  ],
  down(p) {
    const doc = D(), o = app.opts.bucket;
    const L0 = doc.active;
    if (L0?.type === 'vector') { // ベクター図形をクリック → 塗りを設定
      const hit = selectTool.hitVector(p);
      if (hit) { hit.s.fill = app.fg; doc.markDirty(); app.push('塗り'); }
      return;
    }
    const L = rasterTarget(); if (!L) return;
    const src = o.merged ? doc.composite(makeCanvas(doc.w, doc.h)) : L.canvas;
    const img = src.getContext('2d').getImageData(0, 0, doc.w, doc.h);
    const m = floodMask(img, doc.w, doc.h, p.x, p.y, +o.tol, o.contig);
    const fillC = maskFromBytes(doc, m), fg = fillC.getContext('2d');
    fg.globalCompositeOperation = 'source-in'; fg.fillStyle = app.fg; fg.fillRect(0, 0, doc.w, doc.h);
    if (doc.selection) { fg.globalCompositeOperation = 'destination-in'; fg.drawImage(doc.selection, 0, 0); }
    const g = L.ctx(); g.save(); g.globalAlpha = +o.opacity; g.drawImage(fillC, 0, 0); g.restore();
    doc.markDirty(); app.push('塗りつぶし');
  },
};
export function gradientCanvas(doc, a, b, o) {
  const c = makeCanvas(doc.w, doc.h), g = c.getContext('2d');
  const grd = o.type === 'radial' ? g.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.max(1, dist(a, b))) : g.createLinearGradient(a.x, a.y, b.x, b.y);
  const [r, gg, bb] = hexToRgb(app.fg);
  grd.addColorStop(0, app.fg);
  grd.addColorStop(1, o.toTransparent ? `rgba(${r},${gg},${bb},0)` : app.bg);
  g.fillStyle = grd; g.fillRect(0, 0, doc.w, doc.h);
  if (doc.selection) { g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.selection, 0, 0); }
  return c;
}
const gradientTool = {
  id: 'gradient', name: 'グラデーション', key: 'G', icon: '▤', cursor: 'crosshair', snap: true,
  options: [
    { k: 'type', label: '形', type: 'select', value: 'linear', choices: [['linear', '線形'], ['radial', '円形']] },
    { k: 'toTransparent', label: '描画色→透明', type: 'check', value: false },
    { k: 'opacity', label: '不透明度', type: 'range', min: 0.01, max: 1, step: 0.01, value: 1 },
  ],
  down(p) {
    if (!rasterTarget()) return;
    this.a = p; this.b = p; const doc = D(), L = doc.active;
    doc.livePreview = (layer) => {
      if (layer !== L || !this.a) return null;
      const t = pool(2, doc.w, doc.h), g = t.getContext('2d');
      g.globalCompositeOperation = 'copy'; g.globalAlpha = 1; g.drawImage(L.canvas, 0, 0);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = +app.opts.gradient.opacity;
      g.drawImage(gradientCanvas(doc, this.a, this.b, app.opts.gradient), 0, 0); g.globalAlpha = 1;
      return t;
    };
  },
  move(p, e, down) {
    if (!down || !this.a) return;
    if (e.shiftKey) { const ang = Math.round(Math.atan2(p.y - this.a.y, p.x - this.a.x) / (Math.PI / 4)) * (Math.PI / 4), l = dist(p, this.a); p = { x: this.a.x + Math.cos(ang) * l, y: this.a.y + Math.sin(ang) * l }; }
    this.b = p; D().compDirty = true;
  },
  up() {
    const doc = D(); if (!this.a) return;
    doc.livePreview = null;
    if (dist(this.a, this.b) > 1) {
      const g = doc.active.ctx(); g.save(); g.globalAlpha = +app.opts.gradient.opacity;
      g.drawImage(gradientCanvas(doc, this.a, this.b, app.opts.gradient), 0, 0); g.restore();
      doc.markDirty(); app.push('グラデーション');
    }
    this.a = null; doc.compDirty = true;
  },
  overlay(g) {
    if (!this.a) return;
    const a = app.toScreen(this.a), b = app.toScreen(this.b);
    g.save(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.restore();
  },
};

// ---------- スポイト ----------
const eyedropTool = {
  id: 'eyedrop', name: 'スポイト', key: 'I', icon: '⊙', cursor: 'crosshair',
  options: [{ k: 'hint', type: 'note', label: 'クリックで描画色、Alt+クリックで背景色。ベクター図形選択中は塗りにも反映' }],
  pick(p, e) {
    const doc = D(); if (doc.compDirty) doc.composite();
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) return;
    const d = doc.comp.getContext('2d').getImageData(x, y, 1, 1).data;
    const hex = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
    if (e.altKey) app.bg = hex; else { app.fg = hex; app.fill = hex; }
    const sh = selectedShapes(); if (sh.length && !e.altKey) { sh.forEach(s => s.fill = hex); doc.markDirty(); }
    app.refresh();
  },
  down(p, e) { this.pick(p, e); },
  move(p, e, down) { if (down) this.pick(p, e); },
  up() { if (selectedShapes().length) app.push('スポイト'); },
};

// ---------- 切り抜き ----------
const cropTool = {
  id: 'crop', name: '切り抜き', key: 'C', icon: '⌗', cursor: 'crosshair', snap: true,
  options: [{ k: 'hint', type: 'note', label: 'ドラッグで範囲を指定し Enter（またはダブルクリック）で確定、Esc で取消' }],
  down(p, e) {
    if (e.detail >= 2 && this.r) { this.apply(); return; }
    this.a = { x: Math.round(p.x), y: Math.round(p.y) }; this.r = null;
  },
  move(p, e, down) {
    if (!down || !this.a) return;
    const b = { x: Math.round(p.x), y: Math.round(p.y) };
    this.r = { x: Math.min(this.a.x, b.x), y: Math.min(this.a.y, b.y), w: Math.abs(b.x - this.a.x), h: Math.abs(b.y - this.a.y) };
  },
  up() { this.a = null; if (this.r && (this.r.w < 2 || this.r.h < 2)) this.r = null; },
  apply() { if (this.r) { app.cropTo(this.r); this.r = null; } },
  onKey(e) { if (e.key === 'Enter' && this.r) { this.apply(); return true; } if (e.key === 'Escape') { this.r = null; return true; } return false; },
  deactivate() { this.r = null; },
  overlay(g) {
    if (!this.r) return;
    const a = app.toScreen(this.r), b = app.toScreen({ x: this.r.x + this.r.w, y: this.r.y + this.r.h });
    g.save(); g.fillStyle = 'rgba(0,0,0,.55)';
    g.beginPath(); g.rect(0, 0, g.canvas.width, g.canvas.height); g.rect(a.x, a.y, b.x - a.x, b.y - a.y); g.fill('evenodd');
    g.strokeStyle = '#fff'; g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    g.strokeStyle = 'rgba(255,255,255,.35)';
    for (let i = 1; i < 3; i++) {
      const x = a.x + (b.x - a.x) * i / 3, y = a.y + (b.y - a.y) * i / 3;
      g.beginPath(); g.moveTo(x, a.y); g.lineTo(x, b.y); g.moveTo(a.x, y); g.lineTo(b.x, y); g.stroke();
    }
    g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.fillText(`${this.r.w} × ${this.r.h}`, a.x + 4, a.y - 6);
    g.restore();
  },
};

// ---------- 手のひら・ズーム ----------
const handTool = { id: 'hand', name: '手のひら', key: 'H', icon: '✋', cursor: 'grab', options: [] };
const zoomTool = {
  id: 'zoom', name: 'ズーム', key: 'Z', icon: '🔍', cursor: 'zoom-in',
  options: [{ k: 'hint', type: 'note', label: 'クリックで拡大、Alt+クリックで縮小' }],
  down(p, e) { app.zoomAt(app.toScreen(p), e.altKey ? 1 / 1.5 : 1.5); },
};

export const TOOL_LIST = [
  selectTool, directTool, marqueeTool, lassoTool, wandTool, objselTool, cropTool, eyedropTool,
  brushTool('brush', 'ブラシ', 'B', 'brush', '🖌'), brushTool('eraser', '消しゴム', 'E', 'eraser', '⌫'),
  brushTool('clone', 'コピースタンプ', 'S', 'clone', '⎘'),
  bucketTool, gradientTool, penTool, vpencilTool, textTool, shapeTool, handTool, zoomTool,
];
for (const t of TOOL_LIST) {
  app.tools[t.id] = t;
  app.opts[t.id] = {};
  for (const o of t.options || []) if (o.k !== 'hint') app.opts[t.id][o.k] = o.value;
}
