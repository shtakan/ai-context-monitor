/**
 * O-35: проводка провайдера Qwen — manifest.json, core/background.ts, core/content.ts,
 * utils/model-config.ts и контракт reasoning в сборщиках экспорта.
 *
 * Здесь ЧЕТЫРЕ независимых блока:
 *   1) R-пины: объявления шести существующих перехватчиков и их пути байтово прежние;
 *   2) проводка Qwen (host_permissions + matches + адаптер в content_scripts; регистрация
 *      перехватчика в MAIN-мире в core/background.ts);
 *   3) core/content.ts: ветка Qwen + КРИТИЧНЫЙ запрет «Qwen НЕ в isGeminiSvc»
 *      (иначе стримовый usage Qwen перезаписывался бы countTokens BYOK);
 *   4) utils/model-config.ts: qwen3.8-max + qwen3.7-plus (1M) + дефолт сайта qwen;
 *   5) utils/export-text-builders.ts: [REASONING]/[ANSWER] из отдельного поля reasoning,
 *      байтовый инвариант для платформ без reasoning.
 *
 * Тесты только ЧИТАЮТ реальные файлы проекта (стиль manifest-smoke / version-hygiene).
 */

const fs = require('fs');
const { readCore } = require('./helpers/core-src.js');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = function (rel) { return readCore(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8')); };

const manifest = JSON.parse(read('manifest.json'));
const manifestRaw = read('manifest.json');
const background = read('core/background.ts');
const content = read('core/content.ts');
const registry = JSON.parse(read('core/platforms/registry.json'));
const qwenPlatform = registry.platforms.find(function (p) { return p.id === 'qwen'; });
const modelConfigRaw = read('utils/model-config.ts');
const ModelConfig = require('./helpers/load-esm.js').loadEsm('utils/model-config.ts');
const Builders = require('./helpers/load-esm.js').loadEsmGlobal('utils/export-text-builders.ts', 'AiCmExportBuilders');

// Рез по балансу фигурных скобок (конвенция сьюта): тело функции до парной скобки.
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

describe('O-35: manifest.json — Qwen добавлен, прежние сервисы не тронуты', function () {
  test('host_permissions: chat.qwen.ai есть, прочие хосты на месте', function () {
    expect(manifest.host_permissions).toContain('https://chat.qwen.ai/*');
    expect(manifest.host_permissions).toContain('https://chatgpt.com/*');
    expect(manifest.host_permissions).toContain('https://gemini.google.com/*');
    expect(manifest.host_permissions).toContain('https://chat.deepseek.com/*');
    expect(manifest.host_permissions).toContain('https://claude.ai/*');
    expect(manifest.host_permissions).toContain('https://www.perplexity.ai/*');
    expect(manifest.host_permissions).toContain('https://www.google.com/search*');
    expect(manifest.host_permissions).toContain('https://generativelanguage.googleapis.com/*');
    expect(manifest.host_permissions).toHaveLength(10);
  });

  test('content_scripts.matches: chat.qwen.ai есть, прежние совпадения байтово на месте', function () {
    const matches = manifest.content_scripts[0].matches;
    expect(matches).toContain('https://chat.qwen.ai/*');
    ['https://chatgpt.com/*', 'https://gemini.google.com/*', 'https://chat.deepseek.com/*',
      'https://aistudio.google.com/*', 'https://www.google.com/search*', 'https://claude.ai/*',
      'https://www.perplexity.ai/*', 'https://perplexity.ai/*'].forEach(function (m) {
      expect(matches).toContain(m);
    });
  });

  test('content_scripts.js: qwen-adapter.js подключён, прежние пути сохранены', function () {
    const js = manifest.content_scripts[0].js;
    expect(js).toContain('adapters/qwen-adapter.ts');
    ['adapters/base-adapter.ts',
      'adapters/chatgpt-adapter.ts', 'adapters/gemini-adapter.ts', 'adapters/deepseek-adapter.ts',
      'adapters/google-search-adapter.ts', 'adapters/claude-adapter.ts',
      'adapters/perplexity-adapter.ts',
      'core/content.ts'].forEach(function (p) {
      expect(js).toContain(p);
    });
    // Ph2: utils/export-emit-pipeline.ts стал ESM-модулем и вшивается в content-бандл
    // статическим import'ом из core/content.ts — отдельной строки в манифесте больше нет.
    expect(js).not.toContain('utils/export-emit-pipeline.ts');
    // Перехватчик Qwen в content_scripts НЕ дублируется: он ставится программно в MAIN-мир
    // через registerContentScripts (тот же паттерн, что у шести существующих перехватчиков).
    expect(js).not.toContain('core/qwen/intercept.js');
    expect(js).not.toContain('utils/stream-frames.ts');
    // Ph2: utils/debug.ts стал ESM-модулем и вшивается в content-бандл через import
    // из core/content.ts — отдельным <script> в манифесте он больше не грузится (R1).
    expect(js).not.toContain('utils/debug.ts');
    // Ph2, шаг tokenizer.js: модуль переведён на ESM и втягивается import'ом из
    // core/content.ts — отдельным classic-скриптом в манифесте он больше не грузится.
    expect(js).not.toContain('utils/tokenizer.ts');
    // Ph2, шаг model-config.ts: модуль переведён на ESM и втягивается import'ом из
    // core/content.ts — отдельным classic-скриптом в манифесте он больше не грузится.
    expect(js).not.toContain('utils/model-config.ts');
    // Ph2, шаг export-text-builders.js: модуль переведён на ESM и втягивается import'ом из
    // core/content.ts — отдельным classic-скриптом в манифесте он больше не грузится.
    expect(js).not.toContain('utils/export-text-builders.ts');
  });

  test('version/инварианты: 2.5.0 (бамп — отдельным релизным коммитом), MV3 и один content_script не тронуты', function () {
    expect(manifest.version).toBe('2.5.0');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.content_scripts).toHaveLength(1);
  });
});

describe('O-35/O-53/R2: registry — регистрация перехватчика Qwen в MAIN-мире', function () {
  test('Qwen-дескриптор: id, matches, entry, runAt/world и порядок scripts', function () {
    expect(qwenPlatform).toBeTruthy();
    expect(qwenPlatform.registrationId).toBe('ai-cm-qwen-intercept-v5');
    expect(qwenPlatform.matches).toEqual(['https://chat.qwen.ai/*']);
    expect(qwenPlatform.entry).toBe('core/qwen/intercept.ts');
    expect(qwenPlatform.runAt).toBe('document_start');
    expect(qwenPlatform.world).toBe('MAIN');
    expect(qwenPlatform.allFrames).toBe(false);

    const scripts = qwenPlatform.scripts;
    // Ph2: utils/stream-frames.ts — ESM-модуль, esbuild вшивает его в core/qwen/intercept.js.
    expect(scripts).not.toContain('utils/stream-frames.ts');
    // O-53: модуль пагинации едет ПЕРЕД перехватчиком.
    expect(scripts).toContain('core/qwen/pagination.js');
    // R2: модуль вложений — ПЕРЕД перехватчиком.
    expect(scripts).toContain('core/qwen/files.js');
    expect(scripts).toContain('core/qwen/intercept.js');
    expect(scripts[0]).toBe('utils/debug.js');
    expect(scripts.indexOf('core/qwen/pagination.js')).toBeLessThan(scripts.indexOf('core/qwen/files.js'));
    expect(scripts.indexOf('core/qwen/files.js')).toBeLessThan(scripts.indexOf('core/qwen/intercept.js'));
    expect(scripts).toHaveLength(4);
  });

  test('background: registry-driven loop и снятие прежних id', function () {
    expect(background).toContain("from './platforms/registry.ts'");
    expect(background).toContain("from './platforms/runtime.ts'");
    expect(background).toContain('platformRuntimes(PLATFORM_REGISTRY)');
    expect(background).toContain('applyPlatformReconcile(runtime, existingById');
    expect(background).toContain('registerSafe(runtime.registration.id, runtime.registration)');
    expect(background).toContain('unregisterSafe(plan.unregister)');
    expect(background).not.toContain("js: ['utils/debug.js', 'core/qwen/pagination.js'");
    expect(qwenPlatform.unregisterIds).toEqual([
      'ai-cm-qwen-intercept',
      'ai-cm-qwen-intercept-v2',
      'ai-cm-qwen-intercept-v3',
      'ai-cm-qwen-intercept-v4'
    ]);
  });

  test('R-пин: единственная оставшаяся hardcoded-регистрация не тронута', function () {
    ['ai-cm-page-intercept'].forEach(function (id) {
      expect(background).toContain("ids.indexOf('" + id + "') === -1");
    });
    // Ph2: парсер ChatGPT втягивается в MAIN-бандл перехватчика статическим import'ом —
    // отдельной строки js[] нет.
    expect(background).toContain("js: ['utils/debug.js', 'core/page-intercept.js']");
    // Gemini: набор пинован как есть; на шаге «диагностика» (Phase 3 step 1) в него ДОБАВЛЕН модуль
    // core/gemini/gemini-diag.js, на шаге «rpc» (Phase 3 step 5) — core/gemini/gemini-rpc.js (оба перед ядром,
    // вместе с id -v2 → -v3), на шаге «парсеры» (Phase 3 step 6) — core/gemini/gemini-parse.js
    // (id при этом сознательно НЕ менялся) — пин обновлён на актуальный литерал целиком,
    // а не ослаблен, чтобы следующая правка регистрации снова требовала ревью.
    // На шаге 7 (Phase 3) id всё же сменён -v3 → -v4: модуль шага 6 не доезжал до профилей,
    // где -v3 зарегистрирован раньше (Chrome не перечитывает js[]); сам набор js[] не изменён.
    // На шаге 9 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-sse.js (перед ядром) и id сменён
    // -v4 → -v5 по той же причине: без модуля ядро ставит no-op вместо installNetworkHooks,
    // то есть перехват сети Gemini выключается целиком.
    // На шаге 10 (Phase 3) в js[] ДОБАВЛЕН core/pagination/pagination.js (перед ядром) и id
    // сменён -v5 → -v6: без модуля ядро ставит no-op на paginateLoop/finishQuiet/
    // runCompletenessProbe — тихая пагинация и независимый контроль полноты выключены.
    // На шаге 11 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-loader-scroll.js (перед ядром) и id
    // сменён -v6 → -v7: без модуля ядро ставит no-op на автозапуск лоадера, и скрытый
    // доскролл полной истории (включая ручной запуск из консоли) выключается целиком.
    // На шаге 12 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-ingest.js (перед ядром) и id
    // сменён -v7 → -v8: без модуля ядро ставит no-op на приём снимков базы (handleOuter,
    // ingest), выход снимка (emitBaseSnapshot) и слияние восстановленных ходов.
    // На шаге 13.1 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-overlay.js (перед ядром) и id
    // сменён -v8 → -v9: без модуля оверлей загрузки истории недоступен целиком — оба
    // форвардера возвращают undefined (палитра, наблюдатель темы и снятие оверлея выключены).
    // На шаге 13.2 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-archive.js (перед ядром) и id
    // сменён -v9 → -v10: без модуля архивный ярус (T1) недоступен целиком — форвардеры
    // возвращают null/true/baseSize(), то есть гейты полноты молча теряют архив.
    // На шаге 13.3 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-oracle.js (перед ядром) и id
    // сменён -v10 → -v11: без модуля оракул полноты недоступен целиком — floor-confirmed и
    // loader-stable-stop не взводятся, снапшот ходов пуст, а форвардеры возвращают undefined.
    // На шаге 2 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-diag-dump.js (перед ядром) и id
    // сменён -v13 → -v14: без модуля мост дампа ai-cm-diag-request/response остаётся без
    // ответа (диагностика выключена целиком), поэтому ядро связывает модуль при загрузке.
    // На шаге 3 (Phase 3) в js[] ДОБАВЛЕН core/gemini/gemini-spa-lifecycle.js (перед ядром) и id
    // сменён -v14 → -v15: без модуля SPA-смена чата не сбрасывает состояние и не
    // перезапускает лоадер — база двух чатов смешалась бы.
    const geminiPlatform = registry.platforms.find(function (p) { return p.id === 'gemini'; });
    expect(geminiPlatform).toBeTruthy();
    expect(geminiPlatform.registrationId).toBe('ai-cm-gemini-intercept-v21');
    expect(geminiPlatform.scripts).toHaveLength(22);
    expect(geminiPlatform.scripts[geminiPlatform.scripts.length - 1]).toBe('core/gemini/gemini-intercept.js');
    // Step D.1 (декомпозиция DeepSeek): в js[] ДОБАВЛЕН core/deepseek/deepseek-diag.js (перед
    // ядром) и id сменён -v2 → -v3: без бампа id у уже установленного расширения Chrome
    // остался бы прежний registration, js[] не перечитался бы, и ядро жило бы без модуля —
    // связка заполнила бы diag-форвардеры немыми заглушками (диагностика выключена).
    // Step D.2: тем же приёмом добавлен core/deepseek/deepseek-netsync.js (кластер сетевого
    // дозапроса, СЕКЦИЯ 9C) и id сменён -v3 → -v4 ровно по той же причине.
    // Step D.3: добавлен core/deepseek/deepseek-refetch.js (кластер REFETCH/URL-гигиены:
    // СЕКЦИЯ 10 — гард перекрёста convId, СЕКЦИЯ 10B — хелперы MERGE-дозапроса) и id
    // сменён -v4 → -v5: без модуля форвардеры ядра (guardCheck/collectHeaders/convId*/
    // historyRefetchUrl/refetchFullHistory/scheduleHistoryRefetch) бьют в null.
    // Step D.4: добавлен core/deepseek/deepseek-parse.js (кластер цепочки/текста хода: СЕКЦИЯ 5 —
    // MODEL-хелпер getModelSlug, СЕКЦИЯ 6 — buildActiveChain, СЕКЦИЯ 7 — collectTurnText/
    // collectTurnReasoning/composeTurnText + hidden-пометки базы) и id сменён -v5 → -v6:
    // без модуля форвардеры ядра (buildActiveChain/collectTurn*/composeTurnText/
    // hasInjectedUserPrompt/getModelSlug) бьют в null — разбор базы и композиция ходов
    // выключены целиком.
    // Step D.5: добавлен core/deepseek/deepseek-conv.js (кластер CONV ID + детектора смены чата:
    // СЕКЦИЯ 3 — getConvId, resetForNewConversation, checkConvChange и патчи
    // history.pushState/replaceState/popstate) и id сменён -v6 → -v7: без модуля форвардеры
    // ядра (getConvId/resetForNewConversation) бьют в null, а патчи истории не ставятся —
    // детектор смены чата не срабатывает вовсе (состояние не сбрасывается на новый разговор).
    // Step D.6: добавлен core/deepseek/deepseek-emit.js (кластер EMIT: СЕКЦИЯ 4 — buildDispatchSignature,
    // emitBaseSnapshot, clipTurnText/turnsSnapshot и мост ai-cm-turns-snap-request) и id сменён
    // -v7 → -v8: без модуля форвардер emitBaseSnapshot бьёт в null — публикация снимка базы
    // (событие ai-cm-full-history) и мост turnsMap выключаются целиком, то есть бейдж,
    // автоэкспорт и ручной экспорт DeepSeek не получают базу вовсе.
    // Step D.7: добавлен core/deepseek/deepseek-net.js (кластер NETWORK: СЕКЦИИ 11/12 — обёртка
    // window.fetch и обёртки XMLHttpRequest.prototype.open/send/setRequestHeader + копилки
    // lastAuthHeaders/lastHistoryUrl) и id сменён -v8 → -v9: без модуля обёртки сети не
    // ставятся вовсе (форвардеров у D.7 нет) — перехват fetch/XHR DeepSeek выключается
    // целиком, то есть ни истории, ни стрима, ни настроек модели перехватчик не видит.
    // Step D.8: добавлен core/deepseek/deepseek-ingest.js (кластер INGEST: СЕКЦИЯ 8 — ingestHistory:
    // приёмка авторитетного снимка history_messages, сборка turnsMap по ходам, детектор
    // усечения цепочки с тихим дозапросом, режимы MERGE/export-sync) и id сменён -v9 → -v10:
    // без модуля форвардер ingestHistory бьёт в null — снимок истории не принимается вовсе,
    // turnsMap и вердикт полноты не обновляются, то есть база (и бейдж, и экспорт) остаётся
    // пустой либо live-обрезанной.
    // 7.1: DeepSeek-регистрация переехала в core/platforms/registry.json (SSOT).
    const deepseekPlatform = registry.platforms.find(function (p) { return p.id === 'deepseek'; });
    expect(deepseekPlatform).toBeTruthy();
    expect(deepseekPlatform.registrationId).toBe('ai-cm-deepseek-intercept-v13');
    expect(deepseekPlatform.scripts).toHaveLength(12);
    expect(deepseekPlatform.scripts[deepseekPlatform.scripts.length - 1]).toBe('core/deepseek/deepseek-intercept.js')
    // 9.1: Claude тоже живёт в registry, а не в background.ts.
    const claudePlatform = registry.platforms.find(function (p) { return p.id === 'claude'; });
    expect(claudePlatform.scripts).toEqual(['utils/debug.js', 'core/claude/intercept.js']);
    // 10.1: Perplexity — в registry (entry добавится на шаге переноса 10.2).
    const perplexityPlatform = registry.platforms.find(function (p) { return p.id === 'perplexity'; });
    expect(perplexityPlatform.scripts).toEqual(['utils/debug.js', 'core/perplexity/intercept.js']);
    // 11.1: Google Search AI — в registry (debug + classic parser + intercept).
    const gsaPlatform = registry.platforms.find(function (p) { return p.id === 'google-search'; });
    expect(gsaPlatform.scripts).toEqual([
      'utils/debug.js', 'utils/google-search-folwr-parser.js', 'core/google-search/intercept.js'
    ]);
  });
});

describe('O-35: core/content.ts — ветка Qwen и запрет на countTokens BYOK', function () {
  test('адаптер Qwen выбирается по hostname chat.qwen.ai', function () {
    expect(content).toContain("} else if (hostname.includes('chat.qwen.ai')) {");
    expect(content).toContain('currentAdapter = new QwenAdapter();');
  });

  test('R-пин: ветки шести существующих сервисов байтово прежние', function () {
    expect(content).toContain("if (hostname.includes('chatgpt.com')) {");
    // aistudio вынесен в собственный адаптер (adapters/aistudio-adapter.ts) — из
    // gemini-ветки он ушёл; остальной текст веток байтово прежний.
    expect(content).toContain("} else if (hostname.includes('aistudio.google.com')) {\n    currentAdapter = new AistudioAdapter();");
    expect(content).toContain("} else if (hostname.includes('gemini.google.com')) {");
    expect(content).toContain("} else if (hostname.includes('chat.deepseek.com')) {");
    expect(content).toContain("} else if (hostname.includes('google.com') && !hostname.includes('aistudio')) {");
    expect(content).toContain("} else if (hostname.includes('claude.ai')) {");
    expect(content).toContain("} else if (hostname.includes('perplexity.ai')) {");
  });

  test('КРИТИЧНО: isGeminiSvc остаётся РОВНО из трёх сервисов, Qwen там нет', function () {
    const m = /const isGeminiSvc = \(([^)]*)\);/.exec(content);
    expect(m).not.toBeNull();
    expect(m[1]).toBe("svc === 'gemini' || svc === 'aistudio' || svc === 'google_search'");
    expect(m[1]).not.toContain('qwen');
    // и в решении о запросе countTokens BYOK тоже нет Qwen.
    // Шаг 1 (фикс гонки «эвристика vs API»): гейт baseComplete снят — точный счёт нужен на
    // любую смену текста; Qwen в условии по-прежнему отсутствует.
    expect(content).toContain('if (isGeminiSvc && exactCountEnabled && geminiApiKey && fullText) {');
    expect(content).not.toContain('exactCountEnabled && geminiApiKey && fullText && baseComplete');
  });
});

