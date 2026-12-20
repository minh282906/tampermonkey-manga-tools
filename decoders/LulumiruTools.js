// decoders/LulumiruTools.js
const LulumiruTools = (() => {
  'use strict';

  /**
   * Bộ sinh số ngẫu nhiên ARC4 (Seedrandom) tương thích 100% với module Apollo (Piccoma / Lulumiru).
   */
  function createSeedRandom(seed) {
    const width = 256;
    const chunks = 6;
    const digits = 52;
    const startdenom = Math.pow(width, chunks);
    const significance = Math.pow(2, digits);
    const overflow = significance * 2;
    const mask = width - 1;
    const key = [];

    function mixkey(seedVal, target) {
      const str = String(seedVal);
      let smear = 0;
      for (let j = 0; j < str.length; j++) {
        target[mask & j] = mask & ((smear ^= (target[mask & j] || 0) * 19) + str.charCodeAt(j));
      }
      return target.slice();
    }

    function flatten(obj, depth) {
      const typ = typeof obj;
      if (depth && typ === 'object' && obj !== null) {
        const result = [];
        for (const prop in obj) {
          try {
            result.push(flatten(obj[prop], depth - 1));
          } catch (e) {}
        }
        if (result.length) return result;
      }
      return typ === 'string' ? obj : obj + '\0';
    }

    const mixed = mixkey(flatten(seed, 3), key);
    const S = [];
    let keylen = mixed.length;
    if (!keylen) {
      mixed.push(0);
      keylen = 1;
    }
    for (let i = 0; i < width; i++) S[i] = i;
    for (let i = 0, j = 0; i < width; i++) {
      const t = S[i];
      j = mask & (j + mixed[i % keylen] + t);
      S[i] = S[j];
      S[j] = t;
    }

    let iState = 0;
    let jState = 0;
    function prngBytes(count) {
      let n = 0;
      let i = iState;
      let j = jState;
      while (count--) {
        i = mask & (i + 1);
        const t = S[i];
        j = mask & (j + t);
        S[i] = S[j];
        S[j] = t;
        n = n * width + S[mask & (S[i] + S[j])];
      }
      iState = i;
      jState = j;
      return n;
    }

    // Bỏ qua 256 byte đầu (chuẩn ARC4-drop256 của seedrandom)
    prngBytes(width);

    return function random() {
      let n = prngBytes(chunks);
      let d = startdenom;
      let x = 0;
      while (n < significance) {
        n = (n + x) * width;
        d *= width;
        x = prngBytes(1);
      }
      while (n >= overflow) {
        n /= 2;
        d /= 2;
        x >>>= 1;
      }
      return (n + x) / d;
    };
  }

  function extractChecksum(url) {
    if (!url || typeof url !== 'string') return '';
    const clean = url.split('?')[0];
    const parts = clean.split('/');
    return parts.length >= 2 ? (parts[parts.length - 2] || '') : '';
  }

  function extractExpires(url) {
    if (!url || typeof url !== 'string') return '';
    const m = url.match(/[?&]expires=([0-9]+)/);
    return m ? m[1] : '';
  }

  /**
   * Tính Seed giải mã bằng cách dịch vòng phải Checksum theo tổng các chữ số của Expires.
   */
  function computeSeed(urlOrChecksum, expiresOpt) {
    const isUrl = typeof urlOrChecksum === 'string' && (urlOrChecksum.includes('/') || urlOrChecksum.includes('?'));
    const checksum = isUrl ? extractChecksum(urlOrChecksum) : String(urlOrChecksum || '');
    if (!checksum) return '';

    const expires = expiresOpt !== undefined && expiresOpt !== null
      ? String(expiresOpt)
      : (isUrl ? extractExpires(urlOrChecksum) : '');
    if (!expires) return checksum;

    let digitSum = 0;
    for (let i = 0; i < expires.length; i++) {
      const d = parseInt(expires[i], 10);
      if (!Number.isNaN(d)) digitSum += d;
    }

    const shift = digitSum % checksum.length;
    if (shift === 0) return checksum;
    return checksum.slice(-shift) + checksum.slice(0, -shift);
  }

  /**
   * Hoán vị mảng chỉ số tương thích 100% với module shuffle(arr, seed) của Lulumiru Apollo.
   */
  function shuffleIndices(length, seed) {
    const seedVal = (typeof seed === 'string' || typeof seed === 'number') ? seed : 'none';
    const rng = createSeedRandom(seedVal || 'none');
    const pool = [];
    for (let i = 0; i < length; i++) pool.push(i);

    const out = [];
    for (let i = 0; i < length; i++) {
      const idx = Math.floor(rng() * pool.length);
      out.push(pool[idx]);
      pool.splice(idx, 1);
    }
    return out;
  }

  /**
   * Phân mảnh ảnh theo ô vuông tileSize (mặc định 50px) và tính tọa độ ánh xạ nghịch cho từng nhóm kích thước.
   */
  function calculateCoords(width, height, seed, tileSize = 50) {
    const colsTotal = Math.ceil(width / tileSize);
    const rowsTotal = Math.ceil(height / tileSize);
    const totalTiles = colsTotal * rowsTotal;

    const groups = {};
    for (let r = 0; r < totalTiles; r++) {
      const row = Math.floor(r / colsTotal);
      const col = r - row * colsTotal;
      const x = col * tileSize;
      const y = row * tileSize;
      const w = tileSize - (x + tileSize <= width ? 0 : x + tileSize - width);
      const h = tileSize - (y + tileSize <= height ? 0 : y + tileSize - height);
      const key = `${w}-${h}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push({ x, y, width: w, height: h });
    }

    const coords = [];
    let groupsCount = 0;

    for (const key in groups) {
      groupsCount++;
      const group = groups[key];
      let cols = group.length;
      if (group.length > 1) {
        const firstY = group[0].y;
        for (let i = 0; i < group.length; i++) {
          if (group[i].y !== firstY) {
            cols = i;
            break;
          }
        }
      }

      const originX = group[0].x;
      const originY = group[0].y;
      const shuffled = shuffleIndices(group.length, seed);

      for (let i = 0; i < group.length; i++) {
        const srcIdx = shuffled[i];
        const srcRow = Math.floor(srcIdx / cols);
        const srcCol = srcIdx - srcRow * cols;
        const tile = group[i];

        coords.push({
          srcX: originX + srcCol * tile.width,
          srcY: originY + srcRow * tile.height,
          width: tile.width,
          height: tile.height,
          destX: tile.x,
          destY: tile.y
        });
      }
    }

    return {
      coords,
      tileSize,
      groupsCount,
      totalTiles
    };
  }

  function getExpectedEpisodeId(urlStr, fallbackOrigin = 'https://lulumiru.com') {
    if (!urlStr) return null;
    try {
      const pathname = urlStr.startsWith('http') || urlStr.startsWith('/')
        ? new URL(urlStr, fallbackOrigin).pathname
        : urlStr;
      const m = pathname.match(/\/viewer\/\d+\/(\d+)/i);
      return m ? m[1] : null;
    } catch (e) {
      const m = String(urlStr).match(/\/viewer\/\d+\/(\d+)/i);
      return m ? m[1] : null;
    }
  }

  function normalizeImageUrl(rawPath) {
    if (!rawPath) return '';
    let u = String(rawPath).replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
    if (u.startsWith('//')) u = 'https:' + u;
    return u;
  }

  function extractJsonObjectAt(str, startBrace) {
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = startBrace; i < str.length; i++) {
      const ch = str[i];
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (!inStr) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(str.slice(startBrace, i + 1));
            } catch (e) {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  /**
   * Bóc tách dữ liệu viewerData từ chuỗi Next.js RSC / HTML, ưu tiên khớp đúng expectedEpisodeId.
   */
  function parseViewerPayloadFromText(rawText, expectedEpisodeId) {
    if (!rawText || !rawText.includes('kakaocdn.net')) return null;

    const clean = rawText
      .replace(/\\"/g, '"')
      .replace(/\\u0026/g, '&');

    let bestFallback = null;
    let pos = 0;
    while ((pos = clean.indexOf('"img":[', pos)) !== -1) {
      const searchStart = Math.max(0, pos - 4000);
      const chunkBefore = clean.slice(searchStart, pos);
      const anchorMarkers = ['"bookmarked_at":', '"product_id":', '"is_scrambled":'];
      let parsedCandidate = null;

      for (const marker of anchorMarkers) {
        const mIdx = chunkBefore.lastIndexOf(marker);
        if (mIdx !== -1) {
          const braceRel = chunkBefore.lastIndexOf('{', mIdx);
          if (braceRel !== -1) {
            const parsed = extractJsonObjectAt(clean, searchStart + braceRel);
            if (parsed && Array.isArray(parsed.img) && parsed.img.length > 0 && parsed.img[0]?.path) {
              parsedCandidate = parsed;
              break;
            }
          }
        }
      }

      if (!parsedCandidate) {
        let depth = 0;
        let inStr = false;
        for (let i = pos - 1; i >= searchStart; i--) {
          const ch = clean[i];
          if (ch === '"' && clean[i - 1] !== '\\') inStr = !inStr;
          if (!inStr) {
            if (ch === '}') depth++;
            else if (ch === '{') {
              if (depth === 0) {
                const parsed = extractJsonObjectAt(clean, i);
                if (parsed && Array.isArray(parsed.img) && parsed.img.length > 0 && parsed.img[0]?.path) {
                  parsedCandidate = parsed;
                }
                break;
              }
              depth--;
            }
          }
        }
      }

      if (parsedCandidate) {
        if (expectedEpisodeId && String(parsedCandidate.episode_id || '') === String(expectedEpisodeId)) {
          return parsedCandidate;
        }
        if (!bestFallback || parsedCandidate.img.length > bestFallback.img.length) {
          bestFallback = parsedCandidate;
        }
      }

      pos += 7;
    }

    return bestFallback;
  }

  return {
    extractChecksum,
    extractExpires,
    computeSeed,
    shuffleIndices,
    calculateCoords,
    getExpectedEpisodeId,
    normalizeImageUrl,
    parseViewerPayloadFromText
  };
})();

if (typeof window !== 'undefined') window.LulumiruTools = LulumiruTools;
if (typeof globalThis !== 'undefined') globalThis.LulumiruTools = LulumiruTools;
