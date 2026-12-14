// =============================================================================
// core/widget.js — v2.0 (этап 1/3): декомпозиция core/content.js.
// ВИДЖЕТ (бейдж, панель, тема сервиса, сброс чата).
//
// Кластер виджета: сборка и обновление бейджа/панели, per-service порог виджета
// (safePct) и оверрайды попапа, in-app тема сервиса и её живой перекрас, сброс
// состояния при смене чата. Тела функций перенесены байтово — сигнатуры, имена и
// порядок вызовов не менялись; общее состояние и хелперы видны по прежним именам.
//
// Порядок подключения (manifest.json, content_scripts[0].js):
//   utils/* → adapters/* → core/state.js → core/widget.js → core/base-handler.js
//   → core/hybrid-tail.js → core/export-manager.js → core/content.js
// Перенос БЕЗ изменения логики: тела функций, сигнатуры, имена и строковые
// литералы байтово прежние (декомпозиция, а не переписывание).
// =============================================================================

// ВНИМАНИЕ: функции updateWidget/createWidget/updatePanel/resetConversationState
// регрессия режет из исходника и исполняет в песочнице без этого хелпера — там каждая
// берёт локальный резолвер вида `(typeof aiCmI18nMessage === 'function') ? ... : фолбэк`
// (иначе ReferenceError в песочнице, а не прежняя русская строка).

function safePctKey(): string { return 'ai_cm_safe_pct_' + getServiceKey(); }
// v2.0.13: границы зон кольца берутся из НАСТРОЕННЫХ порогов (options →
// chrome.storage.local 'aiCmProactiveThresholds' = [low, medium, high]), а не из жёстких
// 50/80. Кольцо трёхзонное, поэтому зон ровно две: low (зелёный → жёлтый) и high
// (жёлтый → красный); medium управляет только уведомлениями/бейджем/автоэкспортом.
// Пороги не заданы или битые → дефолт [70, 85, 95] ⇒ границы 70/95 (прежнее поведение
// «из коробки»). Гарды typeof: тела функций регрессия режет из исходника и исполняет в
// песочнице без соседних хелперов.
var aiCmRingThresholds: any = null;
function aiCmRingBounds(): [number, number] {
  var raw = (typeof aiCmRingThresholds !== 'undefined') ? aiCmRingThresholds : null;
  if (raw && typeof raw === 'object' && raw.length === 3) {
    var a = parseInt(raw[0], 10), b = parseInt(raw[1], 10), c = parseInt(raw[2], 10);
    // Тот же контракт, что у validProactiveThresholds в options.js и normalizeProactiveThresholds
    // в utils/gemini-intercept-logic.js: три целых 1–100, строго возрастают.
    if (isFinite(a) && isFinite(b) && isFinite(c) &&
      a >= 1 && b >= 1 && c >= 1 && a <= 100 && b <= 100 && c <= 100 && a < b && b < c) return [a, c];
  }
  return [70, 95];
}
function zoneColor(p: number): string {
  const bounds = (typeof aiCmRingBounds === 'function') ? aiCmRingBounds() : [70, 95];
  if (p < bounds[0]) return '#22c55e';
  if (p < bounds[1]) return '#eab308';
  return '#ef4444';
}
// 2.4.1 (P2, метрика Qwen): последний набор аргументов отрисовки. Нужен, чтобы тултип
// перерисовался ПОСЛЕ асинхронного восстановления provider input из chrome.storage.local
// (F5/SPA): число приходит позже первого badge-update. Числа badge/pct не меняются.
let aiCmLastWidgetDrawArgs: [number, number, number, number, number, string, AiCmAttachBreak | null | undefined] | null = null;
// 2.4.1 (P2): сколько ждать полную историю Qwen, прежде чем показать частичное число
// с «~» вместо «Загрузка полной истории…». Живой замер: endpoint 4 МБ отвечал ~60 с;
// 20 с — компромисс, чтобы не врать «0.3 %» и не висеть в «…» вечно.
var AI_CM_QWEN_HISTORY_LOADING_MS = 20000;
function aiCmWidgetRedraw(): void {
  if (!aiCmLastWidgetDrawArgs) return;
  try {
    updateWidget(...aiCmLastWidgetDrawArgs);
  } catch (eRedraw) { swallowSoft(eRedraw, 'widget:redraw'); }
}
// 2.4.1 (P2): риск сжатия контекста Qwen = во сколько раз архив переписки больше
// реального промпта последнего запроса (usage.input_tokens). Порог показа — > 3
// (согласовано с владельцем): Qwen укладывает ранние сообщения в сводку/урезает их.
// Функция чистая: 0 — числа нет или делить не на что.
function aiCmQwenCompactionRatio(archiveTokens: number, providerInput: number): number {
  var a = (typeof archiveTokens === 'number' && archiveTokens > 0) ? archiveTokens : 0;
  var p = (typeof providerInput === 'number' && providerInput > 0) ? providerInput : 0;
  if (!a || !p) return 0;
  return a / p;
}
// H19: активный % от Авто. Приоритет: порог виджета (per-service, точнее) →
// порог попапа (глобальный) → Авто (null). Дефолтный путь (оба null) и поле «100»
// (по определению = как Авто) — байтово прежние (в т.ч. текст панели/тултипа).
function aiCmActivePct(): number | null {
  if (typeof safePct === 'number' && safePct > 0) return safePct;
  if (typeof popupLimitPct === 'number' && popupLimitPct > 0 && popupLimitPct !== 100) return popupLimitPct;
  return null;
}
function computeEffectiveLimit(modelId: string | null): number {
  // strict-core B8: API ждёт string, а null = «Авто». getModel(null) и getModel('') в
  // utils/model-config.ts идут одной веткой (нет модели → EFFECTIVE_CAP_DEFAULT), поэтому
  // подстановка '' поведение не меняет; вызов ниже остаётся байтово прежним (пин теста).
  if (modelId === null) return ModelConfig.computeDisplayLimit('', aiCmActivePct());
  return ModelConfig.computeDisplayLimit(modelId, aiCmActivePct());
}
// H19: чтение/применение оверрайдов попапа. changed=false (ничего не сохранено) →
// никаких перерисовок — дефолтный путь байтово идентичен.
function aiCmSetPopupOverrides(rawModel: any, rawPct: any): void {
  popupRawModel = (rawModel === undefined) ? null : rawModel;
  popupRawPct = (rawPct === undefined) ? null : rawPct;
  aiCmRefreshPopupOverrides();
}
function aiCmRefreshPopupOverrides(): void {
  const m = ModelConfig.resolvePopupModelId(popupRawModel);
  const p = ModelConfig.resolveLimitPct(popupRawPct);
  const changed = (m !== popupModelId) || (p !== popupLimitPct);
  popupModelId = m;
  popupLimitPct = p;
  if (!changed) return;
  debugLog('log', '[model-detect] H19 popup-override model=' + (popupModelId || 'авто') +
    ' pct=' + (popupLimitPct == null ? 'авто' : popupLimitPct));
  updatePanel();
  if (isInitialized) processAndSend();
}
function aiCmLoadPopupOverrides(): void {
  try {
    if (!isExtensionValid() || !chrome.storage || !chrome.storage.sync) return;
    chrome.storage.sync.get(['selectedModel', 'customLimit'], function (d: Record<string, unknown> | null | undefined) {
      try { aiCmSetPopupOverrides(d && d.selectedModel, d && d.customLimit); } catch (eA) { swallowSoft(eA, 'widget:loadPopupOverrides-callback'); }
    });
  } catch (e) { debugLog('log', '[model-detect] H19 popup-override load error: ' + aiCmErrText(e)); }
}
function updatePanel(): void {
  if (!widgetElement) return;
  // M-4.2: строки панели — из _locales (content_*); в песочницах без хелпера — фолбэк.
  const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
  const status = widgetElement.querySelector('.ai-cm-limit-text');
  const input = widgetElement.querySelector<HTMLInputElement>('.ai-cm-input');
  if (!status) return;
  const effLim = lastWidgetData ? lastWidgetData.effectiveLimit : 0;
  const pct = aiCmActivePct();
  if (pct != null) {
    const eff = Math.max(1, Math.round(pct / 100 * effLim));
    status.textContent = i18n('content_panel_threshold', 'Порог ' + pct + '% = ' + eff.toLocaleString() + ' ток', [String(pct), eff.toLocaleString()]);
    if (input) input.value = String(pct);
  } else {
    status.textContent = i18n('content_panel_auto_status', 'Авто-порог: ' + effLim.toLocaleString() + ' ток (= 100% в поле)', [effLim.toLocaleString()]);
    if (input) input.value = '';
  }
}
function snapCurrentPct(): void {
  const eff = lastWidgetData ? lastWidgetData.effectiveLimit : 0;
  const t = lastWidgetData ? lastWidgetData.tokenEstimate : 0;
  if (!eff || !t || t <= 0) return;
  safePct = Math.max(1, Math.round(t / eff * 1000) / 10);
  if (isExtensionValid()) { try { chrome.storage.sync.set({ [safePctKey()]: safePct }); } catch (e) { swallowSoft(e, 'widget:snapCurrentPct'); } }
  updatePanel();
  processAndSend();
}
function setSafePctFromInput(v: string): void {
  const n = parseFloat(v);
  if (isNaN(n) || n <= 0) { resetSafePct(); return; }
  safePct = Math.round(n * 10) / 10;
  if (isExtensionValid()) { try { chrome.storage.sync.set({ [safePctKey()]: safePct }); } catch (e) { swallowSoft(e, 'widget:setSafePctFromInput'); } }
  updatePanel();
  processAndSend();
}
function resetSafePct(): void {
  safePct = null;
  if (isExtensionValid()) { try { chrome.storage.sync.set({ [safePctKey()]: null }); } catch (e) { swallowSoft(e, 'widget:resetSafePct'); } }
  updatePanel();
  processAndSend();
}
function stepSafePct(delta: number): void {
  if (!widgetElement) return;
  const input = widgetElement.querySelector<HTMLInputElement>('.ai-cm-input');
  if (!input) return;
  let cur = parseFloat(input.value);
  if (isNaN(cur)) cur = 100;
  let next = Math.round((cur + delta) * 10) / 10;
  if (next < 1) next = 1;
  if (next > 100) next = 100;
  setSafePctFromInput(String(next));
}

// ========== Миграция per-service порога виджета на ключ 'aistudio' ==========
// До появления ключа 'aistudio' aistudio.google.com попадал в ветку `host.includes('google.com')`
// ⇒ порог виджета читался/писался в 'ai_cm_safe_pct_google_search'. После ввода ключа
// пользовательский порог иначе «пропал» бы (новый ключ пуст ⇒ Авто). Поэтому при ПЕРВОМ
// чтении, когда своего ключа в storage ещё НЕТ (undefined, а не null), значение однократно
// копируется из старого ключа. Старый ключ НЕ удаляется (у Google Search он свой).
// Явный сброс в «Авто» пишет null — это НЕ пусто: миграция второй раз не срабатывает и
// снятый порог не воскресает.
const AI_CM_SAFE_PCT_MIGRATIONS: Record<string, string> = { aistudio: 'google_search' };

// Пара ключей миграции для текущего сервиса: { own, legacy } либо null (миграции нет).
function aiCmSafePctMigrationSource() {
  const svc = getServiceKey();
  const from = (AI_CM_SAFE_PCT_MIGRATIONS && AI_CM_SAFE_PCT_MIGRATIONS[svc]) || '';
  if (!from) return null;
  return { own: 'ai_cm_safe_pct_' + svc, legacy: 'ai_cm_safe_pct_' + from };
}

// Решение миграции (чистая функция, тестируется без storage): значение для записи в свой
// ключ либо null — «миграция не нужна». own === undefined ⇒ своего ключа ещё нет.
function aiCmSafePctMigrationValue(own: unknown, legacy: unknown): number | null {
  if (own !== undefined) return null; // ключ уже есть (в т.ч. null = «Авто») — не трогаем
  if (typeof legacy !== 'number' || !(legacy > 0)) return null;
  return legacy;
}

// Чтение пары ключей + однократная запись мигрированного значения.
// Контракт: false — миграция для этого сервиса НЕ применяется, ни storage-обращений, ни
// колбэка (вызывающая сторона читает порог сама); true — миграция запущена, и onDone
// вызовется РОВНО ОДИН РАЗ: с числом (миграция выполнена) либо null (мигрировать нечего).
function aiCmMigrateSafePct(onDone: (value: number | null) => void): boolean {
  const cb = (typeof onDone === 'function') ? onDone : function () { };
  let done = false;
  const finish = function (value: number | null) { if (done) return; done = true; cb(value); };
  try {
    const pair = aiCmSafePctMigrationSource();
    if (!pair) return false;
    if (!isExtensionValid()) return false;
    chrome.storage.sync.get([pair.own, pair.legacy], function (d: Record<string, unknown> | null | undefined) {
      try {
        const migrated = aiCmSafePctMigrationValue(d ? d[pair.own] : undefined, d ? d[pair.legacy] : undefined);
        if (typeof migrated !== 'number') { finish(null); return; }
        try { chrome.storage.sync.set({ [pair.own]: migrated }); } catch (eMigrateSet) { swallowSoft(eMigrateSet, 'widget:aiCmMigrateSafePct-set'); }
        finish(migrated);
      } catch (eMigrateApply) { swallowSoft(eMigrateApply, 'widget:aiCmMigrateSafePct-apply'); finish(null); }
    });
    return true;
  } catch (eMigrate) {
    swallowSoft(eMigrate, 'widget:aiCmMigrateSafePct');
    // storage.get сорвался синхронно — колбэк всё равно должен сработать (иначе порог не
    // прочитается вообще), поэтому сообщаем «мигрировать нечего» и остаёмся в ветке true.
    finish(null);
    return true;
  }
}

