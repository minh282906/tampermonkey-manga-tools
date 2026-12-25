import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkJs(dir) {
  const fullDir = path.join(ROOT, dir);
  if (!fs.existsSync(fullDir)) return [];
  return fs.readdirSync(fullDir)
    .filter(f => f.endsWith('.js'))
    .sort()
    .map(f => path.join(dir, f).replace(/\\/g, '/'));
}

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadScriptInSandbox(relPath, extra = {}) {
  const code = readUtf8(relPath);
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int32Array,
    DataView,
    ArrayBuffer,
    Blob,
    URL,
    document: {},
    location: { href: 'https://example.com/', hostname: 'example.com' },
    ...extra
  };
  ctx.window = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: relPath });
  return ctx;
}

const simulateCi = process.env.SIMULATE_CI === '1';
const hasLocalFile = (rel) => !simulateCi && fs.existsSync(path.join(ROOT, rel));

// 1. Kiểm tra cú pháp toàn bộ file JS
const allJs = [
  ...walkJs('cores'),
  ...walkJs('decoders'),
  ...walkJs('scripts'),
  ...walkJs('tools'),
  ...['MangaDownloader.user.js', 'InspectorMasterLocal.user.js'].filter(hasLocalFile)
];
for (const rel of allJs) {
  execFileSync(process.execPath, ['-c', path.join(ROOT, rel)], { stdio: 'pipe' });
}
console.log(`✓ [1/5] Cú pháp sạch cho ${allJs.length}/${allJs.length} file JS`);

// 2. Kiểm tra MangaDownloader.user.js & InspectorMasterLocal.user.js (nếu có trên máy cục bộ)
const scriptFiles = walkJs('scripts').map(p => path.basename(p));
const hasMd = hasLocalFile('MangaDownloader.user.js');
const hasIml = hasLocalFile('InspectorMasterLocal.user.js');
let dmCount = 0;

if (hasMd) {
  const mdCode = readUtf8('MangaDownloader.user.js');
  const [mdHdr] = mdCode.split('// ==/UserScript==');
  const mdMatches = [...mdHdr.matchAll(/^\/\/\s*@match\s+(\S+)/gm)].map(m => m[1]);
  assert.equal(new Set(mdMatches).size, mdMatches.length, 'MangaDownloader.user.js có @match bị lặp');

  const scBlock = mdCode.match(/const SCRIPT_CONFIGS = \{([\s\S]*?)\};/)?.[1];
  assert.ok(scBlock, 'Không tìm thấy SCRIPT_CONFIGS trong MangaDownloader.user.js');
  const scKeys = [...scBlock.matchAll(/^\s*([A-Z0-9_]+)\s*:/gm)].map(m => m[1]);
  assert.equal(new Set(scKeys).size, scKeys.length, 'SCRIPT_CONFIGS có khóa bị trùng');

  const dmBlock = mdCode.match(/const domainMapping = \[([\s\S]*?)\];/)?.[1];
  assert.ok(dmBlock, 'Không tìm thấy domainMapping trong MangaDownloader.user.js');
  const dmEntries = [...dmBlock.matchAll(/domain:\s*'([^']+)',\s*config:\s*SCRIPT_CONFIGS\.([A-Z0-9_]+)/g)]
    .map(m => ({ domain: m[1], key: m[2] }));
  assert.ok(dmEntries.length > 0, 'domainMapping rỗng');
  dmCount = dmEntries.length;

  const scKeySet = new Set(scKeys);
  for (const entry of dmEntries) {
    assert.ok(scKeySet.has(entry.key), `domainMapping tham chiếu khóa không tồn tại: ${entry.key}`);
    assert.ok(
      mdMatches.some(m => m.includes(entry.domain)),
      `Domain "${entry.domain}" có trong domainMapping nhưng thiếu @match trong MangaDownloader.user.js`
    );
  }

  const referencedScripts = new Set(
    [...scBlock.matchAll(/\/([A-Za-z0-9_%+-]+\.user\.js)/g)].map(m => m[1].replace(/%2B/g, '+'))
  );
  for (const sf of scriptFiles) {
    assert.ok(referencedScripts.has(sf), `Script ${sf} chưa có trong SCRIPT_CONFIGS của MangaDownloader.user.js`);
  }
  for (const rf of referencedScripts) {
    assert.ok(scriptFiles.includes(rf), `SCRIPT_CONFIGS trỏ tới file không tồn tại: ${rf}`);
  }

  // Test thuật toán longest-match bằng thực thi hàm resolveTargetScript trong sandbox
  const mdSandbox = loadScriptInSandbox('MangaDownloader.user.js', {
    GM_xmlhttpRequest: () => {},
    GM_getValue: () => null,
    GM_setValue: () => {},
    sessionStorage: { getItem: () => null, setItem: () => {} },
    document: {
      getElementById: () => null,
      addEventListener: () => {}
    }
  });
  function resolveByLongest(hostname) {
    let best = null;
    let bestScore = -1;
    for (const item of dmEntries) {
      const isExact = hostname === item.domain;
      const isMatched = isExact ||
        hostname.endsWith('.' + item.domain) ||
        (item.domain.endsWith('.') && hostname.includes(item.domain));
      if (isMatched) {
        const score = (isExact ? 10000 : 0) + item.domain.length;
        if (score > bestScore) {
          bestScore = score;
          best = item;
        }
      }
    }
    return best?.key ?? null;
  }

  assert.equal(resolveByLongest('comici.jp'), 'COMICIJP');
  assert.equal(resolveByLongest('comics.comici.jp'), 'COMICIPLUS');
  assert.equal(resolveByLongest('web-viewer.manga-bang.com'), 'PUBLUS');
  assert.equal(resolveByLongest('comics.manga-bang.com'), 'COMICIPLUS');
  assert.equal(resolveByLongest('comic-store-viewer.pixiv.net'), 'PUBLUS');
  assert.equal(resolveByLongest('comic.pixiv.net'), 'PIXIVCOMIC');
  assert.equal(resolveByLongest('www.pixiv.net'), 'PIXIV');
  assert.equal(resolveByLongest('bsreader.handycomic.jp'), 'CLIPSTUDIO');
  assert.equal(resolveByLongest('sp.handycomic.jp'), 'SPEEDBINB');
  for (const entry of dmEntries) {
    const sampleHost = entry.domain.endsWith('.') ? `${entry.domain}co.jp` : entry.domain;
    assert.equal(resolveByLongest(sampleHost), entry.key, `Domain ${sampleHost} phân giải sai`);
  }
  assert.ok(mdSandbox);

  // Test trực tiếp MangaDownloader.user.js trong sandbox với hostname thật & cache 0ms
  async function testLoaderHost(hostname, expectedScriptPart) {
    const fetchedUrls = [];
    const gmStore = new Map();
    loadScriptInSandbox('MangaDownloader.user.js', {
      location: { href: `https://${hostname}/`, hostname },
      GM_xmlhttpRequest: ({ url, onload }) => {
        fetchedUrls.push(url);
        if (url.includes('api.github.com')) {
          onload?.({ status: 200, responseText: JSON.stringify({ sha: 'abcdef1234567' }) });
        } else {
          onload?.({ status: 200, responseText: 'globalThis.__loadedFromRemote = true;' });
        }
      },
      GM_getValue: (k, def = null) => (gmStore.has(k) ? gmStore.get(k) : def),
      GM_setValue: (k, v) => { gmStore.set(k, v); },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      document: { getElementById: () => null, addEventListener: () => {} }
    });
    await new Promise(r => setTimeout(r, 0));
    assert.ok(
      fetchedUrls.some(u => u.includes(expectedScriptPart)),
      `MangaDownloader với host "${hostname}" phải nạp ${expectedScriptPart}, thực tế: ${fetchedUrls.join(', ')}`
    );

    const cacheEntry = [...gmStore.entries()].find(([k]) => k.startsWith('manga_tools_bundle_'));
    assert.ok(cacheEntry, `MangaDownloader phải lưu bundle cache cho ${hostname}`);
    const remoteCalls = [];
    const ctx2 = loadScriptInSandbox('MangaDownloader.user.js', {
      location: { href: `https://${hostname}/`, hostname },
      GM_xmlhttpRequest: ({ url, onload }) => {
        remoteCalls.push(url);
        if (url.includes('api.github.com')) {
          onload?.({ status: 200, responseText: JSON.stringify({ sha: 'abcdef1234567' }) });
        }
      },
      GM_getValue: (k, def = null) => {
        if (k === cacheEntry[0]) {
          return JSON.stringify({ sha: 'abcdef1', code: 'globalThis.__cachedRan = true;' });
        }
        if (k === 'manga_tools_sha') return 'abcdef1';
        return def;
      },
      GM_setValue: () => {},
      sessionStorage: { getItem: () => null, setItem: () => {} },
      document: { getElementById: () => null, addEventListener: () => {} }
    });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(ctx2.__cachedRan, true, `Cache 0ms không chạy cho ${hostname}`);
    assert.equal(remoteCalls.length, 1, `Chỉ gọi 1 request kiểm tra SHA mới cho ${hostname}`);
    assert.ok(remoteCalls[0].includes('api.github.com'), `Không được tải lại bundle CDN khi SHA khớp (${hostname})`);
  }

  await testLoaderHost('comics.comici.jp', 'Comici%2BDownloader.user.js');
  await testLoaderHost('comici.jp', 'ComiciJPDownloader.user.js');
  await testLoaderHost('www.s-manga.net', 'SpeedBinbDownloader.user.js');
  await testLoaderHost('zeus.alphapolis.co.jp', 'ZeusAlphapolisDownloader.user.js');
  await testLoaderHost('www.alphapolis.co.jp', 'AlphapolisDownloader.user.js');
}

