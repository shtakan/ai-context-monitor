/**
 * utils/qwen-history-parser.ts — O-39/O-56: разбор payload истории chat.qwen.ai.
 *
 * ВЫНЕСЕНО из core/qwen/intercept.js (Stage 19) без изменения поведения:
 *   - parseQwenHistory — payload истории → { chatId, messages[], nativeNodes[], ... };
 *   - qwenParseFullChain — chat.history.messages + currentId → цепочка parentId;
 *   - helper-семейство: content_list / thinking / tool-extras / files / native-chain.
 *
 * МОДУЛЬ ЧИСТЫЙ: без window, DOM, сети и состояния. Диагностика ядра приходит
 * callback'ом (deps.diag, полный тег — 'qwen-payload-shape' / 'qwen-chain');
 * без callback'а парсер молчит. swallow — глобал MAIN-мира (utils/debug.js),
 * как и в остальных перехватчиках: импорт debug.ts дал бы вторую копию модуля.
 *
 * ПОТРЕБИТЕЛЬ: core/qwen/intercept.js — статический import; esbuild вшивает
 * модуль в тот же MAIN-бандл (build.mjs, MAIN_INTERCEPTS). Регистрация, js[]
 * и порядок загрузки не меняются.
 */

import { normalizeUsage } from './stream-frames.ts';
import type { Usage } from '../types/stream';

/** Диагностический хук ядра: полный тег + поля строки (diagTag). */
export interface QwenHistoryDeps {
  diag?: (tag: string, fields: Record<string, unknown>) => void;
}

/** Сообщение истории, которое ядро превращает в recordTurn. */
export interface QwenHistoryMessage {
  key: string;
  role: 'user' | 'assistant';
  text: string;
  fileText?: string;
  reasoning: string;
  usage: Usage | null;
  model: string;
  parentId: string;
  files: any[];
  toolChars: number;
  pending?: true;
}

/** Узел нативной цепочки для buildNativeChain (включая abandoned/offChain). */
export interface QwenNativeNode {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  text: string;
  fileText?: string;
  reasoning: string;
  hiddenReasoning: string;
  files: any[];
  fileKey: string;
  pending?: true;
  offChain?: true;
}

/** Агрегаты qwen-payload-shape (только диагностика). */
export interface QwenPayloadShape {
  phases: Record<string, number>;
  keysSeen: Record<string, number>;
  otherChars: number;
  otherItems: number;
  extrasNodes: number;
  extrasChars: number;
  nonDialogItems: number;
  nonDialogChars: number;
  samples: string[];
}

/** Результат parseQwenHistory — контракт applyHistoryPayload. */
export interface QwenParsedHistory {
  chatId: string;
  messages: QwenHistoryMessage[];
  nativeNodes: QwenNativeNode[];
  currentId: string;
  nodes: number;
  pendingMessages: number;
  lastAssistantPending: boolean;
  duplicates: number;
  thinkingDuplicates: number;
  reasoningMessages: number;
  chain: boolean;
  truncated: boolean;
}

/** Результат qwenParseFullChain. */
export interface QwenFullChain {
  nodes: any[];
  currentId: string;
  truncated?: boolean;
}

/** Канонический phase reasoning в payload Qwen. */
export const PHASE_THINKING = 'thinking_summary';

