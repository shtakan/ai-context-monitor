/**
 * utils/events.ts — каталог cross-world CustomEvent-имён (P2-3, первый срез).
 *
 * Имена `ai-cm-*` — часть контракта между MAIN- и ISOLATED-мирами: строки
 * диспатчатся в одном модуле и слушаются в другом. Опечатка не ловится `tsc`,
 * поэтому имена собираются здесь; переименовывать их НЕЛЬЗЯ (совместимость
 * старых и новых версий страниц/расширения), только централизовать.
 *
 * Первый срез покрыл Qwen-события; шаг 1b — общие перехватчики; шаг 2 — PDF.
 * Остальные площадки мигрируются по одной: пока литерал и константа дают одну и
 * ту же строку, смешанное состояние безопасно.
 */

export const AI_CM_EVENTS = {
  /** Смена разговора (SPA); detail не является контрактом. */
  conversationChanged: 'ai-cm-conversation-changed',
  /** Полный снимок истории от перехватчика MAIN-мира. */
  fullHistory: 'ai-cm-full-history',
  /** Восстановленный provider input Qwen (F5/SPA). */
  qwenProviderUsage: 'ai-cm-qwen-provider-usage',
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
  pdfLocalResult: 'ai-cm-pdf-local-result'
} as const;

/** Объединение имён каталога — для типизированных таблиц/диагностики. */
export type AiCmEventName = (typeof AI_CM_EVENTS)[keyof typeof AI_CM_EVENTS];

/** detail события qwenProviderUsage: объект или его JSON-строка (Xray/Firefox). */
export interface AiCmQwenProviderUsageDetail {
  chatId?: string;
  inputTokens?: number;
  ts?: number;
}
