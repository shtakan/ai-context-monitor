/**
 * Типы classic MAIN-модуля AI Studio (core/aistudio/files.ts).
 *
 * Файл ambient: интерфейсы глобальны и доступны модулю без import/export,
 * поэтому сам core/aistudio/files.ts остаётся скриптом (IIFE + UMD-хвост),
 * а его type-stripped текст совпадает с прежним .js байт-в-байт.
 */

interface AfFileRecord {
  chatId: string;
  fileId: string;
  name: string;
  mime: string;
  size: number;
  reason?: string;
  noToken?: boolean;
  text?: string;
  truncated?: boolean;
}

interface AfQueueItem {
  chatId: string;
  fileId: string;
  key: string;
  epoch: number;
  state: 'queued' | 'active';
  startedAt: number;
}

interface AfDrainWaiter {
  requestId: string;
  at: number;
  timer: ReturnType<typeof setTimeout> | null;
}

interface AfStatsCounters {
  queued: number;
  done: number;
  failed: number;
  chars: number;
}

interface AfBindings {
  currentChatId?: string | (() => string);
  diagLine?: (tag: string, fields?: any) => void;
  emitSnapshot?: () => void;
  originalFetch?: typeof fetch;
}

interface AfFetchResult {
  ok: boolean;
  reason?: string;
  body?: string;
}

interface AfMeta {
  ok?: boolean;
  reason?: string;
  name?: string;
  mime?: string;
  size?: number;
}

interface AfFetchOutcome {
  ok?: boolean;
  reason?: string;
  note?: boolean;
  pdf?: boolean;
  text?: string;
  truncated?: boolean;
  meta?: AfMeta;
}

interface AfCapResult {
  text: string;
  truncated: boolean;
}
