// ESM (Roadmap Ph2): сборка втягивает utils/platform.ts в тот же options-бандл, поэтому
// aiCmIsFirefox() остаётся в общей области видимости страницы (отдельный <script> убран).
import { aiCmIsFirefox } from '../utils/platform.ts';
// ESM (Roadmap Ph2): utils/export-text-builders.ts переведён на ES-модуль — тег <script>
// из options/options.html удалён, модуль втягивается этим import'ом в options-бандл.
import AiCmExportBuilders from '../utils/export-text-builders.ts';
// ESM (Roadmap Ph2): utils/archive-import.ts переведён на ES-модуль — тег <script>
// из options/options.html удалён, модуль втягивается этим import'ом в options-бандл
// (публичный API модуля — default-экспорт, как у export-text-builders выше).
import AiCmArchiveImport from '../utils/archive-import.ts';
// P2-3 (storage-keys): ключи хранилища — из общего каталога.
import { AI_ARCHIVE_PREFIX, AI_CM_BYOK_SESSION_KEY, AI_CM_LIVE_TAIL_PREFIX } from '../utils/storage-keys.ts';
// ESM (Roadmap Ph2): utils/perplexity-parser.ts переведён на ES-модуль — тег <script>
// из options/options.html удалён. Архив Perplexity разбирается инъекцией парсера в
// archive-import (window.parsePerplexityThread больше не публикуется).
import { parsePerplexityThread } from '../utils/perplexity-parser.ts';
// ESM (Roadmap Ph2): utils/chatgpt-conversation-parser.ts переведён на ES-модуль — тег
// <script> из options/options.html удалён. Архив ChatGPT разбирается инъекцией парсера в
// archive-import (window.ChatGPTConversationParser больше не публикуется).
import { orderChatGPTMapping, sanitizeChatGPTText } from '../utils/chatgpt-conversation-parser.ts';
// Единая точка записи chrome.storage.local: lastError (квота/сбой) не теряется.
import { aiCmStorageSet } from '../utils/storage.ts';

// ---- chrome.storage: локальные формы записей ----
// Ключи читаются динамически ('aiCmState:' + host, 'aiCmHistory:' + host), поэтому
// форма допускает дополнительные поля; ниже перечислены только те, что читает страница.
interface AiCmStateRecord {
  host?: string;
  updatedAt?: number;
  [key: string]: any;
}
interface AiCmHistoryRecord {
  host?: string;
  updatedAt?: number;
  [key: string]: any;
}
interface AiCmSourceRecord {
  label?: string;
  importedAt?: number;
  fileName?: string;
  [key: string]: any;
}
/** Промис-подобный результат chrome.storage без колбэка (легаси-моки тестов). */
interface AiCmThenable {
  then: (onFulfilled: (value: unknown) => void, onRejected: (reason: unknown) => void) => unknown;
}

console.log('AI Context Monitor: Настройки загружены');

const siteEl = document.getElementById('stat-site');
const modelEl = document.getElementById('stat-model');
const tokensEl = document.getElementById('stat-tokens');
const windowEl = document.getElementById('stat-window');
const limitEl = document.getElementById('stat-limit');
const accountEl = document.getElementById('stat-account');
const percentEl = document.getElementById('stat-percent');
const modelSelect = (document.getElementById('model-select') as HTMLSelectElement|null);
const geminiPlanSelect = (document.getElementById('gemini-plan') as HTMLSelectElement|null);
const customLimit = (document.getElementById('custom-limit') as HTMLInputElement|null);
const showWidget = (document.getElementById('show-widget') as HTMLInputElement|null);
const apiKeyInput = (document.getElementById('api-key') as HTMLInputElement|null);
const toggleApiKeyBtn = document.getElementById('toggle-api-key');
const exactCountCheckbox = (document.getElementById('exact-count') as HTMLInputElement|null);
// BYOK-sync: подсказка «ключ не найден» под чекбоксом точного подсчёта.
const exactCountWarningEl = document.getElementById('exact-count-warning');
// Firefox-сборка (AMO): BYOK выключен в SW (core/background.ts), поэтому UI не должен
// предлагать мёртвую функцию — обе секции скрываются, флаг точного подсчёта сбрасывается.
// Движок определяем по схеме URL расширения (utils/platform.ts): Chrome 148+ тоже
// выставляет глобал `browser`, поэтому typeof-проверка ложно отключала BYOK на Chrome.
var aiCmByokUiDisabled = aiCmIsFirefox();
const versionEl = document.querySelector('.version');
const exportMdBtn = (document.getElementById('export-md') as HTMLButtonElement|null);
const exportJsonBtn = (document.getElementById('export-json') as HTMLButtonElement|null);
const exportPdfBtn = (document.getElementById('export-pdf') as HTMLButtonElement|null);
const exportTxtBtn = (document.getElementById('export-txt') as HTMLButtonElement|null);
const exportHintEl = document.getElementById('export-hint');
const staleWarningEl = document.getElementById('stale-warning');
const saturationWarningEl = document.getElementById('saturation-warning');
const exportDiagBtn = document.getElementById('export-diag');
// T1 (v1.16): индикатор источника истории (архив — первый ярус / live — второй)
const sourceEl = document.getElementById('stat-source');

// Цветовая шкала СТРАНИЦЫ НАСТРОЕК (статистика «% использовано»): своя ось, 50/80.
// Кольцо на странице с v2.0.13 красится по настраиваемым порогам (zoneColor → aiCmRingBounds).
function percentColor(p) { if (p < 50) return '#22c55e'; if (p < 80) return '#eab308'; return '#ef4444'; }

// Версия из manifest (вместо захардкоженной)
try {
  var manifest = chrome.runtime.getManifest();
  if (versionEl && manifest.version) versionEl.textContent = 'v' + manifest.version;
} catch (e) { aiCmPopupDiagLine('manifest-version', { err: String(e) }); }

// v1.18 (P1): открытие privacy.html во внешней вкладке
// Страница политики конфиденциальности — самодостаточный HTML внутри расширения,
// открывается через chrome.runtime.getURL, чтобы не уводить popup-контекст.
var privacyLink = document.getElementById('privacy-link');
privacyLink && privacyLink.addEventListener('click', function (e) {
  e.preventDefault();
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL('privacy/privacy.html') });
  } catch (ePrivacy) {
    console.warn('[privacy] не удалось открыть политику конфиденциальности:', ePrivacy);
  }
});

// v1.19 (M-6): открытие руководства (docs/index.html) во внешней вкладке
// Страница руководства входит в пакет расширения (docs/ больше не исключается из ZIP),
// поэтому chrome.runtime.getURL('docs/index.html') валиден и в установленном расширении.
var helpLink = document.getElementById('help-link');
helpLink && helpLink.addEventListener('click', function (e) {
  e.preventDefault();
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL('docs/index.html') });
  } catch (eHelp) {
    console.warn('[help] не удалось открыть руководство:', eHelp);
  }
});

// Сайт-в-human-readable
var siteLabels = {
  'chatgpt': 'ChatGPT',
  'gemini': 'Gemini',
  'aistudio': 'Google AI Studio',
  'google_search': 'Google Search AI',
  'deepseek': 'DeepSeek',
  'claude': 'Claude',
  'perplexity': 'Perplexity',
  'qwen': 'Qwen'
};

// Загружаем настройки
chrome.storage.sync.get(['selectedModel', 'customLimit', 'showWidget', 'aiCmGeminiPlan'], function (
  data: { selectedModel?: string; customLimit?: number; showWidget?: boolean; aiCmGeminiPlan?: string }
) {
  if (data.selectedModel) modelSelect.value = data.selectedModel;
  // customLimit хранится числом (null — «авто»); сеттер value всё равно приводит к строке.
  if (data.customLimit) customLimit.value = String(data.customLimit);
  if (data.showWidget !== undefined) showWidget.checked = data.showWidget;
  // 2.2/фаза 5: тариф Gemini — источник accountLimit; пусто/auto = «неизвестен».
  if (geminiPlanSelect && data.aiCmGeminiPlan) geminiPlanSelect.value = data.aiCmGeminiPlan;
});

// ========== M-7: BYOK-ключ — ТОЛЬКО chrome.storage.session ==========
// Аудит фазы 3: ключ Google AI Studio лежал в chrome.storage.local открытым текстом
// (на диске). Теперь источник истины — chrome.storage.session, ключ
// 'aiCmApiKeySession': ключ живёт в памяти сессии до перезапуска браузера.
// Прежние plaintext-имена ключа в local стираются немедленно при каждом сохранении
// и при открытии настроек; псевдо-шифрование в local не применяется.
// Известные имена plaintext-ключа BYOK прежних версий (первое — имя из прежних версий).
var AI_CM_BYOK_LEGACY_KEYS = [
  'ai_cm_gemini_api_key',
  'ai_cm_api_key',
  'ai_cm_byok_key',
  'aiCmGeminiApiKey',
  'aiCmApiKey',
  'gemini_api_key'
];
var apiKeyStatusEl = document.getElementById('api-key-status');
var removeApiKeyBtn = document.getElementById('api-key-remove');

// Первое непустое значение среди известных legacy-имён ключа (иначе '').
function aiCmFirstLegacyByokKey(data) {
  for (var iLk = 0; iLk < AI_CM_BYOK_LEGACY_KEYS.length; iLk++) {
    var vLk = data ? data[AI_CM_BYOK_LEGACY_KEYS[iLk]] : null;
    if (typeof vLk === 'string' && vLk) return vLk;
  }
  return '';
}

// Стереть plaintext-ключи BYOK из chrome.storage.local — по всем известным именам.
function aiCmPurgeLegacyByokKeys() {
  try {
    if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.remove !== 'function') return;
    chrome.storage.local.remove(AI_CM_BYOK_LEGACY_KEYS);
  } catch (ePurge) { console.warn('[AI CM][catch] aiCmPurgeLegacyByokKeys:', ePurge); }
}

// ========== M-4 (фаза 3) / M-4.2: i18n — строки интерфейса из _locales ==========
// Динамические строки страницы настроек берутся из chrome.i18n.getMessage
// (ключи options_* есть в ru и en). chrome.i18n недоступен (юнит-тесты, отладочный
// контекст) → прежний русский фолбэк: внешнее поведение и тексты без расширения
// байтово прежние. $1..$9 в сообщении локали подставляются substitutions.
function aiCmI18nMessage(key: string, fallback: string, substitutions?: string[]): string {
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getMessage === 'function') {
      var message = substitutions ? chrome.i18n.getMessage(key, substitutions) : chrome.i18n.getMessage(key);
      if (message) return message;
    }
  } catch (eMessage) { aiCmPopupDiagLine('aiCmI18nMessage', { err: String(eMessage) }); }
  return fallback;
}

