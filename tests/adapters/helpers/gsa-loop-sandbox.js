/**
 * Песочница РЕАЛЬНЫХ функций перехватчика GSA (core/google-search/intercept.js) для тестов
 * петли GSA (tests/adapters/gsa-loop-guard.test.js).
 *
 * Функции вырезаются из исходника по балансу фигурных скобок и собираются в один скоуп
 * `with (ctx) { … }`, а состояние песочницы (карты гарда, флаг скролла, база) объявляется
 * ЛЕКСИЧЕСКИ внутри этого скоупа и отдаётся наружу аксессорами — ровно как общий лексический
 * скоуп контент-скриптов в браузере. Иначе присваивание в срезе ушло бы в объект ctx, а гард
 * читал бы прежнюю привязку, и тест был бы зелёным на сломанном коде.
 *
 * Вынесено из теста отдельным модулем: так песочницу можно поднять и из отладочного скрипта,
 * не тащя за собой весь jest-контекст (на этом шаге уже была потеряна пара итераций).
 */

const fs = require('fs');
const path = require('path');

const Parser = require('../../helpers/load-esm.js').loadEsmModule('utils/google-search-folwr-parser.ts');
// P2-3: имя cross-world события — из настоящего каталога, не литералом.
const { AI_CM_EVENTS } = require('../../helpers/ai-cm-events.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const INTERCEPT = require('../../helpers/core-src.js').readCore('core/google-search/intercept.ts', fs.readFileSync(path.join(ROOT, 'core', 'google-search', 'intercept.ts'), 'utf8'));

// Рез по балансу фигурных скобок (как в tests/o32-gsa-canonical-thread-invariant.test.js).
// ОГРАНИЧЕНИЕ: счётчик не различает скобки в строках/комментариях, поэтому функции с
// литералом `")]}'"` (diagPreview) резать нельзя — такие хелперы кладутся в ctx заглушкой.
// Срез проверяется на синтаксическую целостность: обман баланса падает громко, не молча.
function fnDecl(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('declaration not found: ' + name);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        const body = src.slice(start, i + 1);
        if (body.slice(-1) !== '}') throw new Error('truncated declaration: ' + name);
        try { new Function(body); } catch (e) { throw new Error('broken declaration: ' + name + ' — ' + e.message); }
        return body;
      }
    }
  }
  throw new Error('unbalanced declaration: ' + name);
}

// Функции, которые зовёт сам тест (SCOPE_FNS нужен для нарезки исходника — экспорт отдельно,
// иначе наружу уходили бы имена, которых в Api нет).
// ВАЖНО: сюда нельзя класть имена, которые тест подменяет в ctx (например
// virtualScrollBackfill-заглушку для пути пагинации): `Api.virtualScrollBackfill = X`
// резолвит X из `with (ctx)` и затёр бы РЕАЛЬНУЮ функцию песочницы.
const API_FNS = [
  'applyTurns', 'buildDetail', 'followFolwrPagination', 'probeFolwrCompleteness',
  'folwrRunPermit', 'beginFolwrRun', 'endFolwrRun', 'markFolwrRunGain', 'gsaDiagLoopGuard',
  // BUG-G: поведение добора вопроса A-only хода проверяется на РЕАЛЬНЫХ функциях
  'mergeTurns', 'fillUserTextFromLiveDom', 'messagesFromTurns'
];

