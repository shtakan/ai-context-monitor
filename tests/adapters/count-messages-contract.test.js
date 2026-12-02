/**
 * P1-1: контракт Adapter.countMessages на реальных DOM-фикстурах.
 *
 * Зачем: пути, которым нужно только число сообщений (GET_STATS, stale, терминал),
 * не должны платить за полный extractMessages(). База отвечает extractMessages().length;
 * Qwen переопределяет метод дешёвым countMessageNodes().
 *
 * Что проверяется ПОВЕДЕНИЕМ (без чтения product-исходников):
 *   - у каждого адаптера countMessages() есть и на фикстуре равен extractMessages().length;
 *   - Qwen считает БЕЗ вызова extractMessages (счётчик вызовов в песочнице);
 *   - семантика Qwen — приближение сверху: «.»-узел считается, но в extract не попадает.
 *     Поэтому count годится для «есть ли сообщения», а отображаемое число берётся из
 *     baseCount/aiCmAdapterBaseCount (туда пишется extract).
 *
 * Фикстуры — те же разметки, что в contract-* тестах (DOM-снимки ChatGPT/Qwen,
 * google-folwr-open.html, inline-срезы DeepSeek/AI Studio/Gemini), только усечённые
 * до минимума, который нужен счётчику.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { loadAdapter, loadSource } = require('../helpers/adapter-harness');

const ROOT = path.join(__dirname, '..', '..');

function mount(html) {
  document.body.innerHTML = html || '';
  return document;
}

/**
 * Контракт: метод есть, число совпадает с длиной извлечения.
 * @returns {number} число сообщений — вызывающий пин может сверить с известным.
 */
function expectCountMatchesExtract(adapter) {
  expect(typeof adapter.countMessages).toBe('function');
  const extracted = adapter.extractMessages();
  const counted = adapter.countMessages();
  expect(counted).toBe(extracted.length);
  return counted;
}

function loadOne(file, location, exportExpr) {
  return loadAdapter(file, { document: document, location: location, exportExpr: exportExpr }).Adapter;
}

afterEach(function () {
  document.body.innerHTML = '';
});

describe('P1-1: countMessages — базовый контракт', function () {
  test('BaseAdapter по умолчанию считает через extractMessages()', function () {
    const res = loadSource(['adapters/base-adapter.ts'], { returnExpr: 'BaseAdapter' });
    const Base = res.value;
    class Stub extends Base {
      extractMessages() {
        return [
          { role: 'user', content: 'a' },
          { role: 'assistant', content: 'b' },
          { role: 'user', content: 'c' }
        ];
      }
    }
    expect(new Stub().countMessages()).toBe(3);
  });
});