// Статус-строка — по фактическому наличию ключа в session.
function aiCmRenderApiKeyStatus(hasKey) {
  if (!apiKeyStatusEl) return;
  apiKeyStatusEl.textContent = hasKey
    ? aiCmI18nMessage('options_byok_status_set', 'Ключ: задан')
    : aiCmI18nMessage('options_byok_status_unset', 'Ключ: не задан');
}

// Сохранение ключа: пишем ТОЛЬКО в session; local очищается от plaintext-имён.
function aiCmSaveByokKey(value) {
  try {
    if (chrome.storage && chrome.storage.session && typeof chrome.storage.session.set === 'function') {
      var patch = {};
      patch[AI_CM_BYOK_SESSION_KEY] = value;
      chrome.storage.session.set(patch);
    }
  } catch (eSet) { console.warn('[AI CM][catch] aiCmSaveByokKey:', eSet); }
  aiCmPurgeLegacyByokKeys();
}

// ========== BYOK-sync: галочка точного подсчёта и наличие ключа ==========
// Ключ живёт в chrome.storage.session и стирается при перезапуске браузера, а флаг
// точного подсчёта — в chrome.storage.local и перезапуск переживает. Без ключа расчёт
// молча уходит в эвристику, поэтому галочка обязана это отражать: снимаем её, пишем
// false в local и показываем подсказку под чекбоксом.
// null == «наличие ключа неизвестно» (нет chrome.storage.session в моках/отладке):
// тогда ничего не трогаем и оставляем прежнее поведение.
var aiCmByokHasKeyState = null;

function aiCmRenderExactCountWarning(show) {
  if (!exactCountWarningEl) return;
  exactCountWarningEl.textContent = show
    ? aiCmI18nMessage(
      'options_exact_count_nokey',
      'Ключ API не найден. Введите ключ заново, чтобы включить точный подсчёт'
    )
    : '';
}

// Вызывается по факту наличия ключа (true/false). Только два этих значения меняют
// состояние: «неизвестно» (null) не трогает ни флаг, ни текст подсказки.
// Без ключа включённая галочка гасится здесь же — единственная точка записи false.
function aiCmSyncExactCountWithByok(hasKey) {
  if (hasKey !== true && hasKey !== false) return;
  aiCmByokHasKeyState = hasKey;
  if (hasKey || !exactCountCheckbox || !exactCountCheckbox.checked) {
    aiCmRenderExactCountWarning(false);
    return;
  }
  exactCountCheckbox.checked = false;
  aiCmRenderExactCountWarning(true);
  try {
    aiCmStorageSet({ ai_cm_exact_token_count: false });
  } catch (eSync) { console.warn('[AI CM][catch] aiCmSyncExactCountWithByok:', eSync); }
}

// Легаси-моки chrome.storage отдают промис там, где нативный Chrome с колбэком
// возвращает void: форма результата неизвестна, поэтому проверяем утиную типизацию.
/**
 * @param {unknown} value
 * @returns {value is AiCmThenable}
 */
function aiCmIsThenable(value: unknown): value is AiCmThenable {
  return !!value && typeof ((value as { then?: unknown })).then === 'function';
}

// Загрузка ключа: поле и статус — по факту session. Plaintext прежних версий в
// local — переходный фолбэк: переносим в session и стираем с диска (ключ не теряем).
function aiCmLoadByokKey() {
  try {
    if (!chrome.storage || !chrome.storage.session || typeof chrome.storage.session.get !== 'function') {
      aiCmRenderApiKeyStatus(false);
      return;
    }
    var handled = false;
    function onSession(data) {
      if (handled) return;
      handled = true;
      var key = data ? data[AI_CM_BYOK_SESSION_KEY] : '';
      if (typeof key === 'string' && key) {
        if (apiKeyInput) apiKeyInput.value = key;
        aiCmRenderApiKeyStatus(true);
        aiCmSyncExactCountWithByok(true);
        return;
      }
      aiCmRenderApiKeyStatus(false);
      // Ключа в session нет — точный подсчёт недоступен, галочку снимаем до миграции.
      aiCmSyncExactCountWithByok(false);
      try {
        chrome.storage.local.get(AI_CM_BYOK_LEGACY_KEYS, function (dl) {
          var legacy = aiCmFirstLegacyByokKey(dl);
          if (!legacy) return;
          aiCmSaveByokKey(legacy);
          if (apiKeyInput) apiKeyInput.value = legacy;
          aiCmRenderApiKeyStatus(true);
          aiCmSyncExactCountWithByok(true);
          console.log('[AI CM][byok] migrated plaintext→session');
        });
      } catch (eLeg) { aiCmPopupDiagLine('aiCmLoadByokKey', { err: String(eLeg) }); }
    }
    // Chrome отдаёт промис, если колбэк не передан; колбэк-форма — для прежних моков.
    var maybePromise: unknown = chrome.storage.session.get([AI_CM_BYOK_SESSION_KEY], onSession);
    if (aiCmIsThenable(maybePromise)) {
      maybePromise.then(onSession, function () {
        if (!handled) {
          handled = true;
          aiCmRenderApiKeyStatus(false);
          aiCmSyncExactCountWithByok(false);
        }
      });
    }
  } catch (eLoad) { aiCmRenderApiKeyStatus(false); }
}

// BYOK: флаг точного подсчёта остаётся в chrome.storage.local (ключ — в session, M-7).
chrome.storage.local.get(['ai_cm_exact_token_count'], function (data) {
  if (aiCmByokUiDisabled) {
    // Firefox: секции API-ключа и точного подсчёта недостижимы в SW — прячем их из UI
    // и гасим флаг, чтобы старый профиль не оставлял включённую мёртвую галочку.
    // .section в options.css задаёт только margin, но style.display страхует от тем.
    [apiKeyInput, exactCountCheckbox].forEach(function (el) {
      var section = (el && el.closest ? el.closest('.section') : null) as HTMLElement | null;
      if (section) { section.hidden = true; section.style.display = 'none'; }
    });
    if (data.ai_cm_exact_token_count) aiCmStorageSet({ ai_cm_exact_token_count: false });
    return;
  }
  if (data.ai_cm_exact_token_count === undefined) return;
  exactCountCheckbox.checked = !!data.ai_cm_exact_token_count;
  // Запрос session мог ответить раньше local: без ключа галочка снимается повторно,
  // иначе прочитанный из local true снова включил бы «точный» счёт без ключа.
  if (aiCmByokHasKeyState === false) aiCmSyncExactCountWithByok(false);
});
if (!aiCmByokUiDisabled) aiCmLoadByokKey();

modelSelect && modelSelect.addEventListener('change', function () {
  chrome.storage.sync.set({ selectedModel: modelSelect.value });
});

// 2.2/фаза 5: тариф Gemini (storage.sync). content слушает изменение и пересчитывает
// лимит аккаунта/процент без F5. 'auto' пишем как пустую строку — «неизвестен».
geminiPlanSelect && geminiPlanSelect.addEventListener('change', function () {
  var plan = geminiPlanSelect.value === 'auto' ? '' : geminiPlanSelect.value;
  chrome.storage.sync.set({ aiCmGeminiPlan: plan });
});

// H20: дебаунс поля «Лимит контекста» (~500мс) до записи в chrome.storage.sync.
// Иначе каждый keystroke уходит отдельной записью, и промежуточное «5» на миг
// становится лимитом 5% от Авто-порога (6 400) → ложное уведомление
// «Заполнение 400.4%» (25 624 / 6 400). Пустое поле → null (тоже по дебаунсу).
// Кнопка «Авто» (reset-limit) и change с пустым полем пишут МГНОВЕННО и гасят таймер.
var CUSTOM_LIMIT_DEBOUNCE_MS = 500;
var customLimitWriteTimer = null;

function aiCmCancelCustomLimitWrite() {
  if (customLimitWriteTimer !== null) {
    clearTimeout(customLimitWriteTimer);
    customLimitWriteTimer = null;
  }
}

customLimit && customLimit.addEventListener('input', function () {
  aiCmCancelCustomLimitWrite();
  customLimitWriteTimer = setTimeout(function () {
    customLimitWriteTimer = null;
    var value = customLimit.value ? parseInt(customLimit.value) : null;
    chrome.storage.sync.set({ customLimit: value });
  }, CUSTOM_LIMIT_DEBOUNCE_MS);
});

customLimit && customLimit.addEventListener('change', function () {
  if (!customLimit.value) {
    aiCmCancelCustomLimitWrite(); // H20: пустое поле — мгновенный null, без дебаунса
    customLimit.placeholder = aiCmI18nMessage('options_limit_placeholder', 'Авто');
    chrome.storage.sync.set({ customLimit: null });
  }
});

showWidget && showWidget.addEventListener('change', function () {
  chrome.storage.sync.set({ showWidget: showWidget.checked });
});

// v31: чекбокс «Подробные логи» (aiCmDebugLogs в chrome.storage.local, по умолчанию ВЫКЛ)
const debugLogsCheckbox = (document.getElementById('debugLogs') as HTMLInputElement|null);
chrome.storage.local.get(['aiCmDebugLogs'], function (data) {
  if (debugLogsCheckbox) debugLogsCheckbox.checked = data.aiCmDebugLogs === true;
});
debugLogsCheckbox && debugLogsCheckbox.addEventListener('change', function () {
  aiCmStorageSet({ aiCmDebugLogs: debugLogsCheckbox.checked });
});

// O-7: чекбокс «Включать reasoning и инъекции соседних расширений (DeepSeek++, Better DeepSeek)
// в экспорт» (aiCmIncludeHiddenInExport в chrome.storage.local, по умолчанию ВЫКЛ = текущее
// поведение экспорта: санация O-20 активна, инъекции соседей O-40/O-42 сняты, hidden-блоки не
// включаются). ON — сырой режим: настройку читает контент-скрипт (единственная точка выхода
// экспорта), а печатная форма получает уже готовые сообщения — отдельного чтения настройки в
// print/print.ts не требуется.
const includeHiddenCheckbox = (document.getElementById('aiCmIncludeHiddenInExport') as HTMLInputElement|null);
chrome.storage.local.get(['aiCmIncludeHiddenInExport'], function (data) {
  if (includeHiddenCheckbox) includeHiddenCheckbox.checked = !!(data && data.aiCmIncludeHiddenInExport === true);
});
includeHiddenCheckbox && includeHiddenCheckbox.addEventListener('change', function () {
  aiCmStorageSet({ aiCmIncludeHiddenInExport: includeHiddenCheckbox.checked });
});
// Синхронизация UI с внешними изменениями (второе окно настроек)
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName !== 'local') return;
    if (changes.aiCmIncludeHiddenInExport && includeHiddenCheckbox) {
      includeHiddenCheckbox.checked = changes.aiCmIncludeHiddenInExport.newValue === true;
    }
  });
} catch (eHiddenSync) { aiCmPopupDiagLine('hidden-sync', { err: String(eHiddenSync) }); }

