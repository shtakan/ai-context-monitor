/**
 * Чистые функции для перехватчика ChatGPT (core/page-intercept.js).
 * ESM-модуль (Roadmap Ph2): UMD-хвост (window.ChatGPTConversationParser и
 * CommonJS-блок) снят, потребители импортируют именованные экспорты —
 * core/page-intercept.js (MAIN-бандл esbuild), options/options.js (архив) и
 * тесты (tests/helpers/load-esm.js → loadEsmModule).
 *
 * Задачи:
 *  1. Навигация /c/<id>: getConvIdFromPath + shouldResetConversationOnNav (O-34: смена
 *     контекста, включая ПОТЕРЮ id) — определение смены чата в SPA (нужно, чтобы
 *     индикатор/экспорт не «перетекали» из прошлого чата в новый). Прежний
 *     shouldResetChatConversation («только новый непустой id») сохранён 1:1.
 *  2. Потеря первого обмена: orderChatGPTMapping линеаризует mapping по parent/children
 *     (не по порядку ключей объекта и не по create_time), поэтому голова диалога —
 *     первый user-ход — не теряется.
 *  3. Санация сырых маркеров: sanitizeChatGPTText вырезает [entity][…] и [cite:…]
 *     (включая [cite:turn0searchN]).
 */

// ESM (Roadmap Ph2): раньше swallowSoft приходил глобалом из utils/debug.ts (js[]
// MAIN-регистрации). Теперь модуль втягивается статическим import'ом.
import { swallowSoft } from './debug.ts';

/** Роль автора хода в ChatGPT mapping. */
export type ChatGptRole = 'user' | 'assistant' | 'system' | 'tool';

/** Ход, извлечённый из ChatGPT mapping (текст лежит в content, не в text). */
export interface Message {
  /** Роль автора: user/assistant (system/tool отфильтрованы). */
  role: 'user' | 'assistant';
  /** Санированный текст сообщения. */
  content: string;
}

