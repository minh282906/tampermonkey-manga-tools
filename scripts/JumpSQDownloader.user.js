// ==UserScript==
// @name         Jump SQ Free Reader Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://jumpsq.shueisha.co.jp/favicon.ico
// @description  Tải manga đọc thử FlippingBook HTML5 bản gốc tối đa trên ジャンプSQ. (jumpsq.shueisha.co.jp/free/*).
// @author       anonymous & AI
// @match        https://jumpsq.shueisha.co.jp/free/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      jumpsq.shueisha.co.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/JumpSQDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/JumpSQDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function jumpSqUniversalDownloader() {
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
    lastBaseUrl: '',
    bootSeq: 0
  };

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'jumpsq-dl',
        title: 'ジャンプSQ.',
        engine: 'DIRECT CDN',
        themeColor: '#e60012',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#e60012',
        btnColor: '#ffffff',
        tabBg: '#e60012',
        tabColor: '#ffffff',
        topOffset: '45px',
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

  function getBaseUrl(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      let path = u.pathname.replace(/\/index\.html$/i, '/');
      if (!path.endsWith('/')) path += '/';
      return `${u.origin}${path}`;
    } catch (e) {
      return '';
    }
  }

  function getSlug(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      const segs = u.pathname.split('/').filter(Boolean);
      const readIdx = segs.lastIndexOf('read');
      if (readIdx > 0) return segs[readIdx - 1];
      return WIN.FBInit?.GUID || segs.at(-1) || 'jumpsq';
    } catch (e) {
      return WIN.FBInit?.GUID || 'jumpsq';
    }
  }

  function cleanTitle(raw) {
    if (!raw) return '';
    return String(raw)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/^『([^』]+)』/, '$1')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(slug) {
    const raw = WIN.FBInit?.TITLE || WIN.PUBLICATION_NAME || DOC.title || '';
    return cleanTitle(raw) || `JumpSQ_${slug}`;
  }

  async function fetchPagerJson(baseUrl) {
    const guid = WIN.FBInit?.GUID || '';
    const qs = guid ? `?uni=${encodeURIComponent(guid)}` : '';
    const pagerUrl = `${baseUrl}files/assets/pager.js${qs}`;

    if (typeof WIN.fetch === 'function') {
      try {
        const res = await WIN.fetch(pagerUrl, { credentials: 'include' });
        if (!res.ok) return null;
        const ct = res.headers?.get?.('content-type') || '';
        const txt = await res.text();
        if (ct.includes('text/html') || txt.trimStart().startsWith('<')) return null;
        return JSON.parse(txt);
      } catch (e) {}
    }

    const Utils = window.MangaUtils || globalThis.MangaUtils;
    if (Utils?.fetchBuffer) {
      try {
        const buf = await Utils.fetchBuffer(pagerUrl, { Referer: WIN.location.href });
        const txt = new TextDecoder('utf-8').decode(new Uint8Array(buf));
        if (txt.trimStart().startsWith('<')) return null;
        return JSON.parse(txt);
      } catch (e) {}
    }

    return null;
  }

  function buildPageList(baseUrl, pager) {
    const guid = WIN.FBInit?.GUID || '';
    const qs = guid ? `?uni=${encodeURIComponent(guid)}` : '';
    const defaults = pager?.pages?.defaults || {};
    const structure = Array.isArray(pager?.pages?.structure) ? pager.pages.structure : [];
    if (!structure.length) return [];

    return structure.map((pKey, idx) => {
      const pageNo = idx + 1;
      const pCfg = pager.pages?.[pKey] || {};
      const level = Number(
        pCfg.substrateSizesReady ||
        pCfg.substrateSizes?.length ||
        defaults.substrateSizesReady ||
        defaults.substrateSizes?.length ||
        1
      );
      const fmt = String(pCfg.substrateFormat || defaults.substrateFormat || 'jpg').toLowerCase();
      const padded = String(pageNo).padStart(4, '0');
      return {
        pageNo,
        level,
        url: `${baseUrl}files/assets/common/page-html5-substrates/page${padded}_${level}.${fmt}${qs}`
      };
    });
  }

  async function loadBookData() {
    const baseUrl = getBaseUrl();
    if (!baseUrl) return null;
    const pager = await fetchPagerJson(baseUrl);
    if (!pager) return null;
    const pages = buildPageList(baseUrl, pager);
    if (!pages.length) return null;
    const slug = getSlug();
    const title = resolveTitle(slug);
    return { baseUrl, slug, title, pages };
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.bookData;
      const currentBase = getBaseUrl();
      if (!data || data.baseUrl !== currentBase || !data.pages?.length) {
        data = await loadBookData();
        state.bookData = data;
      }
      if (!data?.pages?.length) {
        throw new Error('Không tìm thấy dữ liệu trang đọc (pager.js).');
      }

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${data.slug}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      let firstExt = '';
      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        const ext = Utils.detectExt(rawBuffer);
        if (!firstExt && ext) firstExt = ext;
        return {
          fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`,
          data: new Uint8Array(rawBuffer)
        };
      });

      const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
        if (ui) ui.updateProgress({ completed, total, format: firstExt || undefined, status: 'Đang tải...' });
      });

      let savedCount = 0;
      for (const res of results) {
        if (res?.data) {
          zip.addFile(res.fileName, res.data);
          savedCount++;
        }
      }
      if (!savedCount) throw new Error('Không thể tải bất kỳ trang ảnh nào.');

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, format: firstExt || undefined, status: 'Đang đóng gói file ZIP...' });
      await sleep(50);

      zip.download(`${data.title}.zip`);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, format: firstExt || undefined, status: 'Hoàn tất.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || err) });
      console.error('[jumpsq-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;

    const baseUrl = getBaseUrl();
    state.lastBaseUrl = baseUrl;

    const data = await loadBookData();
    if (runId !== state.bootSeq) return;

    if (!data) {
      if (state.ui?.panel) state.ui.panel.style.display = 'none';
      state.bookData = null;
      return;
    }

    const ui = getUI();
    state.bookData = data;
    if (ui?.panel) ui.panel.style.display = 'block';

    let probeExt = '';
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    try {
      const sampleBuf = await Utils.fetchBuffer(data.pages[0].url, { Referer: WIN.location.href });
      probeExt = Utils.detectExt(sampleBuf);
    } catch (e) {}
    if (runId !== state.bootSeq) return;

    if (ui) {
      ui.updateProgress({ completed: 0, total: data.pages.length, format: probeExt || undefined, status: 'Sẵn sàng.' });
      ui.setBusy(false);
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const nextBase = getBaseUrl(newUrl);
      if (state.lastBaseUrl && state.lastBaseUrl === nextBase) return;
      state.lastBaseUrl = nextBase;
      state.bookData = null;
      state.running = false;
      boot();
    });
  }
  boot();
})();
