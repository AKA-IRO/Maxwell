// Maxwell — 画面・メニュー・パネル・操作
import LOGO_SVG from './logo.svg?raw';
import { app } from './state.js';
import { Doc, Layer, makeCanvas, cloneCanvas, BLEND_MODES, alphaBounds, hexToRgb } from './doc.js';
import { TOOL_LIST, selectedShapes, startFreeTransform, rasterTarget, vectorTarget, maskFromPath, combineSelection } from './tools.js';
import { shapeBounds, unionBounds, transformShape, booleanOp, importSVGString, fontString, buildPath, drawShape, setFontLoadHook } from './vector.js';
import { snapPoint, snapValue, snapEnd, drawSnapHits, rulerSteps, pxPerUnit, UNITS, fmtUnit, saveSnap } from './snap.js';
import { newDocDialog as newDocDialogP, imageSizeDialog as imageSizeDialogP, trimMarksDialog, newGuideDialog, guideLayoutDialog } from './printing.js';
import { fontButton } from './fontpicker.js';
import { ADJUSTMENTS, FILTERS, runEffect } from './filters.js';
import { openDevelop } from './develop.js';
const AI = () => import('./ai.js'); // モデルは必要になったときに読み込む
const DESIGN = () => import('./design.js');
import { OPEN_ACCEPT, openFileAsDoc, placeFile, canvasToDocLayer, exportBlob, saveBlob, EXPORT_FORMATS, extOf } from './io.js';
import { el, dialog, toast, busy } from './ui.js';

const $ = (s) => document.querySelector(s);
const view = $('#view'), vp = $('#viewport');
app.viewportEl = vp;
app.toast = toast;
app.dpr = window.devicePixelRatio || 1;
app.units = localStorage.getItem('maxwell.units') || 'px';
app.showRulers = localStorage.getItem('maxwell.rulers') !== '0';
app.showGuides = true; app.guidesLocked = false; app.outline = false;
const RULER = 20; // 定規の幅（画面 px）
// 同梱フォントの読み込みが終わったら、文字を描き直す
let fontTimer = 0;
setFontLoadHook(() => {
  clearTimeout(fontTimer);
  fontTimer = setTimeout(() => {
    for (const d of app.docs) { d.ver++; d.compDirty = true; }
    app.tool?.syncBox?.(); app.requestRender(); app.refresh?.();
  }, 30);
});
const rulerOn = () => app.showRulers && !!app.doc;

// ======================= 表示（ビューポート） =======================
let renderQueued = false;
app.requestRender = () => { if (!renderQueued) { renderQueued = true; requestAnimationFrame(draw); } };
app.toScreen = (p) => { const v = app.doc.view; return { x: p.x * v.zoom + v.px, y: p.y * v.zoom + v.py }; };
app.toDoc = (e) => { const r = view.getBoundingClientRect(), v = app.doc.view; return { x: (e.clientX - r.left - v.px) / v.zoom, y: (e.clientY - r.top - v.py) / v.zoom }; };
app.pxTol = (px) => px / (app.doc?.view.zoom || 1);

function resizeView() {
  app.dpr = window.devicePixelRatio || 1;
  const r = vp.getBoundingClientRect();
  view.width = Math.round(r.width * app.dpr); view.height = Math.round(r.height * app.dpr);
  if (app.doc && !app.doc.view.fitted) fitView();
  app.requestRender();
}
new ResizeObserver(resizeView).observe(vp);

function fitView(doc = app.doc) {
  if (!doc) return;
  const r = vp.getBoundingClientRect();
  const R = app.showRulers ? RULER : 0;
  const z = Math.min((r.width - R - 60) / doc.w, (r.height - R - 60) / doc.h, 1);
  doc.view.zoom = Math.max(0.01, z);
  doc.view.px = R + (r.width - R - doc.w * doc.view.zoom) / 2;
  doc.view.py = R + (r.height - R - doc.h * doc.view.zoom) / 2;
  doc.view.fitted = r.width > 120 && r.height > 120; // 画面がまだ小さい（非表示など）ときは、広がったら合わせ直す
  viewChanged();
}
app.zoomAt = (s, k) => {
  const v = app.doc.view, z = Math.max(0.01, Math.min(64, v.zoom * k));
  v.px = s.x - (s.x - v.px) * z / v.zoom; v.py = s.y - (s.y - v.py) * z / v.zoom; v.zoom = z;
  viewChanged();
};
function setZoom(z) { const r = vp.getBoundingClientRect(); app.zoomAt({ x: r.width / 2, y: r.height / 2 }, z / app.doc.view.zoom); }
function viewChanged() { app.tools.text.viewChanged?.(); updateStatus(); app.requestRender(); }

let checker;
function checkerPattern(g) {
  if (!checker) {
    const c = makeCanvas(16, 16), cg = c.getContext('2d');
    cg.fillStyle = '#fff'; cg.fillRect(0, 0, 16, 16); cg.fillStyle = '#ccc'; cg.fillRect(0, 0, 8, 8); cg.fillRect(8, 8, 8, 8);
    checker = c;
  }
  return g.createPattern(checker, 'repeat');
}
let antsOffset = 0;
function draw() {
  renderQueued = false;
  const g = view.getContext('2d'), d = app.dpr;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, view.width, view.height);
  const doc = app.doc;
  if (!doc) return;
  if (doc.compDirty) doc.composite();
  const v = doc.view;
  g.setTransform(d, 0, 0, d, 0, 0);
  const x = v.px, y = v.py, w = doc.w * v.zoom, h = doc.h * v.zoom;
  g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 12;
  g.fillStyle = checkerPattern(g); g.fillRect(x, y, w, h);
  g.shadowBlur = 0;
  g.imageSmoothingEnabled = v.zoom < 2; g.imageSmoothingQuality = 'high';
  if (app.outline) drawOutline(g, doc, d); else g.drawImage(doc.comp, x, y, w, h);
  if (app.showGrid) {
    const s = app.gridSize * v.zoom;
    if (s >= 4) {
      g.strokeStyle = 'rgba(0,160,255,.25)'; g.lineWidth = 1; g.beginPath();
      for (let gx = x; gx <= x + w + 0.5; gx += s) { g.moveTo(Math.round(gx) + .5, y); g.lineTo(Math.round(gx) + .5, y + h); }
      for (let gy = y; gy <= y + h + 0.5; gy += s) { g.moveTo(x, Math.round(gy) + .5); g.lineTo(x + w, Math.round(gy) + .5); }
      g.stroke();
    }
  }
  if (v.zoom >= 12) { // ピクセルグリッド
    g.strokeStyle = 'rgba(128,128,128,.25)'; g.beginPath();
    const x0 = Math.max(0, Math.floor(-x / v.zoom)), x1 = Math.min(doc.w, Math.ceil((view.width / d - x) / v.zoom));
    const y0 = Math.max(0, Math.floor(-y / v.zoom)), y1 = Math.min(doc.h, Math.ceil((view.height / d - y) / v.zoom));
    for (let i = x0; i <= x1; i++) { g.moveTo(x + i * v.zoom, y + y0 * v.zoom); g.lineTo(x + i * v.zoom, y + y1 * v.zoom); }
    for (let j = y0; j <= y1; j++) { g.moveTo(x + x0 * v.zoom, y + j * v.zoom); g.lineTo(x + x1 * v.zoom, y + j * v.zoom); }
    g.stroke();
  }
  // 選択範囲（点線）
  const sp = doc.selPath;
  if (sp && !app.float) {
    g.save(); g.setTransform(v.zoom * d, 0, 0, v.zoom * d, v.px * d, v.py * d);
    g.lineWidth = 1 / v.zoom;
    g.strokeStyle = '#fff'; g.setLineDash([]); g.stroke(sp);
    g.strokeStyle = '#000'; g.setLineDash([4 / v.zoom, 4 / v.zoom]); g.lineDashOffset = antsOffset / v.zoom; g.stroke(sp);
    g.restore();
  }
  g.setTransform(d, 0, 0, d, 0, 0);
  const W = view.width / d, H = view.height / d;
  drawGuides(g, doc, W, H);
  if (app.float) app.float.overlay(g);
  app.tool?.overlay?.(g);
  drawSnapHits(g, W, H);
  if (rulerOn()) drawRulers(g, doc, W, H);
}

// ---------- アウトライン表示（Ctrl+Y）：塗りを消して線だけで見る ----------
function drawOutline(g, doc, d) {
  const v = doc.view;
  g.save();
  g.fillStyle = '#fff'; g.fillRect(v.px, v.py, doc.w * v.zoom, doc.h * v.zoom);
  g.setTransform(v.zoom * d, 0, 0, v.zoom * d, v.px * d, v.py * d);
  g.lineWidth = 1 / v.zoom; g.strokeStyle = '#000';
  for (const L of doc.layers) {
    if (!L.visible) continue;
    if (L.type === 'vector') {
      for (const s of L.shapes) {
        if (s.type === 'path') g.stroke(buildPath(s));
        else drawShape(g, { ...s, fill: '#000', stroke: null, opacity: 1 });
      }
    } else if (L.canvas) {
      // 画像は「範囲と × 印」だけ
      const key = doc.ver + ':' + L.id;
      if (L._olKey !== key) { L._olKey = key; L._olB = alphaBounds(L.canvas); }
      const b = L._olB; if (!b) continue;
      g.strokeStyle = '#888'; g.strokeRect(b.x, b.y, b.w, b.h);
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + b.w, b.y + b.h); g.moveTo(b.x + b.w, b.y); g.lineTo(b.x, b.y + b.h); g.stroke();
      g.strokeStyle = '#000';
    }
  }
  g.restore();
}

// ---------- ガイド ----------
let guideDrag = null, guideHover = null;
function drawGuides(g, doc, W, H) {
  if (!app.showGuides) return;
  const list = guideDrag?.isNew ? [...doc.guides, guideDrag.g] : doc.guides;
  if (!list.length) return;
  g.save(); g.lineWidth = 1;
  for (const gd of list) {
    const on = gd === guideHover || gd === guideDrag?.g;
    g.strokeStyle = on ? '#ff3d9a' : app.guidesLocked ? 'rgba(0,200,255,.55)' : '#00c8ff';
    g.beginPath();
    if (gd.axis === 'v') { const sx = Math.round(app.toScreen({ x: gd.pos, y: 0 }).x) + .5; g.moveTo(sx, 0); g.lineTo(sx, H); }
    else { const sy = Math.round(app.toScreen({ x: 0, y: gd.pos }).y) + .5; g.moveTo(0, sy); g.lineTo(W, sy); }
    g.stroke();
  }
  if (guideDrag) {
    const gd = guideDrag.g, txt = fmtUnit(gd.pos - (gd.axis === 'v' ? origin(doc).x : origin(doc).y));
    const p = guideDrag.screen;
    g.font = '11px sans-serif'; const tw = g.measureText(txt).width + 10;
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(p.x + 12, p.y + 12, tw, 18); g.fillStyle = '#fff'; g.fillText(txt, p.x + 17, p.y + 25);
  }
  g.restore();
}
function guideAt(s) {
  const doc = app.doc; if (!doc || !app.showGuides) return null;
  let best = null, bd = 4;
  for (const gd of doc.guides) {
    const d = gd.axis === 'v' ? Math.abs(app.toScreen({ x: gd.pos, y: 0 }).x - s.x) : Math.abs(app.toScreen({ x: 0, y: gd.pos }).y - s.y);
    if (d < bd) { bd = d; best = gd; }
  }
  return best;
}

// ---------- 定規 ----------
function drawRulers(g, doc, W, H) {
  const v0 = doc.view, o = origin(doc), R = RULER, { major, minor, ppu } = rulerSteps(v0.zoom);
  const v = { ...v0, px: v0.px + o.x * v0.zoom, py: v0.py + o.y * v0.zoom }; // 原点をずらした見かけの位置
  const unitPx = pxPerUnit();
  g.save();
  g.fillStyle = '#262626'; g.fillRect(0, 0, W, R); g.fillRect(0, 0, R, H);
  g.strokeStyle = '#6a6a6a'; g.fillStyle = '#a8a8a8'; g.font = '9px sans-serif'; g.lineWidth = 1; g.textBaseline = 'top';
  const fmt = (n) => +n.toFixed(4) + '';
  // 横の定規
  g.beginPath();
  const u0 = Math.floor((R - v.px) / (ppu) / minor) * minor, u1 = (W - v.px) / ppu;
  for (let u = u0; u <= u1; u += minor) {
    const sx = Math.round(v.px + u * ppu) + .5; if (sx < R) continue;
    const isMaj = Math.abs(u / major - Math.round(u / major)) < 1e-6, half = !isMaj && Math.abs((u / major) * 2 - Math.round((u / major) * 2)) < 1e-6;
    const len = isMaj ? R : half ? R * 0.45 : R * 0.28;
    g.moveTo(sx, R - len); g.lineTo(sx, R);
    if (isMaj) g.fillText(fmt(u), sx + 2, 1);
  }
  // 縦の定規
  const w0 = Math.floor((R - v.py) / ppu / minor) * minor, w1 = (H - v.py) / ppu;
  for (let u = w0; u <= w1; u += minor) {
    const sy = Math.round(v.py + u * ppu) + .5; if (sy < R) continue;
    const isMaj = Math.abs(u / major - Math.round(u / major)) < 1e-6, half = !isMaj && Math.abs((u / major) * 2 - Math.round((u / major) * 2)) < 1e-6;
    const len = isMaj ? R : half ? R * 0.45 : R * 0.28;
    g.moveTo(R - len, sy); g.lineTo(R, sy);
    if (isMaj) { g.save(); g.translate(1, sy + 2); g.rotate(Math.PI / 2); g.fillText(fmt(u), 0, -R + 2); g.restore(); }
  }
  g.stroke();
  g.strokeStyle = '#111'; g.beginPath(); g.moveTo(0, R - .5); g.lineTo(W, R - .5); g.moveTo(R - .5, 0); g.lineTo(R - .5, H); g.stroke();
  // ドキュメントの範囲を薄く示す
  g.fillStyle = 'rgba(255,255,255,.06)';
  g.fillRect(Math.max(R, v0.px), 0, Math.max(0, Math.min(W, v0.px + doc.w * v.zoom) - Math.max(R, v0.px)), R);
  g.fillRect(0, Math.max(R, v0.py), R, Math.max(0, Math.min(H, v0.py + doc.h * v.zoom) - Math.max(R, v0.py)));
  // マウス位置
  if (app.cursorS) {
    g.strokeStyle = '#ff3d9a'; g.beginPath();
    if (app.cursorS.x > R) { g.moveTo(Math.round(app.cursorS.x) + .5, 0); g.lineTo(Math.round(app.cursorS.x) + .5, R); }
    if (app.cursorS.y > R) { g.moveTo(0, Math.round(app.cursorS.y) + .5); g.lineTo(R, Math.round(app.cursorS.y) + .5); }
    g.stroke();
  }
  // 左上の角：単位
  g.fillStyle = '#1e1e1e'; g.fillRect(0, 0, R, R); g.fillStyle = '#ddd'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '9px sans-serif';
  g.fillText(app.units, R / 2, R / 2);
  g.restore();
  void unitPx;
}
setInterval(() => { if (app.doc?.selection) { antsOffset = (antsOffset + 1) % 8; app.requestRender(); } }, 120);

