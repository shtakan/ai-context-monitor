/**
 * v2.0 (этап 2/3): карта исходников MAIN-перехватчика Gemini.
 *
 * core/gemini/gemini-intercept.js декомпозирован: кластер скрытого скролла вынесен в
 * core/gemini/gemini-hidden-scroll.js. Порядок в MODULES — ровно порядок инъекции в
 * core/background.ts (registerSafe 'ai-cm-gemini-intercept', document_start,
 * world 'MAIN'): модули идут ПЕРЕД core/gemini/gemini-intercept.js.
 *
 * v2.0 (Phase 3 step 1): кластер диагностики (DIAG_TOKENS-сканер и логи холодного старта) вынесен
 * в core/gemini/gemini-diag.js и добавлен в MODULES тем же порядком, что и в js[] core/background.ts
 * (hidden-scroll -> diag -> ядро). Ядро при отсутствии модуля деградирует мягко, но в браузере
 * он подключён всегда, поэтому конкатенация ниже по-прежнему равна единому скоупу страницы.
 *
 * v2.0 (Phase 3 step 6): кластер парсеров кадра batchexecute (parseByBytes / parseByLines /
 * parseBatchExecute + tolerant-salvage обрезанного кадра) вынесен в core/gemini/gemini-parse.js и
 * добавлен в MODULES тем же порядком, что и в js[] core/background.ts (rpc -> parse -> ядро).
 * Парсеры живут в модуле, поэтому fnDecl(...) режет их ОТТУДА; в ядре остались только
 * блок связки (__bind + алиасы) и handleOuter, который модуль получает инжекцией.
 * Песочницы тестов передают модулю его зависимости как ctx.D = ctx (D.<имя> — биндинг).
 *
 * v2.0 (Phase 3 step 9): SSE-кластер (перехват сети — врапперы fetch и XMLHttpRequest) вынесен
 * в core/gemini/gemini-sse.js и добавлен в MODULES тем же порядком, что и в js[] core/background.ts
 * (parse -> sse -> ядро). Модуль не объявляет врапперы на верхнем уровне: ядро получает
 * installNetworkHooks() и зовёт его из прежнего места установки, поэтому конкатенация ниже
 * по-прежнему ставит сетевые патчи ровно один раз и в исходном порядке.
 *
 * v2.0 (Phase 3 step 10): кластер пагинации и контроля полноты (extractCursor/
 * classifyOpaque(+Wide)/findCursors/edges8/refreshMinOrderTracking, paginateLoop, finishQuiet,
 * runCompletenessProbe, runCompletenessWatchdog, finishWatchdogDecision) вынесен в
 * core/pagination/pagination.js и добавлен в MODULES тем же порядком, что и в js[]
 * core/background.ts (sse -> pagination -> ядро). Тела функций перенесены БАЙТОВЫМИ, без
 * префикса `D.`: объявления лежат внутри `with (D) { … }`, поэтому свободное имя
 * резолвится в with-объект. Именно этим механизмом — и только им — существующие пины
 * исполняют вырезанные тела (`with (ctx)`, без ключа D), поэтому ассерты не менялись ни
 * в одном сьюте.
 *
 * v2.0 (Phase 3 step 11): кластер лоадера полной истории (LOADER_*, MIN_SCROLL_H_FOR_ENGAGEMENT,
 * SCROLL_PAUSE_HIDDEN_MS, loadFullHistoryInvisibly со вложенными помощниками,
 * LOADER_SIGNAL_WAIT_*, maybeStartLoader, слушатель visibilitychange, консольный хэндл ручного
 * запуска) вынесен в core/gemini/gemini-loader-scroll.js и добавлен в MODULES тем же порядком, что и в
 * js[] core/background.ts (pagination -> loader-scroll -> ядро). В отличие от шага 10, тела
 * перенесены с префиксом `D.` (объявления лежат в IIFE-каркасе модуля, а не в `with (D)`),
 * поэтому песочницы, исполняющие вырезанные тела, обязаны получить ключ `D: ctx` (см. выше).
 *
 *
 * Phase 3 (payload, шаг 1): структурные предикаты и хелперы payload (фильтры мусора,
 * сбор вложений и текста хода, карта структуры, скелет страницы) вынесены в
 * core/gemini/gemini-payload.js и добавлены в MODULES тем же порядком, что и в js[]
 * core/background.ts (files -> payload -> ingest -> ядро). Тела перенесены БАЙТОВЫМИ.
 * Модуль ЧИСТЫЙ: ни состояния ядра, ни объекта связи — ни один его вызов не требует D,
 * поэтому новых песочниц шаг не добавляет, а существующие пины находят перенесённые
 * функции в конкатенации по прежним именам.
 * Скрипты одного registerContentScripts-пакета исполняются в одном мировом
 * Phase 3 (шаг 3): детектор смены чата checkConvChange и перехваты навигации
 * (history.pushState/replaceState, popstate, document-scroll) вынесены в
 * core/gemini/gemini-spa-lifecycle.js и добавлены в MODULES тем же порядком, что и в js[]
 * core/background.ts (diag-dump -> spa-lifecycle -> ядро). Ядро зовёт __bind в прежнем
 * месте установки патчей. Тела лежат внутри `with (D)` и адресуют состояние ядра через
 * контракт (7 fn значением, 3 rw-пары, 1 ro-геттер); resetForNewConversation остался в
 * ядре — его ~70 переменных читают ingest/лоадер/пагинация. Теневых копий нет:
 * loaderBadgeTimer переехал целиком.
 * глобальном лексическом скоупе: объявления модуля видны gemini-intercept.js
 * (и наоборот) по прежним именам, без импортов и префиксов. Поэтому
 * конкатенация исходников в этом порядке — тот же текст, что и в браузере, и
 * source-level пин-тесты читают функции оттуда, где они теперь живут, не меняя
 * ни одного ассерта.
 *
 * Phase 3 (шаг 4): активный vf5-дозапрос activeRefresh и emit-обёртка
 * sanitizeMessagesForEmit вынесены в core/gemini/gemini-active-refresh.js и добавлены в MODULES
 * тем же порядком, что и в js[] core/background.ts (spa-lifecycle -> active-refresh -> ядро).
 * Тела лежат внутри `with (D)` и получают состояние ядра связкой (8 fn значением, 3 rw-пары,
 * 3 ro-геттера). В ядре остались только hoisted-форвардеры, поэтому чужие __bind-блоки
 * (пагинация, ingest, SPA-фолбэк, архив) и прежние вызовы читают те же имена, что и раньше.
 *
 * Phase 3 (шаг 5): ядро состояния (Кластер 6 — 101 var: сетевые оригиналы, turns-база,
 * пагинация, оракул, лоадер, архив, оверлей, активность, эпоха чата) вынесено в
 * core/gemini/gemini-state.js и добавлено в MODULES тем же порядком, что и в js[] core/background.ts
 * (active-refresh -> gemini-state -> ядро). Объявления перенесены БАЙТ-В-БАЙТ и лежат
 * внутри IIFE модуля, а экспортируются одним объектом window.AiCmGeminiState. Ядро
 * обёрнуто в `with (aiCmGeminiState) { … }`, поэтому свободные имена состояния резолвятся
 * в свойства этого объекта — та же переменная, без теневых копий и без D.-префиксов.
 * Песочницам пин-тестов новые имена не нужны: они режут тела функций и передают их в
 * `with (ctx)`, а литералы объявлений теперь ищутся в gemini-state.js (src.geminiSource
 * по-прежнему содержит их — конкатенация идёт в порядке инъекции).
 *
 * ВАЖНО: перенос кода обязан быть БАЙТОВЫМ, включая ведущие отступы, и рабочие
 * файлы обязаны остаться в LF. Часть пин-тестов ищет литералы с ведущими
 * пробелами ("  function finishQuiet(...)", "\n  });",
 * "            if (lastLoaderDoneReason !== 'top') {") и режет функции по
 * терминатору '\n  function '.
 *
 * Потребители: тесты, которые режут функцию из исходника по имени
 * (`src.indexOf('function ' + name + '(')`) или по маркерам-комментариям.
 */

