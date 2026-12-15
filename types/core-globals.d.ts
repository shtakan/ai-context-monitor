/**
 * Ambient-контракт общего лексического скоупа content-скриптов (шаг 5 Фазы 1).
 *
 * core/*.js (content.js, background.js, page-intercept.js) — классические скрипты
 * манифеста MV3 (content_scripts[0].js); core/*.ts (state, widget, base-handler,
 * hybrid-tail, export-manager) вливаются в тот же бандл. Все они делят ОДИН
 * глобальный лексический скоуп: объявления из этих файлов и utils-глобали
 * (ModelConfig, Tokenizer) видны соседям по имени. TypeScript при allowJs+checkJs
 * компилирует каждый файл изолированно и такие имена не видит (TS2304). Этот файл
 * описывает ШВУ между модулями, не меняя ни байта рантайма:
 *
 *   1. state-переменные из core/state.ts (реестр + UMD-зеркало AiCmState);
 *   2. кросс-модульные функции соседних core-модулей (widget, base-handler, hybrid-tail, export-manager);
 *   3. utils-глобали общего скоупа (ModelConfig, Tokenizer);
 *   4. importScripts — MV3 service worker (core/background.ts).
 *
 * ПРАВИЛО НЕДУБЛИРОВАНИЯ: имена, объявленные В САМОМ файле-владельце (self-declared,
 * например aiCmAdapterBaseCount/aiCmAdapterBaseSeen в content.js или countTokensPending
 * в state.ts/background.js), здесь НЕ декларируются — TS видит их объявления напрямую.
 * ИСКЛЮЧЕНИЕ — core/content.js после ESM-пилота (Ph2, шаг 3): файл начинается со
 * статического import'а, поэтому TS считает его модулем и его top-level объявления
 * больше не попадают в общий скоуп; для соседей они объявлены в секции ниже.
 * Только кросс-файловые чтения. Интерсепторы (gemini/deepseek/claude/google-search/
 * perplexity/qwen-intercept.js) НЕ типизируются — Фаза 3.
 */

// --- core/content.js: ESM-пилот (Roadmap Ph2, шаг 3) ---------------------------
// core/content.js импортирует utils/platform.js, поэтому TypeScript компилирует его как
// модуль: top-level function/var перестают быть глобалами общего скоупа, и
// core/widget.ts, core/base-handler.ts, core/export-manager.ts получают TS2304.
// Рантайм не меняется: build.mjs втягивает платформу в тот же бандл esbuild, и в
// content.js всё по-прежнему живёт в одной области видимости (это же пиннит
// tests/build-integrity.test.js). Объявления ниже — шов для соседей по бандлу.

/** Валиден ли контекст расширения (chrome.runtime.id); false в осиротевшем документе. */
declare function isExtensionValid(): boolean;

/** Google Search AI: документ действительно является чат-страницей (threadId/чат-контейнер). */
declare function aiCmGsaChatPageMarker(): boolean;

/** Число сообщений разговора convId в архиве (0, если записи нет). */
declare function aiCmArchiveCountFor(convId: string): number;

/** Отправлен ли в SW маркер готовности контента для текущего документа. */
declare var aiCmContentReadySent: boolean;

/** Таймер отложенного EMIT после сетевого события (null — таймера нет). */
declare var aiCmRequestEmitTimer: any;

/** Сброс признака полноты сети AI Studio (вызов из resetConversationState). */
declare function aiCmNetReadyAistudioReset(): boolean;

/** Доводка инициализации/пересчёт после сетевого снимка AI Studio (content.ts). */
declare function aiCmAfterAistudioNetKick(): void;

/** Запись сетевого снимка AI Studio в общую базу метрики (content.ts). */
declare function aiCmApplyAistudioNetBase(): void;

/** Сброс кэша предыдущего разговора AI Studio при смене чата. */
declare function aiCmAistudioHistoryCacheClear(): boolean;

// --- Service Worker (MV3) ----------------------------------------------------

/** MV3 service worker: доступен в core/background.ts для подключения перехватчиков. */
declare function importScripts(...urls: string[]): void;

// --- utils-глобали общего скоупа ----------------------------------------------
// utils/model-config.js (строка 6) и utils/tokenizer.ts (строка 13) объявляют
// const в общем скоупе; module.exports — только для Node-ветки тестов.

