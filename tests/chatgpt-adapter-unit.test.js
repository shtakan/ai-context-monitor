/**
 * Direct-import unit layer for adapters/chatgpt-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://chatgpt.com/c/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('ChatGPTAdapter (direct import)', () => {
  let ctx;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
    document.body.innerHTML = '';
  });

  function load() {
    ctx = loadAdapter('chatgpt-adapter');
    return ctx;
  }

  test('constructor initializes chatgpt selectors', () => {
    load();

    expect(ctx.adapter.siteName).toBe('chatgpt');
    expect(ctx.adapter._turnSelectors).toEqual(['[data-turn-key]']);
    expect(ctx.adapter._lastTurnStats).toEqual({
      turns: 0, users: 0, assistants: 0, skippedUnknown: 0, looseUsers: 0
    });
  });

  test('extractMessages reads turn-based user/assistant pairs', () => {
    load();
    document.body.innerHTML = [
      '<article data-turn-key="t1">',
      '  <div class="bg-user-message">Вопрос 1</div>',
      '  <div class="block-abc"><p>Ответ 1</p></div>',
      '</article>',
      '<article data-turn-key="t2">',
      '  <div class="bg-user-message">Вопрос 2</div>',
      '  <div class="content-xyz"><p>Первая строка</p><p>Вторая строка</p></div>',
      '</article>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Вопрос 1' },
      { role: 'assistant', content: 'Ответ 1' },
      { role: 'user', content: 'Вопрос 2' },
      { role: 'assistant', content: 'Первая строка\nВторая строка' }
    ]);
    expect(ctx.adapter._lastTurnStats).toEqual({
      turns: 2, users: 2, assistants: 2, skippedUnknown: 0, looseUsers: 0
    });
  });

  test('ignores a hidden previous conversation tree', () => {
    load();
    document.body.innerHTML = [
      '<div style="display:none">',
      '  <article data-turn-key="old">',
      '    <div class="bg-user-message">Старый вопрос</div>',
      '    <div class="block-old"><p>Старый ответ</p></div>',
      '  </article>',
      '</div>',
      '<article data-turn-key="new">',
      '  <div class="bg-user-message">Новый вопрос</div>',
      '  <div class="block-new"><p>Новый ответ</p></div>',
      '</article>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Новый вопрос' },
      { role: 'assistant', content: 'Новый ответ' }
    ]);
    expect(ctx.adapter._lastTurnStats.turns).toBe(1);
  });

  test('ignores aria-hidden ancestor', () => {
    load();
    document.body.innerHTML = [
      '<div aria-hidden="true">',
      '  <div class="markdown"><p>Скрытый ответ</p></div>',
      '</div>',
      '<div class="markdown"><p>Видимый ответ</p></div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'Видимый ответ' }
    ]);
  });

  test('isOnDialogPage is false when only hidden turns exist', () => {
    load();
    document.body.innerHTML =
      '<div hidden><article data-turn-key="old"><div class="bg-user-message">Q</div></article></div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(false);
  });

  test('new chat / ignores legacy sidebar nodes', () => {
    load();
    window.history.pushState({}, '', '/');
    try {
      document.body.innerHTML =
        '<div class="markdown"><p>Текст сайдбара или подсказки</p></div>';
      expect(ctx.adapter.isOnDialogPage()).toBe(false);
      expect(ctx.adapter.extractMessages()).toEqual([]);
    } finally {
      window.history.pushState({}, '', '/c/abc');
    }
  });

  test('assistant falls back to the longest text node when no block marker exists', () => {
    load();
    document.body.innerHTML = [
      '<article data-turn-key="t1">',
      '  <div class="bg-user-message">Q</div>',
      '  <div class="plain-answer">Длинный ответ без маркера контейнера</div>',
      '</article>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q' },
      { role: 'assistant', content: 'Длинный ответ без маркера контейнера' }
    ]);
  });

  test('loose user turns outside [data-turn-key] pair with the next sibling', () => {
    load();
    document.body.innerHTML = [
      '<div class="bg-user-message">Хвостовой вопрос</div>',
      '<div class="plain">Хвостовой ответ</div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Хвостовой вопрос' },
      { role: 'assistant', content: 'Хвостовой ответ' }
    ]);
    expect(ctx.adapter._lastTurnStats.looseUsers).toBe(1);
  });

  test('legacy markdown layer is used only when the live layer found nothing', () => {
    load();
    document.body.innerHTML = [
      '<div class="markdown"><p>Ответ ассистента</p></div>',
      '<div class="whitespace-pre-wrap user-message-bubble-color">Вопрос</div>',
      '<div class="unknown-node whitespace-pre-wrap">Неизвестная роль</div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'Ответ ассистента' },
      { role: 'user', content: 'Вопрос' }
    ]);
    expect(ctx.adapter._lastTurnStats.skippedUnknown).toBe(1);
  });

  test('_detectRole classifies markdown, user marker and unknown', () => {
    load();
    document.body.innerHTML = [
      '<div id="md" class="markdown">a</div>',
      '<div id="user" class="user-message-bubble-color">b</div>',
      '<div id="unknown" class="other">c</div>',
      '<div id="nested"><div id="inner" class="bg-user-message">d</div></div>'
    ].join('');

    expect(ctx.adapter._detectRole(document.getElementById('md'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('user'))).toBe('user');
    expect(ctx.adapter._detectRole(document.getElementById('unknown'))).toBe('unknown');
    expect(ctx.adapter._detectRole(document.getElementById('inner'))).toBe('user');
  });

  test('_extractText strips buttons/svg and preserves block boundaries', () => {
    load();
    document.body.innerHTML = [
      '<div id="answer" class="block-x">',
      '<p>Первый абзац</p>',
      '<p>Второй<button>copy</button> абзац</p>',
      '<svg><text>icon</text></svg>',
      '</div>'
    ].join('');

    expect(ctx.adapter._extractText(document.getElementById('answer'))).toBe('Первый абзац\nВторой абзац');
  });

  test('_extractText uses paragraph lines for markdown render', () => {
    load();
    document.body.innerHTML = '<div id="md" class="markdown"><p> Строка 1 </p><p>Строка 2</p></div>';

    expect(ctx.adapter._extractText(document.getElementById('md'))).toBe('Строка 1\nСтрока 2');
  });

  test('answer prefix is trimmed from assistant content', () => {
    load();
    document.body.innerHTML = [
      '<article data-turn-key="t1">',
      '  <div class="bg-user-message">Q</div>',
      '  <div class="block-a">ChatGPT said: Clean answer</div>',
      '</article>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q' },
      { role: 'assistant', content: 'Clean answer' }
    ]);
  });

  test('getFullDialogText, getVisibleMessages and getLastAssistantText use the same extraction', () => {
    load();
    document.body.innerHTML = [
      '<article data-turn-key="t1">',
      '  <div class="bg-user-message">Q1</div>',
      '  <div class="block-a">A1</div>',
      '</article>',
      '<article data-turn-key="t2">',
      '  <div class="bg-user-message">Q2</div>',
      '  <div class="block-b">A2</div>',
      '</article>'
    ].join('');

    expect(ctx.adapter.getFullDialogText()).toBe('Q1\nA1\nQ2\nA2');
    expect(ctx.adapter.getVisibleMessages()).toEqual([
      { role: 'user', text: 'Q1' },
      { role: 'assistant', text: 'A1' },
      { role: 'user', text: 'Q2' },
      { role: 'assistant', text: 'A2' }
    ]);
    expect(ctx.adapter.getLastAssistantText()).toBe('A2');
  });

  test('getVisibleMessages and getLastAssistantText swallow extraction errors', () => {
    load();
    ctx.adapter._findMessageElements = () => { throw new Error('boom'); };

    expect(ctx.adapter.getVisibleMessages()).toEqual([]);
    expect(ctx.adapter.getLastAssistantText()).toBe('');
    expect(ctx.called.swallowSoft).toBe(2);
  });

  test('isOnDialogPage checks turn, user and legacy selectors', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    document.body.innerHTML = '<div data-turn-key="t1"></div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<div class="bg-user-message">Q</div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<div class="markdown">legacy</div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);
  });

  test('detectModel reads the model switcher and logs once', () => {
    load();
    document.body.innerHTML = '<button data-testid="model-switcher">GPT-5.1</button>';

    expect(ctx.adapter.detectModel()).toBe('GPT-5.1');
    expect(ctx.adapter.detectModel()).toBe('GPT-5.1');
    expect(ctx.logs.filter((e) => String(e.args[0]).indexOf('[model-detect][DOM]') !== -1).length).toBe(1);
  });

  test('detectModel falls back to aria-label/title and then null', () => {
    load();
    document.body.innerHTML = '<div aria-label="Модель Claude 3.5"></div>';
    expect(ctx.adapter.detectModel()).toBe('Claude 3.5 ');

    ctx.cleanup();
    ctx = loadAdapter('chatgpt-adapter');
    document.body.innerHTML = '<button data-testid="model-switcher">ChatGPT</button>';
    expect(ctx.adapter.detectModel()).toBeNull();
  });

  test('detectModel swallows document failures', () => {
    load();
    const real = document.querySelectorAll;
    document.querySelectorAll = () => { throw new Error('broken'); };

    try {
      expect(ctx.adapter.detectModel()).toBeNull();
      expect(ctx.called.swallowSoft).toBe(1);
    } finally {
      document.querySelectorAll = real;
    }
  });

  test('detectContextSaturation finds the full-context banner', () => {
    load();
    document.body.innerHTML = [
      '<div class="banner">',
      '  <h2>Контекстное окно заполнено</h2>',
      '  <button>Новый чат</button>',
      '</div>'
    ].join('');

    expect(ctx.adapter.detectContextSaturation()).toEqual({ active: true, reason: 'chatgpt-context-full' });
  });

  test('detectContextSaturation ignores unrelated "Новый чат" controls', () => {
    load();
    document.body.innerHTML = [
      '<div class="thread">Контекстное окно заполнено в тексте пользователя</div>',
      '<button>Новый чат</button>'
    ].join('');

    expect(ctx.adapter.detectContextSaturation()).toEqual({ active: false, reason: '' });
  });

  test('detectContextSaturation swallows document failures', () => {
    load();
    const real = document.querySelectorAll;
    document.querySelectorAll = () => { throw new Error('broken'); };

    try {
      expect(ctx.adapter.detectContextSaturation()).toEqual({ active: false, reason: '' });
      expect(ctx.called.swallowSoft).toBe(1);
    } finally {
      document.querySelectorAll = real;
    }
  });

  test('diagnostic gate reports turn stats and roles-miss', () => {
    load();
    document.body.innerHTML = '<article data-turn-key="t1"><div class="bg-user-message">Q only</div></article>';
    global.aiCmDiagOn = () => true;

    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'user', content: 'Q only' }]);
    expect(ctx.called.aiCmDiagLine).toBe(2);
  });
});
