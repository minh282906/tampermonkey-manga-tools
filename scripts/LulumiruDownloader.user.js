// ==UserScript==
// @name         Lulumiru Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://lulumiru.com/favicon.ico
// @description  Tải manga trên Lulumiru / ルルミル (lulumiru.com).
// @author       anonymous & AI
// @match        https://lulumiru.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      lulumiru.com
// @connect      *.kakaocdn.net
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LulumiruDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LulumiruDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/LulumiruTools.js
// ==/UserScript==

(function lulumiruUniversalDownloader() {
  'use strict';

  /* =========================================================================
   * CẤU HÌNH HỆ THỐNG
   * ========================================================================= */
  const CONFIG = {
    MAX_CONCURRENT: 4, // Tối ưu ghép Canvas 50px trong RAM
    JPEG_QUALITY: 1.0,
    TILE_SIZE: 50
  };

  const WIN = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const initialHref = WIN.location.origin + WIN.location.pathname + WIN.location.search;

  const state = {
    running: false,
    viewerData: null,
    pages: null,
    ui: null,
    convertJpeg: false,
    lastEpisodeId: "",
    bootSeq: 0,
    capturedByEp: new Map()
  };

  function getTools() {
    return WIN.LulumiruTools || globalThis.LulumiruTools;
  }

  /* =========================================================================
   * 1. GIAO DIỆN UNIVERSAL UI (THEME TÍM LULUMIRU #7A0AEF)
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === "function" && DOC.body) {
      const uiConfig = {
        storagePrefix: "lulumiru-dl",
        title: "ルルミル",
        engine: "KAKAO APOLLO",
        themeColor: "#7a0aef",
        themeBg: "#18181b",
        titleColor: "#c084fc",
        btnBg: "#7a0aef",
        btnColor: "#ffffff",
        tabBg: "#7a0aef",
        tabColor: "#ffffff",
        topOffset: "60px",
        onDownload: startDownload,
        onJpgChange: (checked) => { state.convertJpeg = checked; }
      };

      state.ui = createUI(uiConfig);
      state.convertJpeg = Boolean(state.ui?.jpgInput?.checked);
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

  /* =========================================================================
   * 2. BỘ HỖ TRỢ ĐỊNH TUYẾN, TIÊU ĐỀ & BÓC TÁCH RSC NEXT.JS
   * ========================================================================= */
  function getCleanUrl() {
    return WIN.location.origin + WIN.location.pathname + WIN.location.search;
  }

  function isViewerUrl(urlStr) {
    const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
    return /^\/viewer\/\d+\/\d+/i.test(pathname);
  }

  function getExpectedEpisodeId(urlStr) {
    const Tools = getTools();
    if (Tools?.getExpectedEpisodeId) {
      return Tools.getExpectedEpisodeId(urlStr || WIN.location.pathname, WIN.location.origin);
    }
    const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
    const m = pathname.match(/\/viewer\/\d+\/(\d+)/i);
    return m ? m[1] : null;
  }

  function cleanString(str) {
    if (!str) return "";
    return String(str)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版))[^】]*】/gi, '')
      .replace(/[（(][^）)]*(?:期間限定|無料)[^）)]*[）)]/gi, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function getCleanTitle(viewerData, episodeId) {
    const rawSeries = viewerData?.product?.title || "";
    const seriesTitle = cleanString(rawSeries);
    const rawDocTitle = DOC.title || "";

    // 1. Ưu tiên bóc phần [Tập/Chap] từ document.title: "「息できないのは君のせい:1巻」 ビューア | ..."
    let docEpPart = "";
    const strippedDoc = rawDocTitle.replace(/\s*ビューア\s*[|｜].*$/i, '').trim();
    const docBracket = strippedDoc.match(/「([^」]+)」/);
    if (docBracket) {
      let inner = docBracket[1].trim();
      if (rawSeries && inner.startsWith(rawSeries)) {
        inner = inner.slice(rawSeries.length).replace(/^[:：\s]+/, '').trim();
      } else if (seriesTitle && cleanString(inner).startsWith(seriesTitle)) {
        const idx = inner.indexOf(':');
        const idxFull = inner.indexOf('：');
        const sepIdx = (idx !== -1 && (idxFull === -1 || idx < idxFull)) ? idx : idxFull;
        if (sepIdx !== -1) inner = inner.slice(sepIdx + 1).trim();
      } else {
        const colonMatch = inner.match(/^.*?[:：]\s*(.+)$/);
        if (colonMatch) inner = colonMatch[1].trim();
      }
      docEpPart = cleanString(inner);
    }

    // 2. Dự phòng từ episode.title (khử lặp tên truyện & bỏ tag rác)
    let epTitle = cleanString(viewerData?.episode?.title || "");
    if (seriesTitle && epTitle.startsWith(seriesTitle)) {
      epTitle = cleanString(epTitle.slice(seriesTitle.length));
    }

    // 3. Dự phòng ghép từ order_value + episode_type ("V" -> 巻, "E" -> 話)
    let synthEp = "";
    const ord = viewerData?.episode?.order_value;
    const epType = viewerData?.episode?.episode_type;
    if (ord !== undefined && ord !== null && ord !== "") {
      synthEp = epType === "V" ? `${ord}巻` : (epType === "E" ? `第${ord}話` : String(ord));
    }

    const finalEp = (docEpPart && docEpPart !== seriesTitle)
      ? docEpPart
      : ((epTitle && epTitle !== seriesTitle) ? epTitle : synthEp);

    if (seriesTitle && finalEp) return `${seriesTitle} - ${finalEp}`;
    return seriesTitle || finalEp || `Lulumiru_${episodeId}`;
  }

  // Hook fetch ở document-start để đón dữ liệu khi chuyển chap SPA (Server Action / RSC)
  function installFetchHook() {
    if (WIN.__lulumiruDlFetchHooked || typeof WIN.fetch !== 'function') return;
    WIN.__lulumiruDlFetchHooked = true;
    const origFetch = WIN.fetch;

    WIN.fetch = function(...args) {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      const promise = origFetch.apply(this, args);
      if (reqUrl && (reqUrl.includes('/viewer/') || reqUrl.includes('_rsc='))) {
        const epAtCall = getExpectedEpisodeId(reqUrl) || getExpectedEpisodeId();
        promise.then(res => {
          try {
            const Tools = getTools();
            if (!res || !res.ok || !Tools) return;
            res.clone().text().then(txt => {
              const parsed = Tools.parseViewerPayloadFromText(txt, epAtCall);
              const cacheEpId = parsed?.episode_id ? String(parsed.episode_id) : (epAtCall ? String(epAtCall) : '');
              if (parsed && cacheEpId) {
                state.capturedByEp.set(cacheEpId, parsed);
              }
            }).catch(() => {});
          } catch (e) {}
        }).catch(() => {});
      }
      return promise;
    };
  }
  installFetchHook();

  async function resolveViewerData(expectedEpId) {
    const Tools = getTools();
    if (!Tools) return null;

    if (expectedEpId && state.capturedByEp.has(String(expectedEpId))) {
      return state.capturedByEp.get(String(expectedEpId));
    }

    const curHref = getCleanUrl();
    // 1. Lần mở đầu tiên của tab: đọc trực tiếp từ <script> nhúng sẵn trong HTML (0ms)
    if (curHref === initialHref) {
      for (let attempt = 0; attempt < 25; attempt++) {
        const scripts = Array.from(DOC.scripts || []);
        for (const s of scripts) {
          const txt = s.textContent || '';
          if (!txt.includes('kakaocdn.net')) continue;
          const parsed = Tools.parseViewerPayloadFromText(txt, expectedEpId);
          if (parsed) return parsed;
        }
        if (DOC.readyState !== 'loading' && attempt >= 5) break;
        await sleep(80);
      }
    }

    // 2. Chuyển trang SPA: chờ dữ liệu từ fetch hook theo episode_id rồi fallback kéo HTML tươi
    if (curHref !== initialHref && expectedEpId) {
      for (let i = 0; i < 15; i++) {
        if (state.capturedByEp.has(String(expectedEpId))) {
          return state.capturedByEp.get(String(expectedEpId));
        }
        await sleep(100);
      }
    }

    try {
      const res = await WIN.fetch(curHref, { credentials: 'include', cache: 'no-store' });
      if (res.ok) {
        const html = await res.text();
        const parsed = Tools.parseViewerPayloadFromText(html, expectedEpId);
        if (parsed) return parsed;
      }
    } catch (e) {}

    return null;
  }

  function buildPageList(viewerData) {
    const Tools = getTools();
    const isScrambled = viewerData?.is_scrambled === 'Y';
    const rawList = Array.isArray(viewerData?.img) ? viewerData.img : [];
    const pages = [];
    for (const item of rawList) {
      const url = Tools ? Tools.normalizeImageUrl(item?.path || item?.src || item?.url) : '';
      if (!url || (!url.includes('/dna/') && !url.includes('kakaocdn.net'))) continue;
      pages.push({
        pageNo: pages.length + 1,
        url,
        width: item.width || 0,
        height: item.height || 0,
        isScrambled
      });
    }
    return pages;
  }

  /* =========================================================================
   * 3. GIẢI MÃ Ô VUÔNG 50PX TRONG RAM & ĐÓNG GÓI PUREZIPWRITER
   * ========================================================================= */
  async function processLulumiruImage(rawBuffer, pageObj, isJpg) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.LulumiruTools || globalThis.LulumiruTools;

    if (!pageObj.isScrambled) {
      const ext = Utils.detectExt(rawBuffer);
      if (!ext) throw new Error(`Không nhận diện được định dạng ảnh trang ${pageObj.pageNo}`);
      if (!isJpg || ext === 'jpg') {
        return { fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`, data: new Uint8Array(rawBuffer) };
      }
    }

    const mime = Utils.detectMimeType(rawBuffer);
    const img = await Utils.loadImage(rawBuffer, mime);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error(`Kích thước ảnh trang ${pageObj.pageNo} không hợp lệ.`);

    const outCanvas = DOC.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const ctx = outCanvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    const seed = pageObj.isScrambled && Tools ? Tools.computeSeed(pageObj.url) : '';
    if (pageObj.isScrambled && Tools && seed) {
      const geom = Tools.calculateCoords(w, h, seed, CONFIG.TILE_SIZE);
      for (const c of geom.coords) {
        ctx.drawImage(
          img,
          c.srcX, c.srcY, c.width, c.height,
          c.destX, c.destY, c.width, c.height
        );
      }
    } else {
      ctx.drawImage(img, 0, 0, w, h);
    }

    const mimeType = isJpg ? 'image/jpeg' : 'image/png';
    const outExt = isJpg ? 'jpg' : 'png';
    const blob = await new Promise(r => outCanvas.toBlob(r, mimeType, CONFIG.JPEG_QUALITY));
    outCanvas.width = 0;
    outCanvas.height = 0;

    return {
      fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${outExt}`,
      data: new Uint8Array(await blob.arrayBuffer())
    };
  }

  async function startDownload() {
    if (state.running) return;
    const ui = getUI();

    const expectedEpId = getExpectedEpisodeId();
    if (!expectedEpId) {
      if (ui) ui.updateProgress({ status: "Lỗi: Không tìm thấy ID tập truyện." });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: "Đang tải..." });

      let viewerData = state.viewerData;
      let pages = state.pages;
      if (!viewerData || !pages?.length) {
        viewerData = await resolveViewerData(expectedEpId);
        pages = buildPageList(viewerData);
        state.viewerData = viewerData;
        state.pages = pages;
      }

      const totalPages = pages.length;
      if (!totalPages) throw new Error("Không tìm thấy danh sách trang truyện.");

      const useJpeg = Boolean(state.convertJpeg);
      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      const epId = String(viewerData?.episode_id || expectedEpId);
      zip.addFile(`${epId}.txt`, new Uint8Array(0));

      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

      const tasks = pages.map((pageObj) => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { "Referer": "https://lulumiru.com/" });
        return await processLulumiruImage(rawBuffer, pageObj, useJpeg);
      });

      const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
        if (ui) ui.updateProgress({ completed, total, status: "Đang tải..." });
      });

      let savedCount = 0;
      for (const res of results) {
        if (res?.data) {
          zip.addFile(res.fileName, res.data);
          savedCount++;
        }
      }

      if (savedCount === 0) {
        throw new Error("Không thể tải trang ảnh nào. Hãy kiểm tra lại kết nối.");
      }

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
      await sleep(50);

      const zipName = `${getCleanTitle(viewerData, epId)}.zip`;
      zip.download(zipName);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: "Lỗi: " + (err?.message || err) });
      console.error("[lulumiru-dl] Download error:", err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 4. KHỞI CHẠY & THEO DÕI ROUTE SPA NEXT.JS
   * ========================================================================= */
  async function boot() {
    const runId = ++state.bootSeq;
    while (!DOC.body) await sleep(20);
    if (runId !== state.bootSeq) return;
    const ui = getUI();

    if (!isViewerUrl()) {
      if (ui?.panel) ui.panel.style.display = "none";
      return;
    }

    const expectedEpId = getExpectedEpisodeId();
    if (expectedEpId) state.lastEpisodeId = expectedEpId;

    if (ui?.panel) {
      ui.panel.style.display = "block";
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
    }

    try {
      const viewerData = await resolveViewerData(expectedEpId);
      if (runId !== state.bootSeq) return;

      const pages = buildPageList(viewerData);
      if (!pages.length) {
        throw new Error("Không tìm thấy dữ liệu trang Lulumiru.");
      }

      state.viewerData = viewerData;
      state.pages = pages;

      let formatExt;
      if (viewerData?.is_scrambled !== 'Y') {
        const Utils = window.MangaUtils || globalThis.MangaUtils;
        const firstBuf = await Utils.fetchBuffer(pages[0].url, { "Referer": "https://lulumiru.com/" });
        if (runId !== state.bootSeq) return;
        formatExt = Utils.detectExt(firstBuf);
      }

      await sleep(80);
      if (runId !== state.bootSeq) return;

      if (ui) {
        ui.updateProgress({
          completed: 0,
          total: pages.length,
          status: "Sẵn sàng.",
          ...(formatExt ? { format: formatExt } : {})
        });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error("[lulumiru-dl] Boot error:", err);
      if (ui) {
        ui.updateProgress({ status: "Lỗi: " + (err?.message || "không thể khởi tạo.") });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === "function") {
    watchRoute(() => {
      if (!isViewerUrl()) {
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = "none";
        state.viewerData = null;
        state.pages = null;
        state.lastEpisodeId = "";
        state.running = false;
        return;
      }

      const currentEpId = getExpectedEpisodeId();
      if (state.lastEpisodeId && state.lastEpisodeId === currentEpId) return;

      state.lastEpisodeId = currentEpId || "";
      state.viewerData = null;
      state.pages = null;
      state.running = false;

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
