// AI 選択（被写体・人物・オブジェクト）。モデルはアプリに同梱し、すべて端末内で動く（通信・課金なし）
import { FilesetResolver, ImageSegmenter, InteractiveSegmenter } from '@mediapipe/tasks-vision';
import { app } from './state.js';
import { makeCanvas, Layer } from './doc.js';
import { toast, busy } from './ui.js';
import { combineSelection } from './tools.js';

const base = (p) => new URL(p, document.baseURI).href;
let fileset = null;
const models = {};
async function load(kind) {
  if (models[kind]) return models[kind];
  fileset ??= await FilesetResolver.forVisionTasks(base('mediapipe'));
  const file = { person: 'selfie_multiclass_256x256', subject: 'deeplab_v3', touch: 'interactive_segmentation' }[kind];
  const Cls = kind === 'touch' ? InteractiveSegmenter : ImageSegmenter;
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: base(`models/${file}.${kind === 'touch' ? 'task' : 'tflite'}`), delegate }, outputConfidenceMasks: true, outputCategoryMask: false, ...(kind === 'touch' ? {} : { runningMode: 'IMAGE' }) });
  try { models[kind] = await Cls.createFromOptions(fileset, opts('GPU')); }
  catch (e) { console.warn('GPU 推論に失敗、CPU で実行します', e); models[kind] = await Cls.createFromOptions(fileset, opts('CPU')); }
  return models[kind];
}

// ---------- 画像処理の下ごしらえ ----------
function scaled(src, long) {
  const k = Math.min(1, long / Math.max(src.width, src.height));
  const c = makeCanvas(Math.max(1, src.width * k), Math.max(1, src.height * k)), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
// 推論結果（Float32 のマスク）をそのまま取り出す
function masksOf(res) {
  const out = (res.confidenceMasks || []).map(m => ({ w: m.width, h: m.height, d: new Float32Array(m.getAsFloat32Array()) }));
  res.close?.();
  return out;
}
// マスク（Float32）を別サイズへ（バイリニア）
function resize(m, W, H) {
  if (m.w === W && m.h === H) return m.d;
  const o = new Float32Array(W * H), sx = m.w / W, sy = m.h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, (y + 0.5) * sy - 0.5), y0 = Math.min(m.h - 1, fy | 0), y1 = Math.min(m.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5), x0 = Math.min(m.w - 1, fx | 0), x1 = Math.min(m.w - 1, x0 + 1), tx = fx - x0;
      const a = m.d[y0 * m.w + x0] * (1 - tx) + m.d[y0 * m.w + x1] * tx, b = m.d[y1 * m.w + x0] * (1 - tx) + m.d[y1 * m.w + x1] * tx;
      o[y * W + x] = a * (1 - ty) + b * ty;
    }
  }
  return o;
}
// 箱フィルタ（累積和、O(n)）
function box(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0; const row = y * w;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s / (2 * r + 1);
      s += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1);
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
// ガイデッドフィルタ：粗いマスクを画像の輪郭（髪の毛など）に沿わせる
function guided(I, p, w, h, r, eps) {
  const n = w * h, II = new Float32Array(n), Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) { II[i] = I[i] * I[i]; Ip[i] = I[i] * p[i]; }
  const mI = box(I, w, h, r), mp = box(p, w, h, r), mII = box(II, w, h, r), mIp = box(Ip, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i], cv = mIp[i] - mI[i] * mp[i];
    a[i] = cv / (v + eps); b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = box(a, w, h, r), mb = box(b, w, h, r), q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}
function lumaOf(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, L = new Float32Array(c.width * c.height);
  for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
  return L;
}
// 確率マスク → 精密化 → ドキュメントサイズのアルファキャンバス
function finishMask(prob, work, doc, { refine = true } = {}) {
  const w = work.width, h = work.height;
  let q = prob;
  if (refine) {
    const I = lumaOf(work), r = Math.max(2, Math.round(Math.max(w, h) / 260));
    q = guided(I, prob, w, h, r, 2e-4);
    // 2 段目：細い範囲でもう一度（髪の毛の境界をくっきり）
    q = guided(I, q.map(v => Math.min(1, Math.max(0, v))), w, h, Math.max(1, r >> 1), 1e-4);
  }
  const c = makeCanvas(w, h), g = c.getContext('2d'), id = g.createImageData(w, h);
  for (let i = 0, j = 0; j < q.length; i += 4, j++) {
    let v = (q[j] - 0.12) / 0.76; v = v < 0 ? 0 : v > 1 ? 1 : v;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = 255; id.data[i + 3] = v * 255;
  }
  g.putImageData(id, 0, 0);
  const out = makeCanvas(doc.w, doc.h), og = out.getContext('2d');
  og.imageSmoothingQuality = 'high'; og.drawImage(c, 0, 0, doc.w, doc.h);
  return out;
}

