// 重いファイル（PSD / TIFF）の解析を別スレッドで行う
import { readPsd, initializeCanvas } from 'ag-psd';
import UTIF from 'utif';

// ワーカーには DOM の canvas が無いので OffscreenCanvas を使わせる
initializeCanvas((w, h) => new OffscreenCanvas(w, h), (w, h) => new ImageData(w, h));

const out = (id, data, transfer = []) => self.postMessage({ id, ok: true, data }, transfer);

self.onmessage = (e) => {
  const { id, kind, buf } = e.data;
  try {
    if (kind === 'psd') {
      const psd = readPsd(buf, { skipThumbnail: true, useImageData: true });
      const layers = [], transfer = [];
      const img = (d) => { if (!d) return null; transfer.push(d.data.buffer); return { width: d.width, height: d.height, data: d.data }; };
      const walk = (list, hidden, prefix) => {
        for (const l of list || []) {
          if (l.children) { walk(l.children, hidden || l.hidden, prefix + (l.name || 'グループ') + ' / '); continue; }
          layers.push({
            name: prefix + (l.name || 'レイヤー'), left: l.left || 0, top: l.top || 0, opacity: l.opacity ?? 1,
            blendMode: l.blendMode, hidden: !!(hidden || l.hidden), image: img(l.imageData),
            mask: l.mask && l.mask.imageData && !l.mask.disabled ? { left: l.mask.left || 0, top: l.mask.top || 0, defaultColor: l.mask.defaultColor ?? 255, image: img(l.mask.imageData) } : null,
          });
        }
      };
      walk(psd.children, false, '');
      const flat = !layers.length ? img(psd.imageData) : null;
      out(id, { width: psd.width, height: psd.height, layers, flat, ppi: psd.imageResources?.resolutionInfo?.horizontalResolution }, transfer);
    } else if (kind === 'tiff') {
      const ifds = UTIF.decode(buf);
      UTIF.decodeImage(buf, ifds[0]);
      const rgba = UTIF.toRGBA8(ifds[0]);
      const data = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, ifds[0].width * ifds[0].height * 4);
      const copy = new Uint8ClampedArray(data);
      out(id, { width: ifds[0].width, height: ifds[0].height, data: copy }, [copy.buffer]);
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
