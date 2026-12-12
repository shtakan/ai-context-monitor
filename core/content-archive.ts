/**
 * core/content-archive.ts — 2.4 Stage 9: восстановление архивного тира чата.
 *
 * Перенесено move-only из core/content.ts: общий лексический скоуп, тело
 * функции байтово прежнее. Classic-скрипт manifest.content_scripts[0].js
 * ПЕРЕД core/content.ts.
 */
// P2-3: имя события — из общего каталога; classic-фрагмент по-прежнему делит
// один скоуп с core/content.ts после конкатенации build.mjs.
import { AI_CM_EVENTS } from '../utils/events.ts';
// P2-3 (storage-keys): ключи хранилища — из общего каталога, без локальных дублей.
import { AI_CM_LIVE_TAIL_PREFIX, AI_CM_PROVIDER_USAGE_PREFIX } from '../utils/storage-keys.ts';
interface AiCmLiveTailRecord {
  v: number;
  site: string;
  chatId: string;
  responseId: string;
  userKey: string;
  userPrompt: string;
  answer: string;
  reasoning: string;
  model: string;
  ts: number;
}
interface AiCmProviderUsageRecord {
  v: number;
  site: string;
  chatId: string;
  inputTokens: number;
  ts: number;
}
function aiCmLoadArchiveTier(convId: string, reason: string): void {
  if (!convId || !isExtensionValid()) return;
  try {
    var archKey = AI_ARCHIVE_PREFIX + convId;
    var srcKey = AI_CONV_SOURCE_PREFIX + convId;
    chrome.storage.local.get([archKey, srcKey], function (data) {
      try {
        if (!isExtensionValid()) return;
        // SPA-переход за время асинхронного чтения — архив чужого чата не применяем
        if (getCurrentConvId() !== convId) {
          debugLog('log', '[AI CM][archive-restore] skip reason=stale convId=' + convId +
            ' current=' + (getCurrentConvId() || '(none)'));
          return;
        }
        var src = data[srcKey] || null;
        if (src) aiCmConvSourceByConv[convId] = src;
        var rec = data[archKey] || null;
        var hasMsgs = !!(rec && Array.isArray(rec.messages) && rec.messages.length);
        // T1-fix#2 (v1.16.2): count архива этого чата — вход гейта автоэкспорта
        if (rec) {
          var recCount = (typeof rec.count === 'number' && rec.count > 0) ? rec.count
            : (hasMsgs ? rec.messages.length : 0);
          if (recCount > 0) aiCmArchiveCountByConv[convId] = recCount;
        }
        debugLog('log', '[AI CM][archive-restore] convId=' + convId +
          ' action=' + (hasMsgs ? 'used' : 'none') +
          ' cachedMsgs=' + (hasMsgs ? rec.messages.length : 0) +
          ' count=' + ((rec && rec.count) || 0) +
          ' format=' + ((rec && rec.format) || '-') +
          ' reason=' + (reason || ''));
        if (hasMsgs && !aiCmArchiveRestoredDispatched[convId]) {
          aiCmArchiveRestoredDispatched[convId] = true;
          try {
            // v2.0.29 (Xray/Firefox): detail — СТРОКОЙ JSON. Массив ходов чужих компартментов
            // Firefox отдаёт MAIN-миру Xray-обёрткой, и чтение полей падает «Permission denied
            // to access property». Строка примитив — мост доезжает. MAIN разбирает её
            // aiCmBridgeDetail (core/gemini/gemini-archive.js).
            window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.archiveRestore, {
              detail: JSON.stringify({
                convId: convId,
                messages: rec.messages,
                count: (typeof rec.count === 'number' && rec.count > 0) ? rec.count : rec.messages.length,
                textLen: (typeof rec.textLen === 'number') ? rec.textLen : 0,
                format: rec.format || '',
                service: rec.service || '',
                title: rec.title || ''
              })
            }));
            debugLog('log', '[AI CM][archive-restore] dispatched convId=' + convId +
              ' msgs=' + rec.messages.length);
          } catch (eD) { /* best-effort */ }
        }
        aiCmUpdateSourceIndicator();
      } catch (eInner) { swallowSoft(eInner, 'content:aiCmLoadArchiveTier'); }
    });
  } catch (eL) {
    debugLog('log', '[AI CM][archive-restore] silent-catch load: ' + ((eL instanceof Error && eL.message) || String(eL)));
  }
}

