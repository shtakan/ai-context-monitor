/**
 * Типы MAIN-перехватчика Google Search AI (core/google-search-intercept.ts).
 *
 * Ambient: без import/export, чтобы модуль оставался classic-скриптом
 * (ESM-import'ы уже превращают сборку в IIFE-бандл).
 */

type GsaTurn = import('../utils/google-search-folwr-parser').FolwrTurn & { [key: string]: any };

interface GsaMessage {
  role: string;
  text: string;
  hiddenReasoning?: string;
  [key: string]: any;
}

interface GsaDetail {
  convId?: string;
  threadId?: string;
  text: string;
  count: number;
  effectiveLen: number;
  lastMessageText: string;
  modelSlug: string;
  messageTexts: string[];
  messageIds: string[];
  messages: GsaMessage[];
  attachTokens: number;
  attachBreak: { imgTokens: number; docTokens: number; imgCount: number; docCount: number };
  historyComplete: boolean;
  historyCompleteReason?: string;
  [key: string]: any;
}

interface GsaCacheEntry {
  turns: GsaTurn[];
  messages: GsaMessage[];
  snapshot: GsaDetail;
}
