// ==UserScript==
// @name         Sony Reader Store Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://ebookstore.sony.jp/favicon.ico
// @description  Tải manga trên Sony Reader Store & au Book Pass.
// @author       anonymous & AI
// @match        https://viewer.ebookstore.sony.jp/viewer/*
// @match        https://viewer.bookpass.auone.jp/viewer/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      viewer.ebookstore.sony.jp
// @connect      viewer.bookpass.auone.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ReaderStoreDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ReaderStoreDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/ReaderStoreTools.js
// ==/UserScript==

(function readerStoreUniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 4
  };

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    ctx: null,
    title: '',
    ui: null,
    lastContentId: '',
    bootSeq: 0
  };

  function getTools() {
    return WIN.ReaderStoreTools || globalThis.ReaderStoreTools;
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const isAu = /bookpass\.auone\.jp/i.test(WIN.location.hostname || '');
      const accent = isAu ? '#ea5504' : '#0070d1';
      const uiConfig = {
        storagePrefix: isAu ? 'aupass-dl' : 'readerstore-dl',
        title: isAu ? 'auブックパス' : 'Reader Store',
        engine: isAu ? 'BOOKVISTA KCIPHER-2' : 'SONY KCIPHER-2',
        themeColor: accent,
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: accent,
        btnColor: '#ffffff',
        tabBg: accent,
        tabColor: '#ffffff',
        topOffset: '65.48px',
        onDownload: startDownload
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.3px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;visibility:hidden;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  function cleanString(str) {
    if (!str) return '';
    return String(str)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版|単話版|タテヨミ))[^】]*】/gi, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(ctx) {
    const raw = String(ctx?.meta?.title || DOC.title || '').trim();
    const cleaned = cleanString(raw);
    const isSample = Boolean(ctx?.meta?.sample || ctx?.isSampleHash);
    if (cleaned) {
      if (isSample && !/試し読み|立ち読み|sample/i.test(cleaned)) {
        return `${cleaned} (試し読み)`;
      }
      return cleaned;
    }
    const isAu = /bookpass\.auone\.jp/i.test(WIN.location.hostname || '');
    const base = `${isAu ? 'auBookPass' : 'ReaderStore'}_${ctx?.contentId || 'book'}`;
    return isSample ? `${base} (試し読み)` : base;
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const Tools = getTools();
    if (!Tools?.parseViewerHash()) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được contentId.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let ctx = state.ctx;
      const hashInfo = Tools.parseViewerHash();
      if (!ctx || ctx.contentId !== hashInfo.contentId || !ctx.totalPages) {
        ctx = await Tools.initContext(WIN.location.href);
        state.ctx = ctx;
        state.title = resolveTitle(ctx);
      }

      const totalPages = ctx.totalPages;
      const isJpg = Boolean(ui?.jpgInput?.checked);
      const outExt = isJpg ? 'jpg' : 'png';
      const outMime = isJpg ? 'image/jpeg' : 'image/png';
      const outQuality = isJpg ? 1.0 : undefined;

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${ctx.contentId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = Array.from({ length: totalPages }, (_, pageIndex) => async () => {
        const asset = await Tools.fetchPageAsset(ctx, pageIndex);
        if (!asset.scrambled || !asset.order?.length) {
          const ext = Utils.detectExt(asset.bytes);
          return {
            fileName: `${String(pageIndex + 1).padStart(3, '0')}.${ext}`,
            data: asset.bytes instanceof Uint8Array ? asset.bytes : new Uint8Array(asset.bytes)
          };
        }

        const mime = Utils.detectMimeType(asset.bytes);
        const img = await Utils.loadImage(asset.bytes, mime);
        const canvas = DOC.createElement('canvas');
        Tools.descrambleToCanvas(img, asset.order, asset.sideLength, asset.meta, canvas);
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob thất bại'))), outMime, outQuality);
        });
        return {
          fileName: `${String(pageIndex + 1).padStart(3, '0')}.${outExt}`,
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

      zip.download(`${state.title}.zip`);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: 'Hoàn tất.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || err) });
      console.error('[readerstore-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();
    const Tools = getTools();

    const hashInfo = Tools?.parseViewerHash();
    if (!hashInfo?.contentId) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastContentId = hashInfo.contentId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const ctx = await Tools.initContext(WIN.location.href);
      if (runId !== state.bootSeq) return;
      state.ctx = ctx;
      state.title = resolveTitle(ctx);
      if (ui) {
        ui.updateProgress({ completed: 0, total: ctx.totalPages, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[readerstore-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  function handleRouteChange(newUrl) {
    const Tools = getTools();
    const hashInfo = Tools?.parseViewerHash(newUrl);
    if (!hashInfo?.contentId) {
      state.bootSeq++;
      const ui = getUI();
      if (ui?.panel) ui.panel.style.display = 'none';
      state.ctx = null;
      state.title = '';
      state.lastContentId = '';
      state.running = false;
      return;
    }
    if (state.lastContentId && state.lastContentId === hashInfo.contentId) return;
    state.lastContentId = hashInfo.contentId;
    state.ctx = null;
    state.title = '';
    state.running = false;
    const ui = getUI();
    if (ui) {
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }
    boot();
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute(handleRouteChange);
  }
  if (typeof WIN.addEventListener === 'function') {
    WIN.addEventListener('hashchange', () => handleRouteChange(WIN.location.href));
  }
  boot();
})();
