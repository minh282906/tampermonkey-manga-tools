// decoders/SokuyomiTools.js
(function(global) {
  'use strict';

  const GRID = 4;
  const API_URL = 'https://api.sokuyomi.jp/graphql';
  const CDN_URL = 'https://cdn.sokuyomi.jp';
  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : (typeof window !== 'undefined' ? window : global);

  if (!WIN.__sokuyomiAuth) WIN.__sokuyomiAuth = '';

  function installAuthHook() {
    if (WIN.__sokuyomiHookInstalled) return;
    WIN.__sokuyomiHookInstalled = true;

    const captureAuth = (urlStr, hdrs) => {
      if (!/api\.sokuyomi\.jp\/graphql/i.test(String(urlStr || '')) || !hdrs) return;
      let auth = '';
      if (typeof hdrs.get === 'function') auth = hdrs.get('Authorization') || hdrs.get('authorization') || '';
      else {
        for (const k of Object.keys(hdrs)) {
          if (k.toLowerCase() === 'authorization') {
            auth = hdrs[k] || '';
            break;
          }
        }
      }
      if (auth) WIN.__sokuyomiAuth = auth;
    };

    if (typeof WIN.fetch === 'function') {
      const origFetch = WIN.fetch.bind(WIN);
      WIN.fetch = async function(input, init) {
        try {
          const urlStr = typeof input === 'string' ? input : (input?.url || '');
          captureAuth(urlStr, init?.headers || input?.headers);
        } catch (e) {}
        return origFetch(input, init);
      };
    }

    if (WIN.XMLHttpRequest?.prototype) {
      const origOpen = WIN.XMLHttpRequest.prototype.open;
      const origSetHeader = WIN.XMLHttpRequest.prototype.setRequestHeader;
      WIN.XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this.__syUrl = String(url || '');
        return origOpen.call(this, method, url, ...rest);
      };
      WIN.XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
        if (/api\.sokuyomi\.jp\/graphql/i.test(this.__syUrl || '') && String(name).toLowerCase() === 'authorization' && value) {
          WIN.__sokuyomiAuth = String(value);
        }
        return origSetHeader.call(this, name, value);
      };
    }
  }

  installAuthHook();

  function calculateCoords(width, height, grid = GRID) {
    const tileW = Math.floor(width / grid);
    const tileH = Math.floor(height / grid);
    const gridW = tileW * grid;
    const gridH = tileH * grid;
    const xRem = width - gridW;
    const yRem = height - gridH;

    const coords = [];
    for (let row = 0; row < grid; row++) {
      for (let col = 0; col < grid; col++) {
        coords.push({
          srcX: col * tileW,
          srcY: row * tileH,
          dstX: row * tileW,
          dstY: col * tileH,
          w: tileW,
          h: tileH
        });
      }
    }
    return { tileW, tileH, gridW, gridH, xRem, yRem, coords };
  }

  function descrambleToCanvas(img, canvas, grid = GRID) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const geom = calculateCoords(w, h, grid);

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

  function parseViewerUrl(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location?.href || '', 'https://sokuyomi.jp');
      const m = u.pathname.match(/\/viewer\/(volume|chapter)\/([^/?#]+)/i);
      return m ? { type: m[1].toLowerCase(), slug: m[2] } : null;
    } catch (e) {
      const m = String(urlStr || '').match(/\/viewer\/(volume|chapter)\/([^/?#]+)/i);
      return m ? { type: m[1].toLowerCase(), slug: m[2] } : null;
    }
  }

  function getJstClientVersion(nowMs) {
    const d = new Date((typeof nowMs === 'number' ? nowMs : Date.now()) + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 10).replace(/-/g, '');
  }

  async function fetchViewerData(type, slug) {
    const isChapter = type === 'chapter';
    const operationName = isChapter ? 'GetChapterViewer' : 'GetVolumeViewer';
    const query = isChapter
      ? 'query GetChapterViewer($slug: String!) { getChapterViewer(input: {chapter_slug: {eq: $slug}}) { current_chapter { name title { name slug } } chapter_pages { page_number key } } }'
      : 'query GetVolumeViewer($slug: String!) { getVolumeViewer(input: {volume_slug: {eq: $slug}}) { current_volume { name title { name slug } } volume_pages { page_number key } } }';

    const headers = {
      'Content-Type': 'application/json',
      'Client-Version': getJstClientVersion()
    };
    if (WIN.__sokuyomiAuth) {
      headers['Authorization'] = WIN.__sokuyomiAuth;
    }

    const res = await WIN.fetch(API_URL, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ query, operationName, variables: { slug } })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} khi gọi GraphQL Sokuyomi.`);
    const json = await res.json();
    if (json?.errors?.length) {
      throw new Error(json.errors[0].message || 'Lỗi GraphQL Sokuyomi.');
    }

    const viewer = isChapter ? json?.data?.getChapterViewer : json?.data?.getVolumeViewer;
    const rawPages = (isChapter ? viewer?.chapter_pages : viewer?.volume_pages) || [];
    const current = isChapter ? viewer?.current_chapter : viewer?.current_volume;
    const pages = [...rawPages]
      .filter(p => p && p.key)
      .sort((a, b) => Number(a.page_number) - Number(b.page_number))
      .map((p, idx) => ({
        pageNo: idx + 1,
        pageNumber: Number(p.page_number),
        key: p.key,
        url: `${CDN_URL}/${String(p.key).replace(/^\/+/, '')}`
      }));

    if (!pages.length) throw new Error('Không có danh sách trang ảnh (có thể cần đăng nhập hoặc mua).');

    return {
      type,
      slug,
      seriesTitle: current?.title?.name || '',
      itemTitle: current?.name || '',
      pages
    };
  }

  global.SokuyomiTools = {
    GRID,
    API_URL,
    CDN_URL,
    calculateCoords,
    descrambleToCanvas,
    parseViewerUrl,
    getJstClientVersion,
    installAuthHook,
    fetchViewerData
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
