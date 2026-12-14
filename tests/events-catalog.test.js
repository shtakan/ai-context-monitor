/**
 * P2-3: каталог cross-world событий — значения заморожены.
 *
 * Имена `ai-cm-*` — проводной контракт MAIN↔ISOLATED. Тест грузит реальный
 * `utils/events.ts` (ESM, Jest-трансформ) и фиксирует точные строки: переименование
 * сломает старые страницы/расширения, поэтому оно должно быть осознанным.
 *
 * Behavior-only: ни одного readFileSync по коду продукта.
 */
'use strict';

const { AI_CM_EVENTS } = require('../utils/events.ts');

describe('P2-3: AI_CM_EVENTS — проводной контракт', function () {
  test('имена событий сохраняют исторические строки', function () {
    expect(AI_CM_EVENTS).toEqual({
      // общие / SPA
      conversationChanged: 'ai-cm-conversation-changed',
      fullHistory: 'ai-cm-full-history',
      contentReady: 'ai-cm-content-ready',
      requestEmit: 'ai-cm-request-emit',
      modelSlug: 'ai-cm-model-slug',

      // диагностика
      debugLogs: 'ai-cm-debug-logs',
      diagRequest: 'ai-cm-diag-request',
      diagResponse: 'ai-cm-diag-response',

      // снимки/тёрны
      turnsSnapRequest: 'ai-cm-turns-snap-request',
      turnsSnapResponse: 'ai-cm-turns-snap-response',
      domEmitRequest: 'ai-cm-dom-emit-request',

      // архив/экспорт
      cacheRefresh: 'ai-cm-cache-refresh',
      restoredHistory: 'ai-cm-restored-history',
      tapeInvalidate: 'ai-cm-tape-invalidate',
      archiveRestore: 'ai-cm-archive-restore',
      autoExportFired: 'ai-cm-auto-export-fired',

      // лоадер
      loaderFreeze: 'ai-cm-loader-freeze',
      loaderState: 'ai-cm-loader-state',

      // Qwen
      qwenProviderUsage: 'ai-cm-qwen-provider-usage',
      qwenHistoryPending: 'ai-cm-qwen-history-pending',
      qwenLiveTail: 'ai-cm-qwen-live-tail',
      qwenLiveTailClear: 'ai-cm-qwen-live-tail-clear',
      qwenLiveTailMerged: 'ai-cm-qwen-live-tail-merged',
      qwenLiveTailRequest: 'ai-cm-qwen-live-tail-request',
      qwenLiveTailRestore: 'ai-cm-qwen-live-tail-restore',
      qwenExportSnapshotRequest: 'ai-cm-qwen-export-snapshot-request',
      qwenExportSnapshotResponse: 'ai-cm-qwen-export-snapshot-response',

      // PDF
      pdfHello: 'ai-cm-pdf-hello',
      pdfReady: 'ai-cm-pdf-ready',
      pdfResult: 'ai-cm-pdf-result',
      pdfCancel: 'ai-cm-pdf-cancel',
      pdfLocalReady: 'ai-cm-pdf-local-ready',
      pdfLocalResult: 'ai-cm-pdf-local-result',

      // Gemini / AI Studio / поиск
      geminiNoOlderHistory: 'ai-cm-gemini-no-older-history',
      googleSearchReady: 'ai-cm-google-search-ready',
      gsaProbeState: 'ai-cm-gsa-probe-state',
      aistudioNet: 'ai-cm-aistudio-net',
      aistudioNetSettings: 'ai-cm-aistudio-net-settings',

      // DeepSeek
      deepseekFilesDrain: 'ai-cm-deepseek-files-drain',
      deepseekFilesDrainDone: 'ai-cm-deepseek-files-drain-done',
      deepseekFilesStateRequest: 'ai-cm-deepseek-files-state-request',
      deepseekFilesStateResponse: 'ai-cm-deepseek-files-state-response',
      deepseekModelSettings: 'ai-cm-deepseek-model-settings',
      deepseekNetSync: 'ai-cm-deepseek-net-sync',
      deepseekNetSyncDone: 'ai-cm-deepseek-net-sync-done',
      deepseekSettingsCaptured: 'ai-cm-deepseek-settings-captured',
      deepseekSseFinished: 'ai-cm-deepseek-sse-finished',
      deepseekStreamFlush: 'ai-cm-deepseek-stream-flush',
      deepseekStreamProbe: 'ai-cm-deepseek-stream-probe',
      deepseekStreamProbeResponse: 'ai-cm-deepseek-stream-probe-response',
      deepseekStreamState: 'ai-cm-deepseek-stream-state'
    });
  });

  test('имена не дублируются и все в пространстве ai-cm-', function () {
    const values = Object.keys(AI_CM_EVENTS).map(function (k) { return AI_CM_EVENTS[k]; });
    expect(new Set(values).size).toBe(values.length);
    values.forEach(function (v) {
      expect(v.indexOf('ai-cm-')).toBe(0);
    });
  });
});