// BUG-25 follow-up: opt-out локального журнала live-tail Qwen (по умолчанию ВКЛ).
// Ключ aiCmLiveTailEnabled читает core/content-archive.ts; при выключении
// удаляем все накопленные записи aiCmLiveTail:*.
const liveTailCheckbox = (document.getElementById('aiCmLiveTail') as HTMLInputElement|null);
function aiCmLiveTailRemoveAll() {
  try {
    chrome.storage.local.get(null, function (all) {
      try {
        var keys = Object.keys(all || {}).filter(function (k) { return k.indexOf(AI_CM_LIVE_TAIL_PREFIX) === 0; });
        if (keys.length) chrome.storage.local.remove(keys);
      } catch (eKeys) { aiCmPopupDiagLine('live-tail-clear', { err: String(eKeys) }); }
    });
  } catch (eClear) { aiCmPopupDiagLine('live-tail-clear', { err: String(eClear) }); }
}
chrome.storage.local.get(['aiCmLiveTailEnabled'], function (data) {
  if (liveTailCheckbox) liveTailCheckbox.checked = !(data && data.aiCmLiveTailEnabled === false);
});
liveTailCheckbox && liveTailCheckbox.addEventListener('change', function () {
  aiCmStorageSet({ aiCmLiveTailEnabled: liveTailCheckbox.checked });
  if (!liveTailCheckbox.checked) aiCmLiveTailRemoveAll();
});
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName !== 'local') return;
    if (changes.aiCmLiveTailEnabled && liveTailCheckbox) {
      liveTailCheckbox.checked = changes.aiCmLiveTailEnabled.newValue !== false;
      if (liveTailCheckbox.checked === false) aiCmLiveTailRemoveAll();
    }
  });
} catch (eLiveTailSync) { aiCmPopupDiagLine('live-tail-sync', { err: String(eLiveTailSync) }); }

// Фаза B: проактивные пороги (aiCmProactive / aiCmProactiveNotify, chrome.storage.local).
// Дефолты: aiCmProactive = ON, aiCmProactiveNotify = OFF.
const proactiveCheckbox = (document.getElementById('aiCmProactive') as HTMLInputElement|null);
const proactiveNotifyCheckbox = (document.getElementById('aiCmProactiveNotify') as HTMLInputElement|null);
chrome.storage.local.get(['aiCmProactive', 'aiCmProactiveNotify'], function (data) {
  if (proactiveCheckbox) proactiveCheckbox.checked = !(data && data.aiCmProactive === false);
  if (proactiveNotifyCheckbox) proactiveNotifyCheckbox.checked = !!(data && data.aiCmProactiveNotify === true);
});
proactiveCheckbox && proactiveCheckbox.addEventListener('change', function () {
  aiCmStorageSet({ aiCmProactive: proactiveCheckbox.checked });
});
proactiveNotifyCheckbox && proactiveNotifyCheckbox.addEventListener('change', function () {
  aiCmStorageSet({ aiCmProactiveNotify: proactiveNotifyCheckbox.checked });
});
// Синхронизация UI с внешними изменениями (в т.ч. между попапами)
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName !== 'local') return;
    if (changes.aiCmProactive && proactiveCheckbox) {
      proactiveCheckbox.checked = changes.aiCmProactive.newValue !== false;
    }
    if (changes.aiCmProactiveNotify && proactiveNotifyCheckbox) {
      proactiveNotifyCheckbox.checked = changes.aiCmProactiveNotify.newValue === true;
    }
  });
} catch (e) { aiCmPopupDiagLine('proactive-changed', { err: String(e) }); }

// ========== S2: НАСТРАИВАЕМЫЕ ПРОАКТИВНЫЕ ПОРОГИ ==========
// 'aiCmProactiveThresholds' = [low, medium, high] (1–100, строго возрастают) —
// chrome.storage.local. Дефолт [70,85,95]. При битом вводе/сохранённом значении —
// фолбэк на дефолт и лог в консоль.
const thrLowInput = (document.getElementById('aiCmProactiveLow') as HTMLInputElement|null);
const thrMedInput = (document.getElementById('aiCmProactiveMedium') as HTMLInputElement|null);
const thrHighInput = (document.getElementById('aiCmProactiveHigh') as HTMLInputElement|null);
const PROACTIVE_THRESHOLDS_DEFAULT = [70, 85, 95];

// Валидация: три числа 1–100, строго возрастают (low < medium < high).
// Возвращает нормализованный массив чисел или null (битый ввод).
function validProactiveThresholds(arr) {
  try {
    if (!Array.isArray(arr) || arr.length < 3) return null;
    var out = [];
    for (var i = 0; i < 3; i++) {
      var n = parseInt(arr[i], 10);
      if (isNaN(n) || n < 1 || n > 100) return null;
      out.push(n);
    }
    if (!(out[0] < out[1] && out[1] < out[2])) return null;
    return out;
  } catch (e) { return null; }
}
function readProactiveThresholdInputs() {
  return [
    thrLowInput ? thrLowInput.value : undefined,
    thrMedInput ? thrMedInput.value : undefined,
    thrHighInput ? thrHighInput.value : undefined
  ];
}
function fillProactiveThresholdInputs(arr) {
  if (!arr || arr.length < 3) return;
  if (thrLowInput) thrLowInput.value = arr[0];
  if (thrMedInput) thrMedInput.value = arr[1];
  if (thrHighInput) thrHighInput.value = arr[2];
}
function applyProactiveThresholdInputs() {
  try {
    var raw = readProactiveThresholdInputs();
    var t = validProactiveThresholds(raw);
    if (!t) {
      console.warn('[AI CM][thresholds] битый ввод порогов → фолбэк [70,85,95]', raw);
      t = PROACTIVE_THRESHOLDS_DEFAULT;
    }
    fillProactiveThresholdInputs(t);
    aiCmStorageSet({ aiCmProactiveThresholds: t });
  } catch (eP) { aiCmPopupDiagLine('applyProactiveThresholdInputs', { err: String(eP) }); }
}

// Загрузка сохранённых порогов; битое сохранённое значение — дефолт в поля + лог.
try {
  chrome.storage.local.get(['aiCmProactiveThresholds'], function (data) {
    try {
      var hasStored = data && data.aiCmProactiveThresholds !== undefined;
      var t = validProactiveThresholds(hasStored ? data.aiCmProactiveThresholds : null);
      if (hasStored && !t) {
        console.warn('[AI CM][thresholds] битые сохранённые aiCmProactiveThresholds → дефолт [70,85,95]', data.aiCmProactiveThresholds);
      }
      fillProactiveThresholdInputs(t || PROACTIVE_THRESHOLDS_DEFAULT);
    } catch (eInit) { aiCmPopupDiagLine('thresholds-init', { err: String(eInit) }); }
  });
} catch (eLoad) { aiCmPopupDiagLine('thresholds-load', { err: String(eLoad) }); }
// 'change' (blur/Enter/спиннер) — как у поля автоэкспорта
[thrLowInput, thrMedInput, thrHighInput].forEach(function (el) {
  if (!el) return;
  el.addEventListener('change', applyProactiveThresholdInputs);
  el.addEventListener('blur', applyProactiveThresholdInputs);
});
// Внешний апдейт порогов (другое окно options) — только если поле не в фокусе
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName === 'local' && changes.aiCmProactiveThresholds) {
      var t2 = validProactiveThresholds(changes.aiCmProactiveThresholds.newValue);
      if (!t2) return; // битое внешнее значение игнорируем — остаются текущие поля
      if (document.activeElement === thrLowInput || document.activeElement === thrMedInput || document.activeElement === thrHighInput) return;
      fillProactiveThresholdInputs(t2);
    }
  });
} catch (e) { aiCmPopupDiagLine('thresholds-changed', { err: String(e) }); }

// BYOK (M-7): сохранение API-ключа — ТОЛЬКО chrome.storage.session ('aiCmApiKeySession').
// chrome.storage.local.set с ключом не вызывается никогда; прежние plaintext-имена
// в local удаляются немедленно (см. aiCmSaveByokKey).
apiKeyInput && apiKeyInput.addEventListener('input', function () {
  aiCmSaveByokKey(apiKeyInput.value);
  aiCmRenderApiKeyStatus(!!apiKeyInput.value);
  // Очищенное поле = ключа нет: галочка точного подсчёта снимается сразу (BYOK-sync).
  aiCmSyncExactCountWithByok(!!apiKeyInput.value);
});

// BYOK (M-7): «Убрать ключ» — очищает ключ из памяти сессии (и поле ввода).
removeApiKeyBtn && removeApiKeyBtn.addEventListener('click', function () {
  try {
    if (chrome.storage && chrome.storage.session && typeof chrome.storage.session.remove === 'function') {
      chrome.storage.session.remove([AI_CM_BYOK_SESSION_KEY]);
    }
  } catch (eRm) { console.warn('[AI CM][catch] removeApiKey:', eRm); }
  aiCmPurgeLegacyByokKeys();
  if (apiKeyInput) apiKeyInput.value = '';
  aiCmRenderApiKeyStatus(false);
  // Ключ удалён — точный подсчёт недоступен: снимаем галочку и предупреждаем (BYOK-sync).
  aiCmSyncExactCountWithByok(false);
});

// BYOK: показать/скрыть ключ
toggleApiKeyBtn && toggleApiKeyBtn.addEventListener('click', function () {
  if (apiKeyInput.type === 'password') {
    apiKeyInput.type = 'text';
    toggleApiKeyBtn.textContent = '\uD83D\uDE48';
  } else {
    apiKeyInput.type = 'password';
    toggleApiKeyBtn.textContent = '\uD83D\uDC41';
  }
  toggleApiKeyBtn.setAttribute('aria-pressed', String(apiKeyInput.type === 'text'));
});

// BYOK: сохранение флага точного подсчёта
exactCountCheckbox && exactCountCheckbox.addEventListener('change', function () {
  aiCmStorageSet({ ai_cm_exact_token_count: exactCountCheckbox.checked });
  // Без ключа флаг бесполезен (расчёт всё равно эвристический): включить галочку нельзя,
  // она сразу гаснет с подсказкой. Наличие ключа неизвестно — поведение прежнее.
  if (aiCmByokHasKeyState === false && exactCountCheckbox.checked) {
    aiCmSyncExactCountWithByok(false);
  } else {
    aiCmRenderExactCountWarning(false);
  }
});