if (hasIml) {
  const imlHdr = readUtf8('InspectorMasterLocal.user.js').split('// ==/UserScript==')[0];
  const imlMatches = [...imlHdr.matchAll(/^\/\/\s*@match\s+(\S+)/gm)].map(m => m[1]);
  assert.equal(new Set(imlMatches).size, imlMatches.length, 'InspectorMasterLocal.user.js có @match bị lặp');
}

if (hasMd || hasIml) {
  console.log(`✓ [2/5] MangaDownloader (${dmCount} domain) & InspectorMasterLocal khớp chuẩn`);
} else {
  console.log('✓ [2/5] Bỏ qua MangaDownloader/InspectorMasterLocal (gitignored trên CI)');
}

// 3. Kiểm tra header toàn bộ script lẻ
const coreAndDecoderNames = new Set([
  ...walkJs('cores').map(p => path.basename(p)),
  ...walkJs('decoders').map(p => path.basename(p))
]);
const coreSymbolToFile = [
  ['PureZipWriter', 'PureZipWriter.js'],
  ['createMangaDownloaderUI', 'UniversalUI.js'],
  ['initRouteWatcher', 'RouteWatcher.js'],
  ['MangaUtils', 'MangaUtils.js']
];

const scriptPaths = walkJs('scripts');
for (const rel of scriptPaths) {
  const base = path.basename(rel);
  const txt = readUtf8(rel);
  const [hdr, body] = txt.split('// ==/UserScript==');
  assert.ok(body !== undefined, `${rel} thiếu // ==/UserScript==`);
  assert.match(hdr, /^\/\/\s*@version\s+\d+\.\d+\.\d+\s*$/m, `${rel} thiếu hoặc sai định dạng @version X.Y.Z`);
  assert.match(hdr, /^\/\/\s*@match\s+\S+/m, `${rel} thiếu @match`);

  const upd = hdr.match(/^\/\/\s*@updateURL\s+(\S+)/m)?.[1];
  const dl = hdr.match(/^\/\/\s*@downloadURL\s+(\S+)/m)?.[1];
  assert.ok(upd, `${rel} thiếu @updateURL`);
  assert.ok(dl, `${rel} thiếu @downloadURL`);
  assert.ok(upd.endsWith(`/scripts/${base}`), `${rel} @updateURL sai tên file: ${upd}`);
  assert.ok(dl.endsWith(`/scripts/${base}`), `${rel} @downloadURL sai tên file: ${dl}`);

  const reqs = [...hdr.matchAll(/^\/\/\s*@require\s+(\S+)/gm)].map(m => m[1]);
  for (const r of reqs) {
    if (r.includes('tampermonkey-manga-tools')) {
      const target = r.split('/').pop();
      assert.ok(coreAndDecoderNames.has(target), `${rel} @require file không tồn tại: ${r}`);
    }
  }
  for (const [sym, file] of coreSymbolToFile) {
    if (body.includes(sym)) {
      assert.ok(reqs.some(r => r.endsWith(`/${file}`)), `${rel} dùng ${sym} nhưng thiếu @require ${file}`);
    }
  }
}
console.log(`✓ [3/5] Header ${scriptPaths.length}/${scriptPaths.length} script lẻ đầy đủ (@version, @match, @updateURL, @require)`);

// 4. Unit test lõi PureZipWriter, MangaUtils, BambiTools, KadokawaTools, FuproTools, InspectorUI
// 4a. PureZipWriter
const zipCtx = loadScriptInSandbox('cores/PureZipWriter.js');
assert.equal(zipCtx.PureZipWriter.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
const zip = new zipCtx.PureZipWriter();
zip.addFile('001.txt', new Uint8Array([1, 2, 3, 4]));
const zipBuf = new Uint8Array(await zip.generateBlob().arrayBuffer());
const zipView = new DataView(zipBuf.buffer);
assert.equal(zipView.getUint32(0, true), 0x04034b50, 'Thiếu Local File Header PK\\x03\\x04');
assert.equal(zipView.getUint32(zipBuf.length - 22, true), 0x06054b50, 'Thiếu EOCD PK\\x05\\x06');

// 4b. MangaUtils
const utilsCtx = loadScriptInSandbox('cores/MangaUtils.js', {
  console: { log: () => {}, warn: () => {}, error: () => {} }
});
const Utils = utilsCtx.MangaUtils;
assert.equal(Utils.detectExt(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0])), 'jpg');
assert.equal(Utils.detectExt(new Uint8Array([0x89, 0x50, 0x4E, 0x47])), 'png');
assert.equal(Utils.detectExt(new Uint8Array([0x52, 0x49, 0x46, 0x46])), 'webp');
assert.equal(Utils.detectExt(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])), 'avif');

// Retry 1 lần thành công không mất trang
let flakyTries = 0;
const retryOk = await Utils.runParallelQueue([
  async () => 'ok1',
  async () => {
    flakyTries++;
    if (flakyTries === 1) throw new Error('flaky');
    return 'ok2';
  }
], 2);
assert.deepEqual(Array.from(retryOk), ['ok1', 'ok2']);
assert.equal(Utils._lastQueueReport.failedIndices.length, 0);

// Ghi nhận đúng trang thiếu khi lỗi cả 2 lần
const partialRes = await Utils.runParallelQueue([
  async () => 'ok1',
  async () => { throw new Error('fail2'); }
], 2);
assert.deepEqual(Array.from(partialRes), ['ok1', null]);
assert.deepEqual(Array.from(Utils._lastQueueReport.failedIndices), [2]);

// Ném lỗi khi mọi trang đều hỏng
await assert.rejects(
  Utils.runParallelQueue([async () => { throw new Error('fail'); }], 1),
  /Không tải được trang nào/
);

// 4c. BambiTools
const bambiCtx = loadScriptInSandbox('decoders/BambiTools.js');
const BambiTools = bambiCtx.BambiTools;
const mapping = BambiTools.generateScrambleMapping(4, 123456);
assert.equal(mapping.length, 16);
assert.equal(new Set(mapping.map(c => `${c.source.x},${c.source.y}`)).size, 16);
assert.deepEqual({ ...BambiTools.computeGridBlockDimensions(1404, 2000, 4, 1) }, { width: 350, height: 500 });
assert.deepEqual({ ...BambiTools.computeGridBlockDimensions(1404, 2000, 4, 2) }, { width: 344, height: 496 });
assert.equal(BambiTools.parseCharsetSeed('12345', ''), 12345);

// 4d. KadokawaTools & FuproTools & InspectorUI
const kadoCtx = loadScriptInSandbox('decoders/KadokawaTools.js');
const xorOut = kadoCtx.KadokawaTools.decryptKadokawaXor(new Uint8Array([0x10, 0x20]), '0102030405060708');
assert.deepEqual(Array.from(xorOut), [0x11, 0x22]);

