// =============================================================================
// core/deepseek/deepseek-sse.js — Step D.9 (декомпозиция core/deepseek/deepseek-intercept.js).
// K6: SSE (СЕКЦИЯ 9 ядра, ДВЕ области 358-1046 + 1066-1136 HEAD 6e65e73, 760 строк) —
// сигналы модели потока v13 (sseModelSignals/ingestModelSettings), снимок и диспатч
// состояния живого потока (O-16: beginSseStream/endSseStream/resetStreamState/
// streamStateSnapshot/dispatchStreamState), белый список типов фрагментов и ресинк
// парсера из сырого кольца (v12/O-18: SSE_FRAGMENT_TYPES/streamKnownType/streamTypeShape/
// streamNoteMisroute/streamUnknownPush/streamLastValidFragment/streamResync), единая точка
// записи байтов контента (streamContentInto/streamPushFragment/streamAppendContent/
// streamSetContent), сборка текста хода (streamFragmentText/streamOtherText), обработка
// чанков (processChunk/processChunkCore), разбор потока по строкам (parseSSELines —
// постфактум и ИНКРЕМЕНТАЛЬНО, ловушка №2), терминал хода (finishSseStream), входные пути
// (parseSSE для XHR/фолбэка и consumeSseResponse для инкрементального чтения тела) и
// синхронный мост probe/flush для экспортёра (O-16).
//
// Кластер вынесен по образцу шагов D.1 (core/deepseek/deepseek-diag.js) … D.8 (core/deepseek/deepseek-ingest.js).
// Раньше все части жили в ОДНОМ IIFE, поэтому кластер обращался к состоянию ядра по именам.
// Теперь у модуля свой IIFE, и зависимости ядра приходят через __bind(deps).
//
// РАЗДЕЛЕНИЕ ПО SCOPE. Тела перенесены БАЙТ-В-БАЙТ и без префиксов D.
//   • PURE-зона держит байтовый заголовок СЕКЦИИ 9 (1 строка) и 11 module-owned
//     объявлений состояния потока: sseLastPath/sseLastOp/sseModel/sseModelPresent/
//     sseConversationMode/sseCurrentEvent/SSE_RESYNC_MAX_ENTRIES/SSE_RESYNC_MAX_CHARS/
//     sseResyncChars/SSE_UNKNOWN_MAX_CHARS/sseUnknownParts. Ни одной ссылки вне выреза у них
//     нет (проверено AST-обходом ядра), инициализаторы — литералы; ядру они не нужны.
//   • BIND-зона (внутри `with (D) { … }`) держит 26 тел и мост probe/flush. Причина
//     ЛЕКСИЧЕСКАЯ, а не скоростная (урок D.5): функция, объявленная ВНЕ with, НЕ видит
//     bind-имена — её замыкание не включает with-окружение, созданное в __bind.
//   • ЦЕНА with ЗДЕСЬ НЕ ПЕРЕБАЙТОВАЯ: собственные циклы K6 идут ПО ЧАНКАМ/СТРОКАМ
//     (processChunkCore — на чанк, parseSSELines — на строку потока), а перебайтовая работа
//     (FNV-хеш, кольца сырья) живёт в PURE-зоне core/deepseek/deepseek-diag.js и зовётся
//     форвардерами diagMark/diagChunkRecord/diagFragState — динамический резолв приходится
//     на ВЫЗОВ, а не на байт тела ответа. Цикл восстановления streamResync крутит
//     ЛОКАЛЬНЫЕ bf/e.v и зовёт streamSetContent/streamAppendContent без свободных имён.
//     Живой замер обязателен (канарейка o18-frag-resync, аппендикс D.9).
//
// СОСТОЯНИЕ. 19 имён состояния ОСТАЛИСЬ var в ЯДРЕ и отданы живыми аксессорами: их читают
// K7 (finalizeRealtimeTurn: sseRequestMessageId/sseResponseMessageId/sseUserPrompt/
// sseThinkingEnabled/sseRealtimeFinalTokens/sseRealtimeEntryTokens/sseModelType, пишет
// sseTurnFinished) и контракты D.1 (rw sseFragments/sseFragmentTypes + ro sseStreamActive/
// sseTurnFinished/sseRequestMessageId/sseResponseMessageId/sseResyncRing/sseResyncCount/
// sseResyncBytes/sseUnknownCount/sseUnknownChars/SSE_FRAGMENT_TYPES), D.2 (ro
// sseRealtimeFinalTokens/sseModelType), D.7 (rw sseUserPrompt/sseParentMessageId/
// sseThinkingEnabled) и D.8 (ro sseConfigName). Без сеттеров запись в sloppy-режиме молча
// терялась бы: буфер фрагментов не наполнялся бы, копилка сброса не чистилась бы, а
// USER-ход live-потока терялся бы на старте следующего потока.
//   sseConfigName ОСТАЁТСЯ в ядре: её читает ro-геттер ingest-связки D.8
//   (core/deepseek/deepseek-intercept.js, `get sseConfigName() { return sseConfigName; }`), поэтому
//   обещание аппендикса v48 «с D.9 переменная уезжает с телом K6» НЕ выполняется —
//   вынос потребовал бы правки контракта D.8.
//
// ЧТО НЕ УЕХАЛО. finalizeRealtimeTurn (K7) остался в ЯДРЕ: он пишет turnsMap/orderCounter,
// зовёт emitBaseSnapshot (единая точка публикации, сайт O-22 S1172), liveTurnRecord,
// composeTurnText/getModelSlug и диспетчеризует состояние потока. Модуль получает его
// ЗНАЧЕНИЕМ через __bind. Обратный поток — 9 форвардеров ядра по прежним именам:
// sseModelSignals/streamFragmentText/streamOtherText/dispatchStreamState (зовёт K7),
// resetStreamState (fn-передача в контракт D.5), streamKnownType (fn-передача в D.1),
// parseSSE/consumeSseResponse/ingestModelSettings (fn-передачи в D.7).
//
// Порядок подключения (core/background.js, registerSafe 'ai-cm-deepseek-intercept-v11',
// document_start, world MAIN): utils/debug.ts -> core/deepseek/deepseek-diag.js ->
// core/deepseek/deepseek-netsync.js -> core/deepseek/deepseek-refetch.js -> core/deepseek/deepseek-parse.js ->
// core/deepseek/deepseek-conv.js -> core/deepseek/deepseek-emit.js -> core/deepseek/deepseek-net.js ->
// core/deepseek/deepseek-ingest.js -> ЭТОТ ФАЙЛ -> core/deepseek/deepseek-intercept.js.
// До связки на window.AiCmDeepseekSse лежит только __bind; после связки Fn заполнен ровно
// девятью телами (форвардеры ядра), остальные 17 тел наружу не выдаются.
// Мост probe/flush регистрируется в __bind (как и патчи D.5/D.7 — в одном синхронном
// document_start-пакете; между загрузкой модуля и связкой событий страницы не бывает).
// Экспорт: window.AiCmDeepseekSse + module.exports.
// =============================================================================
(function () {
  if (typeof window !== 'undefined' && window.AiCmDeepseekSse) return;

  // Зависимости ядра. Заполняется один раз через __bind(...) из core/deepseek/deepseek-intercept.js.
  var D = null;
  var Fn = {};

  // ---- PURE-зона: байтовый заголовок СЕКЦИИ 9 + module-owned состояние K6 ----
  // ===== СЕКЦИЯ 9: ПАРСЕР SSE (постфактум и ИНКРЕМЕНТАЛЬНО, ловушка №2) =====

  var sseLastPath = null;
  var sseLastOp = null;

  // v13: сигналы нового контракта из SSE. model/modelPresent приходят в update_session
  // (в контракте 2026-10-03 — model:""), conversation_mode — там же ("DEFAULT").
  // sseConfigName — сессионный факт из /client/settings (name:"Instant"), НЕ сбрасывается
  // при смене потока (см. ingestModelSettings).
  var sseModel = null;
  var sseModelPresent = false;
  var sseConversationMode = null;

  var sseCurrentEvent = '';    // v9: текущее SSE-событие (разбор по строкам, в т.ч. инкрементальный)

  // Сырое кольцо дельт, ушедших ЗА последнюю валидную границу (в невалидный фрагмент) либо
  // отвергнутых как мусорный «тип». В здоровом потоке ПУСТО (нулевая цена по памяти и времени);
  // наполняется только в момент десинхрона — из него контент пересобирается, а не теряется.
  var SSE_RESYNC_MAX_ENTRIES = 512;
  var SSE_RESYNC_MAX_CHARS = 65536;

  var sseResyncChars = 0;

  // Контент фрагментов, чьё имя типа вне белого списка (незнакомый протокол): в буфер
  // фрагментов такой «тип» не попадает, но байты сохраняются для аварийного streamOtherText.
  var SSE_UNKNOWN_MAX_CHARS = 262144;
  var sseUnknownParts = [];

  function __bind(d) {
    D = d;
    with (D) {
  // ---- BIND-зона: 26 тел K6 + мост probe/flush; свободные имена резолвятся в with (D) ----

  // E3 (2026-10-11): первый захват активной конфигурации (пусто → значение) будит ядро: оно пересчитает slug ходов и опубликует снимок заново (имя локализуется — матч в ядре структурный).
  var e3IngestSettings = ingestModelSettings; // eslint-disable-next-line no-func-assign -- E3 wrapper of hoisted name
  ingestModelSettings = function (json) { var e3HadConfig = !!sseConfigName; e3IngestSettings(json); var e3Cfg = e3ReadModelConfig(json); if (e3Cfg) { try { window.dispatchEvent(new CustomEvent('ai-cm-deepseek-model-settings', { detail: e3Cfg })); } catch (eCfgEv) { diagMark('ai-cm-deepseek:settings-model-skip', {}); } }
    if (!e3HadConfig && sseConfigName) { try { window.dispatchEvent(new CustomEvent('ai-cm-deepseek-settings-captured')); } catch (eE3) { diagMark('e3-settings-event-skip', {}); } } };
  /** v13: сигналы модели текущего/последнего потока для __aiCmDeepseekResolveModelSlug. @returns {AiCmDeepSeekModelSignals} */
  function sseModelSignals() {
    return {
      modelPresent: sseModelPresent === true,
      model: sseModel,
      modelType: sseModelType,
      conversationMode: sseConversationMode,
      configName: sseConfigName
    };
  }

  /**
   * v13: запоминает активную конфигурацию модели из /api/v0/client/settings?scope=model.
   * Новый контракт: активная запись имеет model_type:"default" и name:"Instant" — имя модели
   * в сети отсутствует. Резолвер использует её как резервный сигнал (см. configName).
   * @param {any} json распарсенное тело ответа settings
   * @returns {void}
   */
  function ingestModelSettings(json) {
    try {
      var settings = json && json.data && json.data.biz_data && json.data.biz_data.settings;
      var list = settings && settings.model_configs && settings.model_configs.value;
      if (!Array.isArray(list)) return;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (!c || c.enabled === false) continue;
        if (c.is_default === true || c.model_type === 'default' || i === 0) {
          if (c.name) sseConfigName = c.name;
          break;
        }
      }
    } catch (eSettings) { swallowSoft(eSettings, 'deepseek:ingestModelSettings'); }
  }

  // v10 (O-16): снимок состояния потока наружу (ISOLATED-мир). convId — тот же, что в
  // detail ai-cm-full-history (stale-conv гард экспортёра работает и здесь).
  function streamStateSnapshot() {    return {
      convId: currentConvId || getConvId() || '',
      active: sseStreamActive === true,
      turnFinished: sseTurnFinished === true
    };
  }
  function dispatchStreamState(reason) {
    try {
      var snap = streamStateSnapshot();
      snap.reason = reason || '';
      window.dispatchEvent(new CustomEvent('ai-cm-deepseek-stream-state', { detail: snap }));
    } catch (e) { /* ignore */ }
  }
  // v10 (O-16): НОВЫЙ поток начинается здесь — только тут буфер обнуляется целиком.
  // Поля ЗАПРОСА (prompt/parent_message_id/thinking_enabled) выставлены обёрткой fetch
  // ДО старта чтения ответа — их сброс обнулил бы USER-ход каждого live-ответа
  // (проверено harness'ом: live-экспорт начинался с assistant). Сохраняем и возвращаем.
  function beginSseStream() {
    var keepPrompt = sseUserPrompt;
    var keepParentId = sseParentMessageId;
    var keepThinking = sseThinkingEnabled;
    resetStreamState();
    sseUserPrompt = keepPrompt;
    sseParentMessageId = keepParentId;
    sseThinkingEnabled = keepThinking;
    sseStreamActive = true;
    dispatchStreamState('begin');
    diagMark('sse-begin', { promptLen: (keepPrompt || '').length });   // O-18 (ИЗМЕРЕНИЕ)
  }
  // v10 (O-16): тело ответа дочитано (или оборвано) — стрима больше нет.
  function endSseStream() {
    if (!sseStreamActive) return;
    sseStreamActive = false;
    dispatchStreamState('end');
    diagMark('sse-end', { turnFinished: sseTurnFinished === true });   // O-18 (ИЗМЕРЕНИЕ)
  }

  function resetStreamState() {
    // O-18 (ИЗМЕРЕНИЕ): срез буфера ПЕРЕД обнулением — если сброс случится посреди ответа,
    // здесь видно, какие фрагменты были выброшены (кандидат «потеря середины»).
    diagMark('stream-reset', {});
    sseStreamActive = false;   // v10 (O-16)
    sseTurnFinished = false;   // v10 (O-16)
    sseLastPath = null;
    sseLastOp = null;
    sseRealtimeEntryTokens = 0;
    sseRealtimeFinalTokens = 0;
    sseRequestMessageId = null;
    sseResponseMessageId = null;
    sseModelType = null;
    sseModel = null;             // v13
    sseModelPresent = false;     // v13
    sseConversationMode = null;  // v13
    sseUserPrompt = '';
    sseParentMessageId = null;
    sseThinkingEnabled = null;
    sseFragments = [];       // v9
    sseFragmentTypes = [];   // v9
    sseCurrentEvent = '';    // v9
    // v12 (O-18): сырое кольцо ресинка и аварийный бакет неизвестных типов относятся к
    // ТЕКУЩЕМУ потоку — новый поток/смена чата их не наследует (иначе байты прошлого хода
    // могли бы попасть в аварийный ответ следующего).
    sseResyncRing = [];
    sseResyncChars = 0;
    sseUnknownParts = [];
    sseUnknownChars = 0;
  }

  // v9 (O-15): последний фрагмент потока — цель пути response/fragments/-1/content.
  function streamLastFragment() {
    return sseFragments.length ? sseFragments[sseFragments.length - 1] : null;
  }

  function streamKnownType(t) {
    return (typeof t === 'string') && SSE_FRAGMENT_TYPES[t] === 1;
  }
  // Форма «объявления типа» — тот же признак, по которому парсер до фикса заводил новый тип.
  function streamTypeShape(v) {
    return (typeof v === 'string') && /^[A-Z][A-Z_]{2,}$/.test(v);
  }


  function streamNoteMisroute(op, val) {
    try {
      if (typeof val !== 'string' || !val) return;
      sseResyncRing.push({ op: (op === 'SET') ? 'SET' : 'APPEND', v: val });
      sseResyncChars += val.length;
      while (sseResyncRing.length > SSE_RESYNC_MAX_ENTRIES || sseResyncChars > SSE_RESYNC_MAX_CHARS) {
        var drop = sseResyncRing.shift();
        if (!drop) break;
        sseResyncChars -= (drop.v || '').length;
      }
    } catch (e) { /* ignore */ }
  }
  function streamUnknownPush(type, content) {
    try {
      var val = (typeof content === 'string') ? content : '';
      sseUnknownCount++;
      aiCmDiagWarn('deepseek:streamUnknownPush', '[deepseek-intercept] имя фрагмента вне белого списка ("' + String(type || '').slice(0, 32) +
        '") — тип не заводится; контент ' + val.length + ' симв. сохранён аварийным (логу/фолбэку)');
      if (val) {
        sseUnknownParts.push(val);
        sseUnknownChars += val.length;
        while (sseUnknownChars > SSE_UNKNOWN_MAX_CHARS && sseUnknownParts.length > 1) {
          var d = sseUnknownParts.shift();
          sseUnknownChars -= (d || '').length;
        }
      }
      diagMark('frag-unknown-type', { type: String(type || '').slice(0, 32), len: val.length });
    } catch (e) { /* ignore */ }
    return null;
  }
  // Последняя ВАЛИДНАЯ граница — последний фрагмент, чьё имя типа из белого списка.
  function streamLastValidFragment() {
    for (var i = sseFragments.length - 1; i >= 0; i--) {
      if (sseFragments[i] && streamKnownType(sseFragments[i].type)) return sseFragments[i];
    }
    return null;
  }
  // РЕСИНХРОН: буфер приведён в невалидное состояние (мусорный «тип» или наследство старого
  // буфера) → выбрасываем невалидные фрагменты и ПЕРЕСОБИРАЕМ содержимое последнего валидного
  // фрагмента из сырого кольца дельт с последней валидной границы (порядок и op сохранены).
  function streamResync(reason) {
    try {
      var keep = [];
      for (var i = 0; i < sseFragments.length; i++) {
        if (sseFragments[i] && streamKnownType(sseFragments[i].type)) keep.push(sseFragments[i]);
      }
      sseFragments = keep;
      var bf = streamLastValidFragment();
      if (!bf) {
        // валидной границы не было вовсе (поток начался с мусора): ответ — единственный
        // осмысленный приёмник байтов, их тип в тексте хода читается.
        bf = { type: 'RESPONSE', content: '' };
        sseFragments.push(bf);
      }
      sseFragmentTypes = [];
      for (var k = 0; k < sseFragments.length; k++) sseFragmentTypes.push(sseFragments[k].type);
      var bytes = 0;
      for (var r = 0; r < sseResyncRing.length; r++) {
        var e = sseResyncRing[r];
        if (!e) continue;
        if (e.op === 'SET') streamSetContent(bf, e.v); else streamAppendContent(bf, e.v);
        bytes += (e.v || '').length;
      }
      sseResyncRing = [];
      sseResyncChars = 0;
      sseResyncCount++;
      sseResyncBytes += bytes;
      aiCmDiagWarn('deepseek:streamResync', '[deepseek-intercept] десинхрон парсера фрагментов (' + reason + ') → ресинк: ' +
        'восстановлено ' + bytes + ' симв. из сырого кольца, фрагментов=' + sseFragments.length + ', ' +
        'типы=' + sseFragmentTypes.join(','));
      diagMark('frag-resync', {
        reason: String(reason || ''), recovered: bytes, frags: sseFragmentTypes.length,
        types: sseFragmentTypes.join(',')
      });
    } catch (e) { swallowSoft(e, 'deepseek:streamResync'); }
  }
  // Единая точка «куда положить БАЙТЫ контента»: только в ВАЛИДНЫЙ фрагмент. Байты в
  // невалидный фрагмент не пишутся никогда — сначала ресинк (это и есть механика K1:
  // позиционное переиспользование не должно уводить контент в мусорный «тип»).
  function streamContentInto(op, val) {
    var f = streamLastFragment();
    if (!f) return;
    if (!streamKnownType(f.type)) {
      streamNoteMisroute(op, val);
      streamResync('content-into-invalid-fragment');
      return;
    }
    if (op === 'SET') streamSetContent(f, val); else streamAppendContent(f, val);
  }
  function streamPushFragment(type, content) {
    if (typeof type !== 'string' || !type) return null;
    if (!streamKnownType(type)) return streamUnknownPush(type, content);   // v12 (O-18): белый список
    var f = { type: type, content: (typeof content === 'string') ? content : '' };
    sseFragments.push(f);
    sseFragmentTypes.push(type);
    return f;
  }
  // v9 (O-15): APPEND — дельта, НО сервер иногда перевыдаёт фрагмент целиком (значение
  // начинается с уже собранного). Тогда это замена, а не дубль. Среза с фиксированным
  // смещением НЕТ: только проверка префикса (indexOf === 0) — байты не теряются никогда.
  function streamAppendContent(f, val) {
    if (!f || typeof val !== 'string' || !val) return;
    var cur = f.content || '';
    if (cur && val.indexOf(cur) === 0) { f.content = val; return; }
    f.content = cur + val;
  }
  // v9 (O-15): SET — замена контента фрагмента. Укорачивать уже собранное нельзя: SET
  // приходит и как «полный текст на данный момент». Значение-префикс уже собранного — игнор.
  function streamSetContent(f, val) {
    if (!f || typeof val !== 'string' || !val) return;
    var cur = f.content || '';
    if (!cur) { f.content = val; return; }
    if (val === cur) return;
    if (cur.indexOf(val) === 0) return;
    f.content = val;
  }
  // v9 (O-15): текст всех фрагментов одного типа в порядке потока (та же склейка, что в
  // history_messages: join('') + trim) — live и история дают ОДИН И ТОТ ЖЕ текст.
  function streamFragmentText(type) {
    var parts = [];
    for (var i = 0; i < sseFragments.length; i++) {
      var f = sseFragments[i];
      if (f && f.type === type && typeof f.content === 'string') parts.push(f.content);
    }
    return parts.join('').trim();
  }
  // v9 (O-15): контент фрагментов «прочих» типов (TIP/SEARCH/…) — в текст хода не идёт,
  // но служит аварийным ответом, если RESPONSE-фрагментов в потоке не было вовсе
  // (незнакомый протокол): лучше показать текст, чем пустой ход.
  // v12 (O-18): сюда же добавлен контент фрагментов, чьё имя типа вне белого списка —
  // раньше такой «тип» заводился в буфере, теперь байты живут в аварийном бакете (тот же
  // текст на выходе, но мусорных типов в буфере нет).
  function streamOtherText() {
    var parts = [];
    for (var i = 0; i < sseFragments.length; i++) {
      var f = sseFragments[i];
      if (f && f.type !== 'THINK' && f.type !== 'RESPONSE' && typeof f.content === 'string') parts.push(f.content);
    }
    for (var u = 0; u < sseUnknownParts.length; u++) parts.push(sseUnknownParts[u]);
    return parts.join('').trim();
  }

  // O-18 (ИЗМЕРЕНИЕ): тонкая обёртка — снимает срез буфера фрагментов ДО и ПОСЛЕ обработки
  // чанка и кладёт сырьё в diag-кольцо. Тело вынесено в processChunkCore БЕЗ правок: при
  // выключенном флаге обёртка не делает ничего, кроме кэшированной проверки diagOn(), и
  // управление/результат обработки — ровно те же (в т.ч. все ранние return).
  function processChunk(path, op, val) {
    var dOn = diagOn();
    var dBefore = dOn ? diagFragState() : null;
    processChunkCore(path, op, val);
    if (dOn) diagChunkRecord(path, op, val, dBefore, diagFragState());
  }

  function processChunkCore(path, op, val) {
    // v9 (O-15): сокращённый чанк может прийти и после чанка массива фрагментов. Строка —
    // это либо объявление типа ('THINK'), либо порция КОНТЕНТА последнего фрагмента
    // (иначе текст молча терялся). Различаем по форме: типы — ВЕРХНИЙ_РЕГИСТР.
    // v12 (O-18): форма — ТОЛЬКО предварительный признак; имя типа обязано быть в белом
    // списке. Типоподобный токен вне списка — это БАЙТЫ КОНТЕНТА (десинхрон парсера):
    // он не заводит новый «тип», а возвращается в последний валидный фрагмент.
    if (typeof val === 'string' && (path === 'response/fragments' || path === 'fragments')) {
      if (streamTypeShape(val)) {
        if (streamKnownType(val)) { streamPushFragment(val, ''); return; }
        streamNoteMisroute(op, val);
        streamResync('type-out-of-whitelist:' + val.slice(0, 24));
        return;
      }
      streamContentInto(op, val);
      return;
    }
    // v9 (O-15): чанк массива фрагментов — это И объявление типа нового фрагмента,
    // И ПЕРВАЯ ПОРЦИЯ ЕГО КОНТЕНТА. Регистрируем тип и НЕ ТЕРЯЕМ content.
    if (Array.isArray(val) && (path === 'response/fragments' || path === 'fragments')) {
      var i, item, itemType;
      if (op === 'SET') {
        // SET авторитетен для СОСТАВА массива; контент совпадающих по позиции фрагментов
        // сливаем (streamSetContent не укорачивает уже собранное).
        var next = [];
        for (i = 0; i < val.length; i++) {
          item = val[i];
          itemType = (typeof item === 'string') ? item : ((item && typeof item.type === 'string') ? item.type : '');
          if (!itemType) continue;
          // v12 (O-18): имя типа из массива — тоже ТОЛЬКО из белого списка. Незнакомое имя
          // фрагментом не становится (иначе в буфере живёт мусорный «тип», который не читает
          // ни текст хода, ни диагностика); контент сохраняется аварийным бакетом.
          if (!streamKnownType(itemType)) { streamUnknownPush(itemType, (item && typeof item === 'object') ? item.content : ''); continue; }
          var prevF = sseFragments[i];
          var fS = (prevF && prevF.type === itemType) ? prevF : { type: itemType, content: '' };
          if (item && typeof item === 'object') streamSetContent(fS, item.content);
          next.push(fS);
        }
        if (!next.length && sseFragments.length) return;   // пустой SET не стирает собранное
        sseFragments = next;
        sseFragmentTypes = [];
        for (i = 0; i < next.length; i++) sseFragmentTypes.push(next[i].type);
        return;
      }
      // APPEND: строки — только объявление типа (['THINK']), объекты — тип + первая порция
      for (i = 0; i < val.length; i++) {
        item = val[i];
        if (typeof item === 'string') { streamPushFragment(item, ''); continue; }
        if (!item || typeof item.type !== 'string') continue;
        if (!streamKnownType(item.type)) { streamUnknownPush(item.type, item.content); continue; }   // v12 (O-18)
        // Перевыдача последнего фрагмента целиком (тот же тип + значение начинается с
        // уже собранного) — это продолжение/замена, а не новый фрагмент: не дублируем.
        var lastF = streamLastFragment();
        if (lastF && lastF.type === item.type && typeof item.content === 'string' && item.content &&
            (lastF.content || '').length > 0 && item.content.indexOf(lastF.content) === 0) {
          streamAppendContent(lastF, item.content);
          continue;
        }
        streamPushFragment(item.type, item.content);
      }
      return;
    }
    // Путь к контенту ПОСЛЕДНЕГО фрагмента: APPEND — дельта, SET — замена.
    // v12 (O-18): пишем только в валидный фрагмент (streamContentInto) — байты контента
    // в мусорный «тип» не уходят никогда.
    if (path === 'response/fragments/-1/content') {
      if (op === 'APPEND' || op === 'SET') streamContentInto(op, val);
    }
  }


  // v9 (O-15): разбор идёт ПО СТРОКАМ — один и тот же код обслуживает полный текст
  // (XHR/фолбэк: parseSSE) и инкрементальное чтение потока (consumeSseResponse).
  function parseSSELines(lines) {
    if (!Array.isArray(lines)) return;

    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];

      // event: ... (v9: состояние события живёт в sseCurrentEvent — разбор идёт по строкам,
      // в т.ч. инкрементально, поэтому локальная переменная не годится)
      if (ln.indexOf('event:') === 0) {
        sseCurrentEvent = ln.slice(6).trim();
        continue;
      }

      // data: ...
      if (ln.indexOf('data:') !== 0) continue;
      var jsonStr = ln.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;

      var obj;
      try { obj = JSON.parse(jsonStr); } catch (e) { swallowSoft(e, 'deepseek:parseSSELines'); continue; }

      // === ready ===
      if (sseCurrentEvent === 'ready' && obj.request_message_id) {
        // v10 (O-16): новый ход внутри ТОГО ЖЕ тела ответа (другой response_message_id) —
        // буфер предыдущего хода уже закрыт финалом, начинаем чистый: иначе фрагменты
        // двух ходов склеились бы в один. Раньше границей служил reset внутри финала.
        if (sseResponseMessageId && obj.response_message_id &&
            String(obj.response_message_id) !== String(sseResponseMessageId)) {
          beginSseStream();
        }
        sseRequestMessageId = obj.request_message_id;
        sseResponseMessageId = obj.response_message_id;
        sseModelType = obj.model_type || null;
        sseCurrentEvent = '';
        continue;
      }

      // === update_session (v13: model/conversation_mode нового контракта; updated_at не нужен) ===
      if (sseCurrentEvent === 'update_session') {
        var usResp = obj && obj.v && obj.v.response;
        if (usResp) {
          if (Object.prototype.hasOwnProperty.call(usResp, 'model')) {
            sseModelPresent = true;
            if (typeof usResp.model === 'string') sseModel = usResp.model;
          }
          if (usResp.conversation_mode) sseConversationMode = usResp.conversation_mode;
          if (usResp.model_type && !sseModelType) sseModelType = usResp.model_type;
        }
        sseCurrentEvent = '';
        continue;
      }

      // === close ===
      if (sseCurrentEvent === 'close') {
        if (sseRequestMessageId && sseResponseMessageId) {
          finalizeRealtimeTurn();
        }
        sseCurrentEvent = '';
        continue;
      }

      // === первый response-объект: {v:{response:{...}}} ===
      // Извлекаем accumulated_token_usage, model_type И начальный контент из fragments
      // (первый символ ответа приходит здесь, а не в APPEND-чанках — без этого теряется символ)
      if (obj.v && obj.v.response && typeof obj.v.response.accumulated_token_usage === 'number') {
        sseRealtimeEntryTokens = obj.v.response.accumulated_token_usage;
        sseModelType = sseModelType || obj.v.response.model_type || null;
        // v13: те же сигналы контракта могут прийти и в первом response-объекте
        if (Object.prototype.hasOwnProperty.call(obj.v.response, 'model')) {
          sseModelPresent = true;
          if (typeof obj.v.response.model === 'string') sseModel = obj.v.response.model;
        }
        if (obj.v.response.conversation_mode) sseConversationMode = obj.v.response.conversation_mode;

        // v9 (O-15): начальные фрагменты разбирает ТОТ ЖЕ код, что и APPEND/SET-чанки
        // (тип + контент). Первый envelope — SET состава, повторный — APPEND новых.
        var initFrags = obj.v.response.fragments;
        if (Array.isArray(initFrags)) {
          processChunk('response/fragments', sseFragments.length ? 'APPEND' : 'SET', initFrags);
        }
        continue;
      }

      // === финальный BATCH: {p:"response", o:"BATCH", v:[...]} ===
      if (obj.p === 'response' && obj.o === 'BATCH' && Array.isArray(obj.v)) {
        for (var b = 0; b < obj.v.length; b++) {
          var batchItem = obj.v[b];
          if (batchItem.p === 'accumulated_token_usage' && typeof batchItem.v === 'number') {
            sseRealtimeFinalTokens = batchItem.v;
          }
          if (batchItem.p === 'quasi_status' && batchItem.v === 'FINISHED') {
            if (sseRequestMessageId && sseResponseMessageId) {
              finalizeRealtimeTurn();
            }
          }
        }
        continue;
      }

      // === status FINISHED (страховка, если BATCH не сработал) ===
      if (obj.p === 'response/status' && obj.o === 'SET' && obj.v === 'FINISHED') {
        if (!sseRealtimeFinalTokens && sseRequestMessageId && sseResponseMessageId) {
          finalizeRealtimeTurn();
        }
        continue;
      }

      // === чанк с путём (запоминаем lastPath/lastOp для сокращённых чанков — ловушка №2) ===
      if (obj.p && obj.o) {
        sseLastPath = obj.p;
        sseLastOp = obj.o;
        processChunk(obj.p, obj.o, obj.v);
        continue;
      }

      // === сокращённый чанк (только v, без p и o) — используем запомненный путь ===
      if (obj.v !== undefined && sseLastPath && sseLastOp) {
        processChunk(sseLastPath, sseLastOp, obj.v);
        continue;
      }
    }
  }

  // v9 (O-15): конец тела ответа = ход завершён. Раньше терминалом были ТОЛЬКО
  // BATCH quasi_status FINISHED и event: close; если сервер не прислал ни того, ни другого,
  // последний ход сессии вообще не попадал в live-экспорт. v10 (O-16): повторный финал
  // БЕЗОПАСЕН и не теряет текст — finalizeRealtimeTurn обогащает существующий ход
  // (буфер потока живёт до конца тела ответа), а не отбрасывает более полный текст.
  function finishSseStream() {
    if (sseRequestMessageId && sseResponseMessageId) finalizeRealtimeTurn();
    diagMark('sse-finish', {});   // O-18 (ИЗМЕРЕНИЕ)
    // D3: сигнал конца потока — net-слой по нему дозапрашивает историю, если
    // completion-запрос нёс ref_file_ids (live-вложения иначе не попадают в files).
    try {
      window.dispatchEvent(new CustomEvent('ai-cm-deepseek-sse-finished'));
    } catch (eFin) { swallowSoft(eFin, 'deepseek:sse-finished-dispatch'); }
  }

  // v10 (O-16): синхронный мост ISOLATED → MAIN (тот же приём, что у Gemini-моста
  // aiCmGeminiTurnsSnapshotSync): экспортёр спрашивает состояние потока перед записью
  // файла и может принудительно закрыть незавершённый буфер.
  try {
    window.addEventListener('ai-cm-deepseek-stream-probe', function () {
      try {
        window.dispatchEvent(new CustomEvent('ai-cm-deepseek-stream-probe-response', {
          detail: streamStateSnapshot()
        }));
      } catch (eProbe) { /* ignore */ }
    });
    window.addEventListener('ai-cm-deepseek-stream-flush', function () {
      try {
        if (sseStreamActive === true) {
          finishSseStream();
          dispatchStreamState('flush');
        }
      } catch (eFlush) { swallowSoft(eFlush, 'deepseek:streamFlushBridge'); }
    });
  } catch (eStreamBridge) { /* ignore */ }


  function parseSSE(text) {
    if (typeof text !== 'string' || !text) return;
    beginSseStream();   // v10 (O-16): новый поток (XHR/фолбэк полного текста)
    parseSSELines(text.split('\n'));
    finishSseStream();
    endSseStream();
  }

  // v9 (O-15): инкрементальное чтение потока: полные строки уходят в разбор СРАЗУ, поэтому
  // терминальный чанк закрывает ход, не дожидаясь конца тела ответа (live-экспорт «сразу
  // после диалога» видел только предыдущие ходы). Клон tee-ится — чтение страницы не
  // затрагивается; если body/reader/TextDecoder недоступны (или это XHR-путь) — прежний
  // фолбэк на clone().text() (полный текст).
  // Чат может смениться ПОКА поток читается (SPA-переход по сайдбару): ходы старого чата
  // в новый turnsMap не подмешиваем — тихая проверка convId на каждом шаге чтения.
  function consumeSseResponse(resp, convId) {
    var sameConv = function () { return !convId || convId === currentConvId; };
    var clone = null;
    try { clone = resp.clone(); } catch (e) { clone = null; }
    if (!clone) return;
    // v10 (O-16): старт нового потока — буфер прошлого хода обнуляется ЗДЕСЬ, а не в финале.
    beginSseStream();
    var body = clone.body;
    var Dec = (typeof TextDecoder !== 'undefined') ? TextDecoder : null;
    if (!body || typeof body.getReader !== 'function' || !Dec) {
      if (typeof clone.text === 'function') {
        clone.text().then(function (txt) {
          if (sameConv()) { parseSSE(txt); endSseStream(); }
        }).catch(function () { if (sameConv()) endSseStream(); });
      } else {
        endSseStream();
      }
      return;
    }
    var reader = null;
    var dec = null;
    try {
      reader = body.getReader();
      dec = new Dec('utf-8');
    } catch (eR) {
      endSseStream();
      return;
    }
    var buf = '';
    function pump() {
      if (!sameConv()) {
        try { reader.cancel(); } catch (eC) { /* ignore */ }
        endSseStream();
        return Promise.resolve();
      }
      return reader.read().then(function (r) {
        if (!r || r.done) {
          if (buf) { parseSSELines([buf.replace(/\r$/, '')]); buf = ''; }
          if (sameConv()) finishSseStream();
          endSseStream();
          return;
        }
        var chunk = '';
        try { chunk = dec.decode(r.value, { stream: true }); } catch (eD) { chunk = ''; }
        buf += chunk;
        var idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          var line = buf.slice(0, idx);
          buf = buf.slice(idx + 1);
          parseSSELines([line.replace(/\r$/, '')]);
        }
        return pump();
      });
    }
    pump().catch(function () { if (sameConv()) finishSseStream(); endSseStream(); });
  }

      // Экспорт тел, которые ядро зовёт по прежним именам (9 форвардеров).
      Fn.sseModelSignals = sseModelSignals;
      Fn.ingestModelSettings = ingestModelSettings;
      Fn.dispatchStreamState = dispatchStreamState;
      Fn.resetStreamState = resetStreamState;
      Fn.streamKnownType = streamKnownType;
      Fn.streamFragmentText = streamFragmentText;
      Fn.streamOtherText = streamOtherText;
      Fn.parseSSE = parseSSE;
      Fn.consumeSseResponse = consumeSseResponse;
    } /* F5 (P3-A): активная запись настроек (is_default:true, enabled:true) → снимок в ядро; иначе null. */ function e3ReadModelConfig(json) { var list = json && json.data && json.data.biz_data && json.data.biz_data.settings && json.data.biz_data.settings.model_configs && json.data.biz_data.settings.model_configs.value; if (!Array.isArray(list)) return null; for (var i = 0; i < list.length; i++) { var c = list[i]; if (!c || c.is_default !== true || c.enabled !== true) continue; var sseConfigModelType = c.model_type; var sseConfigIsDefault = c.is_default; var sseConfigEnabled = c.enabled; return { modelType: sseConfigModelType, isDefault: sseConfigIsDefault, enabled: sseConfigEnabled }; } return null; }
  }
  Fn.__bind = __bind;
  if (typeof window !== 'undefined') window.AiCmDeepseekSse = Fn;
  if (typeof module !== 'undefined' && module.exports) module.exports = Fn;
}());