/** Автор хода в mapping ChatGPT. */
export interface ChatGptAuthor {
  role?: string;
  name?: string | null;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Объектный part контента (audio_transcription и т.п.). */
export interface ChatGptContentPart {
  text?: string;
  [key: string]: unknown;
}

/** Контент хода: parts — строки или объекты с text. */
export interface ChatGptContent {
  content_type?: string;
  parts?: Array<string | ChatGptContentPart>;
  [key: string]: unknown;
}

/** Сообщение внутри узла mapping. */
export interface ChatGptMappingMessage {
  id?: string;
  author?: ChatGptAuthor;
  create_time?: number | null;
  content?: ChatGptContent;
  [key: string]: unknown;
}

/** Узел mapping: parent/children задают хронологию диалога. */
export interface ChatGptMappingNode {
  id?: string;
  parent?: string | null;
  children?: string[];
  message?: ChatGptMappingMessage | null;
  [key: string]: unknown;
}

/** Разобранный JSON разговора ChatGPT (conversation endpoint). */
export interface ChatGptConversationJson {
  conversation_id?: string;
  title?: string;
  create_time?: number | null;
  update_time?: number | null;
  mapping?: Record<string, ChatGptMappingNode>;
  model_slug?: string;
  tokens?: number;
  [key: string]: unknown;
}

/** Результат разбора полного ChatGPT-разговора. */
export interface ChatGptConversationResult {
  /** Ходы в хронологическом порядке. */
  messages: Message[];
  /** Модель разговора (фолбэк — CHATGPT_DEFAULT_MODEL). */
  model: string;
  /** Значение json.tokens (0, если его нет). */
  tokens: number;
}

/** Модель по умолчанию, если в разговоре нет model_slug. */
var CHATGPT_DEFAULT_MODEL = 'gpt-4o';

// ---- 1. Навигация /c/<id> ----

/**
 * Идентификатор разговора из пути /c/<id>.
 * @param {string|null|undefined} pathname Путь страницы (обычно location.pathname).
 * @returns {string} id разговора или '' (нет совпадения / путь не строка).
 */
export function getConvIdFromPath(pathname: string | null | undefined): string {
  try {
    var m = String(pathname || '').match(/\/c\/([A-Za-z0-9_-]+)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

/**
 * Сброс нужен только когда появился НОВЫЙ непустой id чата, отличный от предыдущего.
 * Контракт сохранён 1:1 (пин tests/adapters/chatgpt-conversation-parser.test.js):
 * уход на URL без /c/<id> этот предикат НЕ покрывает — для навигации есть решение ниже.
 * @param {string|null|undefined} prevId Прежний id разговора.
 * @param {string|null|undefined} newId Новый id разговора.
 * @returns {boolean} true — появился другой непустой id.
 */
export function shouldResetChatConversation(prevId: string | null | undefined, newId: string | null | undefined): boolean {
  if (!newId) return false;
  return prevId !== newId;
}

/**
 * O-34 (N1): решение о сбросе на НАВИГАЦИИ — надмножество предиката выше.
 * Уход с /c/<id> на URL без разговора (корень чата, /gpts, новый чат) — тоже смена
 * контекста: остаточные значения прошлой сессии (виджет, бейдж, снимок попапа) обязаны
 * быть сброшены, а не проигнорированы. Возврат: true — контекст разговора изменился
 * (в т.ч. появление id, смена id, ПОТЕРЯ id); false — тот же контекст (id совпал,
 * в т.ч. '' → '').
 * @param {string|null|undefined} prevId Прежний id разговора.
 * @param {string|null|undefined} newId Новый id разговора.
 * @returns {boolean} true — контекст разговора изменился (сравнение нормализованных строк).
 */
export function shouldResetConversationOnNav(prevId: string | null | undefined, newId: string | null | undefined): boolean {
  var p = (prevId == null) ? '' : String(prevId);
  var n = (newId == null) ? '' : String(newId);
  return p !== n;
}

// ---- 3. Санация маркеров ----

/**
 * Санация сырых маркеров ответа ChatGPT: живые маркеры обёрнуты в PUA-символы Unicode
 * (U+E200/U+E202/U+E201), регулярки по брекетам их не видят — PUA-токен вырезается
 * целиком (cite/entity/image_group + полезная нагрузка), затем добиваются одиночные PUA,
 * legacy [entity][…] и [cite:…].
 * @param {string} s Сырой текст ответа.
 * @returns {string} Текст без маркеров; двойные пробелы схлопнуты.
 */
export function sanitizeChatGPTText(s: any): string {
  if (typeof s !== 'string') return s;
  return String(s)
    // PUA entity: заменяем токен на «видимый» текст (2-й элемент массива ["тип","видимый","описание"]).
    .replace(/\uE200entity\uE202([^\uE200\uE201]*?)\uE201/g, function (_m, payload) {
      try {
        var arr = JSON.parse(payload);
        if (Array.isArray(arr) && arr.length > 1 && typeof arr[1] === 'string' && arr[1]) return arr[1];
      } catch (e) { swallowSoft(e, 'chatgpt-utils:sanitizeChatGPTText-entity'); }
      // фолбэк: второй quoted-фрагмент, если payload не валидный JSON-массив
      try {
        var mt = String(payload).match(/"([^"]+)"/g);
        if (mt && mt.length > 1) {
          var v = mt[1].replace(/^"|"$/g, '');
          if (v) return v;
        }
      } catch (e2) { }
      return '';
    })
    .replace(/\uE200(?:cite|image_group)\uE202[^\uE200\uE201]*?\uE201/g, '') // PUA cite/image_group целиком
    .replace(/[\uE000-\uF8FF]/g, '')        // остаточные PUA-символы
    .replace(/\[entity\](?:\[[^\]]*\])+/g, '') // legacy [entity][...]
    .replace(/\[entity\]/g, '')              // одиночный legacy [entity]
    .replace(/\[cite:[^\]]*\]/g, '')         // legacy [cite:...], в т.ч. [cite:turn0searchN]
    // BIG-01 (2.1.5): сырой маркер файловой цитаты ChatGPT (`fileciteturn0file0L1-L3`)
    // в тексте ответа — служебный токен, в UI он рендерится как чип, в экспорте не нужен.
    .replace(/fileciteturn\d+file\d+L\d+-L\d+/g, '')
    .replace(/[ \t]{2,}/g, ' ');
}

// ---- 2. Линеаризация mapping по parent/children ----

/**
 * Линеаризация ChatGPT mapping по parent/children. ChatGPT mapping: каждый узел
 * { id, parent, children, message }. Корень — узел с parent === null/undefined; обход
 * DFS от корня по children (порядок children из mapping авторитетен). При отсутствии
 * parent/children — фолбэк на create_time, затем на порядок ключей.
 * @param {Record<string, any>|null|undefined} mapping Объект mapping разговора.
 * @returns {string[]} Ключи mapping в хронологическом порядке (голова = первый user).
 */
export function orderChatGPTMapping(mapping: any): string[] {
  var keys = Object.keys(mapping || {});
  if (!keys.length) return [];

  var byId: Record<string, string> = {};   // nid → ключ mapping
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var n = mapping[k];
    var nid = (n && n.id != null) ? String(n.id) : k;
    byId[nid] = k;
  }

