// ドキュメント・レイヤー・履歴・合成
import { drawShapes } from './vector.js';

let uid = 1;
export const newId = () => uid++;
export const bumpId = (n) => { if (n >= uid) uid = n + 1; };

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
export function cloneCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
export function ctx2d(c) { return c.getContext('2d', { willReadFrequently: false }); }

export const BLEND_MODES = [
  ['source-over', '通常'], ['multiply', '乗算'], ['screen', 'スクリーン'], ['overlay', 'オーバーレイ'],
  ['darken', '比較(暗)'], ['lighten', '比較(明)'], ['color-dodge', '覆い焼きカラー'], ['color-burn', '焼き込みカラー'],
  ['hard-light', 'ハードライト'], ['soft-light', 'ソフトライト'], ['difference', '差の絶対値'], ['exclusion', '除外'],
  ['hue', '色相'], ['saturation', '彩度'], ['color', 'カラー'], ['luminosity', '輝度'],
];

export class Layer {
  constructor(doc, type, opts = {}) {
    this.id = opts.id ?? newId();
    this.type = type; // 'raster' | 'vector'
    this.name = opts.name || (type === 'vector' ? 'ベクターレイヤー' : 'レイヤー');
    this.visible = opts.visible ?? true;
    this.opacity = opts.opacity ?? 1;
    this.blend = opts.blend || 'source-over';
    this.locked = opts.locked ?? false;
    this.canvas = type === 'raster' ? (opts.canvas || makeCanvas(doc.w, doc.h)) : null;
    this.shapes = type === 'vector' ? (opts.shapes || []) : null;
    this.mask = opts.mask || null;
    this.maskEnabled = opts.maskEnabled ?? true;
    this.editMask = false;
    this.dev = opts.dev || null;     // 写真現像の元画像とパラメータ。描き込むと確定される
    this.frame = opts.frame || null; // 画像フレーム {x,y,w,h,shape,r}
    this._shared = false;
    this._maskShared = false;
  }
  // 書き込み前に必ず呼ぶ（履歴と共有中のキャンバスをコピーオンライト）
  ctx() {
    if (this.dev && !this.keepDev) this.dev = null;
    if (this._shared) { this.canvas = cloneCanvas(this.canvas); this._shared = false; }
    return this.canvas.getContext('2d');
  }
  mctx() {
    if (this._maskShared) { this.mask = cloneCanvas(this.mask); this._maskShared = false; }
    return this.mask.getContext('2d');
  }
}

export class Doc {
  constructor(w, h, name = '名称未設定') {
    this.id = newId();
    this.w = Math.round(w); this.h = Math.round(h);
    this.name = name;
    this.layers = [];
    this.activeId = null;
    this.selection = null; // canvas (alpha = 選択量)。不変として扱う
    this._selPath = null; this._selBounds = undefined;
    this.selShapes = new Set(); // 選択中のベクター図形 id
    this.view = { zoom: 1, px: 0, py: 0, fitted: false };
    this.comp = makeCanvas(this.w, this.h);
    this.compDirty = true;
    this.ver = 0;        // 構造・非アクティブレイヤーの変更で増える（合成キャッシュの鍵）
    this.dirty = null;   // アクティブレイヤーの変更範囲 {x,y,w,h} | 'all'
    this._cache = null;
    this.livePreview = null; // (layer, rect) => canvas | null
    this.history = new History(this);
    this.modified = false;
    this.fileHandle = null;
    this.hideShapeId = null; // テキスト編集中に隠す図形
    this.bookId = null; this.page = 0; // 複数ページ（説明書など）
    this.ppi = 72;      // 解像度（1 インチあたりのピクセル数）。印刷サイズの計算に使う
    this.guides = [];   // ガイド { axis: 'v'|'h', pos }（ドキュメント座標）
  }
  get active() { return this.layers.find(l => l.id === this.activeId) || this.layers[this.layers.length - 1] || null; }
  layerById(id) { return this.layers.find(l => l.id === id); }
  indexOf(layer) { return this.layers.indexOf(layer); }
  addLayer(layer, index) {
    if (index == null) {
      const a = this.active;
      index = a ? this.layers.indexOf(a) + 1 : this.layers.length;
    }
    this.layers.splice(index, 0, layer);
    this.activeId = layer.id;
    this.markDirty();
    return layer;
  }
  newRaster(name) { return this.addLayer(new Layer(this, 'raster', { name: name || `レイヤー ${this.layers.length + 1}` })); }
  newVector(name) { return this.addLayer(new Layer(this, 'vector', { name: name || `ベクター ${this.layers.length + 1}` })); }
  setActive(id) { if (this.activeId !== id) { this.activeId = id; this.selShapes.clear(); this.compDirty = true; } }
  markDirty() { this.compDirty = true; this.modified = true; this.ver++; }
  // アクティブレイヤーだけが r の範囲で変わったとき
  addDirty(r) {
    this.compDirty = true;
    if (this.dirty === 'all') return;
    if (!r) { this.dirty = 'all'; return; }
    if (!this.dirty) this.dirty = { ...r };
    else {
      const d = this.dirty, x1 = Math.max(d.x + d.w, r.x + r.w), y1 = Math.max(d.y + d.h, r.y + r.h);
      d.x = Math.min(d.x, r.x); d.y = Math.min(d.y, r.y); d.w = x1 - d.x; d.h = y1 - d.y;
    }
  }

