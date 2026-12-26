// ==UserScript==
// @name         LINE Manga Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://manga.line.me/favicon.ico
// @description  Tải manga & Webtoon trên LINE マンガ (manga.line.me). Hỗ trợ cả Webtoon (Zero-Copy) và manga ngang Base-35.
// @author       anonymous & AI
// @match        https://manga.line.me/book/viewer*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      manga.line.me
// @connect      cdn-manga-static-file-origin.ldf-static.net
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LineMangaDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LineMangaDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/LineMangaTools.js
// ==/UserScript==

(function lineMangaUniversalDownloader() {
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
    lastId: '',
    bootSeq: 0
  };

  function getTools() {
    return WIN.LineMangaTools || globalThis.LineMangaTools;
  }

  function getBookId(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, 'https://manga.line.me');
      if (!u.pathname.includes('/book/viewer')) return null;
      return u.searchParams.get('id') || null;
    } catch (e) {
      return null;
    }
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'linemanga-dl',
        title: 'LINE マンガ',
        engine: 'WEBTOON / BASE-35',
        themeColor: '#00b900',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#00b900',
        btnColor: '#ffffff',
        tabBg: '#00b900',
        tabColor: '#ffffff',
        topOffset: '56px',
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

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const Tools = getTools();
    const bookId = getBookId();
    if (!bookId) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID sách.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.bookData;
      if (!data || data.bookId !== bookId || !data.pages?.length) {
        const parsed = await Tools.loadViewerPages(WIN.location.href);
        data = {
          bookId,
          title: Tools.cleanLineTitle(DOC.title, bookId),
          isPortal: parsed.isPortal,
          pages: parsed.pages
        };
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

      zip.addFile(`${bookId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        if (!pageObj.scrambled) {
          const ext = Utils.detectExt(rawBuffer);
          return {
            fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`,
            data: new Uint8Array(rawBuffer)
          };
        }

        const mime = Utils.detectMimeType(rawBuffer);
        const img = await Utils.loadImage(rawBuffer, mime);
        const canvas = DOC.createElement('canvas');
        Tools.descrambleToCanvas(img, pageObj, canvas);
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
      console.error('[linemanga-dl] Download error:', err);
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

    const bookId = getBookId();
    if (!bookId) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastId = bookId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const parsed = await Tools.loadViewerPages(WIN.location.href);
      if (runId !== state.bootSeq) return;
      state.bookData = {
        bookId,
        title: Tools.cleanLineTitle(DOC.title, bookId),
        isPortal: parsed.isPortal,
        pages: parsed.pages
      };
      if (ui) {
        ui.updateProgress({ completed: 0, total: parsed.pages.length, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[linemanga-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const currentId = getBookId(newUrl);
      if (!currentId) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.bookData = null;
        state.lastId = '';
        state.running = false;
        return;
      }
      if (state.lastId && state.lastId === currentId) return;
      state.lastId = currentId;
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