// ========== v1.8: АВТОЭКСПОРТ ПРИ ПОРОГЕ (настройки) ==========
// aiCmAutoExport (bool, по умолчанию ВЫКЛ), aiCmAutoExportPct (1–100, по умолчанию 90),
// aiCmAutoExportFmt ('txt'|'md'|'json', по умолчанию 'txt') — всё в chrome.storage.local.
// v1.18: фича общая для Gemini и Google Search AI (подпись секции), формат — общий селектор.
const autoExportCheckbox = (document.getElementById('aiCmAutoExport') as HTMLInputElement|null);
const autoExportPctInput = (document.getElementById('aiCmAutoExportPct') as HTMLInputElement|null);
const autoExportFmtSelect = (document.getElementById('aiCmAutoExportFmt') as HTMLSelectElement|null);

// v1.18: 'txt' | 'md' | 'json' — битое/чужое значение → 'txt' (прежнее поведение 1:1)
function normalizeAutoExportFmt(v) {
  return (v === 'md' || v === 'json') ? v : 'txt';
}

function clampAutoExportPct(v) {
  var n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (n < 1) n = 1;   // v65: порог автоэкспорта разрешён 1–100 (было 50–99)
  if (n > 100) n = 100;
  return n;
}

// v1.19.2 (M-13a): ЕДИНСТВЕННАЯ форма записи настроек автоэкспорта — ПОЛНЫЙ объект
// {enabled, pct, fmt} из текущих значений формы. Частичная запись запрещена: сохранение
// одного порога теряло флаг enabled в storage (13.09 17:33 — галка нарисована включённой,
// а content.js читал enabled=false и молчал), после чего автоэкспорт не стрелял вовсе.
var AI_CM_AUTO_EXPORT_PCT_DEFAULT = 90;

function aiCmAutoExportWriteFull() {
  try {
    var pctFull = clampAutoExportPct(autoExportPctInput.value);
    pctFull = (pctFull === null) ? AI_CM_AUTO_EXPORT_PCT_DEFAULT : pctFull;
    autoExportPctInput.value = String(pctFull);
    aiCmStorageSet({
      aiCmAutoExport: autoExportCheckbox.checked === true,
      aiCmAutoExportPct: pctFull,
      aiCmAutoExportFmt: normalizeAutoExportFmt(autoExportFmtSelect.value)
    });
  } catch (eFull) { aiCmPopupDiagLine('aiCmAutoExportWriteFull', { err: String(eFull) }); }
}

// v1.19.2 (M-13b): инициализация формы — СТРОГО из chrome.storage (без дефолтов, расходящихся
// с хранилищем). Если ключа/валидного значения в storage нет, нормализованное значение сразу
// фиксируется полным объектом — форма и хранилище не расходятся ни в одном поле.
try {
  chrome.storage.local.get(['aiCmAutoExport', 'aiCmAutoExportPct', 'aiCmAutoExportFmt'], function (data) {
    try {
      data = data || {};
      if (autoExportCheckbox) autoExportCheckbox.checked = data.aiCmAutoExport === true;
      var pctInit = clampAutoExportPct(data.aiCmAutoExportPct);
      if (autoExportPctInput) autoExportPctInput.value = String((pctInit === null) ? AI_CM_AUTO_EXPORT_PCT_DEFAULT : pctInit);
      if (autoExportFmtSelect) autoExportFmtSelect.value = normalizeAutoExportFmt(data.aiCmAutoExportFmt);
      var needsNormalize = (typeof data.aiCmAutoExport !== 'boolean') ||
        (pctInit === null) ||
        (normalizeAutoExportFmt(data.aiCmAutoExportFmt) !== data.aiCmAutoExportFmt);
      if (needsNormalize) aiCmAutoExportWriteFull();
    } catch (eInit) { aiCmPopupDiagLine('autoexport-init', { err: String(eInit) }); }
  });
} catch (eLoad) { aiCmPopupDiagLine('autoexport-load', { err: String(eLoad) }); }

// v1.19.2 (M-13a): любой из трёх контролов пишет ПОЛНЫЙ объект — enabled не теряется
autoExportCheckbox && autoExportCheckbox.addEventListener('change', aiCmAutoExportWriteFull);
// 'change' срабатывает и при ручном вводе (blur/Enter), и при кликах по стрелкам спиннера
autoExportPctInput && autoExportPctInput.addEventListener('change', aiCmAutoExportWriteFull);
autoExportPctInput && autoExportPctInput.addEventListener('blur', aiCmAutoExportWriteFull);
autoExportFmtSelect && autoExportFmtSelect.addEventListener('change', aiCmAutoExportWriteFull);

// v31: синхронизация чекбокса «Подробные логи» при внешнем изменении ключа
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName === 'local' && changes.aiCmDebugLogs) {
      debugLogsCheckbox.checked = changes.aiCmDebugLogs.newValue === true;
    }
    // v1.8: внешний апдейт порога — пишем в поле ТОЛЬКО если оно не в фокусе
    if (areaName === 'local' && changes.aiCmAutoExportPct && autoExportPctInput &&
        document.activeElement !== autoExportPctInput) {
      var pct = clampAutoExportPct(changes.aiCmAutoExportPct.newValue);
      autoExportPctInput.value = String((pct === null) ? 90 : pct);
    }
  });
} catch (e) { aiCmPopupDiagLine('autoexport-changed', { err: String(e) }); }

document.getElementById('reset-limit') && document.getElementById('reset-limit').addEventListener('click', function () {
  aiCmCancelCustomLimitWrite(); // H20: гасим висящий дебаунс — сброс мгновенный
  customLimit.value = '';
  customLimit.placeholder = aiCmI18nMessage('options_limit_placeholder', 'Авто');
  chrome.storage.sync.set({ customLimit: null });
});

// H8: чистая функция-предикат «на странице реального диалога». Несмотря на имя,
// isChatHome() возвращает true, когда открыт именно диалог (разговор), и false на
// home-страницах (диалога нет) и для неизвестных хостов. Это гейт для
// stale-предупреждения ниже: на home DOM-эвристика content.js ложно взводит stale.
var chatDialogPathBySite = {
  'chatgpt': /\/(c|g|share)\//,
  'gemini': /\/app\//,
  'claude': /\/chat\//,
  'perplexity': /\/(search|follow)\//,
  'deepseek': /\/a\//
};

function detectChatSite(hostname) {
  if (!hostname) return null;
  var host = String(hostname).toLowerCase();
  if (host.indexOf('chatgpt.com') !== -1) return 'chatgpt';
  if (host.indexOf('gemini.google.com') !== -1) return 'gemini';
  if (host.indexOf('claude.ai') !== -1) return 'claude';
  if (host.indexOf('perplexity.ai') !== -1) return 'perplexity';
  if (host.indexOf('chat.deepseek.com') !== -1) return 'deepseek';
  return null;
}

/**
 * BUG-11: поддерживаемый ли хост (все 8 площадок). В отличие от detectChatSite
 * покрывает AI Studio, GSA и Qwen; isChatHome остаётся на прежнем узком списке.
 * @param {string} hostname hostname вкладки
 * @returns {string|null} site key или null
 */
function detectSupportedSite(hostname) {
  if (!hostname) return null;
  var host = String(hostname).toLowerCase();
  if (host.indexOf('aistudio.google.com') !== -1) return 'aistudio';
  if (host.indexOf('gemini.google.com') !== -1) return 'gemini';
  if (host.indexOf('chatgpt.com') !== -1) return 'chatgpt';
  if (host.indexOf('claude.ai') !== -1) return 'claude';
  if (host.indexOf('perplexity.ai') !== -1) return 'perplexity';
  if (host.indexOf('chat.deepseek.com') !== -1) return 'deepseek';
  if (host.indexOf('chat.qwen.ai') !== -1) return 'qwen';
  if (host === 'google.com' || host === 'www.google.com') return 'google_search';
  return null;
}

/**
 * BUG-11: на живом поддерживаемом сайте без данных показываем «Нет данных»,
 * а не «Откройте поддерживаемый сайт» (этот текст — только для чужих вкладок).
 * @param {string} hostname hostname активной вкладки
 * @returns {string} текст состояния
 */
function noDataMessageForHost(hostname) {
  return detectSupportedSite(hostname)
    ? aiCmI18nMessage('options_no_data', 'Нет данных')
    : aiCmI18nMessage('options_open_supported_site', 'Откройте поддерживаемый сайт');
}

function isChatHome(hostname, pathname) {
  var site = detectChatSite(hostname);
  if (!site) return false; // неизвестный хост → false (поведение как прежде)
  return chatDialogPathBySite[site].test(String(pathname || ''));
}

/**
 * 2.2/фаза 5: лимит аккаунта — отдельный факт от порога показа.
 * null — «неизвестен» (тариф не определён), undefined — старый снимок → «—».
 * @param {number|null|undefined} value лимит аккаунта
 * @returns {string} текст для попапа
 */
function formatAccountLimit(value) {
  if (typeof value === 'number' && isFinite(value) && value > 0) return value.toLocaleString();
  if (value === null) return aiCmI18nMessage('options_account_unknown', 'неизвестен');
  return '—';
}

function updateStatsFromState(state, tabHost, tabPath, fromCache?) {
  siteEl.textContent = siteLabels[state.site] || state.site || '—';
  modelEl.textContent = state.model || '—';
  // BUG-11: 0 токенов — это отсутствие данных, а не «0%» (лёгкий/пустой тред).
  var hasTokens = (typeof state.tokens === 'number') && isFinite(state.tokens) && state.tokens > 0;
  tokensEl.textContent = hasTokens ? state.tokens.toLocaleString() : '—';
  // 2.2/фаза 5: окно модели и лимит аккаунта — разными строками, порог показа — отдельно.
  if (windowEl) windowEl.textContent = (typeof state.windowLimit === 'number' && state.windowLimit > 0) ? state.windowLimit.toLocaleString() : '—';
  limitEl.textContent = (typeof state.limit === 'number') ? state.limit.toLocaleString() : '—';
  if (accountEl) accountEl.textContent = formatAccountLimit(state.accountLimit);
  var p = state.percent || 0;
  percentEl.textContent = hasTokens ? (p + '%') : '—';
  percentEl.style.color = hasTokens ? percentColor(p) : '#8888aa';
  // BUG-11: у Perplexity в UI есть квота поиска — она не про заполнение контекста.
  var quotaHint = (state.site === 'perplexity')
    ? aiCmI18nMessage('options_context_not_quota', 'Лимит контекста модели. Квота поиска Perplexity — не заполнение контекста.')
    : '';
  if (limitEl) limitEl.title = quotaHint;
  if (percentEl) percentEl.title = quotaHint;
  // T1 (v1.16): источник истории — архив (первый ярус) или live (второй)
  // M-4.3: показанный из кэша прошлой беседы снапшот не выдаётся за live — метка
  // источника подменяется честной («кэш (прошлая беседа)»); у свежего снапшота
  // остаётся его собственная sourceLabel.
  if (sourceEl) {
    sourceEl.textContent = fromCache
      ? aiCmI18nMessage('options_source_cache', 'кэш (прошлая беседа)')
      : (state.sourceLabel || '—');
  }
  updateStaleWarning(state, tabHost, tabPath);
}

