// Camera Raw 風の写真現像（WebGL2 で GPU 処理。巨大画像はタイル分割で書き出す）
import { app } from './state.js';
import { makeCanvas, cloneCanvas, pool } from './doc.js';
import { el, toast, busy, curveEditor, curveLUT } from './ui.js';
import { blurCanvas } from './filters.js';
import { rasterTarget } from './tools.js';

// ---------- パラメータ ----------
const Z8 = () => [0, 0, 0, 0, 0, 0, 0, 0];
export const DEFAULTS = {
  temp: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  texture: 0, clarity: 0, dehaze: 0, vibrance: 0, saturation: 0,
  hslH: Z8(), hslS: Z8(), hslL: Z8(),
  gShH: 220, gShS: 0, gMidH: 40, gMidS: 0, gHiH: 45, gHiS: 0, gBal: 0,
  curve: [[0, 0], [255, 255]], sharpen: 0, nr: 0, vignette: 0, grain: 0,
};
const P = (o) => ({ ...structuredClone(DEFAULTS), ...o });
export const PRESETS = {
  'ナチュラル': P({ exposure: 0.1, contrast: 10, highlights: -20, shadows: 15, vibrance: 15, clarity: 5 }),
  'ビビッド': P({ contrast: 25, highlights: -15, shadows: 10, vibrance: 35, saturation: 10, clarity: 15, dehaze: 5 }),
  'HDR 風': P({ highlights: -85, shadows: 75, whites: 15, blacks: -15, clarity: 45, texture: 20, vibrance: 25, dehaze: 10 }),
  'シネマティック': P({ contrast: 15, highlights: -30, shadows: 10, saturation: -10, gShH: 195, gShS: 35, gHiH: 35, gHiS: 30, blacks: 10, curve: [[0, 18], [64, 58], [192, 200], [255, 240]], vignette: -20 }),
  'フィルム風': P({ contrast: -10, blacks: 15, saturation: -15, gShH: 170, gShS: 15, gHiH: 45, gHiS: 20, curve: [[0, 24], [128, 128], [255, 235]], grain: 35 }),
  'ふんわり': P({ exposure: 0.35, contrast: -25, highlights: -10, shadows: 30, clarity: -20, vibrance: 10, temp: 8, curve: [[0, 20], [255, 255]] }),
  '夕景': P({ temp: 35, tint: 8, vibrance: 30, highlights: -25, shadows: 10, gHiH: 30, gHiS: 25, dehaze: 10 }),
  'クール': P({ temp: -25, tint: -5, contrast: 10, vibrance: 10, gShH: 210, gShS: 20 }),
  '風景くっきり': P({ dehaze: 25, clarity: 25, texture: 15, vibrance: 25, highlights: -30, shadows: 20, sharpen: 30 }),
  '人物（肌きれい）': P({ exposure: 0.15, texture: -25, clarity: -10, highlights: -15, shadows: 10, vibrance: 10, hslS: [-10, -10, 0, 0, 0, 0, 0, 0], hslL: [5, 10, 0, 0, 0, 0, 0, 0] }),
  'モノクロ': P({ saturation: -100, contrast: 25, clarity: 20, blacks: -10, whites: 10 }),
  'モノクロ（ハイキー）': P({ saturation: -100, exposure: 0.6, contrast: -15, shadows: 30, highlights: -20, grain: 15 }),
};

