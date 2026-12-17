// ビルド設定：相対パスで出力（GitHub Pages などどこに置いても、Electron でも動く）
import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// オフライン用に、出力したファイルの一覧（precache.json）を書き出す
function precacheList() {
  let outDir = 'dist';
  return {
    name: 'duo-precache',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const files = [];
      const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push(path.relative(outDir, p).replace(/\\/g, '/')); } };
      walk(outDir);
      // フォント（fonts/）と大きな AI モデルは、使うときに取りに行く（sw.js がそのとき保存する）
      const list = files.filter(f => !/^(sw\.js|precache\.json)$/.test(f) && !/\.map$/.test(f) && !/^(fonts|test-assets)\//.test(f));
      fs.writeFileSync(path.join(outDir, 'precache.json'), JSON.stringify({ version: Date.now(), files: list }));
    },
  };
}

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, sourcemap: false },
  plugins: [precacheList()],
});
