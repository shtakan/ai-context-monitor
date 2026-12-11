// =============================================================================
// core/export-manager.js — v2.0 (этап 1/3): декомпозиция core/content.js.
// ЭКСПОРТ (источники текста, порог и латчи автоэкспорта, ручная и авто-выгрузка).
//
// Кластер экспорта: единая точка источников сообщений и санация текста, база для
// экспорта (архив/лента/живые), per-site порог, кросс-табовый латч already-fired,
// отложенная запись aiCmHistory, trim-детект, пороговый и base-complete триггеры,
// само скачивание файла. Гейты и порядок триггеров перенесены байтово.
// Топ-левел слушатели ai-cm-gsa-probe-state и ai-cm-loader-state переехали вместе
// со своим кластером; регистрируются по-прежнему один раз на страницу (document_idle).
//
// Порядок подключения (manifest.json, content_scripts[0].js):
//   utils/* → adapters/* → core/state.js → core/widget.js → core/base-handler.js
//   → core/hybrid-tail.js → core/export-manager.js → core/content.js
// Перенос БЕЗ изменения логики: тела функций, сигнатуры, имена и строковые
// литералы байтово прежние (декомпозиция, а не переписывание).
// =============================================================================

// chrome.storage в MV3 отдаёт промис, только если колбэк не передан; в типах
// колбэк-ветка возвращает void, поэтому форму результата проверяем утиной
// типизацией — тот же паттерн, что aiCmIsThenable в options/options.js.
function aiCmIsThenable(value: unknown): value is PromiseLike<AiCmStorageData | null> {
  return !!value && typeof (value as { then?: unknown }).then === 'function';
}

// v31: страховочная чистка перед записью экспорта истории.
// Единая санация вынесена в utils/gemini-batchexecute-parser.ts (sanitizeGeminiText):
//   strip /$AXzLiR[A-Za-z0-9+\/=\s]+/g, точную строку "File attachment was not previously
//   registered" и /\[cite:\s*\d+\]/g. Здесь — делегирование к парсеру с локальным фолбэком
//   на случай, если парсер ещё не загрузился.
function sanitizeGeminiText(s: string): string {
  if (typeof window !== 'undefined' && window.GeminiBatchexecuteParser && window.GeminiBatchexecuteParser.sanitizeGeminiText) {
    return window.GeminiBatchexecuteParser.sanitizeGeminiText(s);
  }
  if (typeof s !== 'string') return s;
  return s
    .replace(/\$AXzLiR[A-Za-z0-9+\/=\s]+/g, ' ')
    .replace(/File attachment was not previously registered/g, '')
    .replace(/\[cite:\s*\d+\]/g, '');
}
// ===== O-20: санация инъекций сторонних расширений на выходе экспорта =====
// DeepSeek++ (соседнее расширение) дописывает в user-промпт memory-преамбулу и тул-схему,
// а видимый пользователю текст оборачивает парой маркеров видимого промпта
// (deepseek-pp-visible-user-prompt:start / :end — точные строки в utils/export-emit-pipeline.ts).
// Серверная история отдаёт эти инъекции в локальный снимок, и они уезжали в файл экспорта.
// Санация ставится в ОДНОЙ точке — на выходе aiCmCollectExportSource(): отсюда сообщения
// берут ВСЕ четыре формата (md/json/txt из options/автоэкспорта + print-pdf) и запись
// aiCmHistory. Ветки базы (lastBaseTexts/baseText/aiCmBasePrepared), serverTokens, turnsMap,
// бейдж и поля tokens/percent/limit НЕ тронуты — серверная правда контекста не пересчитывается.
// Чистые функции санации — utils/export-emit-pipeline.ts (sanitizeEmitMessages).
var aiCmSanitizeSkipLogged: Record<string, number> = {};
// ===== O-7: тумблер «Включать reasoning и инъекции DeepSeek++ в экспорт» =====
// aiCmIncludeHiddenInExport (chrome.storage.local, default ВЫКЛ). Решение владельца
// (P1=a, P2=OFF): OFF = в файл идут ТОЛЬКО вопросы и ответы — секции [REASONING]…[ANSWER]…
// сетевого пути DeepSeek урезаются до части [ANSWER] (чистая функция пайплайна
// stripReasoningSections), санация O-20 активна, hidden-поля захвата снимаются. ON = сырой
// режим: текст как есть (секции на месте), hidden-reasoning отдельным блоком с пометкой,
// инъекции DeepSeek++ как есть. БАЗА (lastBaseTexts/baseText/turnsMap) и метрики, пороги,
// бейдж и латчи от положения тумблера НЕ зависят: секции остаются в базе, hidden живёт
// отдельным полем захвата, урезание — только на выходе экспорта. Значение грузит
// loadExportHiddenSetting().
var aiCmIncludeHiddenInExport: boolean = false;
function aiCmSanitizeDebugOn(): boolean {
  // Тот же флаг, что у диагностики DeepSeek (core/deepseek/deepseek-intercept.js, SECTION 13).
  try { return sessionStorage.getItem('aiCmDebug') === '1'; } catch (e) { return false; }
}
// Одна строка на ПРИЧИНУ пропуска за страницу: санация вызывается на каждый снимок/запись
// истории, без антиспама лог повторялся бы на каждом ходе.
function aiCmLogSanitizeSkip(reasons: string[] | null | undefined): void {
  if (!reasons || !reasons.length) return;
  if (!aiCmSanitizeDebugOn()) return;
  for (var i = 0; i < reasons.length; i++) {
    var r = String(reasons[i] || '');
    if (!r || aiCmSanitizeSkipLogged[r] === 1) continue;
    aiCmSanitizeSkipLogged[r] = 1;
    try { console.log('[AI CM][sanitize] skip reason=' + r); } catch (eL) { }
  }
}
// O-40 (ДИАГНОСТИКА — только ИЗМЕРЕНИЕ, поведение и байты не меняются): точка входа
// санации экспорта печатает под гейтом aiCmDebug РОВНО то, что выбрано — значение тумблера
// aiCmIncludeHiddenInExport (D-O41: ЭФФЕКТИВНОЕ — авто-ON при reasoning в источнике виден
// как hidden=on), ветку (includeHiddenExportBlocks | sanitizeEmitMessages | no-pipeline) и
// число сообщений на входе/выходе. Строка уходит каноническим хелпером utils/debug.ts:aiCmDiagLine
// (собственного вывода в консоль и собственного формата здесь нет); хелпера нет
// (Node/срез-песочницы тестов) или гейт выключен → ни одной строки. Читаются только уже
// посчитанные значения; сам вызов в точке входа защищён typeof-гардом, поэтому песочницы
// без этого хелпера видят прежнее поведение.
function aiCmEmitEntryDiag(branch: string, inMsgs: unknown, outMsgs: unknown, effectiveOn?: boolean): boolean {
  try {
    if (typeof aiCmDiagLine !== 'function') return false;
    // D-O41: hidden — ЭФФЕКТИВНОЕ значение тумблера (авто-ON при reasoning в источнике виден
    // в логе как hidden=on). Не передан (прежние вызовы) → ровно пользовательское значение:
    // байты строки и её смысл для OFF-путей не меняются.
    var hiddenOn = (effectiveOn === undefined)
      ? (aiCmIncludeHiddenInExport === true)
      : (effectiveOn === true);
    return aiCmDiagLine('o40-emit-entry', {
      hidden: hiddenOn ? 'on' : 'off',
      branch: branch,
      msgsIn: Array.isArray(inMsgs) ? inMsgs.length : 0,
      msgsOut: Array.isArray(outMsgs) ? outMsgs.length : 0
    }) !== false;
  } catch (eDiagEntry) { return false; }
}
// ===== D-O41 (UX): АВТО-ON ТУМБЛЕРА ПРИ НАЛИЧИИ REASONING В ИСТОЧНИКЕ =====
// ЕДИНСТВЕННАЯ точка чтения тумблера для выбора ветки экспорта. Правило владельца (D-O41 с
// пересмотром 2026-09-25):
//   effectiveToggle = (userToggle === OFF && sourceHasReasoning === true
//                      && site !== 'qwen' && site !== 'deepseek') ? ON : userToggle
// (чистая функция пайплайна effectiveReasoningToggle; признак reasoning в источнике —
// hasReasoningInSource: непустое поле reasoning ИЛИ секция [REASONING] в тексте).
// ПЕРЕСМОТР: у Qwen/DeepSeek секции [REASONING] лежат в САМОМ источнике сетевого пути, поэтому
// авто-ON срабатывал бы на каждом их чате и явный OFF был бы недостижим. Для этих двух сервисов
// OFF снова значит force-exclude (прежний OFF-путь O-7), ON — include как прежде; сайт передаётся
// третьим аргументом из currentAdapter.siteName. Для остальных сервисов — авто-ON как в D-O41.
// OFF без reasoning в источнике работает как force-exclude у ВСЕХ сервисов: прежний OFF-путь O-7
// (S1–S5, O-20, O-40, O-42) — ни одного нового байта. Пайплайна нет (отладочный контекст,
// срез-песочницы) → ровно пользовательское значение: поведение прежнее 1:1, ни одной новой
// ветки не исполняется. Функция только читает: массивы/сообщения не меняются.
function aiCmHiddenExportEffectiveOn(messages: AiCmExportMessage[]): boolean {
  var userOn = (typeof aiCmIncludeHiddenInExport !== 'undefined') && aiCmIncludeHiddenInExport === true;
  try {
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    if (!P || typeof P.hasReasoningInSource !== 'function' ||
      typeof P.effectiveReasoningToggle !== 'function') return userOn;
    // Сайт — из текущего адаптера (та же точка правды, что у остальных site-гейтов этого модуля);
    // адаптера нет (срез-песочницы) → пустая строка → правило остальных сервисов (авто-ON).
    var site = (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName)
      ? currentAdapter.siteName : '';
    return P.effectiveReasoningToggle(userOn, P.hasReasoningInSource(messages) === true, site) === true;
  } catch (eEffective) { return userOn; }
}
// Санация массива сообщений экспорта: role=user с ровно одной парой маркеров → видимый
// текст; role=assistant и тексты без ровно одной пары — байтово прежние. Пайплайн не
// загружен (отладочный контекст) → массив отдаётся как есть, поведение прежнее.
// O-7: это ЕДИНАЯ точка выбора OFF/ON для экспорта (как у O-20 — выход всех четырёх
// форматов md/json/txt + print-pdf и записи aiCmHistory):
//   тумблер OFF (default) → вопросы и ответы: секции [REASONING]…[ANSWER]… урезаются до
//                           части [ANSWER], санация O-20 активна, hidden снят (OFF-путь);
//   тумблер ON            → сырой режим: текст как есть, hidden-reasoning отдельным блоком,
//                           инъекции как есть (O-20 обойдена).
// D-O41 (UX, 2026-09-24; пересмотр 2026-09-25): «OFF» здесь — ЭФФЕКТИВНОЕ значение
// (aiCmHiddenExportEffectiveOn): OFF пользователя при наличии reasoning в источнике = авто-ON
// (сырой режим) у Gemini/Perplexity/ChatGPT/Claude/GSA, но у Qwen/DeepSeek OFF остаётся
// force-exclude; OFF без reasoning = прежний OFF-путь у всех. Выбор ветки по-прежнему ОДИН,
// санация не переписана.
function aiCmSanitizeEmitUserTexts(messages: AiCmExportMessage[]): AiCmExportMessage[] {
  try {
    const P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    if (!P || typeof P.sanitizeEmitMessages !== 'function') {
      // O-40 (диагностика): пайплайна нет — ветка no-pipeline, массив не тронут.
      if (typeof aiCmEmitEntryDiag === 'function') aiCmEmitEntryDiag('no-pipeline', messages, messages);
      return messages;
    }
    // D-O41: эффективное значение тумблера читает ЕДИНАЯ точка aiCmHiddenExportEffectiveOn
    // (пользовательское значение + наличие reasoning в источнике, см. блок выше). Хелпера нет
    // (срез-песочница) → ровно пользовательское значение: поведение прежнее 1:1.
    var hiddenExportEffective = (typeof aiCmHiddenExportEffectiveOn === 'function')
      ? aiCmHiddenExportEffectiveOn(messages)
      : (aiCmIncludeHiddenInExport === true);
    // Сырой режим — ОДНО тело на оба входа (пользовательский ON и авто-ON по D-O41): локальная
    // функция, чтобы ветки не разъехались; диагностика идёт тем же каноном с ЭФФЕКТИВНЫМ значением.
    var hiddenRawExport = function () {
      var onMsgs = (typeof P.includeHiddenExportBlocks === 'function')
        ? P.includeHiddenExportBlocks(messages)
        : messages;
      // O-40 (диагностика): ON-ветка (сырой режим — O-40 и O-20 обойдены).
      if (typeof aiCmEmitEntryDiag === 'function') aiCmEmitEntryDiag('includeHiddenExportBlocks', messages, onMsgs, hiddenExportEffective);
      return onMsgs;
    };
    if (aiCmIncludeHiddenInExport === true) {
      return hiddenRawExport();
    }
    // D-O41 (UX): OFF пользователя при наличии reasoning в источнике ИГНОРИРУЕТСЯ — источник
    // уходит в сырой режим (авто-ON). Расположение важно: проверка стоит ДО OFF-пути, поэтому
    // OFF-зачистка S1–S5 (O-7, ниже) исполняется РОВНО при эффективном OFF без reasoning.
    if (hiddenExportEffective) {
      return hiddenRawExport();
    }
    var res = P.sanitizeEmitMessages(messages);
    aiCmLogSanitizeSkip(res && res.skipped);
    // O-40 (диагностика): OFF-ветка — санация O-40/O-20 в пайплайне; числа до/после.
    if (typeof aiCmEmitEntryDiag === 'function') aiCmEmitEntryDiag('sanitizeEmitMessages', messages, res && res.messages);
    return (res && Array.isArray(res.messages)) ? res.messages : messages;
  } catch (e) { return messages; }
}
// Qwen: вложение в тексте хода — секция «\n\n[FILE: имя]\n<текст документа>».
// Токены документа обязаны считаться (контекст), но в экспорт тело документа не
// кладём: пользователь может вернуться в чат и открыть/скачать файл. Поэтому на
// ВЫХОДЕ экспорта (после санации O-7/O-40) тело заменяется меткой. Метрики и
// baseText не затрагиваются: они читают detail.text/lastBaseTexts до этой точки.
// Метки с уже готовой причиной («— текст не получен», «— mime, size») не трогаем.
function aiCmStripQwenAttachmentBodies(messages: AiCmExportMessage[]): AiCmExportMessage[] {
  if (!Array.isArray(messages)) return messages;
  var sectionRe = /(^|\n\n)\[FILE: ((?:(?! — )[^\]\n])+)\]\n([\s\S]*?)(?=\n\n\[FILE: |$)/g;
  for (var i = 0; i < messages.length; i++) {
    var m = messages[i];
    if (!m || typeof m.text !== 'string' || m.text.indexOf('[FILE: ') === -1) continue;
    var next = m.text.replace(sectionRe, function (all, lead, name, body) {
      if (!body) return all;
      return lead + '[FILE: ' + name + ' — вложение; текст не включён в экспорт]';
    });
    if (next !== m.text) m.text = next;
  }
  return messages;
}
// Единая точка выхода экспорта: санация O-7/O-40 + Qwen-проекция вложений.
// typeof-гард — для срез-песочниц, где helper вырезан: поведение прежнее 1:1.
function aiCmFinalizeExportMessages(messages: AiCmExportMessage[]): AiCmExportMessage[] {
  var sanitized = (typeof aiCmSanitizeEmitUserTexts === 'function')
    ? aiCmSanitizeEmitUserTexts(messages) : messages;
  try {
    if (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName === 'qwen') {
      return aiCmStripQwenAttachmentBodies(sanitized);
    }
  } catch (eQwenBody) {
    if (typeof swallowSoft === 'function') swallowSoft(eQwenBody, 'export:qwen-attachment-bodies');
  }
  return sanitized;
}
// v81: единая точка источников сообщений для экспорта — приоритет:
// detail.messages (последний EMIT) → lastBaseTexts с ролями → currentAdapter.extractMessages()
// (нормализация к {role,text}) → фолбэк чередования ролей. Используется в
// buildHistoryMessages(), aiCmWriteCurrentHistory() и doAutoExportDownload().
// v12 (O-18, фаза 2): чаты, для которых сетевой дозапрос истории уже выполняется, —
// защита от параллельных триггеров автоэкспорта (повторный вход после дозапроса).
var aiCmNetSyncInFlight: Record<string, number> = {};
// ===== O-37 (C): REASONING СЕРВИСА БЕЗ СЕТИ — В РЕНДЕР ЭКСПОРТА =====
// Живой факт (21:59, chat=4cf29053): стрим дал размышление (qwen-stream-end reasoningFrames=2
// reasoningLen=214, usage reasoning=68, строка reasoning в попапе есть), а в txt/md секции
// [REASONING] нет (ASSISTANT-блок = bare-ответ 277 знаков). Корень (инспекция):
//   (1) сетевая ветка ниже собирает сообщения заново как {role,text} — поле reasoning сетевого
//       снимка (detail.messages[].reasoning) теряется, а размышление остаётся только СЕКЦИЯМИ
//       В ТЕКСТЕ хода ([REASONING]…[ANSWER]…, composeTurnText перехватчика);
//   (2) OFF-путь O-7 (sanitizeEmitMessages → stripReasoningSections) урезает секции до [ANSWER]
//       на выходе экспорта — то есть ДО рендера;
//   (3) рендер маркерного пути читает поле reasoning, а DOM-адаптер сервиса без сети кладёт
//       размышление в СЛУЖЕБНОЕ ПОЛЕ ЗАХВАТА (O-35) — «поле, которое сообщение не заполняет».
// Правило (узкое, ровно для сервиса, чей DESIGN-источник — DOM-адаптер: qwen): на выходе этой
// точки размышление нормализуется в ОТДЕЛЬНОЕ поле reasoning — из поля захвата (DOM-база) или
// разбором пары секций из текста хода (сетевая база). Нормализация — ЧИСТАЯ функция пайплайна
// (applyReasoningExportFields), идёт ПО МЕСТУ и ДО единственной точки санации; прочие платформы
// не задеты вовсе: предикат сайта false → массив не трогается (байты прежние 1:1).
function aiCmReasoningExportSite(): boolean {
  try { return !!(currentAdapter && currentAdapter.siteName === 'qwen'); } catch (eRes) { return false; }
}
// Тонкая обёртка точки сбора: флаг сайта + чистый хелпер пайплайна. Хелпера нет (срез-
// песочница) → массив не тронут; сайт не тот → хелпер возвращается сразу (0 изменений).
function aiCmPrepareReasoningForExport(messages: AiCmExportMessage[]): AiCmExportMessage[] {
  try {
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    if (!P || typeof P.applyReasoningExportFields !== 'function') return messages;
    P.applyReasoningExportFields(messages, aiCmReasoningExportSite());
  } catch (ePrep) { swallowSoft(ePrep, 'export:aiCmPrepareReasoningForExport'); }
  return messages;
}
// BUG-24 (диагностика): что реально уходит в файл на выходе точки сбора. Живой экспорт
// Qwen дал 266 сообщений против нативных 268 при полном парсере (134/134), поэтому нужен
// замер ДО и ПОСЛЕ сборки: число/роли/разрывы A→A и наличие обеих спорных реплик.
// Печать — каноническим aiCmDiagLine (гейт aiCmDebug), сигнатура гасит повторы.
var lastQwenExportSourceSig: string | null = null;
function aiCmLogQwenExportSource(messages: AiCmExportMessage[], source: string): void {
  try {
    if (!(typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName === 'qwen')) return;
    if (typeof aiCmDiagLine !== 'function') return;
    var list = Array.isArray(messages) ? messages : [];
    var users = 0, assistants = 0, runs = 0, hasCargo20 = false, hasIndexError = false;
    var prevRole = '';
    for (var i = 0; i < list.length; i++) {
      var m = list[i] || {};
      var role = (m.role === 'user' || m.role === 'human') ? 'user' : 'assistant';
      if (role === 'user') users++; else assistants++;
      if (i > 0 && role === prevRole) runs++;
      prevRole = role;
      var norm = String(m.text == null ? '' : m.text).replace(/\s+/g, ' ').trim();
      if (norm.indexOf('Cargo.toml:20:tauri-plugin-window-state') === 0) hasCargo20 = true;
      // ASCII-маркер той же реплики: сама строка ошибки локализована платформой, а команда
      // `$lines[20]` — уникальный признак второго потерянного user-сообщения (BUG-24).
      if (norm.indexOf('$lines[20]') >= 0) hasIndexError = true;
    }
    var sig = [list.length, users, assistants, runs, hasCargo20 ? 1 : 0, hasIndexError ? 1 : 0, source].join('|');
    if (sig === lastQwenExportSourceSig) return;
    lastQwenExportSourceSig = sig;
    aiCmDiagLine('qwen-export-source', {
      msgs: list.length, users: users, assistants: assistants, runs: runs,
      hasCargo20: hasCargo20 ? 1 : 0, hasIndexError: hasIndexError ? 1 : 0,
      source: source
    });
  } catch (eQes) { swallowSoft(eQes, 'export:qwen-export-source-diag'); }
}
function aiCmQwenNativeFileMessages(qSnap: any): AiCmExportMessage[] | null {
  // Stage 6: активная нативная цепочка имеет приоритет над turns-снимком. Берём её,
  // только если чистый коллектор доказал цепочку: partial=false и есть сообщения.
  // Иначе null — вызывающий продолжает старым путём (turns/DOM) без изменения байтов.
  if (!qSnap || !qSnap.native || typeof qSnap.native !== 'object') return null;
  if (!Array.isArray(qSnap.native.nodes) || !qSnap.native.nodes.length) return null;
  if (typeof aiCmExportNativeChain !== 'function') return null;
  var built = aiCmExportNativeChain(qSnap.native);
  if (!built || built.partial === true) return null;
  if (!Array.isArray(built.messages) || !built.messages.length) return null;
  return built.messages as AiCmExportMessage[];
}
function aiCmCollectExportSource(): AiCmExportMessage[] {
  var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null); var aiCmV2CanonAis = (typeof aiCmV2AistudioExportSource === 'function') ? aiCmV2AistudioExportSource() : null; var finalizeExport = (typeof aiCmFinalizeExportMessages === 'function') ? aiCmFinalizeExportMessages : aiCmSanitizeEmitUserTexts; if (aiCmV2CanonAis && aiCmV2CanonAis.length) return finalizeExport(aiCmV2CanonAis);
  // BUG-24: Qwen — приоритет живой цепочке turns/userTurns. lastBaseTexts мог остаться
  // от неполного emit после F5 (live: 266 при полном парсере 268); мост отдаёт текущий
  // снимок. Берём его только если он СТРОГО полнее базы и совпадает с текущим чатом —
  // иначе сохраняется прежний путь с DOM-обогащениями (MCP-панели и т.п.).
  try {
    if (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName === 'qwen' &&
        typeof aiCmQwenExportSnapshotSync === 'function') {
      var qSnap = aiCmQwenExportSnapshotSync();
      var qCurCid = (typeof getCurrentConvId === 'function') ? (getCurrentConvId() || '') : '';
      var qChatOk = !!(qSnap && (!qSnap.chatId || !qCurCid || String(qSnap.chatId) === String(qCurCid)));
      // Stage 6: доказанная активная цепочка (parentId/currentId) — приоритетный источник.
      var qNativeMsgs = (qChatOk && typeof aiCmQwenNativeFileMessages === 'function')
        ? aiCmQwenNativeFileMessages(qSnap) : null;
      if (qNativeMsgs && qChatOk) {
        if (typeof aiCmLogQwenExportSource === 'function') aiCmLogQwenExportSource(qNativeMsgs, 'qwen-native');
        return finalizeExport(qNativeMsgs);
      }
      var qMsgs = (qSnap && Array.isArray(qSnap.messages)) ? qSnap.messages : null;
      // BUG-28 follow-up: пустой qSnap.messages (MAIN ещё не собрал turns после SPA)
      // не должен перекрывать DOM-адаптер. Иначе buildHistoryMessages() = [] и база
      // никогда не принимается → бейдж навсегда в spa-suppress.
      if (qMsgs && qMsgs.length > 0 &&
          qMsgs.length >= (Array.isArray(lastBaseTexts) ? lastBaseTexts.length : 0) && qChatOk) {
        if (typeof aiCmLogQwenExportSource === 'function') aiCmLogQwenExportSource(qMsgs, 'qwen-live');
        return finalizeExport(qMsgs);
      }
    }
  } catch (eQwenLive) { swallowSoft(eQwenLive, 'export:qwen-live-snapshot'); }
  var texts = lastBaseTexts || [];
  // O-37 (C): хелпер нормализации reasoning берём typeof-гардом ОДИН раз (он объявлен рядом,
  // в этом же модуле): в срез-песочницах тестов, где вырезана только эта функция, хелпера нет
  // → null → поведение прежнее 1:1 (ни одной новой ветки не исполняется).
  var prepareReasoning = (typeof aiCmPrepareReasoningForExport === 'function') ? aiCmPrepareReasoningForExport : null;
  // v82 (D2): выбор источника — чистая функция пайплайна: baseSeen=true → ТОЛЬКО сеть,
  // baseSeen=false → DOM-адаптер (сетевая ветка с пустыми texts даёт [] — потребители skip).
  var source = (P && typeof P.pickExportSource === 'function')
    ? P.pickExportSource(baseSeen === true, texts.length > 0)
    : ((baseSeen && texts.length > 0) ? 'network' : 'adapter');
  // O-21 (ДИАГНОСТИКА — только измерение под гейтом aiCmDebug): выбор источника базы
  // DOM vs network в ЕДИНОЙ точке сбора. Живой симптом O-21: DOM-экстрактор DeepSeek отдавал
  // меньше ходов, чем сеть (msgs=3 против сетевых msgs=6) — вопрос приёмки в том, какая ветка
  // победила и почему. Здесь только чтение УЖЕ посчитанных `source`/`texts`; счётчик
  // адаптера (aiCmAdapterCount → countMessages) вызывается ИСКЛЮЧИТЕЛЬНО под включённым
  // гейтом (без гейта — ни вызова, ни строки, ни оверхеда). Маркер SCOPED по сайту
  // (прецедент claude-role-network/-adapter): чужие сайты
  // строку не получают. typeof-гарды — конвенция срез-песочниц fnDecl: хелперов/адаптера нет →
  // поведение прежнее 1:1, ни одной новой ветки не исполняется. На `source` выше не влияет.
  try {
    if (typeof aiCmDiagLine === 'function' && typeof aiCmDiagOn === 'function' && aiCmDiagOn() &&
      typeof currentAdapter !== 'undefined' && currentAdapter &&
      currentAdapter.siteName === 'deepseek') {
      var o21DomMsgs = (typeof aiCmAdapterCount === 'function') ? aiCmAdapterCount()
        : ((typeof currentAdapter.extractMessages === 'function') ? currentAdapter.extractMessages().length : 0);
      // reason — ЗЕРКАЛО ветвления pickExportSource выше, не новая логика выбора.
      var o21Reason = (baseSeen === true)
        ? (texts.length > 0 ? 'baseSeen+networkTexts' : 'baseSeen-no-networkTexts')
        : 'no-baseSeen';
      aiCmDiagLine('o21-source-select', {
        site: currentAdapter.siteName,
        domMsgs: o21DomMsgs,
        netMsgs: texts.length,
        sourceSelected: (source === 'network') ? 'network' : 'dom',
        reason: o21Reason
      });
    }
  } catch (eO21sel) { }
  var out = [];
  if (source === 'network') {
    if (Array.isArray(lastDetailMessages) && lastDetailMessages.length === texts.length && texts.length > 0) {
      for (var i = 0; i < texts.length; i++) {
        var dm = lastDetailMessages[i] || {};
        var r = dm.role || '';
        // FIX (Claude md): 'human' (парсер Claude) нормализуется в 'user' ровно как 'user'.
        var msg: AiCmExportMessage = { role: (r === 'user' || r === 'human') ? 'user' : 'assistant', text: sanitizeGeminiText(texts[i]) }; if (Array.isArray((dm as any).sources)) msg.sources = (dm as any).sources; if ((dm as any).artifact && typeof (dm as any).artifact === 'object') msg.artifact = (dm as any).artifact; if (Array.isArray((dm as any).artifacts)) msg.artifacts = (dm as any).artifacts;
        // Claude md (ДИАГНОСТИКА — только измерение под гейтом aiCmDebug): роль сетевого снимка
        // и роль после нормализации. Маркер claude-role-* SCOPED по сайту (currentAdapter):
        // живой замер идёт по Claude-цепочке, чужие сайты строку этого маркера не получают.
        // Канонический хелпер utils/debug.ts:aiCmDiagLine; гейт выключен или хелпера нет →
        // ни одной строки, байты выхода не меняются.
        if (typeof aiCmDiagLine === 'function' && typeof currentAdapter !== 'undefined' &&
          currentAdapter && currentAdapter.siteName === 'claude') {
          aiCmDiagLine('claude-role-network', { r: r, normalizedRole: msg.role });
        }
        // O-39: копируем поле reasoning из сетевого снимка напрямую, чтобы рендер получил
        // его как ДАННЫЕ (контракт O-35) независимо от того, сохранились ли секции
        // [REASONING]/[ANSWER] в тексте после санации. Прочие платформы: поле отсутствует
        // в lastDetailMessages → msg.reasoning не ставится → байты прежние (R1).
        if (typeof dm.reasoning === 'string' && dm.reasoning) msg.reasoning = dm.reasoning;
        out.push(msg);
      }
    } else {
      for (var j = 0; j < texts.length; j++) {
        out.push({ role: (j % 2 === 0) ? 'user' : 'assistant', text: sanitizeGeminiText(texts[j]) });
      }
    }
    if (prepareReasoning) prepareReasoning(out);   // O-37 (C): размышление — отдельным полем ДО санации
    // ChatGPT: сетевой снимок мог быть снят до финализации последнего ответа (canvas/стрим).
    // Если DOM показывает продолжение того же хода (id из кэша базы, текст — префикс),
    // отдаём финальный текст. Прочие сайты и отсутствие модуля — поведение прежнее 1:1.
    try {
      var aiCmTailApi = (typeof window !== 'undefined' && window && (window as any).AiCmHybridTail)
        ? (window as any).AiCmHybridTail : null;
      if (aiCmTailApi && typeof aiCmTailApi.aiCmApplyLiveDomTail === 'function') {
        var overlaid = aiCmTailApi.aiCmApplyLiveDomTail(out);
        if (Array.isArray(overlaid) && overlaid.length) out = overlaid;
      }
    } catch (eOv) { swallowSoft(eOv, 'export-manager:final-assistant-overlay'); }
    // O-7 (Qwen): OFF-путь очищает поле reasoning, чтобы сборщики txt/md не вставляли
    // секции [REASONING] безусловно: applyReasoningExportFields переводит размышление хода
    // в отдельное поле ДО stripReasoningSections, и рендер видит msg.reasoning независимо
    // от тумблера. Служебные hidden-поля захвата снимает сам OFF-путь санации ниже.
    // typeof-гарды — конвенция срез-песочниц (fnDecl): там ни переменной тумблера, ни
    // предиката сайта нет → массив не трогается вовсе, поведение прежнее 1:1.
    var hiddenExportOn = (typeof aiCmIncludeHiddenInExport !== 'undefined') && aiCmIncludeHiddenInExport === true;
    // D-O41 (пересмотр 2026-09-25): переменная ниже читается как ЭФФЕКТИВНОЕ значение (тот же
    // хелпер, что у точки санации): OFF пользователя при наличии reasoning в источнике не
    // действует у сервисов авто-ON — поле reasoning на таком источнике НЕ снимается (иначе
    // авто-ON потерял бы своё основание). У Qwen/DeepSeek эффективное значение OFF (force-exclude)
    // → поле reasoning снимается, как и требует O-7. Хелпера нет (срез-песочница) → значение
    // прежнее (пользовательское), поведение 1:1.
    if (!hiddenExportOn && typeof aiCmHiddenExportEffectiveOn === 'function') {
      hiddenExportOn = aiCmHiddenExportEffectiveOn(out);
    }
    var reasoningExportSite = (typeof aiCmReasoningExportSite === 'function') ? aiCmReasoningExportSite : null;
    if (!hiddenExportOn && reasoningExportSite && reasoningExportSite()) {
      for (var ri = 0; ri < out.length; ri++) {
        if (out[ri] && typeof out[ri] === 'object') delete out[ri].reasoning;
      }
    }
    if (typeof aiCmLogQwenExportSource === 'function') aiCmLogQwenExportSource(out, 'network');
    return finalizeExport(out);
  }
  // v82 (D2): ветка DOM-адаптера — ТОЛЬКО при baseSeen=false
  try {
    if (currentAdapter && typeof currentAdapter.extractMessages === 'function') {
      var raw = (typeof aiCmAdapterPassGet === 'function') ? aiCmAdapterPassGet(function () { return currentAdapter.extractMessages() || []; }) : (currentAdapter.extractMessages() || []);
      var hasRoles = false;
      // FIX (Claude md): role='human' (парсер Claude) — тоже «роль есть»: иначе Claude-база
      // уходила бы фолбэком чередования и теряла настоящие роли ходов.
      for (var k = 0; k < raw.length; k++) {
        if (raw[k] && (raw[k].role === 'user' || raw[k].role === 'assistant' || raw[k].role === 'human')) { hasRoles = true; break; }
      }
      var norm = (P && typeof P.normalizeExportMessages === 'function') ? P.normalizeExportMessages(raw) : [];
      // Claude md (ДИАГНОСТИКА — только измерение под гейтом aiCmDebug): роль DOM-адаптера ДО
      // нормализации пайплайна и после неё. rawRole — роль ПЕРВОГО хода с ролью: предикат
      // hasRoles выше выходит по break, поэтому k указывает ровно на него; при hasRoles=false
      // индекс k на элемент не указывает и роль не читается (undefined → '(нет)'). Предикат
      // hasRoles выше байтово не тронут. Маркер SCOPED по сайту — как claude-role-network
      // выше; гейт выключен → ни одной строки, байты прежние.
      if (typeof aiCmDiagLine === 'function' && typeof currentAdapter !== 'undefined' &&
        currentAdapter && currentAdapter.siteName === 'claude') {
        aiCmDiagLine('claude-role-adapter', {
          rawRole: hasRoles ? raw[k].role : undefined,
          normalizedRole: (norm.length > 0) ? norm[0].role : undefined,
          hasRoles: hasRoles
        });
      }
      if (prepareReasoning) prepareReasoning(norm);   // O-37 (C): то же для DOM-базы (поле захвата)
      if (norm.length > 0 && hasRoles) return finalizeExport(norm);
      // фолбэк чередования ролей (роль в адаптере отсутствует)
      // O-39: копируем ВСЕ дополнительные поля из norm[n2] кроме role и text (уже установлены),
      // чтобы служебные поля захвата (например, размышление DOM-адаптера O-35) доехали до файла.
      // Без строкового литерала: обход через for-in с фильтром ключей.
      for (var n2 = 0; n2 < norm.length; n2++) {
        var fbMsg: AiCmExportMessage = { role: (n2 % 2 === 0) ? 'user' : 'assistant', text: norm[n2].text };
        for (var key in norm[n2]) {
          if (Object.prototype.hasOwnProperty.call(norm[n2], key) && key !== 'role' && key !== 'text') {
            fbMsg[key] = norm[n2][key];
          }
        }
        out.push(fbMsg);
      }
    }
  } catch (eA) { swallow(eA, 'export:aiCmCollectExportSource-dom-adapter'); }
  if (prepareReasoning) prepareReasoning(out);   // O-37 (C): фолбэк чередования ролей — то же правило
  if (typeof aiCmLogQwenExportSource === 'function') aiCmLogQwenExportSource(out, 'adapter');
  return finalizeExport(out);
}

