'use strict';

/**
 * Desktop sync tool: интеграционный тест на temp-фикстурах.
 *
 * Проверяет реальный tools/sync-desktop-apps.mjs (child process) на фейковом dist:
 * копирование, обновление polyfill/README, пересборку бандла (stub), version-sync (stub),
 * идемпотентность и dry-run. Реальные app-репозитории не трогаются.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tools', 'sync-desktop-apps.mjs');
const EXT_VERSION = require('../package.json').version;

// Ожидаемый порядок: registry.scripts[] + app-специфичные extras после utils/debug.js.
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

const tempDirs = [];

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function makeDist() {
  const dir = tempDir('ai-cm-dist-');
  write(path.join(dir, 'manifest.json'), JSON.stringify({ version: EXT_VERSION }, null, 2));
  write(path.join(dir, 'content.js'), '// fake built content\n');
  write(path.join(dir, 'docs', 'index.html'), '<span>Версия ' + EXT_VERSION + '</span>\n');
  return dir;
}

function makeApp(name, bundle, oldExt) {
  const dir = tempDir('ai-cm-app-');
  const ext = path.join(dir, 'ai-context-monitor');
  write(path.join(dir, 'package.json'), JSON.stringify({ name: name, version: '1.0.0' }, null, 2));
  write(path.join(ext, 'manifest.json'), JSON.stringify({ version: oldExt }, null, 2));
  write(path.join(ext, 'polyfill.js'), "return { version: '" + oldExt + "', manifest_version: 3 };\n");
  write(path.join(ext, 'docs', 'index.html'), '<span>Версия ' + oldExt + '</span>\n');
  write(path.join(ext, 'LICENSE'), 'keep me\n');
  write(path.join(dir, 'README.md'), '- **Current version:** 1.0.0\n' +
    '- **Bundled extension:** ' + oldExt + ' - AI Context Monitor\n');
  write(path.join(dir, 'README.ru.md'), '- **Текущая версия:** 1.0.0\n' +
    '- **Bundled extension:** ' + oldExt + ' - AI Context Monitor\n');
  write(path.join(dir, 'build-pake-bundle.js'),
    "require('fs').writeFileSync(require('path').join('ai-context-monitor', " +
    JSON.stringify(bundle) + "), '// stub bundle\\n');\n");
  write(path.join(dir, 'scripts', 'check-version-sync.mjs'), 'process.exit(0);\n');
  // Как в app-репозитории: файл уже лежит и перегенерируется при sync.
  write(path.join(ext, 'pake-main-world.json'), JSON.stringify({
    platform: name === 'google' ? 'google-search' : name,
    scripts: ['legacy.js'],
  }, null, 2) + '\n');
  return dir;
}

function runSync(args) {
  return execFileSync(process.execPath, [SCRIPT].concat(args), {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function versions(appDir, bundle) {
  const ext = path.join(appDir, 'ai-context-monitor');
  return {
    app: readJson(path.join(appDir, 'package.json')).version,
    manifest: readJson(path.join(ext, 'manifest.json')).version,
    polyfill: /version:\s*'([^']+)'/.exec(fs.readFileSync(path.join(ext, 'polyfill.js'), 'utf8'))[1],
    readme: /Bundled extension:\*\*\s*([0-9.]+)/.exec(fs.readFileSync(path.join(appDir, 'README.md'), 'utf8'))[1],
    readmeRu: /Bundled extension:\*\*\s*([0-9.]+)/.exec(fs.readFileSync(path.join(appDir, 'README.ru.md'), 'utf8'))[1],
    docs: new RegExp(EXT_VERSION.replace(/\./g, '\\.')).test(fs.readFileSync(path.join(ext, 'docs', 'index.html'), 'utf8')),
    bundle: fs.existsSync(path.join(ext, bundle)),
    appOnly: fs.readFileSync(path.join(ext, 'LICENSE'), 'utf8'),
    mainWorld: readJson(path.join(ext, 'pake-main-world.json')),
    mainWorldRaw: fs.readFileSync(path.join(ext, 'pake-main-world.json'), 'utf8'),
  };
}

afterEach(function () {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
});

describe('desktop sync tool', function () {
  test('копирует dist, обновляет версии, сохраняет app-only файлы и собирает бандл', function () {
    const dist = makeDist();
    const ds = makeApp('deepseek', 'pake-bundle.deepseek.js', '2.4.2');
    const google = makeApp('google', 'pake-bundle.google.js', '2.4.2');

    const out = runSync(['--dist', dist, '--deepseek', ds, '--google', google]);
    expect(out).toContain('OK: 2 app(s) synced');

    const a = versions(ds, 'pake-bundle.deepseek.js');
    expect(a).toEqual({
      app: '1.0.0',
      manifest: EXT_VERSION,
      polyfill: EXT_VERSION,
      readme: EXT_VERSION,
      readmeRu: EXT_VERSION,
      docs: true,
      bundle: true,
      appOnly: 'keep me\n',
      mainWorld: { platform: 'deepseek', scripts: MAIN_WORLD.deepseek },
      mainWorldRaw: JSON.stringify({ platform: 'deepseek', scripts: MAIN_WORLD.deepseek }, null, 2) + '\n',
    });
    const g = versions(google, 'pake-bundle.google.js');
    expect(g.manifest).toBe(EXT_VERSION);
    expect(g.mainWorld).toEqual({ platform: 'google-search', scripts: MAIN_WORLD['google-search'] });
    expect(g.mainWorldRaw).toBe(
      JSON.stringify({ platform: 'google-search', scripts: MAIN_WORLD['google-search'] }, null, 2) + '\n'
    );
  });

  test('идемпотентен: повторный прогон не портит версии', function () {
    const dist = makeDist();
    const ds = makeApp('deepseek', 'pake-bundle.deepseek.js', '2.4.2');
    const google = makeApp('google', 'pake-bundle.google.js', '2.4.2');

    runSync(['--dist', dist, '--deepseek', ds, '--google', google]);
    const out = runSync(['--dist', dist, '--deepseek', ds, '--google', google]);
    expect(out).toContain('(already)');
    expect(versions(ds, 'pake-bundle.deepseek.js').readme).toBe(EXT_VERSION);
    expect(versions(ds, 'pake-bundle.deepseek.js').mainWorld.scripts).toEqual(MAIN_WORLD.deepseek);
  });

  test('dry-run не меняет файлы', function () {
    const dist = makeDist();
    const ds = makeApp('deepseek', 'pake-bundle.deepseek.js', '2.4.2');
    const google = makeApp('google', 'pake-bundle.google.js', '2.4.2');

    const mainWorldFile = path.join(ds, 'ai-context-monitor', 'pake-main-world.json');
    const before = fs.readFileSync(mainWorldFile, 'utf8');

    const out = runSync(['--dry-run', '--dist', dist, '--deepseek', ds, '--google', google]);
    expect(out).toContain('DRY-RUN');
    expect(out).toContain('pake-main-world.json: 13 scripts (platform deepseek) [dry-run, not written]');
    expect(fs.readFileSync(mainWorldFile, 'utf8')).toBe(before);
    expect(versions(ds, 'pake-bundle.deepseek.js').manifest).toBe('2.4.2');
    expect(versions(ds, 'pake-bundle.deepseek.js').polyfill).toBe('2.4.2');
  });

  test('удаляет stale-файлы прошлой раскладки, сохраняя app-only и dist', function () {
    const dist = makeDist();
    const ds = makeApp('deepseek', 'pake-bundle.deepseek.js', '2.4.2');
    const google = makeApp('google', 'pake-bundle.google.js', '2.4.2');
    const ext = path.join(ds, 'ai-context-monitor');

    write(path.join(ext, 'core', 'old-intercept.js'), 'stale\n');
    write(path.join(ext, 'stale-top.js'), 'stale\n');
    write(path.join(ext, 'polyfill.js'), "return { version: '2.4.2', manifest_version: 3 };\n");

    // dry-run только сообщает, но не удаляет.
    const dry = runSync(['--dry-run', '--dist', dist, '--deepseek', ds, '--google', google]);
    expect(dry).toContain('pruned 2');
    expect(fs.existsSync(path.join(ext, 'stale-top.js'))).toBe(true);

    const out = runSync(['--dist', dist, '--deepseek', ds, '--google', google]);
    expect(out).toContain('pruned 2');
    expect(fs.existsSync(path.join(ext, 'stale-top.js'))).toBe(false);
    expect(fs.existsSync(path.join(ext, 'core'))).toBe(false);          // пустой каталог удалён
    expect(fs.existsSync(path.join(ext, 'content.js'))).toBe(true);     // dist скопирован
    expect(fs.existsSync(path.join(ext, 'polyfill.js'))).toBe(true);    // app-only сохранён
    expect(versions(ds, 'pake-bundle.deepseek.js').appOnly).toBe('keep me\n');
    expect(versions(ds, 'pake-bundle.deepseek.js').manifest).toBe(EXT_VERSION);
  });
});
