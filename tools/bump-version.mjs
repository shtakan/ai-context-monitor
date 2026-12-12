#!/usr/bin/env node
/**
 * tools/bump-version.mjs — версионный bump без ручного обхода пинов.
 *
 * Что делает:
 *   1) manifest.json / package.json / package-lock.json — новый x.y.z;
 *   2) README.md / README.en.md / BUILD_INSTRUCTIONS.md / docs/README.md /
 *      docs/index.html — литералы текущей версии (архивы, ссылки, футер);
 *   3) tests/**\/*.test.js — литералы текущей версии + дата верхней записи;
 *   4) CHANGELOG.md — скелет `## [x.y.z] - YYYY-MM-DD` перед первой записью;
 *   5) обязательный re-pin tests/fixtures/catch-whitelist.json
 *      (tools/repin-catch-whitelist.mjs; идемпотентен);
 *   6) stale-check: в перечисленных файлах не осталось старой версии.
 *
 * Не трогает: STATE.md / PROJECT_HANDOFF.md / исторические записи CHANGELOG —
 * их текущий статус человек обновляет отдельно. Версия в коде продукта не
 * меняется: это только релизный bump.
 *
 * Запуск:
 *   node tools/bump-version.mjs 2.5.0 --date 2026-12-03
 *   node tools/bump-version.mjs 2.5.0 --date 2026-12-03 --dry-run
 *   node tools/bump-version.mjs 2.5.0 --root <fixture> --no-repin
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repin } from './repin-catch-whitelist.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const PLAIN_FILES = [
  'README.md',
  'README.en.md',
  'BUILD_INSTRUCTIONS.md',
  'docs/README.md',
  'docs/index.html',
];

function parseArgs(argv) {
  const args = { root: DEFAULT_ROOT, date: '', dryRun: false, repin: true, json: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') { args.root = path.resolve(argv[++i]); continue; }
    if (a.startsWith('--root=')) { args.root = path.resolve(a.slice(7)); continue; }
    if (a === '--date') { args.date = argv[++i]; continue; }
    if (a.startsWith('--date=')) { args.date = a.slice(7); continue; }
    if (a === '--dry-run') { args.dryRun = true; continue; }
    if (a === '--no-repin') { args.repin = false; continue; }
    if (a === '--json') { args.json = true; continue; }
    if (a.startsWith('--')) throw new Error('неизвестный аргумент: ' + a);
    positional.push(a);
  }
  args.version = positional[0] || '';
  return args;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function replaceAll(text, from, to) {
  return text.split(from).join(to);
}

function listTestFiles(root) {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); }
      else if (entry.isFile() && /\.test\.js$/.test(entry.name)) out.push(full);
    }
  };
  walk(path.join(root, 'tests'));
  return out;
}

function topChangelogHeading(changelog) {
  const line = String(changelog || '').split(/\r?\n/).find((l) => l.indexOf('## [') === 0);
  const m = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(line || '');
  return m ? { version: m[1], date: m[2], line } : null;
}

export function bumpVersion(root, version, date, options) {
  const opts = options || {};
  const result = { changed: [], oldVersion: '', newVersion: version, warnings: [], errors: [] };
  if (!SEMVER_RE.test(String(version || ''))) throw new Error('версия должна быть x.y.z');
  if (!DATE_RE.test(String(date || ''))) throw new Error('дата должна быть YYYY-MM-DD');

  const manifestPath = path.join(root, 'manifest.json');
  const pkgPath = path.join(root, 'package.json');
  const lockPath = path.join(root, 'package-lock.json');
  const changelogPath = path.join(root, 'CHANGELOG.md');
  for (const p of [manifestPath, pkgPath, lockPath, changelogPath]) {
    if (!fs.existsSync(p)) throw new Error('нет файла: ' + path.relative(root, p));
  }
  const manifest = readJson(manifestPath);
  const oldVersion = String(manifest.version || '');
  result.oldVersion = oldVersion;
  if (!SEMVER_RE.test(oldVersion)) throw new Error('manifest.version не x.y.z: ' + oldVersion);
  if (oldVersion === version) throw new Error('версия уже ' + version);

  const writes = new Map(); // absPath -> text
  const readText = (abs) => (writes.has(abs) ? writes.get(abs) : fs.readFileSync(abs, 'utf8'));

  // 1) JSON-версии.
  // manifest.json / package.json — точная подстрока, чтобы не переписать чужие поля.
  const versionPair = '"version": "' + oldVersion + '"';
  const versionNext = '"version": "' + version + '"';
  for (const abs of [manifestPath, pkgPath]) {
    const text = readText(abs);
    if (text.indexOf(versionPair) === -1) {
      result.errors.push(path.relative(root, abs) + ': нет "version": "' + oldVersion + '"');
      continue;
    }
    writes.set(abs, replaceAll(text, versionPair, versionNext));
    result.changed.push(path.relative(root, abs));
  }

  // package-lock.json — только корневые поля. Глобальный replaceAll задел бы
  // version транзитивных пакетов, оставив их resolved/integrity на старой
  // версии; остальные поля лока обязаны остаться байт-в-байт по смыслу.
  {
    const rel = path.relative(root, lockPath);
    let lock = null;
    try {
      lock = JSON.parse(readText(lockPath));
    } catch (e) {
      result.errors.push(rel + ': некорректный JSON (' + (e && e.message ? e.message : e) + ')');
    }
    if (lock) {
      const rootPkg = lock.packages && lock.packages[''];
      if (lock.version !== oldVersion) {
        result.errors.push(rel + ': lock.version = "' + String(lock.version) + '", ожидалось "' + oldVersion + '"');
      }
      if (!rootPkg || rootPkg.version !== oldVersion) {
        result.errors.push(rel + ': packages[""].version = "' +
          (rootPkg ? String(rootPkg.version) : 'нет') + '", ожидалось "' + oldVersion + '"');
      }
      if (lock.version === oldVersion && rootPkg && rootPkg.version === oldVersion) {
        lock.version = version;
        rootPkg.version = version;
        writes.set(lockPath, JSON.stringify(lock, null, 2) + '\n');
        result.changed.push(rel);
      }
    }
  }

  // 2) Текстовые доки — все литералы текущей версии.
  for (const rel of PLAIN_FILES) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    const text = readText(abs);
    if (text.indexOf(oldVersion) === -1) continue;
    writes.set(abs, replaceAll(text, oldVersion, version));
    result.changed.push(rel);
  }

  // 3) Тесты — литералы текущей версии + дата верхней записи CHANGELOG.
  const changelogText = readText(changelogPath);
  const oldTop = topChangelogHeading(changelogText);
  const oldDate = oldTop ? oldTop.date : '';
  for (const abs of listTestFiles(root)) {
    let text = readText(abs);
    if (text.indexOf(oldVersion) === -1) continue;
    text = replaceAll(text, oldVersion, version);
    if (oldDate) {
      text = replaceAll(text, '## [' + version + '] - ' + oldDate, '## [' + version + '] - ' + date);
      text = replaceAll(text, "expect(topEntry.date).toBe('" + oldDate + "')",
        "expect(topEntry.date).toBe('" + date + "')");
    }
    writes.set(abs, text);
    result.changed.push(path.relative(root, abs).split(path.sep).join('/'));
  }

  // 4) CHANGELOG — скелет перед первой записью.
  if (oldTop && oldTop.version === version) {
    result.warnings.push('CHANGELOG уже содержит ' + version);
  } else {
    const lines = changelogText.split(/\r?\n/);
    const idx = lines.findIndex((l) => l.indexOf('## [') === 0);
    if (idx === -1) {
      result.errors.push('CHANGELOG.md: не найдена первая запись ## [x.y.z]');
    } else {
      const skeleton = [
        '## [' + version + '] - ' + date,
        '',
        '### Added',
        '',
        '### Changed',
        '',
        '### Fixed',
        '',
        ''
      ];
      lines.splice(idx, 0, ...skeleton);
      writes.set(changelogPath, lines.join('\n'));
      result.changed.push('CHANGELOG.md');
    }
  }

  // 5) Запись (или dry-run) + обязательный catch-repin.
  // Сначала проверяем, что whitelist вообще консистентен: bump не должен
  // «лечить» уже сломанный whitelist молча.
  if (!opts.dryRun && opts.repin) {
    const pre = repin(root, { check: true });
    if (pre.errors.length) {
      result.errors.push(...pre.errors);
      return result;
    }
  }
  if (!opts.dryRun) {
    for (const [abs, text] of writes) fs.writeFileSync(abs, text, 'utf8');
    if (opts.repin) {
      const pinned = repin(root, { check: false });
      if (pinned.errors.length) {
        result.errors.push(...pinned.errors);
      } else if (pinned.changed) {
        result.changed.push('tests/fixtures/catch-whitelist.json');
      }
    }
  }

  // 6) Stale-check по файлам, которые инструмент обязан обновить.
  if (!opts.dryRun) {
    const stale = [];
    const checkText = (rel) => {
      const abs = path.join(root, rel);
      if (!fs.existsSync(abs)) return;
      if (fs.readFileSync(abs, 'utf8').indexOf(oldVersion) !== -1) stale.push(rel);
    };
    for (const rel of ['manifest.json', 'package.json', ...PLAIN_FILES]) checkText(rel);
    // package-lock.json: транзитивные пакеты и resolved-URL могут легально
    // содержать старую версию, поэтому проверяем только корневые поля.
    if (writes.has(lockPath)) {
      const lockNow = readJson(lockPath);
      const lockRoot = lockNow.packages && lockNow.packages[''];
      if (lockNow.version === oldVersion || (lockRoot && lockRoot.version === oldVersion)) {
        stale.push('package-lock.json');
      }
    }
    for (const abs of listTestFiles(root)) {
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (fs.readFileSync(abs, 'utf8').indexOf(oldVersion) !== -1) stale.push(rel);
    }
    if (stale.length) result.errors.push('старая версия осталась: ' + stale.join(', '));
    result.warnings.push('STATE.md / PROJECT_HANDOFF.md обновляются вручную — инструмент их не трогает');
  }
  result.changed = Array.from(new Set(result.changed)).sort();
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (!args.version) throw new Error('укажите версию: node tools/bump-version.mjs 2.5.0 --date YYYY-MM-DD');
    const date = args.date || new Date().toISOString().slice(0, 10);
    const result = bumpVersion(args.root, args.version, date, {
      dryRun: args.dryRun,
      repin: args.repin
    });
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log('bump-version: ' + result.oldVersion + ' -> ' + result.newVersion +
        (args.dryRun ? ' (dry-run)' : ''));
      console.log('changed (' + result.changed.length + '):');
      for (const f of result.changed) console.log('  ' + f);
      for (const w of result.warnings) console.log('warn: ' + w);
    }
    if (result.errors.length) {
      for (const e of result.errors) console.error('error: ' + e);
      process.exitCode = 1;
    }
  } catch (e) {
    console.error('bump-version: ' + (e && e.message ? e.message : e));
    process.exitCode = 2;
  }
}
