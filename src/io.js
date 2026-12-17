// 読み込み・書き出し
import { writePsd } from 'ag-psd';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';
import UTIF from 'utif'; // 書き出し用
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { Doc, Layer, makeCanvas, alphaBounds, BLEND_MODES, bumpId } from './doc.js';
import { shapeToSVG, importSVGString, shapeBounds, drawShape } from './vector.js';
import { loadDocFonts, familyOf } from './fonts.js';
import { dialog } from './ui.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export const OPEN_ACCEPT = '.mxw,.duo,.psd,.psb,.svg,.ai,.pdf,.png,.jpg,.jpeg,.jfif,.webp,.gif,.bmp,.ico,.avif,.tif,.tiff,image/*';
export const extOf = (name) => (name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const baseName = (name) => name.replace(/\.[^.]+$/, '');

// ---------- 読み込み ----------
// ファイルを解析して {w, h, layers:[{type, name, canvas|shapes, ...}]} を返す
async function parseFile(file) {
  const ext = extOf(file.name);
  if (ext === 'mxw' || ext === 'duo') return readDuo(file); // .duo は旧名（DuoCanvas）時代の保存ファイル
  if (ext === 'psd' || ext === 'psb') return parsePSD(await file.arrayBuffer());
  if (ext === 'svg') {
    const txt = await file.text();
    const size = svgSize(txt);
    try {
      const r = await parseSVGLayers(txt, baseName(file.name), size);
      if (r) return r;
    } catch (e) { console.warn('SVG ベクター読み込み失敗、画像として読み込みます', e); }
    const img = await loadImageURL(URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' })));
    return single(file.name, imgToCanvas(img, size?.w, size?.h));
  }
  if (ext === 'pdf' || ext === 'ai') return parsePDF(await file.arrayBuffer(), file.name);
  if (ext === 'tif' || ext === 'tiff') return single(file.name, await decodeTIFF(await file.arrayBuffer()));
  try {
    const bmp = await createImageBitmap(file);
    return single(file.name, imgToCanvas(bmp));
  } catch {
    const img = await loadImageURL(URL.createObjectURL(file));
    return single(file.name, imgToCanvas(img));
  }
}
const single = (name, canvas) => ({ w: canvas.width, h: canvas.height, layers: [{ type: 'raster', name: baseName(name), canvas }] });

function svgSize(txt) {
  const d = new DOMParser().parseFromString(txt, 'image/svg+xml').documentElement;
  const num = (v) => { if (!v || /%$/.test(v)) return 0; const n = parseFloat(v); return /mm$/.test(v) ? n * 96 / 25.4 : /cm$/.test(v) ? n * 96 / 2.54 : /in$/.test(v) ? n * 96 : /pt$/.test(v) ? n * 96 / 72 : n; };
  let w = num(d.getAttribute('width')), h = num(d.getAttribute('height'));
  const vb = (d.getAttribute('viewBox') || '').split(/[ ,]+/).map(Number);
  if ((!w || !h) && vb.length === 4) { w = w || vb[2]; h = h || vb[3]; }
  return w && h ? { w: Math.round(w), h: Math.round(h) } : null;
}
// SVG → レイヤー（<g> ごと。<image> はラスターレイヤーに）
async function parseSVGLayers(txt, name, size) {
  const dom = new DOMParser().parseFromString(txt, 'image/svg+xml').documentElement;
  const ser = new XMLSerializer();
  const head = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${dom.getAttribute('width') || ''}" height="${dom.getAttribute('height') || ''}"${dom.getAttribute('viewBox') ? ` viewBox="${dom.getAttribute('viewBox')}"` : ''}>${inner}</svg>`;
  const groups = [...dom.children].filter(c => c.tagName === 'g' && c.hasAttribute('data-name'));
  const layers = [];
  let W = size?.w, H = size?.h;
  const rasterOf = async (imgs, lname, extra = {}) => {
    const c = makeCanvas(W || 800, H || 600), g = c.getContext('2d');
    for (const im of imgs) {
      const href = im.getAttribute('href') || im.getAttribute('xlink:href'); if (!href) continue;
      try { const i = await loadImageURL(href); g.drawImage(i, +im.getAttribute('x') || 0, +im.getAttribute('y') || 0, +im.getAttribute('width') || i.width, +im.getAttribute('height') || i.height); } catch { /* 外部参照は読めない */ }
    }
    layers.push({ type: 'raster', name: lname, canvas: c, ...extra });
  };
  const common = (gEl) => {
    const blend = (gEl.getAttribute('style') || '').match(/mix-blend-mode:\s*([a-z-]+)/)?.[1];
    return { opacity: gEl.hasAttribute('opacity') ? +gEl.getAttribute('opacity') : 1, blend: blend && BLEND_MODES.some(b => b[0] === blend) ? blend : 'source-over' };
  };
  if (groups.length) { // このアプリが書き出した SVG
    for (const gEl of groups) {
      const imgs = [...gEl.querySelectorAll('image')], lname = gEl.getAttribute('data-name'), ex = common(gEl);
      if (imgs.length) await rasterOf(imgs, lname, ex);
      else { gEl.removeAttribute('opacity'); gEl.removeAttribute('style'); const r = importSVGString(head(ser.serializeToString(gEl))); layers.push({ type: 'vector', name: lname, shapes: r.shapes, ...ex }); }
    }
  } else {
    const imgs = [...dom.querySelectorAll('image')];
    imgs.forEach(i => i.remove());
    const r = importSVGString(ser.serializeToString(dom));
    W = W || r.w; H = H || r.h;
    if (imgs.length) await rasterOf(imgs, name + '（画像）');
    if (r.shapes.length) layers.push({ type: 'vector', name, shapes: r.shapes });
  }
  if (!layers.length) return null;
  return { w: W || 800, h: H || 600, layers };
}
function loadImageURL(url) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
}
function imgToCanvas(img, w, h) {
  const c = makeCanvas(w || img.width || img.naturalWidth, h || img.height || img.naturalHeight);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c;
}
// ---- 別スレッド解析 ----
let worker = null, wid = 0;
const waiting = new Map();
function inWorker(kind, buf) {
  if (!worker) {
    worker = new Worker(new URL('./decodeWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (!w) return; e.data.ok ? w.res(e.data.data) : w.rej(new Error(e.data.error)); };
  }
  return new Promise((res, rej) => { const id = ++wid; waiting.set(id, { res, rej }); worker.postMessage({ id, kind, buf }, [buf]); });
}
function imageToCanvas(im, w = im.width, h = im.height, x = 0, y = 0) {
  const c = makeCanvas(w, h);
  if (im && im.width && im.height) c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), x, y);
  return c;
}
async function decodeTIFF(buf) {
  const r = await inWorker('tiff', buf);
  return imageToCanvas(r);
}
const psdBlend = (m) => { const css = (m || 'normal').replace(/ /g, '-'); return css === 'normal' ? 'source-over' : BLEND_MODES.some(b => b[0] === css) ? css : 'source-over'; };
async function parsePSD(buf) {
  const psd = await inWorker('psd', buf);
  const W = psd.width, H = psd.height, layers = [];
  for (const l of psd.layers) {
    const c = makeCanvas(W, H);
    if (l.image) c.getContext('2d').putImageData(new ImageData(l.image.data, l.image.width, l.image.height), l.left, l.top);
    let mask = null;
    if (l.mask?.image) { // PSD マスク（グレー）→ アルファマスク
      const im = l.mask.image, d = im.data;
      for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 255; }
      mask = makeCanvas(W, H);
      const mg = mask.getContext('2d');
      if (l.mask.defaultColor > 127) { mg.fillStyle = '#fff'; mg.fillRect(0, 0, W, H); mg.clearRect(l.mask.left, l.mask.top, im.width, im.height); }
      const t = makeCanvas(im.width, im.height); t.getContext('2d').putImageData(new ImageData(d, im.width, im.height), 0, 0);
      mg.drawImage(t, l.mask.left, l.mask.top);
    }
    layers.push({ type: 'raster', name: l.name, canvas: c, opacity: l.opacity, blend: psdBlend(l.blendMode), visible: !l.hidden, mask });
  }
  if (!layers.length && psd.flat) layers.push({ type: 'raster', name: '背景', canvas: imageToCanvas(psd.flat) });
  return { w: W, h: H, layers, ppi: psd.ppi };
}
async function parsePDF(buf, name) {
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
  let page = 1, dpi = 150;
  const v = await dialog(`${name} の読み込み`, [
    { k: 'page', label: `ページ (1〜${pdf.numPages})`, type: 'number', min: 1, max: pdf.numPages, value: 1 },
    { k: 'dpi', label: '解像度 (dpi)', type: 'number', min: 36, max: 1200, value: 150 },
    { k: 'n', type: 'note', label: 'PDF / AI は画像（ラスター）として読み込みます。AI は「PDF互換ファイルを作成」で保存されたものが対象です。' },
  ]);
  if (!v) return null;
  page = Math.max(1, Math.min(pdf.numPages, v.page | 0)); dpi = v.dpi;
  const pg = await pdf.getPage(page), vp = pg.getViewport({ scale: dpi / 72 });
  const c = makeCanvas(vp.width, vp.height);
  await pg.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
  return single(name, c);
}

