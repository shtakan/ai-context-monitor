// =============================================================================
// core/state.js — v2.0 (этап 1/3): декомпозиция core/content.js.
// СОСТОЯНИЕ (единый реестр глобального состояния контент-скрипта).
//
// Сюда вынесено РАНТАЙМ-СОСТОЯНИЕ, которое делят content.js и модули: база + хвост
// (гибрид), бейдж/виджет, экспорт и автоэкспорт, модель/токены, архив-источник.
// Объявления перенесены байтово — без переименований и смены инициализаторов.
// Классические content-скрипты делят один глобальный лексический скоуп, поэтому
// модули и content.js читают эти имена как прежде.
// Конфиги/константы подсистем (STORAGE_PREFIX, THEME_CONFIGS, AI_CM_H23_SITES и т.п.)
// остались у владельцев: state.js — только изменяемое состояние.
// Исключение: aiCmLastSeenConvId остаётся в content.js — его инициализатор вызывает
// getCurrentConvId() из content.js, а модули исполняются РАНЬШЕ content.js (иначе
// ReferenceError на загрузке страницы).
//
// Порядок подключения (manifest.json, content_scripts[0].js):
//   utils/* → adapters/* → core/state.js → core/widget.js → core/base-handler.js
//   → core/hybrid-tail.js → core/export-manager.js → core/content.js
// Перенос БЕЗ изменения логики: тела функций, сигнатуры, имена и строковые
// литералы байтово прежние (декомпозиция, а не переписывание).
// =============================================================================

let currentAdapter: BaseAdapter | null = null;
let observer: MutationObserver | null = null;
let isInitialized: boolean = false;
let lastPercentage: number = -1;
let updateTimer: ReturnType<typeof setTimeout> | null = null;
let widgetElement: HTMLElement | null = null;
// v2.6: showWidget=false должен переживать замену body (Gemini/SPA). Ensure-loop
// смотрит на этот флаг и не воскрешает виджет, который пользователь отключил.
let widgetDesired: boolean = true;
let lastWidgetData: AiCmWidgetData | null = null;
let badgeSuppressed: boolean = false; // v1.8.1: true после RESET — до первого снимка нового чата бейдж не рисуем
let maxTokenCount: number = 0;
// v2.6 (R1): ЕДИНЫЙ снимок метрики токенов — { tokens, percent, limit } в той связке, в которой
// их зафиксировал бейдж. Источник истины для ВСЕХ потребителей числа контекста:
//   • бейдж — core/content.ts:processAndSend ПИШЕТ его ровно в точке фиксации
//     maxTokenCount/percentage (единственный писатель);
//   • панель — GET_STATS читает tokens/percent из снимка, а не пересчитывает max(...);
//   • шапка файла экспорта — core/export-manager.ts:aiCmWriteAutoExportFile и
//     aiCmWriteCurrentHistory берут tokens/limit/percent из него же.
// Прямое чтение maxTokenCount потребителями и было причиной R1 (81 токен между счётчиком панели
// файла и бейджем сразу после F5: панель считала Math.max(tokenEstimate, maxTokenCount)).
// Обнуляется вместе с maxTokenCount при сбросе чата — снимок чужого разговора не перетекает.
let lastTokensSnapshot: AiCmContextSnapshot | null = null;
// S4 (ADR-001 §7 п.4 / D3): high-water по длине текста удалён. Число метрики — всегда
// ТЕКУЩЕЕ измерение канонического тела; монотонного максимума прошлых тел больше нет.
// v1.9 (canonical): источник базового массива текущего чата — 'dom' (сообщения адаптера с
// MCP-панелями) или 'net' (срез перехвата). Метрика, панель и тело файла читают ОДИН массив;
// src уходит в diag/JSON. Сбрасывается на смене чата вместе с baseText/lastBaseTexts.
var aiCmBaseSource: string = '';
let restoredTapeLoaded: boolean = false; // v28: флаг однократного восстановления ленты при загрузке чата
let restoreDone: boolean = false; // v30: флаг завершения восстановления — разрешает сохранение ленты только после restore
let cacheRefreshPlanned: Record<string, boolean> = {}; // v30.6: convId → true — планирование уточнения после кэша один раз на чат за сессию
let tapeRestoreSeen: Record<string, boolean> = {}; // v77: convId → true — лента для этого чата уже восстановлена в этой сессии страницы (O2)
var aiCmTapeAccountIdx: Record<string, string> = {}; // v82 (D8): convId → account index на момент последнего tape load
var aiCmRestoredDispatched: Record<string, boolean> = {}; // v82 (D9-A): convId → true — ai-cm-restored-history уже диспатчен (page-session)
// ========== ГИБРИД: БАЗА (сеть) + ХВОСТ (DOM по кэшу базы) ==========
let baseText: string = '';
let baseCount: number = 0;
let baseSeen: boolean = false;
// v96 (баг 34.6%, дедуп-заморозка): счётчик СЕТЕВОГО снимка ДО дедупликации (detail.count).
// Дедуп E-2 схлопывает базу (120 → 101), поэтому baseCount после приёма может снова стать
// прежним (101), хотя сеть принесла новые ходы: histKey не меняется и метрики замирают.
// Пара «принятый сырой / учтённый» даёт ресинку (content.js:aiCmResyncMetricsAfterFlush)
// отличить новый сетевой снимок от повторного.
let aiCmNetRawCount: number = 0;      // detail.count последнего принятого снимка (ДО схлопки)
let aiCmNetRawCountUsed: number = -1; // detail.count, учтённый последним ресинком метрик
// O-35 (v54, фикс badge-suppress): «база принята по convId» для DOM-адаптера — брат-флаг
// baseSeen (сеть). У qwen после F5/SPA-входа сети нет вовсе: базу снимает DOM-адаптер, и
// пишет её тот же проход processAndSend (history-write source=adapter). Без этого флага
// SPA-супрессия бейджа (badgeSuppressed) держалась вечно — при живой базе (156 сообщений в
// живом логе 16:44) бейдж показывал «—», а baseCount оставался 0 (это счётчик СЕТЕВОЙ базы,
// адаптерная запись его не трогает). ВЗВОД — ровно ОДНА точка: момент записи базы путём
// адаптера (core/content.js, history-write source=adapter), синхронно в ISOLATED-мире;
// никаких таймеров, async-путей и вторых писателей. СБРОС — только вместе с badgeSuppressed
// в resetConversationState() (сброс не является взводом). Читатели: гейт SPA-супрессии
// (content.js:processAndSend) и D1 (widget.js:updateWidget — число не подменяется на «—»).
let adapterBaseSeen: boolean = false;
let baseComplete: boolean = false; // сеть дала ПОЛНУЮ историю (тихая пагинация) → индикатор берёт число из базы, не из DOM
// BUG-H: явная причина вердикта базы из detail.historyCompleteReason (passive-complete /
// passive-incomplete:* / missing-user-text). Сам вердикт не меняет — только честная
// причина partial в файле истории.
let baseCompleteReason: string = '';
let lastBounded: boolean = false;  // последний DOM-хвост нашёл границу (стабильный источник для монотонного максимума)
let lastTailSig: string | null = null;
let lastBaseSig: string | null = null;   // антиспам: сигнатура последней печати «📥 база полной истории»
let lastEmitSig: string | null = null;   // антиспам: сигнатура последней печати «[content-trace] EMIT принят»
let lastDrawSig: string | null = null;   // антиспам: сигнатура последней печати «[content-trace] DRAW»
let lastHybridTailSig: string | null = null; // антиспам: последняя напечатанная строка «[hybrid-tail]»
let lastMetricSig: string | null = null;  // O-32: антиспам строки gsa-metric-src (источник/режим значения бейджа) — печать на смену состояния
let lastCtxSnapSig: string | null = null; // S1.2 (ADR-001): антиспам строки [ctx-snap] — печать на смену сигнатуры
// v30.5: антиспам для skip reason=not-complete — печатаем не чаще 1 раза на convId,
// пока не пришла полная база. Сбрасывается вместе с fired при смене чата.
let notCompleteLogged: Record<string, number> = {};
// v30.8: заморозка бейджа на время скрытой загрузки лоадером Gemini
var aiCmLoaderFreeze: boolean = false;
let baseIdSet: Set<string> | null = null;
var lastBaseIds: string[] = [];
var lastBaseTexts: string[] = [];
let baseSkelSet: Set<string> | null = null;
let baseAnchors: string[] | null = null;
var ANCHOR_MIN: number = 40; // let-семантика (было const): UMD-сеттер ниже присваивает это имя; читатели — только число
// ========== САМОДИАГНОСТИКА: флаг stale (интеграция могла устареть) ==========
// O-35 (D1, норма): stale = «сетевого снимка нет 12с», а НЕ авария. У qwen после F5/SPA
// сети нет вовсе (живой источник — DOM-адаптер), поэтому stale там систематичен: число на
// бейдже при непустой базе адаптера НЕ подменяется на «—» (core/widget.js:498), неполнота
// источника помечается меткой в тултипе. «—» остаётся ровно там, где базы нет совсем.
let stale: boolean = false;      // сетевого снимка нет 12с, хотя диалог с сообщениями в DOM есть
let staleTimer: ReturnType<typeof setTimeout> | null = null;
// ========== ЭКСПОРТ ИСТОРИИ (aiCmHistory) ==========
// Роли сообщений берём из detail.messages перехватчика (если есть);
// иначе — фолбэк: первое сообщение user, далее чередование user/assistant.
let lastDetailMessages: AiCmDetailMessage[] | null = null; // [{role,text}] из последнего detail.messages (или null)
let lastHistoryWroteKey: string | null = null; // сигнатура 'baseCount|textLen' последней записи aiCmHistory
let lastThreadId: string | null = null; // threadId последнего применённого снимка Google (для сброса при SPA-возврате)

