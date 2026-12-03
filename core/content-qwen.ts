/**
 * core/content-qwen.ts — Qwen-runtime ISOLATED-стороны (P2-1, 2.4.4).
 *
 * Вынесено из core/content.ts без изменения кода: SPA-реактивация (reshoot),
 * терминальный пересъём базы, hold-stale BUG-26/BUG-28, счёт архива в idle и
 * детектор Stop-кнопки BIG-02. Модуль идёт в manifest.content_scripts ПЕРЕД
 * core/content.ts и делит с ним один лексический скоуп: имена, состояние и
 * функции видны в обе стороны без импортов (classic-конкатенация build.mjs).
 *
 * Границы: здесь только Qwen-специфичный runtime. processAndSend, initialize,
 * tryInit и общий оркестратор остаются в core/content.ts; вызовы — через
 * typeof-гарды, как и до выноса. Порядок объявлений внутри файла повторяет
 * прежний порядок content.ts, чтобы поведение и диагностика не менялись.
 */

// ===== состояние Qwen-runtime (перенесено из content.ts) =====

// O-35 (ДИАГНОСТИКА, только измерение): метка времени последнего сброса по сигналу смены
// разговора. Нужна строке qwen-adapter («сколько прошло от сброса до пересъёма базы»).
// Ничего кроме собственного числа не хранит и ни на что не влияет.
var aiCmQwenSpaResetAt = 0;

// BUG-26 (SPA, 2026-11-28): отпечаток DOM покинутого разговора. После смены convId
// React ещё удерживает список сообщений прежнего чата; адаптерный проход принимал его
// за базу нового (ctx-snap 3761 для чата с 1 186 363). Пока отпечаток совпадает,
// проход не публикует метрику/историю и повторяется по таймеру.
var aiCmQwenStaleDomFingerprint = '';
var aiCmQwenStaleDomRetry: any = null;

// BUG-28: отметка «с какого момента держим устаревший DOM» (см. hold-stale ниже).
var aiCmQwenStaleDomSince = 0;

// ===== 2.4.1 (P2, вариант A): отложенный счёт АРХИВА Qwen =====

// 2.4.1 (P2, вариант A): отложенный счёт АРХИВА Qwen (полный текст с веб-панелями).
// Токенизация 4M символов — ~240 мс; на критическом пути отрисовки бейджа это заметно
// (живой Chrome). Считаем в idle, результат кладём в aiCmQwenArchiveTokens и перерисовываем
// тултип. Устаревшие задачи отменяются по seq/convId, одинаковый текст не пересчитывается.
var aiCmQwenArchiveSeq = 0;
var aiCmQwenArchiveSig = '';
function aiCmQwenArchiveCancel(): void {
  aiCmQwenArchiveSeq++;
  aiCmQwenArchiveTokens = 0;
  aiCmQwenArchiveSig = '';
}
function aiCmQwenArchiveSchedule(text: string, count: number, attach: number, convId: string): void {
  if (typeof text !== 'string' || !text) return;
  var sig = text.length + '|' + (count || 0) + '|' + (attach || 0) + '|' + String(convId || '');
  if (sig === aiCmQwenArchiveSig && aiCmQwenArchiveTokens > 0) return;
  aiCmQwenArchiveSig = sig;
  aiCmQwenArchiveTokens = 0;
  var seq = ++aiCmQwenArchiveSeq;
  var run = function () {
    if (seq !== aiCmQwenArchiveSeq) return;
    try {
      var n = aiCmCanonicalTokens(text, 0, count || 0) + ((attach > 0) ? attach : 0);
      if (seq !== aiCmQwenArchiveSeq) return;
      if (convId) {
        var cur = (typeof getCurrentConvId === 'function') ? (getCurrentConvId() || '') : '';
        if (cur && String(convId) !== String(cur)) return;
      }
      aiCmQwenArchiveTokens = n;
      debugLog('log', '[AI CM][qwen] archive tokens=' + n + ' chars=' + text.length);
      if (typeof aiCmWidgetRedraw === 'function') aiCmWidgetRedraw();
    } catch (eArch) { swallowSoft(eArch, 'content:qwen-archive-tokens'); }
  };
  try {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 });
    else if (typeof setTimeout === 'function') setTimeout(run, 0);
    else run();
  } catch (eSch) {
    try { if (typeof setTimeout === 'function') setTimeout(run, 0); } catch (eSch2) { swallowSoft(eSch2, 'content:qwen-archive-schedule'); }
  }
}

