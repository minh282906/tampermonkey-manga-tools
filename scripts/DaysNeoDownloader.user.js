// ==UserScript==
// @name         DAYS NEO Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://img.daysneo.com/shared/images/favicon.ico
// @description  Tải manga trên DAYS NEO / デイズネオ (daysneo.com).
// @author       anonymous & AI
// @match        https://daysneo.com/works/*/episode/*
// @match        https://daysneo.com/sp/works/*/episode/*
// @match        https://www.daysneo.com/works/*/episode/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      daysneo.com
// @connect      img.daysneo.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DaysNeoDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DaysNeoDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function daysNeoUniversalDownloader() {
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
        storagePrefix: 'daysneo-dl',
        title: 'DAYS NEO',
        engine: 'KODANSHA',
        themeColor: '#ffe400',
        themeBg: '#18181b',
        titleColor: '#ffe400',
        btnBg: '#ffe400',
        btnColor: '#18181b',
        tabBg: '#ffe400',
        tabColor: '#18181b',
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

  function getEpisodeId(urlStr) {
    try {
      const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
      const m = pathname.match(/\/episode\/([a-zA-Z0-9_-]+)/i);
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

  function collectUrls() {
    const byPage = new Map();
    const scripts = DOC.querySelectorAll ? DOC.querySelectorAll('script:not([src])') : (DOC.scripts || []);
    const pageRe = /#page_'\s*\+\s*(\d+)\)\.attr\(\s*["']src["']\s*,\s*["']([^"']+)["']\s*\)/g;

    for (const s of scripts) {
      const code = s.textContent || '';
      if (!code.includes('#page_')) continue;
      for (const m of code.matchAll(pageRe)) {
        const idx = parseInt(m[1], 10);
        const url = new URL(m[2].trim(), WIN.location.href).href;
        if (!Number.isNaN(idx) && !byPage.has(idx)) {
          byPage.set(idx, url);
        }
      }
    }

    if (byPage.size > 0) {
      return [...byPage.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, url], idx) => ({ pageNo: idx + 1, url }));
    }

    const seen = new Set();
    const pages = [];
    const imgs = DOC.querySelectorAll ? DOC.querySelectorAll('img.lazy[src*="/work/p_"], img[data-original*="/work/p_"], img[src*="/work/p_"]') : [];
    for (const img of imgs) {
      const raw = img.getAttribute?.('data-original') || img.getAttribute?.('src') || '';
      if (!raw || raw.startsWith('data:')) continue;
      const url = new URL(raw.trim(), WIN.location.href).href;
      if (seen.has(url)) continue;
      seen.add(url);
      pages.push({ pageNo: pages.length + 1, url });
    }
    return pages;
  }

  async function waitForPages(timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const pages = collectUrls();
      if (pages.length > 0) {
        if (DOC.readyState === 'loading') await sleep(200);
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

  function resolveTitle(episodeId) {
    const h1Link = DOC.querySelector?.('#header h1 a');
    const h1Text = cleanString(h1Link?.textContent || '');
    if (h1Text) {
      const parentText = cleanString(h1Link.parentElement?.parentElement?.textContent || '');
      const mEp = parentText.match(/｜\s*([^\[｜]+)/);
      const ep = cleanString(mEp?.[1] || '');
      if (ep && ep !== h1Text) return `${h1Text} - ${ep}`;
      return h1Text;
    }

    const raw = (DOC.title || '')
      .replace(/\s*[|｜]\s*DAYS\s*NEO.*$/i, '')
      .trim();
    const m = raw.match(/^(.*?)[\s\u3000]+((?:第\s*)?[0-9０-９一二三四五六七八九十百千万]+\s*(?:話|巻|章|部).*|#\s*[0-9０-９]+.*)$/i);
    if (m && m[1] && m[2]) {
      return `${cleanString(m[1])} - ${cleanString(m[2])}`;
    }
    return cleanString(raw) || `DaysNeo_${episodeId}`;
  }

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

      let data = state.chapterData;
      if (!data || data.episodeId !== episodeId || !data.pages?.length) {
        const pages = await waitForPages();
        data = { episodeId, title: resolveTitle(episodeId), pages };
        state.chapterData = data;
      }

      if (!data.pages?.length) throw new Error('Không tìm thấy danh sách trang.');

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${episodeId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: 'https://daysneo.com/' });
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
      console.error('[daysneo-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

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

    state.lastId = episodeId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const pages = await waitForPages();
      if (runId !== state.bootSeq) return;
      if (!pages.length) throw new Error('Không tìm thấy ảnh truyện trên trang.');

      const data = { episodeId, title: resolveTitle(episodeId), pages };
      state.chapterData = data;

      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const firstBuffer = await Utils.fetchBuffer(pages[0].url, { Referer: 'https://daysneo.com/' });
      if (runId !== state.bootSeq) return;

      const realExt = Utils.detectExt(firstBuffer);
      if (!realExt) throw new Error('Không thể nhận diện Magic Bytes của ảnh đầu tiên.');

      if (ui) {
        ui.updateProgress({ completed: 0, total: pages.length, status: 'Sẵn sàng.', format: realExt });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[daysneo-dl] Boot error:', err);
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
