// decoders/MangaToshokanZTools.js
(function(global) {
  'use strict';

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : (typeof window !== 'undefined' ? window : global);
  const DOC = WIN.document;

  if (!WIN.__mtzDocCache) {
    WIN.__mtzDocCache = new Map();
  }

  function getBookId(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location?.href || '', WIN.location?.origin || 'https://vw.mangaz.com');
      const m = u.pathname.match(/\/virgo\/view\/(\d+)/i);
      return m ? m[1] : null;
    } catch (e) {
      const m = String(urlStr || '').match(/\/virgo\/view\/(\d+)/i);
      return m ? m[1] : null;
    }
  }

  function decodeViewerDoc(base64Str) {
    const clean = String(base64Str || '').replace(/\s+/g, '');
    if (!clean) throw new Error('Chuỗi #doc rỗng.');
    let bytes;
    if (typeof atob === 'function') {
      const bin = atob(clean);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(clean, 'base64'));
    } else {
      throw new Error('Không có bộ giải mã Base64.');
    }
    const jsonText = typeof TextDecoder === 'function'
      ? new TextDecoder('utf-8').decode(bytes)
      : decodeURIComponent(escape(Array.from(bytes, b => String.fromCharCode(b)).join('')));
    return JSON.parse(jsonText);
  }

  function extractDocFromHtml(html) {
    if (!html) return null;
    const m = String(html).match(/id=["']doc["'][^>]*>([^<]+)</i);
    if (!m || !m[1]) return null;
    return decodeViewerDoc(m[1]);
  }

  function captureDomDoc() {
    try {
      const el = DOC?.getElementById?.('doc');
      const raw = el?.textContent?.trim();
      if (!raw) return null;
      const doc = decodeViewerDoc(raw);
      const bookId = String(doc?.Book?.id || getBookId() || '');
      if (bookId && doc?.Orders?.length) {
        WIN.__mtzDocCache.set(bookId, doc);
      }
      return doc;
    } catch (e) {
      return null;
    }
  }

  // Thử chụp sớm ngay khi script nạp ở document-start (trước khi JS của trang xóa #doc)
  captureDomDoc();

  async function fetchViewerDoc(urlStr) {
    const bookId = getBookId(urlStr);
    if (!bookId) throw new Error('Không xác định được ID sách từ URL.');

    if (WIN.__mtzDocCache.has(bookId)) {
      return WIN.__mtzDocCache.get(bookId);
    }

    const fromDom = captureDomDoc();
    if (fromDom && String(fromDom?.Book?.id || bookId) === bookId) {
      WIN.__mtzDocCache.set(bookId, fromDom);
      return fromDom;
    }

    const origin = (WIN.location?.origin && /mangaz\.com/i.test(WIN.location.origin))
      ? WIN.location.origin
      : 'https://vw.mangaz.com';
    const viewUrl = `${origin}/virgo/view/${bookId}`;

    let html = '';
    if (typeof WIN.fetch === 'function') {
      try {
        const res = await WIN.fetch(viewUrl, { credentials: 'include' });
        if (res.ok) html = await res.text();
      } catch (e) {}
    }

    if (!html && global.MangaUtils?.fetchBuffer) {
      try {
        const buf = await global.MangaUtils.fetchBuffer(viewUrl, { Referer: viewUrl });
        html = new TextDecoder('utf-8').decode(new Uint8Array(buf));
      } catch (e) {}
    }

    const parsed = extractDocFromHtml(html);
    if (!parsed) throw new Error('Không tìm thấy dữ liệu #doc trên trang viewer.');

    WIN.__mtzDocCache.set(bookId, parsed);
    return parsed;
  }

  function buildPageList(doc) {
    if (!doc?.Location || !Array.isArray(doc?.Orders)) {
      throw new Error('Cấu trúc JSON #doc không hợp lệ.');
    }
    const base = String(doc.Location.base || '').replace(/\/+$/, '');
    const scrambleDir = String(doc.Location.scramble_dir || '').replace(/^\/+|\/+$/g, '');
    const dir = scrambleDir ? `${base}/${scrambleDir}` : base;
    const verkey = doc.verkey ? `?${doc.verkey}` : '';

    const sorted = [...doc.Orders].sort((a, b) => Number(a.no) - Number(b.no));
    return sorted.map((order, idx) => ({
      pageNo: idx + 1,
      no: Number(order.no),
      name: order.name,
      url: `${dir}/${order.name}${verkey}`,
      scramble: order.scramble || null
    }));
  }

  function descrambleToCanvas(img, scramble, canvas) {
    const rawW = img.naturalWidth || img.width;
    const rawH = img.naturalHeight || img.height;
    const crops = Array.isArray(scramble?.crops) ? scramble.crops : [];
    const dstW = Number(scramble?.w) || rawW;
    const dstH = Number(scramble?.h) || rawH;

    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    if (!crops.length) {
      ctx.drawImage(img, 0, 0);
      return { rawW, rawH, dstW, dstH, cropCount: 0 };
    }

    for (const c of crops) {
      ctx.drawImage(img, c.x2, c.y2, c.w, c.h, c.x, c.y, c.w, c.h);
    }

    return { rawW, rawH, dstW, dstH, cropCount: crops.length };
  }

  global.MangaToshokanZTools = {
    getBookId,
    decodeViewerDoc,
    extractDocFromHtml,
    captureDomDoc,
    fetchViewerDoc,
    buildPageList,
    descrambleToCanvas
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
