/**
 * utils/events.ts — каталог cross-world CustomEvent-имён (P2-3).
 *
 * Имена `ai-cm-*` — часть контракта между MAIN- и ISOLATED-мирами: строки
 * диспатчатся в одном модуле и слушаются в другом. Опечатка не ловится `tsc`,
 * поэтому имена собираются здесь; переименовывать их НЕЛЬЗЯ (совместимость
 * старых и новых версий страниц/расширения), только централизовать.
 *
 * Каталог — полный реестр проводных имён: правило architecture-lint
 * `events-catalog` требует, чтобы каждый литерал в call-позиции
 * (addEventListener/removeEventListener/dispatchEvent/CustomEvent/emit) был
 * значением этого объекта. Импортировать каталог могут только бандл-модули;
 * адаптеры и runtime-registered classic-копии остаются на литералах — их
 * защищает то же правило.
 */

export const AI_CM_EVENTS = {
  // ---- общие / SPA ----
  /** Смена разговора (SPA); detail не является контрактом. */
  conversationChanged: 'ai-cm-conversation-changed',
  /** Полный снимок истории от перехватчика MAIN-мира. */
  fullHistory: 'ai-cm-full-history',
  /** ISOLATED готов принимать снимок (handshake Claude H23). */
  contentReady: 'ai-cm-content-ready',
  /** Повторный запрос эмита после ручного действия (handshake Claude H23). */
  requestEmit: 'ai-cm-request-emit',
  /** Слаг модели из сетевого ответа. */
  modelSlug: 'ai-cm-model-slug',

  // ---- диагностика ----
  /** Переключатель debug-логов (MAIN → ISOLATED). */
  debugLogs: 'ai-cm-debug-logs',
  /** Запрос диагностического дампа. */
  diagRequest: 'ai-cm-diag-request',
  /** Ответ с диагностическим дампом. */
  diagResponse: 'ai-cm-diag-response',

  // ---- снимки/тёрны ----
  /** Запрос снимка тёрнов у MAIN-мира. */
  turnsSnapRequest: 'ai-cm-turns-snap-request',
  /** Ответ со снимком тёрнов. */
  turnsSnapResponse: 'ai-cm-turns-snap-response',
  /** Запрос DOM-эмита (Gemini). */
  domEmitRequest: 'ai-cm-dom-emit-request',

  // ---- архив/экспорт ----
  /** Обновить кэш разговора. */
  cacheRefresh: 'ai-cm-cache-refresh',
  /** Восстановленная история разговора. */
  restoredHistory: 'ai-cm-restored-history',
  /** Инвалидировать restored-ленту чата (полная база содержит restored-only ходы). */
  tapeInvalidate: 'ai-cm-tape-invalidate',
  /** Восстановление архивного тира. */
  archiveRestore: 'ai-cm-archive-restore',
  /** Автоэкспорт сработал (detail — JSON). */
  autoExportFired: 'ai-cm-auto-export-fired',

  // ---- лоадер ----
  /** Заморозить/разморозить лоадер. */
  loaderFreeze: 'ai-cm-loader-freeze',
  /** Состояние лоадера. */
  loaderState: 'ai-cm-loader-state',

  // ---- DeepSeek ----
  /** Конец SSE-стрима DeepSeek; net-слой дозапрашивает историю при live-вложениях (D3). */
  deepseekSseFinished: 'ai-cm-deepseek-sse-finished',

  // ---- Qwen ----
  /** Восстановленный provider input Qwen (F5/SPA). */
  qwenProviderUsage: 'ai-cm-qwen-provider-usage',
  /** Нативная история Qwen ещё грузится. */
  qwenHistoryPending: 'ai-cm-qwen-history-pending',
  /** Живой хвост ответа Qwen. */
  qwenLiveTail: 'ai-cm-qwen-live-tail',
  /** Очистка живого хвоста. */
  qwenLiveTailClear: 'ai-cm-qwen-live-tail-clear',
  /** Хвост слит с историей. */
  qwenLiveTailMerged: 'ai-cm-qwen-live-tail-merged',
  /** Запрос живого хвоста. */
  qwenLiveTailRequest: 'ai-cm-qwen-live-tail-request',
  /** Восстановление живого хвоста. */
  qwenLiveTailRestore: 'ai-cm-qwen-live-tail-restore',
  /** Запрос снимка для экспорта Qwen. */
  qwenExportSnapshotRequest: 'ai-cm-qwen-export-snapshot-request',
  /** Ответ со снимком для экспорта Qwen. */
  qwenExportSnapshotResponse: 'ai-cm-qwen-export-snapshot-response',

  // ---- PDF ----
  /** SW → MAIN: «хелпер жив?» (самопроверка sw-self-check). */
  pdfHello: 'ai-cm-pdf-hello',
  /** MAIN → SW: PDF-хелпер готов принимать работу. */
  pdfReady: 'ai-cm-pdf-ready',
  /** MAIN → ISOLATED: результат разбора PDF (JSON-строка в detail). */
  pdfResult: 'ai-cm-pdf-result',
  /** ISOLATED → MAIN: отмена задачи по id. */
  pdfCancel: 'ai-cm-pdf-cancel',
  /** Локальный (Firefox) путь: хелпер готов к работе. */
  pdfLocalReady: 'ai-cm-pdf-local-ready',
  /** Локальный (Firefox) путь: результат разбора. */
  pdfLocalResult: 'ai-cm-pdf-local-result',

  // ---- Gemini / AI Studio / поиск ----
  /** У Gemini больше нет более старой истории. */
  geminiNoOlderHistory: 'ai-cm-gemini-no-older-history',
  /** Google Search AI готов к работе. */
  googleSearchReady: 'ai-cm-google-search-ready',
  /** Состояние probe Google Search AI. */
  gsaProbeState: 'ai-cm-gsa-probe-state',
  /** Сетевые данные AI Studio. */
  aistudioNet: 'ai-cm-aistudio-net',
  /** Настройки модели из сети AI Studio. */
  aistudioNetSettings: 'ai-cm-aistudio-net-settings',

  // ---- DeepSeek ----
  /** Запрос выгрузки файлов DeepSeek. */
  deepseekFilesDrain: 'ai-cm-deepseek-files-drain',
  /** Выгрузка файлов DeepSeek завершена. */
  deepseekFilesDrainDone: 'ai-cm-deepseek-files-drain-done',
  /** Запрос состояния файлов DeepSeek. */
  deepseekFilesStateRequest: 'ai-cm-deepseek-files-state-request',
  /** Ответ с состоянием файлов DeepSeek. */
  deepseekFilesStateResponse: 'ai-cm-deepseek-files-state-response',
  /** Настройки модели DeepSeek. */
  deepseekModelSettings: 'ai-cm-deepseek-model-settings',
  /** Сетевой sync DeepSeek. */
  deepseekNetSync: 'ai-cm-deepseek-net-sync',
  /** Сетевой sync DeepSeek завершён. */
  deepseekNetSyncDone: 'ai-cm-deepseek-net-sync-done',
  /** Настройки DeepSeek перехвачены. */
  deepseekSettingsCaptured: 'ai-cm-deepseek-settings-captured',
  /** Сброс/слив стрима DeepSeek. */
  deepseekStreamFlush: 'ai-cm-deepseek-stream-flush',
  /** Probe состояния стрима DeepSeek. */
  deepseekStreamProbe: 'ai-cm-deepseek-stream-probe',
  /** Ответ probe стрима DeepSeek. */
  deepseekStreamProbeResponse: 'ai-cm-deepseek-stream-probe-response',
  /** Снимок состояния стрима DeepSeek. */
  deepseekStreamState: 'ai-cm-deepseek-stream-state'
} as const;

/** Объединение имён каталога — для типизированных таблиц/диагностики. */
export type AiCmEventName = (typeof AI_CM_EVENTS)[keyof typeof AI_CM_EVENTS];

/** detail события qwenProviderUsage: объект или его JSON-строка (Xray/Firefox). */
export interface AiCmQwenProviderUsageDetail {
  chatId?: string;
  inputTokens?: number;
  ts?: number;
}
