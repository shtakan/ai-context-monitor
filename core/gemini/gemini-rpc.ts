// =============================================================================
// core/gemini/gemini-rpc.ts — v2.0 (Phase 3 step 5).
// RPC-СЛОЙ GEMINI: опознание ingest/stream-запросов batchexecute и метаданные НАШИХ
// RPC-запросов к истории (заголовки, at, _reqid, тело hNvQHb).
//
// Кластер вынесен из core/gemini/gemini-intercept.js. Раньше обе части жили в ОДНОМ IIFE,
// поэтому кластер обращался к состоянию ядра по именам. Теперь у модуля свой IIFE,
// и состояние ядра приходит через __bind(deps) — инжектируемые имена доступны как D.<имя>.
//
// Живое состояние ядра (activeSeq / lastAtEncoded / lastBaseUrl / lastHeaders / lastReqId)
// отдаётся НЕ копией значения, а геттерами/сеттерами: модуль и ядро читают и пишут ОДНИ И ТЕ
// ЖЕ переменные IIFE, потому что эти переменные читает не только кластер — проба полноты и
// watchdog пагинации сохраняют и восстанавливают их, а activeRefresh сравнивает seq.
//
// Тела функций перенесены без изменения логики и отступов; переписаны только ссылки
// на инжектируемые имена (D.<имя>) и ничего больше. Имена, сигнатуры и порядок
// вызовов сохранены. Оркестрация пагинации (paginateLoop, runCompletenessProbe,
// activeRefresh, watchdog) и тег запроса (captureReqTag/isStaleReqTag) осознанно
// ОСТАЛИСЬ в core/gemini/gemini-intercept.js: это разные темы, и состояние у них общее с ядром.
//
// Порядок подключения (core/background.js, registerSafe для перехватчика Gemini,
// document_start, world MAIN): utils/debug.ts -> utils-парсеры -> hidden-scroll ->
// diag -> ЭТОТ ФАЙЛ -> core/gemini/gemini-intercept.js. Экспорт: window.AiCmGeminiRpc + module.exports.
// =============================================================================

