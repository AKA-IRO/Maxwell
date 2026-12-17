// 同梱フォントの読み込み。
// フォントは使うときに初めて登録・ダウンロードする（和文は使う文字の範囲のファイルだけ）。
import { FONTS } from './fontlist.js';

// このアプリのオリジナル書体（build/make_font.py で生成）
export const ORIGINAL = [{ f: 'Maxwell Line', files: [[300, 'light'], [400, 'regular'], [700, 'bold']].map(([w, n]) => [w, `./fonts-original/maxwell-line-${n}.woff`]) }];
const BY = new Map(FONTS.map(f => [f.f, f]));
const GENERIC = new Set(['sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);
let manifestP = null;
const registered = new Map();
const manifest = () => manifestP ||= fetch('./fonts/manifest.json').then(r => r.json()).catch(() => null);

export const isBundled = (fam) => BY.has(fam) || ORIGINAL.some(o => o.f === fam);
export const fontInfo = (fam) => BY.get(fam) || null;
// 「'Zen Maru Gothic', sans-serif」などから最初のフォント名を取り出す
export function familyOf(font) { return String(font || '').split(',')[0].trim().replace(/^["']|["']$/g, ''); }
// canvas / CSS に渡す形（空白や数字を含む名前は引用符で囲み、見つからないときの代わりを付ける）
export function cssFamily(font) {
  font = String(font || 'sans-serif');
  if (font.includes(',') || /^["']/.test(font) || GENERIC.has(font)) return font;
  const fb = fontInfo(font)?.cat === 'mincho' || fontInfo(font)?.cat === 'serif' ? 'serif' : 'sans-serif';
  return `"${font}", ${fb}`;
}
export function registerFamily(fam) {
  if (registered.has(fam)) return registered.get(fam);
  const p = (async () => {
    if (!document.fonts || !isBundled(fam)) return;
    const o = ORIGINAL.find(x => x.f === fam);
    if (o) { for (const [w, file] of o.files) document.fonts.add(new FontFace(fam, `url(${file}) format('woff')`, { weight: String(w), display: 'swap' })); return; }
    const m = await manifest(), faces = m?.fonts?.[fam];
    if (!faces) return;
    for (const [w, list] of Object.entries(faces)) {
      for (const [file, ri] of list) document.fonts.add(new FontFace(fam, `url(./fonts/${file}) format('woff2')`, { weight: String(w), unicodeRange: m.ranges[ri], display: 'swap' }));
    }
  })();
  registered.set(fam, p);
  return p;
}
export const isRegistered = (fam) => registered.has(fam);
// 文字列 text を描くのに必要なフォントファイルを読み込む
export async function loadFont(font, weight = 'normal', text = 'Aaあア亜') {
  const fam = familyOf(font);
  await registerFamily(fam);
  try { await document.fonts.load(`${weight} 32px ${cssFamily(font)}`, text); } catch { /* 読めなくても代わりのフォントで描く */ }
}
// ドキュメント内の文字すべてのフォントを読み込んでおく（書き出しの前など）
export async function loadDocFonts(docs) {
  const jobs = new Map();
  for (const d of [].concat(docs)) for (const L of d.layers) for (const s of L.shapes || []) {
    if (s.type !== 'text') continue;
    const k = `${s.weight}|${s.font}`;
    jobs.set(k, (jobs.get(k) || { font: s.font, weight: s.weight, text: '' }));
    jobs.get(k).text += s.text;
  }
  await Promise.all([...jobs.values()].map(j => loadFont(j.font, j.weight, j.text || 'A')));
}