// .mxw（旧 .duo）：v2 はバイナリ（"DUO2" + JSON + PNG 群）、v1 は JSON（PNG を dataURL で内包）
async function readDuo(file) {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (head[0] === 0x44 && head[1] === 0x55 && head[2] === 0x4F && head[3] === 0x32) {
    const n = new DataView(head.buffer).getUint32(4, true);
    const project = JSON.parse(await file.slice(8, 8 + n).text()), base = 8 + n;
    return { project, img: (rec) => rec ? createImageBitmap(file.slice(base + rec.off, base + rec.off + rec.len)) : null };
  }
  return { project: JSON.parse(await file.text()), img: (url) => url ? loadImageURL(url) : null };
}
export async function encodeDuo(doc) {
  const blobs = []; let off = 0;
  const put = async (c) => {
    if (!c) return undefined;
    const b = await new Promise(r => c.toBlob(r, 'image/png'));
    return { b };
  };
  const recs = await Promise.all(doc.layers.map(async L => ({ png: await put(L.canvas), mask: await put(L.mask), dev: L.dev ? await put(L.dev.src) : null })));
  const place = (x) => { if (!x) return undefined; const r = { off, len: x.b.size }; off += x.b.size; blobs.push(x.b); return r; };
  const layers = doc.layers.map((L, i) => ({
    type: L.type, name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend, locked: L.locked, maskEnabled: L.maskEnabled,
    shapes: L.shapes || undefined, frame: L.frame || undefined,
    png: place(recs[i].png), mask: place(recs[i].mask), dev: L.dev ? { params: L.dev.params, src: place(recs[i].dev) } : undefined,
  }));
  const json = new TextEncoder().encode(JSON.stringify({ format: 'maxwell', version: 2, name: doc.name, w: doc.w, h: doc.h, ppi: doc.ppi, guides: doc.guides, trim: doc.trim, bookId: doc.bookId, page: doc.page, layers }));
  const head = new Uint8Array(8); head.set([0x44, 0x55, 0x4F, 0x32]); new DataView(head.buffer).setUint32(4, json.length, true);
  return new Blob([head, json, ...blobs], { type: 'application/x-maxwell' });
}
async function docFromProject(p, img) {
  const doc = new Doc(p.w, p.h, p.name || '名称未設定');
  doc.bookId = p.bookId || null; doc.page = p.page || 0;
  doc.ppi = p.ppi || 72; doc.guides = Array.isArray(p.guides) ? p.guides : []; doc.trim = p.trim || null;
  const toC = async (rec) => { const im = await img(rec); return im ? imgToCanvas(im, p.w, p.h) : null; };
  doc.layers = await Promise.all(p.layers.map(async (o) => {
    const L = new Layer(doc, o.type, { name: o.name, visible: o.visible, opacity: o.opacity, blend: o.blend, locked: o.locked, shapes: o.shapes, maskEnabled: o.maskEnabled, frame: o.frame });
    if (o.png) L.canvas = await toC(o.png);
    if (o.mask) L.mask = await toC(o.mask);
    if (o.dev?.src) L.dev = { params: o.dev.params, src: await toC(o.dev.src) };
    return L;
  }));
  doc.activeId = doc.layers[doc.layers.length - 1]?.id;
  return doc;
}

