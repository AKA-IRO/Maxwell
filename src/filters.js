// 色調補正とフィルター
import { app } from './state.js';
import { makeCanvas, cloneCanvas, pool } from './doc.js';
import { dialog, curveLUT } from './ui.js';
import { rasterTarget } from './tools.js';

const clamp = (v) => v < 0 ? 0 : v > 255 ? 255 : v;

function lutApply(src, lr, lg = lr, lb = lr) {
  const c = cloneCanvas(src), g = c.getContext('2d'), id = g.getImageData(0, 0, c.width, c.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = lr[d[i]]; d[i + 1] = lg[d[i + 1]]; d[i + 2] = lb[d[i + 2]]; }
  g.putImageData(id, 0, 0); return c;
}
function pxApply(src, fn) {
  const c = cloneCanvas(src), g = c.getContext('2d'), id = g.getImageData(0, 0, c.width, c.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) fn(d, i);
  g.putImageData(id, 0, 0); return c;
}
function makeLut(fn) { const l = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) l[i] = fn(i); return l; }

function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hsl2rgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

function convolve(src, k, bias = 0, keepAlpha = true) {
  const w = src.width, h = src.height, sd = src.getContext('2d').getImageData(0, 0, w, h).data;
  const c = makeCanvas(w, h), g = c.getContext('2d'), out = g.createImageData(w, h), d = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, gg = 0, b = 0;
    for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) {
      const xx = Math.min(w - 1, Math.max(0, x + kx)), yy = Math.min(h - 1, Math.max(0, y + ky)), j = (yy * w + xx) * 4, kv = k[(ky + 1) * 3 + kx + 1];
      r += sd[j] * kv; gg += sd[j + 1] * kv; b += sd[j + 2] * kv;
    }
    const i = (y * w + x) * 4;
    d[i] = clamp(r + bias); d[i + 1] = clamp(gg + bias); d[i + 2] = clamp(b + bias); d[i + 3] = keepAlpha ? sd[i + 3] : 255;
  }
  g.putImageData(out, 0, 0); return c;
}
export function blurCanvas(src, r) {
  const c = makeCanvas(src.width, src.height), g = c.getContext('2d');
  if (r <= 0) { g.drawImage(src, 0, 0); return c; }
  // 端の透明化を抑えるため余白を付けてぼかす
  const pad = Math.ceil(r * 3), big = makeCanvas(src.width + pad * 2, src.height + pad * 2), bg = big.getContext('2d');
  bg.drawImage(src, pad, pad);
  bg.drawImage(src, 0, 0, 1, src.height, 0, pad, pad, src.height);
  bg.drawImage(src, src.width - 1, 0, 1, src.height, pad + src.width, pad, pad, src.height);
  bg.drawImage(big, 0, pad, big.width, 1, 0, 0, big.width, pad);
  bg.drawImage(big, 0, pad + src.height - 1, big.width, 1, 0, pad + src.height, big.width, pad);
  g.filter = `blur(${r}px)`;
  g.drawImage(big, -pad, -pad);
  g.filter = 'none';
  // 元の透明部分を保持
  g.globalCompositeOperation = 'destination-in';
  const a = makeCanvas(src.width, src.height), ag = a.getContext('2d'); ag.filter = `blur(${r}px)`; ag.drawImage(src, 0, 0);
  g.drawImage(a, 0, 0);
  return c;
}

