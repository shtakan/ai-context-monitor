/**
 * Типы MAIN-перехватчика Qwen (core/qwen-intercept.ts).
 *
 * Ambient: без import/export, чтобы модуль оставался classic-скриптом
 * (ESM-import'ы уже превращают сборку в IIFE-бандл). Типы payload'ов истории
 * живут в utils/qwen-history-parser.ts и импортируются type-only.
 */

type QwenParsedHistory = import('../utils/qwen-history-parser').QwenParsedHistory;

interface QwenTurn {
  key: string;
  order: number;
  model: string;
  userKey: string;
  answer: string;
  reasoning: string;
  text: string;
  fileText?: string;
  filesOnly: boolean;
  toolChars: number;
  pending?: boolean;
  recoveredFrom?: string;
  recoveredLiveTail?: boolean;
  [key: string]: any;
}

interface QwenUserTurn {
  key: string;
  order?: number;
  text: string;
  fileText?: string;
  filesOnly?: boolean;
  pending?: boolean;
  [key: string]: any;
}

interface QwenHistoryMeta {
  chatId?: string;
  url?: string;
  full?: boolean;
  cursor?: string;
  transport?: string;
  [key: string]: any;
}

interface QwenApplyResult {
  added?: number;
  foreign?: boolean;
  blocked?: string;
  [key: string]: any;
}

interface QwenSnapshotInput {
  usage?: { input?: number; [key: string]: any } | null;
  complete?: boolean;
  partialSoft?: boolean;
  [key: string]: any;
}

interface QwenEmitDetail {
  convId: string;
  text: string;
  count: number;
  dialogText: string;
  dialogChars: number;
  lastMessageText: string;
  modelSlug: string;
  messageTexts: string[];
  messageIds: string[];
  messages: Array<{ role: string; text: string; hiddenReasoning?: string; [key: string]: any }>;
  reasoningTexts: string[];
  reasoningTurns: number;
  attachTokens: number;
  filesPending: number;
  attachBreak: { imgTokens: number; docTokens: number; imgCount: number; docCount: number };
  [key: string]: any;
}

interface QwenParsedSummaryEntry {
  k: string;
  r: string;
  len: number;
  files: number;
}
