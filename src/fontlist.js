// 同梱フォントの一覧（すべて無料・商用利用可の SIL Open Font License。Google Fonts 由来）
// scripts/fonts.mjs がこの一覧から public/fonts/ を作る。アプリはフォント選択パネルの表示に使う。
// f: フォント名  pkg: @fontsource のパッケージ名  ja: 日本語の呼び名  cat: 分類  lang: 'ja'（かな・漢字あり）/'en'（英数字のみ）
// w: 同梱する太さ  tags: 雰囲気（フォント選択の絞り込みに使う）  note: ひとこと説明

export const CATS = [
  { id: 'gothic', label: 'ゴシック', lang: 'ja', hint: '線の太さが均一。見やすく万能' },
  { id: 'maru', label: '丸ゴシック', lang: 'ja', hint: '角が丸い。やさしく親しみやすい' },
  { id: 'mincho', label: '明朝', lang: 'ja', hint: 'とめ・はねがある。上品で落ち着いた印象' },
  { id: 'display', label: '見出し・デザイン', lang: 'ja', hint: '個性的。タイトルや見出しに' },
  { id: 'pop', label: 'ポップ', lang: 'ja', hint: '元気・楽しい・かわいい' },
  { id: 'hand', label: '手書き', lang: 'ja', hint: '人の手で書いたようなあたたかさ' },
  { id: 'brush', label: '筆・和風', lang: 'ja', hint: '毛筆。和の催しや力強さに' },
  { id: 'retro', label: 'レトロ・ドット', lang: 'ja', hint: '懐かしい・ゲーム風' },
  { id: 'sans', label: 'Sans（欧文ゴシック）', lang: 'en', hint: '欧文のゴシック体。現代的' },
  { id: 'serif', label: 'Serif（欧文ローマン）', lang: 'en', hint: '欧文の明朝体。クラシックで上品' },
  { id: 'edisplay', label: 'Display（欧文見出し）', lang: 'en', hint: 'ロゴや大きな見出しに' },
  { id: 'script', label: 'Script（筆記体・手書き）', lang: 'en', hint: 'おしゃれ・やわらかい' },
  { id: 'mono', label: 'Mono・Retro', lang: 'en', hint: '等幅・ピクセル・タイプライター' },
  { id: 'original', label: 'Maxwell オリジナル', lang: 'en', hint: 'このアプリのために作った書体' },
];

export const TAGS = ['読みやすい', 'すっきり', 'やさしい', 'かわいい', '力強い', '上品', '高級感', '楽しい', '和風', 'レトロ', 'クール', '未来的', '手書き', '本文向き', '見出し向き'];