// ---------- シェーダ ----------
const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0., 1.); }`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc, uBL, uBM, uCurve;
uniform vec2 uTexel, uFull; uniform vec4 uTile;
uniform float uTemp,uTint,uExp,uCon,uHi,uSh,uWh,uBl,uTex,uCla,uDeh,uVib,uSat,uShp,uNR,uVig,uGrain,uGB;
uniform float uHH[8], uHS[8], uHL[8];
uniform vec3 uGS, uGM, uGH;
const float HC[8] = float[8](0., 0.0833, 0.1667, 0.3333, 0.5, 0.625, 0.7639, 0.8889);
vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 srgb(vec3 c){ c = max(c, 0.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - 0.055, step(0.0031308, c)); }
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 rgb2hsv(vec3 c){ vec4 K = vec4(0., -1. / 3., 2. / 3., -1.); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1e-10; return vec3(abs(q.z + (q.w - q.y) / (6. * d + e)), d / (q.x + e), q.x); }
vec3 hsv2rgb(vec3 c){ vec4 K = vec4(1., 2. / 3., 1. / 3., 3.); vec3 p = abs(fract(c.xxx + K.xyz) * 6. - K.www); return c.z * mix(K.xxx, clamp(p - K.xxx, 0., 1.), c.y); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  vec4 s = texture(uSrc, vUv);
  vec3 c = s.rgb;
  vec3 n = (texture(uSrc, vUv + vec2(uTexel.x, 0.)).rgb + texture(uSrc, vUv - vec2(uTexel.x, 0.)).rgb + texture(uSrc, vUv + vec2(0., uTexel.y)).rgb + texture(uSrc, vUv - vec2(0., uTexel.y)).rgb) * 0.25;
  c = mix(c, n, uNR * (1. - smoothstep(0.02, 0.18, length(c - n))));
  vec3 det = c - n;
  c += det * (uTex * 1.2 + uShp * 2.0);
  vec2 g = uTile.xy + vUv * uTile.zw;
  vec3 x = lin(clamp(c, 0., 1.));
  vec3 bl = lin(texture(uBL, g).rgb), bm = lin(texture(uBM, g).rgb);
  vec3 wb = vec3(1. + uTemp * 0.25, 1. - uTint * 0.2, 1. - uTemp * 0.25); wb /= luma(wb);
  float ex = exp2(uExp);
  x *= wb * ex; bl *= wb * ex; bm *= wb * ex;
  if (uDeh > 0.) {
    float dc = min(min(bl.r, bl.g), bl.b) * uDeh * 0.9;
    x = max((x - dc) / max(1. - dc, 0.05), 0.); bm = max((bm - dc) / max(1. - dc, 0.05), 0.);
    x = mix(vec3(luma(x)), x, 1. + uDeh * 0.3);
  } else if (uDeh < 0.) {
    x = mix(x, vec3(luma(bl)) * 0.85 + 0.1, -uDeh * 0.6);
  }
  float lb = log2(max(luma(bl), 1e-4));
  float shW = 1. - smoothstep(-7., -1.2, lb);
  float hiW = smoothstep(-2.6, -0.2, lb);
  float gain = uSh * shW * 1.8 + uHi * hiW * 1.4;
  x *= exp2(gain); bm *= exp2(gain);
  float L = max(luma(x), 1e-5), Lm = max(luma(bm), 1e-5);
  float ps = pow(L, 1. / 2.2), midW = 1. - pow(abs(clamp(ps, 0., 1.) * 2. - 1.), 2.);
  x *= exp2(uCla * clamp(log2(L / Lm), -2., 2.) * 0.7 * midW);
  vec3 p = srgb(x);
  float bp = -uBl * 0.12, wp = 1. - uWh * 0.25;
  p = (p - bp) / (wp - bp);
  vec3 pc = clamp(p, 0., 1.);
  if (uCon > 0.) p = mix(p, pc * pc * (3. - 2. * pc), uCon);
  else p = mix(p, 0.5 + (p - 0.5) * 0.5, -uCon);
  vec3 sh = 0.85 + 0.15 * (1. - exp(-(p - 0.85) / 0.15));
  p = mix(p, sh, step(0.85, p));
  float l = luma(p), sat = max(p.r, max(p.g, p.b)) - min(p.r, min(p.g, p.b));
  p = mix(vec3(l), p, 1. + uSat);
  p = mix(vec3(l), p, 1. + uVib * (1. - clamp(sat, 0., 1.)) * 1.3);
  vec3 hsv = rgb2hsv(clamp(p, 0., 1.));
  float dh = 0., ds = 0., dl = 0., ws = 0.;
  for (int i = 0; i < 8; i++) { float d = abs(hsv.x - HC[i]); d = min(d, 1. - d); float w = max(0., 1. - d / 0.1); dh += w * uHH[i]; ds += w * uHS[i]; dl += w * uHL[i]; ws += w; }
  ws = max(ws, 1.); dh /= ws; ds /= ws; dl /= ws;
  float chroma = hsv.y;
  hsv.x = fract(hsv.x + dh * 0.083); hsv.y = clamp(hsv.y * (1. + ds), 0., 1.);
  p = hsv2rgb(hsv) * (1. + dl * 0.6 * chroma);
  float lg = luma(clamp(p, 0., 1.)), bal = uGB * 0.25;
  float wS = 1. - smoothstep(0., 0.55 + bal, lg), wH = smoothstep(0.45 + bal, 1., lg), wM = clamp(1. - wS - wH, 0., 1.);
  p += uGS * wS + uGM * wM + uGH * wH;
  p = clamp(p, 0., 1.);
  p = vec3(texture(uCurve, vec2(p.r * 255. / 256. + .5 / 256., .5)).r, texture(uCurve, vec2(p.g * 255. / 256. + .5 / 256., .5)).g, texture(uCurve, vec2(p.b * 255. / 256. + .5 / 256., .5)).b);
  float m = max(uFull.x, uFull.y);
  float r = length((g - 0.5) * vec2(uFull.x / m, uFull.y / m) * 2.);
  float vg = smoothstep(0.35, 1.45, r);
  if (uVig < 0.) p *= 1. + uVig * vg; else p = mix(p, vec3(1.), uVig * vg * 0.7);
  float nz = hash(floor(g * uFull / 1.5)) - 0.5;
  p += nz * uGrain * 0.18 * (1. - abs(luma(p) * 2. - 1.) * 0.6);
  o = vec4(clamp(p, 0., 1.), s.a);
}`;

