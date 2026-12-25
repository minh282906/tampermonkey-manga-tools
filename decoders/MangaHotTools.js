// decoders/MangaHotTools.js
(function(global) {
  'use strict';

  const CELL_SIZE = 50;

  function getScrambleType(fileNameOrUrl) {
    const base = String(fileNameOrUrl || '').split('?')[0].replace(/^.*[\\/]/, '');
    let sum = 0;
    for (let i = 0; i < base.length; i++) {
      const ch = base.charCodeAt(i);
      if (ch >= 48 && ch <= 57) sum += ch - 48;
    }
    return sum % 2 === 1 ? 1 : 2;
  }

  function shiftRows(matrix) {
    const rows = matrix.length;
    if (!rows) return matrix;
    const cols = matrix[0].length;
    const out = new Array(rows);
    let dir = -1;
    for (let i = 0; i < rows; i++) {
      const row = matrix[i];
      const step = dir * (i + 1);
      const shifted = new Array(cols);
      for (let j = 0; j < cols; j++) {
        let dest = (j + step) % cols;
        if (dest < 0) dest += cols;
        shifted[dest] = row[j];
      }
      dir = -dir;
      out[i] = shifted;
    }
    return out;
  }

  function transpose(matrix) {
    const rows = matrix.length;
    if (!rows) return matrix;
    const cols = matrix[0].length;
    const out = new Array(cols);
    for (let c = 0; c < cols; c++) {
      const col = new Array(rows);
      for (let r = 0; r < rows; r++) col[r] = matrix[r][c];
      out[c] = col;
    }
    return out;
  }

  function shiftCols(matrix) {
    return transpose(shiftRows(transpose(matrix)));
  }

  function calculateCoords(width, height, fileNameOrUrl, cellSize = CELL_SIZE) {
    const xNum = Math.floor(width / cellSize);
    const yNum = Math.floor(height / cellSize);
    const xRem = width % cellSize;
    const yRem = height % cellSize;
    const type = getScrambleType(fileNameOrUrl);

    const posList = new Array(yNum);
    for (let y = 0; y < yNum; y++) {
      const row = new Array(xNum);
      for (let x = 0; x < xNum; x++) {
        row[x] = [x * cellSize, y * cellSize];
      }
      posList[y] = row;
    }

    const mapped = type === 1
      ? shiftCols(shiftRows(posList))
      : shiftRows(shiftCols(posList));

    const coords = [];
    for (let y = 0; y < yNum; y++) {
      for (let x = 0; x < xNum; x++) {
        coords.push({
          srcX: mapped[y][x][0],
          srcY: mapped[y][x][1],
          destX: x * cellSize,
          destY: y * cellSize,
          width: cellSize,
          height: cellSize
        });
      }
    }

    return {
      xNum,
      yNum,
      xRem,
      yRem,
      gridW: xNum * cellSize,
      gridH: yNum * cellSize,
      type,
      coords
    };
  }

  function descrambleToCanvas(img, fileNameOrUrl, canvas, cellSize = CELL_SIZE) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const geom = calculateCoords(w, h, fileNameOrUrl, cellSize);

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    for (const c of geom.coords) {
      ctx.drawImage(img, c.srcX, c.srcY, c.width, c.height, c.destX, c.destY, c.width, c.height);
    }

    // Bảo toàn dải mép dư (Untouched Remainder)
    if (geom.yRem > 0 && geom.gridW > 0) {
      ctx.drawImage(img, 0, geom.gridH, geom.gridW, geom.yRem, 0, geom.gridH, geom.gridW, geom.yRem);
    }
    if (geom.xRem > 0 && geom.gridH > 0) {
      ctx.drawImage(img, geom.gridW, 0, geom.xRem, geom.gridH, geom.gridW, 0, geom.xRem, geom.gridH);
    }
    if (geom.xRem > 0 && geom.yRem > 0) {
      ctx.drawImage(img, geom.gridW, geom.gridH, geom.xRem, geom.yRem, geom.gridW, geom.gridH, geom.xRem, geom.yRem);
    }

    return geom;
  }

  function parseFlsResult(result) {
    const out = {};
    if (!result) return out;
    const decodePath = (b64) => {
      if (typeof b64 !== 'string' || !b64) return '';
      const raw = (typeof atob === 'function')
        ? atob(b64)
        : Buffer.from(b64, 'base64').toString('binary');
      if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('/app_img')) return raw;
      return `/app_img${raw.startsWith('/') ? '' : '/'}${raw}`;
    };

    if (Array.isArray(result)) {
      result.forEach((v, idx) => {
        const p = decodePath(v);
        if (p) out[idx] = p;
      });
    } else if (typeof result === 'object') {
      for (const [k, v] of Object.entries(result)) {
        const idx = parseInt(k, 10);
        const p = decodePath(v);
        if (!Number.isNaN(idx) && p) out[idx] = p;
      }
    }
    return out;
  }

  const MangaHotTools = {
    CELL_SIZE,
    getScrambleType,
    shiftRows,
    shiftCols,
    calculateCoords,
    descrambleToCanvas,
    parseFlsResult
  };

  (typeof globalThis !== 'undefined' ? globalThis : window).MangaHotTools = MangaHotTools;
})(typeof window !== 'undefined' ? window : this);