// ---------- 被写体 / 人物 ----------
function sourceImage(doc) { return doc.flatten('#fff'); }

// mode: 'subject'（主な被写体：人・動物・物）| 'person'（人物だけ）
export async function subjectMask(doc, mode = 'subject') {
  const src = sourceImage(doc);
  const inp = scaled(src, 1024);
  const work = scaled(src, 1600);
  const W = work.width, H = work.height, n = W * H;
  const [seg, sel] = await Promise.all([load('subject'), load('person')]);
  const dl = masksOf(seg.segment(inp));            // DeepLab：0=背景, 15=人, ほか動物・乗り物・家具など
  const sf = masksOf(sel.segment(inp));            // 人物セグメンタ：0=背景, 1..5=髪・肌・服など
  const personDL = dl[15] ? resize(dl[15], W, H) : new Float32Array(n);
  const selfie = sf[0] ? resize(sf[0], W, H) : null;
  let area = 0; for (let i = 0; i < n; i++) area += personDL[i] > 0.5;
  const hasPerson = area / n > 0.004;
  // 人物セグメンタは「人がいる付近」だけ使う（遠景の誤検出を防ぐ）
  let near = null;
  if (hasPerson && selfie) {
    const blurR = Math.max(3, Math.round(Math.max(W, H) / 70));
    near = box(personDL.map(v => v > 0.3 ? 1 : 0), W, H, blurR);
  }
  // 「被写体」：人・動物を最優先、いなければ乗り物、それも無ければ中央にある大きな物（家具などは後回し）
  let subj = null;
  if (mode === 'subject') {
    const area = dl.map(m => { let a = 0, cx = 0; for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const v = m.d[y * m.w + x]; if (v > 0.5) { a++; cx += 1 - Math.hypot(x / m.w - 0.5, y / m.h - 0.5); } } return { a: a / (m.w * m.h), c: a ? cx / a : 0 }; });
    const LIVING = [15, 8, 12, 3, 13, 10, 17], VEHICLE = [1, 2, 4, 6, 7, 14, 19];
    const pick = (ids) => ids.filter(c => dl[c] && area[c].a > 0.004);
    let cls = pick(LIVING);
    if (!cls.length) cls = pick(VEHICLE);
    if (!cls.length) {
      let best = -1, bs = 0;
      for (let c = 1; c < dl.length; c++) { const sc = area[c].a * area[c].c; if (sc > bs) { bs = sc; best = c; } }
      if (best > 0) cls = [best];
    }
    if (cls.length) {
      subj = new Float32Array(n);
      for (const c of cls) { const r = resize(dl[c], W, H); for (let i = 0; i < n; i++) subj[i] = Math.min(1, subj[i] + r[i]); }
    }
  }
  const prob = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = personDL[i];
    if (near && selfie) p = Math.max(p, (1 - selfie[i]) * Math.min(1, near[i] * 2));
    if (subj) p = Math.max(p, subj[i]);
    prob[i] = p;
  }
  let tot = 0; for (let i = 0; i < n; i++) tot += prob[i] > 0.5;
  if (tot / n < 0.002) {
    if (mode === 'person') return null;
    // 何も見つからない：顕著性の代わりに中央の物体（人物セグメンタ）を使う
    if (selfie) for (let i = 0; i < n; i++) prob[i] = 1 - selfie[i];
  }
  // 見つけた被写体の中心を「クリック」して、細部（手足・しっぽ・持ち物）まで拾う
  if (tot / n >= 0.002) {
    try {
      let sx = 0, sy = 0, sw = 0;
      for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const v = prob[y * W + x]; if (v > 0.8) { sx += x * v; sy += y * v; sw += v; } }
      if (sw) {
        let cx = sx / sw, cy = sy / sw;
        if (prob[(cy | 0) * W + (cx | 0)] < 0.5) { // 中心が外れていたら一番近い被写体の点へ
          let best = 1e18; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (prob[y * W + x] > 0.8) { const d = (x - cx) ** 2 + (y - cy) ** 2; if (d < best) { best = d; sx = x; sy = y; } }
          cx = sx; cy = sy;
        }
        const t = await touchMask(doc, [{ mode: 'pos', pts: [{ x: cx * doc.w / W, y: cy * doc.h / H }] }]);
        // 元の推定と重なる場合だけ合成（別の物を拾ってしまうのを防ぐ）
        let inter = 0, tOn = 0; for (let i = 0; i < n; i++) { if (t.prob[i] > 0.5) { tOn++; if (prob[i] > 0.3) inter++; } }
        if (tOn && inter / tOn > 0.55) for (let i = 0; i < n; i++) prob[i] = Math.max(prob[i], t.prob[i]);
      }
    } catch (e) { console.warn('細部の補完に失敗', e); }
  }
  keepMainParts(prob, W, H);
  return finishMask(prob, work, doc);
}
// 小さな離れ島（誤検出）を消す：最大の塊の 4% 未満の塊は捨てる
function keepMainParts(prob, W, H) {
  const lab = new Int32Array(W * H), sizes = [0], st = [];
  for (let s0 = 0; s0 < W * H; s0++) {
    if (lab[s0] || prob[s0] < 0.5) continue;
    const id = sizes.length; let n = 0; lab[s0] = id; st.push(s0);
    while (st.length) {
      const i = st.pop(), x = i % W; n++;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W];
      for (const j of nb) if (j >= 0 && j < W * H && !lab[j] && prob[j] >= 0.5) { lab[j] = id; st.push(j); }
    }
    sizes.push(n);
  }
  const big = Math.max(0, ...sizes);
  // 弱い確率の画素は近くの塊に従う：まず小さい塊を 0 に
  for (let i = 0; i < prob.length; i++) if (lab[i] && sizes[lab[i]] < big * 0.04) prob[i] = 0;
  // 塊から離れた半端な確率（にじみ）を抑える
  const near = box(Float32Array.from(lab, (l) => (l && sizes[l] >= big * 0.04 ? 1 : 0)), W, H, Math.max(2, Math.round(Math.max(W, H) / 200)));
  for (let i = 0; i < prob.length; i++) if (!lab[i]) prob[i] *= Math.min(1, near[i] * 3);
}

