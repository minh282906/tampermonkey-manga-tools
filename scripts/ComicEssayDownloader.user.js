// ==UserScript==
// @name         Comic Essay Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://www.comic-essay.com/themes/comic-essay/dest/images/favicon.ico
// @description  Tải manga trên コミックエッセイ劇場 (comic-essay.com).
// @author       anonymous & AI
// @match        https://www.comic-essay.com/read/*
// @match        https://comic-essay.com/read/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      www.comic-essay.com
// @connect      comic-essay.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ComicEssayDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ComicEssayDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function comicEssayUniversalDownloader() {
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
    chapterData: null,
    ui: null,
    lastId: '',
    bootSeq: 0
  };

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'comic-essay-dl',
        title: 'コミックエッセイ劇場',
        engine: 'KADOKAWA',
        themeColor: '#FF9102',
        themeBg: '#ffffff',
        titleColor: '#FF9102',
        btnBg: '#FF9102',
        btnColor: '#ffffff',
        tabBg: '#FF9102',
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
            <div style="all:initial;display:block;font:800 12px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.2px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;visibility:hidden;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  function getEntryId(urlStr) {
    try {
      const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
      const m = pathname.match(/^\/read\/([^/?#]+\/[^/?#]+)/i);
      if (m) return m[1].replace(/\.html?$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
      return null;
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

  function collectUrls() {
    const seen = new Set();
    const pages = [];
    const imgs = DOC.querySelectorAll ? DOC.querySelectorAll('.episode-detail .episode-comic__image img') : [];
    for (const img of imgs) {
      const raw = img.getAttribute?.('src') || img.getAttribute?.('data-src') || '';
      if (!raw || raw.startsWith('data:')) continue;
      const absUrl = new URL(raw.trim(), WIN.location.href).href;
      if (seen.has(absUrl)) continue;
      seen.add(absUrl);
      pages.push({ pageNo: pages.length + 1, url: absUrl });
    }
    return pages;
  }

  async function waitForPages(timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const pages = collectUrls();
      if (pages.length > 0) {
        if (DOC.readyState === 'loading') await sleep(300);
        return collectUrls();
      }
      if (DOC.readyState !== 'loading') {
        await sleep(300);
        return collectUrls();
      }
      await sleep(200);
    }
    return collectUrls();
  }

  function resolveTitle(entryId) {
    const detail = DOC.querySelector?.('.episode-detail');
    const txt = (sel) => cleanString(detail?.querySelector?.(sel)?.textContent || '');

    const series = txt('.episode-detail__title');
    const ep = [txt('.episode-detail__episode-num'), txt('.episode-detail__episode-ttl')].filter(Boolean).join(' ');
    if (series && ep) return `${series} - ${ep}`;
    if (series || ep) return series || ep;

    const parts = (DOC.title || '').split(/\s*[|｜]\s*/).map(cleanString).filter(Boolean);
    if (parts.length >= 2) return `${parts[1]} - ${parts[0]}`;
    return cleanString(parts[0]) || `ComicEssay_${entryId}`;
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const entryId = getEntryId();
    if (!entryId) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID chương.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.chapterData;
      if (!data || data.entryId !== entryId || !data.pages?.length) {
        const pages = await waitForPages();
        data = { entryId, title: resolveTitle(entryId), pages };
        state.chapterData = data;
      }

      if (!data.pages?.length) throw new Error('Không tìm thấy danh sách trang.');

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${entryId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        const ext = Utils.detectExt(rawBuffer);
        if (!ext) throw new Error(`Không nhận diện được định dạng trang ${pageObj.pageNo}`);
        return {
          fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`,
          data: new Uint8Array(rawBuffer)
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
      console.error('[comic-essay-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    const entryId = getEntryId();
    if (!entryId) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastId = entryId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const pages = await waitForPages();
      if (runId !== state.bootSeq) return;
      if (!pages.length) throw new Error('Không tìm thấy ảnh truyện trên trang.');

      const data = { entryId, title: resolveTitle(entryId), pages };
      state.chapterData = data;

      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const firstBuffer = await Utils.fetchBuffer(pages[0].url, { Referer: WIN.location.href });
      if (runId !== state.bootSeq) return;

      const realExt = Utils.detectExt(firstBuffer);
      if (!realExt) throw new Error('Không thể nhận diện Magic Bytes của ảnh đầu tiên.');

      if (ui) {
        ui.updateProgress({ completed: 0, total: pages.length, status: 'Sẵn sàng.', format: realExt });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[comic-essay-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const currentId = getEntryId(newUrl);
      if (!currentId) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.chapterData = null;
        state.lastId = '';
        state.running = false;
        return;
      }
      if (state.lastId && state.lastId === currentId) return;
      state.lastId = currentId;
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
