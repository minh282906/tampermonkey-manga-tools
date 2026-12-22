// ==UserScript==
// @name         6B Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://6b-manga.com/favicon.png
// @description  Tải manga chất lượng cao (zoom 2048px) trên 6B (6b-manga.com).
// @author       anonymous & AI
// @match        https://6b-manga.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      6b-manga.com
// @connect      file.6b-manga.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SixBMangaDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SixBMangaDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function sixBMangaUniversalDownloader() {
  'use strict';

  /* =========================================================================
   * CẤU HÌNH HỆ THỐNG
   * ========================================================================= */
  const CONFIG = {
    MAX_CONCURRENT: 6,
    DEFAULT_APP_VERSION: '202612220620'
  };

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const capturedByChapter = new Map();
  const state = {
    running: false,
    chapterData: null,
    ui: null,
    lastChapterId: '',
    bootSeq: 0,
    appVersion: CONFIG.DEFAULT_APP_VERSION,
    authHeader: ''
  };

  /* =========================================================================
   * 1. HOOK MẠNG BẮT API /reading-sessions & HEADER PHIÊN BẢN
   * ========================================================================= */
  function saveSession(fallbackChapterId, data) {
    if (!data || !data.images || !Array.isArray(data.manifest?.pages)) return false;
    const key = String(data.chapter?.id || fallbackChapterId || '').trim();
    if (!key) return false;
    capturedByChapter.set(key, data);
    return true;
  }

  function readHeader(headers, targetName) {
    if (!headers) return '';
    const lower = targetName.toLowerCase();
    if (typeof headers.get === 'function') {
      return headers.get(targetName) || headers.get(lower) || '';
    }
    if (Array.isArray(headers)) {
      const hit = headers.find(([k]) => String(k).toLowerCase() === lower);
      return hit ? String(hit[1] || '') : '';
    }
    for (const [k, v] of Object.entries(headers)) {
      if (String(k).toLowerCase() === lower) return String(v || '');
    }
    return '';
  }

  const origFetch = typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null;
  if (origFetch) {
    WIN.fetch = async function(...args) {
      const req = args[0];
      const reqUrl = String(typeof req === 'string' ? req : (req?.url || ''));
      try {
        if (reqUrl.includes('/api/v1/')) {
          const hdrs = args[1]?.headers || req?.headers;
          const ver = readHeader(hdrs, 'x-app-version');
          const auth = readHeader(hdrs, 'authorization');
          if (ver) state.appVersion = ver;
          if (auth) state.authHeader = auth;
        }
      } catch (e) {}

      const res = await origFetch.apply(WIN, args);
      try {
        const match = reqUrl.match(/\/api\/v1\/chapters\/([^/?#]+)\/reading-sessions(?:\?|$)/i);
        if (match && res && res.ok) {
          res.clone().json().then(json => saveSession(decodeURIComponent(match[1]), json)).catch(() => {});
        }
      } catch (e) {}
      return res;
    };
  }

  /* =========================================================================
   * 2. GIAO DIỆN THEME 6B: ĐEN THAN CHÌ (#000000) - TRẮNG TINH (#FFFFFF)
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: '6b-manga-dl',
        title: '6B',
        engine: '6B-MANGA.COM',
        themeColor: '#ffffff',
        themeBg: '#000000',
        titleColor: '#ffffff',
        btnBg: '#ffffff',
        btnColor: '#000000',
        tabBg: '#ffffff',
        tabColor: '#000000',
        tabBorder: 'none',
        topOffset: '60px',
        onDownload: startDownload
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:900 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.6px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;visibility:hidden;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  /* =========================================================================
   * 3. XỬ LÝ ROUTE, API SESSION & DỰNG MANIFEST CHẤT LƯỢNG CAO NHẤT (ZOOM)
   * ========================================================================= */
  function getChapterId(urlStr) {
    try {
      const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
      const m = pathname.match(/^\/read\/([a-zA-Z0-9_-]+)/i);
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

  function resolveZipTitle(session, chapterId) {
    const seriesTitle = cleanString(session?.work?.title);
    const numLabel = cleanString(session?.chapter?.number_label) ||
      (session?.chapter?.chapter_number != null ? `第${session.chapter.chapter_number}話` : '');
    const rawSub = cleanString(session?.chapter?.subtitle);
    const sub = (rawSub && rawSub !== seriesTitle && rawSub !== numLabel) ? rawSub : '';

    if (session?.work?.kind === 'oneshot') {
      if (seriesTitle && sub) return `${seriesTitle} - ${sub}`;
      if (seriesTitle) return seriesTitle;
      return sub || numLabel || `6B_${chapterId}`;
    }

    const epPart = [numLabel, sub].filter(Boolean).join(' ');
    if (seriesTitle && epPart) return `${seriesTitle} - ${epPart}`;
    return seriesTitle || epPart || `6B_${chapterId}`;
  }

  function isSignatureExpired(images) {
    const expiresAt = Date.parse(images?.expires_at || '');
    return !Number.isNaN(expiresAt) && Date.now() >= (expiresAt - 15000);
  }

  async function postApiJson(apiPath, body) {
    const fetchFn = origFetch || (typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null);
    if (!fetchFn) throw new Error('Trình duyệt không hỗ trợ fetch.');

    const headers = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Client-Platform': 'web',
      'X-App-Version': state.appVersion || CONFIG.DEFAULT_APP_VERSION
    };
    if (state.authHeader) headers.Authorization = state.authHeader;

    return fetchFn(`${WIN.location.origin}${apiPath}`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body)
    });
  }

  async function fetchReadingSession(chapterId, payload = { purpose: 'open' }) {
    const apiPath = `/api/v1/chapters/${encodeURIComponent(chapterId)}/reading-sessions`;
    let res = await postApiJson(apiPath, payload);

    if (res.status === 401) {
      await postApiJson('/api/v1/provisional-users', {});
      res = await postApiJson(apiPath, payload);
    }
    if (!res.ok && payload?.purpose === 'reissue' && res.status >= 400 && res.status < 500) {
      res = await postApiJson(apiPath, { purpose: 'open' });
    }

    if (!res.ok) throw new Error(`API HTTP ${res.status}`);
    const data = await res.json();
    if (!saveSession(chapterId, data)) {
      throw new Error('Phản hồi reading-sessions không có danh sách trang.');
    }
    return data;
  }

  async function ensureSessionData(chapterId, waitMs = 1000) {
    const cached = capturedByChapter.get(chapterId);
    if (cached && !isSignatureExpired(cached.images)) return cached;

    if (!cached && waitMs > 0) {
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        const hit = capturedByChapter.get(chapterId);
        if (hit && !isSignatureExpired(hit.images)) return hit;
        await sleep(50);
      }
    }

    const payload = cached?.id
      ? { purpose: 'reissue', parent_session_id: cached.id }
      : { purpose: 'open' };
    return fetchReadingSession(chapterId, payload);
  }

  function buildPageUrl(images, editionKey, format, fileKey) {
    const template = images.url_template || '{base_url}{edition}/{format}/{file}.{format}?{signature_query}';
    const editionPath = images.editions?.[editionKey]?.path || editionKey;
    return template
      .replaceAll('{base_url}', images.base_url || '')
      .replaceAll('{edition}', editionPath)
      .replaceAll('{format}', format)
      .replaceAll('{file}', fileKey)
      .replaceAll('{signature_query}', images.signature_query || '');
  }

  function buildChapterData(session, chapterId) {
    const images = session.images || {};
    const formats = Array.isArray(images.formats) ? images.formats : [];
    const format = formats.includes('avif') ? 'avif' : formats[0];
    if (!format) throw new Error('Không tìm thấy định dạng ảnh hợp lệ từ API.');

    const contentPages = (session.manifest?.pages || []).filter(p => p && p.kind !== 'ad_slot' && p.files?.whole);
    if (!contentPages.length) throw new Error('Danh sách trang rỗng.');

    const hasZoom = Boolean(images.editions?.zoom?.path) && contentPages.every(p => p.zoom?.width > 0 && p.zoom?.height > 0);
    const hasEveryday = Boolean(images.editions?.everyday?.path);
    const primaryEdition = hasZoom ? 'zoom' : (hasEveryday ? 'everyday' : Object.keys(images.editions || {})[0]);
    if (!primaryEdition) throw new Error('Không tìm thấy edition ảnh hợp lệ.');

    const pages = contentPages.map((p, idx) => ({
      pageNo: idx + 1,
      url: buildPageUrl(images, primaryEdition, format, p.files.whole),
      fallbackUrl: (hasZoom && hasEveryday) ? buildPageUrl(images, 'everyday', format, p.files.whole) : ''
    }));

    return {
      chapterId,
      sessionId: session.id || '',
      title: resolveZipTitle(session, chapterId),
      expiresAt: Date.parse(images.expires_at || ''),
      pages
    };
  }

  /* =========================================================================
   * 4. TẢI SONG SONG ZERO-COPY & ĐÓNG GÓI PUREZIPWRITER
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const chapterId = getChapterId();

    if (!chapterId) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID chương.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.chapterData;
      const expired = !data || data.chapterId !== chapterId ||
        (!Number.isNaN(data.expiresAt) && Date.now() >= (data.expiresAt - 15000));
      if (expired) {
        const session = await ensureSessionData(chapterId, 500);
        data = buildChapterData(session, chapterId);
        state.chapterData = data;
      }

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${chapterId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      let reissuePromise = null;
      const refreshSignedUrls = () => {
        if (!reissuePromise) {
          reissuePromise = fetchReadingSession(chapterId, data.sessionId
            ? { purpose: 'reissue', parent_session_id: data.sessionId }
            : { purpose: 'open' }
          ).then(newSession => {
            const refreshed = buildChapterData(newSession, chapterId);
            data.sessionId = refreshed.sessionId;
            data.expiresAt = refreshed.expiresAt;
            data.pages.forEach((p, i) => {
              p.url = refreshed.pages[i]?.url || p.url;
              p.fallbackUrl = refreshed.pages[i]?.fallbackUrl || p.fallbackUrl;
            });
          }).finally(() => {
            reissuePromise = null;
          });
        }
        return reissuePromise;
      };

      const fetchPageBuffer = async (pageObj) => {
        try {
          return await Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
        } catch (err) {
          if (/HTTP 403/.test(String(err?.message))) {
            await refreshSignedUrls();
            return Utils.fetchBuffer(pageObj.url, { Referer: WIN.location.href });
          }
          if (pageObj.fallbackUrl) {
            return Utils.fetchBuffer(pageObj.fallbackUrl, { Referer: WIN.location.href });
          }
          throw err;
        }
      };

      const tasks = data.pages.map((pageObj) => async () => {
        const rawBuffer = await fetchPageBuffer(pageObj);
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
      console.error('[6b-manga-dl] Download error:', err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 5. KHỞI CHẠY & THEO DÕI SPA ROUTE
   * ========================================================================= */
  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    const chapterId = getChapterId();
    if (!chapterId) {
      if (ui?.panel) ui.panel.style.display = 'none';
      return;
    }

    state.lastChapterId = chapterId;
    if (ui?.panel) {
      ui.panel.style.display = 'block';
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const session = await ensureSessionData(chapterId);
      if (runId !== state.bootSeq) return;

      let data = buildChapterData(session, chapterId);
      state.chapterData = data;

      const Utils = window.MangaUtils || globalThis.MangaUtils;
      let firstBuffer;
      try {
        firstBuffer = await Utils.fetchBuffer(data.pages[0].url, { Referer: WIN.location.href });
      } catch (firstErr) {
        if (/HTTP 403/.test(String(firstErr?.message))) {
          const freshSession = await fetchReadingSession(chapterId, { purpose: 'open' });
          if (runId !== state.bootSeq) return;
          data = buildChapterData(freshSession, chapterId);
          state.chapterData = data;
          firstBuffer = await Utils.fetchBuffer(data.pages[0].url, { Referer: WIN.location.href });
        } else if (data.pages[0].fallbackUrl) {
          data.pages.forEach(p => { if (p.fallbackUrl) p.url = p.fallbackUrl; });
          firstBuffer = await Utils.fetchBuffer(data.pages[0].url, { Referer: WIN.location.href });
        } else {
          throw firstErr;
        }
      }
      if (runId !== state.bootSeq) return;

      const realExt = Utils.detectExt(firstBuffer);
      if (!realExt) throw new Error('Không thể nhận diện Magic Bytes của ảnh đầu tiên.');

      if (ui) {
        ui.updateProgress({
          completed: 0,
          total: data.pages.length,
          status: 'Sẵn sàng.',
          format: realExt
        });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[6b-manga-dl] Boot error:', err);
      if (ui) {
        ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const currentId = getChapterId(newUrl);
      if (!currentId) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.chapterData = null;
        state.lastChapterId = '';
        state.running = false;
        return;
      }

      if (state.lastChapterId && state.lastChapterId === currentId) return;

      state.lastChapterId = currentId;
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
