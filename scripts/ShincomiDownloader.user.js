// ==UserScript==
// @name         Shincomi Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      1.0.0
// @icon         https://shincomi.shogakukan.co.jp/favicon.ico
// @description  Tải manga trên 小学館 新人コミック大賞 / Shincomi (shincomi.shogakukan.co.jp).
// @author       anonymous & AI
// @match        https://shincomi.shogakukan.co.jp/viewer/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      shincomi.shogakukan.co.jp
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN ---
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ShincomiDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ShincomiDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function shincomiUniversalDownloader() {
  'use strict';

  /* =========================================================================
   * CẤU HÌNH HỆ THỐNG
   * ========================================================================= */
  const CONFIG = {
    MAX_CONCURRENT: 6   // 6 luồng tải song song
  };

  const WIN = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    chapterData: null,
    ui: null,
    lastViewerId: "",
    bootSeq: 0
  };

  /* =========================================================================
   * 1. GIAO DIỆN THEME SHOGAKUKAN SHINCOMI: XANH DƯƠNG (#0163D9) - NỀN TRẮNG
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === "function" && DOC.body) {
      const uiConfig = {
        storagePrefix: "shincomi-dl",
        title: "新人コミック大賞",
        engine: "SHOGAKUKAN DONGURI",
        themeColor: "#0163D9",
        themeBg: "#ffffff",
        titleColor: "#0163D9",
        btnBg: "#0163D9",
        btnColor: "#ffffff",
        tabBg: "#0163D9",
        tabColor: "#ffffff",
        topOffset: "0px",
        onDownload: startDownload
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      // Header 2 tầng (Dòng 1: 新人コミック大賞, Dòng 2: SHOGAKUKAN DONGURI)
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
   * 2. BỘ HỖ TRỢ XỬ LÝ CHUỖI, URL & DỮ LIỆU VIEWER (DONGURI)
   * ========================================================================= */
  function isViewerUrl() {
    return /^\/viewer\/.*\.html?$/i.test(WIN.location.pathname);
  }

  function getViewerId(urlStr) {
    const pathname = urlStr ? new URL(urlStr, WIN.location.origin).pathname : WIN.location.pathname;
    const m = pathname.match(/^\/viewer\/(.+?)\.html?$/i);
    return m ? m[1].replace(/[^a-zA-Z0-9_-]+/g, '_') : null;
  }

  function cleanString(str) {
    if (!str) return "";
    return str
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版))[^】]*】/gi, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function readViewerVarsSnapshot() {
    // 1. Ưu tiên biến toàn cục do script inline trên trang khởi tạo
    const rawDir = WIN.usr_dir;
    const rawExt = WIN.usr_ext;
    const rawLst = Number(WIN.usr_lst);
    if (typeof rawDir === "string" && rawDir && typeof rawExt === "string" && rawExt && Number.isInteger(rawLst) && rawLst > 0) {
      return {
        dir: rawDir,
        ext: rawExt,
        lastPage: rawLst
      };
    }

    // 2. Dự phòng đọc trực tiếp từ thẻ <script> nếu chạy trước khi global đồng bộ
    const scripts = DOC.querySelectorAll ? Array.from(DOC.querySelectorAll('script:not([src])')) : [];
    for (const s of scripts) {
      const code = s.textContent || "";
      if (!code.includes('usr_dir') || !code.includes('usr_ext') || !code.includes('usr_lst')) continue;
      const dirMatch = code.match(/\busr_dir\s*=\s*['"]([^'"]+)['"]/);
      const extMatch = code.match(/\busr_ext\s*=\s*['"]([^'"]+)['"]/);
      const lstMatch = code.match(/\busr_lst\s*=\s*(\d+)/);
      const lastPage = lstMatch ? Number(lstMatch[1]) : 0;
      if (dirMatch?.[1] && extMatch?.[1] && lastPage > 0) {
        return {
          dir: dirMatch[1],
          ext: extMatch[1],
          lastPage
        };
      }
    }
    return null;
  }

  // Chờ biến usr_dir & usr_lst trong <head> parse xong khi chạy ở document-start
  async function waitForViewerVars(timeoutMs = 5000) {
    const start = Date.now();
    let afterReadyTries = 0;
    while (Date.now() - start < timeoutMs) {
      const snap = readViewerVarsSnapshot();
      if (snap) return snap;
      if (DOC.readyState !== "loading") {
        afterReadyTries++;
        if (afterReadyTries >= 6) break;
      }
      await sleep(50);
    }
    return readViewerVarsSnapshot();
  }

  function resolveTitle(viewerId) {
    const ogTitle = DOC.querySelector?.('meta[property="og:title"]')?.getAttribute('content') || "";
    let rawTitle = ogTitle || DOC.title || "";
    rawTitle = rawTitle.replace(/\s*[|｜]\s*小学館\s*新人コミック大賞.*$/i, '').trim();

    const bracketMatch = rawTitle.match(/^(.*?)「([^」]+)」/);
    if (bracketMatch) {
      const awardInfo = cleanString(bracketMatch[1]);
      const workTitle = cleanString(bracketMatch[2]);
      if (workTitle && awardInfo) return `${workTitle} - ${awardInfo}`;
      if (workTitle) return workTitle;
    }

    return cleanString(rawTitle) || `Shincomi_${viewerId}`;
  }

  async function buildManifest(viewerId) {
    const vars = await waitForViewerVars();
    if (!vars) {
      throw new Error("Không tìm thấy thông số ảnh của chương truyện (usr_dir/usr_ext/usr_lst).");
    }

    const baseDir = vars.dir.endsWith('/') ? vars.dir : `${vars.dir}/`;
    const pages = [];
    // donguri.viewer chỉ dùng usr_lst ảnh thật; nếu có usr_aft là trang HTML chèn thêm nên không đưa vào danh sách ảnh
    for (let pageNo = 1; pageNo <= vars.lastPage; pageNo++) {
      pages.push({
        pageNo,
        url: new URL(`${baseDir}${pageNo}${vars.ext}`, WIN.location.origin).href
      });
    }

    return {
      viewerId,
      title: resolveTitle(viewerId),
      pages
    };
  }

  /* =========================================================================
   * 3. TIẾN TRÌNH TẢI CHÍNH & ĐÓNG GÓI PUREZIPWRITER
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();

    const viewerId = getViewerId();
    if (!viewerId) {
      if (ui) ui.updateProgress({ status: "Lỗi: Không tìm thấy định danh truyện." });
      return;
    }

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: "Đang tải..." });

      let data = state.chapterData;
      if (!data || data.viewerId !== viewerId || !data.pages?.length) {
        data = await buildManifest(viewerId);
        state.chapterData = data;
      }

      const { pages, title } = data;
      const totalPages = pages.length;
      if (!totalPages) throw new Error("Không có trang hợp lệ để tải.");

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      // Đính kèm file định danh ID
      zip.addFile(`${viewerId}.txt`, new Uint8Array(0));
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

      // 6 luồng tải song song Zero-Copy trong RAM
      const tasks = pages.map((pageObj) => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.url, { "Referer": WIN.location.href });
        const rawUint8 = new Uint8Array(rawBuffer);

        const ext = Utils.detectExt(rawBuffer);
        if (!ext) throw new Error(`Không thể nhận diện Magic Bytes của trang ${pageObj.pageNo}`);

        return { fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${ext}`, data: rawUint8 };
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
        throw new Error("Không thể tải bất kỳ trang ảnh nào. Hãy kiểm tra lại kết nối.");
      }

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
      await sleep(50);

      zip.download(`${title}.zip`);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: "Lỗi: " + (err?.message || err) });
      console.error("[shincomi-dl] Download error:", err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 4. KHỞI CHẠY & THEO DÕI ROUTE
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

    const viewerId = getViewerId();
    if (viewerId) state.lastViewerId = viewerId;

    if (ui?.panel) {
      ui.panel.style.display = "block";
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
    }

    try {
      if (!viewerId) throw new Error("URL không hợp lệ.");

      const data = await buildManifest(viewerId);
      if (runId !== state.bootSeq) return;
      state.chapterData = data;

      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const firstBuffer = await Utils.fetchBuffer(data.pages[0].url, { "Referer": WIN.location.href });
      if (runId !== state.bootSeq) return;

      const realExt = Utils.detectExt(firstBuffer);
      if (!realExt) throw new Error("Không thể nhận diện Magic Bytes của ảnh đầu tiên.");

      if (ui) {
        ui.updateProgress({
          completed: 0,
          total: data.pages.length,
          status: "Sẵn sàng.",
          format: realExt
        });
        ui.setBusy(false);
      }
    } catch (err) {
      if (runId !== state.bootSeq) return;
      console.error("[shincomi-dl] Boot error:", err);
      if (ui) {
        ui.updateProgress({ status: "Lỗi: " + (err?.message || "không thể khởi tạo.") });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === "function") {
    watchRoute((newUrl) => {
      if (!isViewerUrl()) {
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = "none";
        state.chapterData = null;
        state.lastViewerId = "";
        state.running = false;
        return;
      }

      const currentId = getViewerId(newUrl);
      if (state.lastViewerId && state.lastViewerId === currentId) return;

      state.lastViewerId = currentId || "";
      state.chapterData = null;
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