const fs = require('fs');
const { readCore } = require('./core-src.js');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

// Порядок = порядок js[] в core/background.ts для 'ai-cm-gemini-intercept'.
// utils/* сюда НЕ входят: они не декомпозировались (как и в content-source.js).
// Phase 3 step 12: core/gemini/gemini-ingest.js идёт после loader-scroll и перед ядром — как в js[].
// Phase 3 step 13.1: core/gemini/gemini-overlay.js идёт после ingest и перед ядром — как в js[].
// Тела оверлея перенесены с префиксом D (IIFE-каркас, а не `with (D)`): песочницы, которые
// исполняют вырезанные тела, обязаны получить объект связи D (см. gemini-widget-theme-h22).
// Phase 3 step 13.2: core/gemini/gemini-archive.js идёт после overlay и перед ядром — как в js[].
// Тела архива тоже перенесены с префиксом D, поэтому песочницы archive-export-gate и
// archive-export-union получают объект связи D рядом с прежними свободными именами.
// Phase 3 step 13.3: core/gemini/gemini-oracle.js идёт после archive и перед ядром — как в js[].
// Тела оракула перенесены БЕЗ префикса D (объявления лежат внутри `with (D) { … }`, как в
// pagination и ingest), поэтому песочницы gemini-floor-confirmed / gemini-floor-self-heal /
// gemini-collapse-guard / o48-gemini-parse-fail-salvage режут тела ОТСЮДА и исполняют их
// в `with (ctx)` без ключа D — ни один ассерт этих пинов не менялся.
// Phase 3 step 5: core/gemini/gemini-state.js идёт после active-refresh и перед ядром — как в js[].
// Ядро читает/пишет его имена через `with (window.AiCmGeminiState)` (см. шапку выше).
// Phase 3 step 2: core/gemini/gemini-diag-dump.ts идёт после oracle и перед ядром — как в js[].
// Spike (Вариант А): `with (D)` в мосте дампа (ai-cm-diag-request/response) снят, три
// имени состояния префиксованы явно: D.turnsMap / D.lastOrderedIds / D.lastFailedSkeleton.
const MODULES = [
  'core/gemini/gemini-hidden-scroll.js',
  'core/gemini/gemini-diag.js',
  'core/gemini/gemini-rpc.ts',
  'core/gemini/gemini-parse.ts',
  'core/gemini/gemini-sse.js',
  'core/pagination/pagination.js',
  'core/gemini/gemini-loader-scroll.js',
  'core/gemini/gemini-payload.ts',
  'core/gemini/gemini-ingest.js',
  'core/gemini/gemini-overlay.js',
  'core/gemini/gemini-archive.js',
  'core/gemini/gemini-oracle.js',
  'core/gemini/gemini-diag-dump.ts',
  'core/gemini/gemini-spa-lifecycle.js',
  'core/gemini/gemini-active-refresh.js',
  'core/gemini/gemini-state.js'
];
const INTERCEPT_JS = 'core/gemini/gemini-intercept.js';

/** Пути (от корня репозитория) всех файлов перехватчика в порядке инъекции. */
const SOURCES = MODULES.concat([INTERCEPT_JS]);

function readSource(rel) {
  return readCore(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

/** Исходник одного модуля по имени файла ('gemini-hidden-scroll.js' или с 'core/'). */
function moduleSource(name) {
  const rel = name.indexOf('/') === -1 ? 'core/' + name : name;
  return readSource(rel);
}

/** Конкатенация модулей + gemini-intercept.js в порядке инъекции (единый скоуп). */
const geminiSource = SOURCES.map(readSource).join('\n');

module.exports = {
  ROOT,
  MODULES,
  INTERCEPT_JS,
  SOURCES,
  readSource,
  moduleSource,
  geminiSource,
  // алиасы, чтобы свопы читались единообразно:
  interceptSource: geminiSource,
  source: geminiSource
};