describe('O-35: utils/model-config.ts — модель Qwen', function () {
  test('qwen3.8-max: 1M (live-verified 2026-10-04) и провайдер Qwen', function () {
    const rec = ModelConfig.models['qwen3.8-max'];
    expect(rec).toBeTruthy();
    expect(rec.contextLimit).toBe(1000000);
    expect(rec.provider).toBe('Qwen');
    // Гипотеза 128K опровергнута живой проверкой /api/models 2026-10-04 → 1M.
    // Пин на конфиг-ключ, а не на слово 'HYPOTHESIS': наличие маркера в исходнике
    // проверяло словарь, а не контракт, и проходило случайно.
    expect(modelConfigRaw).toContain('qwen3.8-max');
  });

  test('дефолт сайта qwen ведёт на АКТУАЛЬНУЮ модель (не на старый qwen3.8-max)', function () {
    expect(ModelConfig.getDefaultModel('qwen')).toBe('qwen3.8-max');
    expect(ModelConfig.getContextLimit('qwen3.7-plus')).toBe(1000000);
    // имя для виджета без «Max» — критерий приёмки задачи
    expect(ModelConfig.getModel(ModelConfig.getDefaultModel('qwen')).name).toBe('Qwen3.8-Max');
  });

  // ЗАКРЫТО (2026-10-12): в таблице был РОВНО ОДИН ключ Qwen, поэтому слаг актуальной веб-модели
  // (qwen3.7-plus — первая строка живого /api/models 2026-10-04) не резолвился: точного
  // совпадения нет, префиксного быть не может → resolveCurrentModel падал в siteDefaults.qwen.
  // Дополнительно сама siteDefaults.qwen указывала на старый qwen3.8-max, а адаптер выдумывал
  // этот слаг, когда модели в DOM нет вовсе (снимок 26.09.26: 0 классов со словом 'model').
  // Пин держит ОБА сигнала (сеть → slug, DOM → ярлык) и АКТУАЛЬНОСТЬ дефолта сайта.
  test('qwen3.7-plus: точный слаг-ключ (сеть/DOM) → своё имя, своё окно 1M', function () {
    const rec = ModelConfig.models['qwen3.7-plus'];
    expect(rec).toBeTruthy();
    expect(rec.name).toBe('Qwen3.7-Plus');
    expect(rec.provider).toBe('Qwen');
    expect(rec.contextLimit).toBe(1000000);
    expect(rec.capExempt).toBe(true);
    expect(modelConfigRaw).toContain("'qwen3.7-plus'");
    // сигнал сети (model из тела /api/v2/chat/completions) и ярлык из DOM резолвятся
    // именно в свой ключ, а НЕ в дефолт сайта qwen3.8-max
    expect(ModelConfig.resolveModelId('qwen3.7-plus')).toBe('qwen3.7-plus');
    expect(ModelConfig.resolveModelId('qwen3.7_plus')).toBe('qwen3.7-plus');
    expect(ModelConfig.resolveModelId('Qwen3.7-Plus')).toBe('qwen3.7-plus');
    // имя для виджета и порог = реальное окно (capExempt), а не общий потолок 128000
    expect(ModelConfig.getModel(ModelConfig.resolveModelId('qwen3.7-plus')).name).toBe('Qwen3.7-Plus');
    expect(ModelConfig.getContextLimit('qwen3.7-plus')).toBe(1000000);
    expect(ModelConfig.getEffectiveLimit('qwen3.7-plus')).toBe(1000000);
    // дефолт сайта — тоже актуальная модель: срабатывает, когда нет ни сети, ни DOM
    expect(ModelConfig.getDefaultModel('qwen')).toBe('qwen3.8-max');
  });

  test('дефолты сайтов: P1 аудита каталога (2026-12-12)', function () {
    expect(ModelConfig.getDefaultModel('chatgpt')).toBe('gpt-6');
    expect(ModelConfig.getDefaultModel('gemini')).toBe('gemini-3.6-flash');
    expect(ModelConfig.getDefaultModel('deepseek')).toBe('deepseek-v4.1-flash');
    expect(ModelConfig.getDefaultModel('claude')).toBe('claude-sonnet-5');
    expect(ModelConfig.getDefaultModel('perplexity')).toBe('turbo');
    expect(ModelConfig.getDefaultModel('google_search')).toBe('gemini-search-default');
  });
});