  var hasParent = false;
  var hasChildren = false;
  for (var p = 0; p < keys.length; p++) {
    var np = mapping[keys[p]];
    if (np && np.parent !== undefined) hasParent = true;
    if (np && Array.isArray(np.children) && np.children.length) hasChildren = true;
  }

  // children по указателю parent (универсально для ChatGPT)
  var childrenOf: Record<string, string[]> = {};
  for (var c0 = 0; c0 < keys.length; c0++) childrenOf[keys[c0]] = [];
  var roots: string[] = [];
  for (var m = 0; m < keys.length; m++) {
    var kk = keys[m];
    var nn = mapping[kk];
    var pid = (nn && nn.parent != null) ? String(nn.parent) : null;
    var pk = pid ? (byId[pid] || pid) : null;
    if (pk) {
      if (childrenOf[pk]) childrenOf[pk].push(kk);
    } else if (hasParent) {
      roots.push(kk);
    }
  }

  if (!hasParent) {
    // Нет поля parent: либо children, либо create_time, либо порядок ключей.
    if (hasChildren) {
      var isChild: Record<string, boolean> = {};
      for (var c1 = 0; c1 < keys.length; c1++) {
        var n1 = mapping[keys[c1]];
        if (n1 && Array.isArray(n1.children)) {
          for (var c2 = 0; c2 < n1.children.length; c2++) {
            var cid = String(n1.children[c2]);
            isChild[byId[cid] || cid] = true;
          }
        }
      }
      roots = keys.filter(function (k) { return !isChild[k]; });
      if (!roots.length) roots = [keys[0]];
    } else {
      return keys.slice().sort(function (a, b) {
        var ca = (mapping[a] && mapping[a].message && mapping[a].message.create_time) || 0;
        var cb = (mapping[b] && mapping[b].message && mapping[b].message.create_time) || 0;
        return ca - cb;
      });
    }
  }

  // Голова = корень с минимальным create_time. При висячих parent (несколько
  // корней) это гарантирует, что истинная голова диалога идёт первой.
  roots.sort(function (a, b) {
    var ca = (mapping[a] && mapping[a].message && mapping[a].message.create_time) || 0;
    var cb = (mapping[b] && mapping[b].message && mapping[b].message.create_time) || 0;
    return ca - cb;
  });

  var out: string[] = [];
  var visited: Record<string, boolean> = {};
  /** DFS-обход: k — ключ mapping (строкой), visited защищает от повторного входа. */
  function walk(k: string): void {
    if (!k || visited[k] || mapping[k] === undefined) return;
    visited[k] = true;
    out.push(k);
    var ch = childrenOf[k] || [];
    if (mapping[k] && Array.isArray(mapping[k].children) && mapping[k].children.length) {
      // порядок из mapping.children авторитетен, когда он есть
      ch = mapping[k].children.map(function (cid: unknown): string { return byId[String(cid)] || String(cid); });
    }
    for (var w = 0; w < ch.length; w++) walk(ch[w]);
  }
  for (var r = 0; r < roots.length; r++) walk(roots[r]);
  for (var u = 0; u < keys.length; u++) if (!visited[keys[u]]) out.push(keys[u]);
  return out;
}

/**
 * Активная ветка ChatGPT: от `current_node` к корню по `parent`.
 *
 * `orderChatGPTMapping` обходит ВСЕ ветки DFS (нужен архиву), поэтому после
 * редактирования/регенерации в экспорт попадали abandoned-ходы. Здесь — только
 * предки текущего листа, oldest→newest. Битый current_node/parent/цикл → null:
 * вызывающий сохраняет прежний DFS-фолбэк.
 * @param {Record<string, any>|null|undefined} mapping Объект mapping разговора.
 * @param {string|null|undefined} currentNode id листа (current_node).
 * @returns {string[]|null} Ключи mapping активной ветки или null.
 */
