// ==UserScript==
// @name         SpeedBinb Inspector
// @namespace    https://github.com/minh282906/tampermonkey-manga-tools
// @version      2.3.1
// @description  Inspector soi ma trận, rãnh đệm Gutter và tải đối chiếu 2 bản ảnh cho BookLive, Cmoa, Yanmaga, GauGau Monster+, ...
// @author       anonymous & AI
// @match        https://booklive.jp/*
// @match        https://*.booklive.jp/*
// @match        https://www.cmoa.jp/bib/speedreader/*
// @match        https://yanmaga.jp/*
// @match        https://gaugau.futabanet.jp/*
// @match        https://voltage-comics.com/*
// @match        https://*.voltage-comics.com/*
// @match        https://www.yomonga.com/*
// @match        https://yomonga.com/*
// @match        https://kirapo.jp/pt/*
// @match        https://www.123hon.com/vw/*
// @match        https://comic-porta.com/p_data/*
// @match        https://televikun-super-hero-comics.com/rensai/*/*/
// @match        https://binb.bricks.pub/contents/*
// @match        https://*.bookhodai.jp/speedreader/*
// @match        https://e-comi.shogakukan.co.jp/*
// @match        https://shogakukan-comic.jp/reader/*
// @match        https://www.comic-valkyrie.com/samplebook/*
// @match        https://comic-valkyrie.com/samplebook/*
// @match        https://www.s-manga.net/*
// @match        https://s-manga.net/*
// @match        https://sp.handycomic.jp/*
// @match        https://handycomic.jp/*
// @match        https://www.kodansha.co.jp/*
// @match        https://kodansha.co.jp/*
// @match        https://reader.futabasha.co.jp/*
// @match        https://www.hayakawa-online.co.jp/*
// @match        https://hayakawa-online.co.jp/*
// @match        https://reader.mangaplaza.com/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-start
//
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/PureZipWriter.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/MangaUtils.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/decoders/SpeedBinbTools.js
// @require      https://cdn.jsdelivr.net/gh/minh282906/tampermonkey-manga-tools@main/cores/InspectorUI.js
// ==/UserScript==