async function run(label, fn) {
  const doc = app.doc; if (!doc) return;
  if (app.float) app.float.commit();
  const done = busy(`${label}… 初回はモデルの準備に数秒かかります`);
  try { await done.frame(); return await fn(doc, done); }
  catch (e) { console.error(e); toast(`${label}に失敗しました：${e.message}`); }
  finally { done(); app.refresh(); app.requestRender(); }
}

export const selectSubject = (mode = 'subject', how = 'new') => run(mode === 'person' ? '人物を選択' : '被写体を選択', async (doc) => {
  const m = await subjectMask(doc, mode);
  if (!m) { toast('人物が見つかりませんでした'); return; }
  combineSelection(doc, m, how, mode === 'person' ? '人物を選択' : '被写体を選択');
});

export const selectSky = () => run('空を選択', async (doc) => {
  const src = sourceImage(doc), inp = scaled(src, 1024), work = scaled(src, 1600);
  const seg = await load('subject');
  const dl = masksOf(seg.segment(inp));
  const W = work.width, H = work.height, bg = resize(dl[0], W, H), px = work.getContext('2d').getImageData(0, 0, W, H).data;
  // 背景のうち、上側から連続していて明るい / 青い部分
  const prob = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    const bright = (r + g + b) / 765, blue = (b - r) / 255;
    prob[i] = bg[i] * Math.min(1, Math.max(0, (bright - 0.35) * 2 + blue * 2)) * (y < H * 0.75 ? 1 : 0.2);
  }
  // 上端からつながっている領域だけ残す
  const seen = new Uint8Array(W * H), st = [];
  for (let x = 0; x < W; x++) if (prob[x] > 0.4) { seen[x] = 1; st.push(x); }
  while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && !seen[j] && prob[j] > 0.4) { seen[j] = 1; st.push(j); } }
  for (let i = 0; i < prob.length; i++) if (!seen[i]) prob[i] *= 0.15;
  combineSelection(doc, finishMask(prob, work, doc), 'new', '空を選択');
});

// 背景を削除（アクティブなラスターレイヤーにマスクを付ける＝あとから修正できる）
export const removeBackground = () => run('背景を削除', async (doc) => {
  const L = doc.active;
  if (!L || L.type !== 'raster') { toast('ラスターレイヤーを選んでください'); return; }
  const m = await subjectMask(doc, 'subject');
  L.mask = m; L.maskEnabled = true; L._maskShared = false;
  doc.markDirty(); app.push('背景を削除');
  toast('マスクで背景を隠しました（マスクを筆で塗って修正できます）');
});

