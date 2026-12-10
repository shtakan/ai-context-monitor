#!/usr/bin/env node
/**
 * tools/dom-replay.mjs — offline replay корпуса DOM-фикстур через реальные адаптеры.
 *
 * Зачем: weekly-контур должен ловить дрейф селекторов/ролей/текста на сохранённых
 * снимках страниц, не поднимая браузер и не ходя в сеть. Корпус — выход
 * `tools/ai-cm-dom-snapshot-collector.js` (`meta`, `bodyOuterHTML`, `bodyInnerText`,
 * `counts`), по одному JSON на кейс.
 *
 * Как: jsdom парсит `bodyOuterHTML`, `tests/helpers/adapter-direct.js` загружает
 * настоящий адаптер (`adapters/*.ts`) через esbuild-hook, раннер снимает
 * `extractMessages()` / `countMessages()` / `getFullDialogText()` и сравнивает
 * результат с golden (`<case>.golden.json`) критериями accept-compare K1/K2.
 *
 * Команды:
 *   node tools/dom-replay.mjs                 # проверить корпус (exit 1 при drift)
 *   node tools/dom-replay.mjs --update        # перезаписать golden (осознанно)
 *   node tools/dom-replay.mjs --platform=qwen # только одна платформа
 *   node tools/dom-replay.mjs --report=out.json --json
 *
 * Выход: 0 — всё совпало (или golden обновлены), 1 — drift, 2 — ошибка запуска.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORPUS_ROOT = path.join(ROOT, 'tests', 'fixtures', 'dom');
const DEFAULT_REPORT = path.join(ROOT, 'dom-replay-report.json');
const MAX_CORPUS_BYTES = 5 * 1024 * 1024;
const SCHEMA = 'ai-cm-dom-replay/1';
const REPORT_SCHEMA = 'ai-cm-dom-replay-report/1';

/**
 * Пилот Фазы 2. Новые платформы добавляются здесь и получают адаптер/хост;
 * остальной раннер платформо-независим.
 */
const PLATFORMS = {
  qwen: {
    adapter: 'qwen-adapter',
    host: 'chat.qwen.ai',
    url: 'https://chat.qwen.ai/c/dom-fixture',
  },
  gemini: {
    adapter: 'gemini-adapter',
    host: 'gemini.google.com',
    url: 'https://gemini.google.com/app/dom-fixture',
  },
};

function installTsRequireHook() {
  const esbuild = require('esbuild');
  require.extensions['.ts'] = function loadTypeScript(module, filename) {
    const source = fs.readFileSync(filename, 'utf8');
    const { code } = esbuild.transformSync(source, {
      loader: 'ts',
      format: 'cjs',
      target: 'es2020',
      sourcefile: filename,
      sourcemap: 'inline',
    });
    module._compile(code, filename);
  };
}

installTsRequireHook();

const { JSDOM } = require('jsdom');
const { loadAdapter } = require('../tests/helpers/adapter-direct.js');
const { compareExports, roleHashOf, roleCounts } = require('./accept-compare.js');

/** Реальный общий хелпер контейнер-чистки (тот же, что в content-бандле). */
function loadExportBuilders() {
  const mod = require(path.join(ROOT, 'utils', 'export-text-builders.ts'));
  return (mod && mod.default) ? mod.default : mod;
}

const EXPORT_BUILDERS = loadExportBuilders();

function parseArgs(argv) {
  const args = {
    update: false,
    json: false,
    platform: '',
    caseName: '',
    report: DEFAULT_REPORT,
  };
  for (const arg of argv) {
    if (arg === '--update' || arg === '-u') { args.update = true; continue; }
    if (arg === '--json') { args.json = true; continue; }
    if (arg.startsWith('--platform=')) { args.platform = arg.slice('--platform='.length).trim(); continue; }
    if (arg.startsWith('--case=')) { args.caseName = arg.slice('--case='.length).trim(); continue; }
    if (arg.startsWith('--report=')) {
      const value = arg.slice('--report='.length).trim();
      if (value) args.report = path.resolve(process.cwd(), value);
      continue;
    }
    if (arg === '--help' || arg === '-h') { args.help = true; continue; }
    throw new Error('unknown option: ' + arg);
  }
  return args;
}

