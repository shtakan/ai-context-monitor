// core/background.ts
// Service Worker. Ставит перехватчики в МИР САЙТА ДО загрузки страницы
// (document_start), программно, через registerContentScripts.
// Это не зависит от manifest и не ломает существующую инжекцию content.js.
// ESM (Roadmap Ph2): статические import'ы втягиваются сборкой в тот же бандл SW, поэтому
// в рантайме aiCmIsFirefox() и хелперы utils/debug.ts остаются в общей области видимости бандла.
import { aiCmIsFirefox } from '../utils/platform.ts';
// R1 (Ph2): логику debugLog/swallow больше не дублируем — utils/debug.ts переведён на ESM,
// и esbuild вшивает модуль в бандл SW (ring-буфер + гейт DEBUG приходят вместе с ним).
import { debugLog, swallow } from '../utils/debug.ts';
// P2-3 (storage-keys): ключи chrome.storage — из общего каталога; значения совпадают
// с content-миром, чтобы Sweep/холодный старт видели те же записи.
import {
  AI_CM_BYOK_SESSION_KEY,
  AI_CM_FIRED_SESSION_PREFIX,
  AI_CM_LAST_SW_START_KEY,
  AI_CM_LIVE_TAIL_PREFIX,
  AI_CM_PROACTIVE_KEY,
  AI_CM_PROACTIVE_NOTIFY_KEY,
  AI_CM_PROVIDER_USAGE_PREFIX
} from '../utils/storage-keys.ts';
// v51 (A3): lastGoodModel — ТОЛЬКО кэш-оптимизация (предпочтительный кандидат для countTokens).
// MV3 SW не персистентен: глобал теряется при рестарте SW — это ожидаемо и безопасно,
// handleCountTokens просто пробует кандидатов заново. Персистентность не обязательна.
var lastGoodModel = '';


// ========== M-4.5 (аудит 1.7): i18n — строки Chrome-уведомлений из _locales ==========
// Пользовательские строки уведомления берутся из chrome.i18n.getMessage (ключи
// bg_notification_* есть в ru и en). chrome.i18n в MV3 SW доступен всегда; фолбэк
// (юнит-тесты, отладочный контекст) — прежний русский текст, байтово тот же.
// $1..$9 в сообщении локали подставляются substitutions (placeholders → $1/$2).
function aiCmI18nMessage(key: string, fallback: string, substitutions?: string | string[]) {
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getMessage === 'function') {
      var message = substitutions ? chrome.i18n.getMessage(key, substitutions) : chrome.i18n.getMessage(key);
      if (message) return message;
    }
  } catch (eMessage) { }
  return fallback;
}

debugLog('log', 'AI Context Monitor: Service Worker запущен');

// v1.15 (COLD-START): маркер реального холодного старта — новый процесс браузера (или
// перезапуск SW из остановленного состояния) будит Service Worker, и мы фиксируем время
// инициализации: в консоль SW и в chrome.storage.local (aiCmLastSwStart) — чтобы после
// полного рестарта Chrome можно было доказательно сверить «браузер перезапускался».
// Значение: 'COLD_START@<epochMs>'; перезаписывается при каждом новом старте SW.
var aiCmSwBootTs = Date.now();
debugLog('log', '[AI CM][COLD_START] Service Worker стартовал ts=' + aiCmSwBootTs +
  ' iso=' + new Date(aiCmSwBootTs).toISOString() +
  ' ext=' + chrome.runtime.getManifest().version);
try {
  if (chrome.storage && chrome.storage.local) {
    chrome.storage.local.set({ [AI_CM_LAST_SW_START_KEY]: 'COLD_START@' + aiCmSwBootTs });
  }
} catch (eCsBoot) { swallowSoft(eCsBoot, 'background:coldStartMarker'); }

// Шаг A.1 (security): chrome.storage.session сжат до доверенных контекстов.
// v1.14.1 (O3) открывал его ВСЕМ контент-скриптам (TRUSTED_AND_UNTRUSTED_CONTEXTS),
// из-за чего BYOK-ключ ('aiCmApiKeySession') был читаем кодом любого сайта в общей
// куче контент-скриптов. Теперь доступ есть только у SW и extension-страниц
// (options/options.js — trusted-контекст, его BYOK-путь не меняется); контент-скрипты
// получают ключ и трогают O3-латч ТОЛЬКО сообщениями к SW (см. обработчики
// 'aiCm-get-byok-key' и 'aiCm-latch-*' ниже).
try {
  if (chrome.storage.session && chrome.storage.session.setAccessLevel) {
    chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }); // FIX-SETACCESSLEVEL (аппендикс v54): было TRUSTED_CONTEXTS_ONLY — Chrome отклоняет его TypeError'ом на accessOptions; держит allow-list-пин tests/security/byok-isolation.test.js (P1/R). Инлайн — чтобы не сдвигать номера строк (whitelist catch-hygiene).
  }
} catch (eO3Access) { swallow(eO3Access, 'background:setAccessLevel'); }

// Шаг A.1 (R6): ключ BYOK пишет options-страница напрямую в chrome.storage.session —
// вкладкам этот onChanged (area='session') больше не виден (доступ сжат выше), поэтому
// SW транслирует факт смены ключа сообщением 'aiCm-byok-key-changed'; контент
// перечитывает ключ через 'aiCm-get-byok-key' (иначе считал бы токены старым ключом).
try {
  if (chrome.storage && chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
    chrome.storage.onChanged.addListener(function (changes: AiCmStorageChanges, area: string) {
      try {
        if (area !== 'session' || !changes || !changes[AI_CM_BYOK_SESSION_KEY]) return;
        chrome.tabs.query({}, function (tabs: Array<{ id?: number | null }>) {
          try {
            for (var iT = 0; iT < (tabs || []).length; iT++) {
              if (tabs[iT] && tabs[iT].id != null && chrome.tabs && typeof chrome.tabs.sendMessage === 'function') {
                chrome.tabs.sendMessage(tabs[iT].id, { type: 'aiCm-byok-key-changed' } as AiCmContentRequest, function () {
                  // Канал к вкладке мог закрыться (навигация/закрытие) — lastError гасим,
                  // иначе Chrome пишет «Unchecked runtime.lastError» в консоль SW.
                  try { void chrome.runtime.lastError; } catch (eLe) { }
                });
              }
            }
          } catch (eBs) { }
        });
      } catch (eCh) { }
    });
  }
} catch (eByokWatch) { }

// Фаза B: чистая логика проактивных порогов из utils/gemini-intercept-logic.js —
// Ph2 (ESM): входит в бандл статическим import'ом (importScripts запрещён: API воркера;
// гейт — verifyDist/verifyFirefoxDist). Тот же файл публикует window/self-зеркало, поэтому
// core/gemini-*.js в MAIN-мире грузят его classic-артефактом и читают window.GeminiInterceptLogic.
import { getProactiveThresholds, pickProactiveThreshold } from '../utils/gemini-intercept-logic.ts';

// v52: дубликаты регистраций после перезагрузки расширения гасим здесь:
// при "Duplicate script ID" снимаем старую и регистрируем заново.
async function registerSafe(id: string, cfg: AiCmContentScriptRegistration) {
  try {
    await chrome.scripting.registerContentScripts([cfg]);
  } catch (e) {
    if (/Duplicate script ID/.test(String(e instanceof Error ? e.message : e))) {
      await chrome.scripting.unregisterContentScripts({ ids: [id] });
      await chrome.scripting.registerContentScripts([cfg]);
    } else throw e;
  }
}

var PDF_HELPER_ID = 'ai-cm-pdf-bytes-v1';
var PDF_HELPER_MATCHES = [
  'https://gemini.google.com/*',
  'https://aistudio.google.com/*',
  'https://chat.qwen.ai/*',
  'https://chat.deepseek.com/*'
];

// Фикс A/B: единственная bare console.warn точка самопроверки PDF-хелпера.
// Причина видна в консоли SW даже когда регистрация/инжект не удались, а
// tests/no-bare-console-warn.test.js знает эту строку по allow-list.
function pdfSelfCheckWarn(reason: string, detail?: unknown): void {
  console.warn('AI Context Monitor: PDF-самопроверка не прошла (' + reason + ')', detail || '');
}

// Регистрация MAIN-хелпера (core/pdf-bytes.js). Отдельный id и js[]: пины
// тестов фиксируют js[] четырёх провайдерских регистраций.
async function ensurePdfHelper(ids: string[]) {
  if (ids.indexOf(PDF_HELPER_ID) !== -1) return false;
  await registerSafe(PDF_HELPER_ID, {
    id: PDF_HELPER_ID,
    matches: PDF_HELPER_MATCHES,
    js: ['core/pdf-bytes.js'],
    runAt: 'document_start',
    world: 'MAIN',
    allFrames: false
  });
  console.log('AI Context Monitor: PDF-хелпер (pdf.js, MAIN) зарегистрирован (мир сайта, document_start)');
  // Фикс B: после свежей регистрации проверяем, что window.AiCmPdf реально жив.
  await selfCheckPdfHelper();
  return true;
}