// ========== ДЕТЕКТОР МОДЕЛИ (сеть) ==========
let detectedModelSlug: string = '';
let lastResolvedModelId: string | null = null;
// v47: имя модели СНИМКА (сеть/тэйп/адаптер) — для экспорта, который остаётся
// привязан к модели, писавшей ответы, а не к выбранной в UI.
let lastSnapshotModelName: string = '';
// ========== ВЛОЖЕНИЯ (Gemini; для ChatGPT = 0, нейтрально) ==========
let netAttachTokens: number = 0;
let netAttachBreak: AiCmAttachBreak | null = null;
// ========== СЕРВЕРНЫЙ ЧИСЛИТЕЛЬ (DeepSeek accumulated_token_usage; для ChatGPT/Gemini = 0) ==========
let netServerTokens: number = 0;
// O-35 (B1): серверный usage Qwen из стрима (detail.qwenUsage: output/reasoning/total) —
// отдельные строки тултипа бейджа. Поле НЕ участвует в pct/токенах: это только индикация.
let netQwenUsage: AiCmQwenUsage | null = null;
// 2.4.1 (P2, метрика Qwen): основной бейдж считает ОБЪЁМ ПЕРЕПИСКИ — диалог + вложения,
// без веб-панелей/bio/служебных ходов. Перехватчик отдаёт чистый текст истории отдельным
// полем detail.dialogText (собран из detail.messages, где assistant-текст уже без
// веб-панелей). Пусто — метрика работает по прежнему baseText.
let aiCmQwenDialogText: string = '';
// 2.4.1 (P2): сколько токенов реально ушло в модель в последнем запросе Qwen
// (usage.input_tokens из SSE). Показывается отдельной строкой тултипа и служит
// знаменателем индикатора сжатия контекста. 0 — ещё не было SSE-кадра usage.
let netQwenProviderInput: number = 0;
// Источник числа: 'sse' — живой кадр usage текущей сессии, 'cache' — восстановлено
// из chrome.storage.local (переживает F5/SPA), '' — числа нет.
let netQwenProviderSrc: string = '';
// 2.4.1 (P2, вариант A): объём АРХИВА Qwen — полный текст снимка с веб-панелями,
// как считал старый бейдж (118.6 % на живом чате). Показывается в тултипе отдельной
// строкой «Архив с веб-панелями», чтобы старое число осталось доступным, но не
// выдавалось за заполнение контекста.
let aiCmQwenArchiveTokens: number = 0;
// 2.4.1 (P2): когда Qwen впервые показал ЧАСТИЧНУЮ базу (baseComplete=false) — для
// состояния «Загрузка полной истории…». По истечении окна ожидания бейдж показывает
// частичное число с «~», чтобы не висеть в «…» вечно, если endpoint так и не ответил.
let aiCmQwenPartialSince: number = 0;
let netEffectiveLen: number = 0;
// ========== BYOK: точный подсчёт токенов через Gemini countTokens API ==========
// M-7: ключ Google AI Studio хранится ТОЛЬКО в chrome.storage.session
// ('aiCmApiKeySession') — в память сессии браузера, на диск не пишется. Доступ
// контент-скриптам открыт в background.js (chrome.storage.session.setAccessLevel).
let exactCountEnabled: boolean = false;
let geminiApiKey: string = '';
let lastCountTokensText: string = '';
let lastCountTokensCache: number = 0;
// Шаг 2: convId, в котором получен точный ответ countTokens. Авторитет точного числа для метрики
// привязан к чату (aiCmExactTokensFor, core/content.js): пока ответ API действует для текущего
// convId, эвристика tokens~ не перезаписывает maxTokenCount/percentage.
let lastCountTokensConvId: string = '';
// Шаг 4 (фикс «скачка» бейджа): текст, для которого countTokens ОТКАЗАЛ (ошибка/таймаут/нет
// ответа SW). Пока текст тот же, эвристика снова допустима — иначе при исчерпанной квоте,
// отозванном ключе или сети бейдж «замёрз» бы на держании (aiCmHeuristicHoldForByok).
let lastCountTokensErrorText: string = '';
let countTokensTimer: ReturnType<typeof setTimeout> | null = null;
let countTokensPending: boolean | Map<unknown, unknown> = false; // защита от повторного запроса пока предыдущий в полёте; JSDoc: имя перекрывается картой Map в core/background.ts:538 (разные миры)

// ========== БЕЗОПАСНЫЙ ПОРОГ (регулятор; определения целиком, со стрелками) ==========
let safePct: number | null = null;
// H19: оверрайды попапа (chrome.storage.sync) — раньше писались и НЕ читались.
let popupRawModel: string | null = null;  // сырое selectedModel из попапа ('auto' = Автоопределение)
let popupRawPct: number | null = null;    // сырое customLimit из попапа («Лимит контекста» = % от Авто)
let popupModelId: string | null = null;   // канонический id выбранной модели; null = Автоопределение
let popupLimitPct: number | null = null;  // 1..100; null = Авто (поле пустое)

// v55: DOM-догон — локальный пересчёт токенов по запросу перехватчика Gemini
// ('ai-cm-dom-emit-request' после тихого дебаунса DOM-мутаций ~2.5с, т.е. когда
// стриминг ответа завершён). Без сетевого запроса: baseText + DOM-хвост через
// существующий tokenEstimate (processAndSend → getEffectiveText). Убирает «лаг
// в одну реплику»: процент растёт сразу после стриминга, а не со следующим
// снапшотом. Гарды: есть база, вкладка активна, лоадер не бежит (не ломать пол);
// пересчёт только при (baseComplete || lastBounded) — иначе монотонный максимум
// мог бы быть затёрт DOM-оценкой. Дедуп с последующим сетевым снапшотом даёт
// существующий монотонный максимум (двойного роста быть не должно).
var aiCmLastDomEmitSig: string | null = null;
// O-24 (F6): чат, которому принадлежит aiCmLastDomEmitSig выше. Сигнатура привязана к
// разговору: смена convId сбрасывает её, поэтому SPA-возврат в тот же чат видит СВОЮ
// сигнатуру (как и O-38-латч по site|convId), а переход в другой чат — пустую.
var aiCmLastDomEmitConvId: string | null = null;

let lastEmitConvId: string = ''; // v34: convId последнего принятого снимка (гард экспорта)
let lastSnapConvId: string = ''; // v37: convId последнего снимка для сброса монотонного максимума

var aiCmConvSourceByConv: Record<string, AiCmConvSource | null> = {};          // convId → запись источника (для попапа/виджета)
var aiCmArchiveLoadStarted: Record<string, boolean> = {};        // convId → true — чтение архива уже запущено (page-session)
var aiCmArchiveRestoredDispatched: Record<string, boolean> = {}; // convId → true — ai-cm-archive-restore уже диспатчен
var aiCmArchiveCountByConv: Record<string, number> = {};        // T1-fix#2 (v1.16.2): convId → count архивных ходов (гейт экспорта)
var aiCmSourceLabelNow: string = '';            // ярлык источника для тултипа виджета

