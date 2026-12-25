// ==UserScript==
// @name         MangaHot Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @description  Inspector soi ma trận dịch chuyển hàng/cột 50px cho MangaHot WEB (web.mangahot.jp).
// @author       anonymous & AI
// @match        https://web.mangahot.jp/works/view.php*
// @match        https://web.mangahot.jp/zenon/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/MangaHotTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function mangaHotInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  function getTools() {
    return WIN.MangaHotTools || globalThis.MangaHotTools;
  }

  function getStoryId() {
    try {
      return new URL(location.href).searchParams.get('story_id') || '';
    } catch (e) {
      return '';
    }
  }

  function findAllPageCount() {
    const scripts = DOC.querySelectorAll ? DOC.querySelectorAll('script:not([src])') : (DOC.scripts || []);
    for (const s of scripts) {
      const m = (s.textContent || '').match(/\ball_page\s*=\s*(\d+)/);
      if (m) return parseInt(m[1], 10);
    }
    return 0;
  }

  async function fetchAllPages(storyId, pageCount) {
    const Tools = getTools();
    const map = {};
    const calls = [];
    for (let p = 1; p <= pageCount; p += 5) {
      calls.push(
        WIN.fetch('/works/fls.php', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
          body: `story_id=${encodeURIComponent(storyId)}&page_no=${p}`
        })
          .then(r => (r.ok ? r.json() : null))
          .then(json => {
            if (json?.result) Object.assign(map, Tools.parseFlsResult(json.result));
          })
          .catch(() => {})
      );
    }
    await Promise.all(calls);
    return Object.keys(map)
      .map(Number)
      .sort((a, b) => a - b)
      .map(idx => new URL(map[idx], location.origin).href);
  }

  function buildVisualResult(img, imgUrl) {
    const Tools = getTools();
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const sharpCanvas = DOC.createElement('canvas');
    const geom = Tools.descrambleToCanvas(img, imgUrl, sharpCanvas, Tools.CELL_SIZE);

    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = w;
    visualCanvas.height = h;
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.mozImageSmoothingEnabled = false;
    vCtx.webkitImageSmoothingEnabled = false;
    vCtx.msImageSmoothingEnabled = false;

    vCtx.drawImage(sharpCanvas, 0, 0);
    vCtx.strokeStyle = '#ff007f';
    vCtx.lineWidth = 2;
    vCtx.strokeRect(0, 0, geom.gridW, geom.gridH);

    const dummyText = (geom.xRem > 0 || geom.yRem > 0)
      ? `Mép giữ nguyên: ${geom.xRem}px phải, ${geom.yRem}px đáy (Không xáo trộn, type=${geom.type})`
      : `Khớp 100% không có viền thừa (type=${geom.type})`;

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
    const storyId = getStoryId();
    if (!storyId) return;

    let pageCount = 0;
    for (let i = 0; i < 30 && !pageCount; i++) {
      pageCount = findAllPageCount();
      if (!pageCount) await sleep(100);
    }
    if (!pageCount) return;

    const pages = await fetchAllPages(storyId, pageCount);
    if (!pages.length) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    createUI({
      title: 'MANGAHOT INSPECTOR',
      totalPages: pages.length,

      onPreview: async (pNo, onSuccess, onError) => {
        const imgUrl = pages[pNo - 1];
        if (!imgUrl) return onError('Trang không tồn tại!');
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const rawBuf = await Utils.fetchBuffer(imgUrl, { Referer: location.href });
          const ext = Utils.detectExt(rawBuf);
          const mime = Utils.detectMimeType(rawBuf);
          const img = await Utils.loadImage(rawBuf, mime);
          const res = buildVisualResult(img, imgUrl);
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
            const imgUrl = pages[pNo - 1];
            const rawBuf = await Utils.fetchBuffer(imgUrl, { Referer: location.href });
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = buildVisualResult(img, imgUrl);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `MangaHot_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `MangaHot_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const imgUrl = pages[pNo - 1];
              const rawBuf = await Utils.fetchBuffer(imgUrl, { Referer: location.href });
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = buildVisualResult(img, imgUrl);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download(`MangaHot_Inspect_${storyId}.zip`);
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
