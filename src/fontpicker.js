// フォント選択パネル：分類・雰囲気・言語で絞り込み、実際の字形を見比べて選ぶ
import { FONTS, CATS, TAGS, SYSTEM_FONTS } from './fontlist.js';
import { ORIGINAL, loadFont, familyOf, cssFamily } from './fonts.js';
import { el } from './ui.js';

const ORIG = ORIGINAL.map(o => ({ f: o.f, ja: o.f, cat: 'original', lang: 'en', w: [300, 400, 700], tags: ['クール', 'すっきり', '未来的'], note: '二枚扉のロゴと同じ、線だけでできた書体。英数字・記号' }));
const ALL = [...ORIG, ...FONTS];
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const favs = new Set(store('maxwell.fontFavs', []));
let recent = store('maxwell.fontRecent', []);
const state = { q: '', lang: 'all', tag: null, sample: '' };

export function fontLabel(font) {
  const fam = familyOf(font);
  return ALL.find(x => x.f === fam)?.ja || SYSTEM_FONTS.find(x => x.f === fam)?.ja || fam;
}

// ボタン（現在のフォントをその書体で表示）。クリックでパネルを開く
export function fontButton(font, { sample, weight, onPick, onPreview, width = '100%' } = {}) {
  const b = el('button', { class: 'fontbtn', type: 'button', style: { width, fontFamily: cssFamily(font) }, title: 'フォントを選ぶ（見本を見ながら）' }, fontLabel(font), el('span', { class: 'caret' }, '▾'));
  loadFont(font, 'normal', fontLabel(font));
  b.onclick = (e) => { e.stopPropagation(); openFontPicker({ anchor: b, current: font, sample, weight, onPick, onPreview }); };
  return b;
}

