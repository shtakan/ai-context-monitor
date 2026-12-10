/**
 * Direct-import unit layer for adapters/deepseek-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://chat.deepseek.com/a/chat/s/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('DeepSeekAdapter (direct import)', () => {
  let ctx;

  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
    document.body.innerHTML = '';
    localStorage.clear();
    sessionStorage.clear();
  });

  function load() {
    ctx = loadAdapter('deepseek-adapter');
    return ctx;
  }

  test('constructor initializes deepseek defaults', () => {
    load();

    expect(ctx.adapter.siteName).toBe('deepseek');
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[DeepSeekAdapter] Инициализирован') !== -1)).toBe(true);
  });

  test('extractMessages reads user and markdown assistant bubbles', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message"><div class="d29f3d7d">Вопрос</div></div>',
      '<div class="ds-message"><div class="ds-markdown">',
      '<p>Первый абзац</p><p>Второй абзац</p>',
      '</div></div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Вопрос' },
      { role: 'assistant', content: 'Первый абзац\nВторой абзац' }
    ]);
  });

  test('extractMessages attaches reasoning-only panels to the next assistant turn', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message ds-think">DeepThink · 12 с План решения</div>',
      '<div class="ds-message"><div class="d29f3d7d">Вопрос</div></div>',
      '<div class="ds-message"><div class="ds-markdown"><p>Ответ</p></div></div>'
    ].join('');

    const messages = ctx.adapter.extractMessages();
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: 'user', content: 'Вопрос' });
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].content).toBe('Ответ');
    expect(messages[1].hiddenReasoning).toBe('План решения');
  });

  test('extractMessages captures reasoning nested inside an assistant bubble', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message">',
      '  <div class="ds-think">Размышления: шаг 1</div>',
      '  <div class="ds-markdown"><p>Ответ</p></div>',
      '</div>'
    ].join('');

    const messages = ctx.adapter.extractMessages();
    expect(messages).toEqual([
      { role: 'assistant', content: 'Ответ', hiddenReasoning: 'шаг 1' }
    ]);
  });

  test('extractMessages attaches trailing orphan reasoning to the previous assistant', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message"><div class="ds-markdown"><p>Ответ</p></div></div>',
      '<div class="ds-message ds-think">Thinking: хвост</div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'Ответ', hiddenReasoning: 'хвост' }
    ]);
  });

  test('extractMessages keeps one message for a nested markdown container', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message"><div class="ds-message ds-markdown">nested</div></div>'
    ].join('');

    // The nested ds-markdown node is skipped; its outer ds-message provides the text.
    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'nested' }
    ]);
  });

  test('extractMessages skips UI artifacts without letters or digits', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message"><div class="d29f3d7d">.</div></div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([]);
  });

  test('extractMessages returns [] when the document throws', () => {
    load();
    const real = document.querySelectorAll;
    document.querySelectorAll = () => { throw new Error('broken'); };

    try {
      expect(ctx.adapter.extractMessages()).toEqual([]);
      expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[DeepSeekAdapter] Ошибка:') !== -1)).toBe(true);
    } finally {
      document.querySelectorAll = real;
    }
  });

  test('diagnostic gate counts nested, reasoning-only, empty and artifact nodes', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message"><div class="ds-message ds-markdown">nested</div></div>',
      '<div class="ds-message ds-think">DeepThink: план</div>',
      '<div class="ds-message"><div class="d29f3d7d">.</div></div>',
      '<div class="ds-message"><div class="d29f3d7d">Q</div></div>',
      '<div>BDS: injected</div>'
    ].join('');
    global.aiCmDiagOn = () => true;

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'nested', hiddenReasoning: 'план' },
      { role: 'user', content: 'Q' }
    ]);
    expect(ctx.called.aiCmDiagLine).toBe(1);
  });

  test('_detectRole classifies user, markdown, nested markdown and reasoning-only', () => {
    load();
    document.body.innerHTML = [
      '<div id="user" class="d29f3d7d">u</div>',
      '<div id="md" class="ds-markdown">m</div>',
      '<div id="outer"><span class="ds-markdown-paragraph">m</span></div>',
      '<div id="think" class="ds-think">t</div>',
      '<div id="plain">p</div>'
    ].join('');

    expect(ctx.adapter._detectRole(document.getElementById('user'))).toBe('user');
    expect(ctx.adapter._detectRole(document.getElementById('md'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('outer'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('think'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('plain'))).toBe('user');
  });

  test('_stripReasoningHeader removes labels and timings', () => {
    load();

    expect(ctx.adapter._stripReasoningHeader('DeepThink · 12 с: план')).toBe('план');
    expect(ctx.adapter._stripReasoningHeader('Thought for 3s — steps')).toBe('for 3s — steps');
    expect(ctx.adapter._stripReasoningHeader('Размышления: шаг')).toBe('шаг');
    expect(ctx.adapter._stripReasoningHeader('')).toBe('');
  });

  test('_hasRealContent requires a letter or digit', () => {
    load();

    expect(ctx.adapter._hasRealContent('.')).toBe(false);
    expect(ctx.adapter._hasRealContent('…')).toBe(false);
    expect(ctx.adapter._hasRealContent('a')).toBe(true);
    expect(ctx.adapter._hasRealContent('1')).toBe(true);
    expect(ctx.adapter._hasRealContent('Я')).toBe(true);
    expect(ctx.adapter._hasRealContent(null)).toBe(false);
  });

  test('_textWithoutReasoning drops think panels, buttons and icons', () => {
    load();
    document.body.innerHTML = [
      '<div id="msg" class="ds-message">',
      '  <div class="ds-think">скрыто</div>',
      '  <button>copy</button>',
      '  <div class="ds-icon">icon</div>',
      '  Видимый текст',
      '</div>'
    ].join('');

    expect(ctx.adapter._textWithoutReasoning(document.getElementById('msg'))).toBe('Видимый текст');
  });

  test('isOnDialogPage checks ds-message nodes or the textarea', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    document.body.innerHTML = '<div class="ds-message">m</div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<textarea></textarea>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);
  });

  test('getFullDialogText joins extracted messages', () => {
    load();
    document.body.innerHTML = [
      '<div class="ds-message"><div class="d29f3d7d">Q</div></div>',
      '<div class="ds-message"><div class="ds-markdown"><p>A</p></div></div>'
    ].join('');

    expect(ctx.adapter.getFullDialogText()).toBe('Q\nA');
  });

  test('detectModel finds an active DeepThink toggle', () => {
    load();
    document.body.innerHTML = '<div class="ds-toggle-button" aria-pressed="true">DeepThink</div>';

    expect(ctx.adapter.detectModel()).toBe('deepseek-r1');
  });

  test('detectModel reads model selectors and select options', () => {
    load();
    document.body.innerHTML = '<div class="model-selector">DeepSeek V3</div>';
    expect(ctx.adapter.detectModel()).toBe('deepseek-v3');

    document.body.innerHTML = '<div class="model-name">DeepSeek R1</div>';
    expect(ctx.adapter.detectModel()).toBe('deepseek-r1');

    document.body.innerHTML = '<select name="model"><option>DeepSeek R1</option></select>';
    expect(ctx.adapter.detectModel()).toBe('deepseek-r1');
  });

  test('detectModel falls back to localStorage and then to v3', () => {
    load();
    expect(ctx.adapter.detectModel()).toBe('deepseek-v3');

    localStorage.setItem('deepseek-selected-model', 'deepseek-r1');
    expect(ctx.adapter.detectModel()).toBe('deepseek-r1');

    localStorage.clear();
    localStorage.setItem('selected-model', 'deepseek-v3');
    expect(ctx.adapter.detectModel()).toBe('deepseek-v3');
  });

  test('detectModel returns v3 when document access throws', () => {
    load();
    let first = true;
    const real = document.querySelector;
    document.querySelector = () => {
      if (first) { first = false; throw new Error('broken'); }
      return null;
    };

    try {
      expect(ctx.adapter.detectModel()).toBe('deepseek-v3');
    } finally {
      document.querySelector = real;
    }
  });
});
