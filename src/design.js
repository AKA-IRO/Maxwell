// デザイン自動作成：書いた要望（自然文）を読み取り、チラシ・説明書などを複数案レイアウトする
// ルールベース（配色・書体・余白・文字組みの決まりごと）なので、通信も課金も不要
import { app } from './state.js';
import { Doc, Layer, makeCanvas } from './doc.js';
import { rectShape, ellipseShape, starShape, polygonShape, pathShape, textShape, lineShape, textMetrics } from './vector.js';
import { el, toast, busy } from './ui.js';
import { loadFont } from './fonts.js';

// ================= 要望の読み取り =================
const WD = ['日', '月', '火', '水', '木', '金', '土'];
export function parseRequest(text) {
  const src = String(text || '').trim();
  const info = { raw: src, title: '', catch: '', body: '', date: '', time: '', place: '', price: '', contact: '', org: '', kind: '', mood: '', m: 0, d: 0, wd: '' };
  if (!src) return info;
  let rest = src;
  const take = (re, fn) => { const m = rest.match(re); if (m && fn(m) !== false) { rest = rest.replace(m[0], ' '); return m; } return null; };
  // 種類
  if (/説明書|マニュアル|手順書|使い方|取扱|ガイドブック|しおり/.test(src)) info.kind = 'manual';
  else if (/はがき|ハガキ|ポストカード|DM/.test(src)) info.kind = 'postcard';
  else if (/インスタ|Instagram|SNS|正方形/.test(src)) info.kind = 'square';
  else if (/横長|横向き|A4横/.test(src)) info.kind = 'a4l';
  // 雰囲気
  info.mood = guessMood(src);
  // 「タイトル」
  take(/[「『]([^」』]{1,40})[」』]/, (m) => { info.title = m[1]; });
  // 連絡先（先に取り出す：「@」や電話番号が場所・料金に混ざらないように）
  const cs = [];
  take(/(?:主催|お?問い?合わせ|お?問合せ|連絡先|申込(?:み)?(?:・問い合わせ)?|予約|応募)\s*[：:は]?\s*[^\n。]*/, (m) => cs.push(m[0].trim()));
  for (const re of [/(?:TEL|Tel|tel|電話|☎|📞)\s*[：:]?\s*[\d\-()（） ]{8,}/, /0\d{1,4}[\-－]\d{1,4}[\-－]\d{3,4}/, /[\w.+-]+@[\w-]+\.[\w.]+/, /https?:\/\/\S+/, /(?:Instagram|インスタ|Twitter|X)\s*[：:]?\s*@[\w.]+|@[A-Za-z][\w.]{2,}/])
    take(re, (m) => cs.push(m[0].trim()));
  info.contact = cs.join('　');
  // 日付・曜日
  take(/(?<![\d\-－.])(?:(\d{4})\s*[年\/.\-]\s*)?(\d{1,2})\s*[月\/.\-]\s*(\d{1,2})\s*日?\s*(?:[（(]\s*([月火水木金土日])(?:曜日?)?(?:・?祝)?\s*[)）])?(?:\s*[〜~～ー\-–]\s*(\d{1,2})\s*[\/.\-月]?\s*(\d{1,2})?日?(?:\s*[（(]\s*[月火水木金土日](?:曜日?)?\s*[)）])?)?/, (m) => {
    const y = m[1] ? +m[1] : null, mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    info.m = mo; info.d = d;
    let wd = m[4];
    if (!wd) { const now = new Date(); let yy = y || now.getFullYear(); let dt = new Date(yy, mo - 1, d); if (!y && dt < new Date(now.getFullYear(), now.getMonth(), now.getDate())) dt = new Date(yy + 1, mo - 1, d); wd = WD[dt.getDay()]; }
    info.wd = wd;
    info.date = `${y ? y + '年' : ''}${mo}月${d}日（${wd}）` + (m[5] ? `〜${m[6] ? `${m[5]}月${m[6]}日` : `${m[5]}日`}` : '');
  });
  // 時間
  take(/(?:(午前|午後|AM|PM)\s*)?(?<!\d)(\d{1,2})\s*(?:[:：]\s*(\d{2})|時(?!間)(?:\s*(\d{1,2})分|半)?)\s*(?:から|より)?\s*(?:[〜~～ー\-–]|から)\s*(?:(午前|午後)\s*)?(\d{1,2})?\s*(?:[:：]\s*(\d{2})|時(?:\s*(\d{1,2})分|半)?)?|(?:(午前|午後)\s*)?(?<![\d\-])(\d{1,2})\s*(?:[:：]\s*(\d{2})|時(?!間)(?:(\d{1,2})分|半)?)\s*(?:から|〜|~|開始|スタート|開演|開場)?/, (m) => {
    const fmt = (pm, h, mm1, mm2, half) => { if (h == null) return ''; h = +h; if (pm && /午後|PM/.test(pm) && h < 12) h += 12; const mm = mm1 || mm2 || (half ? '30' : '00'); return `${h}:${String(mm).padStart(2, '0')}`; };
    const s = m[0];
    if (m[2] != null) {
      const a = fmt(m[1], m[2], m[3], m[4], /時半/.test(s.split(/[〜~～ー\-–]|から/)[0]));
      const b = m[6] != null ? fmt(m[5] || (m[1] && /午後|PM/.test(m[1]) ? '午後' : ''), m[6], m[7], m[8], /時半$/.test(s)) : '';
      info.time = b ? `${a}〜${b}` : `${a}〜`;
    } else info.time = fmt(m[9], m[10], m[11], m[12], /半/.test(s)) + '〜';
  });
  // 場所
  if (!take(/(?:場所|会場|於|ところ)\s*[：:は]?\s*([^\n、。,]+)/, (m) => { info.place = m[1].trim(); }))
    take(/([^\s、。,「」()（）]{1,18}(?:公園|会館|ホール|センター|広場|カフェ|教室|スタジオ|店|小学校|中学校|高校|大学|体育館|神社|寺|駅前?|ビル|会議室|公民館|集会所|ギャラリー|美術館|図書館|グラウンド|海岸|ビーチ|キャンプ場|書院)(?:\s*\d+\s*(?:階|F)[^\s、。,]{0,10})?(?:\s*[^\s、。,]{0,10}(?:室|ホール|ルーム|広場))?)(?=で|にて|[、。,\s（(]|$)/, (m) => { info.place = m[1].replace(/^(?:は|で|にて|の)/, ''); });
  // 料金（金額か「無料」を含むものだけ）
  take(/(?:参加費|料金|入場料|会費|受講料|費用|時給|月謝)\s*[：:は]?\s*((?:1回\s*)?(?:[¥￥]?\s*[\d,]+\s*円[〜~]?|無料)(?:\s*[（(][^)）]*[)）])?)|(?:入場|参加)?無料|[¥￥]?\s*[\d,]+\s*円[〜~]?(?:\s*[（(][^)）]*[)）])?/, (m) => { info.price = m[0].replace(/^(\S+?)\s*[：:は]\s*/, '$1 ').trim(); });
  take(/定員\s*[：:]?\s*\d+\s*(?:名|人|組)/, (m) => { info.price = (info.price ? info.price + '　' : '') + m[0].replace(/\s+/g, ''); });
  // 残りの文：最初の文をタイトル、残りを本文
  rest = rest.replace(/(?:の)?(?:チラシ|ポスター|フライヤー|案内|お知らせ|説明書|マニュアル)(?:を|の)?(?:作って|作成して|つくって|お願い|ください|ほしい|欲しい|下さい)?[^\n。]*/g, ' ');
  rest = rest.replace(/(?:雰囲気|イメージ|感じ|テイスト)(?:は|で)?[^\n、。]*(?:ポップ|かわいい|可愛い|おしゃれ|シック|ナチュラル|和風|モダン|かっこいい|格好いい|大人っぽい|子ども向け|ビジネス)[^\n、。]*/g, ' ');
  rest = rest.replace(/(?:を|で)?(?:開催|実施)?(?:します|いたします|致します|行います|やります|開きます)(?=[。\s]|$)/g, '');
  const sentences = rest.split(/\n|。/).map(s => s.replace(/^[\s、,・:：]+|[\s、,・]+$/g, '').replace(/^(?:を|で|にて|に|は|が|と)(?=[^\s])/, '')).filter(s => s.length > 1 && !/^(?:開催|実施|オープン|あり|です)$/.test(s));
  if (!info.title && sentences.length) {
    let t = sentences.shift();
    // 「〜で〇〇をします」→「〇〇」
    const mm = t.match(/(?:で|にて)?([^で、]{2,24}?)(?:を)?(?:開催|行い|やり|実施|します|あります|開きます|オープン)/);
    if (mm) t = mm[1];
    info.title = t.replace(/^(?:で|にて|に|の|は)/, '').slice(0, 30);
  }
  info.body = sentences.join('。').replace(/。?$/, sentences.length ? '。' : '');
  if (info.kind === 'manual') info.body = src.replace(/^.*(?:説明書|マニュアル|手順書|使い方)[^\n]*\n?/, '').trim() || info.body;
  return info;
}