(function () {
  if (typeof window !== 'undefined' && window.AiCmGeminiRpc) return;

  // Зависимости ядра. Заполняется один раз через __bind(...) из core/gemini/gemini-intercept.js.
  var D: any = null;
  function __bind(d: any): void { D = d; }

  // ---- v52: stream-ingest (I4z33b = ход пользователя, Bsxleb = ход модели; ветка ДО isIngestRpc) ----
  // batchexecute-запросы генерации не проходят isIngestRpc. Walker'ы — в utils/gemini-intercept-logic.js
  // (extractStreamUserTurn / extractStreamModelTurn). Дедуп — через turnsMap внутри существующего ingest;
  // курсор пагинации, loader и основной пайплайн (src=passive/vf5/pag) НЕ трогаем.
  var STREAM_USER_RPCIDS: Record<string, number> = { I4z33b: 1, aPya6c: 1 };
  var STREAM_MODEL_RPCIDS: Record<string, number> = { Bsxleb: 1, TUa2Cd: 1 };

  function isBatchexecuteRpc(url: string | null | undefined): boolean {
    return !!url && url.indexOf('batchexecute') !== -1;
  }

  function isHistoryRpc(url: string | null | undefined): boolean {
    return isBatchexecuteRpc(url) && url.indexOf('hNvQHb') !== -1;
  }

  // v50: инкрементальный фид текущего чата. В открытом чате новый ход (user+ответ) приходит
  // batchexecute-запросом БЕЗ маркера hNvQHb в URL (источник — source-path .../app/<convId>),
  // поэтому isHistoryRpc() его не ловил → новые ходы не попадали в turnsMap (бейдж заморожен).
  // Здесь ловим такой фид для перехватчика инжеста, но НЕ трогаем rememberSiteMeta (база лоадера
  // строится по-прежнему только из hNvQHb-истории) и не сбрасываем wasFull-мердж по id.
  function isConversationFeedRpc(url: string | null | undefined): boolean {
    if (!url || url.indexOf('batchexecute') === -1) return false;
    if (url.indexOf('hNvQHb') !== -1) return false; // история уже обрабатывается isHistoryRpc
    var u = url;
    try { u = decodeURIComponent(url); } catch (e) { /* ignore */ }
    return u.indexOf('/app/') !== -1;
  }

  // объединяющий предикат для инжеста новых ходов (история + инкрементальный фид текущего чата)
  function isIngestRpc(url: string | null | undefined): boolean {
    return isHistoryRpc(url) || isConversationFeedRpc(url);
  }

  function extractRpcIdsFromUrl(url: string | null | undefined): string {
    try {
      var m = url.match(/[?&]rpcids=([^&]+)/);
      if (m) {
        try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  function streamRpcidOf(url: string | null | undefined): string {
    var ids = extractRpcIdsFromUrl(url);
    if (!ids) return '';
    var parts = ids.split(',');
    for (var i = 0; i < parts.length; i++) {
      var p = String(parts[i]).trim();
      if (STREAM_USER_RPCIDS[p] || STREAM_MODEL_RPCIDS[p]) return p;
    }
    return '';
  }

  function isStreamIngestRpc(url: string | null | undefined): boolean { return !!streamRpcidOf(url); }

  function streamGetLogic(): any {
    try {
      if (typeof window !== 'undefined' && window.GeminiInterceptLogic && window.GeminiInterceptLogic.extractStreamUserTurn) return window.GeminiInterceptLogic;
      if (typeof self !== 'undefined' && self.GeminiInterceptLogic && self.GeminiInterceptLogic.extractStreamUserTurn) return self.GeminiInterceptLogic;
    } catch (e) { /* ignore */ }
    return null;
  }

  function provisionalStreamIngest(raw: any, rpcid: string): number {
    try {
      if (!STREAM_USER_RPCIDS[rpcid] && !STREAM_MODEL_RPCIDS[rpcid]) return 0;
      var P = streamGetLogic();
      if (!P) return 0;
      var t = null;
      if (STREAM_USER_RPCIDS[rpcid]) t = P.extractStreamUserTurn(raw);
      else t = P.extractStreamModelTurn(raw);
      if (!t || !t.id || !t.text) return 0;
      debugLog('log', '[AI CM][stream-ingest] rpcid=' + rpcid + ' role=' + t.role + ' id=' + t.id + ' textLen=' + t.text.length);
      var netRole = (t.role === 'me' || t.role === 'user') ? 'user' : 'assistant';
      return D.ingest('', {
        turns: [{
          id: String(t.id) + '_' + netRole,
          text: t.text,
          modelName: '',
          ts: Date.now(),
          role: netRole,
          turnId: t.turnId || null,
          r1: null
        }],
        srcOverride: 'stream',
        preservePagination: true,
        emitOnlyIfAdded: true
      });
    } catch (e) { return 0; }
  }

  function captureHeadersFromInit(input: any, init: any): Record<string, string> {
    var h: Record<string, string> = {};
    try {
      if (typeof Request !== 'undefined' && input instanceof Request && input.headers && typeof input.headers.forEach === 'function') {
        input.headers.forEach(function (v, k) { h[k] = v; });
      }
    } catch (e) { /* ignore */ }
    try {
      if (init && init.headers) {
        var hh = init.headers;
        if (hh && typeof hh.forEach === 'function') { hh.forEach(function (v, k) { h[k] = v; }); }
        else if (Array.isArray(hh)) { for (var i = 0; i < hh.length; i++) if (hh[i] && hh[i][0]) h[hh[i][0]] = hh[i][1]; }
        else if (typeof hh === 'object') { for (var k in hh) h[k] = hh[k]; }
      }
    } catch (e) { /* ignore */ }
    return h;
  }

  function parseAtFromBody(bodyStr: unknown): string {
    if (typeof bodyStr !== 'string') return '';
    var m = bodyStr.match(/(?:^|&)at=([^&]*)/);
    return m ? m[1] : '';
  }

  function parseReqIdFromUrl(url: string): number {
    var m = url.match(/[?&]_reqid=(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  /** Строка из window.WIZ_global_data (MAIN-мир Gemini): at/bl/f.sid для активного RPC. */
  function wizStr(field: string): string {
    try {
      var w = (typeof window !== 'undefined') ? window.WIZ_global_data : null;
      return (w && typeof w[field] === 'string') ? w[field] : '';
    } catch (e) { return ''; }
  }

  // v20: извлечение convId из тела batchexecute POST-запроса.
  // Структура (см. buildActiveBodyWith): f.req=<encoded> → decode → JSON → outer-массив,
  // где outer[0][0] = ['hNvQHb', <inner-СТРОКА>, null, 'generic']; inner-строка =
  // JSON.stringify(slots), где slots[0] = 'c_<convId>'. Двойной JSON.parse с try/catch.
  function convIdFromBody(bodyStr: unknown): string {
    try {
      if (typeof bodyStr !== 'string') return '';
      // извлекаем значение f.req=...&at=...
      var m = bodyStr.match(/(?:^|&)f\.req=([^&]*)/);
      if (!m) return '';
      var decoded = decodeURIComponent(m[1]);
      var outer = JSON.parse(decoded);
      var innerStr = outer[0][0][1];  // вторая ячейка в ['hNvQHb', innerStr, null, 'generic']
      var slots = JSON.parse(innerStr);
      var raw = slots[0];
      // slots[0] имеет вид 'c_<convId>' — отрезаем префикс 'c_'
      if (typeof raw === 'string' && raw.indexOf('c_') === 0) return raw.slice(2);
      return '';
    } catch (e) { return ''; }
  }

  // v72diag: курсор из ТЕЛА запроса hNvQHb (slots[2] после двойного JSON.parse) —
  // так выглядит курсор самого UI при ручном скролле. Только лог, состояние не трогаем.
  function diagCursorFromBody(bodyStr: unknown): void {
    try {
      if (typeof bodyStr !== 'string' || !bodyStr) return;
      var params = new URLSearchParams(bodyStr);
      var freq = params.get('f.req');
      if (!freq) return;
      var diagOuter = JSON.parse(freq);
      var diagInner = diagOuter[0][0][1];
      if (typeof diagInner !== 'string') return;
      var diagSlots = JSON.parse(diagInner);
      var diagCur = diagSlots[2];
      if (typeof diagCur === 'string' && diagCur.length) {
        debugLog('log', '[AI CM][cursor-diag] req-cursor len=' + diagCur.length +
          ' head=' + JSON.stringify(diagCur.slice(0, 12)) +
          ' tail=' + JSON.stringify(diagCur.slice(-12)) +
          ' b64=' + (/^[A-Za-z0-9+/=]+$/.test(diagCur) ? 'yes' : 'no') +
          ' convId=' + (D.getConvId() || '(none)'));
      }
    } catch (e) { /* ignore */ }
  }

  // v72diag: кандидат курсора из rest оборвавшего шага (base64, len>=40, вне turns)
  function shadowCursorFromRest(outer: any): string | null {
    try {
      if (!Array.isArray(outer) || !Array.isArray(outer[0])) return null;
      var shRest = outer[0].slice(3);
      var found: string | null = null;
      (function walk(n: any) {
        if (found) return;
        if (typeof n === 'string') {
          if (n.length >= 40 && /^[A-Za-z0-9+/=]+$/.test(n)) found = n;
          return;
        }
        if (Array.isArray(n)) for (var i = 0; i < n.length; i++) walk(n[i]);
      })(shRest);
      return found;
    } catch (e) { return null; }
  }

  // v2.0.20: слаг модели Gemini из тела сетевого запроса/ответа (batchexecute, SSE-кадры).
  // Извлечение ЧИСТОЕ (без побочных эффектов): куда писать слаг, решает вызывающий — ядро
  // (core/gemini/gemini-intercept.js:captureModelSlugFromBody) кладёт его в detectedModelSlug.
  // До этого модель приходила только из DOM («Flash»/«Pro» без номера версии) и из истории;
  // точный сетевой слаг (gemini-3.5-flash-lite) на этих путях терялся.
  // Семейства: flash / pro / ultra, вариант -lite (gemini-3.5-flash-lite).
  // v2.0.21: в одном теле слаг-ов обычно НЕСКОЛЬКО — в ответе перечислен массив моделей,
  // например ['gemini-3-flash', 'gemini-3.6-flash', 'gemini-2.5-flash-lite'], где первым
  // идёт не текущая модель, а запасная. Поэтому берём самую свежую: 1) старше версия
  // (посегментно — у значения бывает больше одной точки: 3.10 > 3.9, а не parseFloat);
  // 2) при равной версии — семейство pro > ultra > flash; 3) внутри семейства — вариант
  // без -lite; 4) иначе первое вхождение (выбор стабилен и не зависит от порядка кода).
  // v2.0.33: слаг модели НЕ матчится внутри большего слова/имени файла. Раньше
  // «-gemini-3.1-Pro-2026» (имя автоэкспорта в тексте чата) отдавал gemini-3.1-pro,
  // и бейдж в режиме «Авто» залипал на этой модели — петля «имя файла → сеть → модель».
  // (?<![\w-]) и (?![\w-]) отсекают слаг с дефисом/словом по краям, а версия состоит
  // только из цифр и точек (\d+(?:\.\d+)*), поэтому дефисные даты/имена файлов не проходят.
  var MODEL_SLUG_RE = /(?<![\w-])(gemini-\d+(?:\.\d+)*-(?:flash|pro|ultra)(?:-lite)?)(?![\w-])/gi;
  var MODEL_FAMILY_RANK: Record<string, number> = { pro: 3, ultra: 2, flash: 1 };

  function modelVersionParts(slug: string): number[] {
    var m = /^gemini-([\d.]+)-/.exec(slug);
    if (!m) return [0];
    var raw = m[1].split('.');
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var n = parseInt(raw[i], 10);
      out.push(isNaN(n) ? 0 : n);
    }
    return out;
  }

  function compareModelVersions(a: number[], b: number[]): number {
    var len = a.length > b.length ? a.length : b.length;
    for (var i = 0; i < len; i++) {
      var d = (i < a.length ? a[i] : 0) - (i < b.length ? b[i] : 0);
      if (d) return d;
    }
    return 0;
  }

  // pro=3, ultra=2, flash=1; вариант без -lite всегда важнее lite того же семейства.
  function modelSlugRank(slug: string): number {
    var fam = /^gemini-[\d.]+-(flash|pro|ultra)/.exec(slug);
    var rank = (fam && MODEL_FAMILY_RANK[fam[1]]) || 0;
    return rank * 2 + (/-lite$/.test(slug) ? 0 : 1);
  }

  function captureModelSlugFromBody(str: unknown): string {
    if (typeof str !== 'string' || !str) return '';
    // match с /g отдаёт ВСЕ слаг-и и не оставляет state в lastIndex (exec в цикле — оставил бы)
    var all = str.match(MODEL_SLUG_RE);
    if (!all || !all.length) return '';
    var best = all[0].toLowerCase();
    var bestVer = modelVersionParts(best);
    var bestRank = modelSlugRank(best);
    for (var i = 1; i < all.length; i++) {
      var slug = all[i].toLowerCase();
      var ver = modelVersionParts(slug);
      var rank = modelSlugRank(slug);
      var cmp = compareModelVersions(ver, bestVer);
      if (cmp > 0 || (cmp === 0 && rank > bestRank)) {
        best = slug;
        bestVer = ver;
        bestRank = rank;
      }
    }
    return best;
  }

  function buildWizBaseUrl(convId: string): string {
    try {
      var origin = (typeof location !== 'undefined' && location.origin) ? location.origin : 'https://gemini.google.com';
      var path = (typeof location !== 'undefined' && location.pathname) ? location.pathname : ('/u/1/app/' + convId);
      var bl = wizStr('cfb2h');
      var sid = wizStr('FdrFJe');
      var hl = 'en';
      try { hl = String(document.documentElement.lang || navigator.language || 'en').split('-')[0] || 'en'; } catch (eHl) { hl = 'en'; }
      var u = origin + '/_/BardChatUi/data/batchexecute?rpcids=hNvQHb&source-path=' + encodeURIComponent(path);
      if (bl) u += '&bl=' + encodeURIComponent(bl);
      if (sid) u += '&f.sid=' + encodeURIComponent(sid);
      u += '&hl=' + encodeURIComponent(hl) + '&rt=c';
      return u;
    } catch (eWizUrl) { return ''; }
  }

  /**
   * Перед активным hNvQHb: добрать at/headers/url из WIZ_global_data, если в новом чате
   * ещё не было ни одного hNvQHb-запроса. at = SNlM0e, bl = cfb2h, f.sid = FdrFJe.
   */
  function ensureActiveMeta(): boolean {
    try {
      if (!D) return false;
      var cid = (typeof D.getConvId === 'function') ? (D.getConvId() || '') : '';
      if (!D.lastAtEncoded) D.lastAtEncoded = wizStr('SNlM0e');
      // Обязательный минимум подтверждён разведкой: form-urlencoded + x-same-domain.
      var hOk = { ct: false, sd: false };
      for (var hk in D.lastHeaders) {
        var hl = String(hk).toLowerCase();
        if (hl === 'content-type') hOk.ct = true;
        else if (hl === 'x-same-domain') hOk.sd = true;
      }
      if (!hOk.ct || !hOk.sd) {
        var hf: Record<string, any> = {};
        for (var fk in D.lastHeaders) hf[fk] = D.lastHeaders[fk];
        if (!hOk.ct) hf['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
        if (!hOk.sd) hf['x-same-domain'] = '1';
        D.lastHeaders = hf;
      }
      if (!D.lastBaseUrl && cid) D.lastBaseUrl = buildWizBaseUrl(cid);
      return !!(D.lastAtEncoded && D.lastBaseUrl && D.lastHeaders);
    } catch (eEnsure) { return false; }
  }

  function rememberSiteMeta(url: string, headers: Record<string, string> | null | undefined, bodyStr: unknown): void {
    // Шаблон активного RPC запоминаем с ЛЮБОГО batchexecute, а не только hNvQHb:
    // в новом чате history-RPC ещё нет, но at/headers/base нужны уже после первого ответа.
    if (!isBatchexecuteRpc(url)) return;
    if (isHistoryRpc(url)) diagCursorFromBody(bodyStr); // v72diag: курсор тела запроса (только лог)
    if (headers) {
      var keys = Object.keys(headers);
      if (keys.length) {
        // Не теряем заголовки истории при более бедном наборе у соседнего RPC.
        var merged: Record<string, string> = {};
        for (var mk in D.lastHeaders) merged[mk] = D.lastHeaders[mk];
        for (var i = 0; i < keys.length; i++) merged[keys[i]] = headers[keys[i]];
        D.lastHeaders = merged;
      }
    }
    var at = parseAtFromBody(bodyStr);
    if (at) D.lastAtEncoded = at;
    // Предпочитаем настоящий history-URL; иначе любой batchexecute (buildActiveUrl заменит rpcids).
    if (!D.lastBaseUrl || isHistoryRpc(url)) D.lastBaseUrl = url;
    var rid = parseReqIdFromUrl(url);
    if (rid) D.lastReqId = rid;
  }

  function buildActiveBodyWith(token: any): string {
    var convId = D.getConvId();
    var at = D.lastAtEncoded || wizStr('SNlM0e');
    if (!convId || !at) return '';
    var slots = ['c_' + convId, 10, token, 1, [0], [4], null, 1];
    var inner = JSON.stringify(slots);
    var outer = [[['hNvQHb', inner, null, 'generic']]];
    return 'f.req=' + encodeURIComponent(JSON.stringify(outer)) + '&at=' + at + '&';
  }

  function buildActiveBody(): string { return buildActiveBodyWith(null); }

  function buildActiveUrl(): string {
    D.activeSeq++;
    // lastBaseUrl может быть любым batchexecute нового чата — для снимка нужен hNvQHb.
    var base = D.lastBaseUrl;
    if (!base) return '';
    if (/[?&]rpcids=/.test(base)) base = base.replace(/([?&])rpcids=[^&]*/, '$1rpcids=hNvQHb');
    else base += (base.indexOf('?') === -1 ? '?' : '&') + 'rpcids=hNvQHb';
    // source-path несёт chat-path: после ответа новый чат уже /app/<convId>, а шаблон
    // мог быть снят с запроса до смены URL.
    try {
      var path = (typeof location !== 'undefined' && location.pathname) ? location.pathname : '';
      if (path) {
        var encPath = encodeURIComponent(path);
        if (/[?&]source-path=/.test(base)) base = base.replace(/([?&])source-path=[^&]*/, '$1source-path=' + encPath);
        else base += (base.indexOf('?') === -1 ? '?' : '&') + 'source-path=' + encPath;
      }
    } catch (ePath) { /* ignore */ }
    var next = (D.lastReqId || 1000000) + D.activeSeq * 7;
    if (/_reqid=\d+/.test(base)) return base.replace(/_reqid=\d+/, '_reqid=' + next);
    return base + (base.indexOf('?') === -1 ? '?' : '&') + '_reqid=' + next;
  }

  // ---- экспорт (UMD-паттерн: браузер + Node для тестов) ----
  var Api = {
    __bind: __bind,
    isBatchexecuteRpc: isBatchexecuteRpc,
    isHistoryRpc: isHistoryRpc,
    isConversationFeedRpc: isConversationFeedRpc,
    isIngestRpc: isIngestRpc,
    extractRpcIdsFromUrl: extractRpcIdsFromUrl,
    streamRpcidOf: streamRpcidOf,
    isStreamIngestRpc: isStreamIngestRpc,
    streamGetLogic: streamGetLogic,
    provisionalStreamIngest: provisionalStreamIngest,
    captureHeadersFromInit: captureHeadersFromInit,
    parseAtFromBody: parseAtFromBody,
    parseReqIdFromUrl: parseReqIdFromUrl,
    convIdFromBody: convIdFromBody,
    diagCursorFromBody: diagCursorFromBody,
    shadowCursorFromRest: shadowCursorFromRest,
    captureModelSlugFromBody: captureModelSlugFromBody,
    rememberSiteMeta: rememberSiteMeta,
    ensureActiveMeta: ensureActiveMeta,
    buildActiveBodyWith: buildActiveBodyWith,
    buildActiveBody: buildActiveBody,
    buildActiveUrl: buildActiveUrl,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Api;
  if (typeof window !== 'undefined') window.AiCmGeminiRpc = Api;
})();
