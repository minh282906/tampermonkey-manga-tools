// ==UserScript==
// @name         Bambi Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      3.0.0
// @description  Inspector soi ma trận hoán vị 4x4 PRNG Xorshift32 và tải đối chiếu 2 bản ảnh cho toàn bộ hệ sinh thái Bambi Engine (MagaPoke, K MANGA, Ciao Plus).
// @author       anonymous & AI
// @match        https://pocket.shonenmagazine.com/*
// @match        https://kmanga.kodansha.com/*
// @match        https://ciao.shogakukan.co.jp/comics/title/*/episode/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/BambiTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function bambiInspector() {
  'use strict';
  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  let capturedApi = null;
  let magaPokeClientId = "";
  let pendingViewerEpId = null;
  let pendingViewerAt = 0;
  let bootGeneration = 0;
  let activeBootEpId = "";
  let lastUrl = location.href;
  let lastEpId = "";

  const SHARED = (WIN.__bambiBridge = WIN.__bambiBridge || {
    apiByEp: {},
    fallbackPromises: {}
  });

  function getMagaPokeClientId() {
    if (magaPokeClientId) return magaPokeClientId;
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

  /* =========================================================================
   * 1. HOOK THUẦN TÚY NHƯ KODANSHA-INSPECTOR GỐC (0% XUNG ĐỘT MẠNG)
   * ========================================================================= */
  const origFetch = typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : null;
  if (origFetch && !WIN.fetch.__bambi_insp_hooked) {
    const hookedFetch = async function(...args) {
      const rawTarget = args[0];
      const u = typeof rawTarget === 'string'
        ? rawTarget
        : (rawTarget?.url || rawTarget?.href || (rawTarget instanceof URL ? rawTarget.href : String(rawTarget || '')));

      try {
        const hdrs = args[1]?.headers || rawTarget?.headers;
        if (hdrs) {
          const cid = typeof hdrs.get === 'function'
            ? hdrs.get('x-manga-client-id')
            : (hdrs['x-manga-client-id'] ?? hdrs['X-Manga-Client-Id']);
          if (cid !== undefined && cid !== null && String(cid) !== '') {
            magaPokeClientId = String(cid);
            try { sessionStorage.setItem('bambi_mp_cid', magaPokeClientId); } catch (e) {}
          }
        }
      } catch (e) {}

      const isViewerReq = u.includes('/web/episode/viewer');
      const epMatch = isViewerReq ? u.match(/[?&]episode_id=(\d+)/) : null;
      const reqEpId = epMatch ? epMatch[1] : (isViewerReq ? getSiteInfo()?.epId : '');
      if (isViewerReq && reqEpId) {
        pendingViewerEpId = String(reqEpId);
        pendingViewerAt = Date.now();
      }

      let res;
      try {
        res = await origFetch.apply(this, args);
      } finally {
        if (isViewerReq && reqEpId && pendingViewerEpId === String(reqEpId)) {
          pendingViewerEpId = null;
        }
      }

      try {
        if (isViewerReq) {
          res.clone().json().then(d => {
            if (d?.page_list || d?.pages || d?.data?.page_list) {
              const targetId = String(d.episode_id || reqEpId || '');
              if (targetId) {
                d.episode_id = targetId;
                SHARED.apiByEp[targetId] = d;
                // Lưu vào cache theo đúng ID để F5 có ngay tại 0ms
                try { sessionStorage.setItem(`bambi_insp_cache_${targetId}`, JSON.stringify(d)); } catch(e) {}
                try { localStorage.setItem(`bambi_insp_cache_${targetId}`, JSON.stringify(d)); } catch(e) {}
              }
              capturedApi = d;
              // Chỉ gọi boot() nếu hiện tại chưa có boot() đang đợi đúng tập này hoặc chưa dựng UI
              const curSite = getSiteInfo();
              if (curSite?.epId && (!targetId || targetId === String(curSite.epId))) {
                if (activeBootEpId !== String(curSite.epId) && !DOC.getElementById('manga-inspector-root')) {
                  boot();
                }
              }
            }
          }).catch(() => {});
        }
      } catch (e) {}
      return res;
    };
    hookedFetch.__bambi_insp_hooked = true;
    WIN.fetch = hookedFetch;
  }

  /* =========================================================================
   * BỘ BĂM HASH & FALLBACK ĐỘC LẬP CHO INSPECTOR (TỰ LẤY DATA KHI WEB KHÔNG RENDER)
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

  async function fetchBambiInspectorFallback(site) {
    const Utils = WIN.MangaUtils || window.MangaUtils;
    if (!Utils) return null;

    try {
      // 1. Ciao Plus Fallback
      if (site.isCiao) {
        const params = { version: "6.0.0", platform: "3", episode_id: String(site.epId) };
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
      }

      // 2. MagaPoke Fallback
      if (!site.isKManga && !site.isCiao) {
        const kHash = await sha256Hex('episode_id');
        const vHash = await sha512Hex(String(site.epId));
        const part1 = await sha256Hex(`${kHash}_${vHash}`);
        const empty256 = await sha256Hex('');
        const empty512 = await sha512Hex('');
        const hash = await sha512Hex(`${part1}${empty256}_${empty512}`);
        const apiUrl = `https://se-api.pocket.shonenmagazine.com/web/episode/viewer?episode_id=${site.epId}`;
        const headers = {
          'Accept': 'application/json',
          'X-Manga-Hash': hash,
          'X-Manga-Is-Crawler': 'false',
          'X-Manga-Platform': '3',
          'X-Manga-Client-Id': getMagaPokeClientId()
        };
        if (origFetch) {
          try {
            const res = await origFetch(apiUrl, { method: 'GET', credentials: 'include', headers });
            if (res.ok) return await res.json();
          } catch (e) {}
        }
        const buf = await Utils.fetchBuffer(apiUrl, headers);
        return JSON.parse(new TextDecoder().decode(buf));
      }
    } catch (e) {
      console.warn("[bambi-insp] Fallback error:", e);
    }
    return null;
  }

  /* =========================================================================
   * 2. BỘ CẤU HÌNH CHO 3 NỀN TẢNG (MAGAPOKE, K MANGA, CIAO PLUS)
   * ========================================================================= */
  function getSiteInfo() {
    const host = location.hostname;
    const path = location.pathname;
    const m = path.match(/\/episode\/(\d+)/);
    const epId = m ? m[1] : "";

    if (host.includes('pocket.shonenmagazine.com') && epId) {
      return { id: "magapoke", title: "BAMBI ENGINE (MAGAPOKE)", epId, isKManga: false, isCiao: false };
    }
    if (host.includes('kmanga.kodansha.com') && epId) {
      return { id: "kmanga", title: "BAMBI ENGINE (K MANGA)", epId, isKManga: true, isCiao: false };
    }
    if (host.includes('ciao.shogakukan.co.jp') && path.includes('/comics/title/')) {
      return { id: "ciaoplus", title: "BAMBI ENGINE (CIAO PLUS)", epId, isKManga: false, isCiao: true };
    }
    return null;
  }

  /* =========================================================================
   * 3. TÁI TẠO ĐỒ HỌA THEO TAXONOMY NHÓM 2 (GIỮ VIỀN NGUYÊN VẸN)
   * ========================================================================= */
  function descrambleBambiInspector(img, seed, ver = 2) {
    const Tools = WIN.BambiTools || window.BambiTools;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const { canvas: sharpCanvas, blockDim, gridW, gridH } = Tools.descrambleBambiCanvas(img, seed, ver);
    const dummyW = w - gridW;
    const dummyH = h - gridH;

    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = w; visualCanvas.height = h;
    const vCtx = visualCanvas.getContext('2d', { alpha: false });
    vCtx.imageSmoothingEnabled = false;
    vCtx.drawImage(sharpCanvas, 0, 0);

    if (dummyW > 0 || dummyH > 0) {
      vCtx.strokeStyle = '#ff007f';
      vCtx.lineWidth = 2;
      vCtx.strokeRect(0, 0, gridW, gridH);
    }

    vCtx.strokeStyle = '#00ffff';
    vCtx.lineWidth = 4;
    vCtx.strokeRect(0, 0, w, h);

    const dummyText = (dummyW > 0 || dummyH > 0)
      ? `Mép giữ nguyên: ${dummyW}px phải, ${dummyH}px đáy (Không xáo trộn)`
      : `Khớp 100% không có viền thừa`;

    return {
      rawW: w, rawH: h, gridW, gridH, dummyText,
      visualCanvas, sharpCanvas, img
    };
  }

  /* =========================================================================
   * 4. HÀM BOOT: ĐỢI ĐÚNG GÓI TIN CỦA TẬP ĐANG MỞ (FIX DỨT ĐIỂM CHẬM 1 NHỊP)
   * ========================================================================= */
  async function boot() {
    const preSite = getSiteInfo();
    if (preSite?.epId) {
      lastEpId = preSite.epId;
      lastUrl = location.href;
    }

    const currentToken = ++bootGeneration;

    while (!DOC.body) await sleep(50);
    if (currentToken !== bootGeneration) return;

    const site = getSiteInfo();
    DOC.getElementById('manga-inspector-root')?.remove();

    if (!site || !site.epId) {
      activeBootEpId = "";
      return;
    }

    lastEpId = site.epId;
    lastUrl = location.href;
    activeBootEpId = String(site.epId);

    try {
      let apiData = null;

      // 1. Kiểm tra RAM / Shared Bridge: Nếu trùng đúng tập hiện tại
      if (capturedApi && String(capturedApi.episode_id || '') === String(site.epId)) {
        apiData = capturedApi;
      } else if (isApiCacheFresh(SHARED.apiByEp[String(site.epId)])) {
        apiData = SHARED.apiByEp[String(site.epId)];
        capturedApi = apiData;
      }

      // 2. [CỨU TINH F5 - 0ms]: Đọc ngay từ sessionStorage hoặc localStorage nếu URL còn hạn
      if (!apiData) {
        try {
          const rawCached = sessionStorage.getItem(`bambi_insp_cache_${site.epId}`) || localStorage.getItem(`bambi_insp_cache_${site.epId}`);
          if (rawCached) {
            const parsed = JSON.parse(rawCached);
            if (isApiCacheFresh(parsed)) {
              apiData = parsed;
              capturedApi = parsed;
              SHARED.apiByEp[String(site.epId)] = parsed;
            }
          }
        } catch(e) {}
      }

      // 3. Nếu chuyển sang tập mới chưa có cache: Đợi gói tin tự nhiên của web (2900ms lệch nhịp sau Downloader, 5000ms cho KManga)
      if (!apiData) {
        const baseWait = site.isKManga ? 5000 : 2900;
        const startWait = Date.now();
        while (true) {
          if (currentToken !== bootGeneration) return;
          if (capturedApi && String(capturedApi.episode_id || '') === String(site.epId)) {
            apiData = capturedApi;
            break;
          }
          if (isApiCacheFresh(SHARED.apiByEp[String(site.epId)])) {
            apiData = SHARED.apiByEp[String(site.epId)];
            capturedApi = apiData;
            break;
          }
          const elapsed = Date.now() - startWait;
          const isWebInFlight = pendingViewerEpId === String(site.epId) && (Date.now() - pendingViewerAt < 5000);
          if (elapsed >= baseWait && !isWebInFlight) break;
          if (elapsed >= 6500) break;
          await sleep(100);
        }
      }

      if (currentToken !== bootGeneration) return;

      // 4. [TỰ CỨU KHI WEB KHÔNG TỰ GỌI]: Dùng Shared Mutex tránh bắn đè 3106 với Downloader
      if (!apiData || String(apiData.episode_id || '') !== String(site.epId)) {
        const epKey = String(site.epId);
        if (!SHARED.fallbackPromises[epKey]) {
          SHARED.fallbackPromises[epKey] = fetchBambiInspectorFallback(site).finally(() => {
            delete SHARED.fallbackPromises[epKey];
          });
        }
        apiData = await SHARED.fallbackPromises[epKey];
        if (currentToken !== bootGeneration) return;
        if (apiData && isApiCacheFresh(apiData)) {
          apiData.episode_id = epKey;
          capturedApi = apiData;
          SHARED.apiByEp[epKey] = apiData;
          try { sessionStorage.setItem(`bambi_insp_cache_${epKey}`, JSON.stringify(apiData)); } catch(e) {}
          try { localStorage.setItem(`bambi_insp_cache_${epKey}`, JSON.stringify(apiData)); } catch(e) {}
        }
      }

      const rawPages = apiData?.page_list || apiData?.pages || apiData?.data?.page_list || [];
      if (!rawPages.length) return;

      const Tools = WIN.BambiTools || window.BambiTools;
      const mangaId = Number(apiData.title_id || apiData.mangaId || 0);
      const rawSeed = apiData.scramble_seed || apiData.seed || "";
      let finalSeed = 0;

      if (site.isCiao) {
        finalSeed = Number(rawSeed) >>> 0;
      } else {
        const charset = site.isKManga
          ? (mangaId % 2 === 0 ? Tools.CHARSETS.KMANGA_EVEN : Tools.CHARSETS.KMANGA_ODD)
          : (mangaId % 2 === 0 ? Tools.CHARSETS.MAGAPOKE_EVEN : Tools.CHARSETS.MAGAPOKE_ODD);
        finalSeed = Tools.parseCharsetSeed(rawSeed, charset, mangaId, site.epId);
      }

      let ver = 2;
      if (site.isKManga) {
        ver = 1; // KManga luôn luôn chạy Ver 1
      } else if (site.isCiao) {
        ver = (Number(apiData?.scramble_ver) === 1) ? 1 : 2; // Ciao Plus linh hoạt theo server
      } else {
        ver = 2; // MagaPoke luôn luôn chạy Ver 2
      }

      const createUI = window.createInspectorUI || globalThis.createInspectorUI;
      createUI({
        title: site.title,
        totalPages: rawPages.length,
        onPreview: async (pNo, onSuccess, onError) => {
          const imgUrl = rawPages[pNo - 1];
          if (!imgUrl) return onError("Trang không tồn tại!");
          try {
            const Utils = WIN.MangaUtils || window.MangaUtils;
            const rawBuf = await Utils.fetchBuffer(imgUrl);
            const ext = Utils.detectExt(rawBuf);
            const mime = Utils.detectMimeType(rawBuf);
            const img = await Utils.loadImage(rawBuf, mime);
            const res = descrambleBambiInspector(img, finalSeed, ver);

            onSuccess({ ...res, rawExt: ext.toUpperCase(), rawBuf }, pNo);
          } catch (e) { onError(e?.message || String(e)); }
        },
        onDownload: async (pageArray, fmt, quality, statusText, btn) => {
          btn.disabled = true;
          try {
            const Utils = WIN.MangaUtils || window.MangaUtils;
            const mimeType = fmt === 'png' ? 'image/png' : (fmt === 'webp' ? 'image/webp' : 'image/jpeg');

            if (pageArray.length === 1) {
              const pNo = pageArray[0];
              const imgUrl = rawPages[pNo - 1];
              const rawBuf = await Utils.fetchBuffer(imgUrl);
              const ext = Utils.detectExt(rawBuf);
              const mime = Utils.detectMimeType(rawBuf);
              const img = await Utils.loadImage(rawBuf, mime);
              const res = descrambleBambiInspector(img, finalSeed, ver);

              const a1 = DOC.createElement('a'); a1.href = URL.createObjectURL(new Blob([rawBuf], { type: mime }));
              a1.download = `Bambi_Trang_${pNo}_raw.${ext}`; a1.click();

              const a2 = DOC.createElement('a');
              a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality)));
              a2.download = `Bambi_Trang_${pNo}_decoded.${fmt}`; a2.click();

              statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
            } else {
              const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
              const zip = new ZipClass();

              for (let i = 0; i < pageArray.length; i++) {
                const pNo = pageArray[i];
                statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
                const imgUrl = rawPages[pNo - 1];
                const rawBuf = await Utils.fetchBuffer(imgUrl);
                const ext = Utils.detectExt(rawBuf);
                const mime = Utils.detectMimeType(rawBuf);
                const img = await Utils.loadImage(rawBuf, mime);
                const res = descrambleBambiInspector(img, finalSeed, ver);

                const sharpBlob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
                zip.addFile(`1_raw/${String(pNo).padStart(3, '0')}.${ext}`, new Uint8Array(rawBuf));
                zip.addFile(`2_decoded/${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await sharpBlob.arrayBuffer()));
              }

              statusText.textContent = `Đang đóng gói file ZIP...`;
              await sleep(60);
              zip.download(`Bambi_Compare_${site.id}_${pageArray[0]}-${pageArray[pageArray.length - 1]}.zip`);
              statusText.textContent = `✅ Đã xuất xong file ZIP đối chiếu!`;
            }
          } catch (e) {
            statusText.textContent = `❌ ${e?.message || String(e)}`;
          } finally {
            btn.disabled = false;
          }
        }
      });
    } finally {
      if (currentToken === bootGeneration) {
        activeBootEpId = "";
      }
    }
  }

  /* =========================================================================
   * 5. THEO DÕI ĐỔI URL (SPA) TỨC THÌ
   * ========================================================================= */
  const checkRoute = () => {
    const site = getSiteInfo();
    const curEpId = site?.epId || "";
    if (location.href !== lastUrl || (curEpId && curEpId !== lastEpId)) {
      if (curEpId && curEpId === lastEpId && DOC.getElementById('manga-inspector-root')) {
        lastUrl = location.href;
        return;
      }
      lastUrl = location.href;
      lastEpId = curEpId;
      boot();
    }
  };
  const origPush = history.pushState;
  if (typeof origPush === 'function') {
    history.pushState = function(...args) { origPush.apply(this, args); checkRoute(); };
  }
  const origReplace = history.replaceState;
  if (typeof origReplace === 'function') {
    history.replaceState = function(...args) { origReplace.apply(this, args); checkRoute(); };
  }
  window.addEventListener("popstate", checkRoute);
  window.addEventListener("hashchange", checkRoute);
  setInterval(checkRoute, 400);

  boot();
})();