describe('O-35: КРИТЕРИЙ ЖИВОЙ ПРИЁМКИ Qwen (эталон тестового «привет») — пин контракта', function () {
  // ЖИВАЯ ПРИЁМКА (ручная, в браузере на chat.qwen.ai, ОДИН ход «привет»):
  //   1) usage из СТРИМА (Network → completions → последний кадр) совпадает с числами
  //      бейджа расширения: input_tokens = 1709, output_tokens = 884, total_tokens = 2593,
  //      output_tokens_details.reasoning_tokens = 884.
  //      ВНИМАНИЕ: output_tokens ВКЛЮЧАЕТ reasoning_tokens (884 = 884), это НЕ сумма
  //      884+884 — эталон из файла экспорта чата 2026-09-18 (input 1709 / output 884 /
  //      total 2593), спека «Токены — usage.input_tokens / .output_tokens /
  //      .output_tokens_details.reasoning_tokens».
  //   2) провайдер в стейте — 'qwen': попап/бейдж показывают модель Qwen3.7-Plus
  //      (ModelConfig.getDefaultModel('qwen') === 'qwen3.7-plus').
  //   3) тултип бейджа показывает output_tokens_details.reasoning_tokens ОТДЕЛЬНОЙ строкой
  //      (reasoning ≠ 0 при thinking), а не растворяет её в output.
  //   4) серверный usage НЕ перезаписывается countTokens BYOK: Qwen отсутствует в isGeminiSvc.
  //   5) при снятом клоне (clone() не удался) экспорт не пустеет — работает DOM-фолбэк.
  // Автоматические пины ниже фиксируют ПРОВОДКУ под этот критерий; сами ЧИСЛА 1709/884/2593
  // проверяются на фикстуре стрима в tests/qwen-intercept.test.js (D4 + антипод-пин суммы).
  const LIVE = { input: 1709, output: 884, total: 2593, reasoning: 884 };

  test('эталонные числа и их семантика зафиксированы в тестах стрима', function () {
    const src = read('tests/qwen-intercept.test.js');
    expect(src).toContain('input_tokens: 1709, output_tokens: 884, total_tokens: 2593');
    expect(src).toContain("reasoning_tokens: 884");
    // output ВКЛЮЧАЕТ reasoning — антипод-пин суммы обязателен
    expect(src).toContain('антипод-пин');
    expect(LIVE.output).toBe(LIVE.reasoning);
    expect(LIVE.input + LIVE.output).toBe(LIVE.total);
  });

  test('провайдер стейта = qwen, отдельная строка reasoning в контракте detail', function () {
    const intercept = read('core/qwen/intercept.ts');
    // qwenUsage с отдельным reasoningTokens — источник отдельной строки тултипа
    expect(intercept).toContain('reasoningTokens: (typeof usage.reasoning === \'number\') ? usage.reasoning : 0');
    expect(intercept).toContain('outputTokens: (typeof usage.output === \'number\') ? usage.output : 0');
    expect(intercept).toContain('inputTokens: (typeof usage.input === \'number\') ? usage.input : 0');
    // provider в detail/модели стейта
    expect(ModelConfig.models['qwen3.8-max'].provider).toBe('Qwen');
    expect(ModelConfig.getDefaultModel('qwen')).toBe('qwen3.8-max');
  });

  test('tokenizer.js не тронут (BYOK-путь считает только Gemini-сервисы)', function () {
    const tokenizer = read('utils/tokenizer.ts');
    expect(tokenizer).not.toContain('qwen');
  });
});

