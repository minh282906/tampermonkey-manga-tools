// decoders/ZeusAlphapolisTools.js
(function(global) {
  'use strict';

  const textEncoder = new TextEncoder();

  function getCookie(doc, name) {
    try {
      const cookies = String(doc?.cookie || '').split(';');
      const prefix = `${name}=`;
      for (const c of cookies) {
        const trimmed = c.trim();
        if (trimmed.startsWith(prefix)) {
          return decodeURIComponent(trimmed.slice(prefix.length));
        }
      }
    } catch (e) {}
    return '';
  }

  function getEpisodeIdFromPath(pathname) {
    const m = String(pathname || '').match(/\/official_manga\/\d+\/(\d+)/);
    return m ? m[1] : null;
  }

  function saveViewerJsonToCache(win, urlStr, data) {
    if (!win || !data || !data.page || !Array.isArray(data.page.images) || !data.page.images.length) {
      return false;
    }
    const epId = String(
      data.episode?.episodeId ||
      data.episode?.id ||
      getEpisodeIdFromPath(urlStr) ||
      getEpisodeIdFromPath(win.location?.pathname) ||
      ''
    ).trim();
    if (!epId) return false;

    if (!win.__zeusViewerCache) win.__zeusViewerCache = new Map();
    win.__zeusViewerCache.set(epId, data);

    if (win.__zeusViewerListeners) {
      for (const fn of win.__zeusViewerListeners) {
        try { fn(epId, data); } catch (e) {}
      }
    }
    return true;
  }

  function installNetworkHooks(win) {
    if (!win) return;
    if (!win.__zeusViewerCache) win.__zeusViewerCache = new Map();
    if (!win.__zeusViewerListeners) win.__zeusViewerListeners = new Set();
    if (win.__zeusNetHooked) return;
    win.__zeusNetHooked = true;

    const origFetch = typeof win.fetch === 'function' ? win.fetch.bind(win) : null;
    if (origFetch) {
      win.__zeusOrigFetch = origFetch;
      win.fetch = async function(...args) {
        const reqUrl = String(typeof args[0] === 'string' ? args[0] : (args[0]?.url || ''));
        const res = await origFetch.apply(win, args);
        try {
          if (reqUrl.includes('viewer.json') && res?.ok) {
            res.clone().json().then(json => saveViewerJsonToCache(win, reqUrl, json)).catch(() => {});
          }
        } catch (e) {}
        return res;
      };
    }

    const origXhrOpen = win.XMLHttpRequest?.prototype?.open;
    const origXhrSend = win.XMLHttpRequest?.prototype?.send;
    if (origXhrOpen && origXhrSend) {
      win.XMLHttpRequest.prototype.open = function(method, url) {
        this._zeusViewerUrl = String(url || '');
        return origXhrOpen.apply(this, arguments);
      };
      win.XMLHttpRequest.prototype.send = function() {
        this.addEventListener('load', () => {
          if (this._zeusViewerUrl?.includes('viewer.json') && this.status >= 200 && this.status < 300) {
            try { saveViewerJsonToCache(win, this._zeusViewerUrl, JSON.parse(this.responseText)); } catch (e) {}
          }
        });
        return origXhrSend.apply(this, arguments);
      };
    }
  }

  function onViewerJson(win, fn) {
    if (!win || typeof fn !== 'function') return;
    if (!win.__zeusViewerListeners) win.__zeusViewerListeners = new Set();
    win.__zeusViewerListeners.add(fn);
  }

  function getCachedViewerJson(win, epId) {
    if (!win?.__zeusViewerCache || !epId) return null;
    return win.__zeusViewerCache.get(String(epId)) || null;
  }

  async function fetchViewerJsonWithCsrf(win, doc, epId) {
    const fetchFn = win?.__zeusOrigFetch || (typeof win?.fetch === 'function' ? win.fetch.bind(win) : null);
    if (!fetchFn) return null;

    let viewerUrl = '';
    try {
      const cfgEl = doc?.querySelector?.('#app-manga-viewer script[type="application/json"]');
      if (cfgEl?.textContent) {
        const cfg = JSON.parse(cfgEl.textContent.trim());
        if (cfg?.url?.viewer) {
          viewerUrl = new URL(cfg.url.viewer, win.location.origin).href;
        }
      }
    } catch (e) {}
    if (!viewerUrl) {
      viewerUrl = `${win.location.origin}${String(win.location.pathname || '').replace(/\/$/, '')}/viewer.json`;
    }

    const headers = {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/json'
    };
    const xsrf = getCookie(doc, 'XSRF-TOKEN');
    const csrfMeta = doc?.querySelector?.('meta[name="csrf-token"]')?.getAttribute?.('content');
    if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
    if (csrfMeta) headers['X-CSRF-TOKEN'] = csrfMeta;

    for (const method of ['POST', 'GET']) {
      try {
        const opts = { method, credentials: 'include', headers };
        if (method === 'POST') opts.body = '{}';
        const res = await fetchFn(viewerUrl, opts);
        if (res?.ok) {
          const json = await res.json();
          if (saveViewerJsonToCache(win, viewerUrl || `/official_manga/0/${epId}`, json)) {
            return json;
          }
        }
      } catch (e) {}
    }
    return null;
  }

  function installWasmHook(win) {
    if (!win || win.__zeusWasmHooked || !win.WebAssembly) return;
    win.__zeusWasmHooked = true;

    const capture = (result) => {
      try {
        const exp = result?.instance?.exports || result?.exports;
        if (exp && typeof exp.createData === 'function' && typeof exp.getArray === 'function' && typeof exp.__wbindgen_malloc === 'function' && exp.memory) {
          win.__zeusWasmExports = exp;
        }
      } catch (e) {}
      return result;
    };

    const origStream = win.WebAssembly.instantiateStreaming;
    if (typeof origStream === 'function') {
      win.WebAssembly.instantiateStreaming = function(...args) {
        return origStream.apply(this, args).then(capture);
      };
    }

    const origInst = win.WebAssembly.instantiate;
    if (typeof origInst === 'function') {
      win.WebAssembly.instantiate = function(...args) {
        return origInst.apply(this, args).then(capture);
      };
    }
  }

  function passBytesToWasm(exp, bytes) {
    const ptr = exp.__wbindgen_malloc(bytes.length, 1) >>> 0;
    new Uint8Array(exp.memory.buffer).set(bytes, ptr);
    return [ptr, bytes.length];
  }

  function passStringToWasm(exp, str) {
    if (str == null) return [0, 0];
    const encoded = textEncoder.encode(String(str));
    const ptr = exp.__wbindgen_malloc(encoded.length, 1) >>> 0;
    new Uint8Array(exp.memory.buffer).subarray(ptr, ptr + encoded.length).set(encoded);
    return [ptr, encoded.length];
  }

  function callWasmGetArray(exp, placeholder) {
    if (!exp || typeof exp.getArray !== 'function' || !placeholder) return [];
    const [ptr, len] = passStringToWasm(exp, placeholder);
    return Array.from(exp.getArray(ptr, len) || []);
  }

  function parseWasmPieces(arr) {
    if (!arr || arr.length < 5) return null;
    const originalWidth = arr[0];
    const originalHeight = arr[1];
    const kO = arr[2];
    const kM = arr[3] || 1;
    const ow = arr[4] || 0;
    const pieces = [];

    for (let i = 5; i + 8 < arr.length; i += 9) {
      const pX = arr[i];
      const pY = arr[i + 1];
      const pDX = arr[i + 2];
      const pDY = arr[i + 3];
      const pR = arr[i + 4];
      const pF = arr[i + 5];
      const pw = arr[i + 6];
      const ph = arr[i + 7];
      const zIndex = arr[i + 8];
      pieces.push({
        dx: (pX - kO) / kM,
        dy: (pY - kO) / kM,
        sx: (pDX - kO) / kM,
        sy: (pDY - kO) / kM,
        rotSteps: (pR - kO) / kM,
        flipVal: (pF - kO) / kM,
        pw,
        ph,
        zIndex
      });
    }

    pieces.sort((a, b) => a.zIndex - b.zIndex);
    return { originalWidth, originalHeight, kO, kM, ow, pieces };
  }

  function callWasmCreateData(exp, recipeBytes, naturalWidth, naturalHeight, iv, salt) {
    if (!exp || !recipeBytes) return null;
    const [rPtr, rLen] = passBytesToWasm(exp, recipeBytes);
    const [ivPtr, ivLen] = passStringToWasm(exp, iv);
    const [sPtr, sLen] = passStringToWasm(exp, salt);
    const ret = exp.createData(rPtr, rLen, naturalWidth, naturalHeight, ivPtr, ivLen, sPtr, sLen);
    const outPtr = ret[0] >>> 0;
    const outLen = ret[1] >>> 0;
    const slice = new Int32Array(exp.memory.buffer).subarray(outPtr / 4, outPtr / 4 + outLen).slice();
    if (typeof exp.__wbindgen_free === 'function') {
      exp.__wbindgen_free(ret[0], ret[1] * 4, 4);
    }
    return parseWasmPieces(slice);
  }

  function getCssNum(style, prop, fallback = 0) {
    const val = style?.getPropertyValue?.(prop)?.trim?.() || '';
    const num = parseFloat(val);
    return Number.isNaN(num) ? fallback : num;
  }

  function readPiecesFromDomBoard(boardEl, win) {
    if (!boardEl || !win?.getComputedStyle) return null;
    const clipEls = boardEl.querySelectorAll('.c-image-puzzle-board__clip-piece');
    if (!clipEls.length) return null;

    const boardStyle = win.getComputedStyle(boardEl);
    const kO = getCssNum(boardStyle, '--k-o', 0);
    const kM = getCssNum(boardStyle, '--k-m', 1) || 1;
    const ow = getCssNum(boardStyle, '--ow', 0);
    const originalWidth = parseFloat(boardStyle.width) || boardEl.offsetWidth || 0;
    const originalHeight = parseFloat(boardStyle.height) || boardEl.offsetHeight || 0;

    const pieces = [];
    for (const clipEl of clipEls) {
      const pieceEl = clipEl.querySelector('.c-image-puzzle-board__piece');
      if (!pieceEl) continue;
      const csClip = win.getComputedStyle(clipEl);
      const csPiece = win.getComputedStyle(pieceEl);
      const pO = getCssNum(csClip, '--k-o', kO);
      const pM = getCssNum(csClip, '--k-m', kM) || 1;
      pieces.push({
        dx: (getCssNum(csClip, '--p-x') - pO) / pM,
        dy: (getCssNum(csClip, '--p-y') - pO) / pM,
        sx: (getCssNum(csPiece, '--p-d-x') - pO) / pM,
        sy: (getCssNum(csPiece, '--p-d-y') - pO) / pM,
        rotSteps: (getCssNum(csPiece, '--p-r') - pO) / pM,
        flipVal: (getCssNum(csPiece, '--p-f') - pO) / pM,
        pw: parseFloat(clipEl.style?.width) || clipEl.offsetWidth || 0,
        ph: parseFloat(clipEl.style?.height) || clipEl.offsetHeight || 0,
        zIndex: parseInt(clipEl.style?.zIndex || csClip.zIndex || '0', 10) || 0
      });
    }

    if (!pieces.length) return null;
    pieces.sort((a, b) => a.zIndex - b.zIndex);
    return { originalWidth, originalHeight, kO, kM, ow, pieces };
  }

  let pristineIframe = null;
  function createPristineCanvas(doc, width, height) {
    try {
      if (!pristineIframe || !pristineIframe.contentDocument) {
        if (doc?.createElement && (doc.body || doc.documentElement)) {
          const iframe = doc.createElement('iframe');
          iframe.style.cssText = 'display:none!important;width:0;height:0;border:0;position:fixed;';
          (doc.body || doc.documentElement).appendChild(iframe);
          pristineIframe = iframe;
        }
      }
      if (pristineIframe?.contentDocument) {
        const c = pristineIframe.contentDocument.createElement('canvas');
        c.width = width;
        c.height = height;
        return c;
      }
    } catch (e) {}
    const c = doc.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }

  function descrambleToCanvas(img, puzzle, canvas) {
    const outW = puzzle?.originalWidth || img.naturalWidth || img.width;
    const outH = puzzle?.originalHeight || img.naturalHeight || img.height;

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    if (!puzzle?.pieces?.length) {
      ctx.drawImage(img, 0, 0);
      return { outW, outH, pieceCount: 0, ow: 0 };
    }

    const ow = puzzle.ow || 0;
    for (const p of puzzle.pieces) {
      ctx.save();
      if (ow > 0) {
        ctx.beginPath();
        ctx.rect(p.dx + ow, p.dy + ow, Math.max(0, p.pw - ow), Math.max(0, p.ph - ow));
        ctx.clip();
      }
      ctx.translate(p.dx + p.pw / 2, p.dy + p.ph / 2);
      if (p.rotSteps) ctx.rotate(p.rotSteps * -Math.PI / 2);
      if (p.flipVal) ctx.scale(1 - p.flipVal * 2, 1);
      ctx.drawImage(img, p.sx, p.sy, p.pw, p.ph, -p.pw / 2, -p.ph / 2, p.pw, p.ph);
      ctx.restore();
    }

    return { outW, outH, pieceCount: puzzle.pieces.length, ow };
  }

  const ZeusAlphapolisTools = {
    getCookie,
    getEpisodeIdFromPath,
    installNetworkHooks,
    onViewerJson,
    getCachedViewerJson,
    fetchViewerJsonWithCsrf,
    installWasmHook,
    callWasmGetArray,
    callWasmCreateData,
    parseWasmPieces,
    readPiecesFromDomBoard,
    createPristineCanvas,
    descrambleToCanvas
  };

  (typeof globalThis !== 'undefined' ? globalThis : window).ZeusAlphapolisTools = ZeusAlphapolisTools;
})(typeof window !== 'undefined' ? window : this);