/** utils/model-config.js: реестр моделей (computeDisplayLimit, resolveModelId, getModel и др.). */
declare const ModelConfig: {
  computeDisplayLimit(modelId: string, pct?: number | null): number;
  resolvePopupModelId(raw: unknown): string | null;
  resolveLimitPct(raw: unknown): number | null;
  resolveModelId(raw: unknown): string | null;
  getModel(modelId: string): { name?: string; [k: string]: unknown } | null;
  getFamilyDefaultModelId(family: string, variant?: string): string | null;
  getDefaultModel(siteName: string): string | null;
  getContextLimit(modelId: string): number;
  getEffectiveLimit(modelId: string): number;
  getGeminiApiModelId(modelId: string | null | undefined): string;
};

// Ph2, шаг tokenizer.js: utils/tokenizer.ts переведён на ES-модуль (UMD-хвост снят),
// отдельного classic-скрипта в манифесте больше нет — глобального Tokenizer в рантайме
// не существует. Его единственный потребитель core/content.js получает объект статическим
// import'ом, поэтому глобальное объявление здесь снято: типы и рантайм совпадают.

/**
 * utils/export-text-builders.js: публичное API сборщиков экспорта (default-экспорт Api).
 * В бандле это ESM-биндинг, который втягивает core/content.js; core/export-manager.js и
 * adapters/qwen-adapter.js склеены в тот же модуль (import хойстится), поэтому второго
 * import'а в них нет — объявление закрывает их типы. В срезах-песочницах биндинга нет:
 * потребители резолвят его через typeof-гард.
 */
declare const AiCmExportBuilders: import('./export').ExportBuildersApi;

/**
 * utils/export-emit-pipeline.ts (Ph2: ESM) — публичный API пайплайна экспорта.
 * В бандле это ESM-биндинг, который втягивает core/content.js; core/export-manager.js,
 * core/base-handler.js и core/widget.ts склеены в тот же модуль (import хойстится),
 * поэтому второго import'а в них нет — объявление закрывает их типы. В срезах-песочницах
 * биндинга нет: потребители резолвят его через typeof-гард.
 */
declare const AiCmExportEmitPipeline: import('./export').ExportPipelineApi;

// --- core/hybrid-tail.ts: кросс-модульные функции ----------------------------
// hybrid-tail.ts начинается с top-level import'а (utils/gemini-dom-parser.ts), поэтому TS
// считает его модулем: top-level имена не попадают в общий скоуп конкатенации, и для
// соседей (content.js, export-manager.ts) они объявлены здесь.

/** Нормализация строки для сравнения скелетов (lowercase + сжатие разделителей). */
declare function normalize(s: string): string;

/** Снятие markdown-разметки (ссылки, код). */
declare function stripMd(s: string): string;

/**
 * hybrid-tail.ts: имена вложений базы из секций `[FILE: …]` / `[IMAGE: …]`.
 * Из имени снимаются размер и хвостовая скобка («report.pdf (1.2 МБ)» → «report.pdf»),
 * дубли не повторяются. Нужны, чтобы карточка файла в ленте снималась как хром
 * по имени вложения базы (BUG-C-2).
 */
declare function aiCmAttachmentNames(text: string): string[];

/**
 * hybrid-tail.ts: скелет текста для сверки базы и DOM — normalize(stripMd(stripChrome(stripAttach(x)))).
 * Вложения ([FILE:]/[IMAGE:]) снимаются с базы, UI-хром ленты — с DOM, поэтому скелет хода
 * совпадает в обеих формах (BUG-C); им же строится кэш baseSkelSet в content.js.
 * `names` — имена вложений базы (aiCmAttachmentNames): по ним снимается ещё и карточка
 * файла в ленте («report.pdf 1.2 MB»), иначе ход ленты не совпал бы со скелетом базы (BUG-C-2).
 */
declare function aiCmTailSkel(text: string, names?: string[]): string;

/** hybrid-tail.ts: поиск узлов сообщений в DOM. */
declare function findMessageNodes(): { nodes: Element[]; sel: string };

/** hybrid-tail.ts: эффективный полный текст диалога (база + DOM-хвост). */
declare function getEffectiveText(): string;

/** hybrid-tail.ts: эффективное число сообщений (база + DOM-хвост). */
declare function getEffectiveCount(fallbackCount: number): number;

/** hybrid-tail.ts: сообщения, из которых строится ровно getEffectiveText(); null — канонического тела нет. */
declare function getEffectiveMessages(): AiCmExportMessage[] | null;