// ========== v1.8: АВТОЭКСПОРТ ЧАТА ПРИ ПОРОГЕ ==========
// Настройки: aiCmAutoExport / aiCmAutoExportPct / aiCmAutoExportFmt (chrome.storage.local).
// Сборка текста — тем же сборщиком, что использует ручная кнопка выбранного формата
// (utils/export-text-builders.js). Без флага консоль тихая; ошибки — console.error.
var autoExportSettings: AiCmAutoExportSettings = { enabled: false, pct: 90, fmt: 'txt' };
// v1.19.2 (M-13c): антиспам строки «флаг enabled отсутствует» — одна строка на эпизод
// (loadAutoExportSettings вызывается и на старте, и на каждый onChanged этих трёх ключей).
var aiCmAutoExportFlagMissingLogged: boolean = false;
var autoExportFired: AiCmLatchMap = {};        // convId -> 1 (один раз на чат)
// O-38: модульный латч «один раз на чат» — переживает resetConversationState (SPA-возврат
// в уже экспортированный чат). В отличие от autoExportFired/sessionFiredCache, этот латч
// НЕ сбрасывается на смене чата: второй вход в тот же чат в пределах сессии страницы
// видит fired и не экспортирует повторно. F5/новый instance — пуст (прежнее поведение).
var aiCmAutoExportFiredOnce: AiCmLatchMap = Object.create(null);  // 'site|convId' -> 1
// O-29 (лог-спам автоэкспорта GSA): состояние ПОСЛЕДНЕЙ напечатанной лог-строки автоэкспорта —
// family (семейство строки: 'spa-entry' витрины GSA / 'gsa-skip' причины skip) → сигнатура
// состояния (разговор + причина + бит латча O-38). Печать — только на СМЕНУ сигнатуры
// (урок O-24/O-33: непрерывная серия повторяет вердикт, а лог должен идти на смену состояния).
// Семейства раздельные намеренно: пара «latch kept reason=spa-entry» / «skip reason=…»
// печатается в ОДНОМ DRAW-цикле, поэтому один общий ключ на обе строки не гасил бы
// чередование A/B/A/B — спам остался бы.
var aiCmAutoExportLastLogState: Record<string, string> = Object.create(null);  // family -> сигнатура последней печати
// S2: per-site порог автоэкспорта: ключ 'aiCmAutoExportPct_<siteName>' (например
// aiCmAutoExportPct_chatgpt) переопределяет глобальный aiCmAutoExportPct для этого
// сайта. Кэш заполняется асинхронно (initialize + onChanged); запись отсутствует →
// в maybeAutoExport фолбэк на глобальный порог.
var autoExportPctBySite: Record<string, number> = {};    // siteName -> число 1..100; undefined = фолбэк на глобальный

// ========== O-43: МОНОТОННЫЙ ЛАТЧ СЕТЕВОЙ ПОЛНОТЫ GSA ==========
// Живой дефект (измерен O-43, GSA под гейтом aiCmDebug): файл автоэкспорта уходил по
// memory-базе (22 msgs) за 262–504 мс ДО того, как сеть догружала базу (32 msgs). Корень —
// не отсутствие сети, а РЕГРЕССИЯ вердикта полноты: сетевой эмит с historyComplete=true
// (probe-классификатор folwr: kind=cursor-repeat|no-new-turns) перекрывается последующими
// эмитами ТОГО ЖЕ треда с historyComplete=0 (handshake-переэмит и повторный open-путь после
// probe) — переменная baseComplete (core/content.js) снова становится false, и гейт
// shouldSkipAutoExport возвращает not-complete/base-pending уже ПОСЛЕ того, как полная база
// была в руках. Ни delay-N-ms (окно не ограничено сверху: +400 мс на страницу пагинации,
// FOLWR_PAGE_DELAY_MS), ни гейт «histSource=network» этого не лечат.
//
// Латч МОНОТОННЫЙ: взводится в точке ПРИЁМА сетевого снимка с detail.historyComplete===true
// (core/content.js, слушатель 'ai-cm-full-history' — та же единственная точка вердикта
// полноты, что питает baseComplete) и НЕ снимается последующими эмитами с historyComplete=0.
// Сброс — ТОЛЬКО на смене треда (core/widget.js:resetConversationState, по смене threadId
// [data-session-thread-id]): состояние разговора не перетекает в другой, а возврат в тот же
// тред пере-взводит латч кэш-эмитом треда (google-search-intercept.js:activateThread →
// emitDetail(buildDetail(..., threadComplete≠false)) — полнота кэша не false).
// Ключ — 'site|threadId' (та же форма, что у латчей fired O-38/O-29). Гейт O-38 (fired)
// этим латчем не затрагивается: SPA-возврат по-прежнему видит fired и не пишет второй файл.
//
// Читатель ОДИН — отправка state в чистый гейт (core/export-manager.js:maybeAutoExport →
// utils/export-emit-pipeline.ts:shouldSkipAutoExport, поле gsaNetworkCompleteLatch). Латч
// взводится/читается ТОЛЬКО в ISOLATED-мире (core/state.js — общий лексический скоуп
// контент-скриптов); MAIN-мир перехватчика к этому объекту доступа не имеет и иметь не должен.
var aiCmGsaNetworkCompleteLatch: AiCmLatchMap = Object.create(null);  // 'site|threadId' -> 1
var aiCmGsaNetworkCompleteThreadId: string | null = null;              // threadId, для которого латч был сброшен последним

var autoExportLastConvId: string = '';   // сброс fired при смене чата
// v42: convId → 1, пока лоадер Gemini (MAIN-мир) бежит по этому чату; канал — ai-cm-loader-state
var aiCmLoaderRunningByConv: AiCmLatchMap = {};
var autoExportLastPct: number = -1;      // v42: последний pct для однократного re-check на стопе лоадера
// v52: отложенная запись aiCmHistory (питает ручной экспорт попапа из chrome.storage.local).
// Если в момент снимка лоадер Gemini ещё бежит ИЛИ база не полная — не пишем сразу,
// иначе попап может скачать частичную историю (дыра в середине). Одноразово ждём
// события (baseComplete && !loader), таймаут-фолбэк 20с → пишем как есть.
var aiCmPendingHistWrite: AiCmPendingHistWrite | null = null; // { convId, timer }
// v53: курсор продолжения лоадера Gemini по convId на момент стопа (из ai-cm-loader-state
// detail.pendingCursor). Пока курсор жив — автоэкспорт НЕ стреляет (даже при baseComplete).
var aiCmCursorLiveByConv: Record<string, boolean | number> = {};
// v83 (MCP-синк): «сетевой снимок заказан, ответа ещё нет» — ключ — площадка.
// MAIN-перехватчик Qwen шлёт ai-cm-qwen-history-pending {phase:'start'|'end'}; пока заказ
// открыт, автоэкспорт и публикация снимка метрики ЖДУТ сеть: файл, записанный по DOM-базе
// до прихода сети (218k вместо 92k), поздним корректным экспортом уже не переписывался
// (гейт below-threshold-hysteresis). TTL — страховка от потерянного события.
var aiCmNetPendingAtBySite: Record<string, number> = {};
var AI_CM_NET_PENDING_TTL_MS: number = 10000;
// Антиспам строки skip reason=network-pending (ключ — convId), как notCompleteLogged.
var aiCmNetPendingLogged: Record<string, number> = {};

function aiCmNetSnapshotPendingStart(site: string): void {
  var key = String(site || '').trim();
  if (!key) return;
  aiCmNetPendingAtBySite[key] = Date.now();
}

function aiCmNetSnapshotPendingEnd(site: string): void {
  var key = String(site || '').trim();
  if (key) delete aiCmNetPendingAtBySite[key];
}

