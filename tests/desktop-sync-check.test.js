/**
 * P2-6: `tools/sync-desktop-apps.mjs --check` — read-only аудит desktop-приложений.
 *
 * Проверки гоняются на временных деревьях (--dist/--deepseek/--google), поэтому
 * тест не зависит от реальных Pake-приложений и ничего не пишет. Версия dist
 * берётся из package.json репозитория (инструмент сверяет её с dist-manifest).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const TOOL = path.join(__dirname, '..', 'tools', 'sync-desktop-apps.mjs');
const VERSION = require('../package.json').version;

function writeTree(root, files) {
  for (const rel of Object.keys(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel], 'utf8');
  }
}

// Валидный pake-main-world.json: registry.scripts[] + DeepSeek extra pdf-bytes.
const MAIN_WORLD = {
  deepseek: [
    'utils/debug.js',
    'core/pdf-bytes.js',
    'core/deepseek/deepseek-diag.js',
    'core/deepseek/deepseek-netsync.js',
    'core/deepseek/deepseek-refetch.js',
    'core/deepseek/deepseek-parse.js',
    'core/deepseek/deepseek-conv.js',
    'core/deepseek/deepseek-emit.js',
    'core/deepseek/deepseek-net.js',
    'core/deepseek/deepseek-ingest.js',
    'core/deepseek/deepseek-files.js',
    'core/deepseek/deepseek-sse.js',
    'core/deepseek/deepseek-intercept.js',
  ],
  'google-search': [
    'utils/debug.js',
    'utils/google-search-folwr-parser.js',
    'core/google-search/intercept.js',
  ],
};

function appFiles(bundle, platform) {
  return {
    'package.json': JSON.stringify({ name: 'x', version: '1.0.0' }, null, 2),
    'CHANGELOG.md': '# Changelog\n\n## [1.0.0] - 2026-01-01\n\n' +
      'Bundled AI Context Monitor (**' + VERSION + '**)\n',
    'README.md': '**Bundled extension:** ' + VERSION + '\n',
    'README.ru.md': '**Bundled extension:** ' + VERSION + '\n',
    'scripts/check-version-sync.mjs': 'process.exit(0);\n',
    'ai-context-monitor/manifest.json': JSON.stringify({ version: VERSION }),
    'ai-context-monitor/content.js': "console.log('ext');\n",
    'ai-context-monitor/polyfill.js': "var flag = { version: '" + VERSION + "' };\n",
    'ai-context-monitor/pake-main-world.json': JSON.stringify({
      platform: platform,
      scripts: MAIN_WORLD[platform],
    }, null, 2) + '\n',
    ['ai-context-monitor/' + bundle]: 'console.log(1);\nwindow.AiCmPdf = {};\n',
    'ai-context-monitor/LICENSE': 'MIT\n'
  };
}

const DIST_FILES = {
  'manifest.json': JSON.stringify({ version: VERSION }),
  'content.js': "console.log('ext');\n"
};

function runCheck(tmp) {
  return spawnSync(process.execPath, [
    TOOL, '--check',
    '--dist', path.join(tmp, 'dist'),
    '--deepseek', path.join(tmp, 'deepseek'),
    '--google', path.join(tmp, 'google')
  ], { encoding: 'utf8' });
}

describe('P2-6: sync-desktop-apps --check', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-desktop-check-'));
    writeTree(tmp, {
      'dist/manifest.json': DIST_FILES['manifest.json'],
      'dist/content.js': DIST_FILES['content.js']
    });
    writeTree(path.join(tmp, 'deepseek'), appFiles('pake-bundle.deepseek.js', 'deepseek'));
    writeTree(path.join(tmp, 'google'), appFiles('pake-bundle.google.js', 'google-search'));
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('синхронные приложения — exit 0 и CHECK OK', function () {
    const res = runCheck(tmp);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('CHECK OK');
    expect(res.stdout).toContain('files 2 | changed 0 | missing 0 | extra 0');
  });

  test('изменённый файл в приложении — DRIFT changed, exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'deepseek', 'ai-context-monitor', 'content.js'),
      "console.log('old');\n", 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('changed since copy (1): content.js');
  });

  test('версия polyfill разошлась — DRIFT и exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'google', 'ai-context-monitor', 'polyfill.js'),
      "var flag = { version: '0.0.1' };\n", 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('polyfill.js: 0.0.1 != dist ' + VERSION);
  });

  test('CHANGELOG без упоминания extension — DRIFT и exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'deepseek', 'CHANGELOG.md'),
      '# Changelog\n\n## [1.0.0] - 2026-01-01\n\nбез версии расширения\n', 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('does not mention extension ' + VERSION);
  });

  test('лишний файл в приложении — DRIFT stale, exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'deepseek', 'ai-context-monitor', 'stale.js'),
      'void 0;\n', 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('stale files in app (1): stale.js');
  });

  test('устаревший pake-main-world.json — DRIFT и exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'deepseek', 'ai-context-monitor', 'pake-main-world.json'),
      JSON.stringify({ platform: 'deepseek', scripts: ['utils/debug.js'] }, null, 2) + '\n', 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain(
      'pake-main-world.json is stale vs core/platforms/registry.json'
    );
  });

  test('отсутствующий pake-main-world.json — DRIFT и exit 1', function () {
    fs.rmSync(path.join(tmp, 'google', 'ai-context-monitor', 'pake-main-world.json'));

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('missing generated ai-context-monitor/pake-main-world.json');
  });

  test('в бандле нет PDF-хелпера — DRIFT и exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'deepseek', 'ai-context-monitor', 'pake-bundle.deepseek.js'),
      'console.log(1);\n', 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('is missing window.AiCmPdf =');
  });

  test('провал общего check-version-sync — DRIFT и exit 1', function () {
    fs.writeFileSync(path.join(tmp, 'google', 'scripts', 'check-version-sync.mjs'),
      "console.error('mismatch'); process.exit(1);\n", 'utf8');

    const res = runCheck(tmp);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('check-version-sync failed: mismatch');
  });

  test('--check несовместим с --dry-run', function () {
    const res = spawnSync(process.execPath, [
      TOOL, '--check', '--dry-run',
      '--dist', path.join(tmp, 'dist'),
      '--deepseek', path.join(tmp, 'deepseek'),
      '--google', path.join(tmp, 'google')
    ], { encoding: 'utf8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('--check');
  });
});
