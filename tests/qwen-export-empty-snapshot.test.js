'use strict';
/**
 * BUG-28 follow-up: пустой qSnap.messages после SPA не должен перекрывать
 * DOM-адаптер Qwen. Иначе buildHistoryMessages() отдаёт [], адаптерная база не
 * принимается, и бейдж навсегда остаётся в spa-suppress («—»).
 */
const { moduleSource } = require('./helpers/content-source.js');

const MGR = moduleSource('export-manager.ts');

function fnDecl(src, name) {
  const start = src.indexOf('function ' + name + '(');
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced: ' + name);
}

const collect = new Function('ctx',
  'with (ctx) { ' + fnDecl(MGR, 'aiCmCollectExportSource') + '\n return aiCmCollectExportSource; }'
);

function baseCtx(qSnap) {
  return {
    baseSeen: false,
    lastBaseTexts: [],
    currentAdapter: {
      siteName: 'qwen',
      extractMessages: function () {
        return [{ role: 'user', text: 'вопрос' }, { role: 'assistant', text: 'ответ' }];
      }
    },
    getCurrentConvId: function () { return 'chat-1'; },
    aiCmQwenExportSnapshotSync: function () { return qSnap; },
    AiCmExportEmitPipeline: {
      pickExportSource: function () { return 'adapter'; },
      normalizeExportMessages: function (raw) {
        return raw.map(function (m) { return { role: m.role, text: m.text }; });
      }
    },
    aiCmFinalizeExportMessages: function (msgs) { return msgs; },
    aiCmSanitizeEmitUserTexts: function (msgs) { return msgs; },
    swallowSoft: function () { },
    swallow: function () { },
    window: {}
  };
}

describe('BUG-28 follow-up: пустой qSnap не блокирует адаптер', function () {
  test('qSnap.messages=[] → collect отдаёт сообщения DOM-адаптера', function () {
    const out = collect(baseCtx({ chatId: 'chat-1', messages: [], native: null }))();
    expect(out).toHaveLength(2);
    expect(out[1].text).toBe('ответ');
  });

  test('qSnap.messages=null → тоже адаптер', function () {
    const out = collect(baseCtx({ chatId: 'chat-1', messages: null, native: null }))();
    expect(out).toHaveLength(2);
  });

  test('source-пин: пустой qSnap не проходит условие qMsgs', function () {
    expect(fnDecl(MGR, 'aiCmCollectExportSource')).toContain('qMsgs.length > 0');
  });
});