function layersFromParsed(doc, r, ox = 0, oy = 0) {
  return r.layers.map(o => {
    const same = o.canvas && !ox && !oy && o.canvas.width === doc.w && o.canvas.height === doc.h && o.canvas.getContext;
    const L = new Layer(doc, o.type, { name: o.name, opacity: o.opacity, blend: o.blend, visible: o.visible, shapes: o.shapes, frame: o.frame, canvas: same ? o.canvas : undefined });
    if (o.type === 'raster') { if (!same) L.canvas.getContext('2d').drawImage(o.canvas, ox, oy); if (o.mask) { L.mask = makeCanvas(doc.w, doc.h); L.mask.getContext('2d').drawImage(o.mask, ox, oy); } }
    if (o.type === 'vector' && (ox || oy)) L.shapes = o.shapes.map(s => shiftShape(s, ox, oy));
    return L;
  });
}
function shiftShape(s, dx, dy) {
  const o = structuredClone(s);
  if (o.type === 'text') { o.x += dx; o.y += dy; } else for (const sp of o.subpaths) for (const q of sp.pts) { q.x += dx; q.y += dy; }
  return o;
}

export async function openFileAsDoc(file) {
  const r = await parseFile(file);
  if (!r) return null;
  if (r.project) { const d = await docFromProject(r.project, r.img); d.name = baseName(file.name); return d; }
  limitSize(r);
  const doc = new Doc(r.w, r.h, baseName(file.name));
  doc.ppi = Math.round(r.ppi || await readPPI(file) || 72);
  doc.layers = layersFromParsed(doc, r);
  doc.activeId = doc.layers[doc.layers.length - 1]?.id;
  return doc;
}
export async function placeFile(doc, file) {
  const r = await parseFile(file);
  if (!r) return [];
  if (!r.project) limitSize(r);
  if (r.project) {
    const d = await docFromProject(r.project, r.img);
    r.w = d.w; r.h = d.h; r.layers = d.layers.map(L => ({ type: L.type, name: L.name, canvas: L.canvas, shapes: L.shapes, opacity: L.opacity, blend: L.blend, visible: L.visible, mask: L.mask }));
  }
  const ox = Math.round((doc.w - r.w) / 2), oy = Math.round((doc.h - r.h) / 2);
  const layers = layersFromParsed(doc, r, ox, oy);
  for (const L of layers) doc.addLayer(L);
  return layers;
}
export function canvasToDocLayer(doc, canvas, name = '貼り付け') {
  const L = new Layer(doc, 'raster', { name });
  L.canvas.getContext('2d').drawImage(canvas, Math.round((doc.w - canvas.width) / 2), Math.round((doc.h - canvas.height) / 2));
  return doc.addLayer(L);
}

