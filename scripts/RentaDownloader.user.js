// ==UserScript==
// @name         Renta! Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      2.0.0
// @icon         https://renta.papy.co.jp/favicon.ico
// @description  Tải manga trên Renta! (renta.papy.co.jp & ebookrenta.com).
// @author       Afang & anonymous & AI
// @match        https://renta.papy.co.jp/read/*
// @match        https://renta.papy.co.jp/*
// @match        https://*.papy.co.jp/*
// @match        https://dre-viewer.papy.co.jp/sc/view_jsimg5/*
// @match        https://*.ebookrenta.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      papy.co.jp
// @connect      *.papy.co.jp
// @connect      ebookrenta.com
// @connect      *.ebookrenta.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/RentaDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/RentaDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function rentaUniversalDownloader() {
  'use strict';

  /* =========================================================================
   * CẤU HÌNH HỆ THỐNG
   * ========================================================================= */
  const CONFIG = {
    CONCURRENCY: 4,
    POLL_INTERVAL_MS: 120,
    MAX_POLL_RETRIES: 40,
    PAGE_WAIT_TIMEOUT_MS: 30000,
    JPEG_QUALITY: 1.0
  };

  const WIN = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    convertJpeg: localStorage.getItem("renta-dl:convert-jpeg") === '1',
    runtimeData: null,
    ui: null,
    lastUrl: "",
    lastWorkId: ""
  };

  /* =========================================================================
   * 1. GIAO DIỆN UNIVERSAL UI
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI || WIN.createMangaDownloaderUI;

    if (typeof createUI === "function" && DOC.body) {
      const isEnglish = WIN.location.hostname.includes("ebookrenta.com");
      const brandName = isEnglish ? "Renta! Global" : "Renta!";

      const uiConfig = {
        storagePrefix: "renta-dl",
        title: brandName,
        engine: "PAPYS DRE",
        themeColor: "#72b024",
        themeBg: "#0f172a",
        titleColor: "#a3e635",
        btnBg: "#72b024",
        btnColor: "#ffffff",
        topOffset: "88px",
        defaultJpgText: "Xuất file JPG (mặc định PNG)",
        onDownload: startDownload,
        onJpgChange: (checked) => {
          state.convertJpeg = checked;
          localStorage.setItem("renta-dl:convert-jpeg", checked ? '1' : '0');
        }
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.2px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  /* =========================================================================
   * 2. XỬ LÝ URL, WORK ID & ĐẶT TÊN FILE (TÊN TRUYỆN - TÊN CHAP / SỐ TẬP)
   * ========================================================================= */
  function isMangaReader() {
    const pathname = WIN.location.pathname || "";
    const isBaseReaderUrl = pathname.includes('/read/') ||
                            pathname.includes('/sc/view_jsimg5/') ||
                            WIN.location.href.includes("view_jsimg5");
    if (!isBaseReaderUrl) return false;

    // 1. Chặn tuyệt đối nhánh Phim / Short Drama (Video Player)
    const isVideoDrama = Boolean(
      WIN.v_prdId ||
      DOC.getElementById('player-wrap') ||
      DOC.querySelector('script[src*="/movie/"], link[href*="/movie/"]')
    );
    if (isVideoDrama) return false;

    // 2. Chặn tuyệt đối nhánh Tiểu thuyết chữ (Novel Reflow)
    const isNovelReflow = Boolean(
      WIN.CDN_DATA_URL ||
      DOC.getElementById('reader-root') ||
      DOC.querySelector('script[src*="bundle.js"]')
    );
    if (isNovelReflow) return false;

    // 3. Nhận diện Manga / Comic Reader
    const isComicViewer = Boolean(
      pathname.includes('/sc/view_jsimg5/') ||
      WIN.url_base ||
      WIN.cnts_type === 2 ||
      WIN.arChara ||
      DOC.getElementById('viewer') ||
      DOC.getElementById('viewWrap') ||
      DOC.querySelector('script[src*="/comic/"], link[href*="/comic/"]')
    );

    return isComicViewer;
  }

  function isViewerUrl() {
    return isMangaReader();
  }

  function cleanString(str) {
    if (!str) return "";
    return str
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function getWorkId() {
    try {
      if (WIN.prd_ser) return String(WIN.prd_ser).trim();
      if (WIN.prd_id) return String(WIN.prd_id).trim();
      const sp = new URLSearchParams(WIN.location.search);
      const ser = sp.get('ser');
      if (ser) return ser.trim();

      const match = WIN.location.href.match(/[\/=]([A-Za-z0-9_-]{6,16})(?:[&#?]|$)/);
      if (match) return match[1];
    } catch (e) {}
    return "renta_work";
  }

  function getCleanTitle() {
    try {
      let raw = "";
      if (WIN.prdName) raw = String(WIN.prdName);
      if (!raw) raw = DOC.title || "";
      if (!raw) {
        const titleEl = DOC.querySelector('h1, .title, [class*="titleText"], .p-header__title');
        if (titleEl) raw = titleEl.textContent.trim();
      }

      // 1. Loại bỏ các hậu tố thương hiệu / sàn
      raw = raw.replace(/\s*[-|｜]\s*(?:Renta!|コミック|電子書籍|レンタル|Renta).*/i, '').trim();
      raw = raw.replace(/【[^】]*無料[^】]*】/g, '').trim();
      raw = raw.replace(/^公式\s*[-－_]?\s*/i, '').trim();

      // 2. Tách: [Tên Truyện] - [Tên Chap / Số Tập]
      // TH a: Ngoặc phân chương ở đầu: 【第6話】Tên truyện
      const prefixMatch = raw.match(/^【(第?\s*[0-9０-９]+(?:\.[0-9０-９]+)?\s*(?:話|巻|章|節)?|#[0-9０-９]+)】\s*(.*)$/);
      if (prefixMatch) {
        const ep = prefixMatch[1].trim();
        const series = prefixMatch[2].trim();
        return cleanString(`${series} - ${ep}`) || `Renta_${getWorkId()}`;
      }

      // TH b: Phân chương hoặc số tập Tankoubon ở đuôi: （1） hoặc (1) hoặc 1巻 hoặc 1
      const suffixMatch = raw.match(/^(.*?)(?:[\s\u3000]*)(?:[（\(]([0-9０-９]+)[）\)]|[\s\u3000]+(【?第?\s*[0-9０-９]+(?:\.[0-9０-９]+)?\s*(?:話|巻|章|節)?】?|#[0-9０-９]+|No\.[0-9０-９]+|[0-9０-９]+))$/);
      if (suffixMatch) {
        const series = suffixMatch[1].trim();
        const ep = (suffixMatch[2] || suffixMatch[3] || "").replace(/[【】]/g, '').trim();
        return cleanString(`${series} - ${ep}`) || `Renta_${getWorkId()}`;
      }

      return cleanString(raw) || `Renta_${getWorkId()}`;
    } catch (e) {
      console.error("[renta-dl] Error getting clean title:", e);
    }

    return `Renta_${getWorkId()}`;
  }

  /* =========================================================================
   * 3. BẮT TAY RUNTIME (AES-256-GCM METADATA HOẶC LEGACY DRE VIEWER)
   * ========================================================================= */
  function getViewerMetadata() {
    let eKey = WIN.eKey || "";
    let urlBase = WIN.url_base || "";
    let maxPage = Number(WIN.max_page) || 0;
    let prdSer = WIN.prd_ser ? String(WIN.prd_ser) : "";
    let prdId = WIN.prd_id ? String(WIN.prd_id) : "";

    // Dự phòng quét trực tiếp các thẻ <script> nội tuyến nếu biến chưa kịp gán ra window
    if (!eKey || !urlBase || !maxPage) {
      const scripts = DOC.querySelectorAll('script:not([src])');
      for (const s of scripts) {
        const text = s.textContent || "";
        if (!eKey) {
          const mKey = text.match(/(?:const|var|let)\s+eKey\s*=\s*["']([a-f0-9]{64})["']/i);
          if (mKey) eKey = mKey[1];
        }
        if (!urlBase) {
          const mUrl = text.match(/(?:var|let|const)\s+url_base\s*=\s*["']([^"']+)["']/i);
          if (mUrl) urlBase = mUrl[1].replace(/\\\//g, '/');
        }
        if (!maxPage) {
          const mMax = text.match(/(?:var|let|const)\s+max_page\s*=\s*(?:parseInt\()?\s*(\d+)/i);
          if (mMax) maxPage = parseInt(mMax[1], 10);
        }
        if (!prdSer) {
          const mSer = text.match(/(?:var|let|const)\s+prd_ser\s*=\s*["']?(\d+)["']?/i);
          if (mSer) prdSer = mSer[1];
        }
        if (!prdId) {
          const mPrd = text.match(/(?:var|let|const)\s+prd_id\s*=\s*["']([^"']+)["']/i);
          if (mPrd) prdId = mPrd[1];
        }
      }
    }

    if (urlBase) urlBase = urlBase.replace(/\\\//g, '/');

    return { eKey, urlBase, maxPage, prdSer, prdId };
  }

  function detectRuntimeMode() {
    const meta = getViewerMetadata();
    if (meta.eKey && meta.urlBase && meta.maxPage > 0) {
      return {
        mode: 'AES_GCM',
        maxPage: meta.maxPage,
        meta: meta
      };
    }

    if (
      typeof WIN.getImageData === 'function' &&
      WIN.arChara &&
      typeof WIN.arChara === 'object' &&
      Number.isInteger(Number(WIN.max_page)) &&
      Number(WIN.max_page) > 0
    ) {
      return {
        mode: 'LEGACY_DRE',
        maxPage: Number(WIN.max_page),
        split: Number(WIN.imageSplit) || 7
      };
    }

    return null;
  }

  async function waitForViewerRuntime(retries = CONFIG.MAX_POLL_RETRIES) {
    for (let i = 0; i < retries; i++) {
      const runtime = detectRuntimeMode();
      if (runtime) return runtime;
      await sleep(CONFIG.POLL_INTERVAL_MS);
    }
    throw new Error("Không tìm thấy Runtime của Renta Viewer.");
  }

  /* =========================================================================
   * 4. MẬT MÃ AES-256-GCM & GIẢI MÃ NHỊ PHÂN TRONG RAM
   * ========================================================================= */
  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  async function importAesGcmKey(eKeyHex) {
    const keyBytes = hexToBytes(eKeyHex);
    return await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
  }

  async function fetchBin(url) {
    // 1. Ưu tiên fetch nội tại với credentials đính kèm CloudFront Signed Cookies
    try {
      const resp = await fetch(url, { method: "GET", credentials: "include" });
      if (resp.ok) {
        return new Uint8Array(await resp.arrayBuffer());
      }
    } catch (e) {}

    // 2. Dự phòng qua MangaUtils GM_xmlhttpRequest
    const Utils = WIN.MangaUtils || globalThis.MangaUtils;
    if (Utils?.fetchBuffer) {
      const buf = await Utils.fetchBuffer(url);
      return new Uint8Array(buf);
    }

    throw new Error(`Lỗi tải dữ liệu: ${url}`);
  }

  async function decryptPageBin(bin, cryptoKey) {
    const iv = bin.slice(0, 12);
    const tag = bin.slice(12, 28);
    const cipher = bin.slice(28);

    const encrypted = new Uint8Array(cipher.length + tag.length);
    encrypted.set(cipher, 0);
    encrypted.set(tag, cipher.length);

    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: iv,
        tagLength: 128
      },
      cryptoKey,
      encrypted
    );

    return new Uint8Array(plain);
  }

  async function downloadAndDecryptAesPage(pageNo, urlBase, cryptoKey) {
    const padded = String(pageNo).padStart(4, "0");
    const url = `${urlBase}${padded}.bin`;
    const bin = await fetchBin(url);
    const plain = await decryptPageBin(bin, cryptoKey);

    return {
      pageNo,
      fileName: `${String(pageNo).padStart(3, '0')}.jpg`,
      data: plain
    };
  }

  /* =========================================================================
   * 5. BỘ ĐIỀU PHỐI TẢI SONG SONG
   * ========================================================================= */
  async function runParallel(tasks, concurrency, onProgress) {
    const results = new Array(tasks.length);
    let currentIndex = 0;
    let completed = 0;

    const workers = Array(Math.min(concurrency, tasks.length)).fill(0).map(async () => {
      while (currentIndex < tasks.length) {
        const idx = currentIndex++;
        try {
          results[idx] = await tasks[idx]();
        } catch (err) {
          console.error(`[renta-dl] Error page ${idx + 1}:`, err);
          results[idx] = null;
        } finally {
          completed++;
          if (onProgress) onProgress(completed, tasks.length);
        }
      }
    });

    await Promise.all(workers);
    return results;
  }

  /* =========================================================================
   * 6. HỖ TRỢ NGƯỢC LEGACY PAPY DRE VIEWER (CANVAS 7x7 SCRAMBLE)
   * ========================================================================= */
  function isImageElementLoaded(img) {
    if (!img || typeof img !== 'object') return false;
    const w = Number(img.naturalWidth || img.width || 0);
    const h = Number(img.naturalHeight || img.height || 0);
    return Boolean(img.complete && w > 0 && h > 0);
  }

  function isLegacyPageReady(pageNo) {
    const chara = WIN.arChara?.[pageNo];
    const split = Number(WIN.imageSplit) || 7;
    const totalTiles = split * split;

    if (!chara?.comp || !Array.isArray(chara.img) || !Array.isArray(chara.didx)) return false;
    if (chara.img.length < totalTiles || chara.didx.length < totalTiles) return false;

    for (let i = 0; i < totalTiles; i++) {
      if (!isImageElementLoaded(chara.img[i])) return false;
      if (!Array.isArray(chara.didx[i]) || chara.didx[i].length < 2) return false;
    }
    return true;
  }

  async function ensureLegacyPageData(pageNo, timeoutMs = CONFIG.PAGE_WAIT_TIMEOUT_MS) {
    const total = Number(WIN.max_page) || 1;
    if (pageNo < 1 || pageNo > total) throw new Error(`Trang không hợp lệ: ${pageNo}`);

    for (let attempt = 0; attempt < 2; attempt++) {
      if (!isLegacyPageReady(pageNo)) {
        try { WIN.getImageData(pageNo); } catch (e) {}
      }
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (isLegacyPageReady(pageNo)) return WIN.arChara[pageNo];
        await sleep(CONFIG.POLL_INTERVAL_MS);
      }
      if (attempt === 0) {
        try {
          delete WIN.arChara?.[pageNo];
          delete WIN.arWait?.[pageNo];
        } catch (e) {}
      }
    }
    throw new Error(`Timeout chờ giải mã trang ${pageNo}`);
  }

  function renderLegacyCanvas(pageNo) {
    const chara = WIN.arChara?.[pageNo];
    if (!chara?.comp) throw new Error(`Dữ liệu trang ${pageNo} chưa hoàn tất.`);

    const split = Number(WIN.imageSplit) || 7;
    const totalTiles = split * split;
    const tileSample = chara.img[0];
    const tileW = Number(tileSample.naturalWidth || tileSample.width || 0);
    const tileH = Number(tileSample.naturalHeight || tileSample.height || 0);

    const diffW = chara.diff?.wImg || null;
    const diffH = chara.diff?.hImg || null;
    const diffWVal = Number(diffW?.naturalWidth || diffW?.width || 0);
    const diffHVal = Number(diffH?.naturalHeight || diffH?.height || 0);

    const canvasW = Number(chara.mWidth) || (diffWVal + tileW * split);
    const canvasH = Number(chara.mHeight) || (diffHVal + tileH * split);

    const canvas = DOC.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;

    if (diffWVal > 0 || diffHVal > 0) {
      if (diffWVal > 0 && diffHVal === 0) {
        ctx.drawImage(diffW, 0, 0, diffWVal, canvasH, 0, 0, diffWVal, canvasH);
      } else if (diffWVal === 0 && diffHVal > 0) {
        ctx.drawImage(diffH, 0, 0, canvasW, diffHVal, 0, 0, canvasW, diffHVal);
      } else {
        let diffWOffset = diffWVal;
        if (diffWVal + tileW * split === diffHVal) diffWOffset = 0;
        ctx.drawImage(diffW, 0, 0, diffWVal, canvasH, 0, 0, diffWVal, canvasH);
        ctx.drawImage(diffH, 0, 0, canvasW, diffHVal, diffWOffset, 0, canvasW, diffHVal);
      }
    }

    for (let i = 0; i < totalTiles; i++) {
      const tileImg = chara.img[i];
      const pos = chara.didx[i];
      const dx = Number(pos[0]) * tileW + diffWVal;
      const dy = Number(pos[1]) * tileH + diffHVal;
      ctx.drawImage(tileImg, 0, 0, tileW, tileH, dx, dy, tileW, tileH);
    }

    return canvas;
  }

  async function processLegacyBlob(canvas, forceJpg) {
    const mimeType = forceJpg ? 'image/jpeg' : 'image/png';
    const ext = forceJpg ? 'jpg' : 'png';
    const quality = forceJpg ? CONFIG.JPEG_QUALITY : undefined;

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => {
        if (b && b.size > 0) resolve(b);
        else reject(new Error("Lỗi xuất Blob từ Canvas"));
      }, mimeType, quality);
    });

    canvas.width = 0;
    canvas.height = 0;

    return {
      ext,
      data: new Uint8Array(await blob.arrayBuffer())
    };
  }

  /* =========================================================================
   * 7. TIẾN TRÌNH TẢI CHÍNH
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: "Đang tải..." });

      const runtime = await waitForViewerRuntime();
      const totalPages = runtime.maxPage;
      if (!totalPages || totalPages <= 0) throw new Error("Viewer chưa sẵn sàng hoặc không có trang.");

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter || WIN.PureZipWriter;
      const zip = new ZipClass();

      // Đính kèm file txt định danh tác phẩm vào gốc ZIP
      const workId = getWorkId();
      zip.addFile(`${workId}.txt`, new Uint8Array(0));

      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

      // NHÁNH 1: Engine mới AES-256-GCM Zero Scramble
      if (runtime.mode === 'AES_GCM') {
        const meta = runtime.meta;
        const cryptoKey = await importAesGcmKey(meta.eKey);

        const tasks = [];
        for (let p = 1; p <= totalPages; p++) {
          const pageNo = p;
          tasks.push(async () => {
            return await downloadAndDecryptAesPage(pageNo, meta.urlBase, cryptoKey);
          });
        }

        const results = await runParallel(tasks, CONFIG.CONCURRENCY, (completed, total) => {
          if (ui) {
            ui.updateProgress({
              completed,
              total,
              status: "Đang tải..."
            });
          }
        });

        for (let i = 0; i < results.length; i++) {
          const res = results[i];
          if (!res || !res.data) {
            throw new Error(`Lỗi tải hoặc giải mã trang ${i + 1}`);
          }
          zip.addFile(res.fileName, res.data);
        }
      }
      // NHÁNH 2: Legacy DRE Viewer Canvas 7x7 Scramble
      else {
        const forceJpg = Boolean(state.convertJpeg);
        for (let pageNo = 1; pageNo <= totalPages; pageNo++) {
          // Preload các trang kế tiếp
          const limit = Math.min(totalPages, pageNo + 3);
          for (let p = pageNo + 1; p <= limit; p++) {
            if (!WIN.arChara?.[p] && typeof WIN.getImageData === 'function') {
              try { WIN.getImageData(p); } catch (e) {}
            }
          }

          await ensureLegacyPageData(pageNo);
          const canvas = renderLegacyCanvas(pageNo);
          const output = await processLegacyBlob(canvas, forceJpg);

          zip.addFile(`${String(pageNo).padStart(3, '0')}.${output.ext}`, output.data);

          if (ui) {
            ui.updateProgress({
              completed: pageNo,
              total: totalPages,
              status: "Đang tải..."
            });
          }
          await sleep(20);
        }
      }

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
      await sleep(50);

      const zipName = `${getCleanTitle()}.zip`;
      zip.download(zipName);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: "Lỗi: " + (err?.message || err) });
      console.error("[renta-dl] Error:", err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 8. KHỞI CHẠY VÀ THEO DÕI SPA ROUTE
   * ========================================================================= */
  async function boot() {
    while (!DOC.body) await sleep(20);
    const ui = getUI();

    if (!isViewerUrl()) {
      if (ui?.panel) ui.panel.style.display = "none";
      return;
    }

    if (ui?.panel) {
      ui.panel.style.display = "block";
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
    }

    try {
      const runtime = await waitForViewerRuntime();
      state.runtimeData = runtime;

      if (ui) {
        ui.updateProgress({
          completed: 0,
          total: runtime.maxPage,
          status: "Sẵn sàng.",
          format: runtime.mode === 'AES_GCM' ? "JPG" : undefined
        });
        ui.setBusy(false);
      }
    } catch (err) {
      console.error("[renta-dl] Boot error:", err);
      if (ui?.panel) {
        ui.panel.style.display = "none";
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === "function") {
    watchRoute((newUrl) => {
      if (!isViewerUrl()) {
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = "none";
        state.runtimeData = null;
        state.lastWorkId = "";
        state.lastUrl = "";
        state.running = false;
        return;
      }

      const currentWorkId = getWorkId();
      if (state.lastWorkId && state.lastWorkId === currentWorkId && state.lastUrl === newUrl) return;

      state.lastUrl = newUrl;
      state.lastWorkId = currentWorkId;
      state.runtimeData = null;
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