function aiCmNetSnapshotPending(site: string): boolean {
  var key = String(site || '').trim();
  if (!key) return false;
  var at = aiCmNetPendingAtBySite[key];
  if (!at) return false;
  if (Date.now() - Number(at) < AI_CM_NET_PENDING_TTL_MS) return true;
  delete aiCmNetPendingAtBySite[key];
  return false;
}
// v1.13.1: convId → 1 — база подтверждённо полная (baseComplete при reachedStart=true от
// перехватчика Gemini). До подтверждения deferred-запись истории висит и НЕ флашится по
// loader-stop; фолбэк — «счётчик стабилен при видимой вкладке» (таймаут defer при visible).
var aiCmBaseConfirmedByConv: AiCmLatchMap = {};
// v63: convId → true — база подтверждена только sanity-фолбэком (low confidence);
// читается при записи histSnapshot (поле isLowConfidenceBase → префикс имени файла).
var aiCmLowConfidenceByConv: Record<string, boolean | number> = {};
// R1: convId → true — база Qwen неполная, но продолжать нечем (soft-final: time-cap/
// page-cap/no-gain). Автоэкспорт разрешён, имя файла получает префикс [LOW CONFIDENCE]_.
// Классификация причин живёт в core/qwen/pagination.js; сюда доезжает только булев.
var aiCmPartialSoftByConv: Record<string, boolean> = {};
// v53: convId → 1 — «ждём поздний re-check, когда база впервые станет полной».
// Одноразовый: гасится после фактического re-check (см. aiCmTryLateAutoExport).
var aiCmLateCheckByConv: AiCmLatchMap = {};
// v54: детектор обрезки истории в Gemini + спасательный pre-trim экспорт.
// trimProbe[cid] = { maxCount, firstIds, suspectPending } — эталон последнего ПОЛНОГО
// снимка (обновляется только при detail.historyComplete === true).
var trimProbe: Record<string, AiCmTrimProbeEntry> = {};
var preTrimExportFired: AiCmLatchMap = {};     // v54: cid -> 1 — pre-trim экспорт один раз на чат; Независим от autoExportFired
var trimRetryByConv: Record<string, number> = {};        // v54: cid -> счётчик ретраев инвариантов полноты (≤5 по 2с)
// N первых id снимка для сравнения голов детектором обрезки (синхронно с util).
var TRIM_HEAD_IDS_N: number = 10;

// ========== Шаг A.1 (security): обёртки SW-каналов ==========
// Lite-IPC поверх chrome.runtime.sendMessage (SW — единственный владелец
// chrome.storage.session: доступ сжат до доверенных контекстов, P1; контент
// получает ключ BYOK сообщением 'aiCm-get-byok-key' — единственная точка выхода, P5).
// Объявлены ЗДЕСЬ, а не в content.js: core/export-manager.js грузится РАНЬШЕ
// content.js и его IIFE гидратации латча вызывает aiCmLatchGetAll() при загрузке.
// Без extension-контекста (срезы-песочницы тестов) промис резолвится нейтрально,
// исключений наружу не летит — конвенция сьюта «частичный скоуп сохраняет
// прежнее поведение 1:1».
let aiCmSwAlive: () => boolean = function () {
  try { return typeof chrome !== 'undefined' && !!chrome.runtime && typeof chrome.runtime.sendMessage === 'function'; } catch (eAlive) { return false; }
};

// Запрос к SW с ожиданием ОТВЕТА (sendResponse-канал). Никогда не reject-ит:
// ошибка/недоступный SW → null (вызывающие трактуют как «данных нет»).
function aiCmSwAsk<T extends AiCmSwAskRequest>(payload: T): Promise<AiCmSwResponseFor<T> | null> {
  return new Promise<AiCmSwResponseFor<T> | null>(function (resolve) {
    try {
      if (!aiCmSwAlive()) { resolve(null); return; }
      chrome.runtime.sendMessage(payload, function (resp: AiCmSwResponseFor<T>) {
        var err = null;
        try { err = chrome.runtime.lastError; } catch (eLe) { err = null; }
        resolve(err ? null : (resp || null));
      });
    } catch (eAsk) { resolve(null); }
  });
}

// Гидратация локальной карты session-латча (sessionFiredCache): отдаёт SW, только
// ключи префикса 'aiCmFired:' → {ключ: 1}. Эквивалент прежнего storage.session.get(null).
function aiCmLatchGetAll(): Promise<Record<string, number>> {
  return aiCmSwAsk({ type: 'aiCm-latch-get-all' }).then(function (resp) {
    return (resp && typeof resp === 'object' && resp.map) ? resp.map : {};
  }).catch(function () { return {}; });
}

// Запись/снятие латча в session-хранилище (владелец — SW). Контракт прежний:
// value = 1 у взведённого ключа; remove снимает ключ (delete autoExportFired-семантика).
function aiCmLatchSet(service: string, convId: string): Promise<boolean> {
  return aiCmSwAsk({ type: 'aiCm-latch-set', service: String(service || ''), convId: String(convId || '') })
    .then(function (resp) { return !!(resp && resp.ok); })
    .catch(function () { return false; });
}
function aiCmLatchRemove(service: string, convId: string): Promise<boolean> {
  return aiCmSwAsk({ type: 'aiCm-latch-remove', service: String(service || ''), convId: String(convId || '') })
    .then(function (resp) { return !!(resp && resp.ok); })
    .catch(function () { return false; });
}

