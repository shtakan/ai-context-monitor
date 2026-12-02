/**
 * core/content-process-prelude.ts — 2.4 Stage 8: прелюдия processAndSend.
 *
 * Вынесено БЕЗ изменения логики: GSA-reset на chatless-документе, svc-emit-trace,
 * DOM-кэш AI Studio и чтение архивного яруса. Все зависимости — module-scope
 * globals общего content-бандла; возвращает список DOM-адаптера для метрики.
 */
function aiCmProcessPrelude(): any[] | null {
  // O-27 (c): на не-чат документе GSA (captcha/«подозрительный трафик») база/pct прошлого
  // документа гасятся ДО расчёта pct и вызова автоэкспорта — прошлое состояние вердикта
  // не даёт. На чат-странице вызов — no-op (threadId/контейнер в DOM есть).
  try { aiCmGsaResetStaleStateOnChatlessDoc(); } catch (eO27c) { swallowSoft(eO27c, 'content:processAndSend-gsa-stale-reset'); }

  // v81 Step1: диагностический trace для не-Gemini адаптеров (поведение не меняется):
  // факты — у каких сервисов база заполняется через EMIT-канал, у каких история только из адаптера.
  var aiCmDomListS1: any[] | null = null; // v2.0.31: тот же список адаптера, что у msgs (для DOM-пика AI Studio)
  try {
    var siteNameS1 = currentAdapter.siteName || '';
    if (siteNameS1 && siteNameS1 !== 'gemini') {
      // v82 (D2): baseSeen && тексты → network; !baseSeen → adapter; база есть, текстов нет → none
      var histWritePathS1 = (baseSeen && lastBaseTexts.length > 0) ? 'network'
        : (!baseSeen ? 'adapter' : 'none');
      // O-26 (только диагностика): два счётчика РЯДОМ с msgs — измерение расхождения
      // «msgs в svc-emit ≠ сетевая база». Поведение эмита не меняется: оба считаются из уже
      // существующих переменных, новых источников/кэшей/веток нет, печатаются в ту же
      // debugLog-строку (гейт подробных логов прежний).
      //   netMsgs — размер СЕТЕВОЙ базы: turnsMap перехватчика, доехавший EMIT-ом
      //             (lastBaseTexts = texts18 из detail.messageTexts, тот же массив, что у baseCount);
      //   domMsgs — размер DOM-адаптера: дешёвый countMessageNodes() (P1-1), без извлечения текста.
      var netMsgsS1 = lastBaseTexts.length;
      aiCmDomListS1 = (typeof (currentAdapter as any).countMessageNodes === 'function') ? ({ length: (currentAdapter as any).countMessageNodes() || 0 } as unknown as any[]) : ((typeof currentAdapter.extractMessages === 'function') ? currentAdapter.extractMessages() : []);
      var domMsgsS1 = aiCmDomListS1.length;
      // v2.0.34: у Claude/Perplexity DOM-адаптер — намеренная заглушка (источник — сеть).
      // Флаг рядом с msgs=0 объясняет, что это by design, а не сломанный парсер.
      var adapterFlagS1 = (siteNameS1 === 'claude' || siteNameS1 === 'perplexity') ? 'stub' : 'dom';
      debugLog('log', '[AI CM][svc-emit-trace] site=' + siteNameS1 +
        ' convId=' + (getCurrentConvId() || '') +
        ' msgs=' + domMsgsS1 +
        ' domMsgs=' + domMsgsS1 +
        ' netMsgs=' + netMsgsS1 +
        ' histWritePath=' + histWritePathS1 +
        ' adapter=' + adapterFlagS1);
    }
  } catch (eS1) { /* best-effort */ }

  // v2.0.31 (AI Studio): снапшот адаптера в sessionStorage на КАЖДОМ росте msgs.
  // Пик DOM (в замере — 6 реплик) живёт мгновение: лента схлопывается до 2 узлов, и
  // без этой записи после F5 бейдж снова видит 2 хода. Список — тот же, что в trace
  // выше (нового прохода по DOM нет); на прочих сайтах функция выходит по хосту.
  if (aiCmDomListS1 && aiCmDomListS1.length > 0) {
    try { aiCmAistudioDomCacheSave(aiCmDomListS1); } catch (eDomS1) { swallowSoft(eDomS1, 'content:processAndSend-aistudio-dom-cache'); }
  }

  // T1 (v1.16): первый ярус — архив. Читаем импортированный архив для ТЕКУЩЕГО convId
  // (один раз на convId за сессию страницы) и отдаём его в MAIN. Не зависит от
  // tape/лоадера: архив — независимый источник (для не-Gemini сервисов он пока
  // только индикатор источника — оракул/пол живут в Gemini-перехватчике).
  try {
    var cidArc = getCurrentConvId() || '';
    if (cidArc && !aiCmArchiveLoadStarted[cidArc]) {
      aiCmArchiveLoadStarted[cidArc] = true;
      aiCmLoadArchiveTier(cidArc, 'page-load');
    }
  } catch (eArcInit) { swallowSoft(eArcInit, 'content:processAndSend-archive-init'); }

  // 2.4 Stage 8: восстановление ленты Gemini — core/content-tape-restore.ts.
  return aiCmDomListS1;
}

