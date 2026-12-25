// ==UserScript==
// @name         Lezhin JP Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://lezhin.jp/favicon.ico
// @description  Tải manga gốc Zero-Copy (giải mã XOR 32-byte) trên レジンコミックス (lezhin.jp).
// @author       anonymous & AI
// @match        https://lezhin.jp/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      lezhin.jp
// @connect      private-image.lezhin.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LezhinJPDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LezhinJPDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function lezhinJpUniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 6,
    IMAGE_HOST: 'private-image.lezhin.jp',
    XOR_KEY_HEX: '57e87c8a4d50b7c3456dbab4ab144b200826e62459039c9915d1e5f5e0bf3a51'
  };

  const XOR_KEY = Uint8Array.from(CONFIG.XOR_KEY_HEX.match(/../g), h => parseInt(h, 16));

  const WIN = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const capturedByItem = new Map();
  const seriesTitleCache = new Map();
  const itemNameCache = new Map();

  const state = {
    running: false,
    chapterData: null,
    ui: null,
    lastKey: '',
    bootSeq: 0
  };

  /* =========================================================================
   * 1. HOOK MẠNG BẮT /api/comic/<slug>/(chapter|volume)/<id>/viewer
   * ========================================================================= */
  function saveViewerPayload(key, json) {
    const imgs = json?.results?.image_paths;
    if (Array.isArray(imgs) && imgs.length > 0) {
      capturedByItem.set(key, json.results);
      return true;
    }
    return false;
  }

  function matchViewerApiUrl(rawUrl) {
    const m = String(rawUrl || '').match(/\/api\/comic\/([^/?#]+)\/(chapter|volume)\/([^/?#]+)\/viewer(?:\?|$)/i);
    return m ? { key: `${m[1]}/${m[2].toLowerCase()}/${m[3]}`, slug: m[1], kind: m[2].toLowerCase(), itemId: m[3] } : null;
  }

  const origFetch = typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null;
  if (origFetch) {
    WIN.fetch = async function(...args) {
      const req = args[0];
      const reqUrl = String(typeof req === 'string' ? req : (req?.url || ''));
      const res = await origFetch.apply(WIN, args);
      try {
        const hit = matchViewerApiUrl(reqUrl);
        if (hit && res && res.ok) {
          res.clone().json().then(json => saveViewerPayload(hit.key, json)).catch(() => {});
        }
      } catch (e) {}
      return res;
    };
  }

  const origXhrOpen = WIN.XMLHttpRequest?.prototype?.open;
  const origXhrSend = WIN.XMLHttpRequest?.prototype?.send;
  if (origXhrOpen && origXhrSend) {
    WIN.XMLHttpRequest.prototype.open = function(method, url) {
      this._lzUrl = String(url || '');
      return origXhrOpen.apply(this, arguments);
    };
    WIN.XMLHttpRequest.prototype.send = function() {
      this.addEventListener('load', () => {
        try {
          const hit = matchViewerApiUrl(this._lzUrl);
          if (hit && this.status >= 200 && this.status < 300) {
            saveViewerPayload(hit.key, JSON.parse(this.responseText));
          }
        } catch (e) {}
      });
      return origXhrSend.apply(this, arguments);
    };
  }

  /* =========================================================================
   * 2. GIAO DIỆN THEME LEZHIN JP: ĐỎ (#ED1C24) - ĐEN (#18181b)
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === 'function' && DOC.body) {
      const uiConfig = {
        storagePrefix: 'lezhin-jp-dl',
        title: 'レジンコミックス',
        engine: 'LEZHIN JP',
        themeColor: '#ED1C24',
        themeBg: '#18181b',
        titleColor: '#ffffff',
        btnBg: '#ED1C24',
        btnColor: '#ffffff',
        tabBg: '#ED1C24',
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

  let observedBody = null;
  const uiObserver = typeof MutationObserver === 'function'
    ? new MutationObserver(() => ensureUIPresence())
    : null;
  if (uiObserver && DOC.documentElement) {
    uiObserver.observe(DOC.documentElement, { childList: true, subtree: false });
  }

  function ensureUIPresence() {
    if (!getRouteInfo()) {
      if (state.ui?.panel) state.ui.panel.style.display = 'none';
      return;
    }
    const ui = getUI();
    if (ui?.panel && DOC.body) {
      ui.panel.style.display = 'block';
      if (!DOC.body.contains(ui.panel)) DOC.body.appendChild(ui.panel);
      if (uiObserver && DOC.body !== observedBody) {
        observedBody = DOC.body;
        uiObserver.observe(DOC.body, { childList: true });
      }
    }
  }

  /* =========================================================================
   * 3. ROUTE, GIẢI MÃ XOR 32-BYTE & METADATA TIÊU ĐỀ
   * ========================================================================= */
  function getRouteInfo(urlStr) {
    try {
      const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
      const m = pathname.match(/^\/comic\/([^/?#]+)\/(chapter|volume)\/([^/?#]+)\/viewer(?:\/|$)/i);
      if (!m) return null;
      return {
        key: `${m[1]}/${m[2].toLowerCase()}/${m[3]}`,
        slug: m[1],
        kind: m[2].toLowerCase(),
        itemId: m[3]
      };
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

  function decryptXorIfNeeded(buffer, url) {
    const out = new Uint8Array(buffer);
    let shouldDecrypt = false;
    try {
      shouldDecrypt = new URL(url).hostname === CONFIG.IMAGE_HOST;
    } catch (e) {
      shouldDecrypt = String(url).includes(CONFIG.IMAGE_HOST);
    }
    if (!shouldDecrypt) return out;
    const keyLen = XOR_KEY.length;
    for (let i = 0; i < out.length; i++) {
      out[i] ^= XOR_KEY[i % keyLen];
    }
    return out;
  }

  async function fetchViewerPayload(route) {
    const fetchFn = origFetch || (typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null);
    if (!fetchFn) throw new Error('Trình duyệt không hỗ trợ fetch.');

    const apiUrl = `${WIN.location.origin}/api/comic/${encodeURIComponent(route.slug)}/${route.kind}/${encodeURIComponent(route.itemId)}/viewer`;
    const res = await fetchFn(apiUrl, {
      credentials: 'include',
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`API HTTP ${res.status}`);
    const json = await res.json();
    if (!saveViewerPayload(route.key, json)) {
      throw new Error(json?.message || 'Không có danh sách ảnh (có thể chưa mua hoặc bị khóa).');
    }
    return json.results;
  }

  async function ensureViewerPayload(route, waitMs = 800) {
    const cached = capturedByItem.get(route.key);
    if (cached) return cached;

    if (waitMs > 0) {
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        const hit = capturedByItem.get(route.key);
        if (hit) return hit;
        await sleep(50);
      }
    }
    return fetchViewerPayload(route);
  }

  async function resolveSeriesTitle(slug) {
    if (seriesTitleCache.has(slug)) return seriesTitleCache.get(slug);
    const fetchFn = origFetch || (typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null);
    if (!fetchFn) return '';
    try {
      const res = await fetchFn(`${WIN.location.origin}/comic/${encodeURIComponent(slug)}`, { credentials: 'include' });
      if (!res.ok) return '';
      const html = await res.text();
      const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const raw = (m?.[1] || '').replace(/\s*[|｜]\s*レジンコミックス.*$/i, '').trim();
      const clean = cleanString(raw);
      if (clean) seriesTitleCache.set(slug, clean);
      return clean;
    } catch (e) {
      return '';
    }
  }

  async function resolveItemName(route) {
    if (itemNameCache.has(route.key)) return itemNameCache.get(route.key);
    const fetchFn = origFetch || (typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null);
    if (!fetchFn) return '';
    const endpoint = route.kind === 'volume' ? 'volumes' : 'all-chapters';
    try {
      let page = 1;
      for (let guard = 0; guard < 10; guard++) {
        const url = `${WIN.location.origin}/api/comic/${encodeURIComponent(route.slug)}/${endpoint}?page=${page}&page_size=500`;
        const res = await fetchFn(url, { credentials: 'include', headers: { Accept: 'application/json' } });
        if (!res.ok) break;
        const json = await res.json();
        const dataArr = json?.results?.data || [];
        const items = route.kind === 'volume'
          ? dataArr
          : dataArr.flatMap(g => (Array.isArray(g?.chapters) ? g.chapters : [g]));
        for (const it of items) {
          if (it?.hash_id && it?.name) {
            itemNameCache.set(`${route.slug}/${route.kind}/${it.hash_id}`, cleanString(it.name));
          }
        }
        if (itemNameCache.has(route.key)) return itemNameCache.get(route.key);
        if (!json?.results?.pagination?.has_more_pages) break;
        page++;
      }
    } catch (e) {}
    return '';
  }

  function buildTitle(seriesTitle, epTitle, route) {
    const cleanSeries = cleanString(seriesTitle);
    let cleanEp = cleanString(epTitle);
    if (cleanSeries && cleanEp === cleanSeries) {
      cleanEp = route.kind === 'volume' ? '1巻' : '';
    } else if (cleanSeries && cleanEp.startsWith(cleanSeries)) {
      cleanEp = cleanString(cleanEp.slice(cleanSeries.length)).replace(/^[-－–—\s・:：]+/, '').trim();
    }
    if (cleanSeries && cleanEp) return `${cleanSeries} - ${cleanEp}`;
    return cleanSeries || cleanEp || `LezhinJP_${route.itemId}`;
  }

  function buildPages(results) {
    const list = (results?.image_paths || [])
      .filter(it => it?.image_path)
      .slice()
      .sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
    return list.map((it, idx) => ({
      pageNo: idx + 1,
      url: it.image_path
    }));
  }

  /* =========================================================================
   * 4. TẢI SONG SONG ZERO-COPY & ĐÓNG GÓI PUREZIPWRITER
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();
    const route = getRouteInfo();
    if (!route) {
      if (ui) ui.updateProgress({ status: 'Lỗi: Không xác định được ID chương.' });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: 'Đang tải...' });

      let data = state.chapterData;
      if (!data || data.key !== route.key || !data.pages?.length) {
        const results = await ensureViewerPayload(route, 400);
        const pages = buildPages(results);
        if (!pages.length) throw new Error('Danh sách trang rỗng.');
        const [seriesTitle, epTitle] = await Promise.all([resolveSeriesTitle(route.slug), resolveItemName(route)]);
        data = { key: route.key, itemId: route.itemId, title: buildTitle(seriesTitle, epTitle, route), pages };
        state.chapterData = data;
      }

      const totalPages = data.pages.length;
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${route.itemId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: 'Đang tải...' });

      let resignPromise = null;
      const refreshUrls = () => {
        if (!resignPromise) {
          resignPromise = fetchViewerPayload(route).then(results => {
            const refreshed = buildPages(results);
            data.pages.forEach((p, i) => {
              if (refreshed[i]?.url) p.url = refreshed[i].url;
            });
          }).finally(() => { resignPromise = null; });
        }
        return resignPromise;
      };

      const fetchDecrypted = async (pageObj) => {
        let rawBuffer;
        try {
          rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: 'https://lezhin.jp/' });
        } catch (err) {
          if (/HTTP 403/.test(String(err?.message))) {
            await refreshUrls();
            rawBuffer = await Utils.fetchBuffer(pageObj.url, { Referer: 'https://lezhin.jp/' });
          } else {
            throw err;
          }
        }
        return decryptXorIfNeeded(rawBuffer, pageObj.url);
      };

      const tasks = data.pages.map(pageObj => async () => {
        const decrypted = await fetchDecrypted(pageObj);
        const ext = Utils.detectExt(decrypted);
        if (!ext) throw new Error(`Không nhận diện được định dạng trang ${pageObj.pageNo}`);
        return {
          fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`,
          data: decrypted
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
      console.error('[lezhin-jp-dl] Download error:', err);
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

    ensureUIPresence();
    const ui = getUI();

    const route = getRouteInfo();
    if (!route) return;

    state.lastKey = route.key;
    if (ui) {
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
    }

    try {
      const results = await ensureViewerPayload(route);
      if (runId !== state.bootSeq) return;
      const pages = buildPages(results);
      if (!pages.length) throw new Error('Danh sách trang rỗng.');

      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const [firstRaw, seriesTitle, epTitle] = await Promise.all([
        Utils.fetchBuffer(pages[0].url, { Referer: 'https://lezhin.jp/' }),
        resolveSeriesTitle(route.slug),
        resolveItemName(route)
      ]);
      if (runId !== state.bootSeq) return;

      const firstDec = decryptXorIfNeeded(firstRaw, pages[0].url);
      const realExt = Utils.detectExt(firstDec);
      if (!realExt) throw new Error('Không thể nhận diện Magic Bytes của ảnh đầu tiên.');

      state.chapterData = {
        key: route.key,
        itemId: route.itemId,
        title: buildTitle(seriesTitle, epTitle, route),
        pages
      };

      if (ui) {
        ensureUIPresence();
        ui.updateProgress({ completed: 0, total: pages.length, status: 'Sẵn sàng.', format: realExt });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error('[lezhin-jp-dl] Boot error:', err);
      if (ui) {
        ensureUIPresence();
        ui.updateProgress({ status: 'Lỗi: ' + (err?.message || 'không thể khởi tạo.') });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === 'function') {
    watchRoute((newUrl) => {
      const route = getRouteInfo(newUrl);
      if (!route) {
        state.bootSeq++;
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = 'none';
        state.chapterData = null;
        state.lastKey = '';
        state.running = false;
        return;
      }
      if (state.lastKey && state.lastKey === route.key) return;
      state.lastKey = route.key;
      state.chapterData = null;
      state.running = false;
      const ui = getUI();
      if (ui) {
        ensureUIPresence();
        ui.setBusy(true);
        ui.updateProgress({ completed: 0, total: 0, status: 'Đang kiểm tra...' });
      }
      boot();
    });
  }
  boot();
})();