export function openFontPicker({ anchor, current, sample = '', weight = 'normal', onPick, onPreview }) {
  document.querySelector('.fontpicker')?.remove();
  const cur = familyOf(current);
  if (sample) state.sample = sample.replace(/\s+/g, ' ').slice(0, 24);
  const box = el('div', { class: 'fontpicker' });
  const search = el('input', { type: 'search', placeholder: 'フォント名・雰囲気で検索（例：丸、明朝、かわいい）', value: state.q });
  const sampleIn = el('input', { type: 'text', placeholder: '見本の文字（空なら自動）', value: state.sample });
  const langs = el('div', { class: 'fp-chips' });
  const tags = el('div', { class: 'fp-chips fp-tags' });
  const list = el('div', { class: 'fp-list' });
  box.append(
    el('div', { class: 'fp-head' }, el('b', {}, 'フォントを選ぶ'), el('span', { class: 'fp-sub' }, `同梱 ${ALL.length} 書体（無料・商用可）／ 端末のフォント`), el('button', { class: 'fp-x', onclick: () => close(false) }, '×')),
    el('div', { class: 'fp-row' }, search), el('div', { class: 'fp-row' }, sampleIn), langs, tags, list);
  document.body.append(box);

  // 位置：ボタンの近く（画面からはみ出さないように）
  const r = anchor?.getBoundingClientRect() || { left: innerWidth / 2 - 260, bottom: 80, top: 80 };
  const W = Math.min(560, innerWidth - 16), H = Math.min(640, innerHeight - 16);
  box.style.width = W + 'px'; box.style.height = H + 'px';
  box.style.left = Math.max(8, Math.min(innerWidth - W - 8, r.left - W + (r.width || 0))) + 'px';
  box.style.top = Math.max(8, Math.min(innerHeight - H - 8, r.top - 40)) + 'px';

  let picked = false;
  const close = (keep) => {
    if (!keep && !picked) onPreview?.(null);
    box.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', onKey, true);
  };
  const outside = (e) => { if (!box.contains(e.target) && e.target !== anchor) close(false); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', onKey, true); }, 0);

  const chip = (label, on, fn, cls = '') => el('button', { class: 'chip ' + cls + (on ? ' on' : ''), type: 'button', onclick: fn }, label);
  const renderChips = () => {
    langs.innerHTML = '';
    langs.append(...[['all', 'すべて'], ['ja', '和文（かな・漢字）'], ['en', '欧文（英数字）'], ['fav', '★ お気に入り']].map(([k, l]) => chip(l, state.lang === k, () => { state.lang = k; renderChips(); renderList(); })));
    tags.innerHTML = '';
    tags.append(el('span', { class: 'fp-lbl' }, '雰囲気'), ...TAGS.map(t => chip(t, state.tag === t, () => { state.tag = state.tag === t ? null : t; renderChips(); renderList(); }, 'small')));
  };

  // 見えた項目から順にフォントを読み込む（和文は見本の文字の分だけ）
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      const it = en.target; io.unobserve(it);
      loadFont(it.dataset.f, weight, it.dataset.sample + it.dataset.name).then(() => it.classList.add('ready'));
    }
  }, { root: list, rootMargin: '200px' });

  const sampleFor = (F) => state.sample || (F.lang === 'ja' ? 'あア亜 デザインの扉' : 'Aa Bb Gg 0123 Design');
  const item = (F, system = false) => {
    const s = sampleFor(F);
    const it = el('div', { class: 'fp-item' + (F.f === cur ? ' cur' : '') + (system ? ' ready' : ''), 'data-f': F.f, 'data-sample': s, 'data-name': F.ja },
      el('div', { class: 'fp-sample', style: { fontFamily: cssFamily(F.f), fontWeight: weight } }, s),
      el('div', { class: 'fp-meta' },
        el('span', { class: 'fp-name', style: { fontFamily: cssFamily(F.f) } }, F.ja),
        F.note ? el('span', { class: 'fp-note' }, F.note) : null,
        ...(F.tags || []).slice(0, 3).map(t => el('span', { class: 'fp-tag' }, t)),
        F.lang === 'en' && !system ? el('span', { class: 'fp-tag en' }, '英数字のみ') : null),
      system ? null : el('button', { class: 'fp-fav' + (favs.has(F.f) ? ' on' : ''), title: 'お気に入り', type: 'button', onclick: (e) => { e.stopPropagation(); favs.has(F.f) ? favs.delete(F.f) : favs.add(F.f); localStorage.setItem('maxwell.fontFavs', JSON.stringify([...favs])); e.target.classList.toggle('on'); } }, '★'));
    it.onmouseenter = () => onPreview?.(F.f);
    it.onclick = () => {
      picked = true;
      recent = [F.f, ...recent.filter(x => x !== F.f)].slice(0, 8); localStorage.setItem('maxwell.fontRecent', JSON.stringify(recent));
      onPick?.(F.f); close(true);
    };
    if (!system) io.observe(it);
    return it;
  };
  const match = (F) => {
    const q = state.q.trim().toLowerCase();
    if (state.lang === 'fav' && !favs.has(F.f)) return false;
    if ((state.lang === 'ja' || state.lang === 'en') && F.lang !== state.lang) return false;
    if (state.tag && !(F.tags || []).includes(state.tag)) return false;
    if (!q) return true;
    const cat = CATS.find(c => c.id === F.cat);
    return [F.f, F.ja, F.note, cat?.label, cat?.hint, ...(F.tags || [])].join(' ').toLowerCase().includes(q);
  };
  const renderList = () => {
    list.innerHTML = '';
    const shown = ALL.filter(match);
    if (!state.q && !state.tag && state.lang === 'all' && recent.length) {
      const R = recent.map(f => ALL.find(x => x.f === f)).filter(Boolean);
      if (R.length) list.append(el('div', { class: 'fp-cat' }, el('b', {}, '最近使ったフォント')), ...R.map(F => item(F)));
    }
    for (const c of CATS) {
      const fs = shown.filter(F => F.cat === c.id);
      if (!fs.length) continue;
      list.append(el('div', { class: 'fp-cat' }, el('b', {}, c.label), el('span', {}, c.hint)), ...fs.map(F => item(F)));
    }
    const sys = SYSTEM_FONTS.filter(F => match({ ...F, tags: [] }) && state.lang !== 'fav' && !state.tag);
    if (sys.length) list.append(el('div', { class: 'fp-cat' }, el('b', {}, '端末のフォント'), el('span', {}, '他のパソコンでは別の書体になることがあります')), ...sys.map(F => item(F, true)));
    if (!list.children.length) list.append(el('div', { class: 'fp-empty' }, '見つかりませんでした'));
    list.querySelector('.fp-item.cur')?.scrollIntoView({ block: 'center' });
  };
  search.oninput = () => { state.q = search.value; renderList(); };
  let st; sampleIn.oninput = () => { clearTimeout(st); st = setTimeout(() => { state.sample = sampleIn.value; renderList(); }, 200); };
  list.onmouseleave = () => onPreview?.(null);
  renderChips(); renderList();
  setTimeout(() => search.focus(), 0);
}