// ===== P1-2/P1b: снимок DOM адаптера ==========================================================
// P1-2 (5e0f06f): холодный проход (baseSeen=false) вытаскивал адаптер ТРИЖДЫ за один task:
//   processAndSend (messageCount) → getFullDialogText (effective пуст) → экспортный фолбэк.
// Список первого вызова живёт ровно до конца текущего task (микрозадача его чистит).
//
// P1b: у Qwen этот же проход повторяется таймерами каждые ~4 с, пока провайдер отдаёт
// историю (~30 с), и каждый раз это ~3 с обхода на 376 сообщениях. Кэш живёт МЕЖДУ task'ами
// до первого из трёх событий:
//   1) observer увидел новый текст → aiCmDomRevision выросла (core/content-observer.ts);
//   2) сменился чат/адаптер → другой ключ site|convId;
//   3) истёк TTL 10 с — страховка от мутаций, которые observer не считает текстом
//      (attributes не наблюдаются, virtualized-removal без нового текста).
// Для остальных сайтов семантика P1-2 прежняя: кэш чистится микрозадачей.
var AI_CM_ADAPTER_PASS_TTL_MS = 10000;
var aiCmAdapterPassList: any[] | null = null;
var aiCmAdapterPassKey = '';
var aiCmAdapterPassAt = 0;

/** Текущая ревизия DOM; в срез-песочницах observer'а нет — считаем её нулевой. */
function aiCmAdapterPassRevision(): number {
  return (typeof aiCmDomRevisionNow === 'function') ? aiCmDomRevisionNow() : 0;
}

/** Ключ снимка: сайт + чат + ревизия DOM + число узлов. Для не-Qwen — сайт + task. */
function aiCmAdapterPassCacheKey(qwen: boolean): string {
  var site = (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) ? currentAdapter.siteName : '';
  if (!qwen) return site + '|task';
  var cid = (typeof getCurrentConvId === 'function') ? (getCurrentConvId() || '') : '';
  // Число узлов — дешёвый сигнал «DOM отрисовался/схлопнулся», независимый от observer'а:
  // пустой снимок до прихода истории не должен пережить появление сообщений.
  var nodes = (typeof (currentAdapter as any).countMessageNodes === 'function')
    ? ((currentAdapter as any).countMessageNodes() || 0) : -1;
  return site + '|' + cid + '|' + aiCmAdapterPassRevision() + '|' + nodes;
}

/** Снимок адаптера: один обход DOM на task (P1-2), у Qwen — между task'ами (P1b). */
function aiCmAdapterPassGet(extract: any): any[] {
  var qwen = (typeof currentAdapter !== 'undefined' && !!currentAdapter && currentAdapter.siteName === 'qwen');
  var key = aiCmAdapterPassCacheKey(qwen);
  var now = Date.now();
  var age = now - aiCmAdapterPassAt;
  if (aiCmAdapterPassList !== null && key === aiCmAdapterPassKey &&
      age >= 0 && age < AI_CM_ADAPTER_PASS_TTL_MS) {
    return aiCmAdapterPassList;
  }
  var list = (typeof extract === 'function') ? extract() : [];
  if (!Array.isArray(list)) list = [];
  aiCmAdapterPassList = list;
  aiCmAdapterPassKey = key;
  aiCmAdapterPassAt = now;
  if (!qwen && typeof Promise !== 'undefined' && Promise && typeof Promise.resolve === 'function') {
    var clearKey = key;
    Promise.resolve().then(function () {
      // Не чистим чужой (Qwen) снимок, если он успел лечь в этом же task.
      if (aiCmAdapterPassKey === clearKey) {
        aiCmAdapterPassList = null;
        aiCmAdapterPassKey = '';
      }
    });
  }
  return list;
}

/** Текст полного диалога из того же снимка (getFullDialogText без второго обхода DOM). */
function aiCmAdapterPassText(): string {
  if (typeof currentAdapter === 'undefined' || !currentAdapter ||
      typeof currentAdapter.extractMessages !== 'function') {
    return (typeof currentAdapter !== 'undefined' && currentAdapter &&
      typeof currentAdapter.getFullDialogText === 'function') ? currentAdapter.getFullDialogText() : '';
  }
  // Тот же снимок, что у processAndSend: экспортный фолбэк не обходит DOM второй раз.
  var list = aiCmAdapterPassGet(function () { return currentAdapter.extractMessages(); });
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var m = list[i];
    out.push(m && m.content != null ? String(m.content) : '');
  }
  return out.join('\n');
}

/**
 * P1-1: ЕДИНАЯ точка «сколько сообщений» для путей без текста (GET_STATS, stale,
 * терминал). Порядок: дешёвый countMessages() адаптера (Qwen — countMessageNodes, без
 * сборки текста), затем полный extractMessages() как ТОЧНЫЙ fallback.
 * Контракт числа — как у Adapter.countMessages: база/не-Qwen дают extract.length, у Qwen
 * приближение сверху; отображаемые метрики по-прежнему берут baseCount/aiCmAdapterBaseCount.
 * Сбой любого уровня → 0 («сообщений нет»), вызывающий не обязан ловить.
 */
function aiCmAdapterCount(): number {
  if (typeof currentAdapter === 'undefined' || !currentAdapter) return 0;
  try {
    if (typeof currentAdapter.countMessages === 'function') {
      var counted = Number(currentAdapter.countMessages());
      if (isFinite(counted) && counted >= 0) return counted;
    }
  } catch (eCount) { swallowSoft(eCount, 'content:adapter-count'); }
  try {
    if (typeof currentAdapter.extractMessages !== 'function') return 0;
    var list = currentAdapter.extractMessages();
    return (list && typeof list.length === 'number') ? list.length : 0;
  } catch (eExtract) {
    swallowSoft(eExtract, 'content:adapter-count-fallback');
    return 0;
  }
}