// T1-fix#3 (v1.16.3): источник сообщений файла автоэкспорта — ОБЪЕДИНЁННАЯ база MAIN
// (архив + live), а не последний EMIT. Архив вливается в turnsMap ПЕРВЫМ (content.js
// читает aiCmArchive:<convId> сразу при page-load), поэтому lastBaseTexts на момент
// экспорта мог нести одну архивную часть (live-прогон: 4 архивных хода в файле при
// базе 114). Решение принимает ЧИСТАЯ функция пайплайна (resolveExportSource) — здесь
// только синхронный мост (CustomEvent), сверка convId и нормализация ролей.
//   null                 — не Gemini / моста нет / чат не совпал / объединённая база не
//                          больше локального снимка → прежний путь 1:1;
//   { blocked:true, ... }— в базе ТОЛЬКО архив: файл писать нельзя (латч fired не ставим);
//   { msgs:[...], ... }  — сообщения объединённой базы (архив + live).
function aiCmExportBaseSource(convId: string | null, localMsgs: AiCmExportMessage[]): AiCmBaseSource | null {
  try {
    var site = (currentAdapter && currentAdapter.siteName) || '';
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    if (!P || typeof P.resolveExportSource !== 'function') return null;
    if (site !== 'gemini') return null; // прочие сервисы: архив — только индикатор источника
    var snap = /** @type {{convId?: string, messages?: Array<{role?: string, text?: string}>|null, archiveCount?: number, liveCount?: number, baseMsgs?: number}|null} */
      ((typeof aiCmGeminiTurnsSnapshotSync === 'function') ? aiCmGeminiTurnsSnapshotSync() : null);
    var hasBridge = !!(snap && typeof snap === 'object');
    // чужая база (SPA-переход между чтением и экспортом) — мост не используем
    if (hasBridge && snap && snap.convId && convId && String(snap.convId) !== String(convId)) hasBridge = false;
    var union = (hasBridge && snap && Array.isArray(snap.messages)) ? snap.messages : [];
    var localN = Array.isArray(localMsgs) ? localMsgs.length : 0;
    var verdict = P.resolveExportSource({
      isGemini: true,
      bridge: hasBridge,
      archiveCount: (hasBridge && snap && typeof snap.archiveCount === 'number') ? snap.archiveCount : 0,
      liveCount: (hasBridge && snap && typeof snap.liveCount === 'number') ? snap.liveCount : null,
      baseCount: (hasBridge && snap && typeof snap.baseMsgs === 'number') ? snap.baseMsgs : 0,
      localCount: localN
    });
    if (!verdict || verdict.action === 'local') return null;
    if (verdict.action === 'block') {
      return {
        blocked: true, reason: verdict.reason,
        baseCount: (hasBridge && snap && typeof snap.baseMsgs === 'number') ? snap.baseMsgs : 0,
        liveCount: (hasBridge && snap && typeof snap.liveCount === 'number') ? snap.liveCount : 0,
        archiveCount: (hasBridge && snap && typeof snap.archiveCount === 'number') ? snap.archiveCount : 0
      };
    }
    var out = [];
    for (var i = 0; i < union.length; i++) {
      var m = union[i] || {};
      if (typeof m.text !== 'string' || !m.text) continue;
      out.push({ role: (m.role === 'user') ? 'user' : 'assistant', text: m.text });
    }
    if (out.length <= localN) return null; // объединённая база не больше снимка EMIT — прежний путь
    return {
      blocked: false, msgs: out, baseCount: union.length,
      liveCount: (snap && typeof snap.liveCount === 'number') ? snap.liveCount : 0,
      archiveCount: (snap && typeof snap.archiveCount === 'number') ? snap.archiveCount : 0
    };
  } catch (eEbs) { return null; }
}

// Two-Tier (v89): метка достоверности источника для сборщиков TXT/MD (utils/export-text-builders.js)
// и снимков истории (aiCmWriteCurrentHistory / ручной экспорт). Счётчики ярусов считает MAIN-мир
// (сводка объединённой базы, тот же синхронный мост, что у aiCmExportBaseSource); здесь — только
// классификация чистой функцией пайплайна (sourceTierOf): архив+live / только архив / только live.
// undefined — не Gemini (метка Gemini-ярусов у прочих сервисов смысла не имеет, а лишний байт в их
// файлах запрещён), моста нет или MAIN не ответил: сборщики тогда не добавляют ни одного байта.
function aiCmGetSourceTier(): string | undefined {
  try {
    if (!(currentAdapter && currentAdapter.siteName === 'gemini')) return undefined;
    if (typeof aiCmGeminiTurnsSnapshotSync !== 'function') return undefined;
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    if (!P || typeof P.sourceTierOf !== 'function') return undefined;
    var snap = /** @type {{archiveCount?: number, liveCount?: number}|null} */ (aiCmGeminiTurnsSnapshotSync());
    if (!snap || typeof snap !== 'object') return undefined;
    return P.sourceTierOf({
      archiveCount: (typeof snap.archiveCount === 'number') ? snap.archiveCount : 0,
      liveCount: (typeof snap.liveCount === 'number') ? snap.liveCount : 0
    });
  } catch (eTier) { swallow(eTier, 'export:aiCmGetSourceTier'); }
}

function autoExportPerSiteKey(siteName: string): string { return 'aiCmAutoExportPct_' + (siteName || ''); }
function loadAutoExportPerSitePct(): void {
  try {
    if (!isExtensionValid() || !chrome.storage || !chrome.storage.local) return;
    var site = (currentAdapter && currentAdapter.siteName) || '';
    if (!site) return;
    var key = autoExportPerSiteKey(site);
    chrome.storage.local.get([key], function (data: AiCmStorageData) {
      try {
        var raw = data && data[key];
        var n = parseInt(raw, 10);
        (autoExportPctBySite as Record<string, number | undefined>)[site] = (!isNaN(n) && n >= 1 && n <= 100) ? n : undefined;
        debugLog('log', '[AI CM][auto-export] per-site load ' + key + '=' +
          (autoExportPctBySite[site] === undefined ? 'нет (глобальный фолбэк)' : autoExportPctBySite[site]));
      } catch (eParsePs) { swallowSoft(eParsePs, 'export:loadAutoExportPerSitePct'); }
    });
  } catch (e) { debugLog('error', '[AI CM][auto-export] per-site load error:', e); }
}
// v1.14.1 (O3): кросс-табовый латч already-fired. Кэш session-хранилища SW
// ('aiCmFired:service|convId' -> 1), общий для всех вкладок профиля: вторая вкладка
// с тем же чатом видит fired первой и не экспортирует повторно.
// Шаг A.1 (security, R1): прямые чтение/запись chrome.storage.session из контент-скрипта
// убраны (доступ сжат до TRUSTED_CONTEXTS_ONLY в background.js) — карту отдаёт SW
// сообщением 'aiCm-latch-get-all' через aiCmLatchGetAll() (core/state.js), а запись/снятие
// идут через aiCmLatchSet/aiCmLatchRemove. Гидратация асинхронная, поэтому
// aiCmLatchCacheReady() дожидается её в initialize() ДО tryInit() — иначе первая проверка
// вердикта (maybeAutoExport не async и синхронна) успела бы пройти по пустому кэшу.
var sessionFiredCache: Record<string, any> = {};
var aiCmLatchReadyPromise: Promise<any> | null = null;
function aiCmLatchCacheReady() {
  if (aiCmLatchReadyPromise) return aiCmLatchReadyPromise;
  aiCmLatchReadyPromise = Promise.resolve()
    .then(function () { return aiCmLatchGetAll(); })
    .then(function (map) {
      try {
        // Мутируем ТОТ ЖЕ объект: Api.sessionFiredCache (UMD-экспорт ниже) держит ссылку.
        for (var k in sessionFiredCache) delete sessionFiredCache[k];
        for (var k2 in (map || {})) sessionFiredCache[k2] = map[k2];
      } catch (eHydr) { }
      return sessionFiredCache;
    })
    .catch(function () { return sessionFiredCache; });
  return aiCmLatchReadyPromise;
}
// Гидратация на старте (не await: первый прогон может стартовать раньше initialize,
// повторный вызов из initialize() дожидается уже начатого промиса).
try { aiCmLatchCacheReady(); } catch (eO3init) { }