class Engine {
  constructor() {
    const c = this.c = document.createElement('canvas');
    const gl = this.gl = c.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false, alpha: true });
    if (!gl) throw new Error('WebGL2 が使えません');
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'aPos'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['uSrc', 'uBL', 'uBM', 'uCurve', 'uTexel', 'uFull', 'uTile', 'uTemp', 'uTint', 'uExp', 'uCon', 'uHi', 'uSh', 'uWh', 'uBl', 'uTex', 'uCla', 'uDeh', 'uVib', 'uSat', 'uShp', 'uNR', 'uVig', 'uGrain', 'uGB', 'uHH', 'uHS', 'uHL', 'uGS', 'uGM', 'uGH']) this.u[n] = gl.getUniformLocation(pr, n);
    this.t = [0, 1, 2, 3].map(() => gl.createTexture());
    gl.uniform1i(this.u.uSrc, 0); gl.uniform1i(this.u.uBL, 1); gl.uniform1i(this.u.uBM, 2); gl.uniform1i(this.u.uCurve, 3);
    this.max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 8192);
  }
  upload(i, src, w, h) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.t[i]);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (src instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  // 画像全体から局所トーン用のぼかし画像を作る（プレビューと本番で共通）
  setGlobals(src) {
    const small = (long, blur) => {
      const k = Math.min(1, long / Math.max(src.width, src.height));
      const c = makeCanvas(src.width * k, src.height * k), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
      return blurCanvas(c, blur);
    };
    this.upload(1, small(96, 2.5));
    this.upload(2, small(640, 3));
  }
  setParams(p) {
    const gl = this.gl, u = this.u, k = 0.01;
    gl.uniform1f(u.uTemp, p.temp * k); gl.uniform1f(u.uTint, p.tint * k); gl.uniform1f(u.uExp, p.exposure);
    gl.uniform1f(u.uCon, p.contrast * k); gl.uniform1f(u.uHi, p.highlights * k); gl.uniform1f(u.uSh, p.shadows * k);
    gl.uniform1f(u.uWh, p.whites * k); gl.uniform1f(u.uBl, p.blacks * k); gl.uniform1f(u.uTex, p.texture * k);
    gl.uniform1f(u.uCla, p.clarity * k); gl.uniform1f(u.uDeh, p.dehaze * k); gl.uniform1f(u.uVib, p.vibrance * k);
    gl.uniform1f(u.uSat, p.saturation * k); gl.uniform1f(u.uShp, p.sharpen * k); gl.uniform1f(u.uNR, p.nr * k);
    gl.uniform1f(u.uVig, p.vignette * k); gl.uniform1f(u.uGrain, p.grain * k); gl.uniform1f(u.uGB, p.gBal * k);
    gl.uniform1fv(u.uHH, p.hslH.map(v => v * k)); gl.uniform1fv(u.uHS, p.hslS.map(v => v * k)); gl.uniform1fv(u.uHL, p.hslL.map(v => v * k));
    const tint = (h, s) => { // 輝度を変えない色オフセット
      const c = [0, 8, 4].map(n => { const kk = (n + h / 30) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(kk - 3, 9 - kk, 1)); });
      const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
      return c.map(v => (v - l) * s * k * 0.35);
    };
    gl.uniform3fv(u.uGS, tint(p.gShH, p.gShS)); gl.uniform3fv(u.uGM, tint(p.gMidH, p.gMidS)); gl.uniform3fv(u.uGH, tint(p.gHiH, p.gHiS));
    const lut = curveLUT(p.curve), d = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = lut[i]; d[i * 4 + 3] = 255; }
    this.upload(3, d, 256, 1);
  }
  // src: タイル（またはプレビュー）画像。tile: 全体に対する uv 範囲。full: 全体の px サイズ
  draw(src, tile, full) {
    const gl = this.gl, c = this.c;
    if (c.width !== src.width || c.height !== src.height) { c.width = src.width; c.height = src.height; }
    gl.viewport(0, 0, c.width, c.height);
    this.upload(0, src);
    gl.uniform2f(this.u.uTexel, 1 / src.width, 1 / src.height);
    gl.uniform4f(this.u.uTile, tile.x, tile.y, tile.w, tile.h);
    gl.uniform2f(this.u.uFull, full.w, full.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return c;
  }
  // 全解像度で処理（タイル分割）
  renderFull(src, p) {
    this.setParams(p);
    const W = src.width, H = src.height, T = Math.min(this.max, 4096), M = 4;
    const out = makeCanvas(W, H), og = out.getContext('2d');
    const tile = makeCanvas(1, 1), tg = tile.getContext('2d');
    for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) {
      const x0 = Math.max(0, x - M), y0 = Math.max(0, y - M), x1 = Math.min(W, x + T + M), y1 = Math.min(H, y + T + M);
      tile.width = x1 - x0; tile.height = y1 - y0;
      tg.clearRect(0, 0, tile.width, tile.height); tg.drawImage(src, -x0, -y0);
      const r = this.draw(tile, { x: x0 / W, y: y0 / H, w: tile.width / W, h: tile.height / H }, { w: W, h: H });
      const w = Math.min(T, W - x), h = Math.min(T, H - y);
      og.drawImage(r, x - x0, y - y0, w, h, x, y, w, h);
    }
    return out;
  }
}
let engine = null;
const getEngine = () => (engine ??= new Engine());

