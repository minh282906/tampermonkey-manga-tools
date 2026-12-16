// ==UserScript==
// @name         PUBLUS Universal Downloader
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      5.0.2
// @icon         http://www.google.com/s2/favicons?domain=publus.jp&sz=128
// @description  Tải manga trên toàn bộ hệ sinh thái ACCESS PUBLUS Reader / NFBR (BookWalker, Pixiv Comic Store, DMM Books, COMIC nettai, PASH UP!, Comic Boost, d Anime Store, dブック, マンガBANG!).
// @author       anonymous & AI
// @match        https://viewer.bookwalker.jp/*/viewer.html*
// @match        https://viewer-trial.bookwalker.jp/*/viewer.html*
// @match        https://viewer-subscription.bookwalker.jp/*/viewer.html*
// @match        https://comic-store-viewer.pixiv.net/static/viewer*
// @match        https://book.dmm.com/*
// @match        https://book.dmm.co.jp/*
// @match        https://www.comicnettai.com/*/viewer.html*
// @match        https://comicnettai.com/*/viewer.html*
// @match        https://pash-up.jp/*/viewer.html*
// @match        https://comic-boost.com/viewer/viewer.html*
// @match        https://animestore.docomo.ne.jp/animestore/comic_viewer/viewer.html*
// @match        https://dbook.docomo.ne.jp/view/*
// @match        https://web-viewer.manga-bang.com/viewer.html*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @connect      bookwalker.jp
// @connect      *.bookwalker.jp
// @connect      pixiv.net
// @connect      *.pixiv.net
// @connect      *.pximg.net
// @connect      dmm.com
// @connect      *.dmm.com
// @connect      dmm.co.jp
// @connect      *.dmm.co.jp
// @connect      comicnettai.com
// @connect      *.comicnettai.com
// @connect      pash-up.jp
// @connect      *.pash-up.jp
// @connect      comic-boost.com
// @connect      *.comic-boost.com
// @connect      animestore.docomo.ne.jp
// @connect      *.docomo.ne.jp
// @connect      dbook.docomo.ne.jp
// @connect      web-viewer.manga-bang.com
// @connect      manga-bang.com
// @connect      store-arc.manga-bang.com
//
// --- TỰ ĐỘNG TẢI VÀ UPDATE PHIÊN BẢN
// @updateURL    https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/PublusDownloader.user.js
// @downloadURL  https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/PublusDownloader.user.js
//
// --- TỰ ĐỘNG NẠP KHI CÀI ĐẶT ĐỘC LẬP QUA JSDELIVR ---
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/UniversalUI.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/RouteWatcher.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/PublusTools.js
// ==/UserScript==