// =====================================================================================
// O-39: ПАРСЕР ИСТОРИИ (JSON-ветка). Единственный источник reasoning на пути истории:
// SSE на SPA-переходе/F5 нет вовсе, поэтому ходы собираются из payload эндпоинта истории.
// Форма (измерена): узел-сообщение = { role, content_list:[ {phase, status, extras} ], usage,
// response_id }. Reasoning — extras.summary_thought.content[] ПЕРВОГО phase='thinking_summary'
// элемента (абзацы склеиваются через '\n\n'); response — content не-thinking элементов (APPEND,
// как delta.content живого стрима). Дубль в теле (каждый фрагмент встречается дважды) в текст
// НЕ попадает: побеждает первое вхождение; счётчики уходят в результат, а read-only строку
// qwen-history-duplicate (под гейтом aiCmDebug) печатает ядро — это ИЗМЕРЕНИЕ.
// =====================================================================================
export function contentListOf(node: any): any[] | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node.content_list)) return node.content_list;
  if (Array.isArray(node.contentList)) return node.contentList;
  return null;
}
// Узел-сообщение истории: роль хода И содержимое (content_list[] либо строковый content/text).
export function isHistoryMessageNode(node: any): boolean {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  var role = node.role;
  if (role !== 'user' && role !== 'assistant' && role !== 'system') return false;
  var list = contentListOf(node);
  if (list && list.length) return true;
  // R4: сообщение, состоящее ТОЛЬКО из вложений (content_list пуст), тоже ход:
  // иначе его files[] не доходят до разбора и файл теряется вместе с сообщением.
  if (Array.isArray(node.files) && node.files.length) return true;
  return typeof node.content === 'string' || typeof node.text === 'string';
}
// Обход payload: сообщения собираются в порядке ПОЯВЛЕНИЯ (порядок ключей JSON сохраняется).
// Повторный обход той же ссылки не выполняется (защита от цикла и от общего поддерева).
export function walkHistoryMessages(node: any, out: any[], depth: number, visited: any[]): void {
  if (!node || typeof node !== 'object' || depth > 12) return;
  for (var v = 0; v < visited.length; v++) { if (visited[v] === node) return; }
  visited.push(node);
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) walkHistoryMessages(node[i], out, depth + 1, visited);
    return;
  }
  if (isHistoryMessageNode(node)) out.push(node);
  for (var key in node) {
    if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
    var child = node[key];
    if (child && typeof child === 'object') walkHistoryMessages(child, out, depth + 1, visited);
  }
}
export function historyMessageId(node: any, role: string): string {
  if (!node || typeof node !== 'object') return '';
  // У хода пользователя «свой» идентификатор запроса (fid — тот же ключ, что у live-хода:
  // meta.userKey собирается из payload.messages[].fid), у ответа — response_id (key хода).
  var keys = (role === 'user')
    ? ['fid', 'id', 'message_id', 'msg_id', 'uuid']
    : ['response_id', 'responseId', 'message_id', 'msg_id', 'uuid', 'id', 'fid'];
  for (var i = 0; i < keys.length; i++) {
    var v = node[keys[i]];
    if (typeof v === 'string' && v) return v;
    if (typeof v === 'number') return String(v);
  }
  return '';
}
// ПЕРВОЕ thinking_summary-вхождение списка (спека O-39 п.5) + счётчик ВСЕХ вхождений: второе
// в текст не идёт — это и есть граница «дубль reasoning в payload» (измеряется read-only).
// Уточнение первого вхождения: берётся первое вхождение, у которого ЕСТЬ текст (в истории
// рядом с status='finished' встречается служебная запись с пустым summary_thought — терять
// из-за неё размышление нельзя); если текста нет ни у одного — первое вхождение как есть.
export function thinkingTextOf(item: any): string {
  var extras = item.extras || item.extra || null;
  var thought = extras && extras.summary_thought ? extras.summary_thought.content : null;
  if (Array.isArray(thought)) {
    var parts = [];
    for (var j = 0; j < thought.length; j++) {
      var p = thought[j];
      if (typeof p === 'string' && p) parts.push(p);
      else if (p && typeof p === 'object' && typeof p.content === 'string' && p.content) parts.push(p.content);
    }
    return parts.join('\n\n');           // абзацы summary — разделитель '\n\n' (спека O-39 п.2)
  }
  if (typeof thought === 'string' && thought) return thought;
  // Фолбэк: у thinking_summary-элемента нет extras.summary_thought.content. Только здесь
  // читаем item.content — иначе один и тот же текст склеился бы сам с собой (граница «дубль»).
  if (typeof item.content === 'string' && item.content) return item.content;
  return '';
}
export function historyThinkingOf(list: any[]): { text: string; occurrences: number } {
  var first = null;
  var firstWithText = '';
  var occurrences = 0;
  for (var i = 0; i < list.length; i++) {
    var item = (typeof qwenThinkingItem === 'function') ? qwenThinkingItem(list[i]) : list[i];
    if (!item || typeof item !== 'object') continue;
    if (item.phase !== PHASE_THINKING) continue;
    occurrences++;
    if (!first) first = item;
    if (!firstWithText) firstWithText = thinkingTextOf(item);
  }
  if (!first) return { text: '', occurrences: 0 };
  return { text: firstWithText || thinkingTextOf(first), occurrences: occurrences };
}
// MCP-СИНК (v83): Qwen держит tool-call'ы не в `content`, а в `extras` (`tool_call`/
// `tool_result`/`mcp_call` и их варианты). DOM-адаптер читает те же результаты из скрытых
// панелей `.qwen-mcp-tool-call-panel`, поэтому без этого сеть теряла вклад инструментов
// (92k против 218k DOM при реальных ~126k). Разбор защитный: берутся любые строковые и
// числовые payload-значения, а служебная обвязка (id/status/phase/…) отбрасывается — она
// не является текстом и дала бы недетерминированный шум.
var TOOL_EXTRA_KEYS = ['tool_call', 'toolCall', 'tool_calls', 'toolCalls', 'tool_result',
  'toolResult', 'tool_results', 'toolResults', 'mcp_call', 'mcpCall', 'mcp_tool_call',
  'mcpToolCall', 'function_call', 'functionCall'];
var TOOL_EXTRA_SKIP: Record<string, number> = { status: 1, phase: 1, id: 1, tool_call_id: 1, call_id: 1,
  created_at: 1, timestamp: 1, ts: 1, type: 1, role: 1 };