const MOOD_WORDS = [
  ['kids', /子ども|子供|こども|キッズ|親子|ファミリー|幼稚園|保育|小学生|絵本|ちびっこ/],
  ['japanese', /和風|和菓子|茶会|お茶|着物|浴衣|神社|寺|伝統|書道|花火|盆踊り|お祭り|夏祭り|祭り|縁日|正月|年賀|紅葉|桜/],
  ['pop', /ポップ|かわいい|可愛い|楽しい|セール|SALE|フェス|イベント|パーティ|バザー|フリマ|マルシェ|運動会|ハロウィン|クリスマス/],
  ['natural', /ナチュラル|カフェ|オーガニック|ヨガ|ハンドメイド|手作り|パン|花|ガーデン|農|野菜|癒し|リラックス|アロマ|自然|森/],
  ['chic', /シック|大人|上品|高級|ワイン|ジャズ|バー|ライブ|コンサート|演奏会|ピアノ|写真展|個展|ギャラリー|ディナー|ナイト|夜/],
  ['business', /ビジネス|セミナー|説明会|研修|講演|会議|総会|お知らせ|募集|求人|採用|入会|会員|規約|報告|案内|説明書|マニュアル/],
  ['modern', /モダン|かっこいい|格好いい|スタイリッシュ|テック|IT|プログラミング|展示会|スポーツ|ダンス|ジム|デザイン/],
];
export function guessMood(s) {
  for (const [m, re] of MOOD_WORDS) if (re.test(s)) return m;
  return 'modern';
}

// キャッチコピーと本文の自動提案
const COPY = [
  [/夏祭り|祭り|縁日|盆踊り/, ['今年の夏も、みんなで盛り上がろう！', '夏の夜を、思いきり楽しもう。', 'あつい夏、まつりで会おう！'], '屋台やゲーム、ステージなど楽しい企画をたくさんご用意しています。ご家族・ご友人お誘い合わせのうえ、お気軽にお越しください。'],
  [/花火/, ['夜空に咲く、夏のひととき。'], '大切な人と、夏の思い出をつくりませんか。'],
  [/セール|SALE|大売出し|特売/, ['期間限定！お見逃しなく', '今だけのとくべつ価格。'], '人気商品がお得な価格で勢ぞろい。この機会をぜひお見逃しなく。'],
  [/カフェ|喫茶|コーヒー|パン|cafe|café|Cafe|CAFE/, ['ほっとひと息、やさしい時間を。', 'いつもの毎日に、ちいさなご褒美を。'], '一つひとつ丁寧に仕上げたメニューをご用意してお待ちしています。'],
  [/ヨガ|ピラティス|ストレッチ|健康/, ['からだと心を、ととのえる時間。'], '初めての方も大歓迎。動きやすい服装でお気軽にご参加ください。'],
  [/教室|講座|ワークショップ|体験|レッスン/, ['はじめての方も大歓迎！', 'つくる楽しさを、いっしょに。'], '経験は問いません。講師が一人ひとり丁寧にサポートします。'],
  [/ライブ|コンサート|演奏会|ジャズ|ピアノ/, ['音楽に包まれる、特別な夜。', '生の音を、すぐそばで。'], '心に響くひとときをお届けします。皆さまのご来場を心よりお待ちしております。'],
  [/展|ギャラリー|個展|写真展/, ['ひとつひとつの作品と、出会う時間。'], '作品を通して、新しい景色に出会ってみませんか。'],
  [/募集|求人|採用|スタッフ/, ['一緒に働く仲間を募集しています！', 'あなたの力を、貸してください。'], '未経験の方も歓迎します。まずはお気軽にお問い合わせください。'],
  [/セミナー|説明会|講演|研修/, ['知りたかったことが、ここでわかる。'], '最新の情報をわかりやすくお伝えします。どなたでもご参加いただけます。'],
  [/バザー|フリマ|マルシェ|朝市|蚤の市/, ['掘り出し物に出会える一日。'], '手づくり品や雑貨、おいしいものがたくさん並びます。'],
  [/運動会|スポーツ|大会/, ['全力で、楽しもう！'], '日頃の練習の成果を発揮する一日。応援よろしくお願いします。'],
  [/オープン|開店|リニューアル/, ['NEW OPEN！ご来店お待ちしています。'], 'オープンを記念して、うれしい特典をご用意しています。'],
];
function suggestCopy(info, seed) {
  // タイトルで判断できればそれを優先、だめなら全文から
  for (const s of [info.title, info.raw]) for (const [re, catches, body] of COPY) if (re.test(s || '')) return { catch: catches[seed % catches.length], body };
  const byMood = { pop: 'みんなで楽しもう！', natural: 'やさしい時間を、あなたに。', chic: '特別なひとときを。', modern: 'あたらしい体験を。', japanese: 'ようこそ、おこしやす。', kids: 'みんな、あつまれ！', business: 'ご案内' };
  return { catch: byMood[info.mood] || '', body: `${info.title || 'イベント'}を開催します。どなたでもお気軽にご参加ください。` };
}

// ================= 配色・書体 =================
// 先頭は同梱の無料フォント（どの端末でも同じ見た目になる）。読めないときは後ろの端末フォントで描く
const F = {
  gothic: '"Zen Kaku Gothic New","Yu Gothic UI","Yu Gothic","YuGothic","Hiragino Kaku Gothic ProN","Hiragino Sans","Meiryo",sans-serif',
  mincho: '"Shippori Mincho","Yu Mincho","YuMincho","Hiragino Mincho ProN","BIZ UDPMincho","MS PMincho",serif',
  round: '"Zen Maru Gothic","UD Digi Kyokasho NK-B","Hiragino Maru Gothic ProN","BIZ UDPGothic","Yu Gothic",sans-serif',
  latin: '"Jost","Segoe UI","Helvetica Neue",Arial,sans-serif',
  serif: '"Playfair Display",Georgia,"Times New Roman","Yu Mincho",serif',
};
const TYPE = {
  pop: { head: F.gothic, hw: 'bold', body: F.gothic, num: F.latin, nw: '900' },
  natural: { head: F.mincho, hw: '600', body: F.gothic, num: F.serif, nw: 'normal' },
  chic: { head: F.mincho, hw: '600', body: F.gothic, num: F.serif, nw: 'normal' },
  modern: { head: F.gothic, hw: 'bold', body: F.gothic, num: F.latin, nw: '900' },
  japanese: { head: F.mincho, hw: 'bold', body: F.mincho, num: F.mincho, nw: 'bold' },
  kids: { head: F.round, hw: 'bold', body: F.round, num: F.latin, nw: '900' },
  business: { head: F.gothic, hw: 'bold', body: F.gothic, num: F.latin, nw: 'bold' },
};
// bg 背景 / main 主色 / acc 差し色 / ink 文字 / soft 主色の淡い色 / on 主色の上の文字
const PALETTES = {
  pop: [
    { bg: '#FFF7E6', main: '#FF5A36', acc: '#FFC531', ink: '#2B2118', soft: '#FFE1D3', on: '#FFFFFF' },
    { bg: '#F2FBFF', main: '#1E88E5', acc: '#FFD23F', ink: '#14213D', soft: '#D7EEFF', on: '#FFFFFF' },
    { bg: '#FFF4F8', main: '#F0508C', acc: '#2EC4B6', ink: '#2D1E2F', soft: '#FFDCE8', on: '#FFFFFF' },
  ],
  natural: [
    { bg: '#F6F1E7', main: '#6B7F4E', acc: '#C9774D', ink: '#3A3226', soft: '#E6E2D0', on: '#FFFFFF' },
    { bg: '#F8F4EE', main: '#A0785A', acc: '#7C9A82', ink: '#3B3028', soft: '#EDE3D6', on: '#FFFFFF' },
    { bg: '#F3F5EF', main: '#4E7A6B', acc: '#E0B15A', ink: '#26332E', soft: '#DCE6DF', on: '#FFFFFF' },
  ],
  chic: [
    { bg: '#151515', main: '#C9A45C', acc: '#E9DCC0', ink: '#F2EEE6', soft: '#2A2723', on: '#151515' },
    { bg: '#14213D', main: '#D4AF6A', acc: '#E8E3D8', ink: '#F4F1EA', soft: '#1E2D50', on: '#14213D' },
    { bg: '#F4F1EC', main: '#1F1F1F', acc: '#A8875A', ink: '#1F1F1F', soft: '#E7E1D8', on: '#F4F1EC' },
  ],
  modern: [
    { bg: '#FFFFFF', main: '#111111', acc: '#2F5BFF', ink: '#111111', soft: '#EEF1FF', on: '#FFFFFF' },
    { bg: '#F4F4F2', main: '#FF4F2E', acc: '#111111', ink: '#151515', soft: '#FFE5DF', on: '#FFFFFF' },
    { bg: '#0F1115', main: '#3DDC97', acc: '#FFFFFF', ink: '#F5F7FA', soft: '#1B2027', on: '#0F1115' },
  ],
  japanese: [
    { bg: '#F7F2E7', main: '#1F3A68', acc: '#C8372D', ink: '#1E1E1E', soft: '#E9E1CF', on: '#FFFFFF' },
    { bg: '#1F2A44', main: '#E2B659', acc: '#D9534F', ink: '#F7F2E7', soft: '#2B385A', on: '#1F2A44' },
    { bg: '#FBF6EF', main: '#B8312F', acc: '#2E5E4E', ink: '#2A2320', soft: '#F2E3D3', on: '#FFFFFF' },
  ],
  kids: [
    { bg: '#FFFBEA', main: '#FF8A3D', acc: '#38B6FF', ink: '#3A2E26', soft: '#FFE9C9', on: '#FFFFFF' },
    { bg: '#F0FAFF', main: '#2FA8E0', acc: '#FFCD38', ink: '#1F3445', soft: '#D5F0FC', on: '#FFFFFF' },
    { bg: '#F6FFF0', main: '#58B947', acc: '#FF6B9A', ink: '#26381F', soft: '#DFF3D6', on: '#FFFFFF' },
  ],
  business: [
    { bg: '#FFFFFF', main: '#1C3D6E', acc: '#1FA3A3', ink: '#1F2933', soft: '#E8EEF6', on: '#FFFFFF' },
    { bg: '#FFFFFF', main: '#0F6E5A', acc: '#F2A541', ink: '#1E2A27', soft: '#E3F1EC', on: '#FFFFFF' },
    { bg: '#F7F8FA', main: '#2C2C54', acc: '#E85D4A', ink: '#22223B', soft: '#E6E6F0', on: '#FFFFFF' },
  ],
};
const LAYOUTS_FOR = {
  pop: ['pop', 'bigtype', 'hero', 'cards'], natural: ['hero', 'frame', 'split', 'bigtype'], chic: ['frame', 'bigtype', 'split', 'hero'],
  modern: ['split', 'bigtype', 'hero', 'cards'], japanese: ['frame', 'hero', 'split', 'bigtype'], kids: ['pop', 'hero', 'cards', 'bigtype'],
  business: ['cards', 'split', 'hero', 'frame'],
};
export const MOODS = [['auto', 'おまかせ（文章から判断）'], ['pop', 'ポップ・元気'], ['natural', 'ナチュラル・やさしい'], ['chic', 'シック・大人っぽい'], ['modern', 'モダン・スタイリッシュ'], ['japanese', '和風'], ['kids', 'キッズ・親しみ'], ['business', 'ビジネス・きちんと']];
export const KINDS = [['auto', 'おまかせ'], ['a4', 'チラシ A4 縦'], ['a4l', 'チラシ A4 横'], ['b5', 'チラシ B5 縦'], ['postcard', 'はがき 縦'], ['square', 'SNS 正方形'], ['story', 'SNS 縦長（ストーリー）'], ['manual', '説明書・手順書（A4 複数ページ）']];
const SIZES = { a4: [2480, 3508], a4l: [3508, 2480], b5: [2150, 3035], postcard: [1181, 1748], square: [1080, 1080], story: [1080, 1920], manual: [2480, 3508] };
const HUES = [['auto', 'おまかせ'], ['0', '赤'], ['25', 'オレンジ'], ['48', '黄'], ['130', '緑'], ['180', '青緑'], ['215', '青'], ['265', '紫'], ['330', 'ピンク'], ['mono', 'モノトーン']];