// ===== O-35: диагностика инициации, реактивация и удержание DOM =====

// O-35 (ДИАГНОСТИКА, только измерение): текст исключения одной строкой (имя + сообщение) —
// для строк qwen-init «throw». Только читает поле уже пойманной ошибки.
function aiCmQwenInitErrText(e: any): string {
  try { return String((e && e.name) ? (e.name + ': ' + (e.message || '')) : e); } catch (eQiErr) { return '(read-error)'; }
}
// O-35 (ДИАГНОСТИКА, только измерение): qwen-init — ЕДИНАЯ точка строк ИНИЦИАЛИЗАЦИИ контура.
// Закрывает ровно те дыры, из-за которых живой лог 17:49–17:50 не отвечал, жив ли контур:
//   1) вход/выход/throw реактивации aiCmQwenSpaReshoot (и КАЖДЫЙ её ретрай с его delay);
//   2) КАЖДЫЙ вызов tryInit с результатом (найдены узлы / не найдены / фолбэк адаптера) или
//      исключением — успешный tryInit логировал «Диалог найден» только через debugLog, а
//      НЕУДАЧНЫЙ не логировал НИЧЕГО: «ретраев не видно» не доказывало, что их не было;
//   3) вход/выход/throw initialize (в т.ч. пропуск лесенки 2000/4000/6000 при исключении);
//   4) вердикт DRAW-гарда processAndSend — единственное место, где видно, что проход вернулся
//      ДО записи базы адаптером и снимка aiCmState.
// Гейт — общий aiCmDebug (utils/debug.ts: aiCmDiagLine → aiCmDiagOn): выключен → НИ ОДНОЙ
// строки и ни одного лишнего чтения. Ничего не пишет в состояние/storage/DOM и не меняет
// байты выхода; строки — только для qwen. Вызовы защищены try/catch, поэтому срез-песочницы
// тестов без этого хелпера видят прежнее поведение 1:1.
function aiCmQwenInitDiag(event: string, fields?: Record<string, unknown>): boolean {
  try {
    if (typeof aiCmDiagLine !== 'function') return false;
    if (typeof currentAdapter === 'undefined' || !currentAdapter) return false;
    if (currentAdapter.siteName !== 'qwen') return false;
    var f: Record<string, unknown> = {
      ts: Date.now(),
      event: event,
      initialized: (typeof isInitialized !== 'undefined' && isInitialized === true) ? 1 : 0
    };
    if (fields) {
      for (var k in fields) {
        if (Object.prototype.hasOwnProperty.call(fields, k)) f[k] = fields[k];
      }
    }
    return aiCmDiagLine('qwen-init', f);
  } catch (eQid) { return false; }
}
// O-35 (C, фикс): адаптерный пересъём базы по НОВОМУ convId после сигнала смены разговора.
// Аналог bootstrapSnapshot у Claude (claude-intercept.js:553) / Perplexity (perplexity-
// intercept.js:270), но на ISOLATED-стороне: у qwen сетевого снимка после F5/SPA нет вовсе,
// живой источник — adapters/qwen-adapter.ts: extractMessages() вызывается ЗАНОВО (кэша/латча
// в адаптере нет), а не ждёт перезагрузку страницы. Контур «спал» (isInitialized=false, потому
// что initialize/tryInit отработали на прежнем документе, а DOM нового чата отрисовался позже)
// → tryInit с ретраями: он находит узлы, ставит isInitialized=true, пишет базу адаптера
// (content.js:history-write source=adapter) и снимок aiCmState → попап и кнопки ручного
// экспорта оживают. Контур уже поднят → штатный processAndSend() с той же адаптерной ветвью.
// Ничего не делает для прочих платформ (их SPA-путь не меняется).
function aiCmQwenSpaReshoot(): boolean {
  try {
    if (!currentAdapter || currentAdapter.siteName !== 'qwen') {
      try { aiCmQwenInitDiag('reshoot-exit', { ret: 0, branch: 'not-qwen' }); } catch (eQi1) { }
      return false;
    }
    aiCmAssignAdapterByHost();                  // повторный детект сайта/адаптера
    if (!currentAdapter || currentAdapter.siteName !== 'qwen') {
      try { aiCmQwenInitDiag('reshoot-exit', { ret: 0, branch: 'not-qwen-after-detect' }); } catch (eQi2) { }
      return false;
    }
    try { aiCmQwenInitDiag('reshoot-enter', { branch: isInitialized ? 'awake' : 'asleep', convId: (typeof getCurrentConvId === 'function' ? (getCurrentConvId() || '(none)') : '(none)'), url: String((typeof location !== 'undefined' && location && location.href) || ''), src: (typeof aiCmDiagStack === 'function') ? aiCmDiagStack(1) : '' }); } catch (eQi3) { }
    if (!isInitialized) {
      tryInit();                                // синхронный путь: DOM нового чата уже отрисован
      try { aiCmQwenInitDiag('reshoot-after-sync', { branch: isInitialized ? 'awake' : 'asleep' }); } catch (eQi4) { }
      if (!isInitialized) {
        setTimeout(function () { if (!isInitialized) tryInit(); try { aiCmQwenInitDiag('reshoot-retry', { delay: 500 }); } catch (eQi5) { } }, 500);
        setTimeout(function () { if (!isInitialized) tryInit(); try { aiCmQwenInitDiag('reshoot-retry', { delay: 1500 }); } catch (eQi6) { } }, 1500);
        setTimeout(function () { if (!isInitialized) tryInit(); try { aiCmQwenInitDiag('reshoot-retry', { delay: 3000 }); } catch (eQi7) { } }, 3000);
        // O-35 (B2-терминал, ФИКС): ПОСЛЕДНИЙ мост реактивации — после исчерпания лесенки
        // 500/1500/3000, когда DOM нового чата отрисовался ПОЗЖЕ неё. Живой лог 17:50:32 + 3с
        // даёт ровно «тишину»: ноль строк qwen-adapter/svc-emit-trace/history-write, попап
        // «Откройте поддерживаемый сайт», кнопки экспорта неактивны, бейдж «—». Причина, по
        // которой дальше ждать нечего: своего периодического тика у контура нет, а наблюдателя
        // нет тем более — startObserving() зовёт только tryInit(), который ни разу не дошёл до
        // ветки «узлы найдены» (isInitialized так и остался false).
        // Горизонт 6000 мс равен горизонту штатной лесенки initialize (2000/4000/6000): SPA-путь
        // получает то же окно, что F5-путь. Ровно ОДИН дополнительный таймер на реактивацию и
        // ровно один проход (aiCmQwenTerminalReshoot); typeof-гард — как у прочих точек, чтобы
        // срез-песочницы тестов без этого хелпера видели прежнее поведение 1:1.
        setTimeout(function () {
          if (typeof aiCmQwenTerminalReshoot !== 'function') return;
          aiCmQwenTerminalReshoot();
        }, 6000);
      }
    } else {
      processAndSend();                         // контур поднят — пересъём базы тем же путём
      try { aiCmQwenInitDiag('reshoot-awake-send', {}); } catch (eQi8) { }
    }
    try { aiCmQwenInitDiag('reshoot-exit', { ret: 1, branch: isInitialized ? 'awake' : 'asleep' }); } catch (eQi9) { }
    return true;
  } catch (eQwenReshoot) {
    // Исключение по-прежнему НЕ выходит наружу (контракт реактивации прежний), но теперь
    // о нём есть строка: раньше throw до tryInit() молча отменял и вызов, и все ретраи.
    try { aiCmQwenInitDiag('reshoot-throw', { error: aiCmQwenInitErrText(eQwenReshoot) }); } catch (eQi10) { }
    return false;
  }
}
// O-35 (B2-терминал, ФИКС): терминальный шаг реактивации qwen — «DOM отрисовался позже
// лесенки». Вызывается РОВНО один раз, из последнего таймера aiCmQwenSpaReshoot (6000 мс).
// Что делает: снимает ТЕКУЩУЮ DOM-базу адаптера тем же вызовом, что и F5-путь
// (aiCmAdapterCount(); кэша/латча в адаптере нет — см. adapters/qwen-adapter.ts:155-185),
// фиксирует её размер в aiCmAdapterBaseCount (по нему aiCmAdapterBaseSeen() даёт вердикт
// «адаптерная база готова»; aiCmAdapterBaseCount заполняется в processAndSend ТОЛЬКО ниже
// гарда, поэтому без этой фиксации новый пропускной путь гарда был бы недостижим), и делает
// ОДИН проход processAndSend(): гард (content.js:1887) пропускает путь
// «адаптерная база готова, isInitialized ещё нет» → база уходит в aiCmHistory
// (history-write source=adapter, adapterBaseSeen=true отпускает SPA-супрессию бейджа), а
// снимок — в aiCmState: попап и кнопки ручного экспорта оживают без F5 (дефект «мёртвого
// попапа»). Мёртвого пути нет: у qwen после SPA сети нет вовсе, поэтому без прохода по
// адаптерной базе контур не оживает ничем, кроме F5.
// Чего НЕ делает (границы фикса, чтобы не плодить вторые контуры):
//   - НЕ трогает isInitialized: единственный писатель остаётся прежним (tryInit, content.js:1122);
//   - НЕ заводит наблюдателя/ретраев/периодики: ровно один таймер на одну реактивацию;
//   - НЕ меняет пустой путь: при termMsgs=0 размер базы остаётся 0 → гард возвращает проход
//     там же, где и раньше (поведение пустого чата прежнее, только строка диагностики).
// Свой таймер на каждую реактивацию; устаревший (брошенный переходом в другой чат) безвреден:
// он снимает DOM адаптера и convId ТЕКУЩЕГО документа, а повторная запись истории того же чата
// отсекается lastHistoryWroteKey (histKey = 'adapter|<msgs>').
// Диагностика — тот же канал/гейт (aiCmQwenInitDiag → qwen-init), каждый вызов под try/catch.
function aiCmQwenTerminalReshoot(): boolean {
  if (isInitialized) return false;                  // контур поднят — терминалу нечего делать
  var termMsgs = -1;                                // -1: фолбэк недоступен; -2: адаптер бросил
  try {
    if (currentAdapter && (typeof aiCmAdapterCount === 'function' || typeof currentAdapter.extractMessages === 'function')) {
      termMsgs = (typeof aiCmAdapterCount === 'function') ? aiCmAdapterCount() : currentAdapter.extractMessages().length;
    }
  } catch (eQiTm) {
    termMsgs = -2;
    try { aiCmQwenInitDiag('reshoot-terminal-throw', { error: aiCmQwenInitErrText(eQiTm) }); } catch (eQiT1) { }
  }
  // Размер адаптерной базы ТЕКУЩЕГО convId фиксируется ДО прохода: гард читает его через
  // aiCmAdapterBaseSeen(). Пустой DOM оставляет 0 — «адаптерной базы нет» (как и было).
  if (typeof aiCmAdapterBaseCount !== 'undefined') {
    aiCmAdapterBaseCount = (termMsgs > 0) ? termMsgs : 0;
  }
  try { aiCmQwenInitDiag('reshoot-terminal', { adapterMsgs: termMsgs, ready: (typeof aiCmAdapterBaseSeen === 'function' && aiCmAdapterBaseSeen()) ? 1 : 0 }); } catch (eQiT2) { }
  processAndSend();                                 // ровно один проход (гард решает, писать ли базу)
  return true;
}
// BUG-26 (SPA): удержание прохода, пока DOM показывает покинутый чат.
// Возвращает true, если проход надо прервать (вызывающий делает return).
// Сеть пришла — удержание не нужно; изменившийся отпечаток снимает эталон.
function aiCmQwenHoldStaleDomPass(svc: string, adapterMsgs: any[], messageCount: number): boolean {
  if (typeof aiCmQwenStaleDomFingerprint !== 'string' || !aiCmQwenStaleDomFingerprint) return false;
  if (typeof aiCmMessagesFingerprint !== 'function' || typeof resolveQwenDomSettle !== 'function') return false;
  var fpNow = aiCmMessagesFingerprint(adapterMsgs);
  var now = Date.now();
  var hold = resolveQwenDomSettle({
    site: svc,
    baseSeen: false,
    staleFingerprint: aiCmQwenStaleDomFingerprint,
    currentFingerprint: fpNow,
    holdSince: aiCmQwenStaleDomSince,
    now: now,
    // BUG-28: предохранитель от вечного hold (Firefox: событие приходит после DOM).
    maxHoldMs: 8000
  });
  if (!hold) {
    // Список изменился ИЛИ сработал предохранитель — удержание снято.
    var sameStill = fpNow === aiCmQwenStaleDomFingerprint;
    if (sameStill && aiCmQwenStaleDomSince > 0) {
      try {
        if (typeof aiCmDiagLine === 'function') {
          aiCmDiagLine('qwen-dom-settle', {
            event: 'release', reason: 'max-hold', heldMs: now - aiCmQwenStaleDomSince,
            convId: (typeof getCurrentConvId === 'function' ? (getCurrentConvId() || '') : '') || '(none)'
          });
        }
      } catch (eRelease) { swallowSoft(eRelease, 'content:qwen-dom-settle-release'); }
    }
    aiCmQwenStaleDomFingerprint = '';
    aiCmQwenStaleDomSince = 0;
    return false;
  }
  if (!aiCmQwenStaleDomSince) aiCmQwenStaleDomSince = now;
  if (typeof aiCmQwenStaleDomRetry !== 'undefined' && aiCmQwenStaleDomRetry === null) {
    aiCmQwenStaleDomRetry = setTimeout(function () {
      aiCmQwenStaleDomRetry = null;
      processAndSend();
    }, 800);
  }
  try {
    if (typeof aiCmDiagLine === 'function') {
      aiCmDiagLine('qwen-dom-settle', {
        event: 'hold', msgs: messageCount,
        convId: (typeof getCurrentConvId === 'function' ? (getCurrentConvId() || '') : '') || '(none)',
        url: String((typeof location !== 'undefined' && location && location.href) || '')
      });
    }
  } catch (eQwenSettle) {
    swallowSoft(eQwenSettle, 'content:qwen-dom-settle-diag');
  }
  return true;
}