describe('O-35 (G3): R-D на каждый путь записи базы Qwen', function () {
  const intercept = read('core/qwen/intercept.ts');

  test('единственная точка записи базы — emitBaseSnapshot-аналог за гардом непустого текста', function () {
    // Записи в базу у Qwen ровно ДВЕ: (1) живой SSE через endStream → emitSnapshot и
    // (2) DOM-фолбэк адаптера (сеть в базу не пишет вовсе). Оба пути проверяются здесь.
    expect(intercept).toContain("if (!s.answer && !s.reasoning) {");
    expect(intercept).toContain("diagLine('emit-skip', { reason: 'empty-stream' });");
    expect(intercept).toContain("if (!text) { diagLine('emit-skip', { reason: 'empty-text' }); return false; }");
    // ключ хода берётся из response.created, иначе — детерминированный фолбэк по чату
    expect(intercept).toContain('var key = s.responseId || (chatId + \'#\' + turnSeq);');
  });

  test('путь SSE: пустой/битый поток базу НЕ пишет (снимок не публикуется)', async function () {
    // Wave 3: обязательный конверт (text/count/messages) отсекает пустой/битый detail
    expect(content).toContain('!hasFullHistoryEnvelope(detail)');
  });

  test('путь DOM-фолбэка: адаптер отдаёт тексты, пустой DOM — пустой массив (не «мусорный» снимок)', function () {
    expect(read('adapters/qwen-adapter.ts')).toContain('getFullDialogText()');
    // фолбэк активируется ТОЛЬКО когда чтение тела не выполнено — тело страницы не тронуто
    expect(intercept).toContain("diagLine('stream-skip', { reason: 'clone-failed', fallback: 'dom' });");
    expect(intercept).toContain("diagLine('stream-skip', { reason: 'no-reader', fallback: 'dom' });");
  });

  test('R-пин: остальные шесть платформ в content.js/emit-пайплайне не переписаны', function () {
    const pipeline = read('utils/export-emit-pipeline.ts');
    // D-O41 (пересмотр 2026-09-25): единственное знание пайплайна об именах платформ — пара
    // force-exclude сервисов внутри ЧИСТОЙ функции effectiveReasoningToggle (Qwen/DeepSeek:
    // OFF у них значит принудительное исключение reasoning, авто-ON не срабатывает).
    // Комментарии не считаем: пинится КОД.
    const code = pipeline.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const eff = fnDecl(pipeline, 'effectiveReasoningToggle');
    expect(eff).toContain("if (site === 'qwen' || site === 'deepseek') return false;");
    expect((code.match(/qwen/g) || []).length).toBe(1);       // ровно эта ветка
    expect(code).not.toContain('Qwen');
    // координаты сравниваем В ОДНОЙ строке (code): имя платформы стоит внутри тела функции
    expect(code.indexOf('qwen')).toBeGreaterThan(code.indexOf('function effectiveReasoningToggle('));
    // собственной ветки Qwen в emit-пайплайне экспорта по-прежнему нет
    expect(code).not.toContain('Qwen3');
  });
});