// 主色を指定の色相に
function hexToHsl(h) {
  const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let hh = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; }
  return [hh, s, l];
}
function hsl(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
function recolor(p, hue) {
  if (hue === 'auto') return p;
  const q = { ...p };
  if (hue === 'mono') { for (const k of ['main', 'acc', 'soft']) { const [, , l] = hexToHsl(q[k]); q[k] = hsl(0, 0, k === 'soft' ? 0.92 : Math.min(l, 0.3)); } return q; }
  const H = +hue;
  for (const k of ['main', 'soft']) { const [, s, l] = hexToHsl(q[k]); q[k] = hsl(H, Math.max(s, 0.45), l); }
  const [, s2, l2] = hexToHsl(q.acc); q.acc = hsl((H + 150) % 360, Math.max(s2, 0.5), l2);
  return q;
}

// ================= 部品 =================
function ctx(W, H, pal, type, seed) {
  const u = Math.min(W, H) / 100;
  return {
    W, H, u, pal, type, seed, land: W > H * 1.15, sq: Math.abs(W - H) < Math.min(W, H) * 0.15,
    bg: [], deco: [], text: [], photos: [],
    T(text, x, y, size, o = {}) {
      const s = textShape(x, y, text, { font: o.font || type.body, size, weight: o.weight || 'normal', fill: o.fill ?? pal.ink, align: o.align || 'left' });
      s.lh = o.lh || 1.5; if (o.ls) s.ls = o.ls; if (o.boxW) s.boxW = o.boxW; if (o.rot) s.rot = o.rot;
      if (o.stroke) { s.stroke = o.stroke; s.sw = o.sw || size * 0.08; }
      (o.to || this.text).push(s);
      return s;
    },
    R(x, y, w, h, fill, o = {}) { const s = rectShape(x, y, w, h, o.r || 0, { fill, stroke: o.stroke ?? null, sw: o.sw || 0 }); if (o.opacity != null) s.opacity = o.opacity; (o.to || this.deco).push(s); return s; },
    C(cx, cy, r, fill, o = {}) { const s = ellipseShape(cx, cy, r, o.ry || r, { fill, stroke: o.stroke ?? null, sw: o.sw || 0 }); if (o.opacity != null) s.opacity = o.opacity; (o.to || this.deco).push(s); return s; },
    L(x1, y1, x2, y2, stroke, sw, o = {}) { const s = lineShape(x1, y1, x2, y2, { stroke, sw, dash: o.dash || '' }); (o.to || this.deco).push(s); return s; },
    photo(x, y, w, h, shape = 'rect', r = 0) { this.photos.push({ x, y, w, h, shape, r }); },
  };
}
const H_ = (s) => textMetrics(s).h;
const W_ = (s) => textMetrics(s).w;
// 単語の途中（カタカナ語・英単語）で改行していないか
function goodBreaks(lines) {
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i], b = lines[i + 1];
    if (/[ァ-ヶー]$/.test(a) && /^[ァ-ヶー]/.test(b)) return false;
    if (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b)) return false;
    if ([...b].length === 1) return false; // 1 文字だけの行
  }
  return true;
}
// 1 行に収まる最大の文字サイズ（収まらなければ折り返し）
function fitTitle(text, font, weight, maxW, maxSize, minSize, ls = 0) {
  const probe = textShape(0, 0, text, { font, size: 100, weight }); probe.ls = ls;
  const w = W_(probe);
  let size = Math.min(maxSize, 100 * maxW / Math.max(1, w));
  if (size >= minSize) return { size, boxW: 0 };
  // 折り返すときは、単語の途中で切れないサイズを探す
  for (let sz = minSize; sz > minSize * 0.6; sz *= 0.95) {
    const t = textShape(0, 0, text, { font, size: sz, weight }); t.ls = ls; t.boxW = maxW; t.lh = 1.2;
    if (goodBreaks(textMetrics(t).lines)) return { size: sz, boxW: maxW };
  }
  return { size: minSize, boxW: maxW };
}
function infoRows(info) {
  return [['日時', [info.date, info.time].filter(Boolean).join('　')], ['場所', info.place], ['料金', info.price]].filter(r => r[1]);
}
function bigDate(info) { return info.m ? `${info.m}.${info.d}` : ''; }
const WD_EN = { 日: 'SUN', 月: 'MON', 火: 'TUE', 水: 'WED', 木: 'THU', 金: 'FRI', 土: 'SAT' };
function splitPoints(body, max = 3) {
  let pts = body.split(/\n+|(?<=。)/).map(s => s.replace(/^[・●■◆\-\s\d.．)）]+/, '').trim()).filter(Boolean);
  if (pts.length > max) pts = [...pts.slice(0, max - 1), pts.slice(max - 1).join('')];
  return pts;
}

// 情報欄（ラベル＋値）を縦に積む。戻り値は下端の y
function drawInfo(c, rows, x, y, w, o = {}) {
  const { u, pal, type } = c, size = o.size || 3.6 * u, lab = o.labelSize || size * 0.62;
  for (const [k, v] of rows) {
    const lw = lab * 4.2, lh = size * 1.35;
    if (o.style === 'line') {
      c.T(k, x, y + (lh - lab * 1.3) / 2, lab, { fill: o.labelInk || pal.main, weight: 'bold', ls: 0.2, font: type.body });
      const t = c.T(v, x + lw, y, size, { weight: 'bold', fill: o.ink || pal.ink, boxW: w - lw, lh: 1.3, font: type.body });
      const hh = Math.max(lh, H_(t));
      c.L(x, y + hh + size * 0.35, x + w, y + hh + size * 0.35, o.rule || pal.soft, Math.max(1, u * 0.15));
      y += hh + size * 0.8;
    } else {
      c.R(x, y + (lh - lab * 1.9) / 2, lw - lab * 0.8, lab * 1.9, o.labelBg || pal.main, { r: lab * 0.95 });
      c.T(k, x + (lw - lab * 0.8) / 2 - W_(textShape(0, 0, k, { font: type.body, size: lab, weight: 'bold' })) / 2, y + (lh - lab * 1.9) / 2 + lab * 0.3, lab, { fill: o.labelInk || pal.on, weight: 'bold', font: type.body });
      const t = c.T(v, x + lw, y, size, { weight: 'bold', fill: o.ink || pal.ink, boxW: w - lw, lh: 1.3, font: type.body });
      y += Math.max(lh, H_(t)) + size * 0.55;
    }
  }
  return y;
}

