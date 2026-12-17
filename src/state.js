// アプリ全体の共有状態（main.js が関数を差し込む）
export const app = {
  docs: [],
  doc: null,
  tool: null,
  tools: {},
  float: null, // ラスター自由変形セッション
  fg: '#000000', bg: '#ffffff',
  fill: '#4a90e2', stroke: '#1d1d1d', fillOn: true, strokeOn: false, sw: 2,
  font: { font: 'sans-serif', size: 48, weight: 'normal', italic: false, align: 'left' },
  showGrid: false, gridSize: 32,
  opts: {},
  // 以下 main.js で設定
  requestRender: () => {},
  refresh: () => {},
  toast: (m) => console.log(m),
  push: (label) => {},
  toScreen: (p) => p,
  pxTol: (px) => px,
  viewportEl: null,
};

export function vStyle() {
  return { fill: app.fillOn ? app.fill : null, stroke: app.strokeOn ? app.stroke : null, sw: app.sw };
}
