/**
 * P1-3: release-tools behavior — bump-version, catch-repin, package-chrome.
 *
 * Все тесты работают на временных фикстурах (os.tmpdir()), продукт не читают:
 * bump-версии и CHANGELOG, идемпотентный re-pin и ZIP-сборка проверяются на
 * копиях минимального дерева.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const BUMP = path.join(ROOT, 'tools', 'bump-version.mjs');
const REPIN = path.join(ROOT, 'tools', 'repin-catch-whitelist.mjs');
const REPIN_CONSOLE = path.join(ROOT, 'tools', 'repin-console-allow.mjs');
const PACKAGE = path.join(ROOT, 'tools', 'package-chrome.mjs');

/** Минимальный читатель ZIP (central directory) — тест не импортирует ESM-модуль. */
function readZipEntries(zip) {
  const out = [];
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('ZIP: нет EOCD');
  const count = zip.readUInt16LE(eocd + 10);
  let ptr = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(ptr + 10);
    const compSize = zip.readUInt32LE(ptr + 20);
    const nameLen = zip.readUInt16LE(ptr + 28);
    const extraLen = zip.readUInt16LE(ptr + 30);
    const commentLen = zip.readUInt16LE(ptr + 32);
    const localOffset = zip.readUInt32LE(ptr + 42);
    const name = zip.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = zip.slice(dataStart, dataStart + compSize);
    out.push({ name, data: method === 0 ? raw : zlib.inflateRawSync(raw) });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function makeTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-release-'));
}

function write(root, rel, text) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf8');
}

