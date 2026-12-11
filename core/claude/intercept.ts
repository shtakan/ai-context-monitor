// core/claude/intercept.js — перехватчик Claude (claude.ai) в MAIN world, document_start.
// Паттерн: как page-intercept.js (ChatGPT) — виртуальный F5 после стрима.
//
// Реальные данные (DevTools, 11.08.2026):
//   GET  /api/organizations/{orgId}/chat_conversations/{uuid}?tree=True&...
//        → { uuid, name, model, chat_messages: [{uuid, sender:"human"|"assistant", content:[блоки]}] }
//        usage НЕТ — токены считаются эвристикой на стороне расширения.
//   POST /api/organizations/{orgId}/chat_conversations/{uuid}/b/completion
//        → SSE: message_start (model), ... content_block_delta (delta.text), message_stop.
//   При отправке: сайт делает GET истории (уже с сообщением пользователя) ДО completion.
//   Ответ ассистента приходит только через completion.

// ESM (Roadmap Ph2): setIntervalVisible втягивается сборкой в MAIN-бандл перехватчика.
import { setIntervalVisible, fetchGuarded } from '../../utils/intercept-common.ts';
// P2-3: имена cross-world событий — из общего каталога.
import { AI_CM_EVENTS } from '../../utils/events.ts';
(function () {
  if (window.__aiCmClaudeInterceptInstalled) return;
  window.__aiCmClaudeInterceptInstalled = true;

  // v31: флаг «Подробные логи» транслируется из content.js (ISOLATED) через CustomEvent
  try { window.addEventListener(AI_CM_EVENTS.debugLogs, function (ev: any) { __aiCmSetDebugLogs(!!(ev && ev.detail)); }); } catch (e) { /* ignore */ }

  // v36: trace-логи для диагностики регрессий (видны ТОЛЬКО при флаге «Подробные логи»)
  function traceLog(msg: string): void {
    try { if (window.__aiCmDebugLogs) console.info('[AI CM][Claude][trace] ' + msg); } catch (e) { /* ignore */ }
  }

  var originalFetch: typeof fetch = window.fetch;
  if (typeof originalFetch !== 'function') return;

  // ---- состояние ----
  var lastHistoryUrl: string | null = null;       // адрес последнего GET снимка чата
  var lastOrgPrefix: string = '';          // v49: /api/organizations/<uuid>/chat_conversations/ — для построения URL в новом чате
  var lastModel: string = '';              // модель из последнего ответа
  var refreshBusy: boolean = false;
  var activeDisabled: boolean = false;
  // v31: retry с backoff вместо вечного latch — при сбое vf5 планируем сброс 30s→60s→120s (кап 2 мин)
  var activeRetryTimer: ReturnType<typeof setTimeout> | null = null;
  var activeRetryDelay: number = 30000;
  var dirty: boolean = false;
  var loggedActiveStatus: boolean = false;
  var guardToken: string = '__aicm_claude__';

  function scheduleActiveRetry() {
    if (activeRetryTimer) return; // один страховой интервал
    var retryConvId = currentConvId; // v37: retry чужого чата после смены — не наш
    activeRetryTimer = setTimeout(function () {
      activeRetryTimer = null;
      if (currentConvId !== retryConvId) { traceLog('vf5 retry skip (чат сменился)'); return; }
      debugLog('log', '[claude-vf5] retry после сбоя (delay=' + activeRetryDelay + 'мс)');
      // v36: таймер вне promise-цепочки — бросок был бы uncaught
      try { activeRefresh('retry-backoff'); } catch (e) { debugLog('error', '[AI CM][Claude][error] vf5 retry timer: ' + e.message); }
    }, activeRetryDelay);
    activeRetryDelay = Math.min(activeRetryDelay * 2, 120000);
  }
  function clearActiveRetry() {
    if (activeRetryTimer) { clearTimeout(activeRetryTimer); activeRetryTimer = null; }
    activeRetryDelay = 30000;
  }

  // ---- bootstrap: активный снимок при загрузке (сервер рендерит HTML без fetch) ----
  var orgId: string = '';
  var snapshotReceived: boolean = false;
  var bootstrapTimer: ReturnType<typeof setTimeout> | null = null;
  // v37: последний ВАЛИДНЫЙ снимок (msgs>0) текущего чата — гард от обнуления
  // бейджа пустыми повторными GET (msgs=0, model='-')
  var validEmitConvId: string = '';
  var validEmitCount: number = 0;

  // ---- токены вложений (оценка) ----
  var IMAGE_DEFAULT_TOKENS: number = 516;   // как в Gemini
  var DOC_EST_TOKENS: number = 2500;
  var attachSeen: Record<string, number> = {};
  var attachTokens: number = 0;
  var attachBreak: ClaudeAttachBreak = { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 };
  var loggedAttach: boolean = false;
  // Вложения из msg.files (PASTED-тексты, картинки): кэш текста файла по file_uuid,
  // чтобы повторные эмиты не ре-фетчили. null = файл не текстовый (заглушка).
  var fileTextCache: Record<string, string | null> = {};
  var fileFetchInFlight: Record<string, boolean> = {};
  // v51 (M1): строгий LRU-лимит на fileTextCache — не даём кэшу текстов вложений расти
  // бесконечно. fileTextCacheOrder хранит ключи по возрастанию давности использования;
  // insert/touch освежают запись, вытесняется самая старая.
  var fileTextCacheMax: number = 50;
  var fileTextCacheOrder: string[] = [];
  function fileTextCacheInsert(uuid: string, val: string | null): void {
    try {
      var idx = fileTextCacheOrder.indexOf(uuid);
      if (idx !== -1) fileTextCacheOrder.splice(idx, 1);
      fileTextCache[uuid] = val;
      fileTextCacheOrder.push(uuid);
      while (fileTextCacheOrder.length > fileTextCacheMax) {
        var oldest = fileTextCacheOrder.shift();
        delete fileTextCache[oldest];
      }
    } catch (e) { swallow(e, 'claude:fileTextCacheInsert'); }
  }
  // v51 (M1): true-LRU — попадание в кэш освежает запись, чтобы вытеснялись давно
  // не использованные тексты, а не только давно записанные.
  function fileTextCacheTouch(uuid: string): void {
    try {
      var idx = fileTextCacheOrder.indexOf(uuid);
      if (idx !== -1) {
        fileTextCacheOrder.splice(idx, 1);
        fileTextCacheOrder.push(uuid);
      }
    } catch (e) { swallow(e, 'claude:fileTextCacheTouch'); }
  }
  var lastHistoryRaw: ClaudeHistoryPayload | null = null; // сырые данные последней истории для пере-эмита после догрузки файлов
  var lastHistoryRawConvId: string = ''; // v48: чат, которому принадлежит lastHistoryRaw (stale-защита)
  var postSendTimer: ReturnType<typeof setTimeout> | null = null; // v48: страховочный refetch истории после отправки completion
  // H23: РЕТЕЙН последнего ЭМИТА — готовый detail (не raw) + его convId. Нужен для ре-эмита
  // по handshake 'ai-cm-content-ready'/'ai-cm-request-emit', когда снимок ушёл раньше, чем
  // content.js (ISOLATED, document_idle) успел зарегистрировать слушатель ai-cm-full-history.
  // Храним готовый detail: повторный parseHistoryWithEffects имел бы сайд-эффекты
  // (attachTokens/collectAttachments/кэш вложений) и мог бы изменить пейлоад, а ре-эмит
  // обязан быть БАЙТОВО тем же снимком (идемпотентность без перепарса).
  var lastEmitDetail: ClaudeSnapshotDetail | null = null;
  var lastEmitDetailConvId: string = '';

  // v34: внутренние fetch (по path вложений) не должны проходить через наш wrapper как события страницы
  var internalFetchUrls: Record<string, boolean> = {};
  function markInternalUrl(u) {
    internalFetchUrls[u] = true;
    setTimeout(function () { try { delete internalFetchUrls[u]; } catch (e) { /* ignore */ } }, 60000);
  }
  // v34-C: скан тел запросов на предмет pasted-текста
  var PASTED_TEXT_FIELDS = ['extracted_text', 'preview_text', 'text_content', 'content_text', 'pasted_text', 'paste', 'text', 'content', 'body', 'value', 'contents'];
  function findPastedInValue(val: any, depth: number, found: any[]): void {
    if (!val || typeof val !== 'object' || depth > 6) return;
    if (Array.isArray(val)) {
      for (var ai = 0; ai < val.length; ai++) findPastedInValue(val[ai], depth + 1, found);
      return;
    }
    var id = '';
    try { id = (typeof val.file_uuid === 'string' && val.file_uuid) || (typeof val.uuid === 'string' && val.uuid) || ''; } catch (e) { swallow(e, 'claude:find-pasted-id'); }
    if (id) {
      // п.10: лог ключей объектов с file_uuid/uuid И file_kind (только ключи, без текста)
      if (val.file_kind) {
        try {
          debugLog('log', '[AI CM][Claude][pasted] req-keys keys=' + Object.keys(val).join('|'));
        } catch (e) { /* ignore */ }
      }
      for (var fi = 0; fi < PASTED_TEXT_FIELDS.length; fi++) {
        var fv = null;
        try { fv = val[PASTED_TEXT_FIELDS[fi]]; } catch (e) { swallow(e, 'claude:find-pasted-field'); }
        if (typeof fv === 'string' && fv.trim()) { found.push({ uuid: id, key: PASTED_TEXT_FIELDS[fi], text: fv }); break; }
      }
    }
    try {
      var ks = Object.keys(val);
      for (var ki = 0; ki < ks.length; ki++) {
        var child = null;
        try { child = val[ks[ki]]; } catch (e) { swallow(e, 'claude:find-pasted-child'); }
        if (child && typeof child === 'object') findPastedInValue(child, depth + 1, found);
      }
    } catch (e) { swallow(e, 'claude:find-pasted-keys'); }
  }
  function applyFoundPasted(found: any[]): boolean {
    if (!found || !found.length) return false;
    var applied = false;
    for (var i = 0; i < found.length; i++) {
      var it = found[i];
      var cur = Object.prototype.hasOwnProperty.call(fileTextCache, it.uuid) ? fileTextCache[it.uuid] : undefined;
      if (typeof cur === 'string') { fileTextCacheTouch(it.uuid); continue; } // M1: попадание освежает LRU
      var t = it.text;
      var realLen = t.length;
      if (realLen > 500000) { t = t.slice(0, 500000) + '\n[обрезано]'; }
      fileTextCacheInsert(it.uuid, t);
      fetchAttempted[it.uuid] = true; // текст из тела — fetch по path уже не нужен
      debugLog('log', '[AI CM][Claude][pasted] req-body uuid=' + String(it.uuid).slice(0, 8) +
        ' textLen=' + realLen + ' keys=' + it.key);
      applied = true;
    }
    return applied;
  }
  // v41: структура тела чат-POST — ТОЛЬКО ключи и типы, глубина 2 (корень + дети).
  // Значения не логируются; списки ≤20 ключей, каждый ≤40 символов; всё в try/catch.
  function clipKeyList(obj: any): string {
    var out = '';
    try {
      var ks = Object.keys(obj || {}).slice(0, 20);
      for (var i = 0; i < ks.length; i++) ks[i] = String(ks[i]).slice(0, 40);
      out = ks.join('|');
    } catch (eK) { out = '(err)'; }
    return out;
  }
  function traceBodyStruct(url: any, rawText: string): void {
    try {
      var data = JSON.parse(rawText);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      traceLog('body-struct url=' + String(url).slice(0, 80) + ' keys=' + clipKeyList(data));
      var ks = Object.keys(data).slice(0, 20);
      for (var i = 0; i < ks.length; i++) {
        var k = String(ks[i]);
        var v = null;
        try { v = data[k]; } catch (eG) { continue; }
        if (!v || typeof v !== 'object') continue; // логируем только object|array на глубине 1
        var isArr = Array.isArray(v);
        var line = 'body-struct.' + k.slice(0, 40) + ' kind=' + (isArr ? 'array' : 'object');
        if (isArr) {
          line += ' len=' + Math.min(v.length, 999);
          if (v.length > 0 && v[0] && typeof v[0] === 'object' && !Array.isArray(v[0])) {
            line += ' itemKeys=' + clipKeyList(v[0]);
          }
        } else {
          line += ' subkeys=' + clipKeyList(v);
        }
        traceLog(line);
      }
    } catch (e) { /* молча: диагностика не должна влиять на запрос */ }
  }
  // v45-A1: в Chrome stable DecompressionStream поддерживает только gzip/deflate/deflate-raw
  var DECOMP_FORMATS: CompressionFormat[] = ['gzip', 'deflate', 'deflate-raw'];
  function decompressProbe(url: any, u8: any): void {
    // v44-A1: след старта probe — всегда
    var dLen = -1;
    try { dLen = (u8 && typeof u8.byteLength === 'number') ? u8.byteLength : ((u8 && u8.length) || -1); } catch (eLen) { /* ignore */ }
    var ctorS = '';
    try { ctorS = Object.prototype.toString.call(u8).replace(/^\[object /, '').replace(/\]$/, '').slice(0, 40); } catch (eCt) { /* ignore */ }
    traceLog('decomp-start url=' + String(url).slice(0, 160) + ' len=' + dLen + ' ctor=' + ctorS);
    try {
      // v45-A3: тело меньше 64 байт (или слишком большое) — all-failed без попыток
      if (!u8 || u8.length < 64 || u8.length > 2 * 1024 * 1024) {
        traceLog('body-decomp all-failed len=' + dLen);
        return;
      }
      var tryNext = function (idx) {
        try {
          if (idx >= DECOMP_FORMATS.length) {
            traceLog('body-decomp all-failed len=' + u8.length);
            return;
          }
          var fmt = DECOMP_FORMATS[idx];
          var ds = null;
          try { ds = new DecompressionStream(fmt); } catch (eC) { setTimeout(function () { tryNext(idx + 1); }, 0); return; }
          var copy = u8.slice(); // работаем только с копией
          var srcStream = null;
          try { srcStream = new Response(copy).body.pipeThrough(ds); } catch (eS) { setTimeout(function () { tryNext(idx + 1); }, 0); return; }
          new Response(srcStream).text()
            .then(function (text) {
              try {
                var prev = '';
                try { prev = (String(text).match(/[\x20-\x7E\u00A0-\uD7FF\uE000-\uFFFD]{4,}/g) || []).join('|').slice(0, 150); } catch (eP) { /* ignore */ }
                if (prev) {
                  traceLog('body-decomp url=' + String(url).slice(0, 160) +
                    ' format=' + fmt + ' ok=1 outLen=' + text.length + ' preview=' + prev);
                  traceDecompStruct(text); captureSettleTarget(url, text); // v51/v65: структура тела + цель settle (СЖАТАЯ ветка POST, v61 §4 п.2)
                  // v52-3: attachments с extracted_content → в кэш (источник для hist-attach)
                  try {
                    var dj = JSON.parse(text);
                    var dAtts = (dj && Array.isArray(dj.attachments)) ? dj.attachments : [];
                    for (var di = 0; di < dAtts.length; di++) {
                      var da = dAtts[di];
                      if (!da || typeof da.extracted_content !== 'string' || !da.extracted_content.trim()) continue;
                      var dName = String(da.file_name || 'pasted').slice(0, 40);
                      var dSize = Number(da.file_size || 0) || 0;
                      var dText = da.extracted_content.slice(0, 500000);
                      reqAttachCache[dName + '|' + dSize] = dText;
                      var rk = Object.keys(reqAttachCache);
                      while (rk.length > 5) { delete reqAttachCache[rk[0]]; rk.shift(); }
                      debugLog('log', '[AI CM][Claude][pasted] req-attach name=' + dName +
                        ' size=' + dSize + ' textLen=' + dText.length);
                    }
                  } catch (eDA) { /* ignore */ }
                } else {
                  setTimeout(function () { tryNext(idx + 1); }, 0);
                }
              } catch (eO) { setTimeout(function () { tryNext(idx + 1); }, 0); }
            })
            .catch(function () { setTimeout(function () { tryNext(idx + 1); }, 0); });
        } catch (eT) { setTimeout(function () { tryNext(idx + 1); }, 0); }
      };
      tryNext(0);
    } catch (e) {
      // v44-A1: ошибка до/вне цепочки форматов — печатаем, не молчим
      traceLog('decomp-error msg=' + ((e && e.message) || String(e)));
    }
  }

  // v51: структура декомпрессированного completion-тела (глубина 1, только ключи/типы)
  function traceDecompStruct(text: string): void {
    try {
      var data = JSON.parse(text);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      traceLog('decomp-struct keys=' + clipKeyList(data));
      var ks = Object.keys(data).slice(0, 20);
      for (var i = 0; i < ks.length; i++) {
        var k = String(ks[i]);
        var v = null;
        try { v = data[k]; } catch (eG) { continue; }
        if (!v || typeof v !== 'object') continue;
        var isArr = Array.isArray(v);
        var line = 'decomp-struct.' + k.slice(0, 40) + ' kind=' + (isArr ? 'array' : 'object');
        if (isArr) {
          line += ' len=' + Math.min(v.length, 999);
          if (v.length > 0 && v[0] && typeof v[0] === 'object' && !Array.isArray(v[0])) {
            line += ' itemKeys=' + clipKeyList(v[0]);
          }
        } else {
          line += ' subkeys=' + clipKeyList(v);
        }
        traceLog(line);
      }
    } catch (e) { /* диагностика — молча */ }
  }

  function processPostBody(url: any, rawText: any): number {
    var jsonOk = 0;
    try {
      if (!rawText || typeof rawText !== 'string') return 0;
      if (rawText.length > 5 * 1024 * 1024) return 0; // п.11: только тела < 5 МБ
      var roots = [];
      var parsed = null;
      try { parsed = JSON.parse(rawText); } catch (e) { parsed = null; }
      if (parsed) {
        roots.push(parsed);
      } else {
        // form-поля: k=v&..., значения пробуем распарсить как JSON
        var pairs = rawText.split('&');
        for (var pi = 0; pi < pairs.length && pi < 200; pi++) {
          var eq = pairs[pi].indexOf('=');
          if (eq === -1) continue;
          var v = pairs[pi].substring(eq + 1);
          try {
            v = decodeURIComponent(v.replace(/\+/g, ' '));
          } catch (e2) { /* ignore */ }
          if (v.charAt(0) === '{' || v.charAt(0) === '[') {
            try { roots.push(JSON.parse(v)); } catch (e3) { swallow(e3, 'claude:processPostBody-json-parse'); }
          }
        }
      }
      jsonOk = roots.length > 0 ? 1 : 0;
      var found = [];
      for (var ri = 0; ri < roots.length; ri++) findPastedInValue(roots[ri], 1, found);
      if (applyFoundPasted(found)) scheduleReEmit('req-body');
    } catch (e) { swallow(e, 'claude:processPostBody'); }
    return jsonOk;
  }
  // v39: скан тел ТОЛЬКО безопасных типов — строка / FormData / URLSearchParams.
  // ReadableStream и Request-тела НЕ читаем и НЕ клонируем: чтение клона Request
  // ломало запрос сайта (retry «This response didn't load»). Оригинал не изменяем никогда.
  function capturePostBody(input: any, init: any): void {
    try {
      var url: string = '', method: string = 'GET', body: any = null;
      var hasInitBody = !!(init && init.body != null);
      if (typeof input === 'string') {
        url = input;
        method = (init && init.method) || 'GET';
        body = init ? init.body : null;
      } else if (input && typeof input === 'object') {
        url = input.url || '';
        method = (init && init.method) || input.method || 'GET';
        body = hasInitBody ? init.body : null; // тело самого Request НЕ трогаем
      }
      method = String(method).toUpperCase();
      var isApiScan = !!url && url.indexOf('/api/') !== -1 && url.indexOf(guardToken) === -1 &&
        !internalFetchUrls[url] && !NOISE_URL_RE.test(url) && (method === 'POST' || method === 'PUT');
      if (!isApiScan) return;

      // v44-A2/v46-4: probe ГАРАНТИРОВАН для бинарных тел на /completion;
      // каждый пропуск — с причиной probe-skip.
      // v48: после отправки completion-POST стрим ответа не читается (v40), поэтому
      // «после стрима» не наступает → страховочный принудительный GET истории через 2с.
      // Гард по АКТУАЛЬНОМУ URL-convId (не stale currentConvId): v33.4 не блокирует.
      if (/\/completion/.test(String(url)) && method === 'POST') {
        var sendConvId = '';
        try {
          var mSend = String(url).match(/\/chat_conversations\/([0-9a-fA-F-]{8,})/);
          if (mSend) sendConvId = mSend[1];
          // v66: адрес снимка учим из САМОГО completion-POST. После SPA-смены чата
          // resetForNewConversation() обнуляет lastHistoryUrl, а пассивного GET нового
          // чата до ответа может не быть — и гейт «нет URL» ниже глушил весь settle-цикл
          // (живой прогон 2026-11-09: settle target есть, дальше no-url до F5).
          var orgAt = String(url).indexOf('/api/organizations/');
          if (orgAt !== -1) {
            var convAt = String(url).indexOf('/chat_conversations/', orgAt);
            if (convAt !== -1) lastOrgPrefix = String(url).slice(orgAt, convAt + '/chat_conversations/'.length);
          }
        } catch (eM3) { swallow(eM3, 'claude:capturePostBody-convid'); }
        traceLog('post-send state convIdUrl=' + String(sendConvId || '-').slice(0, 8) +
          ' lastHistoryConvId=' + String(currentConvId || '-').slice(0, 8) +
          ' orgPrefix=' + (lastOrgPrefix ? 1 : 0));
        if (sendConvId && !postSendTimer) {
          var urlConvAtSched = sendConvId; settle_target_uuid = ''; // v61: цель settle — только из тела ЭТОГО POST
          postSendTimer = setTimeout(function () {
            postSendTimer = null;
            try {
              var curNow = getConvId();
              if (!curNow || curNow !== urlConvAtSched) {
                traceLog('post-send refresh=skipped(reason=convId-changed)');
                return;
              }
              // v66: гейт «нет URL» проверяет ОБА источника — activeRefresh умеет
              // построить адрес из lastOrgPrefix + currentConvId, поэтому ретейн
              // lastHistoryUrl (обнуляется при смене чата) не обязателен.
              if (refreshBusy || (!lastHistoryUrl && !lastOrgPrefix)) {
                traceLog('post-send refresh=skipped(reason=' + (refreshBusy ? 'busy' : 'no-url') + ')');
                return;
              }
              traceLog('post-send refresh=triggered');
              settleSchedule(urlConvAtSched); // v61: settle-цикл вместо одноразового +2s-снимка
            } catch (eR) { debugLog('error', '[AI CM][Claude][error] post-send refresh: ' + eR.message); }
          }, 2000);
        }
      }

      if (/\/completion/.test(String(url))) {
        var probeU8 = asUint8View(body);
        if (probeU8) {
          decompressProbe(url, probeU8);
        } else {
          traceLog('probe-skip url=' + String(url).slice(0, 160) +
            ' reason=' + ((method !== 'POST' && method !== 'PUT') ? 'not-post' : (body == null ? 'no-body' : 'not-binary')));
        }
      } else if (method === 'POST' || method === 'PUT') {
        traceLog('probe-skip url=' + String(url).slice(0, 160) + ' reason=not-completion');
      }

      // классификация тела (ничего не читаем из потоков)
      var inputIsRequest = (typeof Request !== 'undefined' && input instanceof Request) ? 1 : 0;
      var kind = 'other', len = -1, scanText = null;
      if (typeof body === 'string') {
        kind = 'string'; len = body.length;
        scanText = (len <= 5 * 1024 * 1024) ? body : null;
      } else if (body && typeof FormData !== 'undefined' && body instanceof FormData) {
        kind = 'formdata';
      } else if (body && typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        kind = 'urlsp';
        try { scanText = body.toString(); len = scanText.length; } catch (eU) { swallow(eU, 'claude:capturePostBody-urlsp'); }
      } else if (body && typeof body.getReader === 'function') {
        kind = 'stream';
      } else if (!hasInitBody && inputIsRequest) {
        kind = 'stream'; // Request-тело: skip, не клонируем
      }

      if (kind === 'stream') {
        traceLog('body-scan ' + method + ' ' + String(url).slice(0, 100) +
          ' bodyKind=stream skip len=- jsonOk=0 inputIsRequest=' + inputIsRequest);
        return;
      }
      var jsonOk = 0;
      if (kind === 'formdata') {
        var parts = [];
        try { body.forEach(function (v, k) { if (typeof v === 'string') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v)); }); } catch (eF) { swallow(eF, 'claude:capturePostBody-formdata'); }
        jsonOk = processPostBody(url, parts.join('&'));
      } else if (scanText != null) {
        jsonOk = processPostBody(url, scanText);
        if (kind === 'string' && jsonOk === 1) { traceBodyStruct(url, scanText); captureSettleTarget(url, scanText); } // v41/v61: структура чат-POST + цель settle
      }
      // v43: заголовки запроса (content-type / content-encoding, ≤60 символов)
      try {
        var hCt = '-', hCe = '-';
        var hdrs = null;
        if (init && init.headers) hdrs = init.headers;
        else if (inputIsRequest && input && input.headers) hdrs = input.headers;
        if (hdrs) {
          if (typeof Headers !== 'undefined' && hdrs instanceof Headers) {
            hCt = String(hdrs.get('content-type') || '-');
            hCe = String(hdrs.get('content-encoding') || '-');
          } else {
            try {
              hdrs.forEach(function (hv, hk) {
                var hkl = String(hk).toLowerCase();
                if (hkl === 'content-type') hCt = String(hv);
                else if (hkl === 'content-encoding') hCe = String(hv);
              });
            } catch (eF2) { /* ignore */ }
          }
        }
        traceLog('req-headers url=' + String(url).slice(0, 160) +
          ' ct=' + hCt.slice(0, 60) + ' ce=' + hCe.slice(0, 60));
      } catch (eH) { /* ignore */ }
      var diag = '';
      if (kind === 'other') {
        var ctorName = '';
        try { ctorName = Object.prototype.toString.call(body).replace(/^\[object /, '').replace(/\]$/, '').slice(0, 40); } catch (eC) { /* ignore */ }
        diag = ' bodyCtor=' + (ctorName || '?') + ' inputIsRequest=' + inputIsRequest;
        // v42: решающая диагностика бинарных тел
        var prev = binaryPreview(body);
        if (prev) {
          traceLog('body-preview url=' + String(url).slice(0, 160) +
            ' len=' + binaryPreviewLen(body) + ' preview=' + prev);
        }
      }
      traceLog('body-scan ' + method + ' ' + String(url).slice(0, 160) +
        ' bodyKind=' + kind + ' len=' + len + ' jsonOk=' + jsonOk + diag);
    } catch (e) { swallow(e, 'claude:capturePostBody'); }
  }

  // ---- SPA: детектор смены чата (по образцу page-intercept.js v11) ----
  function getConvId(): string {
    try {
      // Claude URL: https://claude.ai/chat/<uuid>  или  /project/<pid>/chat/<uuid>
      var parts = location.pathname.split('/');
      var chatIdx = parts.indexOf('chat');
      if (chatIdx !== -1 && chatIdx + 1 < parts.length) return parts[chatIdx + 1];
      return '';
    } catch (e) { return ''; }
  }
  var currentConvId: string = getConvId();

  // v54: жёсткая привязка снимка к convId — convId читаем ИЗ ТЕЛА ответа (data.uuid),
  // а не из текущего URL: за время полёта fetch мог случиться SPA-переход, и тогда
  // чужой снимок помечался бы текущим convId и протекал в бейдж/экспорт.
  function snapshotConvIdOf(data: ClaudeHistoryPayload): string {
    try { return String((data && data.uuid) || ''); } catch (e) { return ''; }
  }
  // Возвращает true, если тело ответа принадлежит ДРУГОМУ чату (игнорируем целиком).
  function isStaleSnapshotBody(data: ClaudeHistoryPayload, where?: string): boolean {
    var dConv = snapshotConvIdOf(data);
    if (!dConv || dConv === currentConvId) return false;
    traceLog('tape-restore convId=' + currentConvId + ' cacheConvId=' + dConv + ' action=ignored (' + where + ')');
    return true;
  }

  function resetForNewConversation(): void {
    try {
      lastHistoryUrl = null;
    lastModel = '';
    dirty = false;
    refreshBusy = false;
    activeDisabled = false;
    loggedActiveStatus = false;
    attachSeen = {};
    attachTokens = 0;
    attachBreak = { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 };
    loggedAttach = false;
    fileTextCache = {};
    fileTextCacheOrder = []; // v51: сброс LRU-порядка вместе с кэшем
    fileFetchInFlight = {};
    // v34: fetchAttempted НЕ сбрасываем — uuid глобально уникален
    lastHistoryRaw = null;
    lastHistoryRawConvId = ''; // v48: raw-снимок старого чата недействителен
    snapshotReceived = false;
    validEmitConvId = ''; // v37: валидный снимок старого чата недействителен
    validEmitCount = 0;
    lastEmitDetail = null; // H23: ретейн старого чата не ре-эмитится в новый чат
    lastEmitDetailConvId = '';
    clearActiveRetry(); // v31: при смене convId страховой интервал очищается
    if (bootstrapTimer) { clearTimeout(bootstrapTimer); bootstrapTimer = null; }
    debugLog('log', '[claude-intercept] смена чата → состояние сброшено (convId=' + (currentConvId || '(не чат)') + ')');
    try { window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.conversationChanged)); } catch (e) { /* ignore */ }
    // v36: колбэк таймера обёрнут — бросок был бы uncaught
    bootstrapTimer = setTimeout(function () {
      try { bootstrapSnapshot(); } catch (bsErr) { debugLog('error', '[AI CM][Claude][error] bootstrap timer (SPA): ' + bsErr.message); }
    }, 1500);
    } catch (e) {
      debugLog('error', '[AI CM][Claude][error] reset: ' + e.message);
    }
  }

  function checkConvChange(): void {
    var newId = getConvId();
    if (newId !== currentConvId) {
      currentConvId = newId;
      settleReset('смена чата'); resetForNewConversation();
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

  // ---- bootstrap: активный запрос снимка при загрузке (сервер рендерит HTML без fetch) ----
  function bootstrapSnapshot(): void {
    if (bootstrapTimer) { clearTimeout(bootstrapTimer); bootstrapTimer = null; }
    if (!currentConvId) { debugLog('log', '[claude-intercept] bootstrap: нет convId — не чат'); return; }
    if (snapshotReceived) { debugLog('log', '[claude-intercept] bootstrap: не нужен (снимок уже получен для ' + currentConvId + ')'); return; }

    function doFetchWithOrg(id) {
      var url = '/api/organizations/' + id + '/chat_conversations/' + currentConvId + '?tree=True&rendering_mode=messages&render_all_tools=true&consistency=eventual';
      debugLog('log', '[claude-intercept] bootstrap: активный снимок при загрузке (' + url + ')');
      originalFetch(url, { credentials: 'include' })
        .then(function (resp) {
          if (!resp || !resp.ok) { debugLog('log', '[claude-intercept] bootstrap: ошибка статус=' + (resp ? resp.status : 'none')); return null; }
          return resp.json();
        })
        .then(function (data) {
          try {
          if (!data) return;
          // v54: чужой чат в теле ответа — игнор целиком (SPA-гонка bootstrap)
          if (isStaleSnapshotBody(data, 'bootstrap')) return;
          snapshotReceived = true;
          lastHistoryUrl = url;
          emitSnapshot(parseHistoryWithEffects(data), 'bootstrap');
          } catch (e) { debugLog('error', '[AI CM][Claude][error] bootstrap parse: ' + e.message); }
        })
        .catch(function (e) { debugLog('log', '[claude-intercept] bootstrap: ошибка fetch: ' + e); });
    }

    if (orgId) {
      doFetchWithOrg(orgId);
    } else {
      debugLog('log', '[claude-intercept] bootstrap: orgId неизвестен, запрашиваю /api/organizations');
      originalFetch('/api/organizations', { credentials: 'include' })
        .then(function (resp) {
          if (!resp || !resp.ok) { debugLog('log', '[claude-intercept] bootstrap: /api/organizations статус=' + (resp ? resp.status : 'none')); return null; }
          return resp.json();
        })
        .then(function (data) {
          if (!data) return;
          var id = '';
          if (Array.isArray(data) && data.length > 0) {
            id = data[0].uuid || data[0].id || '';
          } else if (typeof data === 'object' && data !== null) {
            var keys = Object.keys(data);
            if (keys.length > 0) {
              var first = data[keys[0]];
              id = (first && (first.uuid || first.id)) || keys[0];
            }
          }
          if (id) {
            orgId = id;
            debugLog('log', '[claude-intercept] bootstrap: orgId получен=' + orgId);
            doFetchWithOrg(orgId);
          } else {
            debugLog('log', '[claude-intercept] bootstrap: не удалось получить orgId из ответа');
          }
        })
        .catch(function (e) { debugLog('log', '[claude-intercept] bootstrap: ошибка fetch организаций: ' + e); });
    }
  }

  // ---- сбор вложений из блоков ----
  // v53: seenLocal — локальный dedup на каждый парс (идемпотентность)
  function collectAttachments(messages: ClaudeMessage[], seenLocal: any): void {
    try {
    if (!Array.isArray(messages)) return;
    if (!seenLocal || typeof seenLocal !== 'object') seenLocal = {};
    for (var i = 0; i < messages.length; i++) {
      var msg = messages[i];
      var blocks = msg && msg.content;
      if (!Array.isArray(blocks)) continue;
      for (var j = 0; j < blocks.length; j++) {
        var b = blocks[j];
        if (!b || typeof b !== 'object') continue;
        if (b.type === 'image' || b.type === 'image_url') {
          var imgKey = 'img_' + (msg.uuid || i) + '_' + j;
          if (!seenLocal[imgKey]) {
            seenLocal[imgKey] = 1;
            attachTokens += IMAGE_DEFAULT_TOKENS;
            attachBreak.imgTokens += IMAGE_DEFAULT_TOKENS;
            attachBreak.imgCount++;
          }
        }
      }
    }
    if (!loggedAttach && attachTokens > 0) {
      loggedAttach = true;
      debugLog('log', '[claude-intercept] изображений в диалоге: ' + attachBreak.imgCount +
        ', добавлено токенов: ' + attachBreak.imgTokens +
        ' (по ' + IMAGE_DEFAULT_TOKENS + ' ток/изобр)');
    }
    } catch (eCA) { debugLog('error', '[AI CM][Claude][error] collectAttachments: ' + eCA.message); }
  }

  // Оценка токенов картинки из files: ceil(w*h/750), фолбэк 1500 без размеров.
  function estimateImageTokensFromFile(f: ClaudeFile): number {
    try {
      var pa = f.preview_asset || f.previewAsset || {};
      var w = pa.image_width || pa.width;
      var h = pa.image_height || pa.height;
      if (w && h) return Math.ceil((w * h) / 750);
    } catch (e) { /* ignore */ }
    return 1500;
  }

  // v33: нормализация pasted-текстовых вложений Claude — у PASTED-файлов может не быть
  // preview_url, но текст лежит в одном из строковых полей самого объекта файла.
  function extractPastedText(f: ClaudeFile): string {
    var fields = ['extracted_text', 'preview_text', 'text_content', 'content_text', 'text', 'content', 'body', 'value'];
    for (var i = 0; i < fields.length; i++) {
      try {
        var v = f[fields[i]];
        if (typeof v === 'string' && v.trim()) return v;
      } catch (e) { swallow(e, 'claude:extractPastedText'); }
    }
    return '';
  }
  function logPastedDebug(f: ClaudeFile, uuid: any, textLen: number, phase?: string): void {
    var keys = '';
    try { keys = Object.keys(f).join('|'); } catch (e) { keys = '(err)'; }
    var hasPreviewUrl = !!(f && f.preview_url);
    debugLog('log', '[AI CM][Claude][pasted] ' + (phase || '') +
      ' uuid=' + String(uuid).slice(0, 8) +
      ' kind=' + (f && f.file_kind) +
      ' type=' + typeof (f && f.text) +
      ' textLen=' + textLen +
      ' hasPreviewUrl=' + hasPreviewUrl +
      ' keys=' + keys);
  }

  // Асинхронная догрузка текста файла (не-картинки). По завершении — пере-эмит снимка.
  var fetchAttempted: Record<string, boolean> = {}; // v33.2: защита от повторных fetch по uuid

  // v44-B4: очередь pasted-текстов из content.js (paste-capture через postMessage), ≤5, FIFO
  // v47: очередь pasted-текстов — элементы живут ДО совпадения (TTL 10 мин),
  // cap 5 с вытеснением старшего; miss очередь НЕ дренирует; успех — удаляет элемент.
  function fileSizeOf(f: ClaudeFile): number {
    try { return Number(f.file_size || f.size_bytes || f.size || 0) || 0; } catch (eS) { return 0; }
  }
  function fileKindOf(f: ClaudeFile): string {
    try { return String(f.file_kind || f.kind || ''); } catch (eK) { return ''; }
  }
  var PASTE_TTL_MS: number = 10 * 60 * 1000;
  var pasteQueue: ClaudePasteEntry[] = []; // элементы { text, ts }
  // v52-3: кэш extracted_content из декомпрессированного completion-запроса
  // (ключ file_name|file_size; cap 5 с вытеснением старшего; текст ≤500000 символов)
  var reqAttachCache: Record<string, string> = {};
  function pasteQueuePrune(): void {
    try {
      var now = Date.now();
      while (pasteQueue.length && now - pasteQueue[0].ts > PASTE_TTL_MS) pasteQueue.shift();
    } catch (eP) { /* ignore */ }
  }
  function utf8ByteLen(s: string): number {
    try { return new TextEncoder().encode(s).length; } catch (eE) { return -1; }
  }
  function takePastedFromQueue(uuid: any, sizeBytes: number): string {
    try {
      pasteQueuePrune();
      for (var i = 0; i < pasteQueue.length; i++) {
        var it = pasteQueue[i];
        // v47-4: матч по UTF-8 byte length ИЛИ UTF-16 length
        var bl = utf8ByteLen(it.text);
        if (sizeBytes > 0 && bl === sizeBytes) {
          pasteQueue.splice(i, 1); // v47-3: успешный матч убирает элемент
          debugLog('log', '[AI CM][Claude][pasted] paste-match uuid=' + String(uuid).slice(0, 8) +
            ' by=size-utf8 textLen=' + it.text.length);
          return it.text;
        }
        if (sizeBytes > 0 && it.text.length === sizeBytes) {
          pasteQueue.splice(i, 1);
          debugLog('log', '[AI CM][Claude][pasted] paste-match uuid=' + String(uuid).slice(0, 8) +
            ' by=size-utf16 textLen=' + it.text.length);
          return it.text;
        }
      }
      debugLog('log', '[AI CM][Claude][pasted] paste-match uuid=' + String(uuid).slice(0, 8) +
        ' miss (reason=' + (pasteQueue.length ? 'size-mismatch' : 'empty-queue') + ')');
    } catch (eQ) { swallow(eQ, 'claude:takePastedFromQueue'); }
    return '';
  }

  // v66: в текущем формате Claude size_bytes — размер blob (напр. 113 563), а не текста
  // (10 811), поэтому точный матч выше дормантен. Узкий fallback: ровно одна вставка в
  // очереди и вложение с именем pasted/pasted.txt. Несколько вставок или обычный файл —
  // НЕ угадываем (чужой текст в экспорте хуже заглушки).
  function takeSinglePastedCandidate(fileName: string): string {
    try {
      pasteQueuePrune();
      if (pasteQueue.length !== 1) return '';
      var nm = String(fileName || '').toLowerCase();
      if (nm !== 'pasted' && nm !== 'pasted.txt') return '';
      var it = pasteQueue[0];
      if (!it || typeof it.text !== 'string' || !it.text) return '';
      pasteQueue.shift();
      debugLog('log', '[AI CM][Claude][pasted] paste-match by=single-blob textLen=' + it.text.length);
      return it.text;
    } catch (eS1) { swallow(eS1, 'claude:takeSinglePastedCandidate'); }
    return '';
  }
  // v47-1: listener регистрируется СТРОГО один раз (дубли paste-recv = двойная регистрация)
  if (!window.__aiCmPasteMsgListenerInstalled) {
    window.__aiCmPasteMsgListenerInstalled = true;
    try {
      window.addEventListener('message', function (ev) {
        try {
          // v53-A2: origin-контракт paste-канала. paste-capture шлёт same-window
          // postMessage, поэтому принимаем ТОЛЬКО ev.source === window и
          // ev.origin === location.origin — иначе сторонний фрейм/страница может
          // подбросить текст в pasteQueue и подменить pasted-вложение (R8-R10).
          if (!ev || ev.source !== window) return;
          if (ev.origin !== location.origin) return;
          var d = ev.data;
          if (!d || d.source !== 'ai-cm-paste' || typeof d.text !== 'string' || !d.text) return;
          pasteQueue.push({ text: d.text, ts: Date.now() });
          while (pasteQueue.length > 5) pasteQueue.shift(); // cap 5, вытеснение старшего
          // v46-2/v47-1: диагностика канала ISOLATED→MAIN (без дублей)
          debugLog('log', '[AI CM][Claude][pasted] paste-recv len=' + d.text.length + ' queueSize=' + pasteQueue.length);
        } catch (e2) { swallow(e2, 'claude:paste-message-listener'); }
      });
    } catch (eM) { /* ignore */ }
  }
  function scheduleFileTextFetch(f: ClaudeFile, fileName?: string): void {
    var uuid = f.file_uuid || '';
    if (!uuid) return;
    // v47-5: dedup ТОЛЬКО по строке в кэше (null от html-reject не блокирует новые попытки)
    if (typeof fileTextCache[uuid] === 'string') {
      fileTextCacheTouch(uuid); // M1: попадание освежает LRU
      debugLog('log', '[AI CM][Claude][pasted] paste-match skip uuid=' + String(uuid).slice(0, 8) + ' already-cached');
      return;
    }
    if (fileFetchInFlight[uuid]) return;
    // v33: сначала пробуем извлечь текст прямо из объекта файла (pasted-вложение)
    var inline = extractPastedText(f);
    if (inline) {
      fileTextCacheInsert(uuid, inline);
      logPastedDebug(f, uuid, inline.length, 'inline');
      scheduleReEmit(fileName);
      return;
    }
    // v44-B5/v45-B4: клиентский источник — paste-очередь (inline → очередь → fetch по path).
    // ДО гейта fetchAttempted: вставка могла случиться уже после первого эмита с заглушкой.
    var pasteSize = fileSizeOf(f);
    var pasteKind = fileKindOf(f);
    try {
      // v47-6: диагностика перед сопоставлением — utf8/utf16 длины очереди, ≤5 элементов
      pasteQueuePrune();
      var qU8 = [], qU16 = [], qLens = [];
      for (var qi = 0; qi < pasteQueue.length && qi < 5; qi++) {
        qU8.push(utf8ByteLen(pasteQueue[qi].text));
        qU16.push(pasteQueue[qi].text.length);
        qLens.push(pasteQueue[qi].text.length);
      }
      debugLog('log', '[AI CM][Claude][pasted] paste-check uuid=' + String(uuid).slice(0, 8) +
        ' name=' + String(fileName || f.file_name || '').slice(0, 40) +
        ' size_bytes=' + pasteSize +
        ' utf8=[' + qU8.join(',') + ']' +
        ' utf16=[' + qU16.join(',') + ']' +
        ' queue=[' + qLens.join(',') + ']' +
        ' file_kind=' + pasteKind);
    } catch (ePC) { /* ignore */ }
    var ptext = takePastedFromQueue(uuid, pasteSize);
    if (ptext) {
      fileTextCacheInsert(uuid, ptext);
      scheduleReEmit(fileName);
      return;
    }
    if (fetchAttempted[uuid]) { logPastedDebug(f, uuid, 0, 'already-attempted'); return; }
    fetchAttempted[uuid] = true;
    // v33.2: источник URL = preview_url || path (path может быть относительным)
    var rawPath = f.preview_url || f.path || '';
    var url = '';
    if (rawPath) {
      if (rawPath.indexOf('http') === 0) url = rawPath;
      else {
        try {
          url = location.origin + (rawPath.charAt(0) === '/' ? rawPath : '/' + rawPath);
        } catch (e) { url = rawPath; }
      }
    }
    if (!url) { fileTextCacheInsert(uuid, null); logPastedDebug(f, uuid, 0, 'no-preview-url'); return; }
    fileFetchInFlight[uuid] = true;
    markInternalUrl(url); // v34: внутренний fetch не должен проходить через wrapper как событие страницы
    originalFetch(url, { credentials: 'include' })
      .then(function (r) {
        fileFetchInFlight[uuid] = false;
        if (!r || !r.ok) { fileTextCacheInsert(uuid, null); logPastedDebug(f, uuid, 0, 'http-' + (r ? r.status : 'none')); return; }
        var ct = '';
        try { ct = (r.headers && r.headers.get('content-type')) || ''; } catch (e) { /* ignore */ }
        return r.clone().text().then(function (body) {
          var ctLower = String(ct).toLowerCase();
          var trimmed = String(body || '').trim();
          // v34: SPA index.html по path — мусор; reject по content-type ИЛИ по содержимому
          var looksHtml = ctLower.indexOf('html') !== -1 ||
            ((trimmed.charAt(0) === '<') && (trimmed.indexOf('<html') !== -1 || trimmed.indexOf('<!doctype') !== -1 || trimmed.indexOf('<script') !== -1));
          if (looksHtml) {
            fileTextCacheInsert(uuid, null);
            debugLog('log', '[AI CM][Claude][pasted] html-rejected uuid=' + String(uuid).slice(0, 8) +
              ' len=' + (body || '').length);
            return;
          }
          var isTextCt = ctLower.indexOf('text') !== -1 || ctLower.indexOf('json') !== -1;
          if (!isTextCt && body.indexOf('\u0000') !== -1) {
            fileTextCacheInsert(uuid, null);
            logPastedDebug(f, uuid, 0, 'binary-rejected ct=' + String(ct).slice(0, 40));
            return;
          }
          var realLen = (body || '').length;
          if (realLen > 500000) {
            body = body.slice(0, 500000) + '\n[обрезано]';
            debugLog('log', '[AI CM][Claude][pasted] fetch truncated uuid=' + String(uuid).slice(0, 8) + ' realLen=' + realLen);
          }
          fileTextCacheInsert(uuid, body || '');
          debugLog('log', '[AI CM][Claude][pasted] fetch uuid=' + String(uuid).slice(0, 8) +
            ' status=' + r.status + ' ct=' + String(ct).slice(0, 40) +
            ' len=' + realLen +
            ' url=' + String(url).slice(0, 120));
          scheduleReEmit(fileName);
        });
      })
      .catch(function () {
        fileFetchInFlight[uuid] = false;
        logPastedDebug(f, uuid, 0, 'fetch-error');
      });
  }

  // v33: пере-эмит базового снимка после появления текста вложения
  function reEmitWithFileText(fileName?: string): void {
    debugLog('log', '[claude-intercept] файл догружен: ' + fileName);
    if (lastHistoryRaw) {
      // v48 stale-защита: сырые данные чужого/старого чата не пере-эмитятся
      if (lastHistoryRawConvId !== currentConvId) {
        debugLog('log', '[claude-intercept] reEmit пропущен — снимок чужого чата (raw=' +
          String(lastHistoryRawConvId).slice(0, 8) + ', текущий=' + String(currentConvId).slice(0, 8) + ')');
        return;
      }
      try {
        emitSnapshot(parseHistoryWithEffects(lastHistoryRaw), 'вложения догружены');
      } catch (e) { debugLog('error', '[AI CM][Claude][error] re-emit вложений: ' + e.message); }
    }
  }

  // v53-3: пере-эмиты из applyMessageFiles/scheduleFileTextFetch — ОТЛОЖЕННЫЕ и
  // одноразовые (один ожидающий): синхронный reEmit внутри парса порождал каскад
  // вложенных парсов того же lastHistoryRaw → блок [Файл …] умножался ×N.
  var reEmitPending: boolean = false;
  function scheduleReEmit(fileName?: string): void {
    try {
      if (reEmitPending) return;
      reEmitPending = true;
      setTimeout(function () {
        reEmitPending = false;
        try { reEmitWithFileText(fileName); } catch (eSR) { debugLog('error', '[AI CM][Claude][error] scheduleReEmit: ' + eSR.message); }
      }, 50);
    } catch (eS) { /* ignore */ }
  }

  // Встраивает вложения из msg.files/attachments в разобранные сообщения (мутирует parsed).
  // Индексация через uuidIdx из parseHistory (system-сообщения пропущены там же).
  // v53: seenLocal — СТРОГО локальный dedup на каждый парс; возвращает
  // { extrasBlocks, histAttachCount } для parse-summary.
  function applyMessageFiles(parsed: ClaudeParsed, messages: ClaudeMessage[], seenLocal: any): ClaudeApplyFilesStats {
    var stats = { extrasBlocks: 0, histAttachCount: 0 };
    try {
    if (!Array.isArray(messages) || !parsed || !parsed.uuidIdx) return stats;
    if (!seenLocal || typeof seenLocal !== 'object') seenLocal = {};
    for (var i = 0; i < messages.length; i++) {
      var msg = messages[i];
      var files = (msg && Array.isArray(msg.files)) ? msg.files : [];
      // v52: attachments[] (pasted-чипы) — наравне с files
      // v54-2: attachments читаем ТОЛЬКО у узлов sender=human/user; у assistant-узлов
      // attachments игнорируем (эхо вложения). Если sender не определён — полагаемся
      // на дедуп по ключу идентичности вложения (v54-1).
      var nodeSender = '';
      try { nodeSender = String((msg && msg.sender) || '').toLowerCase(); } catch (eNS) { nodeSender = ''; }
      var attsAllowed = (nodeSender !== 'assistant');
      var atts = (msg && attsAllowed && Array.isArray(msg.attachments)) ? msg.attachments : [];
      if (!files.length && !atts.length) continue;
      var k = parsed.uuidIdx[String(msg.uuid)];
      if (k == null || !parsed.messages[k]) continue;
      var extras = [];
      for (var fi = 0; fi < files.length; fi++) {
        var f = files[fi];
        if (!f || typeof f !== 'object') continue;
        var fname = f.file_name || 'файл';
        var fkey = 'file_' + (f.file_uuid || (msg.uuid || i) + '_' + fi);
        if (f.file_kind === 'image') {
          extras.push('[Вложение: ' + fname + ']');
          if (!seenLocal[fkey]) {
            seenLocal[fkey] = 1;
            var it = estimateImageTokensFromFile(f);
            attachTokens += it;
            attachBreak.imgTokens += it;
            attachBreak.imgCount++;
          }
        } else {
          var uuid = f.file_uuid || '';
          var cached = (uuid && Object.prototype.hasOwnProperty.call(fileTextCache, uuid)) ? fileTextCache[uuid] : undefined;
          // v33: pasted-вложение без preview_url и без file_uuid — текст может лежать в самом объекте
          var inline = (typeof cached !== 'string') ? extractPastedText(f) : '';
          if (typeof cached === 'string' && cached) {
            if (uuid) fileTextCacheTouch(uuid); // M1: попадание освежает LRU
            // v46-3: dedup — текст для этого uuid уже в кэше
            debugLog('log', '[AI CM][Claude][pasted] paste-match skip uuid=' + String(uuid || '').slice(0, 8) + ' already-cached');
            extras.push('[File ' + fname + ']:\n' + cached);
          } else if (inline) {
            if (uuid) fileTextCacheInsert(uuid, inline);
            extras.push('[File ' + fname + ']:\n' + inline);
            logPastedDebug(f, uuid || 'noidx_' + fi, inline.length, 'inline');
          } else {
            // v45-B6: очередь paste-capture проверяем прямо при парсинге —
            // вложение появляется в истории позже вставки, очередь уже может быть заполнена.
            var ptextA = takePastedFromQueue(uuid || ('noidx_' + fi), fileSizeOf(f));
            if (ptextA) {
              if (uuid) fileTextCacheInsert(uuid, ptextA);
              extras.push('[File ' + fname + ']:\n' + ptextA);
            } else {
              extras.push('[Вложение: ' + fname + ']'); // заглушка до догрузки / навсегда для не-текста
              if (uuid) scheduleFileTextFetch(f, fname);
              else logPastedDebug(f, 'noidx_' + fi, 0, 'no-uuid');
            }
          }
        }
      }
      // v52: attachments[] — pasted-чипы с extracted_content (история) / req-cache (completion)
      for (var ai = 0; ai < atts.length; ai++) {
        var a = atts[ai];
        if (!a || typeof a !== 'object') continue;
        var aname = a.file_name || 'pasted';
        var akey = String(aname) + '|' + fileSizeOf(a);
        // v54-1: ключ dedup — ТОЛЬКО идентичность вложения; uuid сообщения/узла НЕ входит
        var attKey = '';
        try {
          var aSize = (a.size_bytes != null) ? a.size_bytes : ((a.file_size != null) ? a.file_size : fileSizeOf(a));
          attKey = 'att_' + String(a.file_uuid || a.uuid || (String(aname) + '|' + aSize)).slice(0, 56);
        } catch (eAK) { attKey = 'att_' + String(aname).slice(0, 56); }
        if (seenLocal[attKey]) {
          debugLog('log', '[AI CM][Claude][pasted] hist-attach dup-skip key=' + attKey.slice(0, 60));
          continue;
        }
        var atext = '';
        var asrc = 'none';
        if (typeof a.extracted_content === 'string' && a.extracted_content.trim()) {
          atext = a.extracted_content; asrc = 'inline';
        } else if (reqAttachCache[akey]) {
          atext = reqAttachCache[akey]; asrc = 'req-cache';
        } else {
          // paste-очередь — запасной канал после inline/req-cache
          var aptext = takePastedFromQueue(a.file_uuid || aname, fileSizeOf(a));
          if (!aptext && String(a.file_kind || '').toLowerCase() === 'blob') {
            aptext = takeSinglePastedCandidate(String(a.file_name || ''));
          }
          if (aptext) { atext = aptext; asrc = 'paste-queue'; }
        }
        debugLog('log', '[AI CM][Claude][pasted] hist-attach name=' + String(aname).slice(0, 40) +
          ' textLen=' + atext.length + ' source=' + asrc + ' key=' + attKey.slice(0, 60));
        // v54-1: вложение учтено в этом парсе — повторные узлы-эхо пропускаются выше
        seenLocal[attKey] = 1;
        if (atext) {
          if (atext.length > 500000) atext = atext.slice(0, 500000) + '\n[обрезано]';
          extras.push('[File ' + aname + ']:\n' + atext);
          stats.histAttachCount++;
          var dt = Math.max(1, Math.round(atext.length / 4));
          attachTokens += dt;
          attachBreak.docTokens += dt;
          attachBreak.docCount++;
        } else {
          extras.push('[Вложение: ' + aname + ']');
        }
      }
      if (extras.length) {
        stats.extrasBlocks += extras.length;
        var newText = parsed.messages[k].text + '\n' + extras.join('\n');
        parsed.messages[k].text = newText;
        parsed.pieces[k] = newText;
        parsed.lastText = parsed.pieces[parsed.pieces.length - 1];
        parsed.text = parsed.pieces.join('\n');
      }
    }
    if (!loggedAttach && attachTokens > 0) {
      loggedAttach = true;
      debugLog('log', '[claude-intercept] вложения из files: токенов≈' + attachTokens +
        ' (img=' + attachBreak.imgCount + ')');
    }
    return stats;
    } catch (eAM) { debugLog('error', '[AI CM][Claude][error] applyMessageFiles: ' + eAM.message); return stats; }
  }

  // ---- чистый разбор истории (без сайд-эффектов, переиспользуется в тестах) ----
  function parseHistory(data: ClaudeHistoryPayload): ClaudeParsed {
    var messages = data.chat_messages;
    if (!Array.isArray(messages)) messages = [];
    var model = data.model || '';
    var resultMessages = [];
    var pieces = [];
    var ids = [];
    var uuidIdx = {};
    var count = 0;
    var lastText = '';
    var traceNodeCount = 0; // v50: trace user-узлов, ≤10 на парс

    for (var i = 0; i < messages.length; i++) {
      var msg = messages[i];
      if (!msg || !msg.content) continue;
      var sender = msg.sender || '';
      if (sender === 'system') continue;

      var blocks = msg.content;
      if (!Array.isArray(blocks)) continue;

      var textParts = [];
      for (var j = 0; j < blocks.length; j++) {
        var b = blocks[j];
        if (!b || typeof b !== 'object') continue;
        // v30: в эталон идёт только видимый диалог — блоки type==="text";
        // BIG-01 (2.1.5): tool_use/tool_result/document/image/thinking пропускаем
        // целиком. Раньше для tool_use вставлялся маркер `[tool: …]` — он попадал
        // в тело экспорта (Claude: create_file/present_files, web_search, memory_*).
        if (b.type === 'text' && typeof b.text === 'string') {
          textParts.push(b.text);
        }
      }

      var text = textParts.join('\n').trim(); var msgArtifacts = (sender === 'assistant') ? claudeArtifactsFromBlocks(blocks, msg) : [];
      // v50/v52: user-узел включается при непустых files ИЛИ attachments (pasted-чипы)
      var atts = (sender !== 'assistant' && Array.isArray(msg.attachments)) ? msg.attachments : [];
      var filesN = (sender !== 'assistant' && Array.isArray(msg.files)) ? msg.files.length : 0;
      var hasFiles = sender !== 'assistant' && ((Array.isArray(msg.files) && msg.files.length > 0) || atts.length > 0);
      if (sender === 'human' && traceNodeCount < 5) {
        traceNodeCount++;
        // v51: ключи user-узла — где Claude хранит pasted-контент
        var nodeKeys = '';
        try {
          nodeKeys = Object.keys(msg || {}).slice(0, 20).map(function (s) { return String(s).slice(0, 40); }).join('|');
        } catch (eNK) { /* ignore */ }
        traceLog('parse-node kind=user textLen=' + text.length +
          ' attach=' + (filesN + atts.length) +
          ' keys=' + nodeKeys +
          ' → ' + ((text || hasFiles) ? 'included' : 'skipped(no-text-no-files)'));
      }
      if (text || hasFiles || msgArtifacts.length) {
        if (msg.uuid) uuidIdx[String(msg.uuid)] = resultMessages.length;
        var resultMsg: ClaudeParsedMessage = { role: sender === 'assistant' ? 'assistant' : 'human', text: text }; if (msgArtifacts.length) resultMsg.artifacts = msgArtifacts; resultMessages.push(resultMsg);
        // attach-only узел кладёт пустую строку — параллельность pieces/ids сохранена,
        // пустая строка в экспорт не выводится (normalize отфильтрует)
        pieces.push(text);
        ids.push(msg.uuid || ('msg' + i));
        count++;
        if (text) lastText = text;
      }
    }

    return { text: pieces.join('\n'), count: count, lastText: lastText, modelSlug: model, pieces: pieces, ids: ids, uuidIdx: uuidIdx, messages: resultMessages, model: model };
  }

  // ---- обёртка с сайд-эффектами для боевого кода ----
  function parseHistoryWithEffects(data: ClaudeHistoryPayload): ClaudeParsed {
    var parsed = parseHistory(data);
    var model = parsed.model || lastModel || '';
    if (model) lastModel = model;
    parsed.modelSlug = model;

    var messages = data.chat_messages;
    var seenLocal = {}; // v53: локальный dedup вложений на этот парс
    // v1.8-fix: attachTokens/attachBreak — чистая функция raw: сбрасываем ПЕРЕД сбором,
    // иначе idle-проходы (страховочный таймер/retry/re-emit) плюсовали одни и те же
    // вложения поверх уже учтённых и бейдж полз вверх при неизменном raw.
    attachTokens = 0;
    attachBreak = { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 };
    loggedAttach = false;
    if (Array.isArray(messages)) collectAttachments(messages, seenLocal);
    // Вложения из msg.files: картинки — сразу в текст+токены; документы — заглушка,
    // текст догружается асинхронно (кэш по file_uuid), затем пере-эмит.
    lastHistoryRaw = data;
    lastHistoryRawConvId = currentConvId; // v48: привязка raw-снимка к чату
    var amStats = { extrasBlocks: 0, histAttachCount: 0 };
    try { amStats = applyMessageFiles(parsed, messages, seenLocal) || amStats; } catch (eAM2) { /* ignore */ }
    // v53-4: сводка парса — на каком проходе умножение видно сразу
    traceLog('parse-summary msgs=' + parsed.count +
      ' rawLen=' + (parsed.text || '').length +
      ' extrasBlocks=' + amStats.extrasBlocks +
      ' hist-attach-count=' + amStats.histAttachCount);

    // v37: снимок самодостаточен — emit строит detail ТОЛЬКО из parsed
    // (никаких чтений устаревших модульных переменных в цепочке эмита)
    // v54: convId снимка — из тела ответа (data.uuid), не из текущего URL (SPA-гонка)
    parsed.convId = snapshotConvIdOf(data) || currentConvId;
    parsed.attachTokens = attachTokens;
    parsed.attachBreak = {
      imgTokens: attachBreak.imgTokens,
      docTokens: attachBreak.docTokens,
      imgCount: attachBreak.imgCount,
      docCount: attachBreak.docCount
    };

    return parsed;
  }

  function emitSnapshot(parsed: ClaudeParsed, when?: string): void {
    if (!parsed.text) return;
    // v54: trace источника снимка — экспорт/бейдж строятся ТОЛЬКО из сети текущего convId
    traceLog('snapshot source=network convId=' + (parsed.convId || '-') + ' msgs=' + (parsed.count || 0));
    // v36/v37: trace эмита (токены — оценка: текст/4 + вложения; percent считает content.js)
    // v1.8: emit-stat с итогом total= — видно двойной учёт сразу (total не должен расти при том же raw)
    var statTotal = Math.round(parsed.text.length / 4) + (parsed.attachTokens || 0);
    traceLog('[AI CM][Claude][trace] emit-stat src=' + (when || '-') +
      ' convId=' + (parsed.convId || '-') +
      ' textLen=' + parsed.text.length +
      ' tokens~' + Math.round(parsed.text.length / 4) +
      ' attachTokens=' + (parsed.attachTokens || 0) +
      ' total=' + statTotal);
    traceLog('emit (' + when + ') msgs=' + parsed.count +
      ' model=' + (parsed.modelSlug || '-') +
      ' textLen=' + parsed.text.length +
      ' tokens~' + (Math.round(parsed.text.length / 4) + (parsed.attachTokens || 0)) +
      ' attachTokens=' + (parsed.attachTokens || 0));
    aiCmClaudeLog('[claude-intercept] ' + String.fromCodePoint(0x1F4E5) + ' полный снимок (' + when + '): ' + parsed.count +
      ' сообщений' + (parsed.modelSlug ? ', model=' + parsed.modelSlug : '') +
      ((parsed.attachTokens || 0) > 0 ? ', вложений' + String.fromCodePoint(0x2248) + parsed.attachTokens + ' ток' : '') +
      ' (без скролла)');
    // H23: пейлоад строится ОДИН раз и одновременно становится ретейном — ре-эмит по
    // handshake отдаёт ровно этот объект (байтово тот же снимок, без перепарса).
    var detail: ClaudeSnapshotDetail = {
      text: parsed.text,
      count: parsed.count,
      lastMessageText: parsed.lastText,
      modelSlug: parsed.modelSlug,
      messageTexts: parsed.pieces,
      messageIds: parsed.ids,
      messages: parsed.messages || [],
      convId: parsed.convId || '',
      attachTokens: parsed.attachTokens || 0,
      attachBreak: parsed.attachBreak || { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 },
      historyComplete: true,
      serverTokens: 0
    };
    lastEmitDetail = detail;
    lastEmitDetailConvId = detail.convId || '';
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.fullHistory, {
        detail: detail
      }));
      // v37: фиксируем валидный снимок (msgs>0) для гарда от пустых повторных GET
      if (parsed.count > 0) {
        validEmitConvId = parsed.convId || currentConvId;
        validEmitCount = parsed.count;
      }
    } catch (e) { /* ignore */ }
  }

  // ---- H23: ре-эмит ретейна по handshake (гонка «ответ истории раньше слушателя») ----
  // Перехватчик (MAIN, document_start) может распарсить и эмитнуть снимок ДО инжекции
  // content.js (ISOLATED, document_idle): fire-once emit теряется, бейдж/попап стоят
  // пустыми до F5. По 'ai-cm-content-ready' (content.js зарегистрировал слушатель) и по
  // 'ai-cm-request-emit' (3с без badge-recv при сетевом адаптере) отдаём последний снимок
  // повторно. Гарды: чужой чат в ретейне не ре-эмитится; гейты автоэкспорта
  // (baseComplete/latch) не меняются — событие идёт обычным путём слушателя content.js.
  function reEmitLastSnapshot(reason: string): void {
    if (!lastEmitDetail) { traceLog('re-emit skip (' + reason + ') — ретейна нет'); return; }
    if (lastEmitDetailConvId && currentConvId && lastEmitDetailConvId !== currentConvId) {
      traceLog('re-emit skip (' + reason + ') — ретейн чужого чата (' +
        String(lastEmitDetailConvId).slice(0, 8) + ' != ' + String(currentConvId).slice(0, 8) + ')');
      return;
    }
    traceLog('re-emit (' + reason + ') msgs=' + (lastEmitDetail.count || 0) +
      ' convId=' + (lastEmitDetailConvId || '-') + ' textLen=' + ((lastEmitDetail.text || '').length));
    aiCmClaudeLog('[claude-intercept] ' + String.fromCodePoint(0x21BA) + ' ре-эмит снимка по ' + reason +
      ': ' + (lastEmitDetail.count || 0) + ' сообщений');
    try { window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.fullHistory, { detail: lastEmitDetail })); } catch (e) { /* ignore */ }
  }
  try {
    window.addEventListener(AI_CM_EVENTS.contentReady, function () { reEmitLastSnapshot('content-ready'); });
  } catch (eCr) { /* ignore */ }
  try {
    window.addEventListener(AI_CM_EVENTS.requestEmit, function () { reEmitLastSnapshot('request-emit'); });
  } catch (eRe) { /* ignore */ }

  // ---- обработка ответа истории ----
  function handleHistoryResponse(response: Response, when?: string, expectedConvId?: string): void {
    var copy = response.clone();
    var st = 0;
    try { st = response.status; } catch (e) { /* ignore */ }
    // v37: читаем ТЕКСТ клона (не json()) — видны status и bodyLen; тело не потребляется дважды
    copy.text().then(function (rawText) {
      var bodyLen = (rawText || '').length;
      traceLog('intercept-resp (' + when + ') status=' + st + ' bodyLen=' + bodyLen);
      var data: ClaudeHistoryPayload | null = null;
      try { data = JSON.parse(rawText); } catch (pj) {
        debugLog('log', '[claude-intercept] не-JSON история (' + when + ') status=' + st + ' bodyLen=' + bodyLen);
        return;
      }
      try {
      if (expectedConvId && expectedConvId !== currentConvId) {
        debugLog('log', '[claude-intercept] пропущен устаревший снимок (convId=' + expectedConvId + ' != текущий ' + currentConvId + ')');
        // v36: снимок устарел, но текущий чат мог ещё не получить базу — перезаводим
        // bootstrap, иначе после SPA-перехода бейдж навсегда 0.0% (до F5).
        if (!snapshotReceived && !bootstrapTimer && currentConvId) {
          bootstrapTimer = setTimeout(function () {
            bootstrapTimer = null;
            try { bootstrapSnapshot(); } catch (bsErr) { debugLog('error', '[AI CM][Claude][error] bootstrap retry: ' + bsErr.message); }
          }, 1500);
        }
        return;
      }
      // v54: чужой чат в теле ответа — игнор целиком (SPA-гонка пассивной ловли)
      if (isStaleSnapshotBody(data, String(when || 'passive'))) return;
      var parsedHist = parseHistoryWithEffects(data);
      traceLog('parse-end (' + when + ') msgs=' + parsedHist.count +
        ' model=' + (parsedHist.modelSlug || '-') + ' attachTokens=' + attachTokens);
      // v37 гард обнуления: пустой разбор (msgs=0) при живом валидном снимке этого
      // же чата НЕ эмитит и НЕ трогает состояние (лочку/bootstrap не трогаем).
      if (!parsedHist.count) {
        if (validEmitCount > 0 && validEmitConvId === currentConvId) {
          traceLog('parse-empty skip (' + when + ') status=' + st + ' bodyLen=' + bodyLen +
            ' — есть валидный снимок msgs=' + validEmitCount);
          return;
        }
        // валидного снимка ещё нет: оставляем bootstrap-таймер жить для дозапроса
        debugLog('log', '[claude-intercept] пустой снимок (' + when + ') status=' + st +
          ' bodyLen=' + bodyLen + ' — ждём bootstrap/повтор');
        return;
      }
      // Валидный снимок получен — отменяем bootstrap-таймер и лочим
      if (bootstrapTimer) { clearTimeout(bootstrapTimer); bootstrapTimer = null; }
      snapshotReceived = true;
      emitSnapshot(parsedHist, when);
      } catch (e) { debugLog('error', '[AI CM][Claude][error] history parse: ' + e.message); }
    }).catch(function (e) {
      debugLog('log', '[claude-intercept] ошибка чтения тела истории: ' + e);
    });
  }

  // ---- «виртуальный F5»: активный GET полного снимка ----
  function activeRefresh(reason?: string): void {
    if (activeDisabled || refreshBusy) return;
    if (!currentConvId) { traceLog('vf5 skip (' + reason + ') — не в чате'); return; } // v37
    // v49: URL снимка — из lastHistoryUrl ТОЛЬКО если его convId совпадает с актуальным;
    // иначе (или если пусто) строим из lastOrgPrefix + текущий convId.
    var refreshSource = 'last';
    var baseUrl = '';
    try {
      var mU = String(lastHistoryUrl || '').match(/\/chat_conversations\/([0-9a-fA-F-]{8,})/);
      var urlConv = mU ? mU[1] : '';
      if (lastHistoryUrl && urlConv === currentConvId) {
        baseUrl = lastHistoryUrl;
      } else if (lastOrgPrefix) {
        // v66: тот же адрес, что у страницы/бутстрапа — ?tree=True одного мало:
        // без rendering_mode=messages снимок приходит другой формы (и может быть меньше базы).
        baseUrl = lastOrgPrefix + currentConvId + '?tree=True&rendering_mode=messages&render_all_tools=true&consistency=eventual';
        lastHistoryUrl = baseUrl;
        refreshSource = 'built';
      } else {
        traceLog('refresh-url skip reason=no-org-prefix');
        if (!loggedActiveStatus) { loggedActiveStatus = true; debugLog('log', '[claude-vf5] активный запрос отложен: нет адреса снимка пока'); }
        return;
      }
    } catch (eBu) { debugLog('log', '[claude-vf5] ошибка построения url: ' + eBu); return; }
    traceLog('refresh-url ' + String(baseUrl).slice(0, 160) + ' source=' + refreshSource);
    var sentConvId = currentConvId;
    refreshBusy = true;
    var sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
    var markedUrl = baseUrl + sep + guardToken + '=1';
    originalFetch(markedUrl, { method: 'GET', credentials: 'include' })
      .then(function (resp) {
        if (!loggedActiveStatus) {
          loggedActiveStatus = true;
          aiCmClaudeLog('[claude-vf5] первый активный запрос: статус ' + (resp ? resp.status : 'none'));
        }
        if (!resp || !resp.ok) {
          // v31: не вечный latch — активный режим отключаем до планового retry
          activeDisabled = true;
          scheduleActiveRetry();
          debugLog('log', '[claude-vf5] не прошёл (статус ' + (resp ? resp.status : 'none') + ') → пассивная ловля, retry через ' + activeRetryDelay / 1000 + 'с');
          return null;
        }
        clearActiveRetry(); // v31: успех — сбрасываем backoff
        aiCmClaudeLog('[claude-vf5] ' + String.fromCodePoint(0x2713) + ' работает (' + reason + ')');
        return resp.json();
      })
      .then(function (data) {
        try {
        if (!data) return;
        if (sentConvId !== currentConvId) {
          debugLog('log', '[claude-intercept] пропущен устаревший vf5 (convId=' + sentConvId + ' != текущий ' + currentConvId + ')');
          return;
        }
        // v54: жёсткая проверка по телу ответа — тело могло оказаться от другого чата
        if (isStaleSnapshotBody(data, 'vf5')) return;
        var parsedVf5 = parseHistoryWithEffects(data); emitSnapshot(parsedVf5, 'виртуальный F5'); settleCheckSnapshot(parsedVf5); // v61: settle-цикл — сверка хвоста снимка
        dirty = false;
        } catch (e) { debugLog('error', '[AI CM][Claude][error] vf5 parse: ' + e.message); }
      })
      .catch(function (err) {
        if (!loggedActiveStatus) { loggedActiveStatus = true; }
        // v31: не вечный latch — активный режим отключаем до планового retry
        activeDisabled = true;
        scheduleActiveRetry();
        debugLog('log', '[claude-vf5] ошибка: ' + err + ' → пассивная ловля, retry через ' + activeRetryDelay / 1000 + 'с');
      })
      .finally(function () { refreshBusy = false; });
  }

  function scheduleActive(reason: string, delay: number): void {
    if (activeDisabled) return;
    dirty = true;
    var schedConvId = currentConvId; // v37: vf5 «после стрима» старого чата — не для нового
    // v36: колбэк таймера вне promise-цепочки — бросок был бы uncaught
    setTimeout(function () {
      if (currentConvId !== schedConvId) { traceLog('vf5 timer skip (' + reason + ') — чат сменился'); return; }
      try { activeRefresh(reason); } catch (e) { debugLog('error', '[AI CM][Claude][error] vf5 timer (' + reason + '): ' + e.message); }
    }, delay);
  }

  // ---- чистый парсинг SSE-стрима (без сайд-эффектов, переиспользуется в тестах) ----
  function parseSSEStream(text: string, url?: string): ClaudeSSEParsed {
    var lines = text.split('\n');
    var model = '';
    var stopDetected = false;
    var textParts = [];
    var rateLimit5h = 0;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('event: ') === 0 || line.indexOf('data: ') !== 0) continue;

      var jsonStr = line.substring(6);
      try {
        var data: ClaudeSSEEvent = JSON.parse(jsonStr);
        if (data.type === 'message_start' && data.message && data.message.model) {
          model = data.message.model;
        }
        if (data.type === 'content_block_delta' && data.delta && typeof data.delta.text === 'string') {
          textParts.push(data.delta.text);
        }
        if (data.type === 'content_block_delta' && data.delta && data.delta.type === 'thinking_delta' && typeof data.delta.thinking === 'string') {
          textParts.push(data.delta.thinking);
        }
        if (data.type === 'content_block_delta' && data.delta && data.delta.type === 'thinking_summary_delta' && data.delta.thinking_summary) {
          textParts.push(data.delta.thinking_summary);
        }
        if (data.type === 'message_limit' && data.message_limit && data.message_limit.windows &&
            data.message_limit.windows['5h'] && typeof data.message_limit.windows['5h'].utilization === 'number') {
          rateLimit5h = data.message_limit.windows['5h'].utilization;
        }
        if (data.type === 'message_stop') {
          stopDetected = true;
        }
      } catch (e) { swallow(e, 'claude:parseSSEStream'); }
    }
    return { model: model, stopDetected: stopDetected, text: textParts.join(''), rateLimit5h: rateLimit5h };
  }

  // ---- обёртка с сайд-эффектами для боевого кода ----
  function parseSSEWithEffects(fullText: string, url?: string): ClaudeSSEParsed {
    var parsed = parseSSEStream(fullText, url);
    if (parsed.model) lastModel = parsed.model;
    return parsed;
  }

  // v39: диагностика upload-кандидатов (поиск реального эндпоинта pasted-текста).
  // Только наблюдение: статус/длину берём из Response.headers, тело НЕ читаем.
  // v40: шумовые эндпоинты тел — не сканируем и не логируем
  var NOISE_URL_RE = /datadoghq|event_logging|\/rum/i;
  // v42: upload-кандидаты — расширенный набор
  var UPLOAD_URL_RE = /upload|file|files|blob|store|attachment|pasted/i;
  // v42: решающая диагностика бинарных тел (Uint8Array/ArrayBuffer/typed array):
  // первые 400 байт → utf-8 с заменой ошибок → печатные пробеги ≥4 через '|', итог ≤150.
  function binaryPreviewLen(body: any): number {
    try { return body && typeof body.byteLength === 'number' ? body.byteLength : -1; } catch (eL) { return -1; }
  }
  // v44-A2: бинарное тело → Uint8Array-вид (или null); realm-безопасно, всё в try/catch
  function asUint8View(body: any): Uint8Array | null {
    try {
      if (typeof Uint8Array !== 'undefined' && body instanceof Uint8Array) return body;
      if (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer) return new Uint8Array(body);
      if (body && body.buffer instanceof ArrayBuffer && typeof body.byteLength === 'number') {
        return new Uint8Array(body.buffer, body.byteOffset || 0, body.byteLength);
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function binaryPreview(body: any): string {
    try {
      var u8 = null;
      if (typeof Uint8Array !== 'undefined' && body instanceof Uint8Array) u8 = body;
      else if (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer) u8 = new Uint8Array(body);
      else if (body && body.buffer instanceof ArrayBuffer && typeof body.byteLength === 'number') {
        u8 = new Uint8Array(body.buffer, body.byteOffset || 0, body.byteLength);
      } else return '';
      var dec = null;
      try { dec = new TextDecoder('utf-8', { fatal: false }); } catch (eD) { return ''; }
      var s = dec.decode(u8.subarray(0, 400));
      var runs = String(s).match(/[\x20-\x7E\u00A0-\uD7FF\uE000-\uFFFD]{4,}/g) || [];
      return runs.join('|').slice(0, 150);
    } catch (e) { return ''; }
  }
  function observeUpload(method: string, url: any, promise: any): void {
    try {
      if (!promise || typeof promise.then !== 'function') return;
      if (!UPLOAD_URL_RE.test(String(url || ''))) return;
      promise.then(function (resp) {
        try {
          var cl = '-';
          try { cl = (resp && resp.headers && resp.headers.get('content-length')) || '-'; } catch (e1) { /* ignore */ }
          traceLog('upload-candidate ' + method + ' ' + String(url).slice(0, 120) +
            ' status=' + (resp ? resp.status : 'none') + ' bodyLen=' + cl);
        } catch (e2) { /* ignore */ }
      }).catch(function () {
        traceLog('upload-candidate ' + method + ' ' + String(url).slice(0, 120) + ' status=error');
      });
    } catch (e) { /* ignore */ }
  }

  // ---- перехват fetch ----
  function makeUrlMatcher(url: any): { full: string; isHistory: boolean; isCompletion: boolean; hasGuard: boolean } {
    try {
      var u = typeof url === 'string' ? url : (url && url.url ? url.url : '');
      return {
        full: u,
        // v36/v52: история = ТОЛЬКО /chat_conversations/<uuid> с концом пути или '?'
        // (composer_notices/title/completion и др. подпути снимком НЕ являются —
        // иначе lastHistoryUrl загрязнялся не-историческим URL).
        isHistory: /\/chat_conversations\/[0-9a-fA-F-]{8,}(\?|$)/.test(u) && u.indexOf('/completion') === -1,
        isCompletion: u.indexOf('/completion') !== -1,
        hasGuard: u.indexOf(guardToken) !== -1
      };
    } catch (e) { return { full: '', isHistory: false, isCompletion: false, hasGuard: false }; }
  }

  window.fetch = function (input: any, init: any) {
    var m = makeUrlMatcher(input);

    // v34: внутренние fetch по path вложений — не события страницы
    try {
      if (m.full && internalFetchUrls[m.full]) {
        // onfreeze: синхронный бросок нативного fetch гасится в fetchGuarded
        return fetchGuarded(originalFetch, this, [input, init]);
      }
    } catch (e) { /* ignore */ }

    // v34-C: тела POST на /api/ сканируем на pasted-текст (оригинал не потребляем)
    try { capturePostBody(input, init); } catch (e) { swallow(e, 'claude:fetch-capture-entry'); }

    // Извлекаем orgId из ЛЮБОГО URL, содержащего /api/organizations/
    if (!orgId) {
      try {
        var orgMatch = m.full.match(/\/api\/organizations\/([0-9a-f-]{36})/);
        if (orgMatch) {
          orgId = orgMatch[1];
          debugLog('log', '[claude-intercept] orgId перехвачен из URL: ' + orgId);
        }
      } catch (e) { swallow(e, 'claude:fetch-orgid'); }
    }

    // v36: trace url-match (метод + url≤80) — только при флаг «Подробные логи»
    var _mth = 'GET';
    try { _mth = String((init && init.method) || (input && input.method) || 'GET').toUpperCase(); } catch (e0) { swallow(e0, 'claude:fetch-method'); }
    var isHistory = m.isHistory && !m.hasGuard;
    var isCompletion = m.isCompletion;

    // v40: тело ОТВЕТА читаем ТОЛЬКО для GET/HEAD. Раньше isCompletion/isHistory
    // матчились по URL без метода: POST /chat_conversations/<uuid>/b/completion
    // (text/event-stream) попадал в readLoop через resp.clone() — клонирование
    // стрима ломало чтение SSE страницей → «This response didn't load» + retry.
    // POST/PUT-ответы теперь возвращаются странице НЕТРОНУТЫМИ: без clone(),
    // text(), new Response(), readLoop.
    var canReadStream = (_mth === 'GET' || _mth === 'HEAD');
    if (!canReadStream && (isHistory || isCompletion)) {
      traceLog('intercept-skip ' + _mth + ' ' + String(m.full || '').slice(0, 80) + ' — ответ не читаем (не GET)');
      isHistory = false;
      isCompletion = false;
    }

    if (isHistory || isCompletion) {
      // v42: для POST/PUT клип url до 160 — видеть суффикс эндпоинта (/completion и т.п.)
      var _uClip = (_mth === 'POST' || _mth === 'PUT') ? 160 : 80;
      traceLog('intercept ' + _mth + ' ' + String(m.full || '').slice(0, _uClip));
    }

    if (!isHistory && !isCompletion) {
      // onfreeze: синхронный бросок нативного fetch гасится в fetchGuarded
      var p = fetchGuarded(originalFetch, this, [input, init]);
      observeUpload(_mth, m.full, p); // v39: upload-кандидаты (любой метод/origin)
      if (p && typeof p.catch === 'function') p.catch(function () {});
      return p;
    }

    var sentConvId = currentConvId;

    if (isHistory) {
      try {
        lastHistoryUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      } catch (e) { swallow(e, 'claude:fetch-history-url'); }
      if (lastHistoryUrl.indexOf(guardToken) !== -1) {
        lastHistoryUrl = lastHistoryUrl.replace(/[?&]__aicm_claude__=1/, '').replace(/\?$/, '');
      }
      // v36: здесь больше НИЧЕГО не лочим. Раньше bootstrapTimer снимался и
      // snapshotReceived=true ставился уже на этапе ЗАПРОСА; если ответ затем
      // отбрасывал гард устаревшего convId (SPA: запрос истории уходит до pushState),
      // новый чат оставался без снимка навсегда (бейдж 0.0% до F5), причём обрыв был
      // тихий. Лочка теперь происходит ТОЛЬКО в handleHistoryResponse при успехе.
      // v49: запоминаем org-префикс — из него строится URL снимка для чата из /new.
      try {
        var mOrg = String(lastHistoryUrl).match(/\/api\/organizations\/[0-9a-fA-F-]+\/chat_conversations\//);
        if (mOrg) lastOrgPrefix = mOrg[0];
      } catch (eOrg) { swallow(eOrg, 'claude:fetch-org-prefix'); }
    }

    // onfreeze: синхронный бросок нативного fetch гасится в fetchGuarded
    var fetchPromise = fetchGuarded(originalFetch, this, [input, init]);
    observeUpload(_mth, m.full, fetchPromise); // v39: upload-кандидаты (история/completion тоже наблюдаем)

    // Ветвь A: история (GET, /chat_conversations/)
    if (isHistory) {
      fetchPromise.then(function (resp) {
        try {
          if (!resp || !resp.ok) return;
          handleHistoryResponse(resp, 'пассив', sentConvId);
        } catch (e) { debugLog('error', '[AI CM][Claude][error] fetch-история колбэк: ' + e.message); }
      }).catch(function () {});
    }

    // Ветвь B: стрим (POST, /completion)
    if (isCompletion) {
      fetchPromise.then(function (resp) {
        if (!resp || !resp.ok || !resp.body) return;
        var reader = resp.clone().body.getReader();
        var decoder = new TextDecoder('utf-8');
        var chunks = [];
        function readLoop() {
          reader.read().then(function (result) {
            try {
              if (result.done) {
                var fullText = chunks.join('');
                var parsed: ClaudeSSEParsed | null = null;
                var stopDetected = false;
                try {
                  parsed = parseSSEWithEffects(fullText, m.full);
                  stopDetected = parsed.stopDetected;
                } catch (parseErr) {
                  debugLog('error', '[AI CM][Claude][error] sse parse: ' + parseErr.message);
                }
                if (stopDetected) {
                  scheduleActive('после стрима', 800);
                }
                return;
              }
              chunks.push(decoder.decode(result.value, { stream: true }));
              readLoop();
            } catch (eLoop) { debugLog('error', '[AI CM][Claude][error] sse readLoop: ' + eLoop.message); }
          }).catch(function () {
            scheduleActive('после стрима (err)', 1200);
          });
        }
        readLoop();
      }).catch(function () {});
    }

    if (fetchPromise && typeof fetchPromise.catch === 'function') {
      fetchPromise.catch(function () {});
    }

    return fetchPromise;
  };

  // ---- v34-C/v39: перехват XHR.send — pasted-скан (строка/FormData/URLSearchParams) + диагностика ----
  (function () {
    try {
      var OrigXHR = window.XMLHttpRequest;
      if (!OrigXHR || !OrigXHR.prototype) return;
      var origOpen = OrigXHR.prototype.open;
      var origSend = OrigXHR.prototype.send;
      OrigXHR.prototype.open = function (method, url) {
        try { this.__aicm_method = method; this.__aicm_url = url; } catch (e) { swallow(e, 'claude:xhr-open-hook'); }
        return origOpen.apply(this, arguments);
      };
      OrigXHR.prototype.send = function (bodyValue: any) {
        try {
          var method = String(this.__aicm_method || 'GET').toUpperCase();
          var url = String(this.__aicm_url || '');
          var isApiScan = (method === 'POST' || method === 'PUT') &&
            url.indexOf('/api/') !== -1 && url.indexOf(guardToken) === -1 &&
            !internalFetchUrls[url] && !NOISE_URL_RE.test(url);
          if (isApiScan) {
            var kind = 'other', len = -1, scanText = null, jsonOk = 0;
            if (typeof bodyValue === 'string') {
              kind = 'string'; len = bodyValue.length;
              scanText = (len <= 5 * 1024 * 1024) ? bodyValue : null;
            } else if (bodyValue && typeof FormData !== 'undefined' && bodyValue instanceof FormData) {
              kind = 'formdata';
            } else if (bodyValue && typeof URLSearchParams !== 'undefined' && bodyValue instanceof URLSearchParams) {
              kind = 'urlsp';
              try { scanText = bodyValue.toString(); len = scanText.length; } catch (eU) { swallow(eU, 'claude:xhr-send-urlsp'); }
            }
            if (kind === 'string' && scanText != null) {
              jsonOk = processPostBody(url, scanText);
              if (jsonOk === 1) traceBodyStruct(url, scanText); // v41: структура чат-POST
            }
            else if (kind === 'formdata') {
              var parts = [];
              try { bodyValue.forEach(function (v, k) { if (typeof v === 'string') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v)); }); } catch (e2) { swallow(e2, 'claude:xhr-send-formdata'); }
              jsonOk = processPostBody(url, parts.join('&'));
            }
            var diagX = '';
            if (kind === 'other') {
              var ctorNameX = '';
              try { ctorNameX = Object.prototype.toString.call(bodyValue).replace(/^\[object /, '').replace(/\]$/, '').slice(0, 40); } catch (eC2) { /* ignore */ }
              diagX = ' bodyCtor=' + (ctorNameX || '?') + ' inputIsRequest=0';
              // v42: решающая диагностика бинарных тел
              var prevX = binaryPreview(bodyValue);
              if (prevX) {
                traceLog('body-preview url=' + url.slice(0, 160) +
                  ' len=' + binaryPreviewLen(bodyValue) + ' preview=' + prevX);
              }
            }
            traceLog('body-scan ' + method + ' ' + url.slice(0, 160) +
              ' bodyKind=' + kind + ' len=' + len + ' jsonOk=' + jsonOk + diagX);
          }
          // v39: upload-кандидаты через XHR — статус/длина берём из loadend, тело не трогаем
          if (UPLOAD_URL_RE.test(url)) {
            var xhr = this;
            if (!xhr.__aicm_upl_obs) {
              xhr.__aicm_upl_obs = true;
              xhr.addEventListener('loadend', function () {
                try {
                  var blen = -1;
                  try { blen = (typeof xhr.responseText === 'string') ? xhr.responseText.length : -1; } catch (eR) { /* ignore */ }
                  traceLog('upload-candidate ' + method + ' ' + url.slice(0, 120) +
                    ' status=' + (xhr.status || 'none') + ' bodyLen=' + blen);
                } catch (eL) { /* ignore */ }
              });
            }
          }
        } catch (e) { swallow(e, 'claude:xhr-send'); }
        return origSend.apply(this, arguments);
      };
    } catch (e) { debugLog('error', '[AI CM][Claude][error] xhr wrap: ' + e.message); }
  })();

  // ---- страховка: если стрим прочитан, но stop не поймался ----
  // ESM (Roadmap Ph2): импорт setIntervalVisible статический; фолбэк не нужен.
  var aiCmPoll = setIntervalVisible;
  // (M2) QUALITY_AUDIT: страховочный поллинг только на видимой вкладке —
  // setIntervalVisible не вызывает колбэк при document.visibilityState !== 'visible'.
  aiCmPoll(function () {
    if (dirty && !refreshBusy) {
      // v36: интервал вне promise-цепочки — бросок был бы uncaught
      try { activeRefresh('таймер-страховка'); } catch (e) { debugLog('error', '[AI CM][Claude][error] vf5 страховка: ' + e.message); }
    }
  }, 15000);

  // ---- v61: settle-цикл эмита после отправки completion ----
  // Живой прогон 2026-10-11 (chat claude.ai-1791724274631.log): POST /completion 18:10:11.778 →
  // ОДИН снимок на +2с (msgs=126, последний ход — user) → бейдж 17.1% и тишина до сайтового
  // GET на +47с. UUID будущего ответа приходит в теле ЗАПРОСА
  // (turn_message_uuids.assistant_message_uuid), поэтому снимок повторяем по расписанию, пока
  // последний ход снимка не станет assistant с этим uuid. Тело POST-ОТВЕТА по-прежнему не
  // читается (v40): источник цели — только request-body.
  var SETTLE_DELAYS: number[] = [2000, 5000, 10000, 15000, 30000]; // абс. расписание от POST, ≤5 попыток
  var settle_target_uuid: string = '';
  var settle_attempt: number = 0; // 0 = цикл не активен
  var settle_timer: ReturnType<typeof setTimeout> | null = null;
  var settle_conv_id: string = '';

  function settleShort(s: any): string { return String(s || '-').slice(0, 8); }

  function captureSettleTarget(url: any, rawText: string): void {
    try {
      if (String(url).indexOf('/completion') === -1) return;
      var obj = JSON.parse(rawText);
      var tm = (obj && typeof obj === 'object') ? obj.turn_message_uuids : null;
      settle_target_uuid = (tm && typeof tm.assistant_message_uuid === 'string') ? tm.assistant_message_uuid : '';
      traceLog('settle target=' + settleShort(settle_target_uuid) + ' source=POST /completion');
    } catch (eT) {
      settle_target_uuid = '';
      debugLog('log', '[claude-settle] цель settle не извлечена (тело без turn_message_uuids): ' + eT.message);
    }
  }

  function settleStop(reason?: string): void {
    if (settle_timer) { clearTimeout(settle_timer); settle_timer = null; }
    if (settle_attempt) traceLog('settle stop attempt=' + settle_attempt + ' reason=' + reason);
    settle_attempt = 0;
    settle_conv_id = '';
    dirty = false;
  }

  function settleReset(reason?: string): void {
    if (!settle_timer && settle_attempt < 1) return;
    settleStop(reason);
    traceLog('settle reset (' + reason + ') — таймер отменён, чужой снимок не эмитится');
  }

  function settleCheckSnapshot(parsed: ClaudeParsed): void {
    if (settle_attempt < 1) return; // цикл не активен
    var ids = (parsed && parsed.ids) || [];
    var msgs = (parsed && parsed.messages) || [];
    var lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
    var lastId = ids.length ? String(ids[ids.length - 1]) : '';
    var snapConv = String((parsed && parsed.convId) || '');
    if (settle_conv_id && snapConv !== settle_conv_id) {
      traceLog('settle check skip — чужой снимок (' + settleShort(snapConv) + ' != ' + settleShort(settle_conv_id) + ')');
      return;
    }
    var isAssistant = !!(lastMsg && lastMsg.role === 'assistant');
    // цель из тела POST есть → сверяем uuid хвоста; цели нет (клиент сменил формат) →
    // фолбэк «последний ход снимка assistant» (дефект = последний ход user)
    var settled = isAssistant && (!settle_target_uuid || lastId === settle_target_uuid);
    traceLog('settle check attempt=' + settle_attempt + ' msgs=' + msgs.length +
      ' lastRole=' + (lastMsg ? lastMsg.role : '-') + ' lastId=' + settleShort(lastId) +
      ' target=' + settleShort(settle_target_uuid) + ' settled=' + (settled ? 1 : 0));
    if (settled) settleStop('settled');
  }

  function settleAttemptNow(att: number): void {
    try {
      if (settle_attempt !== att) return; // цикл перезапущен или остановлен
      if (!currentConvId || getConvId() !== settle_conv_id || currentConvId !== settle_conv_id) {
        settleReset('convId-changed');
        return;
      }
      traceLog('settle attempt=' + att + '/' + SETTLE_DELAYS.length + ' at=+' + SETTLE_DELAYS[att - 1] +
        ' target=' + settleShort(settle_target_uuid) + ' convId=' + settleShort(settle_conv_id));
      // v66: как и в post-send гейте — адрес снимка может быть построен из lastOrgPrefix
      // (lastHistoryUrl обнуляется при смене чата, и без этого все попытки settle шли no-url).
      if (refreshBusy || (!lastHistoryUrl && !lastOrgPrefix)) {
        traceLog('settle attempt=' + att + ' refresh=skipped reason=' + (refreshBusy ? 'busy' : 'no-url'));
      } else {
        activeRefresh('settle-' + att);
      }
      settle_attempt = att + 1;
      if (settle_attempt > SETTLE_DELAYS.length) { settleStop('exhausted'); return; } // не зацикливаемся
      var delay = Math.max(0, SETTLE_DELAYS[settle_attempt - 1] - SETTLE_DELAYS[att - 1]);
      var next = settle_attempt;
      settle_timer = setTimeout(function () {
        settle_timer = null;
        settleAttemptNow(next);
      }, delay);
    } catch (eS) { debugLog('error', '[AI CM][Claude][error] settle attempt: ' + eS.message); }
  }

  function settleSchedule(convId?: any): void {
    settleStop('restart');
    settle_conv_id = String(convId || '') || currentConvId;
    settle_attempt = 1;
    traceLog('settle schedule start convId=' + settleShort(settle_conv_id) +
      ' target=' + settleShort(settle_target_uuid) + ' tries=' + SETTLE_DELAYS.length);
    // +2с уже отработал post-send таймер — это и есть первая попытка расписания
    settleAttemptNow(1);
  }

  // ---- bootstrap: активный снимок при старте скрипта ----
  // v36: колбэк таймера обёрнут — бросок был бы uncaught
  bootstrapTimer = setTimeout(function () {
    try { bootstrapSnapshot(); } catch (e) { debugLog('error', '[AI CM][Claude][error] bootstrap timer: ' + e.message); }
  }, 1500);

  aiCmClaudeLog('[claude-intercept] перехватчик Claude установлен (GET истории + SSE completion → vf5 + bootstrap, MAIN world, document_start)');

  // =====================================================================================
  // BUG-09/фаза 4: artifact из tool-блоков Claude.
  // Живая форма (fixture cb5317de…): в chat_messages НЕТ массива artifacts;
  // метаданные лежат в tool_use(Artifact).structured_content и
  // tool_result.display_content (artifact_id/published_artifact_id/title), а
  // исходник — в tool_use(create_file).input.file_text. Собираем их в
  // per-message artifacts[{name,mime,content,turnId}]; дальше секции/билдеры
  // печатают artifacts верхнеуровнево, тело ответа не меняется.
  // Функция объявлена в конце IIFE (hoisted): строки catch-пинов не сдвинуты.
  // =====================================================================================
  function claudeArtifactBaseName(path: any): string {
    var s = String(path == null ? '' : path);
    var parts = s.split(/[\\/]/);
    return parts.length ? String(parts[parts.length - 1] || '') : '';
  }

  function claudeArtifactMime(path: any, explicit?: any): string {
    var mime = String(explicit == null ? '' : explicit).trim();
    if (mime) return mime;
    var p = String(path == null ? '' : path).toLowerCase();
    if (/\.html?$/.test(p)) return 'text/html';
    if (/\.svg$/.test(p)) return 'image/svg+xml';
    if (/\.md$/.test(p)) return 'text/markdown';
    if (/\.css$/.test(p)) return 'text/css';
    if (/\.json$/.test(p)) return 'application/json';
    if (/\.csv$/.test(p)) return 'text/csv';
    if (/\.jsx?$/.test(p)) return 'text/javascript';
    if (/\.tsx?$/.test(p)) return 'text/typescript';
    if (/\.py$/.test(p)) return 'text/x-python';
    return '';
  }

  function claudeArtifactsFromBlocks(blocks: ClaudeBlock[], msg?: ClaudeMessage): ClaudeArtifact[] {
    var list = Array.isArray(blocks) ? blocks : [];
    var metas = [];
    var files = [];

    function asObj(v) { return (v && typeof v === 'object') ? v : null; }

    function addMeta(raw) {
      var o = asObj(raw);
      if (!o) return;
      var id = o.artifact_id || o.published_artifact_id || o.publishedArtifactId || '';
      var title = (typeof o.title === 'string') ? o.title : ((typeof o.name === 'string') ? o.name : '');
      var path = (typeof o.path === 'string') ? o.path : ((typeof o.file_path === 'string') ? o.file_path : '');
      var url = o.published_url || o.open_url || o.url || '';
      if (!id && !title) return;
      metas.push({ id: String(id || ''), title: String(title || ''), path: String(path || ''), url: String(url || '') });
    }

    function scanMeta(value, depth) {
      if (depth > 3 || !value || typeof value !== 'object') return;
      if (Array.isArray(value)) {
        for (var a = 0; a < value.length; a++) scanMeta(value[a], depth + 1);
        return;
      }
      addMeta(value);
      var keys = ['structured_content', 'display_content', 'artifact', 'file'];
      for (var k = 0; k < keys.length; k++) {
        if (value[keys[k]]) scanMeta(value[keys[k]], depth + 1);
      }
    }

    function addFile(raw) {
      var o = asObj(raw);
      if (!o) return;
      var content = (typeof o.file_text === 'string') ? o.file_text
        : ((typeof o.content === 'string') ? o.content : '');
      if (!content) return;
      files.push({
        path: String(o.path || o.file_path || o.filename || o.name || ''),
        mime: String(o.content_type || o.mime || o.mime_type || ''),
        content: content
      });
    }

    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_use') {
        var input = asObj(b.input) || {};
        var name = String(b.name || '');
        if (name === 'create_file' || name === 'create_file_text' || name === 'createFile' || name === 'write_file') addFile(input);
        if (b.structured_content) addMeta(b.structured_content);
        if (input.structured_content) addMeta(input.structured_content);
        if (name === 'Artifact') { addMeta(input); addMeta(b.structured_content); }
      } else if (b.type === 'tool_result') {
        if (b.display_content) scanMeta(b.display_content, 0);
        if (b.structured_content) scanMeta(b.structured_content, 0);
      }
    }

    // Метаданные одного артефакта могут прийти дважды (published_artifact_id в
    // tool_result + artifact_id в Artifact): склеиваем по id и добираем поля.
    var byKey = {};
    var order = [];
    for (var m = 0; m < metas.length; m++) {
      var meta = metas[m];
      var key = meta.id || (meta.title + '|' + meta.path);
      if (!key) continue;
      var cur = byKey[key];
      if (!cur) {
        byKey[key] = meta;
        order.push(key);
      } else {
        if (!cur.title) cur.title = meta.title;
        if (!cur.path) cur.path = meta.path;
        if (!cur.url) cur.url = meta.url;
      }
    }

    var usedFiles = {};
    var out = [];
    for (var oi = 0; oi < order.length; oi++) {
      var item = byKey[order[oi]];
      var file = null;
      var fi;
      if (item.path) {
        for (fi = 0; fi < files.length; fi++) {
          if (!usedFiles[fi] && files[fi].path === item.path) { file = files[fi]; usedFiles[fi] = true; break; }
        }
      }
      if (!file) {
        for (fi = 0; fi < files.length; fi++) {
          if (!usedFiles[fi]) { file = files[fi]; usedFiles[fi] = true; break; }
        }
      }
      var artifactName = item.title || (file ? claudeArtifactBaseName(file.path) : '') || claudeArtifactBaseName(item.path) || item.id;
      if (!artifactName) continue;
      var artifact: ClaudeArtifact = { name: artifactName };
      var mime = claudeArtifactMime(file ? file.path : item.path, file ? file.mime : '');
      if (mime) artifact.mime = mime;
      if (file && file.content) artifact.content = file.content;
      if (msg && msg.uuid) artifact.turnId = String(msg.uuid);
      out.push(artifact);
    }
    // Один артефакт может дать две мета-записи с разными ключами (id + title-only):
    // склеиваем по name+mime+turnId, предпочитая запись с content. Две РАЗНЫЕ
    // записи с непустым разным content не трогаем.
    var merged = [];
    var mergedByKey = {};
    for (var ai = 0; ai < out.length; ai++) {
      var art = out[ai];
      var akey = art.name + '\u0000' + (art.turnId || '');
      var prev = mergedByKey[akey];
      if (!prev) { mergedByKey[akey] = art; merged.push(art); continue; }
      if (!prev.content && art.content) {
        prev.content = art.content;
        if (!prev.mime && art.mime) prev.mime = art.mime;
      } else if (prev.content && art.content && prev.content !== art.content) merged.push(art);
    }
    return merged;
  }
})();

// Гейт MAIN-диагностики: под aiCmDebug/«Подробными логами»
// делает печать aiCmPageLog (utils/debug.js приходит первым в js[]); в песочницах
// тестов без него — прежний console.log. Своих catch нет: aiCmPageLog не бросает.
function aiCmClaudeLog(...args: unknown[]): void {
  if (typeof aiCmPageLog === 'function') aiCmPageLog(...args);
  else console.log(...args);
}
