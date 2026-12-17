// 単位・定規の目盛り・スナップ（ガイド／ドキュメントの端と中心／他の図形／グリッド／定規の目盛り／ピクセル）
import { app } from './state.js';
import { alphaBounds } from './doc.js';
import { shapeBounds } from './vector.js';

// ---------- 単位 ----------
export const UNITS = [['px', 'ピクセル'], ['mm', 'ミリ'], ['cm', 'センチ'], ['in', 'インチ'], ['pt', 'ポイント']];
// 1 単位が何ピクセルか
export function pxPerUnit(unit = app.units, ppi = app.doc?.ppi || 72) {
  return unit === 'mm' ? ppi / 25.4 : unit === 'cm' ? ppi / 2.54 : unit === 'in' ? ppi : unit === 'pt' ? ppi / 72 : 1;
}
export const toUnit = (px, unit, ppi) => px / pxPerUnit(unit, ppi);
export const fromUnit = (v, unit, ppi) => v * pxPerUnit(unit, ppi);
export function fmtUnit(px, unit = app.units, ppi) {
  const v = toUnit(px, unit, ppi);
  const d = unit === 'px' ? 0 : unit === 'mm' || unit === 'pt' ? 1 : 2;
  return (+v.toFixed(d)).toString() + (unit === 'px' ? ' px' : ' ' + unit);
}

// 定規の目盛り：画面上で大目盛りが 60px 以上になる、きりのいい間隔を選ぶ
export function rulerSteps(zoom, unit = app.units, ppi) {
  const ppu = pxPerUnit(unit, ppi) * zoom; // 1 単位の画面上の長さ
  const nice = [1, 2, 5];
  let major = 1;
  for (let e = -3; e <= 6; e++) {
    let found = false;
    for (const n of nice) { const s = n * 10 ** e; if (s * ppu >= 60) { major = s; found = true; break; } }
    if (found) break;
  }
  const lead = Math.round(major / 10 ** Math.floor(Math.log10(major) + 1e-9));
  const div = lead === 2 ? 4 : lead === 5 ? 5 : 10;
  let minor = major / div;
  if (minor * ppu < 5) minor = major / (lead === 5 ? 5 : 2);
  return { major, minor, ppu };
}

// ---------- スナップ ----------
const load = () => { try { return JSON.parse(localStorage.getItem('maxwell.snap')) || {}; } catch { return {}; } };
app.snap = Object.assign({ on: true, guides: true, doc: true, objects: true, grid: true, ticks: false, pixel: true }, load());
export function saveSnap() { localStorage.setItem('maxwell.snap', JSON.stringify(app.snap)); }
export const snapHits = []; // 画面に表示する吸着線 { axis: 'x'|'y', v }
let cand = null;
const TOL = 6; // 画面上で何ピクセル以内なら吸着するか

// 吸着先の一覧を作る（ドラッグの最初に 1 回）
function build() {
  const doc = app.doc, xs = [], ys = [], pts = [];
  const ex = app.tool?.snapExclude?.() || {};
  const exIds = ex.ids || new Set(), exLayers = ex.layerIds || new Set();
  if (app.float) exLayers.add(app.float.L.id);
  if (app.snap.doc) {
    xs.push({ v: 0, k: 'doc' }, { v: doc.w / 2, k: 'center' }, { v: doc.w, k: 'doc' });
    ys.push({ v: 0, k: 'doc' }, { v: doc.h / 2, k: 'center' }, { v: doc.h, k: 'doc' });
  }
  if (app.snap.guides && app.showGuides !== false) for (const g of doc.guides) (g.axis === 'v' ? xs : ys).push({ v: g.pos, k: 'guide' });
  if (app.snap.objects) {
    const add = (b, k) => {
      if (!b || b.w <= 0 && b.h <= 0) return;
      xs.push({ v: b.x, k }, { v: b.x + b.w / 2, k: k + 'c' }, { v: b.x + b.w, k });
      ys.push({ v: b.y, k }, { v: b.y + b.h / 2, k: k + 'c' }, { v: b.y + b.h, k });
      pts.push({ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x + b.w / 2, y: b.y + b.h / 2 });
    };
    for (const L of doc.layers) {
      if (!L.visible || exLayers.has(L.id)) continue;
      if (L.type === 'vector') {
        for (const s of L.shapes) {
          if (exIds.has(s.id)) continue;
          add(shapeBounds(s), 'obj');
          if (s.type === 'path') for (const sp of s.subpaths) for (const q of sp.pts) pts.push({ x: q.x, y: q.y });
        }
      } else if (L.canvas && doc.w * doc.h <= 40e6) {
        // ラスターは描かれている範囲の外形（キャッシュ）
        const key = doc.ver + ':' + L.id;
        if (L._snapKey !== key) { L._snapKey = key; L._snapB = alphaBounds(L.canvas); }
        const b = L._snapB;
        if (b && !(b.x === 0 && b.y === 0 && b.w === doc.w && b.h === doc.h)) add(b, 'img');
      }
    }
  }
  cand = { xs, ys, pts };
}
export function snapEnd() { cand = null; snapHits.length = 0; }
const active = (e) => app.snap.on && !(e && (e.ctrlKey || e.metaKey)) && app.doc;