const SCOPE_FNS = [
  'messagesFromTurns',
  'gsaTurnKeyOfLocal',
  'gsaTurnKey',
  'seedSeenKeys',
  // BUG-E: хвост «разорванного» хода чистится и в applyTurns/absorbForeignSnapshot.
  'dedupeTurnsForCache',
  'isRawXssiPayload',
  'isUsableTurn',
  'hasUsableTurns',
  'isGarbageBody',
  'buildDetail',
  'emitDetail',
  'cacheSet',
  'isForeignThread',
  'segmentTurnsOf',
  'activateThread',
  'absorbForeignSnapshot',
  // BUG-D: направление слияния ходов — нужен applyTurns нарезки (иначе ReferenceError)
  'unionTurnsByDirection',
  'applyTurns',
  // BUG-G: mergeTurns зовёт добор вопроса из живого DOM (fillUserTextFromLiveDom)
  'mergeTurns',
  'mergeStreamTurns',
  'fillUserTextFromLiveDom',
  // гард прогонов на тред (предмет задачи «петля GSA»)
  'gsaDiagLoopGuard',
  'folwrRunSince',
  'folwrRunPermit',
  'beginFolwrRun',
  'endFolwrRun',
  'markFolwrRunGain',
  // диаг-строка гарда виртуального скролла
  'gsaDiagVs',
  // BUG-M (2.1.4): вердикт полноты пассивного снимка и debounce «тишины» — mergeTurns
  // больше не считает domTurns сам, а планирует переэмит через эти функции.
  'passiveFingerprint', 'passiveCursorOf', 'passiveHasHistoryCursor', 'passiveDomTurns',
  'passiveVerdictOf', 'gsaSettleRow', 'gsaSettleCancelTimer', 'gsaSettleDrop',
  'gsaSettleDropAll', 'gsaSettleArm', 'gsaSettleFlush', 'gsaSettleFlushChecked',
  // прогоны
  'followFolwrPagination',
  'probeFolwrCompleteness',
  'emitProbeState',
  'findChatScroller',
  'virtualScrollBackfill'
];

const STATE_ACCESSORS = [
  'folwrRunAtMap', 'folwrNoGainMap', 'folwrRunLiveMap', 'folwrRunLastVerdict',
  'folwrGainSeenAtMap', 'vsActive', 'lastFullTurns', 'lastFullMessages', 'lastFullSnapshot',
  'baseThreadId', 'currentThreadId'
];

const SCOPE_DECLS = [
  'var folwrRunAtMap = {};',
  'var folwrNoGainMap = {};',
  'var folwrRunLiveMap = {};',
  'var folwrRunLastVerdict = {};',
  'var folwrGainSeenAtMap = {};',
  'var vsActive = null;',
  'var FOLWR_RUN_MIN_COOLDOWN_MS = 2000;',
  'var FOLWR_NO_GAIN_COOLDOWN_MS = 30000;',
  'var FOLWR_PAGE_DELAY_MS = 400;',
  'var FOLWR_PROBE_MAX_STEPS = 10;',
  'var probedTids = {};',
  'var FOLWR_MAX_PAGES = 12;',
  'var VS_MAX_ITERATIONS = 20;',
  'var VS_STEP_WAIT_MS = 800;',
  'var VS_STALL_LIMIT = 3;',
  'var lastFullTurns = [];',
  'var lastFullMessages = [];',
  'var lastFullSnapshot = null;',
  'var seenKeys = {};',
  'var currentThreadId = "";',
  'var emittedThreadId = "";',
  'var baseThreadId = "";',
  'var detectedModelSlug = "gemini-search-default";',
  'var MAX_CACHE_ENTRIES = 10;',
  'var threadCache = new Map();',
  'var activeFolwrInFlight = {};',
  'var lastFolwrSig = "";',
  'var lastDiagSwitchSig = "";',
  'var sorryCooldownUntil = 0;',
  'var evidences = [];',
  'var vsCalls = [];',
  // Гейта диагностики здесь НЕТ намеренно: `var __gate` перекрывал бы одноимённое свойство
  // ctx (bare-идентификатор в `with` разрешается лексически), и тест не смог бы включить
  // гейт извне. Гейт живёт только в ctx (ctx.diagGate) — как sessionStorage в браузере.
  // Мутируемые хелперы песочницы: объявлены ЗДЕСЬ (а не положены в ctx) — присваивание
  // обязано менять ту же привязку, которую читает срез перехватчика.
  'var __domTurns = [];',
  'var __scroller = null;',
  // BUG-M (2.1.4): состояние debounce «тишины» — та же лексическая привязка, что у базы.
  'var SETTLE_MS = 1000;',
  'var SETTLE_MAX_TIDS = 50;',
  'var gsaSettleRows = Object.create(null);',
  'var gsaSettleTimers = Object.create(null);'
];