// 選択範囲の中だけ結果を反映
function withSelection(orig, res, sel, out) {
  const o = out || makeCanvas(orig.width, orig.height), g = o.getContext('2d');
  g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(res, 0, 0, orig.width, orig.height); g.restore();
  if (!sel) return o;
  g.save(); g.globalCompositeOperation = 'destination-in'; g.drawImage(sel, 0, 0); g.restore();
  g.save(); g.globalCompositeOperation = 'destination-over';
  const a = pool(4, orig.width, orig.height), ag = a.getContext('2d');
  ag.save(); ag.globalCompositeOperation = 'copy'; ag.drawImage(orig, 0, 0); ag.globalCompositeOperation = 'destination-out'; ag.drawImage(sel, 0, 0); ag.restore();
  g.drawImage(a, 0, 0); g.restore();
  return o;
}

// ---------- 自動補正 ----------
export function autoParams(src) {
  const k = Math.min(1, 400 / Math.max(src.width, src.height));
  const c = makeCanvas(src.width * k, src.height * k), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const hist = new Uint32Array(256); let n = 0, R = 0, G = 0, B = 0, m = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const y = Math.round(d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722); hist[y]++; n++;
    if (y > 30 && y < 230) { R += d[i]; G += d[i + 1]; B += d[i + 2]; m++; }
  }
  if (!n) return structuredClone(DEFAULTS);
  const pct = (q) => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * q) return v / 255; } return 1; };
  const lo = pct(0.005), med = pct(0.5), hi = pct(0.995);
  const lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const p = structuredClone(DEFAULTS);
  p.exposure = +Math.max(-1.5, Math.min(1.5, Math.log2(lin(0.45) / Math.max(1e-3, lin(med))) * 0.6)).toFixed(2);
  p.whites = Math.round(Math.max(0, Math.min(50, (0.97 - hi) * 220)));
  p.blacks = Math.round(Math.min(0, Math.max(-50, -(lo - 0.02) * 350)));
  p.highlights = hi > 0.97 ? -35 : -10;
  p.shadows = med < 0.35 ? 30 : 12;
  if (m) {
    R /= m; G /= m; B /= m; const avg = (R + G + B) / 3;
    p.temp = Math.round(Math.max(-25, Math.min(25, (B - R) / avg * 70))); // 夕景などの雰囲気を消しすぎないよう控えめに
    p.tint = Math.round(Math.max(-20, Math.min(20, (G - (R + B) / 2) / avg * 70)));
  }
  p.contrast = 8; p.vibrance = 18; p.clarity = 8;
  return p;
}

