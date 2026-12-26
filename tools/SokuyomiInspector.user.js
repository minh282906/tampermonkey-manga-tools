// ==UserScript==
// @name         Sokuyomi Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @description  Inspector soi ma trận chuyển vị 4×4 cho ソク読み (sokuyomi.jp).
// @author       anonymous & AI
// @match        https://sokuyomi.jp/viewer/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/SokuyomiTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function sokuyomiInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  function getTools() {
    return WIN.SokuyomiTools || globalThis.SokuyomiTools;
  }

  function buildVisualResult(img) {
    const Tools = getTools();
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const sharpCanvas = DOC.createElement('canvas');
    const geom = Tools.descrambleToCanvas(img, sharpCanvas, Tools.GRID);

    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = w;
    visualCanvas.height = h;
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.drawImage(sharpCanvas, 0, 0);
    vCtx.strokeStyle = '#ff007f';
    vCtx.lineWidth = 2;
    vCtx.strokeRect(0, 0, geom.gridW, geom.gridH);

    const dummyText = `4×4 Transpose | tile ${geom.tileW}×${geom.tileH} | Mép giữ nguyên: ${geom.xRem}px phải, ${geom.yRem}px đáy`;

    return {
      rawW: w,
      rawH: h,
      gridW: geom.gridW,
      gridH: geom.gridH,
      dummyText,
      visualCanvas,
      sharpCanvas,
      img
    };
  }

  async function boot() {
    while (!DOC.body) await sleep(30);
    const Tools = getTools();
    const info = Tools?.parseViewerUrl();
    if (!info) return;

    let data;
    try {
      data = await Tools.fetchViewerData(info.type, info.slug);
    } catch (e) {
      console.error('[sokuyomi-inspector] Lỗi khởi tạo:', e);
      return;
    }
    if (!data?.pages?.length) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    createUI({
      title: 'SOKUYOMI INSPECTOR',
      totalPages: data.pages.length,

      onPreview: async (pNo, onSuccess, onError) => {
        const page = data.pages[pNo - 1];
        if (!page) return onError('Trang không tồn tại!');
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const rawBuf = await Utils.fetchBuffer(page.url, { Referer: WIN.location.href });
          const ext = Utils.detectExt(rawBuf);
          const mime = Utils.detectMimeType(rawBuf);
          const img = await Utils.loadImage(rawBuf, mime);
          const res = buildVisualResult(img);
          onSuccess({ ...res, rawExt: ext.toUpperCase(), rawBuf }, pNo);
        } catch (e) {
          onError(e?.message || String(e));
        }
      },

      onDownload: async (pageArray, fmt, quality, statusText, btn) => {
        btn.disabled = true;
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const mimeType = fmt === 'png' ? 'image/png' : (fmt === 'webp' ? 'image/webp' : 'image/jpeg');

          if (pageArray.length === 1) {
            const pNo = pageArray[0];
            const page = data.pages[pNo - 1];
            const rawBuf = await Utils.fetchBuffer(page.url, { Referer: WIN.location.href });
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = buildVisualResult(img);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `Sokuyomi_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `Sokuyomi_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const page = data.pages[pNo - 1];
              const rawBuf = await Utils.fetchBuffer(page.url, { Referer: WIN.location.href });
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = buildVisualResult(img);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download(`Sokuyomi_Inspect_${info.slug}.zip`);
            statusText.textContent = `✅ Đã nén xong ${pageArray.length} trang!`;
          }
        } catch (e) {
          statusText.textContent = `❌ Lỗi: ${e?.message || e}`;
        } finally {
          btn.disabled = false;
        }
      }
    });
  }

  boot();
})();
