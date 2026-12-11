/**
 * v1.8 (Step D.9): карта исходников MAIN-перехватчика DeepSeek.
 *
 * core/deepseek/deepseek-intercept.js декомпозирован: кластер диагностики (СЕКЦИЯ 13/13D/13B —
 * диагностический дампа, вербатим usage по ходам, измерение live vs network) вынесен
 * в core/deepseek/deepseek-diag.js (шаг D.1), кластер сетевого дозапроса истории в момент
 * экспорта (СЕКЦИЯ 9C, O-18 фаза 2) — в core/deepseek/deepseek-netsync.js (шаг D.2), кластер
 * REFETCH/URL-гигиены (СЕКЦИЯ 10 — гард перекрёста convId, СЕКЦИЯ 10B — хелперы
 * MERGE-дозапроса: collectHeaders/stripCacheParams/historyRefetchUrl/historyUrlForConv/
 * refetchFullHistory/scheduleHistoryRefetch) — в core/deepseek/deepseek-refetch.js (шаг D.3),
 * кластер цепочки/текста хода (СЕКЦИЯ 5 — MODEL-хелпер getModelSlug, СЕКЦИЯ 6 —
 * buildActiveChain, СЕКЦИЯ 7 — collectTurnText/collectTurnReasoning/composeTurnText +
 * hidden-пометки базы DS_PP_VISIBLE_MARKER/hasInjectedUserPrompt) — в
 * core/deepseek/deepseek-parse.js (шаг D.4), кластер CONV ID + детектора смены чата
 * (СЕКЦИЯ 3 — getConvId, resetForNewConversation, checkConvChange и патчи
 * history.pushState/replaceState/popstate) — в core/deepseek/deepseek-conv.js (шаг D.5),
 * кластер EMIT (СЕКЦИЯ 4 — buildDispatchSignature, emitBaseSnapshot, clipTurnText/
 * turnsSnapshot и мост ai-cm-turns-snap-request/response) — в core/deepseek/deepseek-emit.js
 * (шаг D.6), кластер NETWORK (СЕКЦИИ 11/12 — обёртка window.fetch и обёртки
 * XMLHttpRequest.prototype.open/send/setRequestHeader + копилки lastAuthHeaders/
 * lastHistoryUrl) — в core/deepseek/deepseek-net.js (шаг D.7), кластер INGEST (СЕКЦИЯ 8 —
 * ingestHistory: приёмка авторитетного снимка history_messages, сборка turnsMap по
 * ходам, детектор усечения цепочки с тихим дозапросом, режимы MERGE/export-sync) —
 * в core/deepseek/deepseek-ingest.js (шаг D.8).
 * Порядок в MODULES — ровно порядок инъекции в core/background.ts (registerSafe
 * 'ai-cm-deepseek-intercept-v12', document_start, world 'MAIN'): модули идут ПЕРЕД
 * core/deepseek/deepseek-intercept.js.
 *
 * Скрипты одного registerContentScripts-пакета исполняются в одном мировом глобальном
 * лексическом скоупе: до связки на window.AiCmDeepseekDiag / window.AiCmDeepseekNetsync /
 * window.AiCmDeepseekRefetch / window.AiCmDeepseekParse / window.AiCmDeepseekConv /
 * window.AiCmDeepseekEmit / window.AiCmDeepseekNet / window.AiCmDeepseekIngest лежит
 * только __bind, после связки ядро раздаёт значения функций модулей по прежним именам
 * (alias-блоки в ядре).
 * Тела модулей объявлены ВНУТРИ `with (D) { … }` и НЕ имеют префиксов `D.` — свободные
 * имена резолвятся в with-объект (ES3 Annex B), как в gemini-oracle.js / pagination.js.
 * Часть тел живёт в PURE-зонах модулей (вне with) — им ядро не нужно.
 *
 * ВАЖНО: перенос кода обязан быть БАЙТОВЫМ, включая ведущие отступы, и рабочие файлы
 * обязаны остаться в LF (.gitattributes: *.js text eol=lf). Часть пин-тестов ищет
 * литералы с ведущими пробелами и режет функции по терминаторам '\n  function '.
 *
 * Потребители: тесты, которые режут функцию из источника по имени
 * (`src.indexOf('function ' + name + '(')`) или по маркерам-комментариям.
 */

const fs = require('fs');
const { readCore } = require('./core-src.js');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

// Порядок = порядок js[] в core/background.ts для 'ai-cm-deepseek-intercept-v11'.
// utils/debug.ts сюда НЕ входит: он не декомпозировался (как и в content-source.js).
const MODULES = [
  'core/deepseek/deepseek-diag.js',
  'core/deepseek/deepseek-netsync.js',
  'core/deepseek/deepseek-refetch.js',
  'core/deepseek/deepseek-parse.js',
  'core/deepseek/deepseek-conv.js',
  'core/deepseek/deepseek-emit.js',
  'core/deepseek/deepseek-net.js',
  'core/deepseek/deepseek-ingest.js',
  'core/deepseek/deepseek-files.js',
  'core/deepseek/deepseek-sse.js'
];
const INTERCEPT_JS = 'core/deepseek/deepseek-intercept.js';

/** Пути (от корня репозитория) всех файлов перехватчика в порядке инъекции. */
const SOURCES = MODULES.concat([INTERCEPT_JS]);

function readSource(rel) {
  const text = readCore(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  // Рабочая копия на Windows может быть CRLF (eol=lf в .gitattributes гарантирует LF
  // только в индексе/блобах) — нормализуем к LF, чтобы склейка была байт-стабильной.
  return text.replace(/\r\n/g, '\n');
}

/** Исходник одного модуля по имени файла ('deepseek-diag.js' или с путём). */
function moduleSource(name) {
  const rel = name.indexOf('/') === -1 ? 'core/deepseek/' + name : name;
  return readSource(rel);
}

/** Конкатенация модулей + deepseek-intercept.js в порядке инъекции (единый скоуп). */
const deepseekSource = SOURCES.map(readSource).join('\n');

module.exports = {
  ROOT,
  MODULES,
  INTERCEPT_JS,
  SOURCES,
  readSource,
  moduleSource,
  deepseekSource,
  // алиасы, чтобы свопы читались единообразно с gemini-intercept-source.js:
  interceptSource: deepseekSource,
  source: deepseekSource
};