  // 選択範囲
  setSelection(c) {
    this.selection = c; this._selPath = null; this._selBounds = undefined;
  }
  get selPath() {
    if (!this.selection) return null;
    if (!this._selPath) this._selPath = maskOutline(this.selection);
    return this._selPath;
  }
  get selBounds() {
    if (!this.selection) return null;
    if (this._selBounds === undefined) this._selBounds = alphaBounds(this.selection);
    return this._selBounds;
  }

  // ---- 合成 ----
  drawLayerTo(g, L, r) {
    let src = this.layerImage(L, r);
    if (L.mask && L.maskEnabled) {
      const t = pool(1, this.w, this.h), tg = t.getContext('2d');
      tg.save();
      if (r) { tg.beginPath(); tg.rect(r.x, r.y, r.w, r.h); tg.clip(); }
      tg.globalCompositeOperation = 'copy'; tg.drawImage(src, 0, 0);
      tg.globalCompositeOperation = 'destination-in'; tg.drawImage(L.mask, 0, 0);
      tg.restore();
      src = t;
    }
    g.globalAlpha = L.opacity;
    g.globalCompositeOperation = L.blend;
    if (r) g.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    else g.drawImage(src, 0, 0);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  // target 指定時は書き出し用に全レイヤーを合成。未指定なら表示用（キャッシュ＋変更範囲のみ）
  composite(target, { hideId = null } = {}) {
    if (target) {
      const g = target.getContext('2d');
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, target.width, target.height);
      for (const L of this.layers) if (L.visible && L.id !== hideId) this.drawLayerTo(g, L, null);
      g.restore();
      return target;
    }
    const A = this.active, ai = A ? this.layers.indexOf(A) : this.layers.length;
    const key = `${this.ver}:${A?.id}:${this.w}x${this.h}:${this.layers.length}`;
    let full = false;
    if (!this._cache || this._cache.key !== key) {
      full = true;
      const old = this._cache;
      const reuse = (c) => c && c.width === this.w && c.height === this.h ? c : makeCanvas(this.w, this.h);
      const below = reuse(old?.below), bg = below.getContext('2d');
      bg.clearRect(0, 0, this.w, this.h);
      for (const L of this.layers.slice(0, ai)) if (L.visible) this.drawLayerTo(bg, L, null);
      const aboveL = this.layers.slice(ai + 1).filter(l => l.visible);
      const simple = aboveL.every(l => l.blend === 'source-over');
      let above = null;
      if (simple && aboveL.length) {
        above = reuse(old?.above); const ag = above.getContext('2d'); ag.clearRect(0, 0, this.w, this.h);
        for (const L of aboveL) this.drawLayerTo(ag, L, null);
      }
      this._cache = { key, below, above, aboveL, simple };
    }
    const C = this._cache;
    let r = null;
    if (!full && this.dirty && this.dirty !== 'all') {
      const d = this.dirty;
      const x0 = Math.max(0, Math.floor(d.x) - 2), y0 = Math.max(0, Math.floor(d.y) - 2);
      const x1 = Math.min(this.w, Math.ceil(d.x + d.w) + 2), y1 = Math.min(this.h, Math.ceil(d.y + d.h) + 2);
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    this.dirty = null;
    this.compDirty = false;
    if (r && (r.w <= 0 || r.h <= 0)) return this.comp;
    if (this.comp.width !== this.w || this.comp.height !== this.h) this.comp = makeCanvas(this.w, this.h);
    const g = this.comp.getContext('2d');
    if (r) { g.clearRect(r.x, r.y, r.w, r.h); g.drawImage(C.below, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); }
    else { g.clearRect(0, 0, this.w, this.h); g.drawImage(C.below, 0, 0); }
    if (A && A.visible && ai < this.layers.length) this.drawLayerTo(g, A, r);
    if (C.simple) { if (C.above) { if (r) g.drawImage(C.above, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); else g.drawImage(C.above, 0, 0); } }
    else for (const L of C.aboveL) this.drawLayerTo(g, L, r);
    return this.comp;
  }
  layerImage(L, r = null) {
    const pv = this.livePreview && this.livePreview(L, r);
    if (pv) return pv;
    if (L.type === 'raster') return L.canvas;
    const t = pool(0, this.w, this.h); const tg = t.getContext('2d');
    tg.save(); tg.setTransform(1, 0, 0, 1, 0, 0);
    if (r) { tg.beginPath(); tg.rect(r.x, r.y, r.w, r.h); tg.clip(); tg.clearRect(r.x, r.y, r.w, r.h); }
    else tg.clearRect(0, 0, t.width, t.height);
    drawShapes(tg, L.shapes, this.hideShapeId);
    tg.restore();
    return t;
  }
  flatten(bg) {
    const c = makeCanvas(this.w, this.h);
    if (bg) { const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, this.w, this.h); }
    const tmp = this.composite(makeCanvas(this.w, this.h));
    c.getContext('2d').drawImage(tmp, 0, 0);
    return c;
  }