// ========== v1.18/v1.22: сброс состояния виджета при смене чата в SPA ==========
function resetConversationState(): void {
  // O-27/O-32 (диагностика, только измерение): тип документа (captcha/чат/поиск) и
  // источник вызова (кто именно сбросил состояние). Гейт — aiCmDebug (utils/debug.ts);
  // поведение/сброс не меняются.
  if (typeof aiCmDiagLine === 'function') {
    aiCmDiagLine('gsa-state', {
      point: 'resetConversationState',
      verdict: 'reset',
      reason: 'caller-see-src',
      doc: (typeof aiCmDiagDocKind === 'function') ? aiCmDiagDocKind() : 'unknown',
      site: (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) || '',
      threadId: (typeof aiCmDomThreadId === 'function') ? aiCmDomThreadId() : '',
      src: (typeof aiCmDiagStack === 'function') ? aiCmDiagStack(1) : ''
    });
  }
  if (typeof window.__aiCmTraceSeq !== 'number') window.__aiCmTraceSeq = 0; // strict-core B8: сужение типа под ++ (семантика прежняя)
  debugLog('log', '[content-trace] RESET виджета seq=' + (++window.__aiCmTraceSeq || (window.__aiCmTraceSeq = 1)) + ' t=' + Date.now());
  // S4/I6: снимок и процент принадлежат КОНКРЕТНОМУ чату. Если опубликованный снимок
  // относится к текущему чату (canonical convId совпал), reset его НЕ стирает — иначе бейдж
  // мигал бы «—» на каждом внутреннем пересбросе того же разговора. Чужой снимок гасится.
  var aiCmResetCid = (typeof aiCmCanonicalConvId === 'function') ? (aiCmCanonicalConvId() || '') : '';
  var aiCmResetKeepSnap = !!(aiCmResetCid && typeof lastTokensSnapshot !== 'undefined'
    && lastTokensSnapshot && lastTokensSnapshot.convId && lastTokensSnapshot.convId === aiCmResetCid);
  baseText = '';
  baseCount = 0;
  baseSeen = false;
  // v96 (баг 34.6%): сырой счётчик снимка (detail.count ДО дедупликации) не перетекает в другой чат
  aiCmNetRawCount = 0;
  aiCmNetRawCountUsed = -1;
  // v1.9 (canonical): источник базы (dom|net) тоже принадлежит текущему разговору.
  aiCmBaseSource = '';
  baseComplete = false;
  baseCompleteReason = '';
  // O-43: смена треда — ЕДИНСТВЕННЫЙ сброс монотонного латча сетевой полноты GSA
  // ('site|threadId' → 1, core/state.js). Внутри одного разговора латч не снимается ничем
  // (регрессия baseComplete от поздних эмитов с historyComplete=0 его не касается);
  // на новом треде прежняя полнота права на файл не даёт. Сброс — по ФАКТУ смены threadId
  // (DOM-атрибут data-session-thread-id), а не на каждый вызов этого сброса: сюда приходят
  // и «холостые» вызовы (conv-changed без смены id, не-чат документ) — на них латч жив, иначе
  // один поздний эмит с historyComplete=0 в уже полном разговоре запретил бы честный файл.
  // Хелпера нет (срез-песочницы тестов) → ничего не сбрасывается, поведение прежнее.
  if (typeof aiCmGsaNetworkCompleteReset === 'function') {
    aiCmGsaNetworkCompleteReset((typeof aiCmDomThreadId === 'function') ? (aiCmDomThreadId() || '') : '');
  }
  // v53: чистка поздних re-check и курсорных флагов при смене чата (не перетекают в другой чат)
  try { aiCmLateCheckByConv = {}; aiCmCursorLiveByConv = {}; } catch (eReset) { }
  // v1.13.1: подтверждение полноты (reachedStart) тоже не перетекает в другой чат
  try { aiCmBaseConfirmedByConv = {}; } catch (eReset2) { }
  // v63: low-confidence флаг тоже не перетекает в другой чат
  try { aiCmLowConfidenceByConv = {}; } catch (eResetLc63) { }
  // R1: soft-final флаг Qwen (time-cap/page-cap/no-gain) — тоже на чат, не перетекает
  try { aiCmPartialSoftByConv = {}; } catch (eResetPs63) { }
  // v54: сброс детектора обрезки и pre-trim латчей при смене чата (не перетекают в другой чат)
  try { trimProbe = {}; preTrimExportFired = {}; trimRetryByConv = {}; } catch (eTrimReset) { }
  // v2.0.30 (AI Studio): кэш разобранной истории в sessionStorage — запись ПРЕДЫДУЩЕГО
  // разговора не должна переживать смену чата (content.js: aiCmAistudioHistoryCacheClear).
  // Хелпера нет (срез-песочницы тестов) → поведение прежнее.
  if (typeof aiCmAistudioHistoryCacheClear === 'function') { aiCmAistudioHistoryCacheClear(); }
  lastBounded = false;
  maxTokenCount = 0;
  // v2.6 (R1) + S4/I6: снимок метрики принадлежит разговору — чужой снимок гасится, иначе
  // панель/шапка экспорта нового чата прочли бы tokens-снимок прошлого. Снимок ТОГО ЖЕ чата
  // переживает reset (иначе переход внутри чата давал бы «—»). typeof-гард — прецедент
  // срез-песочниц тестов (как у aiCmAistudioHistoryCacheClear выше).
  if (!aiCmResetKeepSnap && typeof lastTokensSnapshot !== 'undefined') lastTokensSnapshot = null;
  baseIdSet = null;
  baseSkelSet = null;
  baseAnchors = null;
  lastTailSig = null;
  lastBaseIds = [];
  lastBaseTexts = [];
  lastDetailMessages = null;
  // v1.18 (E-2.3): схлопнутая база метрик не перетекает в другой чат
  aiCmBasePrepared = null;
  lastHistoryWroteKey = null;
  lastThreadId = null;
  detectedModelSlug = '';
  netAttachTokens = 0;
  netAttachBreak = null;
  netServerTokens = 0;
  // 2.4.1 (P2): диалоговый текст и provider input Qwen принадлежат разговору — новый чат
  // не должен мерить объём прошлого и показывать его «в модель сейчас».
  aiCmQwenDialogText = '';
  netQwenProviderInput = 0;
  netQwenProviderSrc = '';
  aiCmQwenArchiveTokens = 0;
  aiCmQwenPartialSince = 0;
  if (typeof aiCmQwenArchiveCancel === 'function') aiCmQwenArchiveCancel();
  aiCmLastWidgetDrawArgs = null;
  netEffectiveLen = 0;
  lastCountTokensText = '';
  lastCountTokensCache = 0;
  lastCountTokensConvId = ''; // Шаг 2: авторитет точного числа принадлежит чату — при смене чата снят
  lastCountTokensErrorText = ''; // Шаг 4: отказ API относился к тексту прошлого чата
  // Приватность/квота: полный текст прошлого чата в BYOK-кэше больше не нужен.
  try {
    if (isExtensionValid() && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove('ai-cm-byok-cache');
    }
  } catch (eByokCache) { swallowSoft(eByokCache, 'widget:reset-byok-cache'); }
  // I6: процент прошлого разговора не держим; процент того же чата reset не сбрасывает.
  if (!aiCmResetKeepSnap) lastPercentage = -1;
  lastResolvedModelId = null;
  lastSnapshotModelName = ''; // v47: модель снимка тоже сбрасывается при смене чата
  restoredTapeLoaded = false; // v28: разрешаем повторное восстановление при смене чата
  cacheRefreshPlanned = {}; // v30.8: сброс — каждый новый SPA-вход в чат снова планирует уточнение после кэша
  restoreDone = false; // v30: сбрасываем флаг восстановления при смене чата
  // v1.6 (D19): per-conv сторожа «уже восстановлено» и дедуп dispatch (v77/D9-A,
  // page-session) сбрасываются ТОЛЬКО на смене чата — SPA-возврат обязан ре-мержить
  // ленту (база=тейп∪сеть, голова истинная). Внутри одного непрерывного визита они
  // остаются — двойной ingest недопустим.
  tapeRestoreSeen = {};         // v77: повторный load/restore для нового входа в чат
  aiCmRestoredDispatched = {};  // v82 (D9-A): повторный dispatch ai-cm-restored-history
  // T1 (v1.16): первый ярус — тот же принцип, что у ленты (v1.6 D19): SPA-возврат в чат
  // обязан ПОВТОРНО прочитать архив и влить его в новую (очищенную) базу. Внутри одного
  // непрерывного визита дедуп сохраняется — повторный dispatch/merge недопустим.
  aiCmArchiveLoadStarted = {};
  aiCmArchiveRestoredDispatched = {};
  aiCmArchiveCountByConv = {}; // T1-fix#2 (v1.16.2): count архива перечитывается на новом входе
  lastEmitConvId = ''; // v35: сброс convId последнего снимка — экспорт старого чата запрещён до нового EMIT
  // v82 (D6): pct прошлого чата не должен стрелять в 0→1 re-check/loader-stop re-check
  // нового чата — гейты autoExportLastPct >= 0 молчат до первого реального pct нового чата.
  autoExportLastPct = -1;
  // v82 (D14): SPA-вход в чат — новый вход = один новый fired. Сбрасываем латч
  // автоэкспорта для целевого conv (per service+convId); внутри входа повторный
  // fired по-прежнему запрещён (already-fired). На холодном открытии латч пуст —
  // сброс no-op, поведение побайтово.
  // v1.18 (F2): для GSA сброс НЕ делаем. Перехватчик на SPA-возврате эмитит КЭШ треда
  // с historyComplete=true, поэтому снятый латч дал бы второй файл того же разговора
  // («SPA-возврат с уже снятым latch → повторный fired» запрещён). Латч GSA живёт по
  // site+threadId и переживает уход/возврат в пределах сессии страницы.
  try {
    var cidD14 = getCurrentConvId() || '';
    var P14 = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    var siteD14 = (currentAdapter && currentAdapter.siteName) || '';
    if (siteD14 === 'google_search') {
      // O-29 (Low, лог-спам): строка печатается только на СМЕНУ состояния SPA-входа.
      // Сигнатура = разговор (URL-id, а у GSA — threadId из DOM) + бит латча O-38 (site|convId):
      // непрерывные сбросы одного и того же разговора при неизменном латче молчат, а ПЕРВЫЙ
      // вход после файра (латч взведён) снова виден. Печатаемый текст не изменён. Хелперы живут
      // в export-manager.js (парсится после widget.js, вызов — на смене чата, т.е. после
      // загрузки всех модулей) — typeof-гард, как у прочих межмодульных вызовов: срез-песочницы
      // тестов без них видят прежнее поведение.
      var logCidD14 = cidD14 ||
        ((typeof aiCmDomThreadId === 'function') ? (aiCmDomThreadId() || '') : '');
      var logFiredD14 = (typeof aiCmAutoExportLogFiredBit === 'function')
        ? aiCmAutoExportLogFiredBit(siteD14, logCidD14) : 0;
      var logChangedD14 = (typeof aiCmAutoExportLogOnChange !== 'function') ||
        aiCmAutoExportLogOnChange('spa-entry', siteD14 + '|' + logCidD14 + '|fired=' + logFiredD14);
      if (logChangedD14) {
        debugLog('log', '[AI CM][auto-export] site=google_search latch kept reason=spa-entry convId=' +
          (cidD14 || '(threadId)'));
      }
    } else if (P14 && typeof P14.resetAutoExportFired === 'function') {
      // Phase 3 (O-38-regression): SPA-вход в УЖЕ экспортированный чат латчи не снимает.
      // Признак — once-латч 'site|convId' (взводится в doAutoExportDownload при успешном
      // файле): снятие латча на входе давало повторный файл того же разговора. Читаем его
      // готовым хелпером aiCmSiteConvFired() из core/content.js — так имя латча в этом сбросе
      // не появляется (инвариант tests/o43-gsa-autoexport-race.test.js:435). typeof-гард — как
      // у прочих межмодульных вызовов: срез-песочницы тестов без content.js видят прежнее поведение.
      var alreadyExportedD14 = (typeof aiCmSiteConvFired === 'function') ? aiCmSiteConvFired() : 0;
      if (alreadyExportedD14) {
        debugLog('log', '[AI CM][auto-export] latch kept reason=already-exported convId=' + (cidD14 || '(threadId)'));
      } else {
        P14.resetAutoExportFired(autoExportFired, siteD14, cidD14);
        // v1.14.1 (O3): session-латч целевого conv снимаем синхронно с L1 — семантика
        // D14 «новый вход = один новый fired» сохраняется и для другой вкладки.
        // Шаг A.1 (security): снятие идёт через SW-канал aiCmLatchRemove (прямой
        // chrome.storage.session из контент-скрипта убран), кэш вкладки правим сразу.
        try {
          if (P14.firedSessionKey) {
            aiCmLatchRemove(siteD14, cidD14);
            var pkD14 = P14.firedSessionKey(siteD14, cidD14);
            if (pkD14 && typeof sessionFiredCache === 'object' && sessionFiredCache) delete sessionFiredCache[pkD14];
          }
        } catch (eO3D14) { }
      }
    } else if (cidD14) {
      delete autoExportFired[cidD14];
    }
  } catch (eD14c) { }
  stale = false; // сбрасываем флаг устаревшей интеграции
  scheduleStaleCheck(); // фиксируем момент смены диалога для 12с-проверки
  if (widgetElement) {
    const circle = widgetElement.querySelector<SVGElement>('.ai-widget-fill');
    const pt = widgetElement.querySelector('.ai-widget-text');
    const tt = widgetElement.querySelector('.ai-widget-tooltip');
    if (circle) {
      const C = 2 * Math.PI * 43;
      circle.style.strokeDasharray = String(C);
      circle.style.strokeDashoffset = String(C);
      circle.style.stroke = zoneColor(0);
    }
    if (pt) pt.textContent = '—'; if (typeof aiCmResetWidgetA11yLabel === 'function') aiCmResetWidgetA11yLabel(widgetElement.querySelector('.ai-widget-circle')); // v1.8.1: «—» вместо ложного 0.0% до первых данных
    // O-35 (ДИАГНОСТИКА, только измерение): qwen-badge — плейсхолдер «—» ветви RESET
    // (сброс состояния виджета сигналом смены разговора). На qwen до фикса дефекта C
    // эта строка не появляется НИКОГДА: событие 'ai-cm-conversation-changed' не приходит.
    try {
      if (typeof aiCmDiagLine === 'function' && typeof currentAdapter !== 'undefined' &&
          currentAdapter && currentAdapter.siteName === 'qwen') {
        aiCmDiagLine('qwen-badge', {
          ts: Date.now(), event: 'placeholder', reason: 'reset-conversation',
          convId: (typeof getCurrentConvId === 'function' ? (getCurrentConvId() || '') : '') || '(none)',
          url: String((typeof location !== 'undefined' && location && location.href) || '')
        });
      }
    } catch (eQbReset) { }
    if (tt) {
      // M-4.2: строка загрузки — ключ content_widget_loading (в песочнице без хелпера — фолбэк)
      const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
      tt.textContent = i18n('content_widget_loading', 'Загрузка контекста...');
    }
  }
  badgeSuppressed = true; // v1.8.1: до первого badge-recv нового convId бейдж не обновляем
  // O-35 (v54): супрессия взведена заново — база НОВОГО convId ещё не принята ни сетью, ни
  // адаптером. Здесь и только здесь «сброс» признака adapterBaseSeen (его ВЗВОД — ровно одна
  // точка: запись базы путём адаптера в core/content.js); без этого состояние прошлого
  // разговора отпускало бы супрессию нового.
  adapterBaseSeen = false;
  // v2.0.34 (AI Studio, fix base-pending): признак «сеть отдала полную историю» — тоже
  // свойство КОНКРЕТНОГО чата: без сброса доверие нового разговора унаследовало бы
  // historyComplete прошлого. Хелпера нет (срез-песочницы тестов виджета) → поведение 1:1.
  if (typeof aiCmNetReadyAistudioReset === 'function') { aiCmNetReadyAistudioReset(); }
  lastWidgetData = null; // v1.8.1: старые данные предыдущего чата более недействительны
  // H23-cosmetic (v1.15.3): 3с-фолбэк request-emit старого чата не должен стрелять в новый —
  // висящий таймер гасим, иначе после SPA-перехода уходит лишний 'ai-cm-request-emit'
  // (MAIN отвечает ретейном, который уже обнулён reset-ом в intercept: пустой ре-эмит).
  // Флаг content-ready тоже обнуляем: новый чат = новый handshake (ре-эмит снимка нового чата).
  // Контракт H23 не меняется — те же события, те же миры, только гигиена таймера/флага.
  try {
    if (aiCmRequestEmitTimer) clearTimeout(aiCmRequestEmitTimer);
    aiCmRequestEmitTimer = null;
    aiCmContentReadySent = false;
  } catch (eH23c) { }
  debugLog('log', '[content] смена чата → состояние виджета сброшено');
  // O-14 (A): RESET не оставляет попапу старый снимок. Снимок живёт в
  // chrome.storage.local (глобальный aiCmState + per-host aiCmState:<host> — те же
  // ключи, что пишет content.js при badge-update). Удаляем ровно эти два ключа;
  // историю (aiCmHistory*), sync-ключи и selectedModel/customLimit НЕ трогаем.
  try {
    if (isExtensionValid() && chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove(['aiCmState', 'aiCmState:' + window.location.hostname]);
    }
  } catch (eResetState14) { swallowSoft(eResetState14, 'widget:resetConversationState-localRemove'); }

  // Critical #1 (п.1.6): смена чата/SPA-страницы — сторож коллизий старой страницы гасим
  // и взводим заново на текущий виджет: в новой вёрстке хост-контролы другие, значение
  // --acm-safe-bottom пересчитывается сразу. Гард по typeof — resetConversationState
  // прогоняется и в песочницах тестов виджета (там хелпера нет, поведение прежнее).
  try {
    if (typeof aiCmRestartWidgetSafeBottomWatch === 'function') aiCmRestartWidgetSafeBottomWatch();
  } catch (eSafeBottomReset) { }
}