// Проверка на открытой поддерживаемой вкладке: executeScript в MAIN-мир,
// ожидание ai-cm-pdf-ready после ai-cm-pdf-hello (контракт content.js ↔
// pdf-bytes.js). Нет вкладки — проверять нечего, это не ошибка.
async function selfCheckPdfHelper() {
  // Firefox: хелпер живёт в event page, а world:'MAIN' в scripting имеет другую
  // семантику — самопроверку там не запускаем.
  // getBrowserInfo есть только в runtime Firefox (в @types/chrome поля нет):
  // локальный тип без наследования и без any, проверка typeof сохранена.
  var ffRuntime = chrome.runtime as { getBrowserInfo?: () => Promise<unknown> };
  if (chrome.runtime && typeof ffRuntime.getBrowserInfo === 'function') return;
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function') return;
  if (!chrome.scripting || typeof chrome.scripting.executeScript !== 'function') return;
  var tabs;
  try {
    tabs = await chrome.tabs.query({ url: PDF_HELPER_MATCHES });
  } catch (eTab) {
    pdfSelfCheckWarn('tabs.query', eTab);
    return;
  }
  var tab = (tabs && tabs.length) ? tabs[0] : null;
  if (!tab || tab.id == null) return;
  var results;
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: function () {
        return new Promise(function (resolve) {
          var settled = false;
          function finish(ok: boolean, reason: string): void {
            if (settled) return;
            settled = true;
            try { clearTimeout(timer); } catch (eT) { }
            try { window.removeEventListener('ai-cm-pdf-ready', onReady); } catch (eR) { }
            resolve({ ok: ok, reason: reason || '' });
          }
          function onReady() { finish(true, ''); }
          var timer = setTimeout(function () { finish(false, 'ready-timeout'); }, 1500);
          var pageWin = /** @type {any} */ (window);
          if (!pageWin.AiCmPdf || typeof pageWin.AiCmPdf.fromUrl !== 'function') {
            finish(false, 'helper-missing');
            return;
          }
          window.addEventListener('ai-cm-pdf-ready', onReady);
          try {
            window.dispatchEvent(new CustomEvent('ai-cm-pdf-hello', {
              detail: JSON.stringify({ id: 'sw-self-check' })
            }));
          } catch (eHello) {
            finish(false, 'hello-failed');
          }
        });
      }
    });
  } catch (eExec) {
    pdfSelfCheckWarn('executeScript', eExec);
    return;
  }
  var res = (results && results[0]) ? results[0].result : null;
  if (!res || res.ok !== true) {
    pdfSelfCheckWarn('helper not ready: ' + ((res && res.reason) || 'no-result'), tab.url || '');
  }
}