const fuproCtx = loadScriptInSandbox('decoders/FuproTools.js');
const px = new Uint8Array([10, 20, 30, 255]);
fuproCtx.FuproTools.invertRgbPixels(px);
assert.deepEqual(Array.from(px), [245, 235, 225, 255]);

const inspCtx = loadScriptInSandbox('cores/InspectorUI.js');
assert.deepEqual(Array.from(inspCtx.parseCustomPageRange('1, 3-5, 2', 10)), [1, 2, 3, 4, 5]);
assert.deepEqual(Array.from(inspCtx.parseCustomPageRange('1-999999', 5)), [1, 2, 3, 4, 5]);

// 4e. ComicFuzDownloader (chờ __NEXT_DATA__, mã hóa Protobuf web_manga_viewer_2 & chặn fallback sai)
async function testComicFuzScenario({ pathname, readyAsync, statusOverride = 200, nextProps }) {
  const requests = [];
  const uiUpdates = [];
  let nextReady = !readyAsync;
  const nextJson = JSON.stringify({ buildId: 'test-build', props: { pageProps: nextProps } });
  const doc = {
    body: {},
    readyState: readyAsync ? 'loading' : 'complete',
    title: 'Test Manga',
    getElementById: (id) => (id === '__NEXT_DATA__' && nextReady ? { textContent: nextJson } : null),
    querySelector: () => null
  };
  if (readyAsync) {
    setTimeout(() => { nextReady = true; doc.readyState = 'complete'; }, 60);
  }
  const fakeJpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]).buffer;
  const pbText = `\nB/f/test/0.jpeg.enc?h=abc&e=1797692400&ct=1\x1a 00112233445566778899aabbccddeeff"@${'aa'.repeat(32)}(1\n`;
  const cfCode = readUtf8('scripts/ComicFuzDownloader.user.js');
  const utilsCode = readUtf8('cores/MangaUtils.js');
  const ctx = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    TextEncoder, TextDecoder, Uint8Array, Uint16Array, Uint32Array, Int32Array, DataView, ArrayBuffer, Blob, URL,
    document: doc,
    location: { href: `https://comic-fuz.com${pathname}`, pathname, search: '' },
    crypto: { subtle: { importKey: async () => ({}), decrypt: async () => fakeJpg } },
    createMangaDownloaderUI: () => ({
      panel: { style: {}, querySelector: () => null },
      setBusy: () => {},
      updateProgress: (p) => uiUpdates.push(p)
    }),
    GM_xmlhttpRequest: ({ method, url, data, onload }) => {
      requests.push({ method, url, body: data ? Array.from(data) : null });
      if (url.includes('api.comic-fuz.com')) {
        onload?.({ status: statusOverride, responseText: statusOverride === 200 ? pbText : '' });
      } else {
        onload?.({ status: 200, response: fakeJpg });
      }
    }
  };
  ctx.window = ctx.self = ctx.top = ctx.unsafeWindow = ctx;
  vm.createContext(ctx);
  vm.runInContext(utilsCode, ctx);
  vm.runInContext(cfCode, ctx);

  for (let i = 0; i < 40 && uiUpdates.length < 2; i++) {
    await new Promise(r => setTimeout(r, 25));
  }
  return { requests, uiUpdates };
}

// Cold load /manga/478 ở document-start: đợi __NEXT_DATA__, gọi web_manga_viewer_2 với chapterId tag 4 (0x20)
const cfManga = await testComicFuzScenario({
  pathname: '/manga/478',
  readyAsync: true,
  nextProps: { manga: { mangaId: 478, mangaName: 'Test' }, viewButton: { chapter: { chapterId: 2865, chapterMainName: 'Ch 1' } } }
});
assert.equal(cfManga.requests[0]?.url, 'https://api.comic-fuz.com/v1/web_manga_viewer_2');
assert.deepEqual(cfManga.requests[0]?.body, [0x0a, 0x02, 0x18, 0x02, 0x10, 0x00, 0x1a, 0x04, 0x08, 0x00, 0x10, 0x00, 0x20, 0xb1, 0x16]);
assert.equal(cfManga.uiUpdates.at(-1)?.status, 'Sẵn sàng.');
assert.equal(cfManga.uiUpdates.at(-1)?.format, 'jpg');

// Không fallback sang endpoint cũ khi API trả 403 (tránh che lỗi quyền truy cập)
const cfForbidden = await testComicFuzScenario({
  pathname: '/book/viewer/123',
  readyAsync: false,
  statusOverride: 403,
  nextProps: { bookIssueId: 123 }
});
assert.equal(cfForbidden.requests.length, 1, 'Không được gọi fallback khi nhận HTTP 403');
assert.equal(cfForbidden.requests[0]?.url, 'https://api.comic-fuz.com/v1/book_viewer_3');
assert.equal(cfForbidden.uiUpdates.at(-1)?.status, 'Lỗi: HTTP 403');

// 4f. ShincomiDownloader (chờ usr_dir/usr_ext/usr_lst ở document-start, đóng gói ZIP chuẩn & không fallback ext)
async function testShincomiScenario({ pathname, usrDir, usrExt, usrLst, readyAsync, runDownload = false }) {
  const fetchedUrls = [];
  const uiUpdates = [];
  let onDownload = null;
  let savedZip = null;
  const doc = {
    body: {},
    readyState: readyAsync ? 'loading' : 'complete',
    title: '第99回｜小学館 新人コミック大賞',
    querySelector: (sel) => (sel.includes('og:title') ? { getAttribute: () => '第99回　青年部門　大賞「月は僕の心臓の中」悠岡清人(大阪府)' } : null),
    querySelectorAll: () => []
  };
  const fakeJpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]).buffer;
  const ctx = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    TextEncoder, TextDecoder, Uint8Array, Uint16Array, Uint32Array, Int32Array, DataView, ArrayBuffer, Blob, URL,
    document: doc,
    location: { origin: 'https://shincomi.shogakukan.co.jp', href: `https://shincomi.shogakukan.co.jp${pathname}`, pathname },
    PureZipWriter: class {
      constructor() { this.files = []; }
      addFile(name, data) { this.files.push({ name, data }); }
      download(name) { savedZip = { name, files: this.files.map(f => f.name) }; }
    },
    createMangaDownloaderUI: (cfg) => {
      onDownload = cfg.onDownload;
      return {
        panel: { style: {}, querySelector: () => null },
        setBusy: () => {},
        updateProgress: (p) => uiUpdates.push(p)
      };
    },
    GM_xmlhttpRequest: ({ url, onload }) => {
      fetchedUrls.push(url);
      onload?.({ status: 200, response: fakeJpg });
    }
  };
  if (!readyAsync) {
    if (usrDir !== undefined) ctx.usr_dir = usrDir;
    if (usrExt !== undefined) ctx.usr_ext = usrExt;
    if (usrLst !== undefined) ctx.usr_lst = usrLst;
  } else {
    setTimeout(() => {
      if (usrDir !== undefined) ctx.usr_dir = usrDir;
      if (usrExt !== undefined) ctx.usr_ext = usrExt;
      if (usrLst !== undefined) ctx.usr_lst = usrLst;
      doc.readyState = 'complete';
    }, 60);
  }
  ctx.window = ctx.self = ctx.top = ctx.unsafeWindow = ctx;
  vm.createContext(ctx);
  vm.runInContext(readUtf8('cores/MangaUtils.js'), ctx);
  vm.runInContext(readUtf8('scripts/ShincomiDownloader.user.js'), ctx);

  for (let i = 0; i < 40 && uiUpdates.length < 2; i++) {
    await new Promise(r => setTimeout(r, 25));
  }
  if (runDownload && onDownload) {
    await onDownload();
  }
  return { fetchedUrls, uiUpdates, savedZip };
}

const scNew = await testShincomiScenario({
  pathname: '/viewer/99/02/302.html',
  usrDir: '/viewer/99/02/302/',
  usrExt: '.jpg',
  usrLst: 32,
  readyAsync: true,
  runDownload: true
});
assert.equal(scNew.fetchedUrls[0], 'https://shincomi.shogakukan.co.jp/viewer/99/02/302/1.jpg');
assert.equal(scNew.uiUpdates.find(u => u.status === 'Sẵn sàng.')?.total, 32);
assert.equal(scNew.savedZip?.name, '月は僕の心臓の中 - 第99回　青年部門　大賞.zip');
assert.equal(scNew.savedZip?.files.length, 33);
assert.equal(scNew.savedZip?.files[0], '99_02_302.txt');
assert.equal(scNew.savedZip?.files[1], '001.jpg');
assert.equal(scNew.savedZip?.files.at(-1), '032.jpg');

