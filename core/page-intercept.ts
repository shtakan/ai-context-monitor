// core/page-intercept.ts  (v14 = v13 + подавление ложных unhandled rejection от чужих прерванных fetch)
// Мир сайта (world: "MAIN"), document_start — регистрация из background.js.
//
// Идея Олега, реализованная буквально: realtime берёт показания ТОГО ЖЕ полного
// снимка, что и F5, но БЕЗ F5 — расширением, после каждого обмена. Это обходит
// виртуализацию DOM в корне (полный снимок = вся история, не «окно»), поэтому
// расхождения «realtime vs F5» больше не будет.
//
// Как: перехватчик запоминает набор заголовков (включая пропуск Authorization),
// с которым САЙТ только что успешно ходил за данными, и адрес последнего полного
// снимка. После обмена (POST отправки / конец ответа) делает ОДИН тихий GET полного
// снимка этим адресом и этими заголовками (originalFetch, credentials:include) —
// сервер отвечает 200, парсим ВСЮ историю, шлём в content.js событием ai-cm-full-history
// (тем же, что при настоящем F5 — content.js не меняется). Плюс таймер-страховка.
// Пассивная ловля снимка при F5 и DOM-хвост в content.js остаются как страховка/мгновенный отклик.
//
// БЕЗОПАСНОСТЬ (важно): пропуск хранится ТОЛЬКО в памяти этой вкладки (переменная),
// используется ТОЛЬКО для fetch к тому же chatgpt.com, НЕ пишется в storage и НЕ шлётся
// в sendMessage/на сервер. Это локальное использование, эквивалентное тому, что сайт
// делает сам. Если активный запрос не проходит (401/403) — молча отключаем его и остаёмся
// на пассивной ловле + DOM-хвост (статус-кво, ничего не ломается).
//
// v11: добавлен детектор смены чата в SPA (ChatGPT переключает чаты без перезагрузки
// страницы через history.pushState/replaceState + popstate). По образцу gemini-intercept.js v17:
// обёртки history API, getConvId из /c/<id>, resetForNewConversation сбрасывает накопители
// и диспатчит ai-cm-conversation-changed для виджета. Заголовки (lastHeaders) НЕ сбрасываем —
// они валидны для любого чата. Сброс срабатывает при смене контекста разговора:
// новый id, ДРУГОЙ id и потеря id (O-34: URL без /c/<id> — корень чата/новый чат).
//
// v12: фикс гонки GET-запросов. При быстром переключении чатов ответ /backend-api/conversation/<id>
// от старого чата может прийти с задержкой и лечь в базу нового. Теперь при отправке запоминаем
// convId, для которого он сделан (из URL запроса или currentConvId), а при приходе ответа
// сравниваем с актуальным currentConvId; при несовпадении ответ игнорируется целиком
// (не пишется в базу, не диспатчится ai-cm-full-history).
//
// v13: switch-refetch с constructedUrl для ChatGPT in-memory cache. При SPA-переключении
// на уже-открытый-в-сессии чат сайт не делает GET /backend-api/conversation/<id> (берёт
// из памяти) → lastSnapshotUrl остаётся null → activeRefresh не мог взвести базу.
// Теперь: lastLoadedConvId отслеживает, в какой чат последний раз лёг снимок;
// scheduleSwitchRefetch через 1.2с после resetForNewConversation проверяет, совпадает ли
// lastLoadedConvId с currentConvId, и если нет — вызывает activeRefresh, который умеет
// собрать URL из currentConvId (location.origin + '/backend-api/conversation/' + currentConvId)
// даже без lastSnapshotUrl. При первом клике сайт сам ходит в сеть → lastLoadedConvId
// совпадает → лишнего запроса нет. При обратном клике сайт молчит → activeRefresh
// сходит сам и взведёт базу.
//
// v14: подавление ложной кнопки «Ошибки» на плитке расширения (chrome://extensions).
//   Причина: обёртка window.fetch подменяет оригинал, поэтому ЛЮБОЙ fetch страницы создаёт
//   промис внутри нашей обёртки. Когда чужой запрос страницы отклоняется без обработчика
//   (Failed to fetch при навигации/переключении), браузер видит unhandled rejection
//   и, поскольку промис создан в обёртке, приписывает ошибку расширению.
//   Решение: (1) тихий .catch на промисе originalFetch — снимает unhandled-сигнал для
//   чужих прерванных запросов, не меняя поведения страницы; (2) устранение висячего
//   Promise.reject(err) в onRejected пассивной ловли снимка (замена на пустую функцию).

