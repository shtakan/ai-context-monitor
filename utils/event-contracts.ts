/**
 * utils/event-contracts.ts — runtime-контракты cross-world CustomEvent.
 *
 * №6 (schemas): MAIN-мир диспатчит `ai-cm-full-history`, ISOLATED-мир читает
 * detail без общей типизации (классические interceptors). Здесь — минимальная
 * схема, которую можно проверить в debug-режиме и в тестах. Валидация не
 * бросает и не меняет поток: только возвращает список расхождений.
 */

export interface AiCmFullHistoryMessage {
  role?: string;
  text?: string;
}

export interface AiCmFullHistoryDetail {
  text: string;
  count: number;
  lastMessageText?: string;
  modelSlug?: string;
  messageTexts?: string[];
  messageIds?: Array<string | number>;
  messages?: AiCmFullHistoryMessage[];
  native?: unknown;
  attachTokens?: number;
  attachBreak?: {
    imgTokens?: number;
    docTokens?: number;
    imgCount?: number;
    docCount?: number;
  };
  historyComplete?: boolean;
  serverTokens?: number;
  convId?: string;
  [key: string]: unknown;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isNum(v: unknown): boolean {
  return typeof v === 'number' && isFinite(v);
}

function isIdList(v: unknown): boolean {
  return Array.isArray(v) && v.every((x) => typeof x === 'string' || isNum(x));
}

function isTextList(v: unknown): boolean {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/** Дешёвый runtime-гейт: обязательный конверт снимка. */
export function hasFullHistoryEnvelope(detail: unknown): boolean {
  return isObj(detail) &&
    typeof detail.text === 'string' &&
    isNum(detail.count) &&
    (detail.messages === undefined || Array.isArray(detail.messages));
}

/** Пустой массив — контракт соблюдён; иначе — имена полей с расхождением. */
export function validateFullHistoryDetail(detail: unknown): string[] {
  if (!isObj(detail)) return ['<detail>'];
  const d = detail;
  const out: string[] = [];

  if (typeof d.text !== 'string') out.push('text');
  if (!isNum(d.count) || (d.count as number) < 0) out.push('count');

  if (d.messages !== undefined) {
    if (!Array.isArray(d.messages)) {
      out.push('messages');
    } else {
      for (let i = 0; i < d.messages.length; i++) {
        const m = d.messages[i];
        if (!isObj(m)) {
          out.push('messages[' + i + ']');
          continue;
        }
        if (m.role !== undefined && typeof m.role !== 'string') out.push('messages[' + i + '].role');
        if (m.text !== undefined && typeof m.text !== 'string') out.push('messages[' + i + '].text');
      }
    }
  }

  if (d.messageTexts !== undefined && !isTextList(d.messageTexts)) out.push('messageTexts');
  if (d.messageIds !== undefined && !isIdList(d.messageIds)) out.push('messageIds');

  for (const key of ['lastMessageText', 'modelSlug']) {
    if (d[key] !== undefined && typeof d[key] !== 'string') out.push(key);
  }
  for (const key of ['attachTokens', 'serverTokens']) {
    if (d[key] !== undefined && !isNum(d[key])) out.push(key);
  }
  if (d.historyComplete !== undefined && typeof d.historyComplete !== 'boolean') out.push('historyComplete');

  if (d.attachBreak !== undefined) {
    if (!isObj(d.attachBreak)) {
      out.push('attachBreak');
    } else {
      for (const key of ['imgTokens', 'docTokens', 'imgCount', 'docCount']) {
        if (d.attachBreak[key] !== undefined && !isNum(d.attachBreak[key])) out.push('attachBreak.' + key);
      }
    }
  }

  return out;
}
