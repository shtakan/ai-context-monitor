// core/google-search/intercept.js
// Перехватчик Google Search AI (udm=50) в MAIN world.
// Регистрируется через background.js.
//
// v6: поддержка folwr (полная история) + folif (realtime), модель из сети,
//     фолбэк вопросов из TgQPHd, полные ответы через compareDocumentPosition.
// v7: единый источник правды — window.parseGoogleFolwrOpen. detail.text и
//     detail.messages строятся из одних данных (parser.messages), поэтому таблицы
//     и подзаголовки попадают и в расчёт, и в экспорт одинаково.
// v8: кэш полных снимков по threadId (Map ≤ 10 записей) + опрос DOM раз в 1000мс.
//     При SPA-возврате на уже посещённый тред сайт отдаёт его из памяти без сетевого
//     folwr — перехватчик эмитит кэшированный снимок по threadId, а content.js
//     по смене threadId сначала сбрасывает состояние виджета.
// v1.27 (O-31): сетевая база СЕГМЕНТИРОВАНА по разговору (threadId). Смена треда
//     сбрасывает накопитель, ответ чужого треда не дописывается в активную базу
//     (см. activateThread/absorbForeignSnapshot).

// ESM (Roadmap Ph2): setIntervalVisible втягивается сборкой в MAIN-бандл перехватчика.
import { setIntervalVisible, fetchGuarded } from '../../utils/intercept-common.ts';
// P2-3: имена cross-world событий — из общего каталога.
import { AI_CM_EVENTS } from '../../utils/events.ts';
(function () {
  if (window.__aiCmGoogleSearchInterceptInstalled) return;
  window.__aiCmGoogleSearchInterceptInstalled = true;

  // v31: флаг «Подробные логи» транслируется из content.js (ISOLATED) через CustomEvent
  try { window.addEventListener(AI_CM_EVENTS.debugLogs, function (ev: any) { __aiCmSetDebugLogs(!!(ev && ev.detail)); }); } catch (e) { /* ignore */ }

  var MAX_CACHE_ENTRIES: number = 10;

  // ---- хранилище ----
  var seenKeys: Record<string, boolean> = {};
  var detectedModelSlug: string | null = null;
  var lastFullTurns: GsaTurn[] = [];       // turns последнего активного снимка
  var lastFullMessages: GsaMessage[] = [];    // messages последнего активного снимка
  var lastFullSnapshot: GsaDetail | null = null;  // detail последнего активного снимка
  var currentThreadId: string = '';     // threadId активного треда (по DOM)
  var emittedThreadId: string = '';     // threadId, на котором зафиксирована база
  var baseThreadId: string = '';        // v1.27 (O-31): разговор, которому принадлежит активная база
  var lastFolwrOpenUrl: string = '';    // полный URL последнего GET /async/folwr (шаблон для активной загрузки)
  var activeFolwrBusy: boolean = false;  // защита от параллельной активной загрузки
  // v1.5.2: сериализация активных folwr и дедуп пассивных по ключу threadId|authuser.
  var activeFolwrInFlight: Record<string, boolean> = {}; // ключ -> true, пока активная загрузка этого threadId|authuser в полёте
  var lastPassiveFolwrTs: Record<string, number> = {};  // ключ -> ts последнего пассивного folwr (для защиты от гонки <3с)
  var lastFolwrSig: string = '';        // сигнатура последнего напечатанного folwr-open (антиспам)

  // v1.24: circuit-breaker антилимита Google (429 + редирект /sorry/index).
  // До sorryCooldownUntil собственные запросы расширения (досбор по курсору,
  // рефетч folwr) отключены; пассивный перехват и EMIT/DRAW работают как раньше.
  var SORRY_COOLDOWN_MS: number = 10 * 60 * 1000;
  var FOLWR_PAGE_DELAY_MS: number = 400; // вежливость досбора: пауза между страничными запросами
  var FOLWR_MAX_PAGES: number = 12;      // не более 12 страниц за одно открытие
  // Петля GSA (наблюдения владельца, вердикт High): капы FOLWR_MAX_PAGES/FOLWR_PROBE_MAX_STEPS
  // ограничивали ОДИН прогон, а не тред и не время, а тело folwr на 1.36–1.97 МБ приходило
  // каденсом 400 мс = FOLWR_PAGE_DELAY_MS. Два порога ниже — границы прогонов НА ТРЕД:
  //   FOLWR_RUN_MIN_COOLDOWN_MS — «один прогон на тред за окно» (безусловный барьер);
  //   FOLWR_NO_GAIN_COOLDOWN_MS — тот же тред ПОСЛЕ прогона без прироста базы: cooldown
  //   держится дольше, снимается досрочно только РЕАЛЬНЫМ приростом (markFolwrRunGain).
  var FOLWR_RUN_MIN_COOLDOWN_MS: number = 2000;
  var FOLWR_NO_GAIN_COOLDOWN_MS: number = 30000;
  var sorryCooldownUntil: number = 0;    // timestamp, до которого свои запросы запрещены

  function ownRequestsAllowed() {
    return Date.now() > sorryCooldownUntil;
  }

  function triggerSorryCooldown() {
    var wasActive = Date.now() <= sorryCooldownUntil;
    sorryCooldownUntil = Date.now() + SORRY_COOLDOWN_MS;
    if (!wasActive) {
      aiCmGsaLog('[ai-cm-google-search] 429/sorry → cooldown 10min: свои запросы отключены');
    }
  }

  // Детект антилимита на любом перехваченном ответе: status 429 или итоговый URL /sorry/.
  function isSorryResponse(status, finalUrl) {
    try {
      if (status === 429) return true;
      return String(finalUrl || '').indexOf('/sorry/') !== -1;
    } catch (e) { return false; }
  }

  // кэш полных снимков по threadId (порядок вставки сохраняем для вытеснения)
  var threadCache: Map<string, GsaCacheEntry> = new Map(); // threadId -> { turns, messages, snapshot }

  function cacheSet(threadId: string, entry: GsaCacheEntry): void {
    if (!threadId) return;
    if (threadCache.has(threadId)) {
      threadCache.delete(threadId);
    }
    threadCache.set(threadId, entry);
    // вытесняем старейшие сверх лимита
    while (threadCache.size > MAX_CACHE_ENTRIES) {
      var oldestKey = threadCache.keys().next().value;
      threadCache.delete(oldestKey);
    }
  }

  // ---- диагностика ----
  function isDiagTarget(rawUrl) {
    if (!rawUrl) return false;
    try {
      var u = new URL(rawUrl, location.href);
      var host = u.hostname.toLowerCase();
      if (host !== 'google.com' && host !== 'www.google.com') return false;
      var s = u.href;
      if (s.indexOf('.js') !== -1) return false;
      if (s.indexOf('.css') !== -1) return false;
      if (s.indexOf('.png') !== -1) return false;
      if (s.indexOf('.svg') !== -1) return false;
      if (s.indexOf('.woff') !== -1) return false;
      if (s.indexOf('gstatic') !== -1) return false;
      if (s.indexOf('googleapis') !== -1) return false;
      if (s.indexOf('_next/static') !== -1) return false;
      return true;
    } catch (e) { return false; }
  }

  function diagPreview(txt) {
    if (!txt) return '';
    if (txt.indexOf(")]}'") === 0) {
      var rest = txt.slice(4).replace(/^\s+/, '');
      var idx = -1;
      for (var i = 0; i < rest.length; i++) {
        if (rest[i] === '{' || rest[i] === '[') { idx = i; break; }
      }
      if (idx >= 0) rest = rest.slice(idx);
      return rest.slice(0, 300);
    }
    return txt.slice(0, 300);
  }

  // v1.17: короткое превью тела для строки лога (схлопываем переводы строк).
  function rawSnippet(txt, limit) {
    var n = (typeof limit === 'number' && limit > 0) ? limit : 120;
    if (!txt) return '';
    var s = String(txt).replace(/\s+/g, ' ').trim();
    return s.length > n ? (s.slice(0, n) + '…') : s;
  }

  // ---- O-27/O-32 (ДИАГНОСТИКА, только измерение): точки записи базы и сброса состояния ----
  // Гейт — aiCmDebug: sessionStorage 'aiCmDebug' === '1' или чекбокс «Подробные логи»
  // (utils/debug.ts: aiCmDiagOn/aiCmDiagLine/aiCmDiagDocKind, тот же MAIN-мир).
  // Функции только ЧИТАЮТ turns/счётчики/threadId и печатают строку: база, эмит,
  // baseComplete и байты экспорта не меняются. В срез-песочницах тестов этих хелперов
  // нет — вызовы в пиннутых функциях защищены typeof-гардом.
  function gsaDiagTurnsShape(turns) {
    var n = 0, empty = 0, userLen = 0, asstLen = 0, maxLen = 0;
    try {
      n = (turns && turns.length) ? turns.length : 0;
      for (var i = 0; i < n; i++) {
        var t = turns[i] || {};
        var u = (t.userText == null) ? '' : String(t.userText).trim();
        var a = (t.assistantText == null) ? '' : String(t.assistantText).trim();
        if (!u && !a) empty++;
        userLen += u.length;
        asstLen += a.length;
        if (u.length > maxLen) maxLen = u.length;
        if (a.length > maxLen) maxLen = a.length;
      }
    } catch (eShape) { /* ignore */ }
    return 'turns=' + n + ' empty=' + empty + ' userLen=' + userLen +
      ' asstLen=' + asstLen + ' maxLen=' + maxLen;
  }

  // Строка о попытке записи базы: путь (open/чанк/pagination/XHR/probe), форма хода,
  // результат валидации (isUsableTurn/hasUsableTurns), активный и DOM threadId.
  function gsaDiagBaseWrite(path, turns, verdict, tid, extra) {
    try {
      if (typeof aiCmDiagOn !== 'function' || !aiCmDiagOn()) return false;
      if (typeof aiCmDiagLine !== 'function') return false;
      var f = {
        path: path,
        verdict: verdict,
        tid: tid || '(пусто)',
        doc: (typeof aiCmDiagDocKind === 'function') ? aiCmDiagDocKind() : 'unknown',
        shape: gsaDiagTurnsShape(turns),
        activeTid: baseThreadId || '',
        domTid: readDomThreadId() || '',
        baseTurns: lastFullTurns.length
      };
      if (extra) {
        for (var k in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, k)) f[k] = extra[k];
        }
      }
      return aiCmDiagLine('gsa-base-write', f);
    } catch (eDiagWrite) { return false; }
  }

  // Строка о сбросе/несбросе состояния: тип документа (captcha/чат/поиск) и причина.
  function gsaDiagState(point, verdict, reason, extra) {
    try {
      if (typeof aiCmDiagOn !== 'function' || !aiCmDiagOn()) return false;
      if (typeof aiCmDiagLine !== 'function') return false;
      var f = {
        point: point,
        verdict: verdict,
        reason: reason,
        doc: (typeof aiCmDiagDocKind === 'function') ? aiCmDiagDocKind() : 'unknown',
        activeTid: baseThreadId || '',
        domTid: readDomThreadId() || '',
        baseTurns: lastFullTurns.length
      };
      if (extra) {
        for (var k in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, k)) f[k] = extra[k];
        }
      }
      return aiCmDiagLine('gsa-state', f);
    } catch (eDiagStateG) { return false; }
  }
  // Антиспам диагностических строк опроса DOM (checkThreadSwitch зовётся раз в 1с).
  var lastDiagSwitchSig: string = '';

  // Строка гарда виртуального скролла (петля GSA): печатается ТОЛЬКО при срабатывании
  // гарда — re-entrancy (skip-active) или смена треда внутри скролла (abort).
  function gsaDiagVs(point, fields) {
    try {
      if (typeof aiCmDiagOn !== 'function' || !aiCmDiagOn()) return false;
      if (typeof aiCmDiagLine !== 'function') return false;
      var f = {
        point: point,
        site: 'google_search',
        doc: (typeof aiCmDiagDocKind === 'function') ? aiCmDiagDocKind() : 'unknown',
        activeTid: baseThreadId || '',
        domTid: readDomThreadId() || ''
      };
      if (fields) {
        for (var k in fields) {
          if (Object.prototype.hasOwnProperty.call(fields, k)) f[k] = fields[k];
        }
      }
      return aiCmDiagLine(point, f);
    } catch (eDiagVs) { return false; }
  }

  // v1.17: единая диагностика страницы ПРОДОЛЖЕНИЯ folwr. Классификация — по содержимому
  // (utils/google-search-folwr-parser.classifyFolwrContinuation), НЕ по длине тела.
  // Возврат: { cls, line } — line всегда печатается (status/ok/len/ходы/курсор + raw-превью),
  // полное raw-превью уходит в ring-буфер через debugLog у вызывающего кода.
  function describeFolwrPage(resp: Response, txt: string, newTurns: number, cursor?: any, sentCursor?: any): any {
    var body = (txt == null) ? '' : String(txt);
    var cls = null;
    try {
      if (window.GoogleFolwrUtils && window.GoogleFolwrUtils.classifyFolwrContinuation) {
        cls = window.GoogleFolwrUtils.classifyFolwrContinuation({
          ok: !!(resp && resp.ok),
          status: (resp && resp.status) || 0,
          bodyLength: body.length,
          newTurns: newTurns,
          cursor: cursor,
          sentCursor: sentCursor
        });
      }
    } catch (e) { /* ignore */ }
    if (!cls) {
      cls = {
        kind: 'no-classifier', complete: false, canContinue: false,
        log: 'kind=no-classifier status=' + ((resp && resp.status) || 0) +
          ' ok=' + ((resp && resp.ok) ? 1 : 0) + ' len=' + body.length + 'B ходов=+' + (newTurns || 0)
      };
    }
    var line = cls.log + ' raw="' + rawSnippet(body, 120) + '"' +
      (resp && resp.url ? ' finalUrl="' + rawSnippet(resp.url, 160) + '"' : '');
    return { cls: cls, line: line };
  }

  // ---- модель из сетевого ответа ----
  function extractModel(htmlText) {
    try {
      var re = new RegExp('model:\\s*&' + 'quot;([A-Za-z0-9.\\-]+)&' + 'quot;', 'g');
      var match;
      var lastModel = null;
      while ((match = re.exec(htmlText)) !== null) {
        lastModel = match[1];
      }
      return lastModel;
    } catch (e) {
      return null;
    }
  }

  // ---- чтение threadId из DOM ----
  function readDomThreadId() {
    try {
      var el = document.querySelector('[data-session-thread-id]');
      if (el) {
        var v = el.getAttribute('data-session-thread-id');
        return v ? v.trim() : '';
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  // ---- O-27: валидация сетевого тела перед записью базы (защитный фикс по форме мусора) ----
  // Живой артефакт (GSA, captcha-страница): файл `f.txt` = `)]}'\n[""]\n` — XSSI-префикс
  // Google с ПУСТЫМ payload; парсер извлекает из такого тела 0 ходов. Живые логи (прогон
  // 18:47) доказывают, что на легитимном теле GSA гард не отклоняет НИ ОДНОГО хода ни на
  // одном пути (open / applyTurns / probe: shape=turns=5 empty=0, validation=hasUsableTurns=true),
  // поэтому критерий СУЖЕН до точной формы мусора и не зависит от типа документа/страницы:
  //   (1) ход пригоден, если в нём есть непустой текст (userText ИЛИ assistantText) —
  //       контейнер без содержимого (пустой payload, интерстишиал) ходом не считается;
  //   (2) форма мусора решается ТЕЛОМ (а не текстом отдельного хода): тело начинается
  //       четырёхсимвольным XSSI-префиксом `)]}'` И не распарсилось ни в один непустой ход.
  // Легитимный ответ, который сам начинается тем же префиксом, но содержит ходы, гардом НЕ
  // отклоняется: префикс и результат разбора решаются ВМЕСТЕ (isGarbageBody). Снимок без
  // ходов не строится вовсе — значит и baseComplete (buildDetail.historyComplete, по
  // умолчанию true) по мусору не взводится.
  //
  // Сравнение префикса — по кодам символов: исходник функции не должен содержать фигурной
  // скобки в литерале (source-пин-тесты режут функции по балансу скобок).
  function isRawXssiPayload(s) {
    if (!s || s.length < 4) return false;
    return s.charCodeAt(0) === 41 && s.charCodeAt(1) === 93 &&
      s.charCodeAt(2) === 125 && s.charCodeAt(3) === 39;
  }

  function isUsableTurn(t: GsaTurn): boolean {
    if (!t) return false;
    var u = (t.userText == null) ? '' : String(t.userText).trim();
    var a = (t.assistantText == null) ? '' : String(t.assistantText).trim();
    return !!(u || a);
  }

  function hasUsableTurns(turns: GsaTurn[]): boolean {
    if (!turns || !turns.length) return false;
    for (var i = 0; i < turns.length; i++) {
      if (isUsableTurn(turns[i])) return true;
    }
    return false;
  }

  // Точная форма мусора: тело с XSSI-префиксом и НУЛЁМ непустых ходов. bodyText — сырое
  // тело ответа; на путях без тела (DOM-добор, кэш, повторный эмит) он undefined → формы
  // мусора нет, поведение прежнее.
  function isGarbageBody(bodyText, turns) {
    if (!isRawXssiPayload(bodyText)) return false;
    return !hasUsableTurns(turns);
  }

  // ---- O-32: КАНОНИЧЕСКИЙ КЛЮЧ ХОДА (fallback к единому парсеру) ----
  // Живой дефект (лог 2026-09-23 16:47:48): один и тот же ход одного и того же треда жил в
  // базе ДВУМЯ формами текста, и дедуп по сырой паре (userText||assistantText) их не видел —
  // база росла 6 → 12 ходов (18 сообщений, textLen 12255 → 24764, бейдж 4.4% → 9%) без
  // единого нового сообщения пользователя:
  //   форма ДОБОРА/ЭМИТА: userText=null, assistantText='Ответ в режиме ИИ, исходный
  //                       запрос: "Q" A' — вопрос ВНУТРИ текста ответа;
  //   форма СЕТИ:         userText='Q', assistantText='A' — вопрос отдельным ходом.
  // Источник правды — utils/google-search-folwr-parser.js (canonicalTurnKeyOf); здесь тот же
  // алгоритм продублирован ЛОКАЛЬНО ради срез-песочниц тестов, которые вырезают функции
  // перехватчика поимённо (обращение к необъявленному хелперу дало бы ReferenceError).
  // Правило ключа: normalized(userText | вопрос из обёртки) + '||' + normalized(тело ответа).
  // Текст хода при этом НЕ меняется: reference 12255 знаков / 5658 токенов / 4.4% сохранён.
  function gsaTurnKeyOfLocal(turn: any): string {
    if (!turn) return '';
    function squash(s) {
      return String(s == null ? '' : s).toLowerCase().replace(/\u00a0/g, ' ').replace(/[^a-zа-яё0-9]+/g, '');
    }
    function wrapperOf(text) {
      var s = String(text == null ? '' : text);
      var head = s.slice(0, 96);
      var at = head.indexOf(':');
      if (at === -1) return null;
      var m = /^\s*"/.exec(head.slice(at + 1));
      if (!m) return null;
      var rest = s.slice(at + 1 + m[0].length);
      var close = rest.indexOf('"');
      if (close === -1) return null;
      var tail = rest.slice(close + 1).replace(/^["»”']{0,2}/, '').replace(/^[\s.,:;-]{0,4}/, '');
      if (!tail.replace(/\s+/g, '').length) return null;
      var question = rest.slice(0, close).trim();
      if (!question) return null;
      return { question: question, body: tail.replace(/^[\s.,:;-]+/, '') };
    }
    var w = wrapperOf(turn.assistantText);
    var u = squash(turn.userText);
    if (!u && w) u = squash(w.question);
    var a = squash(w ? w.body : turn.assistantText);
    return u + '||' + a;
  }

  // Канонический ключ через единый парсер (window.GoogleFolwrUtils), фолбэк — локальный
  // дубль. Возврат — строка ключа; ход без содержимого даёт '||'.
  function gsaTurnKey(turn: any): string {
    try {
      if (window.GoogleFolwrUtils && typeof window.GoogleFolwrUtils.canonicalTurnKeyOf === 'function') {
        var k = window.GoogleFolwrUtils.canonicalTurnKeyOf(turn);
        if (typeof k === 'string' && k) return k;
      }
    } catch (e) { /* ignore */ }
    return gsaTurnKeyOfLocal(turn);
  }

  // Сид накопителя ключей ходов: единая точка для activateThread/applySnapshot/mergeTurns/
  // applyTurns (раньше одна и та же пара строк дублировалась в четырёх местах — и одна из
  // форм хода в них не учитывалась).
  function seedSeenKeys(turns: GsaTurn[]): Record<string, boolean> {
    seenKeys = {};
    for (var i = 0; i < turns.length; i++) {
      var key = gsaTurnKey(turns[i]);
      if (key && key !== '||') seenKeys[key] = true;
    }
    return seenKeys;
  }

  // O-32 (фикс C): чистка списка ходов ПЕРЕД записью в кэш треда.
  // Кэш — источник базы при возврате в тред по SPA (activateThread), поэтому дубли обязаны
  // отсекаться ДО записи: иначе раздутая база переживает навигацию. Схлопывает точные И
  // префикс-совместимые дубли (прерванный стрим / маркеры цитат) единый парсер — dedupeTurns;
  // объекты ходов и их id не переписываются. Локальный фолбэк — только точный ключ.
  function dedupeTurnsForCache(turns: GsaTurn[]): GsaTurn[] {
    var list = Array.isArray(turns) ? turns : [];
    try {
      if (window.GoogleFolwrUtils && typeof window.GoogleFolwrUtils.dedupeTurns === 'function') {
        var deduped = window.GoogleFolwrUtils.dedupeTurns(list);
        if (Array.isArray(deduped)) return deduped;
      }
    } catch (e) { deduped = null; }
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var key = gsaTurnKey(list[i]);
      if (key && key !== '||') {
        if (seen[key]) continue;
        seen[key] = true;
      }
      out.push(list[i]);
    }
    return out;
  }

  // ---- плоские messages из turns (fallback) ----
  function messagesFromTurns(turns: GsaTurn[]): GsaMessage[] {
    var msgs = [];
    for (var i = 0; i < turns.length; i++) {
      var t = turns[i];
      if (t.userText) msgs.push({ role: 'user', text: t.userText });
      if (t.assistantText) msgs.push({ role: 'assistant', text: t.assistantText });
    }
    return msgs;
  }

  // ---- сборка detail снимка ----
  function buildDetail(turns: GsaTurn[], messages?: GsaMessage[] | null, threadId?: string, historyComplete?: boolean, historyCompleteReason?: string): GsaDetail {
    if (!messages) messages = messagesFromTurns(turns);
    // BUG-H: у хода есть вопрос, если он в userText ИЛИ в обёртке-эхе ответа. Ход без
    // вопроса (A-only) делает снимок неполным, даже если сеть объявила базу полной.
    var allHaveQuestion = true;
    for (var qi = 0; qi < turns.length; qi++) {
      var qt = turns[qi];
      var qText = (qt && qt.userText) ? String(qt.userText).trim() : '';
      if (!qText && qt) {
        try {
          var qUtils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
          var qCanon = (qUtils && typeof qUtils.canonicalizeTurnForThread === 'function')
            ? qUtils.canonicalizeTurnForThread(qt) : null;
          qText = (qCanon && qCanon.userText) ? String(qCanon.userText).trim() : '';
        } catch (e) { qText = ''; }
      }
      if (!qText) { allHaveQuestion = false; break; }
    }
    var messageTexts = messages.map(function (m) { return m.text; });
    var tidKey = threadId || '';
    // BUG-L: вердикт полноты МОНОТОНЕН по треду. probe ставит complete=true раньше, чем
    // content-script назначил адаптер; поздний open-путь того же треда после probe эмитит
    // historyComplete=false, и раньше это откатывало вердикт (файл уходил partial).
    // Реестр живёт в замыкании перехватчика (MAIN); срез-песочница без него получает
    // реестр на самой функции — форма снимка и вердикт те же.
    var doneReg = (typeof completedTids === 'object' && completedTids) ||
      // @ts-expect-error — функция-объект buildDetail хранит реестр завершённых тредов.
      (buildDetail.__completedTids || (buildDetail.__completedTids = Object.create(null)));
    if (historyComplete === true && tidKey && allHaveQuestion) {
      if (doneReg[tidKey] !== true) {
        // ограничение размера: не больше 50 тредов, самый старый ключ вытесняется
        var doneKeys = Object.keys(doneReg);
        if (doneKeys.length >= 50) {
          for (var dk = 0; dk < doneKeys.length - 49; dk++) delete doneReg[doneKeys[dk]];
        }
      }
      doneReg[tidKey] = true;
    }
    var complete = historyComplete === true || (tidKey !== '' && doneReg[tidKey] === true);
    // BUG-H: baseComplete=1 несовместим с ходом без вопроса (A-only) — вердикт понижается,
    // причина «missing-user-text» уходит в снимок и в partialReason файла.
    if (complete && !allHaveQuestion) {
      complete = false;
      historyCompleteReason = 'missing-user-text';
    }
    var verdictReason = historyCompleteReason || (complete ? 'complete' : 'incomplete');
    var messageIds = [];
    for (var i = 0; i < turns.length; i++) {
      var t = turns[i];
      if (t.userText) messageIds.push(t.id + '_user');
      if (t.assistantText) messageIds.push(t.id + '_assistant');
    }
    var text = messageTexts.join('\n');
    var detail: any = {
      convId: '',
      threadId: threadId || '',
      text: text,
      count: messageTexts.length,
      effectiveLen: text.length,
      lastMessageText: messageTexts.length ? messageTexts[messageTexts.length - 1] : '',
      modelSlug: detectedModelSlug || '',
      messageTexts: messageTexts,
      messageIds: messageIds,
      messages: messages,
      attachTokens: 0,
      attachBreak: { imgTokens: 0, docTokens: 0, imgCount: 0, docCount: 0 },
      // O-32: полнота — ДОКАЗАННОЕ свойство, а не дефолт. Было `historyComplete !== false`:
      // вызов без третьего аргумента (все DOM-доборы и накопительные merge) помечал снимок
      // ПОЛНЫМ, и content.js взводил baseComplete=true по неполной базе — гейт автоэкспорта
      // и метрики работали по недоказанной полноте. Теперь true только при явном вердикте
      // (probe-классификатор classifyFolwrContinuation → applyTurns(..., true)).
      // BUG-L: и при уже доказанной полноте этого треда (completedTids) — вердикт монотонен.
      historyComplete: complete
    };
    // BUG-M/H: явная причина вердикта — passive-complete / passive-incomplete:* /
    // missing-user-text / complete. Поле необязательное: полный вердикт «complete»
    // не пишется, чтобы байтовый контракт detail не менялся (пин gsa-o31).
    if (verdictReason !== 'complete') detail.historyCompleteReason = verdictReason;
    return detail;
  }

  // O-43 (ДИАГНОСТИКА, только измерение): ts+msgs+textLen КАЖДОГО сетевого эмита базы —
  // опорная точка «network-finalize» для дельты memory→network (живой дефект 21:15:04.533
  // файл по memory-базе 22 msgs → 21:15:04.795 сетевая база 32 msgs).
  //
  // Инструментирование стоит ВНУТРИ emitDetail, а не отдельным хелпером: срез-песочницы
  // тестов вырезают функции по имени/балансу скобок (tests/diag-o27-o32-instrumentation.test.js
  // GSA_FNS) и вызов необъявленного хелпера дал бы ReferenceError вместо прежнего поведения.
  // Здесь только чтение уже построенного снимка под гейтом aiCmDebug (aiCmDiagLine,
  // utils/debug.ts): detail, база, threadId и байты эмита не меняются; гейт выключен → ни
  // одной строки. Возврат функции прежний (undefined) — контракт emitDetail 1:1.
  //
  // O-32 (ДИАГНОСТИКА, только измерение): тот же вызов печатает ОТПЕЧАТОК ТРЕДА —
  // hash(sorted(канонические ключи ходов)) + count + textLen. Критерий приёмки O-32:
  // отпечаток одного и того же треда обязан совпасть на холодном старте, F5 и SPA-возврате
  // (живой дефект 2026-09-23 давал hash(6 ключей) на старте и hash(12 ключей) после
  // SPA-возврата при count 18 против 6). Локальные функции — ради срез-песочниц тестов.
  function emitDetail(detail: GsaDetail): void {
    try {
      if (typeof aiCmDiagLine === 'function') {
        aiCmDiagLine('gsa-net-finalize', {
          ts: Date.now(),
          path: 'emitDetail',
          threadId: (detail && detail.threadId) || '',
          msgs: (detail && typeof detail.count === 'number') ? detail.count : 0,
          textLen: (detail && typeof detail.text === 'string') ? detail.text.length : 0,
          historyComplete: (detail && detail.historyComplete === true) ? 1 : 0,
          activeTid: baseThreadId || '',
          domTid: readDomThreadId() || ''
        });
      }
    } catch (eNetFin) { /* ignore */ }
    try {
      if (typeof aiCmDiagLine === 'function') {
        var fpKeys = [];
        var fpTurns = (detail && Array.isArray(detail.messageTexts) && Array.isArray(detail.messages))
          ? detail.messages : [];
        for (var fpI = 0; fpI < fpTurns.length; fpI++) {
          var fpM: any = fpTurns[fpI] || {};
          if (fpM.role === 'user') {
            var fpNext: any = fpTurns[fpI + 1] || {};
            fpKeys.push(gsaTurnKey({
              userText: (detail.messageTexts[fpI] == null) ? null : detail.messageTexts[fpI],
              assistantText: (fpNext.role === 'assistant' && detail.messageTexts[fpI + 1] != null) ? detail.messageTexts[fpI + 1] : null
            }));
            if (fpNext.role === 'assistant') fpI++;
          } else {
            fpKeys.push(gsaTurnKey({ userText: null, assistantText: (detail.messageTexts[fpI] == null) ? null : detail.messageTexts[fpI] }));
          }
        }
        fpKeys.sort();
        var fpJoined = fpKeys.join('\u0001');
        var fpH = 0x811c9dc5;
        for (var fpC = 0; fpC < fpJoined.length; fpC++) {
          fpH ^= fpJoined.charCodeAt(fpC);
          fpH = Math.imul(fpH, 0x01000193) >>> 0;
        }
        aiCmDiagLine('gsa-thread-fingerprint', {
          threadId: (detail && detail.threadId) || '',
          hash: ('0000000' + fpH.toString(16)).slice(-8),
          count: (fpKeys.length > 0) ? fpKeys.length : ((detail && detail.count) || 0),
          msgs: (detail && typeof detail.count === 'number') ? detail.count : 0,
          textLen: (detail && typeof detail.text === 'string') ? detail.text.length : 0,
          historyComplete: (detail && detail.historyComplete === true) ? 1 : 0,
          activeTid: baseThreadId || ''
        });
      }
    } catch (eFp) { /* ignore */ }
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.fullHistory, { detail: detail }));
    } catch (e) { /* ignore */ }
  }

  // ---- v1.27 (O-31): сегментация сетевой базы по разговору (threadId) ----
  // Живой дефект (GSA, прогон 2026-09-16 12:15): сетевой ответ СТАРОГО разговора,
  // пришедший после SPA-переключения, дописывался в базу НОВОГО — mergeTurns/applyTurns
  // брали currentThreadId||emittedThreadId, а threadId самого ответа не сверяли. Итог:
  // netMsgs рос 8→10→18→20 при domMsgs 8↔2, а файл экспорта B нёс хвост разговора A.
  // Теперь база принадлежит РОВНО одному разговору: активный сегмент — ходы своего
  // threadId; снимок чужого треда пишется ТОЛЬКО в свой сегмент (threadCache) и не
  // трогает lastFull*/seenKeys/baseText/pct/экспорт.
  function isForeignThread(tid) {
    if (!tid) return false; // тело без threadId — атрибуцию не выдумываем (прежнее поведение)
    var domTid = readDomThreadId();
    if (domTid) return tid !== domTid;       // живой DOM — источник правды о текущем разговоре
    if (currentThreadId) return tid !== currentThreadId;
    if (baseThreadId) return tid !== baseThreadId;
    return false;
  }

  function segmentTurnsOf(tid) {
    var seg = tid ? threadCache.get(tid) : null;
    return (seg && Array.isArray(seg.turns)) ? seg.turns : [];
  }

  // Активный разговор: база становится сегментом ровно этого threadId (или пустой, если
  // сегмента нет). Возврат true — активный разговор сменился (накопитель сброшен).
  function activateThread(tid) {
    tid = tid || '';
    if (tid === baseThreadId) return false;
    // BUG-M (2.1.4): незавершённые debounce-таймеры «тишины» прежнего треда снимаются вместе
    // с накопителем — иначе таймер старого треда переэмитил бы его снимок в новый разговор.
    if (typeof gsaSettleDropAll === 'function') gsaSettleDropAll('thread-switch');
    var prevBaseTid = baseThreadId;
    baseThreadId = tid; pendingProbeTid = (tid && !threadCache.has(tid)) ? tid : '';
    var seg = tid ? threadCache.get(tid) : null;
    lastFullTurns = (seg && Array.isArray(seg.turns)) ? seg.turns.slice() : [];
    lastFullMessages = (seg && Array.isArray(seg.messages)) ? seg.messages.slice() : [];
    lastFullSnapshot = (seg && seg.snapshot) ? seg.snapshot : null;
    // O-32: сид ключей — канонический (форма хода не важна), единой точкой seedSeenKeys.
    seedSeenKeys(lastFullTurns);
    emittedThreadId = lastFullSnapshot ? tid : '';
    // O-27/O-32 (диагностика): сброс накопителя при смене активного разговора + тип документа.
    if (typeof gsaDiagState === 'function') gsaDiagState('activateThread', 'reset', 'active-thread-switch', { from: prevBaseTid || '(пусто)', to: tid || '(пусто)', segTurns: lastFullTurns.length, emitted: emittedThreadId || '(пусто)' });
    debugLog('log', '[ai-cm-google-search] активный разговор → ' + (tid || '(пусто)') +
      ', ходов=' + lastFullTurns.length);
    return true;
  }

  // Снимок чужого разговора: пишем ТОЛЬКО в его сегмент (пригодится при возврате в тред),
  // активную базу/эмит/экспорт не трогаем. Возврат true — снимок поглощён (вызывающий выходит).
  function absorbForeignSnapshot(tid, turns, complete) {
    if (!isForeignThread(tid)) return false;
    if (turns && turns.length > 0) {
      var mergeFn = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsById) ||
        function (a, b) { return a.concat(b); };
      // BUG-D: порядок ходов в сегменте чужого разговора не гарантирован (снимок может
      // прийти не хронологически) — дописываем в конец, как и раньше. Активная база здесь
      // не трогается: при возврате в тред сегмент пересобирается со своим DOM.
      var segTurns = unionTurnsByDirection(mergeFn, turns, segmentTurnsOf(tid), 'append');
      // BUG-E: хвост «разорванного» последнего хода (эхо-ответ + вопрос отдельно) чистится
      // ДО записи сегмента: иначе при возврате в тред сегмент вернёт вопрос после ответа.
      segTurns = dedupeTurnsForCache(segTurns);
      var segMsgs = messagesFromTurns(segTurns);
      cacheSet(tid, {
        turns: segTurns,
        messages: segMsgs,
        snapshot: buildDetail(segTurns, segMsgs, tid, complete === true)
      });
    }
    debugLog('log', '[ai-cm-google-search] снимок чужого разговора не применён: tid=' + tid +
      ', ходов=' + ((turns && turns.length) || 0) + ', активный=' + (baseThreadId || '(пусто)'));
    return true;
  }

  // ---- установка активной базы из готового снимка (для сетевого и кэш-эмита) ----
  function applySnapshot(parsed: any, threadId?: string): void {
    if (!parsed || !parsed.turns || parsed.turns.length === 0) return;
    var rawTurns = parsed.turns.slice();
    // O-32 (фикс C): в кэш/base дубли не попадают — ни точные, ни префикс-совместимые.
    lastFullTurns = dedupeTurnsForCache(rawTurns);
    lastFullMessages = (lastFullTurns.length === rawTurns.length && Array.isArray(parsed.messages))
      ? parsed.messages.slice()
      : messagesFromTurns(lastFullTurns);
    // O-32: тот же канонический ключ, что у mergeTurns/applyTurns (было — сырая пара).
    seedSeenKeys(lastFullTurns);
    lastFullSnapshot = buildDetail(lastFullTurns, lastFullMessages, threadId);
    emittedThreadId = threadId || '';
    if (threadId) cacheSet(threadId, { turns: lastFullTurns, messages: lastFullMessages, snapshot: lastFullSnapshot });
  }

  // ---- BUG-G: узкий добор userText из живого DOM-пузыря ----
  // A-only ход: сеть отдала ход без вопроса (userText=null), вопрос остался в DOM-пузыре
  // пользователя рядом с эхом h3.iMqumd. Добор ТОЛЬКО заполняет пустые userText уже
  // имеющихся ходов по каноническому ключу: состав, порядок, id и байты assistantText —
  // из сети, новых ходов не появляется. Чужой тред / нет документа / бросил разбор — skip.
  function fillUserTextFromLiveDom(turns: GsaTurn[], threadId?: string): any {
    if (!Array.isArray(turns) || turns.length === 0) return turns;
    var need = false;
    for (var i = 0; i < turns.length; i++) {
      if (turns[i] && !turns[i].userText) { need = true; break; }
    }
    if (!need) return turns;
    try {
      if (typeof document === 'undefined' || !document) return turns;
      var utils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
      if (!utils || typeof utils.extractTurnsFromDocument !== 'function' ||
        typeof utils.fillMissingUserText !== 'function') return turns;
      // Чужой тред в DOM источником не является; неизвестный tid с любой стороны — не повод
      // пропускать (живой DOM того же окна), различающиеся известные — повод.
      var domTid = (typeof readDomThreadId === 'function') ? readDomThreadId() : '';
      if (threadId && domTid && threadId !== domTid) return turns;
      var domTurns = utils.extractTurnsFromDocument(document);
      if (!Array.isArray(domTurns)) domTurns = [];
      return utils.fillMissingUserText(turns, domTurns);
    } catch (e) { return turns; }
  }

  // ---- слияние стрим-ходов с полной базой (без уменьшения) ----
  function mergeStreamTurns(streamTurns: GsaTurn[], threadId?: string): any {
    // BUG-F: неполная ветка сливается по КАНОНИЧЕСКОМУ ключу с ПОВЫШЕНИЕМ формы: стрим-ход
    // того же вопроса в A-only форме больше не отбрасывается как «уже виденный» дубль, а
    // замещает бедную форму на месте (id и байты assistantText — богатой формы).
    var upgradeTurnsByKey = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsByKey) ||
      function (a, b) { return a.concat(b); };
    var merged = upgradeTurnsByKey(lastFullTurns, streamTurns);
    // O-32 (фикс C): префикс-совместимые формы одного хода схлопываются до записи в кэш.
    lastFullTurns = dedupeTurnsForCache(merged);
    // BUG-G: A-only ход — вопрос из DOM-пузыря (fill-only по ключу, состав — из сети).
    // typeof-гард: тестовые песочницы вырезают mergeTurns без этого хелпера.
    if (typeof fillUserTextFromLiveDom === 'function') {
      lastFullTurns = fillUserTextFromLiveDom(lastFullTurns, threadId || currentThreadId || emittedThreadId);
    }
    seedSeenKeys(lastFullTurns);
    lastFullMessages = messagesFromTurns(lastFullTurns);
    lastFullSnapshot = buildDetail(lastFullTurns, lastFullMessages, threadId || currentThreadId || emittedThreadId);
    emittedThreadId = lastFullSnapshot.threadId || '';
    if (emittedThreadId) cacheSet(emittedThreadId, { turns: lastFullTurns, messages: lastFullMessages, snapshot: lastFullSnapshot });
    emitDetail(lastFullSnapshot);
  }

  // ---- BUG-M (2.1.4): «поток успокоился» — признак полноты ПАССИВНОГО снимка ----
  // Признак полноты folif-снимка больше НЕ завязан на тип запроса: isFull означал «тело из
  // /folwr», а живой путь GSA — только /folif, поэтому вердикт всегда был
  // passive-incomplete:stream и baseComplete не взводился никогда (лог 17:54–18:00).
  // Полноту доказывает ФАКТ тишины: после последнего folif-чанка треда SETTLE_MS не пришло
  // ни одного нового чанка и снимок не вырос (длина текста/отпечаток состава). До таймера
  // вердикт — passive-incomplete:stream; по таймеру снимок переэмитится как полный ТЕМ ЖЕ
  // emitDetail, поэтому baseComplete, латч O-43, бейдж и автоэкспорт обновляются штатным
  // путём контент-скрипта (правок в core/content.ts не требуется).
  var SETTLE_MS: number = 1000;
  var SETTLE_MAX_TIDS: number = 50;
  var gsaSettleRows: Record<string, any> = Object.create(null);   // tid → отпечаток/курсор/признак тишины
  var gsaSettleTimers: Record<string, any> = Object.create(null); // tid → таймер debounce

  // Отпечаток состава: длина текста + число сообщений + fnv1a по текстам сообщений.
  // Изменение отпечатка после взвода таймера = поток ещё не успокоился (снимок вырос).
  function passiveFingerprint(turns, messages) {
    var msgs = Array.isArray(messages) ? messages : messagesFromTurns(Array.isArray(turns) ? turns : []);
    var textLen = 0;
    var parts = [];
    for (var i = 0; i < msgs.length; i++) {
      var mt = (msgs[i] && msgs[i].text != null) ? String(msgs[i].text) : '';
      textLen += mt.length;
      parts.push(mt);
    }
    var src = parts.join('\u0001');
    var h = 0x811c9dc5;
    for (var c = 0; c < src.length; c++) {
      h ^= src.charCodeAt(c);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return textLen + ':' + msgs.length + ':' + ('0000000' + h.toString(16)).slice(-8);
  }

  // Курсор продолжения из тела ответа. BUG-M (2.1.4): AUtEx… в пассивном folif-теле —
  // СЕССИОННЫЙ mstk (он же стоит в URL страницы и эхо-повторяется в теле), а не курсор
  // «догрузить старую историю»; вердикт пассивного снимка на него больше не опирается.
  function passiveCursorOf(bodyText) {
    var cursor = null;
    try {
      var pUtils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
      if (pUtils && typeof pUtils.extractContinuationToken === 'function' && bodyText) {
        cursor = pUtils.extractContinuationToken(bodyText) || null;
      }
    } catch (e) { cursor = null; }
    return cursor;
  }

  // Признак настоящего курсора истории. Оставлен ТОЛЬКО как гейт probe (open-путь):
  // пассивный вердикт его не использует — AUtEx… там означает сессионный mstk, а не
  // обрезанную историю (ложный passive-incomplete:history-cursor, BUG-M).
  function passiveHasHistoryCursor(cursor) {
    try {
      var pUtils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
      return !!(pUtils && typeof pUtils.isHistoryCursor === 'function' && pUtils.isHistoryCursor(cursor));
    } catch (e) { return false; }
  }

  // Число ИСПОЛЬЗУЕМЫХ ходов ЖИВОГО DOM того же разговора + МНОЖЕСТВО вопросов этого DOM.
  // Сырые контейнеры [data-scope-id="turn"] схлопываются тем же каноническим dedupe, что и
  // база: контейнер ошибки/регенерации — вторая форма того же хода (BUG-M). Но контейнер
  // может быть и второй ФОРМОЙ ОТВЕТА на тот же вопрос, которую dedupe НЕ схлопывает (тела
  // не prefix-совместимы: stub «Что-то пошло не так…» + полный ответ, разные jsuid — BUG-P).
  // Поэтому наружу отдаётся и множество нормализованных вопросов DOM: вердикт судит
  // ПОКРЫТИЕ вопросов, а не число контейнеров.
  // В множество входят ТОЛЬКО структурные вопросы контейнера (h2.iMqumd / пузырь вопроса,
  // то есть extractTurnsFromDocument.userText), ДО канонизации из обёртки-эха: A-only ход без
  // вопроса вопросом не считается — его вопрос база берёт из эха, и за это отвечает
  // missing-user-text по базе, а не вердикт по DOM.
  // Нет живого DOM / нет разбора → count = сырой счётчик, questions = [] (прежний фолбэк).
  function passiveDomTurns(tid) {
    var info = { count: 0, questions: [] };
    var raw = 0;
    try {
      if (typeof document !== 'undefined' && document && document.querySelectorAll) {
        var domTid = (typeof readDomThreadId === 'function') ? (readDomThreadId() || '') : '';
        // Чужой DOM ничего не доказывает — тогда сравнивать не с чем, вердикт даёт состав.
        if (tid && domTid && tid !== domTid) return info;
        raw = document.querySelectorAll('[data-scope-id="turn"]').length || 0;
      }
    } catch (e) { return info; }
    info.count = raw;
    if (raw < 2) return info;
    try {
      var dUtils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
      if (!dUtils || typeof dUtils.extractTurnsFromDocument !== 'function') return info;
      var extracted = dUtils.extractTurnsFromDocument(document);
      if (!Array.isArray(extracted) || extracted.length === 0) return info;
      var qOf = (typeof dUtils.turnIdentityParts === 'function') ? dUtils.turnIdentityParts : null;
      var canon = [];
      var seenQ = Object.create(null);
      var questions = [];
      for (var di = 0; di < extracted.length; di++) {
        var dt = extracted[di];
        if (!dt) continue;
        // Вопрос DOM — структурный (есть в контейнере), нормализован той же идентичностью,
        // что и вопросы базы: иначе формы одного вопроса не совпадут по ключу.
        if (qOf && dt.userText) {
          var dqp = qOf(dt);
          var dq = (dqp && dqp.u) ? dqp.u : '';
          if (dq && !seenQ[dq]) { seenQ[dq] = 1; questions.push(dq); }
        }
        // Вопрос из обёртки-эха выносим в userText — иначе формы одного хода не совпадут
        // по каноническому ключу и dedupe не схлопнет контейнер регенерации.
        if (!dt.userText && typeof dUtils.canonicalizeTurnForThread === 'function') {
          var dct = dUtils.canonicalizeTurnForThread(dt);
          if (dct && dct.userText) dt = dct;
        }
        canon.push(dt);
      }
      info.questions = questions;
      var used = (typeof dUtils.dedupeTurns === 'function') ? dUtils.dedupeTurns(canon) : dedupeTurnsForCache(canon);
      var usedCount = Array.isArray(used) ? used.length : 0;
      if (usedCount > 0 && usedCount <= raw) info.count = usedCount;
    } catch (e) { return { count: raw, questions: [] }; }
    return info;
  }

  // Вердикт пассивного снимка. Порядок проверок фиксирован (пин 2.1.4): domTurns/domQuestions
  // считаются ДО любых return; затем — ПОКРЫТИЕ вопросов DOM вопросами базы (BUG-P: контейнер
  // второй формы ответа на тот же вопрос неполноты не доказывает); затем пустой вопрос; и
  // только потом — тишина потока (settled). BUG-M: курсор истории/сессионный mstk в вердикте
  // НЕ участвует — AUtEx… стоит в URL страницы и эхо-повторяется в теле, поэтому «не полон» по
  // нему был ложным. Probe по такому курсору остаётся в gsaProbeAfterPassiveSnapshot (open-путь).
  function passiveVerdictOf(turns, tid, cursor, settled) {
    var list = Array.isArray(turns) ? turns : [];
    var netTurns = list.length;
    var dom = passiveDomTurns(tid);
    var domTurns = (dom && typeof dom.count === 'number') ? dom.count : 0;
    var domQs = (dom && Array.isArray(dom.questions)) ? dom.questions : [];
    var domQn = domQs.length;
    var qUtils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
    var qOf = (domQn > 0 && qUtils && typeof qUtils.turnIdentityParts === 'function') ? qUtils.turnIdentityParts : null;
    if (qOf) {
      // BUG-P: каждый непустой вопрос живого DOM должен быть вопросом базы. Дубль вопроса
      // (второй полный ответ на тот же вопрос) покрыт — это и есть complete.
      var known = Object.create(null);
      for (var bi = 0; bi < list.length; bi++) {
        var bp = qOf(list[bi]);
        var bq = (bp && bp.u) ? bp.u : '';
        if (bq) known[bq] = 1;
      }
      var missingQ = false;
      for (var qi = 0; qi < domQn; qi++) {
        if (!known[domQs[qi]]) { missingQ = true; break; }
      }
      if (missingQ) return { complete: false, reason: 'passive-incomplete:net-lt-dom', netTurns: netTurns, domTurns: domTurns, domQuestions: domQn };
    } else if (netTurns < domTurns) {
      // Фолбэк без разбора DOM: прежний счётчик (не 0) — контейнеры против ходов.
      return { complete: false, reason: 'passive-incomplete:net-lt-dom', netTurns: netTurns, domTurns: domTurns, domQuestions: domQn };
    }
    for (var pi = 0; pi < list.length; pi++) {
      var pt = list[pi];
      var pq = (pt && pt.userText) ? String(pt.userText).trim() : '';
      if (!pq) return { complete: false, reason: 'passive-incomplete:missing-user-text', netTurns: netTurns, domTurns: domTurns, domQuestions: domQn };
    }
    if (settled !== true) return { complete: false, reason: 'passive-incomplete:stream', netTurns: netTurns, domTurns: domTurns, domQuestions: domQn };
    return { complete: true, reason: 'passive-complete', netTurns: netTurns, domTurns: domTurns, domQuestions: domQn };
  }

  function gsaSettleRow(tid) {
    return (tid && gsaSettleRows[tid]) ? gsaSettleRows[tid] : null;
  }

  function gsaSettleCancelTimer(tid) {
    var tm = tid ? gsaSettleTimers[tid] : null;
    if (!tm) return;
    try { clearTimeout(tm); } catch (e) { if (typeof swallow === 'function') swallow(e, 'gsa:settle-clear-timer'); }
    gsaSettleTimers[tid] = null;
  }

  // Снять накопленный debounce треда (полный folwr-снимок перекрыл поток).
  function gsaSettleDrop(tid, reason) {
    if (!tid) return;
    gsaSettleCancelTimer(tid);
    if (gsaSettleRows[tid]) delete gsaSettleRows[tid];
    if (typeof gsaDiagState === 'function') gsaDiagState('settle', 'drop', reason || 'settle-drop', { tid: tid });
  }

  // Смена активного разговора: незавершённые таймеры чужого треда больше не эмитят.
  function gsaSettleDropAll(reason) {
    var ids = Object.keys(gsaSettleRows);
    for (var i = 0; i < ids.length; i++) {
      gsaSettleCancelTimer(ids[i]);
      delete gsaSettleRows[ids[i]];
    }
    if (typeof gsaDiagState === 'function' && ids.length > 0) gsaDiagState('settle', 'reset', reason || 'thread-switch', { dropped: ids.length });
  }

  // Взвод debounce: каждый новый folif-чанк того же треда перевзводит таймер — тишина
  // отсчитывается от ПОСЛЕДНЕГО чанка, а не от первого.
  function gsaSettleArm(tid, fp, cursor) {
    if (!tid) return;
    var ids = Object.keys(gsaSettleRows);
    if (ids.length >= SETTLE_MAX_TIDS && !gsaSettleRows[tid]) {
      for (var i = 0; i < ids.length; i++) {
        if (ids[i] === tid) continue;
        gsaSettleCancelTimer(ids[i]);
        delete gsaSettleRows[ids[i]];
      }
    }
    gsaSettleCancelTimer(tid);
    gsaSettleRows[tid] = { fp: fp, cursor: cursor || null, settled: false, at: Date.now() };
    gsaSettleTimers[tid] = setTimeout(function () {
      gsaSettleTimers[tid] = null;
      gsaSettleFlush(tid);
    }, SETTLE_MS);
    if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('settle', null, 'arm', tid, { fp: fp, ms: SETTLE_MS, cursor: cursor || '' });
  }

  // Таймер сработал: тишина доказана? Пересчёт вердикта и переэмит снимка как полного.
  // Таймерный колбэк не должен бросать наружу — ошибка гасится в swallow с меткой.
  function gsaSettleFlush(tid) {
    try {
      gsaSettleFlushChecked(tid);
    } catch (e) { if (typeof swallow === 'function') swallow(e, 'gsa:settle-flush'); }
  }

  function gsaSettleFlushChecked(tid) {
    var row = gsaSettleRow(tid);
    if (!row || row.settled === true) return;
    // Сменился тред / тред больше не активен — выход БЕЗ эмита (снимок чужого не публикуем).
    var stillActive = (tid === baseThreadId) || (tid === currentThreadId) || (tid === emittedThreadId);
    if (isForeignThread(tid) || !stillActive) {
      delete gsaSettleRows[tid];
      if (typeof gsaDiagState === 'function') gsaDiagState('settle', 'skip', 'inactive-thread', { tid: tid, active: baseThreadId || '' });
      return;
    }
    if (!lastFullTurns || lastFullTurns.length === 0) {
      delete gsaSettleRows[tid];
      return;
    }
    var fpNow = passiveFingerprint(lastFullTurns, lastFullMessages);
    if (fpNow !== row.fp) {
      // Снимок вырос после взвода — тишина НЕ доказана: ждём следующий чанк или таймер.
      gsaSettleArm(tid, fpNow, row.cursor);
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('settle', lastFullTurns, 'grow', tid, { fp: fpNow, prev: row.fp });
      return;
    }
    var verdict = passiveVerdictOf(lastFullTurns, tid, row.cursor, true);
    if (verdict.complete !== true) {
      row.settled = true;
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('settle', lastFullTurns, 'not-complete', tid, { reason: verdict.reason, net: verdict.netTurns, dom: verdict.domTurns, domQ: verdict.domQuestions });
      return;
    }
    var snapshot = buildDetail(lastFullTurns, lastFullMessages, tid, true, verdict.reason);
    row.settled = true;
    if (snapshot.historyComplete !== true) {
      // buildDetail не подтвердил полноту (пустой вопрос) — латч не поднимаем.
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('settle', lastFullTurns, 'latch-refused', tid, { reason: snapshot.historyCompleteReason || '', net: verdict.netTurns, dom: verdict.domTurns });
      return;
    }
    lastFullSnapshot = snapshot;
    emittedThreadId = snapshot.threadId || '';
    if (emittedThreadId) cacheSet(emittedThreadId, { turns: lastFullTurns, messages: lastFullMessages, snapshot: snapshot });
    if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('settle', lastFullTurns, 'accept', tid, { reason: verdict.reason, net: verdict.netTurns, dom: verdict.domTurns, domQ: verdict.domQuestions, fp: fpNow, emitted: emittedThreadId || '' });
    emitDetail(snapshot);
  }

  // ---- слияние новых ходов ----
  // tidOfResponse — threadId из ТЕЛА ответа (parseWithParser), если он там есть.
  // bodyText — СЫРОЕ тело ответа (O-27): по нему решается, что тело — форма мусора.
  function mergeTurns(newTurns: GsaTurn[], isFull?: boolean, tidOfResponse?: string, bodyText?: string): any {
    // O-27 (защитный фикс): тело ТОЧНОЙ формы мусора (XSSI-префикс Google + 0 непустых
    // ходов) базой не является — ни запись, ни эмит, ни baseComplete. Причина видна в
    // диаг-строке (reason=xssi-prefix); живой путь — captcha-страница GSA (`f.txt`).
    if (isGarbageBody(bodyText, newTurns)) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('mergeTurns', newTurns, 'reject', tidOfResponse, { full: (isFull === true) ? 1 : 0, validation: 'hasUsableTurns=false', reason: 'xssi-prefix' });
      debugLog('log', '[ai-cm-google-search] O-27: форма мусора (XSSI-префикс без полезного payload) — база не тронута' +
        ' (merge, ходов=' + ((newTurns && newTurns.length) || 0) + ')');
      return;
    }
    // O-27: тело, не распарсившееся в ≥1 НЕПУСТОЙ ход, базой не является — ни запись,
    // ни эмит, ни baseComplete (снимок не строится вовсе).
    if (!hasUsableTurns(newTurns)) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('mergeTurns', newTurns, 'reject', tidOfResponse, { full: (isFull === true) ? 1 : 0, validation: 'hasUsableTurns=false' });
      debugLog('log', '[ai-cm-google-search] O-27: тело без непустых ходов — база не тронута' +
        ' (merge, ходов=' + ((newTurns && newTurns.length) || 0) + ')');
      return;
    }
    // v1.27 (O-31): разговор ответа — threadId тела, фолбэк — живой DOM. Ответ чужого
    // разговора не дописывается в активную базу (absorbForeignSnapshot).
    var threadId = tidOfResponse || readDomThreadId() || currentThreadId || emittedThreadId;
    if (absorbForeignSnapshot(threadId, newTurns, false)) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('mergeTurns', newTurns, 'foreign-not-applied', threadId, { full: (isFull === true) ? 1 : 0 });
      return;
    }
    activateThread(threadId);
    // BUG-M: пассивные ходы канонизируются ПЕРЕД сборкой снимка — вопрос из обёртки-эха
    // ответа становится userText хода (assistantText не меняется; операция идемпотентна).
    // Делается ПОСЛЕ склейки форм (dedupe/fillUserTextFromLiveDom): иначе «разорванный»
    // хвост BUG-E (Q-only + A-only) перестаёт склеиваться и база получает дубль. Здесь
    // закрывается именно тот A-only ход 8bTpaveu… («API DeepSeek…»), у которого вопроса
    // нет ни в сети, ни в DOM, а есть только эхо в обёртке ответа.
    function closeEchoQuestions(list) {
      if (!list || !list.length) return list;
      var cf = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.canonicalizeTurnForThread) || null;
      if (!cf) return list;
      var res = [];
      for (var li = 0; li < list.length; li++) {
        var cur = list[li];
        if (cur && cur.userText) { res.push(cur); continue; }
        try { res.push(cf(cur)); } catch (e) { res.push(cur); }
      }
      return res;
    }
    // BUG-M/N: формы НОВОГО списка нормализуются ДО слияния: устаревшая A-only форма
    // того же хода (эхо без вопроса) иначе не совпадает по ключу с уже канонической
    // базой и оставляет дубль хода (T4: BASE_11_48.concat([...])). assistantText и id
    // не меняются, операция идемпотентна.
    newTurns = closeEchoQuestions(newTurns);
    if (isFull) {
      if (lastFullTurns.length > 0 && newTurns.length < lastFullTurns.length) {
        mergeStreamTurns(newTurns, threadId);
        return;
      }
      // O-32: полный снимок заменяет базу, но ключи — КАНОНИЧЕСКИЕ (seedSeenKeys): иначе
      // следующий чанк того же хода в другой форме текста считался бы новым и база росла.
      lastFullTurns = newTurns.slice();
      seedSeenKeys(lastFullTurns);
    } else {
      // BUG-F: неполная ветка сливается по КАНОНИЧЕСКОМУ ключу с ПОВЫШЕНИЕМ формы:
      // A-only эхо-ход того же вопроса больше не отбрасывается как «уже виденный» дубль,
      // а замещается полной формой на месте (id и байты assistantText — богатой формы).
      var upgradeTurnsByKey = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsByKey) ||
        function (a, b) { return a.concat(b); };
      lastFullTurns = upgradeTurnsByKey(lastFullTurns, newTurns);
    }
    // O-32 (фикс C): база и её кэш-сегмент не содержат дублей — включая префикс-совместимые
    // формы одного ответа (прерванный стрим / маркеры цитат). Дедуп ДО сборки messages:
    // иначе счётчик сообщений и textLen остаются раздутыми.
    // BUG-N: DOM-добор — ТОЛЬКО fill-only (fillUserTextFromLiveDom ниже). Ходы, состав,
    // порядок и id — из сети; добора ходов из DOM здесь больше нет (был gsaBackfillTurnsFromDom).
    lastFullTurns = dedupeTurnsForCache(lastFullTurns);
    // BUG-G: A-only ход — вопрос из DOM-пузыря (fill-only по ключу, состав — из сети).
    if (typeof fillUserTextFromLiveDom === 'function') {
      lastFullTurns = fillUserTextFromLiveDom(lastFullTurns, threadId);
    }
    // BUG-H: последний шанс для A-only хода — вопрос из обёртки-эха ответа (DOM-пузыря нет).
    lastFullTurns = closeEchoQuestions(lastFullTurns);
    seedSeenKeys(lastFullTurns);
    if (typeof gsaRejectNoUserText === 'function' && gsaRejectNoUserText(lastFullTurns, threadId, newTurns, isFull)) return; lastFullMessages = messagesFromTurns(lastFullTurns);
    // BUG-M (2.1.4): вердикт полноты пассивного снимка — по самому снимку, БЕЗ probe.
    // Условия (порядок фиксирован, см. passiveVerdictOf): нет КУРСОРА ИСТОРИИ, ходов не
    // меньше, чем в живом DOM того же разговора, у каждого хода есть вопрос (свой или из
    // обёртки-эха), и поток УСПОКОИЛСЯ на этом составе (gsaSettleArm/gsaSettleFlush).
    // Тип запроса в вердикте не участвует: полный folwr-снимок — не поток, он успокоен по
    // определению; folif-чанк успокаивается только по таймеру тишины.
    var passiveCursor = passiveCursorOf(bodyText);
    var passiveFp = passiveFingerprint(lastFullTurns, lastFullMessages);
    var settleRowNow = gsaSettleRow(threadId);
    var streamSettled = (isFull === true) || !!(settleRowNow && settleRowNow.settled === true && settleRowNow.fp === passiveFp);
    var passive = passiveVerdictOf(lastFullTurns, threadId, passiveCursor, streamSettled);
    if (lastFullTurns.length > 0) {
      lastFullSnapshot = buildDetail(lastFullTurns, lastFullMessages, threadId, passive.complete, passive.reason);
      emittedThreadId = lastFullSnapshot.threadId || '';
      if (emittedThreadId) cacheSet(emittedThreadId, { turns: lastFullTurns, messages: lastFullMessages, snapshot: lastFullSnapshot });
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('mergeTurns', lastFullTurns, 'accept', threadId, { full: (isFull === true) ? 1 : 0, incoming: (newTurns && newTurns.length) || 0, emitted: emittedThreadId || '', complete: passive.reason, settled: streamSettled ? 1 : 0, net: passive.netTurns, dom: passive.domTurns, domQ: passive.domQuestions });
      emitDetail(lastFullSnapshot);
      // Debounce «тишины»: полный снимок его снимает, неполный — перевзводит, доказанный гасит.
      if (isFull === true) gsaSettleDrop(threadId, 'full-snapshot');
      else if (passive.complete === true) gsaSettleCancelTimer(threadId);
      else gsaSettleArm(threadId, passiveFp, passiveCursor);
    } else if (typeof gsaDiagBaseWrite === 'function') {
      gsaDiagBaseWrite('mergeTurns', newTurns, 'accept-empty-base', threadId, { full: (isFull === true) ? 1 : 0, incoming: (newTurns && newTurns.length) || 0 });
    }
  }

  // ---- парсинг через единый парсер ----
  function parseWithParser(htmlText: string): any {
    try {
      if (window.parseGoogleFolwrOpen) {
        var p = window.parseGoogleFolwrOpen(htmlText);
        if (p && p.turns && p.turns.length > 0) {
          return p;
        }
      }
    } catch (e) { /* ignore */ }
    var turns = parseTurns(htmlText);
    var messages = messagesFromTurns(turns);
    return {
      threadId: readDomThreadId(),
      turns: turns,
      messages: messages,
      text: messages.map(function (m) { return m.text; }).join('\n'),
      count: messages.length
    };
  }

  function parseTurns(htmlText: string): any {
    var doc;
    try {
      doc = new DOMParser().parseFromString(htmlText, 'text/html');
    } catch (e) {
      return [];
    }
    var turns = doc.querySelectorAll('[data-scope-id="turn"]');
    var allAimfl = doc.querySelectorAll('[data-subtree="aimfl"]');
    var allN6 = doc.querySelectorAll('.n6owBd.awi2gc');

    var questions = [];
    for (var i = 0; i < turns.length; i++) {
      var h2 = turns[i].querySelector('h2.iMqumd');
      var questionText = null;
      if (h2) {
        var raw = h2.textContent.trim();
        var match = raw.match(/^Вы сказали:\s*"([\s\S]*)"$/);
        questionText = match ? match[1].trim() : raw;
      }
      questions.push(questionText);
    }

    var answers = [];
    for (var ti = 0; ti < turns.length; ti++) answers[ti] = [];
    var blocks = doc.querySelectorAll('.n6owBd.awi2gc');
    for (var b = 0; b < blocks.length; b++) {
      var block = blocks[b];
      var assignedIdx = -1;
      for (var ti2 = 0; ti2 < turns.length; ti2++) {
        if (turns[ti2].compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) {
          assignedIdx = ti2;
        } else break;
      }
      if (assignedIdx >= 0 && assignedIdx < turns.length) {
        var cloneBlock = block.cloneNode(true);
        cloneBlock.querySelectorAll('script, style, button, svg').forEach(function (el) { el.remove(); });
        var blockText = cloneBlock.textContent.trim();
        if (blockText) answers[assignedIdx].push(blockText);
      }
    }

    var assistantTexts = [];
    for (var ti3 = 0; ti3 < turns.length; ti3++) {
      var joined = answers[ti3].length > 0 ? answers[ti3].join('\n\n') : null;
      if (!joined && allAimfl[ti3]) {
        var aimText = allAimfl[ti3].textContent.trim();
        if (aimText) joined = aimText;
      }
      assistantTexts.push(joined);
    }

    var result = [];
    var count = questions.length;
    for (var k = 0; k < count; k++) {
      result.push({
        id: (turns[k] && turns[k].getAttribute('jsuid')) || ('idx' + k),
        userText: questions[k] || null,
        assistantText: assistantTexts[k] || null
      });
    }

    // Фолбэк вопросов из TgQPHd
    var needTgBackfill = false;
    for (var bi = 0; bi < result.length; bi++) {
      if (!result[bi].userText) { needTgBackfill = true; break; }
    }
    if (needTgBackfill) {
      var commentQuestions = [];
      try {
        var tgReB = /<!--TgQPHd\|[\s\S]*?-->/g;
        var tgMatchB;
        while ((tgMatchB = tgReB.exec(htmlText)) !== null) {
          var commentB = tgMatchB[0];
          commentB = commentB.replace(new RegExp('&' + 'quot;', 'g'), '"');
          commentB = commentB.replace(new RegExp('&' + 'amp;', 'g'), '&');
          var longStrReB = /"([^"]{20,})"/g;
          var longMatchB, foundB = null;
          while ((longMatchB = longStrReB.exec(commentB)) !== null) {
            var candidateB = longMatchB[1];
            if (candidateB.indexOf('\\u0026') !== -1) continue;
            if (candidateB.indexOf('OLOoOd') !== -1) continue;
            if (candidateB.indexOf('dRog6c') !== -1) continue;
            if (candidateB.indexOf('TgQPHd') !== -1) continue;
            if (!/[а-яёА-ЯЁ]/.test(candidateB) && candidateB.indexOf(' ') === -1) continue;
            foundB = candidateB;
            break;
          }
          commentQuestions.push(foundB);
        }
      } catch (e) { /* ignore */ }
      var cqi = 0;
      for (var bi2 = 0; bi2 < result.length; bi2++) {
        if (!result[bi2].userText && cqi < commentQuestions.length && commentQuestions[cqi]) {
          result[bi2].userText = commentQuestions[cqi];
          cqi++;
        }
      }
    }

    // Фолбэк folif
    if (result.length === 0) {
      try {
        var tgRe2 = /<!--TgQPHd\|[\s\S]*?-->/g;
        var tgMatch2;
        var folifQuestion = null;
        while ((tgMatch2 = tgRe2.exec(htmlText)) !== null) {
          var comment = tgMatch2[0];
          comment = comment.replace(new RegExp('&' + 'quot;', 'g'), '"');
          comment = comment.replace(new RegExp('&' + 'amp;', 'g'), '&');
          var longStrRe2 = /"([^"]{20,})"/g;
          var longMatch2;
          while ((longMatch2 = longStrRe2.exec(comment)) !== null) {
            var candidate = longMatch2[1];
            if (candidate.indexOf('\\u0026') !== -1) continue;
            if (candidate.indexOf('OLOoOd') !== -1) continue;
            if (candidate.indexOf('dRog6c') !== -1) continue;
            if (candidate.indexOf('TgQPHd') !== -1) continue;
            if (!/[а-яёА-ЯЁ]/.test(candidate) && candidate.indexOf(' ') === -1) continue;
            folifQuestion = candidate;
            break;
          }
        }
        var folifAnswer = null;
        if (allAimfl.length > 0) {
          for (var aa = 0; aa < allAimfl.length; aa++) {
            var atext = allAimfl[aa].textContent.trim();
            if (atext) { folifAnswer = atext; break; }
          }
        }
        if (!folifAnswer && allN6.length > 0) {
          for (var bb = 0; bb < allN6.length; bb++) {
            var clone2 = allN6[bb].cloneNode(true);
            clone2.querySelectorAll('script, style, button, svg').forEach(function (el) { el.remove(); });
            var ntext = clone2.textContent.trim();
            if (ntext) { folifAnswer = ntext; break; }
          }
        }
        if (folifQuestion || folifAnswer) {
          result.push({ id: 'folif_' + Date.now(), userText: folifQuestion, assistantText: folifAnswer });
        }
      } catch (e) { /* ignore */ }
    }

    return result;
  }

  // ---- v1.5.2: ключ threadId|authuser, гонки и пагинация курсором ----

  // Изоляция по вкладке/authuser: authuser берём из URL folwr, фолбэк — из location.
  function authUserFromUrl(rawUrl) {
    try {
      var u = new URL(rawUrl, location.href);
      var a = u.searchParams.get('authuser');
      if (a != null && a !== '') return a;
    } catch (e) { /* ignore */ }
    try {
      return new URL(location.href).searchParams.get('authuser') || '';
    } catch (e) { return ''; }
  }

  function threadAuthKey(threadId, rawUrl) {
    return (threadId || '') + '|' + authUserFromUrl(rawUrl);
  }

  // Подстановка курсора пагинации mstk в URL folwr.
  function urlWithMstk(rawUrl, cursor) {
    if (!cursor) return rawUrl;
    try {
      var u = new URL(rawUrl, location.href);
      u.searchParams.set('mstk', cursor);
      return u.href;
    } catch (e) { return rawUrl; }
  }

  // ---- ПЕТЛЯ GSA: гард прогонов на тред (наблюдения владельца, вердикт High) ----
  // Живой лог 2026-09-23: КАЖДЫЙ перехваченный GET /async/folwr — новый прогон. Капы
  // FOLWR_MAX_PAGES=12 / FOLWR_PROBE_MAX_STEPS=10 ограничивают ОДИН прогон, а не тред и не
  // время; гард «один раз на тред» был только у probe (probedTids), у пагинации аналога не
  // было, а нулевой прирост уходил в virtualScrollBackfill('pagination-empty') без
  // re-entrancy-гарда. Данные петлёй не страдают (O-31/O-32/v1.27) — шум сетевой/ресурсный.
  // Теперь приём данных (applyTurns) НЕ гейтится никогда — гард стоит ровно на ДОРОГИХ
  // прогонах треда (пагинация курсором / probe / невидимый скролл), поэтому потерять ходы
  // он не может по построению.
  var folwrRunAtMap: Record<string, number> = {};       // threadAuthKey (threadId|authuser) -> ts старта последнего прогона
  var folwrNoGainMap: Record<string, number> = {};      // threadAuthKey -> ts последнего прогона БЕЗ прироста базы
  var folwrRunLiveMap: Record<string, number> = {};     // threadAuthKey -> прогонов уже в полёте (гард «один прогон на тред»)
  var folwrRunLastVerdict: Record<string, string> = {}; // threadAuthKey -> причина подавления последнего прогона
  var folwrGainSeenAtMap: Record<string, number> = {};  // threadAuthKey -> ts последнего РЕАЛЬНОГО прироста базы

  // Диагностика под гейтом aiCmDebug (utils/debug.ts: aiCmDiagOn/aiCmDiagLine, MAIN-мир):
  // одна строка на попытку прогона — path / threadId / sincePrevRunMs / gained / verdict.
  // В срез-песочницах тестов хелперов может не быть — typeof-гард: нет хелпера, нет строки.
  function gsaDiagLoopGuard(path, tid, key, sincePrevRunMs, gained, verdict, reason) {
    try {
      if (typeof aiCmDiagOn !== 'function' || !aiCmDiagOn()) return false;
      if (typeof aiCmDiagLine !== 'function') return false;
      return aiCmDiagLine('gsa-loop-guard', {
        path: path,
        threadId: tid || '(пусто)',
        key: key || '',
        sincePrevRunMs: (typeof sincePrevRunMs === 'number') ? sincePrevRunMs : -1,
        gained: (typeof gained === 'number') ? gained : 0,
        inFlight: folwrRunLiveMap[key] || 0,
        noGain: folwrNoGainMap[key] ? 1 : 0,
        verdict: verdict,
        reason: reason || ''
      });
    } catch (eDiagLoop) { return false; }
  }

  function folwrRunSince(prev) {
    var p = parseFloat(prev);
    if (!(p >= 0)) return -1;
    return Math.max(0, Math.round(Date.now() - p));
  }

  // Единая точка решения: permit (прогон стартует) / suppress (подавлен). Счётчики ставит
  // только beginFolwrRun — «отказ» прогонов не отменяет и в полёте ничего не оставляет.
  function folwrRunPermit(path, tid, key, opts) {
    var prev = folwrRunAtMap[key];
    var elapsed = folwrRunSince(prev);
    var priorNoGain = !!folwrNoGainMap[key];
    // Нулевой прирост держит тред до FOLWR_NO_GAIN_COOLDOWN_MS, пока в базу не пришли новые
    // ходы (markFolwrRunGain). Иначе — безусловный барьер FOLWR_RUN_MIN_COOLDOWN_MS.
    var cooldown = priorNoGain ? Math.max(FOLWR_NO_GAIN_COOLDOWN_MS, FOLWR_RUN_MIN_COOLDOWN_MS) : FOLWR_RUN_MIN_COOLDOWN_MS;
    var verdict = 'start';
    var reason = '';
    // (1) прогон того же треда уже в полёте — второй не стартует; (2) окно cooldown треда.
    if (folwrRunLiveMap[key]) { verdict = 'suppress'; reason = 'run-in-flight'; }
    else if (prev != null && elapsed < cooldown) {
      verdict = 'suppress';
      reason = priorNoGain ? 'no-gain-cooldown' : 'cooldown';
    }
    // Прирост приоритетнее окна: снимок с НОВЫМИ ходами прогон не теряет никогда.
    var force = !!(opts && opts.growthPriority && opts.gained > 0);
    if (force) { verdict = 'start'; reason = 'gain-priority'; }
    var gained = (typeof (opts && opts.gained) === 'number') ? opts.gained : 0;
    // Причина уходит в строку ЯВНО (а не через folwrRunLastVerdict): словарь «последнего
    // вердикта» заполняется ниже и на этой же попытке был бы ещё пуст.
    gsaDiagLoopGuard(path, tid, key, elapsed, gained, verdict, reason);
    if (verdict !== 'start') {
      folwrRunLastVerdict[key] = reason;
      return { permit: false, elapsed: elapsed, reason: reason, forced: false, key: key, tid: tid };
    }
    delete folwrRunLastVerdict[key];
    // noGain пишет только прогон, который САМ ходил в сеть/скролл (pagination/probe/scroll).
    // Дубль открытия сетевой попыткой не является — он лишь применяет уже пришедший снимок,
    // поэтому 30-секундную метку «тред не растёт» он не ставит (иначе один переэмит открытия
    // замораживал бы честную пагинацию следующего нового хода).
    if (prev != null && gained <= 0 && !(opts && opts.recordNoGain === false)) folwrNoGainMap[key] = Date.now();
    return { permit: true, elapsed: elapsed, reason: reason, forced: force, key: key, tid: tid };
  }

  function beginFolwrRun(path, tid, key, opts) {
    var d = folwrRunPermit(path, tid, key, opts);
    if (d.permit) {
      folwrRunAtMap[key] = Date.now();
      folwrRunLiveMap[key] = (folwrRunLiveMap[key] || 0) + 1;
    }
    return d;
  }

  // Прогон завершён — в полёте больше нет. Окно треда НЕ снимается: reset(delete) — только
  // при реальном росте базы (markFolwrRunGain), иначе cooldown держится.
  function endFolwrRun(key) {
    if (!key) return;
    var live = (folwrRunLiveMap[key] || 0) - 1;
    if (live > 0) folwrRunLiveMap[key] = live; else delete folwrRunLiveMap[key];
  }

  // РЕАЛЬНЫЙ прирост базы (новые ходы добавлены) — единственное, что снимает окно досрочно.
  function markFolwrRunGain(key) {
    if (!key) return false;
    delete folwrRunAtMap[key];
    delete folwrNoGainMap[key];
    delete folwrRunLastVerdict[key];
    folwrGainSeenAtMap[key] = Date.now();
    return true;
  }

  // BUG-D (act-gsa-turn-order): НАПРАВЛЕНИЕ слияния ходов. Парсер отдаёт ходы oldest-first,
  // база тоже oldest-first, поэтому место incoming зависит от того, что оно из себя представляет:
  //   'prepend' — incoming СТАРШЕ базы (следующая страница пагинации, добор из DOM);
  //   'append'  — incoming НОВЕЕ базы (живой ход, окно открытия, чужой снимок).
  // Литерал обязателен в каждом прод-вызове (grep-пин: applyTurns без него не вызывается);
  // отсутствие литерала трактуется как 'append' — прежнее поведение легаси-песочниц тестов.
  function unionTurnsByDirection(fn, incoming, base, direction) {
    return direction === 'prepend' ? fn(incoming, base) : fn(base, incoming);
  }

  // Применяет готовые turns к базе + эмит (единая точка для folwr-open и пагинации).
  // bodyText — СЫРОЕ тело ответа (O-27): по нему решается, что тело — форма мусора.
  // direction — см. unionTurnsByDirection: куда встаёт incoming относительно lastFullTurns.
  function applyTurns(turns: GsaTurn[], tid?: string, historyComplete?: boolean, bodyText?: string, direction?: string): any {
    if (!turns || turns.length === 0) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('applyTurns', turns, 'reject-empty', tid, { complete: (historyComplete === true) ? 1 : 0 });
      return;
    }
    // O-27 (защитный фикс): та же точная форма мусора, что у mergeTurns — XSSI-префикс
    // Google без полезного payload. Такое тело базой не становится и baseComplete не
    // взводит: historyComplete=true здесь означал бы «история ПОЛНАЯ по сети».
    if (isGarbageBody(bodyText, turns)) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('applyTurns', turns, 'reject', tid, { complete: (historyComplete === true) ? 1 : 0, validation: 'hasUsableTurns=false', reason: 'xssi-prefix' });
      debugLog('log', '[ai-cm-google-search] O-27: форма мусора (XSSI-префикс без полезного payload) — база не тронута' +
        ' (apply, ходов=' + turns.length + ', complete=' + (historyComplete === true ? 1 : 0) + ')');
      return;
    }
    // O-27: контейнеры без содержимого (captcha / «подозрительный трафик» / пустой payload)
    // базой не становятся и baseComplete не взводят.
    if (!hasUsableTurns(turns)) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('applyTurns', turns, 'reject', tid, { complete: (historyComplete === true) ? 1 : 0, validation: 'hasUsableTurns=false' });
      debugLog('log', '[ai-cm-google-search] O-27: тело без непустых ходов — база не тронута' +
        ' (apply, ходов=' + turns.length + ', complete=' + (historyComplete === true ? 1 : 0) + ')');
      return;
    }
    // v1.27 (O-31): поздний ответ чужого разговора (probe/пагинация, стартовавшие до
    // SPA-переключения) в базу текущего не дописывается — только в свой сегмент.
    if (absorbForeignSnapshot(tid, turns, historyComplete)) {
      if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('applyTurns', turns, 'foreign-not-applied', tid, { complete: (historyComplete === true) ? 1 : 0 });
      return;
    }
    activateThread(tid);
    // O-32: снимок применяется МОНОТОННО — «накопитель ∪ снимок», а не замена.
    // Живой дефект (16:47:48): при SPA-возврате снимок нёс ход-обёртку (null + 'Ответ в
    // режиме ИИ …'), а сегмент кэша — тот же ход формой сети; замена/сырой ключ складывали
    // обе формы (6 → 12 ходов → 18 сообщений, textLen 24764, бейдж 4.4% → 9%). Слияние по
    // КАНОНИЧЕСКОМУ ключу (mergeTurnsMonotone = id + canonicalTurnKeyOf) оставляет у хода
    // ровно одно представление, поэтому повторный снимок того же треда базу не раздувает.
    var unionFn = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsMonotone) ||
      function (a, b) { return a.concat(b); };
    // BUG-M/N: формы входящего списка нормализуются ДО слияния — та же точка, что у
    // mergeTurns: иначе A-only форма хода и её каноническая форма расходятся по ключу.
    turns = closeEchoQuestions(turns);
    lastFullTurns = unionTurnsByDirection(unionFn, turns, lastFullTurns, direction);
    // BUG-E: та же чистка хвоста, что у mergeTurns/mergeStreamTurns: снимок-окно после
    // SPA-возврата склеивает «разорванный» последний ход ДО сборки messages.
    lastFullTurns = dedupeTurnsForCache(lastFullTurns);
    // BUG-H: A-only ход без вопроса в сети/DOM — вопрос из обёртки-эха ответа
    // (идемпотентно, assistantText не меняется). Та же точка, что у mergeTurns.
    function closeEchoQuestions(list) {
      if (!list || !list.length) return list;
      var cf = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.canonicalizeTurnForThread) || null;
      if (!cf) return list;
      var res = [];
      for (var li = 0; li < list.length; li++) {
        var cur = list[li];
        if (cur && cur.userText) { res.push(cur); continue; }
        try { res.push(cf(cur)); } catch (e) { res.push(cur); }
      }
      return res;
    }
    lastFullTurns = closeEchoQuestions(lastFullTurns);
    lastFullMessages = messagesFromTurns(lastFullTurns);
    seedSeenKeys(lastFullTurns);
    lastFullSnapshot = buildDetail(lastFullTurns, lastFullMessages, tid, historyComplete);
    emittedThreadId = tid || '';
    if (tid) cacheSet(tid, { turns: lastFullTurns, messages: lastFullMessages, snapshot: lastFullSnapshot });
    if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('applyTurns', lastFullTurns, 'accept', tid, { complete: (historyComplete === true) ? 1 : 0, emitted: emittedThreadId || '', baseComplete: (lastFullSnapshot && lastFullSnapshot.historyComplete === true) ? 1 : 0, validation: 'hasUsableTurns=true' });
    emitDetail(lastFullSnapshot);
  }

  // Пагинация folwr курсором при открытии: ≤12 страниц, merge по id ходов, лог досбор=N.
  // Первая страница уже применена вызывающим кодом (applyTurns); здесь догружаем хвост по cursor.
  function followFolwrPagination(startUrl, startTurns, tid, firstCursor, gainedIn) {
    if (!startUrl || !firstCursor) return;
    var key = threadAuthKey(tid, startUrl);
    // Гард прогонов на тред (петля GSA, High): окно считается ОТ ЗАПУСКА прогона, поэтому
    // собственные шаги пагинации по 400 мс идут как прежде, а повторный перехваченный
    // /async/folwr того же треда внутри окна прогон не стартует.
    var gate = beginFolwrRun('pagination', tid, key, { gained: (typeof gainedIn === 'number') ? gainedIn : 0 });
    if (!gate.permit) return;
    // BUG-K: чужой тред (поздний хвост после SPA/F5) пагинацию не продолжает — прогон
    // закрывается сразу, окно не остаётся занятым, база чужого треда не растёт.
    if (isForeignThread(tid)) {
      endFolwrRun(key);
      debugLog('log', '[ai-cm-google-search] пагинация чужого треда подавлена: threadId=' + tid);
      return;
    }
    var merged = Array.isArray(startTurns) ? startTurns.slice() : [];
    var mergeFn = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsById) ||
      function (a, b) { return a.concat(b); };
    var extractToken = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.extractContinuationToken) ||
      function () { return null; };

    var added = 0;
    var pages = 0;
    var accounted = 0; // уже зачтённый прирост базы (markFolwrRunGain — ровно на новых ходах)

    // Прирост зачитывается ОДНОЙ точкой (там, где merge реально добавил ходы) — этим же
    // снимается окно треда: следующий прогон после новых ходов стартует без ожидания.
    function accountGain() {
      if (added > accounted) {
        accounted = added;
        markFolwrRunGain(key);
      }
    }

    function finish() {
      activeFolwrInFlight[key] = false;
      endFolwrRun(key);
      if (added > 0) {
        accountGain();
        aiCmGsaLog('[ai-cm-google-search] пагинация folwr: досбор=' + added +
          ' ходов, страниц=' + pages + ', итого=' + lastFullTurns.length);
      } else {
        // v1.25: API-пагинация не добавила ходов → фолбэк Вариант Б.
        // vsDispatch — точка подмены реализации в срез-песочницах тестов; по умолчанию это
        // сам virtualScrollBackfill (см. объявление рядом с реализацией скролла).
        vsDispatch('pagination-empty');
      }
    }

    function step(nextCursor) {
      if (!nextCursor) { finish(); return; }
      // v1.24: circuit-breaker — во время cooldown свои запросы запрещены.
      if (!ownRequestsAllowed()) {
        aiCmGsaLog('[ai-cm-google-search] досбор пропущен: cooldown 429/sorry активен');
        activeFolwrInFlight[key] = false;
        endFolwrRun(key);
        return; // во время cooldown сетевой фолбэк невозможен
      }
      // v1.24: ≤12 страниц за одно открытие (первая уже применена вызывающим кодом).
      if (pages >= FOLWR_MAX_PAGES - 1) {
        if (added > 0) {
          aiCmGsaLog('[ai-cm-google-search] пагинация folwr: лимит страниц, досбор=' + added +
            ', итого=' + lastFullTurns.length);
        }
        activeFolwrInFlight[key] = false;
        endFolwrRun(key);
        return;
      }
      if (activeFolwrInFlight[key]) return; // не слать параллельно тот же тред
      activeFolwrInFlight[key] = true;
      pages++;
      window.fetch(urlWithMstk(startUrl, nextCursor), { credentials: 'include' })
        .then(function (resp) {
          // v1.24: 429//sorry/ → cooldown и немедленный выход из цикла, БЕЗ ретраев.
          if (isSorryResponse(resp && resp.status, resp && resp.url)) {
            triggerSorryCooldown();
            activeFolwrInFlight[key] = false;
            endFolwrRun(key);
            return null;
          }
          if (!resp) return { resp: null, txt: '' };
          // v1.17: тело читаем ВСЕГДА (в т.ч. при не-ok и на коротком ответе) — иначе
          // «пустая страница» неотличима от ошибки, а фолбэк Вариант Б не запускается.
          return resp.text().then(function (t) {
            return { resp: resp, txt: t || '' };
          }, function () { return { resp: resp, txt: '' }; });
        })
        .then(function (page) {
          activeFolwrInFlight[key] = false;
          if (!page) return; // 429//sorry/ → cooldown, цикл уже остановлен
          var txt = page.txt;
          var parsed = parseWithParser(txt);
          var before = merged.length;
          merged = unionTurnsByDirection(mergeFn, parsed.turns, merged, 'prepend');
          var gained = merged.length - before;
          added += gained;
          var cursor = extractToken(txt);
          var pageInfo = describeFolwrPage(page.resp, txt, gained, cursor, nextCursor);
          aiCmGsaLog('[ai-cm-google-search] пагинация folwr шаг ' + pages + ': ' + pageInfo.line);
          debugLog('log', '[ai-cm-google-search] пагинация folwr шаг ' + pages +
            ' raw(' + txt.length + 'B): ' + diagPreview(txt));
          if (gained > 0) {
            if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('pagination', merged, 'submit', tid, { page: pages, gained: gained, kind: pageInfo.cls.kind, cursor: (cursor ? cursor.slice(0, 12) : 'нет') });
            applyTurns(merged, tid, false, txt, 'prepend');
            accountGain();
          } else if (typeof gsaDiagBaseWrite === 'function') {
            gsaDiagBaseWrite('pagination', parsed.turns, 'skip-no-gain', tid, { page: pages, gained: 0, kind: pageInfo.cls.kind, cursor: (cursor ? cursor.slice(0, 12) : 'нет') });
          }
          // v1.17: продолжаем, только если страница дала НОВЫЕ ходы и НОВЫЙ курсор.
          if (pageInfo.cls.canContinue) {
            setTimeout(function () { step(cursor); }, FOLWR_PAGE_DELAY_MS);
          } else {
            finish();
          }
        })
        .catch(function () { activeFolwrInFlight[key] = false; finish(); });
    }

    step(firstCursor);
  }

  // v1.25: Вариант Б — фолбэк «невидимого виртуального скролла». Если API-пагинация
  // не дала результата (курсор не извлечён / пустые страницы), прокручиваем
  // scrollable-контейнер чата к началу (scrollTop = 0), пока растёт scrollHeight.
  // Контейнер на время скролла делается прозрачным (opacity: 0). Новые ходы
  // мержатся в базу по ключу (дедуп), эмит после каждого пополнения.
  var VS_MAX_ITERATIONS: number = 20;
  var VS_STEP_WAIT_MS: number = 800;
  var VS_STALL_LIMIT: number = 3; // итераций без роста scrollHeight = конец истории
  // Петля GSA (High): re-entrancy треда. Нулевой прогон пагинации уходил в невидимый
  // скролл (до ~16 с) БЕЗ гарда, и каждый следующий перехваченный /async/folwr запускал
  // ещё один скролл поверх активного. Флаг — ключ треда активного скролла.
  var vsActive: string | null = null;
  // Точка подмены Варианта Б для срез-песочниц тестов (в браузере — всегда сам скролл).
  // Нужна потому, что заглушка с именем virtualScrollBackfill в песочнице перекрыла бы
  // реальную функцию: bare-идентификатор внутри `with (ctx)` разрешается в пользу ctx.
  var vsDispatch: any = function (reason: any) { return virtualScrollBackfill(reason); };

  function findChatScroller() {
    try {
      var turns = document.querySelectorAll('[data-scope-id="turn"]');
      var anchor = turns.length ? turns[0] : document.querySelector('[data-session-thread-id]');
      var el = anchor;
      while (el && el !== document.body) {
        if (el.scrollHeight > el.clientHeight + 50) return el;
        el = el.parentElement;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function virtualScrollBackfill(reason) {
    // Re-entrancy: невидимый скролл уже идёт (в т.ч. по ДРУГОМУ треду) — второй не стартует.
    if (vsActive) {
      gsaDiagVs('gsa-vs-reentry', { active: vsActive, verdict: 'skip-active', reason: reason });
      return false;
    }
    if (!ownRequestsAllowed()) {
      aiCmGsaLog('[ai-cm-google-search] виртуальный скролл пропущен: cooldown (' + reason + ')');
      return false;
    }
    var scroller: any = findChatScroller();
    if (!scroller) {
      aiCmGsaLog('[ai-cm-google-search] виртуальный скролл: контейнер не найден (' + reason + ')');
      return false;
    }
    var tid = currentThreadId || emittedThreadId || readDomThreadId();
    vsActive = tid || '(пусто)';
    var iterations = 0;
    var stalls = 0;
    var done = false;
    var lastScrollHeight = scroller.scrollHeight;
    var prevOpacity = scroller.style.opacity;
    var prevScrollTop = scroller.scrollTop;
    scroller.style.opacity = '0';
    aiCmGsaLog('[ai-cm-google-search] виртуальный скролл запущен (' + reason + ')');

    function restore() {
      scroller.style.opacity = prevOpacity;
      scroller.scrollTop = prevScrollTop;
    }

    // Терминальные выходы: снять флаг активного скролла (ровно один раз) + вернуть контейнер.
    function finishVs(logLine?: string): void {
      if (done) return;
      done = true;
      vsActive = null;
      restore();
      if (logLine) aiCmGsaLog(logLine);
    }

    function tick() {
      if (iterations >= VS_MAX_ITERATIONS) {
        finishVs('[ai-cm-google-search] виртуальный скролл: лимит итераций, итого=' + lastFullTurns.length);
        return;
      }
      // Смена треда внутри скролла: scrollTop больше НЕ трогаем (иначе чужой тред уезжает
      // в начало своей истории), состояние контейнера не восстанавливаем — сайт сам
      // перестроил вид при смене разговора.
      var tidNow = currentThreadId || '';
      if (tidNow !== (tid || '')) {
        if (done) return;
        done = true;
        vsActive = null;
        gsaDiagVs('gsa-vs-thread-mismatch', { expected: tid || '', actual: tidNow, verdict: 'abort', reason: reason });
        aiCmGsaLog('[ai-cm-google-search] виртуальный скролл прерван: тред сменился (' +
          (tid || '(пусто)') + ' → ' + (tidNow || '(пусто)') + ')');
        return;
      }
      iterations++;
      scroller.scrollTop = 0; // сайт подгружает старые сообщения при подходе к верху
      setTimeout(function () {
        try {
          var h = scroller.scrollHeight;
          if (window.GoogleFolwrUtils && window.GoogleFolwrUtils.extractTurnsFromDocument) {
            var domTurns = window.GoogleFolwrUtils.extractTurnsFromDocument(document);
            if (domTurns.length > lastFullTurns.length) {
              var mergeFn = window.GoogleFolwrUtils.mergeTurnsByKey || function (a, b) { return a.concat(b); };
              if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('scroll-backfill', domTurns, 'submit', tid, { iterations: iterations, stalls: stalls, domTurns: domTurns.length, baseTurns: lastFullTurns.length });
              // O-32: DOM-добор НЕ доказывает полноту истории — вердикт полноты выносит
              // только probe-классификатор (classifyFolwrContinuation → applyTurns(..., true)).
              // Здесь стоял вызов без третьего аргумента: полнота бралась ДЕФОЛТОМ
              // (buildDetail: historyComplete !== false), и baseComplete взводился по
              // добору из DOM — гейт автоэкспорта видел «полную» историю там, где её никто
              // не подтверждал. Явный false: база растёт, вердикт полноты не выдумывается.
              // BUG-D: страница пагинации СТАРШЕ базы → добор встаёт в голову.
              applyTurns(unionTurnsByDirection(mergeFn, domTurns, lastFullTurns, 'prepend'), tid, false, undefined, 'prepend');
              stalls = 0;
            } else {
              stalls++;
            }
          } else {
            stalls++;
          }
          if (h === lastScrollHeight && stalls >= VS_STALL_LIMIT) {
            finishVs('[ai-cm-google-search] виртуальный скролл завершён: итого=' + lastFullTurns.length + ' ходов');
            return;
          }
          if (h !== lastScrollHeight) stalls = 0;
          lastScrollHeight = h;
          tick();
        } catch (e) { finishVs(); }
      }, VS_STEP_WAIT_MS);
    }
    tick();
    return true;
  }

  // v1.26: probe-полнота. Если распарсено == DOM-контейнеров и курсор есть — тихий
  // probe-шаг пагинации с курсором (без скролла, по аналогии с тихим циклом Gemini).
  // v1.17: полнота решается по СОДЕРЖИМОМУ страницы (describeFolwrPage), а не по её длине:
  // новых ходов нет / тот же курсор / пустое тело при ok → ПОЛНАЯ=true и baseComplete=true
  // (итог виден в обычной строке folwr-open, которая печатается всегда); +ходов>0 и новый
  // курсор → продолжать тихий цикл (кап 10 шагов). Детальные логи probe — под debugLog.
  var FOLWR_PROBE_MAX_STEPS: number = 10;
  var probedTids: Record<string, boolean> = {}; // v43: гард «один probe на threadId» (handshake-реэмит / собственный probe-запрос не перезапускают probe)
  // BUG-L: доказанная полнота по треду — вердикт buildDetail не регрессирует поздним open
  // с historyComplete=0. Размер ограничен (см. buildDetail), ключи — те же threadId.
  var completedTids: Record<string, boolean> = Object.create(null);

  // v1.18 (F5): состояние probe-полноты наружу (MAIN → ISOLATED через CustomEvent, как
  // у ai-cm-full-history). Нужен ровно для ярлыка причины skip автоэкспорта: пока probe
  // в полёте, у GSA нет вердикта полноты → 'probe-running', а не общий 'not-complete'.
  // Сам вердикт полноты по-прежнему один — historyComplete снимка.
  function emitProbeState(running, tid) {
    try {
      window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.gsaProbeState, {
        detail: { running: running === true, threadId: tid || '' }
      }));
    } catch (e) { /* ignore */ }
  }

  function probeFolwrCompleteness(startUrl, startTurns, tid, firstCursor, gainedIn, domTurnsIn) {
    // Гард прогонов на тред (петля GSA, High): тот же словарь, что и у пагинации/дубля
    // открытия. Подавлённый прогон НЕ взводит probedTids — «не выполнялся» остаётся правдой,
    // и probe своего шанса не теряет.
    var gateKey = threadAuthKey(tid, startUrl);
    var gate = beginFolwrRun('probe', tid, gateKey, { gained: (typeof gainedIn === 'number') ? gainedIn : 0 });
    if (!gate.permit) return;
    // BUG-K: чужой тред probe не запускает и не взводит probe-running (флаг ставится ДО
    // emitProbeState(true)); прогон закрывается, probedTids не сжигается.
    if (isForeignThread(tid)) {
      endFolwrRun(gateKey);
      debugLog('log', '[ai-cm-google-search] probe чужого треда подавлен: threadId=' + tid);
      return;
    }
    if (probedTids[tid]) {
      endFolwrRun(gateKey);
      debugLog('log', '[ai-cm-google-search] probe пропущен: уже выполнялся для threadId=' + tid);
      return;
    }
    probedTids[tid] = true;
    aiCmGsaLog('[ai-cm-google-search] probe запущен: threadId=' + tid);
    emitProbeState(true, tid); // v1.18: probe в полёте — content.js отличает probe-running от not-complete
    // BUG-I: busy/fetch-hang не оставляют флаг probe-running навсегда — watchdog завершает
    // прогон неполным, снимает флаг и разрешает повторный probe на следующем открытии.
    var PROBE_WATCHDOG_MS = 5000;
    var watchdog = setTimeout(function () {
      finish('watchdog-timeout', false);
    }, PROBE_WATCHDOG_MS);
    var key = gateKey;
    var merged = Array.isArray(startTurns) ? startTurns.slice() : [];
    var mergeFn = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsById) ||
      function (a, b) { return a.concat(b); };
    var extractToken = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.extractContinuationToken) ||
      function () { return null; };
    // BUG-J-2: probe пересобирает merged и пишет его в базу, а сетевой ответ приходит в
    // сыром порядке снимка (new→old). Выравниваем пересобранный список по живому DOM тем
    // же хелпером, что и open-путь; состав ходов не меняется, только направление.
    function normalizeOrder(list) {
      var dom = Array.isArray(domTurnsIn) ? domTurnsIn : [];
      if (dom.length === 0) return list;
      if (window.GoogleFolwrUtils && typeof window.GoogleFolwrUtils.orderTurnsByDom === 'function') {
        return window.GoogleFolwrUtils.orderTurnsByDom(list, dom).turns;
      }
      return list;
    }
    var steps = 0;
    var busyRetries = 0; // BUG-I: ограниченный ретрай занятого ключа вместо «тихого» return
    var BUSY_RETRY_MAX = 5;
    var addedTotal = 0;
    var accounted = 0; // уже зачтённый прирост базы (markFolwrRunGain — ровно на новых ходах)
    var done = false;
    // O-27 (защитный фикс): тело последнего шага probe — для проверки формы мусора на
    // финальном applyTurns (в probe этот путь всегда завершает базу вердиктом ПОЛНАЯ).
    var lastBody = '';

    // Прирост зачитывается ОДНОЙ точкой (там, где merge реально добавил ходы): этим же
    // снимается окно треда — после новых ходов следующий прогон стартует без ожидания.
    function accountGain() {
      if (addedTotal > accounted) {
        accounted = addedTotal;
        markFolwrRunGain(key);
      }
    }

    // v43: итоговая строка folwr-open печатается на ВСЕХ выходах.
    // complete=true → applyTurns(..., true) (baseComplete=true); иначе база не трогается.
    function finish(reason, complete) {
      if (done) return;
      done = true;
      clearTimeout(watchdog);
      activeFolwrInFlight[key] = false;
      // BUG-I: неполный прогон не сжигает единственный шанс треда — следующий open повторит probe.
      if (complete !== true) delete probedTids[tid];
      if (complete) {
        // BUG-J-2: probe ничего не добавил (cursor-repeat) — пересобранный merged несёт
        // сырой порядок ответа и перезаписывал уже выровненную базу. addedTotal=0 значит,
        // что новых ходов нет: пишем ТЕКУЩУЮ базу, а не пересборку. При приросте merged
        // выравнивается по живому DOM (normalizeOrder), затем уходит в базу.
        var finalTurns = (addedTotal === 0) ? lastFullTurns : normalizeOrder(merged);
        if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('probe', finalTurns, 'submit-final', tid, { complete: 1, addedTotal: addedTotal, steps: steps, reason: reason });
        // BUG-D: probe завершает прогон ХРОНОЛОГИЧЕСКИМ merged (он начинался с startTurns и
        // наращивался догрузками в голову) — он и есть голова базы; ходы, которых в merged нет
        // (живой ход, пришедший пока probe шёл), остаются в хвосте.
        applyTurns(finalTurns.length > 0 ? finalTurns : lastFullTurns, tid, true, lastBody, 'prepend');
      } else if (typeof gsaDiagBaseWrite === 'function') {
        gsaDiagBaseWrite('probe', merged, 'skip-incomplete', tid, { complete: 0, addedTotal: addedTotal, steps: steps, reason: reason });
      }
      accountGain();
      endFolwrRun(key);
      // v1.18 (F1): вердикт probe-классификатора уходит в content.js ОДНОЙ точкой —
      // applyTurns(..., true) → buildDetail(historyComplete=true) → событие
      // ai-cm-full-history → content.js baseComplete=1 (гейт shouldSkipAutoExport).
      // Отдельного дублирующего вердикта у content.js нет.
      emitProbeState(false, tid);
      aiCmGsaLog('[ai-cm-google-search] folwr-open: ходов=' + lastFullTurns.length +
        ', DOM-контейнеров=' + document.querySelectorAll('[data-scope-id="turn"]').length +
        ', probe +ходов=' + addedTotal +
        ', шагов=' + steps +
        ', ПОЛНАЯ=' + !!complete +
        ', threadId=' + tid);
      debugLog('log', '[ai-cm-google-search] probe завершён: reason=' + reason);
    }

    function step(cursor) {
      if (!cursor) { finish('курсор исчерпан', true); return; }
      if (steps >= FOLWR_PROBE_MAX_STEPS) { finish('лимит шагов', true); return; }
      // v1.24: circuit-breaker — во время cooldown свои запросы запрещены.
      if (!ownRequestsAllowed()) {
        debugLog('log', '[ai-cm-google-search] probe прерван: cooldown 429/sorry');
        finish('cooldown-429-sorry', false);
        return;
      }
      if (activeFolwrInFlight[key]) {
        // BUG-I: busy-ветка раньше делала return без finish — флаг probe-running висел вечно.
        if (busyRetries >= BUSY_RETRY_MAX) { finish('inflight-suppressed', false); return; }
        busyRetries++;
        setTimeout(function () { step(cursor); }, FOLWR_PAGE_DELAY_MS);
        return;
      }
      busyRetries = 0;
      activeFolwrInFlight[key] = true;
      steps++;
      var pageUrl = urlWithMstk(startUrl, cursor);
      window.fetch(pageUrl, { credentials: 'include' })
        .then(function (resp) {
          if (done) return null; // watchdog уже завершил probe — поздний ответ не пишет базу
          if (isSorryResponse(resp && resp.status, resp && resp.url)) {
            triggerSorryCooldown();
            activeFolwrInFlight[key] = false;
            finish('429/sorry', false);
            return null;
          }
          if (!resp) return { resp: null, txt: '' };
          // v1.17: тело читаем ВСЕГДА — и при не-ok, и на коротком ответе. Прежний гейт
          // `txt.length <= 100000` объявлял короткую страницу «пустой» до разбора.
          return resp.text().then(function (t) {
            return { resp: resp, txt: t || '' };
          }, function () { return { resp: resp, txt: '' }; });
        })
        .then(function (page) {
          if (!page) return; // 429//sorry/ → cooldown, probe уже завершён
          activeFolwrInFlight[key] = false;
          var txt = page.txt;
          lastBody = txt; // O-27: тело шага probe — вход проверки формы мусора
          var parsed = parseWithParser(txt);
          var before = merged.length;
          merged = unionTurnsByDirection(mergeFn, parsed.turns, merged, 'prepend');
          var added = merged.length - before;
          addedTotal += added;
          merged = normalizeOrder(merged);
          var next = extractToken(txt);
          var pageInfo = describeFolwrPage(page.resp, txt, added, next, cursor);
          // v1.17: детальный лог ответа страницы продолжения: статус, ok, длина, разбор,
          // число новых ходов, курсор (новый/повтор) и raw-превью тела + finalUrl.
          aiCmGsaLog('[ai-cm-google-search] probe шаг ' + steps + ': ' + pageInfo.line);
          debugLog('log', '[ai-cm-google-search] probe шаг ' + steps + ': +ходов=' + added +
            ' всего=' + merged.length + ' raw(' + txt.length + 'B): ' + diagPreview(txt));
          if (added > 0) {
            if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('probe', merged, 'submit', tid, { step: steps, added: added, kind: pageInfo.cls.kind, cursor: (next ? next.slice(0, 12) : 'нет') });
            applyTurns(merged, tid, false, txt, 'prepend');
            accountGain();
          } else if (typeof gsaDiagBaseWrite === 'function') {
            gsaDiagBaseWrite('probe', parsed.turns, 'skip-no-gain', tid, { step: steps, added: 0, kind: pageInfo.cls.kind, cursor: (next ? next.slice(0, 12) : 'нет') });
          }
          // v1.17: полнота по содержимому. Нет новых ходов / тот же курсор / пустое тело при
          // ok → истории больше нет → ПОЛНАЯ=true. Продолжаем только при новых ходах и НОВОМ курсоре.
          if (pageInfo.cls.complete) { finish('probe-' + pageInfo.cls.kind, true); return; }
          if (!pageInfo.cls.canContinue) { finish('probe-' + pageInfo.cls.kind, false); return; }
          setTimeout(function () { step(next); }, FOLWR_PAGE_DELAY_MS);
        })
        .catch(function () { activeFolwrInFlight[key] = false; finish('ошибка сети', false); });
    }

    step(firstCursor);
  }

  // Активная загрузка истории: пассивный folwr при открытии старого чата в Network не
  // ловится (фильтр пуст) — расширение пере-запрашивает последний зафиксированный шаблон
  // GET /async/folwr. Ответ обработается тем же перехваченным обработчиком folwr-open.
  function activeLoadFolwr(reason) {
    if (!lastFolwrOpenUrl) return;
    // v1.24: circuit-breaker — рефетч истории запрещён во время cooldown 429/sorry.
    if (!ownRequestsAllowed()) {
      aiCmGsaLog('[ai-cm-google-search] активная загрузка пропущена: cooldown 429/sorry (' + reason + ')');
      return;
    }
    var tid = readDomThreadId() || currentThreadId || emittedThreadId;
    var key = threadAuthKey(tid, lastFolwrOpenUrl);
    // сериализация активных folwr по threadId|authuser: не слать параллельно тот же тред.
    if (activeFolwrInFlight[key]) return;
    // гонка: если пассивный folwr того же threadId|authuser пришёл <3с назад — не дёргаем активный.
    if (Date.now() - (lastPassiveFolwrTs[key] || 0) < 3000) {
      aiCmGsaLog('[ai-cm-google-search] активная загрузка пропущена: пассивный folwr <3с (' + reason + ')');
      return;
    }
    activeFolwrInFlight[key] = true;
    aiCmGsaLog('[ai-cm-google-search] активная загрузка истории по шаблону folwr (' + reason + ')');
    try {
      window.fetch(lastFolwrOpenUrl, { credentials: 'include' })
        .catch(function () { })
        .then(function () { activeFolwrInFlight[key] = false; });
    } catch (e) { activeFolwrInFlight[key] = false; }
  }

  // ---- применение кэша при смене threadId (SPA-возврат без сети) ----
  function checkThreadSwitch() {
    var tid = readDomThreadId();
    if (!tid) {
      // O-27/O-32 (диагностика): несброс — в DOM нет threadId (сервисная страница/поиск).
      // Антиспам: опрос идёт раз в 1с, строка печатается только на смену сигнатуры.
      var sigNoDom = 'no-thread-dom|' + (baseThreadId || '');
      if (typeof lastDiagSwitchSig === 'string' && sigNoDom !== lastDiagSwitchSig) {
        lastDiagSwitchSig = sigNoDom;
        if (typeof gsaDiagState === 'function') gsaDiagState('checkThreadSwitch', 'no-reset', 'no-thread-dom', {});
      }
      return;
    }
    // v1.27 (O-31): «без смены» — только когда и активный тред, и принадлежность базы
    // совпадают с DOM. Иначе (база осталась у другого разговора) — ре-синхронизация.
    if (tid === currentThreadId && tid === baseThreadId) {
      var sigSame = 'same|' + tid;
      if (typeof lastDiagSwitchSig === 'string' && sigSame !== lastDiagSwitchSig) {
        lastDiagSwitchSig = sigSame;
        if (typeof gsaDiagState === 'function') gsaDiagState('checkThreadSwitch', 'no-reset', 'same-thread', { from: tid, to: tid });
      }
      return false;
    }
    // threadId сменился
    var prevSwitchTid = currentThreadId || '';
    currentThreadId = tid;
    probedTids = {}; // v43: сброс гарда «один probe на threadId» при смене треда
    // O-27/O-32 (диагностика): причина сброса — смена threadId в DOM; cache — был ли сегмент.
    if (typeof gsaDiagState === 'function') gsaDiagState('checkThreadSwitch', 'switching', 'thread-id-switch', { from: prevSwitchTid || '(пусто)', to: tid, cache: threadCache.has(tid) ? 1 : 0 });
    // v1.27 (O-31): смена разговора → активная база переключается на сегмент нового
    // threadId (или сбрасывается, если сегмента нет). Ходы прежнего разговора в новый
    // не переносятся и в экспорт/pct не попадают.
    activateThread(tid);
    var cached = threadCache.get(tid);
    if (cached && cached.snapshot) {
      lastFullTurns = (cached.turns || []).slice();
      lastFullMessages = (cached.messages || []).slice();
      lastFullSnapshot = cached.snapshot;
      emittedThreadId = tid;
      aiCmGsaLog('[ai-cm-google-search] threadId сменился → эмит кэша (' + tid + ')');
      emitDetail(lastFullSnapshot);
    } else {
      // нет кэша — сбрасываем базу и пытаемся активно догрузить историю
      lastFullTurns = [];
      lastFullMessages = [];
      lastFullSnapshot = null;
      seenKeys = {};
      emittedThreadId = '';
      aiCmGsaLog('[ai-cm-google-search] threadId сменился → кэша нет (' + tid + ')');
      activeLoadFolwr('thread-switch:' + tid);
    }
    return true;
  }

  // ---- инициализация/опрос threadId ----
  currentThreadId = readDomThreadId();
  baseThreadId = currentThreadId; // v1.27 (O-31): база с самого старта привязана к разговору страницы
  // ESM (Roadmap Ph2): импорт setIntervalVisible статический; фолбэк не нужен.
  var aiCmPoll: any = setIntervalVisible;
  aiCmPoll(function () {
    checkThreadSwitch();
  }, 1000);

  // ---- 1. Перехват window.fetch ----
  var origFetch: typeof fetch = window.fetch;

  window.fetch = function (input: any, init: any) {
    var url = '';
    try { url = (typeof input === 'string') ? input : (input && input.url) || ''; } catch (e) { swallow(e, 'gsa:fetch-url-read'); }
    var method = '';
    try { method = (init && init.method) ? String(init.method).toUpperCase() : 'GET'; } catch (e) { swallow(e, 'gsa:fetch-method-read'); }

    var isFolwr = url.indexOf('/folwr') !== -1;
    var isFolif = url.indexOf('/folif') !== -1;
    var isOpenFolwr = url.indexOf('/async/folwr') !== -1;

    var promise;
    // onfreeze: синхронный бросок нативного fetch гасится в fetchGuarded
    try { promise = fetchGuarded(origFetch, this, arguments); } catch (e) { return Promise.reject(e); }

    // v1.24: детект антилимита на ЛЮБОМ перехваченном ответе (страницы или нашем):
    // status 429 или итоговый URL содержит /sorry/ → cooldown собственных запросов.
    try {
      promise.then(function (resp) {
        try {
          if (isSorryResponse(resp && resp.status, resp && resp.url)) triggerSorryCooldown();
        } catch (e) { swallow(e, 'gsa:sorry-detect-fetch'); }
      }, function () { });
    } catch (e) { swallow(e, 'gsa:fetch-then-hook'); }

    if ((isFolwr || isFolif) && !isOpenFolwr) {
      var isFull = isFolwr;
      promise.then(function (resp) {
        try {
          // Наблюдение (ii) живой приёмки GSA 2026-09-26 11:27–11:34: fetch folwr упёрся
          // в CORS/303 consent-редирект Google (гарды O-27/O-31/O-32 целы — мусорного
          // экспорта и краша нет), но событие было НЕВИДИМО в логах. Строка ниже —
          // read-only телеметрия ТОЧКИ ОТВЕТА: только поля response, ни одного изменения
          // базы/экспорта. Печатается под гейтом aiCmDebug (как O-27 captcha, воспроизведение
          // по требованию невозможно — верификация при следующем естественном срабатывании).
          // Точка намеренно ПОСЛЕ получения response и ДО чтения тела (resp.clone().text()):
          // consent-редирект виден даже тогда, когда тело не читается вовсе.
          if (typeof aiCmDiagLine === 'function' && aiCmDiagOn()) {
            var fetchRedirected = !!(resp && resp.redirected);
            var fetchType = (resp && resp.type) || '';
            var fetchStatus = (resp && resp.status) || 0;
            var fetchFinalUrl = (resp && resp.url) || url;
            var fetchFinalHost = '';
            try { fetchFinalHost = new URL(fetchFinalUrl).host; } catch (eHost) { fetchFinalHost = ''; }
            aiCmDiagLine('gsa-fetch-telemetry', {
              point: isFull ? 'folwr' : 'folif',
              threadId: currentThreadId || emittedThreadId || '',
              redirected: fetchRedirected,
              status: fetchStatus,
              type: fetchType,
              finalUrlHost: fetchFinalHost,
              verdict: (fetchRedirected === true || fetchType === 'opaqueredirect' || fetchStatus === 303)
                ? 'consent-redirect-candidate' : 'normal'
            });
          }
          if (resp && resp.ok) {
            // v1.5.2: фиксируем время пассивного folwr/folif (ключ threadId|authuser),
            // чтобы активная загрузка не дёргалась сразу после него (<3с).
            lastPassiveFolwrTs[threadAuthKey(currentThreadId || emittedThreadId, url)] = Date.now();
            resp.clone().text().then(function (txt) {
              var model = extractModel(txt);
              if (model) detectedModelSlug = model;
              var parsed = parseWithParser(txt);
              if (parsed.turns.length > 0) {
                // O-27/O-32 (диагностика): путь записи — пассивный folwr (полный) / folif (чанк).
                if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite(isFull ? 'passive-folwr' : 'passive-folif', parsed.turns, 'submit', parsed.threadId, { url: rawSnippet(url, 80), bodyLen: (txt ? txt.length : 0) });
                mergeTurns(parsed.turns, isFull, parsed.threadId, txt); if (typeof gsaProbeAfterPassiveSnapshot === 'function') gsaProbeAfterPassiveSnapshot(isFull, url, parsed.turns, parsed.threadId, txt);
              } else if (typeof gsaDiagBaseWrite === 'function') {
                gsaDiagBaseWrite(isFull ? 'passive-folwr' : 'passive-folif', parsed.turns, 'skip-no-turns', parsed.threadId, { url: rawSnippet(url, 80), bodyLen: (txt ? txt.length : 0) });
              }
            }).catch(function () { });
          }
        } catch (e) { /* ignore */ }
        return resp;
      }, function () { });
    }

    // GET /async/folwr — полная история
    if (isOpenFolwr && method !== 'POST') {
      try { lastFolwrOpenUrl = url; } catch (e) { /* ignore */ }
      promise.then(function (resp) {
        if (resp && resp.ok) {
          resp.clone().text().then(function (txt) {
            // v1.17: гейт по длине (было `txt.length > 100000`) убран — короткий ответ folwr
            // тоже разбирается, иначе «пустая страница» неотличима от «ходов нет».
            if (txt) {
              var model = extractModel(txt);
              if (model) detectedModelSlug = model;
              try {
                var parsed = parseWithParser(txt);
                var tid = parsed.threadId || readDomThreadId();
                // BUG-K: принадлежность ответа активному разговору решается ОДИН раз — до
                // любых решений о приросте/хвосте (снимок чужого треда базу не меняет).
                var foreignOpen = isForeignThread(tid);
                // v1.27 (O-31): чужой ответ не подменяет активный разговор даже своим tid
                if (tid && !foreignOpen) currentThreadId = tid;
                if (parsed && parsed.turns && parsed.turns.length > 0) {
                  // v1.5.2: полнота folwr vs DOM. Сравниваем счётчик turn-контейнеров
                  // снимка folwr с числом turn-контейнеров в живом DOM. Если DOM больше —
                  // folwr обрезан → досбор: merge хвоста/головы из DOM. Критерий «ПОЛНАЯ» —
                  // только при совпадении счётчиков.
                  var folwrTurnCount = 0;
                  if (window.GoogleFolwrUtils && window.GoogleFolwrUtils.countTurnContainers) {
                    folwrTurnCount = window.GoogleFolwrUtils.countTurnContainers(txt);
                  }
                  var domTurnCount = 0;
                  try { domTurnCount = document.querySelectorAll('[data-scope-id="turn"]').length; } catch (e) { swallow(e, 'gsa:dom-turn-count'); }
                  var domTurns = [];
                  if (window.GoogleFolwrUtils && window.GoogleFolwrUtils.extractTurnsFromDocument) {
                    domTurns = window.GoogleFolwrUtils.extractTurnsFromDocument(document);
                  }
                  var baseTurns = parsed.turns;
                  var mergedTurns = baseTurns;
                  var dopasbor = 0;
                  if (domTurnCount > folwrTurnCount && domTurns.length > 0) {
                    var mergeFn = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsByKey) || function (a, b) { return a.concat(b); };
                    // BUG-D: досбор идёт В ГОЛОВУ и работает при допущении «DOM = весь тред»:
                    // domTurns хронологичны и содержат весь видимый тред, baseTurns — их
                    // подмножество (счётчик DOM больше). Живой ход, который уже есть в DOM, но
                    // ещё не попал в снимок folwr, оказывается в ХВОСТЕ (он новее всех ходов
                    // снимка), а не теряется и не уезжает в старый конец.
                    mergedTurns = unionTurnsByDirection(mergeFn, domTurns, baseTurns, 'prepend');
                    dopasbor = mergedTurns.length - baseTurns.length;
                  }
                  // v1.5.2+ «ПОЛНАЯ» только при «курсора нет И folwr>=DOM».
                  // Курсор — скрытый div data-mstk (старый формат) / srtst-подобный токен.
                  var folwrCursor = null;
                  if (window.GoogleFolwrUtils && window.GoogleFolwrUtils.extractContinuationToken) {
                    folwrCursor = window.GoogleFolwrUtils.extractContinuationToken(txt);
                  }
                  var historyComplete = (!folwrCursor) && (domTurnCount <= folwrTurnCount);

                  // v1.5.2: guard от сжатия базы — floor по threadId, union вместо замены.
                  // Повторный folwr-open того же threadId не должен уменьшать уже
                  // накопленную базу (например, урезанный ответ активной загрузки).
                  if (emittedThreadId === tid && lastFullTurns.length > mergedTurns.length) {
                    var unionFn = (window.GoogleFolwrUtils && window.GoogleFolwrUtils.mergeTurnsById) ||
                      function (a, b) { return a.concat(b); };
                    mergedTurns = unionTurnsByDirection(unionFn, mergedTurns, lastFullTurns, 'append');
                    aiCmGsaLog('[ai-cm-google-search] база сжата — сохранён максимум (' +
                      mergedTurns.length + ' ходов)');
                  }

                  // BUG-G: A-only ход — вопрос из DOM-пузыря (эхо-валидация) узким fill-only
                  // добором по каноническому ключу ДО записи базы; досбор выше не меняется.
                  if (window.GoogleFolwrUtils && typeof window.GoogleFolwrUtils.fillMissingUserText === 'function') {
                    mergedTurns = window.GoogleFolwrUtils.fillMissingUserText(mergedTurns, domTurns);
                  }

                  // BUG-J: холодная загрузка — счётчики снимка и DOM совпали, добора нет, и в
                  // базу уходил порядок самого снимка (new→old): messages[0] — последний ход.
                  // Живой DOM хронологичен, поэтому выравниваем список по нему ДО записи базы;
                  // состав ходов хелпер не меняет — только направление. Вердикт и число
                  // сопоставлений уходят в gsaDiagBaseWrite ниже.
                  var orderVerdict = 'none';
                  var orderMatched = 0;
                  if (window.GoogleFolwrUtils && typeof window.GoogleFolwrUtils.orderTurnsByDom === 'function') {
                    var orderedTurns = window.GoogleFolwrUtils.orderTurnsByDom(mergedTurns, domTurns);
                    mergedTurns = orderedTurns.turns;
                    orderVerdict = orderedTurns.verdict;
                    orderMatched = orderedTurns.matched;
                  }

                  var openKey = threadAuthKey(tid, url);
                  // Прирост считается ДО записи: applyTurns присваивает lastFullTurns новый
                  // массив, поэтому после вызова разницу уже не измерить.
                  // BUG-E: и ДО чистки dedupeTurnsForCache внутри applyTurns — openGained это
                  // диагностика прироста, а не счётчик финальной базы (она может стать меньше).
                  // BUG-K: у чужого треда прироста НЕТ — 24−5 это разница с чужим снимком, а не
                  // рост базы; иначе гард снимал окно и хвост стартовал повторно.
                  var openGained = foreignOpen ? 0 : mergedTurns.length - lastFullTurns.length;
                  // BUG-K: прирост чужого треда не зачитывается, гард окна не консультируется.
                  // Проверка foreignOpen стоит ДО markFolwrRunGain/folwrRunPermit.
                  if (!foreignOpen && openGained > 0) markFolwrRunGain(openKey);
                  var openGate = (!foreignOpen && openGained > 0)
                    ? folwrRunPermit('open', tid, openKey, { gained: openGained, growthPriority: true, recordNoGain: false })
                    : null;
                  var openTailAllowed = !(openGate && !openGate.permit);
                  // O-27/O-32 (диагностика): путь записи — folwr-open (GET /async/folwr):
                  // распарсено, контейнеры folwr/DOM, досбор, курсор, вердикт ПОЛНАЯ,
                  // принадлежность треду (foreign) и решение о хвосте (tail).
                  if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('open', mergedTurns, 'submit', tid, { parsed: baseTurns.length, folwrContainers: folwrTurnCount, domContainers: domTurnCount, dopasbor: dopasbor, complete: historyComplete ? 1 : 0, cursor: (folwrCursor ? folwrCursor.slice(0, 12) : 'нет'), bodyLen: (txt ? txt.length : 0), order: orderVerdict, orderMatched: orderMatched, foreign: foreignOpen ? 1 : 0, tail: (folwrCursor && openTailAllowed && !foreignOpen) ? 'start' : 'skip', gained: openGained });
                  // BUG-D: окно открытия — это ХВОСТ треда (свежайшая страница), поэтому оно
                  // дописывается в конец уже накопленной базы, а не подменяет её голову.
                  applyTurns(mergedTurns, tid, historyComplete, txt, 'append');

                  // v1.5.2: антиспам — печатаем folwr-open только при изменении сигнатуры.
                  var sig = [baseTurns.length, folwrTurnCount, domTurnCount, dopasbor,
                  lastFullTurns.length, (folwrCursor ? folwrCursor.slice(0, 12) : 'нет'),
                    historyComplete, tid].join('|');
                  if (sig !== lastFolwrSig) {
                    lastFolwrSig = sig;
                    aiCmGsaLog('[ai-cm-google-search] folwr-open: распарсено=' + baseTurns.length +
                      ', folwr-контейнеров=' + folwrTurnCount +
                      ', DOM-контейнеров=' + domTurnCount +
                      ', досбор=' + dopasbor +
                      ', видимых ходов=' + lastFullTurns.length +
                      ', курсор=' + (folwrCursor ? folwrCursor.slice(0, 12) : 'нет') +
                      ', ПОЛНАЯ=' + historyComplete +
                      ', threadId=' + tid);
                  }

                  // Петля GSA (High): дорогой хвост открытия (пагинация курсором / probe)
                  // стартует только при свободном окне треда. Приём данных выше (applyTurns)
                  // гардом НЕ гейтится — потерять ходы он не может по построению.
                  // BUG-K: решение openGate/openTailAllowed принято выше — ДО записи базы и
                  // едино для диагностики, гарда и запуска хвоста.
                  if (!openTailAllowed) {
                    debugLog('log', '[ai-cm-google-search] хвост открытия (пагинация/probe) подавлен гардом петли: threadId=' + tid);
                  }

                  // v1.26: если распарсено == DOM-контейнеров и курсор есть — тихий probe
                  // полноты (без скролла). Иначе — прежняя пагинация курсором.
                  if (folwrCursor && openTailAllowed && !foreignOpen) {
                    if (baseTurns.length === domTurnCount) {
                      probeFolwrCompleteness(url, mergedTurns, tid, folwrCursor, openGained, domTurns);
                    } else {
                      followFolwrPagination(url, mergedTurns, tid, folwrCursor, openGained);
                    }
                  }
                } else {
                  // v1.17: страница без ходов — печатаем фактическое содержимое (статус, длина,
                  // курсор, raw-превью), чтобы отличать «истории нет» от ошибки/смены формата.
                  var openPageInfo = describeFolwrPage(resp, txt, 0, null, null);
                  aiCmGsaLog('[ai-cm-google-search] folwr-open: ходов не распарсено, ' + openPageInfo.line);
                  debugLog('log', '[ai-cm-google-search] folwr-open raw(' + txt.length + 'B): ' + diagPreview(txt));
                  // O-27/O-32 (диагностика): тело folwr-open БЕЗ ходов — первый байтовый след
                  // мусора captcha (`)]}' [""]`): путь, вердикт парсера и первые 100 символов.
                  if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('open', [], 'no-turns-parsed', tid, { bodyLen: (txt ? txt.length : 0), head: (typeof aiCmDiagHead === 'function') ? aiCmDiagHead(txt, 100) : String(txt || '').slice(0, 100), kind: openPageInfo.cls.kind, status: (resp && resp.status) || 0, ok: (resp && resp.ok) ? 1 : 0 });
                }
              } catch (e) {
                aiCmGsaLog('[ai-cm-google-search] folwr-open: ошибка:', e && e.message);
              }
            }
          }).catch(function () { });
        }
      }).catch(function () { });
    }

    return promise;
  };

  // ---- 2. Перехват XMLHttpRequest ----
  var OrigXHR: typeof XMLHttpRequest = window.XMLHttpRequest;
  if (OrigXHR) {
    var origOpen = OrigXHR.prototype.open;
    var origSend = OrigXHR.prototype.send;

    OrigXHR.prototype.open = function (method, url) {
      try {
        this.__aiCmUrl = String(url || '');
        this.__aiCmMethod = String(method || 'GET');
      } catch (e) {
        this.__aiCmUrl = '';
        this.__aiCmMethod = 'GET';
      }
      return origOpen.apply(this, arguments);
    };

    OrigXHR.prototype.send = function (body) {
      var url = '';
      try { url = this.__aiCmUrl || ''; } catch (e) { swallow(e, 'gsa:xhr-state-read'); }
      var method = '';
      try { method = (this.__aiCmMethod || 'GET').toUpperCase(); } catch (e) { swallow(e, 'gsa:xhr-method-read'); }

      var isFolwr = url.indexOf('/folwr') !== -1;
      var isFolif = url.indexOf('/folif') !== -1;

      // v1.24: детект антилимита на любом XHR-ответе (status 429 или итоговый URL /sorry/).
      this.addEventListener('load', function () {
        try {
          if (isSorryResponse(this.status, this.responseURL)) triggerSorryCooldown();
        } catch (e) { swallow(e, 'gsa:sorry-detect-xhr'); }
      });

      if (isFolwr || isFolif) {
        var isFullXhr = isFolwr;
        var self = this;
        this.addEventListener('load', function () {
          try {
            if (self.status >= 200 && self.status < 300 && self.responseText) {
              // v1.5.2: фиксируем время пассивного folwr/folif (XHR) для защиты от гонки <3с.
              lastPassiveFolwrTs[threadAuthKey(currentThreadId || emittedThreadId, url)] = Date.now();
              var txt = self.responseText;
              var modelXhr = extractModel(txt);
              if (modelXhr) detectedModelSlug = modelXhr;
              var parsed = parseWithParser(txt);
              if (parsed.turns.length > 0) {
                // O-27/O-32 (диагностика): путь записи — XHR (folwr полный / folif чанк).
                if (typeof gsaDiagBaseWrite === 'function') gsaDiagBaseWrite('xhr', parsed.turns, 'submit', parsed.threadId, { full: (isFullXhr === true) ? 1 : 0, url: rawSnippet(url, 80), bodyLen: (txt ? txt.length : 0) });
                mergeTurns(parsed.turns, isFullXhr, parsed.threadId, txt); if (typeof gsaProbeAfterPassiveSnapshot === 'function') gsaProbeAfterPassiveSnapshot(isFullXhr, url, parsed.turns, parsed.threadId, txt);
              } else if (typeof gsaDiagBaseWrite === 'function') {
                gsaDiagBaseWrite('xhr', parsed.turns, 'skip-no-turns', parsed.threadId, { full: (isFullXhr === true) ? 1 : 0, url: rawSnippet(url, 80), bodyLen: (txt ? txt.length : 0) });
              }
            }
          } catch (e) { swallow(e, 'gsa:passive-xhr-parse'); }
        });
      }

      return origSend.apply(this, arguments);
    };
  }

  // Handshake
  window.addEventListener(AI_CM_EVENTS.googleSearchReady, function () {
    if (lastFullSnapshot) {
      aiCmGsaLog('[ai-cm-google-search] folwr-open: повторный эмит по handshake');
      emitDetail(lastFullSnapshot);
    } else {
      activeLoadFolwr('handshake');
    }
  });

  // ===========================================================================================
  // BUG-M (2.1.4): SPA-вход и новый тред не запускали probe. База нового треда приходила только
  // пассивным folif/XHR, а этот путь не спрашивал вердикт полноты: historyComplete=0,
  // baseComplete=0, gsa-latch point=reset, автоэкспорт skip reason=not-complete. Живой лог
  // 15:13:38–15:13:41: activateThread verdict=reset (vx_7apa…), активная догрузка потянула folwr
  // ПРЕЖНЕГО треда (lastFolwrOpenUrl ещё не обновлён пассивом), чужой снимок отклонён, а
  // пассивный folif нового треда (turns=8 userLen=1136) лёг в базу БЕЗ probe.
  // pendingProbeTid ставит activateThread при смене треда без кэш-сегмента, снимает первый же
  // пассивный снимок ЭТОГО треда: probe идёт прежним жизненным циклом (folwrRunPermit →
  // probedTids → watchdog 5с → applyTurns(..., true) → complete/latch), т.е. без новых таймеров.
  // ===========================================================================================
  var pendingProbeTid: string = '';

  function gsaProbeAfterPassiveSnapshot(isFull, url, turns, tid, bodyText) {
    try {
      if (!tid || typeof probeFolwrCompleteness !== 'function') return;
      // Пассивный чанк (folif) полным снимком не является — probe по нему не нужен.
      if (isFull !== true) return;
      if (!(pendingProbeTid && pendingProbeTid === tid)) return;
      if (probedTids[tid]) return;
      var cursor = null;
      try {
        var utils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
        if (utils && typeof utils.extractContinuationToken === 'function' && bodyText) {
          cursor = utils.extractContinuationToken(bodyText) || null;
        }
      } catch (e) { swallow(e, 'gsa:probe-cursor'); }
      // BUG-M: probe — ТОЛЬКО по настоящему курсору истории (open-ответ folwr, AUtEx…).
      // Пассивный folif всегда несёт сессионный mstk: запрос folwr с ним отдаёт 400 и
      // превращался в probe-http-error с вечным partial. Вердикт пассива даёт mergeTurns.
      if (!passiveHasHistoryCursor(cursor)) return;
      pendingProbeTid = '';
      probeFolwrCompleteness(url, turns, tid, cursor, 0, []);
    } catch (e) { swallow(e, 'gsa:probe-passive'); }
  }

  // BUG-M (1.2), пин 2.1.4: база без ЕДИНОГО вопроса при живых DOM-вопросах не эмитится
  // (экспорт с user=0 при domMsgs>netMsgs запрещён). Причина — явно в диаг-строке
  // (reason=no-user-text), снапшот не строится, кэш и эмит не трогаются.
  function gsaHasUserQuestion(turns) {
    if (!Array.isArray(turns)) return false;
    for (var i = 0; i < turns.length; i++) {
      var t = turns[i];
      if (t && t.userText && String(t.userText).trim()) return true;
    }
    return false;
  }

  function gsaRejectNoUserText(turns, threadId, newTurns, isFull) {
    if (gsaHasUserQuestion(turns)) return false;
    var domUser = 0;
    try {
      if (typeof document !== 'undefined' && document) {
        var utils = (typeof window !== 'undefined' && window) ? window.GoogleFolwrUtils : null;
        var domTurns = (utils && typeof utils.extractTurnsFromDocument === 'function') ? (utils.extractTurnsFromDocument(document) || []) : [];
        for (var i = 0; i < domTurns.length; i++) {
          if (domTurns[i] && domTurns[i].userText) domUser++;
        }
      }
    } catch (e) { swallow(e, 'gsa:no-user-text-guard'); }
    if (domUser === 0) return false;
    if (typeof gsaDiagBaseWrite === 'function') {
      gsaDiagBaseWrite('mergeTurns', turns, 'reject', threadId, { full: (isFull === true) ? 1 : 0, incoming: (newTurns && newTurns.length) || 0, reason: 'no-user-text', domUser: domUser });
    }
    debugLog('log', '[ai-cm-google-search] BUG-M: база без единого вопроса при живых DOM-вопросах — экспорт удержан' +
      ' (ходов=' + ((turns && turns.length) || 0) + ', DOM-вопросов=' + domUser + ')');
    return true;
  }

  aiCmGsaLog('[ai-cm-google-search] Перехватчик установлен');
  aiCmGsaLog('[ai-cm-google-search] parser available: ' + typeof window.parseGoogleFolwrOpen);
})();

// Гейт MAIN-диагностики: под aiCmDebug/«Подробными логами»
// делает печать aiCmPageLog (utils/debug.js приходит первым в js[]); в песочницах
// тестов без него — прежний console.log. Своих catch нет: aiCmPageLog не бросает.
function aiCmGsaLog(...args: unknown[]): void {
  if (typeof aiCmPageLog === 'function') aiCmPageLog(...args);
  else console.log(...args);
}
