// ==UserScript==
// @name         Manga-5 Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://cdn.manga-5.com/contents/img/favicon.ico
// @description  Tải manga trên マンガ5 / Manga-5 (manga-5.com).
// @author       anonymous & AI
// @match        https://manga-5.com/viewer.html*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      manga-5.com
// @connect      cdn.manga-5.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/Manga5Downloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/Manga5Downloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function manga5UniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 6
  };

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  let capturedContentUrl = '';
  const state = {
    running: false,
    chapterData: null,
    ui: null,
    lastId: '',
    bootSeq: 0
  };

  function captureUrl(u) {
    const s = String(u || '');
    if (s.includes('cdn.manga-5.com') && s.includes('/content.json')) {
      capturedContentUrl = s;
    }
  }

  const origFetch = typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null;
  if (origFetch) {
    WIN.fetch = function(...args) {
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        captureUrl(reqUrl);
      } catch (e) {}
      return origFetch.apply(WIN, args);
    };
  }

  const origXhrOpen = WIN.XMLHttpRequest?.prototype?.open;
  if (origXhrOpen) {
    WIN.XMLHttpRequest.prototype.open = function(method, url) {
      try { captureUrl(url); } catch (e) {}
      return origXhrOpen.apply(this, arguments);
    };
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'manga5-dl',
        title: 'マンガ5',
        engine: 'LEVEL-5',
        themeColor: '#F7990E',
        themeBg: '#18181b',
        titleColor: '#F7990E',
        btnBg: '#F7990E',
        btnColor: '#18181b',
        tabBg: '#F7990E',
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
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.3px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;visibility:hidden;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  // Giữ panel không bị mất/chớp khi React mount trực tiếp vào document.body và xóa node cũ
  let observedBody = null;
  const uiObserver = typeof MutationObserver === 'function'
    ? new MutationObserver(() => ensureUIPresence())
    : null;
  if (uiObserver && DOC.documentElement) {
    uiObserver.observe(DOC.documentElement, { childList: true, subtree: false });
  }

  function ensureUIPresence() {
    if (!isViewerUrl()) {
      if (state.ui?.panel) state.ui.panel.style.display = 'none';
      return;
    }
    const ui = getUI();
    if (ui?.panel && DOC.body) {
      ui.panel.style.display = 'block';
      if (typeof DOC.body.contains === 'function' && !DOC.body.contains(ui.panel)) {
        DOC.body.appendChild(ui.panel);
      }
      if (uiObserver && DOC.body !== observedBody) {
        observedBody = DOC.body;
        uiObserver.observe(DOC.body, { childList: true });
      }
    }
  }

  function getItemId(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      return u.searchParams.get('item') || u.searchParams.get('series') || null;
    } catch (e) {
      return null;
    }
  }

  function isViewerUrl(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      return /^\/viewer\.html$/i.test(u.pathname);
    } catch (e) {
      return false;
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

  function parseBaseFromUrl(rawUrl, marker) {
    try {
      const u = new URL(rawUrl, WIN.location.href);
      const idx = u.pathname.indexOf(marker);
      if (idx < 0) return null;
      return {
        base: `${u.origin}${u.pathname.slice(0, idx + 1)}`,
        query: u.search
      };
    } catch (e) {
      return null;
    }
  }

  function readChapterBase() {
    if (capturedContentUrl) {
      const info = parseBaseFromUrl(capturedContentUrl, '/content.json');
      if (info) return info;
    }
    const img = DOC.querySelector?.('.book .page img[src*="/picture/"][src*="Signature="]');
    if (img) {
      const src = img.getAttribute?.('src') || img.src || '';
      return parseBaseFromUrl(src, '/picture/');
    }
    return null;
  }

  async function waitForChapterBase(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const info = readChapterBase();
      if (info) return info;
      await sleep(200);
    }
    return readChapterBase();
  }

  function pagesFromContent(data) {
    const seen = new Set();
    const out = [];
    (function walk(node) {
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (node && typeof node === 'object') {
        if (Array.isArray(node.effectTargetImgs)) {
          for (const p of node.effectTargetImgs) {
            if (typeof p === 'string' && p && !seen.has(p)) {
              seen.add(p);
              out.push(p);
            }
          }
        }
      }
    })(data);
    return out;
  }

  function pagesFromDom() {
    const seen = new Set();
    const out = [];
    const imgs = DOC.querySelectorAll ? DOC.querySelectorAll('.book .page img[src*="/picture/"][src*="Signature="]') : [];
    for (const img of imgs) {
      const src = img.getAttribute?.('src') || img.src || '';
      const m = src.match(/\/picture\/[^/?#]+/);
      if (m && !seen.has(m[0])) {
        seen.add(m[0]);
        out.push(m[0].slice(1));
      }
    }
    return out;
  }

  function resolveTitle(itemId) {
    const raw = (DOC.title || '')
      .replace(/\s*[-－–]\s*マンガ5.*$/i, '')
      .trim();
    const parts = raw.split(/\s+[-－–]\s+/).map(cleanString).filter(Boolean);
    if (parts.length >= 2) {
      const ep = parts[0];
      const series = parts.slice(1).join(' - ');
      return `${series} - ${ep}`;
    }
    return cleanString(parts[0]) || `Manga5_${itemId}`;
  }

  async function resolveChapterData(itemId) {
    const info = await waitForChapterBase();
    if (!info) throw new Error('Không bắt được đường dẫn ảnh Manga-5 (phiên có thể đã hết hạn).');

    let relPaths = [];
    try {
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const buf = await Utils.fetchBuffer(`${info.base}content.json${info.query}`, { Referer: 'https://manga-5.com/' });
      const json = JSON.parse(new TextDecoder().decode(buf));
      relPaths = pagesFromContent(json);
    } catch (e) {}

    if (!relPaths.length) {
      relPaths = pagesFromDom();
    }
    if (!relPaths.length) throw new Error('Danh sách trang rỗng.');

    const pages = relPaths.map((p, idx) => ({
      pageNo: idx + 1,
      url: `${info.base}${p.replace(/^\//, '')}${info.query}`
    }));

    return { itemId, title: resolveTitle(itemId), pages };
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const itemId = getItemId() || 'Manga5';

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.chapterData;
      if (!data || data.itemId !== itemId || !data.pages?.length) {
        data = await resolveChapterData(itemId);
        state.chapterData = data;
      }

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${itemId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: 'https://manga-5.com/' });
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
      console.error('[manga5-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    if (!isViewerUrl()) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    const itemId = getItemId() || 'Manga5';
    state.lastId = itemId;
    ensureUIPresence();
    if (ui?.panel) {
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const data = await resolveChapterData(itemId);
      if (runId !== state.bootSeq) return;
      state.chapterData = data;

      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const firstBuffer = await Utils.fetchBuffer(data.pages[0].url, { Referer: 'https://manga-5.com/' });
      if (runId !== state.bootSeq) return;

      const realExt = Utils.detectExt(firstBuffer);
      if (!realExt) throw new Error('Không thể nhận diện Magic Bytes của ảnh đầu tiên.');

      if (ui) {
        ensureUIPresence();
        ui.updateProgress({ completed: 0, total: data.pages.length, status: 'Sẵn sàng.', format: realExt });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[manga5-dl] Boot error:', err);
      if (ui) {
        ensureUIPresence();
        ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      if (!isViewerUrl(newUrl)) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.chapterData = null;
        state.lastId = '';
        state.running = false;
        return;
      }
      const currentId = getItemId(newUrl) || '';
      if (state.lastId && state.lastId === currentId) return;
      state.lastId = currentId;
      capturedContentUrl = '';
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
