#!/usr/bin/env node
/**
 * tools/adapter-profile.mjs — замер стоимости DOM-путей адаптеров (Фаза 3).
 *
 * Цель: ответить цифрами, есть ли общий шаг extraction, который повторяется
 * ≥3 раз и занимает ≥30 % времени, то есть кандидат на вынос в base-adapter.
 *
 * Метод: jsdom-лента на 50 сообщений с разметкой конкретной платформы, реальный
 * адаптер через tests/helpers/adapter-direct.js, прогрев + N замеров
 * extractMessages() / countMessages() / getFullDialogText(). Затем отдельный
 * instrumented-прогон оборачивает base-хелперы и текстовые методы адаптера и
 * считает их calls / ms / долю от extraction.
 *
 * Это синтетика по селекторам адаптеров, а не live-снимки: живые страницы в
 * этой сессии недоступны, персональные дампы в замер не тянутся.
 *
 * Запуск:
 *   node tools/adapter-profile.mjs
 *   node tools/adapter-profile.mjs --iterations=25 --json
 *   node tools/adapter-profile.mjs --markdown
 *
 * Выход: 0 — отчёт построен, 2 — ошибка запуска/адаптера.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_REPORT = path.join(ROOT, 'adapter-profile-report.json');
const SCHEMA = 'ai-cm-adapter-profile/1';
const TURNS = 25; // 25 пар user/assistant = 50 сообщений

const { JSDOM } = require('jsdom');
const { loadAdapter } = require('../tests/helpers/adapter-direct.js');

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

function loadExportBuilders() {
  const mod = require(path.join(ROOT, 'utils', 'export-text-builders.ts'));
  return (mod && mod.default) ? mod.default : mod;
}

const EXPORT_BUILDERS = loadExportBuilders();

function paragraph(text) {
  return '<p>' + text + '</p>';
}

function codeBlock(lines) {
  return '<pre><code>' + lines.join('\n') + '</code></pre>';
}

function buildQwen(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<div class="qwen-chat-message qwen-chat-message-user"><div class="message-content">' +
      paragraph('Синтетический вопрос ' + i + ': нужен отчёт по метрикам.') +
      '</div></div>'
    );
    const mcp = (i % 3 === 0)
      ? '<div class="qwen-mcp-tool-call-panel"><div class="qwen-mcp-tool-call-header">read_text_file</div>' +
        '<pre>{"path":"synthetic/' + i + '.txt","lines":3}</pre></div>'
      : '';
    body.push(
      '<div class="qwen-chat-message qwen-chat-message-assistant">' +
      '<div class="qwen-chat-thinking-panel"><div class="qwen-chat-thinking-header">Завершено размышление</div>' +
      paragraph('Сначала проверяю структуру и считаю метрики.') +
      '<div class="qwen-chat-thinking-tool-status-card-wraper">read_text_file · 12 ms</div></div>' +
      '<div class="message-content">' + paragraph('Ответ ' + i + ': метрики в норме.') +
      codeBlock(['metric_a: ' + i, 'metric_b: ' + (i + 1), 'metric_c: ' + (i + 2)]) + '</div>' + mcp +
      '</div>'
    );
  }
  return '<main id="chat-container"><div class="chat-messages-container">' + body.join('') +
    '</div><textarea placeholder="Спросить Qwen"></textarea></main>';
}

function buildGemini(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<turn-container><div class="user-query">' + paragraph('Синтетический вопрос ' + i) + '</div>' +
      '<div class="model-response">' + paragraph('Ответ ' + i) +
      '<table><tbody><tr><td>metric_a</td><td>' + i + '</td></tr>' +
      '<tr><td>metric_b</td><td>' + (i + 1) + '</td></tr></tbody></table>' +
      codeBlock(['total = ' + (i * 2 + 1)]) + '</div></turn-container>'
    );
  }
  return '<main><div class="conversation-container">' + body.join('') +
    '</div><rich-textarea></rich-textarea></main>';
}

function buildChatGPT(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<div data-turn-key="turn-' + i + '">' +
      '<div class="bg-user-message"><p>Синтетический вопрос ' + i + '</p></div>' +
      '<div class="block-abc"><p>Ответ ' + i + ': короткий отчёт.</p>' +
      '<p>Второй абзац ответа.</p>' + codeBlock(['metric_a: ' + i, 'metric_b: ' + (i + 1)]) + '</div>' +
      '</div>'
    );
  }
  return '<main>' + body.join('') + '</main>';
}

function buildDeepSeek(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<div class="ds-message d29f3d7d"><p>Синтетический вопрос ' + i + '</p></div>' +
      '<div class="ds-message ds-assistant-message"><div class="ds-markdown">' +
      '<p class="ds-markdown-paragraph">Ответ ' + i + ': короткий отчёт.</p>' +
      '<p class="ds-markdown-paragraph">Второй абзац ответа.</p>' +
      codeBlock(['metric_a: ' + i, 'metric_b: ' + (i + 1)]) + '</div></div>'
    );
  }
  return '<main>' + body.join('') + '</main>';
}

function buildAistudio(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<ms-cmark-node class="v3-font-body user-chunk">' + paragraph('Синтетический вопрос ' + i) + '</ms-cmark-node>' +
      '<ms-cmark-node class="v3-font-body">' + paragraph('Ответ ' + i + ': короткий отчёт.') +
      '<p>Второй абзац ответа.</p>' + codeBlock(['metric_a: ' + i, 'metric_b: ' + (i + 1)]) + '</ms-cmark-node>'
    );
  }
  return '<main>' + body.join('') + '</main>';
}

function buildGsa(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push(
      '<div data-scope-id="turn"><h2 class="iMqumd">Вы сказали: "Синтетический вопрос ' + i + '"</h2></div>' +
      '<div class="n6owBd awi2gc"><p>Ответ ' + i + ': короткий отчёт.</p>' +
      '<p>Второй абзац ответа.</p>' + codeBlock(['metric_a: ' + i, 'metric_b: ' + (i + 1)]) + '</div>'
    );
  }
  return '<main>' + body.join('') + '</main>';
}

function buildStub(turns) {
  const body = [];
  for (let i = 0; i < turns; i++) {
    body.push('<div class="message"><p>Синтетический вопрос ' + i + '</p></div>' +
      '<div class="message"><p>Ответ ' + i + '</p></div>');
  }
  return '<main>' + body.join('') + '</main>';
}

const PROFILES = [
  {
    platform: 'qwen', adapter: 'qwen-adapter', url: 'https://chat.qwen.ai/c/profile',
    build: buildQwen, textMethods: [
      '_readableText', '_mcpPanelText', '_reasoningText', '_detachJournal', '_restoreJournal',
      '_detectRole', '_dropContainerNodes',
    ],
    globals: { AiCmExportBuilders: EXPORT_BUILDERS },
    note: 'DOM fallback; reasoning/MCP panels on assistant turns',
  },
  {
    platform: 'gemini', adapter: 'gemini-adapter', url: 'https://gemini.google.com/app/profile',
    build: buildGemini, textMethods: ['_cleanText'],
    note: 'turn-container DOM path',
  },
  {
    platform: 'chatgpt', adapter: 'chatgpt-adapter', url: 'https://chatgpt.com/c/profile',
    build: buildChatGPT, textMethods: ['_extractText', '_detectRole'],
    note: 'turn-based DOM path, clone+block walk',
  },
  {
    platform: 'deepseek', adapter: 'deepseek-adapter', url: 'https://chat.deepseek.com/a/chat/s/profile',
    build: buildDeepSeek, textMethods: ['_extractText', '_detectRole'],
    note: 'ds-message DOM path, markdown paragraphs',
  },
  {
    platform: 'aistudio', adapter: 'aistudio-adapter', url: 'https://aistudio.google.com/prompts/profile',
    build: buildAistudio, textMethods: ['_readNodeText', '_cleanText'],
    note: 'ms-cmark-node DOM path; network cache absent',
  },
  {
    platform: 'google_search', adapter: 'google-search-adapter', url: 'https://www.google.com/search?udm=50&q=synthetic',
    build: buildGsa, textMethods: [],
    note: 'GSA turn DOM path with shared parser helper',
  },
  {
    platform: 'claude', adapter: 'claude-adapter', url: 'https://claude.ai/chat/profile',
    build: buildStub, textMethods: ['_cleanText'],
    note: 'DOM adapter is a stub: network is the primary source',
  },
  {
    platform: 'perplexity', adapter: 'perplexity-adapter', url: 'https://www.perplexity.ai/search/profile',
    build: buildStub, textMethods: ['_cleanText'],
    note: 'DOM adapter is a stub: network is the primary source',
  },
];

function installDom(dom) {
  const names = ['window', 'document', 'location', 'navigator', 'localStorage', 'sessionStorage', 'CustomEvent', 'Node', 'Element', 'HTMLElement'];
  const saved = new Map();
  for (const name of names) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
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

function now() {
  return performance.now();
}

function summarize(times) {
  const sorted = times.slice().sort((a, b) => a - b);
  const n = sorted.length;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const p95 = sorted[Math.min(n - 1, Math.ceil(0.95 * n) - 1)];
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  return {
    medianMs: round(median),
    p95Ms: round(p95),
    meanMs: round(mean),
    minMs: round(sorted[0]),
    maxMs: round(sorted[n - 1]),
  };
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

function measure(fn, iterations) {
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = now();
    fn();
    times.push(now() - t0);
  }
  return summarize(times);
}

function warmup(adapter, count) {
  for (let i = 0; i < count; i++) {
    adapter.extractMessages();
    adapter.countMessages();
    adapter.getFullDialogText();
  }
}

function instrument(adapter, names, iterations) {
  const stats = Object.create(null);
  const originals = new Map();
  for (const name of names) {
    if (typeof adapter[name] !== 'function') continue;
    stats[name] = { calls: 0, ms: 0 };
    const orig = adapter[name];
    originals.set(name, orig);
    adapter[name] = function instrumented() {
      const t0 = now();
      try { return orig.apply(this, arguments); }
      finally {
        stats[name].ms += now() - t0;
        stats[name].calls++;
      }
    };
  }
  let messages = 0;
  const t0 = now();
  try {
    for (let i = 0; i < iterations; i++) messages = adapter.extractMessages().length;
  } finally {
    for (const [name, orig] of originals.entries()) adapter[name] = orig;
  }
  const totalMs = now() - t0;
  const out = {};
  for (const [name, entry] of Object.entries(stats)) {
    out[name] = { calls: entry.calls, ms: round(entry.ms), sharePct: totalMs > 0 ? round(entry.ms / totalMs * 100) : 0 };
  }
  return { totalMs: round(totalMs), messages, steps: out };
}

function countReExtracts(adapter, method) {
  let calls = 0;
  const orig = adapter.extractMessages;
  adapter.extractMessages = function counted() {
    calls++;
    return orig.apply(this, arguments);
  };
  try { adapter[method](); } finally { adapter.extractMessages = orig; }
  return calls;
}

function profileOne(profile, iterations, instrumentIterations) {
  const dom = new JSDOM('<!doctype html><html><head></head><body>' + profile.build(TURNS) + '</body></html>', {
    url: profile.url,
    runScripts: undefined,
    resources: undefined,
    pretendToBeVisual: false,
  });
  let ctx = null;
  let restoreDom = null;
  try {
    restoreDom = installDom(dom);
    const globals = Object.assign({}, profile.globals || {});
    // AistudioAdapter extends GeminiAdapter; adapter-direct ставит только BaseAdapter.
    if (profile.adapter === 'aistudio-adapter') {
      const gemini = loadAdapter('gemini-adapter');
      globals.GeminiAdapter = gemini.Ctor;
      gemini.cleanup();
    }
    ctx = loadAdapter(profile.adapter, { globals });
    warmup(ctx.adapter, 3);

    const extract = measure(() => ctx.adapter.extractMessages(), iterations);
    const count = measure(() => ctx.adapter.countMessages(), iterations);
    const fullText = measure(() => ctx.adapter.getFullDialogText(), iterations);
    const messages = ctx.adapter.extractMessages().length;

    const baseNames = ['_getTextContent', '_safeQuerySelector', '_safeQuerySelectorAll'];
    const instrumented = instrument(ctx.adapter, baseNames.concat(profile.textMethods || []), instrumentIterations);
    const base = {};
    for (const name of baseNames) {
      if (instrumented.steps[name]) base[name] = instrumented.steps[name];
    }
    const text = {};
    for (const name of (profile.textMethods || [])) {
      if (instrumented.steps[name]) text[name] = instrumented.steps[name];
    }
    const baseCalls = Object.values(base).reduce((sum, s) => sum + s.calls, 0);
    const baseMs = Object.values(base).reduce((sum, s) => sum + s.ms, 0);

    return {
      platform: profile.platform,
      adapter: profile.adapter,
      note: profile.note,
      messages,
      extract,
      count,
      fullText,
      ratios: {
        countPerExtract: extract.medianMs > 0 ? round(count.medianMs / extract.medianMs) : null,
        fullTextPerExtract: extract.medianMs > 0 ? round(fullText.medianMs / extract.medianMs) : null,
      },
      reextracts: {
        countMessages: countReExtracts(ctx.adapter, 'countMessages'),
        getFullDialogText: countReExtracts(ctx.adapter, 'getFullDialogText'),
      },
      baseHelpers: {
        steps: base,
        calls: baseCalls,
        ms: round(baseMs),
        sharePct: instrumented.totalMs > 0 ? round(baseMs / instrumented.totalMs * 100) : 0,
      },
      textSteps: text,
      instrumented: { iterations: instrumentIterations, totalMs: instrumented.totalMs, messages: instrumented.messages },
    };
  } finally {
    try { if (ctx) ctx.cleanup(); } catch (e) { /* адаптер мог упасть */ }
    try { if (restoreDom) restoreDom(); } catch (e) { /* teardown jsdom */ }
    dom.window.close();
  }
}