// --- Швы между core-модулями: остальные кросс-файловые имена ------------------

// hybrid-tail.ts (используется content.js/export-manager.ts)
declare function nodeIsBase(node: Element, skel: string): boolean;
declare function shouldUseGeminiDomParser(): boolean;
declare function computeTailFromDom(): { text: string; count: number; bounded: boolean; sel: string; messages: AiCmExportMessage[]; diag: unknown };
declare function aiCmTailMetricBase(fallback: string): string;

// core/content.js (используется widget.ts/export-manager.ts/base-handler.ts)
declare function aiCmResyncMetricsAfterFlush(cid: string, reason?: string): boolean;

declare function aiCmI18nMessage(key: string, fallback: string, substitutions?: unknown[]): string;
declare function aiCmEstimateTokensTilde(text: string, attachTokens?: number): number;
declare function aiCmMetricServerTokens(svc: string | null, text: string): number;
declare function aiCmSourceInfo(): { kind: string; label: string } | null;
declare function aiCmUpdateSourceIndicator(): void;
declare function aiCmDomTextSig(): string;
declare function aiCmSiteConvFired(): boolean;
declare function requestExactTokens(fullText: string, modelId: string | null): void;
declare const Tokenizer: typeof import('../utils/tokenizer').Tokenizer;
declare function aiCmIsFirefox(): boolean;
declare function aiCmSwByokHasKey(): Promise<boolean>;
declare function aiCmByokFlag(hasKey: boolean): string;
declare function processAndSend(): void;
declare function sendThresholdPct(pct: number): void;
declare function handleAiCmDiag(sendResponse: (response?: unknown) => void): boolean;
declare function applyDebugLogs(v: unknown): void;
declare function aiCmDispatchContentReady(): void;
declare function getCurrentConvId(): string | null;
// S4/I6: канонический id чата для снимка метрики — ОДНА формула на запись и чтение
// (core/state.ts: aiCmCanonicalConvId = aiCmAutoExportConvId() || getCurrentConvId() || '').
declare function aiCmCanonicalConvId(): string;
declare function aiCmAssignAdapterByHost(): BaseAdapter | null;
declare function resolveCurrentModel(): string;
declare function startObserving(): void;
// 2.4 Stage 9: host-объект ручного экспорта живёт в core/content-manual-export.ts.
declare function aiCmManualExportHost(sendResponse: (response?: unknown) => void): Record<string, any>;
// 2.4 Stage 3–5: чистые policy-модули — classic-скрипты манифеста, не входят в
// tsconfig include. tsc видит только вызовы из content.ts/content-autoexport.ts,
// поэтому объявляем их ambient-формами (поведение не меняется).
declare function resolveAutoExportSchedulePolicy(input: {
  enabled: boolean;
  percentage: number;
}): { schedule: boolean };
declare function resolveSnapshotPolicy(input: unknown): any;
declare function resolveBadgePolicy(input: unknown): { draw: boolean; reason: string };
declare function resolveThresholdPolicy(input: unknown): { send: boolean };
// BUG-26: отпечаток DOM адаптера и удержание прохода qwen после SPA-смены чата.
declare function aiCmMessagesFingerprint(messages: Array<{ role?: string; text?: string }> | null | undefined): string;
declare function resolveQwenDomSettle(input: {
  site: string;
  baseSeen: boolean;
  staleFingerprint: string;
  currentFingerprint: string;
  holdSince?: number;
  now?: number;
  maxHoldMs?: number;
}): boolean;
declare function aiCmHandleManualExport(
  sendResponse: (response?: unknown) => void,
  host: Record<string, any>
): void;
declare function geminiParserVersion(): string;
declare function getAccountIndex(): string;
declare function geminiTapeKey(convId: string): string;
declare function aiCmIsWidgetNode(node: Node | null): boolean;
declare function aiCmH23Site(): boolean;
declare function aiCmLoadArchiveTier(convId: string, reason: string): void;
// BUG-25 follow-up: журнал live-tail Qwen (core/content-archive.ts).
declare function aiCmLiveTailRestore(): void;
// 2.4.1 (P2): provider input Qwen — последний usage.input_tokens на разговор
// (core/content-archive.ts: chrome.storage.local, TTL 24 ч).
declare function aiCmProviderUsageSave(convId: string, inputTokens: number): void;
declare function aiCmProviderUsageRestore(): void;
// 2.4.1 (P2): перерисовка тултипа после асинхронного restore (core/widget.ts).
declare function aiCmWidgetRedraw(): void;
// 2.4.1 (P2, вариант A): отмена отложенного счёта архива при смене чата (core/content.ts).
declare function aiCmQwenArchiveCancel(): void;
declare function logTextProbe(label: string, text: string): void;
declare function aiCmBadgeHoldActive(): boolean;
declare function aiCmDomThreadId(): string | null;
declare function aiCmDiagLine(marker: string, data?: unknown): boolean;
declare function aiCmDiagDocKind(): string;
declare function aiCmDiagStack(depth?: number): string;
declare function aiCmDiagOn(): boolean;
declare function aiCmQwenInitDiag(marker: string, data?: unknown): void;
declare function aiCmQwenInitErrText(e: unknown): string;
// P2-1: Qwen-runtime (core/content-qwen.ts) читает/пишет адаптерную базу теми же
// именами, что processAndSend в core/content.ts (общий classic-скоуп бандла).
declare var aiCmAdapterBaseCount: number;
declare function aiCmAdapterBaseSeen(): boolean;
declare function aiCmQwenExportBaseTrusted(): boolean;
declare function aiCmAutoExportTrustedBase(): boolean;
declare function aiCmAutoExportTrustedBaseDiag(...args: unknown[]): void;
declare function aiCmExportDedupeInfoAuto(
  sourceMessages: unknown,
  outputMessages: unknown
): { input: number; output: number; removedUsers: number; foldedAssistants: number } | undefined;
declare function aiCmV2AistudioExportSource(): Array<{ role?: string; text?: string; reasoning?: string }> | null;
declare function aiCmExportProjectFileMessages(
  msgs: unknown,
  hooks: unknown
): { messages: any[]; mode: '' | 'projected' };
declare function aiCmExportNativeChain(
  input: unknown
): { messages: Array<{ role: string; text: string }>; partial?: boolean; partialReason?: string } | null;
declare function aiCmProcessTapeRestore(): void;
declare function aiCmPublishAfterMetric(host: Record<string, unknown>): void;
declare function aiCmProcessPrelude(): unknown[] | null;
declare function aiCmLogMetricSource(host: Record<string, unknown>): void;
// Runtime-константы/хелперы, объявленные в core/content.ts (module scope) и
// доступные модулям Stage 8/9 через общий лексический скоуп контент-бандла.
declare var AI_ARCHIVE_PREFIX: string;
declare var AI_CONV_SOURCE_PREFIX: string;
declare var aiCmQwenSpaResetAt: number;
declare function aiCmHistoryConvId(): string;
declare function tryInit(): void;
/** GeminiTapeStore живёт в core/content.ts; Stage 8 использует только этот контракт. */
declare var GeminiTapeStore: {
  load(convId: string): Promise<any>;
  save(convId: string, turns: any[], meta?: Record<string, unknown>): void;
  remove(convId: string): Promise<void>;
  cleanup(): void;
  _touchIndex?(convId: string): Promise<void>;
};
declare function aiCmExportPartialView(
  source: unknown
): { partial?: true; partialReason?: 'incomplete' | 'stale' | 'shrank' | 'missing-user-text' | 'stopped' | 'truncated' | 'history-not-finalized' };
declare function aiCmLoadProactiveFlag(): void;
declare function debugLog(level: string, ...args: unknown[]): void;
// utils/storage.ts: запись в chrome.storage.local с проверкой lastError.
// Контент-бандл получает ESM-биндинг через import в core/content.ts; остальные
// его модули видят его в общем лексическом скоупе (прецедент debugLog выше).
declare function aiCmStorageSet(
  items: Record<string, unknown>,
  cb?: (errorText: string | null) => void
): boolean;

