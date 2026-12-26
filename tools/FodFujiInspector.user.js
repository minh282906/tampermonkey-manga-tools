// ==UserScript==
// @name         FOD Fuji Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @description  Inspector soi ma trận LCG 96×128px cho FOD (manga.fod.fujitv.co.jp), dùng chung AmebaMangaTools.
// @author       anonymous & AI
// @match        https://manga.fod.fujitv.co.jp/viewer/*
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

(function fodFujiInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  function getTools() {
    return WIN.AmebaMangaTools || globalThis.AmebaMangaTools;
  }

  function parseViewerIds(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, 'https://manga.fod.fujitv.co.jp');
      const m = u.pathname.match(/\/viewer\/([^/?#]+)\/([^/?#]+)/i);
      return m ? { bookId: m[1], episodeId: m[2] } : null;
    } catch (e) {
      return null;
    }
  }

  function buildFodBase(guardianServer, s3Key) {
    const g = String(guardianServer || '').replace(/\\\//g, '/');
    const s = String(s3Key || '').replace(/\\\//g, '//');
    return `${g}/${s}`;
  }

  async function fetchFodPages(bookId, episodeId) {
    const res = await WIN.fetch(
      `https://manga.fod.fujitv.co.jp/web/books/licenceKey?book_id=${encodeURIComponent(bookId)}&episode_id=${encodeURIComponent(episodeId)}`,
      { credentials: 'include', headers: { 'Zk-Web-Version': '1.3.5' } }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} khi gọi licenceKey.`);
    const json = await res.json();
    if (!json?.book_data || !json?.GUARDIAN_SERVER) throw new Error('Cần đăng nhập hoặc mua truyện này.');

    const base = buildFodBase(json.GUARDIAN_SERVER, json.book_data.s3_key);
    const qs = json.ADDITIONAL_QUERY_STRING ? `?${String(json.ADDITIONAL_QUERY_STRING).replace(/^\?/, '')}` : '';
    const keys = json.pages_data?.keys;

    if (!json.book_data.imaged_reflow) {
      const arr = Array.isArray(keys) ? keys : [];
      return arr.map((key, i) => ({ pageNo: i + 1, key: key || '', url: `${base}${i + 1}.jpg${qs}` }));
    }

    const br = await WIN.fetch(`${base}book.json${qs}`, { credentials: 'include' });
    if (!br.ok) throw new Error(`HTTP ${br.status} khi tải book.json.`);
    const bj = await br.json();
    const profiles = bj?.reflowData?.profiles || [];
    const profile = profiles.find(p => p.id === 'mincho_medium') || profiles[0];
    const key = keys?.[profile.id] || '';
    const count = Number(profile?.bookInfo?.page_count || 0);
    return Array.from({ length: count }, (_, i) => ({ pageNo: i + 1, key, url: `${base}${profile.id}/${i + 1}.jpg${qs}` }));
  }

  async function fetchImageBytes(url, Utils) {
    try {
      const r = await WIN.fetch(url, { credentials: 'include' });
      if (r.ok) return await r.arrayBuffer();
    } catch (e) {}
    return Utils.fetchBuffer(url, { Referer: WIN.location.href });
  }

  function buildVisualResult(img, page) {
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
    vCtx.drawImage(sharpCanvas, 0, 0);
    if (page.key) {
      vCtx.strokeStyle = '#ff007f';
      vCtx.lineWidth = 2;
      vCtx.strokeRect(0, 0, geom.gridW, geom.gridH);
    }

    const dummyText = page.key
      ? `Mép giữ nguyên: ${geom.xRem}px phải, ${geom.yRem}px đáy (key=${page.key}, FOD/Ameba 96×128)`
      : 'Không scramble';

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
    const ids = parseViewerIds();
    if (!ids) return;

    let pages;
    try {
      pages = await fetchFodPages(ids.bookId, ids.episodeId);
    } catch (e) {
      console.error('[fod-inspector] Lỗi khởi tạo:', e);
      return;
    }
    if (!pages?.length) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    createUI({
      title: 'FOD FUJI INSPECTOR',
      totalPages: pages.length,

      onPreview: async (pNo, onSuccess, onError) => {
        const page = pages[pNo - 1];
        if (!page) return onError('Trang không tồn tại!');
        try {
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const rawBuf = await fetchImageBytes(page.url, Utils);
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
            const rawBuf = await fetchImageBytes(page.url, Utils);
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = buildVisualResult(img, page);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `FOD_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `FOD_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const page = pages[pNo - 1];
              const rawBuf = await fetchImageBytes(page.url, Utils);
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = buildVisualResult(img, page);
              const blob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await blob.arrayBuffer()));
            }
            zip.download(`FOD_Inspect_${ids.episodeId}.zip`);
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