// ---------- 現像パネル ----------
const HSL_NAMES = ['レッド', 'オレンジ', 'イエロー', 'グリーン', 'アクア', 'ブルー', 'パープル', 'マゼンタ'];
const HSL_COLORS = ['#e33', '#f93', '#ee3', '#3c3', '#3cc', '#36f', '#93f', '#e3c'];

export function openDevelop({ autoApply = false } = {}) {
  const doc = app.doc; if (!doc) return;
  if (app.float) app.float.commit();
  const L = rasterTarget(); if (!L) return;
  if (document.getElementById('devpanel')) return;
  let eng;
  try { eng = getEngine(); } catch (e) { toast('この環境では GPU 現像が使えません：' + e.message); return; }
  const source = L.dev?.src || L.canvas;      // 再編集なら現像前の元画像から
  const params = structuredClone(L.dev?.params || DEFAULTS);
  // プレビューは表示に十分な解像度で GPU 処理
  const pvLong = Math.min(eng.max, 2400, Math.max(source.width, source.height));
  const k = pvLong / Math.max(source.width, source.height);
  const pvSrc = makeCanvas(source.width * k, source.height * k);
  { const g = pvSrc.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(source, 0, 0, pvSrc.width, pvSrc.height); }
  eng.setGlobals(pvSrc);
  const sel = doc.selection;
  const out = makeCanvas(doc.w, doc.h);
  let showBefore = false, fullTimer = null, raf = 0, fullCache = null, panel = null, onKey = null;

  const render = () => {
    raf = 0;
    eng.setParams(params);
    const r = eng.draw(pvSrc, { x: 0, y: 0, w: 1, h: 1 }, { w: source.width, h: source.height });
    withSelection(source, r, sel, out);
    fullCache = null;
    doc.compDirty = true; app.requestRender();
    drawHist(r);
    clearTimeout(fullTimer);
    if (k < 1) fullTimer = setTimeout(() => { // 手を止めたら全解像度で描き直す
      const f = eng.renderFull(source, params);
      withSelection(source, f, sel, out); fullCache = true;
      doc.compDirty = true; app.requestRender();
    }, 450);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };
  doc.livePreview = (layer) => layer === L && !showBefore ? out : (layer === L && showBefore ? source : null);

  if (autoApply) { Object.assign(params, autoParams(source)); return finish(true); }

  // UI
  panel = el('div', { id: 'devpanel' });
  const hist = el('canvas', { width: 300, height: 90, class: 'hist' });
  const hg = hist.getContext('2d');
  let histT = 0;
  function drawHist(c) {
    const now = performance.now(); if (now - histT < 120) return; histT = now;
    const s = makeCanvas(160, Math.max(1, Math.round(160 * c.height / c.width))), sg = s.getContext('2d', { willReadFrequently: true });
    sg.drawImage(c, 0, 0, s.width, s.height);
    const d = sg.getImageData(0, 0, s.width, s.height).data, H = [new Uint32Array(64), new Uint32Array(64), new Uint32Array(64)];
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; H[0][d[i] >> 2]++; H[1][d[i + 1] >> 2]++; H[2][d[i + 2] >> 2]++; }
    const mx = Math.max(...H.map(h => Math.max(...h))) || 1;
    hg.clearRect(0, 0, 300, 90); hg.globalCompositeOperation = 'lighter';
    ['#ff4040', '#40ff40', '#4080ff'].forEach((col, ch) => {
      hg.fillStyle = col; hg.globalAlpha = 0.55; hg.beginPath(); hg.moveTo(0, 90);
      for (let i = 0; i < 64; i++) hg.lineTo(i * 300 / 63, 90 - Math.sqrt(H[ch][i] / mx) * 86);
      hg.lineTo(300, 90); hg.fill();
    });
    hg.globalCompositeOperation = 'source-over'; hg.globalAlpha = 1;
  }
  const inputs = new Map();
  const slider = (label, key, min, max, step = 1, idx = null, track = null) => {
    const get = () => idx == null ? params[key] : params[key][idx];
    const set = (v) => { if (idx == null) params[key] = v; else params[key][idx] = v; };
    const r = el('input', { type: 'range', min, max, step, value: get() });
    const n = el('input', { type: 'number', min, max, step, value: get(), class: 'num' });
    if (track) r.style.background = track;
    r.oninput = () => { n.value = r.value; set(+r.value); schedule(); };
    n.oninput = () => { r.value = n.value; set(+n.value); schedule(); };
    const lb = el('span', { class: 'dl', title: 'ダブルクリックで初期値' }, label);
    const def = idx == null ? DEFAULTS[key] : DEFAULTS[key][idx];
    lb.ondblclick = () => { set(def); r.value = n.value = def; schedule(); };
    inputs.set(key + (idx ?? ''), () => { r.value = n.value = get(); });
    return el('div', { class: 'drow' }, lb, r, n);
  };
  const section = (title, kids, open = true) => {
    const s = el('div', { class: 'dsec' + (open ? '' : ' closed') }, el('h4', { onclick: () => s.classList.toggle('closed') }, title), el('div', { class: 'dbody' }, ...kids));
    return s;
  };
  const syncAll = () => { for (const f of inputs.values()) f(); curveBox.replaceChildren(curveEditor(params.curve, (pts) => { params.curve = pts; schedule(); })); };
  const presetSel = el('select', {}, el('option', { value: '' }, 'プリセット…'), ...Object.keys(PRESETS).map(n => el('option', { value: n }, n)));
  presetSel.onchange = () => { if (!presetSel.value) return; Object.assign(params, structuredClone(PRESETS[presetSel.value])); syncAll(); schedule(); };
  const beforeBtn = el('button', { title: '補正前と比較 (\\)' }, '補正前');
  beforeBtn.onclick = () => { showBefore = !showBefore; beforeBtn.classList.toggle('on', showBefore); doc.compDirty = true; app.requestRender(); };
  const curveBox = el('div', {});
  const hue = 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
  const hslTab = (key, title) => section(title, HSL_NAMES.map((nm, i) => slider(nm, key, -100, 100, 1, i, `linear-gradient(90deg,#555,${HSL_COLORS[i]})`)), false);
  panel.append(
    el('div', { class: 'dhead' }, el('b', {}, 'Camera Raw 現像'), el('span', { class: 'dsize' }, `${source.width}×${source.height}${sel ? '（選択範囲内）' : ''}`)),
    hist,
    el('div', { class: 'dtools' },
      el('button', { class: 'primary', onclick: () => { Object.assign(params, autoParams(source)); syncAll(); schedule(); } }, '自動'),
      presetSel, beforeBtn,
      el('button', { onclick: () => { Object.assign(params, structuredClone(DEFAULTS)); syncAll(); schedule(); } }, 'リセット')),
    el('div', { class: 'dscroll' },
      section('基本補正', [
        slider('色温度', 'temp', -100, 100, 1, null, 'linear-gradient(90deg,#4a7cff,#ddd,#ffb13b)'),
        slider('色かぶり', 'tint', -100, 100, 1, null, 'linear-gradient(90deg,#3bd65a,#ddd,#e04ae0)'),
        slider('露光量', 'exposure', -5, 5, 0.01), slider('コントラスト', 'contrast', -100, 100),
        slider('ハイライト', 'highlights', -100, 100), slider('シャドウ', 'shadows', -100, 100),
        slider('白レベル', 'whites', -100, 100), slider('黒レベル', 'blacks', -100, 100),
      ]),
      section('外観', [
        slider('テクスチャ', 'texture', -100, 100), slider('明瞭度', 'clarity', -100, 100), slider('かすみの除去', 'dehaze', -100, 100),
        slider('自然な彩度', 'vibrance', -100, 100), slider('彩度', 'saturation', -100, 100),
      ]),
      section('トーンカーブ', [curveBox, el('div', { class: 'note' }, 'クリックで点を追加、ダブルクリックで削除')], false),
      hslTab('hslH', 'HSL：色相'), hslTab('hslS', 'HSL：彩度'), hslTab('hslL', 'HSL：輝度'),
      section('カラーグレーディング', [
        slider('シャドウ色相', 'gShH', 0, 360, 1, null, hue), slider('シャドウ量', 'gShS', 0, 100),
        slider('中間色相', 'gMidH', 0, 360, 1, null, hue), slider('中間量', 'gMidS', 0, 100),
        slider('ハイライト色相', 'gHiH', 0, 360, 1, null, hue), slider('ハイライト量', 'gHiS', 0, 100),
        slider('バランス', 'gBal', -100, 100),
      ], false),
      section('ディテール', [slider('シャープ', 'sharpen', 0, 100), slider('ノイズ軽減', 'nr', 0, 100)], false),
      section('効果', [slider('周辺光量', 'vignette', -100, 100), slider('粒子', 'grain', 0, 100)], false),
    ),
    el('div', { class: 'dbtns' },
      el('button', { onclick: () => finish(false) }, 'キャンセル'),
      el('button', { onclick: () => finish(true, true) }, '新規レイヤーに適用'),
      el('button', { class: 'primary', onclick: () => finish(true) }, 'OK')),
  );
  syncAll();
  document.body.append(panel);
  onKey = (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'number') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
    else if (e.key === '\\' || e.code === 'IntlRo' || e.code === 'Backslash') { e.preventDefault(); e.stopPropagation(); beforeBtn.click(); }
  };
  document.addEventListener('keydown', onKey, true);
  app.developing = true;
  render();

  function finish(ok, asNew = false) {
    clearTimeout(fullTimer); if (raf) cancelAnimationFrame(raf);
    if (onKey) document.removeEventListener('keydown', onKey, true);
    panel?.remove();
    app.developing = false;
    doc.livePreview = null;
    if (ok) {
      const done = busy('全解像度で現像しています…');
      setTimeout(() => {
        try {
          const f = eng.renderFull(source, params);
          const res = withSelection(source, f, sel);
          if (asNew) {
            const N = doc.newRaster(L.name + '（現像）');
            N.canvas.getContext('2d').drawImage(res, 0, 0);
            app.push('Camera Raw 現像');
          } else {
            const g = L.ctx(); g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(res, 0, 0); g.restore();
            L.dev = { src: source === L.canvas ? cloneCanvas(source) : source, params: structuredClone(params) };
            doc.markDirty(); app.push(autoApply ? '自動補正' : 'Camera Raw 現像');
          }
        } catch (e) { console.error(e); toast('現像に失敗しました：' + e.message); }
        finally { done(); app.refresh(); app.requestRender(); }
      }, 30);
    } else { doc.compDirty = true; app.requestRender(); }
  }
}