export function collectToolPayloadText(value: any, parts: string[], depth: number): void {
  if (value == null || depth > 6) return;
  if (typeof value === 'string') {
    var s = value.trim();
    if (s && /[0-9A-Za-z\u00C0-\u024F\u0400-\u04FF\u4E00-\u9FFF]/.test(s)) parts.push(s);
    return;
  }
  if (typeof value === 'number') { parts.push(String(value)); return; }
  if (Array.isArray(value)) {
    for (var i = 0; i < value.length; i++) collectToolPayloadText(value[i], parts, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  for (var key in value) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
    if (TOOL_EXTRA_SKIP[key] === 1) continue;
    collectToolPayloadText(value[key], parts, depth + 1);
  }
}
// Текст tool-вклада узла/элемента extras (пусто — инструментов нет).
export function toolExtrasTextOf(node: any): string {
  if (!node || typeof node !== 'object') return '';
  var extras = node.extras || node.extra || null;
  if (!extras || typeof extras !== 'object') return '';
  var parts: string[] = [];
  for (var i = 0; i < TOOL_EXTRA_KEYS.length; i++) {
    var v = extras[TOOL_EXTRA_KEYS[i]];
    if (v != null) collectToolPayloadText(v, parts, 0);
  }
  return parts.join('\n');
}
// BUG-27 (2026-11-29): панели веб-инструментов Qwen (web_search/web_extractor) и
// служебные записи bio — не переписка. Живой Qwen-чат «Упаковка Spotify»: 8 ходов
// дали 3 397 394 символа tool-выгрузок (84.6% текста), бейдж показывал 118.6%
// при окне 1M; нативные экспорт Qwen эти страницы не содержит. MCP-инструменты
// (read_text_file и т.п.) остаются: их результат — часть контекста диалога.
export function isNonDialogPhase(phase: any): boolean {
  return phase === 'web_search' || phase === 'web_extractor' || phase === 'bio';
}
// Имя веб-инструмента во вложенном extras (tool_call.name / function.name / type).
export function isWebToolName(name: any): boolean {
  if (typeof name !== 'string' || !name) return false;
  return /(?:^|[_\-\s])(?:web[_\-\s]?(?:search\w*|extract\w*|fetch\w*|browse\w*|reader\w*)|browser\w*|search[_\-\s]?(?:web|engine)\w*)(?:$|[_\-\s])/i.test(name);
}
export function extrasContainWebTool(extras: any, depth: number): boolean {
  if (!extras || typeof extras !== 'object' || depth > 3) return false;
  if (Array.isArray(extras)) {
    for (var ai = 0; ai < extras.length; ai++) {
      if (extrasContainWebTool(extras[ai], depth + 1)) return true;
    }
    return false;
  }
  var nameKeys = ['name', 'tool_name', 'toolName', 'function_name', 'functionName', 'type', 'kind'];
  for (var nk = 0; nk < nameKeys.length; nk++) {
    if (isWebToolName(extras[nameKeys[nk]])) return true;
  }
  for (var k in extras) {
    if (!Object.prototype.hasOwnProperty.call(extras, k)) continue;
    var v = extras[k];
    if (v && typeof v === 'object' && extrasContainWebTool(v, depth + 1)) return true;
  }
  return false;
}
// Текст tool-вклада элемента/узла с учётом веб-исключений (BUG-27).
export function dialogToolTextOf(obj: any): string {
  if (!obj || typeof obj !== 'object') return '';
  if (isNonDialogPhase(obj.phase)) return '';
  var extras = obj.extras || obj.extra || null;
  if (extrasContainWebTool(extras, 0)) return '';
  return (typeof toolExtrasTextOf === 'function') ? toolExtrasTextOf(obj) : '';
}
// BUG-27 follow-up (2026-11-29): служебные ходы Qwen и цитаты — не переписка.
// «Вы достигли дневного лимита…» нативный экспорт отдаёт пустым assistant;
// ссылки [[1]]…[[n]] без списка источников тоже не нужны. Чистим ТОЛЬКО fileText:
// метрика продолжает считать полный текст (политика владельца).
export function cleanQwenFileText(text: any): string {
  var s = String(text == null ? '' : text);
  if (!s) return s;
  s = s.replace(/\[\[\d+\]\]/g, '');
  s = s.replace(/(?:Вы достигли дневного лимита|Достигнут дневной лимит|You(?:'ve| have) reached (?:the|your) daily limit|Daily limit reached)[^\n]*/gi, '');
  s = s.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  return s.trim() ? s : '';
}
// Ответ хода истории: не-thinking элементы content_list клеятся APPEND (как delta.content SSE).
// stats (опционально, ТОЛЬКО диагностика qwen-mcp-diag): toolChars — сколько символов хода
// пришло из extras (tool-текст вместе с его внутренними разделителями).
export function historyAnswerOf(list: any[], stats?: { toolChars?: number; webSkipped?: number } | null, cleanOnly?: boolean): string {
  var out = '', fallbackAnswer = '', toolText = '', webSkipped = 0;
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || typeof item !== 'object') continue;
    if (item.phase === PHASE_THINKING || item.phase === 'thinking') continue;
    // cleanOnly=true — текст ДЛЯ ФАЙЛА: веб-панели и bio не входят.
    // cleanOnly=false — текст ДЛЯ МЕТРИКИ: входит всё, что видит модель.
    if (cleanOnly === true && isNonDialogPhase(item.phase)) { webSkipped++; continue; }
    if (typeof item.content === 'string' && item.content) { if (item.phase === 'answer') out += item.content; else fallbackAnswer += item.content; }
    // MCP-синк: tool-call'ы элемента content_list тоже уходят в текст хода.
    var toolItem = (cleanOnly === true)
      ? dialogToolTextOf(item)
      : ((typeof toolExtrasTextOf === 'function') ? toolExtrasTextOf(item) : '');
    if (toolItem) toolText += (toolText ? '\n' : '') + toolItem;
  }
  var answer = out || fallbackAnswer;
  if (stats && typeof stats === 'object') { stats.toolChars = toolText.length; stats.webSkipped = webSkipped; }
  return answer ? (toolText ? (answer + '\n' + toolText) : answer) : toolText;
}
// usage хода истории (спека: usage{input_tokens,output_tokens}) — та же нормализация, что у
// кадров стрима (utils/stream-frames.ts:normalizeUsage); её null — читаем измеренные поля сами.
export function historyUsageOf(node: any): Usage | null {
  var raw = (node && node.usage && typeof node.usage === 'object') ? node.usage : null;
  if (!raw) return null;
  var norm = normalizeUsage(raw);
  if (norm) return norm;
  return {
    input: (typeof raw.input_tokens === 'number') ? raw.input_tokens : null,
    output: (typeof raw.output_tokens === 'number') ? raw.output_tokens : null,
    total: (typeof raw.total_tokens === 'number') ? raw.total_tokens : null,
    reasoning: null,
    cached: null
  };
}
export function historyChatIdOf(node: any): string {
  if (!node || typeof node !== 'object') return '';
  var keys = ['chat_id', 'chatId'];
  for (var i = 0; i < keys.length; i++) {
    if (typeof node[keys[i]] === 'string' && node[keys[i]]) return node[keys[i]];
  }
  return '';
}
// chat_id может лежать и на верхнем уровне payload, и внутри вложенной обёртки — ограниченный
// обход в глубину (URL даёт id в любом случае: historyChatIdFromUrl).
export function findHistoryChatId(node: any, depth: number, visited: any[]): string {
  if (!node || typeof node !== 'object' || depth > 4) return '';
  for (var v = 0; v < visited.length; v++) { if (visited[v] === node) return ''; }
  visited.push(node);
  var direct = historyChatIdOf(node);
  if (direct) return direct;
  for (var key in node) {
    if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
    var child = node[key];
    if (child && typeof child === 'object') {
      var found = findHistoryChatId(child, depth + 1, visited);
      if (found) return found;
    }
  }
  return '';
}
/**
 * R2: вложения сообщения истории. Живой протокол Qwen кладёт их в node.files[]
 * (объект: id/name/url/file_type/size/status/type/file_class); встречается и форма, где
 * ссылка лежит прямо в content_list элементе с url. Разбор защитный: берём всё, что похоже
 * на файл, а нормализацию/отсев мусора делает core/qwen/files.ts (qfRefFromEntry).
 * Пустой массив — вложений нет (поле остаётся, чтобы форма сообщения была стабильной).
 */
export function historyFilesOf(node: any): any[] {
  var out: any[] = [];
  try {
    if (!node || typeof node !== 'object') return out;
    var list = Array.isArray(node.files) ? node.files : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && typeof list[i] === 'object') out.push(list[i]);
    }
    if (!out.length) {
      var cl = contentListOf(node) || [];
      for (var j = 0; j < cl.length; j++) {
        var c = cl[j];
        if (c && typeof c === 'object' && typeof c.url === 'string' && c.url) out.push(c);
      }
    }
  } catch (eFiles) { swallow(eFiles, 'qwen:history-files'); }
  return out;
}

