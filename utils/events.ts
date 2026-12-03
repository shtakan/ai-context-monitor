/**
 * utils/events.ts — каталог cross-world CustomEvent-имён (P2-3, первый срез).
 *
 * Имена `ai-cm-*` — часть контракта между MAIN- и ISOLATED-мирами: строки
 * диспатчатся в одном модуле и слушаются в другом. Опечатка не ловится `tsc`,
 * поэтому имена собираются здесь; переименовывать их НЕЛЬЗЯ (совместимость
 * старых и новых версий страниц/расширения), только централизовать.
 *
 * Первый срез покрывает Qwen-события. Остальные площадки мигрируются по одной:
 * пока литерал и константа дают одну и ту же строку, смешанное состояние
 * безопасно.
 */

export const AI_CM_EVENTS = {
  /** Смена разговора (SPA); detail не является контрактом. */
  conversationChanged: 'ai-cm-conversation-changed',
  /** Полный снимок истории от перехватчика MAIN-мира. */
  fullHistory: 'ai-cm-full-history',
  /** Восстановленный provider input Qwen (F5/SPA). */
  qwenProviderUsage: 'ai-cm-qwen-provider-usage'
} as const;

/** Объединение имён каталога — для типизированных таблиц/диагностики. */
export type AiCmEventName = (typeof AI_CM_EVENTS)[keyof typeof AI_CM_EVENTS];

/** detail события qwenProviderUsage: объект или его JSON-строка (Xray/Firefox). */
export interface AiCmQwenProviderUsageDetail {
  chatId?: string;
  inputTokens?: number;
  ts?: number;
}
