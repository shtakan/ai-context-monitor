/**
 * №6: контракт cross-world события ai-cm-full-history.
 *
 * Тест проверяет чистый валидатор utils/event-contracts.ts на формах,
 * которые реально эмитят MAIN-перехватчики, и на типовых расхождениях.
 */

'use strict';

const {
  hasFullHistoryEnvelope,
  validateFullHistoryDetail,
} = require('../utils/event-contracts.ts');

describe('event contract: fullHistory', () => {
  test('минимальный валидный detail', () => {
    expect(validateFullHistoryDetail({ text: 'hello', count: 1 })).toEqual([]);
  });

  test('валидный detail в форме ChatGPT/Gemini', () => {
    const detail = {
      text: 'user\nassistant',
      count: 2,
      lastMessageText: 'assistant',
      modelSlug: 'gpt-6',
      messageTexts: ['user', 'assistant'],
      messageIds: ['u1', 'a1'],
      messages: [{ role: 'user', text: 'user' }, { role: 'assistant', text: 'assistant' }],
      native: { mapping: {} },
      attachTokens: 10,
      attachBreak: { imgTokens: 10, docTokens: 0, imgCount: 1, docCount: 0 },
      historyComplete: true,
      serverTokens: 0,
    };
    expect(validateFullHistoryDetail(detail)).toEqual([]);
  });

  test('messageIds могут быть number (адаптеры приводят к String на чтении)', () => {
    expect(validateFullHistoryDetail({ text: 'x', count: 1, messageIds: [1, 2] })).toEqual([]);
  });

  test('лишние поля не ломают контракт', () => {
    expect(validateFullHistoryDetail({ text: 'x', count: 1, futureField: { a: 1 } })).toEqual([]);
  });

  test('runtime-конверт: обязательные text/count/messages', () => {
    expect(hasFullHistoryEnvelope({ text: 'x', count: 1 })).toBe(true);
    expect(hasFullHistoryEnvelope({ text: 'x', count: 1, messages: [] })).toBe(true);
    expect(hasFullHistoryEnvelope({ text: 'x', count: 1, messages: {} })).toBe(false);
    expect(hasFullHistoryEnvelope({ text: 1, count: 1 })).toBe(false);
    expect(hasFullHistoryEnvelope({ text: 'x' })).toBe(false);
    expect(hasFullHistoryEnvelope(null)).toBe(false);
  });

  test.each([
    ['null', null, ['<detail>']],
    ['не объект', 'text', ['<detail>']],
    ['нет text', { count: 1 }, ['text']],
    ['text не строка', { text: 1, count: 1 }, ['text']],
    ['нет count', { text: 'x' }, ['count']],
    ['count строка', { text: 'x', count: '1' }, ['count']],
    ['count отрицательный', { text: 'x', count: -1 }, ['count']],
    ['messages не массив', { text: 'x', count: 1, messages: {} }, ['messages']],
    ['message без text', { text: 'x', count: 1, messages: [{ role: 'user' }] }, []],
    ['message.text не строка', { text: 'x', count: 1, messages: [{ text: 1 }] }, ['messages[0].text']],
    ['messageTexts с числом', { text: 'x', count: 1, messageTexts: ['a', 2] }, ['messageTexts']],
    ['messageIds с объектом', { text: 'x', count: 1, messageIds: ['a', {}] }, ['messageIds']],
    ['attachBreak не объект', { text: 'x', count: 1, attachBreak: 'x' }, ['attachBreak']],
    ['attachBreak.imgTokens строка', { text: 'x', count: 1, attachBreak: { imgTokens: '1' } }, ['attachBreak.imgTokens']],
    ['historyComplete не boolean', { text: 'x', count: 1, historyComplete: 1 }, ['historyComplete']],
    ['serverTokens не число', { text: 'x', count: 1, serverTokens: '0' }, ['serverTokens']],
  ])('%s', (_name, detail, expected) => {
    expect(validateFullHistoryDetail(detail)).toEqual(expected);
  });
});
