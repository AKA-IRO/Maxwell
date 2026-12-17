// 同梱フォントを node_modules/@fontsource から public/fonts/ に集め、manifest.json を作る。
// npm run build の前に自動で実行される（prebuild）。
// 和文フォントは文字の範囲ごとに 100 個以上の小さなファイルに分かれていて、
// 実際に使う文字のファイルだけがダウンロードされる（unicode-range）。
import fs from 'node:fs';
import path from 'node:path';
import { FONTS } from '../src/fontlist.js';

import crypto from 'node:crypto';
const OUT = 'public/fonts';
// 一覧が変わっていなければ作り直さない（毎回 6000 ファイルを書き直さないように）
const stamp = crypto.createHash('sha1').update(fs.readFileSync('src/fontlist.js')).update(fs.readFileSync('scripts/fonts.mjs')).digest('hex');
try { if (JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8')).stamp === stamp) { console.log('フォントは用意済みです'); process.exit(0); } } catch { /* まだ無い */ }
const SKIP = /-(cyrillic|cyrillic-ext|greek|greek-ext|vietnamese|math|symbols|hebrew|arabic|devanagari|thai|khmer)-/;
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const ranges = [], rangeIdx = new Map();
const manifest = { stamp, ranges, fonts: {} };
let files = 0, bytes = 0;
for (const F of FONTS) {
  const dir = path.join('node_modules/@fontsource', F.pkg);
  const outDir = path.join(OUT, F.pkg); fs.mkdirSync(outDir, { recursive: true });
  const faces = {};
  for (const w of F.w) {
    const cssFile = path.join(dir, `${w}.css`);
    if (!fs.existsSync(cssFile)) { console.warn(`  ${F.f} ${w} がありません`); continue; }
    const css = fs.readFileSync(cssFile, 'utf8');
    const list = [];
    for (const m of css.matchAll(/\/\* ([^*]+) \*\/\s*@font-face\s*{([^}]+)}/g)) {
      const [, name, body] = m;
      if (SKIP.test(name + '-')) continue;
      if (!/font-style:\s*normal/.test(body)) continue;
      const file = body.match(/url\(\.\/files\/([^)]+\.woff2)\)/)?.[1];
      const range = body.match(/unicode-range:\s*([^;]+);/)?.[1]?.trim() || '';
      if (!file) continue;
      fs.copyFileSync(path.join(dir, 'files', file), path.join(outDir, file));
      files++; bytes += fs.statSync(path.join(outDir, file)).size;
      if (!rangeIdx.has(range)) { rangeIdx.set(range, ranges.length); ranges.push(range); }
      list.push([`${F.pkg}/${file}`, rangeIdx.get(range)]);
    }
    if (list.length) faces[w] = list;
  }
  manifest.fonts[F.f] = faces;
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest));
console.log(`フォント ${FONTS.length} 書体・${files} ファイル・${(bytes / 1e6).toFixed(1)} MB を public/fonts に用意しました`);
