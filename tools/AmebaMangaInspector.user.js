// ==UserScript==
// @name         Ameba Manga Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @description  Inspector soi ma trận LCG 96×128px cho Ameba Manga (dokusho-ojikan.jp).
// @author       anonymous & AI
// @match        https://dokusho-ojikan.jp/reader/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/AmebaMangaTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function amebaMangaInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  function getTools() {
    return WIN.AmebaMangaTools || globalThis.AmebaMangaTools;
  }

  function buildVisualResult(img, page, isSample) {
    const Tools = getTools();
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const sharpCanvas = DOC.createElement('canvas');
    let geom = { gridW: w, gridH: h, xRem: 0, yRem: 0 };
    if (page.key) {
      geom = Tools.descrambleToCanvas(img, page.key, sharpCanvas, Tools.BLOCK_WIDTH, Tools.BLOCK_HEIGHT);
    } else {
      sharpCanvas.width = w;
      sharpCanvas.height = h;
      const sCtx = sharpCanvas.getContext('2d', { alpha: false });
      sCtx.imageSmoothingEnabled = false;
      sCtx.drawImage(img, 0, 0);
    }

    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = w;
    visualCanvas.height = h;
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.mozImageSmoothingEnabled = false;
    vCtx.webkitImageSmoothingEnabled = false;
    vCtx.msImageSmoothingEnabled = false;

    vCtx.drawImage(sharpCanvas, 0, 0);
    if (page.key) {
      vCtx.strokeStyle = '#ff007f';
      vCtx.lineWidth = 2;
      vCtx.strokeRect(0, 0, geom.gridW, geom.gridH);
    }

    const modeLabel = isSample ? 'sample' : 'full';
    const dummyText = page.key
      ? `Mép giữ nguyên: ${geom.xRem}px phải, ${geom.yRem}px đáy (key=${page.key}, mode=${modeLabel})`
      : `Không scramble (mode=${modeLabel})`;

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
    const cid = Tools?.getCid();
    if (!cid) return;

    let entry;
    try {
      entry = await Tools.fetchBookInfo(cid);
    } catch (e) {
      console.error('[ameba-inspector] Lỗi lấy bookinfo:', e);
      return;
    }

    const pages = await Tools.buildPageList(entry.result);
    if (!pages.length) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    createUI({
      title: 'AMEBA MANGA INSPECTOR',
      totalPages: pages.length,

      onPreview: async (pNo, onSuccess, onError) => {
        const page = pages[pNo - 1];
        if (!page) return onError('Trang không tồn tại!');
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const rawBuf = await Utils.fetchBuffer(page.url, { Referer: WIN.location.href });
          const ext = Utils.detectExt(rawBuf);
          const mime = Utils.detectMimeType(rawBuf);
          const img = await Utils.loadImage(rawBuf, mime);
          const res = buildVisualResult(img, page, entry.isSample);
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
            const page = pages[pNo - 1];
            const rawBuf = await Utils.fetchBuffer(page.url, { Referer: WIN.location.href });
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = buildVisualResult(img, page, entry.isSample);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `Ameba_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `Ameba_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const page = pages[pNo - 1];
              const rawBuf = await Utils.fetchBuffer(page.url, { Referer: WIN.location.href });
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = buildVisualResult(img, page, entry.isSample);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download(`Ameba_Inspect_${cid}.zip`);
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
