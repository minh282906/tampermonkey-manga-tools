// ==UserScript==
// @name         Ameba Manga Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://dokusho-ojikan.jp/favicon.ico
// @description  Tải manga & giải mã LCG 96×128px trên Amebaマンガ (dokusho-ojikan.jp). Hỗ trợ cả bản full và bản đọc thử (試し読み).
// @author       anonymous & AI
// @match        https://dokusho-ojikan.jp/reader/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      api.dokusho-ojikan.jp
// @connect      ebook.dokusho-ojikan.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/AmebaMangaDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/AmebaMangaDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/AmebaMangaTools.js
// ==/UserScript==

(function amebaMangaUniversalDownloader() {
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
    lastCid: '',
    bootSeq: 0,
    observerInstalled: false
  };

  function getTools() {
    return WIN.AmebaMangaTools || globalThis.AmebaMangaTools;
  }

  function ensureUIPresence() {
    if (state.ui?.panel && DOC.body && getTools()?.getCid() && !DOC.body.contains(state.ui.panel)) {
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
        storagePrefix: 'ameba-dl',
        title: 'Amebaマンガ',
        engine: 'LCG 96x128',
        themeColor: '#2d8c3c',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#2d8c3c',
        btnColor: '#ffffff',
        tabBg: '#2d8c3c',
        tabColor: '#ffffff',
        topOffset: '68px',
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
      .replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版|立ち読み版|試し読み))[^】]*】/gi, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(entry) {
    const raw = String(entry?.result?.bookData?.title || '').trim();
    const cleaned = cleanString(raw);
    const hasSampleTag = /立ち読み|試し読み/.test(raw);
    if (cleaned) {
      if ((entry.isSample || hasSampleTag) && !/立ち読み|試し読み/.test(cleaned)) {
        return `${cleaned} (試し読み)`;
      }
      return cleaned;
    }
    const base = `AmebaManga_${entry?.cid || 'book'}`;
    return entry?.isSample ? `${base} (試し読み)` : base;
  }

  async function loadBookData(cid) {
    const Tools = getTools();
    if (!Tools) throw new Error('Thiếu module AmebaMangaTools.');
    const entry = await Tools.fetchBookInfo(cid);
    const pages = await Tools.buildPageList(entry.result);
    if (!pages.length) throw new Error('Không tìm thấy danh sách trang ảnh.');
    const title = resolveTitle(entry);
    return { cid, title, isSample: entry.isSample, pages };
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const Tools = getTools();
    const cid = Tools?.getCid();
    if (!cid) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID sách (cid).' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.bookData;
      if (!data || data.cid !== cid || !data.pages?.length) {
        data = await loadBookData(cid);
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

      zip.addFile(`${cid}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        if (!pageObj.key) {
          const ext = Utils.detectExt(rawBuffer);
          return {
            fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`,
            data: new Uint8Array(rawBuffer)
          };
        }

        const mime = Utils.detectMimeType(rawBuffer);
        const img = await Utils.loadImage(rawBuffer, mime);
        const canvas = DOC.createElement('canvas');
        Tools.descrambleToCanvas(img, pageObj.key, canvas, Tools.BLOCK_WIDTH, Tools.BLOCK_HEIGHT);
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
      console.error('[ameba-dl] Download error:', err);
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

    const cid = Tools?.getCid();
    if (!cid) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastCid = cid;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const data = await loadBookData(cid);
      if (runId !== state.bootSeq) return;
      state.bookData = data;
      if (ui) {
        ui.updateProgress({ completed: 0, total: data.pages.length, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[ameba-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const Tools = getTools();
      const currentCid = Tools?.getCid(newUrl);
      if (!currentCid) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.bookData = null;
        state.lastCid = '';
        state.running = false;
        return;
      }
      if (state.lastCid && state.lastCid === currentCid) return;
      state.lastCid = currentCid;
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