// ブラウザのキャンバス上限（約 2.6 億画素・一辺 32767）を超えるものは縮小して開く
export const MAX_PIXELS = 150e6, MAX_SIDE = 30000;
function limitSize(r) {
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (r.w * r.h)), MAX_SIDE / r.w, MAX_SIDE / r.h);
  if (k >= 1) return;
  const w = Math.floor(r.w * k), h = Math.floor(r.h * k);
  for (const o of r.layers) {
    if (o.canvas) { const c = makeCanvas(o.canvas.width * k, o.canvas.height * k); c.getContext('2d').drawImage(o.canvas, 0, 0, c.width, c.height); o.canvas = c; }
    if (o.mask) { const c = makeCanvas(o.mask.width * k, o.mask.height * k); c.getContext('2d').drawImage(o.mask, 0, 0, c.width, c.height); o.mask = c; }
  }
  r.w = w; r.h = h; r.scaled = k;
}

// ---------- 書き出し ----------
function layerFinal(doc, L) {
  let src = doc.layerImage(L);
  const c = makeCanvas(doc.w, doc.h), g = c.getContext('2d'); g.drawImage(src, 0, 0);
  if (L.mask && L.maskEnabled) { g.globalCompositeOperation = 'destination-in'; g.drawImage(L.mask, 0, 0); }
  return c;
}
function crop(c, b) { const o = makeCanvas(b.w, b.h); o.getContext('2d').drawImage(c, -b.x, -b.y); return o; }
const blob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));

