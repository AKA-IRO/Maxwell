// 印刷まわり：新規ドキュメント（実寸・解像度・塗り足し）、画像解像度、トンボ、ガイドの作成
import { app } from './state.js';
import { el } from './ui.js';
import { lineShape } from './vector.js';
import { Layer } from './doc.js';
import { UNITS, pxPerUnit, toUnit, fromUnit } from './snap.js';

// 値を入れると他の欄が連動するダイアログ（ui.js の dialog より自由に組める）
function form(title, build, { ok = 'OK', width = 460 } = {}) {
  return new Promise((resolve) => {
    const body = el('div', { class: 'modal-body' });
    const box = el('div', { class: 'modal', style: { width: width + 'px' } }, el('div', { class: 'modal-title' }, title), body);
    const back = el('div', { class: 'modal-back' }, box);
    const get = build(body);
    const close = (r) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(r); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(null); }
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.stopPropagation(); e.preventDefault(); close(get()); }
    };
    document.addEventListener('keydown', onKey, true);
    box.append(el('div', { class: 'modal-btns' }, el('button', { onclick: () => close(null) }, 'キャンセル'), el('button', { class: 'primary', onclick: () => close(get()) }, ok)));
    document.body.append(back);
    setTimeout(() => box.querySelector('input,select')?.focus(), 0);
  });
}
const row = (label, ...kids) => el('label', { class: 'field' }, el('span', {}, label), ...kids);
const num = (v, step = 'any') => { const i = el('input', { type: 'number', step, value: v }); i.style.width = '90px'; return i; };
const sel = (choices, v) => el('select', {}, ...choices.map(([k, l]) => el('option', { value: k, selected: String(k) === String(v) }, l)));
const r = (v, unit) => +v.toFixed(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);

// 用紙サイズ（mm）と画面用サイズ（px）
export const PAPERS = [
  ['a3', 'A3（297×420 mm）', 297, 420], ['a4', 'A4（210×297 mm）', 210, 297], ['a5', 'A5（148×210 mm）', 148, 210], ['a6', 'A6（105×148 mm）', 105, 148],
  ['b4', 'B4（257×364 mm）', 257, 364], ['b5', 'B5（182×257 mm）', 182, 257], ['b6', 'B6（128×182 mm）', 128, 182],
  ['postcard', 'はがき（100×148 mm）', 100, 148], ['meishi', '名刺（91×55 mm）', 91, 55], ['l', 'L 判写真（89×127 mm）', 89, 127], ['2l', '2L 判写真（127×178 mm）', 127, 178],
  ['letter', 'US レター（8.5×11 in）', 215.9, 279.4],
];
const SCREENS = [
  ['1920x1080', 'フル HD 1920×1080'], ['3840x2160', '4K 3840×2160'], ['1280x720', 'HD 1280×720'], ['1080x1080', 'SNS 正方形 1080×1080'],
  ['1080x1350', 'SNS 縦 1080×1350'], ['1080x1920', 'ストーリー・縦動画 1080×1920'], ['1500x500', 'ヘッダー 1500×500'], ['1200x630', 'OGP 画像 1200×630'], ['512x512', 'アイコン 512×512'],
];

// 幅・高さ・単位・解像度の欄（連動）
function sizeBlock(body, { w, h, ppi, unit, lockPx = false }) {
  let st = { w, h, ppi, unit, keep: true, ratio: w / h };
  const W = num(r(toUnit(w, unit, ppi), unit)), H = num(r(toUnit(h, unit, ppi), unit));
  const U = sel(UNITS, unit), P = num(ppi, 1), K = el('input', { type: 'checkbox', checked: true });
  const info = el('div', { class: 'note' });
  const show = () => {
    W.value = r(toUnit(st.w, st.unit, st.ppi), st.unit); H.value = r(toUnit(st.h, st.unit, st.ppi), st.unit);
    const mm = (px) => (px / st.ppi * 25.4).toFixed(1);
    info.textContent = `${Math.round(st.w)} × ${Math.round(st.h)} px ／ 印刷すると ${mm(st.w)} × ${mm(st.h)} mm（${st.ppi} ppi）${st.w * st.h > 150e6 ? '　※ 大きすぎます' : ''}`;
  };
  W.oninput = () => { st.w = fromUnit(+W.value || 0, st.unit, st.ppi); if (st.keep) st.h = st.w / st.ratio; show(); H.value = r(toUnit(st.h, st.unit, st.ppi), st.unit); };
  H.oninput = () => { st.h = fromUnit(+H.value || 0, st.unit, st.ppi); if (st.keep) st.w = st.h * st.ratio; show(); };
  W.onchange = H.onchange = show;
  U.onchange = () => { st.unit = U.value; show(); };
  K.onchange = () => { st.keep = K.checked; st.ratio = st.w / st.h; };
  P.oninput = () => {
    const np = Math.max(1, +P.value || 72);
    // 実寸を保ったまま解像度を変える（lockPx のときはピクセル数を保つ）
    if (!lockPx() && st.unit !== 'px') { st.w = st.w / st.ppi * np; st.h = st.h / st.ppi * np; }
    st.ppi = np; show();
  };
  body.append(
    row('幅', W, ' ', U), row('高さ', H, el('label', { style: { marginLeft: '8px', display: 'inline-flex', gap: '4px', alignItems: 'center' } }, K, '縦横比を固定')),
    row('解像度', P, ' ppi（画面用 72、印刷用 300〜350）'), info);
  show();
  return {
    get: () => ({ w: Math.max(1, Math.round(st.w)), h: Math.max(1, Math.round(st.h)), ppi: st.ppi, unit: st.unit }),
    set(o) { Object.assign(st, o); if (o.w || o.h) st.ratio = st.w / st.h; if (o.ppi) P.value = o.ppi; if (o.unit) U.value = o.unit; show(); },
  };
}

