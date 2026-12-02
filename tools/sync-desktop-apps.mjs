#!/usr/bin/env node
/**
 * sync-desktop-apps.mjs — синхронизация собранного расширения в два Pake-приложения.
 *
 * Что делает (по каждому приложению):
 *   1) копирует содержимое dist/ в <app>/ai-context-monitor/ (перезапись, без удаления
 *      app-only файлов: polyfill.js, pake-bundle.*.js);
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
 *   node tools/sync-desktop-apps.mjs --msi
 *   node tools/sync-desktop-apps.mjs --deepseek <path> --google <path>
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
    bundle: 'pake-bundle.deepseek.js',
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
  const opts = { dryRun: false, msi: false, help: false, dirs: {}, dist: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--msi') opts.msi = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--dist') opts.dist = argv[++i];
    else if (arg === '--deepseek') opts.dirs.deepseek = argv[++i];
    else if (arg === '--google') opts.dirs.google = argv[++i];
    else throw new Error('unknown argument: ' + arg);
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
    console.log('Usage: node tools/sync-desktop-apps.mjs [--dry-run] [--msi] ' +
      '[--dist <path>] [--deepseek <path>] [--google <path>]');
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

  console.log((opts.dryRun ? 'DRY-RUN ' : '') + 'sync extension ' + extVersion + ' → desktop apps');
  const results = [];
  for (const app of APPS) {
    console.log('\n== ' + app.label + ' ==');
    const r = syncApp(app, distDir, extVersion, opts);
    results.push(r);
    console.log('  app ' + r.appVersion + ', extension ' + r.oldExt + ' → ' + r.extVersion +
      ', files ' + r.copied);
    for (const v of r.versions) {
      console.log('  ' + path.basename(v.file) + ': ' + v.before + ' → ' + v.after +
        (v.changed ? '' : ' (already)'));
    }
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
