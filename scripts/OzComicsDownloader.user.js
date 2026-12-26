// ==UserScript==
// @name         OZcomics (OZmall) Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://www.ozmall.co.jp/favicon.ico
// @description  Tải manga & comic-essay OZcomics/OZbooks trên OZmall (ozmall.co.jp/topics/article/*).
// @author       anonymous & AI
// @match        https://www.ozmall.co.jp/topics/article/*
// @match        https://ozmall.co.jp/topics/article/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      www.ozmall.co.jp
// @connect      ozmall.co.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/OzComicsDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/OzComicsDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function ozComicsUniversalDownloader() {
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
    articleData: null,
    ui: null,
    lastArticleId: '',
    bootSeq: 0
  };

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'ozcomics-dl',
        title: 'OZcomics',
        engine: 'DIRECT CDN',
        themeColor: '#111111',
        themeBg: '#ffffff',
        titleColor: '#111111',
        btnBg: '#111111',
        btnColor: '#ffffff',
        tabBg: '#111111',
        tabColor: '#ffffff',
        topOffset: '64px',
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

  function getArticleId(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      const m = u.pathname.match(/\/topics\/article\/(\d+)/i);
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
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function resolveTitle(articleId) {
    let raw = String(DOC.title || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s*[-－–—]\s*OZmall\s*$/i, '')
      .trim();

    // "ペンギンとリュック～ふたりなら大丈夫～【第1話】フライヤー" -> "ペンギンとリュック～ふたりなら大丈夫～ - 第1話 フライヤー"
    // "深夜3時のくろねこ喫茶3【第10話-1】| オニオングラタンスープ" -> "深夜3時のくろねこ喫茶3 - 第10話-1 オニオングラタンスープ"
    const m = raw.match(/^(.*?)【([^】]+)】\s*[|｜]?\s*(.*)$/);
    if (m) {
      const series = cleanString(m[1]);
      const ep = cleanString(m[2]);
      const sub = cleanString(m[3]);
      if (series && ep && sub) return `${series} - ${ep} ${sub}`;
      if (series && ep) return `${series} - ${ep}`;
    }

    return cleanString(raw) || `OZcomics_${articleId}`;
  }

  function extractMangaPages() {
    // Chỉ lấy .cmp__img-item > img (loại trừ ảnh nằm trong thẻ <a> banner chuyển tập ở cuối bài)
    const nodes = DOC.querySelectorAll
      ? [...DOC.querySelectorAll('.cmp__img-item > img[src*="/Content/upload/images/"]')]
      : [];

    if (nodes.length < 2) return null;

    const hasPageAlt = nodes.some(el => /[0-9０-９]+\s*P/i.test(el.getAttribute?.('alt') || ''));
    const metaText = `${DOC.title || ''} ${DOC.body?.innerText || ''}`;
    const isComicArticle = hasPageAlt || /OZcomics|OZbooks|コミックエッセイ|コミック・エッセイ|第\s*[0-9０-９]+\s*話/i.test(metaText);
    if (!isComicArticle) return null;

    const seen = new Set();
    const pages = [];
    for (const img of nodes) {
      const src = img.getAttribute?.('src') || img.src || '';
      if (!src) continue;
      let absUrl;
      try {
        absUrl = new URL(src, WIN.location.origin).href;
      } catch (e) {
        continue;
      }
      if (seen.has(absUrl)) continue;
      seen.add(absUrl);
      pages.push({ pageNo: pages.length + 1, url: absUrl });
    }

    return pages.length >= 2 ? pages : null;
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const articleId = getArticleId();
    if (!articleId) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID bài viết.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.articleData;
      if (!data || data.articleId !== articleId || !data.pages?.length) {
        const pages = extractMangaPages();
        if (!pages) throw new Error('Không tìm thấy trang manga OZcomics.');
        data = { articleId, title: resolveTitle(articleId), pages };
        state.articleData = data;
      }

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${articleId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const headers = {
        Referer: WIN.location.href,
        Accept: 'image/jpeg, image/png, */*;q=0.1'
      };
      let firstExt = '';
      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, headers);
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
      console.error('[ozcomics-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;

    const articleId = getArticleId();
    if (!articleId) {
      if (state.ui?.panel) state.ui.panel.style.display = 'none';
      return;
    }

    let pages = null;
    for (let i = 0; i < 20 && !pages; i++) {
      pages = extractMangaPages();
      if (!pages) await sleep(150);
      if (runId !== state.bootSeq) return;
    }

    if (!pages) {
      if (state.ui?.panel) state.ui.panel.style.display = 'none';
      state.articleData = null;
      return;
    }

    const ui = getUI();
    state.lastArticleId = articleId;
    state.articleData = { articleId, title: resolveTitle(articleId), pages };
    if (ui?.panel) ui.panel.style.display = 'block';

    let probeExt = '';
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    try {
      const sampleBuf = await Utils.fetchBuffer(pages[0].url, {
        Referer: WIN.location.href,
        Accept: 'image/jpeg, image/png, */*;q=0.1'
      });
      probeExt = Utils.detectExt(sampleBuf);
    } catch (e) {}
    if (runId !== state.bootSeq) return;

    if (ui) {
      ui.updateProgress({ completed: 0, total: pages.length, format: probeExt || undefined, status: 'Sẵn sàng.' });
      ui.setBusy(false);
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const articleId = getArticleId(newUrl);
      if (!articleId) {
        state.bootSeq++;
        if (state.ui?.panel) state.ui.panel.style.display = 'none';
        state.articleData = null;
        state.lastArticleId = '';
        state.running = false;
        return;
      }
      if (state.lastArticleId && state.lastArticleId === articleId) return;
      state.lastArticleId = articleId;
      state.articleData = null;
      state.running = false;
      boot();
    });
  }
  boot();
})();