const F = (f, pkg, ja, cat, lang, w, tags, note) => ({ f, pkg, ja, cat, lang, w, tags, note });
export const FONTS = [
  // ---- 和文：ゴシック ----
  F('Noto Sans JP', 'noto-sans-jp', 'Noto Sans JP', 'gothic', 'ja', [400, 700, 900], ['読みやすい', 'すっきり', '本文向き'], 'クセのない標準的なゴシック。迷ったらこれ'),
  F('Zen Kaku Gothic New', 'zen-kaku-gothic-new', 'Zen 角ゴシック New', 'gothic', 'ja', [400, 700, 900], ['すっきり', '上品', '本文向き'], '字面がやや小さく、品のあるゴシック'),
  F('M PLUS 1p', 'm-plus-1p', 'M+ 1p', 'gothic', 'ja', [400, 700, 800], ['すっきり', 'クール', '見出し向き'], '幾何学的でモダン。欧文も美しい'),
  F('BIZ UDPGothic', 'biz-udpgothic', 'BIZ UDP ゴシック', 'gothic', 'ja', [400, 700], ['読みやすい', '本文向き'], '誰にでも読みやすいユニバーサルデザイン書体'),
  F('Murecho', 'murecho', 'ムレチョ', 'gothic', 'ja', [400, 700, 900], ['クール', 'すっきり', '見出し向き'], 'シャープで現代的なゴシック'),
  // ---- 和文：丸ゴシック ----
  F('Zen Maru Gothic', 'zen-maru-gothic', 'Zen 丸ゴシック', 'maru', 'ja', [400, 700, 900], ['やさしい', '読みやすい', '本文向き'], 'やわらかく上品な丸ゴシック'),
  F('M PLUS Rounded 1c', 'm-plus-rounded-1c', 'M+ Rounded 1c', 'maru', 'ja', [400, 700, 800], ['やさしい', 'かわいい'], '明るく親しみやすい丸ゴシック'),
  F('Kosugi Maru', 'kosugi-maru', '小杉丸ゴシック', 'maru', 'ja', [400], ['やさしい', '読みやすい'], '素直で読みやすい丸ゴシック'),
  F('Kiwi Maru', 'kiwi-maru', 'キウイ丸', 'maru', 'ja', [400, 500], ['やさしい', 'かわいい', 'レトロ'], '少し懐かしい、ぬくもりのある丸ゴ'),
  // ---- 和文：明朝 ----
  F('Noto Serif JP', 'noto-serif-jp', 'Noto Serif JP', 'mincho', 'ja', [400, 700, 900], ['上品', '読みやすい', '本文向き'], '標準的な明朝体。文章に'),
  F('Shippori Mincho', 'shippori-mincho', 'しっぽり明朝', 'mincho', 'ja', [400, 700, 800], ['高級感', '上品', '和風'], '筆の名残がある、しっとりした明朝'),
  F('Zen Old Mincho', 'zen-old-mincho', 'Zen オールド明朝', 'mincho', 'ja', [400, 700, 900], ['レトロ', '和風', '上品'], '昔の活字のような味わい'),
  F('BIZ UDPMincho', 'biz-udpmincho', 'BIZ UDP 明朝', 'mincho', 'ja', [400, 700], ['読みやすい', '本文向き'], '読みやすさを重視した明朝'),
  // ---- 和文：見出し・デザイン ----
  F('Dela Gothic One', 'dela-gothic-one', 'デラゴシック', 'display', 'ja', [400], ['力強い', '見出し向き'], '極太。目立たせたいタイトルに'),
  F('Reggae One', 'reggae-one', 'レゲエ', 'display', 'ja', [400], ['力強い', '楽しい', '見出し向き'], 'ぎゅっと詰まった太い見出し体'),
  F('Train One', 'train-one', 'トレイン', 'display', 'ja', [400], ['楽しい', 'クール', '見出し向き'], '線路のような二重線の個性派'),
  F('Kaisei Decol', 'kaisei-decol', '解星デコール', 'display', 'ja', [400, 700], ['上品', 'レトロ', '見出し向き'], '装飾的でおしゃれな明朝系'),
  F('Stick', 'stick', 'スティック', 'display', 'ja', [400], ['クール', 'レトロ'], '直線だけで組んだ細身の書体'),
  // ---- 和文：ポップ ----
  F('RocknRoll One', 'rocknroll-one', 'ロックンロール', 'pop', 'ja', [400], ['楽しい', '力強い', '見出し向き'], '元気なポップ体'),
  F('Rampart One', 'rampart-one', 'ランパート', 'pop', 'ja', [400], ['楽しい', 'かわいい', '見出し向き'], '立体的な袋文字'),
  F('Potta One', 'potta-one', 'ポッタ', 'pop', 'ja', [400], ['楽しい', '力強い', '手書き'], '筆で書いたような太いポップ体'),
  F('Mochiy Pop One', 'mochiy-pop-one', 'もちいポップ', 'pop', 'ja', [400], ['かわいい', '楽しい'], 'もちっとしたかわいいポップ体'),
  // ---- 和文：手書き ----
  F('Klee One', 'klee-one', 'クレー', 'hand', 'ja', [400, 600], ['やさしい', '手書き', '読みやすい'], '鉛筆で丁寧に書いたような教科書風'),
  F('Yomogi', 'yomogi', 'よもぎ', 'hand', 'ja', [400], ['かわいい', '手書き'], 'ゆるい手書き文字'),
  F('Hachi Maru Pop', 'hachi-maru-pop', 'はちまるポップ', 'hand', 'ja', [400], ['かわいい', '手書き', '楽しい'], '丸文字。にぎやかなポップに'),
  F('Zen Kurenaido', 'zen-kurenaido', 'Zen 紅道', 'hand', 'ja', [400], ['手書き', '和風', 'やさしい'], '筆ペンのような手書き'),
  F('Yusei Magic', 'yusei-magic', 'ユーセイマジック', 'hand', 'ja', [400], ['手書き', '楽しい'], 'マーカーで書いたような文字'),
  // ---- 和文：筆・和風 ----
  F('Yuji Syuku', 'yuji-syuku', '佑字 肅', 'brush', 'ja', [400], ['和風', '上品', '手書き'], '端正な毛筆の楷書'),
  F('Yuji Boku', 'yuji-boku', '佑字 朴', 'brush', 'ja', [400], ['和風', '力強い', '手書き'], '素朴で力強い毛筆'),
  F('Zen Antique', 'zen-antique', 'Zen アンチック', 'brush', 'ja', [400], ['和風', 'レトロ', '見出し向き'], '昔の看板のような和の書体'),
  // ---- 和文：レトロ・ドット ----
  F('DotGothic16', 'dotgothic16', 'ドットゴシック16', 'retro', 'ja', [400], ['レトロ', '楽しい'], 'ゲーム画面のようなドット文字'),

  // ---- 欧文：Sans ----
  F('Jost', 'jost', 'Jost', 'sans', 'en', [300, 400, 500, 700], ['すっきり', 'クール', '上品'], '幾何学的なサンセリフ。Futura 系の雰囲気'),
  F('League Spartan', 'league-spartan', 'League Spartan', 'sans', 'en', [400, 700, 900], ['力強い', 'クール', '見出し向き'], '幾何学的で太い見出し向き'),
  F('Montserrat', 'montserrat', 'Montserrat', 'sans', 'en', [400, 700, 900], ['すっきり', 'クール', '見出し向き'], '看板文字由来の万能サンセリフ'),
  F('Poppins', 'poppins', 'Poppins', 'sans', 'en', [400, 600, 700], ['すっきり', 'やさしい'], '丸みのある幾何学サンセリフ'),
  F('Outfit', 'outfit', 'Outfit', 'sans', 'en', [300, 400, 700], ['すっきり', 'クール'], 'ブランドロゴ向きのモダン書体'),
  F('Josefin Sans', 'josefin-sans', 'Josefin Sans', 'sans', 'en', [400, 700], ['上品', 'レトロ'], '細身でエレガントなヴィンテージ系'),
  F('Inter', 'inter', 'Inter', 'sans', 'en', [400, 700], ['読みやすい', '本文向き'], '画面で読みやすい標準的な書体'),
  F('Raleway', 'raleway', 'Raleway', 'sans', 'en', [400, 700], ['上品', 'すっきり'], '細めでスタイリッシュ'),
  F('Rubik', 'rubik', 'Rubik', 'sans', 'en', [400, 700], ['やさしい', '楽しい'], '角がわずかに丸い親しみやすい書体'),
  // ---- 欧文：Serif ----
  F('Playfair Display', 'playfair-display', 'Playfair Display', 'serif', 'en', [400, 700], ['高級感', '上品', '見出し向き'], '雑誌の見出しのような華やかなセリフ'),
  F('Lora', 'lora', 'Lora', 'serif', 'en', [400, 700], ['上品', '読みやすい', '本文向き'], '文章に合うやわらかなセリフ'),
  F('Cormorant Garamond', 'cormorant-garamond', 'Cormorant Garamond', 'serif', 'en', [400, 700], ['高級感', '上品'], '繊細で優雅なガラモン'),
  F('DM Serif Display', 'dm-serif-display', 'DM Serif Display', 'serif', 'en', [400], ['高級感', '力強い', '見出し向き'], 'コントラストの強い見出しセリフ'),
  F('Cinzel', 'cinzel', 'Cinzel', 'serif', 'en', [400, 700], ['高級感', '和風', '上品'], 'ローマの碑文のような大文字書体'),
  // ---- 欧文：Display ----
  F('Bebas Neue', 'bebas-neue', 'Bebas Neue', 'edisplay', 'en', [400], ['力強い', 'クール', '見出し向き'], '縦長の大文字。ポスターの定番'),
  F('Oswald', 'oswald', 'Oswald', 'edisplay', 'en', [400, 700], ['力強い', '見出し向き'], '細長いゴシック。見出しに'),
  F('Anton', 'anton', 'Anton', 'edisplay', 'en', [400], ['力強い', '見出し向き'], '極太の縦長'),
  F('Abril Fatface', 'abril-fatface', 'Abril Fatface', 'edisplay', 'en', [400], ['高級感', '力強い'], '太いセリフ。ファッション誌風'),
  F('Archivo Black', 'archivo-black', 'Archivo Black', 'edisplay', 'en', [400], ['力強い'], '重厚なグロテスク'),
  F('Righteous', 'righteous', 'Righteous', 'edisplay', 'en', [400], ['レトロ', '楽しい'], '70 年代風の丸いデザイン'),
  F('Bungee', 'bungee', 'Bungee', 'edisplay', 'en', [400], ['楽しい', '力強い'], '看板・ストリート風'),
  F('Monoton', 'monoton', 'Monoton', 'edisplay', 'en', [400], ['レトロ', '楽しい'], 'ネオンサインのような多重線'),
  F('Orbitron', 'orbitron', 'Orbitron', 'edisplay', 'en', [400, 700], ['未来的', 'クール'], 'SF・近未来'),
  F('Fredoka', 'fredoka', 'Fredoka', 'edisplay', 'en', [400, 700], ['かわいい', 'やさしい'], 'ぷっくり丸いかわいい書体'),
  F('Comfortaa', 'comfortaa', 'Comfortaa', 'edisplay', 'en', [400, 700], ['やさしい', 'かわいい'], '丸い線で描いた幾何学書体'),
  // ---- 欧文：Script ----
  F('Pacifico', 'pacifico', 'Pacifico', 'script', 'en', [400], ['楽しい', 'レトロ', '手書き'], 'サーフ風の太い筆記体'),
  F('Lobster', 'lobster', 'Lobster', 'script', 'en', [400], ['レトロ', '楽しい'], 'ヴィンテージ看板の筆記体'),
  F('Dancing Script', 'dancing-script', 'Dancing Script', 'script', 'en', [400, 700], ['上品', '手書き'], '軽やかな筆記体'),
  F('Great Vibes', 'great-vibes', 'Great Vibes', 'script', 'en', [400], ['高級感', '上品', '手書き'], '結婚式のような優雅な筆記体'),
  F('Caveat', 'caveat', 'Caveat', 'script', 'en', [400, 700], ['手書き', 'やさしい'], 'さらっと書いたメモ風'),
  F('Permanent Marker', 'permanent-marker', 'Permanent Marker', 'script', 'en', [400], ['手書き', '力強い', '楽しい'], '油性マーカーの手書き'),
  // ---- 欧文：Mono・Retro ----
  F('Space Mono', 'space-mono', 'Space Mono', 'mono', 'en', [400, 700], ['クール', 'レトロ'], 'デザイン性の高い等幅'),
  F('Press Start 2P', 'press-start-2p', 'Press Start 2P', 'mono', 'en', [400], ['レトロ', '楽しい'], '8 ビットゲームのドット文字'),
  F('VT323', 'vt323', 'VT323', 'mono', 'en', [400], ['レトロ', '未来的'], '昔のコンピューター端末風'),
];

// 端末にもともと入っている（ことが多い）フォント。同梱フォントの後ろに並べる
export const SYSTEM_FONTS = [
  { f: 'sans-serif', ja: '標準ゴシック（端末）', lang: 'ja' }, { f: 'serif', ja: '標準明朝（端末）', lang: 'ja' }, { f: 'monospace', ja: '等幅（端末）', lang: 'en' },
  { f: 'Yu Gothic', ja: '游ゴシック', lang: 'ja' }, { f: 'Yu Mincho', ja: '游明朝', lang: 'ja' }, { f: 'Meiryo', ja: 'メイリオ', lang: 'ja' },
  { f: 'Hiragino Sans', ja: 'ヒラギノ角ゴ', lang: 'ja' }, { f: 'Arial', ja: 'Arial', lang: 'en' }, { f: 'Georgia', ja: 'Georgia', lang: 'en' },
  { f: 'Times New Roman', ja: 'Times New Roman', lang: 'en' }, { f: 'Impact', ja: 'Impact', lang: 'en' }, { f: 'Courier New', ja: 'Courier New', lang: 'en' },
];
