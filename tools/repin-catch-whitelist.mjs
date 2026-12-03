#!/usr/bin/env node
/**
 * tools/repin-catch-whitelist.mjs — идемпотентный re-pin line-адресов
 * tests/fixtures/catch-whitelist.json.
 *
 * Зачем: whitelist молчаливых catch пинится по `file:line`; любая вставка кода
 * выше сдвигает строки. Старый `_r1-repin-catch-whitelist.js` считал сдвиг по
 * `git diff` и при повторном запуске сдвигал уже сдвинутое. Этот инструмент не
 * зависит от git diff: он заново сканирует молчаливые catch и переносит
 * whitelist-строки по порядку.
 *
 * Контракт:
 *   - число молчаливых catch в файле совпало с числом pinned-строк → строки
 *     перенумеровываются (idempotent: повторный запуск ничего не меняет);
 *   - число не совпало (catch добавили/удалили) → exit 1 с перечнем файлов:
 *     такой случай требует ручного разбора, а не молчаливой подгонки.
 *
 * Запуск:
 *   node tools/repin-catch-whitelist.mjs [--root <dir>] [--check] [--json]
 *   --check — только проверить, ничего не писать (exit 1 при расхождении).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['core', 'utils', 'adapters'];
const WHITELIST_REL = 'tests/fixtures/catch-whitelist.json';

// ===== лексер (тот же, что tests/catch-hygiene.test.js) =====================
const LIT = '\u00A7';

function regexAllowed(prevSig) {
  if (!prevSig) return true;
  return '(,=:[!&|?{};+-*%~^<>'.indexOf(prevSig) !== -1;
}

/** Комментарии → пробелы; строки/регекспы/шаблоны → LIT. Длины и \n сохраняются. */
function maskNonCode(src) {
  const out = src.split('');
  const n = src.length;
  function blank(from, to, ch) {
    for (let k = from; k < to && k < n; k++) {
      if (out[k] !== '\n' && out[k] !== '\r') out[k] = ch;
    }
  }
  function scanTemplate(from) {
    let j = from;
    while (j < n) {
      const d = src[j];
      if (d === '\\') { j += 2; continue; }
      if (d === '`') return { end: j + 1, substStart: -1 };
      if (d === '$' && src[j + 1] === '{') return { end: -1, substStart: j + 2 };
      j++;
    }
    return { end: n, substStart: -1 };
  }
  const braceStack = [];
  let i = 0;
  let prevSig = '';
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      let j = i; while (j < n && src[j] !== '\n') j++;
      blank(i, j, ' '); i = j; continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      let j = i + 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j = Math.min(n, j + 2); blank(i, j, ' '); i = j; continue;
    }
    if (c === '/' && regexAllowed(prevSig)) {
      let j = i + 1, inClass = false, closed = false;
      while (j < n) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '\n') break;
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) { closed = true; break; }
        j++;
      }
      if (closed) {
        j++;
        while (j < n && /[a-z]/i.test(src[j])) j++;
        blank(i, j, LIT); i = j; prevSig = ')'; continue;
      }
    }
    if (c === "'" || c === '"') {
      const quote = c; let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === quote) { j++; break; }
        if (src[j] === '\n') break;
        j++;
      }
      blank(i, j, LIT); i = j; prevSig = quote; continue;
    }
    if (c === '`') {
      const r = scanTemplate(i + 1);
      if (r.substStart > 0) { blank(i, r.substStart, LIT); braceStack.push(0); i = r.substStart; prevSig = '{'; continue; }
      blank(i, r.end, LIT); i = r.end; prevSig = '`'; continue;
    }
    if (c === '}' && braceStack.length) {
      const top = braceStack.length - 1;
      if (braceStack[top] === 0) {
        braceStack.pop();
        const r = scanTemplate(i + 1);
        if (r.substStart > 0) { blank(i, r.substStart, LIT); braceStack.push(0); i = r.substStart; prevSig = '{'; continue; }
        blank(i, r.end, LIT); i = r.end; prevSig = '`'; continue;
      }
      braceStack[top]--;
    } else if (c === '{' && braceStack.length) {
      braceStack[braceStack.length - 1]++;
    }
    if (!/\s/.test(c)) prevSig = c;
    i++;
  }
  return out.join('');
}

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