// 1 方向の値を吸着させる。返り値 { v, hit }
function snap1(axis, v, tol, e) {
  const list = axis === 'x' ? cand.xs : cand.ys;
  let best = null, bd = tol;
  for (const c of list) { const d = Math.abs(c.v - v); if (d < bd) { bd = d; best = c; } }
  if (best) return { v: best.v, hit: true };
  // グリッド・定規の目盛り（Shift で目盛りに強制）
  const steps = [];
  if (app.snap.grid && app.showGrid) steps.push(app.gridSize);
  if (app.snap.ticks) steps.push(rulerSteps(app.doc.view.zoom).minor * pxPerUnit());
  for (const st of steps) { const r = Math.round(v / st) * st; if (Math.abs(r - v) < tol) return { v: r, hit: false }; }
  return { v: app.snap.pixel ? Math.round(v) : v, hit: false };
}

// 点を吸着（図形の作成・アンカーの移動など）
export function snapPoint(p, e) {
  if (!active(e)) return p;
  if (!cand) build();
  const tol = TOL / app.doc.view.zoom;
  snapHits.length = 0;
  // アンカー・角に近ければ、その点そのものへ
  if (app.snap.objects) {
    let best = null, bd = tol;
    for (const q of cand.pts) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = q; } }
    if (best) { snapHits.push({ axis: 'x', v: best.x }, { axis: 'y', v: best.y }); return { x: best.x, y: best.y }; }
  }
  const x = snap1('x', p.x, tol, e), y = snap1('y', p.y, tol, e);
  if (x.hit) snapHits.push({ axis: 'x', v: x.v });
  if (y.hit) snapHits.push({ axis: 'y', v: y.v });
  return { x: x.v, y: y.v };
}

// 動かしている四角形（左・中央・右／上・中央・下）を吸着させる。ずらす量を返す
export function snapRect(r, e) {
  if (!active(e)) return { dx: 0, dy: 0 };
  if (!cand) build();
  const tol = TOL / app.doc.view.zoom;
  snapHits.length = 0;
  const one = (axis, edges) => {
    const list = axis === 'x' ? cand.xs : cand.ys;
    let best = null;
    for (const [ev, ek] of edges) for (const c of list) {
      const d = c.v - ev;
      if (Math.abs(d) < tol && (!best || Math.abs(d) < Math.abs(best.d) - 1e-6)) best = { d, v: c.v, ek };
    }
    if (best) {
      // 同じ量で他の辺もそろうなら、それも表示
      for (const [ev] of edges) for (const c of list) if (Math.abs(c.v - (ev + best.d)) < 1e-6) snapHits.push({ axis, v: c.v });
      return best.d;
    }
    // グリッド・目盛り・ピクセル：左上の角で合わせる
    const s = snap1(axis, edges[0][0], tol, e);
    return s.v - edges[0][0];
  };
  const dx = one('x', [[r.x, 'l'], [r.x + r.w / 2, 'c'], [r.x + r.w, 'r']]);
  const dy = one('y', [[r.y, 't'], [r.y + r.h / 2, 'c'], [r.y + r.h, 'b']]);
  return { dx, dy };
}

// ガイドを動かすとき
export function snapValue(axis, v, e) {
  if (!active(e)) return v;
  if (!cand) build();
  snapHits.length = 0;
  const r = snap1(axis === 'v' ? 'x' : 'y', v, TOL / app.doc.view.zoom, e);
  return r.v;
}

// 吸着線を描く（画面座標）
export function drawSnapHits(g, W, H) {
  if (!snapHits.length || !app.doc) return;
  g.save(); g.strokeStyle = '#ff3d9a'; g.lineWidth = 1; g.setLineDash([]);
  g.beginPath();
  for (const h of snapHits) {
    if (h.axis === 'x') { const x = Math.round(app.toScreen({ x: h.v, y: 0 }).x) + .5; g.moveTo(x, 0); g.lineTo(x, H); }
    else { const y = Math.round(app.toScreen({ x: 0, y: h.v }).y) + .5; g.moveTo(0, y); g.lineTo(W, y); }
  }
  g.stroke(); g.restore();
}