function updateStaleWarning(state, tabHost, tabPath) {
  // BIG-02: платформа сообщила «контекст заполнен» — отдельное предупреждение,
  // не подменяет stale-предупреждение и не сбрасывает число.
  if (saturationWarningEl) {
    var showSaturated = !!(state && state.saturated === true && isChatHome(tabHost, tabPath));
    saturationWarningEl.textContent = showSaturated
      ? aiCmI18nMessage('options_context_saturated', 'Платформа сообщает: контекст заполнен. Начните новый чат.')
      : '';
    saturationWarningEl.style.display = showSaturated ? 'block' : 'none';
  }
  if (!staleWarningEl) return;
  // H8: stale липнет на home-страницах (диалог не открыт → baseSeen=false, но
  // DOM-эвристика >0). Предупреждение показываем ТОЛЬКО когда открыт реальный
  // диалог; на home и неизвестных хостах (isChatHome() === false) — display:none.
  var showStale = !!(state && state.stale === true && isChatHome(tabHost, tabPath));
  if (showStale) {
    // M-4.2: фолбэк-название сайта и текст предупреждения — ключи options_*
    var siteLabel = siteLabels[state.site] || state.site || aiCmI18nMessage('options_stale_site_fallback', 'сайтом');
    staleWarningEl.textContent = aiCmI18nMessage('options_stale_warning', 'Интеграция с ' + siteLabel + ' могла устареть: сайт не отдаёт данные диалога. Проверьте обновление расширения.', [siteLabel]);
    staleWarningEl.style.display = 'block';
  } else {
    staleWarningEl.style.display = 'none';
    staleWarningEl.textContent = '';
  }
}

// O-35 (ДИАГНОСТИКА, только измерение): печать строки попапа под гейтом aiCmDebug.
// Канон utils/debug.ts:aiCmDiagLine, если он подключён (в options.html debug.js нет —
// та же семантика гейта реализована локально, ровно как в utils/export-text-builders.js:144).
// Гейт выключен → ни одной строки; на показатели попапа функция не влияет.
function aiCmPopupDiagLine(tag, fields) {
  try {
    if (typeof aiCmDiagLine === 'function') return aiCmDiagLine(tag, fields);
    var on = false;
    try { on = !!(typeof sessionStorage !== 'undefined' && sessionStorage && sessionStorage.getItem('aiCmDebug') === '1'); } catch (eSess) { on = false; }
    if (!on) { try { on = window.__aiCmDebugLogs === true; } catch (eWin) { return false; } }
    if (!on) return false;
    var parts = [];
    var f = fields || {};
    for (var k in f) {
      if (!Object.prototype.hasOwnProperty.call(f, k)) continue;
      var v = f[k];
      parts.push(k + '=' + ((v === undefined || v === null) ? '-' : String(v)));
    }
    console.log('[AI CM][diag] ' + tag + ' ' + parts.join(' '));
    return true;
  } catch (eDiag) { return false; }
}

function showNoData(message) {
  // O-35 (ДИАГНОСТИКА, только измерение): qwen-badge — попап показал «нет данных»
  // (снимок aiCmState удалён сбросом O-14 либо для вкладки данных нет). Вывод прежний.
  try {
    aiCmPopupDiagLine('qwen-badge', {
      ts: Date.now(), event: 'showNoData', reason: String(message || '-'),
      url: String((typeof location !== 'undefined' && location && location.href) || '')
    });
  } catch (eQnd) { aiCmPopupDiagLine('showNoData', { err: String(eQnd) }); }
  siteEl.textContent = message || aiCmI18nMessage('options_no_data', 'Нет данных');
  modelEl.textContent = '—';
  tokensEl.textContent = '—';
  if (windowEl) windowEl.textContent = '—';
  limitEl.textContent = '—';
  if (accountEl) accountEl.textContent = '—';
  percentEl.textContent = '—';
  percentEl.style.color = '#8888aa';
  if (limitEl) limitEl.title = '';
  if (percentEl) percentEl.title = '';
  if (saturationWarningEl) {
    saturationWarningEl.textContent = '';
    saturationWarningEl.style.display = 'none';
  }
}

// v31: пометка времени для кэша «данные от HH:MM»
function formatTime(ts) {
  try {
    var d = new Date(ts);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  } catch (e) { return '??:??'; }
}

// v31: последний показанный снапшот своего хоста — используется, если свежих данных нет
var cachedState = null;

// Загружаем статистику при открытии — через chrome.storage.local (aiCmState + aiCmState:<host>)
function loadStats() {
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab) {
        showNoData(aiCmI18nMessage('options_no_active_tab', 'Нет активной вкладки'));
        return;
      }
      if (!tab.url) {
        // BUG-11/T2: вне host_permissions Chrome не отдаёт url — это чужой хост,
        // а не «нет активной вкладки».
        showNoData(aiCmI18nMessage('options_open_supported_site', 'Откройте поддерживаемый сайт'));
        return;
      }

      // chrome:// и chrome-extension:// — сразу нет
      if (tab.url.indexOf('chrome://') === 0 || tab.url.indexOf('chrome-extension://') === 0) {
        showNoData(aiCmI18nMessage('options_open_supported_site', 'Откройте поддерживаемый сайт'));
        return;
      }

      var tabHost = '';
      var tabPath = '';
      try {
        var activeTabUrl = new URL(tab.url);
        tabHost = activeTabUrl.hostname;
        tabPath = activeTabUrl.pathname;
      } catch (e) { aiCmPopupDiagLine('loadStats-tab-url', { err: String(e) }); }

      // v31: per-host ключ приоритетен; глобальный — только если он про этот же хост
      chrome.storage.local.get(['aiCmState', 'aiCmState:' + tabHost], function (data) {
        var globalState: AiCmStateRecord | null = data.aiCmState ? (data.aiCmState as AiCmStateRecord) : null;
        var state = (data['aiCmState:' + tabHost] || null as AiCmStateRecord|null);
        if (!state && globalState && globalState.host === tabHost) {
          state = globalState;
        }
        if (state) {
          cachedState = state;
          updateStatsFromState(state, tabHost, tabPath);
          // v2.0.34: state несёт netBaseMsgs — пересчитать доступность экспорта сразу,
          // не дожидаясь aiCmHistory (сетевой снимок уже есть).
          updateExportButtons();
        } else if (cachedState && cachedState.host === tabHost) {
          // v31: свежих данных нет — НЕ сбрасываем экран, показываем последний кэш своего хоста
          // M-4.3: и честно помечаем его кэшем (fromCache=true) — не «live (сеть/DOM)»
          updateStatsFromState(cachedState, tabHost, tabPath, true);
          var cachedAt = formatTime(cachedState.updatedAt);
          siteEl.textContent += aiCmI18nMessage('options_data_from', ' · данные от ' + cachedAt, [cachedAt]);
        } else {
          showNoData(noDataMessageForHost(tabHost));
        }
      });
    });
  } catch (e) {
    showNoData(aiCmI18nMessage('options_reload_page', 'Обновите страницу'));
  }
}

// Live-обновление при изменении aiCmState / aiCmState:<host> (v31)
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName !== 'local') return;
    var candidates = [];
    if (changes.aiCmState && changes.aiCmState.newValue) candidates.push(changes.aiCmState.newValue);
    for (var key in changes) {
      if (key.indexOf('aiCmState:') === 0 && changes[key] && changes[key].newValue) {
        candidates.push(changes[key].newValue);
      }
    }
    if (!candidates.length) {
      // O-14 (B): RESET чистит снимок (core/widget.js: resetConversationState удаляет
      // ровно aiCmState и aiCmState:<host>) — прежний читатель игнорировал removed и
      // попап держал старый снимок. Ветка removed: кэш и экран активной вкладки
      // сбрасываются, показываем «нет данных» и гасим stale-предупреждение.
      // Ветка newValue выше — байтово прежняя.
      var removedForTab = false;
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var tab = tabs && tabs[0];
        var tabHost = '';
        try {
          if (tab && tab.url) tabHost = new URL(tab.url).hostname;
        } catch (e) { aiCmPopupDiagLine('stats-changed-removed', { err: String(e) }); }
        var oldSnapshot: AiCmStateRecord | null = changes.aiCmState && changes.aiCmState.oldValue
          ? (changes.aiCmState.oldValue as AiCmStateRecord)
          : null;
        removedForTab = (!tabHost && (!!changes.aiCmState || !!changes['aiCmState:' + tabHost])) ||
          (!!tabHost && (!!changes['aiCmState:' + tabHost] ||
            (!!changes.aiCmState && !!(oldSnapshot && oldSnapshot.host === tabHost))));
        if (!removedForTab) return;
        cachedState = null;
        showNoData(noDataMessageForHost(tabHost));
        updateStaleWarning(null, tabHost, '');
        // v2.0.34: снимок сброшен — кнопки снова зависят только от записи aiCmHistory.
        updateExportButtons();
      });
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      var tabHost = '';
      var tabPath = '';
      try {
        if (tab && tab.url) {
          var activeTabUrl = new URL(tab.url);
          tabHost = activeTabUrl.hostname;
          tabPath = activeTabUrl.pathname;
        }
      } catch (e) { aiCmPopupDiagLine('stats-changed-live', { err: String(e) }); }
      var best = null;
      for (var i = 0; i < candidates.length; i++) {
        var s = candidates[i];
        if (s.host === tabHost && (!best || (s.updatedAt || 0) > (best.updatedAt || 0))) best = s;
      }
      if (best) {
        cachedState = best;
        updateStatsFromState(best, tabHost, tabPath);
        updateExportButtons();
      }
    });
  });
} catch (e) { aiCmPopupDiagLine('stats-changed', { err: String(e) }); }

