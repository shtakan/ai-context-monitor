/**
 * utils/storage-keys.ts — каталог ключей хранилища (P2-3, срез storage-keys).
 *
 * Ключи `chrome.storage.local/session` и `sessionStorage` — часть совместимости:
 * старые версии расширения оставляют архивы, журналы live-tail и provider-usage
 * под этими именами. Переименование = потеря данных пользователя, поэтому
 * значения заморожены (`tests/storage-keys.test.js`), меняется только место
 * объявления.
 *
 * Модуль импортируют бандл-модули (content, background), поэтому он чистый:
 * ни `chrome`, ни `window` здесь нет — только строки.
 */

// ---- архив разговоров ----
/** Префикс записи архива: aiCmArchive:<convId>. */
export const AI_ARCHIVE_PREFIX = 'aiCmArchive:';
/** Префикс ярлыка источника: aiCmConvSource:<convId>. */
export const AI_CONV_SOURCE_PREFIX = 'aiCmConvSource:';

// ---- журналы (TTL 24 ч) ----
/** Префикс журнала живого хвоста: aiCmLiveTail:<site>:<convId>. */
export const AI_CM_LIVE_TAIL_PREFIX = 'aiCmLiveTail:';
/** Префикс provider input Qwen: aiCmProviderUsage:qwen:<convId>. */
export const AI_CM_PROVIDER_USAGE_PREFIX = 'aiCmProviderUsage:';

// ---- сессионные ключи SW ----
/** Латч автоэкспорта: aiCmFired:<service>|<convId>. */
export const AI_CM_FIRED_SESSION_PREFIX = 'aiCmFired:';
/** BYOK-ключ в chrome.storage.session (на диск не попадает). */
export const AI_CM_BYOK_SESSION_KEY = 'aiCmApiKeySession';

// ---- chrome.storage.local ----
// ВНИМАНИЕ: ключ `ai-cm-byok-cache` живёт литералом в core/content-byok.ts —
// это classic-глобальный скрипт (импорт сделал бы его модулем и сломал бы
// видимость loadByok*/aiCmExactTokensFor для content.ts). Каталог его не
// дублирует, чтобы не создавать второй источник значения.
/** Метка холодного старта SW (диагностика). */
export const AI_CM_LAST_SW_START_KEY = 'aiCmLastSwStart';
/** Настройка проактивных порогов (вкл/выкл). */
export const AI_CM_PROACTIVE_KEY = 'aiCmProactive';
/** Настройка уведомлений о проактивных порогах. */
export const AI_CM_PROACTIVE_NOTIFY_KEY = 'aiCmProactiveNotify';
/** Конфиг AI Studio v2 (dual-run). */
export const AI_CM_V2_KEY = 'aiCmV2';
/** sessionStorage-флаг AI Studio v2 messages: '1' / '0'. */
export const AI_CM_V2_MESSAGES_KEY = 'aiCmV2Messages';
/** sessionStorage-флаг dual-run метрик AI Studio: '1'. */
export const AI_CM_V2_METRICS_KEY = 'aiCmV2Metrics';