// ======================= ドキュメント管理 =======================
function addDoc(doc, pushInitial = true) {
  app.docs.push(doc);
  doc.history.onchange = () => { if (app.doc === doc) { app.tool?.syncBox?.(); if (!doc.view.fitted) fitView(doc); } app.refresh(); app.requestRender(); };
  if (pushInitial) doc.history.push('開く');
  doc.modified = false;
  switchDoc(doc);
}
function switchDoc(doc) {
  commitPending();
  app.doc = doc;
  if (doc && !doc.view.fitted) fitView(doc);
  app.tool?.activate?.();
  renderTabs(); app.refresh(); app.requestRender();
}
async function closeDoc(doc = app.doc) {
  if (!doc) return;
  if (doc.modified && !confirm(`「${doc.name}」は保存されていません。閉じますか？`)) return;
  const i = app.docs.indexOf(doc);
  app.docs.splice(i, 1);
  app.clearAutosave?.(doc);
  if (app.doc === doc) { app.doc = null; switchDoc(app.docs[Math.min(i, app.docs.length - 1)] || null); }
  else renderTabs();
}
function commitPending() {
  if (app.float) app.float.commit();
  const t = app.tool;
  if (t === app.tools.text) t.commit();
  if (t === app.tools.pen) t.finish();
}
app.push = (label) => { app.doc.history.push(label); };
app.cropTo = (r) => {
  const doc = app.doc;
  const x = Math.round(r.x), y = Math.round(r.y), w = Math.max(1, Math.round(r.w)), h = Math.max(1, Math.round(r.h));
  resizeDoc(doc, w, h, -x, -y);
  app.push('切り抜き');
};
function resizeDoc(doc, w, h, ox, oy) {
  for (const L of doc.layers) {
    if (L.canvas) { const c = makeCanvas(w, h); c.getContext('2d').drawImage(L.canvas, ox, oy); L.canvas = c; L._shared = false; }
    if (L.mask) { const c = makeCanvas(w, h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.clearRect(ox, oy, doc.w, doc.h); g.drawImage(L.mask, ox, oy); L.mask = c; L._maskShared = false; }
    if (L.shapes && (ox || oy)) { const M = new DOMMatrix().translate(ox, oy); L.shapes = L.shapes.map(s => transformShape(s, M)); }
  }
  doc.w = w; doc.h = h; doc.comp = makeCanvas(w, h); doc.setSelection(null); doc.markDirty();
  doc.view.fitted = false; fitView(doc);
}

// ======================= ツール =======================
app.setTool = (id) => {
  const t = app.tools[id];
  if (!t || t === app.tool) return;
  app.tool?.deactivate?.();
  app.tool = t;
  t.activate?.();
  view.style.cursor = typeof t.cursor === 'string' ? t.cursor : 'default';
  renderToolbox(); renderOptions(); app.requestRender();
};

function renderToolbox() {
  const tb = $('#toolbox'); tb.innerHTML = '';
  const groups = [['select', 'direct'], ['marquee', 'lasso', 'wand', 'objsel', 'crop', 'eyedrop'], ['brush', 'eraser', 'clone', 'bucket', 'gradient'], ['pen', 'vpencil', 'text', 'shape'], ['hand', 'zoom']];
  groups.forEach((gr, gi) => {
    if (gi) tb.append(el('div', { class: 'tsep' }));
    for (const id of gr) {
      const t = app.tools[id];
      tb.append(el('div', { class: 'tool' + (app.tool === t ? ' on' : ''), title: `${t.name} (${t.key})`, onclick: () => app.setTool(id) }, t.icon));
    }
  });
  const fgIn = el('input', { type: 'color', value: app.fg, style: { display: 'none' } });
  const bgIn = el('input', { type: 'color', value: app.bg, style: { display: 'none' } });
  fgIn.oninput = () => { app.fg = fgIn.value; app.refresh(); };
  bgIn.oninput = () => { app.bg = bgIn.value; app.refresh(); };
  tb.append(el('div', { class: 'colorchips' },
    el('div', { class: 'chip fgc', title: '描画色', style: { background: app.fg }, onclick: () => fgIn.click() }),
    el('div', { class: 'chip bgc', title: '背景色', style: { background: app.bg }, onclick: () => bgIn.click() }), fgIn, bgIn),
  el('div', { class: 'mini', title: '入れ替え (X)', onclick: swapColors }, '⇄ 入替'),
  el('div', { class: 'mini', title: '初期化 (D)', onclick: resetColors }, '■□ 初期'));
}
function swapColors() { [app.fg, app.bg] = [app.bg, app.fg]; app.refresh(); }
function resetColors() { app.fg = '#000000'; app.bg = '#ffffff'; app.refresh(); }

function renderOptions() {
  const ob = $('#optionsbar'); ob.innerHTML = '';
  const t = app.tool; if (!t) return;
  ob.append(el('span', { class: 'tname' }, t.name));
  const o = app.opts[t.id];
  for (const f of t.options || []) {
    if (f.type === 'note') { ob.append(el('span', { class: 'note' }, f.label)); continue; }
    let input;
    if (f.type === 'select') {
      input = el('select', {}, ...f.choices.map(([v, l]) => el('option', { value: v, selected: o[f.k] === v }, l)));
      input.onchange = () => { o[f.k] = input.value; };
    } else if (f.type === 'check') {
      input = el('input', { type: 'checkbox', checked: !!o[f.k] });
      input.onchange = () => { o[f.k] = input.checked; };
    } else if (f.type === 'range') {
      const n = el('input', { type: 'number', class: 'num', min: f.min, max: f.max, step: f.step || 1, value: o[f.k] });
      const r = el('input', { type: 'range', min: f.min, max: f.max, step: f.step || 1, value: o[f.k] });
      r.oninput = () => { n.value = r.value; o[f.k] = +r.value; app.requestRender(); };
      n.oninput = () => { r.value = n.value; o[f.k] = +n.value; };
      input = el('span', {}, r, n);
      input.dataset.k = f.k;
    } else {
      input = el('input', { type: 'number', min: f.min, max: f.max, value: o[f.k] });
      input.oninput = () => { o[f.k] = +input.value; };
    }
    ob.append(el('label', {}, f.label, input));
  }
  if (['shape', 'pen', 'vpencil', 'text'].includes(t.id)) ob.append(styleControls());
}
function styleControls() {
  const fi = el('input', { type: 'color', value: app.fill }), fo = el('input', { type: 'checkbox', checked: app.fillOn });
  const si = el('input', { type: 'color', value: app.stroke }), so = el('input', { type: 'checkbox', checked: app.strokeOn });
  const sw = el('input', { type: 'number', min: 0, max: 500, step: 0.5, value: app.sw });
  fi.oninput = () => { app.fill = fi.value; app.fillOn = fo.checked = true; app.refresh(); };
  fo.onchange = () => { app.fillOn = fo.checked; app.refresh(); };
  si.oninput = () => { app.stroke = si.value; app.strokeOn = so.checked = true; app.refresh(); };
  so.onchange = () => { app.strokeOn = so.checked; app.refresh(); };
  sw.oninput = () => { app.sw = +sw.value; };
  return el('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center' } },
    el('label', {}, fo, '塗り', fi), el('label', {}, so, '線', si), el('label', {}, '線幅', sw));
}

// ======================= ポインタ操作 =======================
let down = false, panning = null, spaceHeld = false, routeFloat = false;
// ---- タッチ操作：2 本指でピンチ拡大・移動、2 本指タップで取り消し、3 本指タップでやり直し ----
// ペンを使うと、指 1 本はスクロール（手のひらで誤って描かない）
const touches = new Map();
let gesture = null, pendingTouch = null, penSeen = false, lastBeginT = 0;
const tdist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function touchState() { const pts = [...touches.values()]; const mid = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length }; return { pts, mid, d: pts.length > 1 ? tdist(pts[0], pts[1]) : 0 }; }
function startGesture() {
  if (pendingTouch) { clearTimeout(pendingTouch.timer); pendingTouch = null; }
  if (down) { // 描き始めてしまった線は取り消す
    const e = new PointerEvent('pointercancel'); down = false;
    try { if (routeFloat && app.float) app.float.up(app.toDoc(e), e); else app.tool.up?.(app.toDoc(e), e); } catch { /* 無視 */ }
    const h = app.doc.history; if (h.states.length > 1 && h.states[h.index]?.t >= lastBeginT) h.undo();
  }
  const st = touchState(), r = view.getBoundingClientRect(), v = app.doc.view;
  gesture = { t0: performance.now(), n: touches.size, maxN: touches.size, moved: 0, d0: st.d || 1, mid0: { x: st.mid.x - r.left, y: st.mid.y - r.top }, z0: v.zoom, px0: v.px, py0: v.py };
}
function touchDown(e) {
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size >= 2) { startGesture(); return true; }
  if (penSeen || app.tool.id === 'hand') { // 指 1 本でスクロール
    gesture = { t0: performance.now(), n: 1, maxN: 1, moved: 0, pan1: true, x: e.clientX, y: e.clientY, px0: app.doc.view.px, py0: app.doc.view.py };
    return true;
  }
  // 2 本目の指が来るかもしれないので、少し待ってから描き始める
  pendingTouch = { e, x: e.clientX, y: e.clientY, timer: setTimeout(() => flushTouch(), 90) };
  return true;
}
function flushTouch() { if (!pendingTouch) return; const pe = pendingTouch.e; clearTimeout(pendingTouch.timer); pendingTouch = null; beginPointer(pe); }
function touchMove(e) {
  if (!touches.has(e.pointerId)) return false;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pendingTouch) { if (Math.hypot(e.clientX - pendingTouch.x, e.clientY - pendingTouch.y) > 6) flushTouch(); else return true; }
  if (!gesture) return false;
  const v = app.doc.view, r = view.getBoundingClientRect();
  if (gesture.pan1) { gesture.moved = Math.max(gesture.moved, Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y)); v.px = gesture.px0 + e.clientX - gesture.x; v.py = gesture.py0 + e.clientY - gesture.y; viewChanged(); return true; }
  const st = touchState(); if (st.pts.length < 2) return true;
  const mid = { x: st.mid.x - r.left, y: st.mid.y - r.top };
  gesture.moved = Math.max(gesture.moved, tdist(mid, gesture.mid0), Math.abs(st.d - gesture.d0));
  const z = Math.max(0.01, Math.min(64, gesture.z0 * st.d / gesture.d0));
  // 指の間の点が、同じ絵の位置に留まるように
  const dx = (gesture.mid0.x - gesture.px0) / gesture.z0, dy = (gesture.mid0.y - gesture.py0) / gesture.z0;
  v.zoom = z; v.px = mid.x - dx * z; v.py = mid.y - dy * z; v.fitted = true;
  viewChanged();
  return true;
}
function touchUp(e) {
  if (!touches.has(e.pointerId)) return false;
  touches.delete(e.pointerId);
  if (pendingTouch && pendingTouch.e.pointerId === e.pointerId) { flushTouch(); return false; } // 短いタップ＝クリック
  if (!gesture) return false;
  if (touches.size === 0) {
    const g = gesture; gesture = null;
    if (!g.pan1 && g.moved < 12 && performance.now() - g.t0 < 350) {
      if (g.maxN === 2) { commitAbort?.(); app.doc.history.undo(); toast('取り消し'); }
      else if (g.maxN >= 3) { commitAbort?.(); app.doc.history.redo(); toast('やり直し'); }
    }
  } else if (!gesture.pan1) { gesture.maxN = Math.max(gesture.maxN, touches.size); const n = gesture.maxN; startGesture(); gesture.maxN = n; }
  return true;
}
view.addEventListener('pointerdown', (e) => {
  if (!app.doc) return;
  try { view.setPointerCapture(e.pointerId); } catch { /* 合成イベントなど */ }
  closeMenus();
  if (e.pointerType === 'pen') penSeen = true;
  if (e.pointerType === 'touch') { if (touches.size >= 2 && gesture) { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); gesture.maxN = Math.max(gesture.maxN, touches.size); return; } if (touchDown(e)) return; }
  beginPointer(e);
});
function beginPointer(e) {
  lastBeginT = performance.now();
  if (document.activeElement && document.activeElement !== document.body && !document.activeElement.classList?.contains('text-editor')) document.activeElement.blur();
  let p = app.toDoc(e);
  if (e.button === 0 && !spaceHeld && !app.developing && guideBegin(e, p)) return;
  if (e.button === 1 || spaceHeld || app.tool.id === 'hand' || app.developing) {
    panning = { x: e.clientX, y: e.clientY, px: app.doc.view.px, py: app.doc.view.py }; view.style.cursor = 'grabbing'; return;
  }
  if (e.button !== 0) return;
  down = true;
  routeFloat = !!app.float;
  if (routeFloat) { app.float.down(p, e); app.requestRender(); return; }
  if (app.tool.snap) p = snapPoint(p, e);
  app.tool.down?.(p, e);
  app.requestRender();
}
view.addEventListener('pointermove', (e) => {
  if (!app.doc) return;
  if (e.pointerType === 'touch' && touchMove(e)) return;
  let p = app.toDoc(e);
  const s = localPt(e); app.cursorS = s;
  const o = origin();
  $('#st-pos').textContent = app.units === 'px' ? `X ${Math.floor(p.x - o.x)}  Y ${Math.floor(p.y - o.y)}` : `X ${fmtUnit(p.x - o.x)}  Y ${fmtUnit(p.y - o.y)}`;
  if (guideDrag) { guideMove(e, p, s); return; }
  if (rulerOn() && (s.x < RULER || s.y < RULER) && !down && !panning) { view.style.cursor = 'default'; app.requestRender(); return; }
  if (panning) {
    app.doc.view.px = panning.px + e.clientX - panning.x; app.doc.view.py = panning.py + e.clientY - panning.y; viewChanged(); return;
  }
  if (app.float && (routeFloat || down || !app.tool.mode)) {
    if (down) app.float.move(p, e); else view.style.cursor = app.float.cursor(p) || 'default';
    app.requestRender(); return;
  }
  if (down && app.tool.snap) p = snapPoint(p, e);
  app.tool.move?.(p, e, down);
  if (!down && !spaceHeld) {
    const c = app.tool.cursor;
    view.style.cursor = typeof c === 'function' ? (c.call(app.tool, p) || 'default') : (c || 'default');
    const gh = guideMovable() ? guideAt(s) : null;
    if (gh !== guideHover) { guideHover = gh; }
    if (gh) view.style.cursor = gh.axis === 'v' ? 'col-resize' : 'row-resize';
  }
  app.requestRender();
});
const endPointer = (e) => {
  if (!app.doc) return;
  if (e.pointerType === 'touch' && touchUp(e)) return;
  if (guideDrag) { guideEnd(e); return; }
  if (panning) { panning = null; view.style.cursor = spaceHeld ? 'grab' : (typeof app.tool.cursor === 'string' ? app.tool.cursor : 'default'); return; }
  if (!down) return;
  down = false;
  let p = app.toDoc(e);
  if (routeFloat && app.float) { app.float.up(p, e); routeFloat = false; snapEnd(); app.requestRender(); return; }
  if (app.tool.snap) p = snapPoint(p, e);
  app.tool.up?.(p, e);
  snapEnd();
  app.refresh(); app.requestRender();
};
view.addEventListener('pointerup', endPointer);
view.addEventListener('pointercancel', endPointer);
view.addEventListener('pointerleave', () => { app.cursorS = null; if (app.tool) { app.tool.hoverP = null; app.requestRender(); } });

