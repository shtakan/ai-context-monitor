/**
 * T1 (v1.16): оракул archive-complete (легитимный ТЕРМИНАЛЬНЫЙ источник) и пины
 * того, что H9/H10-гейты НЕ ослаблены.
 *
 * Разделы:
 *   А) единичные гейты вердикта архива (convId / count / пол);
 *   Б) композиция первого яруса ровно как в core: merge → пол → вердикт;
 *   В) H9/H10 авторитетны и не тронуты архивом (поведенческие + source-level пины);
 *   Г) пины проводки: content.js (ISOLATED) → ai-cm-archive-restore → Gemini MAIN,
 *      options.ts (FileReader, оба ключа, без fetch), manifest.json не изменён;
 *   Д) jsdom-интеграция: импорт файла через FileReader и индикатор источника.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const Logic = require('../helpers/load-esm.js').loadEsmModule('utils/gemini-intercept-logic.ts');
// Ph2: utils/archive-import.ts — ES-модуль (UMD-хвост снят).
const AI = require('../helpers/load-esm.js').loadEsm('utils/archive-import.ts');

const CORE_CONTENT = require('../helpers/content-source.js').contentSource;
const CORE_GEMINI = require('../helpers/gemini-intercept-source.js').geminiSource;
const OPTIONS_JS = fs.readFileSync(path.join(ROOT, 'options', 'options.ts'), 'utf8');
const OPTIONS_HTML = fs.readFileSync(path.join(ROOT, 'options', 'options.html'), 'utf8');
const MANIFEST = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');

function fnSource(src, name) {
  const start = src.indexOf('function ' + name + '(');
  expect(start).toBeGreaterThan(-1);
  // до следующей функции/закрытия IIFE — достаточно длинный срез для проверки тела
  const rest = src.slice(start);
  // Ph2 (ESM): top-level объявления utils/gemini-intercept-logic.ts больше не вложены
  // в IIFE (нулевой отступ, с 'export '), но core/gemini/gemini-*.js по-прежнему держат функции
  // внутри IIFE. Поэтому ищем оба стиля и берём ближайшую границу.
  const tail = rest.slice(10);
  const indented = tail.search(/\n {2}function [A-Za-z_$]/);
  const topLevel = tail.search(/\n(?:export )?function [A-Za-z_$]/);
  const bounds = [indented, topLevel].filter((n) => n !== -1);
  const nextFn = bounds.length ? Math.min.apply(null, bounds) + 10 : -1;
  return nextFn === -1 ? rest : rest.slice(0, nextFn);
}

// =====================================================================================
// А) единичные гейты
// =====================================================================================
describe('T1: archive-complete — гейты вердикта', () => {
  const base = { archiveConvId: 'c1', currentConvId: 'c1', archiveCount: 50, baseCount: 50, floorCount: 0 };

  test('архив своего чата + база доросла до count → complete: archive-complete', () => {
    expect(Logic.archiveCompleteVerdict(base)).toEqual({ complete: true, reason: 'archive-complete' });
  });

  test('архива нет → no-archive', () => {
    expect(Logic.archiveCompleteVerdict(Object.assign({}, base, { archiveConvId: '' })).reason).toBe('no-archive');
  });

  test('неизвестен текущий чат → no-conv', () => {
    expect(Logic.archiveCompleteVerdict(Object.assign({}, base, { currentConvId: '' })).reason).toBe('no-conv');
  });

  test('архив ЧУЖОГО чата → conv-mismatch (чужой архив не даёт полноту)', () => {
    expect(Logic.archiveCompleteVerdict(Object.assign({}, base, { archiveConvId: 'other' })))
      .toEqual({ complete: false, reason: 'conv-mismatch' });
  });

  test('пустой архив → archive-empty', () => {
    expect(Logic.archiveCompleteVerdict(Object.assign({}, base, { archiveCount: 0 })).reason).toBe('archive-empty');
  });

  test('база НЕ доросла до архивного count → below-archive-count (ложная полнота запрещена)', () => {
    expect(Logic.archiveCompleteVerdict(Object.assign({}, base, { baseCount: 49 })))
      .toEqual({ complete: false, reason: 'below-archive-count' });
  });

  test('база ниже пола → below-floor (H10-инвариант сохранён и для архива)', () => {
    expect(Logic.archiveCompleteVerdict(Object.assign({}, base, { baseCount: 50, floorCount: 60 })))
      .toEqual({ complete: false, reason: 'below-floor' });
  });

  test('мусорные входы (undefined/строки) не дают complete', () => {
    expect(Logic.archiveCompleteVerdict().complete).toBe(false);
    expect(Logic.archiveCompleteVerdict({ archiveConvId: 'c1', currentConvId: 'c1' }).complete).toBe(false);
    expect(Logic.archiveCompleteVerdict({ archiveConvId: 'c1', currentConvId: 'c1', archiveCount: '50', baseCount: '50' }).complete).toBe(false);
  });
});

// =====================================================================================
// Б) композиция яруса: merge → пол → вердикт
// =====================================================================================
describe('T1: композиция первого яруса (merge → пол → вердикт)', () => {
  function archiveConversation(n, offset) {
    const messages = [];
    for (let i = 0; i < n; i++) {
      messages.push({ id: 'a:' + (offset + i) + ':' + i, role: i % 2 ? 'assistant' : 'user', text: 'ход ' + (offset + i) });
    }
    return messages;
  }
  function liveBase(n, offset) {
    const items = [];
    for (let i = 0; i < n; i++) {
      items.push({ id: 'net' + (offset + i), role: i % 2 ? 'assistant' : 'user', text: 'ход ' + (offset + i) });
    }
    return items;
  }

  test('архив старше базы: вливаются недостающие ходы, пол = архивный count, вердикт complete', () => {
    const live = liveBase(20, 30);                 // живой хвост: ходы 30..49
    const archive = archiveConversation(50, 0);    // архив: ходы 0..49 (пересечение 30..49)
    const merged = Logic.archiveMergeTurns(live, archive);
    expect(merged.addedCount).toBe(30);            // добавлены только старшие 0..29
    expect(merged.duplicateCount).toBe(20);        // живые 30..49 схлопнуты по контенту
    const baseCount = live.length + merged.addedCount;

    const floor = Logic.archiveFloorRecord(null, archive.length, 5000);
    expect(floor).toEqual({ count: 50, effectiveLen: 5000, source: 'archive' });

    expect(Logic.archiveCompleteVerdict({
      archiveConvId: 'c1', currentConvId: 'c1',
      archiveCount: archive.length, baseCount: baseCount, floorCount: floor.count
    })).toEqual({ complete: true, reason: 'archive-complete' });
  });

  test('база ещё не доросла: вердикт withheld, и это НЕ ломает пол (он уже архивный)', () => {
    const floor = Logic.archiveFloorRecord(null, 50, 5000);
    const v = Logic.archiveCompleteVerdict({
      archiveConvId: 'c1', currentConvId: 'c1', archiveCount: 50, baseCount: 20, floorCount: floor.count
    });
    expect(v).toEqual({ complete: false, reason: 'below-archive-count' });
    expect(floor.count).toBe(50);
  });

  test('архив меньше живого пола: пол не опускается, вердикт не выдумывает полноту', () => {
    const floor = Logic.archiveFloorRecord({ count: 80, effectiveLen: 9000 }, 12, 500);
    expect(floor).toBeNull();
    expect(Logic.archiveCompleteVerdict({
      archiveConvId: 'c1', currentConvId: 'c1', archiveCount: 12, baseCount: 80, floorCount: 80
    })).toEqual({ complete: true, reason: 'archive-complete' }); // база ≥ архива и ≥ пола — честно
  });
});

// =====================================================================================
// В) H9/H10 не ослаблены
// =====================================================================================
describe('T1: H9/H10-гейты НЕ ослаблены архивом', () => {
  test('H10 probeTerminalGate: база ниже пола по-прежнему блокирует probe-terminal', () => {
    expect(Logic.probeTerminalGate({ floorCount: 108, baseCount: 80, pbError: false }))
      .toEqual({ block: true, reason: 'below-floor-probe-terminal' });
  });

  test('H10 probeTerminalGate: pb-ошибка по-прежнему блокирует', () => {
    expect(Logic.probeTerminalGate({ floorCount: 0, baseCount: 80, pbError: true }))
      .toEqual({ block: true, reason: 'pb-error-page' });
  });

  test('H10 probeTerminalGate: floor=0 и база есть → не блокирует (поведение 1:1)', () => {
    expect(Logic.probeTerminalGate({ floorCount: 0, baseCount: 80, pbError: false })).toBeNull();
  });

  test('H9 untrustedTopVerdict: floor=0 + был курсор + нет роста → top недостоверен', () => {
    expect(Logic.untrustedTopVerdict({ floorCount: 0, hadCursor: true, anyGrowth: false, maxScrollHSeen: 500, viewportH: 700 }))
      .toEqual({ untrusted: true, reason: 'no-floor-no-growth' });
  });

  test('H9 pagStepBroken: оборванный финальный шаг остаётся сломанным', () => {
    expect(Logic.pagStepBroken({ added: 0, nextCursor: false, failedSkeleton: false, opaqueCandidates: 0 })).toBe(true);
    expect(Logic.pagStepBroken({ added: 3, nextCursor: true, failedSkeleton: false, opaqueCandidates: 2 })).toBe(false);
  });

  test('source-level: тела H9/H10-гейтов не знают про архив (архив их не подменяет)', () => {
    ['probeTerminalGate', 'untrustedTopVerdict', 'pagStepBroken', 'collapseGuardVerdict'].forEach((name) => {
      const body = fnSource(fs.readFileSync(path.join(ROOT, 'utils', 'gemini-intercept-logic.ts'), 'utf8'), name);
      expect(body.toLowerCase()).not.toContain('archive');
    });
  });

  test('source-level: archive-complete — ОТДЕЛЬНАЯ функция, а не правка существующих', () => {
    const src = fs.readFileSync(path.join(ROOT, 'utils', 'gemini-intercept-logic.ts'), 'utf8');
    expect(src).toContain('function archiveCompleteVerdict(');
    expect(src).toContain('archiveCompleteVerdict: archiveCompleteVerdict');
    // существенные прежние экспорты на месте (контракт модуля не сужен)
    ['probeTerminalGate', 'untrustedTopVerdict', 'pagStepBroken', 'completenessOracle', 'saveFloor', 'loadFloor']
      .forEach((n) => expect(src).toContain(n + ': ' + n));
  });
});

// =====================================================================================
// Г) пины проводки
// =====================================================================================
describe('T1: проводка ISOLATED → MAIN и запрет внешних запросов', () => {
  test('content.js: ключи T1 и диспатч ai-cm-archive-restore', () => {
    // P2-3 (storage-keys): значения переехали в utils/storage-keys.ts
    // (заморожены tests/storage-keys.test.js), content.ts импортирует их.
    expect(CORE_CONTENT).toContain("import { AI_ARCHIVE_PREFIX, AI_CONV_SOURCE_PREFIX } from '../utils/storage-keys.ts';");
    expect(CORE_CONTENT).toContain('new CustomEvent(AI_CM_EVENTS.archiveRestore');
    expect(CORE_CONTENT).toContain('[AI CM][archive-restore]');
  });

  test('content.js: архив читается из chrome.storage.local (а не из сети)', () => {
    expect(CORE_CONTENT).toContain('chrome.storage.local.get([archKey, srcKey], function (data)');
    expect(CORE_CONTENT).toContain('aiCmLoadArchiveTier(');
  });

  test('content.js: индикатор источника попапа/виджета', () => {
    expect(CORE_CONTENT).toContain('sourceKind: ');
    expect(CORE_CONTENT).toContain('sourceLabel: ');
    expect(CORE_CONTENT).toContain("el.className = 'ai-cm-source'");
  });

  test('gemini-intercept.js (MAIN): слушатель архива, пол и вердикт', () => {
    expect(CORE_GEMINI).toContain("window.addEventListener('ai-cm-archive-restore'");
    expect(CORE_GEMINI).toContain('logic.archiveMergeTurns(netItems, messages)');
    expect(CORE_GEMINI).toContain('logic.archiveFloorRecord(');
    expect(CORE_GEMINI).toContain('logic.archiveCompleteVerdict({');
    expect(CORE_GEMINI).toContain('reason=archive-complete');
    expect(CORE_GEMINI).toContain('aiCmArchiveTierApply');
  });

  test('gemini-intercept.js (MAIN): вердикт переоценивается на каждом EMIT', () => {
    const emitSrc = fnSource(CORE_GEMINI, 'emitBaseSnapshot');
    expect(emitSrc).toContain('aiCmArchiveTierApply()');
  });

  test('мировая изоляция: MAIN-перехватчик Gemini chrome.* НЕ использует (проверка КОДА, не комментариев)', () => {
    const codeOnly = CORE_GEMINI
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(codeOnly).not.toContain('chrome.');
  });

  test('SPA-возврат: дедуп архива сбрасывается вместе с лентой (иначе архив не вернётся в базу)', () => {
    const resetSrc = fnSource(CORE_CONTENT, 'resetConversationState');
    expect(resetSrc).toContain('aiCmArchiveLoadStarted = {}');
    expect(resetSrc).toContain('aiCmArchiveRestoredDispatched = {}');
    const geminiReset = fnSource(CORE_GEMINI, 'resetForNewConversation');
    expect(geminiReset).toContain('archiveMergedMap.clear()');
    expect(geminiReset).toContain('completeApplied = false');
  });

  test('options.ts: FileReader и оба ключа T1, внешних fetch нет', () => {
    expect(OPTIONS_JS).toContain('new FileReader()');
    expect(OPTIONS_JS).toContain('reader.readAsText(file)');
    expect(OPTIONS_JS).toContain('API.archiveStorageKey(rec.convId)');
    expect(OPTIONS_JS).toContain('API.convSourceStorageKey(rec.convId)');
    expect(OPTIONS_JS).not.toContain('fetch(');
  });

  test('options.html: секция «Архивы» + строка источника + скрипты парсеров', () => {
    expect(OPTIONS_HTML).toContain('id="archive-file"');
    expect(OPTIONS_HTML).toContain('id="archive-import"');
    expect(OPTIONS_HTML).toContain('id="archive-list"');
    expect(OPTIONS_HTML).toContain('id="stat-source"');
    // Ph2 (ESM): тег <script> убран — модуль втягивается import'ом из options.ts
    // (проводка проверяется поведением ниже: jsdom-импорт архива зовёт API модуля).
    expect(OPTIONS_HTML).not.toContain('../utils/archive-import.ts');
    // Ph2 (ESM): парсер ChatGPT — ES-модуль, втягивается import'ом из options.ts
    // (в HTML скрипт-тега больше нет; проводка проверяется поведением ниже).
    expect(OPTIONS_HTML).not.toContain('../utils/chatgpt-conversation-parser.ts');
    // Ph2 (ESM): парсер Perplexity — ES-модуль, втягивается import'ом из options.ts.
    expect(OPTIONS_HTML).not.toContain('../utils/perplexity-parser.ts');
  });

  test('manifest.json НЕ изменён: архиво-импорт не добавлен в content_scripts/host_permissions', () => {
    // 2.4 Stage 9: core/content-archive.ts — runtime-восстановление тира ISOLATED,
    // а не options-модуль архиво-импорта; последний в manifest не попадает.
    expect(MANIFEST).not.toContain('archive-import');
    const m = JSON.parse(MANIFEST);
    expect(m.version).toBe('2.5.2');
    expect(m.content_scripts[0].js).not.toContain('utils/archive-import.ts');
    // 10 — прежние 9 + chat.qwen.ai (O-35); архив в хосты так и не добавлен
    expect(m.host_permissions.length).toBe(10);
    expect(m.host_permissions).toContain('https://gemini.google.com/*');
  });
});

// =====================================================================================
// Д) jsdom-интеграция: FileReader-импорт и индикатор источника
// =====================================================================================
describe('T1: options.ts — импорт архива и индикатор источника (jsdom)', () => {
  const DOM_IDS = [
    'stat-site', 'stat-model', 'stat-tokens', 'stat-limit', 'stat-percent', 'stat-source',
    'model-select', 'custom-limit', 'show-widget', 'api-key', 'toggle-api-key',
    'exact-count', 'debugLogs', 'export-md', 'export-json', 'export-pdf', 'export-txt',
    'export-hint', 'stale-warning', 'export-diag', 'reset-limit',
    'aiCmAutoExport', 'aiCmAutoExportPct', 'aiCmAutoExportFmt',
    'aiCmProactive', 'aiCmProactiveNotify',
    'aiCmProactiveLow', 'aiCmProactiveMedium', 'aiCmProactiveHigh',
    'archive-file', 'archive-import', 'archive-refresh', 'archive-status', 'archive-list'
  ];

  function setupDom() {
    const versionEl = document.createElement('span');
    versionEl.className = 'version';
    document.body.appendChild(versionEl);
    DOM_IDS.forEach(function (id) {
      const el = document.createElement('div');
      el.id = id;
      document.body.appendChild(el);
    });
  }

  function createChromeMock(store) {
    const listeners = [];
    return {
      store: store,
      listeners: listeners,
      chrome: {
        runtime: {
          getManifest: function () { return { version: '1.19.0' }; },
          getURL: function () { return 'print.html'; },
          lastError: null,
          sendMessage: function () { }
        },
        storage: {
          sync: { get: function (keys, cb) { cb({}); }, set: function () { } },
          local: {
            // Счётчик полных чтений: fallback списка архивов не должен звать
            // get(null) на каждом рендере (только миграция индекса — один раз).
            getNullCalls: 0,
            get: function (keys, cb) {
              const out = {};
              if (keys === null || keys === undefined) {
                this.getNullCalls++;
                Object.keys(store).forEach(function (k) { out[k] = store[k]; });
              } else {
                (typeof keys === 'string' ? [keys] : keys).forEach(function (k) {
                  if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k];
                });
              }
              cb(out);
            },
            set: function (obj, cb) { Object.assign(store, obj); if (cb) cb(); },
            remove: function (keys, cb) {
              (typeof keys === 'string' ? [keys] : keys || []).forEach(function (k) { delete store[k]; });
              if (cb) cb();
            }
          },
          onChanged: { addListener: function (fn) { listeners.push(fn); } }
        },
        tabs: {
          query: function (q, cb) {
            cb([{ id: 1, url: 'https://gemini.google.com/app/7c1f4a9b2e8d3a05' }]);
          }
        }
      }
    };
  }

  let mod;
  let mock;

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    setupDom();
    // Ph2 (ESM): модуль втягивается import'ом из options.ts — глобал больше не нужен.
    window.AiCmExportBuilders = require('../helpers/load-esm.js').loadEsmGlobal('utils/export-text-builders.ts', 'AiCmExportBuilders');
    window.buildReferenceText = require('../helpers/load-esm.js').loadEsm('utils/buildReferenceText.ts');
    mock = createChromeMock({});
    global.chrome = mock.chrome;
    mod = require('../helpers/load-options.js').loadOptions();
  });

  afterEach(() => {
    delete global.chrome;
    delete window.AiCmExportBuilders;
    delete window.buildReferenceText;
  });

  test('buildArchiveStoragePatch пишет ОБА ключа T1 на каждый диалог', () => {
    const rec = AI.buildArchiveRecord({
      convId: 'abc123', service: 'gemini', format: AI.FORMATS.GEMINI_TAKEOUT,
      title: 'T', messages: [{ role: 'user', text: 'привет' }]
    }, { fileName: 'MyActivity.json', importedAt: 5 });
    const patch = mod.buildArchiveStoragePatch([rec], 'MyActivity.json');
    expect(Object.keys(patch).sort()).toEqual(['aiCmArchive:abc123', 'aiCmConvSource:abc123']);
    expect(patch['aiCmArchive:abc123'].count).toBe(1);
    expect(patch['aiCmConvSource:abc123'].kind).toBe('archive');
    expect(patch['aiCmConvSource:abc123'].label).toBe('архив: Gemini Takeout · 1 сообщ.');
  });

  test('FileReader-импорт файла Gemini Takeout → патч для оба диалогов фикстуры', (done) => {
    const text = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'archive', 'gemini-takeout.json'), 'utf8');
    const file = new File([text], 'MyActivity.json', { type: 'application/json' });
    mod.aiCmImportArchiveFiles([file], function (err, report) {
      try {
        expect(err).toBeNull();
        expect(report.files).toBe(1);
        expect(report.conversations).toBe(2);
        expect(report.accepted).toBe(2);
        expect(report.errors).toEqual([]);
        expect(Object.keys(report.patch).sort()).toEqual([
          'aiCmArchive:7c1f4a9b2e8d3a05', 'aiCmArchive:9ab31d77c0f2e614',
          'aiCmConvSource:7c1f4a9b2e8d3a05', 'aiCmConvSource:9ab31d77c0f2e614'
        ]);
        expect(report.patch['aiCmArchive:7c1f4a9b2e8d3a05'].count).toBe(4);
        expect(report.patch['aiCmArchive:9ab31d77c0f2e614'].count).toBe(2);
        done();
      } catch (eAssert) { done(eAssert); }
    });
  });

  test('битый файл → ошибка в отчёте, а не исключение', (done) => {
    const file = new File(['{ это не json'], 'bad.json', { type: 'application/json' });
    mod.aiCmImportArchiveFiles([file], function (err, report) {
      try {
        expect(err).toBeNull();
        expect(report.accepted).toBe(0);
        expect(report.errors[0]).toEqual({ fileName: 'bad.json', error: 'invalid-json' });
        done();
      } catch (eAssert) { done(eAssert); }
    });
  });

  test('отчёт об импорте читаем и содержит счётчики', () => {
    const txt = mod.formatArchiveReport({
      files: 2, conversations: 3, accepted: 3, bytes: 2048,
      skipped: [{ reason: 'too-large', convId: 'x' }],
      errors: [{ fileName: 'f.json', error: 'invalid-json' }]
    });
    expect(txt).toContain('файлов: 2');
    expect(txt).toContain('диалогов: 3');
    expect(txt).toContain('импортировано: 3');
    expect(txt).toContain('too-large×1');
    expect(txt).toContain('f.json (invalid-json)');
  });

  test('попап показывает ярлык источника из aiCmState хоста', () => {
    require('../helpers/load-options.js').loadOptions();
    // состояние активной вкладки Gemini с архивным источником
    mock.store['aiCmState:gemini.google.com'] = {
      host: 'gemini.google.com',
      site: 'gemini',
      model: 'Gemini 2.5 Flash',
      tokens: 1000,
      limit: 1000000,
      percent: 0.1,
      updatedAt: Date.now(),
      stale: false,
      sourceKind: 'archive',
      sourceLabel: 'архив: Gemini Takeout · 4 сообщ.'
    };
    // DOMContentLoaded уже мог отработать при require — триггерим обработчик явно
    document.dispatchEvent(new Event('DOMContentLoaded'));
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          expect(document.getElementById('stat-source').textContent).toBe('архив: Gemini Takeout · 4 сообщ.');
          resolve();
        } catch (e) { reject(e); }
      }, 0);
    });
  });

  // ===================================================================================
  // И) aiCmArchiveIndex: Firefox/старые браузеры без getKeys — список по одному ключу,
  //    а не через get(null) со всеми телами архивов (MB).
  // ===================================================================================
  test('список не использует getKeys (индекс — единственный источник)', () => {
    expect(fnSource(OPTIONS_JS, 'aiCmListArchiveSourceKeys')).not.toContain('getKeys');
  });

  test('импорт архива добавляет convId в aiCmArchiveIndex (dedupe + sort)', (done) => {
    mock.store.aiCmArchiveIndex = ['9ab31d77c0f2e614']; // уже есть, новый импорт даст дубль
    const text = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'archive', 'gemini-takeout.json'), 'utf8');
    const file = new File([text], 'MyActivity.json', { type: 'application/json' });
    const input = document.getElementById('archive-file');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    document.getElementById('archive-import').click();
    const started = Date.now();
    (function waitIndex() {
      const idx = mock.store.aiCmArchiveIndex;
      if (Array.isArray(idx) && mock.store['aiCmArchive:7c1f4a9b2e8d3a05']) {
        try {
          expect(idx).toEqual(['7c1f4a9b2e8d3a05', '9ab31d77c0f2e614']);
          expect(mock.store['aiCmArchive:9ab31d77c0f2e614']).toBeTruthy();
          done();
        } catch (e) { done(e); }
        return;
      }
      if (Date.now() - started > 2000) { done(new Error('импорт архива не завершился')); return; }
      setTimeout(waitIndex, 5);
    })();
  });

  test('удаление архива убирает convId из aiCmArchiveIndex (get(null) не нужен)', () => {
    mock.store.aiCmArchiveIndex = ['a1', 'b2'];
    mock.store['aiCmArchive:a1'] = { count: 1 };
    mock.store['aiCmConvSource:a1'] = { kind: 'archive', label: 'A' };
    mock.store['aiCmArchive:b2'] = { count: 1 };
    mock.store['aiCmConvSource:b2'] = { kind: 'archive', label: 'B' };
    mod.aiCmDeleteArchive('a1');
    expect(mock.store.aiCmArchiveIndex).toEqual(['b2']);
    expect(mock.store['aiCmArchive:a1']).toBeUndefined();
    expect(mock.store['aiCmConvSource:a1']).toBeUndefined();
    expect(mock.chrome.storage.local.getNullCalls).toBe(0);
  });

  test('список читает aiCmArchiveIndex, get(null) не зовётся', () => {
    mock.store.aiCmArchiveIndex = ['a1', 'b2'];
    mock.store['aiCmArchive:a1'] = { count: 1 };
    mock.store['aiCmArchive:b2'] = { count: 1 };
    const calls = [];
    mod.aiCmListArchiveSourceKeys(function (ids) { calls.push(ids); });
    mod.aiCmListArchiveSourceKeys(function (ids) { calls.push(ids); });
    expect(calls).toEqual([['a1', 'b2'], ['a1', 'b2']]);
    expect(mock.chrome.storage.local.getNullCalls).toBe(0);
  });

  test('индекса нет → одна миграция через get(null), затем список по индексу', () => {
    mock.store['aiCmArchive:b2'] = { count: 1 };
    mock.store['aiCmArchive:a1'] = { count: 1 };
    mock.store['aiCmConvSource:a1'] = { kind: 'archive', label: 'A' };
    const calls = [];
    mod.aiCmListArchiveSourceKeys(function (ids) { calls.push(ids); });
    expect(calls[0]).toEqual(['a1', 'b2']);
    expect(mock.chrome.storage.local.getNullCalls).toBe(1);
    expect(mock.store.aiCmArchiveIndex).toEqual(['a1', 'b2']);
    mod.aiCmListArchiveSourceKeys(function (ids) { calls.push(ids); });
    expect(calls[1]).toEqual(['a1', 'b2']);
    expect(mock.chrome.storage.local.getNullCalls).toBe(1);
  });
});

// =====================================================================================
// Е) LOW-1 (аудит перед релизом): потолок размера файла архива.
// Архив читается FileReader'ом ЦЕЛИКОМ в память, поэтому файл больше
// MAX_ARCHIVE_SIZE отклоняется ДО readAsText — понятной ошибкой пользователю,
// а не подвисанием вкладки. Файл в пределах порога читается как раньше.
// =====================================================================================
describe('LOW-1: потолок MAX_ARCHIVE_SIZE при импорте архива', () => {
  const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'archive', 'claude-conversations.json');

  // Своя (минимальная) обвязка: модуль настроек берётся из ЭТОГО describe —
  // переменная mod выше блочная и здесь недоступна.
  let modLow1;

  function chromeMockLow1() {
    return {
      runtime: { getManifest: function () { return { version: '1.19.0' }; }, getURL: function () { return 'print.html'; }, lastError: null, sendMessage: function () { } },
      storage: {
        sync: { get: function (keys, cb) { cb({}); }, set: function () { } },
        local: {
          get: function (keys, cb) { cb({}); },
          getKeys: function (cb) { cb([]); },
          set: function (obj, cb) { if (cb) cb(); },
          remove: function (keys, cb) { if (cb) cb(); }
        },
        onChanged: { addListener: function () { } }
      },
      tabs: { query: function (q, cb) { cb([]); } }
    };
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    // Ph2 (ESM): модуль втягивается import'ом из options.ts — глобал больше не нужен.
    global.chrome = chromeMockLow1();
    modLow1 = require('../helpers/load-options.js').loadOptions();
  });

  afterEach(() => {
    delete global.chrome;
  });

  test('MAX_ARCHIVE_SIZE — константа 50 МБ в utils/archive-import.ts и в API', () => {
    expect(AI.MAX_ARCHIVE_SIZE).toBe(50 * 1024 * 1024);
    const src = fs.readFileSync(path.join(ROOT, 'utils', 'archive-import.ts'), 'utf8');
    expect(src).toContain('var MAX_ARCHIVE_SIZE = 50 * 1024 * 1024;');
  });

  test('файл > порога → ошибка file-too-large с понятным сообщением, файл НЕ читается', (done) => {
    // Содержимое намеренно валидное: отказ обязан произойти по РАЗМЕРУ, а не по JSON.
    const text = fs.readFileSync(FIXTURE, 'utf8');
    const file = new File([text], 'huge-export.json', { type: 'application/json' });
    Object.defineProperty(file, 'size', { value: AI.MAX_ARCHIVE_SIZE + 1 });
    const readSpy = jest.spyOn(FileReader.prototype, 'readAsText');
    modLow1.aiCmImportArchiveFiles([file], function (err, report) {
      try {
        expect(err).toBeNull();
        expect(report.files).toBe(1);
        expect(report.accepted).toBe(0);
        expect(Object.keys(report.patch)).toEqual([]);
        expect(report.errors).toHaveLength(1);
        expect(report.errors[0].fileName).toBe('huge-export.json');
        expect(report.errors[0].error).toBe('file-too-large');
        expect(report.errors[0].limit).toBe(AI.MAX_ARCHIVE_SIZE);
        expect(report.errors[0].size).toBe(AI.MAX_ARCHIVE_SIZE + 1);
        expect(report.errors[0].message).toContain('50');
        expect(readSpy).not.toHaveBeenCalled();
        readSpy.mockRestore();
        done();
      } catch (eAssert) { readSpy.mockRestore(); done(eAssert); }
    });
  });

  test('файл < порога читается как раньше (регрессия импорта не допущена)', (done) => {
    const text = fs.readFileSync(FIXTURE, 'utf8');
    const file = new File([text], 'claude.json', { type: 'application/json' });
    expect(file.size).toBeLessThan(AI.MAX_ARCHIVE_SIZE);
    modLow1.aiCmImportArchiveFiles([file], function (err, report) {
      try {
        expect(err).toBeNull();
        expect(report.errors).toEqual([]);
        expect(report.conversations).toBe(2);
        expect(report.accepted).toBe(2);
        done();
      } catch (eAssert) { done(eAssert); }
    });
  });

  test('граница: ровно MAX_ARCHIVE_SIZE читается (порог — строго больше)', (done) => {
    const text = fs.readFileSync(FIXTURE, 'utf8');
    const file = new File([text], 'border.json', { type: 'application/json' });
    Object.defineProperty(file, 'size', { value: AI.MAX_ARCHIVE_SIZE });
    modLow1.aiCmImportArchiveFiles([file], function (err, report) {
      try {
        expect(err).toBeNull();
        expect(report.errors).toEqual([]);
        expect(report.accepted).toBe(2);
        done();
      } catch (eAssert) { done(eAssert); }
    });
  });

  test('отчёт печатает человекочитаемую причину, а не код', () => {
    const txt = modLow1.formatArchiveReport({
      files: 1, conversations: 0, accepted: 0, bytes: 0,
      skipped: [],
      errors: [{ fileName: 'huge.json', error: 'file-too-large', message: 'файл слишком большой (больше 50 МБ) — чтение отменено' }]
    });
    expect(txt).toContain('файл слишком большой (больше 50 МБ) — чтение отменено');
  });

  test('гард стоит ДО readAsText (порядок в исходнике options.ts)', () => {
    const guard = OPTIONS_JS.indexOf('file-too-large');
    const read = OPTIONS_JS.indexOf('reader.readAsText(file)');
    expect(guard).toBeGreaterThan(-1);
    expect(read).toBeGreaterThan(guard);
    expect(OPTIONS_JS).toContain('options_archive_file_too_large');
    expect(OPTIONS_JS).toContain('API.MAX_ARCHIVE_SIZE');
  });
});