async function ensureInterceptor() {
  try {
    if (!chrome.scripting || !chrome.scripting.registerContentScripts) return;
    var existing = [];
    try {
      existing = await chrome.scripting.getRegisteredContentScripts();
    } catch (e) { existing = []; }
    var ids = existing.map(function (s: { id: string }) { return s.id; });

    // Фикс B: PDF-хелпер регистрируем ПЕРВЫМ и в отдельном try. Раньше он был
    // последним в общем try: падение любой регистрации выше оставляло страницы
    // без window.AiCmPdf, а виден был только общий warn без причины.
    try {
      await ensurePdfHelper(ids);
    } catch (ePdf) {
      pdfSelfCheckWarn('register', ePdf);
    }

    // перехватчик ChatGPT (как было)
    if (ids.indexOf('ai-cm-page-intercept') === -1) {
      await registerSafe('ai-cm-page-intercept', {
        id: 'ai-cm-page-intercept',
        matches: ['https://chatgpt.com/*'],
        js: ['utils/debug.js', 'core/page-intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик ChatGPT зарегистрирован (мир сайта, document_start)');
    }

    // перехватчик Gemini (v2.0, этап 3/3: id сменён на -v2 по решению B; сам кластер
    // скрытого скролла вынесен на этапе 2/3 в core/gemini-hidden-scroll.js — модуль
    // обязан идти ПЕРЕД core/gemini-intercept.js).
    // Phase 3 step 1 (диагностика): кластер DIAG_TOKENS + логи холодного старта вынесены в
    // core/gemini-diag.js, он идёт ПЕРЕД ядром (после hidden-scroll). Ядро умеет жить без
    // него (мягкая деградация + лог), поэтому у профилей с уже установленным id -v2
    // диагностика просто выключится до миграции id — функциональные пути не задеты.
    // Phase 3 step 5 (rpc): опознание RPC + метаданные запроса (buildActive*/rememberSiteMeta/
    // captureHeadersFromInit и родственные) вынесены в core/gemini-rpc.js, он идёт ПЕРЕД ядром
    // (после diag). Ядро тоже умеет жить без него (мягкая деградация + безопасные заглушки).
    // Почему id сменён, а не переиспользован: MV3 registerContentScripts НЕ перечитывает
    // js[] под уже существующим id, унаследованным от прежней версии расширения —
    // без смены id core/gemini-hidden-scroll.js не доехал бы до обновившихся
    // пользователей (прецедент — DeepSeek, id 'ai-cm-deepseek-intercept-v12' ниже).
    // Шаг 5 использует ровно тот же приём: id -v3, а прежние -v2 и legacy снимаются ниже.
    // Шаг 6 (кластер парсеров кадра, core/gemini-parse.js) id НЕ меняет: файл добавлен в js[]
    // уже зарегистрированного -v3. Для профиля, где -v3 зарегистрирован РАНЬШЕ (например,
    // после шага 5), Chrome список js[] не перечитает → модуль не подключится, и ядро
    // деградирует мягко: parseBatchExecute отдаёт пустой список ходов (парсинг выключен
    // целиком, не только salvage). Лечится перезагрузкой расширения или бампом id.
    // Phase 3 step 7: бамп -v3 → -v4 ровно по этой причине — core/gemini-parse.js шага 6 не
    // доезжал до профилей, где -v3 зарегистрирован раньше (Chrome не перечитывает js[]), и
    // парсинг кадров молча деградировал до заглушки. Новый id гарантирует доставку модуля;
    // -v3 снимается ниже вместе с -v2 и legacy, чтобы старый пучок (без parse) не жил
    // параллельно с новым.
    // Phase 3 step 9: бамп -v4 → -v5 по той же причине — core/gemini-sse.js (SSE-кластер:
    // перехват fetch/XHR) не доехал бы до профилей, где -v4 зарегистрирован раньше. Здесь
    // цена ошибки выше, чем у parse: без модуля ядро ставит no-op вместо installNetworkHooks,
    // то есть перехват сети Gemini выключается ЦЕЛИКОМ (пассивные снимки в ingest не попадают).
    // Phase 3 step 10: бамп -v5 → -v6 по той же причине — core/pagination/pagination.js
    // (кластер пагинации и контроля полноты) не доехал бы до профилей, где -v5
    // зарегистрирован раньше. Без модуля ядро ставит no-op на paginateLoop/finishQuiet/
    // runCompletenessProbe, поэтому тихая пагинация и независимый probe выключены:
    // база доезжает активными путями (vf5/лоадер), но полнота больше НЕ доказывается.
    // Phase 3 step 11: бамп -v6 → -v7 по той же причине — core/gemini-loader-scroll.js
    // (кластер лоадера полной истории и его автозапуска) не доехал бы до профилей, где -v6
    // зарегистрирован раньше. Цена ошибки здесь самая высокая из всех шагов: без модуля
    // ядро ставит no-op на автозапуск лоадера, и скрытый доскролл до начала истории
    // выключается ЦЕЛИКОМ (ручной запуск из консоли тоже), то есть на длинных чатах база
    // молча остаётся неполной.
    // Phase 3 step 12: бамп -v7 → -v8 по той же причине — добавлен core/gemini-ingest.js
    // (ingest-кластер вынесен из ядра: приём снимков базы, выход снимка, разбор кадра).
    // Без бампа id у уже установленного расширения Chrome останется прежний registration,
    // js[] не перечитается, и ядро будет работать без кластера: база молча останется неполной.
    // Phase 3 step 13.1: бамп -v8 → -v9 по той же причине — добавлен core/gemini-overlay.js
    // (кластер оверлея вынесен из ядра: палитра под in-app тему сервиса, наблюдатель темы,
    // постановка и seq-гвардированное снятие оверлея, страховка видимости). Без бампа id у уже
    // установленного расширения Chrome останется прежний registration, js[] не перечитается,
    // и ядро будет работать без кластера: оверлей загрузки истории выключается целиком,
    // а форвардеры aiCmSetScrollOverlay/forceRestoreVisibility возвращают undefined.
    // Phase 3 step 13.2: бамп -v9 → -v10 по той же причине — добавлен core/gemini-archive.js
    // (кластер архива вынесен из ядра: приём ходов архива и ленты кэша, оракул archive-complete,
    // пол архива и сводка объединённой базы для экспорта). Без бампа id у уже установленного
    // расширения Chrome останется прежний registration, js[] не перечитается, и ядро будет
    // работать без кластера: архивный ярус выключается целиком, а форвардеры возвращают
    // null/true/baseSize() — гейты полноты молча теряют T1-архив.
    // Phase 3 step 13.3: бамп -v10 → -v11 по той же причине — добавлен core/gemini-oracle.js
    // (оракул полноты вынесен из ядра: floor-confirmed и его debounce, loader-stable-stop с
    // вложенным stableCheck74, отпечатки краёв базы и мост снимка ходов). Без бампа id у уже
    // установленного расширения Chrome останется прежний registration, js[] не перечитается,
    // и ядро будет работать без кластера: floor-confirmed и loader-stable-stop не взводятся,
    // снапшот ходов пуст, а форвардеры возвращают undefined — полнота молча не подтверждается.
    // Phase 3 (payload, шаг 1): бамп -v12 → -v13 по той же причине — добавлен
    // core/gemini-payload.js (структурные предикаты и хелперы payload: фильтры мусора,
    // сбор вложений и текста хода, карта структуры, скелет непарсящейся страницы).
    // Модуль грузится ПЕРЕД core/gemini-ingest.js, который получает его функции связкой.
    // Без модуля ingest собирал бы пустой текст хода и пустой список вложений — база
    // уезжала бы в экспорт без содержимого, поэтому id обязан смениться.
    // Phase 3 (SPA-жизненный цикл, шаг 3): бамп -v14 → -v15 — добавлен
    // core/gemini-spa-lifecycle.js (детектор смены чата checkConvChange: сброс состояния,
    // инвалидация done-флага, автозапуск лоадера и фолбэк бейджа, плюс патчи
    // history.pushState/replaceState, popstate и document-scroll). Модуль грузится ПЕРЕД
    // ядром, ядро связывает его в прежнем месте установки патчей. Без модуля SPA-переход
    // не сбрасывает состояние и не перезапускает лоадер — база двух чатов смешалась бы.
    // Phase 3 (активный vf5-дозапрос + emit-обёртка, шаг 4): бамп -v15 → -v16 — добавлен
    // core/gemini-active-refresh.js (activeRefresh: активный POST на /app/<conv> последними
    // at/url/headers и стыковка ответа с ingest через aiCmIngestFwd(fromVirtualF5); плюс
    // sanitizeMessagesForEmit — дедуп массива на выходе эмита). Модуль грузится ПЕРЕД
    // ядром, ядро связывает его на месте прежнего объявления. Без модуля дозапрос отложен
    // навсегда (пассив+DOM усечён до видимого окна), а эмит уходит без дедупа.
    // Phase 3 (ядро состояния, шаг 5): бамп -v16 → -v17 — добавлен core/gemini-state.js
    // (101 объявление состояния, вынесенное из ядра: сетевые оригиналы, turns-база, пагинация,
    // оракул, лоадер, архив, оверлей, активность, эпоха чата). Модуль грузится ПЕРЕД ядром, ядро
    // читает и пишет это состояние через единый объект window.AiCmGeminiState (`with`), без
    // теневых копий. Без модуля перехватчик не устанавливается — поэтому id обязан смениться.
    // Phase 3 (единая точка связки, шаг 14): бамп -v17 → -v18 — все 15 связок
    // «ядро → вынесенный модуль» собраны в одну секцию ядра перед installNetworkHooks();
    // состав js[] и порядок модулей не изменились, но MV3 не перечитывает js[] под прежним
    // id, поэтому id обязан смениться, а -v17 снимается в unregister ниже.
    // Phase 2.2 (сетевой снимок нового чата): бамп -v19 → -v20 — core/gemini-rpc.js
    // запоминает шаблон активного hNvQHb с ЛЮБОГО batchexecute (в новом чате history-RPC
    // ещё нет), а ensureActiveMeta добирает at/bl/f.sid из window.WIZ_global_data. Без
    // бампа id установленное расширение оставило бы старый js[] и виртуальный F5 так и
    // откладывался бы на новом чате.
    if (ids.indexOf('ai-cm-gemini-intercept-v20') === -1) {
      // Снимаем регистрации прежних id: они остались в профиле после обновления и
      // несли бы старый js[] (без hidden-scroll/diag/rpc/parse/sse) параллельно с новым пучком.
      // Прежних id может не быть (чистая установка) — поэтому тихий catch без диагностики.
      try {
        await chrome.scripting.unregisterContentScripts({ ids: ['ai-cm-gemini-intercept', 'ai-cm-gemini-intercept-v2', 'ai-cm-gemini-intercept-v3', 'ai-cm-gemini-intercept-v4', 'ai-cm-gemini-intercept-v5', 'ai-cm-gemini-intercept-v6', 'ai-cm-gemini-intercept-v7', 'ai-cm-gemini-intercept-v8', 'ai-cm-gemini-intercept-v9', 'ai-cm-gemini-intercept-v10', 'ai-cm-gemini-intercept-v11', 'ai-cm-gemini-intercept-v12', 'ai-cm-gemini-intercept-v13', 'ai-cm-gemini-intercept-v14', 'ai-cm-gemini-intercept-v15', 'ai-cm-gemini-intercept-v16', 'ai-cm-gemini-intercept-v17', 'ai-cm-gemini-intercept-v18', 'ai-cm-gemini-intercept-v19'] });
      } catch (eUnregGemini) { }
      await registerSafe('ai-cm-gemini-intercept-v20', {
        id: 'ai-cm-gemini-intercept-v20',
        matches: ['https://gemini.google.com/*', 'https://aistudio.google.com/*'],
        js: ['utils/debug.js', 'utils/messages/turns.js', 'utils/gemini-batchexecute-parser.js', 'utils/gemini-intercept-logic.js', 'core/gemini-hidden-scroll.js', 'core/gemini-diag.js', 'core/gemini-rpc.js', 'core/gemini-parse.js', 'core/gemini-sse.js', 'core/pagination/pagination.js', 'core/gemini-loader-scroll.js', 'core/gemini-files.js', 'core/gemini-payload.js', 'core/gemini-ingest.js', 'core/gemini-overlay.js', 'core/gemini-archive.js', 'core/gemini-oracle.js', 'core/gemini-diag-dump.js', 'core/gemini-spa-lifecycle.js', 'core/gemini-active-refresh.js', 'core/gemini-state.js', 'core/gemini-intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик Gemini (v20) зарегистрирован (мир сайта, document_start)');
    }

    // перехватчик DeepSeek (v2: новый id, чтобы Chrome гарантированно перезагрузил
    // обновлённый код — MV3 registerContentScripts не перезаписывает содержимое при
    // одинаковом id из прежней версии расширения, из-за чего на chat.deepseek.com
    // перехватчик молчал и попап показывал «Откройте поддерживаемый сайт»).
    // Step D.1: бамп -v2 → -v3 — добавлен core/deepseek-diag.js (кластер диагностики
    // вынесен из ядра: СЕКЦИИ 13/13D/13B). Step D.2: бамп -v3 → -v4 — добавлен
    // core/deepseek-netsync.js (кластер сетевого дозапроса: СЕКЦИЯ 9C, O-18 фаза 2).
    // Step D.3: бамп -v4 → -v5 — добавлен core/deepseek-refetch.js (кластер
    // REFETCH/URL-гигиены: СЕКЦИЯ 10 — гард перекрёста convId, СЕКЦИЯ 10B — хелперы
    // MERGE-дозапроса). Step D.4: бамп -v5 → -v6 — добавлен core/deepseek-parse.js
    // (кластер цепочки/текста хода: СЕКЦИЯ 5 — MODEL-хелпер, СЕКЦИЯ 6 — активная цепочка,
    // СЕКЦИЯ 7 — сборка текста хода + hidden-пометки базы). Step D.5: бамп -v6 → -v7 —
    // добавлен core/deepseek-conv.js (кластер CONV ID + детектор смены чата: СЕКЦИЯ 3 —
    // getConvId, resetForNewConversation, checkConvChange и патчи history.pushState/
    // replaceState/popstate). Step D.6: бамп -v7 → -v8 — добавлен core/deepseek-emit.js
    // (кластер EMIT: СЕКЦИЯ 4 — buildDispatchSignature, emitBaseSnapshot, clipTurnText/
    // turnsSnapshot и мост ai-cm-turns-snap-request). Step D.7: бамп -v8 → -v9 —
    // добавлен core/deepseek-net.js (кластер NETWORK: СЕКЦИИ 11/12 — обёртка window.fetch
    // и обёртки XMLHttpRequest.prototype.open/send/setRequestHeader + копилки
    // lastAuthHeaders/lastHistoryUrl). Step D.8: бамп -v9 → -v10 — добавлен
    // core/deepseek-ingest.js (кластер INGEST: СЕКЦИЯ 8 — приёмка авторитетного сетевого
    // снимка history_messages, сборка turnsMap по ходам, детектор усечения цепочки с
    // тихим дозапросом и режим экспортного дозапроса). Порядок в js[] для D.5-D.8 не
    // критичен (у модулей нет нижестоящих зависимостей), но модули поставлены ПОСЛЕ
    // parse/conv и ПЕРЕД ядром — как D.4; порядок зафиксирован пинами
    // qwen-provider-wiring и deepseek-order. Для D.7 существенно, что связка модуля
    // вызывается в КОНЦЕ IIFE ядра: обёртка fetch берёт originalFetch из ядра и не
    // замыкается сама на себя.
    // Без бампа id у уже установленного расширения Chrome остался бы прежний
    // registration, js[] не перечитался бы, и ядро работало бы без модуля: связка
    // заполнила бы форвардеры немыми заглушками — диагностика, сетевой дозапрос,
    // URL-гигиена, разбор базы, детектор смены чата, EMIT, перехват сетевого слоя
    // (fetch/XHR) и приёмка истории (turnsMap/полнота базы) выключились бы целиком
    // до миграции. Step D.10: бамп -v11 → -v12 — добавлен core/deepseek-files.js (кластер FILES: FIFO-очередь вложений, дедуп convId|fileId, fetch через originalFetch, дебаунс-ре-эмит базы); без модуля текст вложения не догружается и файл в экспорте остаётся одной меткой.
    // Прежний -v9 снимается ниже (тихий catch: чистая установка его не имеет).
    if (ids.indexOf('ai-cm-deepseek-intercept-v12') === -1) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: ['ai-cm-deepseek-intercept-v10', 'ai-cm-deepseek-intercept-v11'] });
      } catch (eUnregDeepseek) { }
      await registerSafe('ai-cm-deepseek-intercept-v12', {
        id: 'ai-cm-deepseek-intercept-v12',
        matches: ['https://chat.deepseek.com/*'],
        js: ['utils/debug.js', 'core/deepseek-diag.js', 'core/deepseek-netsync.js', 'core/deepseek-refetch.js', 'core/deepseek-parse.js', 'core/deepseek-conv.js', 'core/deepseek-emit.js', 'core/deepseek-net.js', 'core/deepseek-ingest.js', 'core/deepseek-files.js', 'core/deepseek-sse.js', 'core/deepseek-intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      // Версия в логе — БЕЗ «(vN)»-формы намеренно: пины Gemini
      // (gemini-oracle/overlay/archive-module) глобально проверяют отсутствие в этом файле
      // их ПРЕЖНЕГО лога (скобочная форма с номером -v10) — это их собственный сдвиг id
      // -v10 → -v11, а не признак отката DeepSeek. Версия DeepSeek в логе сохранена.
      debugLog('log', 'AI Context Monitor: перехватчик DeepSeek v12 зарегистрирован (мир сайта, document_start)');
    }

    // перехватчик Claude
    if (ids.indexOf('ai-cm-claude-intercept') === -1) {
      await registerSafe('ai-cm-claude-intercept', {
        id: 'ai-cm-claude-intercept',
        matches: ['https://claude.ai/*'],
        js: ['utils/debug.js', 'core/claude-intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик Claude зарегистрирован (мир сайта, document_start)');
    }

    // перехватчик Perplexity
    if (ids.indexOf('ai-cm-perplexity-intercept') === -1) {
      await registerSafe('ai-cm-perplexity-intercept', {
        id: 'ai-cm-perplexity-intercept',
        matches: ['https://www.perplexity.ai/*', 'https://perplexity.ai/*'],
        js: ['utils/debug.js', 'core/perplexity-intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик Perplexity зарегистрирован (мир сайта, document_start)');
    }

    // перехватчик Google Search AI
    if (ids.indexOf('ai-cm-google-search-intercept') === -1) {
      await registerSafe('ai-cm-google-search-intercept', {
        id: 'ai-cm-google-search-intercept',
        matches: ['https://www.google.com/*'],
        js: ['utils/debug.js', 'utils/google-search-folwr-parser.js', 'core/google-search-intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик Google Search AI зарегистрирован (мир сайта, document_start)');
    }

    // O-35: перехватчик Qwen (chat.qwen.ai). Тот же паттерн, что у остальных шести:
    // MAIN-мир, document_start, отдельный id. Пакет js[] грузится по порядку: пагинация
    // объявляет window.AiCmQwenPagination, модуль вложений — window.AiCmQwenFiles, перехватчик
    // читает оба при загрузке.
    // O-53: id бампнут -v1 → -v2 — в js[] добавлен core/qwen/pagination.js. Причина бампа
    // та же, что у Gemini/DeepSeek: MV3 registerContentScripts не перезаписывает js[] у уже
    // зарегистрированного id, и без нового id курсорная пагинация не доехала бы до профилей
    // (база осталась бы «полной» после первой страницы — исходный дефект).
    // R2: id бампнут -v2 → -v3 — в js[] добавлен core/qwen/files.js (очередь текста вложений).
    // Модуль идёт ПЕРЕД перехватчиком: он объявляет window.AiCmQwenFiles при загрузке, а
    // qwen-intercept делает __bind/читает секции уже синхронно. Старый -v2 остаётся в профиле
    // после обновления и нёс бы прежний js[] (без модуля) параллельно — двойной инжект.
    // Ph2: id бампнут -v3 → -v4 — utils/stream-frames.ts переведён на ESM и больше НЕ отдельный
    // script: esbuild вшивает его в core/qwen/intercept.js (build.mjs, mainInterceptOptions),
    // поэтому путь удалён из js[]. Прежние id ссылались бы на отсутствующий в dist файл
    // utils/stream-frames.ts — chrome.scripting не инжектит пакет частично (упал бы весь
    // перехватчик), поэтому старые регистрации снимаются. Пакет: debug.js → пагинация →
    // вложения → intercept (один IIFE-бандл).
    // Clean core (Фаза 1, 2026-12-10): кластер переехал в core/qwen/. Пути js[] изменились,
    // поэтому id бампнут -v4 → -v5 и снимаются ВСЕ прежние регистрации v1..v4: MV3 не
    // перезаписывает js[] у существующего id, а старые пути в dist больше не существуют.
    // Своих запросов перехватчик истории не делает, КРОМЕ цикла пагинации O-53: он
    // реплеит страницы оригинальным fetch С ЗАГОЛОВКАМИ исходного запроса страницы
    // (включая антибот bx-ua/bx-umidtoken) и credentials:'include'. Вложения (R2) качает
    // core/qwen/files.js тем же MAIN-мирным originalFetch и credentials:'omit': ссылки
    // files[].url — предподписанные CDN, cookie им не нужны, а ACAO у CDN только на chat.qwen.ai.
    if (ids.indexOf('ai-cm-qwen-intercept-v5') === -1) {
      // Снимаем ВСЕ прежние регистрации: они остались в профиле после обновления и несли бы
      // старый js[] параллельно с новым пучком — двойной инжект, а после Clean core ещё и
      // битый пакет (старых путей больше нет в dist).
      // Прежних id может не быть (чистая установка) — поэтому тихий catch без диагностики.
      try {
        await chrome.scripting.unregisterContentScripts({
          ids: ['ai-cm-qwen-intercept', 'ai-cm-qwen-intercept-v2', 'ai-cm-qwen-intercept-v3', 'ai-cm-qwen-intercept-v4']
        });
      } catch (eUnregQwen) { }
      await registerSafe('ai-cm-qwen-intercept-v5', {
        id: 'ai-cm-qwen-intercept-v5',
        matches: ['https://chat.qwen.ai/*'],
        js: ['utils/debug.js', 'core/qwen/pagination.js', 'core/qwen/files.js', 'core/qwen/intercept.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик Qwen (v5, clean-core пути + ESM-бандл кадров + пагинация + вложения) зарегистрирован (мир сайта, document_start)');
    }

    // AI Studio: сетевой перехватчик истории ($rpc) + вложения (Drive API). Отдельный
    // id: core/gemini-intercept здесь историю не разбирает. Порядок — ПОСЛЕ gemini.
    // v2: js[] изменился (core/aistudio-files.js); MV3 не перезаписывает js[] под
    // старым id — поэтому id -v2 и снятие -v1; модуль грузится ПОСЛЕ, bind ленивый (§8).
    if (ids.indexOf('ai-cm-aistudio-intercept-v2') === -1) {
      try { await chrome.scripting.unregisterContentScripts({ ids: ['ai-cm-aistudio-intercept'] }); } catch (eUnregAistudio) { }
      await registerSafe('ai-cm-aistudio-intercept-v2', {
        id: 'ai-cm-aistudio-intercept-v2',
        matches: ['https://aistudio.google.com/*'],
        js: ['utils/debug.js', 'core/aistudio-intercept.js', 'core/aistudio-files.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      });
      debugLog('log', 'AI Context Monitor: перехватчик AI Studio (v2, история + вложения) зарегистрирован (мир сайта, document_start)');
    }
  } catch (err) {
    console.warn('AI Context Monitor: не удалось зарегистрировать перехватчик:', err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  debugLog('log', 'AI Context Monitor установлен');
  chrome.storage.sync.set({
    selectedModel: 'auto',
    customLimit: null,
    showPercentage: true
  });
  aiCmPruneHistory(); // M-8: TTL per-host истории — чистка при установке/обновлении
  aiCmLiveTailPrune(); // BUG-25: sweep просроченного журнала live-tail
  aiCmProviderUsagePrune(); // 2.4.1 (P2): sweep просроченного provider input Qwen
  aiCmMigrateByokToSession(); // M-7: plaintext-ключ BYOK из local → session (и стирание с диска)
  ensureInterceptor();
});

if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    aiCmPruneHistory(); // M-8: TTL per-host истории — чистка при старте браузера
    aiCmLiveTailPrune(); // BUG-25: sweep просроченного журнала live-tail
    aiCmProviderUsagePrune(); // 2.4.1 (P2): sweep просроченного provider input Qwen
    aiCmMigrateByokToSession(); // M-7: plaintext-ключ BYOK из local → session (и стирание с диска)
    ensureInterceptor();
  });
}
ensureInterceptor();

chrome.runtime.onMessage.addListener((message: AiCmSwRequest, sender: AiCmSwSender, sendResponse: (response?: AiCmSwResponse) => void) => {
  debugLog('log', 'Получено сообщение в Service Worker:', message);
  // v1.15: dead-code обработчик UPDATE_CONTEXT_INFO удалён — SW эти данные не использует,
  // только логировал раньше под флагом «Подробные логи». Тип-имя разошлось в процессе
  // рефакторинга; реальные каналы от content.js: 'THRESHOLD_PCT' (бейдж/уведомления) и
  // 'COUNT_TOKENS' (BYOK). Приходящий 'CONTEXT_UPDATE' молча игнорируется.
  if (message.type === 'close-print-tab') {
    if (sender && sender.tab && sender.tab.id != null) {
      chrome.tabs.remove(sender.tab.id);
    }
  }
  if (message.type === 'COUNT_TOKENS') {
    // M-9: sender нужен для debounce-ключа (tabId); текст/модель — из message, как раньше.
    handleCountTokens(message, sender).then(sendResponse).catch(function (err: unknown) {
      debugLog('error', 'COUNT_TOKENS error:', err);
      sendResponse({ error: err instanceof Error && err.message ? err.message : 'unknown_error' });
    });
    return true; // асинхронный ответ
  }
  if (message.type === 'THRESHOLD_PCT') {
    checkThresholds(message.data || {}, sender);
  }
  if (message.type === 'BADGE_RESET') {
    // v55 (SPA): смена разговора в табе — гасим per-tab бейдж старого разговора;
    // актуальный поставит первый сработавший порог нового чата. Без таба-отправителя молчим.
    var tabIdR: number | null = (sender && sender.tab && sender.tab.id != null) ? sender.tab.id : null;
    if (tabIdR != null && chrome.action && chrome.action.setBadgeText) {
      try {
        chrome.action.setBadgeText({ text: '', tabId: tabIdR });
        debugLog('log', '[AI CM][thresholds] badge-reset tabId=' + tabIdR);
      } catch (eR) { }
    }
  }
  // Шаг A.1 (security, P5) + residual-security (отчёт Qwen Coder 2026-10-14, «Высокий
  // приоритет 1»): ключ недоступен контент-скриптам через chrome.storage.session, поэтому
  // они ходят в SW сообщением. Контент-скрипту для ветки COUNT_TOKENS нужен только ФАКТ
  // наличия ключа (boolean), а не значение: наружу уходит строго { hasKey }, значение
  // ключа не покидает SW. Отправителя проверяем (свой origin расширения + таб). Ключ
  // читает единственный читатель (aiCmGetByokKeyForContent → aiCmReadByokApiKey, он же
  // нужен COUNT_TOKENS); миграцию legacy plaintext→session (M-7) делает он же.
  if (message.type === 'aiCm-get-byok-key') {
    if (!aiCmTrustedSender(sender)) { sendResponse({ hasKey: false }); return true; }
    aiCmGetByokKeyForContent().then(function (key) {
      debugLog('log', '[AI CM][byok] get-key → ' + (key ? '***' : '(пусто)'));
      sendResponse({ hasKey: !!key });
    }).catch(function (errK) {
      debugLog('error', 'aiCm-get-byok-key error:', errK);
      sendResponse({ hasKey: false });
    });
    return true; // асинхронный ответ
  }
  // Шаг A.1 (security): O3-латч already-fired переведён на SW-канал. Раньше контент-скрипты
  // читали/писали chrome.storage.session напрямую (это и открывало им доступ ко всему
  // session-хранилищу, включая BYOK-ключ). Теперь единственный владелец хранилища — SW,
  // семантика латча прежняя: ключ 'aiCmFired:service|convId' → 1, общий на профиль,
  // живёт в пределах сессии браузера.
  if (message.type === 'aiCm-latch-get') {
    if (!aiCmTrustedSender(sender)) { sendResponse({ fired: false }); return true; }
    aiCmLatchRead(message.service, message.convId).then(function (fired) {
      sendResponse({ fired: fired });
    }).catch(function (errLg) {
      debugLog('error', 'aiCm-latch-get error:', errLg);
      sendResponse({ fired: false });
    });
    return true; // асинхронный ответ
  }
  if (message.type === 'aiCm-latch-set') {
    if (!aiCmTrustedSender(sender)) { sendResponse({ ok: false }); return true; }
    aiCmLatchWrite(message.service, message.convId, true).then(function (ok) {
      sendResponse({ ok: ok });
    }).catch(function (errLs) {
      debugLog('error', 'aiCm-latch-set error:', errLs);
      sendResponse({ ok: false });
    });
    return true; // асинхронный ответ
  }
  if (message.type === 'aiCm-latch-remove') {
    if (!aiCmTrustedSender(sender)) { sendResponse({ ok: false }); return true; }
    aiCmLatchWrite(message.service, message.convId, false).then(function (ok) {
      sendResponse({ ok: ok });
    }).catch(function (errLr) {
      debugLog('error', 'aiCm-latch-remove error:', errLr);
      sendResponse({ ok: false });
    });
    return true; // асинхронный ответ
  }
  if (message.type === 'aiCm-latch-get-all') {
    if (!aiCmTrustedSender(sender)) { sendResponse({ map: {} }); return true; }
    // Гидратация локального кэша вкладки на старте: второе окно с тем же чатом видит
    // латч первой вкладки и не экспортирует повторно (v1.14.1/O3 — семантика прежняя).
    aiCmLatchAllFired().then(function (map) {
      sendResponse({ map: map });
    }).catch(function (errLa) {
      debugLog('error', 'aiCm-latch-get-all error:', errLa);
      sendResponse({ map: {} });
    });
    return true; // асинхронный ответ
  }
  return true;
});

// ========== Фаза B: ПРОАКТИВНЫЕ ПОРОГИ (настраиваемые, S2) ==========
// content.js шлёт THRESHOLD_PCT {convId, site, pct}. Анти-спам по ТЗ «один раз на
// разговор»: латч — chrome.storage.session, ключ 'aiCmThr:'+convId → массив
// исполненных порогов. Ключ по convId → смена вкладки НЕ сбрасывает, смена разговора
// даёт новый ключ (самосброс); элементы никогда не снимаются до конца разговора.
// Пороги [low,medium,high] читаются через getProactiveThresholds() из
// chrome.storage.local ('aiCmProactiveThresholds', дефолт [70,85,95]).
// Цвет бейджа — зонный для уровня T: low зелёный, medium жёлтый, high красный.
function aiCmZoneColorFor(t: number, thresholds: number[]): string {
  var thr = (thresholds && thresholds.length === 3) ? thresholds : [70, 85, 95]; // S2: синхронный фолбэк, если storage ещё не загрузился
  if (t >= thr[2]) return '#ef4444';
  if (t >= thr[1]) return '#eab308';
  return '#22c55e';
}

async function checkThresholds(data: AiCmThresholdData, sender: AiCmSwSender) {
  try {
    var cfg: any = await new Promise(function (r) {
      chrome.storage.local.get([AI_CM_PROACTIVE_KEY, AI_CM_PROACTIVE_NOTIFY_KEY], r);
    });
    if (cfg[AI_CM_PROACTIVE_KEY] === false) return; // выключен в настройках
    var convId = data && data.convId ? String(data.convId) : '';
    var pct = (data && typeof data.pct === 'number') ? data.pct : NaN;
    if (!convId || !isFinite(pct)) return;

    const latchKey = 'aiCmThr:' + convId;
    var ses = await new Promise<Record<string, unknown>>(function (resolve) {
      chrome.storage.session.get([latchKey], function (items: Record<string, unknown>) { resolve(items || {}); });
    });
    var firedArr = Array.isArray(ses[latchKey]) ? ses[latchKey] : [];
    var firedSet = new Set(firedArr);

    // S2: настраиваемые пороги [low,medium,high] из chrome.storage.local
    // ('aiCmProactiveThresholds'); storage недоступен/не загрузился → дефолт [70,85,95].
    // Ph2: раньше здесь читался window/self-глобал (модуль склеивался в бандл текстом),
    // и каждая функция проверялась на typeof. Теперь обе приходят статическим import'ом
    // сверху, поэтому проверок на отсутствие API нет: модуль в графе импортов SW всегда,
    // а self-зеркало остаётся только для MAIN-мира, где файл грузится classic-артефактом.
    var thresholds = await getProactiveThresholds();
    var T = pickProactiveThreshold(pct, firedSet, thresholds);
    if (T == null) return;

    // Бейдж — пер-вкладочно, чтобы чужие табы не затирались
    var tabId: number | null = (sender && sender.tab && sender.tab.id != null) ? sender.tab.id : null;
    if (tabId != null && chrome.action && chrome.action.setBadgeText) {
      try {
        chrome.action.setBadgeText({ text: String(T), tabId: tabId });
        chrome.action.setBadgeBackgroundColor({ color: aiCmZoneColorFor(T, thresholds), tabId: tabId });
      } catch (eB) { }
    }

    // Обновляем латч ДО побочных действий: гонки повторной отправки pct закрываются сразу.
    // Защита от скачка pct (60→92): в латч добавляем НЕ только T, а ВСЕ пороги <= pct,
    // иначе после «большого прыжка» следующий draw добил бы младший пропущенный порог
    // (70 после 85) и бейдж откатился бы назад. Смена convId → новый ключ, самосброс.
    firedArr.push(T);
    var THRESHOLDS = (thresholds && thresholds.length === 3) ? thresholds : [70, 85, 95];
    for (var i = 0; i < THRESHOLDS.length; i++) {
      if (THRESHOLDS[i] !== T && pct >= THRESHOLDS[i] && firedArr.indexOf(THRESHOLDS[i]) === -1) {
        firedArr.push(THRESHOLDS[i]);
      }
    }
    var patch: AiCmStoragePatch = {};
    patch[latchKey] = firedArr;
    await new Promise<void>(function (resolve) {
      chrome.storage.session.set(patch, function () { resolve(); });
    });

    // Opt-in уведомление. Tab id зашит в id уведомления ('aiCmThr|<tabId>|<convId>|<T>') —
    // переживает рестарт SW без отдельного стейта. iconUrl — ТОЛЬКО абсолютный URL:
    // в MV3 SW относительный путь не резолвится → Chrome молча отбрасывает create.
    var notifyOn = cfg[AI_CM_PROACTIVE_NOTIFY_KEY] === true;
    if (!notifyOn) {
      debugLog('log', '[AI CM][thresholds] notify-skip reason=settings-off');
    } else if (!chrome.notifications || !chrome.notifications.create) {
      debugLog('log', '[AI CM][thresholds] notify-skip reason=no-notifications-api');
    } else {
      var notifId = 'aiCmThr|' + (tabId == null ? '' : String(tabId)) +
        '|' + convId + '|' + T;
      // M-4.5: текст и подпись кнопки — из _locales (bg_notification_*); title — бренд.
      var notifPct = String(Math.round(pct * 10) / 10);
      var notifMessage = aiCmI18nMessage('bg_notification_message',
        'Заполнение контекста ' + notifPct + '% — достигнут порог ' + T + '%',
        [notifPct, String(T)]);
      var notifButtonOpen = aiCmI18nMessage('bg_notification_button_open_chat', 'Открыть чат');
      try {
        chrome.notifications.create(notifId, {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('icons/icon128.png'),
          title: 'AI Context Monitor',
          message: notifMessage,
          requireInteraction: false,
          buttons: [{ title: notifButtonOpen }]
        }, function () {
          var le = chrome.runtime.lastError;
          if (le) debugLog('log', '[AI CM][thresholds] notify-skip reason=api-error ' + (le.message || ''));
          else debugLog('log', '[AI CM][thresholds] notify-fire T=' + T + ' convId=' + convId);
        });
      } catch (eN) {
        debugLog('log', '[AI CM][thresholds] notify-skip reason=api-error ' + eN);
      }
    }
    debugLog('log', '[AI CM][thresholds] fired T=' + T + '% pct=' + pct + ' convId=' + convId);
  } catch (err) {
    debugLog('error', '[AI CM][thresholds] checkThresholds error:', err);
  }
}

// Кнопка «Открыть чат»: активируем исходную вкладку чата (id зашит в notifId);
// если вкладка закрыта — молча выходим. tabs.create не используем: дубликат чата не нужен.
if (chrome.notifications && chrome.notifications.onButtonClicked) {
  chrome.notifications.onButtonClicked.addListener(function (notifId: string) {
    try {
      var parts = String(notifId).split('|');
      if (parts[0] !== 'aiCmThr' || parts.length < 3 || parts[1] === '') return;
      var tabId = parseInt(parts[1], 10);
      if (!isFinite(tabId)) return;
      chrome.tabs.get(tabId, function (tab: { windowId?: number | null } | undefined) {
        if (chrome.runtime.lastError || !tab) return;
        try {
          chrome.tabs.update(tabId, { active: true });
          if (chrome.windows && tab.windowId != null) {
            chrome.windows.update(tab.windowId, { focused: true });
          }
        } catch (eU) { }
      });
    } catch (e) { }
  });
}

// ========== M-7: BYOK-ключ — ТОЛЬКО chrome.storage.session ==========
// Аудит фазы 3: ключ Google AI Studio лежал в chrome.storage.local открытым
// текстом и оставался на диске. Решение — session-only (chrome.storage.session):
// ключ живёт в памяти сессии браузера до перезапуска и на диск не пишется.
// Псевдо-шифрование в local сознательно НЕ применяется.
// Известные имена plaintext-ключа BYOK прежних версий — их гарантированно
// стираем из chrome.storage.local (имя из README/настроек прежних версий первое).
var AI_CM_BYOK_LEGACY_KEYS = [
  'ai_cm_gemini_api_key',
  'ai_cm_api_key',
  'ai_cm_byok_key',
  'aiCmGeminiApiKey',
  'aiCmApiKey',
  'gemini_api_key'
];

// Первое непустое значение среди известных legacy-имён ключа (иначе '').
function aiCmFirstLegacyByokKey(data: Record<string, unknown> | null | undefined): string {
  for (var i = 0; i < AI_CM_BYOK_LEGACY_KEYS.length; i++) {
    var v = data ? data[AI_CM_BYOK_LEGACY_KEYS[i]] : null;
    if (typeof v === 'string' && v) return v;
  }
  return '';
}

// Удаление plaintext-ключей BYOK из chrome.storage.local — по всем известным именам.
function aiCmPurgeLegacyByokKeys() {
  try {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.remove !== 'function') return;
    chrome.storage.local.remove(AI_CM_BYOK_LEGACY_KEYS);
  } catch (ePurge) { swallowSoft(ePurge, 'background:purgeLegacyByokKeys'); }
}

// M-7: миграция plaintext→session на onInstalled/onStartup. Ключ найден в local →
// переносим в session, стираем с диска, пишем лог. Идемпотентно: если в local ключа
// нет (штатное состояние после первой миграции) — не делаем ничего.
function aiCmMigrateByokToSession() {
  try {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') return;
    chrome.storage.local.get(AI_CM_BYOK_LEGACY_KEYS, function (data: Record<string, unknown>) {
      var legacy = aiCmFirstLegacyByokKey(data);
      if (!legacy) return;
      try {
        if (chrome.storage.session && typeof chrome.storage.session.set === 'function') {
          var patch: AiCmStoragePatch = {};
          patch[AI_CM_BYOK_SESSION_KEY] = legacy;
          chrome.storage.session.set(patch);
        }
      } catch (eSet) { swallowSoft(eSet, 'background:migrateByok-sessionWrite'); }
      aiCmPurgeLegacyByokKeys();
      debugLog('log', '[AI CM][byok] migrated plaintext→session');
    });
  } catch (eMig) { swallowSoft(eMig, 'background:migrateByok-sessionRead'); }
}

// Чтение ключа BYOK: штатный источник — chrome.storage.session ('aiCmApiKeySession').
function aiCmSessionByokGet() {
  return new Promise(function (resolve) {
    try {
      if (!chrome.storage || !chrome.storage.session || typeof chrome.storage.session.get !== 'function') {
        resolve(''); return;
      }
      chrome.storage.session.get([AI_CM_BYOK_SESSION_KEY], function (d: Record<string, unknown>) {
        var v = d ? d[AI_CM_BYOK_SESSION_KEY] : '';
        resolve((typeof v === 'string') ? v : '');
      });
    } catch (eGet) { resolve(''); }
  });
}

// M-7: ключ для COUNT_TOKENS. session — первичен; переходный фолбэк на plaintext
// прежних версий в local нужен только на окно миграции (SW мог обновиться в уже
// открытом браузере раньше onInstalled): найденный legacy-ключ переносим в session
// и стираем из local — пользователь не теряет ключ, диск очищается.
async function aiCmReadByokApiKey() {
  var key = await aiCmSessionByokGet();
  if (key) return key;

  var legacy = await new Promise(function (resolve) {
    try {
      if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') {
        resolve(''); return;
      }
      chrome.storage.local.get(AI_CM_BYOK_LEGACY_KEYS, function (d: Record<string, unknown>) { resolve(aiCmFirstLegacyByokKey(d)); });
    } catch (eLeg) { resolve(''); }
  });
  if (!legacy) return '';

  try {
    if (chrome.storage.session && typeof chrome.storage.session.set === 'function') {
      var patch: AiCmStoragePatch = {};
      patch[AI_CM_BYOK_SESSION_KEY] = legacy;
      chrome.storage.session.set(patch);
    }
  } catch (eSet) { swallowSoft(eSet, 'background:readByokApiKey-sessionWrite'); }
  aiCmPurgeLegacyByokKeys();
  debugLog('log', '[AI CM][byok] migrated plaintext→session');
  return legacy;
}

// Шаг A.1 (P5): единственный потребитель ключа BYOK для контент-скрипта. Тонкая
// обёртка над aiCmReadByokApiKey() (тот же хелпер, что и у COUNT_TOKENS) — чтобы
// «единственная точка выхода ключа» была буквально одной функцией: второй ветки
// чтения session здесь нет.
async function aiCmGetByokKeyForContent() {
  return await aiCmReadByokApiKey();
}

// ========== Шаг A.1 (security): O3-латч already-fired за SW ==========
// Ключ 'aiCmFired:service|convId' → 1, ОБЩИЙ на профиль в chrome.storage.session.
// Дублирует построение ключа из utils/export-emit-pipeline.ts:551-564 (там он для
// sessionMap контент-стороны): санация safeSeg для имён сервисов расширения — тождество
// (все siteName: gemini/chatgpt/deepseek/google_search/claude/perplexity/qwen — из
// [a-zA-Z0-9_-]), поэтому ключи SW и контента совпадают; совпадение пинуется тестом.
function aiCmLatchKey(service: string, convId?: string | number): string {
  return AI_CM_FIRED_SESSION_PREFIX + String(service == null ? '' : service) + '|' + String(convId == null ? '' : convId);
}

// Единственный владелец session-хранилища после Шага A.1: контент-скрипты ходят сюда
// сообщениями 'aiCm-latch-*'. Проверка отправителя — defense-in-depth: свой extension-id
// и живой таб; внешние/расширения-соседи ответа не получают.
function aiCmTrustedSender(sender: AiCmSwSender | null | undefined): boolean {
  try {
    if (!sender) return false;
    if (sender.id && chrome.runtime && chrome.runtime.id && sender.id !== chrome.runtime.id) return false;
    return !!(sender.tab && sender.tab.id != null);
  } catch (eSnd) { return false; }
}

function aiCmLatchRead(service: string, convId?: string | number): Promise<boolean> {
  return new Promise(function (resolve) {
    try {
      if (!service || !convId) { resolve(false); return; }
      if (!chrome.storage || !chrome.storage.session || typeof chrome.storage.session.get !== 'function') { resolve(false); return; }
      var k = aiCmLatchKey(service, convId);
      chrome.storage.session.get([k], function (d: Record<string, unknown>) {
        // null/undefined (ключа нет) и любое иное значение, кроме 1, — «не взведён»:
        // семантика isFiredInSession прежняя (=== 1).
        resolve(!!d && d[k] === 1);
      });
    } catch (eRead) { resolve(false); }
  });
}

function aiCmLatchWrite(service: string, convId: string | number | undefined, fired: boolean): Promise<boolean> {
  return new Promise(function (resolve) {
    try {
      if (!service || !convId) { resolve(false); return; }
      if (!chrome.storage || !chrome.storage.session) { resolve(false); return; }
      var k = aiCmLatchKey(service, convId);
      var done = false;
      function finish(ok: boolean): void { if (!done) { done = true; resolve(ok); } }
      if (fired) {
        if (typeof chrome.storage.session.set !== 'function') { resolve(false); return; }
        var patch: AiCmStoragePatch = {};
        patch[k] = 1; // значение ровно 1 — инвариант isFiredInSession (=== 1)
        chrome.storage.session.set(patch, function () { finish(true); });
      } else {
        if (typeof chrome.storage.session.remove !== 'function') { resolve(false); return; }
        chrome.storage.session.remove([k], function () { finish(true); });
      }
    } catch (eWrite) { resolve(false); }
  });
}

// Гидратация кэша вкладки (sessionFiredCache в core/export-manager.js): контент больше
// не читает storage.session целиком, поэтому карту отдаёт SW (только префикс латча).
function aiCmLatchAllFired(): Promise<Record<string, number>> {
  return new Promise(function (resolve) {
    try {
      if (!chrome.storage || !chrome.storage.session || typeof chrome.storage.session.get !== 'function') { resolve({}); return; }
      chrome.storage.session.get(null, function (all: Record<string, unknown>) {
        var out: Record<string, number> = {};
        try {
          for (var k in (all || {})) {
            if (k.indexOf(AI_CM_FIRED_SESSION_PREFIX) === 0) out[k] = all[k] as number;
          }
        } catch (eCopy) { }
        resolve(out);
      });
    } catch (eAll) { resolve({}); }
  });
}

// ========== M-9: гигиена COUNT_TOKENS (таймаут + debounce + кэш) ==========
// Протокол COUNT_TOKENS — инвариант: имя сообщения, поля запроса (text/model) и
// фолбэк content.js при ok:false НЕ меняются. Все поля ниже — ТОЛЬКО добавленные.

// Таймаут сети: висящий fetch (зависший сокет, «чёрная дыра» прокси) держал запрос
// вечно, а content.js показывал «pending» без точного значения. AbortController
// обрывает попытку кандидата, handleCountTokens сразу уходит в фолбэк.
var COUNT_TOKENS_TIMEOUT_MS = 10000;

// Debounce: стриминг шлёт COUNT_TOKENS на каждую эмиссию истории → сеть дёргалась
// на каждый кадр. Ключ = tabId:convId:model; в окне 800 мс выполняется ТОЛЬКО
// последний запрос окна, ожидающий таймер снимается (clearTimeout).
var COUNT_TOKENS_DEBOUNCE_MS = 800;

// Кэш Map в SW: ключ = model + ':' + FNV-1a hash(content), значение = число токенов.
// Ёмкость 200, вытеснение FIFO (самая старая запись). Кэш живёт до перезапуска SW —
// это приемлемо: MV3 SW не персистентен, промах стоит одного сетевого запроса.
var COUNT_TOKENS_CACHE_MAX = 200;
var countTokensCache = new Map();

// FNV-1a 32-бит: дешёвый детерминированный хеш текста. Хранить сам текст в ключе
// нельзя — кэш из 200 длинных контекстов съел бы память SW; коллизия даёт лишь
// неверное число токенов, поэтому дополнительно сверяем длину текста.
function countTokensHash(str: string): string {
  var h = 0x811c9dc5;
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16);
}

function countTokensCacheGet(model: string, text: string) {
  var key = model + ':' + countTokensHash(text);
  var hit = countTokensCache.get(key);
  if (!hit || hit.len !== text.length) return null;
  return { key: key, tokens: hit.tokens };
}

function countTokensCacheSet(model: string, text: string, tokens: number) {
  var key = model + ':' + countTokensHash(text);
  if (countTokensCache.has(key)) countTokensCache.delete(key); // FIFO: перезапись = свежая запись
  countTokensCache.set(key, { tokens: tokens, len: text.length });
  while (countTokensCache.size > COUNT_TOKENS_CACHE_MAX) {
    countTokensCache.delete(countTokensCache.keys().next().value); // вытеснение самой старой
  }
}

// Отложенные вызовы: строковый ключ debounce → {promise, resolve, timer, payload}.
// Ключ именно СТРОКА (не объект): Map живёт в песочнице SW, а объектные ключи из
// разных контекстов не совпадают по идентичности. Повторный COUNT_TOKENS по тому же
// ключу снимает таймер предшественника и переиспользует его promise: оба sendResponse
// получат результат последнего (фактически выполненного) запроса окна.
// JSDoc: name в SW отличается от одноимённого boolean-счётчика в core/state.js:110
// (общее имя, разные миры) — SW-версия это всегда Map, поэтому boolean недопустим;
// при тайпинге используется any (самый дешёвый шов между двумя мирами).
var /** @type {any} */ countTokensPending = new Map();

function scheduleCountTokens(key: string, payload: AiCmCountTokensRun, debounced: number): Promise<AiCmSwCountTokensResponse> {
  var entry = countTokensPending.get(key);
  if (entry && entry.timer != null) {
    clearTimeout(entry.timer); // отмена ожидающего запроса окна
    entry.timer = null;
    entry.debounced = 1;
  }
  if (!entry) {
    entry = { promise: null, resolve: null, timer: null, debounced: 0 };
    entry.promise = new Promise(function (resolve) { entry.resolve = resolve; });
    countTokensPending.set(key, entry);
  }
  entry.debounced = debounced || entry.debounced;
  // payload фиксируется на момент планирования: таймер исполняет именно последний запрос окна.
  entry.payload = { text: payload.text, model: payload.model, debounced: entry.debounced };
  if (entry.timer == null) {
    entry.timer = setTimeout(function () {
      countTokensPending.delete(key);
      handleCountTokensRun(entry.payload).then(entry.resolve, function (e) {
        entry.resolve({ error: e && e.message ? e.message : 'unknown_error' });
      });
    }, COUNT_TOKENS_DEBOUNCE_MS);
  }
  return entry.promise;
}

function handleCountTokens(message: Extract<AiCmSwRequest, { type: 'COUNT_TOKENS' }>, sender: AiCmSwSender): Promise<AiCmSwCountTokensResponse> {
  // Firefox-сборка (AMO): манифест заявляет data_collection_permissions: none, а BYOK
  // отправляет текст диалога на generativelanguage.googleapis.com. Гейт стоит на
  // единственном входе в цепочку (сообщение COUNT_TOKENS): до fetch в
  // handleCountTokensRun дело не доходит. Движок определяем по схеме URL расширения
  // (utils/platform.ts): Chrome 148+ тоже выставляет глобал `browser`, поэтому
  // прежняя typeof-проверка ложно отвечала 'byok-disabled-firefox' на Chrome.
  if (aiCmIsFirefox()) {
    return Promise.resolve({ ok: false, reason: 'byok-disabled-firefox' });
  }
  var text = (message && message.text) || '';
  var model = message.model || 'gemini-flash-latest'; // НЕ менять: пинуется тестом exact-token-count-models
  if (!text || text.length === 0) return Promise.resolve({ totalTokens: 0 });

  // Кэш проверяем ДО debounce: попадание отвечает немедленно, без сети и без ожидания окна.
  var hit = countTokensCacheGet(model, text);
  if (hit) {
    // M-8 (вшивка A): путь cache-hit раньше отвечал без строки наблюдаемости —
    // несмотря на cached=1/debounced=0 в ответе, по логам нельзя было отличить
    // попадание кэша от сетевого ответа. Формат строки согласован с ok-строкой ниже.
    debugLog('log', '[AI CM][countTokens] cache-hit model=' + model + ' tokens=' + hit.tokens + ' cached=1 debounced=0');
    return Promise.resolve({
      ok: true,
      totalTokens: hit.tokens,
      tokens: hit.tokens,
      cached: 1,
      debounced: 0
    });
  }

  // Ключ debounce = tabId + ':' + convId + ':' + model (как в ТЗ).
  var tabId = (sender && sender.tab && sender.tab.id != null) ? sender.tab.id : '';
  var convId = (message && message.convId) ? String(message.convId) : '';
  var key = tabId + ':' + convId + ':' + model;
  return scheduleCountTokens(key, { text: text, model: model }, 0);
}

async function handleCountTokensRun(run: AiCmCountTokensRun): Promise<AiCmSwCountTokensResponse> {
  var text = run.text;
  var model = run.model;
  if (!text || text.length === 0) return { totalTokens: 0 };

  var isDebounced = run.debounced ? 1 : 0;
  var logPrefix = '[AI CM][countTokens]';

  // M-7: ключ читаем из chrome.storage.session ('aiCmApiKeySession') — на диск он
  // больше не пишется; в local допустим только переходный plaintext-фолбэк, который
  // тут же переносится в session и стирается (см. aiCmReadByokApiKey).
  var apiKey = await aiCmReadByokApiKey();
  if (!apiKey) return { ok: false, reason: 'no-key' };

  // Список кандидатов: lastGoodModel, запрошенная модель, фолбэки
  var rawCandidates = [lastGoodModel, model, 'gemini-flash-latest', 'gemini-3.5-flash', 'gemini-2.5-flash'];
  var candidates = [];
  for (var i = 0; i < rawCandidates.length; i++) {
    var c = rawCandidates[i];
    if (c && candidates.indexOf(c) === -1) candidates.push(c);
  }

  for (var j = 0; j < candidates.length; j++) {
    var cand = candidates[j];
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(cand) + ':countTokens';

    var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var abortReason = '';
    var timeoutId = null;
    if (controller) {
      timeoutId = setTimeout(function () { abortReason = 'timeout'; if (controller) controller.abort(); }, COUNT_TOKENS_TIMEOUT_MS);
    }

    try {
      var fetchOpts: any = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: text }] }]
        })
      };
      if (controller) fetchOpts.signal = controller.signal;
      var response = await fetch(url, fetchOpts);

      if (response.ok) {
        lastGoodModel = cand;
        debugLog('log', '[count-tokens] использована модель: ' + cand);
        var json = await response.json();
        var totalTokens = (json && typeof json.totalTokens === 'number') ? json.totalTokens : 0;
        if (totalTokens > 0) countTokensCacheSet(model, text, totalTokens);
        // M-9: строка результата несёт cached=0|1 и debounced=0|1 (факт отмены предшественника).
        debugLog('log', logPrefix + ' ok model=' + cand + ' tokens=' + totalTokens + ' cached=0 debounced=' + isDebounced);
        return { ok: true, totalTokens: totalTokens, tokens: totalTokens, cached: 0, debounced: isDebounced };
      }

      // Не ok — логируем и пробуем следующего кандидата
      var errText = '';
      try { errText = await response.text(); } catch (e) { }
      aiCmDiagWarn('background:handleCountTokensRun', '[count-tokens] модель ' + cand + ' вернула ' + response.status + ': ' + errText.slice(0, 120));
    } catch (fetchError) {
      if (abortReason === 'timeout') {
        // Таймаут: висящий запрос снят AbortController'ом. Сообщаем причину и выходим —
        // повторять кандидатов после таймаута смысла нет, content.js уходит в эвристику.
        debugLog('log', logPrefix + ' abort reason=timeout model=' + cand + ' debounced=' + isDebounced);
        return { ok: false, error: 'timeout', reason: 'timeout', totalTokens: 0, cached: 0, debounced: isDebounced };
      }
      aiCmDiagWarn('background:handleCountTokensRun', '[count-tokens] модель ' + cand + ' fetch error: ' + (fetchError instanceof Error ? fetchError.message : String(fetchError)));
    } finally {
      if (timeoutId != null) clearTimeout(timeoutId);
    }
  }

  return { error: 'all_models_failed' };
}

// ========== M-8: TTL per-host истории (chrome.storage.local) ==========
// Ключи 'aiCmHistory:<host>' (см. core/content.js) писались без срока жизни: за месяцы
// работы хранилище росло неограниченно — по одной записи на каждый посещённый хост,
// и старые записи не удалялись никогда. TTL = 30 дней: per-host запись несёт
// аддитивное поле ts (Date.now() на момент записи), запись с ts старше TTL удаляется.
// Глобальный ключ 'aiCmHistory' (last-writer-wins между вкладками, тело экспорта его
// не читает — см. E-1) префикса 'aiCmHistory:' не имеет и НЕ трогается: семантика прежняя.
var AI_CM_HISTORY_TTL_MS = 2592000000; // 30 суток = 30 * 24 * 60 * 60 * 1000

// Просрочена ли запись. ts отсутствует (запись прежней версии либо чужая форма) —
// НЕ удаляем: «форма записи сохраняется», оснований считать её просроченной нет.
// Сравнение строгое: ровно 30 дней — ещё живая запись.
function aiCmHistoryEntryStale(rec: AiCmHistoryRecord | null | undefined, now: number): boolean {
  var ts = (rec && typeof rec.ts === 'number') ? rec.ts : null;
  if (ts == null) return false;
  return (now - ts) > AI_CM_HISTORY_TTL_MS;
}

function aiCmHistoryPruneRemove(stale: string[]) {
  if (!stale.length) { debugLog('log', '[AI CM][storage] prune removed=0'); return; }
  if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.remove !== 'function') return;
  chrome.storage.local.remove(stale, function () {
    debugLog('log', '[AI CM][storage] prune removed=' + stale.length);
  });
}

// Перебор ВСЕХ ключей chrome.storage.local (get(null)) с фильтром по префиксу
// 'aiCmHistory:' — двоеточие само отсекает глобальный ключ 'aiCmHistory'.
function aiCmPruneHistory() {
  try {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') return;
    chrome.storage.local.get(null, function (all: Record<string, unknown>) {
      try {
        var now = Date.now();
        var stale = [];
        var keys = (all && typeof all === 'object') ? Object.keys(all) : [];
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          if (key.indexOf('aiCmHistory:') !== 0) continue;
          if (aiCmHistoryEntryStale(all[key] as AiCmHistoryRecord, now)) stale.push(key);
        }
        aiCmHistoryPruneRemove(stale);
      } catch (e) {
        aiCmDiagWarn('background:pruneHistory', '[AI CM][storage] prune error:', e);
      }
    });
  } catch (e2) {
    aiCmDiagWarn('background:pruneHistory', '[AI CM][storage] prune error:', e2);
  }
}

