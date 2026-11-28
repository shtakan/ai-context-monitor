'use strict';
/**
 * BUG-26 (SPA): экспорт из попапа не должен молча уходить в host-level кэш
 * ДРУГОГО разговора, когда content script не ответил на странице чата.
 *
 * Сценарий бага: попап открыт на чате A (aiCmHistory:A), пользователь перешёл
 * SPA на чат B; снимок B ещё не готов, sendMessage не дал данных — и MD собирался
 * из кэша чата A.
 */
const { openOptionsExportGate } = require('./helpers/options-export-gate');

const HOST = 'chat.qwen.ai';
const OLD_CONV = 'aaaaaaaa-1111-4111-8111-111111111111';
const NEW_CONV = 'bbbbbbbb-2222-4222-8222-222222222222';
const TAB_URL = 'https://chat.qwen.ai/c/' + NEW_CONV;

function oldHistory() {
  return {
    host: HOST,
    site: 'qwen',
    convId: OLD_CONV,
    model: 'Qwen3.8-Max',
    tokens: 249937,
    limit: 1000000,
    percent: 25,
    updatedAt: Date.now(),
    messages: [{ role: 'user', text: 'старый чат' }]
  };
}

function spyDownloads() {
  const files = [];
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) files.push(this.download);
  };
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = function () { return 'blob:bug26'; };
  URL.revokeObjectURL = function () {};
  return {
    files: files,
    restore: function () {
      HTMLAnchorElement.prototype.click = origClick;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  };
}

describe('BUG-26: кросс-чат-фолбэк ручного экспорта', function () {
  let spy = null;
  afterEach(function () {
    if (spy) { spy.restore(); spy = null; }
  });

  test('снимка нет, кэш другого чата — экспорт заблокирован, подсказка «Обновите страницу»', function () {
    const gate = openOptionsExportGate({
      host: HOST,
      tabUrl: TAB_URL,
      history: oldHistory(),
      snapshot: null
    });
    spy = spyDownloads();
    expect(gate.md.disabled).toBe(false);
    gate.md.click();
    expect(spy.files).toHaveLength(0);
    expect(gate.hint.textContent).toBe('Обновите страницу');
  });

  test('снимка нет, кэш того же чата — прежний host-level фолбэк разрешён', function () {
    const hist = oldHistory();
    hist.convId = NEW_CONV;
    const gate = openOptionsExportGate({
      host: HOST,
      tabUrl: TAB_URL,
      history: hist,
      snapshot: null
    });
    spy = spyDownloads();
    gate.md.click();
    expect(spy.files).toHaveLength(1);
    expect(spy.files[0]).toContain('Qwen3.8-Max');
    expect(spy.files[0]).toMatch(/\.md$/);
  });

  test('снимок текущего чата есть — экспортируется он, кэш не участвует', function () {
    const gate = openOptionsExportGate({
      host: HOST,
      tabUrl: TAB_URL,
      history: oldHistory(),
      snapshot: {
        convId: NEW_CONV,
        site: 'qwen',
        model: 'Qwen3.7-Plus',
        tokens: 1186363,
        limit: 1000000,
        percent: 118.6,
        messages: [{ role: 'user', text: 'новый чат' }]
      }
    });
    spy = spyDownloads();
    gate.json.click();
    expect(spy.files).toHaveLength(1);
    expect(spy.files[0]).toContain('Qwen3.7-Plus');
    expect(spy.files[0]).toMatch(/\.json$/);
  });
});