(function speedBinbInspector() {
  'use strict';
  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DOC = WIN.document;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (WIN.top !== WIN.self) return;

  async function resolveSpeedBinbManifest(Tools, Utils) {
    const url = location.href, origin = location.origin;

    // A. BOOKLIVE
    if (url.includes('booklive.jp')) {
      let cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid || DOC.getElementById('content')?.getAttribute('data-ptbinb-cid');
      if (!cid) { const m = location.pathname.match(/bviewer\/(?:s\/)?([0-9a-zA-Z_-]+)/); if (m && m[1] !== 's' && m[1] !== 'index') cid = m[1]; }
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://booklive.jp/bib-api/bibGetCntntInfo?cid=${cid}&dmytime=${Date.now()}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const server = item.ContentsServer, isTrial = server.includes('trial') || !item.p, p = item.p || "";
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl), ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);
      let ttx = "";
      if (isTrial) {
        const jsBuf = await Utils.fetchBuffer(`${server}/content.js?dmytime=${Date.now()}`);
        const js = new TextDecoder().decode(jsBuf);
        ttx = JSON.parse(js.slice(js.indexOf('{'), js.lastIndexOf('}') + 1)).ttx || "";
      } else {
        const cntntBuf = await Utils.fetchBuffer(`${server}/sbcGetCntnt.php?cid=${cid}&p=${p}&vm=1&dmytime=${Date.now()}`);
        ttx = JSON.parse(new TextDecoder().decode(cntntBuf)).ttx || "";
      }
      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({ filename: m[1], src: isTrial ? `${server}/${m[1]}/M_H.jpg` : `${server}/sbcGetImg.php?cid=${cid}&src=${encodeURIComponent(m[1])}&p=${p}&vm=1&q=0` });
        }
      }
      return { site: "BookLive", cid, ctbl, ptbl, files };
    }

    // B. COMIC CMOA
    if (url.includes('cmoa.jp')) {
      const params = new URL(url).searchParams;
      let cid = params.get('cid') || DOC.getElementById('content')?.getAttribute('data-ptbinb-cid');
      if (!cid) return null;

      const uParams = Array.from({ length: 10 }, (_, i) => params.get(`u${i}`) ? `&u${i}=${encodeURIComponent(params.get(`u${i}`))}` : '').join('');
      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://www.cmoa.jp/bib/sws/bibGetCntntInfo.php?cid=${cid}&dmytime=${Date.now()}&k=${k}${uParams}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const server = item.ContentsServer;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl), ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);
      const cntntBuf = await Utils.fetchBuffer(`${server}/sbcGetCntnt.php?cid=${cid}&p=${item.p}&dmytime=${Date.now()}${uParams}`);
      const cntnt = JSON.parse(new TextDecoder().decode(cntntBuf));
      const files = [], seen = new Set();
      for (const m of cntnt.ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({ filename: m[1], src: `${server}/sbcGetImg.php?cid=${cid}&src=${encodeURIComponent(m[1])}&p=${item.p}&q=0` });
        }
      }
      return { site: "Comic Cmoa", cid, ctbl, ptbl, files };
    }

    // C. YANMAGA WEB
    if (url.includes('yanmaga.jp')) {
      const contentEl = DOC.getElementById('content') || DOC.querySelector('[data-ptbinb-cid]');
      let cid = new URLSearchParams(location.search).get("cid") || contentEl?.getAttribute('data-ptbinb-cid') || contentEl?.dataset?.ptbinbCid || location.pathname.match(/\/viewer\/comics\/[^\/]+\/([a-zA-Z0-9_-]+)/)?.[1];
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const action = location.pathname.match(/\/viewer\/comics\/[^\/]+\/([a-zA-Z0-9_-]+)/)?.[1] || "";
      const actionParam = action ? `&random_identification=${action}` : '';
      const infoBuf = await Utils.fetchBuffer(`https://yanmaga.jp/viewer/bibGetCntntInfo?cid=${cid}&dmytime=${Date.now()}&k=${k}${actionParam}&type=comics`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const server = item.ContentsServer;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl), ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);
      let ttxJson = null;
      try {
        const ttxBuf = await Utils.fetchBuffer(`${server}/content`);
        ttxJson = JSON.parse(new TextDecoder().decode(ttxBuf));
      } catch(e) {
        const ttxBuf = await Utils.fetchBuffer(`${server.replace(/\/\d+$/, '')}/content`);
        ttxJson = JSON.parse(new TextDecoder().decode(ttxBuf));
      }
      const files = [], seen = new Set();
      for (const m of ttxJson.ttx.matchAll(/pages\/[a-zA-Z0-9_.-]+\.(?:jpg|jpeg|png|webp)/gi)) {
        if (m[0] && !seen.has(m[0])) { seen.add(m[0]); files.push({ filename: m[0], src: `${server}/img/${m[0]}?q=0` }); }
      }
      return { site: "Yanmaga Web", cid, ctbl, ptbl, files };
    }

    // D. GauGau Monster+ (Hỗ trợ URL dạng work/.../episodes/... và chuẩn M_H.jpg)
    if (url.includes('futabanet.jp')) {
      let contentEl = DOC.getElementById('content');
      let cid = contentEl?.dataset?.ptbinbCid || contentEl?.getAttribute('data-ptbinb-cid');
      if (!cid) {
        const m = location.pathname.match(/episodes\/([a-zA-Z0-9_-]+)/);
        if (m) cid = m[1];
      }
      if (!cid) return null;

      const ptbinb = contentEl?.dataset?.ptbinb || "/api/bibGetCntntInfo";
      const delimiter = ptbinb.includes('?') ? '&' : '?';
      const k = Tools.generateRandomString32(cid);

      const infoBuf = await Utils.fetchBuffer(`${origin}${ptbinb}${delimiter}dmytime=${Date.now()}&cid=${cid}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const server = item.ContentsServer;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl), ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);
      const rawBuf = await Utils.fetchBuffer(`${server}/content.js?dmytime=${Date.now()}`);
      const raw = new TextDecoder().decode(rawBuf);
      const ttxJson = JSON.parse(raw.replace(/^DataGet_Content\(/, '').replace(/\);?\s*$/, ''));
      const files = [], seen = new Set();
      for (const m of ttxJson.ttx.matchAll(/(pages\/[a-zA-Z0-9_]*.jpg)/gm)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          // Chuẩn M_H.jpg của Gaugau Futabanet theo SpeedBinbDownloader.user.js
          files.push({ filename: m[1], src: `${server}/${m[1]}/M_H.jpg` });
        }
      }
      return { site: "GauGau Monster+", cid, ctbl, ptbl, files };
    }

    // E. VOLTAGE COMICS
    if (url.includes('voltage-comics.com')) {
      let cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid || DOC.getElementById('content')?.getAttribute('data-ptbinb-cid');
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://voltage-comics.com/sws/bibGetCntntInfo?cid=${cid}&dmytime=${Date.now()}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const server = item.ContentsServer;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl), ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);
      const cntntBuf = await Utils.fetchBuffer(`${server}content`);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({ filename: m[1], src: `${server}img/${m[1]}?q=0` });
        }
      }
      return { site: "Voltage Comics", cid, ctbl, ptbl, files };
    }

    // F. YOMONGA
    if (url.includes('yomonga.com')) {
      let cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid || DOC.getElementById('content')?.getAttribute('data-ptbinb-cid');
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://www.yomonga.com/binb/sws/apis/bibGetCntntInfo.php?cid=${cid}&dmytime=${Date.now()}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const server = item.ContentsServer;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl), ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);
      const cntntBuf = await Utils.fetchBuffer(`${server}content`);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/(images\/[a-zA-Z0-9_]*.jpg)[^A-Z]*orgwidth="(\d*)" orgheight="(\d*)"/gm)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({ filename: m[1], src: `${server}img/${m[1]}?q=0` });
        }
      }
      return { site: "Yomonga", cid, ctbl, ptbl, files };
    }

    // G. OHTA WEB COMIC / BRICKS
    if (url.includes('bricks.pub')) {
      const mCid = location.pathname.match(/\/contents\/([^\/?#]+)/);
      const cid = mCid?.[1] || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const ptbinb = DOC.getElementById('content')?.dataset?.ptbinb || "https://console.binb.bricks.pub/bibGetCntntInfo";
      const k = Tools.generateRandomString32(cid);
      const apiUrl = new URL(ptbinb, location.href);
      apiUrl.searchParams.set("cid", cid);
      apiUrl.searchParams.set("k", k);
      apiUrl.searchParams.set("dmytime", Date.now());

      const infoBuf = await Utils.fetchBuffer(apiUrl.href);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = item.ctbl ? Tools.getDecryptedTable(cid, k, item.ctbl) : null;
      const ptbl = item.ptbl ? Tools.getDecryptedTable(cid, k, item.ptbl) : null;

      let ttx = "";
      try {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}content.js?dmytime=${Date.now()}`);
        const rawText = new TextDecoder().decode(cntntBuf);
        ttx = JSON.parse(rawText.replace(/^DataGet_Content\(/, '').replace(/\);?\s*$/, '')).ttx || "";
      } catch (e) {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}content`);
        ttx = JSON.parse(new TextDecoder().decode(cntntBuf)).ttx || "";
      }

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          // Nạp chuẩn file M_H.jpg trên S3 để vượt rào HTTP 403
          const src = m[1].includes('M_H.jpg')
            ? `${serverBase}${m[1]}`
            : `${serverBase}${m[1]}/M_H.jpg`;
          files.push({ filename: m[1], src });
        }
      }
      return { site: "Ohta Web Comic", cid, ctbl, ptbl, files };
    }

    // H. BOOKHODAI
    if (url.includes('bookhodai.jp')) {
      const params = new URL(url).searchParams;
      const cid = params.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const ptbinbRel = DOC.getElementById('content')?.dataset?.ptbinb || "https://viewer.bookhodai.jp/sws/apis/bibGetCntntInfo.php";
      const k = Tools.generateRandomString32(cid);
      const apiUrl = new URL(ptbinbRel, location.href);
      apiUrl.searchParams.set("cid", cid);
      apiUrl.searchParams.set("k", k);
      apiUrl.searchParams.set("dmytime", Date.now());

      for (const [key, val] of new URL(location.href).searchParams.entries()) {
        if (!apiUrl.searchParams.has(key)) apiUrl.searchParams.set(key, val);
      }

      const infoBuf = await Utils.fetchBuffer(apiUrl.href);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = item.ctbl ? Tools.getDecryptedTable(cid, k, item.ctbl) : null;
      const ptbl = item.ptbl ? Tools.getDecryptedTable(cid, k, item.ptbl) : null;

      let ttx = "";
      try {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}content.js?dmytime=${Date.now()}`);
        const rawText = new TextDecoder().decode(cntntBuf);
        ttx = JSON.parse(rawText.replace(/^DataGet_Content\(/, '').replace(/\);?\s*$/, '')).ttx || "";
      } catch (e) {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}content`);
        ttx = JSON.parse(new TextDecoder().decode(cntntBuf)).ttx || "";
      }

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          const src = m[1].includes('M_H.jpg')
            ? `${serverBase}${m[1]}`
            : `${serverBase}${m[1]}/M_H.jpg`;
          files.push({ filename: m[1], src });
        }
      }
      return { site: "Bookhodai", cid, ctbl, ptbl, files };
    }

    // I. SHOGAKUKAN E-COMI
    if (url.includes('e-comi.shogakukan.co.jp')) {
      const params = new URL(url).searchParams;
      const cid = params.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const ptbinbRel = DOC.getElementById('content')?.dataset?.ptbinb || "/sws/apis/bibGetCntntInfo";
      const k = Tools.generateRandomString32(cid);
      const apiUrl = new URL(ptbinbRel, location.href);
      apiUrl.searchParams.set("cid", cid);
      apiUrl.searchParams.set("k", k);
      apiUrl.searchParams.set("dmytime", Date.now());

      // Kế thừa toàn bộ tham số phân quyền u0..u9 từ URL
      const uParams = Array.from({ length: 10 }, (_, i) => {
        const val = params.get(`u${i}`);
        return val ? `&u${i}=${encodeURIComponent(val)}` : '';
      }).join('');

      // 1. Kéo API lấy khóa giải mã và ContentsServer
      const infoBuf = await Utils.fetchBuffer(apiUrl.href);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0];
      if (!item?.ContentsServer || !item?.p) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const p = item.p;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl);
      const ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);

      // 2. Kéo cấu hình TTX chuẩn sbcGetCntnt.php với cờ vm=2
      const cntntUrl = `${serverBase}sbcGetCntnt.php?cid=${cid}&p=${p}&vm=2&dmytime=${Date.now()}${uParams}`;
      const cntntBuf = await Utils.fetchBuffer(cntntUrl);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      // 3. Tạo link ảnh chuẩn sbcGetImg.php với cờ vm=2
      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        const filename = m[1];
        if (filename && !seen.has(filename)) {
          seen.add(filename);
          const imgSrc = `${serverBase}sbcGetImg.php?cid=${cid}&src=${encodeURIComponent(filename)}&p=${p}&vm=2&q=0${uParams}`;
          files.push({ filename, src: imgSrc });
        }
      }

      return { site: "e-Comi", cid, ctbl, ptbl, files };
    }

    // I2. SHOGAKUKAN COMIC (shogakukan-comic.jp/reader/*)
    if (url.includes('shogakukan-comic.jp')) {
      const params = new URL(url).searchParams;
      const cid = params.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const ptbinbRel = DOC.getElementById('content')?.dataset?.ptbinb || "https://shogakukan-comic.jp/reader/sws/bibGetCntntInfo.php";
      const k = Tools.generateRandomString32(cid);
      const apiUrl = new URL(ptbinbRel, location.href);
      apiUrl.searchParams.set("cid", cid);
      apiUrl.searchParams.set("k", k);
      apiUrl.searchParams.set("dmytime", Date.now());

      const uParams = Array.from({ length: 10 }, (_, i) => {
        const val = params.get(`u${i}`);
        if (val) apiUrl.searchParams.set(`u${i}`, val);
        return val ? `&u${i}=${encodeURIComponent(val)}` : '';
      }).join('');

      const infoBuf = await Utils.fetchBuffer(apiUrl.href);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0];
      if (!item?.ContentsServer || !item?.p) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const p = item.p;
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl);
      const ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);

      const cntntUrl = `${serverBase}sbcGetCntnt.php?cid=${cid}&p=${p}&dmytime=${Date.now()}${uParams}`;
      const cntntBuf = await Utils.fetchBuffer(cntntUrl);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        const filename = m[1];
        if (filename && !seen.has(filename)) {
          seen.add(filename);
          const imgSrc = `${serverBase}sbcGetImg.php?cid=${cid}&src=${encodeURIComponent(filename)}&p=${p}&q=0${uParams}`;
          files.push({ filename, src: imgSrc });
        }
      }

      return { site: "小学館コミック", cid, ctbl, ptbl, files };
    }

    // J. S-MANGA (s-manga.net)
    if (url.includes('s-manga.net')) {
      const cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const apiUrl = `https://www.s-manga.net/reader/sws/apis/bibGetCntntInfo.php?cid=${cid}&dmytime=${Date.now()}&k=${k}`;
      const infoBuf = await Utils.fetchBuffer(apiUrl);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = item.ctbl ? Tools.getDecryptedTable(cid, k, item.ctbl) : null;
      const ptbl = item.ptbl ? Tools.getDecryptedTable(cid, k, item.ptbl) : null;

      let ttx = "";
      try {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}content.js?dmytime=${Date.now()}`);
        const rawText = new TextDecoder().decode(cntntBuf);
        const jsonMatch = rawText.slice(rawText.indexOf('{'), rawText.lastIndexOf('}') + 1);
        ttx = JSON.parse(jsonMatch).ttx || "";
      } catch (e) {}

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          const src = m[1].includes('M_H.jpg') ? `${serverBase}${m[1]}` : `${serverBase}${m[1]}/M_H.jpg`;
          files.push({ filename: m[1], src });
        }
      }
      return { site: "S-MANGA", cid, ctbl, ptbl, files };
    }

    // K. HANDY COMIC (sp.handycomic.jp)
    if (url.includes('handycomic.jp')) {
      const cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://sp.handycomic.jp/bib-api/bibGetCntntInfo?cid=${cid}&dmytime=${Date.now()}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; 
      if (!item?.ContentsServer) return null;

      const isTrial = item.ContentsServer.includes('trial') || !item.p;
      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl);
      const ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);

      let ttx = "";
      if (isTrial) {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}content.js?dmytime=${Date.now()}`);
        const rawText = new TextDecoder().decode(cntntBuf);
        ttx = JSON.parse(rawText.slice(rawText.indexOf('{'), rawText.lastIndexOf('}') + 1)).ttx || "";
      } else {
        const cntntBuf = await Utils.fetchBuffer(`${serverBase}sbcGetCntnt.php?cid=${cid}&p=${item.p}&vm=1&dmytime=${Date.now()}`);
        ttx = JSON.parse(new TextDecoder().decode(cntntBuf)).ttx || "";
      }

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          const src = isTrial
            ? `${serverBase}${m[1]}/M_H.jpg`
            : `${serverBase}sbcGetImg.php?cid=${cid}&src=${encodeURIComponent(m[1])}&p=${item.p}&vm=1&q=0`;
          files.push({ filename: m[1], src });
        }
      }
      return { site: "Handy Comic", cid, ctbl, ptbl, files };
    }

    // L. KODANSHA WEB (kodansha.co.jp)
    if (url.includes('kodansha.co.jp')) {
      const cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://www.kodansha.co.jp/ebooks/api/bibGetCntntInfo?cid=${cid}&dmytime=${Date.now()}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const contentBase = serverBase.replace(/\/img\/$/, '/');
      const imgBase = serverBase.endsWith('/img/') ? serverBase : `${serverBase}img/`;

      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl);
      const ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);

      const cntntBuf = await Utils.fetchBuffer(`${contentBase}content`);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({ filename: m[1], src: `${imgBase}${m[1]}?q=0` });
        }
      }
      return { site: "Kodansha", cid, ctbl, ptbl, files };
    }

    // M. FUTABASHA READER (reader.futabasha.co.jp)
    if (url.includes('reader.futabasha.co.jp')) {
      const cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://reader.futabasha.co.jp/sws/bibGetCntntInfo?cid=${cid}&dmytime=${Date.now()}&k=${k}`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = item.ctbl ? Tools.getDecryptedTable(cid, k, item.ctbl) : null;
      const ptbl = item.ptbl ? Tools.getDecryptedTable(cid, k, item.ptbl) : null;

      const cntntBuf = await Utils.fetchBuffer(`${serverBase}content.js?dmytime=${Date.now()}`);
      const rawText = new TextDecoder().decode(cntntBuf);
      const ttx = JSON.parse(rawText.replace(/^DataGet_Content\(/, '').replace(/\);?\s*$/, '')).ttx || "";

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          const src = m[1].includes('M_H.jpg') ? `${serverBase}${m[1]}` : `${serverBase}${m[1]}/M_H.jpg`;
          files.push({ filename: m[1], src });
        }
      }
      return { site: "Futabasha", cid, ctbl, ptbl, files };
    }

    // N. HAYAKAWA ONLINE (hayakawa-online.co.jp)
    if (url.includes('hayakawa-online.co.jp')) {
      const cid = new URL(url).searchParams.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const infoBuf = await Utils.fetchBuffer(`https://www.hayakawa-online.co.jp/api/bibGetCntntInfo.aspx?cid=${cid}&dmytime=${Date.now()}&k=${k}&u0=1`);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer || !item?.p) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl);
      const ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);

      const cntntBuf = await Utils.fetchBuffer(`${serverBase}sbcGetCntnt.php?cid=${cid}&p=${item.p}&vm=1&u0=1&dmytime=${Date.now()}`);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({
            filename: m[1],
            src: `${serverBase}sbcGetImg.php?cid=${cid}&src=${encodeURIComponent(m[1])}&p=${item.p}&q=0&vm=1&u0=1`
          });
        }
      }
      return { site: "Hayakawa Online", cid, ctbl, ptbl, files };
    }

    // O. PTIMG SITES (Comic Polca, Kirapo, Comic Porta, Super Hero Comics)
    const u = new URL(url, origin);
    const p = u.pathname;
    let isPTImg = false;
    let siteName = "PTImg";

    if (u.hostname.includes('123hon.com') && /\/vw\//.test(p)) {
      isPTImg = true; siteName = "Comic Polca";
    } else if (u.hostname.includes('kirapo.jp') && /\/pt\//.test(p)) {
      isPTImg = true; siteName = "Kirapo";
      if (p.includes('/zulet/')) siteName = "Zulet!";
      else if (p.includes('/meteor/')) siteName = "Comic Meteor";
      else if (p.includes('/polaris/')) siteName = "Comic Polaris";
      else if (p.includes('/ambre/')) siteName = "Comic Ambre";
      else if (p.includes('/etoile/')) siteName = "Comic Etoile";
      else if (p.includes('/astir/')) siteName = "Comic Astir";
    } else if (u.hostname.includes('comic-porta.com') && /\/p_data\//.test(p)) {
      isPTImg = true; siteName = "Comic Porta";
    } else if (u.hostname.includes('comic-valkyrie.com') && /\/samplebook\//.test(p)) {
      isPTImg = true; siteName = "Comic Valkyrie";
    } else if (u.hostname.includes('televikun-super-hero-comics.com')) {
      const segs = p.split('/').filter(Boolean);
      if (segs.length >= 3 && segs[0] === 'rensai') {
        isPTImg = true; siteName = "Super Hero Comics";
      }
    }

    if (isPTImg) {
      let base = location.href.split('?')[0].split('#')[0];
      if (base.endsWith('index.html')) base = base.slice(0, -10);
      if (base.includes('kirapo.jp')) base = base.replace(/\/viewer\/?$/, '/').replace(/viewer$/, '');
      if (!base.endsWith('/')) base = base.substring(0, base.lastIndexOf('/') + 1);

      const htmlBuf = await Utils.fetchBuffer(location.href);
      const html = new TextDecoder().decode(htmlBuf);
      const jsonMatches = html.match(/data\/\d+\.ptimg\.json/gm);
      if (!jsonMatches || !jsonMatches.length) return null;

      const uniqueJsons = [...new Set(jsonMatches)].sort((a, b) => {
        const numA = parseInt(a.match(/\d+/)?.[0] || 0, 10);
        const numB = parseInt(b.match(/\d+/)?.[0] || 0, 10);
        return numA - numB;
      });

      const files = uniqueJsons.map((jsonRelPath, idx) => ({
        filename: `page_${idx + 1}`,
        isPTImg: true,
        baseUrl: base,
        jsonUrl: `${base}${jsonRelPath}`
      }));

      return { site: siteName, isPTImg: true, files };
    }

    // P. MANGAPLAZA (reader.mangaplaza.com)
    if (url.includes('mangaplaza.com')) {
      const params = new URL(url).searchParams;
      const cid = params.get('cid') || DOC.getElementById('content')?.dataset?.ptbinbCid;
      if (!cid) return null;

      const k = Tools.generateRandomString32(cid);
      const uParams = Array.from({ length: 10 }, (_, i) => params.get(`u${i}`) ? `&u${i}=${encodeURIComponent(params.get(`u${i}`))}` : '').join('');
      const infoUrl = `https://reader.mangaplaza.com/sws/apis/bibGetCntntInfo.php?cid=${cid}&dmytime=${Date.now()}&k=${k}${uParams}`;

      const infoBuf = await Utils.fetchBuffer(infoUrl);
      const info = JSON.parse(new TextDecoder().decode(infoBuf));
      const item = info.items?.[0]; if (!item?.ContentsServer) return null;

      const serverBase = item.ContentsServer.replace(/\/?$/, '/');
      const ctbl = Tools.getDecryptedTable(cid, k, item.ctbl);
      const ptbl = Tools.getDecryptedTable(cid, k, item.ptbl);

      const cntntBuf = await Utils.fetchBuffer(`${serverBase}content`);
      const { ttx } = JSON.parse(new TextDecoder().decode(cntntBuf));

      const files = [], seen = new Set();
      for (const m of ttx.matchAll(/<(?:t-img|img)[^>]+src=["']?([^"'\s>]+)["']?[^>]*>/gi)) {
        if (m[1] && !seen.has(m[1])) {
          seen.add(m[1]);
          files.push({
            filename: m[1],
            src: `${serverBase}img/${m[1]}?q=0${uParams}`
          });
        }
      }
      return { site: "MangaPlaza", cid, ctbl, ptbl, files };
    }

    return null;
  }

  async function processSpeedBinbPage(fileObj, ctbl, ptbl, Tools, Utils) {
    let coords = [];
    let destW = 0, destH = 0;
    let imgSrc = fileObj.src;

    // 1. NHÁNH PTIMG TĨNH (Kirapo, Polca, Porta, Televikun)
    if (fileObj.isPTImg) {
      const ptBuf = await Utils.fetchBuffer(fileObj.jsonUrl);
      const ptData = JSON.parse(new TextDecoder().decode(ptBuf));
      imgSrc = `${fileObj.baseUrl}data/${ptData.resources.i.src}`;
      destW = ptData.views[0].width;
      destH = ptData.views[0].height;
      coords = ptData.views[0].coords.map(c => Tools.parsePTImgCoords(c)).filter(Boolean);
    }

    const rawBuffer = await Utils.fetchBuffer(imgSrc);
    const rawExt = Utils.detectExt(rawBuffer);
    const img = await Utils.loadImage(rawBuffer);

    // 2. NHÁNH SPEEDBINB ĐỘNG (BookLive, Cmoa, Yanmaga, Gaugau, ...)
    if (!fileObj.isPTImg) {
      const key = Tools.getDecryptionKey(fileObj.filename, ctbl, ptbl);
      const decoder = new Tools.CoordDecoder(key[0], key[1]);
      coords = decoder.getCoords(img);

      for (const { destX, destY, width, height } of coords) {
        if (destX + width > destW) destW = destX + width;
        if (destY + height > destH) destH = destY + height;
      }
    }

    // 3. TÁI TẠO SHARP CANVAS (Ảnh sạch xuất file)
    const sharpCanvas = DOC.createElement('canvas');
    sharpCanvas.width = destW; sharpCanvas.height = destH;
    const sharpCtx = sharpCanvas.getContext('2d', { alpha: false });
    sharpCtx.imageSmoothingEnabled = false; sharpCtx.fillStyle = '#ffffff'; sharpCtx.fillRect(0, 0, destW, destH);
    for (const { srcX, srcY, destX, destY, width, height } of coords) {
      sharpCtx.drawImage(img, srcX, srcY, width, height, destX, destY, width, height);
    }

    // 4. TÁI TẠO VISUAL CANVAS (Soi Live: Nền Hồng vùng đệm rãnh + Viền Cyan nét liền)
    const visualCanvas = DOC.createElement('canvas');
    visualCanvas.width = img.naturalWidth; visualCanvas.height = img.naturalHeight;
    const visualCtx = visualCanvas.getContext('2d', { alpha: false });
    visualCtx.imageSmoothingEnabled = false; visualCtx.fillStyle = '#ff007f'; visualCtx.fillRect(0, 0, visualCanvas.width, visualCanvas.height);
    for (const { srcX, srcY, destX, destY, width, height } of coords) {
      visualCtx.drawImage(img, srcX, srcY, width, height, destX, destY, width, height);
    }
    visualCtx.strokeStyle = '#00ffff'; visualCtx.lineWidth = 4; visualCtx.strokeRect(0, 0, destW, destH);

    const padW = img.naturalWidth - destW;
    const padH = img.naturalHeight - destH;
    const dummyText = (padW > 0 || padH > 0)
      ? `Vùng đệm bỏ: Dư ${padW}px phải, ${padH}px đáy (Đã gọt sạch)`
      : `Khớp 100% không có viền thừa`;

    return {
      rawBuffer, sharpCanvas, visualCanvas,
      destW, destH, rawW: img.naturalWidth, rawH: img.naturalHeight, img,
      gridW: destW, gridH: destH,
      dummyText: dummyText,
      rawExt: rawExt
    };
  }

  async function boot() {
    while (!DOC.body) await sleep(50);
    const Tools = WIN.SpeedBinbTools || window.SpeedBinbTools;
    const Utils = WIN.MangaUtils || window.MangaUtils;
    if (!Tools || !Utils) return;

    let manifest = null;
    // Chờ DOM gắn thẻ #content trên Gaugau và BookLive
    for (let i = 0; i < 50; i++) {
      try { manifest = await resolveSpeedBinbManifest(Tools, Utils); if (manifest?.files?.length) break; } catch(e){}
      await sleep(150);
    }
    if (!manifest?.files?.length) return;

    const createUI = window.createInspectorUI || globalThis.createInspectorUI;
    createUI({
      title: `SPEEDBINB (${manifest.site.toUpperCase()})`,
      totalPages: manifest.files.length,
      onPreview: async (pNo, onSuccess, onError) => {
        const fileObj = manifest.files[pNo - 1];
        if (!fileObj) return onError("Trang không tồn tại!");
        try {
          const res = await processSpeedBinbPage(fileObj, manifest.ctbl, manifest.ptbl, Tools, Utils);
          onSuccess(res, pNo);
        } catch (e) { onError(e.message); }
      },
      onDownload: async (pageArray, fmt, quality, statusText, btn) => {
        btn.disabled = true;
        try {
          if (pageArray.length === 1) {
            const pNo = pageArray[0];
            const fileObj = manifest.files[pNo - 1];
            const res = await processSpeedBinbPage(fileObj, manifest.ctbl, manifest.ptbl, Tools, Utils);
            const mimeType = fmt === 'png' ? 'image/png' : (fmt === 'webp' ? 'image/webp' : 'image/jpeg');

            const a1 = DOC.createElement('a'); a1.href = URL.createObjectURL(new Blob([res.rawBuffer], { type: 'image/jpeg' })); a1.download = `SpeedBinb_Trang_${pNo}_raw.jpg`; a1.click();
            const a2 = DOC.createElement('a'); a2.href = URL.createObjectURL(await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality))); a2.download = `SpeedBinb_Trang_${pNo}_decoded.${fmt}`; a2.click();
            statusText.textContent = `✅ Đã tải xong 2 bản trang ${pNo}!`;
          } else {
            const ZipClass = window.PureZipWriter || globalThis.PureZipWriter;
            const zip = new ZipClass();
            for (let i = 0; i < pageArray.length; i++) {
              const pNo = pageArray[i];
              statusText.textContent = `Đang giải mã: ${i + 1}/${pageArray.length} (Trang ${pNo})...`;
              const fileObj = manifest.files[pNo - 1];
              const res = await processSpeedBinbPage(fileObj, manifest.ctbl, manifest.ptbl, Tools, Utils);
              const mimeType = fmt === 'png' ? 'image/png' : (fmt === 'webp' ? 'image/webp' : 'image/jpeg');

              const sharpBlob = await new Promise(r => res.sharpCanvas.toBlob(r, mimeType, quality));
              zip.addFile(`1_raw/${String(pNo).padStart(3, '0')}.jpg`, new Uint8Array(res.rawBuffer));
              zip.addFile(`2_decoded/${String(pNo).padStart(3, '0')}.${fmt}`, new Uint8Array(await sharpBlob.arrayBuffer()));
            }
            statusText.textContent = `Đang đóng gói file ZIP...`;
            await sleep(60);
            zip.download(`SpeedBinb_Compare_${manifest.site}_${pageArray[0]}-${pageArray[pageArray.length - 1]}.zip`);
            statusText.textContent = `✅ Đã xuất xong file ZIP đối chiếu!`;
          }
        } catch (e) { statusText.textContent = `❌ ${e.message}`; } finally { btn.disabled = false; }
      }
    });
  }

  let lastUrl = location.href;
  setInterval(() => { if (location.href !== lastUrl) { lastUrl = location.href; boot(); } }, 500);
  boot();
})();