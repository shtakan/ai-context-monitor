#!/usr/bin/env node
/**
 * tools/package-firefox.mjs — Firefox ZIP из `dist-firefox/` (P2-4b).
 *
 * До P2-4b пакет собирался вручную: `Compress-Archive dist-firefox/* ...`.
 * Здесь тот же детерминированный ZIP-writer, что у Chrome (`tools/package-chrome.mjs`):
 * фиксированный timestamp, `*.map` исключены, LICENSE добавляется из корня.
 *
 * Проверка границы: manifest обязан содержать `background.scripts` — это
 * Firefox-fallback, а не Chrome-манифест с `service_worker` (перепутать каталоги
 * иначе можно молча).
 *
 * Запуск:
 *   node tools/package-firefox.mjs
 *   node tools/package-firefox.mjs --dist dist-firefox --out ai-context-monitor-firefox-v2.4.4.zip
 *   --json — машинный результат; --no-license — без LICENSE.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip, buildTreeEntries } from './package-chrome.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

export function buildFirefoxEntries(root, distDir, options) {
  const dist = distDir || path.join(root, 'dist-firefox');
  const manifestPath = path.join(dist, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('нет ' + manifestPath + ' — сначала npm run build (dist-firefox)');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const bg = manifest.background || {};
  if (!Array.isArray(bg.scripts) || bg.scripts.length === 0) {
    throw new Error('manifest.background.scripts пуст — это не Firefox-сборка (dist без fallback?)');
  }
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) {
    throw new Error('manifest.version не x.y.z: ' + manifest.version);
  }
  const tree = buildTreeEntries(root, dist, { license: options && options.license });
  return { entries: tree.entries, version: manifest.version, skippedMaps: tree.skippedMaps };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const built = buildFirefoxEntries(args.root, args.dist || path.join(args.root, 'dist-firefox'),
      { license: args.license });
    const zip = createZip(built.entries);
    const out = args.out || path.join(args.root, 'ai-context-monitor-firefox-v' + built.version + '.zip');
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
    else console.log('package-firefox: ' + path.basename(out) + ' — ' + result.entries +
      ' entries, ' + result.js + ' .js, ' + result.bytes + ' bytes');
  } catch (e) {
    console.error('package-firefox: ' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
}
