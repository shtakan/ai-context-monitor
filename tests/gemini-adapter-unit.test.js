/**
 * Direct-import unit layer for adapters/gemini-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://gemini.google.com/app/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('GeminiAdapter (direct import)', () => {
  let ctx;

  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
    document.body.innerHTML = '';
    localStorage.clear();
  });

  function load() {
    ctx = loadAdapter('gemini-adapter');
    return ctx;
  }

  test('constructor initializes gemini defaults', () => {
    load();

    expect(ctx.adapter.siteName).toBe('gemini');
    expect(ctx.adapter.defaultModel).toBe('Gemini 2.5 Pro');
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[GeminiAdapter] Инициализирован') !== -1)).toBe(true);
  });

  test('isOnDialogPage accepts conversation container or input area', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    document.body.innerHTML = '<div class="conversation-container"></div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<rich-textarea></rich-textarea>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<div class="input-area"></div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);
  });

  test('isOnDialogPage returns false when logging throws mid-check', () => {
    load();
    let first = true;
    global.debugLog = () => {
      if (first) { first = false; throw new Error('log failure'); }
    };

    expect(ctx.adapter.isOnDialogPage()).toBe(false);
  });

  test('extractMessages reads user/model pairs from turn containers', () => {
    load();
    document.body.innerHTML = [
      '<turn-container>',
      '  <div class="user-query">  Вопрос 1 </div>',
      '  <div class="model-response"> Ответ 1 </div>',
      '</turn-container>',
      '<turn-container>',
      '  <div class="user-query">   </div>',
      '  <div class="model-response">Ответ 2</div>',
      '</turn-container>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Вопрос 1' },
      { role: 'assistant', content: 'Ответ 1' },
      { role: 'assistant', content: 'Ответ 2' }
    ]);
  });

  test('extractMessages falls back to role selectors without turn containers', () => {
    load();
    document.body.innerHTML = [
      '<div class="user-query">Q1</div>',
      '<div class="user-query">  </div>',
      '<div class="response-content">A1</div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q1' },
      { role: 'assistant', content: 'A1' }
    ]);
  });

  test('extractMessages skips a turn whose querySelector throws', () => {
    load();
    document.body.innerHTML = [
      '<turn-container id="broken">',
      '  <div class="user-query">Q1</div>',
      '</turn-container>',
      '<div class="user-query">Q2</div>',
      '<div class="model-response">A2</div>'
    ].join('');
    const broken = document.getElementById('broken');
    broken.querySelector = () => { throw new Error('broken turn'); };

    // The broken turn is skipped; the fallback still returns all document matches.
    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q1' },
      { role: 'user', content: 'Q2' },
      { role: 'assistant', content: 'A2' }
    ]);
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('Ошибка обработки turn #0') !== -1)).toBe(true);
  });

  test('extractMessages returns [] when the document throws', () => {
    load();
    document.body.innerHTML = '<div class="conversation-container"></div>';
    const realQuerySelectorAll = document.querySelectorAll;
    document.querySelectorAll = () => { throw new Error('document broken'); };

    try {
      expect(ctx.adapter.extractMessages()).toEqual([]);
      expect(ctx.logs.some((e) => String(e.args[0]).indexOf('Ошибка в extractMessages') !== -1)).toBe(true);
    } finally {
      document.querySelectorAll = realQuerySelectorAll;
    }
  });

  test('detectModel reads the DOM indicator first', () => {
    load();
    document.body.innerHTML = '<div class="model-name">Gemini 2.5 Pro</div>';

    expect(ctx.adapter.detectModel()).toBe('Gemini 2.5 Pro');
  });

  test('detectModel falls back to localStorage and then to empty', () => {
    load();
    expect(ctx.adapter.detectModel()).toBe('');

    localStorage.setItem('gemini-selected-model', 'gemini-3-pro');
    expect(ctx.adapter.detectModel()).toBe('gemini-3-pro');
  });

  test('detectModel returns empty when logging throws', () => {
    load();
    let first = true;
    global.debugLog = () => {
      if (first) { first = false; throw new Error('log failure'); }
    };

    expect(ctx.adapter.detectModel()).toBe('');
  });

  test('_cleanText collapses whitespace', () => {
    load();

    expect(ctx.adapter._cleanText('')).toBe('');
    expect(ctx.adapter._cleanText('  a   b  ')).toBe('a b');
    expect(ctx.adapter._cleanText('a\n\n\n\nb')).toBe('a b');
  });
});