// ESM (Roadmap Ph2): setIntervalVisible втягивается сборкой в MAIN-бандл перехватчика.
import { setIntervalVisible, fetchGuarded } from '../utils/intercept-common.ts';
// ESM (Roadmap Ph2): парсер ChatGPT — тоже ES-модуль; window.ChatGPTConversationParser
// больше не публикуется, именованные экспорты втягиваются сборкой (esbuild) в этот же
// MAIN-бандл.
import {
  getConvIdFromPath,
  orderChatGPTMapping,
  orderChatGPTMappingFromCurrent,
  sanitizeChatGPTText,
  shouldResetConversationOnNav
} from '../utils/chatgpt-conversation-parser.ts';
// Stage 6: общий сборщик активной цепочки. Для ChatGPT лист — current_node,
// parentId — node.parent; abandoned-ветки отбрасывает сам коллектор.
import { buildNativeChain } from '../utils/export/native-chain.ts';
// P2-3: имена cross-world событий — из общего каталога.
import { AI_CM_EVENTS } from '../utils/events.ts';
(function () {
  if (window.__aiCmInterceptInstalled) return;
  window.__aiCmInterceptInstalled = true;

  /** Результат разбора полного снимка ChatGPT. */
  interface ParsedHistory {
    text: string;
    count: number;
    lastText: string;
    lastModelSlug: string;
    pieces: string[];
    ids: string[];
    roles: string[];
    lastRole: string;
    imgCount: number;
    imgTokens: number;
    strippedMarkers: number;
    firstUserHead: string;
    nodeCount: number;
    chainMode: string;
    native: any;
  }

  interface AttachBreak {
    imgTokens: number;
    docTokens: number;
    imgCount: number;
    docCount: number;
  }

  // v31: флаг «Подробные логи» транслируется из content.js (ISOLATED) через CustomEvent
  try { window.addEventListener(AI_CM_EVENTS.debugLogs, function (ev: any) { __aiCmSetDebugLogs(!!(ev && ev.detail)); }); } catch (e) { /* ignore */ }

  var originalFetch = window.fetch;
  if (typeof originalFetch !== 'function') return;

  // ---- состояние для «виртуального F5» ----
  var lastHeaders: Record<string, string> | null = null; // свежий набор заголовков сайта (вкл. Authorization)
  var lastSnapshotUrl: string | null = null;   // адрес последнего полного снимка, по которому сайт получил 200
  var refreshBusy = false;
  var activeDisabled = false;   // если активный запрос не прошёл — выключаем его
  var dirty = false;            // был обмен с последнего снимка
  var loggedActiveStatus = false;
  var guardToken = '__aicm_active__';

  // ---- учёт изображений в диалоге (включения, как в Gemini) ----
  var IMAGE_DEFAULT_TOKENS = 765;  // средняя оценка OpenAI high-detail, 1024×1024
  var attachSeen: Record<string, number> = {};
  var attachTokens = 0;
  var attachBreak: AttachBreak = { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 };
  var loggedAttach = false;

  // ---- v13: состояние для switch-refetch (in-memory cache ChatGPT) ----
  var lastLoadedConvId = '';
  var switchRefetchTimer: any = null;
  var lastSnapshotCount = 0;
  var lastSnapshotLastRole = '';

  // ---- v15: follow-up после отправки (длинный стрим может завершиться позже 2.5с) ----
  var postSendFollowUpTimer: any = null;
  var postSendFollowUpAttempt = 0;
  var postSendBaselineCount = -1;
  var activeHttpRetryCount = 0;

  var activeRetryCount = 0;       // счётчик ретраев activeRefresh при устаревшем JSON (последнее — user)
  var passiveGetInFlight = false; // флаг: пассивный GET полного снимка для текущего чата ещё в полёте
  var fallbackTimer: any = null;  // таймер отложенного фолбэка снимка при открытии/переключении

  // ============== v11: детектор смены чата в SPA (образец: gemini-intercept.js v17) ==============
  // ChatGPT URL: https://chatgpt.com/c/<conversation-id> — регексп живёт в ESM-модуле.
  function getConvId(): string {
    return getConvIdFromPath(location.pathname);
  }
  var currentConvId = getConvId();

  function resetForNewConversation(): void {
    lastSnapshotUrl = null;
    lastLoadedConvId = '';
    lastSnapshotCount = 0;
    lastSnapshotLastRole = '';
    postSendBaselineCount = -1;
    postSendFollowUpAttempt = 0;
    activeHttpRetryCount = 0;
    try { clearTimeout(postSendFollowUpTimer); } catch (e) { /* ignore */ }
    postSendFollowUpTimer = null;
    dirty = false;
    refreshBusy = false;
    activeDisabled = false;
    loggedActiveStatus = false;
    attachSeen = {};
    attachTokens = 0;
    attachBreak = { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 };
    loggedAttach = false;
    activeRetryCount = 0;
    debugLog('log', '[ai-cm-intercept] смена чата → состояние перехватчика сброшено (convId=' + (currentConvId || '(не чат)') + ')');
    try { window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.conversationChanged)); } catch (e) { /* ignore */ }
    scheduleSwitchRefetch();
    scheduleFallback(currentConvId, 2000);
  }

  function checkConvChange(): void {
    var newId = getConvId();
    // O-34 (N1): сброс и при ПОТЕРЕ convId — уход на URL без /c/<id> (корень чата,
    // /gpts, новый чат) обязан очистить состояние прошлого разговора: иначе
    // ai-cm-conversation-changed не диспатчится, а виджет/бейдж держат остаточные
    // значения (прежний предикат отвечал false на newId=''). Для валидных переходов
    // (непустой новый id) решение 1:1 прежнему.
    // Ph2: решение приходит ESM-импортом (utils/chatgpt-conversation-parser.ts).
    var shouldReset = shouldResetConversationOnNav(currentConvId, newId);
    if (shouldReset) {
      currentConvId = newId;
      resetForNewConversation();
    }
  }

  try {
    var origPush = history.pushState;
    if (origPush) {
      history.pushState = function () {
        var r = origPush.apply(this, arguments);
        try { checkConvChange(); } catch (e) { /* ignore */ }
        return r;
      };
    }
    var origReplace = history.replaceState;
    if (origReplace) {
      history.replaceState = function () {
        var r = origReplace.apply(this, arguments);
        try { checkConvChange(); } catch (e) { /* ignore */ }
        return r;
      };
    }
    window.addEventListener('popstate', function () { try { checkConvChange(); } catch (e) { /* ignore */ } });
  } catch (e) { /* ignore */ }
  // ============================================================================================

  // ---- v12: извлечь convId из URL бэкенд-запроса (для проверки гонки) ----
  function convIdFromBackendUrl(url: string): string {
    try {
      // URL: /backend-api/conversation/<convId>  или  .../backend-api/conversation/<convId>?...
      var m = url.match(/\/backend-api\/conversation\/([A-Za-z0-9_-]+)/);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }

  function urlOf(input: any): string {
    try { if (typeof input === 'string') return input; if (input && input.url) return input.url; } catch (e) { /* ignore */ }
    return '';
  }
  function methodOf(input: any, init: any): string {
    try { if (init && init.method) return String(init.method).toUpperCase(); if (input && input.method) return String(input.method).toUpperCase(); } catch (e) { /* ignore */ }
    return 'GET';
  }
  function tail(url: string): string {
    var i = url.indexOf('/backend-api/');
    var s = (i !== -1) ? url.slice(i) : url;
    return s.length > 72 ? s.slice(0, 72) + '…' : s;
  }

  function isFullSnapshotGet(url: string, m: string): boolean {
    return !!url && m === 'GET' &&
      url.indexOf('/backend-api/conversation/') !== -1 &&
      url.indexOf('/stream') === -1 &&
      url.indexOf('/f/') === -1 &&
      url.indexOf('/textdocs') === -1 &&
      url.indexOf(guardToken) === -1;
  }
  function isBackend(url: string): boolean { return !!url && url.indexOf('/backend-api/') !== -1; }
  function isSendPost(url: string, m: string): boolean {
    return !!url && m === 'POST' && url.indexOf('/f/conversation') !== -1 && url.indexOf('/prepare') === -1;
  }
  function isStreamEnd(url: string, m: string): boolean {
    return !!url && m === 'GET' && url.indexOf('/backend-api/conversation/') !== -1 && url.indexOf('/stream') !== -1;
  }

  // ---- запоминаем заголовки сайта (включая пропуск) из его исходящих запросов ----
  function captureHeaders(input: any, init: any): Record<string, string> {
    var h: Record<string, string> = {};
    try {
      if (typeof Request !== 'undefined' && input instanceof Request && input.headers && typeof input.headers.forEach === 'function') {
        input.headers.forEach(function (v, k) { h[k] = v; });
      }
    } catch (e) { swallow(e, 'page-intercept:captureHeaders-request'); }
    try {
      if (init && init.headers) {
        var hh = init.headers;
        if (hh && typeof hh.forEach === 'function') { hh.forEach(function (v, k) { h[k] = v; }); }
        else if (Array.isArray(hh)) { for (var i = 0; i < hh.length; i++) if (hh[i] && hh[i][0]) h[hh[i][0]] = hh[i][1]; }
        else if (typeof hh === 'object') { for (var k in hh) h[k] = hh[k]; }
      }
    } catch (e) { swallow(e, 'page-intercept:captureHeaders-init'); }
    return h;
  }
  function hasAuth(h: Record<string, string> | null): boolean {
    if (!h) return false;
    for (var k in h) if (k.toLowerCase() === 'authorization' && h[k]) return true;
    return false;
  }

  // ---- разбор полного снимка (тот же, что при F5) ----
  function parseHistory(data: any): ParsedHistory {
    var mapping = (data && data.mapping) ? data.mapping : {};
    var nodeCount = 0;
    try { nodeCount = Object.keys(mapping).length; } catch (e) { nodeCount = 0; }
    var pieces = []; var ids = []; var roles = []; var count = 0; var lastText = ''; var lastModelSlug = ''; var lastRole = '';
    var localImgSeen = {}; var imgCount = 0; var imgTokens = 0;
    var strippedMarkers = 0; var firstUserHead = '';
    // v1.5.2: линеаризуем mapping по parent/children (не по порядку ключей и не по create_time),
    // чтобы первый user+assistant не терялся и порядок был хронологическим.
    // Stage 6: если сайт дал current_node, берём ТОЛЬКО его ветку (abandoned/regenerated
    // ходы в базу и файл не попадают); нет/битый лист — прежний DFS-фолбэк.
    var activeKeys = orderChatGPTMappingFromCurrent(mapping, data && data.current_node);
    var chainMode = activeKeys ? 'current' : 'dfs';
    var orderedKeys = activeKeys || orderChatGPTMapping(mapping);
    var nativeNodes = [];
    var nativeIdSet = {};
    var sanitizeText = sanitizeChatGPTText;
    function countMarkers(s: unknown): number {
      if (typeof s !== 'string') return 0;
      var n = 0; var m;
      m = s.match(/\uE200(?:entity|cite|image_group)\uE202[^\uE200\uE201]*?\uE201/g); if (m) n += m.length; // PUA-токены
      m = s.match(/\[entity\](?:\[[^\]]*\])+/g); if (m) n += m.length;
      m = s.match(/\[entity\]/g); if (m) n += m.length;
      m = s.match(/\[cite:[^\]]*\]/g); if (m) n += m.length;
      return n;
    }
    for (var ki = 0; ki < orderedKeys.length; ki++) {
      var key = orderedKeys[ki];
      var node = mapping[key]; var msg = node && node.message;
      if (!msg || !msg.content) continue;
      var role = (msg.author && msg.author.role) ? msg.author.role : '';
      if (role === 'system' || role === 'tool' || (msg.metadata && (msg.metadata.is_tool === true || msg.metadata.tool_name || msg.metadata.tool_call_id))) continue;
      var parts = msg.content.parts;
      if (!Array.isArray(parts)) continue;
      var text = '';
      for (var i = 0; i < parts.length; i++) {
        if (typeof parts[i] === 'string') {
          strippedMarkers += countMarkers(parts[i]);
          text += sanitizeText(parts[i]) + '\n';
        } else if (typeof parts[i] === 'object' && parts[i] !== null) {
          // текст в объектных part (напр. audio_transcription "Привет.") — в цепочку
          if (typeof parts[i].text === 'string' && parts[i].text) {
            strippedMarkers += countMarkers(parts[i].text);
            text += sanitizeText(parts[i].text) + '\n';
            continue;
          }
          // изображения: content_type содержит 'image' или есть asset_pointer / attachment
          var isImage = false;
          if (parts[i].content_type && typeof parts[i].content_type === 'string' && parts[i].content_type.indexOf('image') !== -1) isImage = true;
          if (!isImage && parts[i].asset_pointer) isImage = true;
          if (!isImage) {
            // вложения могут иметь content_type с 'image' или быть картинкой-мультиформатом
            try { if (parts[i].content_type && typeof parts[i].content_type === 'string') isImage = true; } catch (e) { /* ignore */ }
          }
          if (isImage) {
            var imgKey = key + '_' + i;
            if (!localImgSeen[imgKey]) {
              localImgSeen[imgKey] = 1;
              imgCount++;
              imgTokens += IMAGE_DEFAULT_TOKENS;
              if (!attachSeen[imgKey]) {
                attachSeen[imgKey] = 1;
                attachBreak.imgTokens += IMAGE_DEFAULT_TOKENS;
                attachBreak.imgCount++;
                attachTokens += IMAGE_DEFAULT_TOKENS;
              }
            }
          }
        }
      }
      text = text.trim();
      var meta = msg.metadata || {};
      var slug = meta.model_slug || meta.model || '';
      if (text) {
        if (activeKeys) {
          var nativeId = (node && node.id != null) ? String(node.id) : String(key);
          var nativeParent = (node && node.parent != null) ? String(node.parent) : null;
          // Фильтрованные system/tool-узлы не входят в цепочку: первый user
          // становится корнем, иначе коллектор увидит обрыв parentId.
          if (nativeParent && !nativeIdSet[nativeParent]) nativeParent = null;
          nativeNodes.push({
            id: nativeId,
            parentId: nativeParent,
            role: role,
            text: text
          });
          nativeIdSet[nativeId] = true;
        }
        if (!firstUserHead && role === 'user') firstUserHead = text.slice(0, 40);
        pieces.push(text); ids.push(String(key)); roles.push(role); count++; lastText = text; lastRole = role;
        if (slug) lastModelSlug = slug;
      }
    }
    // Stage 6: сообщения файла/базы — из общего сборщика активной цепочки. Если
    // current_node отсутствует/цепочка доказанно порвана (partial), остаётся
    // прежний activeKeys/DFS-разбор: данные не теряются.
    var nativeBuilt = null;
    if (activeKeys) {
      nativeBuilt = buildNativeChain({
        nodes: nativeNodes,
        currentId: String((data && data.current_node) || ''),
        linear: false
      });
      if (nativeBuilt && nativeBuilt.partial !== true && nativeBuilt.messages.length) {
        pieces = nativeBuilt.messages.map(function (m) { return m.text; });
        ids = nativeBuilt.messages.map(function (m) { return String(m.id == null ? '' : m.id); });
        roles = nativeBuilt.messages.map(function (m) { return m.role; });
        count = pieces.length;
        lastText = pieces[pieces.length - 1] || '';
        lastRole = roles[roles.length - 1] || '';
      } else {
        nativeBuilt = null;
      }
    }
    // лог изображений (однократно при первом обнаружении)
    if (!loggedAttach && attachTokens > 0) {
      loggedAttach = true;
      aiCmPageIntLog('[ai-cm] картинок в диалоге: ' + attachBreak.imgCount +
        ', добавлено токенов: ' + attachBreak.imgTokens +
        ' (по ' + IMAGE_DEFAULT_TOKENS + ' ток/изобр, high-detail оценка OpenAI 1024×1024)');
    }
    return { text: pieces.join('\n'), count: count, lastText: lastText, lastModelSlug: lastModelSlug, pieces: pieces, ids: ids, roles: roles, lastRole: lastRole, imgCount: imgCount, imgTokens: imgTokens, strippedMarkers: strippedMarkers, firstUserHead: firstUserHead, nodeCount: nodeCount, chainMode: chainMode, native: nativeBuilt ? { nodes: nativeNodes, currentId: String((data && data.current_node) || ''), linear: false } : null };
  }
  function emitSnapshot(parsed: ParsedHistory, when: string): void {
    if (!parsed.text) return;
    lastLoadedConvId = currentConvId;
    lastSnapshotCount = parsed.count || 0;
    lastSnapshotLastRole = parsed.lastRole || '';
    aiCmPageIntLog('[ai-cm-intercept] head="' + (parsed.firstUserHead || '') + '" stripped=' + (parsed.strippedMarkers || 0));
    // Диагностика: роли и длины последних 3 сообщений распарсенного JSON (до попадания в базу).
    // Показывает, есть ли ответ ассистента в самом JSON или бэкенд отдал устаревшую версию.
    var diagTail = [];
    var diagPieces = parsed.pieces || [];
    var diagRoles = parsed.roles || [];
    for (var di = Math.max(0, diagRoles.length - 3); di < diagRoles.length; di++) {
      diagTail.push(diagRoles[di] + ':' + (diagPieces[di] ? diagPieces[di].length : 0));
    }
    aiCmPageIntLog('[ai-cm-intercept] diag: хвост снимка: ' + JSON.stringify(diagTail));
    aiCmPageIntLog('[ai-cm-intercept] 📥 полный снимок (' + when + '): ' + parsed.count +
      ' сообщений' + (parsed.lastModelSlug ? ', model_slug=' + parsed.lastModelSlug : '') +
      (attachTokens > 0 ? ', картинок=' + attachBreak.imgCount + ' ≈' + attachBreak.imgTokens + ' ток' : '') +
      ' (без скролла)');
    // ChatGPT-токены: диагностика полноты ветки vs всего mapping + вхождения вложений в итог.
    aiCmPageIntLog('[ai-cm-intercept] ChatGPT-токены: сообщений в ветке=' + parsed.count +
      ', узлов во всём mapping=' + (parsed.nodeCount || 0) +
      ', картинок в оценке вложений=' + (attachBreak.imgCount || 0) +
      ', вложения≈=' + (attachTokens || 0) +
      '; вложения входят в итог: ' + (attachTokens > 0 ? 'да (tokenEstimate += attachTokens в content.js)' : 'нет (нет вложений)'));
    // Экспорт истории: роли берём из внутреннего разбора (parsed.roles, параллелен parsed.pieces).
    var messages = [];
    for (var mi = 0; mi < diagPieces.length; mi++) {
      var mRole = diagRoles[mi] || '';
      messages.push({ role: (mRole === 'user') ? 'user' : 'assistant', text: diagPieces[mi] || '' });
    }
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.fullHistory, {
        detail: {
          text: parsed.text, count: parsed.count, lastMessageText: parsed.lastText,
          modelSlug: parsed.lastModelSlug, messageTexts: parsed.pieces, messageIds: parsed.ids,
          messages: messages,
          native: parsed.native || null,
          attachTokens: attachTokens,
          attachBreak: { imgTokens: attachBreak.imgTokens, docTokens: attachBreak.docTokens, imgCount: attachBreak.imgCount, docCount: attachBreak.docCount },
          historyComplete: true,
          serverTokens: 0
        }
      }));
    } catch (e) { /* ignore */ }
  }
  function handleSnapshot(response: Response, when: string, expectedConvId?: string): void {
    var copy = response.clone();
    copy.json().then(function (data) {
      // v12: проверка гонки — ответ от старого чата игнорируем
      if (expectedConvId && expectedConvId !== currentConvId) {
        debugLog('log', '[ai-cm-intercept] пропущен устаревший снимок (convId ответа ' + expectedConvId + ' != текущий ' + currentConvId + ')');
        return;
      }
      emitSnapshot(parseHistory(data), when);
    }).catch(function () { });
  }

  // v15: не ходим активным GET на placeholder/пустой convId (после account switch
  // ChatGPT сначала живёт как local-chatgpt, реальный id приходит позже).
  function isRealConvId(id: any): boolean {
    var s = String(id || '');
    if (!s || /^local-chatgpt$/i.test(s)) return false;
    return /^[A-Za-z0-9_-]{16,}$/.test(s);
  }

  // v15: lastSnapshotUrl мог остаться от прошлого чата/аккаунта; для активного
  // снимка берём его только если convId совпадает с текущим, иначе строим URL.
  function snapshotUrlForConv(url: any, convId: any): string | null {
    if (!isRealConvId(convId)) return null;
    var clean = String(url || '').split('?')[0];
    if (clean && convIdFromBackendUrl(clean) === convId) return clean;
    return location.origin + '/backend-api/conversation/' + convId;
  }

  // v15: после отправки длинный ответ может завершиться позже первого 2.5с-снимка.
  // Держим follow-up, пока в истории не появится assistant после нового хода.
  var postSendFollowUpDelays = [8000, 18000, 35000, 60000];
  function schedulePostSendFollowUp(): void {
    try { clearTimeout(postSendFollowUpTimer); } catch (e) { /* ignore */ }
    postSendBaselineCount = lastSnapshotCount;
    postSendFollowUpAttempt = 0;
    function tick() {
      postSendFollowUpTimer = null;
      if (activeDisabled) return;
      if (postSendBaselineCount >= 0 && lastSnapshotCount > postSendBaselineCount &&
          lastSnapshotLastRole === 'assistant') {
        postSendBaselineCount = -1;
        return;
      }
      if (!isRealConvId(currentConvId)) {
        // Реальный id ещё не пришёл — не спамим 400 local-chatgpt; повторим позже.
        if (postSendFollowUpAttempt < postSendFollowUpDelays.length) {
          postSendFollowUpTimer = setTimeout(tick, postSendFollowUpDelays[postSendFollowUpAttempt]);
          postSendFollowUpAttempt++;
        }
        return;
      }
      activeRefresh('follow-up после ответа #' + (postSendFollowUpAttempt + 1));
      postSendFollowUpAttempt++;
      if (postSendFollowUpAttempt < postSendFollowUpDelays.length) {
        postSendFollowUpTimer = setTimeout(tick, postSendFollowUpDelays[postSendFollowUpAttempt]);
      } else {
        postSendBaselineCount = -1;
      }
    }
    postSendFollowUpTimer = setTimeout(tick, postSendFollowUpDelays[0]);
  }

  // v15: точно ждём завершения тела POST /f/conversation (clone().text()),
  // затем просим активный снимок. Follow-up выше — страховка, если clone недоступен.
  function scheduleActiveAfterResponse(responsePromise: Promise<any>): void {
    try {
      responsePromise.then(function (resp) {
        if (!resp || !resp.ok) return;
        var copy;
        try { copy = resp.clone(); } catch (e) { return; }
        try {
          copy.text().then(function () {
            scheduleActive('после завершения ответа', 800);
          }, function () { /* тело не дочиталось — сработает follow-up */ });
        } catch (e) { /* ignore */ }
      }, function () { /* ignore */ });
    } catch (e) { /* ignore */ }
  }

  // ---- «виртуальный F5»: активный GET полного снимка заголовками сайта ----
  function activeRefresh(reason: string): void {
    if (activeDisabled || refreshBusy) return;
    if (!isRealConvId(currentConvId)) {
      dirty = true;
      if (!loggedActiveStatus) {
        loggedActiveStatus = true;
        debugLog('log', '[virtual-f5] активный запрос отложен: ждём реальный convId (сейчас ' + (currentConvId || '(пусто)') + ')');
      }
      return;
    }
    var baseUrl = snapshotUrlForConv(lastSnapshotUrl, currentConvId);
    if (!baseUrl || !lastHeaders || !hasAuth(lastHeaders)) {
      if (!loggedActiveStatus) { loggedActiveStatus = true; debugLog('log', '[virtual-f5] активный запрос отложен: нет адреса/пропуска пока'); }
      return;
    }
    // v12: запоминаем convId на момент отправки для проверки гонки
    var sentConvId = currentConvId;
    refreshBusy = true;
    var /** @type {Record<string, string>} */ headers: Record<string, string> = {};
    for (var k in lastHeaders) headers[k] = lastHeaders[k]; // воспроизводим свежий набор сайта
    // помечаем URL, чтобы наша обёртка не словила свой же запрос как входящий снимок
    var sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
    var markedUrl = baseUrl + sep + guardToken + '=1&cb=' + Date.now();
    originalFetch(markedUrl, { method: 'GET', headers: headers, credentials: 'include' })
      .then(function (resp) {
        if (!loggedActiveStatus) {
          loggedActiveStatus = true;
          aiCmPageIntLog('[virtual-f5] первый активный запрос: статус ' + resp.status + ' (пропуск=' + (hasAuth(lastHeaders) ? 'да' : 'нет') + ')');
        }
        if (!resp || !resp.ok) {
          var status = resp ? resp.status : 0;
          // 401/403 — пропуск протух: дальше только пассивная ловля + DOM-хвост.
          if (status === 401 || status === 403) {
            activeDisabled = true;
            if (!loggedActiveStatus) {
              loggedActiveStatus = true;
              debugLog('log', '[virtual-f5] нет доступа (' + status + ') → пассивная ловля + DOM-хвост');
            }
            return null;
          }
          // 400/404/5xx часто означают «чат ещё не создан/не догрузился»:
          // не выключаем активный путь, а повторяем с backoff (максимум 2 раза).
          if (activeHttpRetryCount < 2) {
            activeHttpRetryCount++;
            dirty = true;
            var httpDelay = (activeHttpRetryCount === 1) ? 1500 : 4000;
            setTimeout(function () { activeRefresh('ретрай HTTP ' + status); }, httpDelay);
          } else {
            activeDisabled = true;
            if (!loggedActiveStatus) {
              loggedActiveStatus = true;
              debugLog('log', '[virtual-f5] не прошёл (статус ' + status +
                ') после ретраев → пассивная ловля + DOM-хвост');
            }
          }
          return null;
        }
        activeHttpRetryCount = 0;
        aiCmPageIntLog('[virtual-f5] ✓ работает — realtime теперь по полному снимку без F5 (' + reason + ')');
        return resp.json();
      })
      .then(function (data) {
        if (!data) return;
        // v12: проверка гонки
        if (sentConvId !== currentConvId) {
          debugLog('log', '[ai-cm-intercept] пропущен устаревший снимок (convId ответа ' + sentConvId + ' != текущий ' + currentConvId + ')');
          return;
        }
        var parsed = parseHistory(data);
        if (parsed.text) {
          emitSnapshot(parsed, 'виртуальный F5');
          dirty = false;
          // Ветка А: если последнее сообщение в JSON — user, значит ответ ассистента ещё не записался
          // (бэкенд/CDN отдал устаревшую версию). Повторяем активный GET через 1500/4000/9000/16000 мс (до 4 ретраев).
          if (parsed.lastRole === 'user' && activeRetryCount < 4) {
            activeRetryCount++;
            var retrySchedule = [1500, 4000, 9000, 16000];
            var retryDelay = retrySchedule[activeRetryCount - 1] || 16000;
            setTimeout(function () { activeRefresh('ретрай после ответа #' + activeRetryCount); }, retryDelay);
          } else if (parsed.lastRole === 'assistant') {
            activeRetryCount = 0;
          }
        }
      })
      .catch(function (err) {
        // Сетевой сбой не должен навсегда выключать активный путь: 2 ретрая,
        // затем — пассивная ловля + DOM-хвост.
        if (activeHttpRetryCount < 2) {
          activeHttpRetryCount++;
          dirty = true;
          var netDelay = (activeHttpRetryCount === 1) ? 1500 : 4000;
          setTimeout(function () { activeRefresh('ретрай после сетевой ошибки'); }, netDelay);
        } else {
          activeDisabled = true;
          if (!loggedActiveStatus) { loggedActiveStatus = true; }
          debugLog('log', '[virtual-f5] ошибка активного запроса: ' + err + ' → пассивная ловля + DOM-хвост');
        }
      })
      .finally(function () { refreshBusy = false; });
  }

  function scheduleActive(reason: string, delay: number): void {
    if (activeDisabled) return;
    dirty = true;
    setTimeout(function () { activeRefresh(reason); }, delay);
  }

  // ---- отложенный фолбэк активного снимка (для аккаунтов, где сайт не делает пассивный GET) ----
  function fallbackSnapshot(convId: string): void {
    if (!isRealConvId(convId)) return;
    // Пропуск: пассивный снимок для текущего convId уже получен
    if (lastLoadedConvId === convId) {
      aiCmPageIntLog('[ai-cm-intercept] fallback: пропуск (пассивный снимок уже получен)');
      return;
    }
    // Пропуск: пассивный GET для текущего convId ещё в полёте
    if (passiveGetInFlight) {
      aiCmPageIntLog('[ai-cm-intercept] fallback: пропуск (пассивный GET ещё в полёте)');
      return;
    }
    aiCmPageIntLog('[ai-cm-intercept] fallback: активный снимок');
    var url = location.origin + '/backend-api/conversation/' + convId;
    var /** @type {RequestInit} */ init: RequestInit = { method: 'GET', credentials: 'include' };
    if (lastHeaders && hasAuth(lastHeaders)) {
      var /** @type {Record<string, string>} */ fh: Record<string, string> = {};
      for (var fk in lastHeaders) fh[fk] = lastHeaders[fk];
      init.headers = fh;
    }
    originalFetch(url, init)
      .then(function (resp) {
        if (!resp || !resp.ok) {
          // 404 (разговор удалён/не найден): молча, без ретраев и без спама ошибкой в консоль.
          if (resp && resp.status === 404) return null;
          debugLog('log', '[ai-cm-intercept] fallback: статус ' + (resp ? resp.status : 'none') + ' для ' + convId);
          return null;
        }
        handleSnapshot(resp, 'fallback', convId);
        return null;
      })
      .catch(function () { /* тихо */ });
  }

  function scheduleFallback(convId: string, delay: number): void {
    try { clearTimeout(fallbackTimer); } catch (e) { /* ignore */ }
    fallbackTimer = setTimeout(function () {
      if (!isRealConvId(convId)) return;
      fallbackSnapshot(convId);
    }, delay);
  }

  // ---- v13: switch-refetch — покрывает случай, когда сайт не ходит в сеть при SPA-переключении ----
  function scheduleSwitchRefetch(): void {
    try { clearTimeout(switchRefetchTimer); } catch (e) { /* ignore */ }
    switchRefetchTimer = setTimeout(function () {
      try {
        if (isRealConvId(currentConvId) && currentConvId !== lastLoadedConvId && lastHeaders && hasAuth(lastHeaders)) {
          activeRefresh('переключение чата (сайт не сходил в сеть)');
        }
      } catch (e) { swallow(e, 'page-intercept:switchRefetch-timer'); }
    }, 1200);
  }

  // таймер-страховка: если был обмен, а снимок давно не приходил — сходим сами
  // ESM (Roadmap Ph2): импорт setIntervalVisible статический; фолбэк не нужен.
  var aiCmPoll = setIntervalVisible;
  // (M2) QUALITY_AUDIT: страховочный поллинг только на видимой вкладке —
  // setIntervalVisible не вызывает колбэк при document.visibilityState !== 'visible'.
  aiCmPoll(function () {
    if (activeDisabled || !dirty || refreshBusy) return;
    activeRefresh('таймер-страховка');
  }, 12000);

  // ---- подмена fetch (v14: тихий catch + устранение висячего Promise.reject) ----
  window.fetch = function (input: any, init: any) {
    // v51 (R1): преамбула в try/catch — исключение здесь не должно ломать
    // window.fetch хост-страницы; silent-fallback на originalFetch (образец v14).
    var url = '';
    var method = '';
    try {
      url = urlOf(input);
      method = methodOf(input, init);
    } catch (e) { url = ''; method = ''; }

    // запоминаем заголовки сайта со ВСЕХ backend-запросов, где есть пропуск
    if (isBackend(url)) {
      try {
        var h = captureHeaders(input, init);
        if (hasAuth(h)) lastHeaders = h;
      } catch (e) { /* тихо: не ломаем fetch */ }
    }

    var responsePromise;
    // onfreeze: синхронный бросок нативного fetch гасится в fetchGuarded
    // (rejected promise уже с тихим catch — консоль не показывает uncaught)
    try { responsePromise = fetchGuarded(originalFetch, this, arguments); }
    catch (e) { return Promise.reject(e); }

    // v14: тихий catch — снимает ложный unhandled rejection для чужих прерванных запросов
    // (Failed to fetch при навигации/переключении), не меняя поведения страницы
    responsePromise.catch(function () { /* тихо: снимаем ложный unhandled для чужих прерванных запросов */ });

    // пассивная ловля полного снимка (при F5 и когда сайт сам шлёт после ответа)
    if (isFullSnapshotGet(url, method)) {
      debugLog('log', '[ai-cm-intercept] req GET ' + tail(url));
      // v12: извлекаем convId из URL запроса для проверки гонки
      var snapshotConvId = convIdFromBackendUrl(url);
      // флаг «пассивный GET в полёте» — чтобы фолбэк не дублировал сайт и не уходил в 404
      var isPassiveForCurrent = !!(snapshotConvId && snapshotConvId === currentConvId);
      if (isPassiveForCurrent) passiveGetInFlight = true;
      responsePromise.then(function (resp) {
        try {
          if (resp && resp.ok) {
            lastSnapshotUrl = url;          // адрес для «виртуального F5»
            dirty = false;                  // свежий снимок — хвост/активный не нужны
            handleSnapshot(resp, (document.readyState === 'complete') ? 'после ответа/обновления' : 'при загрузке', snapshotConvId);
          }
        } catch (e) { swallow(e, 'page-intercept:poll-passive-snapshot'); }
        if (isPassiveForCurrent) passiveGetInFlight = false;
        return resp;
      }, function () {
        if (isPassiveForCurrent) passiveGetInFlight = false;
        /* v14: тихо — не создаём висячий Promise.reject */
      });
    }

    // триггеры обмена → планируем «виртуальный F5» (даём серверу время зафиксировать)
    if (isSendPost(url, method)) {
      scheduleActive('после отправки', 2500);
      schedulePostSendFollowUp();
      scheduleActiveAfterResponse(responsePromise);
    }
    if (isStreamEnd(url, method)) scheduleActive('после конца ответа', 2000);

    return responsePromise;
  };

  // ---- отложенный фолбэк снимка при первом открытии чата ----
  window.addEventListener('load', function () {
    var cid = getConvId();
    if (cid) scheduleFallback(cid, 2000);
  });
  // если к моменту установки скрипта страница уже загружена — запускаем сразу
  if (document.readyState === 'complete') {
    var cid2 = getConvId();
    if (cid2) scheduleFallback(cid2, 2000);
  }

  aiCmPageIntLog('[ai-cm-intercept] перехватчик v14 (виртуальный F5 + пассивная ловля + детектор смены чата + фикс гонки GET + switch-refetch с constructedUrl + подавление чужих unhandled fetch + отложенный фолбэк снимка) установлен');
})();

// Гейт MAIN-диагностики: под aiCmDebug/«Подробными логами»
// делает печать aiCmPageLog (utils/debug.js приходит первым в js[]); в песочницах
// тестов без него — прежний console.log. Своих catch нет: aiCmPageLog не бросает.
function aiCmPageIntLog(...args: unknown[]): void {
  if (typeof aiCmPageLog === 'function') aiCmPageLog(...args);
  else console.log(...args);
}