const SCOPE_EXPORTS = [
  'var Api = {};',
  API_FNS.map(function (n) { return 'Api.' + n + ' = ' + n + ';'; }).join('\n'),
  STATE_ACCESSORS.map(function (n) {
    return "Object.defineProperty(Api, '" + n + "', { enumerable: true, get: function () { return " + n + '; } });';
  }).join('\n'),
  "Object.defineProperty(Api, 'evidences', { enumerable: true, get: function () { return evidences; } });",
  "Object.defineProperty(Api, 'inFlight', { enumerable: true, get: function () { return activeFolwrInFlight; } });",
  "Object.defineProperty(Api, 'vsCalls', { enumerable: true, get: function () { return vsCalls; } });",
  "Object.defineProperty(Api, 'domTurns', { enumerable: true, get: function () { return __domTurns; } });",
  "Object.defineProperty(Api, 'scrollerEl', { enumerable: true, get: function () { return __scroller; } });",
  // Подмена реализации Варианта Б для тестов пагинации (D1/D2/R1): реальный скролл там
  // стартует по setTimeout и живёт 800 мс — несовместимо с прокачкой микрозадач.
  // Re-entrancy-гард скролла проверяется на РЕАЛЬНОЙ функции в D3/D4.
  'Api.setVsImpl = function (fn) { vsDispatch = fn; };',
  "Object.defineProperty(Api, 'realVs', { enumerable: true, get: function () { return virtualScrollBackfill; } });",
  'Api.setScroller = function (el) { __scroller = el; };',
  'Api.switchThread = function (t) { currentThreadId = t; };',
  'Api.setThread = function (t) { currentThreadId = t; baseThreadId = t; };',
  'return Api;'
];

// Срез вставляется двумя шагами: (1) `var __code` со JSON-экранированным текстом функций —
// единственная форма, которую принимает тело `with` (голый строковый литерал там выражение,
// а не оператор, и function-декларации в него не хойстятся: проверено — «f is not defined»);
// (2) `eval(__code)` ВНУТРИ `with` — декларации попадают в тот же лексический скоуп, что и
// `with (ctx)`, поэтому хелперы и состояние видны телам функций ровно как в браузере.
// JSON.stringify экранирует и апострофы (`")]}'"` в isRawXssiPayload), и обратные кавычки
// в комментариях (`f.txt`); текст функций остаётся байт-в-байт исходным.
const SANDBOX_CODE = SCOPE_FNS.map(function (n) { return fnDecl(INTERCEPT, n); }).join('\n');

const SCOPE = 'with (ctx) {' +
  'var __code = ' + JSON.stringify(SANDBOX_CODE) + ';' +
  'eval(__code);' +
  SCOPE_DECLS.join(' ') +
  SCOPE_EXPORTS.join(' ') + '}';

const makeApiRaw = new Function('ctx', SCOPE);

// P2-3: в бандле AI_CM_EVENTS приходит из utils/events.ts в тот же скоуп;
// в песочнице кладём его в ctx (мутируем, чтобы тест видел свой же объект).
function makeApi(ctx) {
  ctx.AI_CM_EVENTS = AI_CM_EVENTS;
  // console-hygiene: срез перехватчика печатает через aiCmGsaLog (гейт MAIN).
  // В песочнице utils/debug.js нет — по умолчанию шлём в ctx.console (журнал теста).
  if (typeof ctx.aiCmGsaLog !== 'function') {
    ctx.aiCmGsaLog = function (msg) { if (ctx.console && typeof ctx.console.log === 'function') ctx.console.log(msg); };
  }
  return makeApiRaw(ctx);
}