// Ph2 (R1): utils/debug.ts переведён на ESM, поэтому его объявления больше не попадают
// в глобальную область вывода tsc автоматически. Но в MAIN-мире классический артефакт
// dist/utils/debug.js по-прежнему публикует эти функции глобально (см. writeDebugClassic
// в build.mjs), поэтому глобальный контракт объявляется здесь явно.
declare function swallow(error: unknown, tag: string): void;
declare function swallowSoft(error: unknown, tag: string): void;
declare function aiCmDiagWarn(tag: string, message: string, detail?: unknown): void;
/**
 * Гейтированная печать для MAIN-перехватчиков: как console.log, но только при
 * aiCmDebug/«Подробных логах» (utils/debug.ts). В песочницах тестов функции нет —
 * каждый файл держит локальный фолбэк на console.log.
 */
declare function aiCmPageLog(...args: unknown[]): void;
/** utils/debug.ts: короткий превью-заголовок тела (MAIN-мир). */
declare function aiCmDiagHead(v: unknown, n?: number): string;
declare function aiCmDiagDownload(trigger: string, content: unknown, fileName: string, extra?: unknown): boolean;
declare function aiCmDiagDownloadBlocked(trigger: string, content: unknown, fileName: string, reason: string, extra?: unknown): boolean;
declare function __aiCmSetDebugLogs(v: unknown): void;
declare function __aiCmGetLogRing(): string[];