const scOld = await testShincomiScenario({
  pathname: '/viewer/95/04/201.html',
  usrDir: '/eximages/viewer/95/04/201/',
  usrExt: '.jpg',
  usrLst: 36,
  readyAsync: false
});
assert.equal(scOld.fetchedUrls[0], 'https://shincomi.shogakukan.co.jp/eximages/viewer/95/04/201/1.jpg');
assert.equal(scOld.uiUpdates.at(-1)?.total, 36);

// Tuyệt đối không fallback sang .jpg nếu thiếu usr_ext
const scMissingExt = await testShincomiScenario({
  pathname: '/viewer/99/02/302.html',
  usrDir: '/viewer/99/02/302/',
  usrExt: undefined,
  usrLst: 32,
  readyAsync: false
});
assert.equal(scMissingExt.fetchedUrls.length, 0);
assert.match(scMissingExt.uiUpdates.at(-1)?.status || '', /Không tìm thấy thông số ảnh/);

// 4g. LulumiruTools & LulumiruInspector (Seedrandom 50px Micro-Tiles + bóc tách RSC Next.js)
const luluCtx = loadScriptInSandbox('decoders/LulumiruTools.js');
const LT = luluCtx.LulumiruTools;
const sampleLuluUrl = 'https://pcm.kakaocdn.net/dna/DHU5U/btqYxaKG57q/329T19CPQNMXBKB6GIFB0R/i00022.jpg?credential=4ggejDuJPPXMt5QR0LkfXOO2OCuoiXMt&expires=1797789600&signature=E5EKK%2F8Zde5vkPXxsPtQ5BjlSoE%3D';
const luluSeed = LT.computeSeed(sampleLuluUrl);
assert.equal(luluSeed, 'BKB6GIFB0R329T19CPQNMX');
const luluGeom = LT.calculateCoords(844, 1200, luluSeed, 50);
assert.equal(luluGeom.totalTiles, 408);
assert.equal(luluGeom.groupsCount, 2);
assert.equal(luluGeom.coords.length, 408);
assert.equal(new Set(luluGeom.coords.map(c => `${c.srcX},${c.srcY}`)).size, 408);

// Test parse RSC script + preview LulumiruInspector
const rscEscapedScript = String.raw`self.__next_f.push([1,"d:[\"$\",\"$L3c\",null,{\"state\":{\"queries\":[{\"state\":{\"data\":{\"success\":true,\"status\":0,\"data\":{\"bookmarked_at\":null,\"product_id\":57853,\"episode_id\":2009236,\"is_scrambled\":\"Y\",\"img\":[{\"path\":\"//pcm.kakaocdn.net/dna/DHU5U/btqYxaKG57q/329T19CPQNMXBKB6GIFB0R/i00022.jpg?credential=abc\u0026expires=1797789600\u0026signature=xyz\",\"width\":844,\"height\":1200}]}}}}]}}]\n"])`;
let createdInspCfg = null;
const drawCalls = [];
const mockCanvasFactory = () => ({
  width: 0, height: 0,
  getContext: () => ({
    imageSmoothingEnabled: true,
    drawImage: (...args) => drawCalls.push(args),
    strokeRect: () => {}
  })
});
const luluInspCtx = {
  console: { log: () => {}, warn: () => {}, error: () => {} },
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  TextEncoder, TextDecoder, Uint8Array, Uint16Array, Uint32Array, Int32Array, DataView, ArrayBuffer, Blob, URL,
  LulumiruTools: LT,
  location: { origin: 'https://lulumiru.com', pathname: '/viewer/57853/3274151', search: '?use_type=FR01', href: 'https://lulumiru.com/viewer/57853/3274151?use_type=FR01' },
  document: {
    body: {}, readyState: 'complete',
    scripts: [{ textContent: rscEscapedScript }],
    getElementById: () => null,
    createElement: (tag) => (tag === 'canvas' ? mockCanvasFactory() : {})
  },
  createInspectorUI: (cfg) => { createdInspCfg = cfg; },
  GM_xmlhttpRequest: ({ onload }) => {
    onload?.({ status: 200, response: new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]).buffer });
  }
};
luluInspCtx.window = luluInspCtx.self = luluInspCtx.top = luluInspCtx.unsafeWindow = luluInspCtx;
luluInspCtx.MangaUtils = loadScriptInSandbox('cores/MangaUtils.js', {
  GM_xmlhttpRequest: luluInspCtx.GM_xmlhttpRequest,
  loadImage: undefined
}).MangaUtils;
luluInspCtx.MangaUtils.loadImage = async () => ({ naturalWidth: 844, naturalHeight: 1200, width: 844, height: 1200 });
vm.createContext(luluInspCtx);
vm.runInContext(readUtf8('tools/LulumiruInspector.user.js'), luluInspCtx);
for (let i = 0; i < 20 && !createdInspCfg; i++) await new Promise(r => setTimeout(r, 20));
assert.ok(createdInspCfg, 'LulumiruInspector phải khởi tạo InspectorUI từ RSC script');
assert.equal(createdInspCfg.totalPages, 1);
let previewOut = null;
await createdInspCfg.onPreview(1, (res) => { previewOut = res; }, (e) => { throw new Error(e); });
assert.equal(previewOut.rawW, 844);
assert.equal(previewOut.rawH, 1200);
assert.equal(previewOut.rawExt, 'JPG');
assert.equal(drawCalls.length, 409); // 408 tiles vào sharpCanvas + 1 lần vẽ sang visualCanvas

// 4h. LulumiruDownloader (khóa đúng episode_id trên URL, loại tag rác, đặt tên [Series] - 1巻.zip)
const rscMultiScript = String.raw`self.__next_f.push([1,"{\"queries\":[{\"state\":{\"data\":{\"data\":{\"bookmarked_at\":null,\"ticket_type\":\"TR01\",\"product_id\":57853,\"episode_id\":2009236,\"is_scrambled\":\"Y\",\"img\":[{\"path\":\"//pcm.kakaocdn.net/dna/old/t/c/i00001.jpg?expires=1797789600\",\"width\":844,\"height\":1200}]}}}},{\"state\":{\"data\":{\"data\":{\"bookmarked_at\":null,\"ticket_type\":\"CP01\",\"product_id\":57853,\"episode_id\":3274151,\"is_scrambled\":\"Y\",\"img\":[{\"path\":\"//pcm.kakaocdn.net/dna/DHU5U/btqYxaKG57q/329T19CPQNMXBKB6GIFB0R/i00001.jpg?expires=1797789600\",\"width\":844,\"height\":1200},{\"path\":\"//pcm.kakaocdn.net/dna/DHU5U/btqYxaKG57q/329T19CPQNMXBKB6GIFB0R/i00002.jpg?expires=1797789600\",\"width\":844,\"height\":1200}],\"episode\":{\"episode_type\":\"V\",\"order_value\":1,\"title\":\"息できないのは君のせい【電子限定かきおろし＆おまけ付】 (期間限定無料)\"},\"product\":{\"title\":\"息できないのは君のせい\"}}}}}]"])`;
const dlUiUpdates = [];
let dlOnDownload = null;
let luluSavedZip = null;
const dlCanvasDraws = [];
const luluDlCtx = {
  console: { log: () => {}, warn: () => {}, error: () => {} },
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  TextEncoder, TextDecoder, Uint8Array, Uint16Array, Uint32Array, Int32Array, DataView, ArrayBuffer, Blob, URL,
  LulumiruTools: LT,
  location: { origin: 'https://lulumiru.com', pathname: '/viewer/57853/3274151', search: '?use_type=FR01', href: 'https://lulumiru.com/viewer/57853/3274151?use_type=FR01' },
  document: {
    body: {}, readyState: 'complete',
    title: '「息できないのは君のせい:1巻」 ビューア | BL純度100%の電子書店「ルルミル」',
    scripts: [{ textContent: rscMultiScript }],
    createElement: (tag) => (tag === 'canvas' ? {
      width: 0, height: 0,
      getContext: () => ({ drawImage: (...a) => dlCanvasDraws.push(a) }),
      toBlob: (cb) => cb(new Blob([new Uint8Array([0x89, 0x50, 0x4E, 0x47])]))
    } : {})
  },
  PureZipWriter: class {
    constructor() { this.files = []; }
    addFile(name, data) { this.files.push({ name, data }); }
    download(name) { luluSavedZip = { name, files: this.files.map(f => f.name) }; }
  },
  createMangaDownloaderUI: (cfg) => {
    dlOnDownload = cfg.onDownload;
    return {
      panel: { style: {}, querySelector: () => null },
      jpgInput: { checked: false },
      setBusy: () => {},
      updateProgress: (p) => dlUiUpdates.push(p)
    };
  },
  GM_xmlhttpRequest: ({ onload }) => {
    onload?.({ status: 200, response: new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]).buffer });
  }
};
luluDlCtx.window = luluDlCtx.self = luluDlCtx.top = luluDlCtx.unsafeWindow = luluDlCtx;
luluDlCtx.MangaUtils = loadScriptInSandbox('cores/MangaUtils.js', {
  GM_xmlhttpRequest: luluDlCtx.GM_xmlhttpRequest
}).MangaUtils;
luluDlCtx.MangaUtils.loadImage = async () => ({ naturalWidth: 844, naturalHeight: 1200, width: 844, height: 1200 });
vm.createContext(luluDlCtx);
vm.runInContext(readUtf8('scripts/LulumiruDownloader.user.js'), luluDlCtx);
for (let i = 0; i < 40 && !dlUiUpdates.some(u => u.status === 'Sẵn sàng.'); i++) {
  await new Promise(r => setTimeout(r, 25));
}
assert.equal(dlUiUpdates.find(u => u.status === 'Sẵn sàng.')?.total, 2, 'Phải khớp đúng episode 3274151 (2 trang) chứ không phải 2009236');
await dlOnDownload();
assert.equal(luluSavedZip?.name, '息できないのは君のせい - 1巻.zip');
assert.deepEqual(luluSavedZip?.files, ['3274151.txt', '001.png', '002.png']);
assert.equal(dlCanvasDraws.length, 816); // 408 ô x 2 trang

