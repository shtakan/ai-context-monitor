/**
 * P2-4b: релизные ассеты — Firefox ZIP, source ZIP, SHA256SUMS.
 *
 * Инструменты гоняются на временных деревьях (--root/--dist/--out), поэтому
 * тест не зависит от собранного dist и не трогает реальные файлы. Для source
 * ZIP создаётся настоящий git-репозиторий: список файлов берётся из
 * `git ls-files`, как в релизном workflow.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync, execFileSync } = require('child_process');

const { readZipEntries } = require('./helpers/zip-read.js');

const ROOT = path.join(__dirname, '..');
const FIREFOX = path.join(ROOT, 'tools', 'package-firefox.mjs');
const SOURCE = path.join(ROOT, 'tools', 'package-source.mjs');
const SUMS = path.join(ROOT, 'tools', 'release-checksums.mjs');

function writeTree(root, files) {
  for (const rel of Object.keys(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel], 'utf8');
  }
}

function run(args) {
  return spawnSync(process.execPath, args, { encoding: 'utf8' });
}

function jsonOf(res) {
  return JSON.parse(res.stdout);
}

describe('P2-4b: package-firefox', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-ff-'));
    writeTree(tmp, {
      LICENSE: 'MIT\n',
      'dist-firefox/manifest.json': JSON.stringify({
        version: '9.9.9',
        background: { scripts: ['background.js'] }
      }),
      'dist-firefox/background.js': "console.log('bg');\n",
      'dist-firefox/core/x.js': "console.log('x');\n",
      'dist-firefox/options/options.html': '<html></html>\n',
      'dist-firefox/core/x.js.map': '{"version":3}\n'
    });
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('собирает ZIP из dist-firefox: файлы, LICENSE, без *.map', function () {
    const out = path.join(tmp, 'ff.zip');
    const res = run([FIREFOX, '--root', tmp, '--dist', path.join(tmp, 'dist-firefox'),
      '--out', out, '--json']);

    expect(res.status).toBe(0);
    const info = jsonOf(res);
    expect(info.version).toBe('9.9.9');
    expect(info.skippedMaps).toBe(1);

    const names = readZipEntries(fs.readFileSync(out)).map((e) => e.name).sort();
    expect(names).toEqual([
      'LICENSE',
      'background.js',
      'core/x.js',
      'manifest.json',
      'options/options.html'
    ]);
  });

  test('падает, если manifest без background.scripts (перепутаны dist/)', function () {
    fs.writeFileSync(path.join(tmp, 'dist-firefox', 'manifest.json'),
      JSON.stringify({ version: '9.9.9', background: { service_worker: 'background.js' } }), 'utf8');

    const res = run([FIREFOX, '--root', tmp, '--dist', path.join(tmp, 'dist-firefox'),
      '--out', path.join(tmp, 'ff.zip')]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('background.scripts');
  });
});

describe('P2-4b: package-source', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-src-'));
    writeTree(tmp, {
      'BUILD_INSTRUCTIONS.md': '# build\n',
      'LICENSE': 'MIT\n',
      'README.md': '# readme\n',
      'build.mjs': '// build\n',
      'eslint.config.mjs': 'export default [];\n',
      'manifest.json': JSON.stringify({ version: '9.9.9' }),
      'package.json': JSON.stringify({ version: '9.9.9' }),
      'package-lock.json': '{}\n',
      'tsconfig.json': '{}\n',
      'core/content.ts': '// content\n',
      'core/extra.ts': '// extra\n',
      'utils/x.ts': '// x\n',
      'types/a.d.ts': 'declare const a: 1;\n',
      'adapters/a.ts': '// a\n',
      'docs/index.html': '<html></html>\n',
      'docs/screenshots/shot.png': 'png\n',
      'docs/decisions/adr.md': '# adr\n',
      'tests/skip.test.js': '// test\n',
      'tools/skip.mjs': '// tool\n',
      'tools/package-firefox.mjs': '// release packager\n',
      'tools/package-chrome.mjs': '// shared zip writer\n',
      '.github/workflows/lint.yml': 'name: Lint\n',
      'STATE.md': '# state\n',
      'SESSION-HANDOFF.md': '# handoff\n'
    });
    execFileSync('git', ['init', '-q'], { cwd: tmp });
    execFileSync('git', ['add', '-A'], { cwd: tmp });
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('берёт исходники по белому списку: без tests/.github и служебных tools; release-упаковщики включены', function () {
    const out = path.join(tmp, 'source.zip');
    const res = run([SOURCE, '--root', tmp, '--out', out, '--json']);

    expect(res.status).toBe(0);
    const names = readZipEntries(fs.readFileSync(out)).map((e) => e.name).sort();
    expect(names).toContain('build.mjs');
    expect(names).toContain('core/content.ts');
    expect(names).toContain('docs/index.html');
    expect(names).toContain('docs/screenshots/shot.png');
    expect(names).toContain('tools/package-firefox.mjs');
    expect(names).toContain('tools/package-chrome.mjs');
    expect(names).not.toContain('tests/skip.test.js');
    expect(names).not.toContain('tools/skip.mjs');
    expect(names).not.toContain('.github/workflows/lint.yml');
    expect(names).not.toContain('docs/decisions/adr.md');
    expect(names).not.toContain('STATE.md');
    expect(names).not.toContain('SESSION-HANDOFF.md');
  });

  test('падает, если в дереве нет обязательного build.mjs', function () {
    fs.rmSync(path.join(tmp, 'build.mjs'));
    execFileSync('git', ['add', '-A'], { cwd: tmp });

    const res = run([SOURCE, '--root', tmp, '--out', path.join(tmp, 'source.zip')]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('build.mjs');
  });
});

describe('P2-4b: release-checksums', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-sums-'));
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('пишет sha256 в формате sha256sum -c и в порядке аргументов', function () {
    const a = path.join(tmp, 'ai-context-monitor-v9.9.9.zip');
    const b = path.join(tmp, 'source-code-9.9.9.zip');
    fs.writeFileSync(a, 'aaa', 'utf8');
    fs.writeFileSync(b, 'bbb', 'utf8');
    const out = path.join(tmp, 'SHA256SUMS.txt');

    const res = run([SUMS, '--out', out, a, b]);
    expect(res.status).toBe(0);

    const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
    const lines = fs.readFileSync(out, 'utf8').trim().split('\n');
    expect(lines).toEqual([
      hash('aaa') + '  ai-context-monitor-v9.9.9.zip',
      hash('bbb') + '  source-code-9.9.9.zip'
    ]);
  });

  test('падает на отсутствующем файле', function () {
    const res = run([SUMS, '--out', path.join(tmp, 'SHA256SUMS.txt'), path.join(tmp, 'nope.zip')]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('нет файла');
  });
});
