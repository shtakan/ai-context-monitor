#!/usr/bin/env node
/**
 * tools/qwen-snapshot-spike.mjs — Phase 4 R&D: стоит ли вводить отдельный
 * adapter-level ConversationSnapshot для Qwen.
 *
 * Сравниваются три сценария на одной и той же DOM-ленте:
 *   legacy     — extractMessages + countMessages + getFullDialogText (2 обхода DOM);
 *   pass-cache — один extractMessages, countMessages, fullText из массива
 *                (текущий content-process-prelude: aiCmAdapterPassGet/Text);
 *   snapshot   — один extractMessages, локальный snapshot {messages,count,fullText};
 *                дальнейшие чтения без DOM.
 *
 * Плюс dual-run: compareQwenMessages(messages, capture()).
 *
 * Никакого продуктового кода не меняет. Отчёт — qwen-snapshot-spike-report.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_REPORT = path.join(ROOT, 'qwen-snapshot-spike-report.json');
const SCHEMA = 'ai-cm/qwen-snapshot-spike/1';

function installTsRequireHook() {
  const esbuild = require('esbuild');
  require.extensions['.ts'] = function loadTypeScript(module, filename) {
    const source = fs.readFileSync(filename, 'utf8');
    const { code } = esbuild.transformSync(source, {
      loader: 'ts', format: 'cjs', target: 'es2020', sourcefile: filename, sourcemap: 'inline',
    });
    module._compile(code, filename);
  };
}
installTsRequireHook();

const { JSDOM } = require('jsdom');
const { loadAdapter } = require('../tests/helpers/adapter-direct.js');
const { compareQwenMessages } = require('../core/qwen/dualrun.ts');

function loadExportBuilders() {
  const mod = require(path.join(ROOT, 'utils', 'export-text-builders.ts'));
  return (mod && mod.default) ? mod.default : mod;
}
const EXPORT_BUILDERS = loadExportBuilders();

function buildQwen(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<div class="qwen-chat-message qwen-chat-message-user"><div class="message-content">' +
      '<p>Синтетический вопрос ' + i + ': нужен отчёт по метрикам.</p></div></div>'
    );
    const mcp = (i % 3 === 0)
      ? '<div class="qwen-mcp-tool-call-panel"><div class="qwen-mcp-tool-call-header">read_text_file</div>' +
        '<pre>{"path":"synthetic/' + i + '.txt","lines":3}</pre></div>'
      : '';
    body.push(
      '<div class="qwen-chat-message qwen-chat-message-assistant">' +
      '<div class="qwen-chat-thinking-panel"><div class="qwen-chat-thinking-header">Завершено размышление</div>' +
      '<p>Сначала проверяю структуру и считаю метрики.</p>' +
      '<div class="qwen-chat-thinking-tool-status-card-wraper">read_text_file · 12 ms</div></div>' +
      '<div class="message-content"><p>Ответ ' + i + ': метрики в норме.</p>' +
      '<pre><code>metric_a: ' + i + '\nmetric_b: ' + (i + 1) + '\nmetric_c: ' + (i + 2) + '</code></pre></div>' +
      mcp + '</div>'
    );
  }
  return '<main id="chat-container"><div class="chat-messages-container">' + body.join('') +
    '</div><textarea placeholder="Спросить Qwen"></textarea></main>';
}

function installDom(dom) {
  const names = ['window', 'document', 'location', 'navigator', 'localStorage', 'sessionStorage', 'CustomEvent', 'Node', 'Element', 'HTMLElement'];
  const saved = new Map();
  for (const name of names) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  const values = {
    window: dom.window, document: dom.window.document, location: dom.window.location,
    navigator: dom.window.navigator, localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage, CustomEvent: dom.window.CustomEvent,
    Node: dom.window.Node, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement,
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

function now() {
  return performance.now();
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
}

function joinMessages(messages) {
  return messages.map((m) => m && m.content != null ? String(m.content) : '').join('\n');
}

/** Считает реальные вызовы extractMessages, в том числе из getFullDialogText. */
function measureMode(adapter, mode, iterations) {
  let extractCalls = 0;
  let countCalls = 0;
  let fullCalls = 0;
  const origExtract = adapter.extractMessages;
  const origCount = adapter.countMessages;
  const origFull = adapter.getFullDialogText;
  adapter.extractMessages = function () { extractCalls++; return origExtract.apply(this, arguments); };
  adapter.countMessages = function () { countCalls++; return origCount.apply(this, arguments); };
  adapter.getFullDialogText = function () { fullCalls++; return origFull.apply(this, arguments); };

  const times = [];
  let messages = [];
  let fullText = '';
  let count = 0;
  try {
    // прогрев JIT без учёта в результат
    for (let w = 0; w < 2; w++) {
      adapter.extractMessages();
      adapter.getFullDialogText();
    }
    extractCalls = 0; countCalls = 0; fullCalls = 0;
    for (let i = 0; i < iterations; i++) {
      const t0 = now();
      if (mode === 'legacy') {
        messages = adapter.extractMessages();
        count = adapter.countMessages();
        fullText = adapter.getFullDialogText();
      } else if (mode === 'pass-cache') {
        messages = adapter.extractMessages();
        count = adapter.countMessages();
        fullText = joinMessages(messages);
      } else if (mode === 'snapshot') {
        messages = adapter.extractMessages();
        count = messages.length;
        fullText = joinMessages(messages);
      } else {
        throw new Error('unknown mode: ' + mode);
      }
      times.push(now() - t0);
    }
  } finally {
    adapter.extractMessages = origExtract;
    adapter.countMessages = origCount;
    adapter.getFullDialogText = origFull;
  }
  return {
    mode,
    medianMs: round(median(times)),
    iterations,
    extractCalls: Math.round(extractCalls / iterations * 100) / 100,
    countCalls: Math.round(countCalls / iterations * 100) / 100,
    fullCalls: Math.round(fullCalls / iterations * 100) / 100,
    messages: messages.length,
    count,
    fullTextChars: fullText.length,
    fullText,
    messagesJson: JSON.stringify(messages),
  };
}