// ================= レイアウト =================
const LAYOUT = {};
// 写真を大きく見せる王道（上に写真、帯にタイトル）
LAYOUT.hero = (c, info) => {
  const { W, H, u, pal, type, land } = c, m = 7 * u;
  c.R(0, 0, W, H, pal.bg, { to: c.bg });
  if (land) {
    const pw = W * 0.48; c.photo(W - pw, 0, pw, H);
    const tw = W - pw - m * 2;
    let y = m * 1.2;
    if (info.catch) { const t = c.T(info.catch, m, y, 3.6 * u, { fill: pal.main, weight: 'bold', boxW: tw, font: type.head }); y += H_(t) + 2 * u; }
    const ft = fitTitle(info.title, type.head, type.hw, tw, 13 * u, 7 * u);
    const tt = c.T(info.title, m, y, ft.size, { font: type.head, weight: type.hw, boxW: ft.boxW, lh: 1.25 }); y += H_(tt) + 3 * u;
    c.R(m, y, 12 * u, 0.9 * u, pal.acc); y += 5 * u;
    if (info.body) { const b = c.T(info.body, m, y, 2.7 * u, { boxW: tw, lh: 1.8 }); y += H_(b) + 4 * u; }
    y = drawInfo(c, infoRows(info), m, y, tw, { size: 3.2 * u });
    if (info.contact) c.T(info.contact, m, H - m - 2.4 * u, 2.4 * u, { fill: pal.ink, boxW: tw, lh: 1.4 });
    return;
  }
  const ph = H * 0.47 + (c.extra || 0); c.photo(0, 0, W, ph);
  const ft = fitTitle(info.title, type.head, type.hw, W - m * 2.4, 12 * u, 7.5 * u);
  const tt = textShape(0, 0, info.title, { font: type.head, size: ft.size, weight: type.hw }); tt.lh = 1.25; if (ft.boxW) tt.boxW = ft.boxW;
  const bandH = H_(tt) + ft.size * 0.9;
  const by = ph - bandH * 0.45;
  c.R(m * 0.6, by, W - m * 1.2, bandH, pal.main);
  c.T(info.title, m * 1.2, by + ft.size * 0.42, ft.size, { font: type.head, weight: type.hw, fill: pal.on, boxW: ft.boxW, lh: 1.25 });
  let y = by + bandH + 4 * u;
  if (info.catch) { const t = c.T(info.catch, m, y, 4 * u, { fill: pal.main, weight: 'bold', boxW: W - m * 2, font: type.head }); y += H_(t) + 2.5 * u; }
  if (info.body) { const b = c.T(info.body, m, y, 2.9 * u, { boxW: W - m * 2, lh: 1.8 }); y += H_(b) + 4 * u; }
  const rows = infoRows(info);
  if (rows.length) { c.R(m, y - 1 * u, W - m * 2, 0.3 * u, pal.soft); y = drawInfo(c, rows, m, y + 2.5 * u, W - m * 2, { size: 3.6 * u }); }
  if (info.contact) {
    const fh = 9 * u; c.R(0, H - fh, W, fh, pal.ink === '#F2EEE6' ? pal.soft : pal.ink);
    c.T(info.contact, m, H - fh + (fh - 2.8 * u * 1.3) / 2, 2.8 * u, { fill: pal.bg, boxW: W - m * 2, align: 'center', lh: 1.3 });
  }
  return { bottom: y, limit: info.contact ? H - 12 * u : H - m };
};
// 大きな文字で見せる（タイポグラフィ）
LAYOUT.bigtype = (c, info) => {
  const { W, H, u, pal, type, land } = c, m = 7 * u;
  c.R(0, 0, W, H, pal.main, { to: c.bg });
  c.C(W * 0.92, H * 0.06, W * 0.36, pal.acc, { opacity: 0.9 });
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) c.C(m + i * 2.6 * u, H * (land ? 0.82 : 0.62) + j * 2.6 * u, 0.45 * u, pal.on, { opacity: 0.5 });
  const tw = land ? W * 0.55 : W - m * 2;
  let y = m * 1.4;
  if (info.catch) { const t = c.T(info.catch, m, y, 3.4 * u, { fill: pal.on, weight: 'bold', boxW: tw, font: type.head }); y += H_(t) + 2 * u; }
  // タイトルは 2 行までに収まる最大サイズ
  let size = 16 * u, tt;
  for (; size > 6 * u; size *= 0.92) { tt = textShape(0, 0, info.title, { font: type.head, size, weight: type.hw }); tt.lh = 1.15; tt.boxW = tw; const ls = textMetrics(tt).lines; if ((ls.length <= 2 && goodBreaks(ls)) || size < 7 * u) break; }
  const t = c.T(info.title, m, y, size, { font: type.head, weight: type.hw, fill: pal.on, boxW: tw, lh: 1.15 }); y += H_(t) + 4 * u;
  const pr = land ? H * 0.34 : W * 0.27, pcx = land ? W * 0.78 : W - m - pr, pcy = land ? H * 0.56 : H * 0.6;
  c.C(pcx, pcy, pr + 1.2 * u, pal.on);
  c.photo(pcx - pr, pcy - pr, pr * 2, pr * 2, 'circle');
  const bd = bigDate(info);
  if (bd) {
    const dt = c.T(bd, m, y, 15 * u, { font: type.num, weight: type.nw, fill: pal.acc === pal.main ? pal.on : pal.acc, lh: 1 });
    c.T(`${WD_EN[info.wd] || ''}${info.time ? '　' + info.time : ''}`, m + W_(dt) + 2 * u, y + 7.5 * u, 3.4 * u, { font: type.num, weight: 'bold', fill: pal.on });
    y += 17 * u;
  }
  const bw = land ? W * 0.5 : W - m * 2 - pr * 2 - 3 * u;
  if (info.place) { const p = c.T('📍 ' + info.place, m, y, 3.2 * u, { fill: pal.on, weight: 'bold', boxW: bw, lh: 1.3 }); y += H_(p) + 2 * u; }
  if (info.price) { const p = c.T(info.price, m, y, 3 * u, { fill: pal.on, weight: 'bold', boxW: bw }); y += H_(p) + 2 * u; }
  if (!bd && info.date) { const p = c.T(info.date + (info.time ? '　' + info.time : ''), m, y, 3.4 * u, { fill: pal.on, weight: 'bold', boxW: bw }); y += H_(p) + 2 * u; }
  if (info.body) { const yy = Math.max(y + 2 * u, land ? y : pcy + pr + 4 * u); c.T(info.body, m, yy, 2.8 * u, { fill: pal.on, boxW: land ? bw : W - m * 2, lh: 1.8 }); }
  if (info.contact) { c.R(0, H - 8 * u, W, 8 * u, pal.on); c.T(info.contact, m, H - 8 * u + 2.4 * u, 2.6 * u, { fill: pal.main, weight: 'bold', boxW: W - m * 2, align: 'center', lh: 1.2 }); }
};
// 額縁と中央揃え（上品・和風）
LAYOUT.frame = (c, info) => {
  const { W, H, u, pal, type, land } = c, m = 5 * u;
  c.R(0, 0, W, H, pal.bg, { to: c.bg });
  c.R(m, m, W - m * 2, H - m * 2, null, { stroke: pal.main, sw: 0.35 * u });
  c.R(m + 1.2 * u, m + 1.2 * u, W - m * 2 - 2.4 * u, H - m * 2 - 2.4 * u, null, { stroke: pal.main, sw: 0.12 * u });
  for (const [x, y] of [[m, m], [W - m, m], [m, H - m], [W - m, H - m]]) c.R(x - 1.2 * u, y - 1.2 * u, 2.4 * u, 2.4 * u, pal.main);
  const cw = W - m * 6, cx = m * 3;
  let y = m * 2.6;
  const label = { japanese: 'ご案内', chic: 'INFORMATION', natural: 'Information' }[app._mood] || 'INFORMATION';
  const lb = c.T(label, cx, y, 2.4 * u, { fill: pal.main, ls: 0.4, align: 'center', boxW: cw, font: type.num }); y += H_(lb) + 2 * u;
  const ft = fitTitle(info.title, type.head, type.hw, cw, (land ? 11 : 10) * u, 6.5 * u, 0.05);
  const tt = c.T(info.title, cx, y, ft.size, { font: type.head, weight: type.hw, align: 'center', boxW: cw, lh: 1.3, ls: 0.05 }); y += H_(tt) + 2.5 * u;
  // 飾り罫
  const mid = W / 2; c.L(mid - 18 * u, y, mid - 2.5 * u, y, pal.main, 0.2 * u); c.L(mid + 2.5 * u, y, mid + 18 * u, y, pal.main, 0.2 * u);
  c.deco.push(polygonShape(mid, y, 1.4 * u, 4, 0, { fill: pal.acc })); y += 4 * u;
  if (info.catch) { const t = c.T(info.catch, cx, y, 3.4 * u, { fill: pal.main, align: 'center', boxW: cw, font: type.head }); y += H_(t) + 3 * u; }
  const ph = (land ? H * 0.34 : H * 0.28) + (c.extra || 0), pw = land ? W * 0.5 : cw * 0.86;
  c.photo(mid - pw / 2, y, pw, ph); y += ph + 4 * u;
  if (info.body) { const b = c.T(info.body, cx + cw * 0.06, y, 2.7 * u, { boxW: cw * 0.88, align: 'center', lh: 1.9 }); y += H_(b) + 3.5 * u; }
  for (const [k, v] of infoRows(info)) { const t = c.T(`${k}｜${v}`, cx, y, 3.2 * u, { boxW: cw, align: 'center', weight: 'bold', lh: 1.35, font: type.head }); y += H_(t) + 1.4 * u; }
  if (info.contact) c.T(info.contact, cx, H - m * 2.6 - 2.4 * u, 2.4 * u, { boxW: cw, align: 'center', fill: pal.ink, lh: 1.3 });
  return { bottom: y, limit: H - m * 2.6 - (info.contact ? 6 * u : 0) };
};
// 色面と写真の 2 分割（モダン）
LAYOUT.split = (c, info) => {
  const { W, H, u, pal, type, land } = c, m = 6 * u;
  c.R(0, 0, W, H, pal.bg, { to: c.bg });
  const pw = land ? W * 0.42 : W * 0.4;
  c.R(0, 0, pw, H, pal.main);
  const tw = pw - m * 1.6;
  let y = m * 1.5;
  c.R(m, y, 8 * u, 0.8 * u, pal.acc); y += 4 * u;
  let size = 11 * u, tt;
  for (; size > 5 * u; size *= 0.93) { tt = textShape(0, 0, info.title, { font: type.head, size, weight: type.hw }); tt.lh = 1.2; tt.boxW = tw; const lm = textMetrics(tt); if (lm.lines.length <= 4 && goodBreaks(lm.lines)) break; }
  const t = c.T(info.title, m, y, size, { font: type.head, weight: type.hw, fill: pal.on, boxW: tw, lh: 1.2 }); y += H_(t) + 4 * u;
  if (info.catch) c.T(info.catch, m, y, 3 * u, { fill: pal.on, boxW: tw, lh: 1.6, font: type.head });
  const bd = bigDate(info);
  if (bd) {
    c.T(bd, m, H - m - 16 * u, 13 * u, { font: type.num, weight: type.nw, fill: pal.on, lh: 1 });
    c.T(`${WD_EN[info.wd] || ''}  ${info.time || ''}`, m, H - m - 3.4 * u, 3 * u, { font: type.num, weight: 'bold', fill: pal.on, ls: 0.15 });
  }
  const rx = pw + m * 0.9, rw = W - rx - m * 0.9;
  const ph = (land ? H * 0.5 : H * 0.42) + (c.extra || 0);
  c.photo(pw, 0, W - pw, ph);
  y = ph + 4 * u;
  if (info.body) { const b = c.T(info.body, rx, y, 2.6 * u, { boxW: rw, lh: 1.85 }); y += H_(b) + 4 * u; }
  y = drawInfo(c, infoRows(info), rx, y, rw, { size: 2.9 * u, style: 'line' });
  if (info.contact) c.T(info.contact, rx, H - m - 2.2 * u * 2.6, 2.2 * u, { boxW: rw, lh: 1.3, fill: pal.ink });
  return { bottom: y, limit: H - m - 9 * u };
};
// 見出し＋ポイントのカード（情報が多い案内・ビジネス）
LAYOUT.cards = (c, info) => {
  const { W, H, u, pal, type, land } = c, m = 6 * u;
  c.R(0, 0, W, H, pal.bg, { to: c.bg });
  let y = m;
  const hh = land ? H * 0.3 : H * 0.22;
  c.R(0, 0, W, hh, pal.main);
  c.C(W - 8 * u, hh * 0.2, hh * 0.55, pal.acc, { opacity: 0.25 });
  if (info.catch) { const t = c.T(info.catch, m, y, 3 * u, { fill: pal.on, boxW: W - m * 2, font: type.head, weight: 'bold' }); y += H_(t) + 1.5 * u; }
  const ft = fitTitle(info.title, type.head, type.hw, W - m * 2, 10 * u, 6 * u);
  c.T(info.title, m, y, ft.size, { font: type.head, weight: type.hw, fill: pal.on, boxW: ft.boxW, lh: 1.2 });
  y = hh;
  const ph = land ? 0 : H * 0.2 + (c.extra || 0);
  if (ph) { c.photo(0, y, W, ph); y += ph; }
  y += 4 * u;
  const pts = splitPoints(info.body || '', 3);
  const n = Math.max(1, pts.length), gap = 2.5 * u;
  if (pts.length) {
    const cw = (W - m * 2 - gap * (n - 1)) / n;
    let maxH = 0; const shapes = [];
    pts.forEach((p, i) => { const s = textShape(0, 0, p, { size: 2.6 * u }); s.lh = 1.7; s.boxW = cw - 4 * u; shapes.push(s); maxH = Math.max(maxH, H_(s)); });
    const ch = maxH + 12 * u;
    pts.forEach((p, i) => {
      const x = m + i * (cw + gap);
      c.R(x, y, cw, ch, pal.soft, { r: 1.6 * u });
      c.C(x + 5 * u, y + 5 * u, 3 * u, pal.main);
      c.T(String(i + 1), x + 5 * u - 1.1 * u, y + 5 * u - 2 * u, 3.2 * u, { fill: pal.on, weight: 'bold', font: type.num });
      c.T(p, x + 2 * u, y + 10 * u, 2.6 * u, { boxW: cw - 4 * u, lh: 1.7 });
    });
    y += ch + 4 * u;
  }
  y = drawInfo(c, infoRows(info), m, y, W - m * 2, { size: 3.2 * u, style: 'line' });
  if (info.contact) { c.R(m, H - m - 9 * u, W - m * 2, 9 * u, null, { stroke: pal.main, sw: 0.3 * u, r: 1.5 * u }); c.T(info.contact, m + 2 * u, H - m - 9 * u + 2.8 * u, 2.6 * u, { boxW: W - m * 2 - 4 * u, align: 'center', weight: 'bold', fill: pal.main, lh: 1.3 }); }
  return land ? null : { bottom: y, limit: H - m - (info.contact ? 12 * u : 0) };
};
// にぎやか（ポップ・キッズ）
LAYOUT.pop = (c, info) => {
  const { W, H, u, pal, type, land, seed } = c, m = 6 * u;
  c.R(0, 0, W, H, pal.bg, { to: c.bg });
  c.C(-W * 0.05, -H * 0.02, W * 0.35, pal.soft); c.C(W * 1.02, H * 0.98, W * 0.4, pal.soft);
  // 水玉
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 18; i++) c.C(rnd() * W, rnd() * H, (0.6 + rnd() * 1.6) * u, [pal.main, pal.acc][i % 2], { opacity: 0.35 });
  let y = m * 1.3;
  const tw = W - m * 2;
  if (info.catch) {
    const cs = textShape(0, 0, info.catch, { font: type.head, size: 3.4 * u, weight: 'bold' }); const cwid = Math.min(tw, W_(cs) + 6 * u);
    c.R(W / 2 - cwid / 2, y, cwid, 6.2 * u, pal.acc, { r: 3.1 * u });
    c.T(info.catch, W / 2 - cwid / 2 + 3 * u, y + 1.3 * u, 3.4 * u, { fill: pal.ink, weight: 'bold', boxW: cwid - 6 * u, align: 'center', font: type.head, lh: 1.1 });
    y += 9 * u;
  }
  const ft = fitTitle(info.title, type.head, type.hw, tw, 15 * u, 8 * u);
  // 影付きの太い見出し
  c.T(info.title, m + 0.7 * u, y + 0.7 * u, ft.size, { font: type.head, weight: type.hw, fill: pal.ink, boxW: ft.boxW || tw, align: 'center', lh: 1.15, stroke: pal.ink, sw: ft.size * 0.12 });
  const t = c.T(info.title, m, y, ft.size, { font: type.head, weight: type.hw, fill: pal.main, boxW: ft.boxW || tw, align: 'center', lh: 1.15, stroke: '#FFFFFF', sw: ft.size * 0.1 });
  // 縁取りの上に塗りをもう一度（縁取りが内側に食い込まないように）
  c.T(info.title, m, y, ft.size, { font: type.head, weight: type.hw, fill: pal.main, boxW: ft.boxW || tw, align: 'center', lh: 1.15 });
  y += H_(t) + 4 * u;
  const pw = land ? W * 0.45 : tw * 0.8, ph = (land ? H * 0.45 : H * 0.3) + (c.extra || 0), px = land ? m : W / 2 - pw / 2;
  c.R(px - 1.2 * u, y - 1.2 * u, pw + 2.4 * u, ph + 2.4 * u, '#FFFFFF', { r: 3.4 * u });
  c.photo(px, y, pw, ph, 'round', 2.6 * u);
  const bd = bigDate(info);
  if (bd) {
    const sr = 11 * u, sx = land ? px + pw + sr * 1.3 : W - m - sr * 0.6, sy = y + (land ? sr * 1.2 : ph - sr * 0.2);
    c.deco.push(starShape(sx, sy, sr, sr * 0.82, 16, 0, { fill: pal.acc }));
    const dt = textShape(0, 0, bd, { font: type.num, size: 7 * u, weight: type.nw });
    c.T(bd, sx - W_(dt) / 2, sy - 6 * u, 7 * u, { font: type.num, weight: type.nw, fill: pal.ink, lh: 1 });
    const wd = `(${info.wd})`, ws = textShape(0, 0, wd, { font: type.head, size: 3 * u, weight: 'bold' });
    c.T(wd, sx - W_(ws) / 2, sy + 1.8 * u, 3 * u, { font: type.head, weight: 'bold', fill: pal.ink });
  }
  y += ph + 5 * u;
  const bx = land ? px + pw + 4 * u : m, bwid = land ? W - bx - m : tw;
  const rows = infoRows(info).map(r => r[0] === '日時' && bd ? ['時間', info.time || info.date] : r).filter(r => r[1]);
  if (info.body || rows.length) {
    const yy = land ? H * 0.42 : y;
    const tmp = textShape(0, 0, info.body || '', { size: 2.8 * u }); tmp.lh = 1.75; tmp.boxW = bwid - 6 * u;
    const bh = (info.body ? H_(tmp) + 3 * u : 0) + rows.length * 5.2 * u + 4 * u;
    c.R(bx, yy, bwid, bh, '#FFFFFF', { r: 2.5 * u, opacity: 0.92 });
    let iy = yy + 3 * u;
    if (info.body) { const b = c.T(info.body, bx + 3 * u, iy, 2.8 * u, { boxW: bwid - 6 * u, lh: 1.75 }); iy += H_(b) + 2.5 * u; }
    drawInfo(c, rows, bx + 3 * u, iy, bwid - 6 * u, { size: 3.1 * u });
    y = yy + bh;
  }
  if (info.contact) c.T(info.contact, m, H - m - 2.6 * u * 1.3, 2.6 * u, { boxW: tw, align: 'center', weight: 'bold', fill: pal.ink, lh: 1.3 });
  return land ? null : { bottom: y, limit: H - m - (info.contact ? 6 * u : 0) };
};
const LAYOUT_NAMES = { hero: '写真大きめ', bigtype: '大きな文字', frame: '額縁・上品', split: '2 分割', cards: 'ポイント整理', pop: 'にぎやか' };