// ========== v2.0 (этап 1/3): UMD-экспорт модуля ==========
// Паттерн как у utils/export-emit-pipeline.ts: window.<Api> + module.exports.
// Рабочий путь ничего не импортирует: content-скрипты манифеста делят один
// глобальный лексический скоуп, поэтому объявления выше видны всем модулям и
// content.js по прежним именам. Api — для инструментов, отладки и тестов.
(function () {
  const Api: AiCmState = {};
  Object.defineProperty(Api, 'currentAdapter', { enumerable: true,
    get: function () { return currentAdapter; },
    set: function (value) { currentAdapter = value; } });
  Object.defineProperty(Api, 'observer', { enumerable: true,
    get: function () { return observer; },
    set: function (value) { observer = value; } });
  Object.defineProperty(Api, 'isInitialized', { enumerable: true,
    get: function () { return isInitialized; },
    set: function (value) { isInitialized = value; } });
  Object.defineProperty(Api, 'lastPercentage', { enumerable: true,
    get: function () { return lastPercentage; },
    set: function (value) { lastPercentage = value; } });
  Object.defineProperty(Api, 'updateTimer', { enumerable: true,
    get: function () { return updateTimer; },
    set: function (value) { updateTimer = value; } });
  Object.defineProperty(Api, 'widgetElement', { enumerable: true,
    get: function () { return widgetElement; },
    set: function (value) { widgetElement = value; } });
  Object.defineProperty(Api, 'widgetDesired', { enumerable: true,
    get: function () { return widgetDesired; },
    set: function (value) { widgetDesired = value; } });
  Object.defineProperty(Api, 'lastWidgetData', { enumerable: true,
    get: function () { return lastWidgetData; },
    set: function (value) { lastWidgetData = value; } });
  Object.defineProperty(Api, 'badgeSuppressed', { enumerable: true,
    get: function () { return badgeSuppressed; },
    set: function (value) { badgeSuppressed = value; } });
  Object.defineProperty(Api, 'maxTokenCount', { enumerable: true,
    get: function () { return maxTokenCount; },
    set: function (value) { maxTokenCount = value; } });
  Object.defineProperty(Api, 'lastTokensSnapshot', { enumerable: true,
    get: function () { return lastTokensSnapshot; },
    set: function (value) { lastTokensSnapshot = value; } });
  // S2.2 (ADR-001): чистые мапперы снимка. Потребители берут данные бейджа/панели/попапа
  // только отсюда — без арифметики и без подстановки нулей при null-снимке.
  Object.defineProperty(Api, 'aiCmWidgetDataFromSnapshot', { enumerable: true,
    get: function () { return aiCmWidgetDataFromSnapshot; } });
  Object.defineProperty(Api, 'aiCmStatePatchFromSnapshot', { enumerable: true,
    get: function () { return aiCmStatePatchFromSnapshot; } });
  Object.defineProperty(Api, 'aiCmBaseSource', { enumerable: true,
    get: function () { return aiCmBaseSource; },
    set: function (value) { aiCmBaseSource = value; } });
  Object.defineProperty(Api, 'restoredTapeLoaded', { enumerable: true,
    get: function () { return restoredTapeLoaded; },
    set: function (value) { restoredTapeLoaded = value; } });
  Object.defineProperty(Api, 'restoreDone', { enumerable: true,
    get: function () { return restoreDone; },
    set: function (value) { restoreDone = value; } });
  Object.defineProperty(Api, 'cacheRefreshPlanned', { enumerable: true,
    get: function () { return cacheRefreshPlanned; },
    set: function (value) { cacheRefreshPlanned = value; } });
  Object.defineProperty(Api, 'tapeRestoreSeen', { enumerable: true,
    get: function () { return tapeRestoreSeen; },
    set: function (value) { tapeRestoreSeen = value; } });
  Object.defineProperty(Api, 'aiCmTapeAccountIdx', { enumerable: true,
    get: function () { return aiCmTapeAccountIdx; },
    set: function (value) { aiCmTapeAccountIdx = value; } });
  Object.defineProperty(Api, 'aiCmRestoredDispatched', { enumerable: true,
    get: function () { return aiCmRestoredDispatched; },
    set: function (value) { aiCmRestoredDispatched = value; } });
  Object.defineProperty(Api, 'baseText', { enumerable: true,
    get: function () { return baseText; },
    set: function (value) { baseText = value; } });
  Object.defineProperty(Api, 'baseCount', { enumerable: true,
    get: function () { return baseCount; },
    set: function (value) { baseCount = value; } });
  Object.defineProperty(Api, 'baseSeen', { enumerable: true,
    get: function () { return baseSeen; },
    set: function (value) { baseSeen = value; } });
  Object.defineProperty(Api, 'baseComplete', { enumerable: true,
    get: function () { return baseComplete; },
    set: function (value) { baseComplete = value; } });
  Object.defineProperty(Api, 'lastBounded', { enumerable: true,
    get: function () { return lastBounded; },
    set: function (value) { lastBounded = value; } });
  Object.defineProperty(Api, 'lastTailSig', { enumerable: true,
    get: function () { return lastTailSig; },
    set: function (value) { lastTailSig = value; } });
  Object.defineProperty(Api, 'lastBaseSig', { enumerable: true,
    get: function () { return lastBaseSig; },
    set: function (value) { lastBaseSig = value; } });
  Object.defineProperty(Api, 'lastEmitSig', { enumerable: true,
    get: function () { return lastEmitSig; },
    set: function (value) { lastEmitSig = value; } });
  Object.defineProperty(Api, 'lastDrawSig', { enumerable: true,
    get: function () { return lastDrawSig; },
    set: function (value) { lastDrawSig = value; } });
  Object.defineProperty(Api, 'lastHybridTailSig', { enumerable: true,
    get: function () { return lastHybridTailSig; },
    set: function (value) { lastHybridTailSig = value; } });
  Object.defineProperty(Api, 'lastMetricSig', { enumerable: true,
    get: function () { return lastMetricSig; },
    set: function (value) { lastMetricSig = value; } });
  Object.defineProperty(Api, 'notCompleteLogged', { enumerable: true,
    get: function () { return notCompleteLogged; },
    set: function (value) { notCompleteLogged = value; } });
  Object.defineProperty(Api, 'aiCmLoaderFreeze', { enumerable: true,
    get: function () { return aiCmLoaderFreeze; },
    set: function (value) { aiCmLoaderFreeze = value; } });
  Object.defineProperty(Api, 'baseIdSet', { enumerable: true,
    get: function () { return baseIdSet; },
    set: function (value) { baseIdSet = value; } });
  Object.defineProperty(Api, 'lastBaseIds', { enumerable: true,
    get: function () { return lastBaseIds; },
    set: function (value) { lastBaseIds = value; } });
  Object.defineProperty(Api, 'lastBaseTexts', { enumerable: true,
    get: function () { return lastBaseTexts; },
    set: function (value) { lastBaseTexts = value; } });
  Object.defineProperty(Api, 'baseSkelSet', { enumerable: true,
    get: function () { return baseSkelSet; },
    set: function (value) { baseSkelSet = value; } });
  Object.defineProperty(Api, 'baseAnchors', { enumerable: true,
    get: function () { return baseAnchors; },
    set: function (value) { baseAnchors = value; } });
  Object.defineProperty(Api, 'ANCHOR_MIN', { enumerable: true,
    get: function () { return ANCHOR_MIN; },
    set: function (value) { ANCHOR_MIN = value; } });
  Object.defineProperty(Api, 'stale', { enumerable: true,
    get: function () { return stale; },
    set: function (value) { stale = value; } });
  Object.defineProperty(Api, 'staleTimer', { enumerable: true,
    get: function () { return staleTimer; },
    set: function (value) { staleTimer = value; } });
  Object.defineProperty(Api, 'lastDetailMessages', { enumerable: true,
    get: function () { return lastDetailMessages; },
    set: function (value) { lastDetailMessages = value; } });
  Object.defineProperty(Api, 'lastHistoryWroteKey', { enumerable: true,
    get: function () { return lastHistoryWroteKey; },
    set: function (value) { lastHistoryWroteKey = value; } });
  Object.defineProperty(Api, 'lastThreadId', { enumerable: true,
    get: function () { return lastThreadId; },
    set: function (value) { lastThreadId = value; } });
  Object.defineProperty(Api, 'detectedModelSlug', { enumerable: true,
    get: function () { return detectedModelSlug; },
    set: function (value) { detectedModelSlug = value; } });
  Object.defineProperty(Api, 'lastResolvedModelId', { enumerable: true,
    get: function () { return lastResolvedModelId; },
    set: function (value) { lastResolvedModelId = value; } });
  Object.defineProperty(Api, 'lastSnapshotModelName', { enumerable: true,
    get: function () { return lastSnapshotModelName; },
    set: function (value) { lastSnapshotModelName = value; } });
  Object.defineProperty(Api, 'netAttachTokens', { enumerable: true,
    get: function () { return netAttachTokens; },
    set: function (value) { netAttachTokens = value; } });
  Object.defineProperty(Api, 'netAttachBreak', { enumerable: true,
    get: function () { return netAttachBreak; },
    set: function (value) { netAttachBreak = value; } });
  Object.defineProperty(Api, 'netServerTokens', { enumerable: true,
    get: function () { return netServerTokens; },
    set: function (value) { netServerTokens = value; } });
  Object.defineProperty(Api, 'netEffectiveLen', { enumerable: true,
    get: function () { return netEffectiveLen; },
    set: function (value) { netEffectiveLen = value; } });
  Object.defineProperty(Api, 'exactCountEnabled', { enumerable: true,
    get: function () { return exactCountEnabled; },
    set: function (value) { exactCountEnabled = value; } });
  Object.defineProperty(Api, 'geminiApiKey', { enumerable: true,
    get: function () { return geminiApiKey; },
    set: function (value) { geminiApiKey = value; } });
  Object.defineProperty(Api, 'lastCountTokensText', { enumerable: true,
    get: function () { return lastCountTokensText; },
    set: function (value) { lastCountTokensText = value; } });
  Object.defineProperty(Api, 'lastCountTokensCache', { enumerable: true,
    get: function () { return lastCountTokensCache; },
    set: function (value) { lastCountTokensCache = value; } });
  Object.defineProperty(Api, 'lastCountTokensConvId', { enumerable: true,
    get: function () { return lastCountTokensConvId; },
    set: function (value) { lastCountTokensConvId = value; } });
  Object.defineProperty(Api, 'lastCountTokensErrorText', { enumerable: true,
    get: function () { return lastCountTokensErrorText; },
    set: function (value) { lastCountTokensErrorText = value; } });
  Object.defineProperty(Api, 'countTokensTimer', { enumerable: true,
    get: function () { return countTokensTimer; },
    set: function (value) { countTokensTimer = value; } });
  Object.defineProperty(Api, 'countTokensPending', { enumerable: true,
    get: function () { return countTokensPending; },
    set: function (value) { countTokensPending = value; } });
  Object.defineProperty(Api, 'safePct', { enumerable: true,
    get: function () { return safePct; },
    set: function (value) { safePct = value; } });
  Object.defineProperty(Api, 'popupRawModel', { enumerable: true,
    get: function () { return popupRawModel; },
    set: function (value) { popupRawModel = value; } });
  Object.defineProperty(Api, 'popupRawPct', { enumerable: true,
    get: function () { return popupRawPct; },
    set: function (value) { popupRawPct = value; } });
  Object.defineProperty(Api, 'popupModelId', { enumerable: true,
    get: function () { return popupModelId; },
    set: function (value) { popupModelId = value; } });
  Object.defineProperty(Api, 'popupLimitPct', { enumerable: true,
    get: function () { return popupLimitPct; },
    set: function (value) { popupLimitPct = value; } });
  Object.defineProperty(Api, 'aiCmLastDomEmitSig', { enumerable: true,
    get: function () { return aiCmLastDomEmitSig; },
    set: function (value) { aiCmLastDomEmitSig = value; } });
  Object.defineProperty(Api, 'aiCmLastDomEmitConvId', { enumerable: true,
    get: function () { return aiCmLastDomEmitConvId; },
    set: function (value) { aiCmLastDomEmitConvId = value; } });
  Object.defineProperty(Api, 'lastEmitConvId', { enumerable: true,
    get: function () { return lastEmitConvId; },
    set: function (value) { lastEmitConvId = value; } });
  Object.defineProperty(Api, 'lastSnapConvId', { enumerable: true,
    get: function () { return lastSnapConvId; },
    set: function (value) { lastSnapConvId = value; } });
  Object.defineProperty(Api, 'aiCmConvSourceByConv', { enumerable: true,
    get: function () { return aiCmConvSourceByConv; },
    set: function (value) { aiCmConvSourceByConv = value; } });
  Object.defineProperty(Api, 'aiCmArchiveLoadStarted', { enumerable: true,
    get: function () { return aiCmArchiveLoadStarted; },
    set: function (value) { aiCmArchiveLoadStarted = value; } });
  Object.defineProperty(Api, 'aiCmArchiveRestoredDispatched', { enumerable: true,
    get: function () { return aiCmArchiveRestoredDispatched; },
    set: function (value) { aiCmArchiveRestoredDispatched = value; } });
  Object.defineProperty(Api, 'aiCmArchiveCountByConv', { enumerable: true,
    get: function () { return aiCmArchiveCountByConv; },
    set: function (value) { aiCmArchiveCountByConv = value; } });
  Object.defineProperty(Api, 'aiCmSourceLabelNow', { enumerable: true,
    get: function () { return aiCmSourceLabelNow; },
    set: function (value) { aiCmSourceLabelNow = value; } });
  Object.defineProperty(Api, 'autoExportSettings', { enumerable: true,
    get: function () { return autoExportSettings; },
    set: function (value) { autoExportSettings = value; } });
  Object.defineProperty(Api, 'aiCmAutoExportFlagMissingLogged', { enumerable: true,
    get: function () { return aiCmAutoExportFlagMissingLogged; },
    set: function (value) { aiCmAutoExportFlagMissingLogged = value; } });
  Object.defineProperty(Api, 'autoExportFired', { enumerable: true,
    get: function () { return autoExportFired; },
    set: function (value) { autoExportFired = value; } });
  // O-38: модульный латч — переживает resetConversationState
  Object.defineProperty(Api, 'aiCmAutoExportFiredOnce', { enumerable: true,
    get: function () { return aiCmAutoExportFiredOnce; },
    set: function (value) { aiCmAutoExportFiredOnce = value; } });
  // O-29: состояние последней напечатанной лог-строки автоэкспорта (family → сигнатура)
  Object.defineProperty(Api, 'aiCmAutoExportLastLogState', { enumerable: true,
    get: function () { return aiCmAutoExportLastLogState; },
    set: function (value) { aiCmAutoExportLastLogState = value; } });
  Object.defineProperty(Api, 'autoExportPctBySite', { enumerable: true,
    get: function () { return autoExportPctBySite; },
    set: function (value) { autoExportPctBySite = value; } });
  // O-43: монотонный латч сетевой полноты GSA ('site|threadId' -> 1) + тред последнего сброса
  Object.defineProperty(Api, 'aiCmGsaNetworkCompleteLatch', { enumerable: true,
    get: function () { return aiCmGsaNetworkCompleteLatch; },
    set: function (value) { aiCmGsaNetworkCompleteLatch = value; } });
  Object.defineProperty(Api, 'aiCmGsaNetworkCompleteThreadId', { enumerable: true,
    get: function () { return aiCmGsaNetworkCompleteThreadId; },
    set: function (value) { aiCmGsaNetworkCompleteThreadId = value; } });
  Object.defineProperty(Api, 'autoExportLastConvId', { enumerable: true,
    get: function () { return autoExportLastConvId; },
    set: function (value) { autoExportLastConvId = value; } });
  Object.defineProperty(Api, 'aiCmLoaderRunningByConv', { enumerable: true,
    get: function () { return aiCmLoaderRunningByConv; },
    set: function (value) { aiCmLoaderRunningByConv = value; } });
  Object.defineProperty(Api, 'autoExportLastPct', { enumerable: true,
    get: function () { return autoExportLastPct; },
    set: function (value) { autoExportLastPct = value; } });
  Object.defineProperty(Api, 'aiCmPendingHistWrite', { enumerable: true,
    get: function () { return aiCmPendingHistWrite; },
    set: function (value) { aiCmPendingHistWrite = value; } });
  Object.defineProperty(Api, 'aiCmCursorLiveByConv', { enumerable: true,
    get: function () { return aiCmCursorLiveByConv; },
    set: function (value) { aiCmCursorLiveByConv = value; } });
  // v83 (MCP-синк): заказ сетевого снимка — для тестов гонки автоэкспорта.
  // Функции-объявления только на чтение (TS2630), реестр и TTL — по имени.
  Object.defineProperty(Api, 'aiCmNetPendingAtBySite', { enumerable: true,
    get: function () { return aiCmNetPendingAtBySite; },
    set: function (value) { aiCmNetPendingAtBySite = value; } });
  Object.defineProperty(Api, 'aiCmNetPendingLogged', { enumerable: true,
    get: function () { return aiCmNetPendingLogged; },
    set: function (value) { aiCmNetPendingLogged = value; } });
  Object.defineProperty(Api, 'AI_CM_NET_PENDING_TTL_MS', { enumerable: true,
    get: function () { return AI_CM_NET_PENDING_TTL_MS; },
    set: function (value) { AI_CM_NET_PENDING_TTL_MS = value; } });
  Object.defineProperty(Api, 'aiCmNetSnapshotPendingStart', { enumerable: true,
    get: function () { return aiCmNetSnapshotPendingStart; } });
  Object.defineProperty(Api, 'aiCmNetSnapshotPendingEnd', { enumerable: true,
    get: function () { return aiCmNetSnapshotPendingEnd; } });
  Object.defineProperty(Api, 'aiCmNetSnapshotPending', { enumerable: true,
    get: function () { return aiCmNetSnapshotPending; } });
  Object.defineProperty(Api, 'aiCmBaseConfirmedByConv', { enumerable: true,
    get: function () { return aiCmBaseConfirmedByConv; },
    set: function (value) { aiCmBaseConfirmedByConv = value; } });
  Object.defineProperty(Api, 'aiCmLowConfidenceByConv', { enumerable: true,
    get: function () { return aiCmLowConfidenceByConv; },
    set: function (value) { aiCmLowConfidenceByConv = value; } });
  Object.defineProperty(Api, 'aiCmPartialSoftByConv', { enumerable: true,
    get: function () { return aiCmPartialSoftByConv; },
    set: function (value) { aiCmPartialSoftByConv = value; } });
  Object.defineProperty(Api, 'aiCmLateCheckByConv', { enumerable: true,
    get: function () { return aiCmLateCheckByConv; },
    set: function (value) { aiCmLateCheckByConv = value; } });
  Object.defineProperty(Api, 'trimProbe', { enumerable: true,
    get: function () { return trimProbe; },
    set: function (value) { trimProbe = value; } });
  Object.defineProperty(Api, 'preTrimExportFired', { enumerable: true,
    get: function () { return preTrimExportFired; },
    set: function (value) { preTrimExportFired = value; } });
  Object.defineProperty(Api, 'trimRetryByConv', { enumerable: true,
    get: function () { return trimRetryByConv; },
    set: function (value) { trimRetryByConv = value; } });
  Object.defineProperty(Api, 'TRIM_HEAD_IDS_N', { enumerable: true,
    get: function () { return TRIM_HEAD_IDS_N; },
    set: function (value) { TRIM_HEAD_IDS_N = value; } });
  // Шаг A.1 (security): зеркало обёрток SW-каналов (объявлены в начале файла).
  // Только get: объявления-функции не переприсваиваются (TS2630).
  Object.defineProperty(Api, 'aiCmSwAsk', { enumerable: true,
    get: function () { return aiCmSwAsk; } });
  Object.defineProperty(Api, 'aiCmLatchGetAll', { enumerable: true,
    get: function () { return aiCmLatchGetAll; } });
  Object.defineProperty(Api, 'aiCmLatchSet', { enumerable: true,
    get: function () { return aiCmLatchSet; } });
  Object.defineProperty(Api, 'aiCmLatchRemove', { enumerable: true,
    get: function () { return aiCmLatchRemove; } });
  // v96 (баг 34.6%): аксессоры к сырому счётчику сети (объявлен выше, рядом с baseSeen).
  Object.defineProperty(Api, 'aiCmNetRawCount', { enumerable: true,
    get: function () { return aiCmNetRawCount; },
    set: function (value) { aiCmNetRawCount = value; } });
  Object.defineProperty(Api, 'aiCmNetRawCountUsed', { enumerable: true,
    get: function () { return aiCmNetRawCountUsed; },
    set: function (value) { aiCmNetRawCountUsed = value; } });
  if (typeof module !== 'undefined' && module.exports) module.exports = Api;
  if (typeof window !== 'undefined') window.AiCmState = Api;
})();