// Window-поля: трассировка/UMD-глобали (прецедент types/globals.d.ts — any до Фазы 3).
// Файл — НЕ module (нет import/export), поэтому interface Window объявляется напрямую
// (без declare global) — глобальное слияние интерфейсов, как в globals.d.ts:46.
interface Window {
  /** O-22: счётчик трассировки RESET/DRAW. */
  __aiCmTraceSeq?: number;
  /** v81 Step1: событие ai-cm-full-history дошло до content.js. */
  __aiCmEmitChannelSeen?: boolean;
  /** №6: контракт fullHistory проверен на первом реальном снимке. */
  __aiCmFullHistoryContractChecked?: boolean;
  /** Отклонённый снимок fullHistory: предупреждение один раз за сессию. */
  __aiCmFullHistoryRejected?: boolean;
  /** page-intercept.js: гвард повторной установки IIFE. */
  __aiCmInterceptInstalled?: boolean;
  /** perplexity-intercept.ts: гвард повторной установки IIFE. */
  __aiCmPerplexityInterceptInstalled?: boolean;
  /** claude-intercept.ts: гвард повторной установки IIFE. */
  __aiCmClaudeInterceptInstalled?: boolean;
  /** claude-intercept.ts: гвард одноразовой регистрации paste-message listener. */
  __aiCmPasteMsgListenerInstalled?: boolean;
  /** qwen-intercept.ts: гвард повторной установки IIFE. */
  __aiCmQwenInterceptInstalled?: boolean;
  /** qwen-intercept.ts: отладочный мост (isQwenCompletions/isQwenHistory/…). */
  __aiCmQwenBridge?: any;
  /** google-search-intercept.ts: гвард повторной установки IIFE. */
  __aiCmGoogleSearchInterceptInstalled?: boolean;
  /** UMD-зеркала модулей (инструменты/отладка/тесты); типизация — Фаза 3. */
  AiCmState?: any;
  AiCmWidget?: any;
  AiCmBaseHandler?: any;
  AiCmHybridTail?: any;
  AiCmExportManager?: any;
  /** core/gemini/gemini-diag-dump.ts: UMD-зеркало дампа диагностики (MAIN-мир). */
  AiCmGeminiDiagDump?: any;
  /** core/gemini/gemini-parse.ts: парсеры кадров batchexecute (MAIN-мир). */
  AiCmGeminiParse?: any;
  /** core/gemini/gemini-rpc.ts: RPC-слой Gemini (MAIN-мир). */
  AiCmGeminiRpc?: any;
  /** WIZ_global_data страницы Gemini: at/bl/f.sid (MAIN-мир). */
  WIZ_global_data?: any;
  /** core/gemini/gemini-payload.ts: слой предикатов/сбора payload Gemini (MAIN-мир). */
  AiCmGeminiPayload?: any;
  /** core/qwen/pagination.ts: курсорная пагинация Qwen (MAIN-мир). */
  AiCmQwenPagination?: any;
  /** core/aistudio/intercept.ts: API MAIN-перехватчика AI Studio (_handlers/reset/stats). */
  AiCmAistudioIntercept?: any;
  /** core/aistudio/files.ts: модуль вложений AI Studio (__bind/afSectionsFor/afSetToken). */
  AiCmAistudioFiles?: any;
}

// Интерсепторы и парсеры — Фаза 3 (ambient any по прецеденту types/globals.d.ts).
// Адаптеры (GoogleSearchAdapter, QwenAdapter, …) здесь больше НЕ объявляются: шаг 2
// миграции TypeScript перевёл adapters/*.js в adapters/*.ts, и классы теперь реальные
// глобальные объявления скриптовой области — ambient-зеркало давало TS2451.
declare const GeminiDomParser: any;
declare const GeminiInterceptLogic: any;