// ---------- 解像度（ppi）を画像ファイルに書き込む・読み取る ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (const b of u8) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
async function withPPI(b, kind, ppi) {
  if (!b || !ppi) return b;
  const u = new Uint8Array(await b.arrayBuffer());
  if (kind === 'png') {
    // IHDR の直後に pHYs（1 メートルあたりのピクセル数）を入れる
    const ppm = Math.round(ppi / 0.0254), ch = new Uint8Array(21), dv = new DataView(ch.buffer);
    dv.setUint32(0, 9); ch.set([0x70, 0x48, 0x59, 0x73], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); ch[16] = 1;
    dv.setUint32(17, crc32(ch.subarray(4, 17)));
    const at = 8 + 25; // 署名 8 + IHDR 25
    return new Blob([u.subarray(0, at), ch, u.subarray(at)], { type: b.type });
  }
  if (kind === 'jpg' && u[2] === 0xff && u[3] === 0xe0 && String.fromCharCode(...u.subarray(6, 10)) === 'JFIF' && ppi < 65536) {
    // JFIF の密度欄（単位：インチ）を書き換える
    const p = Math.round(ppi); u[13] = 1; u[14] = p >> 8; u[15] = p & 255; u[16] = p >> 8; u[17] = p & 255;
    return new Blob([u], { type: b.type });
  }
  return b;
}
async function readPPI(file) {
  try {
    const u = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    if (u[0] === 0x89 && u[1] === 0x50) {
      for (let i = 8; i + 12 < u.length;) {
        const dv = new DataView(u.buffer, i), len = dv.getUint32(0), type = String.fromCharCode(...u.subarray(i + 4, i + 8));
        if (type === 'pHYs') { const x = dv.getUint32(8); return u[i + 16] === 1 ? x * 0.0254 : null; }
        if (type === 'IDAT') return null;
        i += 12 + len;
      }
    }
    if (u[0] === 0xff && u[1] === 0xd8 && u[3] === 0xe0 && String.fromCharCode(...u.subarray(6, 10)) === 'JFIF') {
      const x = (u[14] << 8) | u[15];
      return u[13] === 1 ? x : u[13] === 2 ? x * 2.54 : null;
    }
  } catch { /* 読めなければ既定 */ }
  return null;
}

