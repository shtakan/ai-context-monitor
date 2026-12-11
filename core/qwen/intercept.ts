/**
 * core/qwen/intercept.js — MAIN-world перехватчик chat.qwen.ai (O-35, вариант A + C-lite).
 *
 * НАЗНАЧЕНИЕ: единственный источник ТОЧНЫХ токенов Qwen. Спека провайдера снята живым
 * сниффером (экспорт чата ai-context-monitor-deepseek-DeepSeek-R1-2026-09-18-17-53.txt):
 *   - POST https://chat.qwen.ai/api/v2/chat/completions?chat_id=<uuid> → SSE;
 *   - первый кадр: {"response.created":{chat_id,parent_id,response_id,response_index}};
 *   - контентные кадры: choices[0].delta{ phase, content, extra, status }:
 *       phase === 'thinking_summary' → extra.summary_thought.content[] — КУМУЛЯТИВНЫЙ массив
 *         (семантика REPLACE: 1 → 2 → 3… элементов; append дал бы размножение текста);
 *       phase === 'answer' (или отсутствует) → delta.content — APPEND по кускам;
 *   - usage в КАЖДОМ кадре и КУМУЛЯТИВНЫЙ (63 → 174 → 337 → 553 → 884): берём ПОСЛЕДНИЙ,
 *     суммировать нельзя. output_tokens ВКЛЮЧАЕТ reasoning_tokens
 *     (output_tokens_details.reasoning_tokens) — это отдельная цифра для тултипа.
 *
 * ТОЛЬКО ПЕРЕХВАТ НАТИВНЫХ ЗАПРОСОВ СТРАНИЦЫ:
 *   - антибот bx-ua/bx-umidtoken НЕ воспроизводится;
 *   - своих fetch к /api/v2/chats/new НЕТ (и вообще ни одного собственного сетевого вызова):
 *     перехватывается уже уходящий запрос страницы, поэтому все её заголовки/куки/антибот
 *     остаются родными (ровно этот путь рекомендован спекой как «самый надёжный»).
 *
 * РАЗБОР SSE — через utils/stream-frames.ts (ESM-модуль frames/normalizeUsage/mergeUsage,
 * вшит в этот бандл статическим import'ом — Ph2);
 * формат [REASONING]/[ANSWER] — тот же контракт, что у DeepSeek (deepseek-intercept.js:543).
 *
 * ФОЛБЭК (прецедент claude-intercept.js:1481-1492 — clone() сломал чтение SSE страницей):
 *   читаем ТОЛЬКО при удачном clone(); если clone() бросил (или тело без getReader) —
 *   отвечаем «экспорт невозможен», НЕ трогая тело страницы (ответ возвращается как есть).
 *   После стрима тексты приходят из DOM-адаптера (adapters/qwen-adapter.js) — база не пустеет.
 *
 * O-39 (дефект C, вариант B): ПУТЬ ИСТОРИИ ЧАТА (SPA-переход/F5) — SSE нет вовсе, поэтому ни
 * text, ни reasoning хода не собираются, и в файле экспорта секции [REASONING] нет (в попапе
 * она есть: там источник — серверный usage). Перехватывается JSON-эндпоинт истории страницы:
 *   GET /api/v<NN>/chats/{id}?direction=up&limit=10   (application/json, измерено 2026-09-20 ~17:00);
 * reasoning в payload: content_list[] элемент phase='thinking_summary' (status='finished') →
 * extras.summary_thought.content[] — массив абзацев summary; там же role='assistant',
 * response_id и usage{input_tokens,output_tokens}. Парсер (`utils/qwen-history-parser.ts`,
 * Stage 19) берёт ПЕРВОЕ thinking_summary-
 * вхождение (дубль каждого фрагмента в теле измеряется read-only строкой qwen-history-duplicate
 * под гейтом aiCmDebug и в текст НЕ попадает). Ходы собираются в ТО ЖЕ состояние turns и
 * публикуются ТЕМ ЖЕ emitSnapshot: detail.messages[].reasoning + секции [REASONING]/[ANSWER]
 * в тексте через composeTurnText — контракт файла ровно такой же, как у live-стрима.
 * Тело страницы не читается: только resp.clone().json(); сбой clone()/json() — тихий фолбэк
 * на DOM-базу (как в потоковой ветке: ответ возвращается странице как есть).
 *
 * O-39 (вариант B, XHR): живой прогон 2026-09-20 18:09-18:25 (чат 7fec9bd3) показал, что
 * история страницы уходит транспортом XHR (Network Type=xhr, инициатор jquery.min.js:1),
 * поэтому fetch-хук слеп. Тот же путь записи базы (parseQwenHistory → applyHistoryPayload)
 * поднят и на XMLHttpRequest: open помечает экземпляр истории, send вешает свой loadend через
 * addEventListener; тело берётся из responseText (responseType ''/text, JSON.parse) либо из
 * готового xhr.response (responseType 'json'). onreadystatechange страницы не перезаписывается,
 * XHR без флага не трогается вовсе, любое исключение внутри хука глушится.
 *
 * Ph2 (ESM): каркас кадров — настоящий модуль; esbuild вшивает его в ЭТОТ бандл MAIN-перехватчика
 * (build.mjs, mainInterceptOptions). Отдельным script'ом из js[] он больше не грузится, поэтому
 * ленивого разрешения через window нет: функции доступны статически.
 */
