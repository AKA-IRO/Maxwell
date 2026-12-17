// 自動保存：作業中のドキュメントをブラウザ内（IndexedDB）へ定期的に退避し、
// 落ちたり閉じたりしても次回起動時に復元できるようにする。外部には一切送らない。
import { app } from './state.js';
import { encodeDuo, openFileAsDoc } from './io.js';
import { dialog, toast } from './ui.js';

const DB = 'duocanvas', STORE = 'autosave', INTERVAL = 45000;
let dbp = null;
function db() {
  return dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(STORE, mode), st = t.objectStore(STORE); const r = fn(st); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); });
}
const key = (doc) => 'doc' + doc.id;
export async function saveNow(doc) {
  try {
    const blob = await encodeDuo(doc);
    await tx('readwrite', st => st.put({ id: key(doc), name: doc.name, w: doc.w, h: doc.h, time: Date.now(), blob }));
    doc._autoVer = doc.ver;
  } catch (e) { console.warn('自動保存に失敗', e); }
}
export async function clear(doc) { try { await tx('readwrite', st => st.delete(key(doc))); } catch { /* 無視 */ } }
async function all() { try { return await tx('readonly', st => st.getAll()) || []; } catch { return []; } }

let busy = false;
async function tick() {
  if (busy || app.developing) return;
  busy = true;
  try {
    for (const doc of app.docs) if (doc.modified && doc._autoVer !== doc.ver) await saveNow(doc);
  } finally { busy = false; }
}

export async function startAutosave() {
  if (!('indexedDB' in window)) return;
  const saved = (await all()).sort((a, b) => b.time - a.time);
  if (saved.length) {
    const fmt = (t) => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const v = await dialog('前回の作業を復元しますか？', [
      { k: 'n', type: 'note', label: '保存せずに終了したドキュメントが見つかりました。' },
      ...saved.map((s, i) => ({ k: 'd' + i, label: `${s.name}（${s.w}×${s.h}・${fmt(s.time)}）`, type: 'check', value: true })),
    ], { ok: '復元する', cancel: '破棄する' });
    for (let i = 0; i < saved.length; i++) {
      const s = saved[i];
      if (v && v['d' + i]) {
        try {
          const doc = await openFileAsDoc(new File([s.blob], s.name + '.duo'));
          doc.name = s.name; app.addDoc(doc); doc.modified = true; doc._autoVer = doc.ver;
          // 復元した分は保存されるまで残しておく（キーは新しい id で保存し直す）
          await clear({ id: s.id.slice(3) }); await saveNow(doc);
        } catch (e) { console.error(e); toast('復元できませんでした：' + s.name); }
      } else await clear({ id: s.id.slice(3) });
    }
  }
  setInterval(tick, INTERVAL);
  // 画面を閉じる・隠すときにも退避
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') tick(); });
}