// PDF では和文フォントを埋め込めないため、非ラテン文字の文字は高解像度画像にする。
// 下にある絵と一緒に JPEG にできる所は JPEG（PDF 化が速く、ファイルも小さい）、できない所は透過 PNG。
const textScale = (docW) => Math.max(1.5, Math.min(4, 4000 / (docW || 1000)));
function textAsImage(s, docW, under) {
  const b = shapeBounds(s); if (!b) return '';
  const k = textScale(docW), pad = 2;
  const x0 = Math.floor(b.x - pad), y0 = Math.floor(b.y - pad), w = Math.ceil(b.w + pad * 2), h = Math.ceil(b.h + pad * 2);
  const c = makeCanvas(w * k, h * k), g = c.getContext('2d');
  let jpeg = false;
  if (under && x0 >= 0 && y0 >= 0 && x0 + w <= under.width && y0 + h <= under.height) {
    // 下地が完全に不透明なら、下地ごと JPEG に
    const a = under.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, w, h).data;
    let op = true; for (let i = 3; i < a.length; i += 16) if (a[i] < 255) { op = false; break; }
    if (op) {
      // いったん切り出してから拡大（周りの色がにじんで継ぎ目が出ないように）
      const t = makeCanvas(w, h); t.getContext('2d').putImageData(under.getContext('2d').getImageData(x0, y0, w, h), 0, 0);
      g.imageSmoothingQuality = 'high'; g.drawImage(t, 0, 0, w * k, h * k); jpeg = true;
    }
  }
  g.scale(k, k); g.translate(-x0, -y0); drawShape(g, s);
  return `<image x="${x0}" y="${y0}" width="${w}" height="${h}" xlink:href="${jpeg ? c.toDataURL('image/jpeg', 0.95) : c.toDataURL('image/png')}"/>`;
}
const isOpaque = (c) => { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 64) if (d[i] < 255) return false; return true; };
// PDF に標準で入っている欧文フォント（それ以外の同梱フォントは文字を画像にして形を保つ）
const PDF_FONTS = /^(sans-serif|serif|monospace|Arial|Helvetica|Times New Roman|Times|Courier New|Courier)$/i;
export function buildSVG(doc, { rasterText = false } = {}) {
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${doc.w}" height="${doc.h}" viewBox="0 0 ${doc.w} ${doc.h}">`];
  // PDF 用：ここまでに描いた絵（文字の下地）を順に積み上げる
  const acc = rasterText ? makeCanvas(doc.w, doc.h) : null, ag = acc?.getContext('2d');
  for (const L of doc.layers) {
    if (!L.visible) continue;
    const attrs = [`id="${('L' + L.id)}"`, `data-name="${L.name.replace(/"/g, '&quot;')}"`];
    if (L.opacity < 1) attrs.push(`opacity="${L.opacity}"`);
    if (L.blend !== 'source-over') attrs.push(`style="mix-blend-mode:${L.blend}"`);
    const plain = L.opacity === 1 && L.blend === 'source-over';
    if (L.type === 'vector' && !(L.mask && L.maskEnabled)) {
      const parts = [];
      for (const sh of L.shapes) {
        if (rasterText && sh.type === 'text' && (/[^\x00-\xff]/.test(sh.text) || !PDF_FONTS.test(familyOf(sh.font)))) parts.push(textAsImage(sh, doc.w, plain ? acc : null));
        else parts.push(shapeToSVG(sh));
        if (acc && plain) drawShape(ag, sh);
      }
      if (acc && !plain) { ag.globalAlpha = L.opacity; ag.globalCompositeOperation = L.blend; ag.drawImage(doc.layerImage(L), 0, 0); ag.globalAlpha = 1; ag.globalCompositeOperation = 'source-over'; }
      out.push(`<g ${attrs.join(' ')}>${parts.join('')}</g>`);
    } else {
      const c = layerFinal(doc, L), b = alphaBounds(c);
      if (acc) { ag.globalAlpha = L.opacity; ag.globalCompositeOperation = L.blend; ag.drawImage(c, 0, 0); ag.globalAlpha = 1; ag.globalCompositeOperation = 'source-over'; }
      if (!b) continue;
      const cc = crop(c, b);
      // PDF では、不透明な画像（写真など）は JPEG で（PNG より大幅に速い）
      const url = rasterText && isOpaque(cc) ? cc.toDataURL('image/jpeg', 0.92) : cc.toDataURL('image/png');
      out.push(`<g ${attrs.join(' ')}><image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" xlink:href="${url}"/></g>`);
    }
  }
  out.push('</svg>');
  return out.join('\n');
}

