// ==UserScript==
// @name         Bambi Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.2
// @icon         https://www.google.com/s2/favicons?domain=link-u.group&sz=128
// @description  Tải manga trên toàn bộ hệ sinh thái Link-U Bambi Engine (Pocket Shonen Magazine, K MANGA, Ciao Plus).
// @author       anonymous & AI
// @match        https://pocket.shonenmagazine.com/*
// @match        https://kmanga.kodansha.com/*
// @match        https://ciao.shogakukan.co.jp/comics/title/*/episode/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      pocket.shonenmagazine.com
// @connect      api.pocket.shonenmagazine.com
// @connect      se-api.pocket.shonenmagazine.com
// @connect      mgpk-cdn.magazinepocket.com
// @connect      kmanga.kodansha.com
// @connect      api.kmanga.kodansha.com
// @connect      se-api.kmanga.kodansha.com
// @connect      cdn.kmanga.kodansha.com
// @connect      ciao.shogakukan.co.jp
// @connect      api.ciao.shogakukan.co.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/BambiDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/BambiDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/BambiTools.js
// ==/UserScript==

(function bambiUniversalDownloader() {
  'use strict';

  const CONFIG = {
    MAX_CONCURRENT: 4,   // 4 luồng an toàn (tối ưu CPU & tránh WAF Kodansha)
    JPEG_QUALITY: 1.0    // Chất lượng nếu xuất file JPG
  };

  const WIN = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    convertJpeg: localStorage.getItem("bambi-dl:convert-jpeg") === '1',
    chapterData: null,
    capturedApiData: null,
    magaPokeClientId: "",
    pendingViewerEpId: null,
    pendingViewerAt: 0,
    ui: null,
    currentAdapter: null,
    lastUrl: "",
    lastEpisodeId: "",
    bootGeneration: 0
  };

  const SHARED = (WIN.__bambiBridge = WIN.__bambiBridge || {
    apiByEp: {},
    fallbackPromises: {}
  });

  function getMagaPokeClientId() {
    if (state.magaPokeClientId) return state.magaPokeClientId;
    try {
      const uid = WIN.__NUXT__?.pinia?.account?.account?.user_id;
      if (uid) return String(uid);
      const cached = sessionStorage.getItem('bambi_mp_cid');
      if (cached) return cached;
    } catch (e) {}
    return '0';
  }

  function isApiCacheFresh(parsed) {
    const pages = parsed?.page_list || parsed?.pages || parsed?.data?.page_list;
    if (!Array.isArray(pages) || pages.length === 0) return false;
    const expMatch = String(pages[0] || '').match(/[?&]Expires=(\d+)/i);
    if (expMatch && Number(expMatch[1]) < Math.floor(Date.now() / 1000) + 60) {
      return false;
    }
    return true;
  }

  function pruneBambiLocalStorage(maxEntries = 20) {
    try {
      const entries = [];
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('bambi_dl_cache_')) continue;
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || '');
          if (!isApiCacheFresh(parsed)) {
            localStorage.removeItem(key);
            continue;
          }
          const pages = parsed?.page_list || parsed?.pages || parsed?.data?.page_list || [];
          const expMatch = String(pages[0] || '').match(/[?&]Expires=(\d+)/i);
          const ts = Number(expMatch?.[1] || 0) * 1000 || Number(parsed?._cachedAt || 0);
          entries.push({ key, ts });
        } catch (e) {
          localStorage.removeItem(key);
        }
      }
      if (entries.length > maxEntries) {
        entries.sort((a, b) => a.ts - b.ts);
        for (let i = 0; i < entries.length - maxEntries; i++) {
          localStorage.removeItem(entries[i].key);
        }
      }
    } catch (e) {}
  }

  /* =========================================================================
   * 1. SINGLE-FLIGHT HOOK ĐÓN GÓI TIN CHUNG CHO CẢ 3 TRANG (/web/episode/viewer)
   * ========================================================================= */
  const ORIG_FETCH = typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null;

  function installFetchHook() {
    const origFetch = WIN.fetch;
    if (!origFetch || origFetch.__bambi_hooked) return;

    const hookedFetch = async function(...args) {
      const rawTarget = args[0];
      const url = typeof rawTarget === 'string'
        ? rawTarget
        : (rawTarget?.url || rawTarget?.href || (rawTarget instanceof URL ? rawTarget.href : String(rawTarget || '')));

      // Ghi nhận x-manga-client-id thực tế (kể cả khi user đã đăng nhập) từ header request của web
      try {
        const hdrs = args[1]?.headers || rawTarget?.headers;
        if (hdrs) {
          const cid = typeof hdrs.get === 'function'
            ? hdrs.get('x-manga-client-id')
            : (hdrs['x-manga-client-id'] ?? hdrs['X-Manga-Client-Id']);
          if (cid !== undefined && cid !== null && String(cid) !== '') {
            state.magaPokeClientId = String(cid);
            try { sessionStorage.setItem('bambi_mp_cid', state.magaPokeClientId); } catch(e) {}
          }
        }
      } catch (e) {}

      const isViewerReq = url.includes('/web/episode/viewer');
      let reqEpId = null;
      if (isViewerReq) {
        const epMatch = url.match(/[?&]episode_id=(\d+)/);
        reqEpId = (epMatch ? epMatch[1] : null) || state.currentAdapter?.getEpisodeId() || resolveSiteAdapter()?.getEpisodeId();
        if (reqEpId) {
          state.pendingViewerEpId = String(reqEpId);
          state.pendingViewerAt = Date.now();
        }
      }

      let response;
      try {
        response = await origFetch.apply(this, args);
      } finally {
        if (isViewerReq && reqEpId && state.pendingViewerEpId === String(reqEpId)) {
          state.pendingViewerEpId = null;
        }
      }

      try {
        if (isViewerReq) {
          const clone = response.clone();
          clone.json().then(data => {
            // Nếu phát hiện máy chủ trả về mã lỗi 3106
            if (data?.error_code === 3106 || data?.status === 3106) {
              console.warn('[Bambi] Phát hiện máy chủ phản hồi lỗi 3106.');
              getUI()?.updateProgress({ status: "Máy chủ bận (3106). Đang tự phục hồi..." });
              return;
            }

            const rawPages = data?.page_list || data?.pages || data?.data?.page_list;
            if (data && Array.isArray(rawPages) && rawPages.length > 0) {
              if (reqEpId) {
                data.episode_id = String(reqEpId);
                SHARED.apiByEp[String(reqEpId)] = data;
                try { sessionStorage.setItem(`bambi_dl_cache_${reqEpId}`, JSON.stringify(data)); } catch(e) {}
                try {
                  pruneBambiLocalStorage(19);
                  localStorage.setItem(`bambi_dl_cache_${reqEpId}`, JSON.stringify({ ...data, _cachedAt: Date.now() }));
                } catch(e) {}
              }
              state.capturedApiData = data;
              if (!state.currentAdapter) state.currentAdapter = resolveSiteAdapter();
              syncChapterData();
            }
          }).catch(() => {});
        }
      } catch (e) {}
      return response;
    };

    hookedFetch.__bambi_hooked = true;
    WIN.fetch = hookedFetch;
  }

  installFetchHook();

  /* =========================================================================
   * 2. BỘ BĂM HASH THUẦN WEB CRYPTO API (ZERO-DEPENDENCY)
   * ========================================================================= */
  async function sha256Hex(str) {
    const buf = new TextEncoder().encode(str);
    const digest = await WIN.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function sha512Hex(str) {
    const buf = new TextEncoder().encode(str);
    const digest = await WIN.crypto.subtle.digest('SHA-512', buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function cleanString(str) {
    if (!str) return "";
    return str.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').replace(/【[^】]*】/g, '').replace(/[\\/*?:"<>|]/g, '').trim();
  }

  function resolveCleanFileName(seriesTitle, episodeTitle, fallbackId) {
    let cleanSeries = cleanString(seriesTitle);
    cleanSeries = cleanSeries.replace(/（[^）]*(?:コミック|文庫|レーベル|出版|COMIC|WEB)[^）]*）$/i, '').trim();
    cleanSeries = cleanSeries.replace(/\([^)]*(?:コミック|文庫|レーベル|出版|COMIC|WEB)[^)]*\)$/i, '').trim();

    let cleanEpisode = cleanString(episodeTitle);
    let baseWithoutVol = cleanSeries.replace(/\s*[0-9０-９]+\s*巻.*$/i, '').trim();
    if (baseWithoutVol && cleanEpisode.startsWith(baseWithoutVol)) {
      cleanEpisode = cleanString(cleanEpisode.substring(baseWithoutVol.length));
    }
    cleanEpisode = cleanEpisode.replace(/^[・･\s\-_:：\u3000]+/, '').trim();

    if (cleanSeries && cleanEpisode && cleanEpisode !== fallbackId && !cleanSeries.includes(cleanEpisode)) {
      return `${cleanSeries} - ${cleanEpisode}`;
    } else if (cleanSeries && cleanEpisode && cleanEpisode !== fallbackId) {
      return cleanEpisode;
    } else if (cleanSeries) {
      return `${cleanSeries} - ${fallbackId}`;
    }
    return `Bambi_${fallbackId}`;
  }

  /* =========================================================================
   * 3. HỆ THỐNG ADAPTERS CHO 3 NỀN TẢNG (MAGAPOKE, K MANGA, CIAO PLUS)
   * ========================================================================= */

  // A. MAGAPOKE (Pocket Shonen Magazine - Kodansha JP)
  const MagaPokeAdapter = {
    id: "magapoke",
    name: "MagaPoke",
    engine: "BAMBI ENGINE",
    theme: { color: "#2563eb", bg: "#0b1739", text: "#ffffff", top: "92px" },

    isMatch: (url) => url.includes("pocket.shonenmagazine.com") && /\/episode\/\d+/.test(new URL(url, WIN.location.href).pathname),

    getEpisodeId: () => WIN.location.pathname.match(/\/episode\/(\d+)/)?.[1] || "pocket_episode",

    resolveSeed: (rawSeed, mangaId, episodeId, Tools) => {
      const charset = mangaId % 2 === 0 ? Tools.CHARSETS.MAGAPOKE_EVEN : Tools.CHARSETS.MAGAPOKE_ODD;
      return Tools.parseCharsetSeed(rawSeed, charset, mangaId, episodeId);
    },

    fetchApiFallback: async (episodeId, Utils) => {
      const kHash = await sha256Hex('episode_id');
      const vHash = await sha512Hex(String(episodeId));
      const part1 = await sha256Hex(`${kHash}_${vHash}`);
      const empty256 = await sha256Hex('');
      const empty512 = await sha512Hex('');
      const hash = await sha512Hex(`${part1}${empty256}_${empty512}`);

      const apiUrl = `https://se-api.pocket.shonenmagazine.com/web/episode/viewer?episode_id=${episodeId}`;
      const headers = {
        'Accept': 'application/json',
        'X-Manga-Hash': hash,
        'X-Manga-Is-Crawler': 'false',
        'X-Manga-Platform': '3',
        'X-Manga-Client-Id': getMagaPokeClientId()
      };

      if (ORIG_FETCH) {
        try {
          const res = await ORIG_FETCH(apiUrl, { method: 'GET', credentials: 'include', headers });
          if (res.ok) return await res.json();
        } catch (e) {}
      }

      const buf = await Utils.fetchBuffer(apiUrl, headers);
      return JSON.parse(new TextDecoder().decode(buf));
    },

    getTitle: (fallbackId) => {
      // Bóc tách trực tiếp từ thẻ meta twitter:title / og:title
      const metaTitle = DOC.querySelector('meta[name="twitter:title"]')?.getAttribute('content')
                     || DOC.querySelector('meta[property="og:title"]')?.getAttribute('content')
                     || DOC.title || "";

      let s = "", e = "";
      if (metaTitle.includes('|')) {
        const parts = metaTitle.split('|').map(p => p.trim());
        s = parts[0] || ""; // "となりの黒川さん"
        
        // parts[1]: "【第1話】彼女はヒロイン？ / マガポケ..."
        e = (parts[1] || "").split('/')[0].trim();
        // Chuyển 【第1話】 thành "第1話 "
        e = e.replace(/【\s*((?:第\s*)?[0-9０-９IVXLCDMivxlcdm一二三四五六七八九十百千万\.]+\s*(?:話|巻|章|節|部|エピソード|分冊版|単話)?)\s*】/gi, '$1 ')
             .replace(/[【】\[\]「」『』]/g, '')
             .trim(); // "第1話 彼女はヒロイン？"
        if (s && e) {
          return resolveCleanFileName(s, e, fallbackId);
        }
      }
      return resolveCleanFileName(s, e, fallbackId);
    }
  };

  // B. K MANGA (Kodansha US)
  const KMangaAdapter = {
    id: "kmanga",
    name: "K MANGA",
    engine: "BAMBI ENGINE",
    theme: { color: "#2563eb", bg: "#0b1739", text: "#ffffff", top: "92px" },

    isMatch: (url) => url.includes("kmanga.kodansha.com") && /\/episode\/\d+/.test(new URL(url, WIN.location.href).pathname),

    getEpisodeId: () => WIN.location.pathname.match(/\/episode\/(\d+)/)?.[1] || "kmanga_episode",

    resolveSeed: (rawSeed, mangaId, episodeId, Tools) => {
      const charset = mangaId % 2 === 0 ? Tools.CHARSETS.KMANGA_EVEN : Tools.CHARSETS.KMANGA_ODD;
      return Tools.parseCharsetSeed(rawSeed, charset, mangaId, episodeId);
    },

    fetchApiFallback: async (episodeId, Utils) => {
      const P_ = async (e, t) => `${await sha256Hex(String(e ?? ""))}_${await sha512Hex(String(t ?? ""))}`;
      const n = await sha256Hex([await P_('episode_id', episodeId)].join(','));
      let bVal = "", eVal = "";
      try {
        const item = DOC.cookie.split(';').map(c => c.trim()).find(c => c.startsWith('birthday='));
        if (item) {
          const parsed = JSON.parse(decodeURIComponent(item.substring(9)));
          bVal = String(parsed.value ?? parsed.id ?? "");
          eVal = parsed.expires ? String(parsed.expires) : "";
        }
      } catch (e) {}
      const hash = await sha512Hex(`${n}${await P_(bVal, eVal)}`);

      const apiUrl = `https://se-api.kmanga.kodansha.com/web/episode/viewer?episode_id=${episodeId}`;
      const buf = await Utils.fetchBuffer(apiUrl, {
        'Accept': '*/*',
        'X-Kmanga-Hash': hash,
        'X-Kmanga-Is-Crawler': 'false',
        'X-Kmanga-Platform': '3',
        'Origin': 'https://kmanga.kodansha.com',
        'Referer': WIN.location.href
      });
      return JSON.parse(new TextDecoder().decode(buf));
    },

    getTitle: (fallbackId) => {
      const headerTtl = DOC.querySelector('h1.p-episode__header-ttl, .p-episode__header-ttl')?.textContent?.trim();
      return headerTtl ? cleanString(headerTtl) : `KManga_${fallbackId}`;
    }
  };

  // C. CIAO PLUS (Shogakukan)
  const CiaoPlusAdapter = {
    id: "ciaoplus",
    name: "Ciao Plus",
    engine: "BAMBI ENGINE",
    theme: { color: "#E84386", bg: "#ffffff", text: "#7D93D3", top: "89px" },

    isMatch: (url) => url.includes("ciao.shogakukan.co.jp") && /\/comics\/title\/\d+\/episode\/\d+/.test(new URL(url, WIN.location.href).pathname),

    getEpisodeId: () => WIN.location.pathname.match(/\/episode\/(\d+)/)?.[1] || "ciao_episode",

    resolveSeed: (rawSeed) => Number(rawSeed) >>> 0, // Ciao Plus dùng số nguyên trực tiếp

    fetchApiFallback: async (episodeId, Utils) => {
      const params = { version: "6.0.0", platform: "3", episode_id: String(episodeId) };
      const keys = Object.keys(params).sort();
      const arr = [];
      for (const k of keys) {
        arr.push(`${await sha256Hex(k)}_${await sha512Hex(String(params[k]))}`);
      }
      const hash = await sha512Hex(await sha256Hex(arr.join(',')));

      const apiUrl = `https://api.ciao.shogakukan.co.jp/web/episode/viewer?${new URLSearchParams(params).toString()}`;
      const buf = await Utils.fetchBuffer(apiUrl, {
        'Accept': 'application/json',
        'X-Bambi-Hash': hash,
        'X-Bambi-Is-Crawler': 'false'
      });
      return JSON.parse(new TextDecoder().decode(buf));
    },

    getTitle: (fallbackId) => {
      const s = DOC.querySelector('.p-episode__comic-ttl')?.textContent?.trim() || "";
      const e = DOC.querySelector('.p-episode__header-ttl')?.textContent?.trim() || "";
      return resolveCleanFileName(s, e, fallbackId);
    }
  };

  const ADAPTERS = [MagaPokeAdapter, KMangaAdapter, CiaoPlusAdapter];

  function resolveSiteAdapter() {
    const currentUrl = WIN.location.href;
    for (const adapter of ADAPTERS) {
      if (adapter.isMatch(currentUrl)) return adapter;
    }
    return null;
  }

  /* =========================================================================
   * 4. GIAO DIỆN UNIVERSAL UI 2 TẦNG
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;
    const adapter = state.currentAdapter || resolveSiteAdapter();

    if (typeof createUI === "function" && DOC.body && adapter) {
      const { theme, name, engine } = adapter;
      
      const uiConfig = {
        storagePrefix: "bambi-dl",
        title: name,
        themeColor: theme.color,
        themeBg: theme.bg,
        titleColor: theme.text,
        topOffset: theme.top,
        defaultJpgText: "Xuất file JPG (mặc định PNG)",
        onDownload: startDownload,
        onJpgChange: (checked) => {
          state.convertJpeg = checked;
          localStorage.setItem("bambi-dl:convert-jpeg", checked ? '1' : '0');
        }
      }

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${theme.text};letter-spacing:0.2px;">${name}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;">${engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  /* =========================================================================
   * 5. ĐỒNG BỘ DANH MỤC TRANG & GIẢI MÃ TẬP TRUNG QUA BAMBITOOLS
   * ========================================================================= */
  let syncPromise = null;
  let syncEpId = null;
  async function syncChapterData() {
    const adapter = state.currentAdapter || resolveSiteAdapter();
    const curEpId = adapter?.getEpisodeId();
    if (syncPromise && syncEpId && String(syncEpId) === String(curEpId)) {
      return syncPromise;
    }
    syncEpId = curEpId || null;
    const p = (async () => {
      try {
        await _syncChapterDataInternal();
      } finally {
        if (syncPromise === p) {
          syncPromise = null;
          syncEpId = null;
        }
      }
    })();
    syncPromise = p;
    return p;
  }

  async function _syncChapterDataInternal() {
    const adapter = state.currentAdapter || resolveSiteAdapter();
    if (!adapter) return;
    state.currentAdapter = adapter;

    const currentEpId = adapter.getEpisodeId();
    if (!currentEpId || currentEpId.includes("episode")) return;

    // Chỉ xóa cache nếu data cũ không khớp với chương hiện tại
    if (state.capturedApiData && String(state.capturedApiData.episode_id) !== String(currentEpId)) {
      state.capturedApiData = null;
    }

    let apiData = state.capturedApiData;

    // =========================================================================
    // 1. [CỨU TINH F5 - 0ms]: Kiểm tra bộ nhớ dùng chung (Inspector/Downloader) & cache
    // =========================================================================
    if (!apiData) {
      const sharedCached = SHARED.apiByEp[String(currentEpId)];
      if (isApiCacheFresh(sharedCached)) {
        apiData = sharedCached;
        state.capturedApiData = sharedCached;
      }
    }

    if (!apiData) {
      try {
        const rawCached = sessionStorage.getItem(`bambi_dl_cache_${currentEpId}`) || localStorage.getItem(`bambi_dl_cache_${currentEpId}`);
        if (rawCached) {
          const parsed = JSON.parse(rawCached);
          if (isApiCacheFresh(parsed)) {
            apiData = parsed;
            state.capturedApiData = parsed;
            SHARED.apiByEp[String(currentEpId)] = parsed;
          }
        }
      } catch(e) {}
    }

    // =========================================================================
    // 2. CHỜ GÓI TIN TỰ NHIÊN CỦA WEB:
    // - MagaPoke & Ciao Plus: Chờ tối đa 2200ms (kéo dài thêm nếu request của web đang in-flight để tránh 3106).
    // - KManga: Chờ tối đa 4500ms để web viewer qua VPN kịp phản hồi an toàn, tránh WAF/3106.
    // =========================================================================
    if (!apiData) {
      const baseWait = (adapter.id === "kmanga") ? 4500 : 2200;
      const startWait = Date.now();
      while (true) {
        if (adapter.getEpisodeId() !== currentEpId) return; // Đã chuyển sang tập khác
        apiData = state.capturedApiData || SHARED.apiByEp[String(currentEpId)];
        if (apiData && String(apiData.episode_id) === String(currentEpId)) {
          state.capturedApiData = apiData;
          break;
        }

        const elapsed = Date.now() - startWait;
        const isWebInFlight = state.pendingViewerEpId === String(currentEpId) && (Date.now() - state.pendingViewerAt < 5000);
        if (elapsed >= baseWait && !isWebInFlight) break;
        if (elapsed >= 6000) break;
        await sleep(100);
      }

      if (adapter.getEpisodeId() !== currentEpId) return;

      // KÍCH HOẠT FALLBACK QUA SHARED MUTEX (CHỐNG ĐỤNG ĐỘ 3106 VỚI INSPECTOR)
      if (!apiData || String(apiData.episode_id) !== String(currentEpId)) {
        const Utils = window.MangaUtils || globalThis.MangaUtils;
        const epKey = String(currentEpId);
        try {
          if (!SHARED.fallbackPromises[epKey]) {
            SHARED.fallbackPromises[epKey] = adapter.fetchApiFallback(currentEpId, Utils).finally(() => {
              delete SHARED.fallbackPromises[epKey];
            });
          }
          apiData = await SHARED.fallbackPromises[epKey];
          if (apiData && isApiCacheFresh(apiData)) {
            apiData.episode_id = epKey;
            state.capturedApiData = apiData;
            SHARED.apiByEp[epKey] = apiData;
          }
        } catch (e) {
          console.warn('[bambi-dl] Fallback error:', e);
        }
      }
    }

    const rawPages = apiData?.page_list || apiData?.pages || apiData?.data?.page_list;
    if (!apiData || !Array.isArray(rawPages) || rawPages.length === 0) return;

    if (currentEpId) {
      try { sessionStorage.setItem(`bambi_dl_cache_${currentEpId}`, JSON.stringify(apiData)); } catch(e) {}
    }

    const allPages = [];
    const seenUrls = new Set();
    let prCount = 0;
    let mainPageNo = 1;

    // Ảnh quảng cáo trước chương
    const prevAds = apiData.previous_advertisement_list || [];
    if (Array.isArray(prevAds)) {
      for (const ad of prevAds) {
        const u = ad.image_url || ad.url || ad.src || ad.image;
        if (u && !seenUrls.has(u)) { seenUrls.add(u); prCount++; allPages.push({ isPR: true, prNo: prCount, url: u }); }
      }
    }

    // Trang chính
    for (const url of rawPages) {
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      if (url.includes('/static/ads/') || url.includes('/ads/')) {
        prCount++;
        allPages.push({ isPR: true, prNo: prCount, url });
      } else {
        allPages.push({ isPR: false, pageNo: mainPageNo++, url });
      }
    }

    // Ảnh quảng cáo sau chương
    const postAds = apiData.post_advertisement_list || [];
    if (Array.isArray(postAds)) {
      for (const ad of postAds) {
        const u = ad.image_url || ad.url || ad.src || ad.image;
        if (u && !seenUrls.has(u)) { seenUrls.add(u); prCount++; allPages.push({ isPR: true, prNo: prCount, url: u }); }
      }
    }

    allPages.forEach(p => { if (p.isPR) p.singlePR = (prCount === 1); });

    const Tools = window.BambiTools || globalThis.BambiTools;
    const mangaId = apiData.title_id || apiData.mangaId || 0;
    const finalSeed = adapter.resolveSeed(apiData.scramble_seed, mangaId, currentEpId, Tools);

    let targetVer = 2;
    if (adapter.id === "kmanga") {
      targetVer = 1; // KManga luôn luôn chạy Ver 1
    } else if (adapter.id === "magapoke") {
      targetVer = 2; // MagaPoke luôn luôn chạy Ver 2
    } else if (adapter.id === "ciaoplus") {
      targetVer = (Number(apiData?.scramble_ver) === 1) ? 1 : 2; // Ciao Plus linh hoạt theo server
    }

    state.chapterData = {
      episodeId: String(currentEpId),
      seed: finalSeed,
      ver: targetVer,
      pages: allPages
    };

    const ui = getUI();
    if (ui && !state.running) {
      await sleep(100);
      ui.updateProgress({ completed: 0, total: allPages.length, status: "Sẵn sàng." });
      ui.setBusy(false);
    }
  }

  async function processBambiImage(item, seed, ver, isJpg) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.BambiTools || globalThis.BambiTools;

    const rawBuffer = await Utils.fetchBuffer(item.url);

    // 1. Ảnh PR: Giữ nguyên mảng byte gốc từ CDN
    if (item.isPR) {
      const ext = Utils.detectExt(rawBuffer);
      const fileName = item.singlePR ? `PR.${ext}` : `PR_${item.prNo}.${ext}`;
      return { fileName, data: new Uint8Array(rawBuffer) };
    }

    // 2. Trang truyện chính: Dùng bộ giải mã BambiTools
    if (seed) {
      const img = await Utils.loadImage(rawBuffer);
      const { canvas } = Tools.descrambleBambiCanvas(img, seed, ver);
      const mimeType = isJpg ? 'image/jpeg' : 'image/png';
      const outExt = isJpg ? 'jpg' : 'png';
      const blob = await new Promise(r => canvas.toBlob(r, mimeType, CONFIG.JPEG_QUALITY));
      canvas.width = 0; canvas.height = 0;
      return { fileName: `${String(item.pageNo).padStart(3, '0')}.${outExt}`, data: new Uint8Array(await blob.arrayBuffer()) };
    }

    const ext = isJpg ? 'jpg' : 'png';
    return { fileName: `${String(item.pageNo).padStart(3, '0')}.${ext}`, data: new Uint8Array(rawBuffer) };
  }

  /* =========================================================================
   * 6. TIẾN TRÌNH TẢI CHÍNH (4 LUỒNG TRONG RAM)
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const adapter = state.currentAdapter;
    const ui = getUI();

    if (!adapter) return;
    if (!state.chapterData?.pages?.length) await syncChapterData();
    if (!state.chapterData?.pages?.length) {
      if (ui) ui.updateProgress({ status: "Lỗi: Không lấy được dữ liệu trang." });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    const { pages, seed, ver, episodeId } = state.chapterData;
    const totalPages = pages.length;
    const useJpeg = Boolean(state.convertJpeg);

    try {
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      zip.addFile(`${episodeId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

      const tasks = pages.map(item => () => processBambiImage(item, seed, ver, useJpeg));
      const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
        if (ui) ui.updateProgress({ completed, total, status: "Đang tải..." });
      });

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
      await sleep(50);

      for (const res of results) {
        if (res?.data) zip.addFile(res.fileName, res.data);
      }

      const zipName = `${adapter.getTitle(episodeId)}.zip`;
      zip.download(zipName);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
        ui.setBusy(false);
      }
    } catch (e) {
      console.error("[bambi-dl] Download failed:", e);
      if (ui) ui.updateProgress({ status: `Lỗi: ${e?.message || e}` });
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 7. KHỞI CHẠY VÀ THEO DÕI SPA ROUTE
   * ========================================================================= */
  async function boot() {
    // Khóa ngay ID/URL trước khi chờ DOC.body để chặn RouteWatcher bắn trùng trong lúc Nuxt hydration
    const preAdapter = resolveSiteAdapter();
    if (preAdapter) {
      state.currentAdapter = preAdapter;
      const preEpId = preAdapter.getEpisodeId();
      if (preEpId && !preEpId.includes("episode")) {
        state.lastEpisodeId = preEpId;
        state.lastUrl = WIN.location.href;
      }
    }

    while (!DOC.body) await sleep(20);

    const adapter = resolveSiteAdapter();
    state.currentAdapter = adapter;
    const ui = getUI();

    if (!adapter) {
      if (ui?.panel) ui.panel.style.display = "none";
      return;
    }

    const curEpId = adapter.getEpisodeId();
    if (!curEpId || curEpId.includes("episode")) {
      if (ui?.panel) ui.panel.style.display = "none";
      return;
    }

    // Đánh dấu ngay ID và URL hiện tại để chặn RouteWatcher kích hoạt nhầm khi Nuxt/Vue hydration
    state.lastEpisodeId = curEpId;
    state.lastUrl = WIN.location.href;

    const currentToken = ++state.bootGeneration;

    if (ui?.panel) {
      ui.panel.style.display = "block";
      // Nếu đã có sẵn chapterData của đúng tập này (ví dụ F5 hoặc vừa bắt gói tin), không giật UI về "Đang kiểm tra..."
      if (!state.chapterData || String(state.chapterData.episodeId) !== String(curEpId)) {
        ui.setBusy(true);
        ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
      }
    }

    try {
      await syncChapterData();
      if (currentToken !== state.bootGeneration) return; // Đã có phiên boot mới hơn, dừng lại

      if (!state.chapterData?.pages?.length) {
        throw new Error("Không thể trích xuất trang truyện (Chương bị khóa hoặc lỗi kết nối).");
      }
    } catch (err) {
      if (currentToken !== state.bootGeneration) return;
      console.error("[bambi-dl] Boot error:", err);
      // Chỉ hiện lỗi nếu sau cùng vẫn chưa có dữ liệu trang
      if (ui && !state.chapterData?.pages?.length) {
        ui.updateProgress({ status: "Lỗi: " + (err?.message || "Không thể tải trang.") });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === "function") {

    watchRoute((newUrl) => {
      const adapter = resolveSiteAdapter();

      if (!adapter) {
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = "none";
        state.chapterData = null;
        state.capturedApiData = null;
        state.lastEpisodeId = "";
        state.lastUrl = "";
        state.running = false;
        return;
      }

      state.currentAdapter = adapter;
      const curEpId = adapter.getEpisodeId();
      if (!curEpId || curEpId.includes("episode")) return;

      // Tuyệt đối không reset hay chạy lại boot nếu vẫn đang ở cùng 1 chương (tránh nuốt gói tin khi Vue/Nuxt hydration)
      if (state.lastEpisodeId === curEpId || (state.chapterData && String(state.chapterData.episodeId) === String(curEpId))) {
        state.lastUrl = newUrl;
        return;
      }

      state.lastUrl = newUrl;
      state.lastEpisodeId = curEpId;
      state.chapterData = null;
      state.running = false;

      // Chỉ xóa capturedApiData nếu nó là của tập cũ, không xóa nhầm gói tin mới vừa hứng được
      if (state.capturedApiData && curEpId && String(state.capturedApiData.episode_id) !== String(curEpId)) {
        state.capturedApiData = null;
      }

      const ui = getUI();
      if (ui) {
        ui.setBusy(true);
        ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
      }
      boot();
    });
  }
  boot();
})();