#!/usr/bin/env node
/**
 * sync-desktop-apps.mjs — синхронизация собранного расширения в два Pake-приложения.
 *
 * Что делает (по каждому приложению):
 *   1) копирует содержимое dist/ в <app>/ai-context-monitor/ (перезапись) и удаляет
 *      stale-файлы прошлых версий; app-only файлы (polyfill.js, pake-bundle.*.js,
 *      LICENSE) сохраняются;
 *   2) обновляет версию расширения в polyfill.js и README/README.ru (Bundled extension);
 *   3) пересобирает Pake-бандл (build-pake-bundle.js) и проверяет синтаксис;
 *   4) запускает scripts/check-version-sync.mjs.
 *
 * MSI по умолчанию НЕ собирается (долго, требует Pake/Rust): команда печатается.
 * С --msi запускается Pake для обоих приложений.
 *
 * Использование:
 *   node tools/sync-desktop-apps.mjs --dry-run
 *   node tools/sync-desktop-apps.mjs
 *   node tools/sync-desktop-apps.mjs --check   (read-only аудит dist ↔ app)
 *   node tools/sync-desktop-apps.mjs --msi
 *   node tools/sync-desktop-apps.mjs --deepseek <path> --google <path>
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const SEMVER = String.raw`\d+\.\d+\.\d+`;

const APPS = [
  {
    id: 'deepseek',
    label: 'DeepSeek-Monitor',
    dir: path.join(os.homedir(), 'Desktop', '~AI~', 'ai-desktop-app'),
    platformId: 'deepseek',
    extraScripts: ['core/pdf-bytes.js'],
    bundle: 'pake-bundle.deepseek.js',
    bundleSymbols: ['window.AiCmPdf ='],
    pake: {
      url: 'https://chat.deepseek.com',
      name: 'DeepSeek-Monitor',
      identifier: 'com.deepseek.monitor',
      icon: '.\\icons\\app.png',
    },
  },
  {
    id: 'google',
    label: 'Google-AI-Monitor',
    dir: path.join(os.homedir(), 'Desktop', '~AI~', 'google-ai-desktop-app'),
    platformId: 'google-search',
    extraScripts: [],
    bundle: 'pake-bundle.google.js',
    pake: {
      url: 'https://www.google.com/search?udm=50',
      name: 'Google-AI-Monitor',
      identifier: 'com.shtakan.googleaimonitor',
      icon: '.\\icons\\img.png',
    },
  },
];

function parseArgs(argv) {
  const opts = { dryRun: false, check: false, msi: false, help: false, dirs: {}, dist: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--msi') opts.msi = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--dist') opts.dist = argv[++i];
    else if (arg === '--deepseek') opts.dirs.deepseek = argv[++i];
    else if (arg === '--google') opts.dirs.google = argv[++i];
    else throw new Error('unknown argument: ' + arg);
  }
  if (opts.check && (opts.dryRun || opts.msi)) {
    throw new Error('--check несовместим с --dry-run/--msi: это read-only аудит');
  }
  return opts;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error('cannot read JSON ' + file + ': ' + error.message);
  }
}

const MAIN_WORLD_JSON = 'pake-main-world.json';

/**
 * MAIN-world файлы приложения: platform.scripts из registry.json + явные
 * app-специфичные extras (например, core/pdf-bytes.js для Pake-бандла).
 * Extras вставляются сразу после utils/debug.js; уже присутствующие в registry
 * не дублируются.
 */
