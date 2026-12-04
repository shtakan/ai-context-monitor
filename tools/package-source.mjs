#!/usr/bin/env node
/**
 * tools/package-source.mjs — source-code ZIP для AMO/архива (P2-4b).
 *
 * Состав повторяет ручной релизный `source-code-<version>.zip`: исходники
 * расширения + файлы сборки + офлайн-руководство, БЕЗ тестов, .github и
 * служебных tools. Исключение — два release-упаковщика
 * (`tools/package-firefox.mjs` и его зависимость `tools/package-chrome.mjs`):
 * без них команда воспроизведения Firefox ZIP из BUILD_INSTRUCTIONS не работает.
 *
 * Список берётся из git (`git ls-files`), поэтому в архив не попадают
 * сгенерированные/untracked файлы (dist/, node_modules, scratch). Порядок и
 * содержимое детерминированы: тот же ZIP-writer, что у Chrome/Firefox.
 *
 * Запуск:
 *   node tools/package-source.mjs
 *   node tools/package-source.mjs --out source-code-2.4.4.zip --json
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createZip } from './package-chrome.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Корневые файлы, без которых сборка/ревью невозможны. */
const ROOT_FILES = new Set([
  'LICENSE',
  'README.md',
  'README.en.md',
  'BUILD_INSTRUCTIONS.md',
  'build.mjs',
  'eslint.config.mjs',
  'manifest.json',
  'package.json',
  'package-lock.json',
  'tsconfig.json'
]);

/** Отдельные release-упаковщики, без которых не воспроизводится Firefox ZIP. */
const SOURCE_TOOL_FILES = new Set([
  'tools/package-firefox.mjs',
  'tools/package-chrome.mjs'
]);

/** Каталоги исходников и рантайм-ассетов (полностью, кроме отфильтрованного). */
const SOURCE_DIRS = [
  'adapters/',
  'core/',
  'utils/',
  'types/',
  'options/',
  'parser/',
  'print/',
  'privacy/',
  'icons/',
  '_locales/'
];

/**
 * Офлайн-руководство: `docs/index.html` и скриншоты, на которые оно ссылается.
 * Остальные docs/ — внутренние (ADR, handoff, отчёты) и в source ZIP не входят.
 */
function isIncludedDoc(rel) {
  return rel === 'docs/index.html' || rel.startsWith('docs/screenshots/');
}

export function isSourceFile(rel) {
  if (ROOT_FILES.has(rel)) return true;
  if (SOURCE_TOOL_FILES.has(rel)) return true;
  if (isIncludedDoc(rel)) return true;
  return SOURCE_DIRS.some((dir) => rel.startsWith(dir));
}

function gitLsFiles(root) {
  const out = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

export function buildSourceEntries(root) {
  const tracked = gitLsFiles(root);
  const files = tracked.filter(isSourceFile).sort();
  if (files.length === 0) throw new Error('git ls-files не дал ни одного исходника');
  for (const required of ['build.mjs', 'manifest.json', 'core/content.ts', 'package.json',
    'tools/package-firefox.mjs', 'tools/package-chrome.mjs']) {
    if (!files.includes(required)) throw new Error('source ZIP: нет обязательного файла ' + required);
  }
  return files.map((rel) => ({ name: rel, data: fs.readFileSync(path.join(root, rel)) }));
}

function parseArgs(argv) {
  const args = { root: DEFAULT_ROOT, out: '', json: false, version: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') { args.root = path.resolve(argv[++i]); continue; }
    if (a.startsWith('--root=')) { args.root = path.resolve(a.slice(7)); continue; }
    if (a === '--out') { args.out = path.resolve(argv[++i]); continue; }
    if (a === '--json') { args.json = true; continue; }
    if (a === '--version') { args.version = argv[++i]; continue; }
    if (a.startsWith('--')) throw new Error('неизвестный аргумент: ' + a);
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const pkg = JSON.parse(fs.readFileSync(path.join(args.root, 'package.json'), 'utf8'));
    const version = args.version || String(pkg.version || '');
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('version не x.y.z: ' + version);
    const entries = buildSourceEntries(args.root);
    const zip = createZip(entries);
    const out = args.out || path.join(args.root, 'source-code-' + version + '.zip');
    fs.writeFileSync(out, zip);
    const result = {
      out,
      bytes: zip.length,
      entries: entries.length,
      version,
      roots: Array.from(new Set(entries.map((e) => (e.name.includes('/') ? e.name.split('/')[0] + '/' : e.name))))
        .sort()
    };
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else console.log('package-source: ' + path.basename(out) + ' — ' + result.entries +
      ' files, ' + result.bytes + ' bytes');
  } catch (e) {
    console.error('package-source: ' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
}