import { frames as framesApi, normalizeUsage, mergeUsage } from '../../utils/stream-frames.ts';
import { fetchGuarded } from '../../utils/intercept-common.ts';
// Stage 19: разбор payload истории (O-39/O-56) вынесен в ESM-модуль; esbuild вшивает
// его в этот же MAIN-бандл. Диагностика остаётся в ядре — парсер получает diagTag
// callback'ом (deps.diag), чтобы не тащить MAIN-гейт в чистый модуль.
import { parseQwenHistory, PHASE_THINKING } from '../../utils/qwen-history-parser.ts';
import { AI_CM_EVENTS } from '../../utils/events.ts';
(function () {
  if (window.__aiCmQwenInterceptInstalled) return;
  window.__aiCmQwenInterceptInstalled = true;

  // ---- флаг «Подробные логи» из content.js (ISOLATED) — как у DeepSeek/Claude ----
  var DEBUG_LOGS: boolean = false;
  var GATE_SEEN: boolean = false;
  try {
    window.addEventListener(AI_CM_EVENTS.debugLogs, function (ev: any) {
      DEBUG_LOGS = !!(ev && ev.detail);
      GATE_SEEN = true;
      // O-35 (ДИАГНОСТИКА, только измерение): канон utils/debug.ts получает флаг тем же
      // способом, что у шести существующих перехватчиков (claude-intercept.js:18 и др.) —
      // иначе aiCmDiagOn() в MAIN-мире не увидел бы чекбокс «Подробные логи» и канонический
      // принтер молчал бы при включённом гейте. Поведение продукта не меняется.
      try { if (typeof __aiCmSetDebugLogs === 'function') __aiCmSetDebugLogs(!!(ev && ev.detail)); } catch (eCanon) { /* ignore */ }
      flushDiagRing();
    });
  } catch (eGate) { /* ignore */ }

  var originalFetch: typeof fetch = window.fetch;

  // ---- константы протокола ----
  var REASONING_TAG: string = '[REASONING]';
  var ANSWER_TAG: string = '[ANSWER]';
  // R4: текст-заместитель для хода, у которого есть вложение, но нет текста вопроса.
  // Это ДАННЫЕ (как [FILE: ...]/[REASONING]), не UI-перевод: по строке экспорт отличает
  // пользовательский ход от пустого assistant и строит user-блок без «висячего» ASSISTANT.
  var FILE_ONLY_PLACEHOLDER: string = '[Вложение]';
  // Прежний дефолт модели удалён: 'qwen3.8-max' из тела /chats/new нельзя подставлять как id модели.
  // Phase reasoning приходит из utils/qwen-history-parser.ts (Stage 19): там же,
  // где разбирается payload истории, — один литерал на SSE- и history-ветки.
  var PHASE_ANSWER: string = 'answer';

  // ===== ДИАГНОСТИКА: строки ТОЛЬКО под гейтом aiCmDebug =====
  // Гейт — тот же, что у utils/debug.ts: sessionStorage 'aiCmDebug' === '1' ИЛИ флаг
  // window.__aiCmDebugLogs (его присылает content.js событием 'ai-cm-debug-logs').
  // Пока гейт неизвестен (событие не пришло), строки копятся в маленьком кольце и
  // печатаются ТОЛЬКО если гейт в итоге оказался включён. Выключенный гейт → ни одной
  // новой строки и ноль влияния на байты/состояние (G1/G2).
  function diagOn() {
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage &&
        sessionStorage.getItem('aiCmDebug') === '1') return true;
    } catch (eSess) { /* ignore */ }
    return DEBUG_LOGS === true;
  }
  var DIAG_RING_MAX: number = 50;
  var diagRing: any[] = [];
  var diagLineCount: number = 0;
  // Исторические теги перехватчика: полный тег = 'qwen-' + tag. Форма вызова НЕ меняется —
  // она прошита пинами (tests/qwen-provider-wiring.test.js:214-229).
  function diagLine(tag, fields) { emitDiag('qwen-' + tag, fields); }
  // Строки с ПОЛНЫМ тегом (qwen-sse / qwen-spa / qwen-badge / qwen-adapter): префикс
  // 'qwen-' не добавляется, тег задан целиком. Гейт и кольцо — те же, что у diagLine.
  function diagTag(fullTag, fields) { emitDiag(fullTag, fields); }
  function emitDiag(fullTag, fields) {
    if (diagOn()) { printDiag(fullTag, fields); return; }
    if (GATE_SEEN) return;                       // гейт выключен — молчим
    try {
      diagRing.push([fullTag, fields]);
      if (diagRing.length > DIAG_RING_MAX) diagRing.shift();
    } catch (eRing) { /* ignore */ }
  }
  function printDiag(fullTag, fields) {
    try {
      var f = fields || {};
      diagLineCount++;
      // Канон utils/debug.ts:aiCmDiagLine (в MAIN-мир файл приходит первым —
      // core/background.js:173): тот же префикс '[AI CM][diag] ', та же форма k=v и тот же
      // гейт aiCmDebug. Хелпер может отсутствовать (срез-песочницы тестов) — тогда строчку
      // печатает локальный принтер в ТОЧНО таком же формате.
      if (typeof aiCmDiagLine === 'function') { aiCmDiagLine(fullTag, f); return; }
      var parts = [];
      for (var k in f) {
        if (!Object.prototype.hasOwnProperty.call(f, k)) continue;
        var v = f[k];
        parts.push(k + '=' + ((v === undefined || v === null) ? '(нет)' : String(v)));
      }
      console.log('[AI CM][diag] ' + fullTag + ' ' + parts.join(' '));
    } catch (ePrint) { /* ignore */ }
  }
  function flushDiagRing() {
    if (!diagOn()) { diagRing = []; return; }
    try {
      for (var i = 0; i < diagRing.length; i++) printDiag(diagRing[i][0], diagRing[i][1]);
    } catch (eFlush) { /* ignore */ }
    diagRing = [];
  }
  // URL документа одной строкой (диагностика точек смены чата/записи базы).
  function diagUrl() {
    try { return String((typeof location !== 'undefined' && location && location.href) || ''); } catch (eU) { return ''; }
  }

  // ===== URL-детект (приоритет qwen > openai: см. tests/qwen-*.test.js, пин D7) =====
  function urlOf(input) {
    try {
      if (typeof input === 'string') return input;
      if (input && typeof input.url === 'string') return input.url;
    } catch (eUrl) { /* ignore */ }
    return '';
  }
  function methodOf(init, input) {
    try {
      if (init && init.method) return String(init.method).toUpperCase();
      if (input && typeof input.method === 'string') return String(input.method).toUpperCase();
    } catch (eM) { /* ignore */ }
    return 'GET';
  }
  // Qwen-эндпоинт: /api/v2/chat/completions (версия — любая v<N>).
  // HYPOTHESIS: форма пути подтверждена живым сниффером 2026-09-18 для /api/v2/…
  var QWEN_COMPLETIONS_RE = /\/api\/v\d+\/chat\/completions(\?|$|\/)/;
  function isQwenCompletions(url, method) {
    if (method !== 'POST') return false;
    return QWEN_COMPLETIONS_RE.test(url);
  }

  // ---- O-39: эндпоинт ИСТОРИИ чата (JSON, не SSE) ----
  // Измерено 2026-09-20 ~17:00 (PROJECT_HANDOFF, O-39): GET /api/v2/chats/{id}?direction=up&limit=10,
  // application/json. Reasoning в payload: content_list[] элемент phase='thinking_summary'
  // (status='finished') → extras.summary_thought.content = массив абзацев summary. Здесь только
  // матчер и id чата; разбор payload — utils/qwen-history-parser.ts (parseQwenHistory).
  var QWEN_HISTORY_RE = /\/api\/v\d+\/chats\/([A-Za-z0-9_-]+)(?:[?#]|$)/;
  // Служебные сегменты того же префикса (POST /chats/new — создание чата) историей не являются:
  // GET-матчер их и так не увидит, но id-литерал исключаем явно — «шестой чат» не должен
  // подменить базу снимком создания чата.
  var QWEN_HISTORY_NOT_ID: Record<string, boolean> = { 'new': true, 'list': true, 'folders': true, 'tags': true, 'models': true };
  function isQwenHistory(url, method) {
    if (method !== 'GET') return false;
    var id = historyChatIdFromUrl(url);
    return !!id && QWEN_HISTORY_NOT_ID[id] !== true;
  }
  function historyChatIdFromUrl(url) {
    try {
      var m = QWEN_HISTORY_RE.exec(String(url || ''));
      if (m && m[1]) return decodeURIComponent(m[1]);
    } catch (eQh) { /* ignore */ }
    return '';
  }

  function chatIdFromUrl(url) {
    try {
      var m = /[?&]chat_id=([^&]+)/.exec(url);
      if (m) return decodeURIComponent(m[1]);
    } catch (eQ) { /* ignore */ }
    return '';
  }
  function chrOf(url?: any) {
    try {
      var m = /\/c\/([A-Za-z0-9_-]+)/.exec(String(location.pathname || ''));
      if (m) return m[1];
    } catch (eC) { /* ignore */ }
    return '';
  }
  // Текущий чат: id из пути /c/<id> (SPA-адрес) либо из query последнего запроса страницы.
  var currentChatId: string = chrOf();
  var lastReqChatId: string = '';

  // R2: модуль вложений (core/qwen/files.ts грузится ПЕРЕД перехватчиком). null — срезанная
  // сборка без модуля/старый манифест: каждое касание ниже проверяет наличие и молчит.
  var aiCmQwenFiles: any = (typeof window !== 'undefined' && window.AiCmQwenFiles) ? window.AiCmQwenFiles : null;
  // Ph2: каркас кадров импортирован статически. Фасад повторяет прежний контракт вызовов
  // (SF.frames / SF.normUsage / SF.mergeUsage), чтобы остальная логика не менялась.
  var SF: any = { frames: framesApi, normUsage: normalizeUsage, mergeUsage: mergeUsage };
  // R2: метаданные ПОСЛЕДНЕГО снимка. Ре-эмит после прихода текста вложения повторяет прежние
  // serverTokens/complete: токены не пересчитываются, а незавершённая пагинация не «закрывается».
  var lastEmitMeta: { tokens: number; complete: boolean; chatId: string; responseId: string } = { tokens: 0, complete: true, chatId: '', responseId: '' };

  // ===== Состояние разбора одного потока =====
  var sse: any = null;                 // активный стрим или null
  var turns: QwenTurn[] = [];                 // assistant-ходы: [{key, order, model, answer, reasoning, text, userKey}]
  var userTurns: QwenUserTurn[] = [];             // user-ходы: [{key, text}] — пары по parentId/fid запроса
  // Stage 6: последняя ПОЛНАЯ нативная цепочка (chat.history.messages + currentId).
  // Это не turns: узлы платформы с parentId, включая abandoned (offChain) — файл
  // выбирает активную ветку сам (utils/export/native-chain.ts).
  var lastNativeChain: any = null;
  // BUG-28 (Firefox): Qwen при SPA-возврате в чат отдаёт только виртуализированные
  // 20 сообщений и не повторяет запрос полной истории — бейдж застревал на 0.4 %.
  // Кэшируем ПОЛНЫЙ payload истории по chatId (до 3 чатов) и переигрываем его
  // после события смены чата. TTL не нужен: это данные текущей сессии страницы.
  var historyCache: Record<string, any> = Object.create(null);
  var historyCacheOrder: string[] = [];
  var HISTORY_CACHE_MAX: number = 3;
  function rememberHistory(chatId: string, payload: unknown): void {
    if (!chatId || !payload) return;
    var key = String(chatId);
    historyCache[key] = { payload: payload, savedAt: Date.now() };
    var idx = historyCacheOrder.indexOf(key);
    if (idx !== -1) historyCacheOrder.splice(idx, 1);
    historyCacheOrder.push(key);
    while (historyCacheOrder.length > HISTORY_CACHE_MAX) {
      var old = historyCacheOrder.shift();
      try { delete historyCache[old]; } catch (eDel) { historyCache[old] = null; }
    }
  }
  function replayHistoryCache(chatId: string): boolean {
    if (!chatId) return false;
    var cached = historyCache[String(chatId)];
    if (!cached || !cached.payload) return false;
    try {
      applyHistoryPayload(cached.payload, { chatId: String(chatId), url: 'cache:' + String(chatId), full: true });
      diagTag('qwen-history', { ts: Date.now(), event: 'cache-replay', chat: String(chatId).slice(0, 8) });
      return true;
    } catch (eReplay) {
      swallow(eReplay, 'qwen:history-cache-replay');
      return false;
    }
  }
  var lastParsedSummary: QwenParsedSummaryEntry[] = [];     // BUG-24 (диагностика): последний разбор истории — ключи/роли/длины
  // BUG-25 (follow-up): последний живой ответ, сохранённый в chrome.storage.local
  // до F5. Применяется ТОЛЬКО к пустому pending-ходу с тем же responseId/userKey/
  // вопросом; непустую историю не перезаписывает.
  var restoredLiveTail: any = null;
  var turnSeq: number = 0;
  var dispatchSig: string | null = null;
  var lastDispatchResult: boolean = false;

  function beginStream(meta: QwenHistoryMeta): void {
    sse = {
      chatId: meta.chatId || '',
      url: meta.url || '',        // только для диагностики qwen-sse (в detail не уходит)
      userPrompt: meta.userPrompt || '',
      userKey: meta.userKey || '',
      parentId: meta.parentId || '',
      model: meta.model || '',
      responseId: '',
      reasoning: '',
      answer: '',
      usage: null,                // нормализованный, кумулятивный → mergeUsage(prev,next,true)
      rawUsage: null,             // последний сырой usage-объект кадра (для серверных полей)
      usageFrames: 0,
      frames: 0,
      reasoningFrames: 0,
      answerFrames: 0,
      ended: false,
      finished: false
    };
  }

  // ===== Приёмка кадра =====
  function applyMeta(obj: any): void {
    if (!sse) return;
    var meta = obj['response.created'];
    if (!meta || typeof meta !== 'object') return;
    if (typeof meta.response_id === 'string' && meta.response_id) sse.responseId = meta.response_id;
    if (typeof meta.chat_id === 'string' && meta.chat_id) sse.chatId = meta.chat_id;
    if (typeof meta.parent_id === 'string') sse.parentId = meta.parent_id;
    diagLine('response-created', {
      chat: String(sse.chatId || '').slice(0, 8),
      response: String(sse.responseId || '').slice(0, 8),
      parent: String(sse.parentId || '').slice(0, 8)
    });
  }

  function applyUsage(obj: any): void {
    if (!sse || !obj || !obj.usage || typeof obj.usage !== 'object') return;
    var next = normalizeUsage(obj.usage);
    if (!next) return;
    // КУМУЛЯТИВНЫЙ usage Qwen: cumulative=true → ПЕРЕЗАПИСЬ последним кадром.
    // Сумма 63+174+337+553+884 = 2011 — неверно (антипод-пин D4).
    sse.usage = mergeUsage(sse.usage, next, true);
    sse.rawUsage = obj.usage;
    sse.usageFrames++;
    diagLine('usage', {
      frame: sse.usageFrames,
      input: next.input, output: next.output, total: next.total,
      reasoning: next.reasoning, cached: next.cached
    });
  }

  function applyDelta(obj: any): void {
    if (!sse) return;
    var choices = obj.choices;
    var d = (choices && choices[0] && choices[0].delta) ? choices[0].delta : null;
    if (!d || typeof d !== 'object') return;
    if (d.phase === PHASE_THINKING) {
      var extra = d.extra;
      var thought = extra && extra.summary_thought ? extra.summary_thought.content : null;
      if (Array.isArray(thought)) {
        // REPLACE, НЕ append: массив кумулятивный (1 → 2 → 3… элементов).
        sse.reasoning = thought.join('');
        sse.reasoningFrames++;
        diagLine('reasoning-replace', { items: thought.length, len: sse.reasoning.length });
      }
      return;
    }
    // phase === 'answer' (или фаза не указана — спека допускает оба варианта)
    if (typeof d.content === 'string' && d.content) {
      sse.answer += d.content;                 // APPEND
      sse.answerFrames++;
    }
  }

  function feedFrame(f: any): void {
    if (!sse || f.data == null) return;
    var raw = String(f.data).trim();
    if (!raw) return;
    if (raw === '[DONE]') { endStream('done-marker'); return; }
    var obj = null;
    try { obj = JSON.parse(raw); } catch (eParse) { swallow(eParse, 'qwen:feed-frame-parse'); return; }
    if (!obj || typeof obj !== 'object') return;
    sse.frames++;
    applyMeta(obj);
    applyUsage(obj);
    applyDelta(obj);
  }

  // ---- чтение потока: ТОЛЬКО через clone(); фолбэк без чтения тела ----
  // Ph2: каркас кадров вшит в бандл статическим import'ом — разрешать его лениво не нужно,
  // поэтому ветка «stream-frames-missing» удалена (модуль есть всегда, если собрался бандл).
  function consumeStream(resp: Response, meta?: QwenHistoryMeta): void {
    beginStream(meta);
    diagLine('consume-enter', { chat: String(meta.chatId || '').slice(0, 8) });
    var clone = null;
    try { clone = resp.clone(); } catch (eClone) { clone = null; }
    if (!clone) {
      // ФОЛБЭК (прецедент claude-intercept.js:1481-1492): клонирование недоступно —
      // тело страницы НЕ трогаем вовсе (никаких text()/Response()/reader'ов). Экспорт
      // получит DOM-базу из adapters/qwen-adapter.js.
      diagLine('stream-skip', { reason: 'clone-failed', fallback: 'dom' });
      sse = null;
      return;
    }
    if (!clone.body || typeof clone.body.getReader !== 'function') {
      diagLine('stream-skip', { reason: 'no-reader', fallback: 'dom' });
      sse = null;
      return;
    }
    Promise.resolve()
      .then(function () { return readFrames(clone); })
      .then(function () { endStream('body-end'); })
      .catch(function (eRead) {
        diagLine('stream-error', { err: String(eRead && eRead.message || eRead).slice(0, 80) });
        endStream('read-error');
      });
  }

  function readFrames(resp: Response): Promise<void> {
    var iterator = SF.frames(resp);
    if (!iterator || typeof iterator.next !== 'function') return Promise.resolve();
    var stopped = false;
    function step() {
      if (stopped) return Promise.resolve();
      return iterator.next().then(function (r) {
        if (!r || r.done) return;
        feedFrame(r.value);
        // Терминальный маркер потока ([DONE]): дальше кадры не нужны, чтение прекращаем —
        // у итератора вызывается return(), тело не «течёт» зря (страница читает свой клон).
        if (sse === null || (sse && sse.ended)) {
          stopped = true;
          if (typeof iterator.return === 'function') { try { iterator.return(); } catch (eRet) { /* ignore */ } }
          return;
        }
        return step();
      });
    }
    return step();
  }

  // ===== Завершение потока (идемпотентно — пин D6) =====
  function endStream(reason?: string): void {
    if (!sse || sse.ended) return;
    sse.ended = true;
    var s = sse;
    sse = null;
    diagLine('stream-end', {
      reason: reason,
      frames: s.frames, answerFrames: s.answerFrames, reasoningFrames: s.reasoningFrames,
      answerLen: s.answer.length, reasoningLen: s.reasoning.length
    });
    // O-35 (ДИАГНОСТИКА, только измерение): qwen-sse — итог разбора потока: сколько кадров
    // принято, был ли в них usage и какое серверное число из него вышло (это ровно то число,
    // которое уедет в detail.serverTokens → netServerTokens).
    diagTag('qwen-sse', {
      ts: Date.now(), event: 'stream-end', reason: reason, url: s.url || '',
      frames: s.frames, usageFrames: s.usageFrames,
      hasUsage: (s.usage && typeof s.usage.input === 'number') ? 1 : 0,
      serverTokens: (s.usage && typeof s.usage.input === 'number') ? s.usage.input : 0,
      output: (s.usage && typeof s.usage.output === 'number') ? s.usage.output : 0,
      total: (s.usage && typeof s.usage.total === 'number') ? s.usage.total : 0,
      reasoning: (s.usage && typeof s.usage.reasoning === 'number') ? s.usage.reasoning : 0
    });
    if (!s.answer && !s.reasoning) {
      // Пустой поток (обрыв/ретрай/не тот чат): состояние ходов не меняем.
      diagLine('emit-skip', { reason: 'empty-stream' });
      return;
    }
    try { recordTurn(s); } catch (eRec) {
      diagLine('record-error', { err: String(eRec && eRec.message || eRec).slice(0, 80) });
      return;
    }
    // BUG-25 (follow-up): живой ход завершён — отдаём ISOLATED-миру последний
    // ответ для журнала chrome.storage.local. Без URL/вложений, только текст.
    if (typeof dispatchLiveTail === 'function') dispatchLiveTail(s);
    // 2.4.1 (P2, метрика Qwen): помечаем снимок как пришедший из SSE-стрима — только у него
    // usage.input описывает РАЗМЕР ПРОМПТА ЭТОГО запроса («в модель сейчас»). У истории
    // usage обычно отсутствует (живой замер: hasUsage=0), поэтому источник важен.
    s.fromStream = true;
    emitSnapshot(s);
  }

  function composeTurnText(answer: any, reasoning: any): string {
    if (!reasoning) return answer;
    return REASONING_TAG + '\n' + reasoning + '\n\n' + ANSWER_TAG + '\n' + answer;
  }

  // BUG-25 (follow-up): нормализация текста для сверки вопроса журнала с историей.
  function liveTailNorm(value: any): any {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  // Живой ход завершён → отдать ISOLATED-миру запись журнала. Только текст,
  // без URL/вложений: безопасный манифест сохраняется.
  function dispatchLiveTail(s: any): void {
    try {
      if (!s || (!s.answer && !s.reasoning)) return;
      var chatId = s.chatId || currentChatId || '';
      if (!chatId) return;
      var detail = {
        v: 1,
        site: 'qwen',
        chatId: String(chatId),
        responseId: String(s.responseId || ''),
        userKey: String(s.userKey || ''),
        userPrompt: String(s.userPrompt || ''),
        answer: String(s.answer || ''),
        reasoning: String(s.reasoning || ''),
        model: String(s.model || ''),
        ts: Date.now()
      };
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenLiveTail, { detail: JSON.stringify(detail) }));
    } catch (eLiveTail) { swallow(eLiveTail, 'qwen:live-tail-dispatch'); }
  }

  // Подставить сохранённый живой ответ в пустой pending-ход. Никогда не трогает
  // завершённый/непустой ход; сверяет chatId, responseId/userKey/текст вопроса.
  function applyRestoredTailToTurn(turn: QwenTurn): boolean {
    try {
      var t = restoredLiveTail;
      if (!t || !turn || turn.pending !== true) return false;
      if (turn.text || turn.answer) return false;
      if (t.site && t.site !== 'qwen') return false;
      if (t.chatId && currentChatId && String(t.chatId) !== String(currentChatId)) return false;
      if (typeof t.ts === 'number' && t.ts > 0 && Date.now() - t.ts > 24 * 60 * 60 * 1000) {
        restoredLiveTail = null;
        return false;
      }
      if (!t.answer && !t.reasoning) return false;
      var keyMatch = !!(t.responseId && turn.key && String(t.responseId) === String(turn.key));
      var userKeyMatch = !!(t.userKey && turn.userKey && String(t.userKey) === String(turn.userKey));
      var prompt = turn.userKey ? userTextOf(turn.userKey) : '';
      var promptMatch = !!(t.userPrompt && prompt && liveTailNorm(t.userPrompt) === liveTailNorm(prompt));
      if (!keyMatch && !userKeyMatch && !promptMatch) return false;
      turn.answer = String(t.answer || '');
      turn.reasoning = String(t.reasoning || '');
      turn.text = composeTurnText(turn.answer, turn.reasoning);
      turn.pending = false;
      turn.filesOnly = false;
      turn.recoveredFrom = 'live-tail';
      restoredLiveTail = null;
      diagTag('qwen-live-tail', {
        ts: Date.now(), event: 'merged', chat: String(currentChatId || '').slice(0, 8),
        response: String(t.responseId || '').slice(0, 8),
        answerLen: turn.answer.length, reasoningLen: turn.reasoning.length
      });
      try {
        setTimeout(function () {
          try {
            window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenLiveTailMerged, {
              detail: JSON.stringify({ chatId: currentChatId || '', responseId: turn.key || '' })
            }));
          } catch (eMergedLater) { swallow(eMergedLater, 'qwen:live-tail-merged-event'); }
        }, 0);
      } catch (eMergedTimer) { swallow(eMergedTimer, 'qwen:live-tail-merged-timer'); }
      return true;
    } catch (eApplyTail) {
      swallow(eApplyTail, 'qwen:live-tail-merge');
      return false;
    }
  }

  // Поздний restore: журнал пришёл после записи pending-хода — ищем его по turns.
  function mergeRestoredLiveTail(): any {
    if (!restoredLiveTail) return false;
    for (var i = 0; i < turns.length; i++) {
      if (applyRestoredTailToTurn(turns[i])) return true;
    }
    return false;
  }

  // История финализировала ответ — журнал больше не нужен. responseId в detail
  // не даёт стереть запись нового live-хода страницей старого хода.
  function clearLiveTail(chatId, responseId) {
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenLiveTailClear, {
        detail: JSON.stringify({ chatId: String(chatId || ''), responseId: String(responseId || '') })
      }));
    } catch (eClearTail) { swallow(eClearTail, 'qwen:live-tail-clear'); }
  }

  // BUG-25 (follow-up): попросить ISOLATED прочитать журнал. Вызывается после
  // применения истории: к этому моменту currentChatId уже известен, а pending-ход
  // создан — restore listener сам вызовет mergeRestoredLiveTail().
  function requestLiveTail(): void {
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenLiveTailRequest));
    } catch (eReqTail) { swallow(eReqTail, 'qwen:live-tail-request'); }
  }

  // O-53: возвращает { turn, created } — пагинации нужно знать, какие ходы добавлены
  // ИМЕННО этой страницей (их order перенумеровывается под более старую страницу).
  function recordTurn(s: any): { turn: QwenTurn; created: boolean } {
    var chatId = s.chatId || lastReqChatId || currentChatId || '';
    var userKey = s.userKey || (s.parentId ? ('p:' + s.parentId) : '');
    if (s.userPrompt && userKey) {
      var known = false;
      for (var u = 0; u < userTurns.length; u++) {
        if (userTurns[u].key === userKey) { known = true; break; }
      }
      if (!known) userTurns.push({ key: userKey, text: s.userPrompt });
    }
    var key = s.responseId || (chatId + '#' + turnSeq);
    turnSeq++;
    var existing = null;
    for (var i = 0; i < turns.length; i++) {
      if (turns[i].key === key) { existing = turns[i]; break; }
    }
    var model = s.model || '';
    if (existing) {
      existing.answer = s.answer;
      existing.reasoning = s.reasoning;
      existing.text = composeTurnText(s.answer, s.reasoning);
      existing.fileText = (typeof s.fileText === 'string' && s.fileText !== existing.text) ? s.fileText : undefined;
      existing.userKey = existing.userKey || userKey;
      // v97: вклад extras пересчитывается вместе с текстом (диагностика; на метрику не влияет).
      if (typeof s.toolChars === 'number') existing.toolChars = s.toolChars;
      // R4: повторное применение той же страницы не должно оставлять на ходе флаг
      // «только вложение», если настоящий ответ уже пришёл.
      if (s.pending === true) existing.pending = true; else delete existing.pending;
      existing.filesOnly = (s.filesOnly === true && !s.answer && !s.reasoning && s.pending !== true);
      if (typeof applyRestoredTailToTurn === 'function') applyRestoredTailToTurn(existing);
      return { turn: existing, created: false };
    }
    // R4: заглушка «только вложение» (file-only:...), созданная на прошлой странице,
    // дожидается настоящего ответа. Пришёл assistant с тем же userKey — заполняем заглушку
    // и забираем реальный ключ: второго user-блока с тем же вопросом не появляется.
    var fileOnly = null;
    if (userKey) {
      for (var fi = 0; fi < turns.length; fi++) {
        var fc = turns[fi];
        if (fc && fc.filesOnly === true && typeof fc.key === 'string' &&
          fc.key.indexOf('file-only:') === 0 && fc.userKey === userKey) {
          fileOnly = fc;
          break;
        }
      }
    }
    if (fileOnly) {
      fileOnly.key = key;
      fileOnly.model = model || fileOnly.model;
      fileOnly.answer = s.answer || '';
      fileOnly.reasoning = s.reasoning || '';
      fileOnly.text = composeTurnText(fileOnly.answer, fileOnly.reasoning);
      fileOnly.fileText = (typeof s.fileText === 'string' && s.fileText !== fileOnly.text) ? s.fileText : undefined;
      if (s.pending === true) fileOnly.pending = true; else delete fileOnly.pending;
      fileOnly.filesOnly = (s.filesOnly === true && !s.answer && !s.reasoning && s.pending !== true);
      if (typeof applyRestoredTailToTurn === 'function') applyRestoredTailToTurn(fileOnly);
      return { turn: fileOnly, created: false };
    }
    // R4: ту же страницу «только вложение» могли применить ПОВТОРНО уже после того,
    // как заглушка забрала реальный ключ. Второй file-only ход для того же userKey
    // не нужен: иначе в экспорте появится второй user-блок с тем же вопросом.
    if (s.filesOnly === true && userKey && key.indexOf('file-only:') === 0) {
      for (var fj = 0; fj < turns.length; fj++) {
        var fd = turns[fj];
        if (fd && fd.filesOnly === true && fd.userKey === userKey) {
          return { turn: fd, created: false };
        }
      }
    }
    // O-54: order — строго больше максимального уже выданного. `turns.length` ломается после
    // перенумерации пагинацией: старые страницы получают отрицательные order, и живой ход,
    // добавленный следом, обязан встать в конец (max + 1), а не по счётчику элементов.
    var maxOrder = -1;
    for (var oi = 0; oi < turns.length; oi++) {
      if (typeof turns[oi].order === 'number' && turns[oi].order > maxOrder) maxOrder = turns[oi].order;
    }
    var added: any = {
      key: key,
      order: maxOrder + 1,
      model: model,
      userKey: userKey,
      answer: s.answer,
      reasoning: s.reasoning,
      text: composeTurnText(s.answer, s.reasoning),
      // BUG-27: чистый текст для файла (без веб-панелей); метрика читает text.
      fileText: (typeof s.fileText === 'string' && s.fileText !== composeTurnText(s.answer, s.reasoning)) ? s.fileText : undefined,
      filesOnly: (s.filesOnly === true && s.pending !== true),
      // v97 (диагностика qwen-mcp-diag): 0 — ход собран из SSE (extras там не читаются).
      toolChars: (typeof s.toolChars === 'number') ? s.toolChars : 0
    };
    if (s.pending === true) added.pending = true;
    if (typeof applyRestoredTailToTurn === 'function') applyRestoredTailToTurn(added);
    turns.push(added);
    return { turn: added, created: true };
  }

  interface QwenHistoryPrepared {
    m: any;
    parsed: QwenParsedHistory;
    fullDoc: boolean;
    chatId: string;
    payload: any;
    perfStart?: number;
  }
  interface QwenHistoryApplied {
    applied: number;
    created: any[];
    pageTurns: QwenTurn[];
    filesOnlyTurns: number;
    lastUsage: any;
    lastResponseId: string;
    lastModel: string;
  }
  type QwenHistoryPreparedResult = QwenHistoryPrepared | { skip: QwenApplyResult };

  // Full-history/pagination guard + разбор payload: до записи turns.
  function aiCmQwenPrepareHistoryPage(payload: any, meta?: QwenHistoryMeta): QwenHistoryPreparedResult {
    var m = meta || {}; var pgRaw = payload && payload.data && payload.data.chat && payload.data.chat.history ? payload.data.chat.history.pagination : null; var fullDoc = (m.full === true) || (typeof isFullHistoryUrl === 'function' && isFullHistoryUrl(m.url) && !pgRaw); /* O-57: полная история принята → страницу пагинации не применяем (до парсинга и recordTurn) */ if (fullHistoryBlocksPage(m.chatId || currentChatId || lastReqChatId, m.url, m)) return { skip: skipFullHistoryPage(m) };
    var parsed: QwenParsedHistory = parseQwenHistory(payload, { diag: diagTag });
    // BUG-24 (диагностика): что именно пришло в разборе — до записи turns/userTurns.
    try {
      lastParsedSummary = parsed.messages.map(function (pm) {
        return { k: String(pm.key || '').slice(0, 36), r: pm.role, len: String(pm.text || '').length, files: (pm.files ? pm.files.length : 0) };
      });
    } catch (eParsedSum) { swallow(eParsedSum, 'qwen:parsed-summary'); }
    if (!parsed.messages.length) {
      diagTag('qwen-history', { ts: Date.now(), event: 'skip', reason: 'no-messages', url: m.url || '' });
      return { skip: { added: 0, foreign: false, messages: 0 } };
    }
    var chatId = m.chatId || parsed.chatId || currentChatId || lastReqChatId || '';
    if (chatId) {
      lastReqChatId = chatId;
      if (!currentChatId) currentChatId = chatId;
    }
    if (currentChatId && m.chatId && m.chatId !== currentChatId) {
      // История ДРУГОГО чата (SPA-переход): в текущую базу не подмешивается — та же граница,
      // что у потоковой ветки (skip-request reason=other-chat).
      diagLine('skip-request', { reason: 'other-chat', req: String(m.chatId).slice(0, 8) });
      diagTag('qwen-history', { ts: Date.now(), event: 'skip', reason: 'other-chat', url: m.url || '' });
      return { skip: { added: 0, foreign: true } };
    }
    // BUG-25 (follow-up): если последний assistant этой страницы уже финализирован,
    // запись журнала для него больше не нужна. responseId в clear-событии защищает
    // журнал нового live-хода от стирания страницей старого.
    try {
      for (var ct = parsed.messages.length - 1; ct >= 0; ct--) {
        var ctm = parsed.messages[ct];
        if (!ctm || ctm.role !== 'assistant') continue;
        if ((ctm.text || ctm.reasoning) && typeof clearLiveTail === 'function') clearLiveTail(chatId, ctm.key);
        break;
      }
    } catch (eClearScan) { swallow(eClearScan, 'qwen:live-tail-clear-scan'); }
    return { m: m, parsed: parsed, fullDoc: fullDoc, chatId: chatId, payload: payload };
  }

  // Применение parsed-ходов к turns: recordTurn, вложения, file-only заглушки.
  function aiCmQwenApplyParsedHistory(parsed: QwenParsedHistory, m: any, chatId: string): QwenHistoryApplied {
    var pendingUserKey = '';
    var pendingUserText = '';
    // R2: вложения ТЕКУЩЕГО вопроса. Очередь вложений ставится после recordTurn: только там
    // появляется userKey хода, по которому экспорт ищет секции файлов (qfSectionsFor).
    var pendingUserFiles = [];
    var lastUsage = null;
    var lastResponseId = '';
    var lastModel = '';
    var applied = 0;
    var created = [], pageTurns = [];   // O-55: pageTurns — все ходы страницы (и новые, и adopted)
    var filesOnlyTurns = 0;
    // R4: вложения могут прийти и в user-узле, и в assistant-узле (наблюдённые формы).
    // В очередь ставим ОБЪЕДИНЕНИЕ, а источник пишем в диагностику (без имён/URL).
    function enqueueHistoryFiles(pendingUserFiles, rec, source) {
      if (!pendingUserFiles || !pendingUserFiles.length) return;
      if (!rec || !rec.turn || !rec.turn.userKey) return;
      // typeof-гард: срез-песочницы тестов (O-54) исполняют только эти функции, без
      // объявления aiCmQwenFiles в скоупе — там очередь вложений просто выключена.
      if (typeof aiCmQwenFiles !== 'undefined' && aiCmQwenFiles) {
        try { aiCmQwenFiles.qfEnqueueUserFiles(chatId, rec.turn.userKey, pendingUserFiles); }
        catch (eQf) { swallow(eQf, 'qwen:files-enqueue'); }
      }
      diagTag('qwen-history-files', {
        ts: Date.now(), event: 'enqueue', chat: String(chatId || '').slice(0, 8),
        source: source, files: pendingUserFiles.length
      });
    }
    for (var i = 0; i < parsed.messages.length; i++) {
      var msg = parsed.messages[i];
      if (msg.role === 'user') {
        pendingUserKey = msg.key || ('h:u:' + i);
        pendingUserText = msg.text || '';
        pendingUserFiles = Array.isArray(msg.files) ? msg.files : [];
        // R4: ход без текста, но с вложениями. Placeholder — данные, не перевод: без него
        // userTurns не получит запись, а buildSignature не отличит такой ход от пустого.
        if (!pendingUserText.trim() && pendingUserFiles.length) {
          pendingUserText = FILE_ONLY_PLACEHOLDER;
        }
        continue;
      }
      if (msg.role !== 'assistant') continue;
      var msgFiles = Array.isArray(msg.files) ? msg.files : [];
      var turnFiles = pendingUserFiles.concat(msgFiles);
      var msgPending = msg.pending === true;
      var filesOnly = !msg.text && !msg.reasoning;
      // R4: пустой ход по-прежнему не пишется, НО вложения — достаточная причина для хода
      // (раньше безусловный continue терял и файл, и user-блок).
      // BUG-25: пустой ход с done=false — не завершённый ответ, а ещё не дописанный
      // историей. Его нельзя молча выбрасывать: снимок обязан сохранить ход и
      // пометить его pending (в файле — пустой assistant + partial-reason).
      if (filesOnly && !turnFiles.length && !msgPending) continue;
      var fileSource = (pendingUserFiles.length && msgFiles.length) ? 'both'
        : (msgFiles.length ? 'assistant' : 'user');
      if (msg.usage) lastUsage = msg.usage;
      if (msg.key) lastResponseId = msg.key;
      if (msg.model) lastModel = msg.model;
      var rec = recordTurn({
        chatId: chatId,
        url: m.url || '',
        // responseId — ключ хода (как у стрима: response.created.response_id).
        responseId: msg.key || '',
        userPrompt: pendingUserText || (turnFiles.length ? FILE_ONLY_PLACEHOLDER : ''),
        userKey: pendingUserKey || (msg.key ? ('h:' + msg.key) : ('h:a:' + i)),
        parentId: msg.parentId || '',
        model: msg.model || '',
        reasoning: msg.reasoning || '',
        answer: msg.text || '',
        // BUG-27: чистый текст файла. undefined — «как text»; '' — намеренно пустой
        // (служебный ход лимита). Поэтому пустую строку нельзя подменять на undefined.
        fileText: msg.fileText,
        usage: msg.usage || null,
        rawUsage: null,
        usageFrames: msg.usage ? 1 : 0,
        frames: 1,
        reasoningFrames: msg.reasoning ? 1 : 0,
        answerFrames: msg.text ? 1 : 0,
        ended: !msgPending,
        finished: !msgPending,
        filesOnly: filesOnly,
        pending: msgPending,
        // v97 (диагностика qwen-mcp-diag): вклад extras в текст этого хода.
        toolChars: msg.toolChars || 0
      });
      // BUG-23: ход пришёл из истории (не из SSE) — при полной истории такие ходы
      // сверяются с активной цепочкой и лишние (из усечённой страницы) удаляются.
      if (rec && rec.turn) rec.turn.fromHistory = true;
      // R2/R4: вложения хода — в очередь core/qwen/files.ts. Ключ — userKey ИМЕННО
      // этого хода (rec.turn.userKey): emitSnapshot достаёт пользовательский блок
      // через userTextOf, а filesOnly-ход ассистента подавляется при сборке снимка.
      if (rec && rec.turn && rec.turn.userKey) {
        enqueueHistoryFiles(turnFiles, rec, fileSource);
      }
      if (filesOnly && !msgPending) filesOnlyTurns++;
      // Ход обработан — pending относится ровно к нему. Без сброса хвост вложений
      // уезжал бы в следующий assistant.
      pendingUserKey = '';
      pendingUserText = '';
      pendingUserFiles = [];
      // O-53: ходы этой страницы — в created (их order перенумеровывает пагинация).
      if (rec && rec.turn) { pageTurns.push(rec.turn); if (rec.created) created.push(rec); }
      applied++;
    }
    // R4: сообщение только с вложениями БЕЗ ответа assistant. Отдельного хода-ответа нет,
    // поэтому заводим пользовательский ход-заглушку: файл получает userKey и попадает
    // в базу (а при приходе настоящего ответа заглушку заберёт adoption в recordTurn).
    if (pendingUserKey && pendingUserFiles.length) {
      var recU = recordTurn({
        chatId: chatId,
        url: m.url || '',
        responseId: 'file-only:' + pendingUserKey,
        userPrompt: pendingUserText || FILE_ONLY_PLACEHOLDER,
        userKey: pendingUserKey,
        parentId: '',
        model: '',
        reasoning: '',
        answer: '',
        usage: null,
        rawUsage: null,
        usageFrames: 0,
        frames: 0,
        reasoningFrames: 0,
        answerFrames: 0,
        ended: true,
        finished: true,
        filesOnly: true
      });
      if (recU && recU.turn) recU.turn.fromHistory = true;
      if (recU && recU.turn && recU.turn.userKey) {
        enqueueHistoryFiles(pendingUserFiles, recU, 'user');
      }
      if (recU && recU.turn) { pageTurns.push(recU.turn); if (recU.created) created.push(recU); }
      filesOnlyTurns++;
      applied++;
      pendingUserKey = '';
      pendingUserText = '';
      pendingUserFiles = [];
    }
    return {
      applied: applied,
      created: created,
      pageTurns: pageTurns,
      filesOnlyTurns: filesOnlyTurns,
      lastUsage: lastUsage,
      lastResponseId: lastResponseId,
      lastModel: lastModel
    };
  }

  // Хвост страницы: чистка цепочки, пагинация, снимок и emit.
  function aiCmQwenEmitHistorySnapshot(prepared: QwenHistoryPrepared, appliedRes: QwenHistoryApplied): QwenApplyResult {
    var parsed = prepared.parsed;
    var m = prepared.m;
    var chatId = prepared.chatId;
    var fullDoc = prepared.fullDoc;
    var payload = prepared.payload;
    var applied = appliedRes.applied;
    var created = appliedRes.created;
    var pageTurns = appliedRes.pageTurns;
    var filesOnlyTurns = appliedRes.filesOnlyTurns;
    var lastUsage = appliedRes.lastUsage;
    var lastResponseId = appliedRes.lastResponseId;
    var lastModel = appliedRes.lastModel;
    if (!applied) {
      diagTag('qwen-history', { ts: Date.now(), event: 'skip', reason: 'no-turns', url: m.url || '' });
      return { added: 0, foreign: false, messages: parsed.messages.length };
    }
    // BUG-25 (follow-up): журнал мог прийти после записи pending-хода — добираем.
    if (typeof mergeRestoredLiveTail === 'function') mergeRestoredLiveTail();
    // И просим ISOLATED прочитать журнал: к этому моменту pending-ход уже создан,
    // restore listener сольёт текст, даже если стартовый restore был слишком ранним.
    if (typeof requestLiveTail === 'function') requestLiveTail();
    // Дубль reasoning в payload — ИЗМЕРЕНИЕ, не поведение: парсер уже взял первое вхождение,
    // второй копии в тексте нет. Строка живёт только под гейтом aiCmDebug (канон diagTag).
    if (parsed.duplicates > 0 || parsed.thinkingDuplicates > 0) {
      diagTag('qwen-history-duplicate', {
        ts: Date.now(), event: 'duplicate', url: m.url || '',
        messages: parsed.duplicates, thinking: parsed.thinkingDuplicates,
        nodes: parsed.nodes, taken: 'first'
      });
    }
    // O-53/O-55: страница истории (цикл ИЛИ публичный ?cursor=) — ПЕРЕД собранными, все ходы.
    // BUG-23: полная история доказала ветвление (chain=1, truncated=0) — снимаем
    // history-ходы, которых нет в активной цепочке. Иначе синтетический ход из
    // усечённой страницы (userKey h:…) остаётся в конце и попадает в экспорт.
    // Живой поток и file-only заглушки не трогаем.
    if (fullDoc && parsed.chain === true && parsed.truncated !== true) {
      var keepKeys = {};
      for (var ki = 0; ki < parsed.messages.length; ki++) {
        var km = parsed.messages[ki];
        if (km && km.key) keepKeys[km.key] = 1;
      }
      for (var ti = turns.length - 1; ti >= 0; ti--) {
        var tt = turns[ti];
        if (!tt || tt.fromHistory !== true) continue;
        if (tt.filesOnly === true || (typeof tt.key === 'string' && tt.key.indexOf('file-only:') === 0)) continue;
        if (typeof sse !== 'undefined' && sse && sse.responseId && sse.responseId === tt.key) continue;
        if (!keepKeys[tt.key]) turns.splice(ti, 1);
      }
    }
    if (created.length) renumberHistoryPage(pageTurns, m.paginate, m.url); if (fullDoc && parsed.chain === true && typeof reindexByChain === 'function') reindexByChain(pageTurns); if (fullDoc && pq && typeof pqAbort === 'function') pqAbort('full-history');
    // Stage 6: нативную цепочку запоминаем ТОЛЬКО для полного документа, где разбор
    // словаря доказал активную ветку. turnCount фиксирует состояние turns в момент
    // приёмки: если позже придёт живой ход, native устареет и файл возьмёт turns-путь.
    // Битый parentId/цикл (truncated) не запоминаем — цепочка не доказана.
    if (fullDoc && parsed.chain === true && parsed.truncated !== true &&
        parsed.nativeNodes && parsed.nativeNodes.length &&
        (!currentChatId || !chatId || String(chatId) === String(currentChatId))) {
      // typeof-гард: срез-песочницы qwen-тестов объявляют только список FNS, без этого
      // состояния — там ветка просто не исполняется (поведение прежнее).
      if (typeof lastNativeChain !== 'undefined') {
        // Число assistant-узлов активной ветки — эталон свежести. Если в turns позже
        // появится живой ход, их станет больше и native будет отвергнут (turns-фолбэк).
        var nativeAssistantCount = 0;
        for (var ni = 0; ni < parsed.nativeNodes.length; ni++) {
          var nn = parsed.nativeNodes[ni];
          if (nn && nn.offChain !== true && nn.role === 'assistant') nativeAssistantCount++;
        }
        lastNativeChain = {
          chatId: chatId,
          nodes: parsed.nativeNodes,
          currentId: parsed.currentId || '',
          turnCount: nativeAssistantCount,
          ts: Date.now()
        };
      }
    }
    // O-53: пагинация стартует ДО emit — первый снимок сразу честно неполный
    // (historyComplete=false), а не «полный, но потом вдруг нет» (дефект базовой страницы).
    var paginating = false, fullPending = false;
    if (!m.paginate && !fullDoc) {
      var fullStatus = (typeof ensureFullHistory === 'function') ? ensureFullHistory(chatId, m.url, payload, m, created.length) : false; fullPending = (fullStatus === 'pending'); if (!fullStatus) { try { paginating = startQwenPagination(m, payload, created.length); }
      catch (eStart) { swallow(eStart, 'qwen:paginate-start'); } }
    }
    var partialFlag = (m.paginate || paginating || fullPending);
    // BUG-28: полный payload — в кэш чата (для SPA-возврата, где сеть молчит).
    if (fullDoc === true && String(m.url || '').indexOf('cache:') !== 0) {
      rememberHistory(chatId, payload);
    }
    var emitted = emitSnapshot({
      chatId: chatId,
      url: m.url || '',
      model: lastModel,
      responseId: lastResponseId,
      usage: lastUsage,
      rawUsage: null,
      frames: applied,
      usageFrames: lastUsage ? 1 : 0,
      reasoningFrames: 0,
      answerFrames: 0,
      reasoning: '',
      answer: '',
      ended: true,
      finished: true,
      // O-53: неполнота ТОЛЬКО у промежуточной страницы; финал взводит pqFinish.
      complete: !partialFlag,
      partial: partialFlag ? { pages: (pq ? pq.pages : 0), reason: 'in-progress' } : null
    });
    // P1 perf: payload entry -> history emit (ms). -1, если старт не записан.
    var applyMs = (typeof prepared.perfStart === 'number')
      ? Math.max(0, Math.round((aiCmQwenPerfNow() - prepared.perfStart) * 10) / 10)
      : -1;
    diagTag('qwen-history', {
      ts: Date.now(), event: 'emit', url: m.url || '', chat: String(chatId || '').slice(0, 8),
      nodes: parsed.nodes, messages: parsed.messages.length, turns: applied,
      reasonings: parsed.reasoningMessages, duplicates: parsed.duplicates,
      thinking: parsed.thinkingDuplicates, filesOnly: filesOnlyTurns,
      hasUsage: (lastUsage && typeof lastUsage.input === 'number') ? 1 : 0,
      serverTokens: (lastUsage && typeof lastUsage.input === 'number') ? lastUsage.input : 0,
      applyMs: applyMs,
      emitted: emitted ? 1 : 0
    });
    // O-53: added — сколько ходов добавила ИМЕННО эта страница (для pqStep), foreign=false.
    return { added: created.length, foreign: false, messages: parsed.messages.length };
  }

  // O-39/O-56: разбор payload истории (content_list/reasoning, tool-extras, files,
  // native-chain) вынесен в utils/qwen-history-parser.ts (Stage 19). Здесь — только
  // применение разбора к turns: applyHistoryPayload/recordTurn/emitSnapshot.

  // Ходы истории → то же состояние turns (recordTurn) и ТОТ ЖЕ снимок (emitSnapshot): reasoning
  // уезжает в detail.messages[].reasoning и в текст хода секциями [REASONING]/[ANSWER].
  // usage для снимка — usage ПОСЛЕДНЕГО assistant-хода (как у стрима: последний кумулятивный).
  // P1 perf (2026-12-06): in-product span "payload → history emit".
  // Дополняет aiCmPerf адаптера (extractMessages): здесь меряется MAIN-путь
  // parseQwenHistory -> apply -> emitSnapshot. Пишется только в diagTag
  // (aiCmDebug), поэтому в production не создаёт нагрузки на лог.
  function aiCmQwenPerfNow(): number {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function applyHistoryPayload(payload: any, meta?: QwenHistoryMeta): QwenApplyResult {
    var perfStart = aiCmQwenPerfNow();
    var prepared = aiCmQwenPrepareHistoryPage(payload, meta);
    if ('skip' in prepared) return prepared.skip;
    prepared.perfStart = perfStart;
    var applied = aiCmQwenApplyParsedHistory(prepared.parsed, prepared.m, prepared.chatId);
    return aiCmQwenEmitHistorySnapshot(prepared, applied);
  }

  // ---- v83 (MCP-синк): заказ сетевого снимка (MAIN → ISOLATED) ----
  // Пока ответ истории в полёте, ISOLATED-контур ОБЯЗАН ждать сеть: автоэкспорт и публикация
  // снимка метрики по DOM-базе до ответа давали файл 218k, а пришедший корректный счёт 92k
  // после этого резался below-threshold-hysteresis — второй экспорт не случался (12:33:02.891,
  // baseComplete=0). 'end' шлётся на КАЖДОМ выходе consume*, в т.ч. на ошибках: сигнал
  // «заказ закрыт» не должен теряться (в content.ts есть ещё и TTL-страховка).
  function emitHistoryPending(phase, chatId, url) {
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenHistoryPending, {
        detail: { site: 'qwen', phase: phase, chatId: String(chatId || ''), url: String(url || '') }
      }));
    } catch (ePend) { swallow(ePend, 'qwen:history-pending'); }
  }

  // ---- O-39: чтение истории — ТОЛЬКО через clone() (тело страницы не трогаем) ----
  // Тело истории — JSON: resp.clone().json() (эквивалент потоковой ветки с clone()): страница
  // читает свой ответ, мы — свой клон. Сбой clone()/json() — тихий фолбэк на DOM-базу.
  function consumeHistory(resp: Response, meta?: QwenHistoryMeta): any {
    var clone = null;
    try { clone = resp.clone(); } catch (eClone) { clone = null; }
    if (!clone) {
      emitHistoryPending('end', meta.chatId, meta.url);
      diagTag('qwen-history', { ts: Date.now(), event: 'skip', reason: 'clone-failed', url: meta.url || '' });
      return;
    }
    var parsedPromise = null;
    try {
      if (typeof clone.json === 'function') parsedPromise = clone.json();
      else if (typeof clone.text === 'function') {
        parsedPromise = clone.text().then(function (t) { return JSON.parse(String(t == null ? '' : t)); });
      }
    } catch (eJson) { parsedPromise = null; }
    if (!parsedPromise || typeof parsedPromise.then !== 'function') {
      emitHistoryPending('end', meta.chatId, meta.url);
      diagTag('qwen-history', { ts: Date.now(), event: 'skip', reason: 'no-json', url: meta.url || '' });
      return;
    }
    Promise.resolve(parsedPromise).then(function (payload) {
      // v83: ответ пришёл — снимаем заказ ДО применения снимка, чтобы ISOLATED-контур
      // успел пересчитать метрику на этом же проходе (иначе снимок публиковался бы
      // только следующим внешним вызовом processAndSend).
      emitHistoryPending('end', meta.chatId, meta.url);
      try {
        applyHistoryPayload(payload, meta);
      } catch (eApply) {
        diagTag('qwen-history', {
          ts: Date.now(), event: 'error', url: meta.url || '',
          err: String(eApply && eApply.message || eApply).slice(0, 80)
        });
      }
    }, function (eRead) {
      emitHistoryPending('end', meta.chatId, meta.url);
      diagTag('qwen-history', {
        ts: Date.now(), event: 'skip', reason: 'json-error', url: meta.url || '',
        err: String(eRead && eRead.message || eRead).slice(0, 80)
      });
    });
  }

  // ---- O-39 (вариант B, XHR-транспорт): чтение истории из XMLHttpRequest ----
  // Живой прогон 2026-09-20 18:09-18:25 (чат 7fec9bd3): Network Type=xhr,
  // Initiator jquery.min.js:1 — история ходит ЧЕРЕЗ XHR, и fetch-хук её не видит вовсе.
  // Поэтому тот же контракт поднимается на XHR-транспорт: тела страницы не трогаем,
  // читаем УЖЕ готовое (responseText/response), своих запросов не делаем.
  // Любое исключение здесь ловится и глушится: ответ, статус, события и порядок
  // колбэков страницы не меняются.
  function consumeHistoryXhr(xhr: any, meta?: QwenHistoryMeta): any {
    var m = meta || {};
    try { /* O-57: полная история уже в базе → пагинацию сайта не читаем и не применяем (до разбора тела) */ if (fullHistoryBlocksPage(m.chatId || currentChatId || lastReqChatId, m.url, m)) return skipFullHistoryPage(m, 'xhr');
      var status = 0;
      try { status = Number(xhr.status) || 0; } catch (eXSt) { status = 0; }
      if (status && (status < 200 || status >= 300)) {
        diagLine('response-skip', { reason: 'http', status: status });
        diagTag('qwen-history', {
          ts: Date.now(), event: 'skip', reason: 'http', status: status,
          url: m.url || '', transport: 'xhr'
        });
        return;
      }
      var rt = '';
      try { rt = (xhr.responseType == null) ? '' : String(xhr.responseType); } catch (eXRt) { rt = ''; }
      var payload = null;
      if (rt === '' || rt === 'text') {
        var raw = '';
        try { raw = xhr.responseText; } catch (eXBody) {
          diagTag('qwen-history', {
            ts: Date.now(), event: 'skip', reason: 'body-unreadable', url: m.url || '', transport: 'xhr'
          });
          return;
        }
        try {
          payload = JSON.parse(String(raw == null ? '' : raw));
        } catch (eXParse) {
          diagLine('response-error', { err: String(eXParse && eXParse.message || eXParse).slice(0, 80) });
          diagTag('qwen-history', {
            ts: Date.now(), event: 'error', url: m.url || '', transport: 'xhr',
            err: String(eXParse && eXParse.message || eXParse).slice(0, 80)
          });
          return;
        }
      } else if (rt === 'json') {
        // responseText при responseType='json' не читается (в браузере/ jsdom бросает
        // InvalidStateError): тело уже разобрано движком — берём готовый объект xhr.response.
        try { payload = xhr.response; } catch (eXJson) { payload = null; }
        if (payload === null || payload === undefined) {
          diagTag('qwen-history', {
            ts: Date.now(), event: 'skip', reason: 'no-json', url: m.url || '', transport: 'xhr'
          });
          return;
        }
      } else {
        // Прочие responseType (blob/arraybuffer/document/stream) — тихий skip: истории там нет.
        diagTag('qwen-history', {
          ts: Date.now(), event: 'skip', reason: 'response-type', responseType: rt,
          url: m.url || '', transport: 'xhr'
        });
        return;
      }
      // ТОТ ЖЕ путь, что у fetch-ветки (consumeHistory → applyHistoryPayload): парсер не дублируется.
      // O-53: заголовки этого XHR (setRequestHeader) — для реплея старых страниц. meta остаётся
      // литералом (байтовый пин O-39), заголовки читает только старт цикла пагинации.
      lastHistoryHeaders = (xhr && xhr.__aiCmQwenHistHeaders) ? xhr.__aiCmQwenHistHeaders : null;
      if (isFullHistoryUrl(m.url)) noteNativeFullHistory(m.chatId); applyHistoryPayload(payload, { chatId: m.chatId, url: m.url });
      lastHistoryHeaders = null;
    } catch (eXConsume) {
      diagTag('qwen-history', {
        ts: Date.now(), event: 'error', url: m.url || '', transport: 'xhr',
        err: String(eXConsume && eXConsume.message || eXConsume).slice(0, 80)
      });
    }
  }

  // ===== EMIT: контракт ai-cm-full-history (как у DeepSeek, только нужные Qwen поля) =====
  function buildSignature(serverTokens: number, complete: any, soft: any): string | null {
    try {
      var parts = [String(currentChatId || ''), String(turns.length), String(serverTokens || 0)];
      // O-53: полнота — часть сигнатуры. Иначе промежуточный (complete=false) и финальный
      // (complete=true) снимки одной базы дедупятся и финальный emit теряется.
      parts.push('c:' + (complete === false ? 0 : 1));
      // R1: мягкий финал с тем же complete=false и набором ходов дедупился бы без s-слагаемого.
      // П1: |u:сумма длин вопросов — потеря вопроса не меняет turns/serverTokens, без агрегата
      // ре-эмит глушится дедупом; typeof-гард O-54, 'na' в срез-песочницах.
      parts.push('s:' + (soft === true ? 1 : 0)); if (typeof userTurns !== 'undefined' && userTurns) parts.push('u:' + userTurns.reduce(function (n, u) { return n + ((u && typeof u.text === 'string') ? u.text.length : 0); }, 0));
      for (var i = 0; i < turns.length; i++) {
        var t = turns[i];
        parts.push(t.key + ':' + t.userKey + ':' + t.order + ':' +
          (t.text || '').length + ':' + (t.reasoning || '').length);
        // R2: длина секций вложений — часть сигнатуры. Текст файла живёт ВНЕ turns (у
        // пользовательского блока), поэтому без этого слагаемого приход текста не меняет
        // подпись, и ре-эмит глушится дедупом same-signature (файл уходил бы без содержимого).
        // typeof-гард — для срез-песочниц тестов (O-54): без модуля слагаемого просто нет.
        if (typeof aiCmQwenFiles !== 'undefined' && aiCmQwenFiles && t.userKey) {
          try { parts.push('f:' + aiCmQwenFiles.qfSectionLength(currentChatId, t.userKey)); }
          catch (eSigSec) { parts.push('f:0'); }
          try {
            if (typeof aiCmQwenFiles.qfAttachTokensFor === 'function') {
              parts.push('d:' + (aiCmQwenFiles.qfAttachTokensFor(currentChatId, t.userKey) || 0));
            }
          } catch (eSigDoc) { parts.push('d:0'); }
        }
      }
      return parts.join('|');
    } catch (eSig) { return null; }
  }

  function userTextOf(key: string): string {
    if (!key) return '';
    for (var i = 0; i < userTurns.length; i++) {
      if (userTurns[i].key === key) return userTurns[i].text;
    }
    return '';
  }

  // BUG-24: чистая сборка сообщений из ТЕКУЩИХ turns/userTurns, без диспатча и без
  // записи dispatchSig. Её использует и emitSnapshot (сетевой снимок), и мост
  // exportSnapshot (ручной/авто-экспорт): файл больше не зависит от того, успел ли
  // последний emit получить полную историю.
  function buildSnapshotData() {
    var pieces = [];
    var messages = [];
    var reasonings = [];
    var ids = [];
    var reasoningTurns = 0;
    var lastModel = '';
    // R2 (2.4.1): токены документов считаются отдельно (qfAttachTokensFor), а в
    // тексте хода остаётся только метка вложения. Так полный текст не раздувает
    // снапшот/экспорт, но контекст учитывается полностью.
    var attachTokens = 0;
    // 2.4.1: очередь вложений ещё не пуста — числовой бейдж показывать рано.
    // qwen-files отвечает 0, когда все fetch завершены (успех или провал).
    var filesPending = 0;
    try {
      if (typeof aiCmQwenFiles !== 'undefined' && aiCmQwenFiles &&
          typeof aiCmQwenFiles.qfPendingCount === 'function') {
        filesPending = aiCmQwenFiles.qfPendingCount() || 0;
      }
    } catch (eFilesPending) { if (typeof swallow === 'function') swallow(eFilesPending, 'qwen:files-pending'); }
    // BUG-25: последний assistant-ход истории ещё не финализирован. Флаг едет в
    // detail/снимок: файл получает partialReason=history-not-finalized, а не молчит.
    var tailPending = false;
    // BUG-25 (follow-up): ход восстановлен из журнала live-tail — native-цепочку
    // не используем, иначе она перекроет восстановленный текст пустым узлом.
    var recoveredLiveTail = false;
    // BUG-24: ход с userKey, но без user-блока (нет текста и нет секций вложений) —
    // это разрыв пары, а не легитимный пустой ход. Снимок с таким разрывом не может
    // объявлять себя полным: иначе ручной экспорт молча отдаёт A→A и теряет реплику.
    var missingUserBlocks = 0;
    // O-54: пагинация перенумеровывает старые страницы в отрицательные order (assignPageOrders),
    // поэтому порядок добавления в turns уже НЕ равен хронологии: снимок собираем по order
    // (старые → новые). Без сортировки файл начинался с 10 последних турнов, а старые
    // страницы дописывались в конец — ходы в файле шли не по времени.
    var sortedTurns = turns.slice().sort(function (a, b) { return a.order - b.order; });
    for (var i = 0; i < sortedTurns.length; i++) {
      var t = sortedTurns[i];
      var userText = userTextOf(t.userKey);
      // R2: секции вложений вопроса — ТОЛЬКО в пользовательский блок (не в текст ответа):
      // в экспорте файл стоит рядом с сообщением, к которому он приложен. Ход из одних
      // вложений (без текста вопроса) тоже попадает в базу — ради этого файла он и нужен.
      var fileSec = '';
      var fileTokens = 0;
      if (typeof aiCmQwenFiles !== 'undefined' && aiCmQwenFiles && t.userKey) {
        try {
          if (typeof aiCmQwenFiles.qfMarkerSectionsFor === 'function') {
            fileSec = aiCmQwenFiles.qfMarkerSectionsFor(currentChatId, t.userKey) || '';
            if (typeof aiCmQwenFiles.qfAttachTokensFor === 'function') {
              fileTokens = aiCmQwenFiles.qfAttachTokensFor(currentChatId, t.userKey) || 0;
            }
          } else {
            // Совместимость со старым модулем в срез-песочницах: полная секция,
            // токены уже внутри текста — отдельно не добавляем.
            fileSec = aiCmQwenFiles.qfSectionsFor(currentChatId, t.userKey) || '';
          }
        } catch (eFileSec) { if (typeof swallow === 'function') swallow(eFileSec, 'qwen:files-sections'); }
      }
      attachTokens += fileTokens;
      if (userText || fileSec) {
        var userBlock = userText ? (userText + fileSec) : fileSec.replace(/^\n\n/, '');
        pieces.push(userBlock);
        ids.push('u:' + t.userKey);
        messages.push({ role: 'user', text: userBlock, reasoning: '' });
        reasonings.push('');
      } else if (t.userKey) {
        // userKey есть, но ни текста, ни файлов — пара неполная (BUG-24). Пустой userKey
        // (например, живой ход без prompt) разрывом не считаем: сопоставлять нечего.
        missingUserBlocks++;
      }
      // R4: у filesOnly-хода ответа нет — пустой assistant-блок не пишем (иначе в MD
      // висел бы «### ASSISTANT» без текста, а в TXT — пустая роль). Модель хода при
      // этом не теряем: она нужна шапке экспорта, хотя текста ответа нет.
      if (t.model) lastModel = t.model;
      if (!t.filesOnly || t.text || t.pending === true) {
        pieces.push(t.text);
        ids.push(t.key);
        // BUG-27: в файл — чистый ответ (без веб-панелей), reasoning-секции собираются
        // тем же composeTurnText, что и полный t.text (разница только в answer).
        // Пустая строка — валидный fileText (служебный ход), поэтому проверяем тип, не truthy.
        var fileAnswer = (typeof t.fileText === 'string') ? t.fileText : t.answer;
        var fileMsgText = composeTurnText(fileAnswer, t.reasoning);
        var msg: any = { role: 'assistant', text: fileMsgText, reasoning: t.reasoning || '' };
        // hiddenReasoning — та же пометка, что у DeepSeek: сырой режим экспорта
        // (utils/export-emit-pipeline.ts:includeHiddenExportBlocks) читает её,
        // обычный режим урезает секции до [ANSWER] (stripReasoningSections).
        if (t.reasoning) { msg.hiddenReasoning = t.reasoning; reasoningTurns++; }
        messages.push(msg);
        reasonings.push(t.reasoning || '');
        // Флаг относится РОВНО к последнему assistant-блоку: более поздний
        // завершённый ответ снимает pending (история дописалась/пришёл SSE).
        tailPending = (t.pending === true);
        if (t.recoveredFrom === 'live-tail') recoveredLiveTail = true;
      }
    }
    return {
      pieces: pieces, messages: messages, reasonings: reasonings, ids: ids,
      reasoningTurns: reasoningTurns, lastModel: lastModel, missingUserBlocks: missingUserBlocks,
      tailPending: tailPending, recoveredLiveTail: recoveredLiveTail, sortedTurns: sortedTurns,
      attachTokens: attachTokens, filesPending: filesPending
    };
  }

  // Мост для ISOLATED-мира: отдать файлу сообщения из ТЕКУЩЕГО состояния turns/userTurns.
  // Синхронный CustomEvent (как Gemini turns-snap): контент-скрипт ждёт ответ сразу.
  function exportSnapshot() {
    if (typeof mergeRestoredLiveTail === 'function') mergeRestoredLiveTail();
    var d = buildSnapshotData();
    var snapshotChatId = currentChatId || lastReqChatId || '';
    // Stage 6: полная нативная цепочка текущего чата. Отдаём узлы как есть (вместе
    // с offChain), а активную ветку выбирает buildNativeChain в ISOLATED-мире.
    var native = null;
    var nativeFresh = (typeof lastNativeChain === 'undefined' || !lastNativeChain ||
      typeof lastNativeChain.turnCount !== 'number');
    // BUG-25 (диагностика): ПОЧЕМУ native-цепочка не попала в файл. Без причины
    // нельзя отличить «нет полной истории» от «turns ушли вперёд».
    var nativeFreshReason = nativeFresh ? 'no-native' : 'fresh';
    if (!nativeFresh && typeof turns !== 'undefined' && turns) {
      // filesOnly-заглушки не дают assistant-узла в истории — их не считаем.
      var expectedTurns = 0;
      for (var nt = 0; nt < turns.length; nt++) {
        if (turns[nt] && turns[nt].filesOnly !== true) expectedTurns++;
      }
      nativeFresh = expectedTurns <= lastNativeChain.turnCount;
      if (!nativeFresh) nativeFreshReason = 'stale-turns';
    }
    if (typeof lastNativeChain !== 'undefined' && lastNativeChain && nativeFresh &&
        lastNativeChain.nodes && lastNativeChain.nodes.length &&
        (!lastNativeChain.chatId || !snapshotChatId ||
          String(lastNativeChain.chatId) === String(snapshotChatId))) {
      // R2: текст вложений живёт в core/qwen/files.ts и приходит асинхронно, поэтому
      // накладываем его в момент экспорта (как buildSnapshotData), а не при парсинге.
      var nativeNodes = [];
      for (var nni = 0; nni < lastNativeChain.nodes.length; nni++) {
        var nn = lastNativeChain.nodes[nni];
        var sec = '';
        if (nn && nn.role === 'user' && lastNativeChain.chatId &&
            typeof aiCmQwenFiles !== 'undefined' && aiCmQwenFiles) {
          try { sec = aiCmQwenFiles.qfSectionsFor(lastNativeChain.chatId, nn.fileKey || nn.id) || ''; }
          catch (eNativeFiles) { if (typeof swallow === 'function') swallow(eNativeFiles, 'qwen:native-files-sections'); }
        }
        if (!sec) { nativeNodes.push(nn); continue; }
        var nodeCopy: any = {};
        for (var nk in nn) {
          if (Object.prototype.hasOwnProperty.call(nn, nk)) nodeCopy[nk] = nn[nk];
        }
        nodeCopy.text = nodeCopy.text ? (nodeCopy.text + sec) : sec.replace(/^\n\n/, '');
        if (typeof nodeCopy.fileText === 'string' && nodeCopy.fileText) {
          nodeCopy.fileText = nodeCopy.fileText + sec;
        }
        nativeNodes.push(nodeCopy);
      }
      native = {
        nodes: nativeNodes,
        currentId: lastNativeChain.currentId || '',
        linear: false
      };
    }
    if (d.recoveredLiveTail === true) {
      // Восстановленный live-tail важнее native: native-узел ещё пустой pending.
      native = null;
      nativeFreshReason = 'live-tail';
    } else if (native) nativeFreshReason = 'used';
    else if (nativeFresh && lastNativeChain) {
      // nativeFresh=true, но узлов нет/чат не тот — в файл уйдёт turns-путь.
      nativeFreshReason = (!lastNativeChain.nodes || !lastNativeChain.nodes.length)
        ? 'no-nodes' : 'chat-mismatch';
    }
    // BUG-25 (диагностика): хвост и источник последнего assistant-хода — под гейтом.
    try {
      var lastSource = '';
      for (var ls = 0; ls < turns.length; ls++) {
        if (turns[ls] && turns[ls].filesOnly !== true) {
          lastSource = (turns[ls].pending === true)
            ? 'pending' : ((turns[ls].fromHistory === true) ? 'history' : 'live');
        }
      }
      diagTag('qwen-export-snapshot', {
        ts: Date.now(), msgs: d.messages.length,
        tailPending: d.tailPending === true ? 1 : 0,
        native: native ? 1 : 0, nativeFresh: nativeFreshReason,
        lastSource: lastSource || '(none)'
      });
    } catch (eSnapDiag) { swallow(eSnapDiag, 'qwen:export-snapshot-diag'); }
    return {
      messages: d.messages,
      count: d.messages.length,
      text: d.pieces.join('\n'),
      modelSlug: d.lastModel || '',
      chatId: snapshotChatId,
      missingUserTurns: d.missingUserBlocks,
      tailPending: d.tailPending === true,
      recoveredLiveTail: d.recoveredLiveTail === true,
      attachTokens: d.attachTokens || 0,
      filesPending: d.filesPending || 0,
      native: native
    };
  }

  function emitSnapshot(s: QwenSnapshotInput): any {
    var usage = s.usage || {};
    var serverTokens = (typeof usage.input === 'number' && usage.input > 0) ? usage.input : 0;
    // O-53: полнота приходит из источника снимка. Дефолт — true: живой SSE авторитетен
    // (контракт O-35/O-39 не меняется), неполноту объявляет только пагинация истории.
    var complete = (s.complete !== false);
    var sig = buildSignature(serverTokens, s.complete, (s.partialSoft === true && complete === false));
    if (sig !== null && dispatchSig !== null && sig === dispatchSig) {
      diagLine('emit-skip', { reason: 'same-signature' });
      return lastDispatchResult;
    }
    var snap = buildSnapshotData();
    var pieces = snap.pieces;
    var messages = snap.messages;
    var reasonings = snap.reasonings;
    var ids = snap.ids;
    var reasoningTurns = snap.reasoningTurns;
    var lastModel = snap.lastModel;
    var missingUserBlocks = snap.missingUserBlocks;
    var sortedTurns = snap.sortedTurns;
    // 2.4.1 (P2, метрика Qwen): ОБЪЁМ ПЕРЕПИСКИ отдельно от полного текста снимка.
    // pieces несут t.text (включая веб-панели/bio/tool-extras), а snap.messages собраны
    // из clean fileText (BUG-27) — это и есть диалоговый вклад. Метрика Qwen считает
    // dialogText, экспорт продолжает жить на pieces/native (не меняется).
    var dialogPieces = [];
    for (var dpi = 0; dpi < messages.length; dpi++) {
      dialogPieces.push(String(messages[dpi] && messages[dpi].text != null ? messages[dpi].text : ''));
    }
    var dialogText = dialogPieces.join('\n');
    // BUG-24: разрыв пары отменяет заявку «история полная» — даже если страница/пагинация
    // сама считает себя завершённой. Мягкий финал (partialSoft) сохраняется как есть:
    // это отдельный признак «продолжать нечем», а не подтверждение полноты.
    if (missingUserBlocks > 0 && complete) {
      complete = false;
      diagLine('missing-user-blocks', { n: missingUserBlocks });
    }
    var text = pieces.join('\n');
    if (!text) { diagLine('emit-skip', { reason: 'empty-text' }); return false; }
    var detail: QwenEmitDetail = {
      convId: currentChatId || lastReqChatId || '',
      text: text,
      count: pieces.length,
      // 2.4.1 (P2): диалоговый текст снимка (без веб-панелей/bio) — источник основного
      // бейджа Qwen. Не заменяет text/messageTexts: экспорт и дедуп работают как раньше.
      dialogText: dialogText,
      dialogChars: dialogText.length,
      lastMessageText: pieces.length ? pieces[pieces.length - 1] : '',
      modelSlug: lastModel || '',
      messageTexts: pieces,
      messageIds: ids,
      messages: messages,
      reasoningTexts: reasonings,
      reasoningTurns: reasoningTurns,
      attachTokens: snap.attachTokens || 0,
      // Qwen: очередь тел вложений ещё не пуста. content.js держит бейдж в
      // состоянии «загрузка», пока не придёт filesPending=0.
      filesPending: snap.filesPending || 0,
      // Qwen: документы уже посчитаны в attachTokens и отрендерены метками.
      // Нулевые счётчики не дают aiCmAttachPendingTokens добавить пул повторно.
      attachBreak: { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 },
      // O-53: полнота снимка. Живой SSE — полная база по построению (контракт O-35/O-39);
      // история может быть НЕПОЛНОЙ: базовая страница Qwen — это 10 последних турнов, старше
      // которых сервер отдаёт только по курсору (O-53 добирает их и объявляет конец сам).
      historyComplete: complete,
      reachedRoot: complete,
      // BUG-24: число ходов с userKey без user-блока. 0 — пары полные; >0 — снимок
      // честно неполный (complete=false выше), даже если страница считала себя последней.
      missingUserTurns: missingUserBlocks,
      // BUG-25: последний assistant истории ещё не финализирован (done=false).
      // baseComplete остаётся true (история прочитана), но файл обязан нести
      // partialReason=history-not-finalized — молча терять ход запрещено.
      tailPending: snap.tailPending === true,
      // BUG-25 (follow-up): pending-ход восстановлен из журнала live-tail.
      recoveredLiveTail: snap.recoveredLiveTail === true,
      // partial — диагностика неполной базы для UI/экспорта: сколько страниц добрано и почему
      // остановились (in-progress/error/no-gain/page-cap/time-cap/cursor-loop/missing-user-text).
      partial: complete ? null : (s.partial || (missingUserBlocks > 0
        ? { pages: 0, reason: 'missing-user-text' }
        : { pages: 0, reason: 'in-progress' })),
      // R1: мягкий финал (time-cap/page-cap/no-gain) — база неполная, но продолжать нечем:
      // автоэкспорт разрешён с префиксом [LOW CONFIDENCE]_. Аддитивное булево: у прочих
      // сайтов и у честного/промежуточного снимка — false (O-54 не ослабляется).
      partialSoft: complete ? false : (s.partialSoft === true),
      baseEmpty: false,
      // ===== O-47 (badge-метрика Qwen): serverTokens В detail НЕ УЕЗЖАЕТ =====
      // Корень дефекта: usage.input из SSE — КУМУЛИРУЕМОЕ сервисом потребление API (input
      // текущего запроса + накопленный на его стороне контекст), а НЕ размер текущего контекста
      // диалога: число растёт от хода к ходу и не описывает ни окно, ни базу (в фикстурах O-35 —
      // 1709 при двух сообщениях). У DeepSeek аналог (accumulated_token_usage) авторитетен по
      // решению O-23 — у Qwen нет. Поэтому поле не публикуется вовсе: badge/pct Qwen считаются
      // ТОЛЬКО эвристикой Tokenizer.estimateDialogTokens (tokens~), а content.js дополнительно
      // гасит серверный счётчик для site=qwen (core/content.js:aiCmMetricServerTokens).
      // Диагностика числа не теряется: локальная переменная serverTokens уходит в строки
      // 'emit' (diagLine) и qwen-sse (diagTag) ниже, а также в сигнатуру дедупа снимка.
      // O-35: поля серверного usage Qwen — тултип берёт их как источник истины.
      // output ВКЛЮЧАЕТ reasoning (output_tokens_details.reasoning_tokens), поэтому
      // reasoningTokens идёт отдельной строкой и поясняет состав output.
      qwenUsage: {
        inputTokens: (typeof usage.input === 'number') ? usage.input : 0,
        outputTokens: (typeof usage.output === 'number') ? usage.output : 0,
        totalTokens: (typeof usage.total === 'number') ? usage.total : 0,
        reasoningTokens: (typeof usage.reasoning === 'number') ? usage.reasoning : 0,
        cachedTokens: (typeof usage.cached === 'number') ? usage.cached : 0
      },
      // 2.4.1 (P2): размер промпта последнего запроса («в модель сейчас»). В отличие от
      // serverTokens (метрика O-47 его игнорирует), это поле — только индикация и
      // знаменатель риска сжатия; в badge/pct оно не входит. fromStream=true — число
      // из SSE этого хода; history-usage обычно пуст (живой замер hasUsage=0).
      providerInput: (typeof usage.input === 'number' && usage.input > 0) ? usage.input : 0,
      providerInputSrc: (s.fromStream === true) ? 'sse' : 'history',
      responseId: s.responseId || '',
      chatId: s.chatId || ''
    };
    // v97 (ДИАГНОСТИКА, только измерение): qwen-mcp-diag — сколько текста дали tool-extras,
    // сколько сообщений в снимке и какова длина каждого хода, куда extras попали. Нужен, чтобы
    // отличить потерю extras (ветка A) от короткого среза resync (ветка B) по ЖИВЫМ числам.
    try {
      var diagTurnLens = [], diagExtrasChars = 0;
      for (var dm = 0; dm < sortedTurns.length; dm++) {
        var dmt = sortedTurns[dm];
        var dmtTool = (dmt && typeof dmt.toolChars === 'number' && dmt.toolChars > 0) ? dmt.toolChars : 0;
        if (!dmtTool) continue;
        diagExtrasChars += dmtTool;
        diagTurnLens.push(String(dmt.order) + ':' + String((dmt.text || '').length) + '+' + String(dmtTool));
      }
      diagLine('mcp-diag', {
        msgs: detail.messages.length,
        turns: sortedTurns.length,
        extrasTurns: diagTurnLens.length,
        extrasChars: diagExtrasChars,
        share: detail.text.length ? (Math.round(diagExtrasChars * 1000 / detail.text.length) / 10) : 0,
        textLen: detail.text.length,
        lens: diagTurnLens.length ? diagTurnLens.join(',') : '(none)'
      });
    } catch (eMcpDiag) { if (typeof swallow === 'function') swallow(eMcpDiag, 'qwen:mcp-diag'); }
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.fullHistory, { detail: detail }));
      dispatchSig = sig;
      lastDispatchResult = true;
      // R2: запоминаем аргументы снимка — ре-эмит вложений повторит ровно их.
      // typeof-гард: срез-песочницы тестов (O-54) не объявляют lastEmitMeta.
      if (typeof lastEmitMeta !== 'undefined') {
        lastEmitMeta = {
          tokens: serverTokens,
          complete: complete,
          chatId: s.chatId || '',
          responseId: s.responseId || ''
        };
      }
      diagLine('emit', {
        conv: String(detail.convId || '').slice(0, 8),
        count: detail.count,
        serverTokens: serverTokens,
        reasoningTokens: detail.qwenUsage.reasoningTokens,
        responseId: String(detail.responseId || '').slice(0, 8)
      });
      // O-35 (ДИАГНОСТИКА, только измерение): qwen-sse — серверный usage ФАКТИЧЕСКИ ушёл
      // в снимок (это и есть точка «usage дошёл до бейджа», см. дефект B). serverTokens
      // здесь — ровно локальное usage.input последнего кадра; O-47: в detail это число больше
      // не публикуется (badge Qwen считает только tokens~), строка остаётся ИЗМЕРЕНИЕМ.
      diagTag('qwen-sse', {
        ts: Date.now(), event: 'emit', convId: String(detail.convId || ''),
        url: s.url || diagUrl(), serverTokens: serverTokens,
        inputTokens: detail.qwenUsage.inputTokens,
        outputTokens: detail.qwenUsage.outputTokens,
        reasoningTokens: detail.qwenUsage.reasoningTokens,
        count: detail.count
      });
    } catch (eEmit) {
      lastDispatchResult = false;
      diagLine('emit-error', { err: String(eEmit && eEmit.message || eEmit).slice(0, 80) });
    }
    return lastDispatchResult;
  }

  // =====================================================================================
  // O-53: КУРСОРНАЯ ПАГИНАЦИЯ ИСТОРИИ (вариант B). Базовая страница Qwen — 10 последних
  // турнов; всё, что старше, сервер отдаёт ТОЛЬКО по курсору pagination.oldest_id.
  // Цикл дозапрашивает страницы, пока сервер не скажет has_more_older=false (или не
  // сработает страховочный потолок). Запросы идут своим originalFetch (мимо обёртки),
  // с заголовками исходного запроса страницы (auth/anti-bot) и credentials:'include'.
  // =====================================================================================
  var PQ_PAGE_CAP = 10;            // страховочный потолок страниц на прогон
  var PQ_TIME_CAP_MS = 30000;      // страховочный потолок времени на прогон
  var PQ_ERR_RETRY_CAP = 3;        // подряд ошибок сети/HTTP до остановки
  var PQ_ERR_BACKOFF_MS = 2000;    // пауза перед повтором после ошибки
  var PQ_PACE_MS = 200;            // пауза между страницами (не долбим сервер)
  var pq = null;                   // состояние прогона (null — пагинация не запущена)
  var lastHistoryHeaders = null;   // заголовки XHR-страницы для реплея (мост из consumeHistoryXhr)

  function qwenPaginationApi() {
    try {
      var api = (typeof window !== 'undefined') ? window.AiCmQwenPagination : null;
      return (api && typeof api.historyPageUrl === 'function') ? api : null;
    } catch (eApi) { return null; }
  }

  // Копия заголовков запроса страницы (fetch: Headers | [[k,v]] | {k:v}; плюс Request.headers).
  function collectRequestHeaders(input, init) {
    var out = {};
    try {
      var src = (init && init.headers) || (input && typeof input === 'object' ? input.headers : null);
      if (!src) return out;
      if (typeof src.forEach === 'function' && !Array.isArray(src)) {
        src.forEach(function (v, k) { if (k) out[String(k)] = String(v); });
      } else if (Array.isArray(src)) {
        for (var i = 0; i < src.length; i++) {
          if (src[i] && src[i].length >= 2) out[String(src[i][0])] = String(src[i][1]);
        }
      } else if (typeof src === 'object') {
        var keys = Object.keys(src);
        for (var j = 0; j < keys.length; j++) out[keys[j]] = String(src[keys[j]]);
      }
    } catch (eHdr) { swallow(eHdr, 'qwen:headers-collect'); }
    return out;
  }

  // O-53/O-55: страница (наш цикл или публичный ?cursor=) — все её ходы ниже пола, блок цел.
  function renumberHistoryPage(pageTurns, fromCycle, url) {
    var api = qwenPaginationApi(); if (!api || !pageTurns || !pageTurns.length) return;
    if (!fromCycle && !(api.isOlderPageUrl && api.isOlderPageUrl(url))) return;
    try { var base = api.assignPageOrders(pageTurns, api.floorOf(turns, pageTurns)); if (pq) pq.orderFloor = base; }
    catch (eOrd) { swallow(eOrd, 'qwen:page-orders'); }
  }

  // Старт пагинации по базовой странице. true — пагинация активна (снимок неполный).
  function startQwenPagination(meta, payload, createdCount) {
    var api = qwenPaginationApi();
    if (!api) return false;                       // модуль не подключён — поведение O-39 как было
    var m = meta || {};
    var chatId = String(m.chatId || currentChatId || '');
    if (!chatId) return false;
    if (pq && pq.running) {
      // Страница сайта во время прогона: свой цикл не плодим, курсор не откатываем назад.
      if (pq.chatId === chatId) {
        var alive = api.nextCursorOf(payload);
        if (alive && !pq.usedCursors[alive]) pq.cursor = alive;
      }
      return true;
    }
    var info = api.paginationInfo(payload);
    var cursor = api.nextCursorOf(payload);
    var cursorSrc = 'field';
    if (!cursor) {
      if (info && info.found && info.hasMoreOlder === false) return false;  // сервер: старше нет
      if (info && info.found && info.hasMoreOlder !== true) return false;   // флаг невнятный
      // Поля нет/не UUID, но сервер говорит «старше есть» — осторожная догадка по id.
      if (createdCount >= api.PAGE_LIMIT) {
        var guess = api.oldestMessageId(payload);
        if (guess) { cursor = guess; cursorSrc = 'id-guess'; }
      }
      if (!cursor) return false;
    }
    pq = {
      chatId: chatId,
      url: String(m.url || ''),
      headers: (m.headers && typeof m.headers === 'object') ? m.headers : lastHistoryHeaders,
      cursor: cursor,
      cursorSrc: cursorSrc,
      pages: 0,
      startTs: Date.now(),
      orderFloor: 0,
      usedCursors: {},
      lastAdded: 0,
      errStreak: 0,
      running: true,
      aborted: false,
      partialReason: ''
    };
    pq.usedCursors[cursor] = 1;
    diagTag('qwen-history', {
      ts: Date.now(), event: 'paginate-start', chat: String(chatId).slice(0, 8),
      url: pq.url, cursor: String(cursor).slice(0, 8), src: cursorSrc
    });
    setTimeout(pqStep, PQ_PACE_MS);
    return true;
  }

  // Один шаг: решение (потолки) → запрос страницы originalFetch → pqApplyPage.
  function pqStep() {
    if (!pq || !pq.running || pq.aborted) return;
    var api = qwenPaginationApi();
    if (!api) { pqAbort('module-missing'); return; }
    var decision = api.pageStepDecision({
      hasCursor: !!pq.cursor,
      pages: pq.pages,
      elapsedMs: Date.now() - pq.startTs,
      added: pq.lastAdded
    }, { pageCap: PQ_PAGE_CAP, timeCapMs: PQ_TIME_CAP_MS });
    if (decision.action === 'cap') { pqFinish(decision.reason); return; }
    if (!pq.cursor) { pqFinish('end'); return; }
    var url;
    try { url = api.historyPageUrl(pq.url, pq.cursor); } catch (eUrl) { pqFinish('error'); return; }
    if (!url) { pqFinish('end'); return; }
    diagTag('qwen-history', {
      ts: Date.now(), event: 'paginate-request', chat: String(pq.chatId).slice(0, 8),
      page: pq.pages + 1, cursor: String(pq.cursor).slice(0, 8), src: pq.cursorSrc
    });
    var opts: RequestInit = { method: 'GET', credentials: 'include' };
    if (pq.headers) opts.headers = pq.headers;
    var promise;
    try { promise = originalFetch.call(window, url, opts); }
    catch (eFetch) { pqFail(eFetch); return; }
    Promise.resolve(promise).then(function (resp) {
      if (!pq || !pq.running || pq.aborted) return null;
      if (!resp || !resp.ok) {
        var eHttp: any = new Error('http ' + (resp ? resp.status : 'none'));
        eHttp.status = resp ? resp.status : 0;
        throw eHttp;
      }
      return resp.json().then(function (json) { pqApplyPage(json); });
    }).catch(function (eStep) {
      if (!pq || !pq.running || pq.aborted) return;
      pqFail(eStep);
    });
  }

  // Страница добрана: применить её и решить, идти ли глубже.
  function pqApplyPage(json) {
    if (!pq || !pq.running || pq.aborted) return;
    if (currentChatId && pq.chatId && currentChatId !== pq.chatId) { pqAbort('chat-changed'); return; }
    var api = qwenPaginationApi();
    var res = null;
    try {
      res = applyHistoryPayload(json, { chatId: pq.chatId, url: pq.url, paginate: true });
    } catch (eApply) {
      diagTag('qwen-history', {
        ts: Date.now(), event: 'paginate-error', reason: 'apply',
        err: String(eApply && eApply.message || eApply).slice(0, 80)
      });
      pqFail(eApply);
      return;
    }
    if (!res || res.foreign) { pqAbort('foreign-chat'); return; }
    pq.pages++;
    pq.errStreak = 0;
    var added = res.added || 0;
    pq.lastAdded = added;
    var next = api ? api.nextCursorOf(json) : '';
    // Порядок важен: корень (has_more_older=false) может не добавить НИ ОДНОГО хода,
    // но это честный конец; отсутствие курсора БЕЗ флага «старше нет» — не конец (П1).
    if (!next) { pqFinish((api && typeof api.paginationInfo === 'function' && api.paginationInfo(json).hasMoreOlder === false) ? 'end' : 'no-cursor'); return; }
    if (!added) { pqFinish('no-gain'); return; }
    if (pq.usedCursors[next]) { pqFinish('cursor-loop'); return; }
    pq.cursor = next;
    pq.cursorSrc = 'field';
    pq.usedCursors[next] = 1;
    setTimeout(pqStep, PQ_PACE_MS);
  }

  // Ошибка шага: id-догадка → fail-open (end), иначе ретраи с бэкоффом, потом error.
  function pqFail(err) {
    if (!pq || !pq.running || pq.aborted) return;
    pq.errStreak++;
    var status = (err && typeof err.status === 'number') ? err.status : 0;
    diagTag('qwen-history', {
      ts: Date.now(), event: 'paginate-error', chat: String(pq.chatId).slice(0, 8),
      page: pq.pages + 1, status: status, err: String(err && err.message || err).slice(0, 80)
    });
    if (pq.cursorSrc === 'id-guess' && status >= 400 && status < 500) { pqFinish('end'); return; }
    if (pq.errStreak >= PQ_ERR_RETRY_CAP) { pqFinish('error'); return; }
    setTimeout(pqStep, PQ_ERR_BACKOFF_MS);
  }

  // Финал прогона: honest end — только исчерпание серверного курсора (reason='end').
  function pqFinish(reason) {
    if (!pq) return;
    var st = pq;
    st.running = false;
    st.partialReason = (reason === 'end') ? '' : reason;
    // R1: классификация «мягкого финала» живёт только в чистом модуле пагинации
    // (isSoftPartialReason); сюда уходит булев. В срез-песочницах тестов модуля нет —
    // тогда soft=false (поведение O-54 сохраняется).
    var pqApi = qwenPaginationApi();
    var soft = (pqApi && typeof pqApi.isSoftPartialReason === 'function')
      ? pqApi.isSoftPartialReason(reason) === true : false;
    diagTag('qwen-history', {
      ts: Date.now(), event: 'paginate', chat: String(st.chatId || '').slice(0, 8),
      pages: st.pages, reason: reason, soft: soft ? 1 : 0, added: turns.length,
      elapsed: Date.now() - st.startTs, cursorSrc: st.cursorSrc
    });
    var honest = (reason === 'end');
    try {
      emitSnapshot({
        chatId: st.chatId,
        url: st.url,
        complete: honest,
        partial: honest ? null : { pages: st.pages, reason: reason },
        partialSoft: (!honest && soft)
      });
    } catch (eFin) { swallow(eFin, 'qwen:paginate-finish'); }
  }

  // Прерывание без emit (сменился чат / ответ чужого чата): база не объявляется ни полной,
  // ни неполной — при смене чата снимок и так сбрасывается.
  function pqAbort(reason) {
    if (!pq) return;
    diagTag('qwen-history', {
      ts: Date.now(), event: 'paginate-abort', chat: String(pq.chatId || '').slice(0, 8),
      pages: pq.pages, reason: reason
    });
    pq.running = false;
    pq.aborted = true;
    pq = null;
  }

  // ===== Перехват fetch (обёртка по образцу core/deepseek/deepseek-intercept.js:1861-1945) =====
  if (typeof originalFetch === 'function') {
    window.fetch = function (input, init) {
      var url = urlOf(input); try { if (typeof rememberFetchHeaders === 'function') rememberFetchHeaders(url, input, init); } catch (eRh) { swallow(eRh, 'qwen:auth-headers'); }
      var method = methodOf(init, input);
      var hit = false;
      try { hit = isQwenCompletions(url, method); } catch (eDet) { hit = false; }
      // O-39: JSON-эндпоинт истории чата (SPA-переход/F5) — второй путь записи базы.
      var histHit = false;
      try { histHit = isQwenHistory(url, method); } catch (eDetH) { histHit = false; }
      // O-35 (ДИАГНОСТИКА, только измерение): qwen-sse — матчинг URL эндпоинта стрима.
      // Печатается ДО гарда чужого чата ниже: видно и сам матч, и (отдельной строкой
      // skip-request) случай «запрос ушёл в другой чат».
      if (hit) diagTag('qwen-sse', { ts: Date.now(), event: 'url-match', method: method, url: url });
      // O-39 (ДИАГНОСТИКА, только измерение): qwen-history — матчинг эндпоинта истории.
      // transport — какой транспорт страницы поймал историю (fetch/XHR): живой прогон
      // 2026-09-20 18:09-18:25 показал XHR (jQuery.ajax), где fetch-хук слеп.
      if (histHit) diagTag('qwen-history', { ts: Date.now(), event: 'url-match', method: method, url: url, transport: 'fetch' });

      if (hit) {
        var reqChatId = chatIdFromUrl(url);
        if (reqChatId) {
          lastReqChatId = reqChatId;
          if (!currentChatId) currentChatId = reqChatId;
        }
        if (currentChatId && reqChatId && reqChatId !== currentChatId) {
          // Ход ушёл в ДРУГОЙ чат (SPA-переход): не подмешиваем его в текущую базу.
          diagLine('skip-request', { reason: 'other-chat', req: String(reqChatId).slice(0, 8) });
          hit = false;
        }
      }

      var meta = null;
      var histMeta = null;
      if (hit) {
        meta = { chatId: reqChatId || currentChatId || '', url: url, userPrompt: '', userKey: '', parentId: '', model: '' };
        var userFiles: any[] | null = null;
        try {
          var bodyStr = (init && typeof init.body === 'string') ? init.body : '';
          // Тело Request читается асинхронно; синхронный путь его не трогает — ход без
          // текста пользователя не смертелен (assistant-часть и токены всё равно придут).
          if (bodyStr) {
            var payload = JSON.parse(bodyStr);
            meta.parentId = payload.parentId || payload.parent_id || '';
            meta.model = (typeof payload.model === 'string') ? payload.model : '';
            var msgs = payload.messages;
            if (Array.isArray(msgs)) {
              for (var i = msgs.length - 1; i >= 0; i--) {
                if (msgs[i] && msgs[i].role === 'user' && typeof msgs[i].content === 'string') {
                  meta.userPrompt = msgs[i].content;
                  meta.userKey = (typeof msgs[i].fid === 'string' && msgs[i].fid) ? msgs[i].fid : '';
                  // Live-вложения: файлы хода лежат прямо в теле запроса (files[]).
                  // Qwen перезапрашивает историю только на загрузке/создании чата, поэтому
                  // без этого вложения следующих ходов не попадали в files-модуль до F5.
                  userFiles = Array.isArray(msgs[i].files) ? msgs[i].files : null;
                  break;
                }
              }
            }
          }
        } catch (eBody) { swallow(eBody, 'qwen:fetch-body-parse'); }
        if (!meta.userKey) {
          meta.userKey = meta.parentId ? ('p:' + meta.parentId) : ('l:' + turnSeq);
        }
        // R2 live: вложения из тела запроса ставим в очередь сразу, не дожидаясь
        // history-GET (его после отправки может не быть вовсе). Ключ совпадает с
        // userKey хода: fid user-сообщения = key будущего user-турна.
        if (userFiles && userFiles.length && meta.chatId && meta.userKey &&
            aiCmQwenFiles && typeof aiCmQwenFiles.qfEnqueueUserFiles === 'function') {
          try {
            var enqLive = aiCmQwenFiles.qfEnqueueUserFiles(meta.chatId, meta.userKey, userFiles);
            if (typeof diagTag === 'function') {
              diagTag('qwen-files-live', {
                chat: String(meta.chatId).slice(0, 8),
                files: userFiles.length,
                queued: enqLive
              });
            }
          } catch (eQfLive) { if (typeof swallow === 'function') swallow(eQfLive, 'qwen:files-live-enqueue'); }
        }
        diagLine('request', {
          chat: String(meta.chatId || '').slice(0, 8),
          parent: String(meta.parentId || '').slice(0, 8),
          promptLen: meta.userPrompt.length
        });
      } else if (histHit) {
        // O-39: id чата истории берётся из URL (payload — второй источник, parseQwenHistory).
        var histChatId = historyChatIdFromUrl(url);
        if (histChatId) {
          lastReqChatId = histChatId;
          if (!currentChatId) currentChatId = histChatId;
        }
        if (currentChatId && histChatId && histChatId !== currentChatId) {
          // История ДРУГОГО чата (SPA-переход): в текущую базу не подмешивается.
          diagLine('skip-request', { reason: 'other-chat', req: String(histChatId).slice(0, 8) });
          diagTag('qwen-history', { ts: Date.now(), event: 'skip-request', reason: 'other-chat', url: url });
          histHit = false;
        } else {
          histMeta = { chatId: histChatId || currentChatId || '', url: url };
          // O-53: заголовки исходного запроса страницы — для реплея старых страниц
          // (source/version/anti-bot; cookies добавит credentials:'include').
          histMeta.headers = collectRequestHeaders(input, init);
          // v83: заказ снимка открыт ДО ухода запроса — экспорт обязан ждать ответ.
          emitHistoryPending('start', histMeta.chatId, histMeta.url);
        }
      }

      var promise;
      // onfreeze: синхронный бросок нативного fetch гасится в fetchGuarded
      try { promise = fetchGuarded(originalFetch, this, arguments); } catch (eCall) { return Promise.reject(eCall); }
      // Тихий catch — снимаем ложный unhandled rejection для чужих прерванных запросов
      // (Failed to fetch при навигации/обрыве стрима), не меняя поведения страницы.
      if (promise && typeof promise.catch === 'function') promise.catch(function () { });

      if (hit) {
        promise.then(function (resp) {
          try {
            if (!resp || !resp.ok) {
              diagLine('response-skip', { reason: 'http', status: resp ? resp.status : 'none' });
              return resp;
            }
            consumeStream(resp, meta);
          } catch (eResp) {
            diagLine('response-error', { err: String(eResp && eResp.message || eResp).slice(0, 80) });
          }
          return resp;
        }, function () { /* тихо: не создаём висячий Promise.reject */ });
      } else if (histHit && histMeta) {
        // O-39: тот же контракт фолбэка — тело страницы не трогаем, читаем только clone().
        promise.then(function (resp) {
          try {
            if (!resp || !resp.ok) {
              diagLine('response-skip', { reason: 'http', status: resp ? resp.status : 'none' });
              diagTag('qwen-history', { ts: Date.now(), event: 'skip', reason: 'http', status: resp ? resp.status : 'none', url: histMeta.url || '' });
              emitHistoryPending('end', histMeta.chatId, histMeta.url);
              return resp;
            }
            if (isFullHistoryUrl(histMeta.url)) noteNativeFullHistory(histMeta.chatId); consumeHistory(resp, histMeta);
          } catch (eResp) {
            emitHistoryPending('end', histMeta.chatId, histMeta.url);
            diagLine('response-error', { err: String(eResp && eResp.message || eResp).slice(0, 80) });
          }
          return resp;
        }, function () { /* тихо: не создаём висячий Promise.reject */
          emitHistoryPending('end', histMeta.chatId, histMeta.url);
        });
      }

      return promise;
    };
  }

  // ===== Перехват XHR (O-39 вариант B: история чата; Type=xhr, инициатор jquery) =====
  // Обёртка строго по образцу perplexity-intercept.js:465-490 / deepseek-intercept.js:1963-1980:
  //   - open запоминает method+url и флаг истории НА ЭКЗЕМПЛЯРЕ (this.__aiCmQwenHist);
  //   - send на экземпляре С ФЛАГОМ добавляет СВОЙ слушатель loadend через addEventListener
  //     (onreadystatechange страницы не перезаписывается и readystatechange не используется);
  //   - XHR без флага не трогается вовсе — ни слушателей, ни чтения тела.
  // Исключение внутри обёртки не выходит наружу: страница получает свой ответ, статус и
  // события как есть. O-53: собственные запросы делает ТОЛЬКО цикл пагинации истории —
  // он идёт мимо этих обёрток (originalFetch), а страничные XHR не трогаются.
  try {
    if (typeof XMLHttpRequest === 'function' && XMLHttpRequest.prototype) {
      var origXHROpen = XMLHttpRequest.prototype.open;
      var origXHRSend = XMLHttpRequest.prototype.send;
      var origXHRSetHeader = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
        try { if (typeof isQwenApiUrl === 'function' && isQwenApiUrl(this.__aiCmQwenUrl)) { var oneHdr = {}; oneHdr[String(name)] = String(value); mergeQwenHeaders(oneHdr); }
          // O-53: копилка заголовков запроса страницы (auth/anti-bot) — для реплея страниц.
          if (this.__aiCmQwenHist) {
            if (!this.__aiCmQwenHistHeaders) this.__aiCmQwenHistHeaders = {};
            this.__aiCmQwenHistHeaders[String(name)] = String(value);
          }
        } catch (eXHdr) { /* ignore */ }
        return origXHRSetHeader.apply(this, arguments);
      };
      XMLHttpRequest.prototype.open = function (method, url) {
        try {
          // Сброс флага на экземпляре: повторный open() того же XHR не наследует старую историю.
          this.__aiCmQwenHist = null;
          this.__aiCmQwenHistHeaders = null; this.__aiCmQwenUrl = null;
          var xMethod = String(method == null ? 'GET' : method).toUpperCase();
          var xUrl = String(url == null ? '' : url); this.__aiCmQwenUrl = xUrl;
          var xHit = false;
          try { xHit = isQwenHistory(xUrl, xMethod); } catch (eXDet) { xHit = false; }
          if (xHit) {
            diagTag('qwen-history', {
              ts: Date.now(), event: 'url-match', method: xMethod, url: xUrl, transport: 'xhr'
            });
            // Гард чужого чата — тот же, что в fetch-ветке (skip-request reason=other-chat).
            var xChatId = historyChatIdFromUrl(xUrl);
            if (xChatId) {
              lastReqChatId = xChatId;
              if (!currentChatId) currentChatId = xChatId;
            }
            if (currentChatId && xChatId && xChatId !== currentChatId) {
              diagLine('skip-request', { reason: 'other-chat', req: String(xChatId).slice(0, 8) });
              diagTag('qwen-history', {
                ts: Date.now(), event: 'skip-request', reason: 'other-chat', url: xUrl, transport: 'xhr'
              });
            } else {
              // Флаг истории на ЭКЗЕМПЛЯРЕ: method+url запоминаются, chatId — из URL (payload второй).
              this.__aiCmQwenHist = { chatId: xChatId || currentChatId || '', url: xUrl, method: xMethod };
            }
          }
        } catch (eXOpen) { /* ignore */ }
        return origXHROpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        try {
          var xMeta = this.__aiCmQwenHist;
          if (xMeta) {
            var xSelf = this;
            emitHistoryPending('start', xMeta.chatId, xMeta.url);
            xSelf.addEventListener('loadend', function () {
              // v83: снимаем заказ до применения снимка — метрика пересчитывается на нём же.
              emitHistoryPending('end', xMeta.chatId, xMeta.url);
              try { consumeHistoryXhr(xSelf, xMeta); } catch (eXLoad) { swallow(eXLoad, 'qwen:xhr-loadend-history'); }
            });
          }
        } catch (eXSend) { /* ignore */ }
        return origXHRSend.apply(this, arguments);
      };
    }
  } catch (eXhrHook) { swallow(eXhrHook, 'qwen:install-network-hooks'); }

  // ===== SPA: смена чата по pathname =====
  function checkChatChange() {
    try {
      var next = chrOf();
      if (next === currentChatId) return;
      var prev = currentChatId;
      currentChatId = next;
      if (sse) { sse.ended = true; sse = null; }   // ход старого чата не дописывается в новый
      turns = [];
      userTurns = [];
      lastNativeChain = null;
      turnSeq = 0;
      dispatchSig = null;
      // R2: файловое состояние принадлежит ОДНОМУ чату — очередь и тексты вложений не
      // переезжают в следующий разговор (SPA-переход не тащит секции покинутого чата).
      // typeof-гард — тот же приём, что у остальных точек контура: без модуля сброса нет.
      if (typeof aiCmQwenFiles !== 'undefined' && aiCmQwenFiles) {
        try { aiCmQwenFiles.qfReset(next); } catch (eQfReset) { swallow(eQfReset, 'qwen:files-reset'); }
      }
      // O-53: незавершённый прогон пагинации покинутого чата не продолжается.
      if (pq) pqAbort('chat-changed'); if (prev && fh[prev]) delete fh[prev]; fhFallback = null;
      diagLine('chat-change', { chat: String(next || '').slice(0, 8) });
      // O-35 C (ФИКС): трансляция смены разговора в ISOLATED-сторону. До фикса событие
      // здесь НЕ диспатчилось (dispatched=0): content.js не делал resetConversationState,
      // контур ISOLATED оставался на покинутом чате, и SPA-открытый чат жил без базы,
      // попапа и кнопок ручного экспорта до F5. Форма вызова — ровно как у шести
      // существующих перехватчиков (page/gemini/deepseek/claude/perplexity): CustomEvent
      // без detail; слушатель content.js:246 делает полный сброс + адаптерный пересъём.
      var dispatched = 0;
      try {
        window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.conversationChanged));
        dispatched = 1;
      } catch (eDispatch) { /* ignore */ }
      // BUG-28: Qwen не повторяет полную историю при SPA-возврате — отдаём её из
      // кэша текущей сессии сразу после reset. Без этого бейдж жил на 20 DOM-ходах.
      if (next) {
        try { replayHistoryCache(next); } catch (eReplayOuter) { swallow(eReplayOuter, 'qwen:checkChatChange-replay'); }
      }
      // O-35 (ДИАГНОСТИКА, только измерение): qwen-spa — хук смены разговора в MAIN-мире.
      // dispatched=1 — событие ушло в ISOLATED (ISOLATED-сторона отвечает строками
      // conv-changed-recv / reset-done / reshoot, затем qwen-adapter с sinceSpaResetMs>=0).
      // reset=1 — состояние ПЕРЕХВАТЧИКА (turns/userTurns/dispatchSig) сброшено этим же вызовом.
      diagTag('qwen-spa', {
        ts: Date.now(), event: 'chat-change', from: String(prev || '').slice(0, 8),
        to: String(next || '').slice(0, 8), convId: String(next || ''),
        url: diagUrl(), reset: 1, dispatched: dispatched
      });
    } catch (eCh) { swallow(eCh, 'qwen:checkChatChange'); }
  }
  try {
    var origPushState = history.pushState;
    if (origPushState) {
      history.pushState = function () {
        var r = origPushState.apply(this, arguments);
        try { checkChatChange(); } catch (eP) { /* ignore */ }
        return r;
      };
    }
    var origReplaceState = history.replaceState;
    if (origReplaceState) {
      history.replaceState = function () {
        var r = origReplaceState.apply(this, arguments);
        try { checkChatChange(); } catch (eR) { /* ignore */ }
        return r;
      };
    }
    window.addEventListener('popstate', function () { try { checkChatChange(); } catch (ePop) { /* ignore */ } });
  } catch (eHist) { /* ignore */ }

  // ===== R2: связка с модулем вложений (core/qwen/files.ts) =====
  // Ядро отдаёт модулю два форвардера (emitSnapshot/diagLine) и три геттера
  // (currentChatId/originalFetch/lastEmitMeta). Обратных записей в состояние
  // перехватчика модуль не делает: секции вложений он отдаёт функциями qfSectionsFor /
  // qfSectionLength, а очередь наполняется вызовом qfEnqueueUserFiles из applyHistoryPayload.
  if (aiCmQwenFiles) {
    try {
      aiCmQwenFiles.__bind({
        emitSnapshot: emitSnapshot,
        diagLine: diagLine,
        get currentChatId() { return currentChatId; },
        get originalFetch() { return originalFetch; },
        get lastEmitMeta() { return lastEmitMeta; }
      });
    } catch (eBind) { swallow(eBind, 'qwen:files-bind'); }
  }

  // ===== Мосты для тестов/диагностики (только чтение, побочных эффектов нет) =====
  // Тесты гоняют РЕАЛЬНЫЙ файл и проверяют счётчики/состояние через эти ссылки;
  // боевой путь их не использует.
  window.__aiCmQwenBridge = {
    isQwenCompletions: isQwenCompletions,
    isQwenHistory: isQwenHistory, isFullHistoryUrl: isFullHistoryUrl,
    chatIdFromUrl: chatIdFromUrl,
    historyChatIdFromUrl: historyChatIdFromUrl,
    composeTurnText: composeTurnText,
    // O-39: чистый разбор payload истории и его применение к состоянию (тесты гоняют РЕАЛЬНЫЙ
    // файл; боевой путь вызывает то же самое из consumeHistory).
    parseQwenHistory: parseQwenHistory,
    applyHistory: function (payload, meta) { return applyHistoryPayload(payload, meta || {}); },
    // O-53: состояние прогона пагинации (null — не запущена) и ручной старт для тестов.
    paginateState: function () {
      if (!pq) return null;
      return {
        running: !!pq.running, chatId: pq.chatId, cursor: pq.cursor, cursorSrc: pq.cursorSrc,
        pages: pq.pages, orderFloor: pq.orderFloor, partialReason: pq.partialReason,
        usedCursors: Object.keys(pq.usedCursors)
      };
    },
    startPagination: function (payload, meta) { return startQwenPagination(meta || {}, payload, 0); },
    turns: function () { return turns; },
    userTurns: function () { return userTurns; },
    lastParsed: function () { return lastParsedSummary; },
    exportSnapshot: exportSnapshot,
    // R2: снимок файлового состояния (очередь/тексты вложений) — только чтение.
    files: function () { return aiCmQwenFiles ? aiCmQwenFiles.qfStats() : null; },
    usage: function () { return sse ? sse.usage : null; },
    diagLines: function () { return diagLineCount; },
    diagOn: diagOn,
    applyFrames: function (objects) {
      if (!sse) beginStream({ chatId: currentChatId, userPrompt: '', parentId: '' });
      for (var i = 0; i < objects.length; i++) feedFrame({ data: JSON.stringify(objects[i]) });
      endStream('bridge');
    }
  };

  // BUG-24: синхронный мост «дай сообщения из текущих turns/userTurns». Контент-скрипт
  // дергает его в момент ручного/авто-экспорта, поэтому файл не зависит от последнего emit.
  try {
    window.addEventListener(AI_CM_EVENTS.qwenExportSnapshotRequest, function () {
      try {
        window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenExportSnapshotResponse, { detail: exportSnapshot() }));
      } catch (eExportResp) { if (typeof swallow === 'function') swallow(eExportResp, 'qwen:export-bridge-response'); }
    });
  } catch (eExportBridge) { if (typeof swallow === 'function') swallow(eExportBridge, 'qwen:export-bridge'); }

  // BUG-25 (follow-up): журнал live-tail из chrome.storage.local. ISOLATED-мир
  // присылает последний завершённый живой ход; применяем его только к пустому
  // pending-ходу. detail — JSON-строка (Xray Firefox, как у archive-restore).
  try {
    window.addEventListener(AI_CM_EVENTS.qwenLiveTailRestore, function (ev: any) {
      var d = ev && ev.detail;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch (eTailParse) { swallow(eTailParse, 'qwen:live-tail-restore-parse'); return; } }
      if (!d || typeof d !== 'object' || (d.site && d.site !== 'qwen')) return;
      if (d.chatId && currentChatId && String(d.chatId) !== String(currentChatId)) return;
      if (!d.answer && !d.reasoning) return;
      if (typeof d.ts === 'number' && d.ts > 0 && Date.now() - d.ts > 24 * 60 * 60 * 1000) return;
      restoredLiveTail = d;
      diagTag('qwen-live-tail', {
        ts: Date.now(), event: 'restore', chat: String(currentChatId || '').slice(0, 8),
        response: String(d.responseId || '').slice(0, 8),
        answerLen: String(d.answer || '').length, reasoningLen: String(d.reasoning || '').length
      });
      mergeRestoredLiveTail();
    });
  } catch (eTailRestore) { if (typeof swallow === 'function') swallow(eTailRestore, 'qwen:live-tail-restore-listener'); }
  // Запрос журнала: content-скрипт мог зарегистрировать слушатель позже установки
  // перехватчика. Повторный запрос безопасен — restore идемпотентен.
  try {
    setTimeout(function () {
      try { window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenLiveTailRequest)); }
      catch (eTailReq) { if (typeof swallow === 'function') swallow(eTailReq, 'qwen:live-tail-request'); }
    }, 0);
  } catch (eTailTimer) { swallow(eTailTimer, 'qwen:live-tail-request-timer'); }

  diagLine('installed', { chat: String(currentChatId || '').slice(0, 8) });
  aiCmQwenPrintLog('[qwen-intercept] перехватчик Qwen установлен (только нативные запросы страницы, ' +
    'SSE через utils/stream-frames.ts, usage кумулятивный → последний кадр, ' +
    'фазы thinking_summary(REPLACE)/answer(APPEND), фолбэк — DOM-адаптер, ' +
    'O-39: JSON-история GET /api/v*N*/chats/{id} через resp.clone().json() (fetch) ' +
    'и XMLHttpRequest loadend (XHR/jQuery); ' +
    'O-53: курсорная пагинация истории (pagination.oldest_id, limit=10, до has_more_older=false)');

  // ===== O-56: нативная ПОЛНАЯ история (GET /api/v\d+/chats/{id} без query) =====
  // Сайт делает такой запрос только при экспорте (artifacts/qwen-native-export-network.json,
  // seq 319); на загрузке чата — курсорную страницу (seq 94). Если полный ответ сайта поймали
  // хуки выше — он просто разбирается. Иначе повторяем запрос сами, перенося заголовки живых
  // запросов страницы (authorization/bx-ua/bx-umidtoken/bx-v снимаются fetch init/Request.headers
  // и XHR setRequestHeader), cookies добавляет credentials:'include'. Провал → фолбэк на
  // прежнюю курсорную пагинацию по базовой странице.
  // O-39/O-56: парсер полного ответа (qwenContentText/qwenThinkingItem/
  // qwenReasoningOf/qwenParseFullChain) — в utils/qwen-history-parser.ts (Stage 19).
  // Полный документ: order = позиция в цепочке; ходы вне цепочки — после неё.
  function reindexByChain(pageTurns) {
    if (!pageTurns || !pageTurns.length) return;
    try {
      var inChain = {};
      for (var i = 0; i < pageTurns.length; i++) {
        if (!pageTurns[i]) continue;
        pageTurns[i].order = i;
        inChain[pageTurns[i].key] = 1;
      }
      var rest = [];
      for (var j = 0; j < turns.length; j++) {
        if (!turns[j] || inChain[turns[j].key]) continue;
        rest.push(turns[j]);
      }
      rest.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      for (var k = 0; k < rest.length; k++) rest[k].order = pageTurns.length + k;
      if (pq) pq.orderFloor = 0;
    } catch (eReindex) { swallow(eReindex, 'qwen:reindex-chain'); }
  }
  // Полная форма URL: нет query либо в ней нет direction/limit/cursor.
  function isFullHistoryUrl(url) {
    try {
      var s = String(url || '');
      var q = s.indexOf('?');
      if (q === -1) return true;
      var query = s.slice(q + 1).split('#')[0];
      if (!query) return true;
      var parts = query.split('&');
      for (var i = 0; i < parts.length; i++) {
        var k = parts[i].split('=')[0];
        if (k === 'direction' || k === 'limit' || k === 'cursor') return false;
      }
      return true;
    } catch (eFull) { return false; }
  }

  // O-57: полная история чата уже принята (нативный GET /api/v2/chats/{id}) — страница
  // пагинации (direction/limit/cursor), которой сайт отвечает на прокрутку вверх, её больше
  // не перезаписывает. Наш собственный полный GET идёт мимо хуков (originalFetch) и помечен
  // m.full; полная форма URL распознаётся isFullHistoryUrl — оба случая гард пропускает.
  function fullHistoryBlocksPage(chatId, url, meta) {
    var m = meta || {};
    if (m.full === true) return false;                                  // наш полный GET
    if (typeof isFullHistoryUrl !== 'function') return false;            // срез-песочница
    if (isFullHistoryUrl(url)) return false;                            // сам полный документ
    if (typeof fh === 'undefined' || !fh) return false;
    var id = String(chatId || '');
    return !!id && fh[id] === 'done';
  }

  // O-57: единая точка пропуска страницы, когда полная история уже принята (диагностика
  // и форма ответа applyHistoryPayload — в одном месте).
  function skipFullHistoryPage(meta: any, transport?: any) {
    var m = meta || {};
    var ev: any = { ts: Date.now(), event: 'skip', reason: 'full-history-applied', url: m.url || '' };
    if (transport) ev.transport = transport;
    diagTag('qwen-history', ev);
    return { added: 0, foreign: false, blocked: 'full-history' };
  }

  var FH_HEADER_NAMES = ['authorization', 'bx-ua', 'bx-umidtoken', 'bx-v', 'accept'];
  var qwenAuthHeaders = {};        // последние увиденные заголовки qwen API (lowercase-ключи)
  var fh = {};                     // chatId → 'pending' | 'done' | 'failed'
  var fhFallback = null;           // базовая страница на случай провала своего запроса

  function isQwenApiUrl(url) {
    try {
      var s = String(url || '');
      if (!/\/api\/v\d+\//.test(s)) return false;
      if (/^https?:\/\//i.test(s) && !/qwen\.ai/i.test(s)) return false;
      return true;
    } catch (eQa) { return false; }
  }
  function mergeQwenHeaders(src) {
    if (!src) return;
    try {
      for (var k in src) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
        var lk = String(k).toLowerCase();
        if (FH_HEADER_NAMES.indexOf(lk) === -1) continue;
        var v = src[k];
        if (v == null || v === '') continue;
        qwenAuthHeaders[lk] = String(v);
      }
    } catch (eMerge) { swallow(eMerge, 'qwen:auth-headers'); }
  }
  function rememberFetchHeaders(url, input, init) {
    if (!isQwenApiUrl(url)) return;
    mergeQwenHeaders(collectRequestHeaders(input, init));
  }
  function nativeFullHeaders() {
    var out: any = {};
    for (var k in qwenAuthHeaders) {
      if (Object.prototype.hasOwnProperty.call(qwenAuthHeaders, k)) out[k] = qwenAuthHeaders[k];
    }
    if (!out.accept) out.accept = 'application/json, text/plain, */*';
    return out;
  }
  function fullHistoryUrlOf(pageUrl, chatId) {
    try {
      var s = String(pageUrl || '');
      var q = s.indexOf('?');
      var noQuery = q === -1 ? s : s.slice(0, q);
      var h = noQuery.indexOf('#');
      if (h !== -1) noQuery = noQuery.slice(0, h);
      if (/\/api\/v\d+\/chats\/[A-Za-z0-9_-]+$/.test(noQuery)) return noQuery;
      var u = (typeof URL === 'function')
        ? new URL(s, (typeof location !== 'undefined' ? location.href : undefined)) : null;
      if (u && /\/api\/v\d+\/chats\//.test(u.pathname)) return u.origin + u.pathname;
      if (u) return u.origin + '/api/v2/chats/' + encodeURIComponent(chatId);
    } catch (eFullUrl) { swallow(eFullUrl, 'qwen:full-history-url'); }
    return '';
  }
  function noteNativeFullHistory(chatId) {
    if (chatId) fh[chatId] = 'done';
  }
  function ensureFullHistory(chatId, pageUrl, payload, meta, createdCount) {
    if (!chatId) return false;
    if (pq && pq.running) return false;                     // курсорный цикл уже идёт
    var state = fh[chatId];
    if (state === 'pending') return 'pending';
    if (state === 'done') return 'done';
    if (state === 'failed') return false;                   // уже пробовали — старый путь
    // O-58b: если базовая страница уже доказывает корень (нет старшей истории),
    // полный GET не нужен: Qwen отвечает на него Not_Found (api), это лишний запрос
    // и шум в диагностике. Корень доказан — пагинация/полнота уже в базовой ветке.
    try {
      var apiRoot = qwenPaginationApi();
      var infoRoot = (apiRoot && typeof apiRoot.paginationInfo === 'function')
        ? apiRoot.paginationInfo(payload) : null;
      if (infoRoot && infoRoot.found && infoRoot.hasMoreOlder === false) {
        fh[chatId] = 'done';
        diagTag('qwen-history', {
          ts: Date.now(), event: 'full-history-skip',
          chat: String(chatId).slice(0, 8), reason: 'root-proven'
        });
        return 'done';
      }
    } catch (eRoot) { swallow(eRoot, 'qwen:full-history-root'); }
    if (!qwenAuthHeaders['authorization']) return false;    // заголовков ещё нет
    var url = fullHistoryUrlOf(pageUrl, chatId);
    if (!url) return false;
    fh[chatId] = 'pending';
    fhFallback = { chatId: chatId, payload: payload, meta: meta, count: createdCount };
    var promise = null;
    try {
      promise = originalFetch.call(window, url, {
        method: 'GET',
        credentials: 'include',
        headers: nativeFullHeaders()
      });
    } catch (eCall) { fh[chatId] = 'failed'; return false; }
    Promise.resolve(promise).then(function (resp) {
      if (!resp || !resp.ok) throw new Error('http ' + (resp ? resp.status : 'none'));
      return resp.json();
    }).then(function (json) {
      // O-58 (полнота): 200 — не доказательство. Qwen отдаёт ошибку приложения тем же
      // 200 (наблюдено 2026-12-02: success:false, data.code=Not_Found, «диалог удалён»),
      // а прежний код сразу ставил fh=done и терял пагинацию/полноту. Конверт проверяем
      // ДО записи состояния; ошибка уходит в .catch → фолбэк на базовую страницу.
      var api = qwenPaginationApi();
      var env = (api && typeof api.fullHistoryEnvelope === 'function')
        ? api.fullHistoryEnvelope(json)
        : { ok: !!(json && typeof json === 'object' && json.success !== false), code: '' };
      if (!env.ok) throw new Error('api ' + (env.code || 'bad-envelope'));
      var appliedFull = null;
      try { appliedFull = applyHistoryPayload(json, { chatId: chatId, url: url, full: true }); }
      catch (eApplyFull) { throw eApplyFull; }
      if (appliedFull && appliedFull.foreign) throw new Error('foreign-chat');
      // Валидный, но ПУСТОЙ документ не объявляем концом: решение о корне отдаём базовой
      // странице/пагинации (has_more_older=false докажет его уже там). Иначе — фолбэк.
      if (appliedFull && appliedFull.messages === 0) throw new Error('empty-history');
      fh[chatId] = 'done';
      fhFallback = null;
      diagTag('qwen-history', {
        ts: Date.now(), event: 'full-history', chat: String(chatId).slice(0, 8), url: url
      });
    }).catch(function (eFull) {
      if (fh[chatId] === 'done') return;
      if (currentChatId && String(currentChatId) !== String(chatId)) return;
      fh[chatId] = 'failed';
      diagTag('qwen-history', {
        ts: Date.now(), event: 'full-history-fail', chat: String(chatId).slice(0, 8),
        err: String(eFull && eFull.message || eFull).slice(0, 80)
      });
      var fb = fhFallback;
      fhFallback = null;
      if (!fb || fb.chatId !== chatId) return;
      var started = false;
      try { started = startQwenPagination(fb.meta || {}, fb.payload, fb.count); }
      catch (eFb) { swallow(eFb, 'qwen:full-history-fallback'); }
      if (!started) {
        // complete=true — только при доказанном корне БАЗОВОЙ страницы (has_more_older=false).
        // Иначе честно неполный снимок: лучше [LOW CONFIDENCE], чем ложная полнота.
        var fbApi = qwenPaginationApi();
        var fbInfo = (fbApi && typeof fbApi.paginationInfo === 'function') ? fbApi.paginationInfo(fb.payload) : null;
        var provenRoot = !!(fbInfo && fbInfo.found && fbInfo.hasMoreOlder === false);
        try {
          emitSnapshot({
            chatId: chatId, url: (fb.meta && fb.meta.url) || url,
            complete: provenRoot,
            partial: provenRoot ? null : { pages: 0, reason: 'full-history-fail' }
          });
        } catch (eFbEmit) { swallow(eFbEmit, 'qwen:full-history-fallback-emit'); }
      }
    });
    return 'pending';
  }
})();

// Гейт MAIN-диагностики: под aiCmDebug/«Подробными логами»
// делает печать aiCmPageLog (utils/debug.js приходит первым в js[]); в песочницах
// тестов без него — прежний console.log. Своих catch нет: aiCmPageLog не бросает.
function aiCmQwenPrintLog(...args: unknown[]): void {
  if (typeof aiCmPageLog === 'function') aiCmPageLog(...args);
  else console.log(...args);
}
