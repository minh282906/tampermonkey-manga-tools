// ==UserScript==
// @name         Zeus Alphapolis Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @description  Inspector soi mảnh ghép WASM (zIndex + clip ow) cho Zeus Alphapolis (zeus.alphapolis.co.jp).
// @author       anonymous & AI
// @match        https://zeus.alphapolis.co.jp/official_manga/*/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/ZeusAlphapolisTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function zeusAlphapolisInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  const getTools = () => WIN.ZeusAlphapolisTools || globalThis.ZeusAlphapolisTools;
  const ToolsInit = getTools();
  if (ToolsInit) {
    ToolsInit.installWasmHook(WIN);
    ToolsInit.installNetworkHooks(WIN);
  }

  let mountedEpisodeId = '';

  async function ensureViewerJson(epId, waitMs = 4000) {
    const Tools = getTools();
    if (!Tools || !epId) return null;

    const cached = Tools.getCachedViewerJson(WIN, epId);
    if (cached) return cached;

    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const hit = Tools.getCachedViewerJson(WIN, epId);
      if (hit) return hit;
      await sleep(80);
    }

    return Tools.fetchViewerJsonWithCsrf(WIN, DOC, epId);
  }

  function decodePage(img, pageObj, recipe, pageIndex) {
    const Tools = getTools();
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    let puzzle = null;
    if (Tools && WIN.__zeusWasmExports && recipe) {
      puzzle = Tools.callWasmCreateData(WIN.__zeusWasmExports, recipe, w, h, pageObj.iv, pageObj.salt);
    }
    if (!puzzle && Tools) {
      const boards = DOC.querySelectorAll?.('.c-image-puzzle-board') || [];
      if (boards[pageIndex]) puzzle = Tools.readPiecesFromDomBoard(boards[pageIndex], WIN);
    }

    const sharpCanvas = Tools.createPristineCanvas(DOC, w, h);
    const info = Tools.descrambleToCanvas(img, puzzle, sharpCanvas);

    const visualCanvas = Tools.createPristineCanvas(DOC, info.outW, info.outH);
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.mozImageSmoothingEnabled = false;
    vCtx.webkitImageSmoothingEnabled = false;
    vCtx.msImageSmoothingEnabled = false;
    vCtx.drawImage(sharpCanvas, 0, 0);
    vCtx.strokeStyle = '#00ffff';
    vCtx.lineWidth = 4;
    vCtx.strokeRect(0, 0, info.outW, info.outH);

    const dummyText = info.pieceCount
      ? `WASM Puzzle: ${info.pieceCount} mảnh (overlap clip=${info.ow}px)`
      : 'Ảnh gốc không xáo trộn';

    return {
      rawW: w,
      rawH: h,
      gridW: info.outW,
      gridH: info.outH,
      dummyText,
      visualCanvas,
      sharpCanvas,
      img
    };
  }

  function mountInspector(epId, data) {
    if (!epId || !data?.page?.images?.length) return;
    if (mountedEpisodeId === epId && DOC.getElementById('manga-inspector-root')) return;

    const Tools = getTools();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (!Tools || typeof createUI !== 'function' || !DOC.body) return;

    mountedEpisodeId = epId;
    const pages = data.page.images;
    const recipes = (WIN.__zeusWasmExports && data.page.placeholder)
      ? Tools.callWasmGetArray(WIN.__zeusWasmExports, data.page.placeholder)
      : [];

    DOC.getElementById('manga-inspector-root')?.remove();
    createUI({
      title: 'ZEUS ALPHAPOLIS INSPECTOR',
      totalPages: pages.length,

      onPreview: async (pNo, onSuccess, onError) => {
        const pageObj = pages[pNo - 1];
        if (!pageObj?.url) return onError('Trang không tồn tại!');
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const rawBuf = await Utils.fetchBuffer(pageObj.url, { Referer: `${WIN.location.origin}/` });
          const ext = Utils.detectExt(rawBuf);
          const mime = Utils.detectMimeType(rawBuf);
          const img = await Utils.loadImage(rawBuf, mime);
          const curRecipes = recipes.length ? recipes : (WIN.__zeusWasmExports && data.page.placeholder ? Tools.callWasmGetArray(WIN.__zeusWasmExports, data.page.placeholder) : []);
          const res = decodePage(img, pageObj, curRecipes[pNo - 1], pNo - 1);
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
          const curRecipes = recipes.length ? recipes : (WIN.__zeusWasmExports && data.page.placeholder ? Tools.callWasmGetArray(WIN.__zeusWasmExports, data.page.placeholder) : []);

          if (pageArray.length === 1) {
            const pNo = pageArray[0];
            const pageObj = pages[pNo - 1];
            const rawBuf = await Utils.fetchBuffer(pageObj.url, { Referer: `${WIN.location.origin}/` });
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = decodePage(img, pageObj, curRecipes[pNo - 1], pNo - 1);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `Zeus_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `Zeus_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const pageObj = pages[pNo - 1];
              const rawBuf = await Utils.fetchBuffer(pageObj.url, { Referer: `${WIN.location.origin}/` });
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = decodePage(img, pageObj, curRecipes[pNo - 1], pNo - 1);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download('Zeus_Inspect.zip');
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

  async function boot() {
    while (!DOC.body) await sleep(20);
    const Tools = getTools();
    if (!Tools) return;

    const epId = Tools.getEpisodeIdFromPath(WIN.location.pathname);
    if (!epId) return;

    Tools.onViewerJson(WIN, (arrivedEpId, data) => {
      const curEp = Tools.getEpisodeIdFromPath(WIN.location.pathname);
      if (arrivedEpId === curEp) {
        mountInspector(arrivedEpId, data);
      }
    });

    const data = await ensureViewerJson(epId);
    if (data?.page?.images?.length) {
      mountInspector(epId, data);
    }
  }

  boot();
})();