// ================= 説明書（複数ページ） =================
// 「# 見出し」「1. 手順」「※注意」「Q. 質問」などを読み取り、ページに流し込む
function parseManual(body) {
  const blocks = []; let step = 0;
  for (let line of String(body || '').split('\n')) {
    line = line.trim(); if (!line) continue;
    let m;
    if ((m = line.match(/^(?:#{1,3}|【|■|◆|▼)\s*([^】]+)】?$/))) { blocks.push({ t: 'h', text: m[1].trim() }); step = 0; }
    else if ((m = line.match(/^(?:STEP\s*|ステップ\s*)?(\d{1,2})\s*[.．)）:：]\s*(.+)$/i))) { step = +m[1]; const [h, ...r] = m[2].split(/[：:]\s*|\s{2,}|。/); blocks.push({ t: 'step', n: step, title: h, text: r.join('。').trim() }); }
    else if ((m = line.match(/^(?:※|注意|ご注意|⚠|！|!)\s*[：:]?\s*(.+)$/))) blocks.push({ t: 'warn', text: m[1] });
    else if ((m = line.match(/^(?:ポイント|POINT|ヒント|TIPS?|💡)\s*[：:]?\s*(.+)$/i))) blocks.push({ t: 'tip', text: m[1] });
    else if ((m = line.match(/^(?:Q|Ｑ|質問)\s*[.．:：]?\s*(.+)$/))) blocks.push({ t: 'q', text: m[1] });
    else if ((m = line.match(/^(?:A|Ａ|回答|答)\s*[.．:：]?\s*(.+)$/))) blocks.push({ t: 'a', text: m[1] });
    else if ((m = line.match(/^[・●\-•]\s*(.+)$/))) blocks.push({ t: 'li', text: m[1] });
    else { const last = blocks[blocks.length - 1]; if (last && last.t === 'step' && !last.text) last.text = line; else blocks.push({ t: 'p', text: line }); }
  }
  return blocks;
}
function buildManual(info, pal, type, W, H, seed) {
  const pages = [];
  const u = Math.min(W, H) / 100, m = 7 * u;
  const newPage = () => { const c = ctx(W, H, pal, type, seed); c.R(0, 0, W, H, pal.bg === '#151515' || pal.bg === '#0F1115' ? '#FFFFFF' : pal.bg, { to: c.bg }); pages.push(c); return c; };
  // 表紙
  const cv = newPage();
  cv.R(0, 0, W, H * 0.5, pal.main);
  cv.C(W * 0.85, H * 0.1, W * 0.3, pal.acc, { opacity: 0.25 });
  cv.T(info.kindLabel || 'MANUAL', m, m * 1.5, 2.6 * u, { fill: pal.on, ls: 0.4, font: type.num, weight: 'bold' });
  const ft = fitTitle(info.title || '取扱説明書', type.head, type.hw, W - m * 2, 11 * u, 7 * u);
  const tt = cv.T(info.title || '取扱説明書', m, H * 0.2, ft.size, { font: type.head, weight: type.hw, fill: pal.on, boxW: ft.boxW || W - m * 2, lh: 1.25 });
  if (info.catch) cv.T(info.catch, m, H * 0.2 + H_(tt) + 3 * u, 3.6 * u, { fill: pal.on, boxW: W - m * 2, font: type.head });
  cv.photo(m, H * 0.55, W - m * 2, H * 0.3, 'round', 2 * u);
  cv.T([info.date, info.contact].filter(Boolean).join('\n') || ' ', m, H - m - 6 * u, 2.6 * u, { fill: pal.ink, boxW: W - m * 2, lh: 1.5 });
  // 本文
  const blocks = parseManual(info.body);
  if (!blocks.length) blocks.push({ t: 'p', text: '本文をここに入力してください。' });
  let c = null, y = 0, pno = 1;
  const top = m + 9 * u, bottom = H - m - 6 * u, cw = W - m * 2;
  const header = (pg) => {
    pg.R(0, 0, W, 1.4 * u, pal.main);
    pg.T(info.title || '', m, m * 0.7, 2.2 * u, { fill: pal.main, weight: 'bold', font: type.head });
    pg.L(m, m * 0.7 + 4.4 * u, W - m, m * 0.7 + 4.4 * u, pal.soft, 0.2 * u);
    pno++; const ps = String(pno - 1), pw = W_(textShape(0, 0, ps, { size: 2.4 * u, font: type.num, weight: 'bold' }));
    pg.T(ps, W / 2 - pw / 2, H - m * 0.8 - 2.4 * u, 2.4 * u, { fill: pal.main, weight: 'bold', font: type.num });
  };
  const ensure = (h) => { if (!c || y + h > bottom) { c = newPage(); header(c); y = top; } };
  const S = 2.9 * u;
  const meas = (text, size, w, lh = 1.75, weight = 'normal', font = type.body) => { const s = textShape(0, 0, text, { size, weight, font }); s.lh = lh; s.boxW = w; return H_(s); };
  for (const b of blocks) {
    if (b.t === 'h') {
      const h = meas(b.text, 4.4 * u, cw - 4 * u, 1.3, type.hw, type.head) + 6 * u;
      ensure(h + 12 * u); // 見出しだけページ末に残さない
      if (y > top) y += 3 * u;
      c.R(m, y, 1.2 * u, h - 3 * u, pal.main);
      c.T(b.text, m + 3.5 * u, y, 4.4 * u, { font: type.head, weight: type.hw, boxW: cw - 4 * u, lh: 1.3 });
      y += h;
    } else if (b.t === 'step') {
      const tw = cw - 13 * u;
      const h1 = meas(b.title, 3.6 * u, tw, 1.35, 'bold'), h2 = b.text ? meas(b.text, S, tw) : 0;
      const h = Math.max(10 * u, h1 + h2 + 2 * u) + 4 * u;
      ensure(h);
      c.C(m + 4.5 * u, y + 4.5 * u, 4.5 * u, pal.main);
      const ns = String(b.n), nw = W_(textShape(0, 0, ns, { size: 4.4 * u, font: type.num, weight: type.nw }));
      c.T(ns, m + 4.5 * u - nw / 2, y + 4.5 * u - 3.1 * u, 4.4 * u, { fill: pal.on, weight: type.nw, font: type.num, lh: 1.2 });
      c.T(b.title, m + 13 * u, y + 0.6 * u, 3.6 * u, { weight: 'bold', boxW: tw, lh: 1.35 });
      if (b.text) c.T(b.text, m + 13 * u, y + h1 + 1.6 * u, S, { boxW: tw, lh: 1.75 });
      if (b.n > 1 || true) c.L(m + 4.5 * u, y + 9.5 * u, m + 4.5 * u, y + h - 0.5 * u, pal.soft, 0.4 * u, { dash: `${u} ${u}` });
      y += h;
    } else if (b.t === 'warn' || b.t === 'tip') {
      const warn = b.t === 'warn', tw = cw - 14 * u, h = meas(b.text, S, tw) + 5 * u;
      ensure(h + 2 * u);
      c.R(m, y, cw, h, warn ? '#FFF1EE' : pal.soft, { r: 1.5 * u });
      c.R(m, y, 1.1 * u, h, warn ? '#E5533D' : pal.acc);
      c.C(m + 6 * u, y + h / 2, 2.8 * u, warn ? '#E5533D' : pal.acc);
      const ic = warn ? '!' : 'i', iw = W_(textShape(0, 0, ic, { size: 3.6 * u, font: F.latin, weight: '900' }));
      c.T(ic, m + 6 * u - iw / 2, y + h / 2 - 2.5 * u, 3.6 * u, { fill: '#FFFFFF', weight: '900', font: F.latin, lh: 1.2 });
      c.T(b.text, m + 11 * u, y + 2.5 * u, S, { boxW: tw, lh: 1.75 });
      y += h + 2.5 * u;
    } else if (b.t === 'q' || b.t === 'a') {
      const q = b.t === 'q', tw = cw - 9 * u, h = meas(b.text, S, tw, 1.75, q ? 'bold' : 'normal') + 2 * u;
      ensure(h);
      c.T(q ? 'Q' : 'A', m, y - 0.4 * u, 4.2 * u, { fill: q ? pal.main : pal.acc, weight: '900', font: F.latin, lh: 1.2 });
      c.T(b.text, m + 8 * u, y + 0.3 * u, S, { boxW: tw, lh: 1.75, weight: q ? 'bold' : 'normal' });
      y += h + (q ? 0 : 2 * u);
    } else if (b.t === 'li') {
      const h = meas(b.text, S, cw - 5 * u) + 1.2 * u;
      ensure(h);
      c.C(m + 1.4 * u, y + S * 0.85, 0.8 * u, pal.main);
      c.T(b.text, m + 4 * u, y, S, { boxW: cw - 5 * u, lh: 1.75 });
      y += h;
    } else {
      const h = meas(b.text, S, cw) + 2.4 * u;
      ensure(h);
      c.T(b.text, m, y, S, { boxW: cw, lh: 1.85 });
      y += h;
    }
  }
  return pages;
}

// ================= 文書（Doc）への組み立て =================
function photoLayer(doc, fr, photo, pal) {
  const L = new Layer(doc, 'raster', { name: '写真（差し替え可）' });
  L.frame = { ...fr };
  paintFrame(doc, L, photo, pal);
  return L;
}
// フレームに画像を cover で敷き、フレーム形のマスクを付ける
export function paintFrame(doc, L, photo, pal) {
  const fr = L.frame, g = L.canvas.getContext('2d');
  g.clearRect(0, 0, doc.w, doc.h);
  if (photo) {
    const pw = photo.width, ph = photo.height, k = Math.max(fr.w / pw, fr.h / ph);
    const dw = pw * k, dh = ph * k;
    g.imageSmoothingQuality = 'high';
    g.drawImage(photo, fr.x + (fr.w - dw) / 2, fr.y + (fr.h - dh) * (ph > pw ? 0.35 : 0.5), dw, dh);
  } else {
    // 写真が無いときは、配色に合わせた模様（あとで「画像を差し替え」で写真に）
    const gr = g.createLinearGradient(fr.x, fr.y, fr.x + fr.w, fr.y + fr.h);
    gr.addColorStop(0, pal?.soft || '#ddd'); gr.addColorStop(1, pal?.main || '#999');
    g.fillStyle = gr; g.fillRect(fr.x, fr.y, fr.w, fr.h);
    g.globalAlpha = 0.18; g.fillStyle = '#fff';
    const s = Math.max(8, Math.min(fr.w, fr.h) / 9);
    for (let y = fr.y; y < fr.y + fr.h + s; y += s) for (let x = fr.x + ((y / s) % 2 ? s / 2 : 0); x < fr.x + fr.w + s; x += s) { g.beginPath(); g.arc(x, y, s * 0.12, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }
  const mk = L.mask && L.mask.width === doc.w ? L.mask : (L.mask = makeCanvas(doc.w, doc.h));
  const mg = mk.getContext('2d'); mg.clearRect(0, 0, doc.w, doc.h); mg.fillStyle = '#fff';
  mg.beginPath();
  if (fr.shape === 'circle') mg.ellipse(fr.x + fr.w / 2, fr.y + fr.h / 2, fr.w / 2, fr.h / 2, 0, 0, Math.PI * 2);
  else if (fr.shape === 'round') mg.roundRect(fr.x, fr.y, fr.w, fr.h, fr.r || Math.min(fr.w, fr.h) * 0.06);
  else mg.rect(fr.x, fr.y, fr.w, fr.h);
  mg.fill();
  L.maskEnabled = true;
}
function toDoc(c, name, photo) {
  const doc = new Doc(c.W, c.H, name);
  const vec = (nm, shapes) => { const L = new Layer(doc, 'vector', { name: nm }); L.shapes = shapes; doc.layers.push(L); return L; };
  vec('背景', c.bg);
  // 写真は背景のすぐ上（装飾の帯や枠が写真の上に重なるものは装飾側で処理）
  const decoBelow = [], decoAbove = [];
  for (const s of c.deco) (s._above ? decoAbove : decoBelow).push(s);
  for (const fr of c.photos) doc.layers.push(photoLayer(doc, fr, photo, c.pal));
  if (decoBelow.length) vec('装飾', decoBelow);
  if (c.text.length) vec('文字', c.text);
  doc.activeId = doc.layers[doc.layers.length - 1].id;
  return doc;
}
// 写真より下に置きたい図形（写真の白フチなど）は写真の前に並べ替える
function orderForPhoto(c) {
  // 写真フレームと重なる「白フチ」は deco の先頭へ（背景扱い）
  const under = [], rest = [];
  for (const s of c.deco) (s._under ? under : rest).push(s);
  c.bg.push(...under); c.deco = rest;
}

export function buildVariant(info, v, W, H) {
  const pal = recolor(PALETTES[v.mood][v.pal % PALETTES[v.mood].length], v.hue || 'auto');
  const type = TYPE[v.mood];
  app._mood = v.mood;
  if (v.layout === 'manual') return buildManual(info, pal, type, W, H, v.seed);
  let c = ctx(W, H, pal, type, v.seed);
  const r = LAYOUT[v.layout](c, info);
  // 余白が余ったり、はみ出したりしたら、写真の高さで調整してもう一度組む
  if (r && c.photos.length) {
    const free = r.limit - r.bottom, ph = c.photos[0].h;
    if (Math.abs(free) > c.u * 2) {
      c = ctx(W, H, pal, type, v.seed);
      c.extra = Math.max(-ph * 0.6, Math.min(free * 0.92, H * 0.25));
      LAYOUT[v.layout](c, info);
    }
  }
  markUnder(c);
  return [c];
}
// 写真フレームより「前に描いた」装飾のうち、フレームを覆う物は下に回す
function markUnder(c) {
  for (const fr of c.photos) {
    for (const s of c.deco) {
      if (s.type !== 'path' || !s.fill) continue;
      const b = shapeBox(s);
      // フレームを完全に含む大きな面（白フチ・円の縁）は写真の下へ
      if (b.x <= fr.x + 1 && b.y <= fr.y + 1 && b.x + b.w >= fr.x + fr.w - 1 && b.y + b.h >= fr.y + fr.h - 1 && b.w * b.h < c.W * c.H * 0.7) s._under = true;
    }
  }
  orderForPhoto(c);
}
function shapeBox(s) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const sp of s.subpaths) for (const p of sp.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// 案（バリエーション）を並べる
function variants(info, o, seed) {
  const mood = o.mood === 'auto' ? (info.mood || 'modern') : o.mood;
  if (info.kind === 'manual') {
    const moods = [mood, 'business', 'natural', 'modern', 'kids', 'japanese'].filter((m, i, a) => a.indexOf(m) === i);
    return moods.slice(0, 6).map((m, i) => ({ layout: 'manual', mood: m, pal: (seed + i) % 3, hue: o.hue, seed: seed + i }));
  }
  const prefs = LAYOUTS_FOR[mood];
  const all = [...prefs, ...Object.keys(LAYOUT).filter(l => !prefs.includes(l))];
  const out = [];
  for (let i = 0; out.length < 6; i++) {
    const layout = all[i % all.length], m2 = i < all.length ? mood : (o.mood === 'auto' ? Object.keys(LAYOUTS_FOR).find(k => LAYOUTS_FOR[k][0] === layout) || mood : mood);
    out.push({ layout, mood: m2, pal: (seed + i + Math.floor(i / all.length)) % 3, hue: o.hue, seed: seed + i });
  }
  return out;
}

function sizeFor(info, kind) {
  const k = kind === 'auto' ? (info.kind || 'a4') : kind;
  if (k === 'manual') info.kind = 'manual'; else if (info.kind === 'manual' && kind !== 'auto') info.kind = '';
  return SIZES[k] || SIZES.a4;
}
function fillCopy(info, seed, mood) {
  const sug = suggestCopy({ ...info, mood: mood || info.mood }, seed);
  const o = { ...info };
  if (!o.catch && info.kind !== 'manual') o.catch = sug.catch;
  if (!o.body && info.kind !== 'manual') o.body = sug.body;
  if (!o.title) o.title = info.kind === 'manual' ? '取扱説明書' : 'タイトル';
  return o;
}

// ================= 画面 =================
async function loadPhoto(file) {
  if (!file) return null;
  try { return await createImageBitmap(file); } catch { toast('写真を読み込めませんでした'); return null; }
}
export async function openDesignWizard(preset = {}) {
  const { dialog } = await import('./ui.js');
  const v = await dialog('デザイン自動作成（チラシ・ポスター・説明書）', [
    { k: 'note', type: 'note', label: '作りたいものを自由に書いてください。日時・場所・料金・連絡先などを読み取り、雰囲気に合うデザインを 6 案つくります。\n説明書は「1. 手順」「# 見出し」「※注意」「Q. 質問／A. 回答」のように書くと、きれいに組まれます。' },
    { k: 'req', type: 'textarea', rows: 7, value: preset.req || '', placeholder: '例）7/20(土) 17時〜21時、ひまわり公園で「ひまわり夏祭り」をします。屋台・盆踊り・花火あり。子ども大歓迎、参加無料。お問い合わせ 090-1234-5678（ひまわり町内会）' },
    { k: 'kind', label: '種類・サイズ', type: 'select', value: preset.kind || 'auto', choices: KINDS },
    { k: 'mood', label: '雰囲気', type: 'select', value: preset.mood || 'auto', choices: MOODS },
    { k: 'hue', label: 'メインの色', type: 'select', value: 'auto', choices: HUES },
    { k: 'photo', label: '写真（任意）', type: 'file', accept: 'image/*' },
    ...(app.doc ? [{ k: 'useDoc', label: '今の画像を写真に使う', type: 'check', value: false }] : []),
  ], { ok: 'デザインを作る', width: 560 });
  if (!v) return;
  if (!v.req.trim()) { toast('作りたい内容を書いてください'); return; }
  const info = parseRequest(v.req);
  let photo = await loadPhoto(v.photo);
  if (!photo && v.useDoc && app.doc) photo = app.doc.flatten();
  showGallery(info, { kind: v.kind, mood: v.mood, hue: v.hue }, photo);
}

// テンプレート集（そのまま使える見本。文字はあとで書き換え）
export const TEMPLATES = [
  { name: '夏祭り', req: '「ひまわり夏祭り」7/20(土) 17:00〜21:00 ひまわり公園で開催。屋台・盆踊り・花火大会あり。子どもから大人まで楽しめます。参加無料。お問い合わせ ひまわり町内会 090-1234-5678', mood: 'pop', layout: 'pop' },
  { name: 'カフェのお知らせ', req: '「cafe hinata 3周年」3/15(日) 11時〜18時。感謝をこめて、焼き菓子とドリンクのセットを特別価格でご用意します。場所 cafe hinata（駅前通り2F）Instagram @cafe_hinata', mood: 'natural', layout: 'hero' },
  { name: 'セミナー', req: '「はじめてのスマホ活用講座」5/18(土) 14:00〜15:30 中央公民館 2階会議室。LINEの使い方。写真の送り方。困ったときの対処法。参加費 500円 定員20名 申込・問い合わせ 03-1234-5678', mood: 'business', layout: 'cards' },
  { name: 'コンサート', req: '「Jazz Night Live」9/27(土) 19:00〜21:00 会場 Blue Note Hall。ピアノトリオによる大人のためのジャズの夜。入場料 3,000円（1ドリンク付）予約 info@example.com', mood: 'chic', layout: 'frame' },
  { name: 'ヨガ教室', req: '「朝ヨガ教室」毎週日曜 8:00〜9:00 みどりの森公園 芝生広場。初めての方も大歓迎。ヨガマットの貸し出しあり。参加費 1回 1,000円 問い合わせ 080-1111-2222', mood: 'natural', layout: 'split' },
  { name: '子ども向けイベント', req: '「わくわく工作ひろば」8/3(日) 10:00〜12:00 市民センター 1階ホール。牛乳パックや紙コップでおもちゃを作ろう！対象 4歳〜小学生（保護者同伴）参加無料 主催 こども未来の会', mood: 'kids', layout: 'pop' },
  { name: '和のイベント', req: '「秋の茶会」10/12(日) 13時〜16時 場所 清水寺 書院。季節の和菓子とお抹茶で、ゆったりとした秋のひとときを。会費 2,000円 お問い合わせ 075-000-0000', mood: 'japanese', layout: 'frame' },
  { name: 'セール', req: '「秋の大感謝セール」10/1〜10/14 全品最大50%OFF。人気のニット・アウターも対象。ポイント2倍デー同時開催。場所 ショップ・ルミエール', mood: 'pop', layout: 'bigtype' },
  { name: 'スタッフ募集', req: '「スタッフ募集」カフェのホール・キッチンスタッフを募集しています。未経験OK。週2日・1日3時間からOK。まかないあり。時給 1,200円〜 応募 TEL 03-9876-5432', mood: 'modern', layout: 'split' },
  { name: '展示会', req: '「写真展 ひかりのあと」4/5(土)〜4/13(日) 10:00〜18:00 ギャラリー白 入場無料。日常の光を切り取った写真作品 約40点を展示します。', mood: 'modern', layout: 'bigtype' },
  { name: '説明書（手順）', req: '使い方説明書「コーヒーメーカー かんたんガイド」\n# はじめに\nご購入ありがとうございます。安全にお使いいただくため、ご使用の前にこのガイドをお読みください。\n※ 熱湯が出るため、抽出中は本体に触れないでください。\n# 使い方\n1. 給水タンクに水を入れる：MAXの線を超えないように入れてください。\n2. フィルターと粉をセット：粉は1杯あたり大さじ1杯が目安です。\n3. 電源を入れる：ランプが点灯し、約5分で抽出が終わります。\nポイント：粉を少し多めにすると、濃いめの味になります。\n# よくある質問\nQ. コーヒーが出てこない\nA. 給水タンクが正しくセットされているか確認してください。\nQ. お手入れの方法は？\nA. 使用後はフィルターを外し、水洗いしてよく乾かしてください。\n問い合わせ サポートセンター 0120-000-000', mood: 'business', kind: 'manual' },
  { name: 'お知らせ', req: '「断水のお知らせ」6/10(火) 9:00〜15:00 水道管工事のため、上記の時間帯は断水となります。ご迷惑をおかけしますが、ご理解とご協力をお願いいたします。お問い合わせ 管理組合 03-0000-0000', mood: 'business', layout: 'frame' },
];
export function openTemplates() {
  const items = TEMPLATES.map((t, i) => {
    const info = parseRequest(t.req); if (t.kind) info.kind = t.kind;
    return { info, v: { layout: t.kind === 'manual' ? 'manual' : t.layout, mood: t.mood, pal: 0, hue: 'auto', seed: i + 1 }, label: t.name, kind: t.kind || 'a4' };
  });
  showGalleryItems('テンプレートから作成', items, null, null);
}

function showGallery(info, o, photo) {
  let seed = 1;
  const make = () => {
    const [W, H] = sizeFor(info, o.kind);
    return variants(info, o, seed).map(v => ({ info, v, label: v.layout === 'manual' ? '説明書' : LAYOUT_NAMES[v.layout], size: [W, H] }));
  };
  showGalleryItems('デザイン案を選んでください', make(), photo, () => { seed += 6; return make(); });
}

// 組版の前に使う書体を読み込んでおく（文字幅が変わるので、読み込み前に組むと位置がずれる）
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:-/()&!? ';
export async function preloadDesignFonts(items) {
  const jobs = new Map();
  for (const it of [].concat(items)) {
    const t = TYPE[it.v?.mood] || TYPE.pop, txt = JSON.stringify(it.info || '') + LATIN + Object.values(WD_EN).join('') + 'ステップ注意';
    for (const [f, w] of [[t.head, t.hw], [t.head, 'bold'], [t.head, 'normal'], [t.body, 'normal'], [t.body, 'bold'], [t.num, t.nw], [t.num, 'bold'], [t.num, 'normal']]) {
      const k = f + '|' + w; jobs.set(k, (jobs.get(k) || { f, w, txt: '' })); jobs.get(k).txt += txt;
    }
  }
  const all = [...jobs.values()].map(j => loadFont(j.f, j.w, [...new Set(j.txt)].join('')));
  await Promise.race([Promise.all(all), new Promise(r => setTimeout(r, 8000))]); // 回線が遅くても 8 秒で先へ
}
function render(items, photo, grid, pick) {
  grid.replaceChildren();
  const ready = preloadDesignFonts(items);
  for (const it of items) {
    const [W, H] = it.size || SIZES[it.kind] || SIZES.a4;
    const tW = 230, k = tW / W, tH = Math.round(H * k);
    const card = el('div', { class: 'dcard', title: 'クリックでこのデザインを開く' });
    const cv = el('canvas', { width: tW * 2, height: tH * 2 });
    cv.style.width = tW + 'px'; cv.style.height = tH + 'px';
    card.append(cv, el('div', { class: 'dlabel' }, it.label + (it.v.layout === 'manual' ? '' : '')));
    card.onclick = () => pick(it);
    grid.append(card);
    // サムネイルは小さいサイズで組んで描く（同じ比率なので見た目は本番と同じ）
    ready.then(() => {
      try {
        const info = fillCopy(it.info, it.v.seed, it.v.mood);
        const pages = buildVariant(info, it.v, tW * 2, tH * 2);
        const d = toDoc(pages[0], 't', photo);
        cv.getContext('2d').drawImage(d.composite(makeCanvas(d.w, d.h)), 0, 0);
        if (pages.length > 1) card.querySelector('.dlabel').textContent += `（${pages.length} ページ）`;
      } catch (e) { console.error(e); }
    });
  }
}
function showGalleryItems(title, items, photo, more) {
  const back = el('div', { class: 'modal-back' });
  const grid = el('div', { class: 'dgrid' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  const pick = async (it) => {
    close();
    const done = busy('デザインを組み立てています…');
    await done.frame();
    try {
      await preloadDesignFonts(it);
      const [W, H] = it.size || SIZES[it.kind] || SIZES.a4;
      const info = fillCopy(it.info, it.v.seed, it.v.mood);
      const pages = buildVariant(info, it.v, W, H);
      const bookId = pages.length > 1 ? 'book' + Date.now() : null;
      const docs = pages.map((c, i) => { const d = toDoc(c, pages.length > 1 ? `${info.title} p${i + 1}` : info.title, photo); d.bookId = bookId; d.page = i; return d; });
      // 印刷物の寸法は 300ppi 基準（A4 = 2480px = 210mm）、SNS 用（1080px 幅）は 72ppi
      const print = W !== 1080;
      for (const d of docs) d.ppi = print ? 300 : 72;
      for (const d of docs.reverse()) app.addDoc(d);
      if (docs.length > 1) app.switchDoc(docs[docs.length - 1]);
      toast(pages.length > 1 ? `${pages.length} ページの説明書を作りました（書き出しで PDF にまとめられます）` : '作成しました。文字はテキストツール (T) でクリックして書き換えられます');
    } catch (e) { console.error(e); toast('作成に失敗しました：' + e.message); }
    finally { done(); }
  };
  const btns = el('div', { class: 'modal-btns' });
  if (more) btns.append(el('button', { onclick: () => render(more(), photo, grid, pick) }, '別の案を見る'));
  btns.append(el('button', { onclick: close }, '閉じる'));
  const box = el('div', { class: 'modal dgallery' }, el('div', { class: 'modal-title' }, title), grid, btns);
  back.append(box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  render(items, photo, grid, pick);
}

// フレーム（写真枠）の画像を差し替える
export async function replaceFrameImage(file) {
  const L = app.doc?.active;
  if (!L || L.type !== 'raster') { toast('写真のレイヤーを選んでください'); return; }
  const bmp = await loadPhoto(file); if (!bmp) return;
  const doc = app.doc;
  if (!L.frame) { // 枠の無いレイヤーは、ドキュメント全体を枠として扱う
    L.frame = { x: 0, y: 0, w: doc.w, h: doc.h, shape: 'rect' };
  }
  L.ctx(); if (L.mask) L.mctx();
  paintFrame(doc, L, bmp, null);
  doc.markDirty(); app.push('画像を差し替え');
}
export { toDoc as _toDoc, fillCopy as _fillCopy }; // 確認用