function runSize(messagesCount, iterations) {
  const turns = Math.floor(messagesCount / 2);
  const dom = new JSDOM('<!doctype html><html><head></head><body>' + buildQwen(turns) + '</body></html>', {
    url: 'https://chat.qwen.ai/c/snapshot-spike',
    runScripts: undefined,
    resources: undefined,
    pretendToBeVisual: false,
  });
  let ctx = null;
  let restoreDom = null;
  try {
    restoreDom = installDom(dom);
    ctx = loadAdapter('qwen-adapter', { globals: { AiCmExportBuilders: EXPORT_BUILDERS } });
    const legacy = measureMode(ctx.adapter, 'legacy', iterations);
    const passCache = measureMode(ctx.adapter, 'pass-cache', iterations);
    const snapshot = measureMode(ctx.adapter, 'snapshot', iterations);

    const baseMessages = ctx.adapter.extractMessages();
    const batch = ctx.adapter.capture();
    const dual = compareQwenMessages(baseMessages, batch);

    const textParity = legacy.fullText === passCache.fullText && passCache.fullText === snapshot.fullText;
    const messagesParity = legacy.messagesJson === passCache.messagesJson && passCache.messagesJson === snapshot.messagesJson;
    return {
      messages: messagesCount,
      turns,
      legacy,
      passCache,
      snapshot,
      parity: {
        messages: messagesParity,
        fullText: textParity,
        legacyCount: legacy.count,
        passCacheCount: passCache.count,
        snapshotCount: snapshot.count,
      },
      dualRun: {
        verdict: dual.verdict,
        oldCount: dual.oldCount,
        newCount: dual.newCount,
        firstDiff: dual.firstDiff,
        reasons: dual.reasons,
      },
      speedupLegacyToPassCache: passCache.medianMs > 0 ? round(legacy.medianMs / passCache.medianMs) : null,
      speedupPassCacheToSnapshot: snapshot.medianMs > 0 ? round(passCache.medianMs / snapshot.medianMs) : null,
    };
  } finally {
    try { if (ctx) ctx.cleanup(); } catch (e) { /* best effort */ }
    try { if (restoreDom) restoreDom(); } catch (e) { /* best effort */ }
    dom.window.close();
  }
}

