// decoders/AmebaMangaTools.js
(function(global) {
  'use strict';

  const BLOCK_WIDTH = 96;
  const BLOCK_HEIGHT = 128;
  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : (typeof window !== 'undefined' ? window : global);

  if (!WIN.__amebaBookCache) WIN.__amebaBookCache = new Map();
  if (!WIN.__amebaBookListeners) WIN.__amebaBookListeners = new Set();

  function createRandomizer(key) {
    const str = String(key || '');
    let a = 0;
    let i = 0;
    while (i < str.length) {
      const o = str.charCodeAt(i);
      i++;
      const r = i < str.length ? str.charCodeAt(i) : 0;
      i++;
      a += (o << 8) | r;
    }
    let next = BigInt(a);

    function nextInt() {
      next = (next * 1103515245n + 12345n) % 32768n;
      return Number(next);
    }

    function rand(max) {
      const n = max + 1;
      return Math.floor(nextInt() / (Math.floor(32767 / n) + 1));
    }

    return { nextInt, rand };
  }

  function calculateCoords(width, height, key, blockW = BLOCK_WIDTH, blockH = BLOCK_HEIGHT) {
    const cols = Math.floor(width / blockW);
    const rows = Math.floor(height / blockH);
    const total = cols * rows;
    const gridW = cols * blockW;
    const gridH = rows * blockH;
    const xRem = width % blockW;
    const yRem = height % blockH;

    const l = new Array(total);
    for (let i = 0; i < total; i++) l[i] = i;

    const rng = createRandomizer(key);
    for (let i = 0; i < total; i++) {
      const n = rng.rand(total - 1);
      const tmp = l[n];
      l[n] = l[i];
      l[i] = tmp;
    }

    const coords = new Array(total);
    for (let s = 0; s < total; s++) {
      const c = l[s];
      coords[s] = {
        srcX: (s % cols) * blockW,
        srcY: Math.floor(s / cols) * blockH,
        dstX: (c % cols) * blockW,
        dstY: Math.floor(c / cols) * blockH,
        w: blockW,
        h: blockH
      };
    }

    return { cols, rows, gridW, gridH, xRem, yRem, coords };
  }

  function descrambleToCanvas(img, key, canvas, blockW = BLOCK_WIDTH, blockH = BLOCK_HEIGHT) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const geom = calculateCoords(w, h, key, blockW, blockH);

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    for (const c of geom.coords) {
      ctx.drawImage(img, c.srcX, c.srcY, c.w, c.h, c.dstX, c.dstY, c.w, c.h);
    }

    if (geom.xRem > 0) {
      ctx.drawImage(img, geom.gridW, 0, geom.xRem, h, geom.gridW, 0, geom.xRem, h);
    }
    if (geom.yRem > 0 && geom.gridW > 0) {
      ctx.drawImage(img, 0, geom.gridH, geom.gridW, geom.yRem, 0, geom.gridH, geom.gridW, geom.yRem);
    }

    return geom;
  }

  function parseBookInfoUrl(urlStr) {
    const s = String(urlStr || '');
    let m = s.match(/\/dokusho-server\/browser\/bookinfo\/v3\b[^#]*?[?&]bookId=(\d+)/i);
    if (m) return { cid: m[1], isSample: false };
    m = s.match(/\/dokusho-server\/browser\/custom_sample\/v2\/(\d+)/i);
    if (m) return { cid: m[1], isSample: true };
    m = s.match(/\/dokusho-server\/browser\/sample\/(?:v2\/)?(\d+)/i);
    if (m) return { cid: m[1], isSample: true };
    return null;
  }

  function recordBookInfo(cid, payload, isSample) {
    const result = payload?.result || payload;
    if (!cid || !result?.guardianServer || !result?.bookData) return;
    const entry = { cid: String(cid), result, isSample: Boolean(isSample) };
    WIN.__amebaBookCache.set(String(cid), entry);
    for (const fn of WIN.__amebaBookListeners) {
      try { fn(entry); } catch (e) {}
    }
  }

  function onBookInfo(cb) {
    if (typeof cb === 'function') WIN.__amebaBookListeners.add(cb);
    return () => WIN.__amebaBookListeners.delete(cb);
  }

  function installNetworkHook() {
    if (WIN.__amebaHookInstalled) return;
    WIN.__amebaHookInstalled = true;

    if (typeof WIN.fetch === 'function') {
      const origFetch = WIN.fetch.bind(WIN);
      WIN.fetch = async function(...args) {
        const res = await origFetch(...args);
        try {
          const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
          const info = parseBookInfoUrl(url);
          if (info && res?.ok) {
            res.clone().json().then(json => recordBookInfo(info.cid, json, info.isSample)).catch(() => {});
          }
        } catch (e) {}
        return res;
      };
    }

    if (WIN.XMLHttpRequest?.prototype) {
      const origOpen = WIN.XMLHttpRequest.prototype.open;
      const origSend = WIN.XMLHttpRequest.prototype.send;
      WIN.XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this.__amebaUrl = String(url || '');
        return origOpen.call(this, method, url, ...rest);
      };
      WIN.XMLHttpRequest.prototype.send = function(...args) {
        const info = parseBookInfoUrl(this.__amebaUrl);
        if (info) {
          this.addEventListener('load', () => {
            try {
              if (this.status >= 200 && this.status < 300) {
                const json = typeof this.response === 'object' && this.response
                  ? this.response
                  : JSON.parse(this.responseText || '{}');
                recordBookInfo(info.cid, json, info.isSample);
              }
            } catch (e) {}
          });
        }
        return origSend.apply(this, args);
      };
    }
  }

  installNetworkHook();

  function getCid(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location?.href || '', WIN.location?.origin || 'https://dokusho-ojikan.jp');
      if (!/^\/reader\b/i.test(u.pathname)) return null;
      return u.searchParams.get('cid') || u.searchParams.get('bookId') || u.searchParams.get('book_id') || null;
    } catch (e) {
      return null;
    }
  }

  async function fetchBookInfo(cid) {
    const id = String(cid || '');
    if (!id) throw new Error('Không xác định được cid của sách.');

    if (WIN.__amebaBookCache.has(id)) {
      return WIN.__amebaBookCache.get(id);
    }

    const endpoints = [
      { url: `https://api.dokusho-ojikan.jp/dokusho-server/browser/bookinfo/v3?bookId=${encodeURIComponent(id)}`, isSample: false },
      { url: `https://api.dokusho-ojikan.jp/dokusho-server/browser/custom_sample/v2/${encodeURIComponent(id)}`, isSample: true },
      { url: `https://api.dokusho-ojikan.jp/dokusho-server/browser/sample/v2/${encodeURIComponent(id)}`, isSample: true }
    ];

    let lastErr = null;
    for (const ep of endpoints) {
      try {
        const res = await WIN.fetch(ep.url, { credentials: 'include' });
        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        const json = await res.json();
        const result = json?.result;
        if (result?.guardianServer && result?.bookData) {
          const entry = { cid: id, result, isSample: ep.isSample };
          WIN.__amebaBookCache.set(id, entry);
          return entry;
        }
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr || new Error('Không lấy được thông tin bookinfo/sample từ API Ameba Manga.');
  }

  async function buildPageList(result, fetchJsonFn) {
    if (!result?.guardianServer || !result?.bookData?.s3_key) {
      throw new Error('Dữ liệu bookinfo thiếu guardianServer hoặc s3_key.');
    }
    const base = `${String(result.guardianServer).replace(/\/+$/, '')}/${String(result.bookData.s3_key).replace(/^\/+|\/+$/g, '')}`;
    const query = result.signedParams ? `?${result.signedParams}` : '';

    if (!result.bookData.imaged_reflow) {
      const keys = Array.isArray(result.keys) ? result.keys : [];
      if (keys.length > 0) {
        return keys.map((key, i) => ({
          pageNo: i + 1,
          key: key || '',
          url: `${base}/${i + 1}.jpg${query}`
        }));
      }
      const pageCount = Number(result.bookData.page_count || result.bookData.spine?.length || 0);
      if (!pageCount) throw new Error('Không xác định được số trang.');
      return Array.from({ length: pageCount }, (_, i) => ({
        pageNo: i + 1,
        key: '',
        url: `${base}/${i + 1}.jpg${query}`
      }));
    }

    const bookUrl = `${base}/book.json${query}`;
    const fetcher = fetchJsonFn || (async (u) => {
      const r = await WIN.fetch(u, { credentials: 'include' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    const bookJson = await fetcher(bookUrl);
    const profiles = bookJson?.reflowData?.profiles || [];
    if (!profiles.length) throw new Error('Không tìm thấy profile reflow.');
    const profile = profiles.find(p => p.id === 'mincho_medium') || profiles[0];
    const key = result.keys?.[profile.id] || '';
    const count = Number(profile?.bookInfo?.page_count || 0);
    if (!count) throw new Error('Không xác định được số trang reflow.');

    return Array.from({ length: count }, (_, i) => ({
      pageNo: i + 1,
      key,
      url: `${base}/${profile.id}/${i + 1}.jpg${query}`
    }));
  }

  global.AmebaMangaTools = {
    BLOCK_WIDTH,
    BLOCK_HEIGHT,
    createRandomizer,
    calculateCoords,
    descrambleToCanvas,
    getCid,
    parseBookInfoUrl,
    onBookInfo,
    installNetworkHook,
    fetchBookInfo,
    buildPageList
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