// v98 (диагностика, ТОЛЬКО измерение): форма payload истории — ищем, где лежит tool-текст.
// Агрегаты по content_list: фазы, типы/длины не-answer/thinking контента и ключи extras.
// Нужны, чтобы отличить ОТСУТСТВИЕ tool-текста в сети от его потери при разборе.
export function qwenPayloadShapeOf(nodes: any[]): QwenPayloadShape {
  var phases: Record<string, number> = {}, keysSeen: Record<string, number> = {}, otherChars = 0, otherItems = 0, extrasNodes = 0, extrasChars = 0;
  var nonDialogItems = 0, nonDialogChars = 0;
  var samples: string[] = [];
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    if (!node || typeof node !== 'object' || node.offChain === true || node.role !== 'assistant') continue;
    for (var nk in node) {
      if (!Object.prototype.hasOwnProperty.call(node, nk)) continue;
      keysSeen[nk] = 1;
    }
    var list = contentListOf(node) || [];
    for (var j = 0; j < list.length; j++) {
      var item = list[j];
      if (!item || typeof item !== 'object') continue;
      var ph = (typeof item.phase === 'string' && item.phase) ? item.phase : '(none)';
      phases[ph] = (phases[ph] || 0) + 1;
      if (isNonDialogPhase(ph)) {
        // BUG-27: измеряем, сколько текста/панелей веб-инструментов исключено.
        nonDialogItems++;
        try {
          var ndc = item.content;
          nonDialogChars += (typeof ndc === 'string') ? ndc.length : (ndc && typeof ndc === 'object' ? JSON.stringify(ndc).length : 0);
          var nde = item.extras || item.extra;
          nonDialogChars += nde && typeof nde === 'object' ? JSON.stringify(nde).length : 0;
        } catch (eNd) { swallow(eNd, 'qwen:payload-shape-nondialog'); }
        continue;
      }
      if (ph === PHASE_THINKING || ph === 'thinking' || ph === 'answer') continue;
      otherItems++;
      var c = item.content;
      var kind = Array.isArray(c) ? 'array' : typeof c;
      var len = (typeof c === 'string') ? c.length : (c && typeof c === 'object' ? JSON.stringify(c).length : 0);
      otherChars += len;
      var exk = '';
      if (item.extras && typeof item.extras === 'object') exk = Object.keys(item.extras).join('+');
      if (samples.length < 10) samples.push(ph + ':' + kind + ':' + len + ':extras=' + (exk || '-'));
    }
    var ex = toolExtrasTextOf(node);
    if (ex) { extrasNodes++; extrasChars += ex.length; }
  }
  return { phases: phases, keysSeen: keysSeen, otherChars: otherChars, otherItems: otherItems, extrasNodes: extrasNodes, extrasChars: extrasChars, nonDialogItems: nonDialogItems, nonDialogChars: nonDialogChars, samples: samples };
}
/**
 * payload истории → { chatId, messages[], nativeNodes[], nodes, duplicates, ... }.
 * messages[] — ходы role user/assistant в порядке появления; повтор узла с тем же id
 * отбрасывается (первое вхождение побеждает — спека O-39 п.5).
 */