// ========== ЭКСПОРТ ИСТОРИИ ==========
var cachedHistory = null;
var currentTabHost = '';
// BUG-D (act-gsa-turn-order): снимок GSA, записанный ДО фикса порядка, хранит ходы new→old.
// Экспорт такого снимка дал бы перевёрнутый файл, поэтому он не предлагается к экспорту,
// пока страница не обновлена (новый content script пишет снимок с msgOrder:2).
// site проверяется по РЕАЛЬНОМУ значению адаптера ('google_search', см.
// adapters/google-search-adapter.ts:101), а не по константе гарда.
var historyOrderStale = false;

function isStaleGsaSnapshot(hist) {
  return !!(hist && hist.site === 'google_search' && hist.msgOrder !== 2);
}

function getActiveTabHost(cb) {
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      var host = '';
      if (tab && tab.url) {
        try { host = new URL(tab.url).hostname; } catch (e) { host = ''; }
      }
      currentTabHost = host;
      cb(host);
    });
  } catch (e) {
    cb('');
  }
}

function updateExportButtons() {
  if (!exportMdBtn || !exportJsonBtn || !exportPdfBtn) return;
  var enabled = !!(cachedHistory && cachedHistory.host === currentTabHost);
  // v2.0.34: сетевой снимок — полноправный источник экспорта. У Claude/Perplexity DOM-адаптер
  // по дизайну возвращает 0 реплик, поэтому одних только кнопок по aiCmHistory недоставало:
  // структура готова, но запись истории могла ещё не доехать. netBaseMsgs > 0 разблокирует.
  var netMsgs = (cachedState && cachedState.host === currentTabHost &&
    typeof cachedState.netBaseMsgs === 'number') ? cachedState.netBaseMsgs : 0;
  // BUG-D: для GSA netBaseMsgs сам экспорт НЕ разблокирует — нужно доказательство, что
  // страницу уже обслуживает исправленный content script: снимок с msgOrder:2. Иначе через
  // этот путь можно было бы обойти гейт старого reversed-снимка.
  var gsaHost = !!(cachedState && cachedState.host === currentTabHost && cachedState.site === 'google_search');
  var gsaOrderOk = !!(cachedHistory && cachedHistory.site === 'google_search' && cachedHistory.msgOrder === 2);
  var orderBlocked = historyOrderStale || (gsaHost && !gsaOrderOk);
  if (!enabled && netMsgs > 0 && !orderBlocked) enabled = true;
  exportMdBtn.disabled = !enabled;
  exportJsonBtn.disabled = !enabled;
  exportPdfBtn.disabled = !enabled;
  if (exportTxtBtn) exportTxtBtn.disabled = !enabled;
  if (exportHintEl) {
    // v31: при наличии кэша того же хоста — пометка времени, как в статистике
    // M-4.2: обе ветки — ключи options_* (фолбэк — прежний русский текст)
    if (enabled) {
      var hintAt = (cachedHistory && cachedHistory.host === currentTabHost)
        ? cachedHistory.updatedAt
        : (cachedState ? cachedState.updatedAt : 0);
      var exportAt = formatTime(hintAt);
      exportHintEl.textContent = aiCmI18nMessage('options_ready_to_export', 'Готово к экспорту · данные от ' + exportAt, [exportAt]);
    } else if (orderBlocked) {
      // BUG-D: старый GSA-снимок (new→old) — просим обновить страницу, а не «откройте сайт»:
      // после перезагрузки content script запишет снимок в правильном порядке.
      exportHintEl.textContent = aiCmI18nMessage('options_reload_page', 'Обновите страницу');
    } else {
      exportHintEl.textContent = noDataMessageForHost(currentTabHost);
    }
  }
}

// v1.8: сборщики вынесены в utils/export-text-builders.js — здесь только делегирование
function buildTxtText(hist) {
  return AiCmExportBuilders
    ? AiCmExportBuilders.buildTxtFromHistory(hist || cachedHistory)
    : '';
}

function refreshExportState() {
  getActiveTabHost(function (host) {
    // v31: per-host ключ приоритетен; глобальный — только если он про этот же хост
    chrome.storage.local.get(['aiCmHistory', 'aiCmHistory:' + host], function (data) {
      var globalHist: AiCmHistoryRecord | null = data.aiCmHistory ? (data.aiCmHistory as AiCmHistoryRecord) : null;
      var hist = (data['aiCmHistory:' + host] || null as AiCmHistoryRecord|null);
      if (!hist && globalHist && globalHist.host === host) {
        hist = globalHist;
      }
      // BUG-D: гейт порядка — ПОСЛЕ fallback на глобальный ключ (иначе он обходил бы проверку).
      historyOrderStale = isStaleGsaSnapshot(hist);
      if (historyOrderStale) hist = null;
      cachedHistory = hist;
      updateExportButtons();
    });
  });
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }
function buildFileName(ext, hist) {
  hist = hist || cachedHistory;
  var d = new Date();
  var stamp = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
    '-' + pad2(d.getHours()) + '-' + pad2(d.getMinutes());
  var site = (hist && hist.site) || 'chat';
  var model = (hist && hist.model) || 'model';
  var safeSite = String(site).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'chat';
  var safeModel = String(model).replace(/[^a-zA-Z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '') || 'model';
  // v63: база подтверждена только sanity-фолбэком (low confidence) — префикс в имени файла
  var lowConfPrefix = (hist && hist.isLowConfidenceBase === true) ? '[LOW CONFIDENCE]_' : '';
  return lowConfPrefix + 'ai-context-monitor-' + safeSite + '-' + safeModel + '-' + stamp + '.' + ext;
}

function downloadBlob(content, fileName, mimeType, trigger) {
  // v1.8: общий downloadBlob из utils/export-text-builders.js
  // O-27/O-32 (диагностика): trigger доезжает только до диагностической строки точки
  // скачивания (гейт aiCmDebug); байты, mime и имя файла не меняются.
  if (AiCmExportBuilders && AiCmExportBuilders.downloadBlob) {
    AiCmExportBuilders.downloadBlob(content, fileName, mimeType, trigger || 'options');
  }
}

function getPlatform(hist) {
  hist = hist || cachedHistory;
  var site = hist && hist.site;
  return (siteLabels[site] || site || 'AI Chat');
}

function buildJsonText(hist) {
  // S5 (I3c', ADR-001): JSON одного нажатия собирает ТОТ ЖЕ общий сборщик, что у автоэкспорта —
  // один канонический массив, одна схема и один порядок ключей. Своей сборки объекта здесь нет.
  // С 2.1.2 platform в JSON — СЫРОЙ ключ сайта (google_search/aistudio/chatgpt...), как у
  // авто-пути (core/export-manager.ts:1933-1939); метка siteLabels остаётся только в MD-шапке
  // (getPlatform выше) — решение «MD/TXT-шапки в S5 не меняем». sourceTier/partial приходят
  // из снимка и печатаются сборщиком (utils/export-text-builders.ts:492-516).
  var h = hist || cachedHistory;
  return AiCmExportBuilders
    ? AiCmExportBuilders.buildJsonFromHistory(h, (h && h.site) || 'AI Chat')
    : '';
}

function buildMdText(hist) {
  // v1.8: общий сборщик из utils/export-text-builders.js
  return AiCmExportBuilders
    ? AiCmExportBuilders.buildMdFromHistory(hist || cachedHistory, getPlatform(hist))
    : '';
}

// v1.13.1: атрибуция ручного экспорта — снимок ТОЛЬКО текущего convId активной вкладки.
// Спрашиваем content-скрипт вкладки; он строит снимок по ТЕКУЩЕМУ convId и текущей базе
// (сразу после SPA-перехода база ещё пуста → файл-заглушка). НИКОГДА чужая история.
function getCurrentConvSnapshot(cb) {
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || !tab.id) { cb(null, tab || null); return; }
      try {
        chrome.tabs.sendMessage(tab.id, ({ type: 'aiCmExportCurrent' } as import('../types/messages').AiCmContentRequest), function (resp: import('../types/messages').AiCmExportCurrentResponse | undefined) {
          if (chrome.runtime.lastError || !resp || !resp.data) { cb(null, tab); return; }
          cb(resp.data, tab);
        });
      } catch (eS) { cb(null, tab); }
    });
  } catch (eQ) { cb(null, null); }
}

// BUG-26: convId из URL чата (qwen /c/<id>, chatgpt /c/<id>, claude /chat/<id>,
// deepseek /a/chat/s/<id>). Нужен только для запрета кросс-чат-фолбэка.
function convIdFromChatUrl(url) {
  var m = String(url || '').match(/\/(?:c|chat|a\/chat\/s)\/([A-Za-z0-9_-]{8,})/);
  return m ? m[1] : '';
}

// v1.13.1: convId известен → экспортируем снимок текущего разговора (даже пустой);
// convId пуст / content-скрипт недоступен → прежнее host-level поведение (cachedHistory).
// BUG-26: на странице чата host-level кэш может быть ДРУГИМ разговором — молча экспортировать
// его нельзя. Фолбэк разрешён только когда convId кэша совпадает с convId из URL.
function pickExportHistory(snap, tab) {
  // v2.0.34: сетевой снимок с репликами валиден и без convId (адаптеры-заглушки):
  // пустой DOM больше не подменяет свежую сеть старой host-level историей.
  if (snap && (snap.convId || (Array.isArray(snap.messages) && snap.messages.length > 0))) return snap;
  var tabConv = convIdFromChatUrl(tab && tab.url);
  if (tabConv) {
    var cachedConv = (cachedHistory && cachedHistory.convId) ? String(cachedHistory.convId) : '';
    return (cachedConv && cachedConv === tabConv) ? cachedHistory : null;
  }
  return cachedHistory;
}

function aiCmBlockExportCrossChat() {
  if (!exportHintEl) return;
  exportHintEl.textContent = aiCmI18nMessage('options_reload_page', 'Обновите страницу');
}

exportMdBtn && exportMdBtn.addEventListener('click', function () {
  if (exportMdBtn.disabled) return;
  getCurrentConvSnapshot(function (snap, tab) {
    var hist = pickExportHistory(snap, tab);
    if (!hist) { aiCmBlockExportCrossChat(); return; }
    downloadBlob(buildMdText(hist), buildFileName('md', hist), 'text/markdown', 'options-md');
  });
});

exportJsonBtn && exportJsonBtn.addEventListener('click', function () {
  if (exportJsonBtn.disabled) return;
  getCurrentConvSnapshot(function (snap, tab) {
    var hist = pickExportHistory(snap, tab);
    if (!hist) { aiCmBlockExportCrossChat(); return; }
    downloadBlob(buildJsonText(hist), buildFileName('json', hist), 'application/json', 'options-json');
  });
});