// ========== ДИЗАЙН-КОНФИГУРАЦИЯ ==========
const THEME_CONFIGS: Record<string, AiCmThemeConfig> = {
  chatgpt: {
    font: 'Söhne, Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    light: { bgTrack: '#f0f0f0', bgFill: '#10a37f', text: '#212121', tooltipBg: '#ffffff', tooltipText: '#212121', shadow: '0 2px 6px rgba(0,0,0,0.08), 0 0 1px rgba(0,0,0,0.1)', border: '1px solid #e5e5e5' },
    dark: { bgTrack: '#2f2f2f', bgFill: '#19c37d', text: '#ececf1', tooltipBg: '#212121', tooltipText: '#ececf1', shadow: '0 2px 6px rgba(0,0,0,0.3)', border: '1px solid #424242' }
  },
  deepseek: {
    font: 'Inter, system-ui, -apple-system, sans-serif',
    light: { bgTrack: '#e5e7eb', bgFill: '#4d6bfe', text: '#111827', tooltipBg: '#ffffff', tooltipText: '#111827', shadow: '0 4px 12px rgba(77, 107, 254, 0.1)', border: '1px solid #e5e7eb' },
    dark: { bgTrack: '#242b3d', bgFill: '#3d5afe', text: '#f3f4f6', tooltipBg: '#181f30', tooltipText: '#f3f4f6', shadow: '0 4px 20px rgba(0, 0, 0, 0.4)', border: '1px solid #2e374a' }
  },
  gemini: {
    font: '"Google Sans", Roboto, Arial, sans-serif',
    light: { bgTrack: '#e9eef6', bgFill: 'url(#gemini-gradient)', text: '#1f1f1f', tooltipBg: '#e9eef6', tooltipText: '#1f1f1f', shadow: '0 4px 16px rgba(0,0,0,0.08)', border: 'none' },
    dark: { bgTrack: '#37393b', bgFill: 'url(#gemini-gradient)', text: '#e3e3e3', tooltipBg: '#1e1f20', tooltipText: '#e3e3e3', shadow: '0 4px 24px rgba(0,0,0,0.5)', border: 'none' }
  },
  google_search: {
    font: '"Google Sans", Roboto, helvetica, arial, sans-serif',
    light: { bgTrack: '#f1f3f4', bgFill: '#1a73e8', text: '#3c4043', tooltipBg: '#ffffff', tooltipText: '#3c4043', shadow: '0 1px 6px rgba(32,33,36,0.28)', border: '1px solid #dadce0' },
    dark: { bgTrack: '#3c4043', bgFill: '#8ab4f8', text: '#e8eaed', tooltipBg: '#303134', tooltipText: '#e8eaed', shadow: '0 1px 6px rgba(0,0,0,0.4)', border: '1px solid #5f6368' }
  },
  // AI Studio — палитра Google (байтово та же, что google_search): пока ключа не было,
  // aistudio.google.com попадал в ветку google.com и получал эту же палитру. Ключ вводится
  // ради per-service порога (safePctKey), внешний вид виджета на AI Studio не меняется.
  aistudio: {
    font: '"Google Sans", Roboto, helvetica, arial, sans-serif',
    light: { bgTrack: '#f1f3f4', bgFill: '#1a73e8', text: '#3c4043', tooltipBg: '#ffffff', tooltipText: '#3c4043', shadow: '0 1px 6px rgba(32,33,36,0.28)', border: '1px solid #dadce0' },
    dark: { bgTrack: '#3c4043', bgFill: '#8ab4f8', text: '#e8eaed', tooltipBg: '#303134', tooltipText: '#e8eaed', shadow: '0 1px 6px rgba(0,0,0,0.4)', border: '1px solid #5f6368' }
  }
};
// AI Studio — ОТДЕЛЬНОЙ веткой ПЕРЕД `host.includes('google.com')`: иначе aistudio.google.com
// попадает в google-ветку и делит per-service порог виджета (safePctKey) с Google Search.
function getServiceKey(): string {
  const host = window.location.hostname;
  if (host.includes('chatgpt.com')) return 'chatgpt';
  if (host.includes('deepseek.com')) return 'deepseek';
  if (host.includes('gemini.google.com')) return 'gemini';
  if (host.includes('aistudio.google.com')) return 'aistudio';
  if (host.includes('google.com')) return 'google_search';
  return host.includes('perplexity.ai') ? 'perplexity' : host.includes('chat.qwen.ai') ? 'qwen' : host.includes('claude.ai') ? 'claude' : 'chatgpt';
}

// H22/H24: in-app тема СЕРВИСА (Gemini «Настройки → Тема», Claude «Тема: тёмная») приоритетнее
// prefers-color-scheme.
// Признак 1 — класс-токены dark-theme/light-theme на html/body (Gemini: body.theme-host.dark-theme;
// CSS страницы: gemini-dom-sample.html:75 `:where(.theme-host):where(.dark-theme)`).
// H24: гейт токенов оставлен ТОЛЬКО Gemini — у claude.ai токенов темы в разметке нет
// (DOM-образца нет, тема живёт на computed-фоне; адаптер Claude DOM-парсинг не ведёт).
// Признак 2 (H24: ВСЕ сервисы) — computed-яркость НЕПРОЗРАЧНОГО фона [body, documentElement].
// H24 live (2026-09-09): у тёмного Claude тёмный фон лежит на body/обёртке, а documentElement
// прозрачен — прежний проб (Gemini-гейт + только html) давал null → фолбэк matchMedia (светлая ОС)
// → светлый виджет на чёрной странице. Поэтому проб обобщён: body первым, оба элемента, все сервисы.
// Правило паритета H22 НЕ меняется: СВЕТЛЫЙ фон никогда не понижает до light (светлые страницы
// всех шести сервисов байтово прежние — решает matchMedia, последний фолбэк).
// Возврат: 'dark' | 'light' | null (null → прежняя цепочка).
function aiCmInAppTheme(): 'dark' | 'light' | null {
  try {
    const root = document.documentElement;
    const body = document.body;
    if (getServiceKey() === 'gemini') { // H22: токены темы есть только в разметке Gemini
      const cls = ((root && root.className) || '') + ' ' + ((body && body.className) || '');
      if (/(^|\s)dark-theme(\s|$)/.test(cls)) return 'dark';
      if (/(^|\s)light-theme(\s|$)/.test(cls)) return 'light';
      // Gemini может держать тему не на html/body, а на элементе-хосте .theme-host
      const hostEl = document.querySelector('.theme-host.dark-theme, .theme-host.light-theme');
      if (hostEl) return hostEl.classList.contains('dark-theme') ? 'dark' : 'light';
    }
    const probes = [body, root]; // H24: body первым — у claude.ai тёмный фон на body/обёртке
    for (let i = 0; i < probes.length; i++) {
      const el = probes[i];
      if (!el || typeof window.getComputedStyle !== 'function') continue;
      const c = window.getComputedStyle(el).backgroundColor || '';
      const m = c.match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s]+([\d.]+))?/);
      if (!m) continue;
      if (m[4] !== undefined && parseFloat(m[4]) === 0) continue; // прозрачный — не сигнал
      if ((0.2126 * (+m[1]) + 0.7152 * (+m[2]) + 0.0722 * (+m[3])) < 100) return 'dark';
    }
    return null;
  } catch (e) { return null; }
}
function isDarkMode(): boolean {
  const htmlClass = document.documentElement.classList;
  const bodyClass = document.body.classList;
  const dataTheme = document.documentElement.getAttribute('data-theme') || document.body.getAttribute('data-theme');
  if (htmlClass.contains('dark') || bodyClass.contains('dark') || dataTheme === 'dark') return true;
  if (htmlClass.contains('light') || bodyClass.contains('light') || dataTheme === 'light') return false;
  const inApp = aiCmInAppTheme(); // H22: тема сервиса важнее темы ОС
  if (inApp === 'dark') return true;
  if (inApp === 'light') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}
// H25 (live 2026-09-09, Claude): живой переключатель темы сервиса НЕ перекрашивал виджет до F5.
// Диагностика тёмной темы Claude без F5: body=rgb(21,21,21) (проб яркости его ловит), html прозрачен,
// htmlCls="cds-root h-screen antialiased scroll-smooth", bodyCls="bg-surface-1 text-primary font-sans
// min-h-screen chat-ui-core" — тема приходит ТОЛЬКО сменой CSS-переменных, атрибуты html/body не
// мутируют → themeObserver H22 молчит, matchMedia (тема ОС не менялась) молчит, и палитра читалась
// лишь при инициализации виджета → перекрас только после reload. Детект (aiCmInAppTheme, проб
// [body, root]) корректен — чиним ТРИГГЕР, а не детект.
// H25: медленный дубль-страховка для всех шести сервисов — сравнение isDarkMode() с последней
// ПРИМЕНЁННОЙ темой виджета. Запись делает сам applyNativeStyles, поэтому быстрый путь H22
// (themeObserver на класс-токены Gemini + matchMedia) остаётся байтово прежним.
// Гард тихого пути: при неизменной теме — НИ ОДНОЙ style-записи (никаких applyNativeStyles-вызовов).
let aiCmWidgetAppliedTheme: boolean | null = null; // true=dark, false=light, null=палитра ещё не применялась
let aiCmThemePollTimer: ReturnType<typeof setInterval> | null = null;
const AI_CM_THEME_POLL_MS = 5000;
// Lifecycle (аудит 2026-12-12, §6.4): themeObserver H22 и matchMedia change-слушатель
// живут вместе с контейнером виджета. Держим ссылки, чтобы повторный createWidget не
// оставлял старый observer на detached-контейнере (утечка до этого teardown не было).
let aiCmThemeObserver: MutationObserver | null = null;
let aiCmThemeMql: MediaQueryList | null = null;
let aiCmThemeMqlHandler: (() => void) | null = null;
function applyNativeStyles(container: HTMLElement): void {
  const serviceKey = getServiceKey();
  const isDark = isDarkMode();
  const config = THEME_CONFIGS[serviceKey] || THEME_CONFIGS.chatgpt;
  const styles = isDark ? config.dark : config.light;
  container.style.setProperty('--w-font', config.font);
  container.style.setProperty('--w-bg-track', styles.bgTrack);
  container.style.setProperty('--w-bg-fill', styles.bgFill);
  container.style.setProperty('--w-text', styles.text);
  container.style.setProperty('--w-tooltip-bg', styles.tooltipBg);
  container.style.setProperty('--w-tooltip-text', styles.tooltipText);
  container.style.setProperty('--w-shadow', styles.shadow);
  container.style.setProperty('--w-border', styles.border);
  aiCmWidgetAppliedTheme = isDark; // H25: единственный источник правды о применённой палитре
}
// H25: перекрас виджета ТОЛЬКО при фактической смене темы (isDarkMode() ≠ применённая палитра).
// Возврат true — палитра переприменена. Байтово тихий путь: при неизменной теме функция не
// пишет ни одного style-свойства и не вызывает applyNativeStyles.
function aiCmRefreshThemeIfNeeded(): boolean {
  try {
    const el = widgetElement;
    if (!el) return false;
    if (typeof el.isConnected === 'boolean' && !el.isConnected) return false; // виджет снят со страницы
    const nowDark = isDarkMode();
    if (aiCmWidgetAppliedTheme === nowDark) return false;
    applyNativeStyles(el); // перекрас круга/трека/текста/тултипа/панели по THEME_CONFIGS[site][dark|light]
    debugLog('log', '[AI CM][theme] палитра виджета перекрашена: ' + (nowDark ? 'dark' : 'light') +
      ' (live-смена темы сервиса, без reload)');
    return true;
  } catch (eTh25) { return false; }
}
// H25: страховочный опрос — тема сервиса может смениться без мутации атрибутов и без смены темы ОС.
function aiCmStartThemePoll(): void {
  aiCmStopThemePoll();
  aiCmThemePollTimer = setInterval(function () {
    if (!widgetElement || (typeof widgetElement.isConnected === 'boolean' && !widgetElement.isConnected)) {
      aiCmStopThemePoll(); // виджет удалён (showWidget=false / DOM вычищен страницей) — таймер гасим
      return;
    }
    aiCmRefreshThemeIfNeeded();
  }, AI_CM_THEME_POLL_MS);
}
function aiCmStopThemePoll(): void {
  if (aiCmThemePollTimer) { clearInterval(aiCmThemePollTimer); aiCmThemePollTimer = null; }
}
// Audit 2026-12-12 §6.4: единый teardown ресурсов, привязанных к текущему контейнеру.
// Вызывается перед повторным созданием виджета (createWidget), из обработчиков при
// отвязке контейнера и доступен вызывающей стороне как aiCmWidgetTeardown().
// DOM-узел не удаляет и widgetElement не обнуляет — это делает владелец (content.js).
function aiCmWidgetTeardown(): void {
  if (aiCmThemeObserver) {
    try { aiCmThemeObserver.disconnect(); } catch (eThemeDisconnect) {
      if (typeof swallowSoft === 'function') swallowSoft(eThemeDisconnect, 'widget:theme-observer-disconnect');
    }
    aiCmThemeObserver = null;
  }
  if (aiCmThemeMql && aiCmThemeMqlHandler && typeof aiCmThemeMql.removeEventListener === 'function') {
    try { aiCmThemeMql.removeEventListener('change', aiCmThemeMqlHandler); } catch (eThemeMqlRemove) {
      if (typeof swallowSoft === 'function') swallowSoft(eThemeMqlRemove, 'widget:theme-mql-remove');
    }
  }
  aiCmThemeMql = null;
  aiCmThemeMqlHandler = null;
  // H25 poll и сторож safe-bottom тоже привязаны к контейнеру — гасим их вместе с темой.
  if (typeof aiCmStopThemePoll === 'function') aiCmStopThemePoll();
  if (typeof aiCmStopWidgetSafeBottomWatch === 'function') aiCmStopWidgetSafeBottomWatch();
}