// ---------- 定規からガイドを引き出す／ガイドを動かす ----------
function localPt(e) { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
const guideMovable = () => app.showGuides && !app.guidesLocked && ['select', 'direct'].includes(app.tool?.id);
function guideBegin(e, p) {
  const s = localPt(e);
  if (rulerOn() && (s.x < RULER || s.y < RULER)) {
    if (s.x < RULER && s.y < RULER) { unitsMenu(e); return true; }
    const axis = s.y < RULER ? 'h' : 'v';
    app.showGuides = true;
    guideDrag = { g: { axis, pos: axis === 'h' ? p.y : p.x }, isNew: true, screen: s };
    app.requestRender(); return true;
  }
  if (guideMovable()) {
    const gd = guideAt(s);
    if (gd) {
      app.doc.guides = app.doc.guides.filter(x => x !== gd); // 自分自身に吸着しないよう一旦外す
      guideDrag = { g: gd, isNew: true, moved: true, orig: gd.pos, screen: s };
      app.requestRender(); return true;
    }
  }
  return false;
}
function guideMove(e, p, s) {
  const gd = guideDrag.g;
  let pos = gd.axis === 'v' ? p.x : p.y;
  // Shift：定規の目盛りに合わせる
  if (e.shiftKey) { const st = rulerSteps(app.doc.view.zoom).minor * pxPerUnit(); pos = Math.round(pos / st) * st; }
  else pos = snapValue(gd.axis, pos, e);
  gd.pos = pos; guideDrag.screen = s;
  view.style.cursor = gd.axis === 'v' ? 'col-resize' : 'row-resize';
  app.requestRender();
}
function guideEnd(e) {
  const s = localPt(e), gd = guideDrag.g, doc = app.doc, r = view.getBoundingClientRect();
  const out = s.x < 0 || s.y < 0 || s.x > r.width || s.y > r.height || (rulerOn() && (gd.axis === 'h' ? s.y < RULER : s.x < RULER));
  if (!out) doc.guides.push(gd);
  const label = guideDrag.moved ? (out ? 'ガイドを削除' : 'ガイドを移動') : (out ? null : 'ガイドを追加');
  guideDrag = null; snapEnd();
  if (label) app.push(label);
  app.requestRender();
}
function unitsMenu(e) {
  document.querySelector('.unitmenu')?.remove();
  const m = el('div', { class: 'unitmenu dropdown', style: { left: e.clientX + 'px', top: e.clientY + 'px' } },
    ...UNITS.map(([k, l]) => el('div', { class: 'mi' + (k === app.units ? ' on' : ''), onclick: () => { setUnits(k); m.remove(); } }, `${app.units === k ? '✓ ' : '　'}${l}（${k}）`)));
  document.body.append(m);
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}
app.setUnits = (k) => setUnits(k);
// 定規の原点：印刷用（仕上がり線あり）は仕上がりの左上、それ以外はカンバスの左上
const origin = (doc = app.doc) => doc?.trim ? { x: doc.trim.x, y: doc.trim.y } : { x: 0, y: 0 };
function setUnits(k) { app.units = k; localStorage.setItem('maxwell.units', k); buildMenus(); updateStatus(); renderSnapButton(); app.requestRender(); }
function toggle(key, store) { app[key] = !app[key]; if (store) localStorage.setItem(store, app[key] ? '1' : '0'); buildMenus(); if (key === 'showRulers' && app.doc) { const d = app.showRulers ? RULER : -RULER; app.doc.view.px += d; app.doc.view.py += d; } app.requestRender(); }
function toggleSnap(k) { app.snap[k] = !app.snap[k]; saveSnap(); buildMenus(); renderSnapButton(); }
view.addEventListener('dblclick', () => { if (app.float) app.float.commit(); });
view.addEventListener('wheel', (e) => {
  if (!app.doc) return;
  e.preventDefault();
  const r = view.getBoundingClientRect();
  if (e.ctrlKey || e.altKey) app.zoomAt({ x: e.clientX - r.left, y: e.clientY - r.top }, Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.0025)));
  else { const v = app.doc.view; v.px -= e.shiftKey ? e.deltaY : e.deltaX; v.py -= e.shiftKey ? 0 : e.deltaY; viewChanged(); }
}, { passive: false });
view.addEventListener('contextmenu', (e) => e.preventDefault());

// ドラッグ＆ドロップ
vp.addEventListener('dragover', (e) => { e.preventDefault(); vp.classList.add('drop'); });
vp.addEventListener('dragleave', () => vp.classList.remove('drop'));
vp.addEventListener('drop', async (e) => {
  e.preventDefault(); vp.classList.remove('drop');
  const files = [...e.dataTransfer.files];
  if (!app.doc) { for (const f of files) await openFile(f); return; }
  for (const f of files) await placeIntoDoc(f);
});
$('#tabs').addEventListener('dragover', (e) => e.preventDefault());
$('#tabs').addEventListener('drop', async (e) => { e.preventDefault(); for (const f of e.dataTransfer.files) await openFile(f); });

// ======================= ファイル =======================
function pickFiles(accept, multiple = true) {
  return new Promise((res) => {
    const i = el('input', { type: 'file', accept, multiple });
    i.onchange = () => res([...i.files]);
    i.click();
  });
}
const mb = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' KB';
async function openFile(f) {
  const done = busy(`読み込み中… ${f.name}（${mb(f.size)}）`);
  try {
    await done.frame();
    const doc = await openFileAsDoc(f);
    if (!doc) return;
    addDoc(doc);
    toast(`開きました：${f.name}（${doc.w}×${doc.h}）`);
  } catch (err) { console.error(err); toast(`開けませんでした：${f.name}（${err.message}）`); }
  finally { done(); }
}
async function placeIntoDoc(f) {
  const done = busy(`読み込み中… ${f.name}（${mb(f.size)}）`);
  try {
    commitPending();
    await done.frame();
    const ls = await placeFile(app.doc, f);
    if (ls.length) { app.push(`配置：${f.name}`); toast(`配置しました：${f.name}`); }
  } catch (err) { console.error(err); toast(`読み込めませんでした：${f.name}（${err.message}）`); }
  finally { done(); }
}
function newDoc(w, h, bg = 'white', name = '名称未設定', first = 'raster', setup = null) {
  const doc = new Doc(w, h, name);
  const bgL = new Layer(doc, 'raster', { name: '背景' });
  if (bg !== 'transparent') { const g = bgL.canvas.getContext('2d'); g.fillStyle = bg === 'white' ? '#fff' : bg === 'black' ? '#000' : app.bg; g.fillRect(0, 0, w, h); }
  doc.layers.push(bgL);
  const L = new Layer(doc, first, { name: first === 'vector' ? 'ベクター 1' : 'レイヤー 1' });
  doc.layers.push(L); doc.activeId = L.id;
  setup?.(doc);
  addDoc(doc);
  return doc;
}
async function saveDoc(as = false) {
  const doc = app.doc; if (!doc) return;
  commitPending();
  let fmt = 'mxw';
  if (as) {
    const v = await dialog('別名で保存', [{ k: 'fmt', label: '形式', type: 'select', value: 'mxw', choices: [['mxw', 'Maxwell プロジェクト (.mxw)：全機能を保持'], ['psd', 'PSD (.psd)：レイヤー保持（ベクターは画像化）'], ['svg', 'SVG：ベクター保持'], ['pdf', 'PDF：ベクター保持']] }]);
    if (!v) return; fmt = v.fmt;
  }
  let done = null;
  try {
    const handle = await saveBlob(async () => { done = busy('保存中…'); await done.frame(); return exportBlob(doc, fmt); }, `${doc.name}.${fmt}`, fmt, !as && fmt === 'mxw' ? doc.fileHandle : null);
    if (handle === false) return; // キャンセル
    if (handle && fmt === 'mxw') { doc.fileHandle = handle; doc.name = handle.name.replace(/\.(mxw|duo)$/, ''); }
    if (fmt === 'mxw') { doc.modified = false; app.clearAutosave?.(doc); }
    renderTabs(); toast('保存しました');
  } catch (e) { console.error(e); toast('保存に失敗しました：' + e.message); }
  finally { done?.(); }
}
async function exportDialog() {
  const doc = app.doc; if (!doc) return;
  commitPending();
  const book = doc.bookId ? app.docs.filter(d => d.bookId === doc.bookId).sort((a, b) => a.page - b.page) : [];
  const v = await dialog('書き出し', [
    { k: 'fmt', label: '形式', type: 'select', value: 'png', choices: EXPORT_FORMATS },
    { k: 'scale', label: '倍率（画像形式）', type: 'select', value: '1', choices: [['0.25', '25%'], ['0.5', '50%'], ['1', '100%'], ['2', '200%'], ['3', '300%'], ['4', '400%']] },
    { k: 'quality', label: '画質 (JPEG/WebP)', type: 'range', min: 0.1, max: 1, step: 0.01, value: 0.92 },
    ...(book.length > 1 ? [{ k: 'book', label: `PDF：全 ${book.length} ページをまとめる`, type: 'check', value: true }] : []),
    { k: 'n', type: 'note', label: 'SVG / PDF はベクター図形と文字をベクターのまま、ラスターレイヤーは画像として埋め込みます。PSD はレイヤー構成・不透明度・描画モードを保持します（ベクターレイヤーは画像化）。' },
  ]);
  if (!v) return;
  let done = null;
  try {
    const r = await saveBlob(async () => {
      done = busy('書き出し中…'); await done.frame();
      return exportBlob(doc, v.fmt, { scale: +v.scale, quality: +v.quality, book: v.book && v.fmt === 'pdf' ? book : null });
    }, `${doc.name}.${v.fmt}`, v.fmt);
    if (r !== false) toast('書き出しました');
  } catch (e) { console.error(e); toast('書き出しに失敗しました：' + e.message); }
  finally { done?.(); }
}