exportTxtBtn && exportTxtBtn.addEventListener('click', function () {
  if (exportTxtBtn.disabled) return;
  // v54-4: BOM в начале txt — Windows-просмотрщики (Блокнот и др.) читают UTF-8;
  // прочие форматы (md/json/pdf) не меняем.
  getCurrentConvSnapshot(function (snap, tab) {
    var hist = pickExportHistory(snap, tab);
    if (!hist) { aiCmBlockExportCrossChat(); return; }
    var txt = buildTxtText(hist);
    if (txt.charAt(0) !== '\uFEFF') txt = '\uFEFF' + txt;
    downloadBlob(txt, buildFileName('txt', hist), 'text/plain;charset=utf-8', 'options-txt');
  });
});

// ========== ЭКСПОРТ PDF: ПЕЧАТНАЯ ФОРМА ==========
// Кнопка «Сохранить .pdf» открывает print/print.html с id активной вкладки.
// Страница сама рендерит историю (utils/markdown.ts) и вызывает window.print(),
// а пользователь сохраняет PDF штатным диалогом Chrome («Сохранить как PDF»).
exportPdfBtn && exportPdfBtn.addEventListener('click', function () {
  if (exportPdfBtn.disabled) return;
  getActiveTab(function (tab) {
    if (!tab || !tab.id) return;
    var url = chrome.runtime.getURL('print/print.html') + '?tab=' + tab.id;
    try {
      chrome.tabs.create({ url: url });
    } catch (e) {
      console.warn('[export-pdf] не удалось открыть печатную форму:', e);
    }
  });
});

// ========== ЭКСПОРТ ДИАГНОСТИКИ ==========
function getActiveTab(cb) {
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      cb(tabs && tabs[0] ? tabs[0] : null);
    });
  } catch (e) {
    cb(null);
  }
}

function buildDiagnosticsFileName() {
  return 'ai-context-monitor-diagnostics-' + Date.now() + '.json';
}

exportDiagBtn && exportDiagBtn.addEventListener('click', function () {
  getActiveTab(function (tab) {
    if (!tab || !tab.id) {
      downloadBlob(JSON.stringify({ error: 'нет активной вкладки', at: new Date().toISOString() }, null, 2), buildDiagnosticsFileName(), 'application/json', 'options-diag');
      return;
    }
    try {
      chrome.tabs.sendMessage(tab.id, ({ type: 'aiCmDiag' } as import('../types/messages').AiCmContentRequest), function (response: import('../types/messages').AiCmDiagResponse | undefined) {
        var payload;
        if (chrome.runtime.lastError) {
          payload = {
            error: 'content script не ответил: ' + chrome.runtime.lastError.message,
            at: new Date().toISOString()
          };
        } else {
          payload = (response && response.diag) ? response.diag : { error: 'пустой ответ', response: response || null };
        }
        downloadBlob(JSON.stringify(payload, null, 2), buildDiagnosticsFileName(), 'application/json', 'options-diag');
      });
    } catch (e) {
      downloadBlob(JSON.stringify({ error: 'sendMessage error: ' + e.message, at: new Date().toISOString() }, null, 2), buildDiagnosticsFileName(), 'application/json', 'options-diag');
    }
  });
});

// Live-обновление доступности кнопок при изменении aiCmHistory / aiCmHistory:<host> (v31)
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName !== 'local') return;
    var hist: AiCmHistoryRecord | null = null;
    if (changes.aiCmHistory && changes.aiCmHistory.newValue) {
      hist = (changes.aiCmHistory.newValue as AiCmHistoryRecord);
    }
    for (var key in changes) {
      if (key.indexOf('aiCmHistory:') === 0 && changes[key] && changes[key].newValue) {
        var v = (changes[key].newValue as AiCmHistoryRecord);
        if (!hist || (v.updatedAt || 0) > (hist.updatedAt || 0)) hist = v;
      }
    }
    if (!hist) return;
    // host активной вкладки мог не успеть обновиться — перезапрашиваем
    getActiveTabHost(function () {
      if (hist.host === currentTabHost) {
        // BUG-D: тот же гейт порядка, что в refreshExportState — старый GSA-снимок не кэшируем.
        historyOrderStale = isStaleGsaSnapshot(hist);
        cachedHistory = historyOrderStale ? null : hist;
      }
      updateExportButtons();
    });
  });
} catch (e) { aiCmPopupDiagLine('history-changed', { err: String(e) }); }

// ========== T1 (v1.16): АРХИВЫ — ПЕРВЫЙ ЯРУС ИСТОРИИ ==========
// Импорт ЛОКАЛЬНЫХ файлов экспорта через FileReader: внешних fetch нет, manifest не
// меняется. Разбор — utils/archive-import.js (те же парсеры, что в тестах).
// Запись: aiCmArchive:<convId> (ходы) + aiCmConvSource:<convId> (ярлык источника для
// попапа/виджета) в chrome.storage.local. Применяет архив к чату content-скрипт
// (событие ai-cm-archive-restore в MAIN-мир Gemini-перехватчика).
const archiveFileInput = (document.getElementById('archive-file') as HTMLInputElement|null);
const archiveImportBtn = document.getElementById('archive-import');
const archiveRefreshBtn = document.getElementById('archive-refresh');
const archiveStatusEl = document.getElementById('archive-status');
const archiveListEl = document.getElementById('archive-list');

// Защита от случайного выбора огромной папки: за один импорт не больше N файлов.
const AI_ARCHIVE_MAX_FILES = 20;

// ---- индекс импортированных архивов (aiCmArchiveIndex) ----
// На Firefox/старых браузерах нет chrome.storage.local.getKeys, а get(null)
// вычитывает тела всех архивов (MB). Индекс — отсортированный массив convId без
// дублей: список строится по одному ключу, тела в попап не тянутся.
const AI_ARCHIVE_INDEX_KEY = 'aiCmArchiveIndex';

// Ключи хранилища → convId: оставляем только записи архива.
function aiCmArchiveIds(keys) {
  var ids = [];
  (keys || []).forEach(function (k) {
    if (k.indexOf(AI_ARCHIVE_PREFIX) === 0) ids.push(k.slice(AI_ARCHIVE_PREFIX.length));
  });
  return ids;
}

// cb(ids|null): null — индекса ещё нет (хранилище старой версии), нужна миграция.
function aiCmReadArchiveIndex(cb) {
  try {
    chrome.storage.local.get(AI_ARCHIVE_INDEX_KEY, function (data) {
      var ids = data && data[AI_ARCHIVE_INDEX_KEY];
      cb(Array.isArray(ids) ? ids : null);
    });
  } catch (eIdx) { cb(null); }
}

function aiCmWriteArchiveIndex(ids, cb?) {
  var patch = {};
  patch[AI_ARCHIVE_INDEX_KEY] = ids;
  aiCmStorageSet(patch, cb);
}

// Шов «API импорта доступен» — единственная точка, где options.ts берёт модуль.
// Ph2 (ESM): модуль втянут статическим import'ом (тег <script> из options.html
// удалён), поэтому null здесь означает не «модуль не долетел по сети», а
// несовместимую сборку: бандл options.ts собран не с тем utils/archive-import.js.
// Сообщение options_archive_module_missing остаётся стражем этого случая.
function aiCmArchiveApi() {
  const api = AiCmArchiveImport;
  return (api && typeof api.parseArchiveText === 'function' &&
    typeof api.planArchiveImport === 'function') ? api : null;
}

function aiCmSetArchiveStatus(text, isError?) {
  if (!archiveStatusEl) return;
  archiveStatusEl.textContent = text || '';
  archiveStatusEl.style.color = isError ? '#ef4444' : '';
}

// ---- чистая функция: записи архива → патч chrome.storage.local ----
// Оба ключа T1 пишутся вместе: aiCmArchive:<convId> (данные) и
// aiCmConvSource:<convId> (ярлык источника; попап/виджет читают только его).
function buildArchiveStoragePatch(records, fileName) {
  const API = aiCmArchiveApi();
  const patch = {};
  if (!API || !Array.isArray(records)) return patch;
  records.forEach(function (rec) {
    if (!rec || !rec.convId) return;
    patch[API.archiveStorageKey(rec.convId)] = rec;
    patch[API.convSourceStorageKey(rec.convId)] = API.buildConvSourceRecord(rec, { fileName: fileName });
  });
  return patch;
}

// ---- чтение выбранных файлов FileReader'ом (по одному, последовательно) ----
// onDone(null, report) | onDone(errorString)
function aiCmImportArchiveFiles(files, onDone) {
  const API = aiCmArchiveApi();
  if (!API) { onDone(aiCmI18nMessage('options_archive_module_missing', 'модуль импорта не загружен (utils/archive-import.js)')); return; }
  const list = Array.prototype.slice.call(files || []).filter(function (f) { return !!f; }).slice(0, AI_ARCHIVE_MAX_FILES);
  if (!list.length) { onDone(aiCmI18nMessage('options_archive_no_files', 'файлы не выбраны')); return; }

  const report = {
    files: 0, conversations: 0, accepted: 0, bytes: 0,
    skipped: [], errors: [], patch: {}
  };
  let idx = 0;

  function step() {
    if (idx >= list.length) { onDone(null, report); return; }
    const file = list[idx++];
    report.files++;
    // LOW-1 (аудит перед релизом): архив читается ЦЕЛИКОМ в память (readAsText),
    // поэтому файл больше MAX_ARCHIVE_SIZE отклоняется ДО чтения — понятной
    // ошибкой, а не подвисанием вкладки настроек. Порог — константа модуля
    // импорта (utils/archive-import.js), здесь не дублируется.
    const maxArchiveSize = Number(API.MAX_ARCHIVE_SIZE) || 0;
    const fileSize = Number(file && file.size) || 0;
    if (maxArchiveSize > 0 && fileSize > maxArchiveSize) {
      const limitMb = String(Math.round(maxArchiveSize / (1024 * 1024)));
      report.errors.push({
        fileName: file.name,
        error: 'file-too-large',
        size: fileSize,
        limit: maxArchiveSize,
        message: aiCmI18nMessage(
          'options_archive_file_too_large',
          'файл слишком большой (больше ' + limitMb + ' МБ) — чтение отменено',
          [limitMb]
        )
      });
      step();
      return;
    }
    let reader;
    try {
      reader = new FileReader();
    } catch (eNew) {
      report.errors.push({ fileName: file.name, error: 'filereader-unavailable' });
      step();
      return;
    }
    reader.onerror = function () {
      report.errors.push({ fileName: file.name, error: 'read-error' });
      step();
    };
    reader.onload = function () {
      try {
        const parsed = API.parseArchiveText(String(reader.result == null ? '' : reader.result), { parsePerplexityThread: parsePerplexityThread, orderChatGPTMapping: orderChatGPTMapping, sanitizeChatGPTText: sanitizeChatGPTText });
        if (!parsed.ok) {
          report.errors.push({ fileName: file.name, error: parsed.error });
          step();
          return;
        }
        report.conversations += parsed.conversations.length;
        const plan = API.planArchiveImport(parsed.conversations, { fileName: file.name });
        (plan.skipped || []).forEach(function (s) {
          report.skipped.push({ fileName: file.name, convId: s.convId, reason: s.reason });
        });
        report.accepted += plan.accepted.length;
        report.bytes += plan.bytes || 0;
        Object.assign(report.patch, buildArchiveStoragePatch(plan.accepted, file.name));
      } catch (eParse) {
        report.errors.push({ fileName: file.name, error: 'parse-exception' });
      }
      step();
    };
    try {
      reader.readAsText(file);
    } catch (eRead) {
      report.errors.push({ fileName: file.name, error: 'read-exception' });
      step();
    }
  }
  step();
}