// BUG-25: sweep журнала live-tail (aiCmLiveTail:<site>:<convId>).
// Content-скрипт Qwen пишет запись на ход и удаляет её при чтении текущего
// чата, opt-out и финализации. Записи чатов, которые больше не открывались,
// остаются навсегда — здесь чистим всё старше 24 ч на старте/обновлении.
// Запись без ts (чужая/старая форма) не трогаем: оснований считать её
// просроченной нет. Префикс с двоеточием не пересекается с aiCmHistory:*.
var AI_CM_LIVE_TAIL_TTL_MS = 86400000; // 24 часа

function aiCmLiveTailEntryStale(rec: Record<string, unknown> | null | undefined, now: number): boolean {
  var ts = (rec && typeof rec.ts === 'number') ? rec.ts : null;
  if (ts == null) return false;
  return (now - ts) > AI_CM_LIVE_TAIL_TTL_MS;
}

function aiCmLiveTailPrune() {
  try {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') return;
    chrome.storage.local.get(null, function (all: Record<string, unknown>) {
      try {
        var now = Date.now();
        var stale: string[] = [];
        var keys = (all && typeof all === 'object') ? Object.keys(all) : [];
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          if (key.indexOf(AI_CM_LIVE_TAIL_PREFIX) !== 0) continue;
          if (aiCmLiveTailEntryStale(all[key] as Record<string, unknown>, now)) stale.push(key);
        }
        if (!stale.length) { debugLog('log', '[AI CM][live-tail] sweep removed=0'); return; }
        if (typeof chrome.storage.local.remove !== 'function') return;
        chrome.storage.local.remove(stale, function () {
          debugLog('log', '[AI CM][live-tail] sweep removed=' + stale.length);
        });
      } catch (e) {
        aiCmDiagWarn('background:liveTailPrune', '[AI CM][live-tail] sweep error:', e);
      }
    });
  } catch (e2) {
    aiCmDiagWarn('background:liveTailPrune', '[AI CM][live-tail] sweep error:', e2);
  }
}