describe('P1-1: countMessages — все адаптеры на фикстурах', function () {
  test('Gemini: 2 хода (user + model) → 4', function () {
    mount(
      '<turn-container data-turn="1">' +
        '<div class="user-query">Сколько токенов в диалоге?</div>' +
        '<div class="model-response">Около 1 200 токенов.</div>' +
      '</turn-container>' +
      '<turn-container data-turn="2">' +
        '<div class="user-query">А в файле?</div>' +
        '<div class="model-response">В файле — 594 645 символов.</div>' +
      '</turn-container>'
    );
    const adapter = loadOne('adapters/gemini-adapter.ts',
      { hostname: 'gemini.google.com', pathname: '/app/fixture' }, 'GeminiAdapter');
    expect(expectCountMatchesExtract(adapter)).toBe(4);
  });

  test('ChatGPT: 2 хода [data-turn-key] → 4', function () {
    mount(
      '<div data-turn-key="turn-1">' +
        '<div class="bg-user-message"><div class="whitespace-pre-wrap">Вопрос 1</div></div>' +
        '<div class="block-aaaaaa"><p>Ответ 1</p></div>' +
      '</div>' +
      '<div data-turn-key="turn-2">' +
        '<div class="bg-user-message"><div class="whitespace-pre-wrap">Вопрос 2</div></div>' +
        '<div class="block-bbbbbb"><p>Ответ 2</p></div>' +
      '</div>'
    );
    const adapter = loadOne('adapters/chatgpt-adapter.ts',
      { hostname: 'chatgpt.com', pathname: '/c/fixture' }, 'ChatGPTAdapter');
    expect(expectCountMatchesExtract(adapter)).toBe(4);
  });

  test('DeepSeek: user + assistant → 2', function () {
    mount(
      '<div class="ds-message"><div class="d29f3d7d">Вопрос пользователя</div></div>' +
      '<div class="ds-message ds-assistant-message">' +
        '<div class="ds-markdown"><p class="ds-markdown-paragraph">Ответ ассистента</p></div>' +
      '</div>'
    );
    const adapter = loadOne('adapters/deepseek-adapter.ts',
      { hostname: 'chat.deepseek.com', pathname: '/a/chat/s/fixture' }, 'DeepSeekAdapter');
    expect(expectCountMatchesExtract(adapter)).toBe(2);
  });

  test('AI Studio: 1 user + 1 assistant (ms-cmark-node) → 2', function () {
    mount(
      '<div class="chat-container">' +
        '<ms-cmark-node class="cmark-node v3-font-body user-chunk"><p>Сколько токенов?</p></ms-cmark-node>' +
        '<ms-cmark-node class="cmark-node v3-font-body"><p>Около 1 200.</p></ms-cmark-node>' +
      '</div>'
    );
    const res = loadSource(
      ['adapters/base-adapter.ts', 'adapters/gemini-adapter.ts', 'adapters/aistudio-adapter.ts'],
      {
        document: document,
        location: { hostname: 'aistudio.google.com', pathname: '/prompts/new_chat' },
        exportExpr: 'AistudioAdapter'
      });
    expect(expectCountMatchesExtract(new res.value())).toBe(2);
  });

  test('Google Search: существующая фикстура google-folwr-open.html непуста', function () {
    const html = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'google-folwr-open.html'), 'utf8');
    mount(html);
    const adapter = loadOne('adapters/google-search-adapter.ts',
      { hostname: 'www.google.com', pathname: '/search' }, 'GoogleSearchAdapter');
    expect(expectCountMatchesExtract(adapter)).toBeGreaterThan(0);
  });

  test('Claude: DOM-заглушка (источник — сеть) → 0 = 0', function () {
    mount('');
    const adapter = loadOne('adapters/claude-adapter.ts',
      { hostname: 'claude.ai', pathname: '/chat/fixture' }, 'ClaudeAdapter');
    expect(expectCountMatchesExtract(adapter)).toBe(0);
  });

  test('Perplexity: DOM-заглушка (источник — сеть) → 0 = 0', function () {
    mount('');
    const adapter = loadOne('adapters/perplexity-adapter.ts',
      { hostname: 'www.perplexity.ai', pathname: '/search/fixture' }, 'PerplexityAdapter');
    expect(expectCountMatchesExtract(adapter)).toBe(0);
  });

  test('Qwen: 2 реплики с панелью размышлений → 2', function () {
    mount(
      '<div class="chat-messages-container"><div class="chat-messages">' +
        '<div class="qwen-chat-message-select-turn"><div class="qwen-chat-message-select-turn-message">' +
          '<div class="qwen-chat-message qwen-chat-message-user">' +
            '<div class="chat-user-message-container">привет</div>' +
          '</div>' +
        '</div></div>' +
        '<div class="qwen-chat-message-select-turn"><div class="qwen-chat-message-select-turn-message">' +
          '<div class="qwen-chat-message qwen-chat-message-assistant">' +
            '<div class="qwen-chat-thinking">Завершено размышление\nПользователь здоровается.</div>' +
            '<div class="qwen-chat-message-content"><p>Привет!</p><p>Чем помочь?</p></div>' +
          '</div>' +
        '</div></div>' +
      '</div></div>'
    );
    const adapter = loadOne('adapters/qwen-adapter.ts',
      { hostname: 'chat.qwen.ai', pathname: '/c/fixture' }, 'QwenAdapter');
    expect(expectCountMatchesExtract(adapter)).toBe(2);
  });
});

describe('P1-1: Qwen countMessages — дешёвый путь и границы семантики', function () {
  function qwenTurn(role, inner) {
    return '<div class="qwen-chat-message-select-turn"><div class="qwen-chat-message-select-turn-message">' +
      '<div class="qwen-chat-message qwen-chat-message-' + role + '">' + inner + '</div>' +
      '</div></div>';
  }

  function loadQwen() {
    return loadOne('adapters/qwen-adapter.ts',
      { hostname: 'chat.qwen.ai', pathname: '/c/fixture' }, 'QwenAdapter');
  }

  test('count не вызывает extractMessages (иначе выигрыша нет)', function () {
    mount(
      qwenTurn('user', '<div class="chat-user-message-container">привет</div>') +
      qwenTurn('assistant', '<div class="qwen-chat-message-content"><p>Привет!</p></div>')
    );
    const adapter = loadQwen();
    let extracted = 0;
    const original = adapter.extractMessages.bind(adapter);
    adapter.extractMessages = function () { extracted++; return original(); };

    expect(adapter.countMessages()).toBe(2);
    expect(extracted).toBe(0);
  });

  test('приближение сверху: «.»-узел считается, но в extract не попадает', function () {
    mount(
      qwenTurn('user', '<div class="chat-user-message-container">привет</div>') +
      qwenTurn('assistant', '.')
    );
    const adapter = loadQwen();

    expect(adapter.extractMessages()).toHaveLength(1);
    // count = 2 — это документированная граница: для отображаемых чисел берём
    // baseCount/aiCmAdapterBaseCount, для stale/терминала достаточно «> 0».
    expect(adapter.countMessages()).toBe(2);
  });

  test('пустой DOM: 0 сообщений — 0 и по счётчику', function () {
    mount('');
    expect(loadQwen().countMessages()).toBe(0);
  });
});