export function orderChatGPTMappingFromCurrent(mapping: any, currentNode: string | null | undefined): string[] | null {
  try {
    var curId = String(currentNode || '');
    if (!curId || !mapping || typeof mapping !== 'object') return null;
    var keys = Object.keys(mapping);
    if (!keys.length) return null;
    var byId: Record<string, string> = {};
    for (var i = 0; i < keys.length; i++) {
      var node = mapping[keys[i]];
      var nid = (node && node.id != null) ? String(node.id) : keys[i];
      byId[nid] = keys[i];
    }
    var curKey = byId[curId] || (mapping[curId] ? curId : '');
    if (!curKey) return null;
    var out: string[] = [];
    var seen: Record<string, boolean> = {};
    while (curKey) {
      if (seen[curKey]) return null;             // цикл
      seen[curKey] = true;
      out.push(curKey);
      var n = mapping[curKey];
      if (!n || n.parent == null) break;
      var pid = String(n.parent);
      var parentKey = byId[pid] || (mapping[pid] ? pid : '');
      if (!parentKey) return null;               // обрыв цепочки
      curKey = parentKey;
    }
    out.reverse();
    return out;
  } catch (eOrderCurrent) {
    swallowSoft(eOrderCurrent, 'chatgpt-parser:order-current');
    return null;
  }
}

/**
 * Полный парсер (для тестов и потенциального переиспользования): messages в
 * хронологическом порядке, голова = первый user, с санацией маркеров.
 * @param {any} json Сырой ответ ChatGPT (mapping/model_slug/tokens).
 * @returns {ChatGptConversationResult} Ходы, модель и счётчик токенов.
 */
export function parseChatGPTConversation(json: any): ChatGptConversationResult {
  var messages: Message[] = [];
  var model = '';
  var tokens = 0;

  try {
    if (!json || typeof json !== 'object') {
      return { messages: [], model: CHATGPT_DEFAULT_MODEL, tokens: 0 };
    }
    if (json.model_slug) model = json.model_slug;
    if (typeof json.tokens === 'number') tokens = json.tokens;

    var mapping = json.mapping || {};
    var keys = orderChatGPTMapping(mapping);
    for (var i = 0; i < keys.length; i++) {
      var node = mapping[keys[i]];
      var msg = node && node.message;
      if (!msg || !msg.content) continue;
      var role = msg.author && msg.author.role;
      if (role === 'system' || role === 'tool') continue;
      // BIG-01 (2.1.5): tool-узлы без роли tool (tool_result/tool_use) — не реплики диалога.
      var nodeMetaTool = msg.metadata || {};
      if (nodeMetaTool.is_tool === true || nodeMetaTool.tool_name || nodeMetaTool.tool_call_id) continue;
      var nodeContentType = msg.content && typeof msg.content.content_type === 'string'
        ? msg.content.content_type : '';
      if (nodeContentType === 'tool_result' || nodeContentType === 'tool_use'
        || nodeContentType === 'function_call' || nodeContentType === 'function_result') continue;
      var parts = msg.content.parts || [];
      var contentPieces = [];
      for (var j = 0; j < parts.length; j++) {
        if (typeof parts[j] === 'string') {
          contentPieces.push(sanitizeChatGPTText(parts[j]));
        } else if (parts[j] && typeof parts[j] === 'object' && typeof parts[j].text === 'string') {
          // Текст в объектных part (напр. audio_transcription "Привет.").
          contentPieces.push(sanitizeChatGPTText(parts[j].text));
        }
      }
      var content = contentPieces.join('\n').trim();
      if (content) {
        messages.push({
          role: role === 'assistant' ? 'assistant' : 'user',
          content: content
        });
      }
    }
  } catch (e) {
    swallowSoft(e, 'chatgpt-utils:parseChatGPTConversation');
    // пустой результат при ошибке
  }

  if (!model) model = CHATGPT_DEFAULT_MODEL;
  return { messages: messages, model: model, tokens: tokens };
}
