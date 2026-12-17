// 関連付けたファイル（.mxw など）をダブルクリックで開いたとき、ページへ渡す
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maxwell', {
  onOpenFile(cb) {
    ipcRenderer.on('open-file', (_e, f) => cb(f));
    ipcRenderer.send('renderer-ready');
  },
});
