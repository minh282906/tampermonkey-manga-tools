// ==UserScript==
// @name         Lulumiru Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @description  Inspector soi ma trận Micro-Tiles 50px cho Lulumiru (lulumiru.com).
// @author       anonymous & AI
// @match        https://lulumiru.com/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/LulumiruTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function lulumiruInspector() {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  const initialHref = location.origin + location.pathname + location.search;
  const capturedByEp = new Map();
  let lastCleanUrl = '';
  let bootSeq = 0;

  function getTools() {
    return WIN.LulumiruTools || globalThis.LulumiruTools;
  }

  function getCleanUrl() {
    return location.origin + location.pathname + location.search;
  }

  function isViewerUrl() {
    return /^\/viewer\/\d+\/\d+/i.test(location.pathname);
  }

  // Hook fetch để bắt dữ liệu khi web gọi Next.js Server Action hoặc RSC chuyển chap SPA
  function installFetchHook() {
    if (WIN.__lulumiruInspFetchHooked || typeof WIN.fetch !== 'function') return;
    WIN.__lulumiruInspFetchHooked = true;
    const origFetch = WIN.fetch;

    WIN.fetch = function(...args) {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      const promise = origFetch.apply(this, args);
      if (reqUrl && (reqUrl.includes('/viewer/') || reqUrl.includes('_rsc='))) {
        const Tools = getTools();
        const epAtCall = Tools?.getExpectedEpisodeId(reqUrl, location.origin)
          || Tools?.getExpectedEpisodeId(location.pathname, location.origin);
        promise.then(res => {
          try {
            if (!res || !res.ok || !Tools) return;
            res.clone().text().then(txt => {
              const parsed = Tools.parseViewerPayloadFromText(txt, epAtCall);
              const cacheEpId = parsed?.episode_id ? String(parsed.episode_id) : (epAtCall ? String(epAtCall) : '');
              if (parsed && cacheEpId) {
                capturedByEp.set(cacheEpId, parsed);
              }
            }).catch(() => {});
          } catch (e) {}
        }).catch(() => {});
      }
      return promise;
    };
  }
  installFetchHook();

  async function resolveViewerData() {
    const Tools = getTools();
    if (!Tools) return null;

    const curHref = getCleanUrl();
    const expectedEpId = Tools.getExpectedEpisodeId(location.pathname, location.origin);
    if (expectedEpId && capturedByEp.has(String(expectedEpId))) {
      return capturedByEp.get(String(expectedEpId));
    }

    // 1. Trên lần mở đầu tiên của tab, đọc trực tiếp từ <script> trong DOM (0ms)
    if (curHref === initialHref) {
      for (let attempt = 0; attempt < 25; attempt++) {
        const scripts = Array.from(DOC.scripts || []);
        for (const s of scripts) {
          const txt = s.textContent || '';
          if (!txt.includes('kakaocdn.net')) continue;
          const parsed = Tools.parseViewerPayloadFromText(txt, expectedEpId);
          if (parsed) return parsed;
        }
        if (DOC.readyState !== 'loading' && attempt >= 5) break;
        await sleep(80);
      }
    }

    // 2. Chuyển trang SPA: ưu tiên dữ liệu bắt từ hook fetch theo episode_id rồi fallback kéo HTML tươi
    if (curHref !== initialHref && expectedEpId) {
      for (let i = 0; i < 15; i++) {
        if (capturedByEp.has(String(expectedEpId))) {
          return capturedByEp.get(String(expectedEpId));
        }
        await sleep(100);
      }
    }

    try {
      const res = await WIN.fetch(curHref, { credentials: 'include', cache: 'no-store' });
      if (res.ok) {
        const html = await res.text();
        const parsed = Tools.parseViewerPayloadFromText(html, expectedEpId);
        if (parsed) return parsed;
      }
    } catch (e) {}

    return null;
  }

  function descrambleLulumiru(img, imgUrl, isScrambled) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const Tools = WIN.LulumiruTools || globalThis.LulumiruTools;

    const sharpCanvas = DOC.createElement('canvas');
    sharpCanvas.width = w;
    sharpCanvas.height = h;
    const sCtx = sharpCanvas.getContext('2d', { alpha: false });
    sCtx.imageSmoothingEnabled = false;
    sCtx.mozImageSmoothingEnabled = false;
    sCtx.webkitImageSmoothingEnabled = false;
    sCtx.msImageSmoothingEnabled = false;

    const seed = isScrambled && Tools ? Tools.computeSeed(imgUrl) : '';
    let geom = null;

    if (isScrambled && Tools && seed) {
      geom = Tools.calculateCoords(w, h, seed, 50);
      for (const c of geom.coords) {
        sCtx.drawImage(
          img,
          c.srcX, c.srcY, c.width, c.height,
          c.destX, c.destY, c.width, c.height
        );
      }
    } else {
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
    vCtx.strokeStyle = '#00ffff';
    vCtx.lineWidth = 4;
    vCtx.strokeRect(0, 0, w, h);

    const dummyText = geom
      ? `Khớp 100% không có viền thừa (${geom.totalTiles} ô 50px, ${geom.groupsCount} nhóm)`
      : 'Khớp 100% không có viền thừa';

    return {
      rawW: w,
      rawH: h,
      gridW: w,
      gridH: h,
      dummyText,
      visualCanvas,
      sharpCanvas,
      img
    };
  }

  async function boot() {
    const runId = ++bootSeq;
    while (!DOC.body) await sleep(50);
    if (runId !== bootSeq) return;

    DOC.getElementById('manga-inspector-root')?.remove();
    if (!isViewerUrl()) return;

    const data = await resolveViewerData();
    if (runId !== bootSeq || !data) return;

    const Tools = getTools();
    const isScrambled = data.is_scrambled === 'Y';
    const pages = (data.img || []).filter(item => {
      const u = Tools.normalizeImageUrl(item?.path || item?.src || item?.url);
      return u && (u.includes('/dna/') || u.includes('kakaocdn.net'));
    });
    if (!pages.length) return;

    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    if (typeof createUI !== 'function') return;

    createUI({
      title: 'LULUMIRU INSPECTOR',
      totalPages: pages.length,

      onPreview: async (pNo, onSuccess, onError) => {
        const pageObj = pages[pNo - 1];
        if (!pageObj) return onError('Trang không tồn tại!');
        try {
          const imgUrl = Tools.normalizeImageUrl(pageObj.path || pageObj.src || pageObj.url);
          const Utils = window.MangaUtils || globalThis.MangaUtils;
          const rawBuf = await Utils.fetchBuffer(imgUrl, { 'Referer': 'https://lulumiru.com/' });
          const ext = Utils.detectExt(rawBuf);
          const mime = Utils.detectMimeType(rawBuf);
          const img = await Utils.loadImage(rawBuf, mime);
          const res = descrambleLulumiru(img, imgUrl, isScrambled);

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
            const pageObj = pages[pNo - 1];
            const imgUrl = Tools.normalizeImageUrl(pageObj.path || pageObj.src || pageObj.url);
            const rawBuf = await Utils.fetchBuffer(imgUrl, { 'Referer': 'https://lulumiru.com/' });
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = descrambleLulumiru(img, imgUrl, isScrambled);

            const a1 = DOC.createElement('a');
            a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
            a1.download = `Lulumiru_Trang_${pNo}_raw.${ext}`;
            a1.click();

            const a2 = DOC.createElement('a');
            a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
            a2.download = `Lulumiru_Trang_${pNo}_decoded.${fmt}`;
            a2.click();

            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();

            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const pageObj = pages[pNo - 1];
              const imgUrl = Tools.normalizeImageUrl(pageObj.path || pageObj.src || pageObj.url);
              const rawBuf = await Utils.fetchBuffer(imgUrl, { 'Referer': 'https://lulumiru.com/' });
              const ext = Utils.detectExt(rawBuf);
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = descrambleLulumiru(img, imgUrl, isScrambled);

              const sharpBlob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`1_raw/${String(pNo).padStart(3, '0')}.${ext}`, new Uint8Array(rawBuf));
              zip.addFile(`2_decoded/${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await sharpBlob.arrayBuffer()));
            }

            statusText.textContent = `Đang đóng gói file ZIP...`;
            await sleep(60);
            zip.download(`Lulumiru_Compare_${pageArray[0]}-${pageArray[pageArray.length - 1]}.zip`);
            statusText.textContent = `✅ Đã xuất xong file ZIP đối chiếu!`;
          }
        } catch (e) {
          statusText.textContent = `❌ ${e?.message || String(e)}`;
        } finally {
          btn.disabled = false;
        }
      }
    });
  }

  lastCleanUrl = getCleanUrl();
  setInterval(() => {
    const cur = getCleanUrl();
    if (cur !== lastCleanUrl) {
      lastCleanUrl = cur;
      boot();
    }
  }, 350);

  boot();
})();