// 2.4.1 (P2): sweep provider input Qwen (aiCmProviderUsage:qwen:<convId>).
// Число пишется на завершённый SSE-ход и читается при открытии чата; записи чатов,
// которые больше не открывались, чистятся по тому же TTL 24 ч. Форма — только число,
// без текста/URL, поэтому удаление старой записи ничего не ломает: строка тултипа
// просто исчезает до следующего хода.

function aiCmProviderUsagePrune() {
  try {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') return;
    chrome.storage.local.get(null, function (all: Record<string, unknown>) {
      try {
        var now = Date.now();
        var stale: string[] = [];
        var keys = (all && typeof all === 'object') ? Object.keys(all) : [];
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          if (key.indexOf(AI_CM_PROVIDER_USAGE_PREFIX) !== 0) continue;
          if (aiCmLiveTailEntryStale(all[key] as Record<string, unknown>, now)) stale.push(key);
        }
        if (!stale.length) { debugLog('log', '[AI CM][provider-input] sweep removed=0'); return; }
        if (typeof chrome.storage.local.remove !== 'function') return;
        chrome.storage.local.remove(stale, function () {
          debugLog('log', '[AI CM][provider-input] sweep removed=' + stale.length);
        });
      } catch (e) {
        aiCmDiagWarn('background:providerUsagePrune', '[AI CM][provider-input] sweep error:', e);
      }
    });
  } catch (e2) {
    aiCmDiagWarn('background:providerUsagePrune', '[AI CM][provider-input] sweep error:', e2);
  }
}