  // 履歴用スナップショット
  snapshot() {
    for (const L of this.layers) { L._shared = true; L._maskShared = true; }
    return {
      w: this.w, h: this.h, activeId: this.activeId, selection: this.selection, ppi: this.ppi, guides: this.guides.map(g => ({ ...g })),
      layers: this.layers.map(L => ({
        id: L.id, type: L.type, name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend,
        locked: L.locked, canvas: L.canvas, mask: L.mask, maskEnabled: L.maskEnabled,
        shapes: L.shapes ? structuredClone(L.shapes) : null,
        dev: L.dev ? { src: L.dev.src, params: structuredClone(L.dev.params) } : null,
        frame: L.frame ? { ...L.frame } : null,
      })),
    };
  }
  restore(s) {
    if (this.w !== s.w || this.h !== s.h) this.view.fitted = false;
    this.w = s.w; this.h = s.h;
    if (s.ppi) this.ppi = s.ppi;
    if (s.guides) this.guides = s.guides.map(g => ({ ...g }));
    if (this.comp.width !== s.w || this.comp.height !== s.h) this.comp = makeCanvas(s.w, s.h);
    this.layers = s.layers.map(o => {
      const L = new Layer(this, o.type, {
        ...o, shapes: o.shapes ? structuredClone(o.shapes) : null,
        dev: o.dev ? { src: o.dev.src, params: structuredClone(o.dev.params) } : null, frame: o.frame ? { ...o.frame } : null,
      });
      L._shared = true; L._maskShared = true;
      return L;
    });
    this.activeId = s.activeId;
    this.setSelection(s.selection);
    this.selShapes.clear();
    this.ver++;
    this.compDirty = true;
  }
}

// 履歴はメモリ量で上限を決める（巨大画像でもメモリを食い潰さない）
const HIST_BYTES = Math.min(1.6e9, Math.max(3e8, (navigator.deviceMemory || 4) * 1.6e8));
export class History {
  constructor(doc) { this.doc = doc; this.states = []; this.index = -1; this.limit = 100; this.onchange = null; }
  memBytes() {
    const seen = new Set(); let b = 0;
    const add = (c) => { if (c && !seen.has(c)) { seen.add(c); b += c.width * c.height * 4; } };
    for (const s of this.states) {
      add(s.snap.selection);
      for (const l of s.snap.layers) { add(l.canvas); add(l.mask); add(l.dev?.src); }
    }
    return b;
  }
  push(label) {
    this.states.splice(this.index + 1);
    this.states.push({ label, snap: this.doc.snapshot(), t: performance.now() });
    while (this.states.length > this.limit || (this.states.length > 3 && this.memBytes() > HIST_BYTES)) this.states.shift();
    this.index = this.states.length - 1;
    this.doc.modified = true;
    this.doc.ver++;
    this.doc.compDirty = true;
    this.onchange && this.onchange();
  }
  go(i) {
    if (i < 0 || i >= this.states.length) return;
    this.index = i;
    this.doc.restore(this.states[i].snap);
    this.onchange && this.onchange();
  }
  undo() { this.go(this.index - 1); }
  redo() { this.go(this.index + 1); }
}

// 共有作業キャンバス
const _pool = [];
export function pool(i, w, h) {
  let c = _pool[i];
  if (!c) c = _pool[i] = makeCanvas(w, h);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

export function alphaBounds(c, thr = 1) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (d[row + x * 4 + 3] >= thr) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// 選択マスクの境界線を Path2D に
export function maskOutline(src) {
  // 巨大な選択範囲は縮小して輪郭を求める（表示用なので十分）
  const LIM = 6e6, k = src.width * src.height > LIM ? Math.sqrt(LIM / (src.width * src.height)) : 1;
  let c = src;
  if (k < 1) { c = makeCanvas(src.width * k, src.height * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); }
  const p = maskOutlineRaw(c);
  if (k === 1) return p;
  const P = new Path2D(); P.addPath(p, new DOMMatrix().scale(src.width / c.width, src.height / c.height)); return P;
}
function maskOutlineRaw(c) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const a = new Uint8Array((w + 2) * (h + 2));
  const W = w + 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[(y + 1) * W + x + 1] = d[(y * w + x) * 4 + 3] >= 128 ? 1 : 0;
  const p = new Path2D();
  for (let y = 0; y <= h; y++) {
    let run = -1;
    for (let x = 0; x <= w; x++) {
      const e = x < w && a[(y + 1) * W + x + 1] !== a[y * W + x + 1];
      if (e && run < 0) run = x;
      else if (!e && run >= 0) { p.moveTo(run, y); p.lineTo(x, y); run = -1; }
    }
  }
  for (let x = 0; x <= w; x++) {
    let run = -1;
    for (let y = 0; y <= h; y++) {
      const e = y < h && a[(y + 1) * W + x + 1] !== a[(y + 1) * W + x];
      if (e && run < 0) run = y;
      else if (!e && run >= 0) { p.moveTo(x, run); p.lineTo(x, y); run = -1; }
    }
  }
  return p;
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