// ===== BUG-25 (follow-up): журнал последнего живого хода Qwen =====
// Переживает F5: MAIN-перехватчик отдаёт завершённый SSE-ход, ISOLATED пишет
// компактную запись в chrome.storage.local. На загрузке/смене чата запись
// возвращается в MAIN и применяется ТОЛЬКО к пустому pending-ходу.
// Хранится только текст последнего ответа: без URL/JWT/вложений; TTL 24 ч,
// размерный cap, ключ на разговор.
var AI_CM_LIVE_TAIL_TTL_MS: number = 24 * 60 * 60 * 1000;
var AI_CM_LIVE_TAIL_MAX_CHARS: number = 256 * 1024;
// Opt-out (options UI): default ON. undefined/true — журнал работает,
// false — не пишем/не читаем и удаляем текущую запись.
var aiCmLiveTailEnabled: boolean = true;

function aiCmLiveTailApplySetting(value: unknown): void {
  aiCmLiveTailEnabled = !(value === false);
}
try {
  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['aiCmLiveTailEnabled'], function (data) {
      try { aiCmLiveTailApplySetting(data && data.aiCmLiveTailEnabled); }
      catch (eReadSetting) { swallowSoft(eReadSetting, 'content:liveTailSetting-read'); }
    });
    if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
      chrome.storage.onChanged.addListener(function (changes, areaName) {
        try {
          if (areaName !== 'local' || !changes || !changes.aiCmLiveTailEnabled) return;
          aiCmLiveTailApplySetting(changes.aiCmLiveTailEnabled.newValue);
          if (!aiCmLiveTailEnabled) aiCmLiveTailRemove(aiCmLiveTailConvId());
        } catch (eSettingChange) { swallowSoft(eSettingChange, 'content:liveTailSetting-change'); }
      });
    }
  }
} catch (eLiveTailSetting) { swallowSoft(eLiveTailSetting, 'content:liveTailSetting'); }