// 背景をぼかす（被写界深度・ポートレートモード風）。結果は新規レイヤー
export const blurBackground = (amount = 0.012) => run('背景をぼかす', async (doc) => {
  const m = await subjectMask(doc, 'subject');
  const src = doc.flatten();
  const W = doc.w, H = doc.h, r = Math.max(2, Math.round(Math.max(W, H) * amount));
  // 被写体を除いた背景だけをぼかす（被写体の色がにじまないよう正規化）
  const bgOnly = makeCanvas(W, H), bg = bgOnly.getContext('2d');
  bg.drawImage(src, 0, 0); bg.globalCompositeOperation = 'destination-out'; bg.drawImage(m, 0, 0);
  const k = Math.min(1, 1600 / Math.max(W, H)); // 縮小してぼかす（高速＆大きなボケ）
  const sm = makeCanvas(W * k, H * k), sg = sm.getContext('2d');
  sg.filter = `blur(${r * k}px)`; sg.drawImage(bgOnly, 0, 0, sm.width, sm.height);
  // アルファで割って色を正規化 → ボケの縁が暗くならない
  const id = sg.getImageData(0, 0, sm.width, sm.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a > 0) d[i + 3] = 255; }
  sg.filter = 'none'; sg.putImageData(id, 0, 0);
  const out = makeCanvas(W, H), og = out.getContext('2d');
  og.imageSmoothingQuality = 'high'; og.drawImage(sm, 0, 0, W, H);
  og.globalCompositeOperation = 'destination-in'; og.drawImage(invert(m), 0, 0);
  const L = new Layer(doc, 'raster', { name: '背景ぼかし' });
  L.canvas.getContext('2d').drawImage(out, 0, 0);
  doc.addLayer(L, doc.layers.length);
  app.push('背景をぼかす');
  toast('「背景ぼかし」レイヤーを追加しました（不透明度で強さを調整できます）');
});
function invert(m) {
  const c = makeCanvas(m.width, m.height), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(m, 0, 0);
  return c;
}

// オブジェクト選択：クリック（点）またはドラッグで囲んだ物を選択
// 画像の特徴（エンコーダ）は 1 回だけ計算し、同じ画像なら使い回す
let touchImg = null;
async function touchMask(doc, strokes) {
  const seg = await load('touch');
  const key = doc.id + ':' + doc.ver;
  if (!touchImg || touchImg.key !== key) {
    const src = sourceImage(doc);
    touchImg = { key, work: scaled(src, 1600) };
    seg.setImage(scaled(src, 1024));
  }
  // 1 点だけのストロークは GPU で失敗するため、クリックは小さな円の落書きとして渡す
  strokes = strokes.map(st => st.pts.length > 1 ? st : { ...st, pts: dot(st.pts[0], Math.max(doc.w, doc.h) * 0.006) });
  const m = seg.segment(strokes.map(st => ({ brushMode: st.mode === 'lasso' ? 3 : st.mode === 'neg' ? 2 : 1, isCompleted: true, point: st.pts.map(p => ({ x: Math.min(1, Math.max(0, p.x / doc.w)), y: Math.min(1, Math.max(0, p.y / doc.h)) })) })));
  const r = { w: m.width, h: m.height, d: new Float32Array(m.getAsFloat32Array()) };
  m.close?.();
  return { prob: resize(r, touchImg.work.width, touchImg.work.height), work: touchImg.work };
}
const dot = (p, r) => Array.from({ length: 12 }, (_, i) => ({ x: p.x + r * Math.cos(i / 12 * 2 * Math.PI), y: p.y + r * Math.sin(i / 12 * 2 * Math.PI) }));
export async function selectObject(doc, strokes, how = 'new') {
  return run('オブジェクトを選択', async () => {
    const { prob, work } = await touchMask(doc, strokes);
    let on = 0; for (const v of prob) on += v > 0.5;
    if (!on) { toast('見つかりませんでした。物の上をクリックするか、ドラッグで囲んでください'); return; }
    combineSelection(doc, finishMask(prob, work, doc), how, 'オブジェクトを選択');
  });
}
export const selectObjectAt = (doc, pt, how) => selectObject(doc, [{ mode: 'pos', pts: [pt] }], how);