function encodeBMP(c) {
  const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, row = (w * 3 + 3) & ~3, size = 54 + row * h;
  const b = new DataView(new ArrayBuffer(size));
  b.setUint16(0, 0x4d42, true); b.setUint32(2, size, true); b.setUint32(10, 54, true); b.setUint32(14, 40, true);
  b.setInt32(18, w, true); b.setInt32(22, h, true); b.setUint16(26, 1, true); b.setUint16(28, 24, true); b.setUint32(34, row * h, true);
  b.setInt32(38, 2835, true); b.setInt32(42, 2835, true);
  for (let y = 0; y < h; y++) {
    let o = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; b.setUint8(o++, d[i + 2]); b.setUint8(o++, d[i + 1]); b.setUint8(o++, d[i]); }
  }
  return new Blob([b.buffer], { type: 'image/bmp' });
}
async function encodeICO(c) {
  const sizes = [16, 24, 32, 48, 64, 128, 256], pngs = [];
  for (const s of sizes) {
    const t = makeCanvas(s, s), g = t.getContext('2d'), k = s / Math.max(c.width, c.height);
    g.imageSmoothingQuality = 'high'; g.drawImage(c, (s - c.width * k) / 2, (s - c.height * k) / 2, c.width * k, c.height * k);
    pngs.push(new Uint8Array(await (await blob(t, 'image/png')).arrayBuffer()));
  }
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
  head.setUint16(2, 1, true); head.setUint16(4, sizes.length, true);
  let off = head.byteLength;
  sizes.forEach((s, i) => {
    const o = 6 + i * 16; head.setUint8(o, s >= 256 ? 0 : s); head.setUint8(o + 1, s >= 256 ? 0 : s);
    head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true); head.setUint32(o + 8, pngs[i].length, true); head.setUint32(o + 12, off, true);
    off += pngs[i].length;
  });
  return new Blob([head.buffer, ...pngs], { type: 'image/x-icon' });
}
function encodeGIF(c) {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
  const index = applyPalette(data, palette, 'rgba4444');
  const ti = palette.findIndex(p => p[3] === 0);
  const gif = GIFEncoder();
  gif.writeFrame(index, c.width, c.height, { palette, transparent: ti >= 0, transparentIndex: Math.max(0, ti) });
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}
function encodeTIFF(c) {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  return new Blob([UTIF.encodeImage(new Uint8Array(data.buffer), c.width, c.height)], { type: 'image/tiff' });
}
// docs が複数なら複数ページ PDF。dpi はドキュメントの px → pt 換算（既定 96dpi 相当、印刷用 A4 2480px は 300dpi として扱う）
async function encodePDF(docs) {
  // 解像度が設定されていればそれで実寸に（72 のままの古いデータは大きさから推測）
  const ptPer = (d) => (d.ppi && d.ppi !== 72 ? 72 / d.ppi : d.w >= 2000 || d.h >= 2000 ? 72 / 300 : 0.75);
  let pdf = null;
  for (const d of docs) {
    const k = ptPer(d), W = d.w * k, H = d.h * k;
    if (!pdf) pdf = new jsPDF({ orientation: W > H ? 'l' : 'p', unit: 'pt', format: [W, H], compress: true });
    else pdf.addPage([W, H], W > H ? 'l' : 'p');
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0';
    holder.innerHTML = buildSVG(d, { rasterText: true });
    document.body.append(holder);
    try { await pdf.svg(holder.firstElementChild, { x: 0, y: 0, width: W, height: H }); } finally { holder.remove(); }
  }
  return pdf.output('blob');
}
const cssToPsdBlend = (b) => b === 'source-over' ? 'normal' : b.replace(/-/g, ' ');
function encodePSD(doc) {
  const children = doc.layers.map(L => {
    const c = layerFinal(doc, L), b = alphaBounds(c);
    const o = { name: L.name, opacity: L.opacity, blendMode: cssToPsdBlend(L.blend), hidden: !L.visible };
    if (b) { o.canvas = crop(c, b); o.left = b.x; o.top = b.y; }
    return o;
  });
  const ppi = doc.ppi || 72;
  const imageResources = { resolutionInfo: { horizontalResolution: ppi, horizontalResolutionUnit: 'PPI', widthUnit: 'Inches', verticalResolution: ppi, verticalResolutionUnit: 'PPI', heightUnit: 'Inches' } };
  const buf = writePsd({ width: doc.w, height: doc.h, children, canvas: doc.flatten(), imageResources }, { generateThumbnail: true });
  return new Blob([buf], { type: 'image/vnd.adobe.photoshop' });
}
export function projectJSON(doc) {
  return JSON.stringify({
    format: 'maxwell', version: 1, name: doc.name, w: doc.w, h: doc.h,
    layers: doc.layers.map(L => ({
      type: L.type, name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend, locked: L.locked, maskEnabled: L.maskEnabled,
      png: L.canvas ? L.canvas.toDataURL('image/png') : undefined,
      mask: L.mask ? L.mask.toDataURL('image/png') : undefined,
      shapes: L.shapes || undefined,
    })),
  });
}

