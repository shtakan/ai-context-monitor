/**
 * Типы MAIN-перехватчика Claude (core/claude-intercept.ts).
 *
 * Ambient: без import/export, чтобы модуль оставался classic-скриптом
 * (ESM-import уже превращает сборку в IIFE-бандл) и его type-stripped текст
 * совпадал с прежним `.js` байт-в-байт.
 */

interface ClaudeBlock {
  type?: string;
  text?: string;
  thinking?: string;
  thinking_summary?: string;
  input?: any;
  name?: string;
  structured_content?: any;
  display_content?: any;
  content?: any;
  [key: string]: any;
}

interface ClaudeFilePreviewAsset {
  image_width?: number;
  image_height?: number;
  width?: number;
  height?: number;
  [key: string]: any;
}

interface ClaudeFile {
  file_uuid?: string;
  file_name?: string;
  file_kind?: string;
  size_bytes?: number;
  file_size?: number;
  preview_url?: string;
  preview_asset?: ClaudeFilePreviewAsset;
  previewAsset?: ClaudeFilePreviewAsset;
  path?: string;
  extracted_content?: string;
  [key: string]: any;
}

interface ClaudeMessage {
  uuid?: string;
  sender?: string;
  content?: ClaudeBlock[];
  files?: ClaudeFile[];
  attachments?: ClaudeFile[];
  preview_asset?: any;
  [key: string]: any;
}

interface ClaudeHistoryPayload {
  uuid?: string;
  name?: string;
  model?: string;
  chat_messages?: ClaudeMessage[];
  attachments?: any[];
  [key: string]: any;
}

interface ClaudeArtifact {
  name: string;
  mime?: string;
  content?: string;
  turnId?: string;
}

interface ClaudeAttachBreak {
  imgTokens: number;
  docTokens: number;
  imgCount: number;
  docCount: number;
}

interface ClaudeParsedMessage {
  role: string;
  text: string;
  artifacts?: ClaudeArtifact[];
}

interface ClaudeParsed {
  text: string;
  count: number;
  lastText: string;
  modelSlug: string;
  pieces: string[];
  ids: string[];
  uuidIdx: Record<string, number>;
  messages: ClaudeParsedMessage[];
  model: string;
  convId?: string;
  attachTokens?: number;
  attachBreak?: ClaudeAttachBreak;
}

interface ClaudeSSEParsed {
  model: string;
  stopDetected: boolean;
  text: string;
  rateLimit5h: number;
}

interface ClaudeSSEEvent {
  type?: string;
  message?: { model?: string; [key: string]: any };
  delta?: {
    type?: string;
    text?: string;
    thinking?: string;
    thinking_summary?: string;
    [key: string]: any;
  };
  message_limit?: {
    windows?: Record<string, { utilization?: number; [key: string]: any }>;
    [key: string]: any;
  };
  [key: string]: any;
}

interface ClaudeSnapshotDetail {
  text: string;
  count: number;
  lastMessageText: string;
  modelSlug: string;
  messageTexts: string[];
  messageIds: string[];
  messages: ClaudeParsedMessage[];
  convId: string;
  attachTokens: number;
  attachBreak: ClaudeAttachBreak;
  historyComplete: boolean;
  serverTokens: number;
}

interface ClaudePasteEntry {
  text: string;
  ts: number;
}

interface ClaudeApplyFilesStats {
  extrasBlocks: number;
  histAttachCount: number;
}