function markdownReport(report) {
  const lines = [];
  lines.push('## Adapter profile (synthetic DOM, ' + TURNS + ' turns)');
  lines.push('');
  lines.push('| Platform | msgs | extract med | count med | fullText med | full/extract | count/extract | base calls | base share | text steps |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const r of report.results) {
    const text = Object.entries(r.textSteps)
      .map(([name, s]) => name + ' ' + s.calls + '× ' + s.sharePct + '%')
      .join('; ') || '—';
    lines.push('| ' + r.platform + ' | ' + r.messages + ' | ' + r.extract.medianMs + ' ms | ' +
      r.count.medianMs + ' ms | ' + r.fullText.medianMs + ' ms | ' +
      (r.ratios.fullTextPerExtract == null ? '—' : r.ratios.fullTextPerExtract + '×') + ' | ' +
      (r.ratios.countPerExtract == null ? '—' : r.ratios.countPerExtract + '×') + ' | ' +
      r.baseHelpers.calls + ' | ' + r.baseHelpers.sharePct + '% | ' + text + ' |');
  }
  lines.push('');
  lines.push('Re-extract calls: `countMessages` / `getFullDialogText` -> `extractMessages`.');
  lines.push('');
  for (const r of report.results) {
    lines.push('- ' + r.platform + ': count=' + r.reextracts.countMessages +
      ', fullText=' + r.reextracts.getFullDialogText + '; ' + r.note);
  }
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const args = { iterations: 15, instrumentIterations: 5, json: false, markdown: false, report: DEFAULT_REPORT };
  for (const arg of argv) {
    if (arg === '--json') { args.json = true; continue; }
    if (arg === '--markdown') { args.markdown = true; continue; }
    if (arg.startsWith('--iterations=')) {
      const n = Number(arg.slice('--iterations='.length));
      if (!Number.isFinite(n) || n < 1) throw new Error('--iterations must be >= 1');
      args.iterations = Math.floor(n);
      continue;
    }
    if (arg.startsWith('--instrument-iterations=')) {
      const n = Number(arg.slice('--instrument-iterations='.length));
      if (!Number.isFinite(n) || n < 1) throw new Error('--instrument-iterations must be >= 1');
      args.instrumentIterations = Math.floor(n);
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

function usage() {
  return [
    'usage: node tools/adapter-profile.mjs [--iterations=N] [--instrument-iterations=N]',
    '                                       [--report=<file>] [--json|--markdown]',
  ].join('\n');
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

  const report = {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    synthetic: true,
    turns: TURNS,
    iterations: args.iterations,
    instrumentIterations: args.instrumentIterations,
    node: process.version,
    results: [],
  };

  const realLog = console.log;
  const realInfo = console.info;
  const realWarn = console.warn;
  console.log = function () {};
  console.info = function () {};
  console.warn = function () {};
  try {
    for (const profile of PROFILES) {
      report.results.push(profileOne(profile, args.iterations, args.instrumentIterations));
    }
  } catch (e) {
    console.log = realLog;
    console.info = realInfo;
    console.warn = realWarn;
    console.error('adapter-profile: ' + (e && e.stack || e));
    return 2;
  } finally {
    console.log = realLog;
    console.info = realInfo;
    console.warn = realWarn;
  }

  try {
    fs.writeFileSync(args.report, JSON.stringify(report, null, 2) + '\n', 'utf8');
  } catch (e) {
    console.error('adapter-profile: cannot write report: ' + (e && e.message || e));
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
