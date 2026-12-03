#!/usr/bin/env node
/**
 * tools/release-checksums.mjs — SHA256SUMS.txt для релизных ассетов (P2-4b).
 *
 * Формат совпадает с прежним ручным файлом и `sha256sum -c`:
 *   <64 hex>  <имя файла>
 * Порядок строк — порядок аргументов (chrome → firefox → source), чтобы файл
 * не «прыгал» между релизами.
 *
 * Запуск:
 *   node tools/release-checksums.mjs ai-context-monitor-v2.4.4.zip \
 *     ai-context-monitor-firefox-v2.4.4.zip source-code-2.4.4.zip
 *   --out SHA256SUMS.txt — путь (по умолчанию SHA256SUMS.txt в cwd)
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const args = { out: 'SHA256SUMS.txt', files: [], json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') { args.out = argv[++i]; continue; }
    if (a.startsWith('--out=')) { args.out = a.slice(6); continue; }
    if (a === '--json') { args.json = true; continue; }
    if (a.startsWith('--')) throw new Error('неизвестный аргумент: ' + a);
    args.files.push(a);
  }
  return args;
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function buildChecksums(files) {
  if (!files.length) throw new Error('не переданы файлы для checksums');
  const names = new Set();
  return files.map((file) => {
    if (!fs.existsSync(file)) throw new Error('нет файла: ' + file);
    const name = path.basename(file);
    if (names.has(name)) throw new Error('дублируется имя ассета: ' + name);
    names.add(name);
    return { name, hash: sha256File(file) };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const rows = buildChecksums(args.files);
    const text = rows.map((r) => r.hash + '  ' + r.name).join('\n') + '\n';
    fs.writeFileSync(args.out, text, 'utf8');
    if (args.json) console.log(JSON.stringify({ out: args.out, rows }, null, 2));
    else console.log('release-checksums: ' + args.out + ' — ' + rows.length + ' file(s)');
  } catch (e) {
    console.error('release-checksums: ' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
}
