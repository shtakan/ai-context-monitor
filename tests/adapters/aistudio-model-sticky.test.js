/**
 * D4 (2026-12-11): AI Studio — модель чата не должна «прыгать» на фолбэк-константу
 * после SPA-перехода.
 *
 * Проверяется РЕАЛЬНАЯ `resolveCurrentModel` (core/content-model.ts) в песочнице
 * `with (ctx)` с настоящим ModelConfig. Сценарий бага:
 *   1) в чате есть реальный сигнал модели (detectModelSignal) → модель и имя снимка
 *      запоминаются;
 *   2) после перехода в этот же чат Run settings ещё не отрисован (сигнал пуст) —
 *      модель берётся из чат-локального кэша, а не из фолбэк-константы `detectModel()`;
 *   3) новый чат без сигнала и без кэша — имя снимка очищается, а не наследует
 *      модель предыдущего чата.
 */
'use strict';

const loadEsm = require('../helpers/load-esm.js').loadEsm;
const loadEsmModule = require('../helpers/load-esm.js').loadEsmModule;
const { moduleSource } = require('../helpers/content-source.js');

const ModelConfig = loadEsm('utils/model-config.ts');
const GeminiUiModel = loadEsmModule('utils/gemini-ui-model.ts');
const MODEL_SRC = moduleSource('content-model.ts');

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

const SCOPE = 'with (ctx) { ' +
  fnDecl(MODEL_SRC, 'resolveModelDecision') + '\n' +
  fnDecl(MODEL_SRC, 'resolveCurrentModel') +
  '\n return resolveCurrentModel; }';
const makeResolve = new Function('ctx', SCOPE);

function makeCtx(over) {
  const ctx = {
    ModelConfig: ModelConfig,
    GeminiUiModel: GeminiUiModel,
    document: document,
    window: { location: { hostname: 'aistudio.google.com', pathname: '/prompts/chat-a' } },
    currentAdapter: {
      siteName: 'aistudio',
      detectModel: function () { return 'gemini-3.1-pro'; },
      detectModelSignal: function () { return ''; }
    },
    detectedModelSlug: '',
    detectedModelSlugAistudio: '',
    popupModelId: null,
    popupRawModel: '',
    geminiUiModelByFamily: {},
    lastResolvedModelId: null,
    lastModelSourceSig: '',
    lastSnapshotModelName: '',
    aiCmModelByConv: {},
    aiCmHistoryConvId: function () { return 'chat-a'; },
    aiCmAistudioDomSlug: function () { return ''; },
    debugLog: function () { },
    swallow: function () { },
    swallowSoft: function () { },
    console: { log: function () { } }
  };
  Object.assign(ctx, over || {});
  return ctx;
}

describe('D4: AI Studio — чат-локальный кэш модели', function () {
  test('сигнал есть → модель и имя снимка запоминаются', function () {
    const ctx = makeCtx({
      currentAdapter: {
        siteName: 'aistudio',
        detectModel: function () { return 'gemini-3.1-pro'; },
        detectModelSignal: function () { return 'gemini-3.8-flash'; }
      }
    });
    const run = makeResolve(ctx);

    expect(run()).toBe('gemini-3.8-flash');
    expect(ctx.lastSnapshotModelName).toBe('Gemini 3.8 Flash');
    expect(ctx.aiCmModelByConv['aistudio|chat-a']).toBe('gemini-3.8-flash');
  });

  test('сигнала нет после SPA → модель берётся из кэша, а не из фолбэка', function () {
    const ctx = makeCtx({
      aiCmModelByConv: { 'aistudio|chat-a': 'gemini-3.8-flash' }
    });
    const run = makeResolve(ctx);

    expect(run()).toBe('gemini-3.8-flash');
    expect(ctx.lastSnapshotModelName).toBe('Gemini 3.8 Flash');
  });

  test('новый чат без сигнала и кэша → имя снимка очищается (не наследует чужую модель)', function () {
    const ctx = makeCtx({
      aiCmHistoryConvId: function () { return 'chat-b'; },
      lastSnapshotModelName: 'Gemini 3.8 Flash'
    });
    const run = makeResolve(ctx);

    expect(run()).toBe('gemini-3.8-flash'); // дефолт сайта (2026-12-12 P1), не фолбэк-константа 3.1
    expect(ctx.lastSnapshotModelName).toBe('');
    expect(ctx.aiCmModelByConv['aistudio|chat-b']).toBeUndefined();
  });

  test('другой сайт не затрагивается: кэш ведётся только для aistudio', function () {
    const ctx = makeCtx({
      window: { location: { hostname: 'gemini.google.com', pathname: '/app/chat-a' } },
      currentAdapter: {
        siteName: 'gemini',
        detectModel: function () { return ''; },
        detectModelSignal: function () { return ''; }
      },
      lastSnapshotModelName: 'Gemini 3.6 Flash'
    });
    const run = makeResolve(ctx);

    run();
    expect(Object.keys(ctx.aiCmModelByConv)).toHaveLength(0);
  });
});
