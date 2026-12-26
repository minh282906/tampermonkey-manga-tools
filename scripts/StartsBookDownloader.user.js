// ==UserScript==
// @name         Starts Book Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://novema.jp/assets/1.0.996/img/apple-touch-icon.png
// @description  Tải truyện đọc thử sách in & tạp chí (/comic/*/book/*) trên Starts Publishing (Novema, No-Ichigo, Berry's Cafe).
// @author       anonymous & AI
// @match        https://novema.jp/comic/*/book/*
// @match        https://www.no-ichigo.jp/comic/*/book/*
// @match        https://no-ichigo.jp/comic/*/book/*
// @match        https://www.berrys-cafe.jp/comic/*/book/*
// @match        https://berrys-cafe.jp/comic/*/book/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      novema.jp
// @connect      *.novema.jp
// @connect      no-ichigo.jp
// @connect      *.no-ichigo.jp
// @connect      berrys-cafe.jp
// @connect      *.berrys-cafe.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/StartsBookDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/StartsBookDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function startsBookUniversalDownloader() {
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
    lastBookKey: '',
    bootSeq: 0
  };

  function resolveSiteTheme(urlStr) {
    const u = String(urlStr || WIN.location.href).toLowerCase();
    if (u.includes('no-ichigo.jp') || u.includes('/noicomi/')) {
      return { name: 'noicomi COMICS', color: '#FA8296', bg: '#ffffff', text: '#FA8296', engine: 'DIRECT CDN' };
    }
    if (u.includes('berrys-fantasy')) {
      return { name: "Berry's Fantasy", color: '#00C8D2', bg: '#ffffff', text: '#00C8D2', engine: 'DIRECT CDN' };
    }
    if (u.includes('berrys-cafe.jp') || u.includes('/comic-berrys/')) {
      return { name: "comic Berry's", color: '#FF99A8', bg: '#ffffff', text: '#FF99A8', engine: 'DIRECT CDN' };
    }
    if (u.includes('/comic-grast/')) {
      return { name: 'comic Grast', color: '#363232', bg: '#ffffff', text: '#363232', engine: 'DIRECT CDN' };
    }
    if (u.includes('/beluck/')) {
      return { name: 'BeLuck COMICS', color: '#F089B4', bg: '#ffffff', text: '#7ECDF5', engine: 'DIRECT CDN' };
    }
    if (u.includes('/ozcomics/')) {
      return { name: 'OZcomics', color: '#000000', bg: '#ffffff', text: '#000000', engine: 'DIRECT CDN' };
    }
    return { name: 'Novema!', color: '#2b2b2b', bg: '#ffffff', text: '#2b2b2b', engine: 'DIRECT CDN' };
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const theme = resolveSiteTheme();
      const uiConfig = {
        storagePrefix: 'starts-book-dl',
        title: theme.name,
        engine: theme.engine,
        themeColor: theme.color,
        themeBg: theme.bg,
        titleColor: theme.text,
        btnBg: theme.color,
        btnColor: '#ffffff',
        tabBg: theme.color,
        tabColor: '#ffffff',
        topOffset: '54px',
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

  function parseBookRoute(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      const m = u.pathname.match(/\/comic\/([^/]+)\/book\/(n?\d+)\/(n?\d+)/i);
      return m ? { label: m[1], bookId: m[2], epId: m[3] } : null;
    } catch (e) {
      return null;
    }
  }

  function cleanString(str) {
    if (!str) return '';
    return String(str)
      .replace(/\u00a0|&nbsp;/gi, ' ')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(route) {
    const h2Text = cleanString(DOC.querySelector?.('#content-comic h2')?.textContent || '');
    if (h2Text) {
      const m = h2Text.match(/^(.*?)\s*\[([^\]]+)\]\s*(.*)$/);
      if (m) {
        const series = cleanString(m[1]);
        const ep = cleanString(m[2]);
        const sub = cleanString(m[3]);
        if (series && ep && sub) return `${series} - ${ep} ${sub}`;
        if (series && ep) return `${series} - ${ep}`;
        return series || ep || sub;
      }
      return h2Text;
    }

    const fromDoc = cleanString(
      String(DOC.title || '')
        .replace(/\s*[|｜]\s*(?:ノベマ！|野いちご|ベリーズカフェ).*$/i, '')
        .replace(/\s*(?:作画|原作|著者|漫画|イラスト)[／/].*$/i, '')
    );
    return fromDoc || `StartsBook_${route.bookId}_${route.epId}`;
  }

  function findImgComicIdFromText(text) {
    const m = String(text || '').match(/\/img\/comic\/(\d+)\//i);
    return m ? m[1] : null;
  }

  async function discoverImgComicId() {
    const scripts = DOC.querySelectorAll
      ? DOC.querySelectorAll('script:not([src])')
      : (DOC.scripts || []);
    for (const s of scripts) {
      const id = findImgComicIdFromText(s?.textContent);
      if (id) return id;
    }

    const htmlNow = DOC.documentElement?.innerHTML || '';
    const fromDom = findImgComicIdFromText(htmlNow);
    if (fromDom) return fromDom;

    if (typeof WIN.fetch === 'function') {
      try {
        const res = await WIN.fetch(WIN.location.href, { credentials: 'include' });
        if (res.ok) {
          const id = findImgComicIdFromText(await res.text());
          if (id) return id;
        }
      } catch (e) {}
    }

    return null;
  }

  async function resolvePageUrlFromXhtml(origin, imgComicId, pageId) {
    const xhtmlUrl = `${origin}/img/comic/${imgComicId}/${pageId}.xhtml`;
    try {
      const res = await WIN.fetch(xhtmlUrl, { credentials: 'include' });
      if (!res.ok) return null;
      const txt = await res.text();
      const m = txt.match(/(?:xlink:href|href)=["']([^"']+\.(?:jpg|jpeg|png|webp|avif))["']/i);
      if (m?.[1]) return new URL(m[1], xhtmlUrl).href;
    } catch (e) {}
    return null;
  }

  async function loadBookData(route) {
    const imgComicId = await discoverImgComicId();
    if (!imgComicId) throw new Error('Không tìm thấy img/comic/<id>/ trên trang này.');

    const origin = WIN.location.origin;
    const manifestUrl = `${origin}/img/comic/${imgComicId}/page_id.json`;
    const res = await WIN.fetch(manifestUrl, { credentials: 'include' });
    if (!res.ok) throw new Error(`Không tải được page_id.json (HTTP ${res.status}).`);
    const pageIds = await res.json();
    if (!Array.isArray(pageIds) || !pageIds.length) {
      throw new Error('page_id.json rỗng hoặc không hợp lệ.');
    }

    const pages = await Promise.all(pageIds.map(async (pid, idx) => {
      const pageId = String(pid || '').trim();
      let url = null;
      if (pageId === 'p-cover') {
        url = `${origin}/img/comic/${imgComicId}/cover.jpg`;
      } else {
        const m = pageId.match(/^p-(\d+)$/i);
        if (m) url = `${origin}/img/comic/${imgComicId}/i-${m[1]}.jpg`;
      }
      if (!url) {
        url = await resolvePageUrlFromXhtml(origin, imgComicId, pageId);
      }
      return { pageNo: idx + 1, pageId, url, origin, imgComicId };
    }));

    const validPages = pages.filter(p => Boolean(p.url));
    if (!validPages.length) throw new Error('Không lấy được danh sách URL ảnh.');

    return {
      key: `${route.bookId}_${route.epId}`,
      imgComicId,
      title: resolveTitle(route),
      pages: validPages
    };
  }

  async function fetchNativeBuffer(pageObj, Utils) {
    const headers = {
      Referer: WIN.location.href,
      Accept: 'image/jpeg, image/png, */*;q=0.1'
    };
    try {
      return await Utils.fetchBuffer(pageObj.url, headers);
    } catch (firstErr) {
      const fallbackUrl = await resolvePageUrlFromXhtml(pageObj.origin, pageObj.imgComicId, pageObj.pageId);
      if (fallbackUrl && fallbackUrl !== pageObj.url) {
        return await Utils.fetchBuffer(fallbackUrl, headers);
      }
      throw firstErr;
    }
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const route = parseBookRoute();
    if (!route) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID sách.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      const key = `${route.bookId}_${route.epId}`;
      let data = state.bookData;
      if (!data || data.key !== key || !data.pages?.length) {
        data = await loadBookData(route);
        state.bookData = data;
      }

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${key}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      let firstExt = '';
      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await fetchNativeBuffer(pageObj, Utils);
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
      console.error('[starts-book-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;

    const route = parseBookRoute();
    if (!route) {
      if (state.ui?.panel) state.ui.panel.style.display = 'none';
      return;
    }

    const ui = getUI();
    const key = `${route.bookId}_${route.epId}`;
    state.lastBookKey = key;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const data = await loadBookData(route);
      if (runId !== state.bootSeq) return;
      state.bookData = data;

      let probeExt = '';
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      try {
        const sampleBuf = await fetchNativeBuffer(data.pages[0], Utils);
        probeExt = Utils.detectExt(sampleBuf);
      } catch (e) {}
      if (runId !== state.bootSeq) return;

      if (ui) {
        ui.updateProgress({ completed: 0, total: data.pages.length, format: probeExt || undefined, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[starts-book-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const route = parseBookRoute(newUrl);
      if (!route) {
        state.bootSeq++;
        if (state.ui?.panel) state.ui.panel.style.display = 'none';
        state.bookData = null;
        state.lastBookKey = '';
        state.running = false;
        return;
      }
      const key = `${route.bookId}_${route.epId}`;
      if (state.lastBookKey && state.lastBookKey === key) return;
      state.lastBookKey = key;
      state.bookData = null;
      state.running = false;
      boot();
    });
  }
  boot();
})();