// O-22 (диагностика, только измерение): счётчик записей aiCmHistory:<host> за окно 100 мс.
// Тройной вызов svc-emit/badge-recv за 4–7 мс виден как win100ms=2/3… Код только читает
// changes/Date.now(): ни storage, ни prune, ни форма записи не меняются. Гейт тот же
// aiCmDebug, но в SW доступен только чекбокс «Подробные логи» (aiCmDebugLogs).
var aiCmHistWinDebugOn = false;
var aiCmHistWin: Record<string, { startTs: number; count: number }> = {};
try {
  if (chrome.storage && chrome.storage.local && typeof chrome.storage.local.get === 'function') {
    chrome.storage.local.get(['aiCmDebugLogs'], function (d: Record<string, unknown>) {
      aiCmHistWinDebugOn = !!(d && d.aiCmDebugLogs === true);
    });
  }
} catch (eDarkGate) { }
function aiCmHistWinCount(changes: AiCmStorageChanges, keys: string[]) {
  try {
    if (!aiCmHistWinDebugOn) return;
    var now = Date.now();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf('aiCmHistory:') !== 0) continue;
      var w = aiCmHistWin[k];
      if (!w || (now - w.startTs) > 100) { w = { startTs: now, count: 0 }; }
      w.count++;
      aiCmHistWin[k] = w;
      var nv = (changes[k]?.newValue) || {};
      debugLog('log', '[AI CM][diag] o22-hist-onchanged key=' + k + ' ts=' + now +
        ' win100ms=' + w.count + ' convId=' + (nv.convId || '(none)') +
        ' msgs=' + ((nv.messages && nv.messages.length) || 0) +
        ' updatedAt=' + (nv.updatedAt || '(нет)'));
    }
  } catch (eWinCount) { }
}

