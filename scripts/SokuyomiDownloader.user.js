// ==UserScript==
// @name         Sokuyomi Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://sokuyomi.jp/favicon.ico
// @description  Tải manga & giải mã chuyển vị 4×4 trên ソク読み (sokuyomi.jp). Hỗ trợ cả tập (volume) và chương (chapter).
// @author       anonymous & AI
// @match        https://sokuyomi.jp/viewer/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      api.sokuyomi.jp
// @connect      cdn.sokuyomi.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SokuyomiDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SokuyomiDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/SokuyomiTools.js
// ==/UserScript==

(function sokuyomiUniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 6
  };

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    bookData: null,
    ui: null,
    lastSlug: '',
    bootSeq: 0,
    observerInstalled: false
  };

  function getTools() {
    return WIN.SokuyomiTools || globalThis.SokuyomiTools;
  }

  function ensureUIPresence() {
    if (state.ui?.panel && DOC.body && !DOC.body.contains(state.ui.panel)) {
      DOC.body.appendChild(state.ui.panel);
    }
  }

  function installHydrationGuard() {
    if (state.observerInstalled || typeof MutationObserver !== 'function') return;
    state.observerInstalled = true;
    const obs = new MutationObserver(() => ensureUIPresence());
    if (DOC.documentElement) obs.observe(DOC.documentElement, { childList: true, subtree: true });
    else if (DOC.body) obs.observe(DOC.body, { childList: true });
  }

  function getUI() {
    if (state.ui) {
      ensureUIPresence();
      return state.ui;
    }
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'sokuyomi-dl',
        title: 'ソク読み',
        engine: 'TRANSPOSE 4x4',
        themeColor: '#ff6600',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#ff6600',
        btnColor: '#ffffff',
        tabBg: '#ff6600',
        tabColor: '#ffffff',
        topOffset: '64px',
        onDownload: startDownload
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);
      installHydrationGuard();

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
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(data) {
    const series = String(data?.seriesTitle || '').trim();
    const item = String(data?.itemTitle || '').trim().replace(/\s*\/\s*/g, ' - ');
    if (series && item) {
      if (item.startsWith(series)) return cleanString(item);
      return cleanString(`${series} - ${item}`);
    }
    return cleanString(item || series) || `Sokuyomi_${data?.slug || 'book'}`;
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const Tools = getTools();
    const info = Tools?.parseViewerUrl();
    if (!info) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được slug.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.bookData;
      if (!data || data.slug !== info.slug || !data.pages?.length) {
        data = await Tools.fetchViewerData(info.type, info.slug);
        data.title = resolveTitle(data);
        state.bookData = data;
      }

      const totalPages = data.pages.length;
      const isJpg = Boolean(ui?.jpgInput?.checked);
      const outExt = isJpg ? 'jpg' : 'png';
      const outMime = isJpg ? 'image/jpeg' : 'image/png';
      const outQuality = isJpg ? 1.0 : undefined;

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${info.slug}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        const mime = Utils.detectMimeType(rawBuffer);
        const img = await Utils.loadImage(rawBuffer, mime);
        const canvas = DOC.createElement('canvas');
        Tools.descrambleToCanvas(img, canvas, Tools.GRID);
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob thất bại'))), outMime, outQuality);
        });
        return {
          fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${outExt}`,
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
      console.error('[sokuyomi-dl] Download error:', err);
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

    const info = Tools?.parseViewerUrl();
    if (!info) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastSlug = info.slug;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const data = await Tools.fetchViewerData(info.type, info.slug);
      if (runId !== state.bootSeq) return;
      data.title = resolveTitle(data);
      state.bookData = data;
      if (ui) {
        ui.updateProgress({ completed: 0, total: data.pages.length, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[sokuyomi-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const Tools = getTools();
      const info = Tools?.parseViewerUrl(newUrl);
      if (!info) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.bookData = null;
        state.lastSlug = '';
        state.running = false;
        return;
      }
      if (state.lastSlug && state.lastSlug === info.slug) return;
      state.lastSlug = info.slug;
      state.bookData = null;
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
