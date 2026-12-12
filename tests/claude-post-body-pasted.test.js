/**
 * P2-2 (2.5.0): golden-поведение processPostBody/findPastedInValue/applyFoundPasted.
 *
 * Тест behavior-only: он НЕ читает исходники и не режет функции по скобкам.
 * Загружается реальный `core/claude/intercept.ts` (esbuild-трансформ Jest), затем
 * тело POST проходит через штатный fetch-хук — ровно тот путь, что в браузере:
 *
 *   window.fetch(POST /completion, body)
 *     → capturePostBody → processPostBody → applyFoundPasted → fileTextCache
 *     → scheduleReEmit(50 мс) → emitSnapshot → CustomEvent 'ai-cm-full-history'
 *
 * Вход — тело запроса (JSON / form-encoded) и снимок истории с files[]; выход —
 * текст, который увидит экспорт: `[File <имя>]:\n<текст>` вместо заглушки
 * `[Вложение: <имя>]`. Это контракт экспорта, а не форма исходника.
 *
 * Behavior-gate: единственные чтения — фикстуры tests/fixtures/claude-pasted/.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const FIXTURES = path.join(__dirname, 'fixtures', 'claude-pasted');
const HISTORY = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'history.json'), 'utf8'));
const BODIES = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'bodies.json'), 'utf8'));
const FORM_BODY = fs.readFileSync(path.join(FIXTURES, 'post-form.txt'), 'utf8').trim();

const CONV = HISTORY.uuid;
const ORG = '/api/organizations/org-1/chat_conversations/';
const HISTORY_URL = 'https://claude.ai' + ORG + CONV + '?tree=True';
const POST_URL = 'https://claude.ai' + ORG + CONV + '/completion';
const NOISE_URL = 'https://claude.ai/api/organizations/org-1/rum';

// Снимок истории: human с двумя files[] (file-1 p.txt, file-2 q.md) + assistant.
const STUB_TEXT = 'hello\n[Вложение: p.txt]\n[Вложение: q.md]';

function jsonResponse(obj) {
  const text = JSON.stringify(obj);
  return {
    ok: true,
    status: 200,
    headers: { get: function () { return null; } },
    text: function () { return Promise.resolve(text); },
    clone: function () { return this; },
    body: null
  };
}

function makeHarness() {
  jest.useFakeTimers();
  const logSpy = jest.spyOn(console, 'log').mockImplementation(function () {});

  // Контракт MAIN-мира: эти глобалы приходят из соседних модулей бандла.
  global.swallow = jest.fn();
  global.debugLog = jest.fn();
  global.__aiCmSetDebugLogs = jest.fn();
  window.__aiCmDebugLogs = false;
  window.history.replaceState({}, '', '/chat/' + CONV);

  const calls = [];
  const originalFetch = jest.fn(function (input) {
    const url = String(input);
    calls.push(url);
    if (url.indexOf('/chat_conversations/') !== -1 && url.indexOf('/completion') === -1) {
      return Promise.resolve(jsonResponse(HISTORY));
    }
    return Promise.resolve({ ok: false, status: 500, headers: { get: function () { return null; } }, body: null });
  });
  window.fetch = originalFetch;

  const events = [];
  const onHistory = function (ev) { events.push(ev.detail); };
  window.addEventListener('ai-cm-full-history', onHistory);

  // Перехватчик гардится флагом; снимаем его, чтобы каждый тест ставил свежий.
  delete window.__aiCmClaudeInterceptInstalled;
  jest.isolateModules(function () { require('../core/claude/intercept.ts'); });

  return {
    events: events,
    calls: calls,
    cleanup: function () {
      window.removeEventListener('ai-cm-full-history', onHistory);
      logSpy.mockRestore();
      jest.useRealTimers();
      delete global.swallow;
      delete global.debugLog;
      delete global.__aiCmSetDebugLogs;
    }
  };
}

async function flushMicrotasks() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

async function settle() {
  await flushMicrotasks();
  jest.advanceTimersByTime(10);
  await flushMicrotasks();
}

async function openHistory(h) {
  await window.fetch(HISTORY_URL);
  await settle();
  expect(h.events).toHaveLength(1);
  expect(h.events[0].messages[0].text).toBe(STUB_TEXT);
}

async function postBody(body, url) {
  await window.fetch(url || POST_URL, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  jest.advanceTimersByTime(60);
  await flushMicrotasks();
}

describe('P2-2 claude processPostBody → file text cache (golden)', function () {
  let h;

  beforeEach(function () { h = makeHarness(); });
  afterEach(function () { h.cleanup(); });

  test('attachments[].text_content заполняет files[]-вложение', async function () {
    await openHistory(h);
    await postBody(BODIES['attachments-text-content'].json);
    expect(h.events).toHaveLength(2);
    expect(h.events[1].messages[0].text).toBe('hello\n[File p.txt]:\nPASTED-1\n[Вложение: q.md]');
  });

  test('form-encoded тело: URL-decode и плюс как пробел', async function () {
    await openHistory(h);
    await postBody(FORM_BODY);
    expect(h.events).toHaveLength(2);
    expect(h.events[1].messages[0].text).toBe('hello\n[File p.txt]:\nFORM PASTED\n[Вложение: q.md]');
  });

  test('вложенность до глубины 6 разбирается (кейс 4 уровня)', async function () {
    await openHistory(h);
    await postBody(BODIES['nested-4'].json);
    expect(h.events).toHaveLength(2);
    expect(h.events[1].messages[0].text).toBe('hello\n[File p.txt]:\nDEEP-4\n[Вложение: q.md]');
  });

  test('вложенность глубже 6 не разбирается и не вызывает re-emit', async function () {
    await openHistory(h);
    await postBody(BODIES['nested-8'].json);
    expect(h.events).toHaveLength(1);
  });

  test('две вставки в одном теле заполняют оба вложения', async function () {
    await openHistory(h);
    await postBody(BODIES['two-insertions'].json);
    expect(h.events).toHaveLength(2);
    expect(h.events[1].messages[0].text).toBe('hello\n[File p.txt]:\nPASTED-1\n[File q.md]:\nPASTED-2');
  });

  test('files[]-ключ и preview_text тоже распознаются', async function () {
    await openHistory(h);
    await postBody(BODIES['files-preview-text'].json);
    expect(h.events).toHaveLength(2);
    expect(h.events[1].messages[0].text).toBe('hello\n[File p.txt]:\nPREVIEW-1\n[Вложение: q.md]');
  });

  test('объект без текстового поля не подменяет заглушку', async function () {
    await openHistory(h);
    await postBody(BODIES['uuid-only'].json);
    expect(h.events).toHaveLength(1);
    expect(h.events[0].messages[0].text).toBe(STUB_TEXT);
  });

  test('мусорные тела не падают и не порождают текст', async function () {
    await openHistory(h);
    await postBody(BODIES['garbage-not-json'].raw);
    await postBody(BODIES['garbage-truncated-json'].raw);
    await postBody(BODIES['garbage-pairs'].raw);
    expect(h.events).toHaveLength(1);
    expect(h.events[0].messages[0].text).toBe(STUB_TEXT);
  });

  test('тело больше 5 МиБ не сканируется', async function () {
    await openHistory(h);
    const big = '{"pad":"' + 'a'.repeat(5 * 1024 * 1024 + 100) + '",' +
      '"attachments":[{"file_uuid":"file-1","text_content":"OVERSIZE"}]}';
    await postBody(big);
    expect(h.events).toHaveLength(1);
  });

  test('приоритет полей: text раньше content', async function () {
    await openHistory(h);
    await postBody(BODIES['priority-text-over-content'].json);
    expect(h.events).toHaveLength(2);
    expect(h.events[1].messages[0].text).toBe('hello\n[File p.txt]:\nTEXT-WINS\n[Вложение: q.md]');
  });

  test('extracted_content в plain-body не сканируется (только decompress-ветка)', async function () {
    await openHistory(h);
    await postBody(BODIES['extracted-content-only'].json);
    expect(h.events).toHaveLength(1);
  });

  test('текст длиннее 500 000 символов обрезается с пометкой', async function () {
    await openHistory(h);
    await postBody({ file_uuid: 'file-1', text_content: 'x'.repeat(500001) });
    expect(h.events).toHaveLength(2);
    const text = h.events[1].messages[0].text;
    expect(text).toContain('[File p.txt]:\n' + 'x'.repeat(10));
    expect(text).toContain('\n[обрезано]');
    expect(text.length).toBe(
      'hello\n[File p.txt]:\n'.length + 500011 + '\n'.length + '[Вложение: q.md]'.length
    );
  });

  test('шумный URL (NOISE_URL_RE) не сканируется', async function () {
    await openHistory(h);
    await postBody(BODIES['noise-payload'].json, NOISE_URL);
    expect(h.events).toHaveLength(1);
  });
});