// Ленивый вызов: content.js пишет 'aiCmHistory:<host>' → storage.onChanged будит SW
// и дочищает просрочку, не дожидаясь следующего старта браузера. Реагируем только на
// запись ключа истории в local: прочие ключи и sync-область sweep не запускают.
if (chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
  chrome.storage.onChanged.addListener(function (changes: AiCmStorageChanges, areaName: string) {
    if (areaName !== 'local' || !changes) return;
    if (changes.aiCmDebugLogs) aiCmHistWinDebugOn = (changes.aiCmDebugLogs.newValue === true);
    var touched = false;
    var changedKeys = Object.keys(changes);
    for (var i = 0; i < changedKeys.length; i++) {
      if (changedKeys[i].indexOf('aiCmHistory:') === 0) { touched = true; break; }
    }
    if (changedKeys.length) aiCmHistWinCount(changes, changedKeys);
    if (touched) aiCmPruneHistory();
  });
}

// =============================================================================
// Step E.2c-A: SW-зеркало канала B (swallowSoft / aiCmDiagWarn).
//
// importScripts/import в MV3 non-module SW невозможен (см. core/background.ts:5),
// поэтому контракт канала B повторяется здесь локально, с двумя отличиями SW:
//   - ring-буфера в SW нет (нет и __aiCmPushLogRing) — «всегда в ring» неприменимо,
//     поэтому шаг (а) в SW ОТСУТСТВУЕТ, а не подменён другим логом;
//   - гейт — не aiCmDiagOn() (sessionStorage в SW недоступен), а приватный латч SW
//     aiCmHistWinDebugOn (:1017, обновляется из chrome.storage на :1052). Три источника
//     флага (DEBUG, window.__aiCmDebugLogs, chrome.storage aiCmDebugLogs) намеренно
//     НЕ сливаются — plan §3.3.
// Вне гейта — тихо, ничего не пишется; console.error не вызывается нигде.
//
// Размещение в ХВОСТЕ файла — как и в utils/debug.ts: вставка выше сдвинула бы номера
// строк catch, запинутые в tests/fixtures/catch-whitelist.json (в шаге E.2c-A этот файл
// не обновляется, а tests/catch-hygiene.test.js сверяет дерево запись-в-запись). Плюс
// не сдвигаются строки 13/14, на которые ссылается allow-list стража
// tests/no-bare-console-warn.test.js.
// =============================================================================
function swallowSoft(error: unknown, tag?: string): void {
  try {
    if (typeof debugLog !== 'function') return;   // срез-песочница без дубля debugLog
    if (!aiCmHistWinDebugOn) return;              // вне гейта SW — тихо
    debugLog('warn', '[swallow-soft][' + (tag || 'unlabeled') + ']', error);
  } catch (eSoftSw) { return undefined; }
}