function markdownReport(report) {
  const lines = [];
  lines.push('## Qwen snapshot spike (synthetic DOM)');
  lines.push('');
  lines.push('| Messages | Legacy ms | Pass-cache ms | Snapshot ms | Legacy→pass | Pass→snapshot | extract calls legacy/pass/snapshot |');
  lines.push('| ---: | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const r of report.results) {
    lines.push('| ' + r.messages + ' | ' + r.legacy.medianMs + ' | ' + r.passCache.medianMs + ' | ' +
      r.snapshot.medianMs + ' | ' + r.speedupLegacyToPassCache + '× | ' +
      r.speedupPassCacheToSnapshot + '× | ' +
      r.legacy.extractCalls + ' / ' + r.passCache.extractCalls + ' / ' + r.snapshot.extractCalls + ' |');
  }
  lines.push('');
  for (const r of report.results) {
    lines.push('- ' + r.messages + ' msgs: messages parity=' + r.parity.messages +
      ', text parity=' + r.parity.fullText +
      ', counts=' + r.parity.legacyCount + '/' + r.parity.passCacheCount + '/' + r.parity.snapshotCount +
      ', dual-run=' + r.dualRun.verdict + ' (first=' + r.dualRun.firstDiff + ')');
  }
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const args = { sizes: [50, 200, 500], iterations: 7, json: false, markdown: false, report: DEFAULT_REPORT };
  for (const arg of argv) {
    if (arg === '--json') { args.json = true; continue; }
    if (arg === '--markdown') { args.markdown = true; continue; }
    if (arg.startsWith('--sizes=')) {
      args.sizes = arg.slice('--sizes='.length).split(',').map(Number).filter((n) => Number.isFinite(n) && n > 0);
      if (!args.sizes.length) throw new Error('--sizes must be a comma-separated list of positive numbers');
      continue;
    }
    if (arg.startsWith('--iterations=')) {
      const n = Number(arg.slice('--iterations='.length));
      if (!Number.isFinite(n) || n < 1) throw new Error('--iterations must be >= 1');
      args.iterations = Math.floor(n);
      continue;
    }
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

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e && e.message || e));
    return 2;
  }
  if (args.help) {
    console.log('usage: node tools/qwen-snapshot-spike.mjs [--sizes=50,200,500] [--iterations=7] [--json|--markdown]');
    return 0;
  }

  const report = {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    synthetic: true,
    sizes: args.sizes,
    iterations: args.iterations,
    results: [],
  };

  const realLog = console.log;
  const realInfo = console.info;
  const realWarn = console.warn;
  console.log = function () {};
  console.info = function () {};
  console.warn = function () {};
  try {
    for (const size of args.sizes) report.results.push(runSize(size, args.iterations));
  } catch (e) {
    console.log = realLog;
    console.info = realInfo;
    console.warn = realWarn;
    console.error('qwen-snapshot-spike: ' + (e && e.stack || e));
    return 2;
  } finally {
    console.log = realLog;
    console.info = realInfo;
    console.warn = realWarn;
  }

  try {
    fs.writeFileSync(args.report, JSON.stringify(report, null, 2) + '\n', 'utf8');
  } catch (e) {
    console.error('qwen-snapshot-spike: cannot write report: ' + (e && e.message || e));
    return 2;
  }
  if (args.markdown) console.log(markdownReport(report));
  else if (args.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(markdownReport(report).trim());
    console.log('\nreport: ' + path.relative(process.cwd(), args.report));
  }
  return 0;
}

process.exitCode = main();