// ===== Типы общего реестра (Core Wave 1) =====
// Классические content-скрипты делят один лексический скоуп, поэтому объявления ниже
// читаются и пишутся соседями (content.js, widget.ts, base-handler.js, hybrid-tail.js,
// export-manager.js). Реальные типы живут здесь, в types/core-globals.d.ts остаются
// только швы для имён, которыми владеют другие файлы.
interface AiCmTurnRecord {
  role?: string;
  text?: string;
  id?: string;
  reasoning?: string;
  r1?: string;
  turnId?: string;
  [key: string]: unknown;
}
/** turnsMap: ходы по id/спискам сообщений (форма MAIN-мира и снапшотов истории). */
type AiCmTurnsMap = Record<string, AiCmTurnRecord | AiCmTurnRecord[]>;
/** Латчи «один раз»: ключ 'site|convId' / 'site|threadId' → 1. */
type AiCmLatchMap = Record<string, number>;
interface AiCmAttachBreak {
  imgTokens: number;
  docTokens: number;
  imgCount: number;
  docCount: number;
}
/**
 * S2.1 (ADR-001): контракт снимка контекста.
 * Один снимок — один читатель: запись только в content.ts:processAndSend через
 * aiCmCommitContextSnapshot, чтение только через aiCmReadContextSnapshot.
 * Потребители (бейдж, панель, история, экспорт) НЕ пересчитывают tokens/percent.
 */