// v53: одноразовый поздний re-check автоэкспорта после loader-stop с неполной базой/
// живым курсором. Стреляем только когда база полная И курсор ушёл И лоадер остановлен.
// v95 (RESUMABLE-LATE): ложный cursor-live (pendingCursor=1 на уже полном снапшоте) больше
// НЕ теряет поздний экспорт: пропуск reason=cursor-live планирует до 3 ретраев по ~2с —
// база успевает дозреть, а латч aiCmLateCheckByConv[cid] остаётся взведённым между попытками.
var AI_CM_LATE_RETRY_MAX = 3;
var AI_CM_LATE_RETRY_MS = 2000;
var aiCmLateRetryByConv: Record<string, number> = {};
function aiCmScheduleLateAutoExportRetry(cid: string | null): boolean {
  try {
    if (!cid) return false;
    var used = aiCmLateRetryByConv[cid] || 0;
    if (used >= AI_CM_LATE_RETRY_MAX) {
      debugLog('log', '[AI CM][auto-export] late retry exhausted ' + used + '/' + AI_CM_LATE_RETRY_MAX +
        ' convId=' + cid + ' reason=cursor-live');
      return false;
    }
    aiCmLateRetryByConv[cid] = used + 1;
    debugLog('log', '[AI CM][auto-export] late retry ' + (used + 1) + '/' + AI_CM_LATE_RETRY_MAX +
      ' scheduled in ' + AI_CM_LATE_RETRY_MS + 'ms convId=' + cid + ' reason=cursor-live');
    setTimeout(function () {
      try { aiCmTryLateAutoExport(cid); } catch (eTick) { swallowSoft(eTick, 'export:late-retry-tick'); }
    }, AI_CM_LATE_RETRY_MS);
    return true;
  } catch (eSch) { swallowSoft(eSch, 'export:scheduleLateRetry'); return false; }
}
function aiCmTryLateAutoExport(cid: string | null): void {
  try {
    if (!cid || !aiCmLateCheckByConv[cid]) return;
    if (baseComplete !== true) return;          // база ещё не полная — ждём дальше
    // v1.13.1: для Gemini требуется подтверждённое начало (reachedStart=true)
    if (currentAdapter && currentAdapter.siteName === 'gemini' && aiCmBaseConfirmedByConv[cid] !== 1) return;
    if (aiCmLoaderRunningByConv[cid]) return;   // лоадер бежит — ждём стоп
    if (aiCmCursorLiveByConv[cid]) {            // курсор ещё жив — не стреляем неполное
      debugLog('log', '[AI CM][auto-export] skip reason=cursor-live convId=' + cid +
        ' pct=' + autoExportLastPct + ' baseComplete=' + (baseComplete === true ? '1' : '0') + ' → late-retry');
      aiCmScheduleLateAutoExportRetry(cid);
      return;
    }
    aiCmLateCheckByConv[cid] = 0;
    aiCmLateRetryByConv[cid] = 0;               // успешный проход — счётчик ретраев свободен
    if (typeof autoExportLastPct === 'number' && autoExportLastPct >= 0) {
      debugLog('log', '[AI CM][auto-export] late re-check base-complete convId=' + cid +
        ' pct=' + autoExportLastPct + ' pendingCursor=0 baseComplete=1');
      maybeAutoExport(autoExportLastPct);
    }
  } catch (e) { swallowSoft(e, 'export:aiCmTryLateAutoExport'); }
}
// v54: локальный фолбэк чистой функции detectTrimState (utils/gemini-intercept-logic.js).
// Утилита на Gemini грузится только в MAIN-мире (background.js), а content.js живёт в
// ISOLATED и window.GeminiInterceptLogic не видит. Копия синхронизирована с утилитой;
// при наличии window.GeminiInterceptLogic.detectTrimState приоритет у канонической.
function detectTrimStateFallback(
  prevProbe: AiCmTrimProbeEntry | null,
  snapshot: AiCmFullHistoryDetail | null
) {
  var res = { suspect: false, confirmed: false, lostHead: false };
  try {
    if (!snapshot || !Array.isArray(snapshot.messageIds)) return res;
    if (snapshot.historyComplete === false) return res;
    var curCount = (typeof snapshot.count === 'number') ? snapshot.count : snapshot.messageIds.length;
    if (!prevProbe || !(typeof prevProbe.maxCount === 'number') || !(prevProbe.maxCount > 0)) return res;
    if (!(curCount < prevProbe.maxCount)) return res;
    var prevFirst = Array.isArray(prevProbe.firstIds) ? prevProbe.firstIds : [];
    if (prevFirst.length === 0) return res;
    var head = [];
    var lim = Math.min(TRIM_HEAD_IDS_N, snapshot.messageIds.length);
    for (var i = 0; i < lim; i++) head.push(String(snapshot.messageIds[i]));
    for (var j = 0; j < prevFirst.length; j++) {
      if (head.indexOf(String(prevFirst[j])) !== -1) return res;
    }
    res.lostHead = true;
    res.suspect = true;
    res.confirmed = !!prevProbe.suspectPending;
  } catch (e) { swallow(e, 'export:detectTrimStateFallback'); }
  return res;
}
// v54: детектор обрезки истории в Gemini — вызывается из слушателя ai-cm-full-history.
// trimProbe обновляется ТОЛЬКО по полному снимку (historyComplete===true); confirmed
// требует двух последовательных сокращений подряд (suspect → confirmed).
function geminiDetectTrim(
  detail: AiCmFullHistoryDetail | null
) {
  try {
    if (!detail || !Array.isArray(detail.messageIds)) return;
    var site = (currentAdapter && currentAdapter.siteName) || '';
    if (site !== 'gemini') return;
    var cid = detail.convId || lastEmitConvId || getCurrentConvId() || '';
    if (!cid) return;
    if (detail.historyComplete !== true) return; // частичная загрузка — это пагинация, НЕ обрезка
    var G = window.GeminiInterceptLogic;
    var fn = (G && typeof G.detectTrimState === 'function') ? G.detectTrimState : detectTrimStateFallback;
    var prev = /** @type {{maxCount?: number, firstIds?: string[], suspectPending?: number}|null} */ (trimProbe[cid] || null);
    var cnt = (typeof detail.count === 'number' && detail.count >= 0)
      ? detail.count : detail.messageIds.length;
    var st = fn(prev, { count: cnt, messageIds: detail.messageIds, historyComplete: true });
    var curFirstIds = detail.messageIds.slice(0, TRIM_HEAD_IDS_N);
    // При подозрении на обрезку ХРАНИМ СТАРЫЙ эталон головы — подтверждение (suspect→confirmed)
    // требует, чтобы и следующий ПОЛНЫЙ снимок тоже не содержал сохранённые firstIds.
    // Стабильный/растущий снимок обновляет firstIds (и сбрасывает «подряд»).
    var keptFirstIds = (st.lostHead && prev && Array.isArray(prev.firstIds) && prev.firstIds.length > 0)
      ? prev.firstIds : curFirstIds;
    // эталон максимума монотонный: после обрезки count падает, но maxCount хранит прежний пик
    var maxCount = Math.max(cnt, (prev && typeof prev.maxCount === 'number') ? prev.maxCount : 0);
    trimProbe[cid] = {
      maxCount: maxCount,
      firstIds: keptFirstIds,
      suspectPending: st.lostHead ? 1 : 0 // «подряд» сбрасывается любым стабильным снимком
    };
    if (st.confirmed) {
      debugLog('log', '[AI CM][trim] confirmed обрезка истории convId=' + cid +
        ' cnt=' + cnt + ' maxCount=' + maxCount);
      maybeTrimExport(cid);
    }
  } catch (e) { swallow(e, 'export:geminiDetectTrim'); }
}
// v54: одноразовый спасательный экспорт ДО потери головы (обрезка истории в Gemini).
// Латч preTrimExportFired ставится сразу (одна попытка-цепочка на чат); инварианты
// полноты как у автоэкспорта: baseComplete && лоадер не бежит && курсор ушёл.
// Если не готово — ретрай ≤5 раз по 2с. autoExportFired НЕ трогаем.
function maybeTrimExport(cid: string | null): void {
  try {
    if (!cid || preTrimExportFired[cid]) return;
    preTrimExportFired[cid] = 1; // одноразовый латч, независим от autoExportFired
    var ready = baseComplete === true &&
      !aiCmLoaderRunningByConv[cid] && !aiCmCursorLiveByConv[cid] &&
      // v83 (MCP-синк): пока сетевой снимок заказан, pre-trim тоже не стреляет —
      // шапка файла должна считаться по полному счёту, а не по DOM-оценке до сети.
      !((typeof aiCmNetSnapshotPending === 'function') &&
        aiCmNetSnapshotPending((currentAdapter && currentAdapter.siteName) || ''));
    if (!ready) {
      var n = trimRetryByConv[cid] || 0;
      if (n >= 5) {
        debugLog('log', '[AI CM][auto-export] skip reason=pre-trim-not-ready convId=' + cid +
          ' retries=' + n + ' baseComplete=' + (baseComplete === true ? '1' : '0'));
        return;
      }
      trimRetryByConv[cid] = n + 1;
      debugLog('log', '[AI CM][auto-export] pre-trim not ready, retry ' + (n + 1) + '/5 in 2s convId=' + cid);
      setTimeout(function () {
        try {
          preTrimExportFired[cid] = 0; // отдаём латч повторной попытке своей же цепочки
          maybeTrimExport(cid);
        } catch (eRetry) { swallow(eRetry, 'export:maybeTrimExport-retry'); }
      }, 2000);
      return;
    }
    var dispLimit = computeEffectiveLimit(lastResolvedModelId);
    // v2.6 (R1): percent шапки/имени файла берётся из ЕДИНОГО снимка метрики (его пишет бейдж в
    // core/content.ts:processAndSend). Прямое чтение maxTokenCount давало расхождение file↔badge
    // (81 токен сразу после F5). typeof-гард — срез-песочницы тестов без state.ts.
    var snapTrim = (typeof lastTokensSnapshot !== 'undefined' && lastTokensSnapshot) ? lastTokensSnapshot : null;
    var trimTokens = (snapTrim && typeof snapTrim.tokens === 'number') ? snapTrim.tokens : maxTokenCount;
    var pct = dispLimit > 0 ? Math.round((trimTokens / dispLimit) * 1000) / 10 : 0;
    doAutoExportDownload(cid, pct, 'pre-trim');
    debugLog('log', '[AI CM][auto-export] fired reason=pre-trim convId=' + cid +
      ' msgs=' + (baseCount || 0) + ' lostHead=1.');
  } catch (e) {
    debugLog('error', '[AI CM][auto-export] error:', e);
  }
}
function aiCmCancelDeferredHistWrite(cid?: string | null): void {
  try {
    if (!aiCmPendingHistWrite) return;
    if (cid && aiCmPendingHistWrite.convId !== cid) return;
    clearTimeout(aiCmPendingHistWrite.timer);
    aiCmPendingHistWrite = null;
  } catch (e) { }
}
// =============================================================================
// O-49: ЕДИНАЯ ТОЧКА СБОРКИ СООБЩЕНИЙ ДЛЯ ЗАПИСИ СНИМКА (ручной/таймаутный экспорт).
//
// Живой симптом (Gemini, Deep Research, 2026-09-25): БАЗА содержит 6 сообщений (i=0
// len=4975 «ROLE & OBJECTIVE», i=1 len=77 план, i=2 len=19 «Начать исследование»,
// i=3 len=26855 отчёт, i=4/i=5 — последний обмен), а в ФАЙЛЕ — только 2 последних
// (i=4, i=5). Лог-свидетель: `o40-emit-msg i=0..5 msgsIn=6 msgsOut=6` (единая точка
// сбора видела все шесть), файл `[LOW CONFIDENCE]_ai-context-monitor-gemini-…txt` — два.
// Условие дефекта: isLowConfidenceBase=true (baseComplete=0 — 60s-таймаут / ручной as-is).
//
// Корень: точка записи снимка (`aiCmWriteCurrentHistory` — она же кормит ручной экспорт
// через ключ `aiCmHistory[:host]`) собирала массив СВОИМ вызовом, а не через единую точку
// сбора; при НЕПОЛНОЙ (as-is) базе локальный снимок EMIT может нести лишь последние ходы
// (tolerant-salvage O-48 отдаёт только завершённые), тогда как полная база ТОГО ЖЕ
// разговора — объединённая (архив + live) — уже посчитана в MAIN и уходит в файл
// АВТОэкспорта (aiCmExportBaseSource). Отсюда асимметрия: автоэкспорт — 6 сообщений,
// ручной/таймаутный снимок — 2.
//
// Правило (узкое, здоровые пути не тронуты — R3): массив снимка собирается ТЕМ ЖЕ
// конвейером, что файл автоэкспорта —
//   aiCmCollectExportSource()   (единая точка сбора: санация O-20/O-40/O-42 + роли O-39)
//   → aiCmDedupeExportSource()  (E-2; ровно выражение buildHistoryMessages)
//   → при isLowConfidenceBase=true добор объединённой базой (архив + live), если она
//     СТРОГО полнее локального снимка (гард `msgs.length > localMsgs.length` внутри
//     aiCmExportBaseSource; не-Gemini и отсутствие моста → null → снимок как был).
// При baseComplete=1 вызов ниже не делает НИЧЕГО: байты снимка прежние (сравнение
// «до/после» — R3), у прочих платформ поведение 1:1 (объединённая база — только Gemini).
// =============================================================================
function aiCmUnionFileMessages(cid: string | null, localMsgs: AiCmExportMessage[], isLowConfidence: boolean): AiCmExportMessage[] {
  try {
    if (isLowConfidence !== true) return localMsgs;
    if (typeof aiCmExportBaseSource !== 'function') return localMsgs;
    var union = aiCmExportBaseSource(cid, localMsgs);
    if (union && Array.isArray(union.msgs) && union.msgs.length > localMsgs.length) {
      debugLog('log', '[AI CM][export] O-49 low-confidence base-union: localMsgs=' + localMsgs.length +
        ' unionMsgs=' + union.msgs.length + ' baseMsgs=' + union.baseCount +
        ' liveMsgs=' + union.liveCount + ' archiveMsgs=' + union.archiveCount +
        ' convId=' + (cid || '-'));
      return union.msgs;
    }
  } catch (eO49u) {
    debugLog('log', '[AI CM][export] silent-catch aiCmUnionFileMessages: ' + ((eO49u instanceof Error && eO49u.message) || String(eO49u)));
  }
  return localMsgs;
}
// v95 (METRICS-SYNC): ЕДИНЫЙ снапшот базы «как он пишется в историю» — тот же массив,
// что уходит в файл/запись: единая точка сбора (aiCmCollectExportSource) → схлопка E-2 →
// добор объединённой базой (архив + live) при неподтверждённой полноте. Вынесен из
// aiCmWriteCurrentHistory БЕЗ изменения логики: по нему же считает histKey/pct ресинк
// метрик (content.js:aiCmResyncMetricsAfterFlush), иначе UI остаётся на устаревшем срезе
// (101 msgs), пока в историю уже записаны 120.
function aiCmCurrentBaseSnapshot(cid?: string | null): AiCmExportMessage[] | null {
  try {
    var cidSnap = cid || lastEmitConvId || getCurrentConvId() || '';
    var msgs = (typeof aiCmCollectExportSource === 'function') ? aiCmCollectExportSource() : null;
    if (Array.isArray(msgs) && msgs.length > 0 && typeof aiCmDedupeExportSource === 'function') {
      msgs = aiCmDedupeExportSource(msgs).messages;
    }
    if (!Array.isArray(msgs) || msgs.length === 0) {
      msgs = (typeof buildHistoryMessages === 'function') ? buildHistoryMessages() : null;
    }
    if (!Array.isArray(msgs)) return null;
    msgs = aiCmUnionFileMessages(cidSnap, msgs, (baseComplete !== true));
    return msgs;
  } catch (eSnap) { swallowSoft(eSnap, 'export:currentBaseSnapshot'); return null; }
}
function aiCmWriteCurrentHistory(): void {
  try {
    if (!isExtensionValid() || !baseSeen || !baseText) return;
    var cid = lastEmitConvId || getCurrentConvId() || '';
    // S2.3 (ADR-001): частичность — только из ЕДИНОГО снимка (его же читает барьер),
    // не пересчитываем: снимок единственный владелец partial/partialReason.
    // typeof-гард: срез-песочницы без state.ts получают null → меток нет (байты прежние).
    var snapPartHist = (typeof aiCmReadContextSnapshot === 'function')
      ? aiCmReadContextSnapshot((typeof aiCmCanonicalConvId === 'function')
        ? aiCmCanonicalConvId() : (cid || '')) : null;
    var mid = lastResolvedModelId;
    var dispLimit = computeEffectiveLimit(mid);
    // v2.6 (R1): tokens/limit/percent снимка истории — из ЕДИНОГО снимка метрики, который
    // зафиксировал бейдж (core/content.ts:processAndSend). Так файл, панель и круг показывают
    // одну связку чисел; прямое чтение maxTokenCount давало расхождение 81 токен (R1).
    // typeof-гард: срез-песочницы тестов, где state.ts не подключён (снимка нет — фолбэк прежний).
    var snapR1Hist = (typeof lastTokensSnapshot !== 'undefined' && lastTokensSnapshot) ? lastTokensSnapshot : null;
    var histTokens = (snapR1Hist && typeof snapR1Hist.tokens === 'number') ? snapR1Hist.tokens : maxTokenCount;
    var histLimit = (snapR1Hist && snapR1Hist.limit > 0) ? snapR1Hist.limit : dispLimit;
    var histPct = (snapR1Hist && typeof snapR1Hist.percent === 'number')
      ? snapR1Hist.percent
      : (histLimit > 0 ? Math.round((histTokens / histLimit) * 1000) / 10 : 0);
    // O-49: сообщения снимка — ИЗ ЕДИНОЙ ТОЧКИ СБОРА (aiCmCollectExportSource: санация
    // O-20/O-40/O-42 + нормализация ролей O-39) со схлопкой E-2 — тот же массив, что уходит
    // в файл автоэкспорта. Прямой buildHistoryMessages остаётся фолбэком ровно для двух
    // случаев: срез-песочницы (хелперов нет) и пустая база (единой точке нечего отдать) —
    // там поведение прежнее 1:1.
    // v95: сбор вынесен в aiCmCurrentBaseSnapshot (байты те же) — по нему считает
    // histKey/pct ресинк метрик после deferred flush.
    var msgsWrite = (typeof aiCmCurrentBaseSnapshot === 'function') ? aiCmCurrentBaseSnapshot(cid) : null;
    if (!Array.isArray(msgsWrite) || msgsWrite.length === 0) {
      // O-49 fallback (1:1 прежнее поведение): срез-песочница (хелпера нет) или пустая база.
      msgsWrite = (typeof aiCmCollectExportSource === 'function') ? aiCmCollectExportSource() : null;
      if (Array.isArray(msgsWrite) && msgsWrite.length > 0 && typeof aiCmDedupeExportSource === 'function') {
        msgsWrite = aiCmDedupeExportSource(msgsWrite).messages;
      }
      if (!Array.isArray(msgsWrite) || msgsWrite.length === 0) msgsWrite = buildHistoryMessages();
      msgsWrite = aiCmUnionFileMessages(cid, msgsWrite, (baseComplete !== true));
    }
    var histSnapshot = {
      host: window.location.hostname,
      convId: lastEmitConvId,
      site: (currentAdapter && currentAdapter.siteName) || '',
      model: lastSnapshotModelName || (mid ? (ModelConfig.getModel(mid)?.name || mid) : ''),
      // BUG-D (act-gsa-turn-order): порядок сообщений снимка — 2 = oldest-first (после реверса
      // GSA-парсера). options.js не предлагает экспорт GSA-снимку без этой метки.
      msgOrder: 2,
      tokens: histTokens,
      limit: histLimit,
      // 2.2/фаза 5: окно модели / порог показа / лимит аккаунта — три подписи.
      // Нет снимка (срез-песочница) → undefined, старые байты файла не меняются.
      windowLimit: (snapR1Hist && typeof snapR1Hist.windowLimit === 'number') ? snapR1Hist.windowLimit : undefined,
      displayLimit: histLimit,
      accountLimit: (snapR1Hist && (snapR1Hist.accountLimit === null || typeof snapR1Hist.accountLimit === 'number')) ? snapR1Hist.accountLimit : undefined,
      limitPlan: (snapR1Hist && (snapR1Hist.limitPlan === null || typeof snapR1Hist.limitPlan === 'string')) ? snapR1Hist.limitPlan : undefined,
      limitWarnings: (snapR1Hist && Array.isArray(snapR1Hist.limitWarnings)) ? snapR1Hist.limitWarnings : undefined,
      saturated: (snapR1Hist && snapR1Hist.saturated === true) ? true : undefined,
      percent: histPct,
      // v1.9 (qwen): источник зафиксированного числа (dom|net|max|server|hold) — шапка
      // файла показывает его рядом с токенами. У прочих сервисов ключ отсутствует.
      src: (snapR1Hist && snapR1Hist.src) ? snapR1Hist.src : undefined,
      updatedAt: Date.now(),
      // v1.14.1: живой флаг вместо липкого — префикс [LOW CONFIDENCE]_ только пока
      // baseComplete !== true; после 0→1 липкий aiCmLowConfidenceByConv больше не лепит
      // ложный префикс переписанному снапшоту.
      isLowConfidenceBase: (baseComplete !== true),
      // Two-Tier (v89): метка достоверности источника (только Gemini; у прочих — undefined,
      // ключ не попадает ни в файл, ни в storage-снимок: аддитивность без изменения байтов).
      // typeof-гард — прецедент срез-песочниц тестов (как у aiCmUnionFileMessages): там, где
      // хелпер не включён в срез, метка просто отсутствует — байты прежние.
      sourceTier: (typeof aiCmGetSourceTier === 'function') ? aiCmGetSourceTier() : undefined,
      // S2.3 (ADR-001): метки частичности в storage-снимке (его читает options при ручном
      // экспорте). undefined у полного снимка → ключей нет, прежние снимки байтово те же.
      partial: (typeof aiCmExportPartialView === 'function') ? aiCmExportPartialView(snapPartHist).partial : ((snapPartHist && snapPartHist.partial === true) ? true : undefined),
      partialReason: (typeof aiCmExportPartialView === 'function')
        ? aiCmExportPartialView(snapPartHist).partialReason : ((snapPartHist && snapPartHist.partial === true) ? ((snapPartHist.partialReason) || 'incomplete') : undefined),
      messages: msgsWrite
    };
    var histPatch: Record<string, any> = { aiCmHistory: histSnapshot };
    histPatch['aiCmHistory:' + window.location.hostname] = aiCmHostHistoryRecord(histSnapshot);
    chrome.storage.local.set(histPatch);
  } catch (e) { debugLog('log', '[AI CM][export] silent-catch aiCmWriteCurrentHistory: ' + ((e instanceof Error && e.message) || String(e))); }
}
function aiCmFlushDeferredHistWrite(cid: string | null, reason: string): void {
  try {
    var p = aiCmPendingHistWrite;
    if (!p) return;
    if (cid && p.convId !== cid) return;
    if (reason !== 'timeout' && !(baseComplete === true && !aiCmLoaderRunningByConv[p.convId])) return;
    clearTimeout(p.timer);
    aiCmPendingHistWrite = null;
    debugLog('log', '[AI CM][export] deferred flushed reason=' + reason + ' convId=' + p.convId);
    // O-22 (диагностика, только измерение): каждый флаш отложенной записи — с histKey и
    // ТЕКУЩИМ lastHistoryWroteKey. Гипотеза F4-b: aiCmWriteCurrentHistory НЕ читает
    // lastHistoryWroteKey, поэтому запись ниже дедуп-ключ content.js:1686-1688 не проверяет —
    // в логе это видно как повтор histKey при неизменившемся lastKey.
    try {
      if (typeof aiCmDiagLine === 'function') {
        aiCmDiagLine('o22-deferred-flush', {
          ts: Date.now(),
          convId: p.convId || '(none)',
          histKey: (typeof baseCount === 'number' ? baseCount : 0) + '|' + ((typeof baseText === 'string' && baseText) ? baseText.length : 0),
          lastKey: (typeof lastHistoryWroteKey !== 'undefined') ? lastHistoryWroteKey : undefined,
          reason: reason || '(none)',
          baseSeen: (typeof baseSeen !== 'undefined' && baseSeen === true) ? 1 : 0,
          'baseComplete': (typeof baseComplete !== 'undefined' && baseComplete === true) ? 1 : 0
        });
      }
    } catch (eO22e) { }
    aiCmWriteCurrentHistory();
  } catch (e) { debugLog('log', '[AI CM][export] silent-catch aiCmFlushDeferredHistWrite: ' + ((e instanceof Error && e.message) || String(e))); }
}
function aiCmScheduleDeferredHistWrite(cid: any): void {
  try {
    aiCmCancelDeferredHistWrite(); // один отложенный снапшот за сессию — свежий важнее
    debugLog('log', '[AI CM][export] deferred until base-complete convId=' + cid +
      ' loader=' + !!aiCmLoaderRunningByConv[String(cid)] + ' baseComplete=' + baseComplete);
    var p: any = { convId: cid, timer: null };
    function fireDeferredTimeout() {
      if (aiCmPendingHistWrite !== p) return;
      // v1.13.1: при скрытой вкладке «как есть» НЕ экспортируем — переносим deferred.
      // После разлока visibilitychange перезапустит досбор и база докрутится до начала;
      // фолбэк «счётчик стабилен» срабатывает только при видимой вкладке.
      if (document.visibilityState !== 'visible') {
        p.timer = setTimeout(fireDeferredTimeout, 60000);
        debugLog('log', '[AI CM][export] deferred-wait-visible convId=' + cid +
          ' (вкладка скрыта — таймаут перенесён, экспорт как есть отложен)');
        return;
      }
      aiCmPendingHistWrite = null;
      // v55: SPA-переход за время defer → convId таймера не совпал с текущим чатом:
      // НЕ экспортируем (иначе уйдёт история предыдущего разговора), лог reason=stale-conv.
      var curCid = getCurrentConvId() || '';
      if (curCid && cid !== curCid) {
        debugLog('log', '[AI CM][export] deferred-timeout skip reason=stale-conv timerConv=' +
          cid + ' current=' + curCid);
        return;
      }
      // v53: ручной экспорт ждёт base-complete до 60с, затем «как есть» с логом
      debugLog('log', '[AI CM][export] deferred-timeout(60s), exporting as-is convId=' + cid +
        ' pendingCursor=' + (aiCmCursorLiveByConv[String(cid)] ? '1' : '0') +
        ' baseComplete=' + (baseComplete === true ? '1' : '0'));
      // v64: честная маркировка as-is экспорта — при baseComplete=0 база не подтверждена,
      // histSnapshot получает isLowConfidenceBase=true → v63-префикс [LOW CONFIDENCE]_.
      if (baseComplete !== true) {
        try {
          aiCmLowConfidenceByConv[cid] = true;
          if (lastEmitConvId && lastEmitConvId !== cid) aiCmLowConfidenceByConv[lastEmitConvId] = true;
        } catch (eLc64) { debugLog('log', '[AI CM][export] silent-catch aiCmScheduleDeferredHistWrite(fireDeferredTimeout/lowConf): ' + ((eLc64 instanceof Error && eLc64.message) || String(eLc64))); }
        debugLog('log', '[AI CM][export] as-is baseComplete=0 → isLowConfidenceBase=true convId=' + cid);
      }
      // O-50 (ДИАГНОСТИКА — только измерение; гейты, порядок, байты и поведение не меняются):
      // auto-timeout-путь 60с «как есть». Живой симптом 15:20:35.756–757: строка
      // `deferred-timeout(60s), exporting as-is` есть, эмит 4 сообщений есть — а `download
      // trigger` в логе НЕТ и файла `[LOW CONFIDENCE]_...-15-20.txt` нет. Строка фиксирует
      // ФАКТ: этот путь пишет СНИМОК истории (chrome.storage) и точкой скачивания НЕ является
      // (автоэкспортное скачивание живёт ровно в `aiCmAutoExportStartDownload`, ручное — в
      // options.js/print.js). Печать — только под гейтом aiCmDebug (канонический aiCmDiagLine);
      // хелпера нет (Node/срез-песочницы) → строки нет, поведение прежнее (typeof-гард).
      // Кандидат в отдельный дефект: «auto-timeout as-is» ожидается владельцем как выдача файла.
      try {
        if (typeof aiCmDiagLine === 'function') {
          aiCmDiagLine('o50-timeout-download', {
            ts: Date.now(),
            convId: cid,
            path: 'deferred-timeout-60s',
            asIs: (baseComplete !== true) ? 1 : 0,
            baseComplete: (baseComplete === true) ? 1 : 0,
            snapshot: 'write-current-history',
            download: 'absent',
            reason: 'no-download-point-on-timeout-path',
            fired: (typeof autoExportFired === 'object' && autoExportFired && autoExportFired[String(cid)] === 1) ? 1 : 0,
            dlNames: (typeof aiCmAutoExportNamesUsed === 'object' && aiCmAutoExportNamesUsed) ? Object.keys(aiCmAutoExportNamesUsed).length : 0
          });
        }
      } catch (eO50d) { }
      try { aiCmWriteCurrentHistory(); } catch (eW) { debugLog('log', '[AI CM][export] silent-catch aiCmScheduleDeferredHistWrite(fireDeferredTimeout/export): ' + ((eW instanceof Error && eW.message) || String(eW))); }
    }
    p.timer = setTimeout(fireDeferredTimeout, 60000);
    aiCmPendingHistWrite = p;
  } catch (e) { debugLog('log', '[AI CM][export] silent-catch aiCmScheduleDeferredHistWrite: ' + ((e instanceof Error && e.message) || String(e))); }
}


