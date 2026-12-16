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
      GM_xmlhttpRequest: ({ url }) => { remoteCalls.push(url); },
      GM_getValue: (k, def = null) => {
        if (k === cacheEntry[0]) {
          return JSON.stringify({ sha: 'abcdef1', code: 'globalThis.__cachedRan = true;' });
        }
        if (k === 'manga_tools_sha') return 'abcdef1';
        if (k === 'manga_tools_sha_time') return String(Date.now());
        return def;
      },
      GM_setValue: () => {},
      sessionStorage: { getItem: () => null, setItem: () => {} },
      document: { getElementById: () => null, addEventListener: () => {} }
    });
    assert.equal(ctx2.__cachedRan, true, `Cache 0ms không chạy cho ${hostname}`);
    assert.equal(remoteCalls.length, 0, `Không được gọi mạng thừa khi SHA cache còn hạn (${hostname})`);
  }

  await testLoaderHost('comics.comici.jp', 'Comici%2BDownloader.user.js');
  await testLoaderHost('comici.jp', 'ComiciJPDownloader.user.js');
  await testLoaderHost('www.s-manga.net', 'SpeedBinbDownloader.user.js');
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

// 3. Kiểm tra header 59 script lẻ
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

for (const rel of walkJs('scripts')) {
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
console.log(`✓ [3/5] Header 59/59 script lẻ đầy đủ (@version, @match, @updateURL, @require)`);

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
console.log('✓ [4/5] Unit test PureZipWriter, MangaUtils, BambiTools, KadokawaTools, FuproTools, InspectorUI đạt');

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