interface AiCmContextSnapshot {
  convId: string;
  capturedAt: number;
  site: string;
  model: string;
  modelName: string;
  src: 'dom' | 'net' | 'server';
  /** 2.2/metrics: качество числа (только при флаге aiCmV2Metrics; иначе undefined). */
  quality?: 'exact' | 'reported' | 'derived' | 'floor' | 'stale';
  /** 2.2/metrics: готовность бейджа; provisional/collecting → число с «~». */
  readiness?: 'no-data' | 'collecting' | 'provisional' | 'settled';
  tokens: number;
  percent: number;
  limit: number;
  effectiveLimit: number;
  contextLimit: number;
  /** 2.2/фаза 5: настоящее окно модели; 0 — неизвестно. */
  windowLimit?: number;
  /** 2.2/фаза 5: лимит тарифа; null — неизвестен (не «0»). */
  accountLimit?: number | null;
  /** 2.2/фаза 5: тариф (free/ai-plus/ai-pro/…); null — не определён. */
  limitPlan?: string | null;
  /** 2.2/фаза 5: plan-unknown/account-limit-unknown/window-unknown/fallback-display. */
  limitWarnings?: string[];
  /** BIG-02: платформа сообщила «контекст заполнен» — процент принудительно 100. */
  saturated?: boolean;
  attachBreak?: AiCmAttachBreak | null;
  chars?: number;
  msgs?: number;
  bodyHash?: string;
  baseComplete?: boolean;
  partial: boolean;
  partialReason?: 'incomplete' | 'stale' | 'shrank' | 'missing-user-text' | 'stopped' | 'truncated' | 'history-not-finalized';
  stale?: boolean;
  ageMs?: number;
}
interface AiCmQwenUsage {
  outputTokens?: number;
  reasoningTokens?: number;
  total?: number;
}
/** Последние данные виджета (кэш для отложенного рендера). */
interface AiCmWidgetData {
  percentage: number;
  tokenEstimate: number;
  effectiveLimit: number;
  contextLimit: number;
  displayLimit: number;
  /** 2.2/фаза 5: три факта для попапа/файла. */
  windowLimit?: number;
  accountLimit?: number | null;
  limitPlan?: string | null;
  limitWarnings?: string[];
  /** BIG-02: платформа сообщила «контекст заполнен». */
  saturated?: boolean;
  modelName: string;
  attachBreak: AiCmAttachBreak | null;
  quality?: 'exact' | 'reported' | 'derived' | 'floor' | 'stale';
  readiness?: 'no-data' | 'collecting' | 'provisional' | 'settled';
}
interface AiCmDetailMessage {
  role?: string;
  text?: string;
  id?: unknown;
  reasoning?: string;
  r1?: unknown;
  turnId?: unknown;
  [key: string]: unknown;
}
interface AiCmAutoExportSettings {
  enabled: boolean;
  pct: number;
  fmt: string;
}
interface AiCmPendingHistWrite {
  convId: string;
  timer: ReturnType<typeof setTimeout>;
}
interface AiCmTrimProbeEntry {
  maxCount?: number;
  firstIds?: string[];
  suspectPending?: number;
}
interface AiCmConvSource {
  kind: string;
  label: string;
  format?: string;
  count?: number;
}
/** UMD-зеркало AiCmState: аксессоры реестра по имени. */
interface AiCmState {
  [name: string]: unknown;
}

// ===== S2.1 (ADR-001): чистые хелперы контракта снимка =====
// Без импортов и побочных эффектов: доступны из content.ts в общем classic-script scope.

/**
 * Снимок частичный, пока база не признана полной ни одним достоверным источником
 * (baseComplete из сети/сервера ИЛИ доверенная DOM-база). Предикат ЧИСТЫЙ: порог,
 * fired и enabled кодирует shouldSkipAutoExport (utils/export-emit-pipeline.ts),
 * поэтому consent-тест сравнивает именно его, а не shouldSkipAutoExport.
 */
function aiCmSnapshotPartial(baseComplete: boolean, domBaseTrusted: boolean): boolean {
  return !(baseComplete === true || domBaseTrusted === true);
}

/**
 * S2.2 (ADR-001): единственный маппер снимка → данные бейджа/панели. Поля 1:1,
 * БЕЗ арифметики: tokens/percent/limit посчитаны один раз при фиксации снимка
 * (core/content.ts:670-703) и здесь только переименовываются. null-снимок → null:
 * потребитель обязан НЕ рисовать число (ни 0, ни «0.0 %»), а не подставлять дефолт.
 */
function aiCmWidgetDataFromSnapshot(snap: AiCmContextSnapshot | null): AiCmWidgetData | null {
  if (!snap) return null;
  return {
    percentage: snap.percent,
    tokenEstimate: snap.tokens,
    effectiveLimit: snap.effectiveLimit,
    contextLimit: snap.contextLimit,
    displayLimit: snap.limit,
    windowLimit: (typeof snap.windowLimit === 'number') ? snap.windowLimit : undefined,
    accountLimit: (snap.accountLimit === null || typeof snap.accountLimit === 'number') ? snap.accountLimit : undefined,
    limitPlan: (snap.limitPlan === null || typeof snap.limitPlan === 'string') ? snap.limitPlan : undefined,
    limitWarnings: Array.isArray(snap.limitWarnings) ? snap.limitWarnings : undefined,
    saturated: snap.saturated === true ? true : undefined,
    modelName: snap.modelName,
    attachBreak: snap.attachBreak || null,
    quality: snap.quality,
    readiness: snap.readiness
  };
}

/**
 * S2.2 (ADR-001): патч состояния попапа из того же снимка (те же 7 полей, без
 * пересчёта). null-снимок → {}: нули не подставляются, решение об удалении
 * устаревших ключей aiCmState принимает вызывающий.
 */