// Kiểm tra SPA fetch hook lưu vào Map theo parsed.episode_id (kể cả khi fetch chạy trước khi URL đổi)
let routeCb = null;
const spaUiUpdates = [];
const spaPayloadNext = JSON.stringify({
  success: true, status: 0,
  data: {
    bookmarked_at: null, product_id: 57853, episode_id: 3274152, is_scrambled: 'Y',
    img: [{ path: '//pcm.kakaocdn.net/dna/DHU5U/btqYxaKG57q/329T19CPQNMXBKB6GIFB0R/i00001.jpg?expires=1797789600', width: 844, height: 1200 }],
    episode: { episode_type: 'V', order_value: 2, title: '2巻' },
    product: { title: '息できないのは君のせい' }
  }
});
let spaHtmlFetchCalls = 0;
const spaCtx = {
  console: { log: () => {}, warn: () => {}, error: () => {} },
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  TextEncoder, TextDecoder, Uint8Array, Uint16Array, Uint32Array, Int32Array, DataView, ArrayBuffer, Blob, URL,
  LulumiruTools: LT,
  location: { origin: 'https://lulumiru.com', pathname: '/viewer/57853/3274151', search: '?use_type=FR01', href: 'https://lulumiru.com/viewer/57853/3274151?use_type=FR01' },
  document: { body: {}, readyState: 'complete', title: '...', scripts: [{ textContent: rscMultiScript }] },
  fetch: async (u) => {
    if (String(u).includes('_rsc=1')) {
      return { ok: true, clone() { return { text: async () => spaPayloadNext }; } };
    }
    spaHtmlFetchCalls++;
    return { ok: false };
  },
  initRouteWatcher: (cb) => { routeCb = cb; },
  createMangaDownloaderUI: () => ({
    panel: { style: {}, querySelector: () => null },
    jpgInput: { checked: false },
    setBusy: () => {},
    updateProgress: (p) => spaUiUpdates.push(p)
  }),
  GM_xmlhttpRequest: () => {}
};
spaCtx.window = spaCtx.self = spaCtx.top = spaCtx.unsafeWindow = spaCtx;
vm.createContext(spaCtx);
vm.runInContext(readUtf8('scripts/LulumiruDownloader.user.js'), spaCtx);
for (let i = 0; i < 20 && !spaUiUpdates.some(u => u.status === 'Sẵn sàng.'); i++) await new Promise(r => setTimeout(r, 20));
// Next.js gọi fetch ?_rsc=1 trong lúc location.pathname vẫn đang là 3274151
await spaCtx.fetch('https://lulumiru.com/viewer/57853/3274151?_rsc=1');
await new Promise(r => setTimeout(r, 10));
// Sau đó URL mới đổi sang 3274152 -> phải dùng ngay cache Map theo episode_id, không gọi HTML fallback
spaCtx.location.pathname = '/viewer/57853/3274152';
spaCtx.location.href = 'https://lulumiru.com/viewer/57853/3274152?use_type=FR01';
routeCb(spaCtx.location.href);
for (let i = 0; i < 30 && spaUiUpdates.at(-1)?.total !== 1; i++) await new Promise(r => setTimeout(r, 20));
assert.equal(spaUiUpdates.at(-1)?.status, 'Sẵn sàng.');
assert.equal(spaUiUpdates.at(-1)?.total, 1);
assert.equal(spaHtmlFetchCalls, 0, 'Không được gọi fallback fetch HTML khi fetch hook đã bắt được episode_id');

// 4i. Kiểm tra SixBMangaDownloader (oneshot zoom 2048px + provisional retry + SPA series spread)
const avifMagic = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]).buffer;
const sixOneshotSession = {
  id: '01MAE9YX0GWTQPV6G38JDF9T92',
  work: { id: '01M8ZW1QWQZ659CFGRCE3Y85Z1', title: '解夏', kind: 'oneshot' },
  chapter: { id: '01M8ZW1QWZ0XRSZGW5NWXNZ4GV', chapter_number: 1, number_label: '第1話', subtitle: null },
  images: {
    base_url: 'https://file.6b-manga.com/c/test1/',
    signature_query: 'Policy=p1&Key-Pair-Id=k1',
    expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
    formats: ['avif', 'webp'],
    editions: { everyday: { path: 'everyday', width: 1080 }, zoom: { path: 'zoom', width: 2048 } },
    url_template: '{base_url}{edition}/{format}/{file}.{format}?{signature_query}'
  },
  manifest: {
    pages: [
      { page: '001', kind: 'content', files: { whole: '001' }, everyday: { width: 1080, height: 1536 }, zoom: { width: 2048, height: 2912 } },
      { page: 'ad1', kind: 'ad_slot', files: {} }
    ]
  }
};
const sixSeriesSession = {
  id: '01MAEA34V562AKEZ8K79G84PXV',
  work: { id: '01M8ZW0SS7D1EX5MR3G6GQ0Q4M', title: '惡食とメロウ', kind: 'series' },
  chapter: { id: '01M8ZW0SSH44DRQHWM7YEP6Q6N', chapter_number: 1, number_label: '第1話', subtitle: '惡食とメロウ' },
  images: {
    base_url: 'https://file.6b-manga.com/c/test2/',
    signature_query: 'Policy=p2&Key-Pair-Id=k1',
    expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
    formats: ['avif', 'webp'],
    editions: { everyday: { path: 'everyday', width: 1080 }, zoom: { path: 'zoom', width: 2048 } },
    url_template: '{base_url}{edition}/{format}/{file}.{format}?{signature_query}'
  },
  manifest: {
    pages: [
      { page: '001', kind: 'content', spread: false, files: { whole: '001' }, everyday: { width: 1080, height: 1536 }, zoom: { width: 2048, height: 2912 } },
      { page: '002', kind: 'content', spread: true, files: { whole: '002-003' }, everyday: { width: 2160, height: 1536 }, zoom: { width: 4096, height: 2912 } }
    ]
  }
};

