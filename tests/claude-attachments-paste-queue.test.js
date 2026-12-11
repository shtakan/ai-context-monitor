'use strict';

/**
 * BUG (найден Stage 22a): applyMessageFiles, ветка paste-queue для
 * attachments[] использовала необъявленную `ptext` вместо `aptext`.
 * Путь уходил в ReferenceError, ловился внешним catch, и вложение
 * оставалось заглушкой `[Вложение: …]` вместо `[File …]:\n<текст>`.
 *
 * Тест режет функции из stripped-исходника (Stage 22a) и исполняет их в
 * `with (ctx)`, без браузера: проверяется именно поведение fallback-ветки.
 *
 * Baseline behavior-gate: один source-read (readCore + fs.readFileSync);
 * ассерты — только на поведение, не на текст исходника.
 */

const fs = require('fs');
const path = require('path');
const { readCore } = require('./helpers/core-src.js');

const ROOT = path.join(__dirname, '..');
const SRC = readCore('core/claude/intercept.ts',
  fs.readFileSync(path.join(ROOT, 'core', 'claude', 'intercept.ts'), 'utf8'));

function fnDecl(src, name) {
  const start = src.indexOf('function ' + name + '(');
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced declaration: ' + name);
}

const HELPERS = [
  'applyMessageFiles',
  'fileTextCacheInsert',
  'fileTextCacheTouch',
  'estimateImageTokensFromFile',
  'extractPastedText',
  'fileSizeOf',
  'fileKindOf',
  'pasteQueuePrune',
  'utf8ByteLen',
  'takePastedFromQueue',
  'takeSinglePastedCandidate',
  'logPastedDebug'
];

const STATE = [
  'var attachTokens = 0;',
  'var attachBreak = { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 };',
  'var loggedAttach = false;',
  'var fileTextCache = {};',
  'var fileTextCacheOrder = [];',
  'var fileTextCacheMax = 50;',
  'var reqAttachCache = {};',
  'var pasteQueue = [];',
  'var PASTE_TTL_MS = 10 * 60 * 1000;'
].join('\n');

const SCOPE = STATE + '\n' +
  HELPERS.map(function (name) { return fnDecl(SRC, name); }).join('\n\n');

function makeHarness() {
  const ctx = {
    debugLog: jest.fn(),
    swallow: jest.fn(),
    scheduleFileTextFetch: jest.fn()
  };
  const api = new Function('ctx',
    'with (ctx) {\n' + SCOPE + '\n}\n' +
    'return { applyMessageFiles: applyMessageFiles, state: function () { return {' +
    ' attachTokens: attachTokens, attachBreak: attachBreak, cache: fileTextCache,' +
    ' queue: pasteQueue, reqAttachCache: reqAttachCache' +
    ' }; } };')(ctx);
  return { ctx, applyMessageFiles: api.applyMessageFiles, state: api.state() };
}

function makeParsed() {
  return {
    text: 'q',
    count: 1,
    lastText: 'q',
    modelSlug: 'claude',
    pieces: ['q'],
    ids: ['u1'],
    uuidIdx: { u1: 0 },
    messages: [{ role: 'human', text: 'q' }],
    model: 'claude'
  };
}

function attachment(over) {
  return Object.assign({
    file_name: 'p.txt',
    file_uuid: 'f1',
    size_bytes: 3,
    extracted_content: ''
  }, over || {});
}

function messagesWith(att) {
  return [{ uuid: 'u1', sender: 'human', attachments: [att] }];
}

describe('claude applyMessageFiles: paste-queue fallback', () => {
  test('подставляет текст из очереди и расходует её (регресс ptext)', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    const stats = h.applyMessageFiles(parsed, messagesWith(attachment()), {});

    expect(stats).toEqual({ extrasBlocks: 1, histAttachCount: 1 });
    expect(parsed.messages[0].text).toContain('[File p.txt]:\nabc');
    expect(parsed.text).toContain('[File p.txt]:\nabc');
    expect(h.state.queue).toHaveLength(0);
  });

  test('req-cache имеет приоритет над очередь (и очередь не тратится)', () => {
    const h = makeHarness();
    h.state.reqAttachCache['p.txt|3'] = 'from-req';
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    const stats = h.applyMessageFiles(parsed, messagesWith(attachment()), {});

    expect(stats.histAttachCount).toBe(1);
    expect(parsed.messages[0].text).toContain('[File p.txt]:\nfrom-req');
    expect(h.state.queue).toHaveLength(1);
  });

  test('inline extracted_content не трогает очередь', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    const stats = h.applyMessageFiles(parsed, messagesWith(attachment({ extracted_content: 'inline' })), {});

    expect(stats.histAttachCount).toBe(1);
    expect(parsed.messages[0].text).toContain('[File p.txt]:\ninline');
    expect(h.state.queue).toHaveLength(1);
  });

  test('промах очереди оставляет заглушку (fetch для attachments не ставится)', () => {
    const h = makeHarness();
    const parsed = makeParsed();
    const stats = h.applyMessageFiles(parsed, messagesWith(attachment({ size_bytes: 99 })), {});

    expect(stats.histAttachCount).toBe(0);
    expect(parsed.messages[0].text).toContain('[Вложение: p.txt]');
    expect(h.ctx.scheduleFileTextFetch).toHaveBeenCalledTimes(0);
  });

  test('текущий Claude: один pasted-blob при size-mismatch получает текст', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    const stats = h.applyMessageFiles(parsed, messagesWith(attachment({
      file_name: 'pasted', file_kind: 'blob', size_bytes: 113563
    })), {});

    expect(stats).toEqual({ extrasBlocks: 1, histAttachCount: 1 });
    expect(parsed.messages[0].text).toContain('[File pasted]:\nabc');
    expect(h.state.queue).toHaveLength(0);
  });

  test('pasted.txt тоже распознаётся как pasted-чип', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    h.applyMessageFiles(parsed, messagesWith(attachment({
      file_name: 'pasted.txt', file_kind: 'blob', size_bytes: 113563
    })), {});

    expect(parsed.messages[0].text).toContain('[File pasted.txt]:\nabc');
    expect(h.state.queue).toHaveLength(0);
  });

  test('две вставки в очереди — не угадываем, заглушка', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });
    h.state.queue.push({ text: 'def', ts: Date.now() });

    const parsed = makeParsed();
    h.applyMessageFiles(parsed, messagesWith(attachment({
      file_name: 'pasted', file_kind: 'blob', size_bytes: 113563
    })), {});

    expect(parsed.messages[0].text).toContain('[Вложение: pasted]');
    expect(h.state.queue).toHaveLength(2);
  });

  test('обычный файл с другим именем — не получает текст вставки', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    h.applyMessageFiles(parsed, messagesWith(attachment({
      file_name: 'report.pdf', file_kind: 'blob', size_bytes: 113563
    })), {});

    expect(parsed.messages[0].text).toContain('[Вложение: report.pdf]');
    expect(h.state.queue).toHaveLength(1);
  });

  test('pasted без file_kind=blob — не угадываем', () => {
    const h = makeHarness();
    h.state.queue.push({ text: 'abc', ts: Date.now() });

    const parsed = makeParsed();
    h.applyMessageFiles(parsed, messagesWith(attachment({
      file_name: 'pasted', size_bytes: 113563
    })), {});

    expect(parsed.messages[0].text).toContain('[Вложение: pasted]');
    expect(h.state.queue).toHaveLength(1);
  });
});