// ===== O-1: показ виджета только после первой записи базы =====
// Пока гейт aiCmBadgeHoldActive() (content.js) держит бейдж, контейнер снят с отрисовки:
// пользователь не видит ни начальный плейсхолдер из разметки, ни заниженную DOM-оценку.
// P2a: сам начальный плейсхолдер разметки — «—» (а не DOM-догадка «0.0%»): до первого
// updateWidget ни имя модели, ни tokens, ни pct не печатаются; новых состояний и
// индикатора «загрузка» не вводится (тултип — прежний content_widget_loading).
// Показ — ровно в updateWidget (первый расчёт уже разложен по circle/text/tooltip)
// либо по таймауту-фолбэку из content.js (сеть молчит → прежнее поведение).
function aiCmRevealWidget(): void {
  try {
    if (!widgetElement) return;
    if (widgetElement.style.display === 'none') widgetElement.style.display = '';
  } catch (eRev) { }
}

// ========== Critical #1 UI-аудита 2026-09-28 (находка #1): collision-safe позиция ==========
// Индикатор 64×64 в правом нижнем углу перекрывал поле ввода и кнопку отправки на узком
// окне (WCAG 2.2 AA 1.4.10 Reflow). Индикатор поднимается на высоту ближайшего нижнего
// хост-контрола через --acm-safe-bottom; форма индикатора не меняется: edge-режим 28×44
// отклонён (28px < 44px HIG, процент внутри кольца 24.6px нечитаем — это визуальный
// редизайн с отдельной приёмкой). Потолок min(40vh, 320px) — честная граница: контрол
// выше потолка остаётся частично перекрыт (known limit, не баг).
// ВАЖНО (п.1.7): значение пишет ТОЛЬКО эта функция. applyNativeStyles и гард H25
// («при неизменной теме — ни одной style-записи») не тронуты байтово.
const AI_CM_SAFE_BOTTOM_DEFAULT = 24;
const AI_CM_SAFE_BOTTOM_MIN = 12;
const AI_CM_SAFE_BOTTOM_GAP = 12;
const AI_CM_SAFE_BOTTOM_MAX_PX = 320;
const AI_CM_SAFE_BOTTOM_MAX_VH = 0.4;
const AI_CM_SAFE_BOTTOM_THROTTLE_MS = 150;
// Кандидаты — точки ввода (п.1.2). Всё внутри нашего виджета исключается отдельно.
const AI_CM_BOTTOM_CONTROL_SELECTOR = 'textarea, [contenteditable=""], [contenteditable="true"], [role="textbox"], button[type="submit"]';
const AI_CM_SAFE_BOTTOM_LISTEN_OPTS = { capture: true, passive: true };
let aiCmSafeBottomWatchContainer: HTMLElement | null = null;
let aiCmSafeBottomObserver: MutationObserver | null = null;
let aiCmSafeBottomTimer: ReturnType<typeof setTimeout> | null = null;
let aiCmSafeBottomRafPending = false;
let aiCmSafeBottomLastRunAt = 0;

function aiCmWidgetHostEl(container: HTMLElement | null): HTMLElement | null {
  if (container) return container;
  return (typeof document !== 'undefined' && document && document.getElementById) ? document.getElementById('ai-context-widget') : null;
}

// Чистое вычисление (без записи в DOM) — его же прогоняют D-пины на подменённых rect.
function aiCmComputeWidgetSafeBottom(container: HTMLElement | null): number {
  const vh = (typeof window !== 'undefined' && typeof window.innerHeight === 'number') ? window.innerHeight : 0;
  if (!(vh > 0)) return AI_CM_SAFE_BOTTOM_DEFAULT;
  const host = aiCmWidgetHostEl(container);
  let minTop = null;
  if (typeof document !== 'undefined' && document && typeof document.querySelectorAll === 'function') {
    const controls = document.querySelectorAll(AI_CM_BOTTOM_CONTROL_SELECTOR);
    for (let i = 0; i < controls.length; i++) {
      const el = controls[i] as HTMLElement;
      if (host && el !== host && host.contains && host.contains(el)) continue; // внутри виджета — не хост-контрол
      if (!el.offsetParent) continue;                                          // скрыт/снят с отрисовки
      const rect = (typeof el.getBoundingClientRect === 'function') ? el.getBoundingClientRect() : null;
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) continue;
      if (!(rect.bottom > vh * 0.5)) continue; // контрол верхней половины экрана виджету не мешает
      if (!(rect.top < vh)) continue;          // ниже окна — не в счёте
      if (minTop === null || rect.top < minTop) minTop = rect.top; // несколько контролов → минимальный top
    }
  }
  const raw = (minTop === null) ? AI_CM_SAFE_BOTTOM_DEFAULT : (vh - minTop + AI_CM_SAFE_BOTTOM_GAP);
  const capped = Math.min(raw, vh * AI_CM_SAFE_BOTTOM_MAX_VH, AI_CM_SAFE_BOTTOM_MAX_PX);
  return Math.max(AI_CM_SAFE_BOTTOM_MIN, capped);
}

function aiCmUpdateWidgetSafeBottom(container: HTMLElement | null): number {
  const px = aiCmComputeWidgetSafeBottom(container);
  const host = aiCmWidgetHostEl(container);
  try {
    if (host && host.style && typeof host.style.setProperty === 'function') host.style.setProperty('--acm-safe-bottom', px + 'px');
  } catch (eSafeBottomWrite) { }
  return px;
}

function aiCmSafeBottomFlush() {
  aiCmSafeBottomTimer = null;
  aiCmSafeBottomRafPending = false;
  const el = aiCmSafeBottomWatchContainer;
  if (!el) return; // сторож снят (смена SPA-страницы / resetConversationState)
  // Виджет удалён из DOM (showWidget=false, content.js:2879) — сторож гаснет сам, как
  // theme-poll H25: иначе MutationObserver по document.body жил бы вечно.
  if (typeof el.isConnected === 'boolean' && !el.isConnected) { aiCmStopWidgetSafeBottomWatch(); return; }
  aiCmSafeBottomLastRunAt = Date.now();
  aiCmUpdateWidgetSafeBottom(el);
}

// Throttle 150 мс (п.1.6): первый пересчёт после простоя — в кадре отрисовки, частые
// подряд схлопываются в один отложенный. Отдельный таймер, а не debounce: позиция
// обновляется и во время непрерывного скролла/набора, а не только после паузы.
function aiCmSafeBottomSchedule() {
  if (!aiCmSafeBottomWatchContainer) return;
  if (aiCmSafeBottomTimer !== null || aiCmSafeBottomRafPending) return;
  const elapsed = Date.now() - aiCmSafeBottomLastRunAt;
  if (elapsed < AI_CM_SAFE_BOTTOM_THROTTLE_MS) {
    aiCmSafeBottomTimer = setTimeout(function () {
      aiCmSafeBottomTimer = null;
      aiCmSafeBottomSchedule();
    }, AI_CM_SAFE_BOTTOM_THROTTLE_MS - elapsed);
    return;
  }
  aiCmSafeBottomRafPending = true;
  const raf = (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function')
    ? function (cb: () => void) { window.requestAnimationFrame(cb); }
    : function (cb: () => void) { setTimeout(cb, 16); };
  raf(function () { aiCmSafeBottomFlush(); });
}

// Идемпотентно (п.1.6): один сторож на документ — повторный createWidget не плодит ни
// наблюдателя, ни слушателей; контейнер сменился — прежний сторож гасится.
function aiCmStartWidgetSafeBottomWatch(container: HTMLElement | null): void {
  if (!container || typeof document === 'undefined' || !document.body) return;
  if (aiCmSafeBottomWatchContainer === container && aiCmSafeBottomObserver) return;
  aiCmStopWidgetSafeBottomWatch();
  aiCmSafeBottomWatchContainer = container;
  try {
    if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', aiCmSafeBottomSchedule, AI_CM_SAFE_BOTTOM_LISTEN_OPTS);
      window.addEventListener('scroll', aiCmSafeBottomSchedule, AI_CM_SAFE_BOTTOM_LISTEN_OPTS);
    }
    if (typeof MutationObserver === 'function') {
      aiCmSafeBottomObserver = new MutationObserver(aiCmSafeBottomSchedule);
      aiCmSafeBottomObserver.observe(document.body, { childList: true, subtree: true });
    }
  } catch (eSafeBottomWatch) { }
  // Стартовое значение: без коллизии это 24px — позиция байтово прежняя (R-пин).
  aiCmSafeBottomLastRunAt = Date.now();
  aiCmUpdateWidgetSafeBottom(container);
}

function aiCmStopWidgetSafeBottomWatch(): void {
  if (aiCmSafeBottomTimer !== null) { clearTimeout(aiCmSafeBottomTimer); aiCmSafeBottomTimer = null; }
  aiCmSafeBottomRafPending = false;
  if (aiCmSafeBottomObserver) {
    try { aiCmSafeBottomObserver.disconnect(); } catch (eSafeBottomUnobserve) { }
    aiCmSafeBottomObserver = null;
  }
  try {
    if (typeof window !== 'undefined' && window && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', aiCmSafeBottomSchedule, AI_CM_SAFE_BOTTOM_LISTEN_OPTS);
      window.removeEventListener('scroll', aiCmSafeBottomSchedule, AI_CM_SAFE_BOTTOM_LISTEN_OPTS);
    }
  } catch (eSafeBottomUnbind) { }
  aiCmSafeBottomWatchContainer = null;
}

// Смена SPA-страницы/чата (resetConversationState): сторож старой страницы гасим и
// взводим заново на текущий виджет — в новой вёрстке хост-контролы другие.
function aiCmRestartWidgetSafeBottomWatch(): void {
  aiCmStopWidgetSafeBottomWatch();
  if (widgetElement) aiCmStartWidgetSafeBottomWatch(widgetElement);
}

// ========== Critical #2 UI-аудита 2026-09-28 (находка #2): доступность индикатора ==========
// WCAG 2.2 AA: 2.1.1 (клавиатура), 2.4.7 (видимый фокус), 4.1.2 (имя/роль/состояние);
// панель связана с индикатором через aria-controls/aria-expanded (пп.2.1-2.7).
let aiCmWidgetA11yBound = false;

function aiCmWidgetCircleEl(): Element | null {
  return (widgetElement && typeof widgetElement.querySelector === 'function') ? widgetElement.querySelector('.ai-widget-circle') : null;
}
function aiCmWidgetPanelEl(): Element | null {
  return (widgetElement && typeof widgetElement.querySelector === 'function') ? widgetElement.querySelector('.ai-widget-panel') : null;
}

// Единственный путь открытия/закрытия панели: класс .open и aria-expanded меняются
// вместе (п.2.4), при открытии фокус уходит в поле панели (п.2.7).
function aiCmSetWidgetPanelOpen(open: boolean, restoreFocus?: boolean): boolean {
  const panel = aiCmWidgetPanelEl();
  const circle = aiCmWidgetCircleEl();
  if (!panel || !circle) return false;
  const isOpen = open === true;
  panel.classList.toggle('open', isOpen);
  if (widgetElement) widgetElement.classList.toggle('ai-panel-open', isOpen);
  circle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  if (isOpen) {
    updatePanel();
    const input = (widgetElement && typeof widgetElement.querySelector === 'function') ? widgetElement.querySelector<HTMLInputElement>('.ai-cm-input') : null;
    if (input && typeof input.focus === 'function') { try { input.focus(); } catch (eA11yFocusIn) { } }
  } else if (restoreFocus === true && typeof (circle as HTMLElement).focus === 'function') {
    try { (circle as HTMLElement).focus(); } catch (eA11yFocusOut) { }
  }
  return isOpen;
}

function aiCmToggleWidgetPanel(restoreFocus?: boolean): void {
  const panel = aiCmWidgetPanelEl();
  if (!panel) return;
  aiCmSetWidgetPanelOpen(!panel.classList.contains('open'), restoreFocus);
}