function usage() {
  return [
    'usage: node tools/dom-replay.mjs [--update] [--platform=<name>] [--case=<name>]',
    '                                  [--report=<file>] [--json]',
    '',
    'Corpus: tests/fixtures/dom/<platform>/<case>.json',
    'Golden: tests/fixtures/dom/<platform>/<case>.golden.json',
  ].join('\n');
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function toPosix(rel) {
  return rel.split(path.sep).join('/');
}

function listCases(args) {
  if (!fs.existsSync(CORPUS_ROOT)) throw new Error('corpus directory not found: ' + CORPUS_ROOT);
  const platforms = fs.readdirSync(CORPUS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !args.platform || name === args.platform)
    .sort();

  const cases = [];
  for (const platform of platforms) {
    if (!PLATFORMS[platform]) throw new Error('unsupported platform directory: ' + platform);
    const dir = path.join(CORPUS_ROOT, platform);
    const files = fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .filter((name) => name.indexOf('.golden.json') === -1)
      .filter((name) => !args.caseName || name === args.caseName + '.json')
      .sort();
    for (const name of files) {
      cases.push({
        platform,
        caseName: name.slice(0, -'.json'.length),
        fixture: path.join(dir, name),
        golden: path.join(dir, name.slice(0, -'.json'.length) + '.golden.json'),
      });
    }
  }
  return cases;
}

function readFixture(entry) {
  const raw = fs.readFileSync(entry.fixture, 'utf8');
  const fixture = JSON.parse(raw);
  const errors = [];
  if (!fixture || typeof fixture !== 'object') errors.push('JSON root is not an object');
  if (!fixture.meta || typeof fixture.meta !== 'object') errors.push('meta missing');
  if (typeof fixture.bodyOuterHTML !== 'string' || !fixture.bodyOuterHTML.trim()) {
    errors.push('bodyOuterHTML missing/empty');
  }
  if (!fixture.counts || typeof fixture.counts !== 'object') errors.push('counts missing');
  if (errors.length) throw new Error('invalid fixture: ' + errors.join('; '));

  const platform = PLATFORMS[entry.platform];
  const meta = fixture.meta;
  if (meta.platform && meta.platform !== entry.platform) {
    throw new Error('meta.platform=' + meta.platform + ' does not match directory ' + entry.platform);
  }
  let url = platform.url;
  if (meta.url) {
    let hostname = '';
    try { hostname = new URL(meta.url).hostname; } catch (e) { throw new Error('meta.url is not a valid URL: ' + meta.url); }
    if (hostname !== platform.host && !hostname.endsWith('.' + platform.host)) {
      throw new Error('meta.url host ' + hostname + ' is not allowed for ' + entry.platform);
    }
    url = meta.url;
  }
  return { fixture, url, bytes: Buffer.byteLength(raw, 'utf8') };
}

function installDom(dom) {
  const names = [
    'window', 'document', 'location', 'navigator', 'localStorage', 'sessionStorage',
    'CustomEvent', 'Node', 'Element', 'HTMLElement',
  ];
  const saved = new Map();
  for (const name of names) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  const values = {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    CustomEvent: dom.window.CustomEvent,
    Node: dom.window.Node,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
  };
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  return function restoreDom() {
    for (const [name, descriptor] of saved.entries()) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  };
}

function replayCase(entry, fixture, url) {
  // bodyOuterHTML коллектора включает сам <body …>; собираем документ целиком,
  // чтобы сохранить атрибуты body и не зависеть от setter'а outerHTML.
  const dom = new JSDOM('<!doctype html><html><head></head>' + fixture.bodyOuterHTML + '</html>', {
    url,
    // Никаких script/resource: корпус — статический DOM, сеть в replay запрещена.
    runScripts: undefined,
    resources: undefined,
    pretendToBeVisual: false,
  });
  let ctx = null;
  let restoreDom = null;
  try {
    restoreDom = installDom(dom);

    ctx = loadAdapter(PLATFORMS[entry.platform].adapter, {
      globals: { AiCmExportBuilders: EXPORT_BUILDERS },
    });

    const messages = ctx.adapter.extractMessages();
    const counts = roleCounts(messages);
    const fullText = ctx.adapter.getFullDialogText();
    return {
      schema: SCHEMA,
      platform: entry.platform,
      case: entry.caseName,
      fixture: toPosix(path.relative(ROOT, entry.fixture)),
      domSha256: sha256(fixture.bodyOuterHTML),
      messages,
      model: ctx.adapter.detectModel(),
      counts: {
        messages: messages.length,
        user: counts.user,
        assistant: counts.assistant,
        extractMessages: messages.length,
        countMessages: ctx.adapter.countMessages(),
        fullTextChars: fullText.length,
      },
      roles: {
        user: counts.user,
        assistant: counts.assistant,
        sequence: messages.map((m) => (m && m.role === 'user') ? 'u' : 'a').join(''),
      },
      roleHash: roleHashOf(messages),
    };
  } finally {
    try { if (ctx) ctx.cleanup(); } catch (e) { /* адаптер уже мог упасть */ }
    try { if (restoreDom) restoreDom(); } catch (e) { /* teardown jsdom */ }
    dom.window.close();
  }
}

function sameGolden(actual, goldenPath) {
  if (!fs.existsSync(goldenPath)) {
    return { ok: false, error: 'golden missing: ' + toPosix(path.relative(ROOT, goldenPath)) + ' (run --update)' };
  }
  let golden;
  try {
    golden = JSON.parse(fs.readFileSync(goldenPath, 'utf8'));
  } catch (e) {
    return { ok: false, error: 'golden is not valid JSON: ' + (e && e.message || e) };
  }
  const result = compareExports(golden, actual, { ignore: [] });
  return {
    ok: result.k1 && result.k2,
    k1: result.k1,
    k2: result.k2,
    firstDiff: result.firstDiff,
    sha256: result.sha256,
  };
}

function writeGolden(entry, actual) {
  fs.writeFileSync(entry.golden, JSON.stringify(actual, null, 2) + '\n', 'utf8');
}

function markdownReport(report) {
  const lines = [];
  lines.push('## DOM replay fixtures');
  lines.push('');
  lines.push('Total: ' + report.total + ' · passed: ' + report.passed + ' · failed: ' + report.failed);
  lines.push('');
  lines.push('| Platform | Case | Result | Messages | First diff |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const c of report.cases) {
    const result = c.ok ? 'ok' : (c.error ? 'ERROR' : 'DRIFT');
    const messages = c.counts && typeof c.counts.messages === 'number' ? String(c.counts.messages) : '—';
    const diff = c.error || c.firstDiff || '';
    lines.push('| ' + c.platform + ' | ' + c.case + ' | ' + result + ' | ' + messages + ' | ' + String(diff).replace(/\|/g, '\\|') + ' |');
  }
  return lines.join('\n') + '\n';
}

function printSummary(report, reportPath) {
  console.log('DOM replay: ' + report.passed + '/' + report.total + ' passed' +
    (report.updated ? ' (goldens updated)' : '') + (report.failed ? ', ' + report.failed + ' failed' : ''));
  for (const c of report.cases) {
    const status = c.ok ? 'ok' : (c.error ? 'ERROR' : 'DRIFT');
    const extra = c.ok
      ? (c.counts ? c.counts.messages + ' messages, ' + c.roles.user + 'u/' + c.roles.assistant + 'a, ' + c.roleHash : '')
      : (c.error || c.firstDiff || '');
    console.log('  ' + status.padEnd(5) + ' ' + c.platform + '/' + c.case + ' — ' + extra);
  }
  console.log('report: ' + toPosix(path.relative(process.cwd(), reportPath)));
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e && e.message || e));
    console.error(usage());
    return 2;
  }
  if (args.help) {
    console.log(usage());
    return 0;
  }

  let entries;
  try {
    entries = listCases(args);
  } catch (e) {
    console.error('dom-replay: ' + (e && e.message || e));
    return 2;
  }
  if (entries.length === 0) {
    console.error('dom-replay: no fixtures matched ' + CORPUS_ROOT);
    return 2;
  }

  const report = {
    schema: REPORT_SCHEMA,
    generatedAt: new Date().toISOString(),
    updated: args.update,
    platforms: Array.from(new Set(entries.map((e) => e.platform))),
    total: 0,
    passed: 0,
    failed: 0,
    cases: [],
  };

  let corpusBytes = 0;
  for (const entry of entries) {
    const caseReport = {
      platform: entry.platform,
      case: entry.caseName,
      fixture: toPosix(path.relative(ROOT, entry.fixture)),
      ok: false,
    };
    try {
      const { fixture, url, bytes } = readFixture(entry);
      corpusBytes += bytes;
      if (corpusBytes > MAX_CORPUS_BYTES) {
        throw new Error('corpus exceeds ' + Math.round(MAX_CORPUS_BYTES / 1024 / 1024) +
          ' MB limit (add smaller fixtures or remove cases)');
      }
      const actual = replayCase(entry, fixture, url);
      Object.assign(caseReport, {
        messages: actual.messages.length,
        counts: actual.counts,
        roles: actual.roles,
        roleHash: actual.roleHash,
      });
      if (args.update) {
        writeGolden(entry, actual);
        caseReport.ok = true;
        caseReport.golden = 'updated';
      } else {
        const result = sameGolden(actual, entry.golden);
        caseReport.ok = result.ok;
        caseReport.k1 = result.k1;
        caseReport.k2 = result.k2;
        caseReport.firstDiff = result.firstDiff || null;
        caseReport.error = result.error || null;
      }
    } catch (e) {
      caseReport.ok = false;
      caseReport.error = String(e && e.stack || e);
    }
    report.total++;
    if (caseReport.ok) report.passed++;
    else report.failed++;
    report.cases.push(caseReport);
  }

  try {
    fs.mkdirSync(path.dirname(args.report), { recursive: true });
    fs.writeFileSync(args.report, JSON.stringify(report, null, 2) + '\n', 'utf8');
  } catch (e) {
    console.error('dom-replay: cannot write report: ' + (e && e.message || e));
    return 2;
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdownReport(report), 'utf8');
    } catch (e) { /* summary не должен валить прогон */ }
  }

  if (args.json) console.log(JSON.stringify(report, null, 2));
  else printSummary(report, args.report);
  return report.failed ? 1 : 0;
}

process.exitCode = main();
