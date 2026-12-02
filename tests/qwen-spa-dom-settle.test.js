'use strict';
/**
 * BUG-26 (SPA, 2026-11-28): после смены чата Qwen адаптер мог отдать сообщения
 * ПРЕЖНЕГО разговора (React ещё не заменил список). Проход принимал их за базу
 * нового чата: ctx-snap 3761/0.4% для чата с 1 186 363, а ручной экспорт из попапа
 * мог уйти в host-level кэш другого разговора.
 *
 * Здесь: чистые предикаты (отпечаток + удержание) и source-пины проводки.
 */
const fs = require('fs');
const path = require('path');
const { moduleSource } = require('./helpers/content-source.js');
const { readCore } = require('./helpers/core-src.js');

const ROOT = path.join(__dirname, '..');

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

const POLICY_SRC = moduleSource('content-threshold-policy.ts');
const api = new Function('ctx',
  'with (ctx) { ' + fnDecl(POLICY_SRC, 'aiCmMessagesFingerprint') + '\n' +
  fnDecl(POLICY_SRC, 'resolveQwenDomSettle') + '\n' +
  ' return { fp: aiCmMessagesFingerprint, settle: resolveQwenDomSettle }; }'
)({});

function msgs(count, textLen, first, last) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({ role: i % 2 === 0 ? 'user' : 'assistant', text: 'x'.repeat(textLen) });
  }
  if (out.length) {
    out[0].text = first + 'x'.repeat(Math.max(0, textLen - first.length));
    out[out.length - 1].text = 'x'.repeat(Math.max(0, textLen - last.length)) + last;
  }
  return out;
}

describe('BUG-26: отпечаток DOM адаптера', function () {
  test('пустой список — пустой отпечаток (удержание невозможно)', function () {
    expect(api.fp([])).toBe('');
    expect(api.fp(null)).toBe('');
  });

  test('одинаковые списки дают одинаковый отпечаток', function () {
    expect(api.fp(msgs(3, 20, 'first', 'last'))).toBe(api.fp(msgs(3, 20, 'first', 'last')));
  });

  test('другой чат отличается числом сообщений', function () {
    expect(api.fp(msgs(3, 20, 'a', 'b'))).not.toBe(api.fp(msgs(4, 20, 'a', 'b')));
  });

  test('другой чат отличается краями текста при том же числе', function () {
    expect(api.fp(msgs(3, 20, 'old-question', 'old-answer')))
      .not.toBe(api.fp(msgs(3, 20, 'new-question', 'new-answer')));
  });
});

describe('BUG-26: resolveQwenDomSettle', function () {
  const base = { site: 'qwen', baseSeen: false, staleFingerprint: '3|60|10|9|old-last', currentFingerprint: '3|60|10|9|old-last' };

  test('qwen без сети и тот же список — держим', function () {
    expect(api.settle(base)).toBe(true);
  });

  test('сеть пришла — не держим (у сети приоритет)', function () {
    expect(api.settle(Object.assign({}, base, { baseSeen: true }))).toBe(false);
  });

  test('список изменился — не держим', function () {
    expect(api.settle(Object.assign({}, base, { currentFingerprint: '4|80|9|8|new-last' }))).toBe(false);
  });

  test('другой сервис — не держим', function () {
    expect(api.settle(Object.assign({}, base, { site: 'gemini' }))).toBe(false);
  });

  test('нет эталона — не держим (обычный F5-путь)', function () {
    expect(api.settle(Object.assign({}, base, { staleFingerprint: '' }))).toBe(false);
  });

  test('BUG-28: предохранитель maxHoldMs снимает удержание', function () {
    expect(api.settle(Object.assign({}, base, { holdSince: 1000, now: 5000, maxHoldMs: 8000 }))).toBe(true);
    expect(api.settle(Object.assign({}, base, { holdSince: 1000, now: 9500, maxHoldMs: 8000 }))).toBe(false);
  });
});

describe('BUG-26: проводка в content.ts', function () {
  const CONTENT = fs.readFileSync(path.join(ROOT, 'core', 'content.ts'), 'utf8');
const INTERCEPT = readCore('core/qwen-intercept.ts',
  fs.readFileSync(path.join(ROOT, 'core', 'qwen-intercept.ts'), 'utf8'));

  test('эталон назначается ДО resetConversationState и не читает DOM события', function () {
    const listener = CONTENT.slice(CONTENT.indexOf("addEventListener('ai-cm-conversation-changed'"));
    const capture = listener.indexOf("aiCmQwenStaleDomFingerprint = aiCmLastAdapterFingerprint || ''");
    const reset = listener.indexOf('resetConversationState();');
    expect(capture).toBeGreaterThan(-1);
    expect(reset).toBeGreaterThan(-1);
    expect(capture).toBeLessThan(reset);
    // DOM в событии не читаем — иначе Firefox даёт отпечаток уже нового чата.
    expect(listener.slice(0, reset)).not.toContain('currentAdapter.extractMessages()');
  });

  test('BUG-28: эталон берётся из последнего прохода, а не из DOM события', function () {
    const listener = CONTENT.slice(CONTENT.indexOf("addEventListener('ai-cm-conversation-changed'"));
    expect(listener).toContain('aiCmQwenStaleDomFingerprint = aiCmLastAdapterFingerprint');
    // Отпечаток каждого прохода обновляется в processAndSend.
    const send = CONTENT.slice(CONTENT.indexOf('function processAndSend('));
    expect(send).toContain('aiCmLastAdapterFingerprint = aiCmMessagesFingerprint(adapterMsgs)');
    // Предохранитель от вечного hold.
    expect(CONTENT).toContain('maxHoldMs: 8000');
    expect(CONTENT).toContain("event: 'release', reason: 'max-hold'");
  });

  test('BUG-28: метка hold сбрасывается на chat-change (heldMs — от нового чата)', function () {
    const listener = CONTENT.slice(CONTENT.indexOf("addEventListener('ai-cm-conversation-changed'"));
    const capture = listener.indexOf('aiCmQwenStaleDomFingerprint = aiCmLastAdapterFingerprint');
    const sinceReset = listener.indexOf('aiCmQwenStaleDomSince = 0');
    const stateReset = listener.indexOf('resetConversationState();');
    expect(capture).toBeGreaterThan(-1);
    expect(sinceReset).toBeGreaterThan(capture);
    expect(sinceReset).toBeLessThan(stateReset);
  });

  test('BUG-28: полная история кэшируется и переигрывается на SPA-возврате', function () {
    expect(INTERCEPT).toContain('rememberHistory(chatId, payload)');
    expect(INTERCEPT).toContain('replayHistoryCache(next)');
    expect(INTERCEPT).toContain("event: 'cache-replay'");
  });

  test('проход удерживается по resolveQwenDomSettle и повторяется по таймеру', function () {
    expect(CONTENT).toContain('resolveQwenDomSettle({');
    expect(CONTENT).toContain('aiCmQwenStaleDomRetry = setTimeout');
    expect(CONTENT).toContain('aiCmQwenStaleDomFingerprint = \'\';');
    expect(CONTENT).toContain("aiCmDiagLine('qwen-dom-settle'");
  });

  test('удержание стоит ДО записи aiCmAdapterBaseCount (иначе база чужого чата уже принята)', function () {
    const call = CONTENT.indexOf('aiCmQwenHoldStaleDomPass(svc, adapterMsgs, messageCount)');
    const adopt = CONTENT.indexOf('aiCmAdapterBaseCount = messageCount;', call);
    expect(call).toBeGreaterThan(-1);
    expect(adopt).toBeGreaterThan(call);
  });
});
