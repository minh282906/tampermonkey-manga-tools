// decoders/LineMangaTools.js
(function(global) {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : (typeof window !== 'undefined' ? window : global);
  const DOC = WIN.document;

  const QUOTED_RE = /'([^']*)'\s*[,;]?\s*$/;
  const NUMBER_RE = /(\d+)\s*,?\s*$/;

  function parseViewerHtml(html) {
    const lines = String(html || '').split(/\r?\n/);
    let isPortal = false;
    let inPortalPage = false;
    const imgs = [];
    const portalPages = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trimStart();
      if (!line) continue;

      if (line.startsWith('imgs[')) {
        inPortalPage = false;
      } else if (line.startsWith('portal_pages[')) {
        if (line.includes('.metadata.m[')) {
          const last = portalPages[portalPages.length - 1];
          const m = line.match(QUOTED_RE);
          if (last && m) last.m.push(m[1]);
        } else {
          inPortalPage = true;
        }
      } else if (line.startsWith("'url'")) {
        const m = line.match(QUOTED_RE);
        if (m) {
          if (inPortalPage) {
            portalPages.push({ url: m[1], hc: 0, bwd: 0, m: [] });
          } else {
            imgs.push(m[1]);
          }
        }
      } else if (line.startsWith("'hc'")) {
        const last = portalPages[portalPages.length - 1];
        const m = line.match(NUMBER_RE);
        if (last && m) last.hc = parseInt(m[1], 10);
      } else if (line.startsWith("'bwd'")) {
        const last = portalPages[portalPages.length - 1];
        const m = line.match(NUMBER_RE);
        if (last && m) last.bwd = parseInt(m[1], 10);
      } else if (/^(?:(?:var|let|const)\s+)?isPortal\b/.test(line)) {
        if (line.includes('true')) isPortal = true;
      }
    }

    if (isPortal && portalPages.length > 0) {
      return {
        isPortal: true,
        pages: portalPages.map((p, idx) => ({
          pageNo: idx + 1,
          url: p.url,
          scrambled: p.hc > 0 && p.bwd > 0 && p.m.length > 0,
          hc: p.hc,
          bwd: p.bwd,
          m: p.m
        }))
      };
    }

    const filtered = imgs.filter(u => u && !u.includes('inline_ads_banner'));
    return {
      isPortal: false,
      pages: filtered.map((u, idx) => ({
        pageNo: idx + 1,
        url: u,
        scrambled: false
      }))
    };
  }

  function extractFromDocument(doc) {
    const targetDoc = doc || DOC;
    const scripts = targetDoc?.querySelectorAll
      ? targetDoc.querySelectorAll('script:not([src])')
      : (targetDoc?.scripts || []);
    for (const s of scripts) {
      const txt = s?.textContent || '';
      if (txt.includes('portal_pages[') || txt.includes('imgs[')) {
        const parsed = parseViewerHtml(txt);
        if (parsed.pages.length > 0) return parsed;
      }
    }
    return null;
  }

  async function loadViewerPages(urlStr) {
    const fromDom = extractFromDocument(DOC);
    if (fromDom) return fromDom;

    const targetUrl = urlStr || WIN.location.href;
    const res = await WIN.fetch(targetUrl, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải trang viewer LINE Manga.`);
    const html = await res.text();
    const parsed = parseViewerHtml(html);
    if (!parsed.pages.length) {
      throw new Error('Không tìm thấy danh sách trang (portal_pages / imgs).');
    }
    return parsed;
  }

  function calculateCoords(width, height, hc, bwd, m) {
    const gridW = hc * bwd;
    const gridH = Math.floor(m.length / hc) * bwd;
    const xRem = Math.max(0, width - gridW);
    const yRem = Math.max(0, height - gridH);

    const coords = new Array(m.length);
    for (let i = 0; i < m.length; i++) {
      const o = parseInt(m[i], 35);
      coords[i] = {
        srcX: (o % hc) * bwd,
        srcY: Math.floor(o / hc) * bwd,
        dstX: (i % hc) * bwd,
        dstY: Math.floor(i / hc) * bwd,
        w: bwd,
        h: bwd
      };
    }

    return { gridW, gridH, xRem, yRem, coords };
  }

  function descrambleToCanvas(img, page, canvas) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const geom = calculateCoords(w, h, page.hc, page.bwd, page.m);

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    if (geom.gridW < w) {
      ctx.drawImage(img, geom.gridW, 0, w - geom.gridW, h, geom.gridW, 0, w - geom.gridW, h);
    }
    if (geom.gridH < h) {
      ctx.drawImage(img, 0, geom.gridH, geom.gridW, h - geom.gridH, 0, geom.gridH, geom.gridW, h - geom.gridH);
    }

    for (const c of geom.coords) {
      ctx.drawImage(img, c.srcX, c.srcY, c.w, c.h, c.dstX, c.dstY, c.w, c.h);
    }

    return geom;
  }

  function cleanLineTitle(rawTitle, fallbackId) {
    let s = String(rawTitle || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s*[|｜]\s*LINE\s*マンガ.*$/i, '')
      .trim();

    if (!s) return `LINEManga_${fallbackId || 'book'}`;

    // Dạng 1: chap | series(author)
    if (s.includes('|')) {
      const [partChap, partSeries] = s.split('|').map(x => x.trim());
      const chap = partChap.replace(/^(第\s*\d+\s*話)\s+\1(?=\s|$)/, '$1').trim();
      const series = (partSeries || '').replace(/\([^)]*\)\s*$/, '').trim();
      if (series && chap) s = `${series} - ${chap}`;
      else s = series || chap;
    } else if (s.includes('｜')) {
      // Dạng 2: series series ： 1｜author
      s = s.split('｜')[0].trim();
    }

    // Khử lặp prefix series: "作品名 作品名 ： 1" -> "作品名 ： 1"
    s = s.replace(/^(.{2,}?)\s+\1(?=\s|[：:]|$)/, '$1').trim();
    s = s.replace(/[\\/*?:"<>|]/g, '').trim();
    return s || `LINEManga_${fallbackId || 'book'}`;
  }

  global.LineMangaTools = {
    parseViewerHtml,
    extractFromDocument,
    loadViewerPages,
    calculateCoords,
    descrambleToCanvas,
    cleanLineTitle
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