// ======================= 編集 =======================
let clip = null;
window.addEventListener('focus', () => { if (clip) clip.stale = true; });
function copy(cut = false, merged = false) {
  const doc = app.doc; if (!doc) return;
  commitPending();
  const sh = selectedShapes();
  if (sh.length && !merged) {
    clip = { kind: 'vector', shapes: structuredClone(sh) };
    if (cut) { const L = doc.active; L.shapes = L.shapes.filter(s => !doc.selShapes.has(s.id)); doc.selShapes.clear(); doc.markDirty(); app.push('カット'); }
    toast(cut ? 'カットしました' : 'コピーしました'); return;
  }
  const L = doc.active;
  const src = merged ? doc.flatten() : (L?.type === 'raster' ? L.canvas : L ? doc.layerImage(L) : null);
  if (!src) return;
  const c = cloneCanvas(src), g = c.getContext('2d');
  if (doc.selection) { g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.selection, 0, 0); }
  const b = alphaBounds(c);
  if (!b) { toast('コピーする画素がありません'); return; }
  const out = makeCanvas(b.w, b.h); out.getContext('2d').drawImage(c, -b.x, -b.y);
  clip = { kind: 'raster', canvas: out, x: b.x, y: b.y };
  out.toBlob((bl) => { try { navigator.clipboard?.write?.([new ClipboardItem({ 'image/png': bl })]).catch(() => {}); } catch { /* ignore */ } });
  if (cut && L?.type === 'raster' && !L.locked) clearSel('カット');
  toast(cut ? 'カットしました' : 'コピーしました');
}
function pasteInternal() {
  const doc = app.doc; if (!doc || !clip) return false;
  commitPending();
  if (clip.kind === 'vector') {
    const L = vectorTarget();
    const copies = clip.shapes.map(s => ({ ...structuredClone(s), id: s.id + '_' + Math.random().toString(36).slice(2, 6) }));
    L.shapes.push(...copies); doc.selShapes = new Set(copies.map(s => s.id));
    doc.markDirty(); app.push('ペースト'); app.setTool('select'); app.tools.select.syncBox();
  } else {
    const L = new Layer(doc, 'raster', { name: 'ペースト' });
    L.canvas.getContext('2d').drawImage(clip.canvas, clip.x, clip.y);
    doc.addLayer(L); app.push('ペースト');
  }
  app.refresh(); return true;
}
document.addEventListener('paste', async (e) => {
  if (isTyping(e)) return;
  e.preventDefault();
  if (!app.doc) { const f = [...e.clipboardData.files][0]; if (f) await openFile(f); return; }
  const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
  const txt = e.clipboardData.getData('text/plain');
  if (clip && !clip.stale) { pasteInternal(); return; }
  if (file) { commitPending(); const bmp = await createImageBitmap(file); const c = makeCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); canvasToDocLayer(app.doc, c, 'ペースト'); app.push('ペースト'); clip = null; return; }
  if (txt && /<svg[\s>]/i.test(txt)) {
    const r = importSVGString(txt); const L = vectorTarget(); L.shapes.push(...r.shapes); app.doc.markDirty(); app.push('SVG ペースト'); clip = null; return;
  }
  pasteInternal();
});
function clearSel(label = '消去') {
  const doc = app.doc; if (!doc) return;
  const sh = selectedShapes();
  if (sh.length) { const L = doc.active; L.shapes = L.shapes.filter(s => !doc.selShapes.has(s.id)); doc.selShapes.clear(); app.tools.select.syncBox?.(); doc.markDirty(); app.push(label); return; }
  const L = rasterTarget(); if (!L) return;
  const g = L.ctx();
  if (doc.selection) { g.save(); g.globalCompositeOperation = 'destination-out'; g.drawImage(doc.selection, 0, 0); g.restore(); }
  else g.clearRect(0, 0, doc.w, doc.h);
  doc.markDirty(); app.push(label);
}
async function fillDialog() {
  const doc = app.doc;
  const v = await dialog('塗りつぶし', [
    { k: 'what', label: '内容', type: 'select', value: 'fg', choices: [['fg', '描画色'], ['bg', '背景色'], ['color', 'カラー…'], ['white', 'ホワイト'], ['black', 'ブラック'], ['gray', '50% グレー']] },
    { k: 'color', label: 'カラー', type: 'color', value: app.fg },
    { k: 'op', label: '不透明度', type: 'range', min: 1, max: 100, value: 100 },
    { k: 'mode', label: '描画モード', type: 'select', value: 'source-over', choices: BLEND_MODES },
  ]);
  if (!v) return;
  const col = { fg: app.fg, bg: app.bg, color: v.color, white: '#fff', black: '#000', gray: '#808080' }[v.what];
  const sh = selectedShapes();
  if (sh.length) { sh.forEach(s => s.fill = col); doc.markDirty(); app.push('塗り'); return; }
  const L = rasterTarget(); if (!L) return;
  const c = makeCanvas(doc.w, doc.h), g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, doc.w, doc.h);
  if (doc.selection) { g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.selection, 0, 0); }
  const lg = L.ctx(); lg.save(); lg.globalAlpha = v.op / 100; lg.globalCompositeOperation = v.mode; lg.drawImage(c, 0, 0); lg.restore();
  doc.markDirty(); app.push('塗りつぶし');
}
// 選択範囲の膨張・収縮
function dilate(mask, r) {
  const c = makeCanvas(mask.width, mask.height), g = c.getContext('2d');
  const n = Math.max(8, Math.ceil(r * 2));
  g.drawImage(mask, 0, 0);
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; for (const k of [0.5, 1]) g.drawImage(mask, Math.cos(a) * r * k, Math.sin(a) * r * k); }
  return c;
}
function invertMask(mask) {
  const c = makeCanvas(mask.width, mask.height), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(mask, 0, 0); return c;
}
const erode = (mask, r) => invertMask(dilate(invertMask(mask), r));
async function strokeSelDialog() {
  const doc = app.doc; if (!doc.selection) { toast('選択範囲がありません'); return; }
  const v = await dialog('境界線を描く', [
    { k: 'w', label: '幅 (px)', type: 'number', min: 1, max: 250, value: 4 },
    { k: 'color', label: 'カラー', type: 'color', value: app.fg },
    { k: 'pos', label: '位置', type: 'select', value: 'center', choices: [['inside', '内側'], ['center', '中央'], ['outside', '外側']] },
  ]);
  if (!v) return;
  const L = rasterTarget(); if (!L) return;
  const s = doc.selection, w = v.w;
  const outer = v.pos === 'inside' ? s : dilate(s, v.pos === 'center' ? w / 2 : w);
  const inner = v.pos === 'outside' ? s : erode(s, v.pos === 'center' ? w / 2 : w);
  const c = cloneCanvas(outer), g = c.getContext('2d');
  g.globalCompositeOperation = 'destination-out'; g.drawImage(inner, 0, 0);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = v.color; g.fillRect(0, 0, doc.w, doc.h);
  L.ctx().drawImage(c, 0, 0); doc.markDirty(); app.push('境界線を描く');
}

