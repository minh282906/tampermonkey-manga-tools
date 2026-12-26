// ==UserScript==
// @name         FOD Fuji Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://manga.fod.fujitv.co.jp/favicon.ico
// @description  Tải manga & giải mã LCG 96×128px trên FOD (manga.fod.fujitv.co.jp), dùng chung AmebaMangaTools.
// @author       anonymous & AI
// @match        https://manga.fod.fujitv.co.jp/viewer/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      manga.fod.fujitv.co.jp
// @connect      *.manga.fod.fujitv.co.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/FodFujiDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/FodFujiDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/AmebaMangaTools.js
// ==/UserScript==

(function fodFujiUniversalDownloader() {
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
    lastKey: '',
    bootSeq: 0
  };

  function getTools() {
    return WIN.AmebaMangaTools || globalThis.AmebaMangaTools;
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'fod-dl',
        title: 'FOD',
        engine: 'LCG 96x128',
        themeColor: '#e6002d',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#e6002d',
        btnColor: '#ffffff',
        tabBg: '#e6002d',
        tabColor: '#ffffff',
        topOffset: '68px',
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

  function parseViewerIds(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, 'https://manga.fod.fujitv.co.jp');
      const m = u.pathname.match(/\/viewer\/([^/?#]+)\/([^/?#]+)/i);
      return m ? { bookId: m[1], episodeId: m[2] } : null;
    } catch (e) {
      return null;
    }
  }

  function buildFodBase(guardianServer, s3Key) {
    // Giữ nguyên double-slash // khớp với CloudFront-Policy Resource để không bị 403 AccessDenied
    const g = String(guardianServer || '').replace(/\\\//g, '/');
    const s = String(s3Key || '').replace(/\\\//g, '//');
    return `${g}/${s}`;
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

  async function loadBookData(bookId, episodeId) {
    const res = await WIN.fetch(
      `https://manga.fod.fujitv.co.jp/web/books/licenceKey?book_id=${encodeURIComponent(bookId)}&episode_id=${encodeURIComponent(episodeId)}`,
      { credentials: 'include', headers: { 'Zk-Web-Version': '1.3.5' } }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} khi gọi licenceKey.`);
    const json = await res.json();
    if (!json?.book_data || !json?.GUARDIAN_SERVER) {
      throw new Error('Không lấy được dữ liệu sách (cần đăng nhập hoặc mua).');
    }

    const base = buildFodBase(json.GUARDIAN_SERVER, json.book_data.s3_key);
    const qs = json.ADDITIONAL_QUERY_STRING ? `?${String(json.ADDITIONAL_QUERY_STRING).replace(/^\?/, '')}` : '';
    const keys = json.pages_data?.keys;

    let pages;
    if (!json.book_data.imaged_reflow) {
      const arr = Array.isArray(keys) ? keys : [];
      pages = arr.map((key, i) => ({ pageNo: i + 1, key: key || '', url: `${base}${i + 1}.jpg${qs}` }));
    } else {
      const br = await WIN.fetch(`${base}book.json${qs}`, { credentials: 'include' });
      if (!br.ok) throw new Error(`HTTP ${br.status} khi tải book.json.`);
      const bj = await br.json();
      const profiles = bj?.reflowData?.profiles || [];
      const profile = profiles.find(p => p.id === 'mincho_medium') || profiles[0];
      const key = keys?.[profile.id] || '';
      const count = Number(profile?.bookInfo?.page_count || 0);
      pages = Array.from({ length: count }, (_, i) => ({ pageNo: i + 1, key, url: `${base}${profile.id}/${i + 1}.jpg${qs}` }));
    }

    if (!pages.length) throw new Error('Không tìm thấy danh sách trang ảnh.');
    const title = cleanString(json.book_data.title || '') || `FOD_${episodeId}`;
    return { bookId, episodeId, title, pages };
  }

  async function fetchImageBytes(url, Utils) {
    try {
      const r = await WIN.fetch(url, { credentials: 'include' });
      if (r.ok) return await r.arrayBuffer();
    } catch (e) {}
    return Utils.fetchBuffer(url, { Referer: WIN.location.href });
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const ids = parseViewerIds();
    if (!ids) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được book_id / episode_id.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.bookData;
      if (!data || data.bookId !== ids.bookId || data.episodeId !== ids.episodeId || !data.pages?.length) {
        data = await loadBookData(ids.bookId, ids.episodeId);
        state.bookData = data;
      }

      const totalPages = data.pages.length;
      const isJpg = Boolean(ui?.jpgInput?.checked);
      const outExt = isJpg ? 'jpg' : 'png';
      const outMime = isJpg ? 'image/jpeg' : 'image/png';
      const outQuality = isJpg ? 1.0 : undefined;

      const Tools = getTools();
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${ids.episodeId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await fetchImageBytes(pageObj.url, Utils);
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
      console.error('[fod-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    const ids = parseViewerIds();
    if (!ids) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastKey = `${ids.bookId}/${ids.episodeId}`;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const data = await loadBookData(ids.bookId, ids.episodeId);
      if (runId !== state.bootSeq) return;
      state.bookData = data;
      if (ui) {
        ui.updateProgress({ completed: 0, total: data.pages.length, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[fod-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const ids = parseViewerIds(newUrl);
      if (!ids) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.bookData = null;
        state.lastKey = '';
        state.running = false;
        return;
      }
      const key = `${ids.bookId}/${ids.episodeId}`;
      if (state.lastKey && state.lastKey === key) return;
      state.lastKey = key;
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