// ---- человекочитаемый отчёт об импорте (для строки статуса) ----
function formatArchiveReport(report) {
  if (!report) return '';
  const parts = [];
  var nFiles = String(report.files);
  var nConvs = String(report.conversations);
  var nAccepted = String(report.accepted);
  parts.push(aiCmI18nMessage('options_archive_report_files', 'файлов: ' + nFiles, [nFiles]));
  parts.push(aiCmI18nMessage('options_archive_report_conversations', 'диалогов: ' + nConvs, [nConvs]));
  parts.push(aiCmI18nMessage('options_archive_report_imported', 'импортировано: ' + nAccepted, [nAccepted]));
  if (report.bytes) {
    var kb = String(Math.round(report.bytes / 1024));
    parts.push(aiCmI18nMessage('options_archive_report_kb', '≈' + kb + ' КБ', [kb]));
  }
  if (report.skipped && report.skipped.length) {
    const byReason = {};
    report.skipped.forEach(function (s) { byReason[s.reason] = (byReason[s.reason] || 0) + 1; });
    var skippedList = Object.keys(byReason).map(function (r) { return r + '×' + byReason[r]; }).join(', ');
    parts.push(aiCmI18nMessage('options_archive_report_skipped', 'пропущено: ' + skippedList, [skippedList]));
  }
  if (report.errors && report.errors.length) {
    var errorList = report.errors.map(function (e) { return e.fileName + ' (' + (e.message || e.error) + ')'; }).join(', ');
    parts.push(aiCmI18nMessage('options_archive_report_errors', 'ошибки: ' + errorList, [errorList]));
  }
  return parts.join(' · ');
}

// ---- список импортированных архивов по индексу aiCmArchiveIndex ----
// Тела архивов (aiCmArchive:<convId>) здесь НЕ читаются: MB-историю в попап не тянем.
// Архивы пишет/удаляет только options, поэтому поддерживаемого индекса достаточно:
// getKeys и попутное обновление не нужны. Индекса нет — ровно одна миграция get(null).
function aiCmListArchiveSourceKeys(cb) {
  aiCmReadArchiveIndex(function (ids) {
    if (ids) { cb(ids); return; }
    try {
      chrome.storage.local.get(null, function (all) {
        var migrated = aiCmArchiveIds(Object.keys(all || {})).sort();
        aiCmWriteArchiveIndex(migrated);
        cb(migrated);
      });
    } catch (eAll) { cb([]); }
  });
}

function aiCmRenderArchiveList() {
  if (!archiveListEl) return;
  const API = aiCmArchiveApi();
  if (!API) { archiveListEl.textContent = ''; return; }
  aiCmListArchiveSourceKeys(function (convIds) {
    if (!convIds.length) {
      archiveListEl.textContent = aiCmI18nMessage('options_archive_empty', 'Архивы не импортированы.');
      return;
    }
    const srcKeys = convIds.map(function (cid) { return API.convSourceStorageKey(cid); });
    chrome.storage.local.get(srcKeys, function (data) {
      archiveListEl.textContent = '';
      convIds.forEach(function (cid) {
        const rec = ((data || {})[API.convSourceStorageKey(cid)] || null as AiCmSourceRecord|null);
        const row = document.createElement('div');
        row.className = 'archive-item';
        const info = document.createElement('span');
        info.className = 'archive-info';
        const label = rec ? (rec.label || API.describeSource(rec)) : aiCmI18nMessage('options_archive_fallback', 'архив');
        const when = (rec && rec.importedAt) ? (' · ' + formatTime(rec.importedAt)) : '';
        const file = (rec && rec.fileName) ? (' · ' + rec.fileName) : '';
        info.textContent = cid.slice(0, 8) + aiCmI18nMessage('options_info_separator', ' — ') + label + when + file;
        row.appendChild(info);
        const del = document.createElement('button');
        del.className = 'btn-reset archive-del';
        del.type = 'button';
        del.textContent = aiCmI18nMessage('options_archive_delete', 'Удалить');
        del.setAttribute('data-conv-id', cid);
        del.addEventListener('click', function () { aiCmDeleteArchive(cid); });
        row.appendChild(del);
        archiveListEl.appendChild(row);
      });
    });
  });
}

// Удаление архива чата: снимаются ОБА ключа T1 (данные + источник) и id из индекса.
function aiCmDeleteArchive(convId) {
  const API = aiCmArchiveApi();
  if (!API || !convId) return;
  try {
    chrome.storage.local.remove([API.archiveStorageKey(convId), API.convSourceStorageKey(convId)], function () {
      aiCmReadArchiveIndex(function (ids) {
        var done = function () {
          var shortId = String(convId).slice(0, 8);
          aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_deleted', 'архив ' + shortId + ' удалён', [shortId]));
          aiCmRenderArchiveList();
        };
        // Индекса нет — не создаём: миграция в aiCmListArchiveSourceKeys построит его.
        if (!ids) { done(); return; }
        aiCmWriteArchiveIndex(ids.filter(function (id) { return id !== convId; }), done);
      });
    });
  } catch (eDel) {
    var delErr = String(eDel && eDel.message || eDel);
    aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_delete_error', 'не удалось удалить архив: ' + delErr, [delErr]), true);
  }
}

function aiCmApplyArchiveImport() {
  const files = archiveFileInput && archiveFileInput.files;
  aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_reading', 'чтение файлов…'));
  aiCmImportArchiveFiles(files, function (err, report) {
    if (err) { aiCmSetArchiveStatus(err, true); return; }
    const keys = Object.keys(report.patch);
    if (!keys.length) {
      var nothingReport = formatArchiveReport(report);
      aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_nothing', 'ничего не импортировано · ' + nothingReport, [nothingReport]), true);
      aiCmRenderArchiveList();
      return;
    }
    try {
      var importedIds = aiCmArchiveIds(keys);
      aiCmReadArchiveIndex(function (prev) {
        // Индекс уже есть — обновляем тем же set'ом, что и тела (атомарно с импортом).
        // Индекса нет — его построит миграция в aiCmListArchiveSourceKeys после записи,
        // иначе старые архивы (до индекса) выпали бы из списка.
        if (prev) report.patch[AI_ARCHIVE_INDEX_KEY] = Array.from(new Set(prev.concat(importedIds))).sort();
        var patchBytes = 0;
        try { patchBytes = new Blob([JSON.stringify(report.patch)]).size; } catch (eSize) { patchBytes = 0; }
        var writePatch = function () {
          aiCmStorageSet(report.patch, function (lastErr) {
            if (lastErr) {
              aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_set_error', 'ошибка записи в хранилище: ' + lastErr, [lastErr]), true);
              return;
            }
            var doneReport = formatArchiveReport(report);
            aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_done', 'готово · ' + doneReport, [doneReport]));
            aiCmRenderArchiveList();
          });
        };
        if (patchBytes > 0 && chrome.storage.local.getBytesInUse) {
          chrome.storage.local.getBytesInUse(null, function (used) {
            if (chrome.runtime && chrome.runtime.lastError) { writePatch(); return; }
            if ((used || 0) + patchBytes > 9 * 1024 * 1024) {
              var quotaErr = String(patchBytes) + ' B patch, ' + String(used || 0) + ' B used';
              aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_set_error', 'ошибка записи в хранилище: ' + quotaErr, [quotaErr]), true);
              return;
            }
            writePatch();
          });
        } else {
          writePatch();
        }
      });
    } catch (eSet) {
      var setErr = String(eSet && eSet.message || eSet);
      aiCmSetArchiveStatus(aiCmI18nMessage('options_archive_set_error', 'ошибка записи в хранилище: ' + setErr, [setErr]), true);
    }
  });
}

archiveImportBtn && archiveImportBtn.addEventListener('click', aiCmApplyArchiveImport);
archiveRefreshBtn && archiveRefreshBtn.addEventListener('click', function () {
  aiCmSetArchiveStatus('');
  aiCmRenderArchiveList();
});
// Внешние изменения (другое окно/удаление) — обновляем список
try {
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName !== 'local') return;
    for (var k in changes) {
      if (k.indexOf(AI_ARCHIVE_PREFIX) === 0) { aiCmRenderArchiveList(); return; }
    }
  });
} catch (eArcCh) { aiCmPopupDiagLine('archive-changed', { err: String(eArcCh) }); }

// Загружаем статистику и состояние экспорта при открытии
document.addEventListener('DOMContentLoaded', function () {
  loadStats();
  refreshExportState();
  aiCmRenderArchiveList();
});

// BUG-26: попап мог быть открыт ещё до SPA-перехода на другой чат. При возврате
// фокуса/видимости перечитываем aiCmState и aiCmHistory, чтобы не показывать
// числа и не предлагать экспорт прошлого разговора.
function aiCmRefreshOpenPopup() {
  loadStats();
  refreshExportState();
}
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) aiCmRefreshOpenPopup();
});
window.addEventListener('focus', aiCmRefreshOpenPopup);

// Экспорт чистых функций для юнит-тестов (jest). В браузере (MV3, классический
// скрипт options.html) module не определён — блок не выполняется.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isChatHome: isChatHome,
    buildArchiveStoragePatch: buildArchiveStoragePatch,
    aiCmImportArchiveFiles: aiCmImportArchiveFiles,
    aiCmListArchiveSourceKeys: aiCmListArchiveSourceKeys,
    aiCmDeleteArchive: aiCmDeleteArchive,
    formatArchiveReport: formatArchiveReport,
    buildJsonText: buildJsonText,
    // S5 (I3c'): MD-дорога того же нажатия нужна тесту на равенство тел MD/JSON.
    buildMdText: buildMdText
  };
}