// ---------- 新規ドキュメント ----------
export async function newDocDialog(newDoc) {
  const v = await form('新規ドキュメント', (body) => {
    const name = el('input', { type: 'text', value: '名称未設定' });
    const preset = sel([['custom', 'カスタム'], ...PAPERS.map(p => ['paper:' + p[0], '印刷：' + p[1]]), ...SCREENS.map(([k, l]) => ['px:' + k, '画面：' + l])], 'custom');
    const orient = sel([['p', '縦'], ['l', '横']], 'p');
    body.append(row('名前', name), row('プリセット', preset, ' ', orient));
    const size = sizeBlock(body, { w: 1920, h: 1080, ppi: 72, unit: app.units || 'px', lockPx: () => false });
    const bleed = num(0, 0.5);
    body.append(row('塗り足し', bleed, ' mm（印刷で端まで色を付けるとき 3 mm）'));
    const bg = sel([['white', '白'], ['transparent', '透明'], ['black', '黒'], ['bgcolor', '背景色']], 'white');
    const first = sel([['raster', 'ラスター（写真・ペイント）'], ['vector', 'ベクター（図形・文字）']], 'vector');
    body.append(row('背景', bg), row('最初のレイヤー', first));
    const apply = () => {
      const p = preset.value;
      if (p.startsWith('paper:')) {
        const [, , mw, mh] = PAPERS.find(x => x[0] === p.slice(6));
        const [a, b] = orient.value === 'l' ? [Math.max(mw, mh), Math.min(mw, mh)] : [Math.min(mw, mh), Math.max(mw, mh)];
        const isCard = p.endsWith('meishi');
        const [ww, hh] = isCard ? (orient.value === 'p' ? [55, 91] : [91, 55]) : [a, b];
        const ppi = 350;
        size.set({ ppi, unit: 'mm', w: ww / 25.4 * ppi, h: hh / 25.4 * ppi });
        if (+bleed.value === 0) bleed.value = 3;
        if (first.value === 'raster') first.value = 'vector';
      } else if (p.startsWith('px:')) {
        const [ww, hh] = p.slice(3).split('x').map(Number);
        size.set({ ppi: 72, unit: 'px', w: orient.value === 'l' && hh > ww ? hh : ww, h: orient.value === 'l' && hh > ww ? ww : hh });
        bleed.value = 0;
      }
    };
    preset.onchange = apply; orient.onchange = apply;
    return () => ({ name: name.value || '名称未設定', ...size.get(), bleed: Math.max(0, +bleed.value || 0), bg: bg.value, first: first.value });
  });
  if (!v) return;
  const b = Math.round(v.bleed / 25.4 * v.ppi);
  if (v.unit !== 'px') app.setUnits?.(v.unit);
  newDoc(v.w + b * 2, v.h + b * 2, v.bg, v.name, v.first, (doc) => {
    doc.ppi = v.ppi;
    if (b) {
      // 塗り足し込みのサイズで作り、仕上がり線にガイドを引く
      doc.trim = { x: b, y: b, w: v.w, h: v.h, bleed: b };
      doc.guides.push({ axis: 'v', pos: b }, { axis: 'v', pos: b + v.w }, { axis: 'h', pos: b }, { axis: 'h', pos: b + v.h });
    }
  });
}

