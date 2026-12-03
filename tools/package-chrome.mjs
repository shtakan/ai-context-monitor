#!/usr/bin/env node
/**
 * tools/package-chrome.mjs — локальный Chrome/Edge ZIP из `dist/`.
 *
 * Раньше ZIP собирался только в `.github/workflows/release.yml` шелл-конвейером
 * (git ls-files | grep | xargs zip + оверлей dist/). Здесь тот же артефакт
 * собирается локально и воспроизводимо:
 *   - источник — `dist/` (build:prod кладёт туда manifest, бандлы, HTML,
 *     _locales, icons, docs, privacy, parser);
 *   - `*.map` исключаются (релизный build:prod их и не создаёт);
 *   - `LICENSE` добавляется из корня;
 *   - фиксированный timestamp → повторная сборка байт-в-байт.
 *
 * Запуск:
 *   npm run build:prod
 *   node tools/package-chrome.mjs
 *   node tools/package-chrome.mjs --root . --dist dist --out ai-context-monitor-v2.4.4.zip
 *   --json — машинный результат; --no-license — без LICENSE (для тестов).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ===== минимальный ZIP writer (deflate, UTF-8, fixed timestamp) =============
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** 1980-01-01 00:00:00 — минимальная валидная DOS-дата, фиксирует байты. */
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xFFFF, 0); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; }

/**
 * @param {Array<{name: string, data: Buffer}>} entries
 * @returns {Buffer}
 */
export function createZip(entries) {
  const sorted = entries.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of sorted) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32(data);
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(8), u16(DOS_TIME), u16(DOS_DATE),
      u32(crc), u32(compressed.length), u32(data.length), u16(name.length), u16(0),
      name, compressed
    ]);
    locals.push(local);
    centrals.push(Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(8), u16(DOS_TIME), u16(DOS_DATE),
      u32(crc), u32(compressed.length), u32(data.length), u16(name.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), name
    ]));
    offset += local.length;
  }
  const central = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(sorted.length), u16(sorted.length),
    u32(central.length), u32(offset), u16(0)
  ]);
  return Buffer.concat(locals.concat([central, eocd]));
}

/** Читает ZIP, собранный createZip (только центральный каталог). Для тестов. */
export function readZipEntries(zip) {
  const out = [];
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('ZIP: нет EOCD');
  const count = zip.readUInt16LE(eocd + 10);
  let ptr = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(ptr) !== 0x02014b50) throw new Error('ZIP: битый central directory');
    const method = zip.readUInt16LE(ptr + 10);
    const compSize = zip.readUInt32LE(ptr + 20);
    const nameLen = zip.readUInt16LE(ptr + 28);
    const extraLen = zip.readUInt16LE(ptr + 30);
    const commentLen = zip.readUInt16LE(ptr + 32);
    const localOffset = zip.readUInt32LE(ptr + 42);
    const name = zip.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = zip.slice(dataStart, dataStart + compSize);
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    out.push({ name, data });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// ===== сборка пакета ========================================================
function walkFiles(dir, base, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) { walkFiles(abs, base, out); continue; }
    if (!entry.isFile()) continue;
    out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
}

/**
 * Дерево каталога → ZIP-entries: без `*.map`, с LICENSE из корня репозитория.
 * Общий строитель для Chrome (`dist/`) и Firefox (`dist-firefox/`): различается
 * только проверка manifest — она остаётся в `buildEntries` / `package-firefox`.
 * @returns {{entries: Array<{name: string, data: Buffer}>, skippedMaps: number}}
 */
export function buildTreeEntries(root, dir, options) {
  const opts = options || {};
  const files = [];
  walkFiles(dir, dir, files);
  const entries = [];
  let skippedMaps = 0;
  for (const rel of files) {
    if (/\.map$/.test(rel)) { skippedMaps++; continue; }
    entries.push({ name: rel, data: fs.readFileSync(path.join(dir, rel)) });
  }
  if (opts.license !== false) {
    const license = path.join(root, 'LICENSE');
    if (fs.existsSync(license)) entries.push({ name: 'LICENSE', data: fs.readFileSync(license) });
  }
  return { entries, skippedMaps };
}

/**
 * @returns {{entries: Array<{name: string, data: Buffer}>, version: string, skippedMaps: number}}
 */
export function buildEntries(root, distDir, options) {
  const opts = options || {};
  const dist = distDir || path.join(root, 'dist');
  const manifestPath = path.join(dist, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('нет ' + manifestPath + ' — сначала npm run build:prod');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sw = manifest.background && manifest.background.service_worker;
  if (sw !== 'background.js') {
    throw new Error('manifest.background.service_worker != background.js — в dist лежит не rewired-манифест');
  }
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) {
    throw new Error('manifest.version не x.y.z: ' + manifest.version);
  }
  const tree = buildTreeEntries(root, dist, { license: opts.license });
  return { entries: tree.entries, version: manifest.version, skippedMaps: tree.skippedMaps };
}

function parseArgs(argv) {
  const args = { root: DEFAULT_ROOT, dist: '', out: '', json: false, license: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') { args.root = path.resolve(argv[++i]); continue; }
    if (a.startsWith('--root=')) { args.root = path.resolve(a.slice(7)); continue; }
    if (a === '--dist') { args.dist = path.resolve(argv[++i]); continue; }
    if (a === '--out') { args.out = path.resolve(argv[++i]); continue; }
    if (a === '--json') { args.json = true; continue; }
    if (a === '--no-license') { args.license = false; continue; }
    if (a.startsWith('--')) throw new Error('неизвестный аргумент: ' + a);
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const built = buildEntries(args.root, args.dist || path.join(args.root, 'dist'), { license: args.license });
    const zip = createZip(built.entries);
    const out = args.out || path.join(args.root, 'ai-context-monitor-v' + built.version + '.zip');
    fs.writeFileSync(out, zip);
    const result = {
      out,
      bytes: zip.length,
      entries: built.entries.length,
      version: built.version,
      skippedMaps: built.skippedMaps,
      js: built.entries.filter((e) => /\.js$/.test(e.name)).length
    };
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else console.log('package-chrome: ' + path.basename(out) + ' — ' + result.entries +
      ' entries, ' + result.js + ' .js, ' + result.bytes + ' bytes');
  } catch (e) {
    console.error('package-chrome: ' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
}
