/**
 * utils/storage.ts — единая точка записи chrome.storage.local.
 *
 * Контракт: ошибка квоты/записи (chrome.runtime.lastError) не теряется —
 * хелпер логирует её и отдаёт текст в колбэк; без chrome возвращает false.
 * Плюс source-gate: в runtime-каталогах не остаётся прямых
 * `chrome.storage.local.set(` (единственное исключение — сам хелпер).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { aiCmStorageSet } = require('../utils/storage.ts');

const ROOT = path.join(__dirname, '..');
const RUNTIME_DIRS = ['core', 'utils', 'options', 'parser', 'print'];
const HELPER = 'utils/storage.ts';
const RAW_SET_RE = /chrome\.storage\.local\.set\s*\(/g;

function listRuntimeFiles(relDir, out) {
  const abs = path.join(ROOT, relDir);
  if (!fs.existsSync(abs)) return;
  fs.readdirSync(abs, { withFileTypes: true }).forEach(function (entry) {
    const rel = relDir + '/' + entry.name;
    if (entry.isDirectory()) listRuntimeFiles(rel, out);
    else if (/\.(?:ts|js)$/.test(entry.name)) out.push(rel);
  });
}

function rawSetSites() {
  const files = [];
  RUNTIME_DIRS.forEach(function (dir) { listRuntimeFiles(dir, files); });
  const sites = [];
  files.forEach(function (rel) {
    if (rel === HELPER) return;
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    let match;
    RAW_SET_RE.lastIndex = 0;
    while ((match = RAW_SET_RE.exec(src)) !== null) {
      const line = src.slice(0, match.index).split('\n').length;
      sites.push(rel + ':' + line);
    }
  });
  return sites;
}

describe('utils/storage.ts: aiCmStorageSet', function () {
  afterEach(function () {
    delete global.chrome;
    delete global.aiCmDiagWarn;
    delete global.debugLog;
    jest.restoreAllMocks();
  });

  test('success: вызывает storage.local.set, возвращает true, cb(null)', function () {
    const set = jest.fn(function (items, cb) { cb(); });
    global.chrome = { runtime: {}, storage: { local: { set: set } } };
    const cb = jest.fn();

    expect(aiCmStorageSet({ aiCmProbe: 1 }, cb)).toBe(true);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][0]).toEqual({ aiCmProbe: 1 });
    expect(cb).toHaveBeenCalledWith(null);
  });

  test('lastError: cb получает текст ошибки, aiCmDiagWarn логирует storage:set', function () {
    const warn = jest.fn();
    global.aiCmDiagWarn = warn;
    global.chrome = {
      runtime: {},
      storage: {
        local: {
          set: jest.fn(function (items, cb) {
            global.chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
            cb();
            delete global.chrome.runtime.lastError;
          })
        }
      }
    };
    const cb = jest.fn();

    expect(aiCmStorageSet({ aiCmProbe: 1 }, cb)).toBe(true);
    expect(cb).toHaveBeenCalledWith('QUOTA_BYTES quota exceeded');
    expect(warn).toHaveBeenCalledWith('storage:set', expect.stringContaining('QUOTA_BYTES'));
  });

  test('без chrome: возвращает false, не бросает и не зовёт cb', function () {
    delete global.chrome;
    const cb = jest.fn();

    expect(aiCmStorageSet({ aiCmProbe: 1 }, cb)).toBe(false);
    expect(cb).not.toHaveBeenCalled();
  });

  test('синхронный throw set: возвращает false и отдаёт ошибку в cb', function () {
    global.chrome = {
      runtime: {},
      storage: { local: { set: function () { throw new Error('set failed'); } } }
    };
    const cb = jest.fn();

    expect(aiCmStorageSet({ aiCmProbe: 1 }, cb)).toBe(false);
    expect(cb).toHaveBeenCalledWith('set failed');
  });
});

describe('source-gate: raw chrome.storage.local.set в runtime-каталогах', function () {
  test('не осталось прямых вызовов кроме utils/storage.ts', function () {
    expect(rawSetSites()).toEqual([]);
  });
});