// Сигнатуры swallowSoft/aiCmDiagWarn байтово пинуются tests/swallow-soft.test.js,
// поэтому типы даны отдельной overload-декларацией (esbuild её стирает в сборке).
function aiCmDiagWarn(tag: string, message?: string, detail?: any): void;
function aiCmDiagWarn(tag: string, message?: string, detail?: unknown) {
  try {
    if (typeof debugLog !== 'function') return;
    if (!aiCmHistWinDebugOn) return;
    debugLog('warn', '[AI CM][warn][' + (tag || 'unlabeled') + '] ' + message, detail);
  } catch (eWarnSw) { return undefined; }
}

// =============================================================================
// Wave 4 (TS-миграция SW): типы границы Service Worker.
//
// `chrome` в проекте объявлен как `any` (types/globals.d.ts: @types/chrome не
// подключается), поэтому типизируются только структуры, пересекающие границу SW:
// сообщения content-скриптов (types/messages.d.ts), отправитель, storage.onChanged и payload
// COUNT_TOKENS. Аннотации стоят инлайн в сигнатурах — без новых строк, чтобы не
// сдвигать номера catch/console, запинутые в tests/fixtures/*.json и в
// tests/no-bare-console-warn.test.js. Объявления — в хвосте по той же причине.
// =============================================================================
interface AiCmThresholdData {
  pct?: number;
  convId?: string | number;
}

interface AiCmStorageChange {
  oldValue?: any;
  newValue?: any;
}

type AiCmStorageChanges = Record<string, AiCmStorageChange | undefined>;

type AiCmStoragePatch = Record<string, unknown>;

interface AiCmCountTokensRun {
  text: string;
  model: string;
  debounced?: number;
}

// Поля сужены до литералов: этого достаточно для assignability к
// chrome.scripting.RegisteredContentScript (RunAt / world), не наследуя чужой тип
// (в main-сборке chrome — shim `any`, interface extends any невалиден).
interface AiCmContentScriptRegistration {
  id: string;
  matches: string[];
  js: string[];
  runAt: 'document_start' | 'document_end' | 'document_idle';
  world: 'ISOLATED' | 'MAIN';
  allFrames: boolean;
}

interface AiCmHistoryRecord {
  ts?: number;
}

// C1/C2: контракты границ SW и content вынесены в types/messages.d.ts. Импорт в хвосте —
// чтобы не сдвигать номера строк, запинутые в tests/fixtures/*.json.
import type { AiCmContentRequest, AiCmSwCountTokensResponse, AiCmSwRequest, AiCmSwResponse, AiCmSwSender } from '../types/messages';