function aiCmWidgetA11yKeydown(e: KeyboardEvent): void {
  if (!e || !widgetElement) return;
  const panel = aiCmWidgetPanelEl();
  if (!panel || !panel.classList.contains('open')) return;
  if (e.key !== 'Escape' && e.key !== 'Esc') return;
  if (typeof e.preventDefault === 'function') e.preventDefault();
  aiCmSetWidgetPanelOpen(false, true); // п.2.5: закрыть и вернуть фокус на индикатор
}

function aiCmWidgetA11yDocClick(e: MouseEvent): void {
  if (!e || !widgetElement) return;
  const panel = aiCmWidgetPanelEl();
  if (!panel || !panel.classList.contains('open')) return;
  const target = e.target as Element | null;
  // Клик внутри виджета (индикатор/панель) — не «вне панели»: переключение делает сам
  // индикатор, иначе один и тот же клик закрывал бы и тут же открывал панель.
  if (target && typeof target.closest === 'function' && target.closest('#ai-context-widget')) return;
  // restoreFocus=false: пользователь уже ушёл курсором в другое место страницы, возврат
  // фокуса на индикатор украл бы его у элемента под курсором. Клавиатурные закрытия
  // (Escape, Enter/Space, клик по индикатору) фокус на индикатор возвращают.
  aiCmSetWidgetPanelOpen(false, false);
}

function aiCmBindWidgetA11y(): void {
  if (aiCmWidgetA11yBound) return;
  if (typeof document === 'undefined' || !document || typeof document.addEventListener !== 'function') return;
  aiCmWidgetA11yBound = true;
  // capture: хост-страницы глушат всплытие (Escape у модалок чата), а панель обязана
  // закрываться — иначе пользователь с клавиатуры остаётся в «запертой» панели.
  document.addEventListener('keydown', aiCmWidgetA11yKeydown, true);
  document.addEventListener('click', aiCmWidgetA11yDocClick, true);
}

// П.2.3: доступное имя — «{app}: {pct}% контекста использовано, {status}»; статус по тем
// же границам зон, что у zoneColor (v2.0.13: настроенные пороги, дефолт 70/95).
// Строки — только _locales (content_a11y_*).
function aiCmSetWidgetA11yLabel(circleEl: Element | null, percentage: number): void {
  if (!circleEl || typeof circleEl.setAttribute !== 'function') return;
  const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
  const pct = (typeof percentage === 'number' && isFinite(percentage)) ? percentage : 0;
  const pctLabel = pct.toFixed(1);
  const bounds = (typeof aiCmRingBounds === 'function') ? aiCmRingBounds() : [70, 95];
  const status = (pct < bounds[0]) ? i18n('content_a11y_status_ok', 'норма')
    : ((pct < bounds[1]) ? i18n('content_a11y_status_warning', 'внимание')
      : i18n('content_a11y_status_critical', 'критично'));
  circleEl.setAttribute('aria-label', i18n('content_a11y_circle_label', 'AI Context Monitor: ' + pctLabel + '% контекста использовано, ' + status, [pctLabel, status]));
}

// v2.0.13: чтение настроенных порогов и живой перекрас кольца. Виджет в контент-скрипте
// НЕ видит utils/gemini-intercept-logic.js (его нет в manifest.json content_scripts),
// поэтому читает chrome.storage.local сам — та же модель, что у aiCmLoadProactiveFlag в
// core/content.js. Гарды typeof: в изолированных песочницах регрессии chrome нет вовсе.
function aiCmRepaintRing(): void {
  if (typeof widgetElement === 'undefined' || !widgetElement) return;
  var data = (typeof lastWidgetData !== 'undefined' && lastWidgetData) ? lastWidgetData : null;
  if (!data || typeof data.percentage !== 'number' || !isFinite(data.percentage)) return;
  var fill = widgetElement.querySelector<SVGElement>('.ai-widget-fill');
  if (fill && fill.style) fill.style.stroke = zoneColor(data.percentage);
  try {
    if (typeof aiCmSetWidgetA11yLabel === 'function') {
      aiCmSetWidgetA11yLabel(widgetElement.querySelector('.ai-widget-circle'), data.percentage);
    }
  } catch (eRingA11y) { }
}
function aiCmLoadRingThresholds(): void {
  if (typeof chrome === 'undefined' || !chrome || !chrome.storage || !chrome.storage.local) return;
  try {
    chrome.storage.local.get(['aiCmProactiveThresholds'], function (res: Record<string, unknown> | null | undefined) {
      aiCmRingThresholds = (res && res.aiCmProactiveThresholds !== undefined) ? res.aiCmProactiveThresholds : null;
      aiCmRepaintRing();
    });
  } catch (eRingGet) { swallowSoft(eRingGet, 'widget:loadRingThresholds'); }
  try {
    // Флаг «подписка взведена» живёт на самой функции, а не в модульной переменной: тела
    // функций регрессия режет из исходника и исполняет в песочнице без соседних объявлений
    // (модульный флаг там либо ReferenceError, либо протечка между песочницами).
    var selfRing: any = aiCmLoadRingThresholds;
    if (chrome.storage.onChanged && !selfRing.aiCmBound) {
      selfRing.aiCmBound = true;
      chrome.storage.onChanged.addListener(function (changes: Record<string, { newValue?: unknown } | undefined>, areaName: string) {
        if (areaName !== 'local' || !changes || !changes.aiCmProactiveThresholds) return;
        // storage.onChanged кладёт сам массив в newValue: перекрас без перезагрузки страницы.
        aiCmRingThresholds = changes.aiCmProactiveThresholds.newValue;
        aiCmRepaintRing();
      });
    }
  } catch (eRingWatch) { }
}

// ========== ВИДЖЕТ (со стрелками ▲▼) ==========
// Gemini включает Trusted Types: DOMParser.parseFromString(string) падает с
// "This document requires 'TrustedHTML' assignment". Создаём политику один раз
// и передаём TrustedHTML; на страницах без TT остаётся обычная строка.
let aiCmWidgetHtmlPolicy: any = null;
function aiCmWidgetTrustedHtml(html: string): any {
  try {
    if (aiCmWidgetHtmlPolicy) return aiCmWidgetHtmlPolicy.createHTML(html);
    if (typeof window !== 'undefined' && (window as any).trustedTypes &&
        typeof (window as any).trustedTypes.createPolicy === 'function') {
      const names = ['ai-context-monitor-widget', 'ai-cm-widget', 'ai-cm-diag'];
      for (let i = 0; i < names.length; i++) {
        try {
          aiCmWidgetHtmlPolicy = (window as any).trustedTypes.createPolicy(names[i], {
            createHTML: function (value: string) { return value; }
          });
          return aiCmWidgetHtmlPolicy.createHTML(html);
        } catch (ePolicy) {
          aiCmWidgetHtmlPolicy = null;
        }
      }
    }
  } catch (eTrusted) {
    if (typeof swallowSoft === 'function') swallowSoft(eTrusted, 'widget:trusted-types');
  }
  return html;
}