export const ADJUSTMENTS = {
  brightness: {
    name: '明るさ・コントラスト',
    fields: [{ k: 'b', label: '明るさ', type: 'range', min: -150, max: 150, value: 0 }, { k: 'c', label: 'コントラスト', type: 'range', min: -100, max: 100, value: 0 }],
    run: (s, v) => { const f = (259 * (v.c * 1.275 + 255)) / (255 * (259 - v.c * 1.275)); return lutApply(s, makeLut(i => f * (i + v.b - 128) + 128)); },
  },
  levels: {
    name: 'レベル補正',
    fields: [
      { k: 'inB', label: '入力 黒', type: 'range', min: 0, max: 253, value: 0 }, { k: 'gamma', label: 'ガンマ', type: 'range', min: 0.1, max: 9.99, step: 0.01, value: 1 },
      { k: 'inW', label: '入力 白', type: 'range', min: 2, max: 255, value: 255 }, { k: 'outB', label: '出力 黒', type: 'range', min: 0, max: 255, value: 0 }, { k: 'outW', label: '出力 白', type: 'range', min: 0, max: 255, value: 255 },
    ],
    run: (s, v) => lutApply(s, makeLut(i => { const t = Math.max(0, Math.min(1, (i - v.inB) / Math.max(1, v.inW - v.inB))); return v.outB + Math.pow(t, 1 / v.gamma) * (v.outW - v.outB); })),
  },
  curves: {
    name: 'トーンカーブ',
    fields: [{ k: 'ch', label: 'チャンネル', type: 'select', value: 'rgb', choices: [['rgb', 'RGB'], ['r', 'レッド'], ['g', 'グリーン'], ['b', 'ブルー']] }, { k: 'pts', label: '', type: 'curve', value: [[0, 0], [255, 255]] }, { k: 'n', type: 'note', label: 'クリックで点を追加、ダブルクリックで削除' }],
    run: (s, v) => { const L = curveLUT(v.pts), id = makeLut(i => i); return lutApply(s, v.ch === 'rgb' || v.ch === 'r' ? L : id, v.ch === 'rgb' || v.ch === 'g' ? L : id, v.ch === 'rgb' || v.ch === 'b' ? L : id); },
  },
  exposure: {
    name: '露光量',
    fields: [{ k: 'e', label: '露光量', type: 'range', min: -5, max: 5, step: 0.01, value: 0 }, { k: 'o', label: 'オフセット', type: 'range', min: -0.5, max: 0.5, step: 0.001, value: 0 }, { k: 'g', label: 'ガンマ', type: 'range', min: 0.1, max: 5, step: 0.01, value: 1 }],
    run: (s, v) => lutApply(s, makeLut(i => { let x = Math.pow(i / 255, 2.2) * Math.pow(2, v.e) + v.o; x = Math.max(0, x); return Math.pow(Math.pow(x, 1 / 2.2), 1 / v.g) * 255; })),
  },
  hsl: {
    name: '色相・彩度',
    fields: [{ k: 'h', label: '色相', type: 'range', min: -180, max: 180, value: 0 }, { k: 's', label: '彩度', type: 'range', min: -100, max: 100, value: 0 }, { k: 'l', label: '明度', type: 'range', min: -100, max: 100, value: 0 }, { k: 'colorize', label: '色彩の統一', type: 'check', value: false }],
    run: (s, v) => pxApply(s, (d, i) => {
      let [h, sa, l] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
      if (v.colorize) { h = ((v.h + 180) / 360); sa = Math.max(0, (v.s + 100) / 200); }
      else { h = (h + v.h / 360 + 1) % 1; sa = v.s >= 0 ? sa + (1 - sa) * v.s / 100 * sa : sa * (1 + v.s / 100); }
      l = v.l >= 0 ? l + (1 - l) * v.l / 100 : l * (1 + v.l / 100);
      const [r, g, b] = hsl2rgb(h, Math.max(0, Math.min(1, sa)), l); d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }),
  },
  vibrance: {
    name: '自然な彩度',
    fields: [{ k: 'v', label: '自然な彩度', type: 'range', min: -100, max: 100, value: 0 }],
    run: (s, v) => pxApply(s, (d, i) => {
      const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), avg = (r + g + b) / 3, amt = (Math.abs(mx - avg) * 2 / 255) * (-v.v / 100) * 3;
      const k = v.v / 100 * (1 - Math.abs(mx - avg) / 128);
      void amt;
      d[i] = clamp(r + (r - avg) * k); d[i + 1] = clamp(g + (g - avg) * k); d[i + 2] = clamp(b + (b - avg) * k);
    }),
  },
  colorBalance: {
    name: 'カラーバランス',
    fields: [{ k: 'cr', label: 'シアン⇔レッド', type: 'range', min: -100, max: 100, value: 0 }, { k: 'mg', label: 'マゼンタ⇔グリーン', type: 'range', min: -100, max: 100, value: 0 }, { k: 'yb', label: 'イエロー⇔ブルー', type: 'range', min: -100, max: 100, value: 0 }, { k: 'tone', label: '階調', type: 'select', value: 'mid', choices: [['shadow', 'シャドウ'], ['mid', '中間調'], ['high', 'ハイライト']] }],
    run: (s, v) => pxApply(s, (d, i) => {
      const l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      const w = v.tone === 'shadow' ? Math.max(0, 1 - l * 2.5) : v.tone === 'high' ? Math.max(0, l * 2.5 - 1.5) : 1 - Math.abs(l - 0.5) * 2;
      d[i] = clamp(d[i] + v.cr * w * 0.8); d[i + 1] = clamp(d[i + 1] + v.mg * w * 0.8); d[i + 2] = clamp(d[i + 2] + v.yb * w * 0.8);
    }),
  },
  bw: {
    name: '白黒',
    fields: [{ k: 'r', label: 'レッド', type: 'range', min: -200, max: 300, value: 40 }, { k: 'g', label: 'グリーン', type: 'range', min: -200, max: 300, value: 40 }, { k: 'b', label: 'ブルー', type: 'range', min: -200, max: 300, value: 20 }],
    run: (s, v) => pxApply(s, (d, i) => { const y = clamp((d[i] * v.r + d[i + 1] * v.g + d[i + 2] * v.b) / 100); d[i] = d[i + 1] = d[i + 2] = y; }),
  },
  photoFilter: {
    name: 'レンズフィルター',
    fields: [{ k: 'color', label: '色', type: 'color', value: '#ec8a00' }, { k: 'd', label: '適用量', type: 'range', min: 0, max: 100, value: 25 }],
    run: (s, v) => { const n = parseInt(v.color.slice(1), 16), fr = (n >> 16) & 255, fg = (n >> 8) & 255, fb = n & 255, k = v.d / 100; return pxApply(s, (d, i) => { d[i] = d[i] * (1 - k) + d[i] * fr / 255 * k * 1.6; d[i + 1] = d[i + 1] * (1 - k) + d[i + 1] * fg / 255 * k * 1.6; d[i + 2] = d[i + 2] * (1 - k) + d[i + 2] * fb / 255 * k * 1.6; }); },
  },
  threshold: {
    name: '2階調化', fields: [{ k: 't', label: 'しきい値', type: 'range', min: 1, max: 255, value: 128 }],
    run: (s, v) => pxApply(s, (d, i) => { const y = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 >= v.t ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = y; }),
  },
  posterize: {
    name: 'ポスタリゼーション', fields: [{ k: 'n', label: '階調数', type: 'range', min: 2, max: 32, value: 4 }],
    run: (s, v) => lutApply(s, makeLut(i => Math.round(Math.round(i / 255 * (v.n - 1)) / (v.n - 1) * 255))),
  },
  invert: { name: '階調の反転', run: (s) => lutApply(s, makeLut(i => 255 - i)) },
  desaturate: { name: '彩度を下げる', run: (s) => pxApply(s, (d, i) => { const y = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = d[i + 1] = d[i + 2] = y; }) },
  autoTone: {
    name: '自動トーン補正',
    run: (s) => {
      const d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data, lo = [255, 255, 255], hi = [0, 0, 0];
      const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) { hist[0][d[i]]++; hist[1][d[i + 1]]++; hist[2][d[i + 2]]++; n++; }
      for (let c = 0; c < 3; c++) { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[c][v]; if (acc > n * 0.005) { lo[c] = v; break; } } acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[c][v]; if (acc > n * 0.005) { hi[c] = v; break; } } }
      const L = (c) => makeLut(i => (i - lo[c]) * 255 / Math.max(1, hi[c] - lo[c]));
      return lutApply(s, L(0), L(1), L(2));
    },
  },
};