// ---------- 画像解像度 ----------
export async function imageSizeDialog(doc, apply) {
  let resample;
  const v = await form('画像解像度', (body) => {
    resample = el('input', { type: 'checkbox', checked: true });
    body.append(el('div', { class: 'note' }, '「再サンプル」を外すと、ピクセル数はそのままで、印刷したときの大きさ（解像度）だけを変えます。'));
    const size = sizeBlock(body, { w: doc.w, h: doc.h, ppi: doc.ppi || 72, unit: app.units || 'px', lockPx: () => !resample.checked });
    body.append(row('再サンプル', el('label', { style: { display: 'inline-flex', gap: '4px', alignItems: 'center' } }, resample, '画素数を変える（拡大・縮小する）')));
    resample.onchange = () => { if (!resample.checked) size.set({ w: doc.w, h: doc.h }); };
    return () => ({ ...size.get(), resample: resample.checked });
  });
  if (!v) return;
  if (!v.resample) { doc.ppi = v.ppi; doc.markDirty(); app.push('解像度'); app.refresh(); return; }
  apply(v.w, v.h, v.ppi);
}

// ---------- トンボ（トリムマーク） ----------
export async function trimMarksDialog(doc, { selBounds, resizeDoc }) {
  const ppi = doc.ppi || 72, mm = (x) => x / 25.4 * ppi;
  const v = await form('トンボを作成', (body) => {
    const tgt = sel([
      ...(doc.trim ? [['trim', '仕上がり線（新規作成時の塗り足しの内側）']] : []),
      ...(selBounds ? [['sel', '選択している図形の範囲']] : []),
      ['doc', 'ドキュメント全体を仕上がりにする'],
    ], doc.trim ? 'trim' : selBounds ? 'sel' : 'doc');
    const style = sel([['jp', '日本式（内トンボ・外トンボの二重線＋センター）'], ['west', '西洋式（一本線）']], 'jp');
    const bleed = num(doc.trim ? +(doc.trim.bleed / ppi * 25.4).toFixed(1) : 3, 0.5);
    const grow = el('input', { type: 'checkbox', checked: true });
    body.append(
      el('div', { class: 'note' }, `印刷所に入稿するときの裁断の目印を作ります（解像度 ${ppi} ppi で計算）。トンボは「トンボ」レイヤーにまとめて作られ、ロックされます。`),
      row('仕上がりの範囲', tgt), row('形式', style), row('塗り足し', bleed, ' mm'),
      row('カンバス', el('label', { style: { display: 'inline-flex', gap: '4px', alignItems: 'center' } }, grow, 'トンボが入るように、まわりを広げる')));
    return () => ({ target: tgt.value, style: style.value, bleed: Math.max(0, +bleed.value || 0), grow: grow.checked });
  });
  if (!v) return;
  let F = v.target === 'trim' ? { ...doc.trim } : v.target === 'sel' ? { ...selBounds } : { x: 0, y: 0, w: doc.w, h: doc.h };
  const b = mm(v.bleed), L = mm(10), gap = mm(1), margin = Math.ceil(b + L + mm(3));
  if (v.grow) {
    const need = Math.max(0, margin - F.x, margin - F.y, F.x + F.w + margin - doc.w, F.y + F.h + margin - doc.h);
    if (need > 0) {
      const o = Math.ceil(need);
      resizeDoc(doc, doc.w + o * 2, doc.h + o * 2, o, o);
      F = { ...F, x: F.x + o, y: F.y + o };
      doc.guides = doc.guides.map(g => ({ ...g, pos: g.pos + o }));
    }
  }
  const sw = Math.max(1, mm(0.1)), st = { stroke: '#000000', sw, fill: null, cap: 'butt' };
  const shapes = [];
  const ln = (x1, y1, x2, y2) => shapes.push(lineShape(x1, y1, x2, y2, st));
  const { x: l, y: t } = F, rgt = F.x + F.w, btm = F.y + F.h;
  // 4 隅：sx, sy は外側の向き
  for (const [cx, cy, sx, sy] of [[l, t, -1, -1], [rgt, t, 1, -1], [l, btm, -1, 1], [rgt, btm, 1, 1]]) {
    if (v.style === 'jp') {
      ln(cx + sx * b, cy, cx + sx * (b + L), cy);            // 内トンボ（仕上がり線の延長）
      ln(cx, cy + sy * b, cx, cy + sy * (b + L));
      ln(cx, cy + sy * b, cx + sx * (b + L), cy + sy * b);   // 外トンボ（塗り足し線の延長）
      ln(cx + sx * b, cy, cx + sx * b, cy + sy * (b + L));
    } else {
      ln(cx + sx * (b + gap), cy, cx + sx * (b + L), cy);
      ln(cx, cy + sy * (b + gap), cx, cy + sy * (b + L));
    }
  }
  if (v.style === 'jp') {
    // センタートンボ（十字）
    const mx = l + F.w / 2, my = t + F.h / 2, c = L * 0.6;
    for (const sy of [-1, 1]) { const y0 = sy < 0 ? t - b : btm + b; ln(mx, y0 + sy * gap, mx, y0 + sy * L); ln(mx - c, y0 + sy * L * 0.55, mx + c, y0 + sy * L * 0.55); }
    for (const sx of [-1, 1]) { const x0 = sx < 0 ? l - b : rgt + b; ln(x0 + sx * gap, my, x0 + sx * L, my); ln(x0 + sx * L * 0.55, my - c, x0 + sx * L * 0.55, my + c); }
  }
  let layer = doc.layers.find(x => x.type === 'vector' && x.name === 'トンボ');
  if (!layer) { layer = new Layer(doc, 'vector', { name: 'トンボ' }); doc.layers.push(layer); }
  layer.shapes = shapes; layer.locked = true;
  doc.trim = { ...F, bleed: b };
  // 仕上がり線・塗り足し線にガイドも引いておく
  const add = (axis, pos) => { if (!doc.guides.some(g => g.axis === axis && Math.abs(g.pos - pos) < 0.5)) doc.guides.push({ axis, pos }); };
  add('v', l); add('v', rgt); add('h', t); add('h', btm);
  if (b) { add('v', l - b); add('v', rgt + b); add('h', t - b); add('h', btm + b); }
  doc.markDirty(); app.push('トンボを作成'); app.refresh();
}

