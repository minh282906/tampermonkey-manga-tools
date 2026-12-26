// ==UserScript==
// @name         Manga Toshokan Z Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @description  Inspector soi mảnh crops từ ảnh strip cho Manga Toshokan Z (vw.mangaz.com).
// @author       anonymous & AI
// @match        https://vw.mangaz.com/virgo/view/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/MangaToshokanZTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function mtzInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  function getTools() {
    return WIN.MangaToshokanZTools || globalThis.MangaToshokanZTools;
  }

  function buildVisualResult(img, page) {
    const Tools = getTools();
    const sharpCanvas = DOC.createElement('canvas');
    const info = Tools.descrambleToCanvas(img, page.scramble, sharpCanvas);

    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = info.dstW;
    visualCanvas.height = info.dstH;
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.mozImageSmoothingEnabled = false;
    vCtx.webkitImageSmoothingEnabled = false;
    vCtx.msImageSmoothingEnabled = false;

    vCtx.drawImage(sharpCanvas, 0, 0);
    vCtx.strokeStyle = '#ff007f';
    vCtx.lineWidth = 1;
    const crops = Array.isArray(page.scramble?.crops) ? page.scramble.crops : [];
    for (const c of crops) {
      vCtx.strokeRect(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1);
    }

    const dummyText = info.cropCount > 0
      ? `Strip ${info.rawW}×${info.rawH} → ${info.dstW}×${info.dstH} (${info.cropCount} mảnh crops)`
      : `Không scramble (${info.rawW}×${info.rawH})`;

    return {
      rawW: info.rawW,
      rawH: info.rawH,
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
    const bookId = Tools?.getBookId();
    if (!bookId) return;

    let doc;
    try {
      doc = await Tools.fetchViewerDoc(WIN.location.href);
    } catch (e) {
      console.error('[mtz-inspector] Lỗi tải #doc:', e);
      return;
    }

    const pages = Tools.buildPageList(doc);
    if (!pages.length) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    createUI({
      title: 'MANGA TOSHOKAN Z INSPECTOR',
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
          const res = buildVisualResult(img, page);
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
            const res = buildVisualResult(img, page);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `MTZ_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `MTZ_Trang_${pNo}_decoded.${fmt}`;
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
              const res = buildVisualResult(img, page);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download(`MTZ_Inspect_${bookId}.zip`);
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