function createWidget(): void {
  if (typeof widgetDesired !== 'undefined' && !widgetDesired) return;
  if (typeof document === 'undefined' || !document.body) return;
  if (document.getElementById('ai-context-widget')) return;
  // Audit 2026-12-12 §6.4: DOM-узел прошлого виджета мог быть уже удалён (showWidget=false),
  // но observer/matchMedia-слушатель прошлого контейнера ещё живы — снимаем их до создания
  // новых. Гард typeof — песочницы тестов режут createWidget без соседних хелперов.
  if (typeof aiCmWidgetTeardown === 'function') aiCmWidgetTeardown();
  // M-4.2: строки разметки виджета — из _locales (ключи content_*); в изолированной
  // песочнице регрессии хелпера локали нет — остаются прежние русские литералы.
  const t = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
  const container = document.createElement('div');
  container.id = 'ai-context-widget';
  container.replaceChildren(...(function (h) { var html = (typeof aiCmWidgetTrustedHtml === 'function') ? aiCmWidgetTrustedHtml('<body>' + h + '</body>') : '<body>' + h + '</body>'; var d = new DOMParser().parseFromString(html, 'text/html'); var o = []; for (var n = d.body.firstChild; n; n = n.nextSibling) o.push(document.importNode(n, true)); return o; })(`<style> #ai-context-widget { position: fixed; bottom: var(--acm-safe-bottom, 24px); right: 24px; z-index: 999999; font-family: var(--w-font); user-select: none; --w-radius-s: 6px; --w-radius-m: 8px; --w-radius-l: 10px; --w-space-xs: 4px; --w-space-s: 6px; --w-space-m: 8px; --w-space-l: 10px; --w-space-xl: 12px; --w-type-s: 11px; --w-type-m: 12px; --w-type-l: 13px; } .ai-widget-circle { width: 64px; height: 64px; position: relative; cursor: pointer; background: var(--w-tooltip-bg); border-radius: 50%; box-shadow: var(--w-shadow); border: var(--w-border); display: flex; align-items: center; justify-content: center; transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1); } .ai-widget-circle:hover { transform: scale(1.06); } .ai-widget-circle:focus-visible { outline: 2px solid var(--w-text); outline-offset: 2px; } .ai-widget-circle svg { width: 88%; height: 88%; transform: rotate(-90deg); } .ai-widget-bg { fill: none; stroke: var(--w-bg-track); stroke-width: 7; } .ai-widget-fill { fill: none; stroke: var(--w-bg-fill); stroke-width: 7; stroke-linecap: round; transition: stroke 0.18s ease, stroke-dashoffset 0.4s ease; } .ai-widget-text { position: absolute; font-size: var(--w-type-l); font-weight: 600; color: var(--w-text); letter-spacing: -0.03em; } .ai-widget-tooltip { visibility: hidden; opacity: 0; position: absolute; bottom: 76px; right: 0; width: max-content; box-sizing: border-box; max-width: min(320px, calc(100vw - 48px)); max-height: 40vh; overflow-y: auto; overscroll-behavior: contain; background: var(--w-tooltip-bg); color: var(--w-tooltip-text); padding: 8px 12px; /* #16: tooltip literals stay pinned by tests/tooltip-persist-reflow.test.js */ border-radius: 8px; font-size: 12px; line-height: 1.4; white-space: normal; overflow-wrap: break-word; box-shadow: var(--w-shadow); border: var(--w-border); transition: opacity 0.15s ease, visibility 0s linear 0.3s; } .ai-widget-circle:hover .ai-widget-tooltip { visibility: visible; opacity: 1; transition: opacity 0.15s ease, visibility 0s linear 0s; } #ai-context-widget.ai-panel-open .ai-widget-tooltip { visibility: hidden !important; opacity: 0 !important; transition: none; } .ai-widget-panel { display: none; position: absolute; bottom: 76px; right: 0; background: var(--w-tooltip-bg); color: var(--w-tooltip-text); /* #16: panel padding/radius stay literals (pinned by panel-overflow-contrast, widget-minor-polish) */ padding: 10px; border-radius: 10px; box-shadow: var(--w-shadow); border: var(--w-border); flex-direction: column; /* #16: panel gap stays a pinned literal (panel-overflow-contrast); row gap is moved to the scale above */ gap: 6px; width: min(290px, calc(100vw - 48px)); max-height: calc(100vh - 108px); /* fallback for engines without var()/clamp() support in max-height; declared FIRST on purpose - this literal is pinned by tests/panel-overflow-contrast.test.js (i18n pin M-4.2: no user-facing ru literals here) */ max-height: clamp(130px, calc(100vh - var(--acm-safe-bottom, 24px) - 84px), calc(100vh - 108px)); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(127,127,127,0.5) transparent; box-sizing: border-box; font-size: 12px; line-height: 1.4; z-index: 1000000; white-space: normal; } .ai-widget-panel.open { display: flex; } .ai-cm-limit-text { font-weight: 600; margin-bottom: 2px; } .ai-cm-row { display: flex; align-items: center; gap: var(--w-space-s); } .ai-cm-input { width: 55px; padding: var(--w-space-xs) 2px; text-align: center; border-radius: var(--w-radius-s); border: 1px solid rgba(127,127,127,0.4); background: rgba(127,127,127,0.12); color: inherit; font-family: inherit; font-size: var(--w-type-l); -webkit-appearance: textfield; -moz-appearance: textfield; appearance: textfield; } .ai-cm-input::-webkit-outer-spin-button, .ai-cm-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; } .ai-cm-spin { display: flex; flex-direction: column; margin-left: -2px; } .ai-cm-spin button { cursor: pointer; border: 1px solid rgba(127,127,127,0.4); background: rgba(127,127,127,0.12); color: inherit; font-size: 8px; line-height: 1; padding: 2px 5px; font-family: inherit; } .ai-cm-spin button:first-child { border-radius: 4px 4px 0 0; border-bottom: none; } .ai-cm-spin button:last-child { border-radius: 0 0 4px 4px; } .ai-cm-spin button:hover { background: rgba(127,127,127,0.32); } .ai-cm-spin button:active { background: rgba(127,127,127,0.45); } .ai-cm-spin button:disabled { opacity: 0.38; cursor: default; } .ai-cm-btn { cursor: pointer; border: none; border-radius: var(--w-radius-s); padding: var(--w-space-s) var(--w-space-m); font-size: var(--w-type-m); font-family: inherit; background: rgba(127,127,127,0.18); color: inherit; text-align: left; } .ai-cm-btn:hover { background: rgba(127,127,127,0.32); } .ai-cm-btn:active { background: rgba(127,127,127,0.45); } .ai-cm-btn:focus-visible:not([aria-hidden="true"]), .ai-cm-spin button:focus-visible:not([aria-hidden="true"]) { outline: 2px solid var(--w-text); outline-offset: 2px; } .ai-cm-btn:disabled { opacity: 0.38; cursor: default; } .ai-cm-hint { opacity: 1; color: var(--w-tooltip-text); font-size: 11px; } .ai-widget-tt-primary { font-size: 13px; font-weight: 600; } .ai-widget-tt-secondary { font-size: 11px; } .ai-widget-tt-sep { display: block; height: 1px; background: currentColor; opacity: 0.18; margin: 4px 0; } </style> <div class="ai-widget-circle" tabindex="0" role="button" aria-haspopup="dialog" aria-controls="ai-widget-panel" aria-expanded="false" aria-label="${t('content_a11y_circle_initial', 'Открыть панель порога контекста')}"> <svg viewBox="0 0 100 100"> <defs> <linearGradient id="gemini-gradient" x1="0%" y1="0%" x2="100%" y2="100%"> <stop offset="0%" stop-color="#4285F4" /> <stop offset="50%" stop-color="#9B51E0" /> <stop offset="100%" stop-color="#EA4335" /> </linearGradient> </defs> <circle class="ai-widget-bg" cx="50" cy="50" r="43"/> <circle class="ai-widget-fill" cx="50" cy="50" r="43"/> </svg> <div class="ai-widget-text">—</div> <div class="ai-widget-tooltip">${t('content_widget_loading', 'Загрузка контекста...')}</div> </div> <div class="ai-widget-panel" id="ai-widget-panel"> <div class="ai-cm-limit-text">${t('content_panel_auto_label', 'Авто-порог')}</div> <div class="ai-cm-row"><input type="number" min="1" max="100" step="1" class="ai-cm-input" placeholder="${t('content_panel_placeholder', 'Авто')}"><span class="ai-cm-spin"><button type="button" class="ai-cm-spin-up" tabindex="-1" aria-label="${t('content_panel_spin_up', 'увеличить порог')}">▲</button><button type="button" class="ai-cm-spin-down" tabindex="-1" aria-label="${t('content_panel_spin_down', 'уменьшить порог')}">▼</button></span><span>${t('content_panel_pct_auto', '% от Авто')}</span></div> <div class="ai-cm-row"><button class="ai-cm-btn ai-cm-snap">${t('content_panel_snap_btn', '📌 Текущее = 100%')}</button><button class="ai-cm-btn ai-cm-auto">${t('content_panel_auto_btn', '↺ Авто')}</button></div> <div class="ai-cm-hint">${t('content_panel_hint', 'Порог в % от Авто-порога (оценённой точки, где модель начинает забывать). 100% = как Авто. Меньше = строже: цвета и % считаются от этого порога. Пример: порог 10% → жёлтый, когда Авто≈5%, красный при Авто≈8%.')}</div> </div>`)); // AMO: разметка вставляется узлами (DOMParser), не innerHTML — иначе UNSAFE_VAR_ASSIGNMENT.
  document.body.appendChild(container);
  widgetElement = container;
  applyNativeStyles(container);
  // O-1: ChatGPT после F5 — виджет скрыт, пока не пришла первая запись базы
  // (гейт aiCmBadgeHoldActive из content.js). Показ делает updateWidget/фолбэк-таймаут.
  try {
    if (typeof aiCmBadgeHoldActive === 'function' && aiCmBadgeHoldActive()) container.style.display = 'none';
  } catch (eHold) { }
  const circleEl = container.querySelector<HTMLElement>('.ai-widget-circle');
  const panelEl = container.querySelector('.ai-widget-panel');
  const snapBtn = container.querySelector('.ai-cm-snap');
  const autoBtn = container.querySelector('.ai-cm-auto');
  const inputEl = container.querySelector('.ai-cm-input');
  const upBtn = container.querySelector('.ai-cm-spin-up');
  const dnBtn = container.querySelector('.ai-cm-spin-down');
  if (circleEl && panelEl) {
    // Critical #2 (п.2.4): индикатор — кнопка панели; клик, Enter и Space делают одно и
    // то же и идут одним путём: класс .open и aria-expanded меняются вместе, фокус при
    // открытии уезжает в .ai-cm-input, при закрытии — обратно на индикатор.
    circleEl.addEventListener('click', () => aiCmToggleWidgetPanel(true));
    circleEl.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault(); // Space на кнопке не должен прокручивать страницу
        aiCmToggleWidgetPanel(true);
      }
    });
  }
  // Critical #1/#2 (пп.1.1-1.6, 2.5): стартовый расчёт --acm-safe-bottom, сторож коллизий
  // и документные a11y-слушатели. Гарды по typeof — как у aiCmBadgeHoldActive выше:
  // изолированные песочницы тестов виджета (chatgpt-o1-badge-hold и др.) этих хелперов
  // не знают (при отсутствии хелпера поведение прежнее).
  try {
    if (typeof aiCmUpdateWidgetSafeBottom === 'function') aiCmUpdateWidgetSafeBottom(container);
    if (typeof aiCmStartWidgetSafeBottomWatch === 'function') aiCmStartWidgetSafeBottomWatch(container);
    if (typeof aiCmBindWidgetA11y === 'function') aiCmBindWidgetA11y();
    // v2.0.13: настроенные пороги кольца — до первой отрисовки, живой подпиской на смену.
    if (typeof aiCmLoadRingThresholds === 'function') aiCmLoadRingThresholds();
  } catch (eWidgetCritical) { }
  if (snapBtn) snapBtn.addEventListener('click', snapCurrentPct);
  if (autoBtn) autoBtn.addEventListener('click', resetSafePct);
  if (inputEl) inputEl.addEventListener('change', (e: Event) => setSafePctFromInput((e.target as HTMLInputElement).value));
  if (upBtn) upBtn.addEventListener('click', () => stepSafePct(+1));
  if (dnBtn) dnBtn.addEventListener('click', () => stepSafePct(-1));
  updatePanel();
  const themeObserver = new MutationObserver(() => {
    if (container.isConnected === false) { // виджет снят — ресурсы гасим (гард для срез-песочниц)
      if (typeof aiCmWidgetTeardown === 'function') aiCmWidgetTeardown();
      return;
    }
    applyNativeStyles(container);
  });
  aiCmThemeObserver = themeObserver;
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
  // H22: тема сервиса может жить на элементе-хосте .theme-host — следим и за ним
  const themeHostEl = document.querySelector('.theme-host');
  if (themeHostEl && themeHostEl !== document.documentElement && themeHostEl !== document.body) {
    themeObserver.observe(themeHostEl, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
  }
  // H22: пересчёт палитры при смене темы ОС/браузера (in-app смена темы ловится наблюдателем выше)
  try {
    const mqlTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    if (mqlTheme && mqlTheme.addEventListener) {
      const mqlHandler = () => {
        if (container.isConnected === false) { // виджет снят — ресурсы гасим (гард для срез-песочниц)
          if (typeof aiCmWidgetTeardown === 'function') aiCmWidgetTeardown();
          return;
        }
        applyNativeStyles(container);
      };
      aiCmThemeMql = mqlTheme;
      aiCmThemeMqlHandler = mqlHandler;
      mqlTheme.addEventListener('change', mqlHandler);
    }
  } catch (eMq) { }
  aiCmStartThemePoll(); // H25: медленный дубль-страховка (атрибутов и matchMedia может не хватить)
  processAndSend();
}
function updateWidget(percentage: number, tokens: number, effectiveLimit: number, contextLimit: number, displayLimit: number, modelName: string, attachBreak?: AiCmAttachBreak | null): void {
  if (!widgetElement) return;
  // 2.4.1 (P2): запоминаем аргументы — асинхронный restore provider input (F5/SPA)
  // перерисует тултип теми же числами через aiCmWidgetRedraw.
  aiCmLastWidgetDrawArgs = [percentage, tokens, effectiveLimit, contextLimit, displayLimit, modelName, attachBreak];
  // 2.4.1 (P2, вариант A): контекст Qwen для тултипа и цвета кольца.
  //   aiCmTtIsQwen   — площадка Qwen (прочие не меняются);
  //   aiCmTtProvider — что реально ушло в модель (SSE usage.input), 0 — неизвестно;
  //   aiCmTtArchive  — объём архива с веб-панелями (старое число), 0 — нет снимка;
  //   aiCmTtRatio    — сжатие переписка/провайдер; > 3 — оранжевое кольцо.
  var aiCmTtIsQwen = !!(typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName === 'qwen');
  var aiCmTtProvider = (aiCmTtIsQwen && typeof netQwenProviderInput !== 'undefined' && netQwenProviderInput > 0) ? netQwenProviderInput : 0;
  var aiCmTtArchive = (aiCmTtIsQwen && typeof aiCmQwenArchiveTokens !== 'undefined' && aiCmQwenArchiveTokens > 0) ? aiCmQwenArchiveTokens : 0;
  var aiCmTtRatio = (aiCmTtProvider > 0 && typeof aiCmQwenCompactionRatio === 'function') ? aiCmQwenCompactionRatio(tokens, aiCmTtProvider) : 0;
  // T1 (v1.16): строка источника в панели виджета. Вызов защищён try/catch: updateWidget
  // исполняется и в изолированных песочницах (collapse-guard/тесты темы), где хелпера нет —
  // отрисовка виджета не должна от этого падать.
  try { aiCmUpdateSourceIndicator(); } catch (eSrcW) { }
  aiCmRefreshThemeIfNeeded(); // H25: каждая отрисовка — дешёвая проверка смены темы (гард тихий)
  debugLog('log', '[AI CM][trace] badge-update pct=' + percentage + '% tokens=' + tokens + ' model=' + modelName);
  const circle = widgetElement.querySelector<SVGElement>('.ai-widget-fill');
  const percentText = widgetElement.querySelector('.ai-widget-text');
  const tooltip = widgetElement.querySelector('.ai-widget-tooltip');
  if (!circle || !percentText) return;
  const radius = 43;
  const circumference = 2 * Math.PI * radius;
  const pDraw = Math.min(100, Math.max(0, percentage));
  const offset = circumference - (pDraw / 100) * circumference;
  // 2.4.1 (P2): Qwen отдаёт первую страницу (20–21 сообщение) сразу, полную историю —
  // позже (живой замер: endpoint 4 МБ отвечал ~60 с). Пока полной базы нет, честно
  // показываем «…» и «Загрузка полной истории», а не 0.3 % от первой страницы.
  // Окно ожидания ограничено 20 с: после него — частичное число с «~», чтобы бейдж
  // не висел в «…» вечно, если endpoint так и не ответил.
  var aiCmPartialHistory = !!(aiCmTtIsQwen &&
    typeof baseSeen !== 'undefined' && baseSeen === true &&
    typeof baseComplete !== 'undefined' && baseComplete !== true);
  var aiCmHistoryLoading = !!(aiCmPartialHistory &&
    typeof aiCmQwenPartialSince === 'number' && aiCmQwenPartialSince > 0 &&
    (Date.now() - aiCmQwenPartialSince) < AI_CM_QWEN_HISTORY_LOADING_MS);
  if (aiCmHistoryLoading) {
    const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (k: string, f: string) { return f; };
    circle.style.strokeDasharray = String(circumference);
    circle.style.strokeDashoffset = String(circumference);
    circle.style.stroke = zoneColor(0);
    percentText.textContent = '…';
    const loadingText = i18n('content_tooltip_history_loading', 'Загрузка полной истории…');
    const gotCount = (typeof baseCount === 'number' && baseCount > 0) ? baseCount : 0;
    try {
      const circleEl = widgetElement.querySelector('.ai-widget-circle');
      if (circleEl) circleEl.setAttribute('aria-label', loadingText);
    } catch (eA11yLoad) { swallowSoft(eA11yLoad, 'widget:history-loading-a11y'); }
    if (tooltip) {
      const loadLines = [
        i18n('content_tooltip_model', `Модель: ${modelName}`, [String(modelName)]),
        loadingText
      ];
      if (gotCount > 0) loadLines.push(i18n('content_tooltip_history_loading_count', `Получено сообщений: ${gotCount}`, [String(gotCount)]));
      while (tooltip.firstChild) tooltip.removeChild(tooltip.firstChild);
      loadLines.forEach(function (line: string, i: number) {
        if (i > 0) tooltip.appendChild(document.createElement('br'));
        if (i === 1) {
          const sep = document.createElement('span');
          sep.className = 'ai-widget-tt-sep';
          sep.setAttribute('aria-hidden', 'true');
          tooltip.appendChild(sep);
        }
        const row = document.createElement('span');
        row.className = (i === 0) ? 'ai-widget-tt-primary' : 'ai-widget-tt-secondary';
        row.textContent = line;
        tooltip.appendChild(row);
      });
    }
    // P1: окно ожидания истекает без нового прохода. После ускорения сбора страница может
    // «успокоиться» раньше 20 с (живой лог 16:34: последний проход до истечения окна), и «…»
    // висел бы вечно. Перерисовываем ровно в момент истечения окна — один таймер на виджет.
    var aiCmWaitLeft = AI_CM_QWEN_HISTORY_LOADING_MS - (Date.now() - aiCmQwenPartialSince);
    var aiCmWidgetAny: any = widgetElement;
    if (aiCmWaitLeft > 0 && !aiCmWidgetAny.__aiCmHistTimer) {
      aiCmWidgetAny.__aiCmHistTimer = setTimeout(function () {
        aiCmWidgetAny.__aiCmHistTimer = null;
        if (typeof aiCmWidgetRedraw === 'function') aiCmWidgetRedraw();
      }, aiCmWaitLeft + 50);
    }
    debugLog('log', '[AI CM][trace] badge-loading history msgs=' + gotCount);
    try { if (typeof aiCmRevealWidget === 'function') aiCmRevealWidget(); } catch (eRevLoad) {
      swallowSoft(eRevLoad, 'widget:history-loading-reveal');
    }
    return;
  }
  circle.style.strokeDasharray = String(circumference);
  circle.style.strokeDashoffset = String(offset);
  circle.style.stroke = zoneColor(percentage);
  // 2.4.1 (P2, вариант A): при сжатии переписки > 3 кольцо оранжевое — риск потери
  // раннего контекста виден без наведения на тултип. Строка выше — прежняя точка
  // зонного цвета (пин ring-color-thresholds-current), поэтому только переопределение.
  try { if (aiCmTtRatio > 3) circle.style.stroke = '#f59e0b'; } catch (eRingRisk) { swallowSoft(eRingRisk, 'widget:ring-compaction'); }
  // O-35 (D1, фикс): stale («12с без сетевого снимка») — НЕ повод стирать посчитанное число,
  // если база адаптера ЕСТЬ: у qwen после F5/SPA сети нет вовсе, базу снимает DOM-адаптер,
  // и подмена числа на «—» давала картинку «бейдж —, попап 158.8%» (дефект D). Норма stale
  // зафиксирована комментарием в core/state.js:61 и core/base-handler.js:230: у qwen это
  // систематическое состояние, а не авария. «—» остаётся ровно там, где базы нет совсем
  // (ни сетевого снимка, ни DOM-адаптерной базы) — поведение прочих платформ прежнее.
  // O-35 (v54, фикс badge-suppress): третий вход — «база принята по convId» для adapter-пути
  // (state.js:adapterBaseSeen, взводится в единственной точке записи базы адаптером). Он
  // нужен там, где baseCount/lastBaseTexts пусты ПО УСТРОЙСТВУ: они описывают СЕТЕВУЮ базу, а
  // у qwen её нет вовсе (в живом логе baseCount=0 при записанной adapter-базе msgs=156).
  var aiCmAdapterBasePresent = ((typeof baseCount === 'number' && baseCount > 0) ||
    (typeof lastBaseTexts !== 'undefined' && lastBaseTexts && lastBaseTexts.length > 0) ||
    (typeof adapterBaseSeen !== 'undefined' && adapterBaseSeen === true));
  var aiCmStalePlaceholder = (stale === true) && !aiCmAdapterBasePresent;
  // 2.4.1 (P2): «~» также для частичной истории Qwen после окна ожидания.
  var aiCmProvisionalPrefix = !!(typeof lastWidgetData !== 'undefined' && lastWidgetData && (lastWidgetData.readiness === 'provisional' || lastWidgetData.readiness === 'collecting' || lastWidgetData.quality === 'derived' || lastWidgetData.quality === 'floor' || lastWidgetData.quality === 'stale'));
  percentText.textContent = aiCmStalePlaceholder ? '—' : (((aiCmProvisionalPrefix || aiCmPartialHistory) ? '~' : '') + percentage.toFixed(1) + '%');
  // Critical #2 (п.2.3): доступное имя индикатора — процент и статус зоны, рядом с
  // видимым числом. Вызов защищён try/catch по образцу aiCmUpdateSourceIndicator выше:
  // updateWidget исполняется и в песочницах темы, где a11y-хелпера нет.
  try { aiCmSetWidgetA11yLabel(widgetElement.querySelector('.ai-widget-circle'), percentage); } catch (eA11yW) { }
  // O-35 (ДИАГНОСТИКА, только измерение): qwen-badge — плейсхолдер «—» ВМЕСТО процента.
  // Единственный путь: stale=true при ОТСУТСТВИИ базы (12с без сетевого снимка при
  // сообщениях в DOM — core/base-handler.js:scheduleStaleCheck). Строка печатается в ТОЙ
  // ЖЕ отрисовке, где badge-update (widget.js:473) уже показал число, — это и есть «тире
  // ПОЗЛЕ badge-update» (дефект D). Числа попапа живут отдельно (снимок aiCmState пишет
  // content.js). Случай «stale + база адаптера» строку НЕ печатает: число сохранено,
  // неполнота источника помечена меткой в тултипе (D1).
  try {
    if (aiCmStalePlaceholder && typeof aiCmDiagLine === 'function' && typeof currentAdapter !== 'undefined' &&
        currentAdapter && currentAdapter.siteName === 'qwen') {
      aiCmDiagLine('qwen-badge', {
        ts: Date.now(), event: 'placeholder', reason: 'stale',
        pct: percentage, tokens: tokens,
        baseSeen: (typeof baseSeen !== 'undefined' && baseSeen === true) ? 1 : 0,
        adapterBase: aiCmAdapterBasePresent ? 1 : 0,
        url: String((typeof location !== 'undefined' && location && location.href) || '')
      });
    }
  } catch (eQbStale) { }
  if (tooltip) {
    // M-4.2: строки тултипа — из _locales (ключи content_tooltip_*/content_source_*);
    // в изолированной песочнице регрессии хелпера нет — прежние русские литералы.
    const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
    const limPct = aiCmActivePct();
    const limLine = (limPct != null)
      ? i18n('content_tooltip_limit_pct', `Предел: ${limPct}% от Авто = ${displayLimit.toLocaleString()} ток`, [String(limPct), displayLimit.toLocaleString()])
      : i18n('content_tooltip_limit_auto', `Предел: Авто = ${effectiveLimit.toLocaleString()} ток`, [effectiveLimit.toLocaleString()]);
    // v1.10.x: безопасный рендер тултипа (textContent вместо innerHTML)
    const esc = String;
    // 2.4.1 (P2, вариант A): для Qwen главная строка называет метрику своим именем —
    // «Переписка» с процентом окна. Прочие площадки сохраняют прежнюю строку «Токены».
    const lines = [
      i18n('content_tooltip_model', `Модель: ${esc(modelName)}`, [esc(modelName)]),
      aiCmTtIsQwen
        ? i18n('content_tooltip_dialog',
            `Переписка: ${tokens.toLocaleString()} ток. (${percentage.toFixed(1)} % окна)`,
            [tokens.toLocaleString(), percentage.toFixed(1)])
        : i18n('content_tooltip_tokens', `Токены: ${tokens.toLocaleString()}`, [tokens.toLocaleString()])
    ];
    // 2.4.1 (P2, вариант A): ВТОРАЯ строка — что реально ушло в модель
    // (usage.input_tokens из SSE), с процентом окна. Основной бейдж показывает
    // объём переписки; строка объясняет, сколько из неё получила модель.
    // Числа нет (до первого SSE-кадра usage / прочие площадки) — строки нет,
    // primary-блок прежний (3 строки).
    let aiCmProviderInputShown = 0;
    try {
      if (aiCmTtProvider > 0) {
        aiCmProviderInputShown = aiCmTtProvider;
        const providerPct = (effectiveLimit > 0) ? (Math.round(aiCmProviderInputShown / effectiveLimit * 1000) / 10) : 0;
        lines.push(i18n('content_tooltip_provider_input',
          `В модель ушло: ${aiCmProviderInputShown.toLocaleString()} (${providerPct.toFixed(1)} % окна, по SSE)`,
          [aiCmProviderInputShown.toLocaleString(), providerPct.toFixed(1)]));
      }
    } catch (eProvTt) { swallowSoft(eProvTt, 'widget:tooltip-provider-input'); }
    lines.push(limLine,
      // 2.2/фаза 5: 0 — окно неизвестно (не подставляем 128k и не печатаем «0»).
      i18n('content_tooltip_window', `Окно модели: ${contextLimit > 0 ? contextLimit.toLocaleString() : '—'}`, [contextLimit > 0 ? contextLimit.toLocaleString() : '—'])
    );
    // Число primary-строк: без provider input — прежние три (модель/токены/предел),
    // с ним — четыре (provider встаёт второй). Разделитель идёт ровно перед первой
    // secondary-строкой, поэтому индекс вычисляется, а не зашит.
    const primaryLineCount = (aiCmProviderInputShown > 0) ? 4 : 3;
    // BIG-02: платформенный баннер «контекст заполнен» — отдельная строка тултипа.
    try {
      if (typeof lastTokensSnapshot !== 'undefined' && lastTokensSnapshot && lastTokensSnapshot.saturated === true) {
        lines.push(i18n('content_tooltip_saturated', 'Контекст заполнен платформой'));
      }
    } catch (eSatW) { swallowSoft(eSatW, 'widget:tooltip-saturation'); }
    // O-35 (B1, фикс): серверный usage Qwen — ОТДЕЛЬНЫЕ строки reasoning и output.
    // Источник — netQwenUsage из общего лексического скоупа контент-скрипта (state.js):
    // тот же паттерн, что у stale/baseSeen/baseCount (widget.js:498 читает их напрямую),
    // поэтому подпись и вызовы updateWidget остаются байтово прежними. Диспатч поля —
    // core/qwen/intercept.js:482-488 → content.js:detail.qwenUsage. output ВКЛЮЧАЕТ
    // reasoning, поэтому цифры идут раздельно. Ключ/формат локали — существующие
    // (content_tooltip_tokens), новых ru-литералов нет (страж i18n-locales).
    // Нет usage (шесть прежних платформ / стрим без кадра usage) → строк нет вовсе.
    try {
      if (typeof netQwenUsage !== 'undefined' && netQwenUsage && typeof netQwenUsage === 'object') {
        const qOut = (typeof netQwenUsage.outputTokens === 'number') ? netQwenUsage.outputTokens : 0;
        const qRea = (typeof netQwenUsage.reasoningTokens === 'number') ? netQwenUsage.reasoningTokens : 0;
        if (qOut > 0) lines.push(i18n('content_tooltip_tokens', `Токены: ${qOut.toLocaleString()}`, ['output ' + qOut.toLocaleString()]));
        if (qRea > 0) lines.push(i18n('content_tooltip_tokens', `Токены: ${qRea.toLocaleString()}`, ['reasoning ' + qRea.toLocaleString()]));
      }
    } catch (eQwUsageTt) { }
    // T1 (v1.16): индикатор источника (первый ярус — архив / второй — live).
    // O-35 (D1, фикс): когда число СОХРАНЕНО при stale (база адаптера есть), неполнота
    // источника помечается меткой ' · stale' в ТОЙ ЖЕ строке — метка ASCII, новых
    // ru-литералов нет. Без stale строка байтово прежняя (подстановка = прежний ярлык).
    try {
      const staleMark = (stale === true && aiCmAdapterBasePresent) ? ' · stale' : '';
      const srcVal = aiCmSourceLabelNow ? (esc(aiCmSourceLabelNow) + staleMark) : (staleMark ? 'stale' : '');
      if (srcVal) lines.push(i18n('content_source_label', `Источник: ${srcVal}`, [srcVal]));
    } catch (eSrcL) { }
    if (attachBreak && (attachBreak.imgCount > 0 || attachBreak.docCount > 0)) {
      const attachTotal = (attachBreak.imgTokens + attachBreak.docTokens).toLocaleString();
      lines.push(i18n('content_tooltip_attachments', `Вложения ≈ ${attachTotal} токенов`, [attachTotal]));
      if (attachBreak.imgCount > 0) lines.push(i18n('content_tooltip_attach_images', `· картинки: ${attachBreak.imgCount} шт ≈ ${attachBreak.imgTokens.toLocaleString()} (по 2 тайла)`, [String(attachBreak.imgCount), attachBreak.imgTokens.toLocaleString()]));
      if (attachBreak.docCount > 0) lines.push(i18n('content_tooltip_attach_files', `· файлы: ${attachBreak.docCount} шт ≈ ${attachBreak.docTokens.toLocaleString()} (оценочно)`, [String(attachBreak.docCount), attachBreak.docTokens.toLocaleString()]));
    }
    // 2.4.1 (P2, вариант A): secondary-блок Qwen — сначала состояние истории,
    // затем предупреждение о сжатии, затем старое число «архив с веб-панелями».
    // Строки встают сразу под разделителем и не сдвигают primary-блок.
    try {
      let secondaryInserted = 0;
      if (aiCmPartialHistory) {
        const gotMsgs = (typeof baseCount === 'number' && baseCount > 0) ? baseCount : 0;
        lines.splice(primaryLineCount, 0, i18n('content_tooltip_history_partial',
          `История ещё загружается: частичная оценка (${gotMsgs} сообщений)`,
          [String(gotMsgs)]));
        secondaryInserted++;
      } else if (aiCmTtIsQwen && aiCmProviderInputShown === 0) {
        lines.splice(primaryLineCount, 0, i18n('content_tooltip_provider_unknown',
          'В модель ушло: — (появится после ответа модели)'));
        secondaryInserted++;
      }
      if (aiCmTtIsQwen && aiCmTtRatio > 3 && aiCmProviderInputShown > 0 && tokens > 0) {
        const ratioText = String(Math.round(aiCmTtRatio * 10) / 10).replace(/\.0$/, '');
        const keptPct = Math.round(aiCmProviderInputShown / tokens * 100);
        lines.splice(primaryLineCount + secondaryInserted, 0, i18n('content_tooltip_compaction',
          `Qwen сжал переписку в ${ratioText} раз: модель получила ${keptPct} % объёма`,
          [ratioText, String(keptPct)]));
        secondaryInserted++;
      }
      if (aiCmTtIsQwen && aiCmTtArchive > 0) {
        const archPct = (effectiveLimit > 0) ? (Math.round(aiCmTtArchive / effectiveLimit * 1000) / 10) : 0;
        lines.splice(primaryLineCount + secondaryInserted, 0, i18n('content_tooltip_archive',
          `Архив с веб-панелями: ${aiCmTtArchive.toLocaleString()} (${archPct.toFixed(1)} % окна)`,
          [aiCmTtArchive.toLocaleString(), archPct.toFixed(1)]));
      }
    } catch (eCompTt) { swallowSoft(eCompTt, 'widget:tooltip-compaction'); }
    while (tooltip.firstChild) tooltip.removeChild(tooltip.firstChild);
    lines.forEach((line, i) => {
      if (i > 0) tooltip.appendChild(document.createElement('br'));
      // #22: декоративный разделитель перед первой вторичной ТЕКСТОВОЙ строкой.
      // Он не входит в lines и в нумерацию i, поэтому primaryLineCount — это первая
      // вторичная строка (3 без provider input, 4 с ним): линейка встаёт ровно между
      // primary- и secondary-блоком.
      if (i === primaryLineCount) {
        const sep = document.createElement('span');
        sep.className = 'ai-widget-tt-sep';
        sep.setAttribute('aria-hidden', 'true');
        tooltip.appendChild(sep);
      }
      const row = document.createElement('span');
      row.className = (i < primaryLineCount) ? 'ai-widget-tt-primary' : 'ai-widget-tt-secondary';
      row.textContent = line;
      tooltip.appendChild(row);
    });
  }
  // O-1: первый валидный расчёт уже отрисован — показываем виджет. Хелпер живёт в
  // content.js (загружается ПОСЛЕ widget.js), поэтому гард по typeof — как у гейта
  // в createWidget: изолированные песочницы тестов виджета остаются рабочими.
  try { if (typeof aiCmRevealWidget === 'function') aiCmRevealWidget(); } catch (eRevW) { }
}