export const EXPORT_FORMATS = [
  ['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP'], ['gif', 'GIF'], ['bmp', 'BMP'], ['tif', 'TIFF'], ['ico', 'ICO（アイコン）'],
  ['svg', 'SVG（ベクター）'], ['pdf', 'PDF（ベクター）'], ['psd', 'PSD（レイヤー保持）'], ['mxw', 'Maxwell プロジェクト'],
];
export async function exportBlob(doc, fmt, o = {}) {
  const scale = o.scale || 1;
  await loadDocFonts(o.book || [doc]); // 文字のフォントを読み込み終えてから書き出す
  const ppi = (doc.ppi || 72) * scale;
  const flat = (bg) => {
    const f = doc.flatten(bg);
    if (scale === 1) return f;
    const c = makeCanvas(doc.w * scale, doc.h * scale), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(f, 0, 0, c.width, c.height); return c;
  };
  switch (fmt) {
    case 'png': return withPPI(await blob(flat(), 'image/png'), 'png', ppi);
    case 'jpg': return withPPI(await blob(flat(o.bg || '#ffffff'), 'image/jpeg', o.quality ?? 0.92), 'jpg', ppi);
    case 'webp': return blob(flat(), 'image/webp', o.quality ?? 0.92);
    case 'gif': return encodeGIF(flat());
    case 'bmp': return encodeBMP(flat(o.bg || '#ffffff'));
    case 'tif': return encodeTIFF(flat());
    case 'ico': return encodeICO(flat());
    case 'svg': return new Blob([buildSVG(doc)], { type: 'image/svg+xml' });
    case 'pdf': return encodePDF(o.book || [doc]);
    case 'psd': return encodePSD(doc);
    case 'mxw': return encodeDuo(doc);
  }
  throw new Error('未対応の形式: ' + fmt);
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', ico: 'image/x-icon', svg: 'image/svg+xml', pdf: 'application/pdf', psd: 'image/vnd.adobe.photoshop', mxw: 'application/x-maxwell' };

// File System Access API があれば保存ダイアログ、無ければダウンロード
// b は Blob か「Blob を返す関数」。保存先を先に決めてから（ユーザー操作の直後に）中身を作る
// 戻り値：FileSystemFileHandle | null（ダウンロード）| false（キャンセル）
export async function saveBlob(b, filename, ext, handle) {
  const make = async () => (typeof b === 'function' ? await b() : b);
  if (!handle && window.showSaveFilePicker) {
    try {
      handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: ext.toUpperCase(), accept: { [MIME[ext] || 'application/octet-stream']: ['.' + ext] } }] });
    } catch (e) { if (e.name === 'AbortError') return false; console.warn(e); handle = null; }
  }
  if (handle) {
    const data = await make();
    const w = await handle.createWritable(); await w.write(data); await w.close(); return handle;
  }
  const data = await make();
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return null;
}
export { bumpId };