function mainWorldScripts(app) {
  const registry = readJson(path.join(ROOT, 'core', 'platforms', 'registry.json'));
  const platform = (registry.platforms || []).find((entry) => entry.id === app.platformId);
  if (!platform) {
    throw new Error('platform "' + app.platformId + '" not found in core/platforms/registry.json');
  }
  if (!Array.isArray(platform.scripts) || platform.scripts.length === 0) {
    throw new Error('core/platforms/registry.json: ' + app.platformId + ': scripts[] is empty');
  }

  const scripts = platform.scripts.slice();
  const extras = (app.extraScripts || []).filter((rel) => !scripts.includes(rel));
  if (extras.length) {
    const anchor = scripts.indexOf('utils/debug.js');
    if (anchor === -1) {
      throw new Error('core/platforms/registry.json: ' + app.platformId +
        ': utils/debug.js not found, cannot insert extras');
    }
    scripts.splice(anchor + 1, 0, ...extras);
  }
  return scripts;
}

function mainWorldDocument(app) {
  return { platform: app.platformId, scripts: mainWorldScripts(app) };
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error('cannot read ' + file + ': ' + error.message);
  }
}

function writeText(file, text, dryRun) {
  if (!dryRun) fs.writeFileSync(file, text, 'utf8');
}

/** Копирует содержимое src в dest (как Copy-Item src/* dest -Recurse -Force). */
function copyContents(src, dest, dryRun) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  let copied = 0;
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (!dryRun) fs.cpSync(from, to, { recursive: true, force: true });
    copied += entry.isDirectory() ? countFiles(from) : 1;
  }
  return copied;
}

function countFiles(dir) {
  let n = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) n += countFiles(path.join(dir, entry.name));
    else n++;
  }
  return n;
}

/** Удаляет пустые каталоги внутри root (сам root не трогает). */
function removeEmptyDirs(root) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const abs = path.join(root, entry.name);
    removeEmptyDirs(abs);
    if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
  }
}

/**
 * Удаляет из appExt файлы, которых нет в dist: stale-файлы прошлых версий
 * (например, после clean-core path moves). App-only файлы сохраняются.
 * Возвращает список удалённых (или удаляемых в dry-run) путей.
 */
function pruneStale(distDir, appExt, dryRun) {
  const distFiles = new Set(listFiles(distDir));
  const removed = [];
  for (const rel of listFiles(appExt)) {
    if (isAppOnly(rel) || distFiles.has(rel)) continue;
    removed.push(rel);
    if (!dryRun) fs.rmSync(path.join(appExt, rel), { force: true });
  }
  if (!dryRun) removeEmptyDirs(appExt);
  return removed;
}

// ---------------------------------------------------------------------------
// --check: read-only аудит «dist → desktop app» (P2-6)
// ---------------------------------------------------------------------------

/**
 * Файлы внутри appExt, которых нет в dist и которые принадлежат приложению:
 * инжект-полифилл, собранный Pake-бандл и сгенерированный pake-main-world.json.
 * Всё остальное обязано совпадать с dist побайтово.
 */
const APP_ONLY_RE = [
  /^polyfill\.js$/,
  /^pake-bundle\.[^/]*\.js$/,
  /^pake-main-world\.json$/,
  /^LICENSE$/,
];
function isAppOnly(rel) {
  return APP_ONLY_RE.some((re) => re.test(rel));
}

function listFiles(dir, base) {
  const root = base || dir;
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(abs, root));
    else out.push(path.relative(root, abs).split(path.sep).join('/'));
  }
  return out.sort();
}

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Сравнение dist и appExt: missing (нет в приложении), extra (лишние), changed. */
function compareTrees(distDir, appExt) {
  const distFiles = listFiles(distDir).filter((rel) => !isAppOnly(rel));
  const appFiles = listFiles(appExt).filter((rel) => !isAppOnly(rel));
  const appSet = new Set(appFiles);
  const distSet = new Set(distFiles);
  const missing = distFiles.filter((rel) => !appSet.has(rel));
  const extra = appFiles.filter((rel) => !distSet.has(rel));
  const changed = [];
  for (const rel of distFiles) {
    if (!appSet.has(rel)) continue;
    if (sha256(path.join(distDir, rel)) !== sha256(path.join(appExt, rel))) changed.push(rel);
  }
  return { total: distFiles.length, missing, extra, changed };
}