function read(root, rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function runNode(file, args) {
  return spawnSync(process.execPath, [file].concat(args), { encoding: 'utf8' });
}

function cleanup(root) {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { void e; }
}

function makeBumpFixture() {
  const root = makeTemp();
  write(root, 'manifest.json', '{\n  "name": "x",\n  "version": "1.2.3"\n}\n');
  write(root, 'package.json', '{\n  "name": "x",\n  "version": "1.2.3"\n}\n');
  write(root, 'package-lock.json', JSON.stringify({
    name: 'x',
    version: '1.2.3',
    lockfileVersion: 3,
    packages: {
      '': {
        version: '1.2.3'
      },
      'node_modules/cacheable': {
        version: '1.2.3',
        resolved: 'https://registry.npmjs.org/cacheable/-/cacheable-1.2.3.tgz',
        integrity: 'sha512-fixture-transitive-integrity',
        dev: true,
        dependencies: {
          '@cacheable/utils': '^1.2.3'
        }
      }
    }
  }, null, 2) + '\n');
  write(root, 'README.md', '# X 1.2.3\n\nDownload ai-context-monitor-v1.2.3.zip\n');
  write(root, 'README.en.md', '# X 1.2.3\n');
  write(root, 'BUILD_INSTRUCTIONS.md', '# Build 1.2.3\n\nsource-code-1.2.3.zip\n');
  write(root, 'docs/README.md', 'version **1.2.3**\n');
  write(root, 'docs/index.html', '<span>Версия</span> 1.2.3</span>\n');
  write(root, 'CHANGELOG.md', '# Changelog\n\n## [1.2.3] - 2026-01-01\n\n### Fixed\n\n- old\n');
  write(root, 'tests/version-hygiene.test.js',
    "const topEntry = { version: '1.2.3', date: '2026-01-01' };\n" +
    "expect(manifest.version).toBe('1.2.3');\n" +
    "expect(topEntry.date).toBe('2026-01-01');\n" +
    "expect(top).toBe('## [1.2.3] - 2026-01-01');\n");
  write(root, 'core/a.ts', 'function a() {\n  try { b(); } catch (e) { }\n}\n');
  write(root, 'tests/fixtures/catch-whitelist.json', JSON.stringify({
    schema: 'ai-cm/catch-whitelist@1',
    totalEntries: 1,
    groups: [{ file: 'core/a.ts', category: 'noop', lines: [2], reason: 'noop' }]
  }, null, 2) + '\n');
  return root;
}

describe('P1-3: bump-version', () => {
  let root;
  beforeEach(function () { root = makeBumpFixture(); });
  afterEach(function () { cleanup(root); });

  test('обновляет manifest/package/lock, доки, тесты, CHANGELOG и делает repin', function () {
    const res = runNode(BUMP, ['1.3.0', '--date', '2026-02-02', '--root', root]);
    expect(res.status).toBe(0);
    expect(JSON.parse(read(root, 'manifest.json')).version).toBe('1.3.0');
    expect(JSON.parse(read(root, 'package.json')).version).toBe('1.3.0');
    const lock = JSON.parse(read(root, 'package-lock.json'));
    expect(lock.version).toBe('1.3.0');
    expect(lock.packages[''].version).toBe('1.3.0');
    expect(read(root, 'README.md')).toContain('1.3.0');
    expect(read(root, 'README.md')).not.toContain('1.2.3');
    expect(read(root, 'BUILD_INSTRUCTIONS.md')).toContain('source-code-1.3.0.zip');
    expect(read(root, 'CHANGELOG.md')).toContain('## [1.3.0] - 2026-02-02');
    const test = read(root, 'tests/version-hygiene.test.js');
    expect(test).toContain("expect(topEntry.date).toBe('2026-02-02')");
    expect(test).toContain("expect(top).toBe('## [1.3.0] - 2026-02-02')");
    expect(test).not.toContain('1.2.3');
  });

  test('package-lock: транзитивные пакеты с той же версией не переписываются', function () {
    const before = JSON.parse(read(root, 'package-lock.json'));
    const res = runNode(BUMP, ['1.3.0', '--date', '2026-02-02', '--root', root]);
    expect(res.status).toBe(0);
    const lock = JSON.parse(read(root, 'package-lock.json'));
    expect(lock.version).toBe('1.3.0');
    expect(lock.packages[''].version).toBe('1.3.0');
    const transitive = lock.packages['node_modules/cacheable'];
    expect(transitive).toEqual(before.packages['node_modules/cacheable']);
    expect(transitive.version).toBe('1.2.3');
    expect(transitive.resolved).toBe('https://registry.npmjs.org/cacheable/-/cacheable-1.2.3.tgz');
    expect(transitive.integrity).toBe('sha512-fixture-transitive-integrity');
  });

  test('dry-run не пишет файлы', function () {
    const before = read(root, 'manifest.json');
    const res = runNode(BUMP, ['1.3.0', '--date', '2026-02-02', '--root', root, '--dry-run']);
    expect(res.status).toBe(0);
    expect(read(root, 'manifest.json')).toBe(before);
  });

  test('невалидная версия/дата — exit 2, файлы не тронуты', function () {
    const badVersion = runNode(BUMP, ['1.3', '--date', '2026-02-02', '--root', root]);
    expect(badVersion.status).toBe(2);
    const badDate = runNode(BUMP, ['1.3.0', '--date', '2026-2-2', '--root', root]);
    expect(badDate.status).toBe(2);
    expect(JSON.parse(read(root, 'manifest.json')).version).toBe('1.2.3');
  });
});

describe('P1-3: repin-catch-whitelist', () => {
  let root;

  function writeCatchFile(lines) {
    write(root, 'core/a.ts', lines.join('\n') + '\n');
  }

  function writeV2() {
    write(root, 'tests/fixtures/catch-whitelist.json', JSON.stringify({
      schema: 'ai-cm/catch-whitelist@2',
      totalEntries: 2,
      groups: [{ file: 'core/a.ts', category: 'noop', keys: ['a#catch-empty#0', 'a#catch-empty#1'], reason: 'noop' }]
    }, null, 2) + '\n');
  }

  beforeEach(function () {
    root = makeTemp();
    writeV2();
    writeCatchFile(['function a() {', '  try { b(); } catch (e) { }', '  try { c(); } catch (e) { }', '}']);
  });
  afterEach(function () { cleanup(root); });

  test('сдвиг строк не меняет ключи, повторный запуск идемпотентен', function () {
    writeCatchFile(['', '', 'function a() {', '  try { b(); } catch (e) { }', '  try { c(); } catch (e) { }', '}']);
    const first = runNode(REPIN, ['--root', root, '--json']);
    expect(first.status).toBe(0);
    let data = JSON.parse(read(root, 'tests/fixtures/catch-whitelist.json'));
    expect(data.groups[0].keys).toEqual(['a#catch-empty#0', 'a#catch-empty#1']);
    const second = runNode(REPIN, ['--root', root, '--json']);
    expect(second.status).toBe(0);
    data = JSON.parse(read(root, 'tests/fixtures/catch-whitelist.json'));
    expect(data.groups[0].keys).toEqual(['a#catch-empty#0', 'a#catch-empty#1']);
  });

  test('v1 мигрирует в v2 по AST-ключам', function () {
    write(root, 'tests/fixtures/catch-whitelist.json', JSON.stringify({
      schema: 'ai-cm/catch-whitelist@1',
      totalEntries: 2,
      groups: [{ file: 'core/a.ts', category: 'noop', lines: [2, 3], reason: 'noop' }]
    }, null, 2) + '\n');
    const res = runNode(REPIN, ['--root', root, '--json']);
    expect(res.status).toBe(0);
    const data = JSON.parse(read(root, 'tests/fixtures/catch-whitelist.json'));
    expect(data.schema).toBe('ai-cm/catch-whitelist@2');
    expect(data.groups[0].keys).toEqual(['a#catch-empty#0', 'a#catch-empty#1']);
    expect(data.groups[0].lines).toBeUndefined();
  });

  test('добавленный catch — exit 1, whitelist не переписан молча', function () {
    const before = read(root, 'tests/fixtures/catch-whitelist.json');
    writeCatchFile(['function a() {', '  try { b(); } catch (e) { }', '  try { c(); } catch (e) { }', '  try { d(); } catch (e) { }', '}']);
    const res = runNode(REPIN, ['--root', root, '--json']);
    expect(res.status).toBe(1);
    expect(read(root, 'tests/fixtures/catch-whitelist.json')).toBe(before);
  });

  test('--check на сдвиге строк — exit 0, файл не изменён', function () {
    writeCatchFile(['', 'function a() {', '  try { b(); } catch (e) { }', '  try { c(); } catch (e) { }', '}']);
    const before = read(root, 'tests/fixtures/catch-whitelist.json');
    const res = runNode(REPIN, ['--root', root, '--check', '--json']);
    expect(res.status).toBe(0);
    expect(read(root, 'tests/fixtures/catch-whitelist.json')).toBe(before);
  });
});

describe('P1-3: repin-console-allow', () => {
  let root;
  const ALLOW = 'tests/fixtures/console-log-allow.json';

  function writeConsoleFile(lines) {
    write(root, 'core/a.ts', lines.join('\n') + '\n');
  }

  function writeV2() {
    write(root, ALLOW, JSON.stringify({
      schema: 'ai-cm/console-log-allow@2',
      totalEntries: 1,
      groups: [{ file: 'core/a.ts', category: 'test', keys: ['<top>#console.log#0'], reason: 'test' }]
    }, null, 2) + '\n');
  }

  beforeEach(function () {
    root = makeTemp();
    writeV2();
    writeConsoleFile(["console.log('x');"]);
  });
  afterEach(function () { cleanup(root); });

  test('сдвиг строк не меняет ключ', function () {
    writeConsoleFile(['', "console.log('x');"]);
    const res = runNode(REPIN_CONSOLE, ['--root', root, '--gate', 'log', '--check', '--json']);
    expect(res.status).toBe(0);
    const data = JSON.parse(read(root, ALLOW));
    expect(data.groups[0].keys).toEqual(['<top>#console.log#0']);
  });

  test('v1 мигрирует в v2 по AST-ключу', function () {
    write(root, ALLOW, JSON.stringify({
      schema: 'ai-cm/console-log-allow@1',
      totalEntries: 1,
      groups: [{ file: 'core/a.ts', category: 'test', lines: [1], reason: 'test' }]
    }, null, 2) + '\n');
    const res = runNode(REPIN_CONSOLE, ['--root', root, '--gate', 'log', '--json']);
    expect(res.status).toBe(0);
    const data = JSON.parse(read(root, ALLOW));
    expect(data.schema).toBe('ai-cm/console-log-allow@2');
    expect(data.groups[0].keys).toEqual(['<top>#console.log#0']);
  });

  test('новый console.log — exit 1, allowlist не переписан', function () {
    writeConsoleFile(["console.log('x');", "console.log('y');"]);
    const before = read(root, ALLOW);
    const res = runNode(REPIN_CONSOLE, ['--root', root, '--gate', 'log', '--json']);
    expect(res.status).toBe(1);
    expect(read(root, ALLOW)).toBe(before);
  });
});

describe('P1-3: package-chrome', () => {
  let root;

  beforeEach(function () {
    root = makeTemp();
    write(root, 'dist/manifest.json', JSON.stringify({
      manifest_version: 3,
      version: '1.2.3',
      background: { service_worker: 'background.js' }
    }, null, 2));
    write(root, 'dist/background.js', 'console.log(1);\n');
    write(root, 'dist/content.js', 'console.log(2);\n');
    write(root, 'dist/options/options.html', '<html></html>\n');
    write(root, 'dist/content.js.map', '{"version":3}\n');
    write(root, 'LICENSE', 'MIT\n');
  });
  afterEach(function () { cleanup(root); });

  function packageOnce(out) {
    const res = runNode(PACKAGE, ['--root', root, '--out', out, '--json']);
    expect(res.status).toBe(0);
    return JSON.parse(res.stdout);
  }

  test('ZIP: map исключён, LICENSE добавлен, JS посчитан', function () {
    const out = path.join(root, 'out.zip');
    const report = packageOnce(out);
    expect(report.entries).toBe(5);
    expect(report.js).toBe(2);
    expect(report.skippedMaps).toBe(1);
    const names = readZipEntries(fs.readFileSync(out)).map((e) => e.name).sort();
    expect(names).toEqual(['LICENSE', 'background.js', 'content.js', 'manifest.json', 'options/options.html']);
  });

  test('ZIP детерминирован (байт-в-байт при повторной сборке)', function () {
    const a = path.join(root, 'a.zip');
    const b = path.join(root, 'b.zip');
    packageOnce(a);
    packageOnce(b);
    expect(fs.readFileSync(a).equals(fs.readFileSync(b))).toBe(true);
  });

  test('не rewired manifest — exit 1', function () {
    write(root, 'dist/manifest.json', JSON.stringify({ version: '1.2.3' }));
    const res = runNode(PACKAGE, ['--root', root, '--out', path.join(root, 'bad.zip')]);
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/service_worker/);
  });
});
