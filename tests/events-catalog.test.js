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
  test('Qwen-события сохраняют исторические имена', function () {
    expect(AI_CM_EVENTS).toEqual({
      conversationChanged: 'ai-cm-conversation-changed',
      fullHistory: 'ai-cm-full-history',
      qwenProviderUsage: 'ai-cm-qwen-provider-usage',
      pdfHello: 'ai-cm-pdf-hello',
      pdfReady: 'ai-cm-pdf-ready',
      pdfResult: 'ai-cm-pdf-result',
      pdfCancel: 'ai-cm-pdf-cancel',
      pdfLocalReady: 'ai-cm-pdf-local-ready',
      pdfLocalResult: 'ai-cm-pdf-local-result'
    });
  });

  test('имена не дублируются', function () {
    const values = Object.keys(AI_CM_EVENTS).map(function (k) { return AI_CM_EVENTS[k]; });
    expect(new Set(values).size).toBe(values.length);
    values.forEach(function (v) {
      expect(v.indexOf('ai-cm-')).toBe(0);
    });
  });
});