// Ответ сети для шагов пагинации: тела отдаются по очереди (последнее — повторяется).
function makeFetch(bodies, url) {
  const queue = bodies.slice();
  return function () {
    const body = (queue.length > 1) ? queue.shift() : (queue[0] || '');
    return Promise.resolve({
      ok: true,
      status: 200,
      url: url,
      clone: function () { return this; },
      text: function () { return Promise.resolve(body); }
    });
  };
}

// BUG-M: песочница пассивного вердикта полноты и гейта probe. Отдельная от основной,
// потому что здесь `probeFolwrCompleteness` НЕ нарезается: тест подменяет её заглушкой
// из ctx и проверяет, запускается ли probe вообще (folif mstk → нет, AUtEx… → да).
// Всё остальное — тот же лексический скоуп и состояние, что у основной песочницы.
const PASSIVE_FNS = [
  'messagesFromTurns', 'gsaTurnKeyOfLocal', 'gsaTurnKey', 'seedSeenKeys', 'dedupeTurnsForCache',
  'isRawXssiPayload', 'isUsableTurn', 'hasUsableTurns', 'isGarbageBody', 'buildDetail', 'emitDetail',
  'cacheSet', 'isForeignThread', 'segmentTurnsOf', 'activateThread', 'absorbForeignSnapshot',
  'unionTurnsByDirection', 'applyTurns', 'mergeStreamTurns', 'mergeTurns', 'gsaProbeAfterPassiveSnapshot',
  // BUG-M (2.1.4): признак полноты — «поток успокоился» (per-tid debounce), см. mergeTurns
  'passiveFingerprint', 'passiveCursorOf', 'passiveHasHistoryCursor', 'passiveDomTurns',
  'passiveVerdictOf', 'gsaSettleRow', 'gsaSettleCancelTimer', 'gsaSettleDrop',
  'gsaSettleDropAll', 'gsaSettleArm', 'gsaSettleFlush', 'gsaSettleFlushChecked'
];

const PASSIVE_EXPORTS = [
  'var Api = {};',
  PASSIVE_FNS.map(function (n) { return 'Api.' + n + ' = ' + n + ';'; }).join('\n'),
  STATE_ACCESSORS.map(function (n) {
    return "Object.defineProperty(Api, '" + n + "', { enumerable: true, get: function () { return " + n + '; } });';
  }).join('\n'),
  "Object.defineProperty(Api, 'threadCache', { enumerable: true, get: function () { return threadCache; } });",
  'return Api;'
];

const PASSIVE_CODE = PASSIVE_FNS.map(function (n) { return fnDecl(INTERCEPT, n); }).join('\n');

const PASSIVE_SCOPE = 'with (ctx) {' +
  'var __code = ' + JSON.stringify(PASSIVE_CODE) + ';' +
  'eval(__code);' +
  SCOPE_DECLS.join(' ') +
  PASSIVE_EXPORTS.join(' ') + '}';

const makePassiveApiRaw = new Function('ctx', PASSIVE_SCOPE);

function makePassiveApi(ctx) {
  ctx.AI_CM_EVENTS = AI_CM_EVENTS;
  if (typeof ctx.aiCmGsaLog !== 'function') {
    ctx.aiCmGsaLog = function (msg) { if (ctx.console && typeof ctx.console.log === 'function') ctx.console.log(msg); };
  }
  return makePassiveApiRaw(ctx);
}

module.exports = {
  ROOT: ROOT,
  INTERCEPT: INTERCEPT,
  Parser: Parser,
  fnDecl: fnDecl,
  makeApi: makeApi,
  makePassiveApi: makePassiveApi,
  makeFetch: makeFetch,
  SCOPE_FNS: SCOPE_FNS,
  API_FNS: API_FNS,
  PASSIVE_FNS: PASSIVE_FNS,
  SANDBOX_CODE: SANDBOX_CODE
};
