// ==UserScript==
// @name         GigaViewer Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      3.0.2
// @icon         https://files.catbox.moe/tpd5zq.png
// @description  Tải truyện từ hơn 20 trang web GigaViewer (ShonenJump+, Tonari no Young Jump, Sunday Webry, Comic Days, Kurage Bunch, MAGCOMI, Comic Gardo, Comic Zenon, Web Action, Comic Trail, Feel Web, Comic Earth Star, Comic Border, COMIC OGYAAA!!, Comic Seasons, COMIC Y-OURS, Ichicomi, Manga Time Square, OUR FEEL, &Sofa, Morning two, 月マガ基地, Biblio Sirius, Comic Bunch Kai).
// @match        https://comic-action.com/*
// @match        https://comic-days.com/*
// @match        https://comic-earthstar.com/*
// @match        https://comic-gardo.com/*
// @match        https://comic-ogyaaa.com/*
// @match        https://comic-seasons.com/*
// @match        https://comic-trail.com/*
// @match        https://comic-y-ours.com/*
// @match        https://comic-zenon.com/*
// @match        https://comicborder.com/*
// @match        https://feelweb.jp/*
// @match        https://ichicomi.com/*
// @match        https://kuragebunch.com/*
// @match        https://magcomi.com/*
// @match        https://mangatime-square.com/*
// @match        https://ourfeel.jp/*
// @match        https://shonenjumpplus.com/*
// @match        https://tonarinoyj.jp/*
// @match        https://www.sunday-webry.com/*
// @match        https://sunday-webry.com/*
// @match        https://andsofa.com/*
// @match        https://morningtwo.com/*
// @match        https://getsumagakichi.com/*
// @match        https://bibliosirius.com/*
// @match        https://comicbunch-kai.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      *.comic-action.com
// @connect      *.comic-days.com
// @connect      *.comic-earthstar.com
// @connect      *.comic-gardo.com
// @connect      *.comic-ogyaaa.com
// @connect      *.comic-seasons.com
// @connect      *.comic-trail.com
// @connect      *.comic-y-ours.com
// @connect      *.comic-zenon.com
// @connect      *.comicborder.com
// @connect      *.feelweb.jp
// @connect      *.ichicomi.com
// @connect      *.kuragebunch.com
// @connect      *.magcomi.com
// @connect      *.mangatime-square.com
// @connect      *.ourfeel.jp
// @connect      *.shonenjumpplus.com
// @connect      *.tonarinoyj.jp
// @connect      *.sunday-webry.com
// @connect      *.andsofa.com
// @connect      *.morningtwo.com
// @connect      *.getsumagakichi.com
// @connect      *.bibliosirius.com
// @connect      *.comicbunch-kai.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/GigaViewerDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/GigaViewerDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// ==/UserScript==