function aiCmLiveTailSite(): string {
  try {
    return (typeof currentAdapter !== 'undefined' && currentAdapter && currentAdapter.siteName) || '';
  } catch (eSite) { swallowSoft(eSite, 'content:liveTailSite'); return ''; }
}
function aiCmLiveTailConvId(): string {
  try {
    return (typeof getCurrentConvId === 'function' && getCurrentConvId()) || '';
  } catch (eConv) { swallowSoft(eConv, 'content:liveTailConv'); return ''; }
}
function aiCmLiveTailKey(site: string, convId: string): string {
  return AI_CM_LIVE_TAIL_PREFIX + String(site || '') + ':' + String(convId || '');
}
function aiCmLiveTailParse(detail: unknown): any {
  if (typeof detail !== 'string') return detail;
  try { return JSON.parse(detail); } catch (eParse) { swallowSoft(eParse, 'content:liveTailParse'); return null; }
}
function aiCmLiveTailSave(detail: unknown): void {
  try {
    if (!aiCmLiveTailEnabled) return;
    var d = aiCmLiveTailParse(detail);
    if (!d || typeof d !== 'object') return;
    var site = String(d.site || aiCmLiveTailSite());
    if (site !== 'qwen') return;
    var convId = String(d.chatId || aiCmLiveTailConvId());
    if (!convId) return;
    var rec: AiCmLiveTailRecord = {
      v: 1,
      site: site,
      chatId: convId,
      responseId: String(d.responseId || ''),
      userKey: String(d.userKey || ''),
      userPrompt: String(d.userPrompt || ''),
      answer: String(d.answer || ''),
      reasoning: String(d.reasoning || ''),
      model: String(d.model || ''),
      ts: (typeof d.ts === 'number' && d.ts > 0) ? d.ts : Date.now()
    };
    if (!rec.answer && !rec.reasoning) return;
    if (JSON.stringify(rec).length > AI_CM_LIVE_TAIL_MAX_CHARS) return;
    var key = aiCmLiveTailKey(site, convId);
    aiCmStorageSet((function () { var o: Record<string, AiCmLiveTailRecord> = {}; o[key] = rec; return o; })(), function (errorText) {
      try {
        if (errorText) return; // ошибка уже залогирована хелпером
        debugLog('log', '[AI CM][live-tail] saved convId=' + convId.slice(0, 8) +
          ' answerLen=' + rec.answer.length + ' reasoningLen=' + rec.reasoning.length);
      } catch (eCb) { swallowSoft(eCb, 'content:liveTailSave-cb'); }
    });
  } catch (eSave) { swallowSoft(eSave, 'content:liveTailSave'); }
}
function aiCmLiveTailRestore(): void {
  try {
    if (!aiCmLiveTailEnabled) return;
    var site = aiCmLiveTailSite();
    if (site !== 'qwen') return;
    var convId = aiCmLiveTailConvId();
    if (!convId) return;
    var key = aiCmLiveTailKey(site, convId);
    chrome.storage.local.get([key], function (data) {
      try {
        var rec: AiCmLiveTailRecord | null = data && data[key];
        if (!rec || String(rec.chatId || '') !== convId) return;
        if (rec.site && rec.site !== 'qwen') return;
        if (typeof rec.ts === 'number' && Date.now() - rec.ts > AI_CM_LIVE_TAIL_TTL_MS) {
          chrome.storage.local.remove(key);
          return;
        }
        if (!rec.answer && !rec.reasoning) return;
        if (aiCmLiveTailConvId() !== convId) return;
        window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenLiveTailRestore, {
          detail: JSON.stringify(rec)
        }));
        debugLog('log', '[AI CM][live-tail] restore convId=' + convId.slice(0, 8) +
          ' answerLen=' + String(rec.answer || '').length);
      } catch (eRestoreCb) { swallowSoft(eRestoreCb, 'content:liveTailRestore-cb'); }
    });
  } catch (eRestore) { swallowSoft(eRestore, 'content:liveTailRestore'); }
}
function aiCmLiveTailClear(detail: unknown): void {
  try {
    var d = aiCmLiveTailParse(detail);
    if (!d || typeof d !== 'object') return;
    var site = aiCmLiveTailSite();
    if (site !== 'qwen') return;
    var convId = String(d.chatId || aiCmLiveTailConvId());
    if (!convId) return;
    var key = aiCmLiveTailKey(site, convId);
    chrome.storage.local.get([key], function (data) {
      try {
        var rec: AiCmLiveTailRecord | null = data && data[key];
        if (!rec) return;
        if (rec.responseId && (!d.responseId || String(d.responseId) !== String(rec.responseId))) return;
        chrome.storage.local.remove(key);
      } catch (eClearCb) { swallowSoft(eClearCb, 'content:liveTailClear-cb'); }
    });
  } catch (eClear) { swallowSoft(eClear, 'content:liveTailClear'); }
}
// Opt-out: удалить запись текущего чата безусловно (нельзя сверить responseId —
// пользователь выключил журнал, а не финализировал конкретный ход).
function aiCmLiveTailRemove(convId?: string): void {
  try {
    var site = aiCmLiveTailSite();
    if (site !== 'qwen') return;
    var cid = String(convId || aiCmLiveTailConvId());
    if (!cid) return;
    chrome.storage.local.remove(aiCmLiveTailKey(site, cid));
  } catch (eRemove) { swallowSoft(eRemove, 'content:liveTailRemove'); }
}

// ===== 2.4.1 (P2, метрика Qwen): последний provider input на разговор =====
// usage.input_tokens из SSE — размер промпта КОНКРЕТНОГО запроса; history API его не
// содержит (живой замер hasUsage=0). Храним только число: без URL/токенов/текста.
// TTL 24 ч, как у live-tail; ключ на разговор, чтобы SPA-возврат и F5 показывали
// «в модель сейчас» без нового хода.
var AI_CM_PROVIDER_USAGE_TTL_MS: number = 24 * 60 * 60 * 1000;