export function parseQwenHistory(payload: unknown, deps?: QwenHistoryDeps): QwenParsedHistory {
  var nodes: any[] = [], chain = false, chainTruncated = false, fullParsed = (typeof qwenParseFullChain === 'function') ? qwenParseFullChain(payload, deps) : null;
  if (fullParsed && fullParsed.nodes && fullParsed.nodes.length) { nodes = fullParsed.nodes; chain = true; chainTruncated = fullParsed.truncated === true; } else { try { walkHistoryMessages(payload, nodes, 0, []); } catch (eWalk) { nodes = []; } }
  var messages: QwenHistoryMessage[] = [];
  // Stage 6: узлы для buildNativeChain. В отличие от messages сюда попадают и
  // abandoned-узлы (offChain), чтобы активную ветку выбрал чистый коллектор
  // по currentId/parentId, а не порядок словаря.
  var nativeNodes: QwenNativeNode[] = [];
  var seen: Record<string, number> = {};
  var chatId = '';
  var duplicates = 0;
  var thinkingDuplicates = 0;
  var reasoningMessages = 0;
  // BUG-25: Qwen может отдать последний assistant ещё не финализированным
  // (done=false, content/content_list пусты) — особенно после F5, когда живой
  // SSE-ход потерян, а история ещё не дописана. Это НЕ пустой завершённый ход
  // (R4): такой узел обязан дойти до снимка с флагом pending, иначе файл молча
  // теряет последний ответ и объявляет себя полным (55 из 56 сообщений).
  var pendingMessages = 0;
  var lastAssistantPending = false;
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    var nodeOffChain = node.offChain === true;
    var role: 'user' | 'assistant' | '' = (node.role === 'user') ? 'user' : ((node.role === 'assistant') ? 'assistant' : '');
    if (!role) continue;
    var nodePending = (role === 'assistant' && node.done === false);
    if (!nodeOffChain && role === 'assistant') lastAssistantPending = nodePending;
    if (nodePending && !nodeOffChain) pendingMessages++;
    if (!chatId && !nodeOffChain) chatId = historyChatIdOf(node);
    var list = contentListOf(node) || [];
    var thinking = historyThinkingOf(list); var nodeReasoning = (typeof qwenReasoningOf === 'function') ? qwenReasoningOf(node) : '';
    var reasoningText = nodeReasoning || thinking.text || '';
    if (!nodeOffChain && thinking.occurrences > 1) thinkingDuplicates++;
    // Диагностика qwen-mcp-diag: сколько символов хода дал tool-вклад extras. Счётчик
    // пополняется здесь же, где текст собирается, — иначе пришлось бы угадывать по подстроке.
    var toolStats = { toolChars: 0 };
    var text = historyAnswerOf(list, toolStats);
    if (!text && typeof node.content === 'string') text = node.content;
    if (!text && typeof node.text === 'string') text = node.text;
    // BUG-27: второй, чистый текст — БЕЗ веб-панелей/bio. Идёт только в файл;
    // метрика (text/base) остаётся полной, как просил владелец («считать всё»).
    var fileText = historyAnswerOf(list, null, true);
    if (!fileText && typeof node.content === 'string' && node.content) {
      fileText = (role === 'assistant') ? cleanQwenFileText(node.content) : node.content;
    }
    if (!fileText && typeof node.text === 'string' && node.text) {
      fileText = (role === 'assistant') ? cleanQwenFileText(node.text) : node.text;
    }
    if (role === 'assistant') fileText = cleanQwenFileText(fileText);
    // MCP-синк: tool-results УРОВНЯ СООБЩЕНИЯ (extras узла, не content_list). Дубликат
    // (тот же текст уже пришёл из элементов списка) не добавляется повторно.
    var nodeToolsFull = (typeof toolExtrasTextOf === 'function') ? toolExtrasTextOf(node) : '';
    if (nodeToolsFull && text.indexOf(nodeToolsFull) === -1) {
      // '\n' перед вставкой — часть tool-вклада (разделитель extras), тоже считаем.
      toolStats.toolChars += nodeToolsFull.length + (toolStats.toolChars > 0 ? 1 : 0);
      text = text ? (text + '\n' + nodeToolsFull) : nodeToolsFull;
    }
    // BUG-27: в файл — только диалоговый вклад; веб-инструменты хода исключены.
    var nodeHasWeb = false;
    for (var wi = 0; wi < list.length; wi++) {
      if (isNonDialogPhase(list[wi] && list[wi].phase)) { nodeHasWeb = true; break; }
    }
    var nodeToolsFile = nodeHasWeb ? '' : dialogToolTextOf(node);
    if (nodeToolsFile && nodeToolsFile !== nodeToolsFull && fileText.indexOf(nodeToolsFile) === -1) {
      fileText = fileText ? (fileText + '\n' + nodeToolsFile) : nodeToolsFile;
    }
    // fileText может быть намеренно пустым (служебный ход лимита) — fallback на text
    // здесь запрещён, иначе notice вернётся в файл. Пустой assistant совпадает с native.
    var id = historyMessageId(node, role);
    // id узла для parentId-цепочки: платформенный node.id, а не fid/response_id
    // (historyMessageId выбирает ключ хода; parentId всегда ссылается на node.id).
    var chainId = (typeof node.id === 'string' && node.id) ? node.id : id;
    var chainParentId = (typeof node.parentId === 'string' && node.parentId)
      ? node.parentId
      : ((typeof node.parent_id === 'string' && node.parent_id) ? node.parent_id : null);
    var nodeFiles = historyFilesOf(node);
    if (chainId) {
      nativeNodes.push({
        id: chainId,
        parentId: chainParentId,
        role: role,
        text: text,
        // Текст для файла (без веб-панелей). Нет ключа, если совпадает с text.
        fileText: (fileText !== text) ? fileText : undefined,
        reasoning: reasoningText,
        hiddenReasoning: reasoningText,
        files: nodeFiles,
        // Ключ очереди вложений (msg.key/recordTurn userKey), а не node.id:
        // по нему qfSectionsFor отдаёт текст файлов при сборке снимка.
        fileKey: id,
        pending: nodePending ? true : undefined,
        offChain: nodeOffChain ? true : undefined
      });
    }
    // O-61: abandoned — не в messages/turns, но остаётся в nativeNodes для коллектора.
    if (nodeOffChain) continue;
    var dedupeKey = id || (role + '\u0000' + text + '\u0000' + (nodeReasoning || thinking.text));
    if (seen[dedupeKey] === 1) { duplicates++; continue; }   // первое вхождение побеждает
    seen[dedupeKey] = 1;
    if (nodeReasoning || thinking.text) reasoningMessages++;
    messages.push({
      key: id,
      role: role,
      text: text,
      fileText: (fileText !== text) ? fileText : undefined,
      reasoning: nodeReasoning || thinking.text,
      usage: historyUsageOf(node),
      model: (typeof node.model === 'string') ? node.model : '',
      parentId: (typeof node.parent_id === 'string') ? node.parent_id
        : ((typeof node.parentId === 'string') ? node.parentId : ''),
      // R2: вложения хода. Уходят в core/qwen/files.ts уже на recordTurn (ниже).
      files: nodeFiles,
      // v97 (диагностика qwen-mcp-diag): символы tool-вклада extras в тексте хода.
      toolChars: toolStats.toolChars,
      // BUG-25: ход истории ещё не финализирован платформой (done=false).
      pending: nodePending ? true : undefined
    });
  }
  if (!chatId) chatId = findHistoryChatId(payload, 0, []) || (((payload as any) && (payload as any).data && (payload as any).data.id) || '');
  try {
    var shape = qwenPayloadShapeOf(nodes);
    var phParts = [];
    for (var phKey in shape.phases) { if (Object.prototype.hasOwnProperty.call(shape.phases, phKey)) phParts.push(phKey + '=' + shape.phases[phKey]); }
    var keyParts = [];
    for (var kk in shape.keysSeen) { if (Object.prototype.hasOwnProperty.call(shape.keysSeen, kk)) keyParts.push(kk); }
    if (deps && typeof deps.diag === 'function') deps.diag('qwen-payload-shape', {
      ts: Date.now(), nodes: nodes.length, messages: messages.length, chain: chain ? 1 : 0,
      phases: phParts.join(',') || '(none)', keys: keyParts.join('+') || '(none)',
      otherItems: shape.otherItems, otherChars: shape.otherChars,
      extrasNodes: shape.extrasNodes, extrasChars: shape.extrasChars,
      nonDialogItems: shape.nonDialogItems, nonDialogChars: shape.nonDialogChars,
      samples: (shape.samples.join('|') || '(none)').slice(0, 500)
    });
  } catch (eShape) { swallow(eShape, 'qwen:payload-shape'); }
  // BUG-25 (диагностика, только измерение): хвост истории не финализирован.
  // Строка живёт под гейтом aiCmDebug; без него — ни вызова, ни строки.
  if (pendingMessages > 0 || lastAssistantPending) {
    try {
      if (deps && typeof deps.diag === 'function') deps.diag('qwen-history-tail', {
        ts: Date.now(), pending: pendingMessages, last: lastAssistantPending ? 1 : 0,
        chain: chain ? 1 : 0, doneFalse: pendingMessages > 0 ? 1 : 0,
        currentId: String((fullParsed && fullParsed.currentId) || '').slice(0, 8)
      });
    } catch (eTailDiag) { swallow(eTailDiag, 'qwen:history-tail-diag'); }
  }
  return {
    chatId: chatId,
    messages: messages,
    nativeNodes: nativeNodes,
    currentId: (fullParsed && typeof fullParsed.currentId === 'string') ? fullParsed.currentId : '',
    nodes: nodes.length,
    pendingMessages: pendingMessages,
    lastAssistantPending: lastAssistantPending,
    duplicates: duplicates,
    thinkingDuplicates: thinkingDuplicates,
    reasoningMessages: reasoningMessages, chain: chain,
    truncated: chainTruncated
  };
}

