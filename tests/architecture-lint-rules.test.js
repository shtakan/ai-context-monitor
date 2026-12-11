/**
 * P1-1 шаг 4 + Фаза 4: правила architecture-lint.
 *
 * Тест гоняет РЕАЛЬНЫЙ tools/architecture-lint.mjs на временном дереве (--root):
 *   - adapter-extract-via-gateway: прямой currentAdapter.extractMessages() вне gateway/adapters;
 *   - core-platform-subdir: новый плоский core/<platform>-* ловится, подкаталог/shared/замороженный — нет;
 *   - санкционированные текст-пути (aiCmAdapterPassGet/Text, срез-фолбэк pass-кэша,
 *     aiCmTryGeminiDomBase) не ловятся;
 *   - существующие правила продолжают работать (chrome.* в MAIN).
 *
 * Продуктовые исходники не читаются: фикстуры создаются во временном каталоге ОС.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const LINT = path.join(__dirname, '..', 'tools', 'architecture-lint.mjs');

const CLEAN_CONTENT = 'var baseSeen = false;\nbaseSeen = true;\n';

function writeTree(root, files) {
  for (const rel of Object.keys(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel], 'utf8');
  }
}

function runLint(root, extraArgs) {
  const args = [LINT].concat(extraArgs || []).concat(root ? ['--root', root] : []);
  return spawnSync(process.execPath, args, { encoding: 'utf8' });
}

function lintJson(root) {
  const res = runLint(root, ['--json']);
  return { res: res, report: JSON.parse(res.stdout) };
}

describe('P1-1: architecture-lint — adapter-extract-via-gateway', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-arch-lint-'));
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('--list-rules содержит новое правило', function () {
    const res = runLint(null, ['--list-rules']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('adapter-extract-via-gateway');
    expect(res.stdout).toContain('core-platform-subdir');
    expect(res.stdout).toContain('events-catalog');
    expect(res.stdout.trim().split(/\r?\n/)).toHaveLength(8);
  });

  test('санкционированные пути и adapters/ — 0 нарушений', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/content-process-prelude.ts':
        'function aiCmAdapterCount() { return currentAdapter.extractMessages(); }\n',
      'core/clean.ts':
        'var list = aiCmAdapterPassGet(function () { return currentAdapter.extractMessages(); });\n' +
        'var alt = (typeof aiCmAdapterPassGet === \'function\') ? aiCmAdapterPassGet(function () { return currentAdapter.extractMessages(); }) : currentAdapter.extractMessages();\n' +
        'var countAlt = (typeof aiCmAdapterCount === \'function\') ? aiCmAdapterCount() : currentAdapter.extractMessages().length;\n' +
        'function aiCmTryGeminiDomBase() { return currentAdapter.extractMessages(); }\n',
      'adapters/stub-adapter.ts':
        'class Stub { extractMessages() { return []; } countMessages() { return this.extractMessages().length; } }\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(0);
    expect(out.report.violations).toEqual([]);
    expect(out.report.rules).toContain('adapter-extract-via-gateway');
  });

  test('прямой currentAdapter.extractMessages().length ловится', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/bad-count.ts':
        'function stats() { return currentAdapter.extractMessages().length; }\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    const hits = out.report.violations.filter(function (v) { return v.rule === 'adapter-extract-via-gateway'; });
    expect(hits).toHaveLength(1);
    expect(hits[0].file).toBe('core/bad-count.ts');
  });

  test('прямой вызов на текст вне санкционированных путей тоже ловится', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/bad-text.ts':
        'function raw() { var msgs = currentAdapter.extractMessages(); return msgs; }\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    expect(out.report.violations.some(function (v) {
      return v.rule === 'adapter-extract-via-gateway' && v.file === 'core/bad-text.ts';
    })).toBe(true);
  });

  test('существующее правило main-no-chrome не сломано', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/page-intercept.ts': 'chrome.runtime.sendMessage({ type: "x" });\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    expect(out.report.violations.some(function (v) { return v.rule === 'main-no-chrome'; })).toBe(true);
  });
});

describe('Фаза 4: architecture-lint — core-platform-subdir', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-arch-lint-'));
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('новый плоский platform-файл ловится, подкаталог и shared — нет', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/content-new.ts': 'var shared = 1;\n',
      'core/qwen/new-helper.ts': 'var nested = 1;\n',
      'core/qwen-new-helper.ts': 'var flat = 1;\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    const hits = out.report.violations.filter(function (v) { return v.rule === 'core-platform-subdir'; });
    expect(hits).toHaveLength(1);
    expect(hits[0].file).toBe('core/qwen-new-helper.ts');
    expect(hits[0].message).toContain('core/qwen/');
  });

  test('замороженный существующий плоский файл не ловится', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/deepseek/deepseek-parse.js': 'var legacy = 1;\n',
      'core/gemini/gemini-parse.ts': 'var legacyGemini = 1;\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(0);
    expect(out.report.violations).toEqual([]);
  });

  test('новый плоский файл другой платформы тоже ловится', function () {
    writeTree(tmp, {
      'core/content.ts': CLEAN_CONTENT,
      'core/deepseek-extra.ts': 'var extra = 1;\n'
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    expect(out.report.violations.some(function (v) {
      return v.rule === 'core-platform-subdir' && v.file === 'core/deepseek-extra.ts';
    })).toBe(true);
  });
});