// BUG-19: сброс бейджа в «—» не должен оставлять aria-label прошлого треда.
// Возвращаем исходное доступное имя (то же, что у circle до первого замера).
function aiCmResetWidgetA11yLabel(circleEl: Element | null): void {
  if (!circleEl || typeof circleEl.setAttribute !== 'function') return;
  const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
  circleEl.setAttribute('aria-label', i18n('content_a11y_circle_initial', 'Открыть панель порога контекста'));
}

// 2.4.1 (Qwen): пока очередь тел вложений не пуста, числовой процент был бы
// неполным (5.4/14.6 вместо 22-25). Показываем нейтральное «…» и подсказку
// «Загрузка контекста...»; после drain приходит обычный updateWidget.
function setWidgetPending(): void {
  if (!widgetElement) return;
  const circle = widgetElement.querySelector<SVGElement>('.ai-widget-fill');
  const percentText = widgetElement.querySelector('.ai-widget-text');
  const tooltip = widgetElement.querySelector('.ai-widget-tooltip');
  if (!circle || !percentText) return;
  const radius = 43;
  const circumference = 2 * Math.PI * radius;
  circle.style.strokeDasharray = String(circumference);
  circle.style.strokeDashoffset = String(circumference);
  circle.style.stroke = zoneColor(0);
  percentText.textContent = '…';
  const i18n = (typeof aiCmI18nMessage === 'function') ? aiCmI18nMessage : function (key: string, fallback: string) { return fallback; };
  const loading = i18n('content_widget_loading', 'Загрузка контекста...');
  try {
    const circleEl = widgetElement.querySelector('.ai-widget-circle');
    if (circleEl) circleEl.setAttribute('aria-label', loading);
  } catch (eA11yPend) {
    swallowSoft(eA11yPend, 'widget:pending-a11y');
  }
  if (tooltip) {
    while (tooltip.firstChild) tooltip.removeChild(tooltip.firstChild);
    const row = document.createElement('span');
    row.className = 'ai-widget-tt-primary';
    row.textContent = loading;
    tooltip.appendChild(row);
  }
  try { if (typeof aiCmRevealWidget === 'function') aiCmRevealWidget(); } catch (eRevPend) {
    swallowSoft(eRevPend, 'widget:pending-reveal');
  }
  debugLog('log', '[AI CM][trace] badge-pending attachments');
}

