// decoders/ReaderStoreTools.js
(function(global) {
  'use strict';

  const ACCEPT_FORMATS = 'webp,jpeg,png';
  const QUALITY_HIGH = 'high';

  function getViewerBase(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location?.href || '');
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return `${u.origin}/viewer`;
      }
    } catch (e) {}
    return 'https://viewer.ebookstore.sony.jp/viewer';
  }
  const IMAGE_KEY_OFFSET = 4;
  const SCRAMBLE_ORDER_OFFSET = 20;
  const PREFIX_SIZE = 4;
  const MAC_SIZE = 20;
  const CIPHER_IV = new Int32Array([0, 1, 2, 3]);
  const PRE_SHARED = [19, 20, 14, 1, 5, 2, 4, 15, 9, 17, 8, 16, 18, 11, 10, 7, 12, 6, 13, 3];

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : (typeof window !== 'undefined' ? window : global);

  if (!WIN.__readerStoreMetaCache) WIN.__readerStoreMetaCache = new Map();
  if (!WIN.__readerStoreHeaders) WIN.__readerStoreHeaders = new Map();

  let _tables = null;
  function getTables() {
    if (_tables) return _tables;

    const t0 = new Int32Array(256);
    const t1 = new Int32Array(256);
    const t2 = new Int32Array(256);
    const t3 = new Int32Array(256);
    const t4 = new Int32Array(256);
    const t5 = new Int32Array(512);
    const t6 = new Int32Array(256);

    const r = [
      3054005530 | 0, 2937117236 | 0, 2636150632 | 0, 4181782224 | 0,
      830480227 | 0, 1656962758 | 0, 3292888143 | 0, 1267398814 | 0
    ];
    const a = [
      2700475438 | 0, 1841812828 | 0, 3668150200 | 0, 2573935453 | 0,
      534136506 | 0, 1048677465 | 0, 2083468722 | 0, 4166937161 | 0
    ];
    const n = [
      1543012243 | 0, 3065904747 | 0, 557298134 | 0, 1114517473 | 0,
      2229034639 | 0, 1173732435 | 0, 2326214054 | 0, 1493395969 | 0
    ];
    const e = [
      1163482763 | 0, 2326965363 | 0, 1895906790 | 0, 3791813289 | 0,
      2701456439 | 0, 654871918 | 0, 1309704156 | 0, 2619408093 | 0
    ];

    for (let row = 0; row < 256; row++) {
      for (let bit = 0; bit < 8; bit++) {
        if ((row & (1 << bit)) !== 0) {
          t4[row] ^= r[bit];
          t5[row] ^= n[bit];
          t5[256 + row] ^= a[bit];
          t6[row] ^= e[bit];
        }
      }
    }

    const antilog = new Int32Array(255);
    const log = new Int32Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      antilog[i] = x;
      log[x] = i;
      const doubled = (x << 1) ^ ((x & 128) !== 0 ? 283 : 0);
      x = (doubled ^ x) & 255;
    }

    const pow = new Int32Array(256);
    for (let row = 1; row < 256; row++) {
      pow[row] = antilog[(255 - log[row]) % 255];
    }

    const sbox = new Int32Array(256);
    for (let row = 0; row < 256; row++) {
      let value = pow[row] ^ (pow[row] << 1) ^ (pow[row] << 2) ^ (pow[row] << 3) ^ (pow[row] << 4);
      value = ((value >>> 8) ^ (value & 255) ^ 99) & 255;
      sbox[row] = value;
    }

    for (let row = 0; row < 256; row++) {
      const k = sbox[row];
      let l = k << 1;
      if ((l & 256) !== 0) l ^= 283;
      const dv = l ^ k;
      t0[row] = (dv << 24) ^ (k << 16) ^ (k << 8) ^ l;
      t1[row] = (k << 24) ^ (k << 16) ^ (l << 8) ^ dv;
      t2[row] = (k << 24) ^ (l << 16) ^ (dv << 8) ^ k;
      t3[row] = (l << 24) ^ (dv << 16) ^ (k << 8) ^ k;
    }

    _tables = { t0, t1, t2, t3, t4, t5, t6 };
    return _tables;
  }

  function bytesToLeInt32(bytes) {
    const size = bytes.length;
    const full = Math.floor(size / 4);
    const words = new Int32Array(Math.ceil(size / 4));
    for (let i = 0; i < full; i++) {
      const b = i * 4;
      words[i] = (bytes[b] | (bytes[b + 1] << 8) | (bytes[b + 2] << 16) | (bytes[b + 3] << 24)) | 0;
    }
    const rem = size & 3;
    if (rem !== 0) {
      let tail = 0;
      for (let b = 0; b < rem; b++) {
        tail |= (bytes[full * 4 + b] & 0xFF) << (b * 8);
      }
      words[full] = tail | 0;
    }
    return words;
  }

  function leInt32ToBytes(words, byteSize) {
    const out = new Uint8Array(byteSize);
    const full = Math.floor(byteSize / 4);
    for (let i = 0; i < full; i++) {
      const w = words[i];
      const b = i * 4;
      out[b] = w & 0xFF;
      out[b + 1] = (w >>> 8) & 0xFF;
      out[b + 2] = (w >>> 16) & 0xFF;
      out[b + 3] = (w >>> 24) & 0xFF;
    }
    const rem = byteSize & 3;
    if (rem !== 0) {
      const last = words[full];
      const base = full * 4;
      for (let b = 0; b < rem; b++) {
        out[base + b] = (last >>> (b * 8)) & 0xFF;
      }
    }
    return out;
  }

  function decryptKCipher2(keyWords4, ivWords4, dataUint8) {
    const { t0, t1, t2, t3, t4, t5, t6 } = getTables();
    const src = dataUint8 instanceof Uint8Array ? dataUint8 : new Uint8Array(dataUint8);
    const words = bytesToLeInt32(src);

    // setKeys (24 rounds)
    let o = keyWords4[0] | 0;
    let f = keyWords4[1] | 0;
    let v = keyWords4[2] | 0;
    let q = keyWords4[3] | 0;
    const x = (q >>> 24) ^ (q << 8);
    let z = (t0[x & 255] ^ t1[(x >>> 8) & 255] ^ t2[(x >>> 16) & 255] ^ t3[(x >>> 24) & 255] ^ o ^ 16777216) | 0;
    let c = (z ^ f) | 0;
    let fAcc = (c ^ v) | 0;
    let g = (fAcc ^ q) | 0;
    const h = (g >>> 24) ^ (g << 8);
    let i = (t0[h & 255] ^ t1[(h >>> 8) & 255] ^ t2[(h >>> 16) & 255] ^ t3[(h >>> 24) & 255] ^ z ^ 33554432) | 0;
    let j = (i ^ c) | 0;
    let k = (j ^ fAcc) | 0;
    let n = (k ^ g) | 0;
    let q2 = ivWords4[0] | 0;
    let r = ivWords4[1] | 0;
    let s = ivWords4[2] | 0;
    let xAcc = ivWords4[3] | 0;
    let y = 0;
    let z2 = 0;
    let d = 0;
    let rr = 0;

    for (let round = 0; round < 24; round++) {
      const e = (((rr + fAcc) | 0) ^ d ^ z) | 0;
      const t = (((z2 + k) | 0) ^ y ^ o) | 0;
      const nr = (i + z2) | 0;
      const er = (c + rr) | 0;
      z2 = (t0[y & 255] ^ t1[(y >>> 8) & 255] ^ t2[(y >>> 16) & 255] ^ t3[(y >>> 24) & 255]) | 0;
      rr = (t0[d & 255] ^ t1[(d >>> 8) & 255] ^ t2[(d >>> 16) & 255] ^ t3[(d >>> 24) & 255]) | 0;
      y = (t0[er & 255] ^ t1[(er >>> 8) & 255] ^ t2[(er >>> 16) & 255] ^ t3[(er >>> 24) & 255]) | 0;
      d = (t0[nr & 255] ^ t1[(nr >>> 8) & 255] ^ t2[(nr >>> 16) & 255] ^ t3[(nr >>> 24) & 255]) | 0;
      const tr = ((z << 8) ^ t4[(z >>> 24) & 255] ^ f ^ t) | 0;
      const carry = (v >>> 22) & 256;
      const mask = (255 * ((v >>> 31) & 1)) | 0;
      const ir = ((k >>> 24) & 255) | carry;
      const ur = ((g << (8 & mask)) ^ t6[(g >>> 24) & mask]) | 0;
      const vr = (t5[ir] ^ (k << 8) ^ ur ^ n ^ s ^ e) | 0;
      z = q; q = v; v = f; f = o; o = tr;
      k = n; n = q2; q2 = r; r = i; i = j; j = s; s = xAcc; xAcc = g; g = c; c = fAcc; fAcc = vr;
    }

    // decryptOnMemory
    let a0 = z, n0 = q, e0 = v, t0w = f, o0 = o;
    let f0 = k, v0 = n, w0 = q2, q0 = r, x0 = i, z0 = j, c0 = s;
    let fAcc0 = xAcc, g0 = g, h0 = c, i0 = fAcc;
    let j0 = y, k0 = z2, n2 = d, q20 = rr;

    let idx = 0;
    const size = words.length;
    while (idx < size) {
      words[idx] = (words[idx] ^ (((q20 + i0) | 0) ^ n2 ^ a0)) | 0;
      if (size !== idx + 1) {
        words[idx + 1] = (words[idx + 1] ^ (((k0 + f0) | 0) ^ j0 ^ o0)) | 0;
      }

      const er = (x0 + k0) | 0;
      const tr = (h0 + q20) | 0;
      k0 = (t0[j0 & 255] ^ t1[(j0 >>> 8) & 255] ^ t2[(j0 >>> 16) & 255] ^ t3[j0 >>> 24]) | 0;
      q20 = (t0[n2 & 255] ^ t1[(n2 >>> 8) & 255] ^ t2[(n2 >>> 16) & 255] ^ t3[n2 >>> 24]) | 0;
      j0 = (t0[tr & 255] ^ t1[(tr >>> 8) & 255] ^ t2[(tr >>> 16) & 255] ^ t3[tr >>> 24]) | 0;
      n2 = (t0[er & 255] ^ t1[(er >>> 8) & 255] ^ t2[(er >>> 16) & 255] ^ t3[er >>> 24]) | 0;

      const mixed = ((a0 << 8) ^ t4[(a0 >>> 24) & 255] ^ t0w) | 0;
      const carry = (e0 >>> 22) & 256;
      const mask = (255 * ((e0 >>> 31) & 1)) | 0;
      const ur = ((f0 >>> 24) & 255) | carry;
      const vr = ((g0 << (8 & mask)) ^ t6[(g0 >>> 24) & mask]) | 0;
      const yr = (t5[ur] ^ (f0 << 8) ^ vr ^ v0 ^ c0) | 0;

      a0 = n0; n0 = e0; e0 = t0w; t0w = o0; o0 = mixed;
      f0 = v0; v0 = w0; w0 = q0; q0 = x0; x0 = z0; z0 = c0; c0 = fAcc0; fAcc0 = g0; g0 = h0; h0 = i0; i0 = yr;

      idx += 2;
    }

    return leInt32ToBytes(words, src.length);
  }

  function extractCipherKey(workerJs) {
    const src = String(workerJs || '');
    let keyStr = src.match(/\be\s*=\s*\[\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\]/)?.[0];
    if (!keyStr) {
      const all = src.match(/\[\s*\d+\s*(?:,\s*\d+\s*){3}\]/g) || [];
      keyStr = all.find(arr => {
        const parts = arr.replace(/[\[\]\s]/g, '').split(',');
        return !(parts[0] === '0' && parts[1] === '1' && parts[2] === '2' && parts[3] === '3');
      });
    }
    if (!keyStr) throw new Error('Không tìm thấy cipher key trong /decrypt.');
    const nums = keyStr.match(/\d+/g);
    if (!nums || nums.length !== 4) throw new Error('Cipher key không hợp lệ.');
    return new Int32Array(nums.map(n => Number(n) | 0));
  }

  function readFrame(arrayBuffer) {
    const buf = arrayBuffer instanceof Uint8Array
      ? arrayBuffer
      : new Uint8Array(arrayBuffer);
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const size = dv.getUint32(0, true);
    return buf.subarray(4, 4 + size);
  }

  function readEncryptedHeader(arrayBuffer) {
    const buf = arrayBuffer instanceof Uint8Array
      ? arrayBuffer
      : new Uint8Array(arrayBuffer);
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const metaSize = dv.getUint32(0, true);
    const headerLenOffset = 4 + metaSize + PREFIX_SIZE;
    const headerSize = dv.getUint32(headerLenOffset, true);
    const start = headerLenOffset + 4 + MAC_SIZE;
    const len = headerSize - MAC_SIZE;
    return buf.subarray(start, start + len);
  }

  function parseDecryptedHeader(decryptedBytes) {
    const bytes = decryptedBytes instanceof Uint8Array
      ? decryptedBytes
      : new Uint8Array(decryptedBytes);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const imageKey = new Int32Array(4);
    for (let i = 0; i < 4; i++) {
      imageKey[i] = dv.getInt32(IMAGE_KEY_OFFSET + i * 4, true);
    }
    if (bytes.length < SCRAMBLE_ORDER_OFFSET + 4) {
      return { imageKey, sideLength: 0, order: [] };
    }
    const tileCount = Math.floor(dv.getUint16(SCRAMBLE_ORDER_OFFSET, true) / 2);
    const sideLength = dv.getUint16(SCRAMBLE_ORDER_OFFSET + 2, true);
    const orderOffset = SCRAMBLE_ORDER_OFFSET + 4;
    const safeCount = Math.min(tileCount, Math.floor((bytes.length - orderOffset) / 2));
    const order = new Array(safeCount);
    for (let i = 0; i < safeCount; i++) {
      order[i] = dv.getUint16(orderOffset + i * 2, true);
    }
    return { imageKey, sideLength, order };
  }

  function shuffleIndices(indices, contentId, envV) {
    const seeds = [];
    const cid = String(contentId || '');
    for (let i = 0; i < cid.length; i++) {
      const ch = cid.charCodeAt(i);
      if (ch >= 49 && ch <= 57) seeds.push(ch - 48);
    }
    if (!seeds.length) return [...indices];

    let pi = (Number(envV) || 0) % seeds.length;
    if (pi < 0) pi += seeds.length;
    let si = 0;
    return indices
      .map(idx => ({
        weight: PRE_SHARED[si++ % PRE_SHARED.length] + seeds[pi++ % seeds.length],
        idx
      }))
      .sort((a, b) => (a.weight - b.weight) || (a.idx - b.idx))
      .map(item => item.idx);
  }

  function computeScrambleOrder(meta, contentId, isComic, envV) {
    const sideLength = (meta.mimetype === 'image/webp' && isComic) ? 152 : 48;
    const hBlocks = Math.ceil(meta.width / sideLength);
    const vBlocks = Math.ceil(meta.height / sideLength);

    const mainIndices = [];
    const hTailIndices = [];
    for (let i = 0; i < vBlocks - 1; i++) {
      const rowStart = i * hBlocks;
      for (let j = 0; j < hBlocks - 1; j++) mainIndices.push(rowStart + j);
      hTailIndices.push(rowStart + hBlocks - 1);
    }
    const vTailIndices = [];
    const lastRowStart = (vBlocks - 1) * hBlocks;
    for (let j = 0; j < hBlocks - 1; j++) vTailIndices.push(lastRowStart + j);

    const shuffledMain = shuffleIndices(mainIndices, contentId, envV);
    const shuffledHTail = shuffleIndices(hTailIndices, contentId, envV);
    const shuffledVTail = shuffleIndices(vTailIndices, contentId, envV);

    const order = [];
    let mainOffset = 0;
    for (let i = 0; i < vBlocks - 1; i++) {
      for (let j = 0; j < hBlocks - 1; j++) {
        order.push(shuffledMain[mainOffset++]);
      }
      order.push(shuffledHTail[i]);
    }
    order.push(...shuffledVTail);
    order.push(hBlocks * vBlocks - 1);

    return { sideLength, order };
  }

  function descrambleToCanvas(img, order, sideLength, meta, canvas) {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const dstW = meta.width;
    const dstH = meta.height;

    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    const cols = Math.ceil(dstW / sideLength);
    const rows = Math.ceil(dstH / sideLength);
    const lastColW = (dstW % sideLength) || sideLength;
    const lastRowH = (dstH % sideLength) || sideLength;
    const lastCol = cols - 1;
    const lastRow = rows - 1;

    const colPad = (srcW === dstW || lastCol <= 0) ? 0 : (srcW - dstW) / lastCol;
    const rowPad = (srcH === dstH || lastRow <= 0) ? 0 : (srcH - dstH) / lastRow;

    for (let srcTile = 0; srcTile < order.length; srcTile++) {
      const dstTile = order[srcTile];
      const srcCol = srcTile % cols;
      const srcRow = Math.floor(srcTile / cols);
      const dstCol = dstTile % cols;
      const dstRow = Math.floor(dstTile / cols);

      const tileW = dstCol === lastCol ? lastColW : sideLength;
      const tileH = dstRow === lastRow ? lastRowH : sideLength;

      const sx = Math.trunc((sideLength + colPad) * srcCol);
      const sy = Math.trunc((sideLength + rowPad) * srcRow);
      const dx = sideLength * dstCol;
      const dy = sideLength * dstRow;

      ctx.drawImage(img, sx, sy, tileW, tileH, dx, dy, tileW, tileH);
    }

    return { srcW, srcH, dstW, dstH, cols, rows, sideLength, colPad, rowPad };
  }

  function parseViewerHash(urlStr) {
    try {
      const u = new URL(urlStr || WIN.location?.href || '', 'https://viewer.ebookstore.sony.jp');
      const raw = (u.hash || '').replace(/^#/, '');
      if (!raw) return null;
      const slashIdx = raw.indexOf('/');
      const contentId = slashIdx >= 0 ? raw.slice(0, slashIdx) : raw;
      const qs = slashIdx >= 0 ? raw.slice(slashIdx + 1) : '';
      const params = new URLSearchParams(qs);
      return {
        contentId,
        uuid: params.get('uuid') || '',
        token: params.get('token') || '',
        v: params.get('v') || '1',
        type: params.get('type') || 'comic',
        launchMode: params.get('launchMode') || '',
        isSample: params.get('viewerMode[isSample]') === 'true'
      };
    } catch (e) {
      return null;
    }
  }

  function randomUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
      const r = (Math.random() * 16) | 0;
      const v = ch === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function installNetworkHook() {
    if (WIN.__readerStoreHookInstalled) return;
    WIN.__readerStoreHookInstalled = true;

    const captureHeaders = (urlStr, hdrs) => {
      const m = String(urlStr || '').match(/\/viewer\/([^/?#]+)\//);
      if (!m || !hdrs) return;
      const cid = m[1];
      const get = (k) => {
        if (typeof hdrs.get === 'function') return hdrs.get(k) || hdrs.get(k.toLowerCase());
        for (const key of Object.keys(hdrs)) {
          if (key.toLowerCase() === k.toLowerCase()) return hdrs[key];
        }
        return '';
      };
      const existing = WIN.__readerStoreHeaders.get(cid) || {};
      const nmr = get('X-Nmr');
      const uuid = get('X-Uuid');
      const token = get('X-Token');
      if (nmr) existing.nmr = nmr;
      if (uuid) existing.uuid = uuid;
      if (token) existing.token = token;
      if (existing.nmr || existing.uuid || existing.token) {
        WIN.__readerStoreHeaders.set(cid, existing);
      }
    };

    if (typeof WIN.fetch === 'function') {
      const origFetch = WIN.fetch.bind(WIN);
      WIN.fetch = async function(input, init) {
        const urlStr = typeof input === 'string' ? input : (input?.url || '');
        try {
          captureHeaders(urlStr, init?.headers || input?.headers);
        } catch (e) {}
        const res = await origFetch(input, init);
        try {
          const m = urlStr.match(/\/viewer\/([^/?#]+)\/meta\b/);
          if (m && res?.ok) {
            res.clone().json().then(json => {
              if (json?.data) WIN.__readerStoreMetaCache.set(m[1], json.data);
            }).catch(() => {});
          }
        } catch (e) {}
        return res;
      };
    }

    if (WIN.XMLHttpRequest?.prototype) {
      const origOpen = WIN.XMLHttpRequest.prototype.open;
      const origSetHeader = WIN.XMLHttpRequest.prototype.setRequestHeader;
      const origSend = WIN.XMLHttpRequest.prototype.send;
      WIN.XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this.__rsUrl = String(url || '');
        this.__rsHeaders = {};
        return origOpen.call(this, method, url, ...rest);
      };
      WIN.XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
        if (this.__rsHeaders) this.__rsHeaders[name] = value;
        return origSetHeader.call(this, name, value);
      };
      WIN.XMLHttpRequest.prototype.send = function(...args) {
        try {
          captureHeaders(this.__rsUrl, this.__rsHeaders);
        } catch (e) {}
        const m = String(this.__rsUrl || '').match(/\/viewer\/([^/?#]+)\/meta\b/);
        if (m) {
          this.addEventListener('load', () => {
            try {
              if (this.status >= 200 && this.status < 300) {
                const json = JSON.parse(this.responseText || '{}');
                if (json?.data) WIN.__readerStoreMetaCache.set(m[1], json.data);
              }
            } catch (e) {}
          });
        }
        return origSend.apply(this, args);
      };
    }
  }

  installNetworkHook();

  function buildHeaders(ctx, extra = {}) {
    const h = {
      'X-Nmr': ctx.nmr,
      'X-Uuid': ctx.uuid,
      'X-Use-Cache': 'false',
      ...extra
    };
    if (ctx.token) h['X-Token'] = ctx.token;
    return h;
  }

  async function initContext(urlStr) {
    const hashInfo = parseViewerHash(urlStr);
    if (!hashInfo?.contentId) throw new Error('Không tìm thấy contentId trong hash URL.');
    const contentId = hashInfo.contentId;
    const viewerBase = getViewerBase(urlStr);

    // Chờ ngắn để bắt đúng X-Nmr từ request của viewer (tránh lỗi DEVICE_CHANGED trên Sony/au Book Pass)
    let captured = WIN.__readerStoreHeaders.get(contentId) || {};
    if (!captured.nmr) {
      for (let i = 0; i < 60 && !captured.nmr; i++) {
        await new Promise(r => setTimeout(r, 50));
        captured = WIN.__readerStoreHeaders.get(contentId) || {};
      }
    }

    const nmr = captured.nmr || randomUuid();
    const uuid = hashInfo.uuid || captured.uuid || '';
    const token = hashInfo.token || captured.token || '';
    if (!uuid) throw new Error('Thiếu uuid trong URL hoặc request viewer.');

    const ctx = {
      contentId,
      viewerBase,
      nmr,
      uuid,
      token,
      envV: Number(hashInfo.v) || 1,
      type: hashInfo.type || 'comic',
      launchMode: hashInfo.launchMode || '',
      isSampleHash: hashInfo.isSample,
      meta: null,
      cipherKey: null,
      _cipherKeyPromise: null
    };

    if (WIN.__readerStoreMetaCache.has(contentId)) {
      ctx.meta = WIN.__readerStoreMetaCache.get(contentId);
    } else {
      const res = await WIN.fetch(`${viewerBase}/${contentId}/meta`, {
        headers: buildHeaders(ctx),
        credentials: 'include'
      });
      if (!res.ok) throw new Error(`Lỗi tải /meta (HTTP ${res.status})`);
      const json = await res.json();
      if (!json?.data) throw new Error('Phản hồi /meta không hợp lệ.');
      ctx.meta = json.data;
      WIN.__readerStoreMetaCache.set(contentId, json.data);
    }

    ctx.isComic = (ctx.meta.type || ctx.type) === 'comic';
    ctx.totalPages = Number(ctx.meta?.page?.all || 0);
    ctx.maxIndex = Math.max(0, ctx.totalPages - 1);
    return ctx;
  }

  async function ensureCipherKey(ctx) {
    if (ctx.cipherKey) return ctx.cipherKey;
    if (!ctx._cipherKeyPromise) {
      const viewerBase = ctx.viewerBase || getViewerBase();
      ctx._cipherKeyPromise = (async () => {
        const res = await WIN.fetch(`${viewerBase}/${ctx.contentId}/decrypt`, {
          headers: buildHeaders(ctx),
          credentials: 'include'
        });
        if (!res.ok) throw new Error(`Lỗi tải /decrypt (HTTP ${res.status})`);
        const js = await res.text();
        ctx.cipherKey = extractCipherKey(js);
        return ctx.cipherKey;
      })();
    }
    return ctx._cipherKeyPromise;
  }

  async function fetchPageAsset(ctx, pageIndex, fetchBufferFn) {
    const viewerBase = ctx.viewerBase || getViewerBase();
    const fetcher = fetchBufferFn || ((u, h) => global.MangaUtils.fetchBuffer(u, h));
    const viewerHeaders = buildHeaders(ctx, {
      'X-Indices': `[${pageIndex}]`,
      'X-Max-Index': String(ctx.maxIndex),
      'X-Quality': QUALITY_HIGH,
      'X-Exclude-Ranges': '[]'
    });

    const imageMetaUrl = `${viewerBase}/${ctx.contentId}/image_url?indices=${pageIndex}&code=${QUALITY_HIGH}&accept=${ACCEPT_FORMATS}`;
    const ir = await WIN.fetch(imageMetaUrl, { headers: viewerHeaders, credentials: 'include' });
    if (!ir.ok) throw new Error(`Lỗi tải /image_url trang ${pageIndex + 1} (HTTP ${ir.status})`);
    const ij = await ir.json();
    const cdnUrl = ij?.data?.url;
    const meta = ij?.data?.meta?.[0];
    if (!cdnUrl || !meta) throw new Error(`Thiếu dữ liệu ảnh trang ${pageIndex + 1}`);

    const rawFrameBuf = await fetcher(cdnUrl, viewerHeaders);
    const frameBytes = readFrame(rawFrameBuf);

    let envV = ctx.envV || 1;
    try {
      const parsed = new URL(cdnUrl);
      if (parsed.searchParams.has('v')) envV = Number(parsed.searchParams.get('v')) || 1;
    } catch (e) {}

    if (!meta.isCrypted) {
      if (!meta.isScrambled) {
        return { bytes: frameBytes, meta, scrambled: false, sideLength: 0, order: [], envV };
      }
      const { sideLength, order } = computeScrambleOrder(meta, ctx.contentId, ctx.isComic, envV);
      return { bytes: frameBytes, meta, scrambled: true, sideLength, order, envV };
    }

    const cipherKey = await ensureCipherKey(ctx);
    const headerUrl = `${viewerBase}/${ctx.contentId}/header?indices=${pageIndex}&code=${QUALITY_HIGH}&accept=${ACCEPT_FORMATS}`;
    const headerBuf = await fetcher(headerUrl, viewerHeaders);
    const encHeader = readEncryptedHeader(headerBuf);
    const decHeader = decryptKCipher2(cipherKey, CIPHER_IV, encHeader);
    const { imageKey, sideLength, order } = parseDecryptedHeader(decHeader);
    const plainBytes = decryptKCipher2(imageKey, CIPHER_IV, frameBytes);

    if (!meta.isScrambled || !order.length) {
      return { bytes: plainBytes, meta, scrambled: false, sideLength: 0, order: [], envV };
    }
    return { bytes: plainBytes, meta, scrambled: true, sideLength, order, envV };
  }

  global.ReaderStoreTools = {
    getViewerBase,
    ACCEPT_FORMATS,
    CIPHER_IV,
    PRE_SHARED,
    decryptKCipher2,
    extractCipherKey,
    readFrame,
    readEncryptedHeader,
    parseDecryptedHeader,
    computeScrambleOrder,
    descrambleToCanvas,
    parseViewerHash,
    installNetworkHook,
    initContext,
    ensureCipherKey,
    fetchPageAsset
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