function aiCmProviderUsageKey(convId: string): string {
  return AI_CM_PROVIDER_USAGE_PREFIX + 'qwen:' + String(convId || '');
}
function aiCmProviderUsageSave(convId: string, inputTokens: number): void {
  try {
    var site = aiCmLiveTailSite();
    if (site !== 'qwen') return;
    var cid = String(convId || aiCmLiveTailConvId());
    var n = (typeof inputTokens === 'number' && inputTokens > 0) ? Math.round(inputTokens) : 0;
    if (!cid || !n) return;
    var rec: AiCmProviderUsageRecord = { v: 1, site: 'qwen', chatId: cid, inputTokens: n, ts: Date.now() };
    var pair: Record<string, AiCmProviderUsageRecord> = {};
    pair[aiCmProviderUsageKey(cid)] = rec;
    aiCmStorageSet(pair, function (errorText) {
      try {
        if (errorText) return; // ошибка уже залогирована хелпером
        debugLog('log', '[AI CM][provider-input] saved convId=' + cid.slice(0, 8) + ' input=' + n);
      } catch (eCb) { swallowSoft(eCb, 'content:providerUsageSave-cb'); }
    });
  } catch (eSave) { swallowSoft(eSave, 'content:providerUsageSave'); }
}
function aiCmProviderUsageRestore(): void {
  try {
    var site = aiCmLiveTailSite();
    if (site !== 'qwen') return;
    var convId = aiCmLiveTailConvId();
    if (!convId) return;
    var key = aiCmProviderUsageKey(convId);
    chrome.storage.local.get([key], function (data) {
      try {
        var rec: AiCmProviderUsageRecord | null = data && data[key];
        if (!rec || String(rec.chatId || '') !== convId) return;
        if (rec.site && rec.site !== 'qwen') return;
        if (typeof rec.ts === 'number' && Date.now() - rec.ts > AI_CM_PROVIDER_USAGE_TTL_MS) {
          chrome.storage.local.remove(key);
          return;
        }
        var n = (typeof rec.inputTokens === 'number' && rec.inputTokens > 0) ? Math.round(rec.inputTokens) : 0;
        if (!n) return;
        if (aiCmLiveTailConvId() !== convId) return;
        // Событие — шов для контент-контура: он обновляет globals и перерисовывает
        // тултип. MAIN-миру число не нужно (он его и породил).
        window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.qwenProviderUsage, {
          detail: JSON.stringify({ chatId: convId, inputTokens: n, ts: rec.ts, src: 'cache' })
        }));
        debugLog('log', '[AI CM][provider-input] restore convId=' + convId.slice(0, 8) + ' input=' + n);
      } catch (eRestoreCb) { swallowSoft(eRestoreCb, 'content:providerUsageRestore-cb'); }
    });
  } catch (eRestore) { swallowSoft(eRestore, 'content:providerUsageRestore'); }
}

try {
  window.addEventListener(AI_CM_EVENTS.qwenLiveTail, function (ev: CustomEvent) { aiCmLiveTailSave(ev && ev.detail); });
  window.addEventListener(AI_CM_EVENTS.qwenLiveTailRequest, function () { aiCmLiveTailRestore(); });
  window.addEventListener(AI_CM_EVENTS.qwenLiveTailClear, function (ev: CustomEvent) { aiCmLiveTailClear(ev && ev.detail); });
  window.addEventListener(AI_CM_EVENTS.qwenLiveTailMerged, function (ev: CustomEvent) {
    try {
      var d = aiCmLiveTailParse(ev && ev.detail);
      var cid = aiCmLiveTailConvId();
      if (d && d.chatId && cid && String(d.chatId) !== String(cid)) return;
      // Журнал восстановил текст — снимаем метку history-not-finalized и
      // пересобираем снимок из тех же turns. baseComplete не понижаем.
      try { if (typeof baseCompleteReason !== 'undefined') baseCompleteReason = 'complete'; } catch (eReason) { swallowSoft(eReason, 'content:liveTailReason'); }
      if (typeof isInitialized !== 'undefined' && isInitialized && typeof processAndSend === 'function') processAndSend();
    } catch (eMerged) { swallowSoft(eMerged, 'content:liveTailMerged'); }
  });
} catch (eLiveTailEvents) { swallowSoft(eLiveTailEvents, 'content:liveTailEvents'); }

// Страховка на холодную загрузку: content.ts назначает адаптер позже этого файла.
try { setTimeout(aiCmLiveTailRestore, 1500); } catch (eLiveTailInit) { swallowSoft(eLiveTailInit, 'content:liveTailInit'); }
try { setTimeout(aiCmLiveTailRestore, 5000); } catch (eLiveTailInit2) { swallowSoft(eLiveTailInit2, 'content:liveTailInit2'); }