/** Значение версии из точки (manifest/polyfill/README) с понятной ошибкой. */
function captureVersion(file, regex, label) {
  const text = readText(file);
  const match = text.match(regex);
  if (!match) throw new Error(path.basename(file) + ': ' + label + ' not found');
  return match[1];
}

/** `## [1.2.3] - дата` — заголовок последней записи CHANGELOG. */
function latestChangelogEntry(file) {
  const text = readText(file);
  const head = /^## \[(\d+\.\d+\.\d+)\]/m.exec(text);
  if (!head) return { version: '', section: '' };
  const start = head.index;
  const next = text.indexOf('\n## [', start + 1);
  return { version: head[1], section: text.slice(start, next === -1 ? undefined : next) };
}

function runVersionSync(appDir) {
  return spawnSync(process.execPath, [path.join('scripts', 'check-version-sync.mjs')], {
    cwd: appDir,
    encoding: 'utf8',
  });
}

/**
 * Read-only проверка одного приложения. Возвращает { issues, summary }.
 * Ничего не пишет и не собирает: bundle только синтаксически проверяется.
 */
function checkApp(app, distDir, extVersion, opts) {
  const dirArg = opts.dirs[app.id];
  const appDir = dirArg ? path.resolve(dirArg) : app.dir;
  const appExt = path.join(appDir, 'ai-context-monitor');
  const issues = [];

  for (const [label, file] of [
    ['app dir', appDir],
    ['ai-context-monitor/', appExt],
    ['ai-context-monitor/manifest.json', path.join(appExt, 'manifest.json')],
    ['package.json', path.join(appDir, 'package.json')],
    ['CHANGELOG.md', path.join(appDir, 'CHANGELOG.md')],
    ['README.md', path.join(appDir, 'README.md')],
    ['README.ru.md', path.join(appDir, 'README.ru.md')],
    ['polyfill.js', path.join(appExt, 'polyfill.js')],
  ]) {
    if (!fs.existsSync(file)) issues.push('missing ' + label + ': ' + file);
  }
  if (issues.length) return { app, appDir, issues, summary: null };

  const appVersion = String(readJson(path.join(appDir, 'package.json')).version || '');
  const appExtVersion = String(readJson(path.join(appExt, 'manifest.json')).version || '');

  const tree = compareTrees(distDir, appExt);
  if (tree.missing.length) {
    issues.push('not copied to app (' + tree.missing.length + '): ' + tree.missing.slice(0, 8).join(', ') +
      (tree.missing.length > 8 ? ' …' : ''));
  }
  if (tree.extra.length) {
    issues.push('stale files in app (' + tree.extra.length + '): ' + tree.extra.slice(0, 8).join(', ') +
      (tree.extra.length > 8 ? ' …' : ''));
  }
  if (tree.changed.length) {
    issues.push('changed since copy (' + tree.changed.length + '): ' + tree.changed.slice(0, 8).join(', ') +
      (tree.changed.length > 8 ? ' …' : ''));
  }

  const mainWorldPath = path.join(appExt, MAIN_WORLD_JSON);
  let expectedMainWorld = null;
  try {
    expectedMainWorld = mainWorldDocument(app);
  } catch (error) {
    issues.push(error.message);
  }
  if (!fs.existsSync(mainWorldPath)) {
    issues.push('missing generated ai-context-monitor/' + MAIN_WORLD_JSON +
      ' (run node tools/sync-desktop-apps.mjs in the extension repo)');
  } else if (expectedMainWorld) {
    try {
      const actual = readJson(mainWorldPath);
      const sameScripts = Array.isArray(actual.scripts) &&
        actual.scripts.length === expectedMainWorld.scripts.length &&
        actual.scripts.every((rel, index) => rel === expectedMainWorld.scripts[index]);
      if (actual.platform !== expectedMainWorld.platform || !sameScripts) {
        issues.push('ai-context-monitor/' + MAIN_WORLD_JSON + ' is stale vs ' +
          'core/platforms/registry.json (run node tools/sync-desktop-apps.mjs)');
      }
    } catch (error) {
      issues.push('ai-context-monitor/' + MAIN_WORLD_JSON + ': ' + error.message);
    }
  }

  if (appExtVersion !== extVersion) {
    issues.push('ai-context-monitor/manifest.json: ' + appExtVersion + ' != dist ' + extVersion);
  }

  for (const [label, file, regex] of [
    ['polyfill.js', path.join(appExt, 'polyfill.js'), /\bversion:\s*['"](\d+\.\d+\.\d+)['"]/],
    ['README.md', path.join(appDir, 'README.md'), /Bundled extension:\*\*\s*(\d+\.\d+\.\d+)/],
    ['README.ru.md', path.join(appDir, 'README.ru.md'), /Bundled extension:\*\*\s*(\d+\.\d+\.\d+)/],
  ]) {
    try {
      const value = captureVersion(file, regex, 'bundled extension version');
      if (value !== extVersion) issues.push(label + ': ' + value + ' != dist ' + extVersion);
    } catch (error) {
      issues.push(error.message);
    }
  }

  const changelog = latestChangelogEntry(path.join(appDir, 'CHANGELOG.md'));
  if (!changelog.version) {
    issues.push('CHANGELOG.md: no "## [X.Y.Z]" heading');
  } else {
    if (changelog.version !== appVersion) {
      issues.push('CHANGELOG.md: latest ' + changelog.version + ' != app ' + appVersion);
    }
    if (!changelog.section.includes(extVersion)) {
      issues.push('CHANGELOG.md: latest entry does not mention extension ' + extVersion);
    }
  }

  const bundlePath = path.join(appExt, app.bundle);
  if (!fs.existsSync(bundlePath)) {
    issues.push('missing bundle: ai-context-monitor/' + app.bundle);
  } else {
    const syntax = spawnSync(process.execPath, ['--check', bundlePath], { encoding: 'utf8' });
    if (syntax.status !== 0) {
      issues.push('bundle ' + app.bundle + ' does not parse: ' +
        String(syntax.stderr || syntax.stdout || '').trim().split('\n')[0]);
    }
    const bundleText = readText(bundlePath);
    for (const symbol of app.bundleSymbols || []) {
      if (!bundleText.includes(symbol)) {
        issues.push('bundle ' + app.bundle + ' is missing ' + symbol);
      }
    }
  }

  // Общий для обоих приложений gate версий: те же якоря, что в CI приложения.
  const sync = runVersionSync(appDir);
  if (sync.status !== 0) {
    const detail = String(sync.stderr || sync.stdout || '').trim().split('\n').slice(-2).join(' | ');
    issues.push('check-version-sync failed: ' + detail);
  }

  return {
    app,
    appDir,
    issues,
    summary: {
      appVersion,
      extVersion,
      files: tree.total,
      changed: tree.changed.length,
      missing: tree.missing.length,
      extra: tree.extra.length,
    },
  };
}

function runCheck(distDir, extVersion, opts) {
  console.log('CHECK desktop apps against dist ' + extVersion + ' (read-only)');
  let failed = 0;
  for (const app of APPS) {
    console.log('\n== ' + app.label + ' ==');
    const r = checkApp(app, distDir, extVersion, opts);
    if (r.summary) {
      const s = r.summary;
      console.log('  app ' + s.appVersion + ' | extension ' + s.extVersion);
      console.log('  files ' + s.files + ' | changed ' + s.changed + ' | missing ' + s.missing +
        ' | extra ' + s.extra);
    }
    if (r.issues.length === 0) {
      console.log('  versions: OK | changelog: OK | bundle: OK | version-sync: OK');
      continue;
    }
    failed += 1;
    for (const issue of r.issues) console.log('  DRIFT ' + issue);
  }
  if (failed) {
    console.error('\nCHECK failed: ' + failed + ' app(s) drifted from dist.');
    return 1;
  }
  console.log('\nCHECK OK: ' + APPS.length + ' app(s) match dist ' + extVersion + '.');
  return 0;
}

/**
 * Заменяет ровно один версионный литерал по regex с capture-группой prefix.
 * Возвращает { file, before, after, changed, matches }.
 */
function replaceVersion(file, regex, version, dryRun, label) {
  const text = readText(file);
  let matches = 0;
  let before = '';
  const out = text.replace(regex, function (match, prefix) {
    matches += 1;
    if (!before) {
      const m = new RegExp(SEMVER).exec(match);
      before = m ? m[0] : '';
    }
    return prefix + version;
  });
  if (!matches) throw new Error(file + ': ' + label + ' not found');
  const changed = out !== text;
  if (changed) writeText(file, out, dryRun);
  return { file, before: before || version, after: version, changed, matches };
}

function syncApp(app, distDir, extVersion, opts) {
  const dirArg = opts.dirs[app.id];
  const appDir = dirArg ? path.resolve(dirArg) : app.dir;
  const appExt = path.join(appDir, 'ai-context-monitor');
  const appManifestPath = path.join(appExt, 'manifest.json');
  const appPkgPath = path.join(appDir, 'package.json');

  if (!fs.existsSync(appExt)) throw new Error('missing ' + appExt);
  if (!fs.existsSync(appManifestPath)) throw new Error('missing ' + appManifestPath);
  if (!fs.existsSync(appPkgPath)) throw new Error('missing ' + appPkgPath);

  const appPkg = readJson(appPkgPath);
  const appVersion = String(appPkg.version || '');
  const oldExt = String(readJson(appManifestPath).version || '');
  if (!/^\d+\.\d+\.\d+$/.test(appVersion)) throw new Error(appPkgPath + ': bad app version');
  if (!/^\d+\.\d+\.\d+$/.test(oldExt)) throw new Error(appManifestPath + ': bad extension version');
  if (oldExt === extVersion) {
    console.warn('  WARN: extension version is not bumped (' + extVersion +
      '); this syncs code under the same version');
  }

  const copied = copyContents(distDir, appExt, opts.dryRun);
  const removed = pruneStale(distDir, appExt, opts.dryRun);

  // Список MAIN-world файлов для app-side build-pake-bundle.js. Файл лежит в
  // app-репозитории, потому что CI приложения собирает бандл без extension-репо.
  const mainWorld = mainWorldDocument(app);
  const mainWorldPath = path.join(appExt, MAIN_WORLD_JSON);
  writeText(mainWorldPath, JSON.stringify(mainWorld, null, 2) + '\n', opts.dryRun);

  const polyfill = replaceVersion(
    path.join(appExt, 'polyfill.js'),
    /(version:\s*['"])\d+\.\d+\.\d+(?=['"])/g,
    extVersion,
    opts.dryRun,
    'polyfill version literal',
  );
  const readme = replaceVersion(
    path.join(appDir, 'README.md'),
    /(\*\*Bundled extension:\*\*\s*)\d+\.\d+\.\d+/g,
    extVersion,
    opts.dryRun,
    'README Bundled extension',
  );
  const readmeRu = replaceVersion(
    path.join(appDir, 'README.ru.md'),
    /(\*\*Bundled extension:\*\*\s*)\d+\.\d+\.\d+/g,
    extVersion,
    opts.dryRun,
    'README.ru Bundled extension',
  );

  const result = {
    app,
    appDir,
    appVersion,
    oldExt,
    extVersion,
    copied,
    removed,
    mainWorld: { file: mainWorldPath, platform: mainWorld.platform, scripts: mainWorld.scripts },
    versions: [polyfill, readme, readmeRu],
    bundleBuilt: false,
    versionSync: false,
  };

  if (!opts.dryRun) {
    execFileSync(process.execPath, ['build-pake-bundle.js'], {
      cwd: appDir,
      stdio: 'inherit',
    });
    execFileSync(process.execPath, ['--check', path.join('ai-context-monitor', app.bundle)], {
      cwd: appDir,
      stdio: 'inherit',
    });
    execFileSync(process.execPath, [path.join('scripts', 'check-version-sync.mjs')], {
      cwd: appDir,
      stdio: 'inherit',
    });
    result.bundleBuilt = true;
    result.versionSync = true;
  }

  return result;
}

function pakeCommand(app, appVersion) {
  const p = app.pake;
  const args = [
    p.url,
    '--name', p.name,
    '--identifier', p.identifier,
    '--app-version', appVersion,
    '--icon', p.icon,
    '--inject', '.\\ai-context-monitor\\' + app.bundle,
  ];
  return { args };
}

function runMsi(app, appDir, appVersion, dryRun) {
  const cmd = pakeCommand(app, appVersion);
  if (dryRun) {
    console.log('  MSI (dry-run): pake ' + cmd.args.join(' '));
    return;
  }
  console.log('  MSI: pake ' + cmd.args.join(' '));
  const res = spawnSync('pake', cmd.args, {
    cwd: appDir,
    stdio: 'inherit',
    shell: true,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error('pake exited with ' + res.status);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node tools/sync-desktop-apps.mjs [--dry-run] [--check] [--msi] ' +
      '[--dist <path>] [--deepseek <path>] [--google <path>]\n' +
      '  --check  read-only аудит: hash dist ↔ app, версии, CHANGELOG, bundle, version-sync');
    return;
  }

  const distDir = opts.dist ? path.resolve(opts.dist) : DIST;
  const pkg = readJson(path.join(ROOT, 'package.json'));
  const distManifest = readJson(path.join(distDir, 'manifest.json'));
  const extVersion = String(distManifest.version || '');
  if (!/^\d+\.\d+\.\d+$/.test(extVersion)) throw new Error('dist/manifest.json: bad version');
  if (String(pkg.version) !== extVersion) {
    throw new Error('dist/manifest.json ' + extVersion + ' != package.json ' + pkg.version +
      ' — rebuild dist before syncing');
  }

  if (opts.check) {
    process.exitCode = runCheck(distDir, extVersion, opts);
    return;
  }

  console.log((opts.dryRun ? 'DRY-RUN ' : '') + 'sync extension ' + extVersion + ' → desktop apps');
  const results = [];
  for (const app of APPS) {
    console.log('\n== ' + app.label + ' ==');
    const r = syncApp(app, distDir, extVersion, opts);
    results.push(r);
    console.log('  app ' + r.appVersion + ', extension ' + r.oldExt + ' → ' + r.extVersion +
      ', files ' + r.copied + ', pruned ' + r.removed.length);
    for (const v of r.versions) {
      console.log('  ' + path.basename(v.file) + ': ' + v.before + ' → ' + v.after +
        (v.changed ? '' : ' (already)'));
    }
    console.log('  ' + MAIN_WORLD_JSON + ': ' + r.mainWorld.scripts.length + ' scripts (platform ' +
      r.mainWorld.platform + ')' + (opts.dryRun ? ' [dry-run, not written]' : ''));
    if (opts.dryRun) {
      console.log('  bundle: dry-run (would run build-pake-bundle.js + node --check)');
      console.log('  version sync: dry-run');
    } else {
      console.log('  bundle: built; version sync: OK');
    }
    if (opts.msi) runMsi(app, r.appDir, r.appVersion, opts.dryRun);
  }

  console.log('\nOK: ' + results.length + ' app(s) synced' +
    (opts.dryRun ? ' (dry-run, no files changed)' : '') + '.');
}

try {
  main();
} catch (error) {
  console.error('sync-desktop-apps: ' + (error && error.message ? error.message : error));
  process.exitCode = 1;
}