export const FILTERS = {
  gaussian: { name: 'ぼかし（ガウス）', fields: [{ k: 'r', label: '半径', type: 'range', min: 0, max: 250, step: 0.1, value: 4 }], run: (s, v) => blurCanvas(s, v.r) },
  motion: {
    name: 'ぼかし（移動）', fields: [{ k: 'a', label: '角度', type: 'range', min: -180, max: 180, value: 0 }, { k: 'd', label: '距離', type: 'range', min: 1, max: 500, value: 20 }],
    run: (s, v) => {
      const c = makeCanvas(s.width, s.height), g = c.getContext('2d'), n = Math.min(64, Math.max(4, Math.round(v.d / 2))), a = v.a * Math.PI / 180;
      for (let i = 0; i < n; i++) { const t = (i / (n - 1) - 0.5) * v.d; g.globalAlpha = 1 / (i + 1); g.drawImage(s, Math.cos(a) * t, Math.sin(a) * t); }
      return c;
    },
  },
  radialBlur: {
    name: 'ぼかし（放射状ズーム）', fields: [{ k: 'amt', label: '量', type: 'range', min: 1, max: 100, value: 20 }],
    run: (s, v) => {
      const c = makeCanvas(s.width, s.height), g = c.getContext('2d'), n = 24, cx = s.width / 2, cy = s.height / 2;
      for (let i = 0; i < n; i++) { const k = 1 + (i / n) * v.amt / 200; g.globalAlpha = 1 / (i + 1); g.setTransform(k, 0, 0, k, cx - cx * k, cy - cy * k); g.drawImage(s, 0, 0); }
      return c;
    },
  },
  unsharp: {
    name: 'アンシャープマスク', fields: [{ k: 'amt', label: '量 %', type: 'range', min: 1, max: 500, value: 100 }, { k: 'r', label: '半径', type: 'range', min: 0.1, max: 50, step: 0.1, value: 2 }, { k: 't', label: 'しきい値', type: 'range', min: 0, max: 255, value: 0 }],
    run: (s, v) => {
      const b = blurCanvas(s, v.r).getContext('2d').getImageData(0, 0, s.width, s.height).data, k = v.amt / 100;
      return pxApply(s, (d, i) => { for (let c = 0; c < 3; c++) { const diff = d[i + c] - b[i + c]; if (Math.abs(diff) >= v.t) d[i + c] = clamp(d[i + c] + diff * k); } });
    },
  },
  sharpen: { name: 'シャープ', run: (s) => convolve(s, [0, -1, 0, -1, 5, -1, 0, -1, 0]) },
  noise: {
    name: 'ノイズを加える', fields: [{ k: 'amt', label: '量', type: 'range', min: 0, max: 200, value: 25 }, { k: 'mono', label: 'グレースケールノイズ', type: 'check', value: false }],
    run: (s, v) => pxApply(s, (d, i) => { if (v.mono) { const n = (Math.random() - 0.5) * v.amt * 2; d[i] = clamp(d[i] + n); d[i + 1] = clamp(d[i + 1] + n); d[i + 2] = clamp(d[i + 2] + n); } else for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + (Math.random() - 0.5) * v.amt * 2); }),
  },
  median: {
    name: 'ノイズを軽減（メディアン）', fields: [{ k: 'r', label: '半径', type: 'range', min: 1, max: 5, value: 1 }],
    run: (s, v) => {
      const w = s.width, h = s.height, sd = s.getContext('2d').getImageData(0, 0, w, h).data, c = makeCanvas(w, h), g = c.getContext('2d'), out = g.createImageData(w, h), d = out.data, r = v.r | 0;
      const buf = [[], [], []];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        buf[0].length = buf[1].length = buf[2].length = 0;
        for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) { const j = (yy * w + xx) * 4; buf[0].push(sd[j]); buf[1].push(sd[j + 1]); buf[2].push(sd[j + 2]); }
        const i = (y * w + x) * 4;
        for (let ch = 0; ch < 3; ch++) { buf[ch].sort((a, b) => a - b); d[i + ch] = buf[ch][buf[ch].length >> 1]; }
        d[i + 3] = sd[i + 3];
      }
      g.putImageData(out, 0, 0); return c;
    },
  },
  mosaic: {
    name: 'モザイク', fields: [{ k: 'n', label: 'セルの大きさ', type: 'range', min: 2, max: 200, value: 12 }],
    run: (s, v) => {
      const sw = Math.max(1, Math.ceil(s.width / v.n)), sh = Math.max(1, Math.ceil(s.height / v.n)), t = makeCanvas(sw, sh), tg = t.getContext('2d');
      tg.imageSmoothingQuality = 'high'; tg.drawImage(s, 0, 0, sw, sh);
      const c = makeCanvas(s.width, s.height), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, sw * v.n, sh * v.n); return c;
    },
  },
  emboss: { name: 'エンボス', run: (s) => convolve(s, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 0) },
  edges: { name: '輪郭検出', run: (s) => convolve(s, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 0) },
  vignette: {
    name: '周辺光量（ビネット）', fields: [{ k: 'amt', label: '量', type: 'range', min: -100, max: 100, value: -50 }, { k: 'size', label: '中心の大きさ', type: 'range', min: 0, max: 100, value: 50 }],
    run: (s, v) => {
      const c = cloneCanvas(s), g = c.getContext('2d'), w = s.width, h = s.height, R = Math.hypot(w, h) / 2;
      const grd = g.createRadialGradient(w / 2, h / 2, R * v.size / 100 * 0.9, w / 2, h / 2, R);
      const col = v.amt < 0 ? '0,0,0' : '255,255,255';
      grd.addColorStop(0, `rgba(${col},0)`); grd.addColorStop(1, `rgba(${col},${Math.abs(v.amt) / 100})`);
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = grd; g.fillRect(0, 0, w, h); return c;
    },
  },
};

