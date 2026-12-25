// ==UserScript==
// @name         Denno Mavo Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://mavo.takekuma.jp/favicon.ico
// @description  Tải manga trên 電脳マヴォ / Denno Mavo (mavo.takekuma.jp).
// @author       anonymous & AI
// @match        https://mavo.takekuma.jp/viewer.php*
// @match        https://mavo.takekuma.jp/pcviewer.php*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      mavo.takekuma.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DennoMavoDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DennoMavoDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function dennoMavoUniversalDownloader() {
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
        storagePrefix: 'mavo-dl',
        title: '電脳マヴォ',
        engine: 'DENNO MAVO',
        themeColor: '#ff9900',
        themeBg: '#ece8c9',
        titleColor: '#b45309',
        btnBg: '#ff9900',
        btnColor: '#ffffff',
        tabBg: '#ff9900',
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
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.3px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;visibility:hidden;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  function getEpisodeId(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      if (!/\/(?:viewer|pcviewer)\.php$/i.test(u.pathname)) return null;
      return u.searchParams.get('id') || null;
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
    const imgs = DOC.querySelectorAll ? DOC.querySelectorAll('div.page img.img-responsive') : [];
    for (const img of imgs) {
      const cls = String(img.className || '');
      if (cls.includes('protector')) continue;
      const orig = img.getAttribute?.('data-original') || '';
      const src = img.getAttribute?.('src') || '';
      const raw = (orig && !orig.includes('blank.gif')) ? orig : src;
      if (!raw || raw.startsWith('data:') || raw.includes('blank.gif')) continue;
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

  function resolveTitle(episodeId) {
    let raw = DOC.querySelector?.('#manga > h1')?.textContent || '';
    if (!raw) {
      raw = (DOC.title || '').replace(/^電脳マヴォ[：:]\s*/i, '');
    }
    raw = raw.replace(/\s*[/／]\s*[^/／]+$/, '').trim();
    return cleanString(raw) || `DennoMavo_${episodeId}`;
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
      console.error('[mavo-dl] Download error:', err);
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
      console.error('[mavo-dl] Boot error:', err);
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