// ---------- 新規ガイド・ガイドレイアウト ----------
export async function newGuideDialog(doc) {
  const unit = app.units || 'px';
  const v = await form('新規ガイド', (body) => {
    const axis = sel([['v', '垂直（縦の線）'], ['h', '水平（横の線）']], 'v');
    const pos = num(0);
    body.append(row('方向', axis), row('位置', pos, ` ${unit}（${doc.trim ? '仕上がり線' : '左端・上端'}から）`));
    const o = doc.trim ? { v: doc.trim.x, h: doc.trim.y } : { v: 0, h: 0 };
    return () => ({ axis: axis.value, pos: o[axis.value] + fromUnit(+pos.value || 0, unit, doc.ppi) });
  }, { width: 380 });
  if (!v) return;
  doc.guides.push(v); app.push('ガイド'); app.requestRender();
}
export async function guideLayoutDialog(doc) {
  const unit = app.units || 'px', ppu = pxPerUnit(unit, doc.ppi);
  const v = await form('ガイドレイアウト（段組み）', (body) => {
    const cols = num(3, 1), rows = num(1, 1), gx = num(r(toUnit(Math.round(doc.w * 0.02), unit, doc.ppi), unit)), gy = num(r(toUnit(Math.round(doc.w * 0.02), unit, doc.ppi), unit));
    const m = num(r(toUnit(Math.round(Math.min(doc.w, doc.h) * 0.06), unit, doc.ppi), unit));
    const clear = el('input', { type: 'checkbox', checked: true });
    body.append(
      el('div', { class: 'note' }, '余白と段（列・行）にそってガイドを引きます。レイアウトの土台に。'),
      row('列', cols, ' 間隔 ', gx, ' ' + unit), row('行', rows, ' 間隔 ', gy, ' ' + unit), row('余白（四辺）', m, ' ' + unit),
      row('既存のガイド', el('label', { style: { display: 'inline-flex', gap: '4px', alignItems: 'center' } }, clear, '消してから引く')));
    return () => ({ cols: Math.max(1, +cols.value | 0), rows: Math.max(1, +rows.value | 0), gx: +gx.value * ppu, gy: +gy.value * ppu, m: +m.value * ppu, clear: clear.checked });
  });
  if (!v) return;
  const base = doc.trim || { x: 0, y: 0, w: doc.w, h: doc.h };
  const G = v.clear ? [] : doc.guides.slice();
  const x0 = base.x + v.m, y0 = base.y + v.m, W = base.w - v.m * 2, H = base.h - v.m * 2;
  const cw = (W - v.gx * (v.cols - 1)) / v.cols, rh = (H - v.gy * (v.rows - 1)) / v.rows;
  for (let i = 0; i < v.cols; i++) { G.push({ axis: 'v', pos: x0 + i * (cw + v.gx) }, { axis: 'v', pos: x0 + i * (cw + v.gx) + cw }); }
  for (let j = 0; j < v.rows; j++) { G.push({ axis: 'h', pos: y0 + j * (rh + v.gy) }, { axis: 'h', pos: y0 + j * (rh + v.gy) + rh }); }
  doc.guides = G; app.push('ガイドレイアウト'); app.requestRender();
}