(function gigaViewerUniversalDownloader() {
  'use strict';

  /* =========================================================================
   * CẤU HÌNH & KHỞI TẠO
   * ========================================================================= */
  const CONFIG = {
    MAX_CONCURRENT: 6,   // 6 luồng tải song song qua API
    JPEG_QUALITY: 1.0    // Chất lượng xuất JPG nếu chọn
  };

  const WIN = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  const isGigaEmbed = /\/(?:episode|volume|magazine)\/\d+\/embed(?:\/|$)/i.test(WIN.location.pathname || '');
  if (WIN.top !== WIN.self && !isGigaEmbed) return;

  const state = {
    running: false,
    convertJpeg: localStorage.getItem("giga-dl:convert-jpeg") === '1',
    chapterData: null,
    ui: null,
    lastUrl: "",
    lastEpisodeId: ""
  };

  /* =========================================================================
   * BẢNG CẤU HÌNH THEME & VỊ TRÍ TOP THEO TỪNG TẠP CHÍ / WEBSITE
   * ========================================================================= */
  const SITE_THEMES = {
    // 1. Các tạp chí con trên Comic Days
    "andsofa.com":          { name: "&Sofa",            top: "108px", color: "#656a73", bg: "#ffffff", text: "#18181b", match: ["andsofa", "アンドソファ"] },
    "morningtwo.com":       { name: "Morning Two",      top: "100px", color: "#2cb3ab", bg: "#ffffff", text: "#1e8780", match: ["morningtwo", "モーニング"] },
    "getsumagakichi.com":   { name: "月マガ基地",        top: "96px" , color: "#ffffff", bg: "#000000", text: "#ffffff", tabBg: "#ffffff", tabColor: "#000000", match: ["getsumagakichi", "gmagakichi", "月マガ基地"] },
    "bibliosirius.com":     { name: "Biblio Sirius",    top: "165px", color: "#723E2B", bg: "#F7DEAC", text: "#5a180c", match: ["bibliosirius", "ビブリオシリウス"] },

    // 2. Tạp chí con trên Kurage Bunch
    "comicbunch-kai.com":   { name: "Bunch Kai",        top: "96px" , color: "#EFA20B", bg: "#ffffff", text: "#b4740e", match: ["comicbunch", "バンチkai", "コミックバンチ"] },

    // 3. Toàn bộ các trang GigaViewer chính
    "shonenjumpplus.com":   { name: "Jump+",            top: "60px" , color: "#E53835", bg: "#18181b", text: "#ffffff" },
    "tonarinoyj.jp":        { name: "Tonari no YJ",     top: "80px" , color: "#4E4645", bg: "#ffffff", text: "#18181b" },
    "sunday-webry.com":     { name: "Sunday Webry",     top: "80px" , color: "#de544e", bg: "#ffffff", text: "#de544e" },
    "comic-days.com":       { name: "Comic Days",       top: "76px" , color: "#e0564c", bg: "#ffffff", text: "#e0564c" },
    "kuragebunch.com":      { name: "Kurage Bunch",     top: "120px", color: "#b8bf22", bg: "#ffffff", text: "#7a820c" },
    "magcomi.com":          { name: "MAGCOMI",          top: "96px" , color: "#d92b7e", bg: "#ffffff", text: "#d92b7e" },
    "comic-gardo.com":      { name: "Comic Gardo",      top: "91px" , color: "#38bdf8", bg: "#030712", text: "#7dd3fc" },
    "comic-zenon.com":      { name: "Zenon+",           top: "80px" , color: "#d75c4b", bg: "#ffffff", text: "#d75c4b" },
    "comic-action.com":     { name: "web Action",       top: "90px" , color: "#e8decb", bg: "#1c1917", text: "#f5efeb" },
    "comic-trail.com":      { name: "Comic Trail",      top: "78px" , color: "#b238e7", bg: "#ffffff", text: "#14b8a6" },
    "feelweb.jp":           { name: "FEEL WEB",         top: "79px" , color: "#18181b", bg: "#ffffff", text: "#18181b" },
    "comic-earthstar.com":  { name: "Comic Earth Star", top: "91px" , color: "#1d4ed8", bg: "#ffffff", text: "#1d4ed8" },
    "comicborder.com":      { name: "Comic Border",     top: "52px" , color: "#d97706", bg: "#ffffff", text: "#d97706" },
    "comic-ogyaaa.com":     { name: "OGYAAA!!",         top: "131px", color: "#18181b", bg: "#ffffff", text: "#18181b" },
    "comic-seasons.com":    { name: "Seasons",          top: "90px" , color: "#70b5f9", bg: "#eaf5e3", text: "#4a92e6" },
    "comic-y-ours.com":     { name: "COMIC Y-OURS",     top: "90px" , color: "#5c8699", bg: "#18181b", text: "#8bb2c4" },
    "ichicomi.com":         { name: "一迅プラス",        top: "80px" , color: "#4366AD", bg: "#ffffff", text: "#4366AD" },
    "mangatime-square.com": { name: "TimeSquare",       top: "100px", color: "#A3E900", bg: "#ffffff", text: "#A3E900" },
    "ourfeel.jp":           { name: "OUR FEEL",         top: "150px", color: "#18181b", bg: "#f6f3f2", text: "#18181b" }
  };

  function resolveSiteTheme() {
    const ctx = `${WIN.location.href} ${DOC.title || ''} ${DOC.querySelector('header, .header, #header')?.textContent || ''}`.toLowerCase();

    for (const k in SITE_THEMES) {
      const item = SITE_THEMES[k];
      if (item.match?.some(m => ctx.includes(m.toLowerCase())) || ctx.includes(k)) {
        return item;
      }
    }
    return { name: "GigaViewer",   top: "70px", color: "#eb544b", bg: "#1c0d0e", text: "#fca5a5" };
  }

  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;
    if (typeof createUI === "function" && DOC.body) {
      const theme = resolveSiteTheme();
      
      const uiConfig = {
        storagePrefix: "giga-dl",
        title: theme.name,
        engine: "GIGAVIEWER",
        themeColor: theme.color,
        themeBg: theme.bg,
        titleColor: theme.text,
        tabBg: theme.tabBg, 
        tabColor: theme.tabColor,
        topOffset: theme.top,
        defaultJpgText: "Xuất file JPG (mặc định PNG)",
        onDownload: startDownload,
        onJpgChange: (checked) => { state.convertJpeg = checked; }
      }
      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      // Áp dụng Tiêu đề 2 tầng (Dòng 1: Tên Tạp chí, Dòng 2: GIGAVIEWER)
      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${theme.text};letter-spacing:0.2px;">${theme.name}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;">${uiConfig.engine}</div>
          `;
        }
      }
    }
    return state.ui;
  }

  /* =========================================================================
   * HELPER FUNCTIONS & XỬ LÝ TIÊU ĐỀ CHUẨN
   * ========================================================================= */
  function isEpisodeUrl() {
    return /\/(?:episode|volume|magazine)\/\d+/.test(WIN.location.pathname);
  }

  function cleanString(str) {
    if (!str) return "";
    return str
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/[【\[［](第\s*[0-9０-９IVXLCDMivxlcdm一二三四五六七八九十百千万\s\-\–\—\ー\~〜\.]+(?:話|巻|章|節|部|エピソード|前編|中編|後編)?)[】\]］]/g, '$1 ')
      .replace(/[【\[［][^】\]］]*[】\]］]/g, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function getEpisodeId() {
    try {
      const match = WIN.location.pathname.match(/\/(?:episode|volume|magazine)\/(\d+)/);
      if (match && match[1]) return match[1];
    } catch (e) {}
    return "GigaViewer_Episode";
  }

  function getExtensionFromUrl(url, defaultExt = 'jpg') {
    try {
      const pathname = new URL(url, WIN.location.href).pathname;
      const match = pathname.match(/\.([a-zA-Z0-9]+)$/);
      if (match && match[1]) {
        const ext = match[1].toLowerCase();
        if (['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(ext)) {
          return ext === 'jpeg' ? 'jpg' : ext;
        }
      }
    } catch (e) {}
    return defaultExt;
  }

  function getParsedEpisodeJson() {
    try {
      const el = DOC.getElementById('episode-json') || DOC.getElementById('volume-json') || DOC.querySelector('script[id$="-json"]');
      if (!el) return null;

      let raw = el.getAttribute('data-value') || el.textContent || '';
      if (raw.includes('&quot;') || raw.includes('&amp;')) {
        const txt = DOC.createElement('textarea');
        txt.innerHTML = raw;
        raw = txt.value;
      }
      const json = JSON.parse(raw);

      // Kiểm tra ID để tránh nhận nhầm data của tập trước khi chuyển trang
      const currentEpId = getEpisodeId();
      const dataEpId = String(json?.readableProduct?.id || json?.episode?.id || json?.volume?.id || json?.id || '');
      if (currentEpId && dataEpId && currentEpId !== "GigaViewer_Episode" && dataEpId !== currentEpId) {
        return null;
      }

      return json;
    } catch (e) {
      return null;
    }
  }

  // BẮT BUỘC: [Tên Truyện] - [Tên Tập/Chap].zip
  function getCleanTitle(manifestTitle, manifestSeriesTitle) {
    try {
      let seriesTitle = cleanString(manifestSeriesTitle);
      let episodeTitle = cleanString(manifestTitle);

      // Lọc sạch các tag khuyến mãi của bản Tankobon
      const cleanVol = str => str.replace(/【(?:試し読み|期間限定|無料|デジタル版|電子版)[^】]*】/gi, '').trim();
      seriesTitle = cleanVol(seriesTitle);
      episodeTitle = cleanVol(episodeTitle);

      if (seriesTitle.includes('／') || seriesTitle.includes('/')) seriesTitle = seriesTitle.split(/[／/]/)[0].trim();
      if (episodeTitle.includes('／') || episodeTitle.includes('/')) episodeTitle = episodeTitle.split(/[／/]/)[0].trim();

      if (!seriesTitle) {
        const sEl = DOC.querySelector('.series-header-title, .series-title, [class*="series-title"], .volume-header-title, .title');
        if (sEl) seriesTitle = cleanString(cleanVol(sEl.textContent.split(/[／/]/)[0]));
      }

      if (!episodeTitle) {
        const eEl = DOC.querySelector('.episode-header-title, .episode-title, [class*="episode-title"], .volume-title');
        if (eEl) episodeTitle = cleanString(cleanVol(eEl.textContent.split(/[／/]/)[0]));
      }

      if (!seriesTitle || !episodeTitle) {
        let raw = cleanVol((DOC.title || "").split(/[|｜]/)[0].trim());
        const match = raw.match(/^(.*?)\s+((?:第\s*)?[0-9０-９IVXLCDMivxlcdm一二三四五六七八九十百千万]+\s*(?:話|巻|章|節|部|エピソード|前編|中編|後編)?.*)$/i);
        if (match) {
          if (!seriesTitle) seriesTitle = cleanString(match[1]);
          if (!episodeTitle) episodeTitle = cleanString(match[2]);
        } else {
          if (!seriesTitle) seriesTitle = cleanString(raw);
        }
      }

      // Khử lặp tên truyện
      if (seriesTitle && episodeTitle && episodeTitle.startsWith(seriesTitle)) {
        episodeTitle = cleanString(episodeTitle.substring(seriesTitle.length));
      }

      episodeTitle = episodeTitle.replace(/^[・･\s-]+|[・･\s-]+$/g, '').trim();

      if (seriesTitle && episodeTitle && !seriesTitle.includes(episodeTitle)) {
        return `${seriesTitle} - ${episodeTitle}`;
      } else if (seriesTitle && episodeTitle) {
        return episodeTitle;
      } else if (seriesTitle) {
        return seriesTitle; // Với Tankobon đã có sẵn số tập trong tên thì giữ nguyên, không nối ID
      }
    } catch (e) {}

    return `GigaViewer_${getEpisodeId()}`;
  }

  function getFrontCoverImages() {
    const selectors = ['.js-front-link-page .link-slot img', '.front-link-page img', '.link-slot img', '.js-front-link-page img'];
    const imgs = DOC.querySelectorAll(selectors.join(', '));
    const srcList = [];
    for (const img of imgs) {
      let src = img.getAttribute('data-src') || img.getAttribute('src') || '';
      if (src && !src.startsWith('data:')) {
        if (src.startsWith('//')) src = 'https:' + src;
        if (!srcList.includes(src)) srcList.push(src);
      }
    }
    return srcList;
  }

  function getEndAdImages() {
    const selectors = [
      '.js-viewer-end img', '.viewer-end img', '.last-page img', '.js-last-page img',
      '.episode-end img', '.end-banner img', '.js-back-link-page img', '.back-link-page img'
    ];
    const found = [];
    for (const sel of selectors) {
      const imgs = DOC.querySelectorAll(sel);
      for (const img of imgs) {
        let src = img.getAttribute('data-src') || img.getAttribute('src') || '';
        if (src && !src.startsWith('data:') && !found.includes(src)) {
          if (src.startsWith('//')) src = 'https:' + src;
          found.push(src);
        }
      }
    }
    return found;
  }

  /* =========================================================================
   * BÓC TÁCH DANH SÁCH TRANG TỪ JSON MANIFEST
   * ========================================================================= */
  function fetchEpisodeData() {
    const json = getParsedEpisodeJson();
    if (!json) return null;

    // Hỗ trợ cả Episode thông thường và Tankobon Volume / Trial
    const readable = json.readableProduct || json.episode || json.volume || json.magazine || json.trial || {};
    const series = json.series || readable.series || json.volume?.series || json.magazine?.series || {};
    const rawPages = readable.pageStructure?.pages || json.pageStructure?.pages || json.pages || [];

    const resultPages = [];
    let prCount = 0;
    let mainPageNo = 1;

    // 1. Ảnh bìa mở đầu từ DOM
    const frontSrcs = getFrontCoverImages();
    for (const fSrc of frontSrcs) {
      prCount++;
      resultPages.push({ isPR: true, isRaw: true, prNo: prCount, src: fSrc });
    }

    // 2. Trang truyện chính từ JSON Manifest
    for (const p of rawPages) {
      const imgSrc = p.src || p.banner?.src || p.image?.src || p.url || '';
      if (!imgSrc) continue;

      const alreadyInFront = frontSrcs.some(fs => imgSrc.includes(fs.split('?')[0]));
      if (alreadyInFront) continue;

      const isPRType = (p.type && p.type !== 'main') || imgSrc.includes('/link-slot/') || imgSrc.includes('/banner/');
      if (isPRType) {
        prCount++;
        resultPages.push({ isPR: true, isRaw: true, prNo: prCount, src: imgSrc });
      } else {
        resultPages.push({ isPR: false, isRaw: false, pageNo: mainPageNo++, src: imgSrc });
      }
    }

    // 3. Ảnh quảng cáo cuối trang từ DOM
    const endAdSrcs = getEndAdImages();
    for (const adSrc of endAdSrcs) {
      const alreadyAdded = resultPages.some(item => item.src.includes(adSrc.split('?')[0]));
      if (!alreadyAdded) {
        prCount++;
        resultPages.push({ isPR: true, isRaw: true, prNo: prCount, src: adSrc });
      }
    }

    resultPages.forEach(p => {
      if (p.isPR) p.singlePR = (prCount === 1);
    });

    return {
      title: readable.title || "",
      seriesTitle: series.title || series.name || "",
      pages: resultPages
    };
  }

  /* =========================================================================
   * GIẢI MÃ MA TRẬN 4x4 GIGAVIEWER
   * ========================================================================= */
  async function descrambleGigaImage(rawBuffer, isJpg) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const img = await Utils.loadImage(rawBuffer);

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const canvas = DOC.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    // HẰNG SỐ GIẢI MÃ TẠI ĐÂY
    const DIVIDE_NUM = 4;   // Thuật toán ma trận 4x4
    const MULTIPLE = 8;     // Bội số lưới 8px

    const cellWidth = Math.floor(width / (DIVIDE_NUM * MULTIPLE)) * MULTIPLE;
    const cellHeight = Math.floor(height / (DIVIDE_NUM * MULTIPLE)) * MULTIPLE;

    for (let e = 0; e < DIVIDE_NUM * DIVIDE_NUM; e++) {
      const srcRow = Math.floor(e / DIVIDE_NUM);
      const srcCol = e % DIVIDE_NUM;

      const sx = srcCol * cellWidth;
      const sy = srcRow * cellHeight;

      const dx = srcRow * cellWidth;
      const dy = srcCol * cellHeight;

      ctx.drawImage(img, sx, sy, cellWidth, cellHeight, dx, dy, cellWidth, cellHeight);
    }

    const gw = cellWidth * 4, gh = cellHeight * 4;
    if (width > gw) ctx.drawImage(img, gw, 0, width - gw, height, gw, 0, width - gw, height);
    if (height > gh) ctx.drawImage(img, 0, gh, width, height - gh, 0, gh, width, height - gh);

    const mimeType = isJpg ? 'image/jpeg' : 'image/png';
    const outExt = isJpg ? 'jpg' : 'png';
    const blob = await new Promise(r => canvas.toBlob(r, mimeType, CONFIG.JPEG_QUALITY));

    canvas.width = 0;
    canvas.height = 0;

    return {
      ext: outExt,
      data: new Uint8Array(await blob.arrayBuffer())
    };
  }

  /* =========================================================================
   * TIẾN TRÌNH TẢI CHÍNH (6 LUỒNG TRONG RAM)
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: "Đang tải..." });

      let data = state.chapterData;
      if (!data) {
        data = fetchEpisodeData();
        state.chapterData = data;
      }

      if (!data || !data.pages?.length) throw new Error("Không tìm thấy trang truyện.");

      const pages = data.pages;
      const totalPages = pages.length;
      const useJpeg = Boolean(state.convertJpeg);

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const zip = new ZipClass();

      // Đính kèm file txt định danh ID tập
      const epId = getEpisodeId();
      zip.addFile(`${epId}.txt`, new Uint8Array(0));

      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

      const tasks = pages.map((pageObj) => async () => {
        const rawBuffer = await Utils.fetchBuffer(pageObj.src);

        // 1. Ảnh PR / Quảng cáo: Giữ nguyên file gốc từ CDN
        if (pageObj.isPR) {
          let ext = getExtensionFromUrl(pageObj.src);
          const fileName = pageObj.singlePR ? `PR.${ext}` : `PR_${pageObj.prNo}.${ext}`;
          return { fileName, data: new Uint8Array(rawBuffer) };
        }

        // 2. Trang truyện GigaViewer chuẩn: Giải mã ma trận 4x4
        const decoded = await descrambleGigaImage(rawBuffer, useJpeg);
        return {
          fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${decoded.ext}`,
          data: decoded.data
        };
      });

      const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
        if (ui) ui.updateProgress({ completed, total, status: "Đang tải..." });
      });

      if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
      await sleep(50);

      for (const res of results) {
        if (res?.data) zip.addFile(res.fileName, res.data);
      }

      const zipName = `${getCleanTitle(data.title, data.seriesTitle)}.zip`;
      zip.download(zipName);

      if (ui) {
        ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
        ui.setBusy(false);
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: "Lỗi: " + (err?.message || err) });
      console.error("[giga-dl] Error:", err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * KHỞI CHẠY VÀ SPA WATCHER
   * ========================================================================= */
  async function boot() {
    while (!DOC.body) await sleep(20);
    const ui = getUI();

    if (!isEpisodeUrl()) {
      if (ui?.panel) ui.panel.style.display = "none";
      return;
    }

    if (ui?.panel) {
      ui.panel.style.display = "block";
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
    }

    try {
      let data = null;
      let retries = 0;

      while (retries < 20) {
        data = fetchEpisodeData();
        if (data && data.pages?.length > 0) break;
        const json = getParsedEpisodeJson();
        if (json && retries > 3 && (!data || data.pages.length === 0)) {
          break; //
        }

        await sleep(150);
        retries++;
      }

      if (!data || !data.pages?.length) {
        throw new Error("Chương này chưa mở hoặc cần trả phí.");
      }

      state.chapterData = data;
      await sleep(80);

      if (ui) {
        ui.updateProgress({
          completed: 0,
          total: data.pages.length,
          status: "Sẵn sàng."
        });
        ui.setBusy(false);
      }
    } catch (err) {
      console.error("[giga-dl] Boot error:", err);
      if (ui) {
        ui.updateProgress({ status: "Lỗi: " + (err?.message || "không thể tải trang.") });
      }
    }
  }

  // Khởi động SPA Route Watcher
  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === "function") {
    watchRoute((newUrl) => {
      
      if (!isEpisodeUrl()) {
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = "none";
        state.chapterData = null;
        state.lastEpisodeId = "";
        state.lastUrl = "";
        state.running = false;
        return;
      }

      const currentEpId = getEpisodeId();
      if (state.lastEpisodeId && state.lastEpisodeId === currentEpId) return;

      state.lastUrl = newUrl;
      state.lastEpisodeId = currentEpId;
      state.chapterData = null;
      state.running = false;

      const ui = getUI();
      if (ui) ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
      boot();
    });
  }
  boot();
})();