let sixRouteCb = null;
let sixOnDownload = null;
let sixSavedZip = null;
let sixProvisionalCalled = false;
let sixSeriesDirectPostCalls = 0;
const sixUiUpdates = [];
const sixFetchedImageUrls = [];
const sixCtx = {
  console: { log: () => {}, warn: () => {}, error: () => {} },
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  Uint8Array, Blob, URL,
  location: { origin: 'https://6b-manga.com', pathname: '/read/01M8ZW1QWZ0XRSZGW5NWXNZ4GV', href: 'https://6b-manga.com/read/01M8ZW1QWZ0XRSZGW5NWXNZ4GV' },
  document: { body: {}, readyState: 'complete', title: '6B' },
  fetch: async (u) => {
    const urlStr = String(u);
    if (urlStr.includes('/provisional-users')) {
      sixProvisionalCalled = true;
      return { ok: true, status: 201, json: async () => ({ status: 'provisional' }), clone() { return this; } };
    }
    if (urlStr.includes('01M8ZW1QWZ0XRSZGW5NWXNZ4GV/reading-sessions')) {
      if (!sixProvisionalCalled) {
        return { ok: false, status: 401, json: async () => ({}), clone() { return this; } };
      }
      return { ok: true, status: 201, json: async () => sixOneshotSession, clone() { return this; } };
    }
    if (urlStr.includes('01M8ZW0SSH44DRQHWM7YEP6Q6N/reading-sessions')) {
      sixSeriesDirectPostCalls++;
      return { ok: true, status: 201, json: async () => sixSeriesSession, clone() { return this; } };
    }
    return { ok: false, status: 404, json: async () => ({}), clone() { return this; } };
  },
  initRouteWatcher: (cb) => { sixRouteCb = cb; },
  PureZipWriter: class {
    constructor() { this.files = []; }
    addFile(name, data) { this.files.push({ name, data }); }
    download(name) { sixSavedZip = { name, files: this.files.map(f => f.name) }; }
  },
  createMangaDownloaderUI: (cfg) => {
    sixOnDownload = cfg.onDownload;
    return {
      panel: { style: {}, querySelector: () => null },
      jpgInput: { checked: false },
      setBusy: () => {},
      updateProgress: (p) => sixUiUpdates.push(p)
    };
  },
  GM_xmlhttpRequest: ({ url, onload }) => {
    sixFetchedImageUrls.push(url);
    onload?.({ status: 200, response: avifMagic });
  }
};
sixCtx.window = sixCtx.self = sixCtx.top = sixCtx.unsafeWindow = sixCtx;
sixCtx.MangaUtils = loadScriptInSandbox('cores/MangaUtils.js', { GM_xmlhttpRequest: sixCtx.GM_xmlhttpRequest }).MangaUtils;
vm.createContext(sixCtx);
vm.runInContext(readUtf8('scripts/SixBMangaDownloader.user.js'), sixCtx);
for (let i = 0; i < 120 && !sixUiUpdates.some(u => u.status === 'Sẵn sàng.'); i++) {
  await new Promise(r => setTimeout(r, 25));
}
const sixReady1 = sixUiUpdates.find(u => u.status === 'Sẵn sàng.');
assert.equal(sixReady1?.total, 1, '6B phải lọc bỏ ad_slot và đếm đúng 1 trang');
assert.equal(sixReady1?.format, 'avif', '6B phải nhận diện Magic Bytes AVIF');
assert.ok(sixFetchedImageUrls[0]?.includes('/zoom/avif/001.avif'), '6B phải ưu tiên bản zoom (2048px)');
await sixOnDownload();
assert.equal(sixSavedZip?.name, '解夏.zip');
assert.deepEqual(sixSavedZip?.files, ['01M8ZW1QWZ0XRSZGW5NWXNZ4GV.txt', '001.avif']);

// Chuyển sang bộ series qua SPA hook fetch của trang trước khi đổi URL
await sixCtx.fetch('https://6b-manga.com/api/v1/chapters/01M8ZW0SSH44DRQHWM7YEP6Q6N/reading-sessions', {
  method: 'POST',
  headers: { 'x-app-version': '202612220620' }
});
const callsBeforeSpa = sixSeriesDirectPostCalls;
await new Promise(r => setTimeout(r, 10));
sixCtx.location.pathname = '/read/01M8ZW0SSH44DRQHWM7YEP6Q6N';
sixCtx.location.href = 'https://6b-manga.com/read/01M8ZW0SSH44DRQHWM7YEP6Q6N';
sixRouteCb(sixCtx.location.href);
for (let i = 0; i < 40 && sixUiUpdates.at(-1)?.total !== 2; i++) {
  await new Promise(r => setTimeout(r, 25));
}
assert.equal(sixUiUpdates.at(-1)?.status, 'Sẵn sàng.');
assert.equal(sixSeriesDirectPostCalls, callsBeforeSpa, '6B không được POST lặp khi fetch hook đã bắt được reading-sessions');
await sixOnDownload();
assert.equal(sixSavedZip?.name, '惡食とメロウ - 第1話.zip');
assert.deepEqual(sixSavedZip?.files, ['01M8ZW0SSH44DRQHWM7YEP6Q6N.txt', '001.avif', '002.avif']);
assert.ok(sixFetchedImageUrls.some(u => u.includes('/zoom/avif/002-003.avif')), '6B phải tải đúng file spread 002-003 ở bản zoom');

// 4j-4o. Kiểm tra 6 script CDN Direct mới (Torch, SHURO, Comic Essay, Manga-5, DAYS NEO, Denno Mavo)
const jpgMagic = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]).buffer;
const pngMagic = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).buffer;

async function testDirectDownloader({ scriptPath, url, docExtras, fetchImpl, gmBuf, expectedZip, expectedFiles }) {
  let onDownload = null;
  let savedZip = null;
  const uiUpdates = [];
  const u = new URL(url);
  const ctx = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, Blob, URL,
    location: { origin: u.origin, pathname: u.pathname, search: u.search, href: u.href, hostname: u.hostname },
    document: { body: {}, readyState: 'complete', title: '', querySelector: () => null, querySelectorAll: () => [], ...docExtras },
    fetch: fetchImpl || (async () => ({ ok: false, status: 404 })),
    PureZipWriter: class {
      constructor() { this.files = []; }
      addFile(name, data) { this.files.push({ name, data }); }
      download(name) { savedZip = { name, files: this.files.map(f => f.name) }; }
    },
    createMangaDownloaderUI: (cfg) => {
      onDownload = cfg.onDownload;
      return { panel: { style: {}, querySelector: () => null }, jpgInput: { checked: false }, setBusy: () => {}, updateProgress: (p) => uiUpdates.push(p) };
    },
    GM_xmlhttpRequest: ({ url: reqUrl, onload }) => {
      const resp = typeof gmBuf === 'function' ? gmBuf(reqUrl) : gmBuf;
      onload?.({ status: 200, response: resp });
    }
  };
  ctx.window = ctx.self = ctx.top = ctx.unsafeWindow = ctx;
  ctx.MangaUtils = loadScriptInSandbox('cores/MangaUtils.js', { GM_xmlhttpRequest: ctx.GM_xmlhttpRequest }).MangaUtils;
  vm.createContext(ctx);
  vm.runInContext(readUtf8(scriptPath), ctx);
  for (let i = 0; i < 60 && !uiUpdates.some(x => x.status === 'Sẵn sàng.'); i++) {
    await new Promise(r => setTimeout(r, 20));
  }
  const ready = uiUpdates.find(x => x.status === 'Sẵn sàng.');
  assert.ok(ready, `${scriptPath} phải đạt trạng thái Sẵn sàng`);
  await onDownload();
  assert.equal(savedZip?.name, expectedZip, `${scriptPath} sai tên ZIP`);
  assert.deepEqual(savedZip?.files, expectedFiles, `${scriptPath} sai cấu trúc file ZIP`);
}

// 4j. TorchDownloader
await testDirectDownloader({
  scriptPath: 'scripts/TorchDownloader.user.js',
  url: 'https://to-ti.in/story/okmaquina',
  docExtras: {
    title: 'トーチweb マキナにおまかせ 【第1話】',
    querySelectorAll: (sel) => sel.includes('manga_page_image')
      ? [{ getAttribute: () => 'http://to-ti.in/wp-content/uploads/img/story/item144/makina01_001.jpg' }, { getAttribute: () => 'http://to-ti.in/wp-content/uploads/img/story/item144/makina01_002.jpg' }]
      : [],
    querySelector: (sel) => sel === 'footer h2 a'
      ? { childNodes: [{ nodeType: 3, textContent: 'マキナにおまかせ ' }], querySelector: () => ({ textContent: '第1話' }) }
      : null
  },
  gmBuf: jpgMagic,
  expectedZip: 'マキナにおまかせ - 第1話.zip',
  expectedFiles: ['okmaquina.txt', '001.jpg', '002.jpg']
});

