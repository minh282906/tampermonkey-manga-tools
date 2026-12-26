// ==UserScript==
// @name         Sony Reader Store Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @description  Inspector soi KCipher-2 & tile scramble có padding cho Sony Reader Store / au Book Pass.
// @author       anonymous & AI
// @match        https://viewer.ebookstore.sony.jp/viewer/*
// @match        https://viewer.bookpass.auone.jp/viewer/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/ReaderStoreTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function readerStoreInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  function getTools() {
    return WIN.ReaderStoreTools || globalThis.ReaderStoreTools;
  }

  function buildVisualResult(img, asset) {
    const Tools = getTools();
    const rawW = img.naturalWidth || img.width;
    const rawH = img.naturalHeight || img.height;

    const sharpCanvas = DOC.createElement('canvas');
    let info = {
      srcW: rawW,
      srcH: rawH,
      dstW: asset.meta?.width || rawW,
      dstH: asset.meta?.height || rawH,
      cols: 1,
      rows: 1,
      sideLength: 0,
      colPad: 0,
      rowPad: 0
    };

    if (asset.scrambled && asset.order?.length) {
      info = Tools.descrambleToCanvas(img, asset.order, asset.sideLength, asset.meta, sharpCanvas);
    } else {
      sharpCanvas.width = rawW;
      sharpCanvas.height = rawH;
      const sCtx = sharpCanvas.getContext('2d', { alpha: false });
      sCtx.imageSmoothingEnabled = false;
      sCtx.drawImage(img, 0, 0);
    }

    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = sharpCanvas.width;
    visualCanvas.height = sharpCanvas.height;
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.mozImageSmoothingEnabled = false;
    vCtx.webkitImageSmoothingEnabled = false;
    vCtx.msImageSmoothingEnabled = false;

    vCtx.drawImage(sharpCanvas, 0, 0);
    if (asset.scrambled && info.sideLength > 0) {
      vCtx.strokeStyle = '#ff007f';
      vCtx.lineWidth = 1;
      for (let x = 0; x < info.dstW; x += info.sideLength) {
        const w = Math.min(info.sideLength, info.dstW - x);
        for (let y = 0; y < info.dstH; y += info.sideLength) {
          const h = Math.min(info.sideLength, info.dstH - y);
          vCtx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        }
      }
    }

    const colPadStr = Number(info.colPad || 0).toFixed(2);
    const rowPadStr = Number(info.rowPad || 0).toFixed(2);
    const dummyText = `${info.srcW}×${info.srcH} → ${info.dstW}×${info.dstH} | side=${info.sideLength}px | pad=${colPadStr}×${rowPadStr} | crypted=${Boolean(asset.meta?.isCrypted)} | scrambled=${Boolean(asset.scrambled)} | ${asset.meta?.mimetype || ''}`;

    return {
      rawW: info.srcW,
      rawH: info.srcH,
      gridW: info.dstW,
      gridH: info.dstH,
      dummyText,
      visualCanvas,
      sharpCanvas,
      img
    };
  }

  async function boot() {
    while (!DOC.body) await sleep(30);
    const Tools = getTools();
    if (!Tools?.parseViewerHash()) return;

    let ctx;
    try {
      ctx = await Tools.initContext(WIN.location.href);
    } catch (e) {
      console.error('[readerstore-inspector] Lỗi khởi tạo:', e);
      return;
    }
    if (!ctx?.totalPages) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    const isAu = /bookpass\.auone\.jp/i.test(WIN.location.hostname || '');
    const prefix = isAu ? 'auBookPass' : 'ReaderStore';

    createUI({
      title: isAu ? 'AU BOOK PASS INSPECTOR' : 'READER STORE INSPECTOR',
      totalPages: ctx.totalPages,

      onPreview: async (pNo, onSuccess, onError) => {
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const asset = await Tools.fetchPageAsset(ctx, pNo - 1);
          const ext = Utils.detectExt(asset.bytes);
          const mime = Utils.detectMimeType(asset.bytes);
          const img = await Utils.loadImage(asset.bytes, mime);
          const res = buildVisualResult(img, asset);
          onSuccess({ ...res, rawExt: ext.toUpperCase(), rawBuf: asset.bytes }, pNo);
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
            const asset = await Tools.fetchPageAsset(ctx, pNo - 1);
            const ext = Utils.detectExt(asset.bytes);
            const mime = Utils.detectMimeType(asset.bytes);
            const img = await Utils.loadImage(asset.bytes, mime);
            const res = buildVisualResult(img, asset);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([asset.bytes], { type: mime }));
            a1.download = `${prefix}_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `${prefix}_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const asset = await Tools.fetchPageAsset(ctx, pNo - 1);
              const mime = Utils.detectMimeType(asset.bytes);
              const img = await Utils.loadImage(asset.bytes, mime);
              const res = buildVisualResult(img, asset);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download(`${prefix}_Inspect_${ctx.contentId}.zip`);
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