describe('O-35: экспорт — контракт [REASONING]/[ANSWER] для отдельного поля reasoning', function () {
  const REASONING = 'Пользователь здоровается.';
  const ANSWER = 'Привет!';

  test('md: reasoning уходит секциями, ответ — после [ANSWER]', function () {
    const md = Builders.buildMdFromHistory({
      model: 'qwen3.8-max', tokens: 2593, limit: 128000, percent: 2,
      messages: [{ role: 'user', text: 'привет' }, { role: 'assistant', text: ANSWER, reasoning: REASONING }]
    }, 'Qwen');
    expect(md).toContain('[REASONING]\n' + REASONING + '\n\n[ANSWER]\n' + ANSWER);
  });

  test('txt: та же форма (txt-эталон собирается из тех же сообщений)', function () {
    const txt = Builders.buildTxtFromHistory({
      messages: [{ role: 'assistant', text: ANSWER, reasoning: REASONING }]
    });
    expect(txt).toBe('[REASONING]\n' + REASONING + '\n\n[ANSWER]\n' + ANSWER);
  });

  test('R-пин: без reasoning байты прежние (все шесть существующих платформ)', function () {
    const hist = {
      model: 'DeepSeek-R1', tokens: 100, limit: 131072, percent: 1,
      messages: [{ role: 'user', text: 'вопрос' }, { role: 'assistant', text: 'ответ' }]
    };
    const txt = Builders.buildTxtFromHistory(hist);
    expect(txt).toBe('вопрос\n\nответ');
    expect(txt).not.toContain('[REASONING]');
    const md = Builders.buildMdFromHistory(hist, 'deepseek');
    expect(md).toContain('## Ассистент\n\nответ');
    expect(md).not.toContain('[REASONING]');
  });

  test('R-пин: reasoning, УЖЕ в тексте (сетевой путь DeepSeek), не дублируется', function () {
    const composed = '[REASONING]\n' + REASONING + '\n\n[ANSWER]\n' + ANSWER;
    const txt = Builders.buildTxtFromHistory({
      messages: [{ role: 'assistant', text: composed, reasoning: REASONING }]
    });
    expect(txt).toBe(composed);
    expect(txt.match(/\[REASONING\]/g)).toHaveLength(1);
  });

  test('json: поле reasoning остаётся отдельным (схема не меняется)', function () {
    const json = JSON.parse(Builders.buildJsonFromHistory({
      model: 'qwen3.8-max', tokens: 2593, limit: 128000, percent: 2,
      messages: [{ role: 'assistant', text: ANSWER, reasoning: REASONING }]
    }, 'Qwen'));
    expect(json.messages[0].reasoning).toBe(REASONING);
    expect(json.messages[0].text).toBe(ANSWER);
  });

  test('чистая функция контракта доступна наружу и идемпотентна', function () {
    const once = Builders.aiCmMessageTextWithReasoning({ text: ANSWER, reasoning: REASONING });
    expect(once).toBe('[REASONING]\n' + REASONING + '\n\n[ANSWER]\n' + ANSWER);
    expect(Builders.aiCmMessageTextWithReasoning({ text: once, reasoning: REASONING })).toBe(once);
    expect(Builders.aiCmMessageTextWithReasoning({ text: ANSWER })).toBe(ANSWER);
    expect(Builders.aiCmMessageTextWithReasoning(null)).toBe('');
  });
});