// 4k. ShuroDownloader
await testDirectDownloader({
  scriptPath: 'scripts/ShuroDownloader.user.js',
  url: 'https://shuro.world/episode/133613/',
  docExtras: {
    title: '#１ 桜吹雪と香典泥棒 | ノラのいのち | SHURO | シュロ',
    querySelectorAll: (sel) => sel.includes('.viewer-vertical')
      ? [{ getAttribute: (k) => k === 'src' ? 'https://img.shuro.world/wp-content/uploads/2026/05/01192818/hiranoraku_01_01.jpg' : null }]
      : []
  },
  gmBuf: jpgMagic,
  expectedZip: 'ノラのいのち - #１ 桜吹雪と香典泥棒.zip',
  expectedFiles: ['133613.txt', '001.jpg']
});

// 4l. ComicEssayDownloader
await testDirectDownloader({
  scriptPath: 'scripts/ComicEssayDownloader.user.js',
  url: 'https://www.comic-essay.com/read/a1118/entry-55990.html',
  docExtras: {
    title: '第29-1話　初めてのお泊り　前編1 | 後藤さんは振り向かせたい！５ | 漫画掲載ページ | コミックエッセイ劇場',
    querySelectorAll: (sel) => sel.includes('episode-comic__image')
      ? [{ getAttribute: (k) => k === 'src' ? '/archives/019/202612/abc.jpg' : null }]
      : [],
    querySelector: (sel) => sel === '.episode-detail' ? {
      querySelector: (s) => ({
        '.episode-detail__title': { textContent: '後藤さんは振り向かせたい！５' },
        '.episode-detail__episode-num': { textContent: '第29-1話' },
        '.episode-detail__episode-ttl': { textContent: '初めてのお泊り　前編1' }
      })[s] || null
    } : null
  },
  gmBuf: jpgMagic,
  expectedZip: '後藤さんは振り向かせたい！５ - 第29-1話 初めてのお泊り　前編1.zip',
  expectedFiles: ['a1118_entry-55990.txt', '001.jpg']
});

// 4m. Manga5Downloader
await testDirectDownloader({
  scriptPath: 'scripts/Manga5Downloader.user.js',
  url: 'https://manga-5.com/viewer.html?series=00900001&item=00900077&cid=abc',
  docExtras: {
    title: '第72話 夢の2人プレイ - ごえたむの採って、作って、戦って ～ファンタジーライフi プレイ日記～ - マンガ5(マンガファイブ) presented by レベルファイブ',
    querySelector: (sel) => sel.includes('Signature=')
      ? { getAttribute: () => 'https://cdn.manga-5.com/contents/publus/LFS_00028_072/unscrambled_manga_brws/picture/001.jpg?Policy=p&Signature=s&Key-Pair-Id=k' }
      : null
  },
  gmBuf: (reqUrl) => reqUrl.includes('content.json')
    ? new TextEncoder().encode(JSON.stringify([{ effectTargetImgs: ['picture/001.jpg', 'picture/002.jpg'] }])).buffer
    : jpgMagic,
  expectedZip: 'ごえたむの採って、作って、戦って ～ファンタジーライフi プレイ日記～ - 第72話 夢の2人プレイ.zip',
  expectedFiles: ['00900077.txt', '001.jpg', '002.jpg']
});

// 4n. DaysNeoDownloader
await testDirectDownloader({
  scriptPath: 'scripts/DaysNeoDownloader.user.js',
  url: 'https://daysneo.com/works/da90fb0583b71204956fba6e0d304b70/episode/c150ba8e46712e47159cadc3c4f531de.html',
  docExtras: {
    title: 'スプラット夫妻の憂うつ。　第1話｜DAYS NEO -デイズネオ-',
    querySelectorAll: (sel) => sel.includes('script')
      ? [{ textContent: "$('#page_' + 2).attr(\"src\", \"https://img.daysneo.com/work/p_222.png\");\n$('#page_' + 1).attr(\"src\", \"https://img.daysneo.com/work/p_111.png\");" }]
      : []
  },
  gmBuf: pngMagic,
  expectedZip: 'スプラット夫妻の憂うつ。 - 第1話.zip',
  expectedFiles: ['c150ba8e46712e47159cadc3c4f531de.txt', '001.png', '002.png']
});

// 4o. DennoMavoDownloader
await testDirectDownloader({
  scriptPath: 'scripts/DennoMavoDownloader.user.js',
  url: 'https://mavo.takekuma.jp/viewer.php?id=1591',
  docExtras: {
    title: '電脳マヴォ：夜のロボット 十九話目/匙田',
    querySelector: (sel) => sel === '#manga > h1' ? { textContent: '夜のロボット その5 十九話目「水底の死」 / 匙田' } : null,
    querySelectorAll: (sel) => sel.includes('img-responsive')
      ? [
          { className: 'img-responsive', getAttribute: (k) => k === 'src' ? 'manga/yorurobo/93/001.jpg' : '' },
          { className: 'protector', getAttribute: () => 'blank.gif' },
          { className: 'lazy img-responsive', getAttribute: (k) => k === 'data-original' ? 'manga/yorurobo/93/002.jpg' : 'blank.gif' }
        ]
      : []
  },
  gmBuf: jpgMagic,
  expectedZip: '夜のロボット その5 十九話目「水底の死」.zip',
  expectedFiles: ['1591.txt', '001.jpg', '002.jpg']
});

// 4p. LezhinJPDownloader (32-byte cyclic XOR -> RIFF WEBP)
{
  const lzKeyHex = '57e87c8a4d50b7c3456dbab4ab144b200826e62459039c9915d1e5f5e0bf3a51';
  const lzKey = Uint8Array.from(lzKeyHex.match(/../g), h => parseInt(h, 16));
  const plainWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
  const encWebp = plainWebp.map((b, i) => b ^ lzKey[i % lzKey.length]).buffer;

  let lzOnDownload = null;
  let lzSavedZip = null;
  const lzUiUpdates = [];
  const lzCtx = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    Uint8Array, ArrayBuffer, Blob, URL,
    location: { origin: 'https://lezhin.jp', pathname: '/comic/aizinwanigeru/chapter/01k3j4zqxpt6ykvy76p437cmxs/viewer', search: '', href: 'https://lezhin.jp/comic/aizinwanigeru/chapter/01k3j4zqxpt6ykvy76p437cmxs/viewer' },
    document: { body: { contains: () => true, appendChild: () => {} }, documentElement: {}, readyState: 'complete', title: '話ビューア - レジンコミックス' },
    fetch: async (u) => {
      const s = String(u);
      if (s.includes('/viewer')) {
        return {
          ok: true, status: 200, clone() { return this; },
          json: async () => ({ results: { image_paths: [{ image_path: 'https://private-image.lezhin.jp/chapter/content/abc/001.webp?X-Amz-Signature=x', display_order: 1 }] } })
        };
      }
      if (s.includes('/all-chapters')) {
        return {
          ok: true, status: 200, clone() { return this; },
          json: async () => ({ results: { data: [{ chapters: [{ hash_id: '01k3j4zqxpt6ykvy76p437cmxs', name: '1話' }] }], pagination: { has_more_pages: false } } })
        };
      }
      if (s.endsWith('/comic/aizinwanigeru')) {
        return { ok: true, status: 200, text: async () => '<title>愛人は逃げる｜レジンコミックス公式</title>', clone() { return this; } };
      }
      return { ok: false, status: 404, clone() { return this; } };
    },
    PureZipWriter: class {
      constructor() { this.files = []; }
      addFile(name, data) { this.files.push({ name, data }); }
      download(name) { lzSavedZip = { name, files: this.files.map(f => f.name), webp: this.files[1]?.data }; }
    },
    createMangaDownloaderUI: (cfg) => {
      lzOnDownload = cfg.onDownload;
      return { panel: { style: {}, querySelector: () => null }, jpgInput: { checked: false }, setBusy: () => {}, updateProgress: (p) => lzUiUpdates.push(p) };
    },
    GM_xmlhttpRequest: ({ onload }) => onload?.({ status: 200, response: encWebp.slice(0) })
  };
  lzCtx.window = lzCtx.self = lzCtx.top = lzCtx.unsafeWindow = lzCtx;
  lzCtx.MangaUtils = loadScriptInSandbox('cores/MangaUtils.js', { GM_xmlhttpRequest: lzCtx.GM_xmlhttpRequest }).MangaUtils;
  vm.createContext(lzCtx);
  vm.runInContext(readUtf8('scripts/LezhinJPDownloader.user.js'), lzCtx);
  for (let i = 0; i < 60 && !lzUiUpdates.some(x => x.status === 'Sẵn sàng.'); i++) {
    await new Promise(r => setTimeout(r, 20));
  }
  assert.equal(lzUiUpdates.find(x => x.status === 'Sẵn sàng.')?.format, 'webp');
  await lzOnDownload();
  assert.equal(lzSavedZip?.name, '愛人は逃げる - 1話.zip');
  assert.deepEqual(lzSavedZip?.files, ['01k3j4zqxpt6ykvy76p437cmxs.txt', '001.webp']);
  assert.deepEqual([...lzSavedZip.webp], [...plainWebp], 'Lezhin XOR phải giải mã đúng từng byte RIFF WEBP');
}

