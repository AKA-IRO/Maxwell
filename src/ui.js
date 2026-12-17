// ダイアログ・トースト等の汎用 UI
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}

let toastTimer;
export function toast(msg) {
  let t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// フィールド型: number, range, select, check, color, text, curve, note
export function dialog(title, fields = [], { onChange, ok = 'OK', cancel = 'キャンセル', width } = {}) {
  return new Promise((resolve) => {
    const vals = {};
    const back = el('div', { class: 'modal-back' });
    const body = el('div', { class: 'modal-body' });
    const box = el('div', { class: 'modal', style: width ? { width: width + 'px' } : {} }, el('div', { class: 'modal-title' }, title), body);
    const fire = () => onChange && onChange({ ...vals });
    for (const f of fields) {
      vals[f.k] = f.value;
      if (f.type === 'note') { body.append(el('div', { class: 'note' }, f.label)); continue; }
      let input;
      if (f.type === 'select') {
        input = el('select', {}, ...f.choices.map(([v, l]) => el('option', { value: v, selected: String(v) === String(f.value) }, l)));
        input.onchange = () => { vals[f.k] = input.value; fire(); };
      } else if (f.type === 'check') {
        input = el('input', { type: 'checkbox', checked: !!f.value });
        input.onchange = () => { vals[f.k] = input.checked; fire(); };
      } else if (f.type === 'curve') {
        input = curveEditor(f.value, (pts) => { vals[f.k] = pts; fire(); });
      } else if (f.type === 'range') {
        const num = el('input', { type: 'number', value: f.value, min: f.min, max: f.max, step: f.step || 1, class: 'num' });
        const rng = el('input', { type: 'range', value: f.value, min: f.min, max: f.max, step: f.step || 1 });
        rng.oninput = () => { num.value = rng.value; vals[f.k] = +rng.value; fire(); };
        num.oninput = () => { rng.value = num.value; vals[f.k] = +num.value; fire(); };
        input = el('span', { class: 'rangewrap' }, rng, num);
      } else if (f.type === 'textarea') {
        input = el('textarea', { rows: f.rows || 4, placeholder: f.placeholder || '' });
        input.value = f.value || '';
        input.oninput = () => { vals[f.k] = input.value; fire(); };
      } else if (f.type === 'file') {
        input = el('input', { type: 'file', accept: f.accept || 'image/*' });
        input.onchange = () => { vals[f.k] = input.files[0] || null; fire(); };
      } else {
        input = el('input', { type: f.type || 'number', placeholder: f.placeholder || '', value: f.value, min: f.min, max: f.max, step: f.step || 'any' });
        input.oninput = () => { vals[f.k] = f.type === 'text' || f.type === 'color' ? input.value : +input.value; fire(); };
      }
      body.append(el('label', { class: 'field' + (f.type === 'curve' || f.type === 'textarea' ? ' wide' : '') }, el('span', {}, f.label || ''), input));
    }
    const close = (r) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(r); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(null); }
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.stopPropagation(); e.preventDefault(); close(vals); }
    };
    document.addEventListener('keydown', onKey, true);
    const btns = el('div', { class: 'modal-btns' });
    if (cancel) btns.append(el('button', { onclick: () => close(null) }, cancel));
    btns.append(el('button', { class: 'primary', onclick: () => close(vals) }, ok));
    box.append(btns);
    back.append(box);
    document.body.append(back);
    fire();
    const first = box.querySelector('input,select'); if (first) setTimeout(() => first.focus(), 0);
  });
}

// トーンカーブ編集
export function curveEditor(init, onchange) {
  const S = 256, c = el('canvas', { width: S, height: S, class: 'curve' });
  let pts = (init || [[0, 0], [255, 255]]).map(p => [...p]), drag = -1;
  const g = c.getContext('2d');
  const draw = () => {
    g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#333';
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, S); g.moveTo(0, i * 64); g.lineTo(S, i * 64); g.stroke(); }
    const lut = curveLUT(pts);
    g.strokeStyle = '#ddd'; g.beginPath();
    for (let x = 0; x < 256; x++) { const y = 255 - lut[x]; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    g.fillStyle = '#fff';
    for (const [x, y] of pts) g.fillRect(x - 3, 255 - y - 3, 6, 6);
  };
  const pos = (e) => { const r = c.getBoundingClientRect(); return [Math.max(0, Math.min(255, (e.clientX - r.left) * S / r.width)), Math.max(0, Math.min(255, 255 - (e.clientY - r.top) * S / r.height))]; };
  c.onpointerdown = (e) => {
    const [x, y] = pos(e);
    drag = pts.findIndex(p => Math.hypot(p[0] - x, p[1] - y) < 8);
    if (drag < 0) { pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); drag = pts.findIndex(p => p[0] === x && p[1] === y); }
    c.setPointerCapture(e.pointerId); draw(); onchange(pts.map(p => [...p]));
  };
  c.onpointermove = (e) => {
    if (drag < 0) return;
    const [x, y] = pos(e);
    const isEnd = drag === 0 || drag === pts.length - 1;
    pts[drag] = [isEnd ? pts[drag][0] : Math.max(pts[drag - 1][0] + 1, Math.min(pts[drag + 1][0] - 1, x)), y];
    draw(); onchange(pts.map(p => [...p]));
  };
  c.onpointerup = () => { drag = -1; };
  c.ondblclick = (e) => {
    const [x, y] = pos(e);
    const i = pts.findIndex(p => Math.hypot(p[0] - x, p[1] - y) < 8);
    if (i > 0 && i < pts.length - 1) { pts.splice(i, 1); draw(); onchange(pts.map(p => [...p])); }
  };
  draw();
  return c;
}

// 単調3次補間で LUT
export function curveLUT(pts) {
  const n = pts.length, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const lut = new Uint8ClampedArray(256);
  if (n < 2) { for (let i = 0; i < 256; i++) lut[i] = i; return lut; }
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  for (let x = 0; x < 256; x++) {
    if (x <= xs[0]) { lut[x] = ys[0]; continue; }
    if (x >= xs[n - 1]) { lut[x] = ys[n - 1]; continue; }
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    lut[x] = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  }
  return lut;
}

// 重い処理中の表示。戻り値の関数で閉じる
let busyCount = 0;
export function busy(msg = '処理中…') {
  let b = document.getElementById('busy');
  if (!b) {
    b = el('div', { id: 'busy' }, el('div', { class: 'spinner' }), el('div', { class: 'busy-msg' }));
    document.body.append(b);
  }
  b.querySelector('.busy-msg').textContent = msg;
  busyCount++;
  // 直後に重い同期処理が走っても表示されるよう、描画を 1 フレーム待てる Promise を付ける
  b.classList.add('show');
  let closed = false;
  const done = () => { if (closed) return; closed = true; if (--busyCount <= 0) { busyCount = 0; b.classList.remove('show'); } };
  // 表示を 1 回描かせてから処理に入る（画面が裏にあって描画が止まっていても先へ進む）
  done.frame = () => new Promise(r => { let ok = false; const go = () => { if (!ok) { ok = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 80); });
  done.set = (m) => { b.querySelector('.busy-msg').textContent = m; };
  return done;
}