function aiCmStatePatchFromSnapshot(snap: AiCmContextSnapshot | null): Partial<AiCmWidgetData> {
  var d = aiCmWidgetDataFromSnapshot(snap);
  if (!d) return {};
  return {
    percentage: d.percentage,
    tokenEstimate: d.tokenEstimate,
    displayLimit: d.displayLimit,
    effectiveLimit: d.effectiveLimit,
    contextLimit: d.contextLimit,
    windowLimit: d.windowLimit,
    accountLimit: d.accountLimit,
    limitPlan: d.limitPlan,
    limitWarnings: d.limitWarnings,
    saturated: d.saturated,
    modelName: d.modelName,
    attachBreak: d.attachBreak
  };
}

/**
 * BIG-02 (2.1.5): детектор остановленной генерации по хвосту текста страницы.
 * Маркеры — подписи платформ после stop: ChatGPT «You stopped», Claude «Вы остановили
 * ответ», DeepSeek/Qwen/Gemini «Остановлено». Смотрим только последние 800 символов:
 * подпись стоит под последним ответом, то есть у нижней границы контента.
 */
function aiCmDetectStopMarker(text: string): boolean {
  if (!text) return false;
  var tail = String(text).slice(-800).toLowerCase();
  var markers = ['you stopped', 'вы остановили', 'ответ остановлен', 'остановлено', 'generation stopped'];
  for (var i = 0; i < markers.length; i++) {
    if (tail.indexOf(markers[i]) !== -1) return true;
  }
  return false;
}

/**
 * Единственная точка фиксации снимка (ADR-001 §7 п.4 / D3 в уточнённой редакции).
 *
 * Три исхода:
 *  1) у кандидата нет convId — снимок неопознанного чата НЕ коммитится (читатель его всё
 *     равно не отдаст: требуется равенство asked === snap.convId); другой convId —
 *     прежний снимок не наследуется, кандидат нового чата публикуется как первый;
 *  2) ОКНО СБОРА (идёт лоадер, GSA-проба, заказан сетевой снимок или у кандидата нет
 *     канонического тела): коммит НЕ принимается — возвращается КОПИЯ prev с пересчитанным
 *     stale по bodyHash. Число в окне стоит, ageMs растёт (читатель выводит его из
 *     capturedAt прежнего снимка). partial=true: в окне сбора файл честно говорит
 *     partialReason=stale либо incomplete;
 *  3) окно закрыто — коммит принимается целиком, stale снимается. Падение процента при
 *     принятом коммите РАЗРЕШЕНО: это D3, а не регресс (монотонности больше нет).
 *
 * Сигнатура сравнения шире лог-сигнатуры [ctx-snap]: site/model/baseComplete входят в неё,
 * иначе объект замирал бы при смене имени модели (класс BUG-02) или baseComplete при том же
 * счётчике (Qwen: src=dom, partial=false, tokens те же).
 */
function aiCmCommitContextSnapshot(
  prev: AiCmContextSnapshot | null,
  next: AiCmContextSnapshot
): AiCmContextSnapshot | null {
  if (!next.convId) return prev;
  if (!prev) return next;
  if (prev.convId !== next.convId) return next;
  var collecting = (typeof aiCmLoaderRunningByConv !== 'undefined' && aiCmLoaderRunningByConv
      && aiCmLoaderRunningByConv[next.convId])
    || (typeof aiCmGsaProbeRunningFor === 'function' && aiCmGsaProbeRunningFor(next.convId) === true)
    || (typeof aiCmNetSnapshotPending === 'function' && aiCmNetSnapshotPending(next.site) === true)
    || !next.bodyHash;
  if (collecting) {
    var held: AiCmContextSnapshot = Object.assign({}, prev);
    held.stale = !!(prev.bodyHash && next.bodyHash && prev.bodyHash !== next.bodyHash);
    held.partial = true;
    // P3 union: причина из снимка не сворачивается в 'incomplete' — конкретика
    // (passive-incomplete:stream/history-cursor/…) остаётся в файле.
    held.partialReason = held.stale
      ? 'stale'
      : ((next.partial && next.partialReason && next.partialReason !== 'stale')
        ? next.partialReason : 'incomplete');
    return held;
  }
  next.stale = false;
  // BUG-H: 'missing-user-text' — значимая причина (ход без вопроса).
  // BIG-02 (2.1.5): 'stopped'/'truncated' — тоже значимые: обрыв ответа должен быть
  // виден в файле, а не нормализоваться в общий 'incomplete'.
  if (next.partial) {
    // 'stale' — только причина окна сбора; принятый снимок её не несёт.
    next.partialReason = (next.partialReason && next.partialReason !== 'stale')
      ? next.partialReason : 'incomplete';
  } else delete next.partialReason;
  var same = prev.convId === next.convId
    && prev.site === next.site
    && prev.model === next.model
    && prev.src === next.src
    && prev.tokens === next.tokens
    && prev.percent === next.percent
    && prev.limit === next.limit
    // 2.2/фаза 5: смена окна/тарифа публикуется даже при том же проценте.
    && (prev.windowLimit || 0) === (next.windowLimit || 0)
    && (prev.accountLimit === undefined ? null : prev.accountLimit) === (next.accountLimit === undefined ? null : next.accountLimit)
    && (prev.limitPlan || '') === (next.limitPlan || '')
    && (prev.saturated === true) === (next.saturated === true)
    && prev.partial === next.partial
    && prev.partialReason === next.partialReason
    && (prev.baseComplete === true) === (next.baseComplete === true)
    && (prev.bodyHash || '') === (next.bodyHash || '');
  return same ? prev : next;
}

/**
 * I6 (ADR-001 §7 п.4): единственный канонический идентификатор чата — одна формула на
 * запись и чтение снимка. Приоритет: convId пайплайна автоэкспорта (у GSA это threadId из
 * DOM, data-session-thread-id), затем id из URL. Пустая строка — чат ещё не опознан.
 */
function aiCmCanonicalConvId(): string {
  var cid = '';
  if (typeof aiCmAutoExportConvId === 'function') cid = aiCmAutoExportConvId() || '';
  if (!cid && typeof getCurrentConvId === 'function') cid = getCurrentConvId() || '';
  return cid || '';
}

/**
 * Читатель снимка: ВСЕГДА копия (потребитель не может испортить источник), ageMs/stale
 * выводятся из capturedAt. Снимок принадлежит ровно одному чату: нет спрошенного convId,
 * нет convId у снимка или они разные — null (обе прежние лазейки сняты, I6).
 */
function aiCmReadContextSnapshot(convId?: string): AiCmContextSnapshot | null {
  var snap = (typeof lastTokensSnapshot !== 'undefined' && lastTokensSnapshot)
    ? lastTokensSnapshot : null;
  if (!snap) return null;
  var asked = typeof convId === 'string' ? convId : '';
  if (!asked || !snap.convId || asked !== snap.convId) return null;
  var copy: AiCmContextSnapshot = Object.assign({}, snap);
  copy.ageMs = (typeof copy.capturedAt === 'number' && copy.capturedAt > 0
    && copy.capturedAt <= Date.now()) ? Date.now() - copy.capturedAt : 0;
  copy.stale = snap.stale === true;
  return copy;
}

// C1: контракты границы SW (types/messages.d.ts). Алиасы, а не import-строка:
// state.ts — classic-скрипт в общем скоупе content-скриптов, top-level import
// превратил бы его в модуль и оторвал от window-глобалов (core/content.ts:266).
type AiCmSwAskRequest = import('../types/messages').AiCmSwAskRequest;
type AiCmSwResponseFor<T extends AiCmSwAskRequest> = import('../types/messages').AiCmSwResponseFor<T>;

/**
 * BIG-02 (2.1.5): stop-маркер в наборе текстов последних сообщений.
 * DeepSeek пишет «Остановлено» над ответом, а не в хвосте body; поэтому
 * aiCmDetectStopMarker(body.innerText) его не видит. Проверяем тексты
 * последних ds-message по одному, без расширения области на весь тред.
 */
function aiCmDetectStopMarkerInTexts(texts: string[]): boolean {
  if (!Array.isArray(texts)) return false;
  for (var i = 0; i < texts.length; i++) {
    if (aiCmDetectStopMarker(String(texts[i] || ''))) return true;
  }
  return false;
}