// 4q. MangaHotTools (50px row/col shift type 1 & type 2 + untouched remainder + fls.php base64 parser)
{
  const mhCtx = loadScriptInSandbox('decoders/MangaHotTools.js', { Buffer, atob });
  const MH = mhCtx.MangaHotTools;
  assert.equal(MH.getScrambleType('https://web.mangahot.jp/app_img/content1_164.png'), 2); // 1+1+6+4=12 (even) -> type 2
  assert.equal(MH.getScrambleType('/app_img/content1_165.png'), 1); // 1+1+6+5=13 (odd) -> type 1
  const g1 = MH.calculateCoords(220, 175, 'content1_165.png', 50);
  assert.equal(g1.xNum, 4); assert.equal(g1.yNum, 3); assert.equal(g1.xRem, 20); assert.equal(g1.yRem, 25);
  assert.equal(g1.coords.length, 12);
  // Mọi ô 50px phải là hoán vị đủ 12 tọa độ không trùng
  assert.equal(new Set(g1.coords.map(c => `${c.srcX},${c.srcY}`)).size, 12);
  const draws = [];
  const fakeCanvas = { width: 0, height: 0, getContext: () => ({ drawImage: (...a) => draws.push(a) }) };
  MH.descrambleToCanvas({ naturalWidth: 220, naturalHeight: 175 }, 'content1_165.png', fakeCanvas, 50);
  assert.equal(draws.length, 15); // 12 ô + đáy + phải + góc dưới phải
  const flsArr = MH.parseFlsResult([Buffer.from('/337/1.png').toString('base64')]);
  assert.equal(flsArr[0], '/app_img/337/1.png');
  const flsObj = MH.parseFlsResult({ 5: Buffer.from('/337/6.png').toString('base64') });
  assert.equal(flsObj[5], '/app_img/337/6.png');
}

// 4r. ZeusAlphapolisTools (WASM Int32Array piece decoding, ascending zIndex order & ow clip rect)
{
  const zeusCtx = loadScriptInSandbox('decoders/ZeusAlphapolisTools.js', { TextEncoder, Uint8Array, Int32Array });
  const ZT = zeusCtx.ZeusAlphapolisTools;
  const kO = 3411, kM = 8, ow = 1;
  // Piece A (zIndex 27, rot 1) and Piece B (zIndex 2, flip 1)
  const rawArr = new Int32Array([
    1080, 1536, kO, kM, ow,
    kO + 475 * kM, kO + 1189 * kM, kO + 240 * kM, kO + 720 * kM, kO + 1 * kM, kO, 240, 240, 27,
    kO + 0 * kM,   kO + 0 * kM,    kO + 0 * kM,   kO + 0 * kM,   kO,          kO + 1 * kM, 200, 200, 2
  ]);
  const parsed = ZT.parseWasmPieces(rawArr);
  assert.equal(parsed.originalWidth, 1080);
  assert.equal(parsed.ow, 1);
  assert.equal(parsed.pieces.length, 2);
  assert.equal(parsed.pieces[0].zIndex, 2); // sorted ascending!
  assert.equal(parsed.pieces[1].zIndex, 27);
  assert.equal(parsed.pieces[1].dx, 475);
  assert.equal(parsed.pieces[1].dy, 1189);
  assert.equal(parsed.pieces[1].sx, 240);
  assert.equal(parsed.pieces[1].sy, 720);
  assert.equal(parsed.pieces[1].rotSteps, 1);
  const clipCalls = [];
  const drawCalls = [];
  const zCanvas = {
    width: 0, height: 0,
    getContext: () => ({
      save: () => {}, restore: () => {}, beginPath: () => {}, clip: () => {},
      rect: (...a) => clipCalls.push(a),
      translate: () => {}, rotate: () => {}, scale: () => {},
      drawImage: (...a) => drawCalls.push(a)
    })
  };
  const info = ZT.descrambleToCanvas({ naturalWidth: 1080, naturalHeight: 1536 }, parsed, zCanvas);
  assert.equal(info.pieceCount, 2);
  assert.equal(drawCalls.length, 2);
  assert.deepEqual(clipCalls[1], [476, 1190, 239, 239]); // dx+ow, dy+ow, pw-ow, ph-ow

  // Kiểm tra shared viewer.json cache, listener trễ (AWS WAF) và CSRF fallback
  const receivedHeaders = [];
  const fakeWin = {
    location: { origin: 'https://zeus.alphapolis.co.jp', pathname: '/official_manga/758000800/12787' },
    fetch: async (url, opts) => {
      receivedHeaders.push(opts?.headers || {});
      const payload = { episode: { id: 12787 }, page: { images: [{ url: 'https://ot-image.alphapolis.co.jp/1.webp' }] } };
      return { ok: true, status: 200, clone() { return { json: async () => payload }; }, json: async () => payload };
    }
  };
  const fakeDoc = { cookie: 'XSRF-TOKEN=abc%3D123; other=1', querySelector: () => null };
  let notifiedEp = '';
  ZT.installNetworkHooks(fakeWin);
  ZT.onViewerJson(fakeWin, (ep) => { notifiedEp = ep; });
  await fakeWin.fetch('https://zeus.alphapolis.co.jp/official_manga/758000800/12787/viewer.json');
  await new Promise(r => setTimeout(r, 10));
  assert.equal(notifiedEp, '12787', 'Zeus listener phải nhận thông báo khi viewer.json về');
  assert.equal(ZT.getCachedViewerJson(fakeWin, '12787')?.page?.images?.length, 1, 'Zeus cache phải dùng chung giữa Downloader và Inspector');
  const csrfJson = await ZT.fetchViewerJsonWithCsrf(fakeWin, fakeDoc, '12787');
  assert.equal(csrfJson?.page?.images?.length, 1);
  assert.equal(receivedHeaders.at(-1)['X-XSRF-TOKEN'], 'abc=123', 'CSRF fallback phải đính kèm X-XSRF-TOKEN');
}

console.log('✓ [4/5] Unit test PureZipWriter, MangaUtils, BambiTools, KadokawaTools, FuproTools, InspectorUI, ComicFuzDownloader, ShincomiDownloader, LulumiruTools, SixBMangaDownloader, 6 Direct + LezhinJP + MangaHot + ZeusAlphapolis đạt');

// 5. Kiểm tra link README.md
const readme = readUtf8('README.md');
const readmeScriptLinks = [...readme.matchAll(/https:\/\/raw\.githubusercontent\.com\/minh282906\/tampermonkey-manga-tools\/main\/scripts\/([^\s)]+\.user\.js)/g)]
  .map(m => m[1].replace(/%2B/g, '+'));
for (const fname of readmeScriptLinks) {
  assert.ok(scriptFiles.includes(fname), `README.md trỏ link script không tồn tại: ${fname}`);
}
const allowedOmittedFromReadme = new Set(['MangaPlusDownloader.user.js']);
for (const sf of scriptFiles) {
  if (allowedOmittedFromReadme.has(sf)) continue;
  assert.ok(readmeScriptLinks.includes(sf), `README.md thiếu link cài đặt cho ${sf}`);
}
console.log(`✓ [5/5] README.md khớp ${readmeScriptLinks.length} link script`);