// ===== BIG-02: детектор Stop-кнопки Qwen =====

/**
 * BIG-02 (2.1.5): Qwen не пишет «Остановлено» в текст. Кнопка Stop в UI —
 * `button.stop-button[aria-label="Стоп"]` (сниппет 2026-11-19). Ловим клик
 * в capture-фазе и помечаем ближайший снимок как stopped.
 */
var aiCmQwenStopAt = 0;
var aiCmQwenStopConv = '';

function aiCmTrackQwenStopClick(ev: Event): void {
  try {
    if (typeof currentAdapter === 'undefined' || !currentAdapter || currentAdapter.siteName !== 'qwen') return;
    var target = ev.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    var btn = target.closest('button, [role="button"]');
    if (!btn) return;
    var label = String((btn.getAttribute('aria-label') || '') + ' ' +
      (btn.getAttribute('title') || '') + ' ' + (btn.className || ''));
    if (!/stop-button|стоп|stop/i.test(label)) return;
    aiCmQwenStopAt = Date.now();
    aiCmQwenStopConv = (typeof aiCmCanonicalConvId === 'function') ? (aiCmCanonicalConvId() || '') : '';
  } catch (eStopClick) {
    swallowSoft(eStopClick, 'content:qwen-stop-click');
  }
}

function aiCmQwenStopRecent(): boolean {
  if (!aiCmQwenStopAt) return false;
  if (Date.now() - aiCmQwenStopAt > 30000) return false;
  if (typeof currentAdapter === 'undefined' || !currentAdapter || currentAdapter.siteName !== 'qwen') return false;
  var cid = (typeof aiCmCanonicalConvId === 'function') ? (aiCmCanonicalConvId() || '') : '';
  return !aiCmQwenStopConv || !cid || aiCmQwenStopConv === cid;
}

try {
  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('click', aiCmTrackQwenStopClick, true);
  }
} catch (eStopBind) {
  swallowSoft(eStopBind, 'content:qwen-stop-listener');
}
