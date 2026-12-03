/**
 * P2-3: каталог ключей хранилища — значения заморожены.
 *
 * Ключи — часть совместимости: старые версии оставляют данные под этими
 * именами, переименование = потеря архивов/журналов. Тест грузит реальный
 * `utils/storage-keys.ts` и фиксирует точные строки.
 *
 * Behavior-only: ни одного readFileSync по коду продукта.
 */
'use strict';

const K = require('../utils/storage-keys.ts');

describe('P2-3: storage-keys — контракт хранилища', function () {
  test('ключи сохраняют исторические строки', function () {
    expect(K.AI_ARCHIVE_PREFIX).toBe('aiCmArchive:');
    expect(K.AI_CONV_SOURCE_PREFIX).toBe('aiCmConvSource:');
    expect(K.AI_CM_LIVE_TAIL_PREFIX).toBe('aiCmLiveTail:');
    expect(K.AI_CM_PROVIDER_USAGE_PREFIX).toBe('aiCmProviderUsage:');
    expect(K.AI_CM_FIRED_SESSION_PREFIX).toBe('aiCmFired:');
    expect(K.AI_CM_BYOK_SESSION_KEY).toBe('aiCmApiKeySession');
    expect(K.AI_CM_LAST_SW_START_KEY).toBe('aiCmLastSwStart');
    expect(K.AI_CM_PROACTIVE_KEY).toBe('aiCmProactive');
    expect(K.AI_CM_PROACTIVE_NOTIFY_KEY).toBe('aiCmProactiveNotify');
    expect(K.AI_CM_V2_KEY).toBe('aiCmV2');
    expect(K.AI_CM_V2_MESSAGES_KEY).toBe('aiCmV2Messages');
    expect(K.AI_CM_V2_METRICS_KEY).toBe('aiCmV2Metrics');
  });

  test('префиксы заканчиваются двоеточием, значения не дублируются', function () {
    const prefixes = [
      K.AI_ARCHIVE_PREFIX,
      K.AI_CONV_SOURCE_PREFIX,
      K.AI_CM_LIVE_TAIL_PREFIX,
      K.AI_CM_PROVIDER_USAGE_PREFIX,
      K.AI_CM_FIRED_SESSION_PREFIX
    ];
    prefixes.forEach(function (p) { expect(p.slice(-1)).toBe(':'); });
    const all = Object.keys(K).map(function (k) { return K[k]; });
    expect(new Set(all).size).toBe(all.length);
  });
});