// ======================= イメージ =======================
function resampleDoc(w, h, ppi) {
  const doc = app.doc;
  if (ppi) doc.ppi = ppi;
  const sx = w / doc.w, sy = h / doc.h;
  doc.guides = doc.guides.map(g => ({ ...g, pos: g.pos * (g.axis === 'v' ? sx : sy) }));
  if (doc.trim) doc.trim = { x: doc.trim.x * sx, y: doc.trim.y * sy, w: doc.trim.w * sx, h: doc.trim.h * sy, bleed: doc.trim.bleed * sx };
  for (const L of doc.layers) {
    for (const key of ['canvas', 'mask']) {
      if (!L[key]) continue;
      const c = makeCanvas(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(L[key], 0, 0, w, h); L[key] = c;
    }
    L._shared = L._maskShared = false;
    if (L.shapes) { const M = new DOMMatrix().scale(sx, sy); L.shapes = L.shapes.map(s => { const t = transformShape(s, M); if (s.type === 'path') t.sw = s.sw * Math.sqrt(sx * sy); return t; }); }
  }
  doc.w = w; doc.h = h; doc.comp = makeCanvas(w, h); doc.setSelection(null); doc.markDirty(); doc.view.fitted = false; fitView();
  app.push('画像解像度');
}
async function canvasSizeDialog() {
  const doc = app.doc;
  const v = await dialog('カンバスサイズ', [
    { k: 'w', label: '幅 (px)', type: 'number', min: 1, max: 30000, value: doc.w },
    { k: 'h', label: '高さ (px)', type: 'number', min: 1, max: 30000, value: doc.h },
    { k: 'anchor', label: '基準位置', type: 'select', value: 'c', choices: [['tl', '左上'], ['t', '上'], ['tr', '右上'], ['l', '左'], ['c', '中央'], ['r', '右'], ['bl', '左下'], ['b', '下'], ['br', '右下']] },
  ]);
  if (!v) return;
  commitPending();
  const w = Math.round(v.w), h = Math.round(v.h), a = v.anchor;
  const ox = a.includes('l') ? 0 : a.includes('r') ? w - doc.w : Math.round((w - doc.w) / 2);
  const oy = a.includes('t') ? 0 : a.includes('b') ? h - doc.h : Math.round((h - doc.h) / 2);
  resizeDoc(doc, w, h, ox, oy); app.push('カンバスサイズ');
}
function transformCanvas(kind) {
  const doc = app.doc; commitPending();
  const W = doc.w, H = doc.h, rot = kind === 'cw' || kind === 'ccw';
  const nw = rot ? H : W, nh = rot ? W : H;
  const M = { cw: new DOMMatrix([0, 1, -1, 0, H, 0]), ccw: new DOMMatrix([0, -1, 1, 0, 0, W]), r180: new DOMMatrix([-1, 0, 0, -1, W, H]), fh: new DOMMatrix([-1, 0, 0, 1, W, 0]), fv: new DOMMatrix([1, 0, 0, -1, 0, H]) }[kind];
  const tc = (src) => { const c = makeCanvas(nw, nh), g = c.getContext('2d'); g.setTransform(M); g.drawImage(src, 0, 0); return c; };
  for (const L of doc.layers) {
    if (L.canvas) L.canvas = tc(L.canvas);
    if (L.mask) L.mask = tc(L.mask);
    L._shared = L._maskShared = false;
    if (L.shapes) L.shapes = L.shapes.map(s => flipFix(transformShape(s, M), M));
  }
  if (doc.selection) doc.setSelection(tc(doc.selection));
  doc.w = nw; doc.h = nh; doc.comp = makeCanvas(nw, nh); doc.markDirty(); doc.view.fitted = false; fitView();
  app.push('カンバスの回転・反転');
}
// 反転時、テキストが鏡像にならないよう回転だけ反映
function flipFix(s, M) { if (s.type === 'text' && M.a * M.d - M.b * M.c < 0) { s.rot = 0; } return s; }
function transformLayer(kind) {
  const doc = app.doc; commitPending();
  const sh = selectedShapes();
  const L = doc.active; if (!L || L.locked) return;
  let b;
  if (sh.length) b = unionBounds(sh.map(shapeBounds));
  else if (L.type === 'vector') b = unionBounds(L.shapes.map(shapeBounds));
  else b = doc.selection ? doc.selBounds : alphaBounds(L.canvas);
  if (!b) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const R = { cw: [0, 1, -1, 0], ccw: [0, -1, 1, 0], r180: [-1, 0, 0, -1], fh: [-1, 0, 0, 1], fv: [1, 0, 0, -1] }[kind];
  const M = new DOMMatrix().translate(cx, cy).multiply(new DOMMatrix([...R, 0, 0])).translate(-cx, -cy);
  if (L.type === 'vector') {
    L.shapes = L.shapes.map(s => (!sh.length || doc.selShapes.has(s.id)) ? flipFix(transformShape(s, M), M) : s);
    app.tools.select.syncBox?.();
  } else {
    const f = new (app.RasterFloat)(doc, L);
    f.box.t = { tx: 0, ty: 0, sx: kind === 'fh' ? -1 : 1, sy: kind === 'fv' ? -1 : 1, rot: kind === 'cw' ? Math.PI / 2 : kind === 'ccw' ? -Math.PI / 2 : kind === 'r180' ? Math.PI : 0 };
    app.float = f; f.commit('レイヤーの回転・反転'); return;
  }
  doc.markDirty(); app.push('回転・反転');
}
function trimCanvas() {
  const doc = app.doc; commitPending();
  const b = alphaBounds(doc.flatten());
  if (!b) return;
  resizeDoc(doc, b.w, b.h, -b.x, -b.y); app.push('トリミング');
}
function cropToSelection() {
  const doc = app.doc; const b = doc.selBounds;
  if (!b) { toast('選択範囲がありません'); return; }
  app.cropTo(b);
}

// ======================= レイヤー =======================
function layerOp(op) {
  const doc = app.doc; if (!doc) return;
  commitPending();
  const L = doc.active, i = doc.indexOf(L);
  switch (op) {
    case 'newRaster': doc.newRaster(); app.push('新規レイヤー'); break;
    case 'newVector': doc.newVector(); app.push('新規ベクターレイヤー'); break;
    case 'dup': {
      if (!L) return;
      if (L.type === 'raster' && doc.selection) { // 選択範囲をコピーしたレイヤー
        const N = new Layer(doc, 'raster', { name: L.name + ' のコピー' }), g = N.canvas.getContext('2d');
        g.drawImage(L.canvas, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.selection, 0, 0);
        doc.addLayer(N); app.push('選択範囲をコピーしたレイヤー'); break;
      }
      const N = new Layer(doc, L.type, { name: L.name + ' のコピー', opacity: L.opacity, blend: L.blend, canvas: L.canvas ? cloneCanvas(L.canvas) : null, shapes: L.shapes ? structuredClone(L.shapes).map(s => ({ ...s, id: s.id + 'd' })) : null, mask: L.mask ? cloneCanvas(L.mask) : null });
      doc.addLayer(N); app.push('レイヤーを複製'); break;
    }
    case 'delete':
      if (!L) return;
      doc.layers.splice(i, 1); doc.activeId = doc.layers[Math.max(0, i - 1)]?.id; doc.markDirty(); app.push('レイヤーを削除'); break;
    case 'up': if (i < doc.layers.length - 1) { doc.layers.splice(i, 1); doc.layers.splice(i + 1, 0, L); doc.markDirty(); app.push('重ね順'); } break;
    case 'down': if (i > 0) { doc.layers.splice(i, 1); doc.layers.splice(i - 1, 0, L); doc.markDirty(); app.push('重ね順'); } break;
    case 'top': doc.layers.splice(i, 1); doc.layers.push(L); doc.markDirty(); app.push('重ね順'); break;
    case 'bottom': doc.layers.splice(i, 1); doc.layers.unshift(L); doc.markDirty(); app.push('重ね順'); break;
    case 'rasterize': {
      if (!L || L.type !== 'vector') return;
      const N = new Layer(doc, 'raster', { name: L.name, opacity: L.opacity, blend: L.blend, mask: L.mask, visible: L.visible });
      N.canvas.getContext('2d').drawImage(doc.layerImage(L), 0, 0);
      doc.layers[i] = N; doc.activeId = N.id; doc.markDirty(); app.push('ラスタライズ'); break;
    }
    case 'mergeDown': {
      if (!L || i === 0) return;
      const B = doc.layers[i - 1];
      const N = new Layer(doc, 'raster', { name: B.name, blend: B.blend, visible: B.visible });
      const tmp = new Doc(doc.w, doc.h), saved = B.blend;
      B.blend = 'source-over'; tmp.layers = [B, L]; tmp.composite(N.canvas); B.blend = saved;
      doc.layers.splice(i - 1, 2, N); doc.activeId = N.id; doc.markDirty(); app.push('下のレイヤーと結合'); break;
    }
    case 'mergeVisible': {
      const vis = doc.layers.filter(l => l.visible); if (vis.length < 2) return;
      const N = new Layer(doc, 'raster', { name: '結合' }); doc.composite(N.canvas);
      const top = vis[vis.length - 1];
      doc.layers = doc.layers.flatMap(l => l === top ? [N] : l.visible ? [] : [l]);
      doc.activeId = N.id; doc.markDirty(); app.push('表示レイヤーを結合'); break;
    }
    case 'flatten': {
      const N = new Layer(doc, 'raster', { name: '背景', canvas: doc.flatten('#ffffff') });
      doc.layers = [N]; doc.activeId = N.id; doc.markDirty(); app.push('画像を統合'); break;
    }
    case 'maskAll': case 'maskSel': {
      if (!L) return;
      const m = makeCanvas(doc.w, doc.h), g = m.getContext('2d');
      if (op === 'maskSel' && doc.selection) g.drawImage(doc.selection, 0, 0); else { g.fillStyle = '#fff'; g.fillRect(0, 0, doc.w, doc.h); }
      L.mask = m; L.maskEnabled = true; L.editMask = true; doc.markDirty(); app.push('レイヤーマスク'); toast('マスク編集中：黒で隠す・白で表示（ブラシ/消しゴム）'); break;
    }
    case 'maskDelete': if (L?.mask) { L.mask = null; L.editMask = false; doc.markDirty(); app.push('マスクを削除'); } break;
    case 'maskApply': {
      if (!L?.mask || L.type !== 'raster') return;
      const g = L.ctx(); g.save(); g.globalCompositeOperation = 'destination-in'; g.drawImage(L.mask, 0, 0); g.restore();
      L.mask = null; L.editMask = false; doc.markDirty(); app.push('マスクを適用'); break;
    }
    case 'maskToggle': if (L?.mask) { L.maskEnabled = !L.maskEnabled; doc.markDirty(); app.push('マスク有効/無効'); } break;
    case 'selFromAlpha': {
      if (!L) return;
      const c = makeCanvas(doc.w, doc.h); c.getContext('2d').drawImage(doc.layerImage(L), 0, 0);
      doc.setSelection(alphaBounds(c) ? c : null); app.push('選択範囲を読み込む'); break;
    }
  }
  app.refresh();
}

// ======================= 選択範囲 =======================
function selectOp(op) {
  const doc = app.doc; if (!doc) return;
  commitPending();
  const full = () => { const c = makeCanvas(doc.w, doc.h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, doc.w, doc.h); return c; };
  switch (op) {
    case 'all':
      if (doc.active?.type === 'vector' && ['select', 'direct'].includes(app.tool.id)) { doc.active.shapes.forEach(s => doc.selShapes.add(s.id)); app.tool.syncBox?.(); app.refresh(); app.requestRender(); return; }
      doc.setSelection(full()); app.push('すべてを選択'); break;
    case 'none':
      if (doc.selShapes.size) { doc.selShapes.clear(); app.tool.syncBox?.(); }
      if (doc.selection) { doc._lastSel = doc.selection; doc.setSelection(null); app.push('選択を解除'); }
      break;
    case 'reselect': if (doc._lastSel) { doc.setSelection(doc._lastSel); app.push('再選択'); } break;
    case 'inverse': doc.setSelection(doc.selection ? invertMask(doc.selection) : full()); app.push('選択範囲を反転'); break;
  }
  app.refresh(); app.requestRender();
}
async function selectModify(kind) {
  const doc = app.doc; if (!doc?.selection) { toast('選択範囲がありません'); return; }
  const v = await dialog({ feather: '境界をぼかす', expand: '選択範囲を拡張', contract: '選択範囲を縮小', border: '境界線（選択範囲）' }[kind], [{ k: 'r', label: '半径 (px)', type: 'number', min: 0.5, max: 500, value: 4 }]);
  if (!v) return;
  let c;
  if (kind === 'feather') { c = makeCanvas(doc.w, doc.h); const g = c.getContext('2d'); g.filter = `blur(${v.r / 2}px)`; g.drawImage(doc.selection, 0, 0); }
  if (kind === 'expand') c = dilate(doc.selection, v.r);
  if (kind === 'contract') c = erode(doc.selection, v.r);
  if (kind === 'border') { c = dilate(doc.selection, v.r / 2); const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-out'; g.drawImage(erode(doc.selection, v.r / 2), 0, 0); }
  doc.setSelection(alphaBounds(c) ? c : null); app.push('選択範囲を変更');
}
async function colorRange() {
  const doc = app.doc;
  const v = await dialog('色域指定', [{ k: 'color', label: '色', type: 'color', value: app.fg }, { k: 'fuzz', label: '許容量', type: 'range', min: 0, max: 200, value: 40 }]);
  if (!v) return;
  const [r, g, b] = hexToRgb(v.color), src = doc.composite(makeCanvas(doc.w, doc.h)).getContext('2d').getImageData(0, 0, doc.w, doc.h).data;
  const c = makeCanvas(doc.w, doc.h), cg = c.getContext('2d'), id = cg.createImageData(doc.w, doc.h);
  for (let i = 0; i < src.length; i += 4) {
    const d = Math.hypot(src[i] - r, src[i + 1] - g, src[i + 2] - b);
    const a = d <= v.fuzz ? 255 : d <= v.fuzz * 1.5 ? 255 * (1 - (d - v.fuzz) / (v.fuzz * 0.5)) : 0;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = 255; id.data[i + 3] = a * (src[i + 3] / 255);
  }
  cg.putImageData(id, 0, 0);
  combineSelection(doc, c, 'new');
}

// ======================= オブジェクト（ベクター） =======================
function needShapes(n = 1) {
  const sh = selectedShapes();
  if (sh.length < n) { toast(n > 1 ? `ベクター図形を ${n} つ以上選択してください（選択ツール V で Shift+クリック）` : 'ベクター図形を選択してください'); return null; }
  return sh;
}
function arrange(kind) {
  const doc = app.doc, sh = selectedShapes();
  if (!sh.length) { layerOp({ front: 'top', forward: 'up', backward: 'down', back: 'bottom' }[kind]); return; }
  const L = doc.active, sel = (s) => doc.selShapes.has(s.id);
  let arr = L.shapes;
  if (kind === 'front') arr = [...arr.filter(s => !sel(s)), ...arr.filter(sel)];
  if (kind === 'back') arr = [...arr.filter(sel), ...arr.filter(s => !sel(s))];
  if (kind === 'forward') for (let i = arr.length - 2; i >= 0; i--) if (sel(arr[i]) && !sel(arr[i + 1])) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
  if (kind === 'backward') for (let i = 1; i < arr.length; i++) if (sel(arr[i]) && !sel(arr[i - 1])) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
  L.shapes = [...arr]; doc.markDirty(); app.push('重ね順');
}
function align(kind) {
  const doc = app.doc, sh = needShapes(1); if (!sh) return;
  const bs = sh.map(shapeBounds), all = sh.length > 1 ? unionBounds(bs) : { x: 0, y: 0, w: doc.w, h: doc.h };
  const L = doc.active, moves = new Map();
  if (kind === 'dh' || kind === 'dv') {
    if (sh.length < 3) { toast('分布には 3 つ以上選択してください'); return; }
    const k = kind === 'dh' ? 'x' : 'y', sz = kind === 'dh' ? 'w' : 'h';
    const order = sh.map((s, i) => ({ s, b: bs[i] })).sort((a, b) => (a.b[k] + a.b[sz] / 2) - (b.b[k] + b.b[sz] / 2));
    const c0 = order[0].b[k] + order[0].b[sz] / 2, c1 = order[order.length - 1].b[k] + order[order.length - 1].b[sz] / 2;
    order.forEach((o, i) => { const tgt = c0 + (c1 - c0) * i / (order.length - 1), cur = o.b[k] + o.b[sz] / 2; moves.set(o.s.id, kind === 'dh' ? [tgt - cur, 0] : [0, tgt - cur]); });
  } else sh.forEach((s, i) => {
    const b = bs[i];
    const dx = kind === 'l' ? all.x - b.x : kind === 'hc' ? all.x + all.w / 2 - (b.x + b.w / 2) : kind === 'r' ? all.x + all.w - (b.x + b.w) : 0;
    const dy = kind === 't' ? all.y - b.y : kind === 'vc' ? all.y + all.h / 2 - (b.y + b.h / 2) : kind === 'b' ? all.y + all.h - (b.y + b.h) : 0;
    moves.set(s.id, [dx, dy]);
  });
  L.shapes = L.shapes.map(s => moves.has(s.id) ? transformShape(s, new DOMMatrix().translate(...moves.get(s.id))) : s);
  app.tools.select.syncBox?.(); doc.markDirty(); app.push('整列');
}
function pathfinder(op) {
  const doc = app.doc, sh = needShapes(2); if (!sh) return;
  if (sh.some(s => s.type !== 'path')) { toast('文字は図形の合成に使えません'); return; }
  const L = doc.active;
  const ordered = L.shapes.filter(s => doc.selShapes.has(s.id));
  let res;
  try { res = booleanOp(ordered, op); } catch (e) { console.error(e); toast('合成に失敗しました'); return; }
  if (!res) return;
  const idx = L.shapes.indexOf(ordered[0]);
  L.shapes = L.shapes.filter(s => !doc.selShapes.has(s.id));
  L.shapes.splice(Math.min(idx, L.shapes.length), 0, res);
  doc.selShapes = new Set([res.id]); app.tools.select.syncBox?.(); doc.markDirty();
  app.push({ unite: '合体', subtract: '前面で型抜き', intersect: '交差', exclude: '中マド' }[op]);
}
function compound(make) {
  const doc = app.doc, L = doc.active;
  if (make) {
    const sh = needShapes(2); if (!sh) return;
    const ps = L.shapes.filter(s => doc.selShapes.has(s.id) && s.type === 'path');
    const res = { ...structuredClone(ps[0]), subpaths: ps.flatMap(s => structuredClone(s.subpaths)), rule: 'evenodd' };
    const idx = L.shapes.indexOf(ps[0]);
    L.shapes = L.shapes.filter(s => !ps.includes(s)); L.shapes.splice(idx, 0, res);
    doc.selShapes = new Set([res.id]);
  } else {
    const sh = needShapes(1); if (!sh) return;
    const out = [];
    for (const s of L.shapes) {
      if (doc.selShapes.has(s.id) && s.type === 'path' && s.subpaths.length > 1) s.subpaths.forEach((sp, i) => out.push({ ...structuredClone(s), id: s.id + '_' + i, subpaths: [structuredClone(sp)], rule: 'nonzero' }));
      else out.push(s);
    }
    L.shapes = out; doc.selShapes.clear();
  }
  app.tools.select.syncBox?.(); doc.markDirty(); app.push(make ? '複合パス' : '複合パスを解除');
}
function outlineStroke() {
  const doc = app.doc, sh = needShapes(1); if (!sh) return;
  // 線を塗りに：線の外形を画像から追跡する代わりに、線幅ぶんの輪郭を paper.js で近似
  toast('「線のアウトライン」は今後対応予定です'); void doc;
}
async function transformDialog() {
  const doc = app.doc, sh = needShapes(1); if (!sh) return;
  const b = unionBounds(sh.map(shapeBounds));
  const v = await dialog('変形（数値指定）', [
    { k: 'x', label: 'X', type: 'number', value: +b.x.toFixed(2) }, { k: 'y', label: 'Y', type: 'number', value: +b.y.toFixed(2) },
    { k: 'w', label: '幅', type: 'number', value: +b.w.toFixed(2) }, { k: 'h', label: '高さ', type: 'number', value: +b.h.toFixed(2) },
    { k: 'rot', label: '回転 (度)', type: 'number', value: 0 },
  ]);
  if (!v) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const M = new DOMMatrix().translate(v.x + v.w / 2, v.y + v.h / 2).rotate(v.rot).scale(v.w / b.w, v.h / b.h).translate(-cx, -cy);
  const L = doc.active; L.shapes = L.shapes.map(s => doc.selShapes.has(s.id) ? transformShape(s, M) : s);
  app.tools.select.syncBox?.(); doc.markDirty(); app.push('変形');
}

// ======================= メニュー =======================
const ADJ_KEYS = { brightness: '', levels: 'Ctrl+L', curves: 'Ctrl+M', exposure: '', hsl: 'Ctrl+U', vibrance: '', colorBalance: 'Ctrl+B', bw: 'Ctrl+Alt+Shift+B', photoFilter: '', threshold: '', posterize: '', invert: 'Ctrl+I', desaturate: 'Ctrl+Shift+U', autoTone: 'Ctrl+Shift+L' };
const need = (fn) => () => { if (!app.doc) { toast('ドキュメントを開いてください'); return; } fn(); };
let MENUS = [];
const ck = (on, label) => (on ? '✓ ' : '　 ') + label;
const menuDefs = () => [
  ['ファイル', [
    ['新規…', 'Ctrl+N', () => newDocDialogP(newDoc)],
    ['デザイン自動作成（チラシ・説明書）…', 'Ctrl+Alt+N', async () => (await DESIGN()).openDesignWizard()],
    ['テンプレートから新規…', 'Ctrl+Shift+T', async () => (await DESIGN()).openTemplates()], ['開く…', 'Ctrl+O', async () => { for (const f of await pickFiles(OPEN_ACCEPT)) await openFile(f); }],
    ['配置（レイヤーとして読み込み）…', 'Ctrl+Shift+P', need(async () => { for (const f of await pickFiles(OPEN_ACCEPT)) await placeIntoDoc(f); })],
    '-', ['保存', 'Ctrl+S', need(() => saveDoc(false))], ['別名で保存…', 'Ctrl+Shift+S', need(() => saveDoc(true))],
    ['書き出し…', 'Ctrl+Alt+Shift+S', need(exportDialog)],
    ['PNG ですばやく書き出し', 'Ctrl+Alt+Shift+W', need(async () => { commitPending(); await saveBlob(() => exportBlob(app.doc, 'png'), app.doc.name + '.png', 'png'); })],
    '-', ['閉じる', 'Ctrl+W', need(() => closeDoc())],
  ]],
  ['編集', [
    ['取り消し', 'Ctrl+Z', need(() => { commitAbort(); app.doc.history.undo(); })], ['やり直し', 'Ctrl+Shift+Z', need(() => { commitAbort(); app.doc.history.redo(); })],
    '-', ['カット', 'Ctrl+X', need(() => copy(true))], ['コピー', 'Ctrl+C', need(() => copy())], ['結合部分をコピー', 'Ctrl+Shift+C', need(() => copy(false, true))],
    ['ペースト', 'Ctrl+V', null, true], ['消去', 'Delete', need(() => clearSel())],
    '-', ['塗りつぶし…', 'Shift+F5', need(fillDialog)], ['境界線を描く…', '', need(strokeSelDialog)],
    '-', ['自由変形', 'Ctrl+T', need(startFreeTransform)],
    ['変形', [
      ['90° 回転（時計回り）', '', need(() => transformLayer('cw'))], ['90° 回転（反時計回り）', '', need(() => transformLayer('ccw'))], ['180° 回転', '', need(() => transformLayer('r180'))],
      ['水平方向に反転', '', need(() => transformLayer('fh'))], ['垂直方向に反転', '', need(() => transformLayer('fv'))],
    ]],
  ]],
  ['イメージ', [
    ['写真現像（色・明るさ・HDR 風）…', 'Ctrl+Shift+A', need(() => openDevelop())],
    ['自動補正（ワンタッチ）', 'Ctrl+Shift+B', need(() => openDevelop({ autoApply: true }))],
    '-',
    ['色調補正', Object.entries(ADJUSTMENTS).map(([k, d]) => [d.name + (d.fields ? '…' : ''), ADJ_KEYS[k] || '', need(() => runEffect(d))])],
    '-', ['画像解像度（サイズ・ppi）…', 'Ctrl+Alt+I', need(() => { commitPending(); imageSizeDialogP(app.doc, resampleDoc); })], ['カンバスサイズ…', 'Ctrl+Alt+C', need(canvasSizeDialog)],
    ['画像の回転', [
      ['90° 時計回り', '', need(() => transformCanvas('cw'))], ['90° 反時計回り', '', need(() => transformCanvas('ccw'))], ['180°', '', need(() => transformCanvas('r180'))],
      ['カンバスを左右反転', '', need(() => transformCanvas('fh'))], ['カンバスを上下反転', '', need(() => transformCanvas('fv'))],
    ]],
    ['選択範囲で切り抜き', '', need(cropToSelection)], ['トリミング（透明部分）', '', need(trimCanvas)],
  ]],
  ['レイヤー', [
    ['新規レイヤー', 'Ctrl+Shift+N', need(() => layerOp('newRaster'))], ['新規ベクターレイヤー', 'Ctrl+Alt+Shift+N', need(() => layerOp('newVector'))],
    ['レイヤーを複製', 'Ctrl+J', need(() => layerOp('dup'))], ['レイヤーを削除', '', need(() => layerOp('delete'))],
    '-', ['レイヤーマスク', [
      ['すべて表示', '', need(() => layerOp('maskAll'))], ['選択範囲を表示', '', need(() => layerOp('maskSel'))],
      ['マスクを有効/無効', '', need(() => layerOp('maskToggle'))], ['マスクを適用', '', need(() => layerOp('maskApply'))], ['マスクを削除', '', need(() => layerOp('maskDelete'))],
    ]],
    ['画像を差し替え（写真枠）…', '', need(async () => { const [f] = await pickFiles('image/*', false); if (f) (await DESIGN()).replaceFrameImage(f); })],
    ['背景を削除（AI）', '', need(async () => (await AI()).removeBackground())],
    ['背景をぼかす（AI・ポートレート風）…', '', need(async () => { const v = await dialog('背景をぼかす', [{ k: 'a', label: 'ぼかしの強さ', type: 'range', min: 0.3, max: 4, step: 0.1, value: 1.2 }]); if (v) (await AI()).blurBackground(v.a / 100); })],
    ['ラスタライズ', '', need(() => layerOp('rasterize'))], ['透明部分から選択範囲', '', need(() => layerOp('selFromAlpha'))],
    '-', ['重ね順', [
      ['最前面へ', 'Ctrl+Shift+]', need(() => arrange('front'))], ['前面へ', 'Ctrl+]', need(() => arrange('forward'))],
      ['背面へ', 'Ctrl+[', need(() => arrange('backward'))], ['最背面へ', 'Ctrl+Shift+[', need(() => arrange('back'))],
    ]],
    '-', ['下のレイヤーと結合', 'Ctrl+E', need(() => layerOp('mergeDown'))], ['表示レイヤーを結合', 'Ctrl+Shift+E', need(() => layerOp('mergeVisible'))], ['画像を統合', '', need(() => layerOp('flatten'))],
  ]],
  ['選択範囲', [
    ['被写体を選択（AI）', 'Ctrl+Alt+Shift+A', need(async () => (await AI()).selectSubject('subject'))],
    ['人物を選択（AI）', '', need(async () => (await AI()).selectSubject('person'))],
    ['空を選択（AI）', '', need(async () => (await AI()).selectSky())],
    '-',
    ['すべてを選択', 'Ctrl+A', need(() => selectOp('all'))], ['選択を解除', 'Ctrl+D', need(() => selectOp('none'))], ['再選択', 'Ctrl+Shift+D', need(() => selectOp('reselect'))],
    ['選択範囲を反転', 'Ctrl+Shift+I', need(() => selectOp('inverse'))], '-', ['色域指定…', '', need(colorRange)],
    ['境界をぼかす…', 'Shift+F6', need(() => selectModify('feather'))], ['拡張…', '', need(() => selectModify('expand'))], ['縮小…', '', need(() => selectModify('contract'))], ['境界線…', '', need(() => selectModify('border'))],
  ]],
  ['オブジェクト', [
    ['変形（数値指定）…', 'Ctrl+Shift+M', need(transformDialog)],
    ['整列', [
      ['左揃え', '', need(() => align('l'))], ['水平中央', '', need(() => align('hc'))], ['右揃え', '', need(() => align('r'))],
      ['上揃え', '', need(() => align('t'))], ['垂直中央', '', need(() => align('vc'))], ['下揃え', '', need(() => align('b'))],
      '-', ['水平方向に分布', '', need(() => align('dh'))], ['垂直方向に分布', '', need(() => align('dv'))],
    ]],
    ['図形の合成', [
      ['合体', '', need(() => pathfinder('unite'))], ['前面オブジェクトで型抜き', '', need(() => pathfinder('subtract'))],
      ['交差', '', need(() => pathfinder('intersect'))], ['中マド', '', need(() => pathfinder('exclude'))],
    ]],
    ['複合パスを作成', 'Ctrl+8', need(() => compound(true))], ['複合パスを解除', 'Ctrl+Alt+Shift+8', need(() => compound(false))],
    ['線のアウトライン', '', need(outlineStroke)],
    '-', ['トンボ（トリムマーク）を作成…', 'Ctrl+Alt+Shift+M', need(() => { commitPending(); const sh = app.doc.active?.type === 'vector' ? selectedShapes() : []; trimMarksDialog(app.doc, { selBounds: sh.length ? unionBounds(sh.map(shapeBounds)) : null, resizeDoc }); })],
  ]],
  ['フィルター', Object.values(FILTERS).map(d => [d.name + (d.fields ? '…' : ''), '', need(() => runEffect(d))])],
  ['表示', [
    ['ズームイン', 'Ctrl+=', need(() => setZoom(app.doc.view.zoom * 1.25))], ['ズームアウト', 'Ctrl+-', need(() => setZoom(app.doc.view.zoom / 1.25))],
    ['画面サイズに合わせる', 'Ctrl+0', need(() => fitView())], ['100%', 'Ctrl+1', need(() => setZoom(1))],
    '-', [ck(app.outline, 'アウトライン表示（線だけで見る）'), 'Ctrl+Y', need(() => toggle('outline'))],
    '-', [ck(app.showRulers, '定規'), 'Ctrl+R', () => toggle('showRulers', 'maxwell.rulers')],
    ['定規の単位', UNITS.map(([k, l]) => [ck(app.units === k, `${l}（${k}）`), '', () => setUnits(k)])],
    '-', [ck(app.showGuides, 'ガイドを表示'), 'Ctrl+;', () => toggle('showGuides')],
    [ck(app.guidesLocked, 'ガイドをロック'), 'Ctrl+Alt+;', () => toggle('guidesLocked')],
    ['新規ガイド（数値で）…', '', need(() => newGuideDialog(app.doc))],
    ['ガイドレイアウト（段組み）…', '', need(() => guideLayoutDialog(app.doc))],
    ['ガイドを消去', '', need(() => { if (app.doc.guides.length) { app.doc.guides = []; app.push('ガイドを消去'); app.requestRender(); } })],
    '-', [ck(app.snap.on, 'スナップ（ドラッグ中は Ctrl で一時解除）'), '', () => toggleSnap('on')],
    ['スナップ先', [
      [ck(app.snap.guides, 'ガイド'), '', () => toggleSnap('guides')],
      [ck(app.snap.doc, 'ドキュメントの端と中心'), '', () => toggleSnap('doc')],
      [ck(app.snap.objects, '他の図形・画像の端と中心・アンカー'), '', () => toggleSnap('objects')],
      [ck(app.snap.grid, 'グリッド（表示中のとき）'), '', () => toggleSnap('grid')],
      [ck(app.snap.ticks, '定規の目盛り'), '', () => toggleSnap('ticks')],
      [ck(app.snap.pixel, 'ピクセル（整数の位置）'), '', () => toggleSnap('pixel')],
    ]],
    '-', [ck(app.showGrid, 'グリッド'), "Ctrl+'", () => toggle('showGrid')],
    ['グリッド間隔…', '', async () => { const v = await dialog('グリッド', [{ k: 's', label: '間隔 (px)', type: 'number', min: 2, max: 1000, value: app.gridSize }]); if (v) { app.gridSize = v.s; app.requestRender(); } }],
  ]],
  ['ヘルプ', [['キーボードショートカット', 'F1', showShortcuts], ['Maxwell について', '', showAbout]]],
];
const SHORTCUTS = new Map();
function collectShortcuts(items) {
  for (const it of items) {
    if (it === '-') continue;
    const [, key, fn] = it;
    if (Array.isArray(key)) collectShortcuts(key);
    else if (key && fn) SHORTCUTS.set(key, fn);
  }
}
function buildMenus() {
  const mb = $('#menubar'); mb.innerHTML = '';
  const logo = el('div', { class: 'logo', title: 'Maxwell について', onclick: () => showAbout() }); logo.innerHTML = LOGO_SVG + '<span>Maxwell</span>'; mb.append(logo);
  const buildList = (items) => {
    const dd = el('div', { class: 'dropdown' });
    for (const it of items) {
      if (it === '-') { dd.append(el('div', { class: 'sep' })); continue; }
      const [label, key, fn] = it;
      if (Array.isArray(key)) { const mi = el('div', { class: 'mi sub' }, el('span', {}, label)); mi.append(buildList(key)); dd.append(mi); continue; }
      dd.append(el('div', {
        class: 'mi', onclick: (e) => {
          e.stopPropagation(); closeMenus();
          if (fn) fn(); else if (label === 'ペースト') { if (!pasteInternal()) toast('Ctrl+V でクリップボードから貼り付けできます'); }
        },
      }, el('span', {}, label), el('span', { class: 'k' }, key || '')));
    }
    return dd;
  };
  MENUS = menuDefs(); SHORTCUTS.clear();
  for (const [name, items] of MENUS) {
    const m = el('div', { class: 'menu' }, name, buildList(items));
    m.onclick = (e) => { e.stopPropagation(); const open = m.classList.contains('open'); closeMenus(); if (!open) m.classList.add('open'); };
    m.onmouseenter = () => { if (document.querySelector('.menu.open') && !m.classList.contains('open')) { closeMenus(); m.classList.add('open'); } };
    mb.append(m);
    collectShortcuts(items);
  }
}
function closeMenus() { document.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open')); }
document.addEventListener('click', closeMenus);
function showAbout() {
  dialog('Maxwell について', [{ k: 'n', type: 'note', label: [
    'Maxwell — 写真編集（ピクセル）とデザイン（ベクター）を 1 つにまとめた画像編集アプリ。',
    '名前は「マクスウェルの悪魔」から。分かれた 2 つの部屋の間の扉に立ち、行き来を選り分ける小さな悪魔のように、2 つの世界をひとつの扉でつなぐ、という意味を込めています。',
    '',
    '無料・保証なしの個人制作ツールです。画像はすべてこの端末の中で処理され、外部には送信されません。',
    '読み込み：PSD / AI（PDF 互換）/ PDF / SVG / PNG / JPEG / WebP / GIF / BMP / TIFF / ICO / AVIF / .mxw',
    '書き出し：PSD / PDF / SVG / PNG / JPEG / WebP / GIF / BMP / TIFF / ICO / .mxw',
    'ファイル形式の名称は互換性の説明のためのもので、各社の商標です。本アプリは Adobe Inc. ほか各社とは関係ありません。',
    '',
    '使用しているオープンソース：ag-psd（MIT）、PDF.js（Apache-2.0）、jsPDF（MIT）、svg2pdf.js（MIT）、UTIF.js（MIT）、gifenc（MIT）、Paper.js（MIT）、MediaPipe Tasks Vision とそのモデル DeepLab v3・Selfie Multiclass・Interactive Segmenter（Google、Apache-2.0）。同梱フォントは Google Fonts 収録の書体（SIL Open Font License 1.1）',
  ].join('\n') }], { cancel: null });
}
function showShortcuts() {
  const rows = [...SHORTCUTS.keys()].map(k => {
    let label = ''; const find = (items) => { for (const it of items) { if (it === '-') continue; if (Array.isArray(it[1])) find(it[1]); else if (it[1] === k) label = it[0]; } };
    MENUS.forEach(m => find(m[1]));
    return [label, k];
  });
  TOOL_LIST.forEach(t => rows.push([t.name, t.key]));
  rows.push(['手のひら（一時）', 'Space+ドラッグ'], ['ズーム', 'Ctrl+ホイール / Alt+ホイール'], ['ブラシサイズ', '[ / ]'], ['描画色/背景色 入替', 'X'], ['初期色', 'D'], ['変形確定 / 取消', 'Enter / Esc']);
  const box = el('div', { class: 'shortcuts' }, ...rows.map(([l, k]) => el('div', {}, el('span', {}, l), el('b', {}, k))));
  dialog('キーボードショートカット', [], { cancel: null, width: 640 });
  setTimeout(() => document.querySelector('.modal-body:last-of-type')?.append(box), 0);
}

// ======================= キーボード =======================
function isTyping(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
function keyName(e) {
  let k = e.key;
  if (e.code.startsWith('Key')) k = e.code.slice(3);
  else if (e.code.startsWith('Digit')) k = e.code.slice(5);
  else if (k === ';' && !e.shiftKey) k = ';'; // ガイド表示（Ctrl+;）
  else k = { '{': '[', '}': ']', '+': '=', ';': '=', '_': '-', '"': "'", '*': '8', '(': '9', '「': '[', '」': ']' }[k] || k;
  if (k === 'Del') k = 'Delete';
  if (k.length === 1) k = k.toUpperCase();
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k;
}
function commitAbort() {
  if (app.float) app.float.cancel();
  app.tool?.abort?.();
}
document.addEventListener('keydown', (e) => {
  if (isTyping(e) || document.querySelector('.modal-back')) return;
  if (app.developing && !(e.code === 'Space' || ((e.ctrlKey || e.metaKey) && /^(Digit0|Digit1|Equal|Minus|Semicolon)$/.test(e.code)))) return;
  if (e.code === 'Space' && !spaceHeld) { spaceHeld = true; view.style.cursor = 'grab'; e.preventDefault(); return; }
  const doc = app.doc;
  if (doc && app.float) {
    if (e.key === 'Enter') { app.float.commit(); e.preventDefault(); app.requestRender(); return; }
    if (e.key === 'Escape') { app.float.cancel(); e.preventDefault(); return; }
  }
  if (doc && app.tool?.onKey && !e.ctrlKey && !e.metaKey && app.tool.onKey(e)) { e.preventDefault(); app.refresh(); app.requestRender(); return; }
  const k = keyName(e);
  if (k === 'Ctrl+V') return; // paste イベントで処理
  const alias = { 'Ctrl+Y': 'Ctrl+Z', 'Backspace': 'Delete', 'Ctrl+Shift+=': 'Ctrl+=', 'F1': 'F1' };
  const fn = SHORTCUTS.get(k) || (k === 'Ctrl+Y' ? SHORTCUTS.get('Ctrl+Shift+Z') : SHORTCUTS.get(alias[k]));
  if (fn) { e.preventDefault(); fn(); app.requestRender(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'X') { swapColors(); return; }
  if (k === 'D') { resetColors(); return; }
  if (k === '[' || k === ']') {
    const o = app.opts[app.tool.id];
    if (o?.size != null) { o.size = Math.max(1, Math.min(500, Math.round(o.size * (k === ']' ? 1.15 : 1 / 1.15)) + (k === ']' ? 1 : 0))); renderOptions(); app.requestRender(); }
    return;
  }
  if (k === 'G') { app.setTool(app.tool?.id === 'bucket' ? 'gradient' : 'bucket'); return; }
  if (k === 'W') { app.setTool(app.tool?.id === 'wand' ? 'objsel' : 'wand'); return; }
  const t = TOOL_LIST.find(t => t.key === k);
  if (t) { commitPendingForToolSwitch(); app.setTool(t.id); }
});
function commitPendingForToolSwitch() { if (app.float) app.float.commit(); }
document.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceHeld = false; view.style.cursor = typeof app.tool?.cursor === 'string' ? app.tool.cursor : 'default'; } });
window.addEventListener('beforeunload', (e) => { if (app.docs.some(d => d.modified)) { e.preventDefault(); e.returnValue = ''; } });

// ======================= タブ・ステータス =======================
function renderTabs() {
  const t = $('#tabs'); t.innerHTML = '';
  for (const d of app.docs) {
    t.append(el('div', { class: 'tab' + (d === app.doc ? ' on' : ''), onclick: () => switchDoc(d) },
      `${d.name}${d.modified ? ' *' : ''}  ${Math.round(d.view.zoom * 100)}%`,
      el('span', { class: 'x', title: '閉じる', onclick: (e) => { e.stopPropagation(); closeDoc(d); } }, '×')));
  }
  vp.querySelector('.empty-hint')?.remove();
  if (!app.docs.length) {
    vp.append(el('div', { class: 'empty-hint' }, 'ドキュメントがありません',
      el('div', { class: 'row' }, el('button', { class: 'primary', onclick: () => newDocDialogP(newDoc) }, '新規作成'), el('button', { onclick: () => SHORTCUTS.get('Ctrl+O')() }, '開く…')),
      el('div', {}, 'ファイルをここにドラッグ＆ドロップしても開けます')));
  }
}
function updateStatus() {
  const doc = app.doc;
  if (doc) {
    const mm = (px) => (px / doc.ppi * 25.4).toFixed(1);
    $('#st-doc').textContent = `${doc.w} × ${doc.h} px（${mm(doc.w)} × ${mm(doc.h)} mm・${doc.ppi} ppi）`;
  } else $('#st-doc').textContent = '';
  const z = $('#st-zoom'); if (doc && document.activeElement !== z) z.value = Math.round(doc.view.zoom * 100);
  renderTabsLight();
}
let tabTimer; function renderTabsLight() { clearTimeout(tabTimer); tabTimer = setTimeout(renderTabs, 150); }
function buildStatus() {
  const z = el('input', { type: 'number', id: 'st-zoom', min: 1, max: 6400 });
  z.onchange = () => app.doc && setZoom(+z.value / 100);
  const snapBtn = el('button', { id: 'st-snap', class: 'stbtn', title: 'スナップ（クリックで切り替え・右クリックで吸着先を選ぶ）', onclick: () => toggleSnap('on') });
  snapBtn.oncontextmenu = (e) => { e.preventDefault(); snapMenu(e); };
  const unitSel = el('select', { id: 'st-unit', title: '定規・座標の単位' }, ...UNITS.map(([k, l]) => el('option', { value: k }, k)));
  unitSel.value = app.units; unitSel.onchange = () => setUnits(unitSel.value);
  $('#status').append(el('span', {}, 'ズーム ', z, ' %'), el('span', { id: 'st-doc' }), el('span', { id: 'st-pos' }), el('span', { style: { marginLeft: 'auto', display: 'flex', gap: '8px', alignItems: 'center' } }, unitSel, snapBtn, el('span', { id: 'st-hint' }, 'F1：ショートカット一覧')));
  renderSnapButton();
}
function renderSnapButton() { const b = $('#st-snap'); if (b) { b.textContent = app.snap.on ? '🧲 スナップ ON' : '🧲 スナップ OFF'; b.classList.toggle('on', app.snap.on); } const u = $('#st-unit'); if (u) u.value = app.units; }
function snapMenu(e) {
  document.querySelector('.unitmenu')?.remove();
  const items = [['guides', 'ガイド'], ['doc', 'ドキュメントの端と中心'], ['objects', '他の図形・画像'], ['grid', 'グリッド'], ['ticks', '定規の目盛り'], ['pixel', 'ピクセル']];
  const m = el('div', { class: 'unitmenu dropdown', style: { left: e.clientX + 'px', bottom: (innerHeight - e.clientY + 6) + 'px', top: 'auto' } },
    ...items.map(([k, l]) => el('div', { class: 'mi', onclick: () => { toggleSnap(k); m.remove(); } }, (app.snap[k] ? '✓ ' : '　 ') + l)));
  document.body.append(m);
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}

// ======================= パネル =======================
const SWATCHES = ['#000000', '#404040', '#808080', '#bfbfbf', '#ffffff', '#ff0000', '#ff8000', '#ffff00', '#80ff00', '#00ff00', '#00ff80', '#00ffff',
  '#0080ff', '#0000ff', '#8000ff', '#ff00ff', '#ff0080', '#800000', '#804000', '#808000', '#008000', '#008080', '#000080', '#800080',
  '#ffcccc', '#ffe5cc', '#ffffcc', '#ccffcc', '#ccffff', '#cce5ff', '#e5ccff', '#ffcce5', '#4a90e2', '#50e3c2', '#f5a623', '#d0021b'];
const panelState = {};
function panel(id, title, body) {
  const p = el('div', { class: 'panel' + (panelState[id] ? ' closed' : '') }, el('h3', { onclick: () => { panelState[id] = !panelState[id]; p.classList.toggle('closed'); } }, title), el('div', { class: 'pbody' }, ...body));
  return p;
}
let refreshQueued = false;
app.refresh = () => { if (!refreshQueued) { refreshQueued = true; requestAnimationFrame(() => { refreshQueued = false; renderPanels(); renderToolbox(); updateStatus(); }); } };

function colorInput(value, on) { const i = el('input', { type: 'color', value: value || '#000000' }); i.oninput = () => on(i.value); return i; }
function renderPanels() {
  const P = $('#panels');
  const scroll = P.scrollTop;
  P.innerHTML = '';
  const doc = app.doc;
  // カラー
  const sw = el('div', { class: 'swatches' }, ...SWATCHES.map(c => el('div', {
    style: { background: c }, title: 'クリック：描画色/塗り　Shift+クリック：線',
    onclick: (e) => {
      const sh = doc ? selectedShapes() : [];
      if (e.shiftKey) { app.stroke = c; app.strokeOn = true; sh.forEach(s => { s.stroke = c; }); }
      else { app.fg = c; app.fill = c; app.fillOn = true; sh.forEach(s => { s.fill = c; }); }
      if (sh.length) { doc.markDirty(); app.push('カラー'); }
      app.refresh(); renderOptions(); app.requestRender();
    },
  })));
  P.append(panel('color', 'カラー', [
    el('div', { class: 'row' }, el('span', { class: 'lbl' }, '描画色'), colorInput(app.fg, v => { app.fg = v; renderToolbox(); }), el('span', { class: 'lbl', style: { width: 'auto' } }, '背景色'), colorInput(app.bg, v => { app.bg = v; renderToolbox(); }),
      el('button', { onclick: swapColors, title: '入替 (X)' }, '⇄')),
    el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'ベクター'), styleControls()),
    sw,
  ]));
  if (!doc) return;
  // プロパティ
  const sh = selectedShapes();
  const props = [];
  if (sh.length) {
    const s0 = sh[0];
    const setAll = (fn, label = 'プロパティ') => { sh.forEach(fn); doc.markDirty(); app.push(label); app.requestRender(); };
    const fo = el('input', { type: 'checkbox', checked: !!s0.fill }), so = el('input', { type: 'checkbox', checked: !!s0.stroke });
    fo.onchange = () => setAll(s => { s.fill = fo.checked ? (s.fill || app.fill) : null; }, '塗り');
    so.onchange = () => setAll(s => { s.stroke = so.checked ? (s.stroke || app.stroke) : null; }, '線');
    props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, `選択 ${sh.length}`), el('label', {}, fo, '塗り'), colorInput(s0.fill, v => setAll(s => { s.fill = v; }, '塗り')), el('label', {}, so, '線'), colorInput(s0.stroke, v => setAll(s => { s.stroke = v; }, '線'))));
    const swi = el('input', { type: 'number', min: 0, max: 500, step: 0.5, value: s0.sw });
    swi.onchange = () => setAll(s => { s.sw = +swi.value; }, '線幅');
    const cap = el('select', {}, ...[['butt', '線端なし'], ['round', '丸型'], ['square', '突出']].map(([v, l]) => el('option', { value: v, selected: s0.cap === v }, l)));
    cap.onchange = () => setAll(s => { s.cap = cap.value; });
    const join = el('select', {}, ...[['miter', 'マイター'], ['round', 'ラウンド'], ['bevel', 'ベベル']].map(([v, l]) => el('option', { value: v, selected: s0.join === v }, l)));
    join.onchange = () => setAll(s => { s.join = join.value; });
    props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, '線幅'), swi, cap, join));
    const dash = el('input', { type: 'text', value: s0.dash || '', placeholder: '例: 6 4', style: { width: '80px' } });
    dash.onchange = () => setAll(s => { s.dash = dash.value.trim(); }, '破線');
    const op = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: s0.opacity ?? 1 });
    op.onchange = () => setAll(s => { s.opacity = +op.value; }, '不透明度');
    props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, '破線'), dash, el('span', {}, '不透明度'), op));
    const b = unionBounds(sh.map(shapeBounds));
    if (b) props.push(el('div', { class: 'row', style: { color: '#999' } }, `X ${b.x.toFixed(1)}  Y ${b.y.toFixed(1)}  W ${b.w.toFixed(1)}  H ${b.h.toFixed(1)}`, el('button', { onclick: transformDialog }, '数値で変形…')));
    const texts = sh.filter(s => s.type === 'text');
    if (texts.length) {
      const t0 = texts[0];
      const setT = (fn) => { texts.forEach(fn); doc.markDirty(); app.push('文字'); app.requestRender(); };
      // フォント：見本を見ながら選ぶ（マウスを乗せると選択中の文字にその場で反映）
      const orig = texts.map(s => s.font);
      const preview = (f) => { texts.forEach((s, i) => { s.font = f || orig[i]; }); doc.ver++; doc.compDirty = true; app.tool?.syncBox?.(); app.requestRender(); };
      const ff = fontButton(t0.font, { sample: t0.text, weight: t0.weight, width: '170px', onPreview: preview, onPick: (f) => { app.font.font = f; setT(s => { s.font = f; }); app.refresh(); } });
      const fs = el('input', { type: 'number', min: 1, max: 2000, value: Math.round(t0.size * 10) / 10 });
      fs.onchange = () => setT(s => { s.size = +fs.value; });
      const fw = el('select', {}, ...[['normal', '標準'], ['bold', '太字'], ['300', '細'], ['900', '極太']].map(([v, l]) => el('option', { value: v, selected: String(t0.weight) === v }, l)));
      fw.onchange = () => setT(s => { s.weight = fw.value; });
      const it = el('input', { type: 'checkbox', checked: t0.italic }); it.onchange = () => setT(s => { s.italic = it.checked; });
      const al = el('select', {}, ...[['left', '左揃え'], ['center', '中央'], ['right', '右揃え']].map(([v, l]) => el('option', { value: v, selected: t0.align === v }, l)));
      al.onchange = () => setT(s => { s.align = al.value; });
      const lh = el('input', { type: 'number', min: 0.5, max: 5, step: 0.05, value: t0.lh }); lh.onchange = () => setT(s => { s.lh = +lh.value; });
      const ls = el('input', { type: 'number', min: -0.5, max: 2, step: 0.01, value: t0.ls || 0, title: '文字の大きさに対する割合（0.1 = 1 割あける）' }); ls.onchange = () => setT(s => { s.ls = +ls.value; });
      const bw = el('input', { type: 'number', min: 0, max: 30000, step: 1, value: Math.round(t0.boxW || 0), title: '0 なら折り返さない' }); bw.onchange = () => setT(s => { s.boxW = Math.max(0, +bw.value) || 0; });
      props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'フォント'), ff, fs, 'px'));
      props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, ''), fw, el('label', {}, it, '斜体'), al, el('span', {}, '行間'), lh));
      props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, ''), el('span', {}, '字間'), ls, el('span', {}, '折り返し幅'), bw, 'px'));
      Object.assign(app.font, { font: t0.font, size: t0.size, weight: t0.weight, italic: t0.italic, align: t0.align });
      void fontString;
    }
  } else if (app.tool?.id === 'text') {
    const ff = fontButton(app.font.font, { width: '170px', onPick: (f) => { app.font.font = f; app.refresh(); } });
    const fs = el('input', { type: 'number', value: app.font.size }); fs.onchange = () => { app.font.size = +fs.value; };
    props.push(el('div', { class: 'row' }, el('span', { class: 'lbl' }, '新規文字'), ff, fs, 'px'));
  } else {
    props.push(el('div', { class: 'row', style: { color: '#888' } }, `ドキュメント ${doc.w} × ${doc.h} px`));
    if (doc.selection && doc.selBounds) { const b = doc.selBounds; props.push(el('div', { class: 'row', style: { color: '#888' } }, `選択範囲 ${b.w} × ${b.h}（${b.x}, ${b.y}）`)); }
  }
  P.append(panel('props', 'プロパティ', props));

  // レイヤー
  const L = doc.active;
  const blend = el('select', { disabled: !L }, ...BLEND_MODES.map(([v, l]) => el('option', { value: v, selected: L?.blend === v }, l)));
  blend.onchange = () => { L.blend = blend.value; doc.markDirty(); app.push('描画モード'); };
  const op = el('input', { type: 'range', min: 0, max: 100, value: Math.round((L?.opacity ?? 1) * 100) });
  const opn = el('span', { style: { width: '32px' } }, op.value + '%');
  op.oninput = () => { L.opacity = op.value / 100; opn.textContent = op.value + '%'; doc.compDirty = true; app.requestRender(); };
  op.onchange = () => { doc.markDirty(); app.push('不透明度'); };
  const list = el('div', { class: 'layers' });
  let dragId = null;
  [...doc.layers].reverse().forEach(layer => {
    const th = el('canvas', { width: 72, height: 56, title: 'Ctrl+クリック：透明部分を選択範囲に' });
    const tg = th.getContext('2d'), k = Math.min(72 / doc.w, 56 / doc.h);
    doc._thumbs ??= new Map();
    let tc = doc._thumbs.get(layer.id);
    if (!tc || tc.ver !== doc.ver) {
      const c = makeCanvas(72, 56); c.getContext('2d').drawImage(doc.layerImage(layer), (72 - doc.w * k) / 2, (56 - doc.h * k) / 2, doc.w * k, doc.h * k);
      tc = { ver: doc.ver, c }; doc._thumbs.set(layer.id, tc);
    }
    tg.drawImage(tc.c, 0, 0);
    th.onclick = (e) => { if (e.ctrlKey || e.metaKey) { e.stopPropagation(); doc.setActive(layer.id); layerOp('selFromAlpha'); } else if (layer.editMask) { layer.editMask = false; app.refresh(); } };
    if (!layer.editMask && layer.mask) th.classList.add('sel');
    let mk = null;
    if (layer.mask) {
      mk = el('canvas', { width: 72, height: 56, class: 'mk' + (layer.editMask ? ' sel' : ''), title: 'クリック：マスクを編集　Shift+クリック：有効/無効' });
      const mg = mk.getContext('2d'); mg.drawImage(layer.mask, (72 - doc.w * k) / 2, (56 - doc.h * k) / 2, doc.w * k, doc.h * k);
      if (!layer.maskEnabled) { mg.strokeStyle = 'red'; mg.lineWidth = 4; mg.beginPath(); mg.moveTo(0, 0); mg.lineTo(72, 56); mg.moveTo(72, 0); mg.lineTo(0, 56); mg.stroke(); }
      mk.onclick = (e) => { e.stopPropagation(); doc.setActive(layer.id); if (e.shiftKey) { doc.setActive(layer.id); layerOp('maskToggle'); } else { layer.editMask = true; app.refresh(); toast('マスク編集中：黒で隠す・白で表示'); } };
    }
    const eye = el('span', { class: 'eye' + (layer.visible ? '' : ' off'), title: '表示/非表示', onclick: (e) => { e.stopPropagation(); layer.visible = !layer.visible; doc.markDirty(); app.push(layer.visible ? '表示' : '非表示'); } }, '👁');
    const nm = el('span', { class: 'nm' }, layer.name);
    nm.ondblclick = (e) => {
      e.stopPropagation();
      const inp = el('input', { type: 'text', value: layer.name, style: { width: '100%' } });
      nm.replaceWith(inp); inp.focus(); inp.select();
      const done = () => { if (inp.value && inp.value !== layer.name) { layer.name = inp.value; app.push('レイヤー名'); } app.refresh(); };
      inp.onblur = done; inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.value = layer.name; inp.blur(); } };
    };
    const lock = el('span', { class: 'lock', title: 'ロック', style: { opacity: layer.locked ? 1 : 0.25 }, onclick: (e) => { e.stopPropagation(); layer.locked = !layer.locked; app.push(layer.locked ? 'ロック' : 'ロック解除'); } }, '🔒');
    const row = el('div', { class: 'layer' + (layer.id === doc.activeId ? ' on' : ''), draggable: 'true' }, eye, th, mk, nm, layer.type === 'vector' ? el('span', { class: 'badge' }, 'V') : null, lock);
    row.onclick = () => { commitPending(); doc.setActive(layer.id); app.tool?.activate?.(); app.refresh(); app.requestRender(); };
    row.ondragstart = (e) => { dragId = layer.id; e.dataTransfer.effectAllowed = 'move'; };
    row.ondragover = (e) => { e.preventDefault(); row.classList.add('dragover'); };
    row.ondragleave = () => row.classList.remove('dragover');
    row.ondrop = (e) => {
      e.preventDefault(); e.stopPropagation(); row.classList.remove('dragover');
      if (dragId == null || dragId === layer.id) return;
      const from = doc.layers.findIndex(l => l.id === dragId); const moving = doc.layers[from];
      doc.layers.splice(from, 1);
      const to = doc.layers.indexOf(layer);
      doc.layers.splice(to + 1, 0, moving);
      doc.markDirty(); app.push('重ね順');
    };
    list.append(row);
  });
  P.append(panel('layers', 'レイヤー', [
    el('div', { class: 'row' }, blend, op, opn),
    list,
    el('div', { class: 'lbtns' },
      el('button', { title: '新規レイヤー (Ctrl+Shift+N)', onclick: () => layerOp('newRaster') }, '＋ラスター'),
      el('button', { title: '新規ベクターレイヤー', onclick: () => layerOp('newVector') }, '＋ベクター'),
      el('button', { title: '複製 (Ctrl+J)', onclick: () => layerOp('dup') }, '複製'),
      el('button', { title: 'レイヤーマスク（選択範囲があればそれを使用）', onclick: () => layerOp(doc.selection ? 'maskSel' : 'maskAll') }, 'マスク'),
      el('button', { title: '上へ', onclick: () => layerOp('up') }, '▲'),
      el('button', { title: '下へ', onclick: () => layerOp('down') }, '▼'),
      el('button', { title: '削除', onclick: () => layerOp('delete') }, '🗑')),
  ]));
  // 履歴
  const h = doc.history;
  const hl = el('div', { class: 'history' }, ...h.states.map((s, i) => el('div', { class: i === h.index ? 'on' : i > h.index ? 'future' : '', onclick: () => { commitAbort(); h.go(i); } }, s.label)));
  P.append(panel('history', 'ヒストリー', [hl]));
  setTimeout(() => { hl.scrollTop = hl.scrollHeight; }, 0);
  P.scrollTop = scroll;
}