export function qwenContentText(raw: any): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    var parts = [];
    for (var i = 0; i < raw.length; i++) {
      var p = raw[i];
      if (typeof p === 'string' && p) parts.push(p);
      else if (p && typeof p === 'object' && typeof p.content === 'string' && p.content) parts.push(p.content);
    }
    return parts.join('\n\n');
  }
  if (raw && typeof raw === 'object' && typeof raw.content === 'string') return raw.content;
  return '';
}
// phase='thinking' полного ответа приводим к канонической фазе thinking_summary.
export function qwenThinkingItem(item: any): any {
  if (!item || typeof item !== 'object') return item;
  if (item.phase !== 'thinking') return item;
  return {
    phase: PHASE_THINKING,
    content: (typeof item.content === 'string' && item.content) ? item.content
      : ((typeof item.reasoning_content === 'string') ? item.reasoning_content : ''),
    extras: item.extras || item.extra || null
  };
}
// reasoning полного ответа: отдельное поле reasoning_content (строка/массив) приоритетнее
// content_list phase='thinking' — оно не зависит от разметки.
export function qwenReasoningOf(node: any): string {
  if (!node || typeof node !== 'object') return '';
  var raw = node.reasoning_content;
  if (raw == null) raw = node.reasoningContent;
  return qwenContentText(raw);
}
// chat.history.messages (словарь) + currentId → цепочка предков от корня к currentId.
// Узлы вне цепочки не теряем: дописываем в порядке ключей словаря.
export function qwenParseFullChain(payload: unknown, deps?: QwenHistoryDeps): QwenFullChain {
  type FullChainRef = { messages: Record<string, any>; currentId: string };
  function nodeIdOf(node: any) {
    if (!node || typeof node !== 'object') return '';
    var keys = ['id', 'message_id', 'msg_id', 'uuid', 'response_id', 'fid'];
    for (var i = 0; i < keys.length; i++) {
      var v = node[keys[i]];
      if (typeof v === 'string' && v) return v;
      if (typeof v === 'number') return String(v);
    }
    return '';
  }
  function parentIdOf(node: any) {
    if (!node || typeof node !== 'object') return '';
    if (typeof node.parentId === 'string') return node.parentId;
    if (typeof node.parent_id === 'string') return node.parent_id;
    return '';
  }
  var found: FullChainRef | null = null;
  var seenRoots: any[] = [];
  function scan(node: any, depth: number) {
    if (found || !node || typeof node !== 'object' || depth > 6) return;
    for (var v = 0; v < seenRoots.length; v++) { if (seenRoots[v] === node) return; }
    seenRoots.push(node);
    var hist = node.history;
    if (hist && typeof hist === 'object' && hist.messages &&
      typeof hist.messages === 'object' && !Array.isArray(hist.messages)) {
      var cid = (typeof hist.currentId === 'string' && hist.currentId)
        ? hist.currentId
        : ((typeof hist.current_id === 'string' && hist.current_id) ? hist.current_id : '');
      if (cid) { found = { messages: hist.messages, currentId: cid }; return; }
    }
    for (var key in node) {
      if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
      var child = node[key];
      if (child && typeof child === 'object') scan(child, depth + 1);
    }
  }
  try { scan(payload, 0); } catch (eScan) { swallow(eScan, 'qwen:full-chain-scan'); }
  if (!found) return { nodes: [], currentId: '' };
  var chain = found as FullChainRef;
  var byKey: Record<string, any> = {}, byId: Record<string, any> = {}, keys: string[] = [];
  for (var key in chain.messages) {
    if (!Object.prototype.hasOwnProperty.call(chain.messages, key)) continue;
    var node = chain.messages[key];
    if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
    byKey[key] = node;
    var id = nodeIdOf(node);
    if (id && !byId[id]) byId[id] = node;
    keys.push(key);
  }
  function resolve(ref: string) { return ref ? (byKey[ref] || byId[ref] || null) : null; }
  // O-61: узел вне цепочки — копия с offChain:true, а не мутация payload (тело ответа
  // может разбираться повторно). Флаг переживает разбор и режет messages (parseQwenHistory).
  function markOffChain(node: any) {
    var copy: any = {};
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) copy[k] = node[k];
    }
    copy.offChain = true;
    return copy;
  }
  var seq: any[] = [], visited: any[] = [], cur = chain.currentId, truncated = false;
  while (cur) {
    var curNode = resolve(cur);
    // Битый parentId / цикл: цепочка не дошла до корня. Ветвление тогда недоказано —
    // R1: НИЧЕГО не помечаем off-chain (все узлы остаются в messages, потери нет).
    if (!curNode || visited.indexOf(curNode) !== -1) { truncated = true; break; }
    visited.push(curNode); seq.push(curNode); cur = parentIdOf(curNode);
  }
  if (!seq.length) return { nodes: [], truncated: truncated, currentId: chain.currentId };
  seq.reverse();
  var chainLen = seq.length;
  for (var i = 0; i < keys.length; i++) {
    var extra = byKey[keys[i]];
    if (visited.indexOf(extra) === -1) {
      visited.push(extra);
      seq.push(truncated ? extra : markOffChain(extra));
    }
  }
  // BUG-23 (диагностика): какой лист выбран, дошла ли цепочка до корня и сколько
  // узлов ушло в хвост. Без этих полей нельзя отличить «старый currentId» от
  // «truncated-цепочки» — оба случая дают лишний ход в конце экспорта.
  try {
    var offCount = 0;
    for (var oi = 0; oi < seq.length; oi++) { if (seq[oi] && seq[oi].offChain === true) offCount++; }
    function idTail(from: number, to: number) {
      var out: string[] = [];
      for (var ti = from; ti < to && ti < seq.length; ti++) {
        var tid = nodeIdOf(seq[ti]);
        out.push(String(tid || '').slice(0, 8));
      }
      return out.join(',');
    }
    if (deps && typeof deps.diag === 'function') deps.diag('qwen-chain', {
      cur: String(chain.currentId || '').slice(0, 8),
      chain: chainLen,
      total: keys.length,
      extra: seq.length - chainLen,
      truncated: truncated ? 1 : 0,
      off: offCount,
      chainTail: idTail(Math.max(0, chainLen - 3), chainLen),
      tail: idTail(Math.max(0, seq.length - 3), seq.length)
    });
  } catch (eChainDiag) { swallow(eChainDiag, 'qwen:chain-diag'); }
  return { nodes: seq, truncated: truncated, currentId: chain.currentId };
}
