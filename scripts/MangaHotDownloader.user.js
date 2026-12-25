// ==UserScript==
// @name         MangaHot WEB Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://web.mangahot.jp/img/common/web_icon.png
// @description  Tải manga & giải mã ma trận 50px trên マンガほっとWEB (web.mangahot.jp).
// @author       anonymous & AI
// @match        https://web.mangahot.jp/works/view.php*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      web.mangahot.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaHotDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaHotDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/MangaHotTools.js
// ==/UserScript==

(function mangaHotUniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 4
  };

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    chapterData: null,
    ui: null,
    lastStoryId: '',
    bootSeq: 0
  };

  function getTools() {
    return WIN.MangaHotTools || globalThis.MangaHotTools;
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'mangahot-dl',
        title: 'マンガほっと',
        engine: 'COAMIX 50PX',
        themeColor: '#ea4e31',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#ea4e31',
        btnColor: '#ffffff',
        tabBg: '#ea4e31',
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

  function getStoryId(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location.href, WIN.location.origin);
      if (!/\/works\/view\.php$/i.test(u.pathname)) return null;
      return u.searchParams.get('story_id') || null;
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

  function readAllPageCount() {
    const scripts = DOC.querySelectorAll ? DOC.querySelectorAll('script:not([src])') : (DOC.scripts || []);
    for (const s of scripts) {
      const m = (s.textContent || '').match(/\ball_page\s*=\s*(\d+)/);
      if (m) return parseInt(m[1], 10);
    }
    return 0;
  }

  function findWorkCode() {
    const link = DOC.querySelector?.('a[href*="work_code="]');
    const href = link?.getAttribute?.('href') || '';
    const m = href.match(/work_code=([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  async function resolveTitle(storyId) {
    const seriesTitle = cleanString((DOC.title || '').replace(/\s*[|｜]\s*マンガほっと.*$/i, ''));
    let epTitle = '';
    const workCode = findWorkCode();
    if (workCode && typeof WIN.fetch === 'function') {
      try {
        const res = await WIN.fetch(`${WIN.location.origin}/works/detail.php?work_code=${encodeURIComponent(workCode)}&mode=ajax_stories`, {
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' }
        });
        if (res.ok) {
          const json = await res.json();
          const html = json?.result || '';
          const blockRe = new RegExp(`id=["']STORY${storyId}["'][\\s\\S]*?class=["'][^"']*episode_name[^"']*["'][^>]*>([^<]+)<`, 'i');
          const m = html.match(blockRe);
          if (m?.[1]) epTitle = cleanString(m[1]);
        }
      } catch (e) {}
    }

    if (seriesTitle && epTitle) return `${seriesTitle} - ${epTitle}`;
    if (seriesTitle) return `${seriesTitle} - story_${storyId}`;
    return epTitle || `MangaHot_${storyId}`;
  }

  async function fetchAllPageUrls(storyId) {
    const Tools = getTools();
    if (!Tools) throw new Error('Thiếu module MangaHotTools.');

    let pageCount = 0;
    for (let i = 0; i < 30 && !pageCount; i++) {
      pageCount = readAllPageCount();
      if (!pageCount) await sleep(100);
    }
    if (!pageCount) throw new Error('Không tìm thấy số trang (all_page).');

    const map = {};
    const calls = [];
    for (let p = 1; p <= pageCount; p += 5) {
      calls.push(
        WIN.fetch(`${WIN.location.origin}/works/fls.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
          body: `story_id=${encodeURIComponent(storyId)}&page_no=${p}`
        })
          .then(r => (r.ok ? r.json() : null))
          .then(json => {
            if (json?.result) Object.assign(map, Tools.parseFlsResult(json.result));
          })
          .catch(() => {})
      );
    }
    await Promise.all(calls);

    const indices = Object.keys(map).map(Number).sort((a, b) => a - b);
    if (!indices.length) throw new Error('Không lấy được danh sách ảnh từ fls.php.');

    return indices.map((idx, i) => ({
      pageNo: i + 1,
      url: new URL(map[idx], WIN.location.origin).href
    }));
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const storyId = getStoryId();
    if (!storyId) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID chương.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.chapterData;
      if (!data || data.storyId !== storyId || !data.pages?.length) {
        const [pages, title] = await Promise.all([fetchAllPageUrls(storyId), resolveTitle(storyId)]);
        data = { storyId, title, pages };
        state.chapterData = data;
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

      zip.addFile(`${storyId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      const tasks = data.pages.map(pageObj => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        const mime = Utils.detectMimeType(rawBuffer);
        const img = await Utils.loadImage(rawBuffer, mime);
        const canvas = DOC.createElement('canvas');
        Tools.descrambleToCanvas(img, pageObj.url, canvas, Tools.CELL_SIZE);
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
      console.error('[mangahot-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    const storyId = getStoryId();
    if (!storyId) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastStoryId = storyId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const [pages, title] = await Promise.all([fetchAllPageUrls(storyId), resolveTitle(storyId)]);
      if (runId !== state.bootSeq) return;
      state.chapterData = { storyId, title, pages };

      if (ui) {
        ui.updateProgress({ completed: 0, total: pages.length, status: 'Sẵn sàng.' });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[mangahot-dl] Boot error:', err);
      if (ui) ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const currentId = getStoryId(newUrl);
      if (!currentId) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.chapterData = null;
        state.lastStoryId = '';
        state.running = false;
        return;
      }
      if (state.lastStoryId && state.lastStoryId === currentId) return;
      state.lastStoryId = currentId;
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