// 選択範囲を考慮して結果を合成
function blendWithSelection(orig, res, sel) {
  if (!sel) return res;
  const a = cloneCanvas(orig), ag = a.getContext('2d');
  ag.globalCompositeOperation = 'destination-out'; ag.drawImage(sel, 0, 0);
  const b = cloneCanvas(res), bg = b.getContext('2d');
  bg.globalCompositeOperation = 'destination-in'; bg.drawImage(sel, 0, 0);
  ag.globalCompositeOperation = 'lighter'; ag.drawImage(b, 0, 0);
  return a;
}

export async function runEffect(def) {
  const doc = app.doc; if (!doc) return;
  if (app.float) app.float.commit();
  const L = rasterTarget(); if (!L) return;
  const src = L.canvas;
  const compute = (v) => blendWithSelection(src, def.run(src, v || {}), doc.selection);
  if (!def.fields) {
    const r = compute({}); const g = L.ctx(); g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(r, 0, 0); g.restore();
    doc.markDirty(); app.push(def.name); return;
  }
  let preview = null, timer = null;
  doc.livePreview = (layer) => layer === L ? preview : null;
  const v = await dialog(def.name, def.fields, {
    onChange: (vals) => {
      clearTimeout(timer);
      timer = setTimeout(() => { preview = compute(vals); doc.compDirty = true; app.requestRender(); }, 30);
    },
  });
  clearTimeout(timer);
  doc.livePreview = null;
  if (v) {
    const r = compute(v); const g = L.ctx(); g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(r, 0, 0); g.restore();
    doc.markDirty(); app.push(def.name);
  } else doc.compDirty = true;
  app.requestRender();
}
void pool;