// ======================= 起動 =======================
import { RasterFloat } from './tools.js';
app.RasterFloat = RasterFloat;
buildMenus();
buildStatus();
app.setTool('brush');
newDoc(1920, 1080, 'white', '名称未設定', 'raster');
app.docs[0].modified = false;
// 自動保存（ブラウザ内）と、前回の作業の復元
import('./autosave.js').then(m => { app.clearAutosave = m.clear; m.startAutosave(); });

// ---- タッチ端末・狭い画面向けのクイックバー ----
{
  const qb = el('div', { id: 'quickbar' },
    el('button', { title: '取り消し（2 本指タップ）', onclick: () => { if (app.doc) { commitAbort(); app.doc.history.undo(); } } }, '↶'),
    el('button', { title: 'やり直し（3 本指タップ）', onclick: () => { if (app.doc) { commitAbort(); app.doc.history.redo(); } } }, '↷'),
    el('button', { title: '画面に合わせる', onclick: () => app.doc && fitView() }, '⤢'),
    el('button', { title: 'パネルの表示／非表示', onclick: () => document.body.classList.toggle('panels-open') }, '☰'),
  );
  document.body.append(qb);
}

// ---- オフラインで使えるアプリ（PWA）として登録（ブラウザ版のみ）----
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !window.maxwell && !import.meta.env.DEV) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker の登録に失敗', e));
}
app.doc.modified = false;
renderTabs();
app.addDoc = addDoc; app.switchDoc = switchDoc;
window.__app = app; // デバッグ用
// デスクトップ版：関連付けファイルのダブルクリックで開く
window.maxwell?.onOpenFile(({ name, data }) => openFile(new File([data], name)));
// インストールした PWA：ファイルの関連付けから開く
if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { for (const h of p.files || []) openFile(await h.getFile()); });
void maskFromPath;
