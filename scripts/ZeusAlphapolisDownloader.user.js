// ==UserScript==
// @name         Zeus Alphapolis Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.1
// @icon         https://zeus.alphapolis.co.jp/img/favicon.png
// @description  Tải manga & giải mã WASM puzzle (100% RAM) trên ゼウスコミックス (zeus.alphapolis.co.jp).
// @author       anonymous & AI
// @match        https://zeus.alphapolis.co.jp/official_manga/*/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      zeus.alphapolis.co.jp
// @connect      ot-image.alphapolis.co.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ZeusAlphapolisDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ZeusAlphapolisDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/ZeusAlphapolisTools.js
// ==/UserScript==

(function zeusAlphapolisUniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 4
  };

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const getTools = () => WIN.ZeusAlphapolisTools || globalThis.ZeusAlphapolisTools;
  const toolsInit = getTools();
  if (toolsInit) {
    toolsInit.installWasmHook(WIN);
    toolsInit.installNetworkHooks(WIN);
  }

  const state = {
    running: false,
    chapterData: null,
    ui: null,
    lastEpisodeId: '',
    bootSeq: 0
  };

  /* =========================================================================
   * 1. GIAO DIỆN THEME ZEUS ALPHAPOLIS: ĐỎ (#f0000a) - ĐEN (#000000)
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'zeus-alphapolis-dl',
        title: 'ゼウス',
        engine: 'ALPHAPOLIS WASM',
        themeColor: '#f0000a',
        themeBg: '#000000',
        titleColor: '#ffffff',
        btnBg: '#f0000a',
        btnColor: '#ffffff',
        tabBg: '#f0000a',
        tabColor: '#ffffff',
        topOffset: '60px',
        onDownload: startDownload
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.4px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;visibility:hidden;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  /* =========================================================================
   * 2. ROUTE, viewer.json & TIÊU ĐỀ
   * ========================================================================= */
  function getEpisodeId(urlStr) {
    const Tools = getTools();
    try {
      const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
      if (Tools?.getEpisodeIdFromPath) return Tools.getEpisodeIdFromPath(pathname);
      const m = pathname.match(/^\/official_manga\/\d+\/(\d+)/);
      return m ? m[1] : null;
    } catch (e) {
      return null;
    }
  }

  function cleanString(str) {
    if (!str) return '';
    return String(str)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版))[^】]*】/gi, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(viewerJson, episodeId) {
    const series = cleanString(
      viewerJson?.manga?.title ||
      DOC.querySelector?.('.p-manga-viewer-title__head h1')?.textContent ||
      ''
    );
    const ep = cleanString(
      viewerJson?.episode?.mainTitle ||
      viewerJson?.episode?.shortTitle ||
      DOC.querySelector?.('.p-manga-viewer-title__head h2')?.textContent ||
      ''
    );
    if (series && ep && ep !== series) return `${series} - ${ep}`;
    if (series || ep) return series || ep;

    const raw = (DOC.title || '').split('・')[0].trim();
    return cleanString(raw) || `Zeus_${episodeId}`;
  }

  async function ensureViewerJson(episodeId, waitMs = 4000) {
    const Tools = getTools();
    if (!Tools) throw new Error('Thiếu module ZeusAlphapolisTools.');

    const cached = Tools.getCachedViewerJson(WIN, episodeId);
    if (cached) return cached;

    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const hit = Tools.getCachedViewerJson(WIN, episodeId);
      if (hit) return hit;
      await sleep(80);
    }

    const fallback = await Tools.fetchViewerJsonWithCsrf(WIN, DOC, episodeId);
    if (fallback) return fallback;
    throw new Error('Không lấy được dữ liệu viewer.json.');
  }

  async function waitForWasmExports(timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (WIN.__zeusWasmExports) return WIN.__zeusWasmExports;
      await sleep(50);
    }
    return WIN.__zeusWasmExports || null;
  }

  function applyReadyState(episodeId, viewerJson) {
    const ui = getUI();
    state.chapterData = {
      episodeId,
      title: resolveTitle(viewerJson, episodeId),
      placeholder: viewerJson.page?.placeholder || '',
      pages: viewerJson.page.images
    };
    if (ui) {
      ui.updateProgress({ completed: 0, total: viewerJson.page.images.length, status: 'Sẵn sàng.' });
      ui.setBusy(false);
    }
  }

  // Tự động hồi phục khi AWS WAF hoàn tất muộn hơn thời gian chờ ban đầu
  if (toolsInit) {
    toolsInit.onViewerJson(WIN, (arrivedEpId, data) => {
      const currentEp = getEpisodeId();
      if (arrivedEpId !== currentEp || state.running) return;
      if (state.chapterData?.episodeId === currentEp && state.chapterData?.pages?.length) return;
      applyReadyState(currentEp, data);
    });
  }

  /* =========================================================================
   * 3. GIẢI MÃ WASM 100% TRONG RAM & ĐÓNG GÓI PUREZIPWRITER
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const episodeId = getEpisodeId();
    if (!episodeId) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID chương.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      const Tools = getTools();
      if (!Tools) throw new Error('Thiếu module ZeusAlphapolisTools.');

      let data = state.chapterData;
      if (!data || data.episodeId !== episodeId || !data.pages?.length) {
        const viewerJson = await ensureViewerJson(episodeId);
        data = {
          episodeId,
          title: resolveTitle(viewerJson, episodeId),
          placeholder: viewerJson.page?.placeholder || '',
          pages: viewerJson.page.images
        };
        state.chapterData = data;
      }

      const wasmExp = await waitForWasmExports();
      const recipes = (wasmExp && data.placeholder)
        ? Tools.callWasmGetArray(wasmExp, data.placeholder)
        : [];

      const totalPages = data.pages.length;
      const isJpg = Boolean(ui?.jpgInput?.checked);
      const outExt = isJpg ? 'jpg' : 'png';
      const outMime = isJpg ? 'image/jpeg' : 'image/png';
      const outQuality = isJpg ? 1.0 : undefined;

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${episodeId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map((pageObj, idx) => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: `${WIN.location.origin}/` });
        const mime = Utils.detectMimeType(rawBuffer);
        const img = await Utils.loadImage(rawBuffer, mime);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;

        let puzzle = null;
        if (wasmExp && recipes[idx]) {
          puzzle = Tools.callWasmCreateData(wasmExp, recipes[idx], w, h, pageObj.iv, pageObj.salt);
        }
        if (!puzzle) {
          const boards = DOC.querySelectorAll?.('.c-image-puzzle-board') || [];
          if (boards[idx]) puzzle = Tools.readPiecesFromDomBoard(boards[idx], WIN);
        }

        const canvas = Tools.createPristineCanvas(DOC, w, h);
        Tools.descrambleToCanvas(img, puzzle, canvas);
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob thất bại'))), outMime, outQuality);
        });
        return {
          fileName: `${String(idx + 1).padStart(3, '0')}.${outExt}`,
          data: new Uint8Array(await blob.arrayBuffer())
        };
      });

      const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
        if (ui) ui.updateProgress({ completed, total, status: 'Đang tải...' });
      });

      let savedCount = 0;
      for (const res of results) {
        if (res?.data) {
          zip.addFile(res.fileName, res.data);
          savedCount++;
        }
      }
      if (!savedCount) throw new Error('Không thể tải bất kỳ trang ảnh nào.');

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: 'Đang đóng gói file ZIP...' });
      await sleep(50);

      zip.download(`${data.title}.zip`);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: 'Hoàn tất.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || err) });
      console.error('[zeus-alphapolis-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 4. KHỞI CHẠY & THEO DÕI SPA ROUTE
   * ========================================================================= */
  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    const episodeId = getEpisodeId();
    if (!episodeId) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastEpisodeId = episodeId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const viewerJson = await ensureViewerJson(episodeId);
      if (runId !== state.bootSeq) return;
      applyReadyState(episodeId, viewerJson);
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[zeus-alphapolis-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const currentId = getEpisodeId(newUrl);
      if (!currentId) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.chapterData = null;
        state.lastEpisodeId = '';
        state.running = false;
        return;
      }
      if (state.lastEpisodeId && state.lastEpisodeId === currentId) return;
      state.lastEpisodeId = currentId;
      state.chapterData = null;
      state.running = false;
      const ui = getUI();
      if (ui) {
        ui.setBusy(true);
        ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
      }
      boot();
    });
  }
  boot();
})();