function findCatches(masked) {
  const out = [];
  const re = /\bcatch\b/g;
  let m;
  while ((m = re.exec(masked)) !== null) {
    let i = m.index + 5;
    while (i < masked.length && /\s/.test(masked[i])) i++;
    if (masked[i] === '(') {
      let depth = 0;
      while (i < masked.length) {
        if (masked[i] === '(') depth++;
        else if (masked[i] === ')') { depth--; if (depth === 0) { i++; break; } }
        i++;
      }
    }
    while (i < masked.length && /\s/.test(masked[i])) i++;
    if (masked[i] !== '{') continue;
    const bodyStart = i + 1;
    let depth = 1, j = bodyStart;
    while (j < masked.length && depth > 0) {
      const ch = masked[j];
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) break; }
      j++;
    }
    const line = masked.slice(0, m.index).split('\n').length;
    out.push({ line, body: masked.slice(bodyStart, j) });
  }
  return out;
}

const NOOP_RE = /^(void\s+0|return|continue|break)\s*;?$/;

function isSilent(body) {
  const t = body.trim();
  return t === '' || NOOP_RE.test(t);
}

/** Молчаливые catch одного исходника. */
function scanSource(raw) {
  const out = [];
  for (const c of findCatches(maskNonCode(raw))) {
    if (isSilent(c.body)) out.push(c.line);
  }
  return out;
}

/** Молчаливые catch дерева: file → [lines] (отсортированы). */
export function scanSilentCatches(root, dirs) {
  const found = new Map();
  for (const d of (dirs || SCAN_DIRS)) {
    for (const f of listJsFiles(path.join(root, d), extsForDir(d))) {
      const rel = path.relative(root, f).split(path.sep).join('/');
      const lines = scanSource(fs.readFileSync(f, 'utf8'));
      if (lines.length) found.set(rel, lines.sort((a, b) => a - b));
    }
  }
  return found;
}

/**
 * Re-pin whitelist.
 * @returns {{changed: boolean, errors: string[], files: number, entries: number}}
 */
export function repin(root, options) {
  const opts = options || {};
  const whitelistPath = path.join(root, WHITELIST_REL);
  const result = { changed: false, errors: [], files: 0, entries: 0 };
  if (!fs.existsSync(whitelistPath)) {
    result.errors.push(WHITELIST_REL + ': файл не найден');
    return result;
  }
  const data = JSON.parse(fs.readFileSync(whitelistPath, 'utf8'));
  if (!Array.isArray(data.groups)) {
    result.errors.push(WHITELIST_REL + ': нет groups[]');
    return result;
  }
  const found = scanSilentCatches(root);
  const pinnedByFile = new Map();
  for (const g of data.groups) {
    if (!pinnedByFile.has(g.file)) pinnedByFile.set(g.file, []);
    for (const line of g.lines || []) pinnedByFile.get(g.file).push(line);
  }
  // Файлы со сканированными catch, которых нет в whitelist, — новая регрессия.
  for (const file of found.keys()) {
    if (!pinnedByFile.has(file)) result.errors.push(file + ': молчаливые catch вне whitelist');
  }
  const mapping = new Map();
  for (const [file, pinned] of pinnedByFile) {
    const scanned = found.get(file) || [];
    if (pinned.length !== scanned.length) {
      result.errors.push(file + ': pinned ' + pinned.length + ', scanned ' + scanned.length +
        ' — добавлен/удалён catch, нужен ручной разбор');
      continue;
    }
    const oldSorted = pinned.slice().sort((a, b) => a - b);
    mapping.set(file, new Map(oldSorted.map((line, i) => [line, scanned[i]])));
    result.files += 1;
    result.entries += scanned.length;
  }
  if (result.errors.length) return result;
  // Переносим: каждая группа сохраняет свой состав, меняются только номера.
  for (const g of data.groups) {
    const map = mapping.get(g.file);
    if (!map) continue;
    const next = (g.lines || []).map((line) => {
      if (!map.has(line)) throw new Error(WHITELIST_REL + ': строка ' + line + ' отсутствует в маппинге ' + g.file);
      return map.get(line);
    }).sort((a, b) => a - b);
    if (next.join(',') !== (g.lines || []).join(',')) result.changed = true;
    g.lines = next;
  }
  if (!opts.check && result.changed) {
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
      console.log('repin-catch-whitelist: ' + (result.changed ? 'repinned' : 'OK (no changes)') +
        ' — files=' + result.files + ' entries=' + result.entries);
    }
    process.exitCode = result.errors.length || (args.check && result.changed) ? 1 : 0;
  } catch (e) {
    console.error('repin-catch-whitelist: internal error:', e && e.stack ? e.stack : e);
    process.exitCode = 2;
  }
}