// 2.4 Stage 10 (техдолг размера): чтение снимка, Stage 4-политика и ветки отрисовки
// бейджа вынесены из processAndSend в widget-слой — рядом с updateWidget/setWidgetPending.
// Функция только рисует/держит бейдж по уже принятому снимку: метрику не считает,
// снимок не пишет. lastWidgetData остаётся производным снимка (null → null).
interface AiCmBadgeStageInput {
  svc: string;
  byokHeuristicHold: boolean;
  badgeSuppressActive: boolean;
  netFilesPending: number;
}
interface AiCmBadgeStageResult {
  badgeSnap: AiCmContextSnapshot | null;
  badgePendingDrawn: boolean;
}
function aiCmDrawBadgeStage(input: AiCmBadgeStageInput): AiCmBadgeStageResult {
  var svc = input.svc;
  var netFilesPending = input.netFilesPending;
  var badgeSnap = aiCmReadContextSnapshot(
    (typeof aiCmCanonicalConvId === 'function') ? aiCmCanonicalConvId() : '');
  var badgeData = aiCmWidgetDataFromSnapshot(badgeSnap);
  lastWidgetData = badgeData;
  // O-35 (v54, фикс badge-suppress): супрессия держится ТОЛЬКО пока база нового convId не
  // принята — сетью (baseSeen) ИЛИ DOM-адаптером (adapterBaseSeen; у qwen после F5/SPA сети
  // нет вовсе, базу пишет history-write source=adapter). Вердикт считается один раз и уходит
  // в ту же диагностику qwen-badge (reason=spa-suppress) — гейт и строка не расходятся.
  var badgePendingDrawn = false;
  // 2.4 Stage 4: порядок веток — чистый предикат в core/content-threshold-policy.ts;
  // здесь остаются только вызовы/log-строки.
  var badgePolicy = resolveBadgePolicy({
    badgeSuppressed: badgeSuppressed === true,
    baseSeen: baseSeen === true,
    adapterBaseSeen: adapterBaseSeen === true,
    loaderFreeze: aiCmLoaderFreeze === true,
    badgeHold: aiCmBadgeHoldActive() === true,
    byokHeuristicHold: input.byokHeuristicHold === true,
    hasWidgetData: !!badgeData,
    livePct: svc === 'chatgpt' && !!badgeSnap && !!badgeData &&
      typeof lastPercentage === 'number' && lastPercentage >= 0
  });
  if (badgePolicy.reason === 'spa-suppress') {
    // v1.8.1: после RESET до первого badge-recv НЕ эмитим дефолтную модель с нулями
    // (иначе 1–2с показывается ложная «Gemini 2.5 Pro» и 0%); бейдж остаётся «—».
    debugLog('log', '[content-trace] badge-suppress: пропуск updateWidget до первого снимка нового convId');
  } else if (badgePolicy.reason === 'loader-freeze') {
    // v30.9: во время скрытой загрузки молча копим последнее значение (без updateWidget);
    // на разморозке слушатель ai-cm-loader-freeze отрисует его принудительно (lastWidgetData
    // заполнен выше — ветка только не рисует).
    debugLog('log', '[content-trace] badge-freeze: скрытая загрузка лоадера — значение накоплено, виджет держится');
  } else if (badgePolicy.reason === 'badge-hold') {
    // O-1: первой записи базы ChatGPT на этом документе ещё нет — бейдж держим (виджет
    // скрыт с создания): не показываем ни placeholder «—», ни заниженную DOM-оценку после
    // F5 (в т.ч. при пустом convId). Отпускание — записью базы ИЛИ фолбэком
    // AI_CM_BADGE_HOLD_FALLBACK_MS (aiCmArmBadgeHoldFallback → aiCmBadgeHoldRelease(reason, true)
    // → processAndSend), то есть рисование гарантировано и на снятии щита.
  } else if (badgePolicy.reason === 'byok-hold') {
    // Шаг 4: BYOK включён, но точного числа для ЭТОГО текста ещё нет — updateWidget не зовём:
    // бейдж держит предыдущее значение (на свежей странице — плейсхолдер «—»), а не завышенную
    // эвристику. Точное значение отрисует ответ countTokens через processAndSend.
    debugLog('log', '[content-trace] byok-hold: точного числа для текста ещё нет — бейдж держим');
  } else if (badgePolicy.draw && badgeData) {
    // 2.4.1 (Qwen): пока очередь тел вложений не пуста, числовой процент
    // неполный. Показываем «…»/«Загрузка контекста...», финальное число
    // придёт следующим emit после drain.
    if (typeof svc !== 'undefined' && svc === 'qwen' && typeof netFilesPending === 'number' && netFilesPending > 0 && typeof setWidgetPending === 'function') {
      setWidgetPending();
      badgePendingDrawn = true;
    } else {
      // S2.2: единственный источник чисел — снимок; при null-снимке updateWidget не зовём,
      // чтобы не стереть текущий рендер и не напечатать 0/«0.0 %».
      updateWidget(badgeData.percentage, badgeData.tokenEstimate, badgeData.effectiveLimit,
        badgeData.contextLimit, badgeData.displayLimit, badgeData.modelName, badgeData.attachBreak);
    }
  }
  return { badgeSnap: badgeSnap, badgePendingDrawn: badgePendingDrawn };
}

// Паттерн как у utils/export-emit-pipeline.ts: window.<Api> + module.exports.
// Рабочий путь ничего не импортирует: content-скрипты манифеста делят один
// глобальный лексический скоуп, поэтому объявления выше видны всем модулям и
// content.js по прежним именам. Api — для инструментов, отладки и тестов.
(function () {
  const Api: AiCmWidgetApi = {} as AiCmWidgetApi;
  Api.safePctKey = safePctKey;
  Api.zoneColor = zoneColor;
  Api.aiCmRingBounds = aiCmRingBounds;
  Api.aiCmSetRingThresholds = function (raw) { aiCmRingThresholds = (raw === undefined) ? null : raw; };
  Api.aiCmRepaintRing = aiCmRepaintRing;
  Api.aiCmLoadRingThresholds = aiCmLoadRingThresholds;
  Api.aiCmActivePct = aiCmActivePct;
  Api.computeEffectiveLimit = computeEffectiveLimit;
  Api.aiCmSetPopupOverrides = aiCmSetPopupOverrides;
  Api.aiCmRefreshPopupOverrides = aiCmRefreshPopupOverrides;
  Api.aiCmLoadPopupOverrides = aiCmLoadPopupOverrides;
  Api.updatePanel = updatePanel;
  Api.snapCurrentPct = snapCurrentPct;
  Api.setSafePctFromInput = setSafePctFromInput;
  Api.resetSafePct = resetSafePct;
  Api.stepSafePct = stepSafePct;
  Api.AI_CM_SAFE_PCT_MIGRATIONS = AI_CM_SAFE_PCT_MIGRATIONS;
  Api.aiCmSafePctMigrationSource = aiCmSafePctMigrationSource;
  Api.aiCmSafePctMigrationValue = aiCmSafePctMigrationValue;
  Api.aiCmMigrateSafePct = aiCmMigrateSafePct;
  Api.resetConversationState = resetConversationState;
  Api.THEME_CONFIGS = THEME_CONFIGS;
  Api.getServiceKey = getServiceKey;
  Api.aiCmInAppTheme = aiCmInAppTheme;
  Api.isDarkMode = isDarkMode;
  Api.aiCmWidgetAppliedTheme = aiCmWidgetAppliedTheme;
  Api.aiCmThemePollTimer = aiCmThemePollTimer;
  Api.AI_CM_THEME_POLL_MS = AI_CM_THEME_POLL_MS;
  Api.applyNativeStyles = applyNativeStyles;
  Api.aiCmRefreshThemeIfNeeded = aiCmRefreshThemeIfNeeded;
  Api.aiCmStartThemePoll = aiCmStartThemePoll;
  Api.aiCmStopThemePoll = aiCmStopThemePoll;
  Api.aiCmWidgetTeardown = aiCmWidgetTeardown;
  Api.aiCmComputeWidgetSafeBottom = aiCmComputeWidgetSafeBottom;
  Api.aiCmUpdateWidgetSafeBottom = aiCmUpdateWidgetSafeBottom;
  Api.aiCmStartWidgetSafeBottomWatch = aiCmStartWidgetSafeBottomWatch;
  Api.aiCmStopWidgetSafeBottomWatch = aiCmStopWidgetSafeBottomWatch;
  Api.aiCmRestartWidgetSafeBottomWatch = aiCmRestartWidgetSafeBottomWatch;
  Api.aiCmSetWidgetA11yLabel = aiCmSetWidgetA11yLabel;
  Api.aiCmSetWidgetPanelOpen = aiCmSetWidgetPanelOpen;
  Api.aiCmToggleWidgetPanel = aiCmToggleWidgetPanel;
  Api.createWidget = createWidget;
  Api.aiCmRevealWidget = aiCmRevealWidget;
  Api.updateWidget = updateWidget;
  Api.setWidgetPending = setWidgetPending;
  if (typeof module !== 'undefined' && module.exports) module.exports = Api;
  if (typeof window !== 'undefined') window.AiCmWidget = Api;
})();

interface AiCmThemePalette {
  bgTrack: string;
  bgFill: string;
  text: string;
  tooltipBg: string;
  tooltipText: string;
  shadow: string;
  border: string;
}
interface AiCmThemeConfig {
  font: string;
  light: AiCmThemePalette;
  dark: AiCmThemePalette;
}

/** UMD-зеркало AiCmWidget: точки входа модуля (инструменты, отладка, тесты). */
interface AiCmWidgetApi {
  safePctKey: typeof safePctKey;
  zoneColor: typeof zoneColor;
  aiCmRingBounds: typeof aiCmRingBounds;
  aiCmRepaintRing: typeof aiCmRepaintRing;
  aiCmSetRingThresholds: (raw?: any) => void;
  aiCmLoadRingThresholds: typeof aiCmLoadRingThresholds;
  aiCmActivePct: typeof aiCmActivePct;
  computeEffectiveLimit: typeof computeEffectiveLimit;
  aiCmSetPopupOverrides: typeof aiCmSetPopupOverrides;
  aiCmRefreshPopupOverrides: typeof aiCmRefreshPopupOverrides;
  aiCmLoadPopupOverrides: typeof aiCmLoadPopupOverrides;
  updatePanel: typeof updatePanel;
  snapCurrentPct: typeof snapCurrentPct;
  setSafePctFromInput: typeof setSafePctFromInput;
  resetSafePct: typeof resetSafePct;
  stepSafePct: typeof stepSafePct;
  AI_CM_SAFE_PCT_MIGRATIONS: typeof AI_CM_SAFE_PCT_MIGRATIONS;
  aiCmSafePctMigrationSource: typeof aiCmSafePctMigrationSource;
  aiCmSafePctMigrationValue: typeof aiCmSafePctMigrationValue;
  aiCmMigrateSafePct: typeof aiCmMigrateSafePct;
  resetConversationState: typeof resetConversationState;
  THEME_CONFIGS: typeof THEME_CONFIGS;
  getServiceKey: typeof getServiceKey;
  aiCmInAppTheme: typeof aiCmInAppTheme;
  isDarkMode: typeof isDarkMode;
  aiCmWidgetAppliedTheme: typeof aiCmWidgetAppliedTheme;
  aiCmThemePollTimer: typeof aiCmThemePollTimer;
  AI_CM_THEME_POLL_MS: typeof AI_CM_THEME_POLL_MS;
  applyNativeStyles: typeof applyNativeStyles;
  aiCmRefreshThemeIfNeeded: typeof aiCmRefreshThemeIfNeeded;
  aiCmStartThemePoll: typeof aiCmStartThemePoll;
  aiCmStopThemePoll: typeof aiCmStopThemePoll;
  aiCmWidgetTeardown: typeof aiCmWidgetTeardown;
  aiCmComputeWidgetSafeBottom: typeof aiCmComputeWidgetSafeBottom;
  aiCmUpdateWidgetSafeBottom: typeof aiCmUpdateWidgetSafeBottom;
  aiCmStartWidgetSafeBottomWatch: typeof aiCmStartWidgetSafeBottomWatch;
  aiCmStopWidgetSafeBottomWatch: typeof aiCmStopWidgetSafeBottomWatch;
  aiCmRestartWidgetSafeBottomWatch: typeof aiCmRestartWidgetSafeBottomWatch;
  aiCmSetWidgetA11yLabel: typeof aiCmSetWidgetA11yLabel;
  aiCmSetWidgetPanelOpen: typeof aiCmSetWidgetPanelOpen;
  aiCmToggleWidgetPanel: typeof aiCmToggleWidgetPanel;
  createWidget: typeof createWidget;
  aiCmRevealWidget: typeof aiCmRevealWidget;
  updateWidget: typeof updateWidget;
  setWidgetPending: typeof setWidgetPending;
}
