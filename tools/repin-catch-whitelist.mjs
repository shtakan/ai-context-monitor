#!/usr/bin/env node
/**
 * tools/repin-catch-whitelist.mjs — проверка/миграция whitelist молчаливых catch.
 *
 * Architecture hardening, шаг 3: whitelist больше не пинится по `file:line`.
 * Ключ сайта — `<scope>#catch-<kind>#<ordinal>` из tools/ast-sites.cjs, поэтому
 * сдвиг строк не требует re-pin. Меняется конструкция (новый catch, переезд в
 * другую функцию, смена empty↔noop) — ключ меняется, и гейт требует ревью.
 *
 * Схемы:
 *   @1 — историческая, groups[].lines[]; при первом запуске автоматически
 *        мигрирует в @2 по AST-ключу каждой строки;
 *   @2 — groups[].keys[]; проверяется без записи (семантический drift нельзя
 *        «починить» автоматически, не потеряв reason).
 *
 * Запуск:
 *   node tools/repin-catch-whitelist.mjs [--root <dir>] [--check] [--json]
 *   --check — только проверить, ничего не писать (exit 1 при расхождении).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import astSites from './ast-sites.cjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['core', 'utils', 'adapters'];
const WHITELIST_REL = 'tests/fixtures/catch-whitelist.json';
const SCHEMA_V1 = 'ai-cm/catch-whitelist@1';
const SCHEMA_V2 = 'ai-cm/catch-whitelist@2';

function listJsFiles(dir, exts) {
  const allowed = exts || ['.js'];
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      out.push(...listJsFiles(full, allowed));
    } else if (entry.isFile() && allowed.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

function extsForDir(d) {
  const base = path.basename(d);
  return base === 'adapters' || base === 'core' ? ['.js', '.ts'] : ['.js'];
}

/** Молчаливые catch дерева: file → [{ line, key, kind }]. */
export function scanSilentCatches(root, dirs) {
  const found = new Map();
  for (const d of (dirs || SCAN_DIRS)) {
    for (const f of listJsFiles(path.join(root, d), extsForDir(d))) {
      const rel = path.relative(root, f).split(path.sep).join('/');
      const sites = astSites.scanCatchSites(fs.readFileSync(f, 'utf8'), rel);
      if (sites.length) found.set(rel, sites);
    }
  }
  return found;
}

function keyOf(file, key) {
  return file + '#' + key;
}

function migrateV1(data, found, result) {
  let total = 0;
  for (const g of data.groups) {
    if (!Array.isArray(g.lines)) {
      result.errors.push(WHITELIST_REL + ': ' + g.file + ': нет lines[] для миграции @1 → @2');
      continue;
    }
    const sites = found.get(g.file) || [];
    const keys = [];
    for (const line of g.lines) {
      const atLine = sites.filter((s) => s.line === line);
      if (!atLine.length) {
        result.errors.push(g.file + ':' + line + ': нет молчаливого catch в AST');
        continue;
      }
      for (const s of atLine) {
        if (keys.indexOf(s.key) === -1) keys.push(s.key);
      }
    }
    delete g.lines;
    g.keys = keys;
    total += keys.length;
  }
  data.schema = SCHEMA_V2;
  data.totalEntries = total;
  result.changed = true;
  result.migrated = true;
  result.entries = total;
}

function verifyV2(data, found, result) {
  const declared = new Map();
  for (const g of data.groups) {
    if (!Array.isArray(g.keys) || g.keys.length === 0) {
      result.errors.push(WHITELIST_REL + ': ' + g.file + ': пустой keys[]');
      continue;
    }
    if (typeof g.reason !== 'string' || !g.reason.trim()) {
      result.errors.push(WHITELIST_REL + ': ' + g.file + ': пустой reason');
    }
    for (const key of g.keys) {
      const full = keyOf(g.file, key);
      if (declared.has(full)) result.errors.push(full + ': дубликат ключа');
      else declared.set(full, g.reason);
      result.entries += 1;
    }
  }
  if (typeof data.totalEntries === 'number' && data.totalEntries !== result.entries) {
    result.errors.push('totalEntries=' + data.totalEntries + ' != ' + result.entries);
  }
  const foundKeys = new Set();
  for (const [file, sites] of found) {
    for (const s of sites) foundKeys.add(keyOf(file, s.key));
  }
  for (const key of foundKeys) {
    if (!declared.has(key)) result.errors.push(key + ': молчаливый catch вне whitelist');
  }
  for (const key of declared.keys()) {
    if (!foundKeys.has(key)) result.errors.push(key + ': мёртвая запись whitelist');
  }
}

/**
 * Проверить/мигрировать whitelist.
 * @returns {{changed: boolean, migrated: boolean, errors: string[], files: number, entries: number}}
 */
export function repin(root, options) {
  const opts = options || {};
  const whitelistPath = path.join(root, WHITELIST_REL);
  const result = { changed: false, migrated: false, errors: [], files: 0, entries: 0 };
  if (!fs.existsSync(whitelistPath)) {
    result.errors.push(WHITELIST_REL + ': файл не найден');
    return result;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(whitelistPath, 'utf8'));
  } catch (e) {
    result.errors.push(WHITELIST_REL + ': invalid JSON: ' + (e && e.message || e));
    return result;
  }
  if (!Array.isArray(data.groups)) {
    result.errors.push(WHITELIST_REL + ': нет groups[]');
    return result;
  }
  const found = scanSilentCatches(root);
  result.files = found.size;
  for (const sites of found.values()) result.entries += sites.length;

  if (data.schema === SCHEMA_V1) {
    migrateV1(data, found, result);
  } else if (data.schema === SCHEMA_V2) {
    result.entries = 0;
    verifyV2(data, found, result);
  } else {
    result.errors.push(WHITELIST_REL + ': неизвестная схема: ' + data.schema);
  }

  if (!opts.check && result.migrated && result.errors.length === 0) {
    fs.writeFileSync(whitelistPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  }
  return result;
}

function parseArgs(argv) {
  const args = { root: DEFAULT_ROOT, check: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') { args.root = path.resolve(argv[++i]); continue; }
    if (a.startsWith('--root=')) { args.root = path.resolve(a.slice(7)); continue; }
    if (a === '--check') { args.check = true; continue; }
    if (a === '--json') { args.json = true; continue; }
    throw new Error('неизвестный аргумент: ' + a);
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const result = repin(args.root, { check: args.check });
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.errors.length) {
      console.error('repin-catch-whitelist: ' + result.errors.length + ' problem(s)');
      for (const e of result.errors) console.error('  ' + e);
    } else {
      console.log('repin-catch-whitelist: ' + (result.migrated ? 'migrated @1 → @2' : 'OK (no changes)') +
        ' — files=' + result.files + ' entries=' + result.entries);
    }
    process.exitCode = result.errors.length || (args.check && result.changed) ? 1 : 0;
  } catch (e) {
    console.error('repin-catch-whitelist: internal error:', e && e.stack ? e.stack : e);
    process.exitCode = 2;
  }
}