(function publusUniversalDownloader() {
  'use strict';

  /* =========================================================================
   * CẤU HÌNH HỆ THỐNG
   * ========================================================================= */
  const CONFIG = {
    MAX_CONCURRENT: 6,   // 6 luồng tải song song
    JPEG_QUALITY: 1.0    // Chất lượng xuất JPG nếu chọn
  };

  const WIN = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
  const DOC = WIN.document;
  const sleep = ms => new Promise(resolve => WIN.setTimeout(resolve, ms));

  if (WIN.top !== WIN.self) return;

  const state = {
    running: false,
    convertJpeg: localStorage.getItem("publus-dl:convert-jpeg") === '1',
    chapterData: null,
    episodeData: null,
    ui: null,
    lastUrl: "",
    lastCid: ""
  };

  /* =========================================================================
   * BỘ ADAPTER THEME TỰ ĐỘNG
   * ========================================================================= */
  const SITE_THEMES = {
    "bookwalker.jp": {
      name: "BookWalker", color: "#0284c7", bg: "#ffffff", text: "#0284c7", btnBg: "#ffffff",
      btnColor: "#0284c7", btnBorder: "1px solid #0284c7", tabBg: "#ffffff", 
      tabColor: "#0284c7", tabBorder: "1px solid #0284c7", top: "44px"
    },
    "pixiv.net": { 
      name: "Pixiv Comic", color: "#0096fa", bg: "#ffffff", text: "#0096fa", btnBg: "#0096fa",
      btnColor: "#ffffff", btnBorder: "0", tabBg: "#0096fa", tabColor: "#ffffff",
      tabBorder: "none", top: "44px"
    },
    // FANZA Books (book.dmm.co.jp):
    "dmm.co.jp": {
      name: "FANZA Books", color: "#cc1835", bg: "#ffffff", text: "#000000", btnBg: "#cc1835",
      btnColor: "#ffffff", btnBorder: "0", tabBg: "#cc1835", tabColor: "#ffffff",
      tabBorder: "none", top: "64px"
    },
    // DMM Books (book.dmm.com):
    "dmm.com": {
      name: "DMM Books", color: "#00a4bd", bg: "#ffffff", text: "#000000", btnBg: "#00a4bd",
      btnColor: "#ffffff", btnBorder: "0", tabBg: "#00a4bd", tabColor: "#ffffff",
      tabBorder: "none", top: "64px"
    // COMIC nettai
    },
    "comicnettai.com": { 
      name: "COMIC nettai", color: "#eb6124", bg: "#ffffff", text: "#eb6124", 
      btnBg: "#eb6124", btnColor: "#ffffff", btnBorder: "0", 
      tabBg: "#eb6124", tabColor: "#ffffff", tabBorder: "none", top: "44px" 
    },
    // PASH UP!
    "pash-up.jp": { 
      name: "PASH UP!", color: "#38bdf8", bg: "#ffffff", text: "#e8364b", 
      btnBg: "#e8364b", btnColor: "#ffffff", btnBorder: "0", 
      tabBg: "#38bdf8", tabColor: "#ffffff", tabBorder: "none", top: "44px" 
    },
    // Comic Boost
    "comic-boost.com": { 
      name: "Comic Boost", color: "#53B5E7", bg: "#ffffff", text: "#0088cc", 
      btnBg: "#53B5E7", btnColor: "#ffffff", btnBorder: "0", 
      tabBg: "#53B5E7", tabColor: "#ffffff", tabBorder: "none", top: "44px" 
    },
    // d Anime Store
    "docomo.ne.jp": { 
      name: "d Anime Store", color: "#EB5427", bg: "#ffffff", text: "#EB5427", 
      btnBg: "#EB5427", btnColor: "#ffffff", btnBorder: "0", 
      tabBg: "#EB5427", tabColor: "#ffffff", tabBorder: "none", top: "44px" 
    },
    // dBook Docomo (dbook.docomo.ne.jp)
    "dbook.docomo.ne.jp": { 
      name: "dブック", color: "#3BB75E", bg: "#ffffff", text: "#3BB75E", 
      btnBg: "#3BB75E", btnColor: "#ffffff", btnBorder: "0", 
      tabBg: "#3BB75E", tabColor: "#ffffff", tabBorder: "none", top: "44px" 
    },
    // Manga-Bang (web-viewer.manga-bang.com)
    "manga-bang.com": { 
      name: "マンガBANG!", color: "#000000", bg: "#ffffff", text: "#000000", 
      btnBg: "#000000", btnColor: "#ffffff", btnBorder: "0", 
      tabBg: "#000000", tabColor: "#ffffff", tabBorder: "none", top: "44px" 
    },
  };

  function isBookWalker() {
    return WIN.location.hostname.includes("bookwalker.jp");
  }

  function isPixivStore() {
    return WIN.location.hostname.includes("comic-store-viewer.pixiv.net");
  }
  
  function isDmm() {
    return WIN.location.hostname.includes("dmm.co.jp") || WIN.location.hostname.includes("dmm.com");
  }

  function isComicNettai() {
    return WIN.location.hostname.includes('comicnettai.com');
  }

  function isPashUp() {
    return WIN.location.hostname.includes('pash-up.jp');
  }

  function isComicBoost() {
    return WIN.location.hostname.includes('comic-boost.com');
  }

  function isDocomo() {
    return WIN.location.hostname.includes("animestore.docomo.ne.jp");
  }

  function isDbook() {
    return WIN.location.hostname.includes("dbook.docomo.ne.jp");
  }

  function isMangaBang() {
    return WIN.location.hostname.includes("manga-bang.com");
  }

  // Xử lý webtoon
  // Quét toàn bộ từ khóa đọc dọc (Katakana, Hiragana, Kanji, Romaji)
  function isDmmWebtoon() {
    try {
      const fullText = (
        (DOC.title || '') + ' ' +
        (DOC.querySelector('meta[property="og:title"]')?.content || '') + ' ' +
        (state.dmmData?.title || '') + ' ' +
        (DOC.querySelector('h1, .title, [class*="title"]')?.textContent || '') + ' ' +
        WIN.location.href
      ).toLowerCase();

      return fullText.includes('タテヨミ') || 
             fullText.includes('たてよみ') || 
             fullText.includes('縦読み') || 
             fullText.includes('tateyomi') || 
             fullText.includes('webtoon');
    } catch (e) {
      return false;
    }
  }

  // Nếu là Tateyomi -> Luôn trả về 44px; Nếu là Manga thường -> Trả về top trong SITE_THEMES
  function getDmmTopOffset(defaultTop = "44px") {
    if (isDmmWebtoon()) return "44px";
    return defaultTop;
  }

  function resolveSiteTheme() {
    const host = WIN.location.hostname.toLowerCase();

    if (host.includes("dmm.com")) {
      const t = Object.assign({}, SITE_THEMES["dmm.com"]);
      t.top = getDmmTopOffset(t.top);
      return t;
    }
    if (host.includes("dmm.co.jp")) {
      const t = Object.assign({}, SITE_THEMES["dmm.co.jp"]);
      t.top = getDmmTopOffset(t.top);
      return t;
    }
    if (host.includes("dbook.docomo.ne.jp")) return SITE_THEMES["dbook.docomo.ne.jp"];
    if (host.includes("manga-bang.com"))     return SITE_THEMES["manga-bang.com"];
    if (host.includes("pixiv.net"))          return SITE_THEMES["pixiv.net"];
    if (host.includes("bookwalker.jp"))      return SITE_THEMES["bookwalker.jp"];
    if (host.includes("comicnettai.com"))    return SITE_THEMES["comicnettai.com"];
    if (host.includes("pash-up.jp"))         return SITE_THEMES["pash-up.jp"];
    if (host.includes("comic-boost.com"))    return SITE_THEMES["comic-boost.com"];
    if (host.includes("docomo.ne.jp"))       return SITE_THEMES["docomo.ne.jp"];

    return { name: "PUBLUS Reader", color: "#0284c7", bg: "#ffffff", text: "#0284c7", top: "44px" };
  }

  /* =========================================================================
   * 1. GIAO DIỆN UNIVERSAL UI 2 TẦNG
   * ========================================================================= */
  function getUI() {
    if (state.ui) return state.ui;
    const createUI = window.createMangaDownloaderUI || globalThis.createMangaDownloaderUI;

    if (typeof createUI === "function" && DOC.body) {
      const theme = resolveSiteTheme();
      const uiConfig = {
        storagePrefix: "publus-dl",
        title: theme.name,
        engine: "PUBLUS",
        themeColor: theme.color,
        themeBg: theme.bg,
        titleColor: theme.text,
        btnBg: theme.btnBg,
        btnColor: theme.btnColor,
        btnBorder: theme.btnBorder,
        tabBg: theme.tabBg,
        tabColor: theme.tabColor,
        tabBorder: theme.tabBorder,
        topOffset: theme.top,
        defaultJpgText: "Xuất file JPG (mặc định PNG)",
        onDownload: startDownload,
        onJpgChange: (checked) => {
          state.convertJpeg = checked;
          localStorage.setItem("publus-dl:convert-jpeg", checked ? '1' : '0');
        }
      };

      state.ui = createUI(uiConfig);
      state.ui.setBusy(true);

      if (state.ui?.panel) {
        const titleEl = state.ui.panel.querySelector('[style*="font: 800 13px"], [style*="font:800 13px"]');
        if (titleEl) {
          titleEl.innerHTML = `
            <div style="all:initial;display:block;font:800 13px/1.2 system-ui,sans-serif;color:${uiConfig.titleColor};letter-spacing:0.2px;">${uiConfig.title}</div>
            <div style="all:initial;display:block;font:700 9px/1.2 system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px;">PUBLUS READER</div>
          `;
        }
      }
    }
    return state.ui;
  }

  /* =========================================================================
   * 2. BỘ HỖ TRỢ XỬ LÝ CHUỖI VÀ URL
   * ========================================================================= */
  
  // Dành cho Iframe BookWalker và Pixiv Comic Store
  const FALLBACK_WIDTH  = 1440;
  const FALLBACK_HEIGHT = 2048;
  const FRAME_TIMEOUT   = 45000;

  function isEpisodeUrl() {
    const path = WIN.location.pathname;
    const search = WIN.location.search;

    if (isDbook()) return path.includes('/view/') && search.includes('cid=');
    if (isMangaBang()) return path.includes('viewer.html') && search.includes('cid=');
    if (isComicNettai() || isPashUp() || isComicBoost() || isDocomo()) {
      return path.includes('viewer.html') && search.includes('cid=');
    }

    if (isDmm()) {
      return search.includes('cid=') && /\/(?:tachiyomi|free_streaming|streaming|binding|viewer)/.test(path);
    }
    return /\/viewer\.html/.test(path) || /\/static\/viewer/.test(path) || search.includes('cid=');
  }

  function cleanString(str) {
    if (!str) return "";
    return str
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/【[^】]*】/g, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .trim();
  }

  function getEpisodeId() {
    try {
      const match = WIN.location.search.match(/[?&]cid=([^&#]+)/);
      if (match && match[1]) return decodeURIComponent(match[1]);
    } catch (e) {}
    const rt = getNFBRRuntime(WIN);
    return getModelProperty(rt?.model, "contentId") || "Publus_Manga";
  }

  function getCleanTitle() {
    try {
      if (isDmm() && state.dmmData?.title) {
        let raw = state.dmmData.title.replace(/〜/g, ' ').replace(/【[^】]*】/g, '').trim();
        return cleanString(raw) || `DMM_${getEpisodeId()}`;
      }

      const rt = getNFBRRuntime(WIN);
      let title = state.bwData?.title || "";

      // 1. Quét DOM chuẩn xác theo thẻ của Pixiv Store (#pagetitle) và BookWalker (.p-viewer__title)
      if (!title) {
        const headerEl = DOC.querySelector('#pagetitle .titleText, #pagetitle, .p-viewer__title, header h1');
        if (headerEl) title = headerEl.getAttribute('title') || headerEl.textContent.trim();
      }
      if (!title) title = rt?.menu?.getContentTitle?.() || "";
      if (!title && DOC.title && !DOC.title.includes("PUBLUS Reader")) {
        title = DOC.title;
      }

      let raw = title.replace(/[\/|]\s*BOOK\*WALKER.*/i, '')
                     .replace(/[-|｜]\s*pixiv.*$/i, '')
                     .trim();

      // 2. Lọc sạch tag rác khuyến mãi (giữ lại các bản đặc biệt)
      raw = raw.replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版))[^】]*】/gi, '').trim();
      raw = raw.replace(/\[[^\]]*\]/g, '').trim();
      raw = raw.replace(/^公式\s*[-－_]?\s*/i, '').trim();
      raw = raw.replace(/\u3000+/g, ' ').replace(/\s{2,}/g, ' ').trim();

      // 3. Phân tách Tên Truyện - Tên Tập
      const match = raw.match(/^(.*?)(?:[\s:：]+[-－–—/]?[\s:：]*|[\s:：]+)((?:第\s*)?[0-9０-９IVXLCDMivxlcdm一二三四五六七八九十百千万]+(?:\.[0-9]+)?\s*(?:話|巻|章|節|部|エピソード|分冊版|単話|前編|中編|後編)?.*)$/i);
      if (match && match[1] && match[2]) {
        return `${cleanString(match[1])} - ${cleanString(match[2])}`;
      }

      return cleanString(raw) || `Publus_${getEpisodeId()}`;
    } catch (e) {}

    return `Publus_${getEpisodeId()}`;
  }

  async function fetchDirect9LayerManifest(cid, siteName, defaultTitle = "") {
    const Tools = window.PublusTools || globalThis.PublusTools;
    let configUrl = "";
    for (let i = 0; i < 35; i++) {
      const entry = WIN.performance?.getEntriesByType?.('resource')?.find(r => r.name.includes('configuration_pack.json'));
      if (entry && entry.name) {
        configUrl = entry.name;
        break;
      }
      await sleep(100);
    }

    if (!configUrl) throw new Error(`Chưa bắt được gói tin cấu hình ${siteName}.`);

    const cdnBase = configUrl.substring(0, configUrl.indexOf('configuration_pack.json'));
    const authQuery = configUrl.includes('?') ? configUrl.substring(configUrl.indexOf('?') + 1) : "";
    const queryPart = authQuery ? `?${authQuery}` : "";

    const configRes = await WIN.fetch(configUrl);
    const configJson = await configRes.json();
    const { config, key1, key2, key3 } = Tools.decryptConfigurationPack(configJson.data);

    // Tiêu đề: Ưu tiên bóc cti trên URL (cho dBook), nếu không có thì bóc DOM (cho Manga-Bang)
    let title = "";
    const urlCti = new URL(WIN.location.href).searchParams.get('cti');
    if (urlCti) title = cleanString(decodeURIComponent(urlCti));

    if (!title) {
      const domTitle = DOC.querySelector('#pagetitle .titleText, #pagetitle, h1, .title, .p-viewer__title')?.textContent?.trim();
      if (domTitle) {
        let raw = cleanString(domTitle);
        // Gọt sạch các cụm tag khuyến mãi 【...】
        raw = raw.replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版))[^】]*】/gi, '').trim();
        // Tách vế tên truyện và số tập ở đuôi để chèn dấu " - "
        const match = raw.match(/^(.*?)\s+((?:第\s*)?[0-9０-９IVXLCDMivxlcdm一二三四五六七八九十百千万]+.*)$/i);
        if (match) {
          title = `${cleanString(match[1])} - ${cleanString(match[2])}`;
        } else {
          title = cleanString(raw);
        }
      }
    }

    if (!title) title = defaultTitle || cleanString(DOC.title.split(/[|｜]/)[0]) || `${siteName}_${cid}`;

    return {
      title,
      cid,
      pages: buildPublusPages(config, key1, key2, key3, cdnBase, queryPart, Tools)
    };
  }

  /* =========================================================================
   * HELPER DUYỆT TRANG DÙNG CHUNG CHO PUBLUS 32PX
   * ========================================================================= */
  function buildPublusPages(config, key1, key2, key3, baseUrl, queryPart, Tools) {
    const rawContents = config.configuration?.contents || [];
    const fileNameVersion = config.configuration?.['file-name-version'];
    const pages = [];
    let pageIndex = 0;

    for (let i = 0; i < rawContents.length; i++) {
        const item = rawContents[i];
        const fileInfo = config[item.file] || config[item.file?.replace('../', '')];
        if (!fileInfo) continue;
        // Với các sàn khác vẫn tôn trọng Linear === 0, riêng Manga-Bang thì lấy đủ toàn bộ trang
        if (!isMangaBang() && fileInfo.Linear === 0) continue;

      const pageList = fileInfo.FileLinkInfo?.PageLinkInfoList || [];
      const pageCount = fileInfo.FileLinkInfo?.PageCount || pageList.length;

      for (let pIdx = 0; pIdx < pageCount; pIdx++) {
        const pageObj = pageList[pIdx]?.Page;
        if (!pageObj) continue;

        pageObj.imgName = item.file;
        if (key1 && key2 && key3) {
          Tools.calcU2F(pageObj, key1, key2, key3);
        }

        const pNo = (pageObj.No !== undefined && pageObj.No !== null) ? String(pageObj.No) : "0";
        const imgHash = (key1 && key2 && key3 && fileNameVersion === "1.0")
          ? Tools.getImgURLHash(pNo, item.file, key1, key2, key3, fileNameVersion)
          : pNo;

        const subPath = `${item.file}/${imgHash}.jpeg`;
        const targetW = Number(pageObj.Size?.Width || 1440);
        const targetH = Number(pageObj.Size?.Height || 2048);

        pages.push({
          pageNo: pageIndex + 1,
          url: `${baseUrl}${subPath}${queryPart}`,
          width: targetW,
          height: targetH,
          pageInfo: pageObj,
          isScrambled: Boolean(pageObj.BlockWidth)
        });

        pageIndex++;
      }
    }
    return pages;
  }

  /* =========================================================================
   * 3.A NHÁNH DMM BOOKS
   * ========================================================================= */
  async function fetchDmmManifest() {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.PublusTools || globalThis.PublusTools;
    if (!Utils || !Tools) throw new Error("Chưa nạp đủ MangaUtils và PublusTools.");

    const params = new URLSearchParams(WIN.location.search);
    let cid = params.get('cid');
    let lin = params.get('lin') || '1'; // Nếu URL không có lin thì tự fallback về 1

    if (!cid) {
      const match = WIN.location.pathname.match(/\/product\/\d+\/([a-zA-Z0-9_-]+)/);
      if (match) cid = match[1];
    }
    if (!cid) throw new Error("Không tìm thấy CID trên trang DMM.");

    const authUrl = `https://${WIN.location.host}/viewerapi/auth/?cid=${encodeURIComponent(cid)}&lin=${encodeURIComponent(lin)}`;
    const authBuffer = await Utils.fetchBuffer(authUrl, {
      "Accept": "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest"
    });

    const rawAuth = JSON.parse(new TextDecoder().decode(authBuffer));
    const authData = rawAuth?.data || rawAuth?.result || rawAuth;

    if (!authData || (!authData.url && !authData.base_url)) {
      const msg = rawAuth?.message || rawAuth?.error || "Auth response rỗng";
      throw new Error(`DMM Auth lỗi: ${msg}`);
    }

    const cdnBaseUrl = (authData.url || authData.base_url).replace(/\/?$/, '/');
    const authInfo = authData.auth_info || authData.authInfo || {};
    const authQuery = typeof authInfo === 'string' ? authInfo : new URLSearchParams(authInfo).toString();

    // Thử tải configuration_pack.json
    let configData = null;
    let isNeedNormalDefault = false;

    try {
      const buf = await Utils.fetchBuffer(`${cdnBaseUrl}configuration_pack.json?${authQuery}`);
      configData = JSON.parse(new TextDecoder().decode(buf));
    } catch (e) {
      const buf = await Utils.fetchBuffer(`${cdnBaseUrl}normal_default/configuration_pack.json?${authQuery}`);
      configData = JSON.parse(new TextDecoder().decode(buf));
      isNeedNormalDefault = true;
    }

    if (!configData || !configData.configuration?.contents) {
      throw new Error("Không lấy được cấu hình configuration_pack.json của DMM.");
    }

    const pages = [];
    const contents = configData.configuration.contents;

    for (const content of contents) {
      const filename = content.file;
      const isShareFile = filename.includes('../');
      const fileData = configData[filename] || configData[filename.replace('../', '')];
      const fileInfo = fileData?.FileLinkInfo;
      const pageCount = fileInfo?.PageCount || 1;
      const pageLinkList = fileInfo?.PageLinkInfoList || [];

      for (let idx = 0; idx < pageCount; idx++) {
        const fileSubPath = isNeedNormalDefault
          ? `normal_default/${isShareFile ? filename.replace('../', '') : filename}/${idx}.jpeg`
          : `${filename}/${idx}.jpeg`;

        const pageData = pageLinkList[idx]?.Page || {};
        const size = pageData.Size || { Width: FALLBACK_WIDTH, Height: FALLBACK_HEIGHT };
        const rect = pageData.Rect || pageData.ContentArea || {};

        pages.push({
          pageNo: pages.length + 1,
          url: `${cdnBaseUrl}${fileSubPath}?${authQuery}`,
          pattern: Tools.computePattern(`${filename}/${idx}`),
          width: Number(size.Width || size.width || FALLBACK_WIDTH),
          height: Number(size.Height || size.height || FALLBACK_HEIGHT),
          rectX: Number(rect.X ?? rect.x ?? 0),
          rectY: Number(rect.Y ?? rect.y ?? 0)
        });
      }
    }

    return {
      title: authData.cti || rawAuth.cti || "DMM Books",
      cid: cid,
      pages: pages
    };
  }

  /* =========================================================================
   * 3.B NHÁNH BOOKWALKER
   * ========================================================================= */
  async function getBookWalkerDynamicChallenge() {
    const isTrial = WIN.location.hostname.includes("viewer-trial.bookwalker.jp") || WIN.location.href.includes("viewer-trial");
    if (isTrial) return null;

    // 1. Quét tìm URL getLoader thực tế từ lịch sử nạp mạng của trình duyệt
    let reqUrl = WIN.performance?.getEntriesByType?.('resource')?.find(r => r.name.includes('getLoader'))?.name;

    // 2. Nếu không thấy, tìm trên toàn bộ thẻ script của trang (kể cả body)
    if (!reqUrl) {
      const scripts = Array.from(DOC.querySelectorAll('script[src*="getLoader"], script[src*="browserWebApi"]'));
      if (scripts.length > 0) reqUrl = scripts[0].getAttribute('src');
    }

    // 3. Nếu vẫn không thấy, tự động ghép theo đúng version trên URL (ví dụ /03/16/ thay vì ép cứng /03/)
    if (!reqUrl) {
      const pathMatch = WIN.location.pathname.match(/^(\/\d+(?:\/\d+)?)\//);
      const verPrefix = pathMatch ? pathMatch[1] : '/03';
      reqUrl = `/browserWebApi${verPrefix}/getLoader`;
    }

    try {
      const res = await WIN.fetch(reqUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();

      const match = text.match(/(\w+)\s*=\s*function\(\)\s*\{([^{}]*toFixed[^{}]*)\}/);
      if (!match) throw new Error("Không khớp hàm toFixed trong getLoader.");

      const fn = new Function(match[2]);
      return fn();
    } catch (err) {
      console.warn("[publus-dl] Không bóc được thử thách getLoader:", err);
      return null;
    }
  }

  async function fetchBookWalkerManifest(cid) {
    const Tools = window.PublusTools || globalThis.PublusTools;
    const isTrial = WIN.location.hostname.includes("viewer-trial.bookwalker.jp") || WIN.location.href.includes("viewer-trial");
    const challengeNum = await getBookWalkerDynamicChallenge();

    let bid = localStorage.getItem('NFBR.Global/BrowserId');
    if (!bid) {
      bid = Date.now() + ("00000000" + Math.floor(Math.random() * 100000000)).slice(-8) + 'NFBR';
      localStorage.setItem('NFBR.Global/BrowserId', bid);
    }

    const params = new URLSearchParams({ cid: cid, BID: bid });
    if (challengeNum) params.set('cr', challengeNum);

    const currentSearch = new URLSearchParams(WIN.location.search);
    if (currentSearch.has('cty')) params.set('cty', currentSearch.get('cty'));

    const cookieMatch = DOC.cookie.match(/(?:^| )u1=([^;]+)/);
    if (cookieMatch) params.set('u1', cookieMatch[1]);
    const u2Match = DOC.cookie.match(/(?:^| )u2=([^;]+)/);
    if (u2Match) params.set('u2', u2Match[1]);

    
    let apiPrefix = '/browserWebApi';
    const matchedEntry = WIN.performance?.getEntriesByType?.('resource')?.find(r => r.name.match(/\/browserWebApi\d*\//));
    if (matchedEntry) {
      const match = matchedEntry.name.match(/\/(browserWebApi\d*)\//);
      if (match) apiPrefix = `/${match[1]}`;
    }

    const authApi = isTrial ? '/trial-page/c' : `${apiPrefix}/c`;
    const authRes = await WIN.fetch(`${authApi}?${params.toString()}`);
    const authData = await authRes.json();

    if (!authData.url || !authData.auth_info) {
      throw new Error(`Xác thực BookWalker thất bại (${authData.status || '401/Expired'})`);
    }

    const cdnBase = authData.url.replace(/\/?$/, '/');

    let authQuery = "";
    if (typeof authData.auth_info === 'string') {
      authQuery = authData.auth_info.replace(/^\?/, '');
    } else if (authData.auth_info && typeof authData.auth_info === 'object') {
      const info = authData.auth_info;
      const parts = [];
      for (const k of Object.keys(info)) {
        if (info[k] !== undefined && info[k] !== null) {
          parts.push(`${k}=${info[k]}`);
        }
      }
      authQuery = parts.join('&');
    }

    const configRes = await WIN.fetch(`${cdnBase}configuration_pack.json?${authQuery}`);
    const configJson = await configRes.json();

    let config, fileNameVersion, key1 = null, key2 = null, key3 = null;
    if (configJson.data && typeof configJson.data === 'string') {
      const decryptedPack = Tools.decryptConfigurationPack(configJson.data);
      config = decryptedPack.config;
      fileNameVersion = config.configuration?.['file-name-version'];
      key1 = decryptedPack.key1;
      key2 = decryptedPack.key2;
      key3 = decryptedPack.key3;
    } else {
      config = configJson;
      fileNameVersion = config.configuration?.['file-name-version'];
    }

    const rawContents = config.configuration?.contents || [];
    const pages = [];
    let pageIndex = 0;

    for (let i = 0; i < rawContents.length; i++) {
      const item = rawContents[i];
      const fileInfo = config[item.file];
      if (!fileInfo || fileInfo.Linear === 0) continue;

      const pageList = fileInfo.FileLinkInfo?.PageLinkInfoList || [];
      const pageCount = fileInfo.FileLinkInfo?.PageCount || pageList.length;

      for (let pIdx = 0; pIdx < pageCount; pIdx++) {
        const pageObj = pageList[pIdx]?.Page;
        if (!pageObj) continue;

        pageObj.imgName = item.file;
        if (key1 && key2 && key3) {
          Tools.calcU2F(pageObj, key1, key2, key3);
        }

        const pNo = (pageObj.No !== undefined && pageObj.No !== null) ? String(pageObj.No) : "0";
        const imgHash = (key1 && key2 && key3)
          ? Tools.getImgURLHash(pNo, item.file, key1, key2, key3, fileNameVersion)
          : pNo;

        const isCover = (pageIndex === 0);
        let fileName = `${imgHash}.jpeg`;
        if (!isTrial && isCover) fileName += 'bvCoverImage';

        const subPath = `${item.file}/${fileName}`;
        const dummyW = Number(pageObj.DummyWidth || 0);
        const dummyH = Number(pageObj.DummyHeight || 0);
        const targetW = Number(pageObj.Size?.Width || 1440);
        const targetH = Number(pageObj.Size?.Height || 2048);

        pages.push({
          pageNo: pageIndex + 1,
          url: `${cdnBase}${subPath}?${authQuery}`,
          width: targetW,
          height: targetH,
          rawW: targetW + dummyW,
          rawH: targetH + dummyH,
          pageInfo: pageObj,
          isCover: isCover,
          isScrambled: Boolean(pageObj.BlockWidth)
        });

        pageIndex++;
      }
    }

    let rawTitle = authData?.cti || config.configuration?.title || DOC.title || "";
    let cleanTitle = rawTitle
      .replace(/【(?!(?:フルカラー版|カラー版|完全版|特装版))[^】]*】/gi, '')
      .replace(/[\\/*?:"<>|]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    return {
      title: cleanTitle || `BookWalker_${cid}`,
      cid: cid,
      pages: pages
    };
  }

  /* =========================================================================
   * 3.C NHÁNH PIXIV COMIC STORE
   * ========================================================================= */
  async function fetchPixivStoreManifest(cid) {
    const Tools = window.PublusTools || globalThis.PublusTools;
    let configUrl = "";
    for (let i = 0; i < 30; i++) {
      const entry = WIN.performance?.getEntriesByType?.('resource')?.find(r => r.name.includes('configuration_pack.json'));
      if (entry && entry.name) {
        configUrl = entry.name;
        break;
      }
      await sleep(100);
    }

    if (!configUrl) {
      throw new Error("Chưa bắt được gói tin cấu hình Pixiv Comic Store.");
    }

    const cdnBase = configUrl.substring(0, configUrl.indexOf('configuration_pack.json'));
    const authQuery = configUrl.includes('?') ? configUrl.substring(configUrl.indexOf('?') + 1) : "";

    const configRes = await WIN.fetch(configUrl);
    const configJson = await configRes.json();

    let config, key1 = null, key2 = null, key3 = null;
    if (configJson.data && typeof configJson.data === 'string') {
      const decryptedPack = Tools.decryptConfigurationPack(configJson.data);
      config = decryptedPack.config;
      key1 = decryptedPack.key1;
      key2 = decryptedPack.key2;
      key3 = decryptedPack.key3;
    } else {
      config = configJson;
    }

    const rawContents = config.configuration?.contents || [];
    const pages = [];
    let pageIndex = 0;

    for (let i = 0; i < rawContents.length; i++) {
      const item = rawContents[i];
      const fileInfo = config[item.file];
      if (!fileInfo || fileInfo.Linear === 0) continue;

      const pageList = fileInfo.FileLinkInfo?.PageLinkInfoList || [];
      const pageCount = fileInfo.FileLinkInfo?.PageCount || pageList.length;

      for (let pIdx = 0; pIdx < pageCount; pIdx++) {
        const pageObj = pageList[pIdx]?.Page;
        if (!pageObj) continue;

        pageObj.imgName = item.file;
        if (key1 && key2 && key3) {
          Tools.calcU2F(pageObj, key1, key2, key3);
        }

        const pNo = (pageObj.No !== undefined && pageObj.No !== null) ? String(pageObj.No) : "0";
        const subPath = `${item.file}/${pNo}.jpeg`;

        const dummyW = Number(pageObj.DummyWidth || 0);
        const dummyH = Number(pageObj.DummyHeight || 0);
        const targetW = Number(pageObj.Size?.Width || 1440);
        const targetH = Number(pageObj.Size?.Height || 2048);

        pages.push({
          pageNo: pageIndex + 1,
          url: `${cdnBase}${subPath}?${authQuery}`,
          width: targetW,
          height: targetH,
          rawW: targetW + dummyW,
          rawH: targetH + dummyH,
          pageInfo: pageObj,
          isCover: (pageIndex === 0),
          isScrambled: Boolean(pageObj.BlockWidth)
        });

        pageIndex++;
      }
    }

    let realTitle = "";
    const domTitleEl = DOC.querySelector('#pagetitle .titleText, #pagetitle');
    if (domTitleEl) realTitle = domTitleEl.getAttribute('title') || domTitleEl.textContent.trim();
    if (!realTitle) {
      const firstFile = rawContents[0]?.file;
      realTitle = config[firstFile]?.Title || config.configuration?.title || "";
    }

    return {
      title: realTitle,
      cid: cid,
      pages: pages
    };
  }

  /* =========================================================================
   * 3.D NHÁNH PASH UP!
   * ========================================================================= */
  async function fetchPashUpManifest(cid) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.PublusTools || globalThis.PublusTools;

    const authBuf = await Utils.fetchBuffer(`https://pash-up.jp/pageapi/viewer/c.php${WIN.location.search}`);
    const auth = JSON.parse(new TextDecoder().decode(authBuf));
    const authQuery = auth.auth_info ? (typeof auth.auth_info === 'string' ? auth.auth_info : new URLSearchParams(auth.auth_info).toString()) : '';
    const queryPart = authQuery ? `?${authQuery}` : '';

    let configBuf = null;
    let finalBaseUrl = auth.url.replace(/\/?$/, '/');

    // Dò đường dẫn kép: Root vs normal_default/ (Trị lỗi 403 trên Pash Up)
    try {
      configBuf = await Utils.fetchBuffer(`${finalBaseUrl}configuration_pack.json${queryPart}`);
    } catch (err) {
      configBuf = await Utils.fetchBuffer(`${finalBaseUrl}normal_default/configuration_pack.json${queryPart}`);
      finalBaseUrl = `${finalBaseUrl}normal_default/`;
    }

    const configJson = JSON.parse(new TextDecoder().decode(configBuf));
    const { config, key1, key2, key3 } = Tools.decryptConfigurationPack(configJson.data);

    // --- XỬ LÝ TIÊU ĐỀ PASH UP (TỰ ĐẢO VỊ TRÍ CHUỖI CTI BỊ NGƯỢC CỦA API) ---
    let raw = cleanString(auth.cti || DOC.title || "");
    raw = raw.replace(/[-－–—\s]*PASH UP!.*/i, '').trim();

    let title = raw;
    // Bắt vế 1 (Chứa 第...話) và vế 2 (Tên truyện), sau đó ĐẢO LẠI: vế 2 - vế 1
    const invMatch = raw.match(/^((?:第\s*)?[0-9０-９]+(?:話|回|巻|章|話目).*?)\s*[-－–—]\s*(.+)$/i);
    if (invMatch) {
      title = `${cleanString(invMatch[2])} - ${cleanString(invMatch[1])}`;
    }
    title = title || `PashUp_${cid}`;

    return {
      title,
      cid,
      pages: buildPublusPages(config, key1, key2, key3, finalBaseUrl, queryPart, Tools)
    };
  }

  /* =========================================================================
   * 3.E NHÁNH COMIC BOOST
   * ========================================================================= */
  async function fetchComicBoostManifest(cid) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.PublusTools || globalThis.PublusTools;

    const authBuf = await Utils.fetchBuffer(`https://comic-boost.com/pageapi/viewer/c.php?cid=${encodeURIComponent(cid)}`);
    const auth = JSON.parse(new TextDecoder().decode(authBuf));
    const authQuery = auth.auth_info ? (typeof auth.auth_info === 'string' ? auth.auth_info : new URLSearchParams(auth.auth_info).toString()) : '';
    const queryPart = authQuery ? `?${authQuery}` : '';
    const finalBaseUrl = auth.url.replace(/\/?$/, '/');

    const configBuf = await Utils.fetchBuffer(`${finalBaseUrl}configuration_pack.json${queryPart}`);
    const configJson = JSON.parse(new TextDecoder().decode(configBuf));
    const { config, key1, key2, key3 } = Tools.decryptConfigurationPack(configJson.data);

    // --- XỬ LÝ TIÊU ĐỀ COMIC BOOST (ĐẢO NGƯỢC) ---
    let raw = cleanString(auth.cti || DOC.title || "");
    raw = raw.replace(/[-－–—\s]*comic-boost.*/i, '').trim();

    let title = raw;
    const parts = raw.split(/\s*[-－–—]\s*/);
    if (parts.length >= 2) {
      const isEp = s => /^(?:第\s*)?[0-9０-９]+(?:話|回|巻|章|話目)/i.test(s);
      if (isEp(parts[0]) && !isEp(parts[1])) {
        title = `${cleanString(parts[1])} - ${cleanString(parts[0])}`;
      } else if (!isEp(parts[0]) && isEp(parts[1])) {
        title = `${cleanString(parts[0])} - ${cleanString(parts[1])}`;
      }
    }

    return {
      title: title || `ComicBoost_${cid}`,
      cid,
      pages: buildPublusPages(config, key1, key2, key3, finalBaseUrl, queryPart, Tools)
    };
  }

  /* =========================================================================
   * 3.F NHÁNH D ANIME STORE (DOCOMO)
   * ========================================================================= */
  async function fetchDocomoManifest(cid) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.PublusTools || globalThis.PublusTools;

    const authBuf = await Utils.fetchBuffer(`https://api.book.animestore.docomo.ne.jp/api/publus/approval?cid=${cid}`);
    const auth = JSON.parse(new TextDecoder().decode(authBuf));
    const authQuery = auth.auth_info ? (typeof auth.auth_info === 'string' ? auth.auth_info : new URLSearchParams(auth.auth_info).toString()) : '';
    const queryPart = authQuery ? `?${authQuery}` : '';
    const finalBaseUrl = auth.url.replace(/\/?$/, '/');

    const configBuf = await Utils.fetchBuffer(`${finalBaseUrl}configuration_pack.json${queryPart}`);
    const configJson = JSON.parse(new TextDecoder().decode(configBuf));

    // Docomo dùng khóa ct, st, et nhúng sẵn dạng hex thay vì base64
    const unhex = hex => {
      const arr = [];
      for (let i = 0; i < hex.length; i += 2) arr.push(parseInt(hex.substr(i, 2), 16));
      return arr;
    };
    const key1 = unhex(configJson.ct);
    const key2 = unhex(configJson.st);
    const key3 = unhex(configJson.et);

    // --- XỬ LÝ TIÊU ĐỀ DOCOMO (TANKOBON NGUYÊN BẢN, KHỬ TRÙNG LẶP SERIES) ---
    let raw = cleanString(auth.cti || DOC.title || "");
    raw = raw.replace(/[-－–—\s]*dアニメストア.*/i, '').trim();

    // Khử trùng lặp do Docomo tự ghép "[Tên Series] [Tên Series（1）]"
    const spaceIdx = raw.indexOf(' ');
    if (spaceIdx > 0) {
      const part1 = raw.substring(0, spaceIdx).trim();
      const part2 = raw.substring(spaceIdx + 1).trim();
      if (part1 && part2 && part2.startsWith(part1)) {
        raw = part2; // Chỉ giữ vế sau (đã có đầy đủ tên sách, số tập và phụ đề)
      }
    }

    const title = cleanString(raw) || `Docomo_${cid}`;

    return {
      title,
      cid,
      pages: buildPublusPages(configJson, key1, key2, key3, finalBaseUrl, queryPart, Tools)
    };
  }

  /* =========================================================================
   * 3.G NHÁNH COMIC NETTAI
   * ========================================================================= */
  async function fetchComicNettaiManifest(cid) {
    const Utils = window.MangaUtils || globalThis.MangaUtils;
    const Tools = window.PublusTools || globalThis.PublusTools;

    const authBuf = await Utils.fetchBuffer(`https://www.comicnettai.com/api/viewer/c${WIN.location.search}`);
    const auth = JSON.parse(new TextDecoder().decode(authBuf));
    const authQuery = auth.auth_info ? (typeof auth.auth_info === 'string' ? auth.auth_info : new URLSearchParams(auth.auth_info).toString()) : '';
    const queryPart = authQuery ? `?${authQuery}` : '';
    const finalBaseUrl = auth.url.replace(/\/?$/, '/');

    const configBuf = await Utils.fetchBuffer(`${finalBaseUrl}configuration_pack.json${queryPart}`);
    const configJson = JSON.parse(new TextDecoder().decode(configBuf));
    const { config, key1, key2, key3 } = Tools.decryptConfigurationPack(configJson.data);

    // --- XỬ LÝ TIÊU ĐỀ COMIC NETTAI ---
    const rawContents = config?.configuration?.contents || [];
    const firstFile = rawContents[0]?.file;
    let ser = cleanString(config?.[firstFile]?.Title || config?.configuration?.title || "");

    if (!ser) {
      const domSeries = DOC.querySelector('#pagetitle .titleText, .series-title, .comic-title, h1');
      if (domSeries) ser = cleanString(domSeries.getAttribute('title') || domSeries.textContent);
    }
    if (!ser && DOC.title) {
      ser = cleanString(DOC.title.split(/[|｜]/)[0].replace(/[-－–—\s]*コミック熱帯.*/i, ''));
    }

    let ep = cleanString(auth.cti || "");
    const title = (ser && ep && !ser.includes(ep)) ? `${ser} - ${ep}` : (ser || ep || `ComicNettai_${cid}`);

    return {
      title,
      cid,
      pages: buildPublusPages(config, key1, key2, key3, finalBaseUrl, queryPart, Tools)
    };
  }

  // Hàm gọi riêng các nhánh
  async function fetchSiteManifest(cid) {
    if (isDbook())       return await fetchDirect9LayerManifest(cid, "dBook");
    if (isMangaBang())   return await fetchDirect9LayerManifest(cid, "MangaBang", "マンガBANG!");
    if (isPashUp())      return await fetchPashUpManifest(cid);
    if (isComicBoost())  return await fetchComicBoostManifest(cid);
    if (isDocomo())      return await fetchDocomoManifest(cid);
    if (isComicNettai()) return await fetchComicNettaiManifest(cid);
    if (isBookWalker())  return await fetchBookWalkerManifest(cid);
    if (isPixivStore())  return await fetchPixivStoreManifest(cid);
    if (isDmm())         return await fetchDmmManifest();
    return null;
  }

  /* =========================================================================
   * 4. PRE-NAVIGATION HOOK & IFRAME (FALLBACK CHO BOOKWALKER VÀ PIXIV COMIC STORE)
   * ========================================================================= */
  function getNFBRRuntime(targetWin = WIN) {
    try {
      let wins = [targetWin];
      if (targetWin.document) {
        const iframes = targetWin.document.querySelectorAll('iframe');
        for (const f of iframes) {
          try { if (f.contentWindow) wins.push(f.contentWindow); } catch(e){}
        }
      }

      for (const w of wins) {
        const a6G = w.NFBR?.a6G;
        if (!a6G) continue;

        const containers = [a6G.Initializer, a6G.Initial, a6G];
        for (const container of containers) {
          if (!container || typeof container !== 'object') continue;
          
          for (const key of Object.keys(container)) {
            const obj = container[key];
            if (!obj || typeof obj !== 'object') continue;

            const menu = obj.menu?.a6l || obj.a6l || obj.menu || (typeof obj.moveToPage === 'function' ? obj : null);
            const renderer = obj.renderer || menu?.renderer || obj.viewer_;
            
            const modelCandidates = [
              renderer?.model,
              obj.viewer_?.model,
              obj.model,
              menu?.model,
              menu?.renderer?.model
            ];

            let model = null;
            for (const m of modelCandidates) {
              if (!m) continue;
              const attr = m.attributes || m;
              if (attr.content || attr.configuration || attr.contents || attr.files || attr.total) {
                model = m;
                break;
              }
            }
            if (!model) model = renderer?.model || menu?.model || obj.model;

            if (menu || renderer || model) {
              return { win: w, init: obj, menu, renderer, model };
            }
          }
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function getModelProperty(obj, key) {
    try {
      if (typeof obj?.get === "function") return obj.get(key);
    } catch (e) {}
    return obj?.attributes?.[key];
  }

  function parsePositiveInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  }

  function getTotalPages(rt) {
    const model = rt?.model;
    const attr = model?.attributes || model || {};
    const a2u = attr.a2u || {};
    const isTrial = WIN.location.hostname.includes("viewer-trial.bookwalker.jp") || WIN.location.href.includes("viewer-trial");

    // Nếu là bản Trial: Ưu tiên số lượng trang nội dung thật từ configuration contents
    if (isTrial && attr.content?.configuration?.contents?.length) {
      return attr.content.configuration.contents.length;
    }

    const total = Number(
      getModelProperty(model, "total") ||
      attr.total ||
      a2u.X9U ||
      attr.content?.configuration?.contents?.length ||
      attr.content?.files?.length ||
      (Array.isArray(a2u.L3Y) ? a2u.L3Y.length * 2 : 0) ||
      (Array.isArray(attr.viewerWideScreenSpreads) ? attr.viewerWideScreenSpreads.length * 2 : 0) ||
      0
    );
    return Math.max(0, Math.floor(total));
  }

  function getPageDimensionFromLinkInfo(fileData) {
    const page = fileData?.PageLinkInfo?.[0]?.Page;
    const sizeObj = page?.Size || page?.size || page?.PageSize;
    return {
      width: parsePositiveInt(sizeObj?.width, 0),
      height: parsePositiveInt(sizeObj?.height, 0)
    };
  }

  function getTargetPageDimensions(pageObj, defaultDim = { width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT }) {
    return {
      width: parsePositiveInt(pageObj?.width, defaultDim.width),
      height: parsePositiveInt(pageObj?.height, defaultDim.height)
    };
  }

  function addPageToMap(pageMap, pageData, index, fileData) {
    if (!pageData && !Number.isFinite(index)) return;
    const pageIdx = Number.isFinite(Number(pageData?.index)) ? Number(pageData.index) : Number(index);
    if (!Number.isFinite(pageIdx) || pageIdx < 0) return;

    const linkDim = getPageDimensionFromLinkInfo(fileData);
    const w = parsePositiveInt(pageData?.width, linkDim.width || FALLBACK_WIDTH);
    const h = parsePositiveInt(pageData?.height, linkDim.height || FALLBACK_HEIGHT);

    const existing = pageMap.get(pageIdx) || {};
    pageMap.set(pageIdx, {
      ...existing,
      index: pageIdx,
      width: parsePositiveInt(existing.width, w),
      height: parsePositiveInt(existing.height, h),
      file: pageData?.file || existing.file || ""
    });
  }

  function getPageListFromNFBR(rt) {
    const model = rt.model;
    const attr = model?.attributes || model || {};
    const a2u = getModelProperty(model, "a2u") || attr.a2u || {};
    const content = getModelProperty(model, "content") || attr.content || attr.configuration || {};
    const configContents = content.configuration?.contents || content.contents || attr.contents || [];
    const files = content.files || attr.files || [];

    const pageMap = new Map();
    const spreadsList = a2u.r8q || a2u.L3Y || a2u.l3Y || attr.viewerWideScreenSpreads || attr.viewerWideScreenImageModels || [];

    if (Array.isArray(spreadsList)) {
      for (const spread of spreadsList) {
        if (spread.left) addPageToMap(pageMap, spread.left, spread.left?.index, files[spread.left?.index]);
        if (spread.right) addPageToMap(pageMap, spread.right, spread.right?.index, files[spread.right?.index]);
        if (Number.isFinite(spread.pageIndex)) {
          addPageToMap(pageMap, { index: spread.pageIndex, width: spread.width, height: spread.height }, spread.pageIndex, files[spread.pageIndex]);
        }
      }
    }

    if (Array.isArray(configContents)) {
      configContents.forEach((cItem, idx) => {
        addPageToMap(pageMap, { index: idx, file: cItem?.file || cItem?.src }, idx, files[idx]);
      });
    }

    const totalPages = getTotalPages(rt) || pageMap.size || configContents.length || files.length;
    for (let i = 0; i < totalPages; i++) {
      // Chỉ bổ sung nếu index đó thực sự có file tương ứng, tránh nhồi trang ma vượt quá số trang thật
      if (!pageMap.has(i) && (files[i] || configContents[i])) {
        addPageToMap(pageMap, { index: i }, i, files[i]);
      }
    }

    const list = Array.from(pageMap.values())
      .filter(p => Number.isFinite(p.index) && p.index >= 0)
      .sort((a, b) => a.index - b.index)
      .map(p => ({
        ...p,
        width: parsePositiveInt(p.width, FALLBACK_WIDTH),
        height: parsePositiveInt(p.height, FALLBACK_HEIGHT)
      }));

    if (!list.length) throw new Error("Không tìm thấy danh mục trang PUBLUS.");
    return list;
  }

  function getCurrentPageIndex(rt) {
    const p = Number(getModelProperty(rt?.model, "viewerPage"));
    if (Number.isFinite(p) && p >= 0) return Math.floor(p);

    const spread = getModelProperty(rt?.model, "viewerSpread");
    const idx = Number(spread?.pageIndex ?? spread?.left?.index ?? spread?.right?.index);
    return Number.isFinite(idx) && idx >= 0 ? Math.floor(idx) : 0;
  }

  function getPageSide(spread, pageIndex) {
    if (!spread) return null;
    if (Number(spread.left?.index) === Number(pageIndex)) return "left";
    if (Number(spread.right?.index) === Number(pageIndex)) return "right";
    if (Number(spread.pageIndex) === Number(pageIndex) && spread.left) return "left";
    return null;
  }

  function ensureIframeBridge(win) {
    if (win.__bw_bridge) return;
    try {
      win.eval(`
        (function() {
          var capturedMasters = new Map();
          var currentPIdx = 0;
          var currentPageMeta = null;

          try {
            var nativeImg = window.Image;
            window.Image = class extends nativeImg {
              constructor(w, h) {
                super(w, h);
                this.crossOrigin = 'anonymous';
              }
            };
          } catch(e) {}

          function installNFBRHook() {
            var proto = window.NFBR?.a6G?.a5x?.prototype;
            if (!proto || proto.__bw_hooked) return;
            proto.__bw_hooked = true;

            for (var key in proto) {
              if (key === 'initialize' || key === 'constructor' || typeof proto[key] !== 'function') continue;

              (function(methodName) {
                var orig = proto[methodName];
                var fnLen = orig.length;

                proto[methodName] = function() {
                  var args = Array.prototype.slice.call(arguments);

                  try {
                    // ===============================================================
                    // 1. HÀM 15 THAM SỐ (X3V / x1e): Bắt Master Canvas sạch 100% từ Web Worker
                    // ===============================================================
                    if (fnLen === 15) {
                      var res = orig.apply(this, arguments);
                      var dummyCanvas = args[1];
                      var masterW = args[3] || 1440;
                      var masterH = args[4] || 2048;

                      if (dummyCanvas && (dummyCanvas instanceof HTMLCanvasElement || dummyCanvas.tagName === 'CANVAS') && dummyCanvas.width >= 500) {
                        var pIdx = currentPIdx;
                        var page = currentPageMeta || {};
                        var targetW = (page && typeof page.width === 'number' && page.width > 0) ? page.width : (args[3] || dummyCanvas.width);
                        var targetH = (page && typeof page.height === 'number' && page.height > 0) ? page.height : (args[4] || dummyCanvas.height);

                        var existing = capturedMasters.get(pIdx) || {};
                        var flag = existing.flag ?? (pIdx === 0 ? 2 : 0);
                        var diffW = dummyCanvas.width > targetW ? (dummyCanvas.width - targetW) : 0;
                        var cropX = (flag === 2 || pIdx === 0) ? Math.ceil(diffW / 2) : (flag === 1 ? diffW : 0);

                        // Clone Master Canvas sạch 100% (chưa hề qua e1p bóp méo hay F0Y chèn Barcode)
                        var sharpC = document.createElement('canvas');
                        sharpC.width = targetW;
                        sharpC.height = targetH;
                        var sCtx = sharpC.getContext('2d', { alpha: false });
                        sCtx.imageSmoothingEnabled = false;
                        sCtx.mozImageSmoothingEnabled = false;
                        sCtx.webkitImageSmoothingEnabled = false;
                        sCtx.msImageSmoothingEnabled = false;
                        sCtx.drawImage(dummyCanvas, cropX, 0, targetW, targetH, 0, 0, targetW, targetH);

                        capturedMasters.set(pIdx, {
                          ...existing,
                          pIdx: pIdx,
                          sharpCanvas: sharpC,
                          width: targetW,
                          height: targetH,
                          flag: flag,
                          isScrambled: true
                        });
                      }
                      return res;
                    }

                    // ===============================================================
                    // 2. HÀM 5 THAM SỐ (e1p / i3n): Theo dõi trang, cờ flag và bắt ảnh thô
                    // Tuyệt đối KHÔNG gọi orig.call để tránh bị dính Watermark/Barcode 2px
                    // ===============================================================
                    if (fnLen === 5) {
                      var page = args[1];
                      var imgSource = args[2];
                      var flag = args[4];

                      if (page && typeof page.index === 'number') {
                        currentPIdx = page.index;
                        currentPageMeta = page;

                        var existing = capturedMasters.get(page.index) || {};
                        if (flag !== undefined) existing.flag = flag;

                        var isRealDrawable = imgSource && (
                          imgSource instanceof HTMLImageElement ||
                          imgSource instanceof HTMLCanvasElement ||
                          (typeof ImageBitmap !== 'undefined' && imgSource instanceof ImageBitmap) ||
                          imgSource.tagName === 'IMG' ||
                          imgSource.tagName === 'CANVAS'
                        );

                        if (isRealDrawable) {
                          var srcW = imgSource.naturalWidth || imgSource.width || 0;
                          var srcH = imgSource.naturalHeight || imgSource.height || 0;

                          if (srcW >= 500 && srcH >= 500) {
                            var rawC = document.createElement('canvas');
                            rawC.width = srcW;
                            rawC.height = srcH;
                            var rCtx = rawC.getContext('2d', { alpha: false });
                            rCtx.imageSmoothingEnabled = false;
                            rCtx.mozImageSmoothingEnabled = false;
                            rCtx.webkitImageSmoothingEnabled = false;
                            rCtx.msImageSmoothingEnabled = false;
                            rCtx.drawImage(imgSource, 0, 0);

                            existing.rawCanvas = rawC;
                            existing.rawW = srcW;
                            existing.rawH = srcH;

                            // Đối với trang bìa / trang không xáo trộn (không đi qua hàm 15 tham số)
                            // Lưu trực tiếp rawC làm Master sạch 1:1, không qua xử lý bóp méo
                            if (!existing.sharpCanvas) {
                              existing.sharpCanvas = rawC;
                              existing.width = srcW;
                              existing.height = srcH;
                              existing.isScrambled = false;
                            }
                          }
                        }

                        capturedMasters.set(page.index, {
                          ...existing,
                          pIdx: page.index
                        });
                      }
                    }
                  } catch(e) {}

                  return orig.apply(this, arguments);
                };
              })(key);
            }
          }

          installNFBRHook();
          var timer = setInterval(function() {
            if (window.NFBR?.a6G?.a5x?.prototype) {
              installNFBRHook();
              if (window.NFBR?.a6G?.a5x?.prototype.__bw_hooked) clearInterval(timer);
            }
          }, 30);

          window.__bw_bridge = {
            capturedMasters: capturedMasters,
            capture: function(pIdx, mimeType, quality) {
              return new Promise(function(resolve, reject) {
                try {
                  var item = capturedMasters.get(Number(pIdx));
                  var canvas = item?.sharpCanvas;
                  var rawCanvas = item?.rawCanvas;

                  if (!canvas) {
                    var init = window.NFBR?.a6G?.Initializer?.T1V || window.NFBR?.a6G?.Initializer?.F7F || window.NFBR?.a6G?.Initial?.T1V;
                    var menu = init?.menu?.a6l || init?.a6l || init?.menu;
                    var renderer = init?.renderer || menu?.renderer;
                    var screen = renderer?.currentScreen;
                    canvas = screen?.canvas;
                  }

                  if (!canvas || !canvas.width || !canvas.height) {
                    return reject(new Error("Canvas chưa sẵn sàng để xuất ảnh."));
                  }

                  function exportBlob(c, mType, qVal) {
                    return new Promise(function(res, rej) {
                      if (typeof c.toBlob === 'function') {
                        c.toBlob(function(blob) {
                          if (!blob) return rej(new Error("toBlob null"));
                          var reader = new FileReader();
                          reader.onload = function() { res(new Uint8Array(reader.result)); };
                          reader.onerror = rej;
                          reader.readAsArrayBuffer(blob);
                        }, mType, qVal);
                      } else {
                        var dataUrl = c.toDataURL(mType, qVal);
                        var base64 = dataUrl.split(',')[1];
                        var bin = atob(base64);
                        var ab = new ArrayBuffer(bin.length);
                        var ua = new Uint8Array(ab);
                        for (var i = 0; i < bin.length; i++) ua[i] = bin.charCodeAt(i);
                        res(ua);
                      }
                    });
                  }

                  exportBlob(canvas, mimeType, quality).then(function(cleanBytes) {
                    if (item && item.isScrambled === false && rawCanvas) {
                      // Trang không xáo trộn: Xuất cả bản raw JPG gốc
                      exportBlob(rawCanvas, 'image/jpeg', 0.98).then(function(rawBytes) {
                        resolve({
                          cleanData: cleanBytes,
                          rawData: rawBytes,
                          isScrambled: false
                        });
                      }).catch(function() {
                        resolve({ cleanData: cleanBytes, rawData: null, isScrambled: false });
                      });
                    } else {
                      resolve({ cleanData: cleanBytes, rawData: null, isScrambled: true });
                    }
                  }).catch(reject);

                } catch (err) {
                  reject(err);
                }
              });
            }
          };
        })();
      `);
    } catch (e) {
      console.error("[publus-dl] Lỗi khởi tạo Main-World Bridge:", e);
    }
  }

  function updateIframeSize(iframeEl, pageDim) {
    const targetW = parsePositiveInt(pageDim?.width, FALLBACK_WIDTH);
    const targetH = parsePositiveInt(pageDim?.height, FALLBACK_HEIGHT);
    iframeEl.width = String(targetW);
    iframeEl.height = String(targetH);
    iframeEl.style.width = targetW + "px";
    iframeEl.style.height = targetH + "px";
  }

  async function resizeIframeAndTrigger(iframeEl, pageObj) {
    updateIframeSize(iframeEl, getTargetPageDimensions(pageObj));
    try {
      const win = iframeEl.contentWindow;
      win.dispatchEvent(new win.CustomEvent("resize"));
    } catch (e) {}
    await sleep(60);
  }

  function createWorkerIframe(initialPage) {
    DOC.getElementById("publus-worker-iframe")?.remove();

    const url = new URL(WIN.location.href);
    url.hash = "tm-publus-downloader-silent";

    const iframe = DOC.createElement("iframe");
    iframe.id = "publus-worker-iframe";
    iframe.src = url.href;
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.position = "fixed";
    iframe.style.left = "0px";
    iframe.style.top = "0px";
    iframe.style.opacity = "0.01";
    iframe.style.pointerEvents = "none";
    iframe.style.zIndex = "2147483646";

    updateIframeSize(iframe, getTargetPageDimensions(initialPage));

    iframe.addEventListener('load', () => {
      try {
        ensureIframeBridge(iframe.contentWindow);
      } catch (e) {}
    });

    (DOC.body || DOC.documentElement).appendChild(iframe);
    return iframe;
  }

  async function waitForRender(iframeEl, pageIndex, timeoutMs = FRAME_TIMEOUT) {
    const startTime = Date.now();
    let retryCount = 0;

    while (Date.now() - startTime < timeoutMs) {
      const win = iframeEl.contentWindow;
      const rt = getNFBRRuntime(win);
      if (!rt) {
        await sleep(100);
        continue;
      }

      ensureIframeBridge(win);

      if (win.__bw_bridge?.capturedMasters?.has(Number(pageIndex))) {
        await sleep(40);
        return { runtime: rt, fromHook: true };
      }

      const screen = rt.renderer?.currentScreen;
      const spread = getModelProperty(rt.model, "viewerSpread");
      const side = getPageSide(spread, pageIndex);
      const drawn = side === "right" ? screen?.rightIsDrawn : screen?.leftIsDrawn;
      const canvas = screen?.canvas;

      if (side && drawn === true && canvas && canvas.width > 0 && canvas.height > 0) {
        await new Promise(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)));
        await sleep(80);
        return { runtime: rt, screen, side };
      }

      if (Date.now() - startTime > 1500 * (retryCount + 1)) {
        retryCount++;
        try {
          const menu = rt.menu;
          if (typeof menu?.moveToPage === "function") {
            menu.moveToPage(Number(pageIndex));
          } else if (typeof menu?.a6l?.moveToPage === "function") {
            menu.a6l.moveToPage(Number(pageIndex));
          }
        } catch (e) {}
      }

      await sleep(80);
    }

    throw new Error(`Render trang ${pageIndex + 1} timeout.`);
  }

  async function navigateToPage(iframeEl, pageIndex) {
    const startTime = Date.now();
    let rt = null;

    while (Date.now() - startTime < FRAME_TIMEOUT) {
      const win = iframeEl.contentWindow;
      rt = getNFBRRuntime(win);
      if (rt) {
        ensureIframeBridge(win);
        break;
      }
      await sleep(100);
    }

    if (!rt) throw new Error("Không tìm thấy hàm điều khiển trang PUBLUS.");

    const menu = rt.menu;
    const model = rt.model;
    try {
      if (typeof menu?.moveToPage === "function") {
        menu.moveToPage(Number(pageIndex));
      } else if (typeof menu?.a6l?.moveToPage === "function") {
        menu.a6l.moveToPage(Number(pageIndex));
      } else if (typeof model?.set === "function") {
        model.set("viewerPage", Number(pageIndex));
      }
    } catch (e) {}

    return await waitForRender(iframeEl, Number(pageIndex));
  }

  async function renderCanvasToBlob(iframeEl, pageObj, renderResult, isJpg) {
    const win = iframeEl.contentWindow;
    ensureIframeBridge(win);

    const mimeType = isJpg ? 'image/jpeg' : 'image/png';
    const quality = isJpg ? CONFIG.JPEG_QUALITY : undefined;

    if (win.__bw_bridge?.capture) {
      const res = await win.__bw_bridge.capture(pageObj.index, mimeType, quality);
      return {
        cleanData: res.cleanData,
        rawData: res.rawData,
        isScrambled: res.isScrambled,
        ext: isJpg ? 'jpg' : 'png'
      };
    } else {
      throw new Error("Không thể kết nối tới Bridge trích xuất ảnh sạch.");
    }
  }

  /* =========================================================================
   * 5. RENDER CANVAS
   * ========================================================================= */
  async function renderPublusCanvas(img, coords, targetW, targetH, cropX = 0, cropY = 0, isJpg = false, pageNo = 1) {
    const canvas = DOC.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    if (!coords || coords.length === 0) {
      ctx.drawImage(img, cropX, cropY, targetW, targetH, 0, 0, targetW, targetH);
    } else {
      for (let i = 0; i < coords.length; i++) {
        const b = coords[i];
        ctx.drawImage(
          img,
          b.destX, b.destY, b.width, b.height,
          b.srcX - cropX, b.srcY - cropY, b.width, b.height
        );
      }
    }

    const mimeType = isJpg ? 'image/jpeg' : 'image/png';
    const outExt = isJpg ? 'jpg' : 'png';
    const blob = await new Promise(r => canvas.toBlob(r, mimeType, CONFIG.JPEG_QUALITY));

    canvas.width = 0;
    canvas.height = 0;

    return {
      fileName: `${String(pageNo).padStart(3, '0')}.${outExt}`,
      data: new Uint8Array(await blob.arrayBuffer())
    };
  }

  /* =========================================================================
   * 6. TIẾN TRÌNH TẢI CHÍNH
   * ========================================================================= */
  async function startDownload() {
    if (state.running) return;
    const ui = getUI();

    state.running = true;
    if (ui) ui.setBusy(true);

    try {
      if (ui) ui.updateProgress({ completed: 0, total: 0, status: "Đang tải..." });

      const isBwTrial = WIN.location.hostname.includes("viewer-trial.bookwalker.jp") || WIN.location.href.includes("viewer-trial");
      const useJpeg = isBwTrial ? true : Boolean(state.convertJpeg);

      const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
      const Utils = window.MangaUtils || globalThis.MangaUtils;
      const tools = window.PublusTools || globalThis.PublusTools;
      const zip = new ZipClass();

      const cid = getEpisodeId();

      // Nạp dữ liệu từ RAM hoặc gọi Router
      let data = state.chapterData;
      if (!data) {
        try {
          data = await fetchSiteManifest(cid);
          state.chapterData = data;
        } catch (manifestErr) {
          console.warn("[publus-dl] Kéo Direct Manifest không thành công, dùng dữ liệu Reader trong RAM:", manifestErr);
        }
      }

      // =======================================================================
      // NHÁNH 1: DMM BOOKS & FANZA BOOKS (THẾ HỆ CŨ 64PX)
      // =======================================================================
      if (isDmm() && data?.pages?.length > 0) {
        const pages = data.pages;
        const totalPages = pages.length;

        const safeCid = String(data.cid || cid || 'publus').replace(/[\\/*?:"<>|]/g, '_');
        zip.addFile(`${safeCid}.txt`, new Uint8Array(0));
        if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

        const tasks = pages.map(pageObj => async () => {
          await sleep(40);
          const rawBuffer = await Utils.fetchBuffer(pageObj.url);
          const img = await Utils.loadImage(rawBuffer, 'image/jpeg');
          const coords = tools.PublusCoordsGenerator(img.width, img.height, 64, 64, pageObj.pattern);
          const cropX = Number(pageObj.rectX ?? 0);
          const cropY = Number(pageObj.rectY ?? 0);
          return await renderPublusCanvas(img, coords, pageObj.width, pageObj.height, cropX, cropY, useJpeg, pageObj.pageNo);
        });

        const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
          if (ui) ui.updateProgress({ completed, total, status: "Đang tải..." });
        });

        if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
        await sleep(50);

        for (const res of results) {
          if (res?.data) zip.addFile(res.fileName, res.data);
        }

        zip.download(`${getCleanTitle()}.zip`);
        if (ui) {
          ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
          ui.setBusy(false);
        }
        return;
      }

      // =======================================================================
      // NHÁNH 2: TOÀN BỘ CÁC SÀN 32PX DIRECT (BW, PIXIV, PASH UP, BOOST, DOCOMO, NETTAI)
      // =======================================================================
      if (data?.pages?.length > 0) {
        const pages = data.pages;
        const totalPages = pages.length;

        const safeCid = String(data.cid || cid || 'publus').replace(/[\\/*?:"<>|]/g, '_');
        zip.addFile(`${safeCid}.txt`, new Uint8Array(0));
        if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

        let currentAuthQuery = null;

        const tasks = pages.map(pageObj => async () => {
          let retryCount = 0;
          while (retryCount < 3) {
            try {
              let fetchUrl = pageObj.url;
              if (currentAuthQuery) {
                fetchUrl = pageObj.url.split('?')[0] + '?' + currentAuthQuery;
              }

              let rawBuffer;
              if (isMangaBang()) {
                rawBuffer = await Utils.fetchBuffer(fetchUrl);
              } else {
                  const res = await WIN.fetch(fetchUrl, {
                  method: "GET",
                  mode: "cors",
                  credentials: "omit",
                  referrer: ""
                });

                // Tự gia hạn token nếu bị 403 giữa chừng (đặc thù BookWalker TTL ngắn)
                if (res.status === 403 && (isBookWalker() || isPixivStore())) {
                  const freshData = isBookWalker() ? await fetchBookWalkerManifest(cid) : await fetchPixivStoreManifest(cid);
                  if (freshData?.pages?.[0]?.url) {
                    currentAuthQuery = freshData.pages[0].url.split('?')[1];
                    retryCount++;
                    await sleep(300);
                    continue;
                  }
                }

                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                rawBuffer = await res.arrayBuffer();
              }

              const realExt = Utils.detectExt(rawBuffer);
              const uint8 = new Uint8Array(rawBuffer);

              if (isBwTrial) {
                return {
                  pageNo: pageObj.pageNo,
                  fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${realExt}`,
                  data: uint8,
                  rawData: uint8,
                  rawExt: realExt,
                  isScrambled: false
                };
              }

              if (!pageObj.isScrambled) {
                if (useJpeg) {
                  return {
                    pageNo: pageObj.pageNo,
                    fileName: `${String(pageObj.pageNo).padStart(3, '0')}.${realExt}`,
                    data: uint8,
                    rawData: uint8,
                    rawExt: realExt,
                    isScrambled: false
                  };
                }
              }

              const img = await Utils.loadImage(rawBuffer, 'image/jpeg');
              const pageInfo = pageObj.pageInfo || {};
              const cropX = Number(pageInfo.ContentArea?.X || pageInfo.Rect?.X || 0);
              const cropY = Number(pageInfo.ContentArea?.Y || pageInfo.Rect?.Y || 0);
              const coords = pageObj.isScrambled ? tools.getBlocks(pageInfo, img.width, img.height) : null;
              const decoded = await renderPublusCanvas(img, coords, pageObj.width, pageObj.height, cropX, cropY, useJpeg, pageObj.pageNo);

              return {
                pageNo: pageObj.pageNo,
                fileName: decoded.fileName,
                data: decoded.data,
                rawData: uint8,
                rawExt: realExt,
                isScrambled: pageObj.isScrambled
              };
            } catch (err) {
              // CHỈ KÍCH HOẠT DUY NHẤT CHO BOOKWALKER KHI TOKEN HẾT HẠN
              if (isBookWalker()) {
                try {
                  const freshData = await fetchBookWalkerManifest(cid);
                  if (freshData?.pages?.[0]?.url) {
                    currentAuthQuery = freshData.pages[0].url.split('?')[1] || "";
                  }
                } catch (renewErr) {}
              }

              if (retryCount >= 3) throw err;
              retryCount++;
              await sleep(500);
            }
          }
        });

        const results = await Utils.runParallelQueue(tasks, CONFIG.MAX_CONCURRENT, (completed, total) => {
          if (ui) ui.updateProgress({ completed, total, status: "Đang tải..." });
        });

        if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
        await sleep(50);

        for (const res of results) {
          if (res?.data) {
            zip.addFile(res.fileName, res.data);
            if (!isBwTrial && res.pageNo === 1 && res.isScrambled === false && res.rawData) {
              const coverExt = res.rawExt || 'jpg';
              if (!res.fileName.endsWith(`.${coverExt}`)) {
                zip.addFile(`001.${coverExt}`, res.rawData);
              }
            }
          }
        }

        // Ưu tiên tiêu đề riêng đã giải quyết sạch của từng sàn
        const finalZipName = data.title ? `${data.title}.zip` : `${getCleanTitle()}.zip`;
        zip.download(finalZipName);

        if (ui) {
          ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
          ui.setBusy(false);
        }
        return;
      }

      // =======================================================================
      // NHÁNH 3: PHAO CỨU SINH IFRAME FALLBACK (BOOKWALKER & PIXIV STORE)
      // =======================================================================
      console.warn("[publus-dl] Thông báo: Đang chạy chế độ chậm (Fallback Iframe). Hãy báo lại dev.");
      
      if (!state.episodeData) return;
      const { rt: mainRt, pagesList } = state.episodeData;
      const totalPages = pagesList.length;

      if (!totalPages) throw new Error("Không tìm thấy trang truyện.");

      const initialPageIndex = getCurrentPageIndex(mainRt);
      zip.addFile(`${cid}.txt`, new Uint8Array(0));

      const workerIframe = createWorkerIframe(pagesList[0]);
      if (ui) ui.updateProgress({ completed: 0, total: totalPages, status: "Đang tải..." });

      try {
        for (let i = 0; i < totalPages; i++) {
          const pageObj = pagesList[i];
          await resizeIframeAndTrigger(workerIframe, pageObj);
          const renderResult = await navigateToPage(workerIframe, pageObj.index);
          const capture = await renderCanvasToBlob(workerIframe, pageObj, renderResult, useJpeg);

          zip.addFile(`${String(i + 1).padStart(3, '0')}.${capture.ext}`, capture.cleanData);

          if (capture.isScrambled === false && capture.rawData) {
            const rawExt = Utils.detectExt(capture.rawData.buffer) || 'jpg';
            if (capture.ext !== rawExt) {
              zip.addFile(`${String(i + 1).padStart(3, '0')}.${rawExt}`, capture.rawData);
            }
          }

          if (ui) {
            ui.updateProgress({
              completed: i + 1,
              total: totalPages,
              status: "Đang tải..."
            });
          }

          await sleep(50);
        }

        if (ui) ui.updateProgress({ completed: totalPages, total: totalPages, status: "Đang đóng gói file ZIP..." });
        await sleep(50);

        zip.download(`${getCleanTitle()}.zip`);
        if (ui) {
          ui.updateProgress({ completed: totalPages, total: totalPages, status: "Hoàn tất." });
          ui.setBusy(false);
        }
      } finally {
        if (workerIframe) {
          try {
            const win = workerIframe.contentWindow;
            const rt = getNFBRRuntime(win);
            if (rt && typeof rt.menu?.moveToPage === "function") {
              rt.menu.moveToPage(initialPageIndex);
            }
          } catch (e) {}
          try { workerIframe.remove(); } catch (e) {}
        }
      }
    } catch (err) {
      if (ui) ui.updateProgress({ status: "Lỗi: " + (err?.message || err) });
      console.error("[publus-dl] Download failed", err);
    } finally {
      state.running = false;
    }
  }

  /* =========================================================================
   * 7. KHỞI CHẠY VÀ THEO DÕI SPA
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
      if (!DOC.body.contains(ui.panel)) DOC.body.appendChild(ui.panel);
      ui.setBusy(true);
      ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
    }

    try {
      const cid = getEpisodeId();
      let data = null;
      let retries = 0;

      // 1. Quét tìm Direct Manifest
      while (retries < 25) {
        try {
          data = await fetchSiteManifest(cid);
          if (data && data.pages?.length > 0) break;
        } catch (e) {}
        await sleep(150);
        retries++;
      }

      if (data && data.pages?.length > 0) {
        state.chapterData = data;

        if (isDmm() && ui?.panel) {
          ui.panel.style.top = getDmmTopOffset(resolveSiteTheme().top);
        }

        const isBwTrial = WIN.location.hostname.includes("viewer-trial.bookwalker.jp") || WIN.location.href.includes("viewer-trial");
        let trialExt = null;

        if (isBwTrial) {
          try {
            const Utils = window.MangaUtils || globalThis.MangaUtils;
            const testUrl = data.pages[0]?.url;
            if (testUrl) {
              const testBuf = await Utils.fetchBuffer(testUrl);
              trialExt = Utils.detectExt(testBuf);
            }
          } catch (e) {}
        }

        if (ui) {
          const progressOpts = { completed: 0, total: data.pages.length, status: "Sẵn sàng." };
          if (trialExt) progressOpts.format = trialExt;

          ui.updateProgress(progressOpts);
          ui.setBusy(false);
        }
        return;
      }

      // 2. Dự phòng an toàn (Iframe Fallback / NFBR Runtime trong RAM)
      let rt = null;
      let pagesList = [];
      let attempts = 0;

      while (attempts < 60) {
        rt = getNFBRRuntime(WIN);
        if (rt) {
          try {
            pagesList = getPageListFromNFBR(rt);
            if (pagesList.length > 0) break;
          } catch (e) {}
        }
        await sleep(150);
        attempts++;
      }

      if (pagesList.length > 0) {
        state.episodeData = { rt, pagesList };
        await sleep(80);
        if (ui) {
          ui.updateProgress({ completed: 0, total: pagesList.length, status: "Sẵn sàng." });
          ui.setBusy(false);
        }
      } else {
        throw new Error("Không thể trích xuất trang truyện.");
      }
    } catch (err) {
      console.error("[publus-dl] Boot error:", err);
      if (ui) {
        ui.updateProgress({ status: "Lỗi: " + (err?.message || "Không thể tải trang.") });
      }
    }
  }

  const watchRoute = window.initRouteWatcher || globalThis.initRouteWatcher;
  if (typeof watchRoute === "function") {
    watchRoute((newUrl) => {

      // Nếu thực sự thoát ra ngoài (không còn cid=) -> Ẩn bảng
      if (!isEpisodeUrl()) {
        const ui = getUI();
        if (ui?.panel) ui.panel.style.display = "none";
        state.chapterData = null;
        state.episodeData = null;
        state.lastCid = "";
        state.lastUrl = "";
        state.running = false;
        return;
      }

      const currentCid = getEpisodeId();
      if (state.lastCid && state.lastCid === currentCid) return;

      state.lastUrl = newUrl;
      state.lastCid = currentCid;
      state.chapterData = null;
      state.episodeData = null;
      state.running = false;

      const ui = getUI();
      if (ui) {
        ui.panel.style.display = "block";
        if (!DOC.body.contains(ui.panel)) DOC.body.appendChild(ui.panel);
        ui.setBusy(true);
        ui.updateProgress({ completed: 0, total: 0, status: "Đang kiểm tra..." });
      }
      boot();
    });
  }
  boot();
})();