function loadAutoExportSettings(): void {
  try {
    if (!isExtensionValid() || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(['aiCmAutoExport', 'aiCmAutoExportPct', 'aiCmAutoExportFmt'], function (data: AiCmStorageData) {
      try {
        data = data || {};
        // v1.19.2 (M-13c): НОРМАЛИЗАЦИЯ ФЛАГА — нет БУЛЕВА enabled в загруженном объекте →
        // enabled=false И обязательная строка в логе. Тихий выход запрещён: дефект 13.09 17:33
        // (тред /search/5fe65fcb, галка включена, порог 20, baseComplete=true, cid непустой)
        // выглядел именно так — модуль автоэкспорта не сказал ни слова, потому что флаг потерялся
        // в storage при сохранении порога из попапа (M-13a), а этот путь молчал.
        if (typeof data.aiCmAutoExport !== 'boolean') {
          autoExportSettings.enabled = false;
          if (!aiCmAutoExportFlagMissingLogged) {
            aiCmAutoExportFlagMissingLogged = true;
            // console.log (а не debugLog): строка видна всегда, как «[byok] настройки загружены» —
            // «Подробные логи» для диагностики потери флага не требуются. Антиспам — одна строка
            // на эпизод «флага нет» (повторные onChanged-перезагрузки не дублируют её).
            console.log('[AI CM][auto-export] настройки: флаг enabled отсутствует — автоэкспорт выключен');
          }
        } else {
          aiCmAutoExportFlagMissingLogged = false; // флаг вернулся — следующий эпизод снова виден
          autoExportSettings.enabled = data.aiCmAutoExport === true;
        }
        var p = parseInt(data.aiCmAutoExportPct, 10);
        autoExportSettings.pct = (!isNaN(p) && p >= 1 && p <= 100) ? p : 90; // v65: 1–100
        // v1.18 (F4): селектор формата общий для всех сайтов — txt | md | json.
        var fmtRaw = data.aiCmAutoExportFmt;
        autoExportSettings.fmt = (fmtRaw === 'md' || fmtRaw === 'json') ? fmtRaw : 'txt';
      } catch (eParse) {
        debugLog('error', '[AI CM][auto-export] parse settings error:', eParse);
      }
    });
    try {
      chrome.storage.onChanged.addListener(function (changes: AiCmStorageChanges, areaName: string) {
        if (areaName !== 'local') return;
        if (changes.aiCmAutoExport || changes.aiCmAutoExportPct || changes.aiCmAutoExportFmt) {
          loadAutoExportSettings();
        }
      });
    } catch (eL) {}
  } catch (e) {
    debugLog('error', '[AI CM][auto-export] load settings error:', e);
  }
}
// ===== O-7: загрузка тумблера «Включать reasoning и инъекции DeepSeek++ в экспорт» =====
// Отдельный ключ chrome.storage.local (aiCmIncludeHiddenInExport) и ОТДЕЛЬНЫЙ загрузчик:
// чтение настроек автоэкспорта (loadAutoExportSettings) не тронуто ни строкой — его
// сигнатура, набор ключей и строка нормализации флага запинены (M-13). Default ВЫКЛ:
// отсутствие ключа/не-булево значение — тот же текущий экспорт, что и раньше.
function loadExportHiddenSetting(): void {
  try {
    if (!isExtensionValid() || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(['aiCmIncludeHiddenInExport'], function (data: AiCmStorageData) {
      try {
        aiCmIncludeHiddenInExport = !!(data && data.aiCmIncludeHiddenInExport === true);
      } catch (eParse7) { }
    });
    try {
      chrome.storage.onChanged.addListener(function (changes: AiCmStorageChanges, areaName: string) {
        if (areaName !== 'local') return;
        if (changes.aiCmIncludeHiddenInExport) {
          aiCmIncludeHiddenInExport = (changes.aiCmIncludeHiddenInExport.newValue === true);
        }
      });
    } catch (eL7) {}
  } catch (e7) {
    debugLog('error', '[AI CM][export] include-hidden setting load error:', e7);
  }
}
// ========== v1.18 (F2/F5): GSA — идентификатор разговора и probe-полнота ==========
// convId автоэкспорта. У GSA надёжного id в URL нет (extractConvIdFromUrl → ''), поэтому
// идентификатором разговора служит threadId снапшота (detail.threadId → lastThreadId):
// он попадает и в ключ латча (site+convId), и в диагностику. Прочие сервисы — URL-id 1:1.
function aiCmAutoExportConvId(): string {
  try {
    var urlCid = getCurrentConvId() || '';
    var site = (currentAdapter && currentAdapter.siteName) || '';
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    if (P && typeof P.resolveAutoExportConvId === 'function') {
      return P.resolveAutoExportConvId(site, urlCid, lastThreadId || '') || '';
    }
    return urlCid;
  } catch (e) { return getCurrentConvId() || ''; }
}
// ===== O-43: монотонный латч сетевой полноты GSA — писатель и читатель =====
// писатель: core/content.js, слушатель 'ai-cm-full-history' — на КАЖДЫЙ сетевой эмит
// с detail.historyComplete===true (единственная точка вердикта полноты, v1.18/F1).
// читатель: maybeAutoExport → state.gsaNetworkCompleteLatch.
// Литерал 'google_search' стоит в каждой функции намеренно (как в content.js-предикатах
// O-27/O-35): срез-песочницы тестов вырезают функцию по имени (fnDecl) и исполняют её
// в одиночку, где файловые константы модуля не видны — в браузере контент-скрипты делят
// общий лексический скоуп, а в node-тесте module-scope модуля не разделяется.
// Смена треда — единственный сброс (core/widget.js:resetConversationState): карта латча
// чистится, когда threadId снаффнутого DOM отличается от треда последнего сброса.
// Смена «пусто → тред» на холодном входе — тоже смена (state.js: прежнее состояние
// документа права на файл не даёт, ср. O-27/c). Сброс идемпотентен.
function aiCmGsaNetworkCompleteReset(threadId?: string | null): boolean {
  try {
    var tid = (threadId === undefined || threadId === null) ? '' : String(threadId);
    var prev = (typeof aiCmGsaNetworkCompleteThreadId === 'string') ? aiCmGsaNetworkCompleteThreadId : null;
    if (prev !== null && prev === tid) return false; // тред не менялся — латч жив (монотонность)
    var cleared = 0;
    if (typeof aiCmGsaNetworkCompleteLatch === 'object' && aiCmGsaNetworkCompleteLatch) {
      for (var k in aiCmGsaNetworkCompleteLatch) {
        if (Object.prototype.hasOwnProperty.call(aiCmGsaNetworkCompleteLatch, k)) delete aiCmGsaNetworkCompleteLatch[k];
      }
      cleared = 1;
    }
    aiCmGsaNetworkCompleteThreadId = tid;
    // O-43 (диагностика): сброс монотонного латча — прежний и новый тред и факт очистки карты.
    if (typeof aiCmDiagLine === 'function') {
      aiCmDiagLine('gsa-latch', { point: 'reset', tid: tid, prev: String(prev), cleared: cleared });
    }
    return true;
  } catch (e) { return false; }
}
// Взвод: ид — ровно тот же, что у читателя и у латча fired (aiCmAutoExportConvId), чтобы
// ключ не разъехался при пустом detail.threadId; fallback — threadId снимка.
function aiCmGsaNetworkCompleteSet(threadId?: string | null, siteOverride?: string | null): boolean {
  try {
    // BUG-L: явный сайт с моста — адаптер может быть ещё не назначен в момент complete=1,
    // и тогда гейт по currentAdapter молча терял взвод латча (поздний open оставлял файл partial).
    var site = siteOverride || (currentAdapter && currentAdapter.siteName) || '';
    if (site !== 'google_search') return false;
    var tid = (threadId === undefined || threadId === null) ? '' : String(threadId);
    var cid = aiCmAutoExportConvId() || tid;
    if (!cid) return false;
    if (typeof aiCmGsaNetworkCompleteLatch !== 'object' || !aiCmGsaNetworkCompleteLatch) return false;
    aiCmGsaNetworkCompleteLatch[site + '|' + cid] = 1;
    // O-43 (диагностика): взвод монотонного латча — по какому разговору и каким ключом.
    if (typeof aiCmDiagLine === 'function') {
      aiCmDiagLine('gsa-latch', { point: 'set', cid: cid, key: site + '|' + cid });
    }
    return true;
  } catch (e) { return false; }
}
// Чтение: true — по этому разговору сеть ОДНАЖДЫ отдала полную историю (и с тех пор
// вердикт не регрессировал по-настоящему: последующие эмиты с historyComplete=0 не считаются).
function aiCmGsaNetworkCompleteIs(site: string, cid: string | null): boolean {
  try {
    if (site !== 'google_search') return false; // прочие сервисы латч не читают вовсе
    if (!cid) return false;
    if (typeof aiCmGsaNetworkCompleteLatch !== 'object' || !aiCmGsaNetworkCompleteLatch) return false;
    return aiCmGsaNetworkCompleteLatch[site + '|' + cid] === 1;
  } catch (e) { return false; }
}
// v1.18 (F5): состояние probe-полноты GSA (MAIN → ISOLATED, CustomEvent
// 'ai-cm-gsa-probe-state'). Нужно ТОЛЬКО для ярлыка причины skip: probe-running,
// пока вердикта классификатора ещё нет. Сам вердикт полноты — baseComplete (один).
// BUG-I: probe-running — это TTL-состояние, а не вечный флаг. Зависший probe (busy/fetch-hang)
// не должен навсегда удерживать снимок: по истечении TTL флаг считается снятым.
var PROBE_TTL_MS = 15000;
var aiCmGsaProbeByThread: Record<string, number> = {};    // threadId -> timestamp запуска (0 = не в полёте)
var aiCmGsaProbeRunning = false;  // последнее состояние (фолбэк для пустого convId)
window.addEventListener('ai-cm-gsa-probe-state', function (/** @type {CustomEvent} */ ev) {
  try {
    var d = ev && (ev as CustomEvent).detail;
    if (!d) return;
    aiCmGsaProbeRunning = d.running === true;
    if (d.threadId) aiCmGsaProbeByThread[d.threadId] = aiCmGsaProbeRunning ? Date.now() : 0;
  } catch (eGsaProbe) { }
});
function aiCmGsaProbeRunningFor(cid: string | null): boolean {
  try {
    if (cid) {
      // BUG-I: неизвестный непустой cid больше не падает в глобальный флаг —
      // иначе чужой зависший probe удерживал бы снимок другого треда.
      var v = aiCmGsaProbeByThread[cid];
      return v > 0 && (Date.now() - v) < PROBE_TTL_MS;
    }
    return aiCmGsaProbeRunning === true;
  } catch (e) { return false; }
}
// ===== O-29 (Low): лог-строки автоэкспорта — печать ТОЛЬКО на смену состояния =====
// Живой симптом (GSA под гейтом aiCmDebug): пара «latch kept reason=spa-entry» /
// «skip reason=already-fired|not-complete» печаталась каждую секунду непрерывно — обе строки
// печатались на КАЖДЫЙ вердикт (повтор той же причины: already-fired/below-threshold вообще
// без антиспама), а не на смену состояния. Латч — aiCmAutoExportLastLogState (core/state.js,
// family → сигнатура); здесь — читатель/писатель. Только логи: вердикт гейта, латчи fired,
// пороги и байты файла не затрагиваются.
function aiCmAutoExportLogOnChange(family: string, key?: string | null) { // family/key: string; типы в сигнатуре (stripTypes снимает аннотации до fnDecl-среза)
  var self: any = aiCmAutoExportLogOnChange;
  try {
    var f = String(family || '');
    var k = (key === undefined || key === null) ? '' : String(key);
    var st = (typeof aiCmAutoExportLastLogState === 'object' && aiCmAutoExportLastLogState)
      ? aiCmAutoExportLastLogState : null;
    if (!st) {
      // срез-песочница без общего состояния (core/state.js): латч живёт на самой функции —
      // без глобалов и без протечки состояния между песочницами.
      if (!self.__state) self.__state = Object.create(null);
      st = self.__state as Record<string, string>;
    }
    if (st[f] === k) return false;  // та же сигнатура состояния — молчание (O-29)
    st[f] = k;
    return true;
  } catch (e) { return true; }
}
// O-29: бит «латч fired этого разговора взведён» — часть сигнатуры состояния: после файра та
// же причина печатается снова РОВНО ОДИН раз (первый skip после fired). Функция только ЧИТАЕТ
// существующие латчи (O-38 once-латч + in-memory autoExportFired по ключу 'site|convId'),
// ничего не пишет и ни на что не влияет.
function aiCmAutoExportLogFiredBit(site: string, cid: string | null): number {
  try {
    var c = (cid === undefined || cid === null) ? '' : String(cid);
    if (!c) return 0;
    var k = String(site || '') + '|' + c;
    if (typeof aiCmAutoExportFiredOnce === 'object' && aiCmAutoExportFiredOnce && aiCmAutoExportFiredOnce[k] === 1) return 1;
    if (typeof autoExportFired === 'object' && autoExportFired && autoExportFired[k] === 1) return 1;
    return 0;
  } catch (e) { return 0; }
}
// v1.18 (F5): единая tagged-строка логов автоэкспорта GSA. Антиспам — как у
// not-complete в общем пути: не чаще 1 раза на разговор для причин отсутствия полноты.
// O-29: остальные причины (already-fired, below-threshold) — тоже не чаще 1 раза, но по
// правилу «на смену состояния»: сигнатура = разговор + причина + бит латча fired.
function aiCmGsaAutoExportSkipLog(reason: string, cid: string | null, percentage: number): void {
  try {
    if (reason === 'not-complete' || reason === 'probe-running') {
      var k = 'gsa:' + cid;
      if (notCompleteLogged[k]) return;
      notCompleteLogged[k] = 1;
    } else if (reason === 'not-chat-page' || reason === 'no-messages' || reason === 'empty-base') {
      // O-27 (b/c): страница без чата / пустая база — причина печатается один раз на
      // разговор и причину (иначе на сервисной странице строка шла бы каждую секунду).
      var k27 = 'gsa27:' + reason + ':' + cid;
      if (notCompleteLogged[k27]) return;
      notCompleteLogged[k27] = 1;
    }
    // O-29: печать — только на смену состояния. Хелперы того же модуля, вызов под
    // typeof-гардом — конвенция срез-песочниц тестов (O-33); без них поведение прежнее.
    if (typeof aiCmAutoExportLogOnChange === 'function') {
      var firedBit = (typeof aiCmAutoExportLogFiredBit === 'function')
        ? aiCmAutoExportLogFiredBit('google_search', cid) : 0;
      if (!aiCmAutoExportLogOnChange('gsa-skip',
          'google_search|' + cid + '|' + reason + '|fired=' + firedBit)) {
        return;
      }
    }
    debugLog('log', '[AI CM][auto-export] site=google_search skip reason=' + reason +
      ' convId=' + cid + ' pct=' + percentage +
      ' probeRunning=' + (aiCmGsaProbeRunningFor(cid) ? '1' : '0'));
  } catch (e) { }
}
// =============================================================================
// O-16: DeepSeek — защита от записи файла на ЖИВОМ SSE-стриме.
// Симптом (живой прогон): файл автоэкспорта (histSource=memory) обрывался на полуслове
// в последнем ответе ассистента, хотя сеть уже отдала полный текст (лог базы 29255
// символов против усечённого файла).
// Причина: memory-база ISOLATED-мира (lastBaseTexts) — это последний EMIT
// ai-cm-full-history. Пока MAIN-перехватчик DeepSeek читает тело ответа completion,
// последний EMIT может нести ещё НЕ ДОПИСАННЫЙ ход ассистента — запись файла по такой
// базе фиксирует обрыв. Проверка состояния потока — синхронный мост CustomEvent
// (тот же приём, что у Gemini-моста turnsMap):
//   probe 'ai-cm-deepseek-stream-probe' → '...-probe-response' {convId, active, turnFinished};
//   flush 'ai-cm-deepseek-stream-flush' — принудительный финал незакрытого буфера.
// Поведение: автоэкспорт ОТКЛАДЫВАЕТСЯ (дебаунс), пока стрим активен, и стреляет по
// факту завершения потока (EMIT полного хода + повторный гейт); ручной экспорт сначала
// флашит буфер, чтобы в файл ушло всё принятое. Прочие сервисы не затронуты: мост
// отвечает только в MAIN-мире chat.deepseek.com.
var AI_CM_DS_STREAM_DEFER_MS = 800;    // дебаунс отложенного автоэкспорта
var AI_CM_DS_STREAM_DEFER_MAX = 150;   // ≈2 мин; дальше буфер флашим принудительно
var aiCmDsStreamDeferByConv: Record<string, number> = {};      // cid -> число отложек
var aiCmDsStreamDeferLogged: Record<string, number> = {};      // cid -> 1 (антиспам строки defer)
var aiCmDsStreamFlushLogged: Record<string, number> = {};      // cid -> 1 (антиспам строки stream-flush)

// Синхронный запрос состояния живого SSE-потока DeepSeek (MAIN-мир перехватчика).
function aiCmDeepseekStreamProbe(): any {
  try {
    var resp = null;
    var h = function (ev: Event) { resp = (ev as CustomEvent).detail; };
    window.addEventListener('ai-cm-deepseek-stream-probe-response', h, { once: true });
    window.dispatchEvent(new CustomEvent('ai-cm-deepseek-stream-probe'));
    window.removeEventListener('ai-cm-deepseek-stream-probe-response', h);
    return resp;
  } catch (e) { return null; }
}
// Активен ли стрим ИМЕННО этого чата. Прочие сервисы/чаты → false (поведение 1:1).
function aiCmDeepseekStreamActiveFor(cid: string | null): boolean {
  try {
    if (((currentAdapter && currentAdapter.siteName) || '') !== 'deepseek') return false;
    var snap = aiCmDeepseekStreamProbe();
    if (!snap || snap.active !== true) return false;
    if (snap.convId && cid && String(snap.convId) !== String(cid)) return false;
    return true;
  } catch (e) { return false; }
}
// Принудительный сброс незакрытого SSE-буфера DeepSeek в memory-базу (ручной экспорт).
function aiCmFlushLiveStreamForExport(cid: string | null): boolean {
  try {
    if (!aiCmDeepseekStreamActiveFor(cid)) return false;
    window.dispatchEvent(new CustomEvent('ai-cm-deepseek-stream-flush'));
    if (cid && !aiCmDsStreamFlushLogged[cid]) {
      aiCmDsStreamFlushLogged[cid] = 1;
      debugLog('log', '[AI CM][auto-export] stream-flush convId=' + cid + ' reason=manual');
    }
    return true;
  } catch (e) { return false; }
}
// Гейт автоэкспорта: стрим жив → файл НЕ пишем, откладываем дебаунсом. true = отложено.
function aiCmDeferAutoExportOnLiveStream(cid: string | null, percentage: number): boolean {
  try {
    if (!cid) return false;
    if (!aiCmDeepseekStreamActiveFor(cid)) return false;
    var n = (aiCmDsStreamDeferByConv[cid] || 0) + 1;
    aiCmDsStreamDeferByConv[cid] = n;
    if (n > AI_CM_DS_STREAM_DEFER_MAX) {
      // Патологически долгий стрим: не ждём вечно — флашим буфер и пишем то, что пришло.
      aiCmDsStreamDeferByConv[cid] = 0;
      aiCmFlushLiveStreamForExport(cid);
      debugLog('log', '[AI CM][auto-export] stream-flush convId=' + cid +
        ' reason=defer-cap defers=' + AI_CM_DS_STREAM_DEFER_MAX);
      return false;
    }
    if (!aiCmDsStreamDeferLogged[cid]) {
      aiCmDsStreamDeferLogged[cid] = 1;
      debugLog('log', '[AI CM][auto-export] defer reason=stream-active convId=' + cid +
        ' pct=' + percentage + ' ms=' + AI_CM_DS_STREAM_DEFER_MS + ' histSource=memory');
    }
    setTimeout(function () {
      try {
        if (!cid || cid !== aiCmAutoExportConvId()) return;  // чат сменился — отложка неактуальна
        maybeAutoExport(percentage);
      } catch (eR) { swallowSoft(eR, 'export:aiCmDeferAutoExportOnLiveStream-timer'); }
    }, AI_CM_DS_STREAM_DEFER_MS);
    return true;
  } catch (e) { return false; }
}

// O-33 (Medium): вердикт гейта base-pending = база ещё DOM-оценка (сетевой снимок не пришёл).
// Лог этой причины — РОВНО ОДНА строка на СМЕНУ состояния (урок O-29: непрерывная серия
// DRAW с тем же вердиктом не спамит). Трекер — объект состояния content-скриптов; в
// source-песочницах тестов его нет — доступ только через typeof-гард (поведение 1:1).
var aiCmAutoExportSkipReasonState = { reason: '' };
// O-33: печать причины base-pending каноническим aiCmDiagLine под гейтом aiCmDebug
// (прецедент O-27/O-32, utils/debug.ts). Гейт выключен → НИ ОДНОЙ строки; функция только
// читает уже посчитанные значения и на поведение/байты файла не влияет никогда.
function aiCmAutoExportBasePendingLog(cid: string | null, percentage: number): void {
  try {
    if (typeof aiCmDiagLine !== 'function') return;
    var site = (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) || '';
    aiCmDiagLine('auto-export', {
      point: 'maybeAutoExport',
      verdict: 'skip',
      reason: 'base-pending',
      site: site,
      convId: cid,
      pct: percentage,
      baseSeen: (typeof baseSeen !== 'undefined' && baseSeen === true) ? 1 : 0,
      baseComplete: (typeof baseComplete !== 'undefined' && baseComplete === true) ? 1 : 0
    });
  } catch (eBp) { }
}
// =============================================================================
// O-43 (ДИАГНОСТИКА, только измерение): точка ПРИНЯТИЯ РЕШЕНИЯ maybeAutoExport —
// histSource (сеть/память), msgs, textLen, baseComplete и ts ОДНОЙ строкой.
//
// Зачем: живой дефект 21:15:04.533 — файл записан по memory-базе (22 msgs, textLen=31541)
// за 262 мс ДО принятия сетевой базы (32 msgs, textLen=58989, ts принятия 21:15:04.795).
// Чтобы измерить дельту и увидеть, на каком состоянии базы сработал порог, нужен ts+срез
// базы РОВНО в точке решения; строка взятого ранее снимка (o22-svc-emit / gsa-base-accept)
// этого не даёт, если между снимком и решением был ещё DRAW.
//
// Контракт инструментирования (поведение не меняется):
//   - читает ТОЛЬКО уже посчитанные значения (baseSeen/baseCount/baseText/lastBaseTexts);
//   - histSource — производное, НЕ новое состояние: baseSeen=true (сетевой снимок принят
//     слушателем ai-cm-full-history) → 'network'; иначе → 'memory' (текст ISOLATED-мира без
//     сетевого снимка: DOM-адаптер/восстановленная лента). Тот же признак, что у строки
//     файра (export-manager.js: histSource=memory) и у гейта base-pending (O-33);
//   - netLatch (O-43) — тот же вердикт монотонного латча сетевой полноты, который получает
//     гейт (aiCmGsaNetworkCompleteIs): видно, сработал ли порог по латчу после регрессии
//     baseComplete 1→0;
//   - печать только под гейтом aiCmDebug (aiCmDiagLine), хелпера нет (срез-песочницы
//     тестов) → вызова нет вовсе (typeof-гард), поведение 1:1;
//   - ни одна ветка/порог/латч не тронуты: вызов стоит перед единственным return'ом
//     «skip» и перед вызовом doAutoExportDownload, ничего не возвращает и не меняет.
// =============================================================================
function aiCmAutoExportDecisionDiag(percentage: number, verdictSkip: boolean, reason?: string): boolean {
  try {
    if (typeof aiCmDiagLine !== 'function') return false;
    var site = (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) || '';
    var memMsgs = (typeof lastBaseTexts !== 'undefined' && Array.isArray(lastBaseTexts)) ? lastBaseTexts.length : 0;
    var memTextLen = (typeof baseText === 'string') ? baseText.length : 0;
    if (memTextLen === 0 && typeof lastBaseTexts !== 'undefined' && Array.isArray(lastBaseTexts)) {
      memTextLen = lastBaseTexts.join('\n').length;
    }
    var netLatchNow = (typeof aiCmGsaNetworkCompleteIs === 'function')
      ? (aiCmGsaNetworkCompleteIs(site, aiCmAutoExportConvId() || '') === true) : false;
    // Источник ТЕЛА файла в этой же точке — РОВНО вердикт пайплайна v82 (D2)
    // pickExportSource(baseSeen, texts.length>0); хелпера нет (срез-песочницы) → поле не печатаем.
    var fileSource;
    try {
      var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
      if (P && typeof P.pickExportSource === 'function') {
        fileSource = P.pickExportSource(baseSeen === true, memMsgs > 0);
      }
    } catch (eSrc) { fileSource = undefined; }
    aiCmDiagLine('auto-export-decision', {
      ts: Date.now(),
      point: 'maybeAutoExport',
      site: site,
      convId: aiCmAutoExportConvId() || '',
      verdict: (verdictSkip === true) ? 'skip' : 'fire',
      reason: (verdictSkip === true) ? (reason || '') : 'threshold',
      pct: percentage,
      histSource: (typeof baseSeen !== 'undefined' && baseSeen === true) ? 'network' : 'memory',
      fileSource: fileSource,
      baseSeen: (typeof baseSeen !== 'undefined' && baseSeen === true) ? 1 : 0,
      baseComplete: (typeof baseComplete !== 'undefined' && baseComplete === true) ? 1 : 0,
      // O-43: полнота читается гейтом из монотонного латча (см. aiCmGsaNetworkCompleteIs):
      // histSource=memory в момент файра — признак ухода файла по памяти, а не по сети.
      netLatch: netLatchNow,
      msgs: (typeof baseCount === 'number') ? baseCount : 0,
      memMsgs: memMsgs,
      textLen: memTextLen
    });
    return true;
  } catch (eDec) { return false; }
}

// O-54: неполнота базы в середине курсорной пагинации (O-53). Сетевой снимок уже пришёл
// (baseSeen), но полноты нет (historyComplete=false → baseComplete=false) — автоэкспорт
// обязан ждать честного финального снимка. R1: мягкий финал (time-cap/page-cap/no-gain)
// приходит сюда булевым partialSoft=true — база неполная, но продолжать нечем, экспорт
// разрешён с [LOW CONFIDENCE]_. Предикат сайта живёт здесь, рядом с остальными:
// в emit-пайплайн имена платформ не проникают (пин O-37). Прочие сайты — всегда false.
// 4-й аргумент аддитивен: старый 3-аргументный вызов (partialSoft === undefined) → true.
function aiCmHistoryPaginationIncomplete(site: string, baseSeen: boolean, baseComplete: boolean, partialSoft?: boolean): boolean {
  return site === 'qwen' && baseSeen === true && baseComplete !== true && partialSoft !== true;
}

function maybeAutoExport(percentage: number): void {
  try {
    var s = autoExportSettings;
    if (!s || s.enabled !== true) return;
    // v1.18 (F2): convId автоэкспорта — URL-id, а для GSA threadId (site+convId = ключ латча)
    var cid = aiCmAutoExportConvId();
    if (cid !== autoExportLastConvId) {
      // гистерезис: смена чата — сброс антиспам-флага not-complete.
      // v44: autoExportFired НЕ стираем — он keyed по convId и переживает SPA-уход/возврат
      // того же чата в пределах сессии (сброс только при полной загрузке страницы);
      // гистерезис −10 ниже по-прежнему удаляет запись для ретрива внутри одного чата.
      notCompleteLogged = {};
      autoExportLastConvId = cid;
    }
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    var siteName = (currentAdapter && currentAdapter.siteName) || '';
    // S2: per-site порог 'aiCmAutoExportPct_<siteName>' (например aiCmAutoExportPct_chatgpt)
    // переопределяет глобальный autoExportSettings.pct для этого сайта; отсутствует —
    // глобальный. Кламп [1,100], финальный фолбэк 90 (utils/export-emit-pipeline.ts).
    var perSiteThr = (typeof autoExportPctBySite === 'object' && autoExportPctBySite) ? autoExportPctBySite[siteName] : undefined;
    var threshold = (P && typeof P.effectiveAutoExportThreshold === 'function')
      ? P.effectiveAutoExportThreshold(s.pct, perSiteThr)
      : ((typeof s.pct === 'number' && s.pct >= 1 && s.pct <= 100) ? s.pct : 90); // v82 (D4): кламп [50,99] убран — v65 допускает 1–100
    if (typeof percentage !== 'number' || !(percentage >= 0)) return;
    // v82 (D7): pct сохраняем ТОЛЬКО из достоверного источника (сеть baseSeen=true
    // или Gemini). Транзиентный DOM-pct (baseSeen=false, не-Gemini) НЕ перезаписывает
    // autoExportLastPct — иначе 0→1 re-check при возврате в чат стреляет отравленным
    // pct прошлого чата (D5b) и гистерезис (v44, не трогаем) удаляет латч.
    if (baseSeen === true || siteName === 'gemini') {
      autoExportLastPct = percentage; // v42: запоминаем для re-check после стопа лоадера
    }
    // v83 (MCP-синк, корень гонки): сетевой снимок этого чата ЗАКАЗАН, но ещё не вернулся.
    // Автоэкспорт по DOM-базе запрещён: файл 218k выгружался раньше сети (12:33:02.891,
    // baseComplete=0), а пришедший корректный счёт 92k после этого резался гистерезисом
    // порога — второй экспорт не случался. Латч fired не ставится; после приёма снимка
    // слушатель ai-cm-full-history заново вызывает processAndSend → maybeAutoExport.
    if (typeof aiCmNetSnapshotPending === 'function' && aiCmNetSnapshotPending(siteName)) {
      if (!aiCmNetPendingLogged[cid]) {
        aiCmNetPendingLogged[cid] = 1;
        debugLog('log', '[AI CM][auto-export] skip reason=network-pending convId=' + cid +
          ' pct=' + percentage + ' baseComplete=' + (baseComplete === true ? '1' : '0'));
      }
      return;
    }
    // v81 (2.5): гейты автоэкспорта вынесены в чистую shouldSkipAutoExport
    // (utils/export-emit-pipeline.ts); для Gemini порядок и смысл гейтов 1:1 прежние
    // (v30.5 полнота сети, v42 лоадер, гистерезис −10 п.п., латч already-fired).
    var isGeminiSvc = siteName === 'gemini';
    // O-27 (b/c): факты ЧАТ-страницы GSA для гейта — признак чата в DOM (threadId снаффнут
    // ИЛИ чат-контейнер), число сообщений базы и длина её текста. Считаются ТОЛЬКО для
    // google_search; не переданное значение (typeof 'undefined') вердикта не меняет, поэтому
    // песочницы/прочие сайты видят прежнее поведение 1:1.
    var gsaMsgCount;
    var gsaBaseTextLen;
    var gsaChatMarker;
    var gsaNetworkLatch; // O-43: undefined вне GSA → поле не меняет вердикт прочих сервисов
    if (siteName === 'google_search') {
      gsaMsgCount = (typeof baseCount === 'number') ? baseCount : undefined;
      gsaChatMarker = (typeof aiCmGsaChatPageMarker === 'function') ? aiCmGsaChatPageMarker() : undefined;
      if (typeof baseText === 'string') {
        gsaBaseTextLen = baseText.length;
      } else if (typeof lastBaseTexts !== 'undefined' && Array.isArray(lastBaseTexts)) {
        gsaBaseTextLen = lastBaseTexts.join('\n').length;
      }
      // O-43: полнота читается НЕ из регрессирующей baseComplete, а из монотонного латча
      // сетевой полноты (взведён приёмом снимка с historyComplete=true и не снят последующими
      // эмитами того же треда с historyComplete=0). Хелпера нет (срез-песочницы тестов) →
      // false → вердикт 1:1 прежний.
      gsaNetworkLatch = (typeof aiCmGsaNetworkCompleteIs === 'function')
        ? (aiCmGsaNetworkCompleteIs(siteName, cid) === true) : false;
    }
    if (P && typeof P.shouldSkipAutoExport === 'function') {
      var verdict = P.shouldSkipAutoExport({
        enabled: s.enabled,
        percentage: percentage,
        threshold: threshold,
        baseComplete: baseComplete === true,
        baseSeen: baseSeen === true,
        loaderRunning: !!(cid && aiCmLoaderRunningByConv[cid]),
        // T1-fix#2 (v1.16.2): база из одного архива (baseCount <= archiveMsgs) полнотой
        // живого яруса не является — гейт внутри shouldSkipAutoExport (archive-pending-live).
        archiveCount: aiCmArchiveCountFor(cid),
        baseCount: baseCount,
        // v1.14.1 (O3): fired = in-memory ИЛИ session-латч (кросс-табовый)
        // O-38: + модульный латч — переживает resetConversationState (SPA-возврат)
        fired: P.getAutoExportFired(autoExportFired, siteName, cid) ||
               (typeof P.isFiredInSession === 'function' ? P.isFiredInSession(sessionFiredCache, siteName, cid) : false) ||
               (typeof aiCmAutoExportFiredOnce === 'object' && aiCmAutoExportFiredOnce && aiCmAutoExportFiredOnce[siteName + '|' + cid] === 1) || (typeof aiCmAutoExportFiredInStorage === 'function' && aiCmAutoExportFiredInStorage(cid)),
        isGemini: isGeminiSvc,
        // O-37 (A): база сервиса БЕЗ сети (qwen) — доверенная по дизайну O-35 (живой источник —
        // DOM-адаптер; признак «база адаптера принята» взведён записью source=adapter). Предикат живёт в
        // content.js (там же, где писатель признака) и вызывается typeof-гардом: в срез-
        // песочницах без него вердикт прежний, а сам гейт получает только БУЛЕВО (имя признака
        // в автоэкспорт-контур не проникает — пин v54/G). false → поведение всех платформ 1:1.
        domBaseTrusted: (typeof aiCmAutoExportTrustedBase === 'function') ? (aiCmAutoExportTrustedBase() === true) : false,
        // O-54: Qwen (O-53) — сеть базу отдала, полноты ещё нет → экспорт ждёт конца пагинации.
        // R1: soft-final (time-cap/page-cap/no-gain) снимает ожидание; typeof-гард под срез-
        // песочницы: реестра нет → partialSoft=false → поведение O-54 прежнее.
        historyIncomplete: (typeof aiCmHistoryPaginationIncomplete === 'function')
          ? aiCmHistoryPaginationIncomplete(siteName, baseSeen === true, baseComplete === true,
              (typeof aiCmPartialSoftByConv === 'object' && aiCmPartialSoftByConv)
                ? aiCmPartialSoftByConv[cid] === true : false)
          : false,
        // O-27 (b/c): сайт + факты страницы (см. shouldSkipGsaPageGuard)
        site: siteName,
        chatPageMarker: gsaChatMarker,
        msgCount: gsaMsgCount,
        baseTextLen: gsaBaseTextLen,
        // O-43: монотонный латч сетевой полноты GSA (только google_search; undefined у прочих —
        // поле опционально, вердикты шести платформ байтово прежние)
        gsaNetworkCompleteLatch: gsaNetworkLatch
      });
      // O-33 (урок O-29): причина текущего вердикта — база правила «лог base-pending
      // только на смене состояния» (previous reason ≠ base-pending). Трекер — общий
      // объект состояния content-скриптов (typeof-гард: срез-песочницы тестов).
      var skipReasonState = (typeof aiCmAutoExportSkipReasonState !== 'undefined') ? aiCmAutoExportSkipReasonState : null;
      if (verdict && verdict.skip) {
        var basePendingChanged = !skipReasonState || skipReasonState.reason !== 'base-pending';
        if (skipReasonState) skipReasonState.reason = verdict.reason;
        // гистерезис −10 п.п.: общая точка сброса латча (для всех сайтов, включая GSA) —
        // семантика v1.14.1/O3 прежняя, просто вынесена из цепочки логов ниже.
        if (verdict.reason === 'below-threshold-hysteresis') {
          P.resetAutoExportFired(autoExportFired, siteName, cid);
          // v1.14.1 (O3): session-латч снимаем вместе с L1; Шаг A.1 (security): снятие
          // идёт через SW-канал aiCmLatchRemove (прямой storage.session из вкладки убран),
          // локальный кэш правим сразу — чтобы вердикт того же хода уже видел снятый латч.
          try {
            if (typeof P.firedSessionKey === 'function') {
              aiCmLatchRemove(siteName, cid);
              var pkHys = P.firedSessionKey(siteName, cid);
              if (pkHys) delete sessionFiredCache[pkHys];
            }
          } catch (eO3hys) { swallowSoft(eO3hys, 'export:maybeAutoExport-latch-hysteresis'); }
        }
        // O-33: база — транзиентная DOM-оценка до сетевого снимка (не-Gemini, baseSeen=false).
        // Файла нет; латч fired НЕ ставится и НЕ сбрасывается (resetFired:false) — поздний
        // честный экспорт по полной сетевой базе состоится. Строка лога — одна на смену
        // состояния (aiCmDiagLine под гейтом aiCmDebug); иных строк причина не порождает
        // (в т.ч. GSA-тега: причина общая для всех не-Gemini, вердикт — один).
        if (verdict.reason === 'base-pending') {
          if (basePendingChanged && typeof aiCmAutoExportBasePendingLog === 'function') {
            aiCmAutoExportBasePendingLog(cid, percentage);
          }
          return;
        }
        // v1.18 (F5): GSA — tagged-строка лога с причиной fired/skip; причина not-complete
        // уточняется до probe-running, пока probe-полнота в полёте. Вердикт гейта ОДИН
        // (shouldSkipAutoExport выше) — здесь только формулировка причины, не новый вердикт.
        if (siteName === 'google_search') {
          var gsaReason = verdict.reason;
          if (verdict.reason === 'not-complete' && P && typeof P.notCompleteReason === 'function') {
            gsaReason = P.notCompleteReason({ site: siteName, probeRunning: aiCmGsaProbeRunningFor(cid) });
          }
          aiCmGsaAutoExportSkipLog(gsaReason, cid, percentage);
          return;
        }
        if (verdict.reason === 'not-complete') {
          // v30.5: fired НЕ ставим; лог не чаще 1 раза на convId
          if (cid && !notCompleteLogged[cid]) {
            notCompleteLogged[cid] = 1;
            debugLog('log', '[AI CM][auto-export] skip reason=not-complete convId=' + cid + ' pct=' + percentage);
          }
        } else if (verdict.reason === 'already-fired') {
          debugLog('log', '[AI CM][auto-export] skip reason=already-fired convId=' + cid);
        } else if (verdict.reason === 'loader-running') {
          debugLog('log', '[AI CM][auto-export] skip reason=loader-running convId=' + cid + ' pct=' + percentage);
        } else if (verdict.reason === 'archive-pending-live') {
          // T1-fix#2 (v1.16.2): латч fired НЕ ставится — поздний честный экспорт после
          // догрузки живой истории должен состояться. Лог не чаще 1 раза на чат.
          if (cid && !notCompleteLogged['arch:' + cid]) {
            notCompleteLogged['arch:' + cid] = 1;
            debugLog('log', '[AI CM][auto-export] skip reason=archive-pending-live convId=' + cid +
              ' baseCount=' + baseCount + ' archiveMsgs=' + aiCmArchiveCountFor(cid));
          }
        } else if (verdict.reason === 'below-threshold') {
          debugLog('log', '[AI CM][auto-export] skip reason=below-threshold convId=' + cid + ' pct=' + percentage);
        } else if (verdict.reason === 'below-threshold-hysteresis') {
          // сброс латча уже выполнен общей точкой выше — здесь только ничего не логируем
        } else if (verdict.reason === 'below-threshold-unreliable') {
          // v82 (D5): транзиентный DOM-pct (baseSeen=false) — латч НЕ трогаем, не логируем
        }
        // O-43 (ДИАГНОСТИКА, только измерение): срез базы в момент решения «skip» — видно
        // histSource/msgs/textLen/baseComplete ДО того, как база дозреет сетью. Хелпера нет
        // (срез-песочницы тестов) → вызова нет; гейт aiCmDebug выключен → ни одной строки.
        if (typeof aiCmAutoExportDecisionDiag === 'function') aiCmAutoExportDecisionDiag(percentage, true, verdict.reason);
        return;
      }
      // O-33 (урок O-29): вердикт не skip (файл разрешён) — состояние сменилось, поэтому
      // следующий base-pending в этом состоянии снова даст ровно одну строку.
      if (skipReasonState) skipReasonState.reason = '';
      if (cid) { delete notCompleteLogged[cid]; delete notCompleteLogged['gsa:' + cid]; } // полнота пришла — можно снова логировать в другом чате
      if (!cid) return;
      // v88.1 (инвариант fired): гейт курсора на пороговом входе — ДО диагностики и старта
      // скачивания (пайплайн-ветка). Латч aiCmCursorLiveByConv[cid] — зеркало «pendingCursor
      // ещё жив» из MAIN-мира (пишет слушатель ai-cm-loader-state, :1767/:1773). До v88.1 он
      // проверялся в трёх местах (late re-check :467, trim-экспорт :553, base-complete :1820),
      // но НЕ здесь: при baseComplete=1 и живом continuation-курсуре maybeAutoExport отдавал
      // усечённый файл и взводил три латча (autoExportFired / sessionFiredCache /
      // aiCmAutoExportFiredOnce), после чего поздний честный экспорт блокировался как
      // already-fired до конца сессии страницы (аппендикс v88 §2: лог fired печатал
      // pendingCursor=1 рядом с baseComplete=1). Латч fired НЕ ставится и НЕ снимается: как
      // только курсор ушёл, тот же вызов проходит гейт (контроль — R3 в tests/
      // export-manager-invariants.test.js). Строка skip — одна на чат (приём 'arch:').
      if (aiCmCursorLiveByConv[cid]) {
        if (!notCompleteLogged['cur:' + cid]) {
          notCompleteLogged['cur:' + cid] = 1;
          debugLog('log', '[AI CM][auto-export] skip reason=cursor-live convId=' + cid +
            ' pct=' + percentage + ' pendingCursor=1 baseComplete=' + (baseComplete === true ? '1' : '0'));
        }
        return;
      }
      // O-43 (ДИАГНОСТИКА, только измерение): срез базы РОВНО перед стартом скачивания —
      // ts этой строки и есть момент, к которому применялся критерий приёмки «файл содержит
      // все сообщения». Сравнение ts с ts принятия сетевой базы (gsa-net-finalize /
      // gsa-base-accept) даёт дельту memory→network по каждому чату.
      if (typeof aiCmAutoExportDecisionDiag === 'function') aiCmAutoExportDecisionDiag(percentage, false);
      doAutoExportDownload(cid, percentage, 'threshold');
      return;
    }
    // фолбэк (v81): утилита не загружена — прежний inline-гейт без изменений
    // T1-fix#2 (v1.16.2): плюс тот же архивный гейт, что и в shouldSkipAutoExport —
    // база из одного архива (baseCount <= archiveMsgs) права на экспорт не даёт.
    if (isGeminiSvc) {
      var archMsgsFb = aiCmArchiveCountFor(cid);
      if (archMsgsFb > 0 && baseCount <= archMsgsFb) {
        debugLog('log', '[AI CM][auto-export] skip reason=archive-pending-live convId=' + cid +
          ' baseCount=' + baseCount + ' archiveMsgs=' + archMsgsFb);
        return;
      }
    }
    if (baseComplete !== true) {
      if (cid && !notCompleteLogged[cid]) {
        notCompleteLogged[cid] = 1;
        debugLog('log', '[AI CM][auto-export] skip reason=not-complete convId=' + cid + ' pct=' + percentage);
      }
      return;
    }
    if (cid) delete notCompleteLogged[cid];
    if (cid && aiCmLoaderRunningByConv[cid]) {
      debugLog('log', '[AI CM][auto-export] skip reason=loader-running convId=' + cid + ' pct=' + percentage);
      return;
    }
    if (percentage < threshold - 10) {
      // v82 (D5): сброс латча только по достоверному сетевому pct
      if (baseSeen === true && cid) {
        delete autoExportFired[cid];
        // v1.14.1 (O3): session-латч снимаем вместе с L1; Шаг A.1 (security): снятие —
        // через SW-канал aiCmLatchRemove, кэш вкладки правим синхронно.
        try {
          if (P && typeof P.firedSessionKey === 'function') {
            aiCmLatchRemove(siteName, cid);
            var pkHys2 = P.firedSessionKey(siteName, cid);
            if (pkHys2) delete sessionFiredCache[pkHys2];
          }
        } catch (eO3hys2) { swallowSoft(eO3hys2, 'export:maybeAutoExport-latch-below-threshold'); }
      }
      return;
    }
    if (percentage < threshold) {
      debugLog('log', '[AI CM][auto-export] skip reason=below-threshold convId=' + cid + ' pct=' + percentage);
      return;
    }
    if (!cid) return;
    // v1.14.1 (O3): fired = in-memory ИЛИ session-латч (кросс-табовый)
    // O-38: + модульный латч — переживает resetConversationState (SPA-возврат)
    if (autoExportFired[cid] ||
        (P && typeof P.isFiredInSession === 'function' && P.isFiredInSession(sessionFiredCache, siteName, cid)) ||
        (typeof aiCmAutoExportFiredOnce === 'object' && aiCmAutoExportFiredOnce && aiCmAutoExportFiredOnce[siteName + '|' + cid] === 1) || (typeof aiCmAutoExportFiredInStorage === 'function' && aiCmAutoExportFiredInStorage(cid))) {
      debugLog('log', '[AI CM][auto-export] skip reason=already-fired convId=' + cid);
      return; // уже скачивали в этом чате
    }
    // v88.1: тот же гейт курсора на пороговом входе в фолбэк-ветке (без пайплайна): пока
    // continuation-курсор жив, файла нет и латч fired не взводится.
    if (aiCmCursorLiveByConv[cid]) {
      if (!notCompleteLogged['cur:' + cid]) {
        notCompleteLogged['cur:' + cid] = 1;
        debugLog('log', '[AI CM][auto-export] skip reason=cursor-live convId=' + cid +
          ' pct=' + percentage + ' pendingCursor=1 baseComplete=' + (baseComplete === true ? '1' : '0'));
      }
      return;
    }
    doAutoExportDownload(cid, percentage, 'threshold'); // v54: тело вынесено в хелпер
  } catch (e) {
    debugLog('error', '[AI CM][auto-export] error:', e);
  }
}
// O-36 (D3): эффективный порог автоэкспорта для ТЕКУЩЕГО сайта — РОВНО та же ось, что у
// порогового пути maybeAutoExport: per-site 'aiCmAutoExportPct_<site>' → глобальный → 90
// (кламп [1,100] делает пайплайн effectiveAutoExportThreshold, S2). Отдельная функция —
// чтобы ВТОРОЙ триггер автоэкспорта (base-complete от loader-state, v64) проверял тот же
// порог, что и первый; сам maybeAutoExport и его гейты/порядок НЕ тронуты (запинованы).
// typeof-гарды: в срез-песочницах тестов части состояния может не быть — фолбэк 90, как у
// глобального пути 1:1.
function aiCmEffectiveAutoExportThreshold(siteName: string): number {
  try {
    var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
    var s = (typeof autoExportSettings === 'object' && autoExportSettings) ? autoExportSettings : null;
    var globalPct = (s && typeof s.pct === 'number') ? s.pct : undefined;
    var perSitePct = (typeof autoExportPctBySite === 'object' && autoExportPctBySite)
      ? autoExportPctBySite[siteName || ''] : undefined;
    if (P && typeof P.effectiveAutoExportThreshold === 'function') {
      return P.effectiveAutoExportThreshold(globalPct, perSitePct);
    }
    return (typeof globalPct === 'number' && globalPct >= 1 && globalPct <= 100) ? globalPct : 90;
  } catch (eThr) { return 90; }
}
// O-11: имена файлов автоэкспорта, уже выданные расширением в этой вкладке (файл занят).
// Гард коллизии живёт в единственном источнике имени (buildAutoExportFileName): занятое
// имя получает дисамбигуатор -2, -3, … поэтому второй автоэкспорт GSA в ту же минуту
// (у GSA нет convId в URL, маска ручного экспорта минутная) больше не теряет копию.
// Ключ — ИТОГОВОЕ имя (с уже учтённым дисамбигуатором).
// O-11 (раунд 2): реестр консультируется и имя РЕЗЕРВИРУЕТСЯ СИНХРОННО в единственной
// точке старта скачивания (см. aiCmAutoExportStartDownload) — ДО старта, а не после него.
// Граница: реестр — изолированный мир страницы (как и весь ISOLATED-путь): полная
// навигация/перезагрузка страницы и вторая вкладка дают свой реестр; повторный экспорт
// ТОГО ЖЕ чата из второй вкладки и так блокирует кросс-табовый session-латч O3.
var aiCmAutoExportNamesUsed = Object.create(null);
// O-11 (раунд 2): ЕДИНСТВЕННАЯ точка старта скачивания автоэкспорта — для ВСЕХ сайтов
// (Gemini, ChatGPT, DeepSeek, google_search, Claude, Perplexity): doAutoExportDownload
// зовёт её ровно один раз, и других стартов скачивания автоэкспорта в расширении нет
// (ручной Ctrl+Shift+D дамп истории и ручной экспорт options.js — не автоэкспорт).
// Контракт точки строгий и СИНХРОННЫЙ:
//   1) реестр занятых имён консультируется ЗДЕСЬ, перед стартом: если имя успело стать
//      занятым (повторный вход/асинхронный дозапрос O-18), свободное имя выдаёт тот же
//      дисамбигуатор единственного источника имён (-2, -3, …);
//   2) имя РЕЗЕРВИРУЕТСЯ в реестре ДО старта скачивания (раньше запись шла ПОСЛЕ
//      downloadBlob — имя занималось уже после выдачи файла);
//   3) только после этого стартует скачивание.
// Байты файла, маска имени, формат и гейты не изменяются: сюда приходит уже собранный
// content. Возвращает ИТОГОВОЕ имя файла (его печатает fired-строка).
function aiCmAutoExportStartDownload(content: string, file: string, fmt: string): string {
  var Pdl = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
  var used = (typeof aiCmAutoExportNamesUsed === 'object' && aiCmAutoExportNamesUsed)
    ? aiCmAutoExportNamesUsed : null;
  // (1) синхронная консультация реестра имён
  if (used && file && Pdl && typeof Pdl.isFileNameTaken === 'function' &&
      Pdl.isFileNameTaken(used, file) && typeof Pdl.disambiguateFileName === 'function') {
    file = Pdl.disambiguateFileName(file, used);
  }
  // (2) синхронный резерв имени ДО старта скачивания
  try { if (used && file) used[file] = 1; } catch (eNameReserve) { }
  // (3) старт скачивания
  // O-27 (защитный фикс): пост-гард отказа (XSSI-префикс в первых байтах контента | пустое
  // имя файла) живёт ровно в одной точке — utils/export-text-builders.js:downloadBlob,
  // поэтому его проходит ЛЮБОЙ триггер (автоэкспорт, options, печать). Порядок и содержимое
  // O-11 не тронуты: реестр консультируется и имя резервируется синхронно ДО старта, как и
  // раньше; отказ лишь не выдаёт файл и пишет `[AI CM][diag] download-blocked reason=…`.
  var Bdl = (typeof AiCmExportBuilders !== 'undefined') ? AiCmExportBuilders : null;
  if (!Bdl || typeof Bdl.downloadBlob !== 'function') throw new Error('utils/export-text-builders.js не загружен');
  Bdl.downloadBlob(content, file, fmt === 'md' ? 'text/markdown' : (fmt === 'json' ? 'application/json' : 'text/plain;charset=utf-8'), 'autoexport');
  return file;
}
// P2-2 tail (move-only): doAutoExportDownload разложен на решение defer/ready,
// сборку снимка и старт скачивания. Тела и порядок гейтов перенесены без изменений.
type AiCmAutoExportRun = {
  cid: any;
  percentage: number;
  reason: string;
  fmt: string;
  B: import('../types/export').ExportBuildersApi;
  siteNameD: string;
  lowConfD: boolean;
  gsaModelD: string;
  autoProj: string;
  file: string;
  msgs: AiCmExportMessage[];
  histConvIdMem: string;
  histSiteMem: string;
};

type AiCmAutoExportSnapshot = {
  run: AiCmAutoExportRun;
  histSource: string;
  histConvId: string;
  textLen: number;
  content: string;
};

// Решение defer/ready: partial-барьер, files-drain, live-stream и net-sync.
// true — снимок ещё не готов, файл не пишем (латч fired не выставляется).
function aiCmAutoExportShouldDefer(cid: any, percentage: number, reason: string, netSynced?: boolean): boolean {
  // S2.3 (ADR-001, I4, D4): БАРЬЕР частичного снимка — единственная точка, до files-drain
  // и до сетевого дозапроса. Пока снимок partial, автоэкспорт не стартует: файл не
  // пишется, а латч fired (он ниже) не выставляется, поэтому после «дозревания» базы
  // обычный путь сработает как раньше. pre-trim идёт мимо гейта: это независимый
  // одноразовый экспорт по обрезке. Fail-open: читателя снимка нет (срез-песочницы)
  // или чтение бросило — поведение прежнее, файл пишется.
  if (reason !== 'pre-trim') {
    var snapPartD = null;
    try {
      snapPartD = (typeof aiCmReadContextSnapshot === 'function')
        ? aiCmReadContextSnapshot((typeof aiCmCanonicalConvId === 'function')
          ? aiCmCanonicalConvId() : (cid || '')) : null;
    } catch (ePart) { snapPartD = null; }
    if (snapPartD && snapPartD.partial === true) {
      debugLog('log', '[AI CM][auto-export] skip reason=partial convId=' + cid +
        ' partialReason=' + ((snapPartD.partialReason) || 'incomplete'));
      return true;
    }
  }
  // v2.0.35: файл не пишем, пока MAIN-мир догружает текст вложений в снимок
  // (иначе в нём заглушка вместо содержимого). Ожидание очереди — общий хелпер
  // base-handler (рядом с дренажом DeepSeek/Qwen, загружен раньше этого модуля):
  // на платформах без очереди он отвечает false сразу. Гейт платформы живёт в
  // хелпере, поэтому в этом файле нет ни одного упоминания конкретной площадки.
  var filesApiD = (typeof window !== 'undefined' && window.AiCmBaseHandler) ? window.AiCmBaseHandler : null;
  if (filesApiD && typeof filesApiD.aiCmFilesDrainDefer === 'function' &&
      filesApiD.aiCmFilesDrainDefer(cid, percentage, reason, netSynced)) return true;
  // O-16: живой SSE-стрим DeepSeek → файл по НЕДОПИСАННОЙ memory-базе не пишем:
  // откладываем (дебаунс) до конца потока. При потолке отложек буфер флашится и
  // запись идёт по актуальному состоянию (латч fired ставит обычный путь ниже).
  // typeof-гард: функция живёт в этом же модуле; в срез-песочницах без неё
  // поведение остаётся прежним (пишем файл как раньше).
  if (typeof aiCmDeferAutoExportOnLiveStream === 'function' &&
      aiCmDeferAutoExportOnLiveStream(cid, percentage)) return true;
  // v12 (O-18, фаза 2): ПЕРЕД композицией файла — сетевой дозапрос истории (только DeepSeek:
  // перехватчик MAIN-мира сам решает, нужен ли запрос, и сам выбирает текст по ходам:
  // EQUAL → live, MIDDLE-HOLE/TAIL-CUT → сеть, ONE-SIDE → live + маркер в логе).
  // R2: площадки с очередью вложений тоже ждут ПЕРЕД композицией: DeepSeek — дренаж + net-sync
  // (порядок прежний), Qwen — только дренаж 6000 мс (текст файлов качается в MAIN-мире, без
  // ожидания он не попадёт в файл). Дренажные хелперы берём с UMD-зеркала base-handler
  // (window.AiCmBaseHandler), потому что в types/ они не объявлены, а bare-имена дали бы
  // tsc TS2304. typeof-гарды сохранены: срез-песочницы тестов видят прежнее поведение 1:1.
  var filesApiD2 = (typeof window !== 'undefined' && window.AiCmBaseHandler) ? window.AiCmBaseHandler : null;
  var filesDrainSiteD = (filesApiD2 && typeof filesApiD2.aiCmFilesDrainSite === 'function')
    ? filesApiD2.aiCmFilesDrainSite() === true : false;
  var netSyncSiteD = (typeof aiCmExportNetSyncSite === 'function') ? aiCmExportNetSyncSite() : false;
  if (netSynced !== true && (filesDrainSiteD || netSyncSiteD) &&
      (typeof aiCmExportFilesThenNetSync === 'function' || typeof aiCmExportNetSyncThen === 'function' ||
       (filesApiD2 && typeof filesApiD2.aiCmExportFilesDrainThen === 'function'))) {
    if (!aiCmNetSyncInFlight[String(cid)]) {
      aiCmNetSyncInFlight[String(cid)] = 1;
      var selfSync = function () {
        delete aiCmNetSyncInFlight[String(cid)];
        doAutoExportDownload(cid, percentage, reason, true);
      };
      try {
        if (netSyncSiteD && typeof aiCmExportFilesThenNetSync === 'function') {
          aiCmExportFilesThenNetSync(cid, selfSync);
        } else if (netSyncSiteD && typeof aiCmExportNetSyncThen === 'function') {
          aiCmExportNetSyncThen(cid, selfSync);
        } else if (filesApiD2 && typeof filesApiD2.aiCmExportFilesDrainThen === 'function') {
          filesApiD2.aiCmExportFilesDrainThen(cid, selfSync, 6000);
        } else {
          selfSync();
        }
      } catch (eSync) {
        delete aiCmNetSyncInFlight[String(cid)];
        selfSync();
      }
      return true;
    }
    // дозапрос/дренаж для этого чата уже идёт (параллельный триггер) — ждём его результат
    debugLog('log', '[AI CM][auto-export] net-sync уже выполняется convId=' + cid);
    return true;
  }
  return false;
}

// Сборка снимка: имя файла, источник сообщений, provenance/empty-history guard.
function aiCmAutoExportPrepareRun(cid: any, percentage: number, reason: string): AiCmAutoExportRun | null {
  const B = ((typeof AiCmExportBuilders !== 'undefined') ? AiCmExportBuilders : null) as import('../types/export').ExportBuildersApi;
  if (!B) throw new Error('utils/export-text-builders.js не загружен');
  var fmt = (autoExportSettings.fmt === 'md') ? 'md' : ((autoExportSettings.fmt === 'json') ? 'json' : 'txt');
  // v81 (2.6): имя файла — ТОЛЬКО через пайплайн (utils/export-emit-pipeline.ts);
  // site/модель — из текущего адаптера, не из Gemini-констант.
  var P = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
  var siteNameD = (currentAdapter && currentAdapter.siteName) || '';
  // v81 (2.5): low-confidence НЕ ставится автоматически для не-Gemini (полный DOM-адаптер);
  // для Gemini — прежний флаг v63 (aiCmLowConfidenceByConv).
  // v1.18 (F4): для GSA — РОВНО baseComplete=0 (префикс [LOW CONFIDENCE]_ в ручном шаблоне).
  // R1: для Qwen — неполная база + soft-final (time-cap/page-cap/no-gain). Прочие сайты
  // по-прежнему false (пин O-37: qwen-ветка только здесь, имена платформ не в пайплайне).
  var lowConfD = (siteNameD === 'gemini')
    ? (aiCmLowConfidenceByConv[String(cid)] === true)
    : ((siteNameD === 'google_search') ? (baseComplete !== true)
    : ((siteNameD === 'qwen') ? (baseComplete !== true &&
        typeof aiCmPartialSoftByConv === 'object' && aiCmPartialSoftByConv &&
        aiCmPartialSoftByConv[String(cid)] === true) : false));
  // v1.18 (F7): модель снапшота для имени файла GSA. lastSnapshotModelName заполняется для
  // GSA в resolveCurrentModel (реальная модель: сеть → DOM → дефолт сайта, как у бейджа);
  // фолбэк 'model' в buildGsaExportFileName остаётся ТОЛЬКО при реально пустой модели.
  var gsaModelD = (siteNameD === 'google_search' && typeof lastSnapshotModelName === 'string')
    ? lastSnapshotModelName : '';
  var file: string;
  // O-11: набор занятых имён — гард коллизии единственного источника имени. Реестр
  // модуля (typeof-гард: в срез-песочницах без него поведение прежнее, имена 1:1).
  var namesUsedD = (typeof aiCmAutoExportNamesUsed === 'object' && aiCmAutoExportNamesUsed)
    ? aiCmAutoExportNamesUsed : null;
  if (siteNameD === 'google_search' && P && typeof P.buildGsaExportFileName === 'function') {
    // v1.18 (F4): GSA — имя файла по шаблону РУЧНОГО экспорта GSA
    // ([LOW CONFIDENCE]_ai-context-monitor-google_search-<model>-<метка>.<fmt>),
    // с причиной в диагностике, а не в имени (форматы txt/md/json — из селектора).
    // O-11: занятое имя (второй экспорт в ту же минуту) → дисамбигуатор -2, -3, …
    file = P.buildGsaExportFileName(siteNameD, gsaModelD, lowConfD, fmt, namesUsedD);
  } else if (P && typeof P.buildExportFileName === 'function') {
    file = P.buildExportFileName(siteNameD, cid, reason, lowConfD, fmt, namesUsedD);
  } else {
    // фолбэк: прежнее имя файла (v54)
    var dFb = new Date();
    function ap2Fb(n: number): string { return (n < 10 ? '0' : '') + n; }
    file = 'chat-' + String(cid).slice(0, 8) + '-' + dFb.getFullYear() + '-' + ap2Fb(dFb.getMonth() + 1) + '-' + ap2Fb(dFb.getDate()) +
      '_' + ap2Fb(dFb.getHours()) + '-' + ap2Fb(dFb.getMinutes()) +
      (reason === 'pre-trim' ? '-pretrim' : '') + '.' + fmt;
  }
  var msgs = buildHistoryMessages();
  // v82 (D3): сеть ожидалась (baseSeen=true), но тексты пусты → skip БЕЗ установки латча
  // (поздний корректный экспорт останется возможен); Gemini до этого не доходит — гейт лоадера.
  if (baseSeen === true && lastBaseTexts.length === 0) {
    debugLog('log', '[AI CM][auto-export] skip reason=source-mismatch convId=' + cid +
      ' baseSeen=1 networkTexts=0');
    return null;
  }
  // T1-fix#3 (v1.16.3): источник файла — ОБЪЕДИНЁННАЯ база (архив + live) из MAIN.
  // Гейт «в базе только архив» стоит ЗДЕСЬ — в единственной точке записи файла, поэтому
  // покрывает и пороговый путь, и триггер base-complete (v64), и pre-trim (v54), и
  // поздний re-check: ни один из них не может выгрузить одну архивную часть.
  var baseSrc = aiCmExportBaseSource(cid, msgs);
  var srcTag = 'local'; // какой массив реально уходит в файл
  var autoProj = '';    // S5.1 (I3): режим проекции тела файла ('' | 'projected')
  if (baseSrc && baseSrc.blocked === true) {
    debugLog('log', '[AI CM][auto-export] skip reason=archive-pending-live convId=' + cid +
      ' baseMsgs=' + baseSrc.baseCount + ' liveMsgs=' + baseSrc.liveCount +
      ' archiveMsgs=' + baseSrc.archiveCount + ' source=archive-only-base');
    return null; // латч fired НЕ ставится — поздний честный экспорт после догрузки live состоится
  }
  if (baseSrc && Array.isArray(baseSrc.msgs)) {
    debugLog('log', '[AI CM][auto-export] source=base-union convId=' + cid +
      ' baseMsgs=' + baseSrc.baseCount + ' localMsgs=' + (Array.isArray(msgs) ? msgs.length : 0) +
      ' liveMsgs=' + baseSrc.liveCount + ' archiveMsgs=' + baseSrc.archiveCount);
    msgs = baseSrc.msgs;
    srcTag = 'base-union';
    if (typeof aiCmProjectFileMessages === 'function') { var projU = aiCmProjectFileMessages(msgs, (currentAdapter && currentAdapter.siteName) || ''); msgs = projU.messages; autoProj = projU.mode; }
  }
  // S1.3 (inv-i3): обычный автоэкспорт — из ТОГО ЖЕ канонического массива, что и [ctx-snap];
  // Gemini union (srcTag='base-union') не заменяем: объединение архив+live — partial-исключение
  // до S3 (иначе body.text !== effective и снимок потеряет chars/msgs/bodyHash).
  if (baseSeen === true && srcTag !== 'base-union' &&
      typeof aiCmBuildCanonicalBody === 'function') {
    var canonAuto = aiCmBuildCanonicalBody(cid);
    if (canonAuto && canonAuto.messages && canonAuto.messages.length) msgs = canonAuto.messages;
    if (typeof aiCmProjectFileMessages === 'function') { var projA = aiCmProjectFileMessages(msgs, (currentAdapter && currentAdapter.siteName) || ''); msgs = projA.messages; autoProj = projA.mode; }
  }
  // v1.19 (E-1): паспорт in-memory истории стреляющей вкладки. convId — lastEmitConvId
  // (та же запись EMIT, что питает бейдж и pct); у GSA url-id нет — историю адресует
  // threadId; прочие сервисы — convId из URL.
  var histConvIdMem = '';
  try {
    if (typeof lastEmitConvId === 'string' && lastEmitConvId) histConvIdMem = lastEmitConvId;
    else if (siteNameD === 'google_search' && typeof lastThreadId === 'string' && lastThreadId) histConvIdMem = lastThreadId;
    else if (typeof getCurrentConvId === 'function') histConvIdMem = getCurrentConvId() || '';
  } catch (eHistCid) { histConvIdMem = ''; }
  var histSiteMem = siteNameD;
  if (!Array.isArray(msgs) || msgs.length === 0) {
    // v1.19 (E-1): in-memory истории нет — единственный разрешённый фолбэк: per-host
    // ключ 'aiCmHistory:<host>' СВОЕЙ вкладки. Глобальный ключ aiCmHistory
    // (last-writer-wins между вкладками) для тела экспорта НЕ читается никогда.
    // Тот же provenance-гард: convId/site записи против cid/сайта стреляющей вкладки.
    var hostFb = '';
    try { hostFb = (typeof window !== 'undefined' && window.location && window.location.hostname) || ''; } catch (eHostFb) { }
    var hostKeyFb = hostFb ? ('aiCmHistory:' + hostFb) : '';
    var readFb = false;
    var fbDone = false;
    var onHostHistFb = function (data: AiCmStorageData | null) {
      if (fbDone) return;
      fbDone = true;
      var rec = (data && typeof data === 'object') ? data[hostKeyFb] : null;
      if (!rec || !Array.isArray(rec.messages) || rec.messages.length === 0) {
        debugLog('log', '[AI CM][auto-export] skip reason=empty-history convId=' + cid +
          ' histSource=storage-host');
        return;
      }
      var runFb: AiCmAutoExportRun = {
        cid: cid, percentage: percentage, reason: reason, fmt: fmt, B: B,
        siteNameD: siteNameD, lowConfD: lowConfD, gsaModelD: gsaModelD,
        autoProj: autoProj, file: file, msgs: rec.messages,
        histConvIdMem: rec.convId || '', histSiteMem: rec.site || ''
      };
      var planFb = aiCmWriteAutoExportFile(runFb, 'storage-host', rec.convId || '', rec.site || '');
      if (planFb) aiCmAutoExportRunDownload(planFb);
    };
    try {
      if (hostKeyFb && typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.local &&
          typeof chrome.storage.local.get === 'function') {
        readFb = true;
        var maybePromiseFb: unknown = chrome.storage.local.get([hostKeyFb], onHostHistFb);
        if (aiCmIsThenable(maybePromiseFb)) {
          maybePromiseFb.then(onHostHistFb, function () { onHostHistFb(null); });
        }
      }
    } catch (eHostRead) { readFb = false; }
    if (!readFb) {
      debugLog('log', '[AI CM][auto-export] skip reason=empty-history convId=' + cid);
    }
    return null;
  }
  return {
    cid: cid,
    percentage: percentage,
    reason: reason,
    fmt: fmt,
    B: B,
    siteNameD: siteNameD,
    lowConfD: lowConfD,
    gsaModelD: gsaModelD,
    autoProj: autoProj,
    file: file,
    msgs: msgs,
    histConvIdMem: histConvIdMem,
    histSiteMem: histSiteMem
  };
}

// v1.19 (E-1): ЕДИНСТВЕННАЯ точка записи файла. Тело собирается ТОЛЬКО из переданного
// in-memory массива стреляющей вкладки (тот же массив, что питает бейдж и pct).
// Provenance-гард: convId истории сверяется с cid стреляющей вкладки, site истории —
// с currentAdapter.siteName; несовпадение → файл НЕ пишется (кросс-табная/кросс-чатная
// подмена тела исключена; histSource/histConvId видны в fired-строке).
function aiCmWriteAutoExportFile(run: AiCmAutoExportRun, histSource: string, histConvId: string, histSite: string): AiCmAutoExportSnapshot | null {
  var cid = run.cid;
  var percentage = run.percentage;
  var fmt = run.fmt;
  var B = run.B;
  var siteNameD = run.siteNameD;
  var autoProj = run.autoProj;
  var msgs = run.msgs;
  try {
    if ((histSource === 'storage-host' && !histConvId && cid) || (histConvId && cid && String(histConvId) !== String(cid)) ||
        (histSite && siteNameD && String(histSite) !== String(siteNameD))) {
      debugLog('log', '[AI CM][auto-export] abort reason=history-source-mismatch histConvId=' +
        histConvId + ' site=' + histSite);
      return null;
    }
    // v61diag: дамп turnsMap в момент fired автоэкспорта (md/txt)
    try { aiCmDumpTurnsSnapshot('snapshot-at-fired', cid, msgs); } catch (eDump) { }
    // Фикс C: шапка файла берёт ТОТ ЖЕ эффективный лимит, что бейдж и pct
    // (вариант «200k», автолимит модели), а не жёсткий 0 — иначе «Токены: 0 / 0».
    // typeof-страховка: в unit-песочницах core/widget.js не подключён.
    // v2.6 (R1): tokens/percent/limit — из ЕДИНОГО снимка метрики (state.ts:lastTokensSnapshot),
    // который зафиксировал бейдж, поэтому шапка файла не может разойтись с кругом и панелью
    // (было: 81 токен между файлом и бейджем сразу после F5). Снимка нет (срез-песочница или
    // экспорт до первого прохода метрики) — прежние значения maxTokenCount/percentage.
    var snapR1Auto = (typeof lastTokensSnapshot !== 'undefined' && lastTokensSnapshot) ? lastTokensSnapshot : null;
    var dispLimitAuto = (snapR1Auto && snapR1Auto.limit > 0)
      ? snapR1Auto.limit
      : ((typeof computeEffectiveLimit === 'function') ? computeEffectiveLimit(lastResolvedModelId) : 0);
    // v2.5 (Фикс D2): tokens, limit и percent — из ОДНОГО снимка. Глобальный
    // percentage мог быть посчитан до финального flush/resync; если он не
    // сходится с round(tokens/limit*100), пересчитываем из этих же tokens/limit,
    // чтобы шапка «112753 / 128000 (73.6%)» не противоречила сама себе.
    var snapTokens = (snapR1Auto && typeof snapR1Auto.tokens === 'number')
      ? snapR1Auto.tokens
      : ((typeof maxTokenCount === 'number') ? maxTokenCount : 0);
    var snapPercent = (snapR1Auto && typeof snapR1Auto.percent === 'number')
      ? snapR1Auto.percent
      : ((typeof percentage === 'number') ? percentage : 0);
    if (snapR1Auto && snapR1Auto.saturated === true) {
      // BIG-02: платформа сказала «контекст заполнен» — 100% из снимка,
      // а не пересчёт от консервативного порога.
      snapPercent = 100;
    } else if (dispLimitAuto > 0) {
      var snapCalc = Math.round(snapTokens / dispLimitAuto * 1000) / 10;
      if (snapCalc !== snapPercent) snapPercent = snapCalc;
    }
    // S2.3 (ADR-001): частичность — из того же читателя, что у барьера (единственный
    // владелец partial/partialReason). typeof-гард — прецедент срез-песочниц тестов.
    var snapPartAuto = (typeof aiCmReadContextSnapshot === 'function')
      ? aiCmReadContextSnapshot((typeof aiCmCanonicalConvId === 'function')
        ? aiCmCanonicalConvId() : (cid || '')) : null;
    var hist = {
      site: (currentAdapter && currentAdapter.siteName) || '',
      model: (snapR1Auto && snapR1Auto.modelName) ? snapR1Auto.modelName : (ModelConfig.getModel(lastResolvedModelId || '')?.name || ''),
      tokens: snapTokens,
      limit: dispLimitAuto,
      // 2.2/фаза 5: те же три подписи, что в попапе и MD/JSON.
      windowLimit: (snapR1Auto && typeof snapR1Auto.windowLimit === 'number') ? snapR1Auto.windowLimit : undefined,
      displayLimit: dispLimitAuto,
      accountLimit: (snapR1Auto && (snapR1Auto.accountLimit === null || typeof snapR1Auto.accountLimit === 'number')) ? snapR1Auto.accountLimit : undefined,
      limitPlan: (snapR1Auto && (snapR1Auto.limitPlan === null || typeof snapR1Auto.limitPlan === 'string')) ? snapR1Auto.limitPlan : undefined,
      limitWarnings: (snapR1Auto && Array.isArray(snapR1Auto.limitWarnings)) ? snapR1Auto.limitWarnings : undefined,
      saturated: (snapR1Auto && snapR1Auto.saturated === true) ? true : undefined,
      percent: snapPercent,
      // v1.9 (qwen): тот же источник, что у бейджа/панели (lastTokensSnapshot.src).
      src: (snapR1Auto && snapR1Auto.src) ? snapR1Auto.src : undefined,
      // Two-Tier (v89): метка источника — из ОБЪЕДИНЁННОЙ базы в момент сборки файла;
      // сборщики TXT/MD ставят её первой строкой/блоком только для Gemini.
      // typeof-гард — как у снимка истории выше (срез-песочницы тестов).
      sourceTier: (typeof aiCmGetSourceTier === 'function') ? aiCmGetSourceTier() : undefined,
      // S2.3 (ADR-001): метки частичности в ТЕЛЕ авто-файла. Читатель тот же, что у
      // барьера (единственный владелец partial/partialReason), а не пересчёт.
      // typeof-гард: срез-песочницы без state.ts → ключей нет (байты прежние).
      partial: (typeof aiCmExportPartialView === 'function') ? aiCmExportPartialView(snapPartAuto).partial : ((snapPartAuto && snapPartAuto.partial === true) ? true : undefined),
      partialReason: (typeof aiCmExportPartialView === 'function')
        ? aiCmExportPartialView(snapPartAuto).partialReason : ((snapPartAuto && snapPartAuto.partial === true) ? ((snapPartAuto.partialReason) || 'incomplete') : undefined), bodyProjection: autoProj || undefined, dedupe: (typeof aiCmExportDedupeInfoAuto === 'function') ? aiCmExportDedupeInfoAuto(lastDetailMessages, msgs) : undefined,
      messages: msgs as import('../types/export').ExportMessage[]
    };
    var content = (fmt === 'md')
      ? B.buildMdFromHistory(hist, (typeof aiCmPlatformLabelForFile === 'function') ? aiCmPlatformLabelForFile(String((hist && hist.site) || '')) : (String((hist && hist.site) || '') || 'AI Chat'))
      : ((fmt === 'json')
        ? ((typeof B.buildJsonFromHistory === 'function')
          ? B.buildJsonFromHistory(hist, (typeof aiCmPlatformLabelForFile === 'function') ? aiCmPlatformLabelForFile(String((hist && hist.site) || '')) : (String((hist && hist.site) || '') || 'AI Chat'))
          : '')
        : B.buildTxtFromHistory(hist));
    if (typeof content !== 'string') content = '';
    var textLen = String(content).replace(/^\uFEFF/, '').replace(/\s+/g, '').length;
    if (textLen <= 0) {
      debugLog('log', '[AI CM][auto-export] skip reason=empty-text convId=' + cid);
      return null;
    }
    if (fmt === 'txt' && content.charAt(0) !== '\uFEFF') content = '\uFEFF' + content;
    return { run: run, histSource: histSource, histConvId: histConvId, textLen: textLen, content: content };
  } catch (eInner) {
    debugLog('error', '[AI CM][auto-export] error:', eInner);
    return null;
  }
}

// Старт скачивания: латч, диагностика, downloadBlob и fired-строки.
function aiCmAutoExportRunDownload(plan: AiCmAutoExportSnapshot): void {
  try {
    var cid = plan.run.cid;
    var percentage = plan.run.percentage;
    var reason = plan.run.reason;
    var fmt = plan.run.fmt;
    var file = plan.run.file;
    var siteNameD = plan.run.siteNameD;
    var lowConfD = plan.run.lowConfD;
    var gsaModelD = plan.run.gsaModelD;
    var content = plan.content;
    var textLen = plan.textLen;
    var histSource = plan.histSource;
    var histConvId = plan.histConvId;
    if (reason !== 'pre-trim') {
      // v81 (2.5): латч «один раз на чат» — per service+convId (изоляция по сервису);
      // для Gemini ключ по-прежнему уникален на чат — поведение 1:1.
      var PDl = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
      if (PDl && typeof PDl.markAutoExportFired === 'function') {
        PDl.markAutoExportFired(autoExportFired, (currentAdapter && currentAdapter.siteName) || '', cid);
        // O-38: модульный латч — переживает resetConversationState (SPA-возврат в уже
        // экспортированный чат). Ключ site|convId — тот же, что у shouldSkipAutoExport.
        try {
          var siteOnce = (currentAdapter && currentAdapter.siteName) || '';
          if (typeof aiCmAutoExportFiredOnce === 'object' && aiCmAutoExportFiredOnce) {
            aiCmAutoExportFiredOnce[siteOnce + '|' + cid] = 1;
          }
        } catch (eOnce) { swallowSoft(eOnce, 'export:aiCmWriteAutoExportFile-once'); }
        // v1.14.1 (O3): кросс-табовый латч — пишем через SW-канал (Шаг A.1: прямой
        // storage.session из вкладки убран) и сразу в локальный кэш этой вкладки.
        try {
          var siteO3 = (currentAdapter && currentAdapter.siteName) || '';
          var pkO3 = (typeof PDl.firedSessionKey === 'function') ? PDl.firedSessionKey(siteO3, cid) : null;
          if (pkO3) {
            aiCmLatchSet(siteO3, cid);
            sessionFiredCache[pkO3] = 1;
          }
        } catch (eO3write) { swallowSoft(eO3write, 'export:aiCmWriteAutoExportFile-fired-latch'); }
      } else {
        autoExportFired[String(cid)] = 1;
        // O-38: модульный латч — переживает resetConversationState
        try {
          var siteOnceFb = (currentAdapter && currentAdapter.siteName) || '';
          if (typeof aiCmAutoExportFiredOnce === 'object' && aiCmAutoExportFiredOnce) {
            aiCmAutoExportFiredOnce[siteOnceFb + '|' + cid] = 1;
          }
        } catch (eOnceFb) { swallowSoft(eOnceFb, 'export:aiCmWriteAutoExportFile-once-fallback'); }
      }
    }
    aiCmCancelDeferredHistWrite(cid); // v54: экспорт состоялся — висящий deferred-таймер больше не нужен
    // O-11 (раунд 2): ЕДИНСТВЕННАЯ точка старта скачивания автоэкспорта для ВСЕХ сайтов
    // (Gemini/ChatGPT/DeepSeek/GSA/Claude/Perplexity приходят сюда одним путём
    // maybeAutoExport → doAutoExportDownload, в т.ч. порог, base-complete и pre-trim).
    // Точка сама СИНХРОННО консультирует реестр занятых имён и резервирует имя ДО старта
    // скачивания; имя из неё же уходит в fired-строку. Гейты, латч и байты не тронуты.
    // O-27/O-32 (диагностика, только измерение): точка старта скачивания автоэкспорта —
    // триггер/reason, имя файла («пустое» — словом), первые 100 символов базы, URL,
    // threadId и источник вызова. Только под гейтом aiCmDebug; байты и имя не меняются.
    try {
      var BdiagDl = (typeof AiCmExportBuilders !== 'undefined') ? AiCmExportBuilders : null;
      if (BdiagDl && typeof BdiagDl.aiCmDiagDownload === 'function') {
        BdiagDl.aiCmDiagDownload('autoexport', content, file, {
          reason: reason,
          site: (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) ? currentAdapter.siteName : '',
          threadId: (typeof lastThreadId === 'string') ? lastThreadId : '',
          mime: fmt
        });
      }
    } catch (eDiagDl) { }
    file = aiCmAutoExportStartDownload(content, file, fmt); if (typeof aiCmAutoExportMarkFiredInStorage === 'function') aiCmAutoExportMarkFiredInStorage(cid, reason);
    debugLog('log', '[AI CM][auto-export] fired convId=' + cid + ' pct=' + percentage + ' file=' + file +
      ' textLen=' + textLen + ' pendingCursor=' + (aiCmCursorLiveByConv[String(cid)] ? '1' : '0') +
      ' baseComplete=' + (baseComplete === true ? '1' : '0') +
      ' histSource=' + histSource + ' histConvId=' + histConvId);
    // v88.1 (D2/D3): fired этого чата — наружу, в MAIN-мир. Загрузчик истории
    // (core/gemini/gemini-loader-scroll.js) НЕ видит ISOLATED-латч aiCmAutoExportFiredOnce
    // (core/state.js:157) — миры разные. Канал — тот же window-CustomEvent-мост
    // content→MAIN, что у ai-cm-debug-logs / ai-cm-cache-refresh (core/content.js:2088 →
    // core/gemini/gemini-archive.js:467). По нему загрузчик выходит из цикла скролла причиной
    // done reason=export-done и не планирует collapse-retry: файл уже записан, догрузка
    // старших окон его не исправит. Сбой нотификации на fired не влияет (файл и все латчи
    // к этому моменту состоялись) — поэтому catch только логирует.
    try {
      // v2.0.29 (Xray/Firefox): detail — СТРОКОЙ JSON, иначе MAIN-мир получает объект
      // чужого компартмента под Xray-обёрткой и падает на чтении полей
      // («Permission denied to access property»). MAIN разбирает её aiCmBridgeDetail
      // (core/gemini/gemini-hidden-scroll.js, core/gemini/gemini-loader-scroll.js).
      window.dispatchEvent(new CustomEvent('ai-cm-auto-export-fired', { detail: JSON.stringify({
        convId: cid, site: siteNameD || '', reason: reason || ''
      }) }));
    } catch (eFiredEvt) { swallowSoft(eFiredEvt, 'export:auto-export-fired-event'); }
    // O-37 (A, ДИАГНОСТИКА, только измерение): пороговый файр по ДОВЕРЕННОЙ базе
    // адаптера (сервис без сети). Печать — в content.js (там живёт признак), здесь только
    // typeof-гард; строка выходит ровно под гейтом aiCmDebug (aiCmDiagLine) и НЕ влияет на
    // байты файла. Прочие триггеры своим путём — строка та же.
    try {
      if (typeof aiCmAutoExportTrustedBaseDiag === 'function') {
        aiCmAutoExportTrustedBaseDiag(reason, cid, percentage);
      }
    } catch (eTrustDiag) { }
    // v1.18 (F5): GSA — дополнительная tagged-строка fired (общая строка выше сохранена
    // байтово: на ней стоит пин порядка логов H21).
    if (siteNameD === 'google_search') {
      debugLog('log', '[AI CM][auto-export] site=google_search fired convId=' + cid +
        ' pct=' + percentage + ' file=' + file + ' fmt=' + fmt +
        ' model=' + (gsaModelD || '') +
        ' lowConfidence=' + (lowConfD === true ? '1' : '0') +
        ' baseComplete=' + (baseComplete === true ? '1' : '0') +
        ' histSource=' + histSource + ' histConvId=' + histConvId);
    }
  } catch (eInner) {
    debugLog('error', '[AI CM][auto-export] error:', eInner);
  }
}

// v54: тело скачивания, вынесенное из maybeAutoExport для переиспользования спасательным
// pre-trim экспортом. reason='threshold' — поведение ровно как раньше; reason='pre-trim'
// добавляет суффикс -pretrim к имени файла и НЕ ставит латч autoExportFired
// (это независимый одноразовый экспорт по обрезке истории).
// v12 (O-18, фаза 2): netSynced=true — повторный вход ПОСЛЕ сетевого дозапроса истории
// (дозапрос делает перехватчик DeepSeek; здесь только ожидание с таймаутом 3 с).
// Латч autoExportFired и прочие гейты стоят ПОСЛЕ дозапроса, поэтому повторный вход
// не может ни задвоить файл, ни потерять латч; при недоступной сети поведение прежнее.
function doAutoExportDownload(cid: any, percentage: number, reason: string, netSynced?: boolean): void {
  try {
    if (aiCmAutoExportShouldDefer(cid, percentage, reason, netSynced)) return;
    var run = aiCmAutoExportPrepareRun(cid, percentage, reason);
    if (!run) return;
    var plan = aiCmWriteAutoExportFile(run, 'memory', run.histConvIdMem || '', run.histSiteMem || '');
    if (!plan) return;
    aiCmAutoExportRunDownload(plan);
  } catch (e) {
    debugLog('error', '[AI CM][auto-export] error:', e);
  }
}

// v42: состояние лоадера Gemini наружу ПО convId (MAIN → ISOLATED через window-CustomEvent).
// На running=false по текущему чату — re-check гейта экспорта: badge-update к этому моменту
// может уже не прийти, а раньше стрельнуть помешал skip reason=loader-running.
window.addEventListener('ai-cm-loader-state', function (/** @type {CustomEvent} */ ev) {
  try {
    var d = ev && (ev as CustomEvent).detail;
    if (!d || !d.convId) return;
    // v95 (FALSE-CURSOR-LIVE, зеркало v94): сервер УЖЕ подтвердил полноту снапшота
    // (reachedStart + historyFullByQuiet/baseComplete) — pendingCursor в этом состоянии
    // недостоверен (эвристика classifyOpaque по b64-строке внутри полного снапшота).
    // Взводить по нему cursor-live нельзя: чат навсегда остаётся «недогруженным» для
    // автоэкспорта. Неполные чаты (reachedStart=0) ведут себя ровно как раньше.
    // Поля читаются в обоих написаниях: MAIN-диспатч несёт baseComplete (= historyFullByQuiet),
    // песочницы/будущие отправители могут прислать historyFullByQuiet напрямую.
    var __fullServer95 = (d.reachedStart === true || d.reachedStart === 1) &&
      (d.historyFullByQuiet === true || d.historyFullByQuiet === 1 || d.baseComplete === true);
    if (d.running) {
      aiCmLoaderRunningByConv[d.convId] = 1;
      aiCmCursorLiveByConv[d.convId] = (__fullServer95 === true) ? false : !!d.pendingCursor;
      // v1.13.1: подтверждение полноты — baseComplete при reachedStart=true
      aiCmBaseConfirmedByConv[d.convId] = (d.baseComplete === true && d.reachedStart === true) ? 1 : 0;
      return;
    }
    delete aiCmLoaderRunningByConv[d.convId];
    aiCmCursorLiveByConv[d.convId] = (__fullServer95 === true) ? false : !!d.pendingCursor;
    // v1.13.1: подтверждение полноты базы по стопу лоадера (baseComplete при reachedStart=true)
    aiCmBaseConfirmedByConv[d.convId] = (d.baseComplete === true && d.reachedStart === true) ? 1 : 0;
    // v1.13.1: при неподтверждённой базе deferred НЕ флашится — висит до base-complete
    // (либо видимого таймаута «счётчик стабилен»).
    if (aiCmBaseConfirmedByConv[d.convId] === 1) {
      // v2.6 (R1, Шаг 3): СНАЧАЛА пересчёт метрик на финальном срезе истории, ЗАТЕМ флаш записи.
      // Прежний порядок (flush → resync) оставлял файл/панель на УСТАРЕВШЕМ снимке токенов:
      // aiCmWriteCurrentHistory фиксировал maxTokenCount ДО того, как resync пересчитал бейдж по
      // финальному histKey, — отсюда расхождение R1 (81 токен между файлом и бейджем после F5).
      // Теперь запись истории и шапка экспорта читают lastTokensSnapshot УЖЕ после resync.
      if (typeof aiCmResyncMetricsAfterFlush === 'function') {
        aiCmResyncMetricsAfterFlush(d.convId, 'loader-stop');
      }
      aiCmFlushDeferredHistWrite(d.convId, 'loader-stop'); // v52: флаш отложенной записи истории
    } else {
      debugLog('log', '[AI CM][export] deferred kept reason=base-unconfirmed convId=' + d.convId +
        ' baseComplete=' + (d.baseComplete === true ? '1' : '0') +
        ' reachedStart=' + (d.reachedStart === true ? '1' : '0'));
    }
    var cid = getCurrentConvId() || '';
    if (cid && cid === d.convId && autoExportSettings.enabled === true &&
        typeof autoExportLastPct === 'number' && autoExportLastPct >= 0) {
      // v53: инвариант автоэкспорта — при стопе лоадера стреляем ТОЛЬКО когда база полная
      // И курсор продолжения уже ушёл. Иначе: НЕ стреляем, НЕ ставим already-fired и
      // планируем одноразовый поздний re-check на момент, когда база впервые станет полной
      // (порог превышен → fired + лог). Это закрывает холодный старт (недозагрузка истории).
      // v1.13.1: требуется подтверждённая полнота (reachedStart=true) — иначе ждём.
      // v95: ложный pendingCursor (сервер уже подтвердил полноту) больше НЕ запирает
      // чат в вечном ожидании — гейт по курсору применяется только к неподтверждённой базе.
      if (baseComplete !== true || aiCmBaseConfirmedByConv[cid] !== 1 ||
          (!!d.pendingCursor && __fullServer95 !== true)) {
        aiCmLateCheckByConv[cid] = 1;
        aiCmTryLateAutoExport(cid);
        debugLog('log', '[AI CM][auto-export] loader-stop с неполной базой → не стреляю, жду base-complete convId=' + cid +
          ' pct=' + autoExportLastPct + ' pendingCursor=' + (!!d.pendingCursor ? '1' : '0') +
          ' baseComplete=' + (baseComplete === true ? '1' : '0') +
          ' fullServer=' + (__fullServer95 === true ? '1' : '0'));
      } else {
        debugLog('log', '[AI CM][auto-export] re-check после стопа лоадера convId=' + cid + ' pct=' + autoExportLastPct);
        maybeAutoExport(autoExportLastPct);
      }
    }
    // v64: второй триггер автоэкспорта — один раз на чат при завершённой сборке:
    // (loader done && baseComplete=1 && pendingCursor=0 && msgs>0). Переиспользуем
    // существующий латч «один раз на чат» autoExportFired (keyed по convId);
    // пороговый триггер maybeAutoExport не изменён.
    // H21 (порядок логов инвертирован, функционал корректен — гейты не менялись):
    // в ОДНОМ loader-stop событии сначала идёт re-check после стопа лоадера (выше),
    // и его пороговый гейт видит КРОСС-ТАБОВЫЙ session-латч (isFiredInSession) →
    // пишет «skip reason=already-fired». Затем этот блок: его гейт читает ТОЛЬКО
    // in-memory autoExportFired, поэтому при session-латче из прошлой вкладки или
    // после перезагрузки страницы он пишет «base-complete trigger» и затем «fired».
    // Отсюда в логе already-fired стоит РАНЬШЕ base-complete trigger/fired, хотя
    // fired в этом событии ещё не было. Экспорт при этом ровно один (пороговый путь
    // пропущен session-латчем), поэтому гейты и порядок триггеров НЕ трогаем.
    // Пин порядка логов: tests/autoexport-log-order-h21.test.js.
    try {
      if (cid && cid === d.convId && autoExportSettings.enabled === true &&
          baseComplete === true && !aiCmCursorLiveByConv[cid] &&
          !(function () {
            // F5 (v38): base-complete триггер — дизъюнкция трёх латчей, тождественная пороговому пути :1247-1249.
            // in-memory autoExportFired сбрасывается при F5; session-латч (isFiredInSession) и once-латч
            // (aiCmAutoExportFiredOnce) переживают F5/SPA — без них повторный автоэкспорт при F5.
            var siteBc = (currentAdapter && currentAdapter.siteName) || '';
            var Pbc = ((typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null)) as import('../types/export').ExportPipelineApi;
            return Pbc.getAutoExportFired(autoExportFired, siteBc, cid) ||
                   (typeof Pbc.isFiredInSession === 'function' ? Pbc.isFiredInSession(sessionFiredCache, siteBc, cid) : false) ||
                   (typeof aiCmAutoExportFiredOnce === 'object' && aiCmAutoExportFiredOnce && aiCmAutoExportFiredOnce[siteBc + '|' + cid] === 1) || (typeof aiCmAutoExportFiredInStorage === 'function' && aiCmAutoExportFiredInStorage(cid));
          })() && (baseCount || 0) > 0) {
        var pctBc64 = (typeof autoExportLastPct === 'number' && autoExportLastPct >= 0) ? autoExportLastPct : 0;
        // O-36 (D3): ФИКС — второй триггер подчиняется порогу автоэкспорта. До фикса
        // base-complete уходил в doAutoExportDownload МИМО порога: файл писался на каждом
        // дозавершённом чате, в том числе при значении индикатора много ниже установленного
        // порога (живой дефект 2026-09-19, сообщение владельца). Порог берётся ТОЙ ЖЕ
        // функцией, что у порогового пути (per-site → глобальный → 90); вердикт — чистой
        // функцией пайплайна; строка skip несёт точные значения для диагностики.
        // Латч fired срезанным триггером НЕ ставится: поздний честный экспорт по порогу
        // (или рост pct выше порога) остаётся возможен — семантика skip-ов прежняя.
        var thrBc64 = aiCmEffectiveAutoExportThreshold((typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) || '');
        var Pbc64 = (typeof AiCmExportEmitPipeline !== 'undefined' && AiCmExportEmitPipeline) ? AiCmExportEmitPipeline : ((typeof window !== 'undefined' && window.AiCmExportEmitPipeline) ? window.AiCmExportEmitPipeline : null);
        var gateBc64 = (Pbc64 && typeof Pbc64.shouldSkipBaseCompleteTrigger === 'function')
          ? Pbc64.shouldSkipBaseCompleteTrigger({ percentage: pctBc64, threshold: thrBc64 })
          : { skip: (pctBc64 < thrBc64), reason: 'below-threshold-base-complete', threshold: thrBc64 };
        if (gateBc64.skip) {
          debugLog('log', '[AI CM][auto-export] skip reason=' + gateBc64.reason + ' convId=' + cid +
            ' pct=' + pctBc64 + ' threshold=' + gateBc64.threshold + ' trigger=base-complete');
        } else {
          debugLog('log', '[AI CM][auto-export] base-complete trigger convId=' + cid +
            ' msgs=' + baseCount + ' pendingCursor=0 baseComplete=1 pct=' + pctBc64);
          doAutoExportDownload(cid, pctBc64, 'base-complete');
        }
      }
    } catch (eBc64) { debugLog('error', '[AI CM][auto-export] base-complete trigger error:', eBc64); }
  } catch (e) {
    debugLog('error', '[AI CM][auto-export] loader-state error:', e);
  }
});

// ========== O-59: «already-fired» этого чата в sessionStorage (переживает SPA-возврат) ==========
// resetConversationState() (core/widget.js:196) на SPA-входе снимает in-memory autoExportFired и
// кросс-табовый session-латч целевого чата (D14: «новый вход = один новый fired»). Флаг ниже
// живёт в web-storage САМОЙ страницы и этим сбросом НЕ снимается: SPA-возврат в уже
// экспортированный чат второго файла не даёт, а до закрытия вкладки запись остаётся.
// Ключ — ровно aiCmAutoExportFired_<convId>, значение '1'; пустой convId (новый чат до первого
// id) флага не получает и не читает. Ошибки хранилища (private/quota/запрет) не фатальны:
// без флага решение принимают прежние три латча — поведение 1:1.
// Функции объявлены в конце модуля (function-декларации хойстятся в общий скоуп контент-скрипта):
// вставка выше сдвинула бы строки, построчно закреплённые tests/fixtures/catch-whitelist.json.
function aiCmAutoExportFiredInStorage(cid: string | null): boolean {
  try {
    if (!cid) return false;
    // O-59 адресован qwen: только там SPA-возврат пересобирает виджет, оставляя тот же чат.
    // Остальные сайты живут на своих origin со своим sessionStorage — их путь не меняется.
    if (typeof currentAdapter === 'undefined' || !currentAdapter || currentAdapter.siteName !== 'qwen') return false;
    if (typeof sessionStorage === 'undefined' || !sessionStorage) return false;
    return sessionStorage.getItem('aiCmAutoExportFired_' + String(cid)) === '1';
  } catch (e) { swallowSoft(e, 'export:autoexport-fired-storage-read'); return false; }
}

function aiCmAutoExportMarkFiredInStorage(cid: string | null, reason: string): boolean {
  try {
    // pre-trim — спасательный экспорт перед обрезкой: латч ему не положен (та же семантика,
    // что у блока латчей в doAutoExportDownload) — иначе поздний честный файл был бы запрещён.
    if (reason === 'pre-trim') return false;
    if (!cid) return false;
    if (typeof currentAdapter === 'undefined' || !currentAdapter || currentAdapter.siteName !== 'qwen') return false;
    if (typeof sessionStorage === 'undefined' || !sessionStorage) return false;
    sessionStorage.setItem('aiCmAutoExportFired_' + String(cid), '1');
    return true;
  } catch (e) { swallowSoft(e, 'export:autoexport-fired-storage-write'); return false; }
}

// ========== S1.3 (inv-i3): канонический массив и тело снимка из одного массива ==========
// Один вход для файла и снимка: файл (md/json/txt) и [ctx-snap] строятся из ТЕЛА, чей
// массив уже прошёл контейнер-чистку и reasoning-композицию. Иначе drop/canonicalBody
// применялись бы в разных местах и chars/msgs/bodyHash расходились бы с текстом файла.
//
// Функции объявлены в конце модуля (function-декларации хойстятся в общий скоуп
// контент-скрипта): вставка выше сдвинула бы строки, построчно закреплённые
// tests/fixtures/catch-whitelist.json. canonicalBody — ESM-биндинг core/content.ts в том
// же бандле (тот же приём, что canonicalBodyText в core/base-handler.ts:130).
var lastCanonList: AiCmExportMessage[] | null = null;
var lastCanonConv: string | null = '';
var lastCanonSite = '';
var lastCanonBody: AiCmCanonicalBodyView | null = null;

function aiCmCanonicalizeMessages(list: AiCmExportMessage[] | null, site: string) {
  var src = Array.isArray(list) ? list : [];
  var B = (typeof AiCmExportBuilders !== 'undefined' && AiCmExportBuilders) ? AiCmExportBuilders : null;
  var kept = src;
  // Qwen: узлы-контейнеры отбрасываются РОВНО один раз, до нумерации/рендера.
  if (site === 'qwen' && B && typeof B.aiCmDropContainerMessages === 'function') {
    var dropped = B.aiCmDropContainerMessages(src);
    if (Array.isArray(dropped)) kept = dropped;
  }
  var out = [];
  for (var i = 0; i < kept.length; i++) {
    var m = kept[i] || {};
    var rawText = (typeof m.text === 'string') ? m.text : ((m.text == null) ? '' : String(m.text));
    var reasoning = '';
    if (B && typeof B.aiCmReasoningOfMessageForExport === 'function') {
      var r = B.aiCmReasoningOfMessageForExport(m);
      if (typeof r === 'string') reasoning = r;
    } else if (typeof m.reasoning === 'string') {
      reasoning = m.reasoning;
    }
    var text = rawText;
    if (B && typeof B.aiCmWithReasoningSections === 'function') {
      var composed = B.aiCmWithReasoningSections(rawText, reasoning);
      if (typeof composed === 'string') text = composed;
    }
    // Object.assign: id/reasoning/прочие поля едут рядом с text —
    // схема JSON не меняется, меняется только текст сообщения.
    var copy = Object.assign({}, m);
    copy.role = (m.role === 'user' || m.role === 'human') ? 'user' : 'assistant';
    copy.text = String(text == null ? '' : text);
    out.push(copy);
  }
  return out;
}

function aiCmBuildCanonicalBody(convId: string | null): any {
  var list = (typeof getEffectiveMessages === 'function') ? getEffectiveMessages() : null;
  if (!list && typeof buildHistoryMessages === 'function') list = buildHistoryMessages();
  var site = (typeof currentAdapter !== 'undefined' && currentAdapter) ? currentAdapter.siteName : '';
  // BUG-24: ручной экспорт Qwen — приоритет живому снимку turns/userTurns. Иначе
  // getEffectiveMessages() отдаёт aiCmBasePrepared прошлого emit (266) при полной
  // текущей цепочке (268). Stage 6: доказанная нативная цепочка важнее длины.
  try {
    if (site === 'qwen' && typeof aiCmQwenExportSnapshotSync === 'function') {
      var qCanon = aiCmQwenExportSnapshotSync();
      var qCanonCid = (typeof getCurrentConvId === 'function') ? (getCurrentConvId() || convId || '') : (convId || '');
      var qCanonChatOk = !!(qCanon && (!qCanon.chatId || !qCanonCid || String(qCanon.chatId) === String(qCanonCid)));
      // Stage 6: нативная цепочка важнее длины — она и есть активная ветка платформы.
      var qCanonNative = (qCanonChatOk && typeof aiCmQwenNativeFileMessages === 'function')
        ? aiCmQwenNativeFileMessages(qCanon) : null;
      var qCanonMsgs = (qCanon && Array.isArray(qCanon.messages)) ? qCanon.messages : null;
      if (qCanonNative && qCanonChatOk) {
        list = qCanonNative;
      } else if (qCanonMsgs && qCanonMsgs.length > 0 &&
                 qCanonMsgs.length >= list.length && qCanonChatOk) {
        list = qCanonMsgs;
      }
    }
  } catch (eQCanon) { swallowSoft(eQCanon, 'export:qwen-canonical-live'); }
  if (!list || !list.length) return null;
  // BUG-24 (диагностика): ручной файл получает массив отсюда, а не напрямую из collect.
  if (typeof aiCmLogQwenExportSource === 'function') aiCmLogQwenExportSource(list, 'canonical');
  // Мемо: тот же массив + чат + сайт → тот же объект body (идентичность messages).
  if (lastCanonList === list && lastCanonConv === convId && lastCanonSite === site) {
    return lastCanonBody;
  }
  var msgs = aiCmCanonicalizeMessages(list, site);
  // canonicalBody — ESM-биндинг core/content.ts в общем скоупе бандла; тип объявлен в EOF-блоке.
  // в jest-песочнице инжектируется аргументом new Function.
  var body = (typeof canonicalBody === 'function') ? canonicalBody(convId || '', msgs) : null;
  lastCanonList = list;
  lastCanonConv = convId;
  lastCanonSite = site;
  lastCanonBody = body;
  return body;
}

// ========== S5.1 (I3, ADR-001): проекция «канонический массив → массив файла» ==========
// ОДНА функция на четыре точки применения (ручной/авто × обычный/union). Снимок ([ctx-snap],
// bodyHash) и метрика (tokens/limit/percent/src/partial) сюда не входят: на входе только
// массив сообщений файла. Канонический массив УЖЕ несёт файловые секции: aiCmCanonicalizeMessages
// сложил reasoning в text и оставил поле reasoning, поэтому O-37-разложение text→reasoning
// здесь НЕ повторяется (его делают точки сбора/канонизации; повтор разъезжал MD и JSON).
// ON — единственное преобразование: скрытые поля захвата (их имена знает только конвейер
// utils/export-emit-pipeline.ts) раскрываются секциями файла через aiCmSanitizeEmitUserTexts
// (includeHiddenExportBlocks, guard text.indexOf(reasoning)===-1). OFF — снятие поля reasoning
// у ВСЕХ сайтов с эффективным OFF (aiCmHiddenExportEffectiveOn: qwen/deepseek — force-exclude,
// прочие при reasoning — авто-ON), иначе рендер (utils/export-text-builders.ts:
// messageTextWithReasoning) переклеил бы секции [REASONING] в MD из поля reasoning, а JSON
// отдал бы text без секций — MD != JSON. Скрытые поля захвата снимает сама санация в ОБЕИХ
// ветках (OFF — stripHiddenFields, ON — includeHiddenExportBlocks), поэтому этот модуль их
// по именам не трогает (пин O-7). Текст чистит единственная точка санации
// aiCmSanitizeEmitUserTexts (sanitizeEmitMessages -> stripReasoningSections). Канонический
// массив не мутируется: сначала копии сообщений, дальше работа только с копиями.
// mode='projected' — ТОЛЬКО при фактическом изменении тела (длина массива или любое поле
// сообщения); иначе mode='' и ТОТ ЖЕ объект массива (ни одного нового байта).
function aiCmProjectFileMessages(msgs: AiCmExportMessage[], site: string) {
  // 2.2/фаза 4: тело вынесено в utils/export/projection.ts; зависимости — хуками,
  // чтобы шов оставался чистым (DOM/storage/конвейер в него не импортируются).
  // Мост — bare-функция content.ts (тот же classic-скоуп бандла); в срез-песочницах
  // без моста возвращаем вход без проекции (пины этих срезов инжектируют мост сами).
  var project = (typeof aiCmExportProjectFileMessages === 'function') ? aiCmExportProjectFileMessages : null;
  if (!project) return { messages: Array.isArray(msgs) ? msgs : [], mode: '' };
  // BUG-08/фаза 4: сервисные эхо-обёртки GSA снимаются только на проекции файла
  // («Ответ в режиме ИИ…», «Вы отправили … запрос "Q"»); capture/метрики не трогаются.
  var cleanText = null;
  try {
    var gsaEcho = (site === 'google_search' && typeof window !== 'undefined' && window.GoogleFolwrUtils) ? window.GoogleFolwrUtils : null;
    if (gsaEcho && typeof gsaEcho.stripGsaUserEcho === 'function' && typeof gsaEcho.stripGsaAssistantEcho === 'function') {
      var gsaUtils = gsaEcho;
      cleanText = function (text: string, msg: AiCmExportMessage): string {
        return (msg && (msg.role === 'user' || msg.role === 'human')) ? gsaUtils.stripGsaUserEcho(text) : gsaUtils.stripGsaAssistantEcho(text);
      };
    }
  } catch (eGsaEcho) { cleanText = null; }
  return project(msgs, {
    includeHidden: (typeof aiCmIncludeHiddenInExport !== 'undefined') && aiCmIncludeHiddenInExport === true,
    hiddenEffective: (typeof aiCmHiddenExportEffectiveOn === 'function') ? aiCmHiddenExportEffectiveOn : null,
    sanitize: (typeof aiCmSanitizeEmitUserTexts === 'function') ? aiCmSanitizeEmitUserTexts : null,
    cleanText: cleanText
  });
}

// ========== v2.0 (этап 1/3): UMD-экспорт модуля ==========
// Паттерн как у utils/export-emit-pipeline.ts: window.<Api> + module.exports.
// Рабочий путь ничего не импортирует: content-скрипты манифеста делят один
// глобальный лексический скоуп, поэтому объявления выше видны всем модулям и
// content.js по прежним именам. Api — для инструментов, отладки и тестов.
(function () {
  var Api: any = {};
  Api.sanitizeGeminiText = sanitizeGeminiText;
  Api.aiCmCollectExportSource = aiCmCollectExportSource;
  Api.aiCmExportBaseSource = aiCmExportBaseSource;
  Api.aiCmProjectFileMessages = aiCmProjectFileMessages;   // S5.1 (I3): проекция тела файла
  Api.aiCmGetSourceTier = aiCmGetSourceTier;   // Two-Tier (v89): метка достоверности источника
  Api.aiCmUnionFileMessages = aiCmUnionFileMessages;   // O-49: добор объединённой базой при low-confidence
  Api.autoExportPerSiteKey = autoExportPerSiteKey;
  Api.loadAutoExportPerSitePct = loadAutoExportPerSitePct;
  Api.sessionFiredCache = sessionFiredCache;
  Api.aiCmTryLateAutoExport = aiCmTryLateAutoExport;
  Api.aiCmScheduleLateAutoExportRetry = aiCmScheduleLateAutoExportRetry; // v95: возобновляемый поздний экспорт
  Api.aiCmLateRetryByConv = aiCmLateRetryByConv;
  Api.aiCmCurrentBaseSnapshot = aiCmCurrentBaseSnapshot;   // v95: единый снапшот базы (флаш + ресинк метрик)
  Api.detectTrimStateFallback = detectTrimStateFallback;
  Api.geminiDetectTrim = geminiDetectTrim;
  Api.maybeTrimExport = maybeTrimExport;
  Api.aiCmCancelDeferredHistWrite = aiCmCancelDeferredHistWrite;
  Api.aiCmWriteCurrentHistory = aiCmWriteCurrentHistory;
  Api.aiCmFlushDeferredHistWrite = aiCmFlushDeferredHistWrite;
  Api.aiCmScheduleDeferredHistWrite = aiCmScheduleDeferredHistWrite;
  Api.loadAutoExportSettings = loadAutoExportSettings;
  Api.aiCmAutoExportConvId = aiCmAutoExportConvId;
  Api.aiCmGsaProbeByThread = aiCmGsaProbeByThread;
  Api.aiCmGsaProbeRunning = aiCmGsaProbeRunning;
  Api.aiCmGsaProbeRunningFor = aiCmGsaProbeRunningFor;
  Api.aiCmGsaAutoExportSkipLog = aiCmGsaAutoExportSkipLog;
  Api.maybeAutoExport = maybeAutoExport;
  Api.aiCmEffectiveAutoExportThreshold = aiCmEffectiveAutoExportThreshold; // O-36 (D3)
  Api.doAutoExportDownload = doAutoExportDownload;
  // O-16: мост «живой SSE-стрим DeepSeek» (для тестов и диагностики)
  Api.aiCmDeepseekStreamProbe = aiCmDeepseekStreamProbe;
  Api.aiCmDeepseekStreamActiveFor = aiCmDeepseekStreamActiveFor;
  Api.aiCmFlushLiveStreamForExport = aiCmFlushLiveStreamForExport;
  Api.aiCmDeferAutoExportOnLiveStream = aiCmDeferAutoExportOnLiveStream;
  Api.AI_CM_DS_STREAM_DEFER_MS = AI_CM_DS_STREAM_DEFER_MS;
  if (typeof module !== 'undefined' && module.exports) module.exports = Api;
  if (typeof window !== 'undefined') window.AiCmExportManager = Api;
})();

// ========== Core Wave 2: типы модуля (EOF-блок) ==========
// Структуры экспорта и chrome.storage. Хвост файла: аннотации выше не сдвигают
// строки, поэтому line-числа catch-whitelist и source-пины тестов прежние.
// AiCmExportMessage/AiCmHashMap объявлены в core/base-handler.ts (оба файла —
// classic-скрипты, объявления глобальны) и здесь только используются.

/** Источник базы файла автоэкспорта (T1-fix#3): null — прежний путь 1:1. */
interface AiCmBaseSource {
  blocked: boolean;
  reason?: string;
  msgs?: AiCmExportMessage[];
  baseCount?: number;
  liveCount?: number;
  archiveCount?: number;
}

/** Снимок chrome.storage.local: ключи читаются по имени, значения — из storage. */
interface AiCmStorageData {
  [key: string]: any;
}

/** Объект chrome.storage.onChanged: ключ → { oldValue, newValue }. */
interface AiCmStorageChanges {
  [key: string]: { oldValue?: any; newValue?: any };
}

/** Детали полного снимка истории (событие ai-cm-full-history) — вход детектора обрезки. */
interface AiCmFullHistoryDetail {
  convId?: string;
  count?: number;
  messageIds?: string[];
  historyComplete?: boolean;
}

/** Тело снимка (utils/canonical-body.ts:AiCmCanonicalBody) в объёме, который читают вызывающие. */
interface AiCmCanonicalBodyView {
  messages: AiCmExportMessage[];
  text: string;
  chars: number;
  msgs: number;
  bodyHash: string;
}

/** canonicalBody — ESM-биндинг core/content.ts в общем скоупе бандла (в песочницах — аргумент). */
declare function canonicalBody(convId: string, list: AiCmExportMessage[] | null | undefined): AiCmCanonicalBodyView;

// BIG-05 (2.1.5): единая метка платформы для авто- и ручного экспорта.
// До фикса авто-путь писал сырой id (`Платформа: chatgpt`), ручной — `ChatGPT`.
// Функция в конце файла: срез-песочницы тестов извлекают aiCmWriteAutoExportFile без неё
// и падают в фолбэк (typeof-гард), поэтому инвариант «без per-site логики» цел.
function aiCmPlatformLabelForFile(site: string): string {
  var labels: { [k: string]: string } = {
    chatgpt: 'ChatGPT', gemini: 'Gemini', deepseek: 'DeepSeek',
    google_search: 'Google Search AI', claude: 'Claude',
    perplexity: 'Perplexity', qwen: 'Qwen'
  };
  return labels[site] || site || 'AI Chat';
}


