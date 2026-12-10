/**
 * Direct-import unit layer for adapters/google-search-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://www.google.com/search?q=test&udm=50"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('GoogleSearchAdapter (direct import)', () => {
  let ctx;

  beforeEach(() => {
    document.body.innerHTML = '';
    delete window.GoogleFolwrUtils;
  });

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
    document.body.innerHTML = '';
    delete window.GoogleFolwrUtils;
  });

  function load() {
    ctx = loadAdapter('google-search-adapter');
    return ctx;
  }

  function turn(question) {
    return '<div data-scope-id="turn"><h2 class="iMqumd">' + question + '</h2></div>';
  }

  function answer(text) {
    return '<div class="n6owBd awi2gc">' + text + '</div>';
  }

  test('constructor initializes google_search and dispatches the ready handshake', () => {
    const events = [];
    window.addEventListener('ai-cm-google-search-ready', () => events.push('ready'));
    load();

    expect(ctx.adapter.siteName).toBe('google_search');
    expect(events).toEqual(['ready']);
  });

  test('ai-cm-full-history stores modelSlug from the event detail', () => {
    load();

    ctx.fire('ai-cm-full-history', { modelSlug: 'gemini-2.5-pro' });
    expect(ctx.adapter.detectModel()).toBe('gemini-2.5-pro');

    ctx.fire('ai-cm-full-history');
    expect(ctx.adapter.detectModel()).toBe('gemini-2.5-pro');
  });

  test('detectModel has no DOM guess', () => {
    load();
    expect(ctx.adapter.detectModel()).toBe('');
  });

  test('extractMessages pairs quoted and German question labels with answer blocks', () => {
    load();
    document.body.innerHTML = [
      turn('You said: "Первый вопрос"'),
      answer('Первый ответ'),
      turn('Du hast Folgendes gesagt: Второй вопрос'),
      answer('Второй ответ')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Первый вопрос' },
      { role: 'assistant', content: 'Первый ответ' },
      { role: 'user', content: 'Второй вопрос' },
      { role: 'assistant', content: 'Второй ответ' }
    ]);
  });

  test('extractMessages keeps an unlabelled h2 as the raw question', () => {
    load();
    document.body.innerHTML = [
      turn('Просто вопрос'),
      answer('Ответ')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Просто вопрос' },
      { role: 'assistant', content: 'Ответ' }
    ]);
  });

  test('A-only turn resolves the question through the shared helper', () => {
    load();
    window.GoogleFolwrUtils = {
      answerTextOf: (el) => el.textContent,
      answerDomNodes: (root) => root.querySelectorAll('.n6owBd.awi2gc'),
      resolveUserQuestionForTurn: () => 'Вопрос из пузыря'
    };
    document.body.innerHTML = [
      '<div data-scope-id="turn"><div class="user-bubble">ignored</div></div>',
      answer('Ответ')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Вопрос из пузыря' },
      { role: 'assistant', content: 'Ответ' }
    ]);
  });

  test('A-only turn without a helper keeps the question empty', () => {
    load();
    document.body.innerHTML = [
      '<div data-scope-id="turn"><div class="user-bubble">ignored</div></div>',
      answer('Ответ')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'Ответ' }
    ]);
  });

  test('falls back to raw selector and text when the shared helper throws', () => {
    load();
    window.GoogleFolwrUtils = {
      answerTextOf: () => { throw new Error('render fail'); },
      answerDomNodes: () => { throw new Error('nodes fail'); },
      resolveUserQuestionForTurn: () => { throw new Error('question fail'); }
    };
    document.body.innerHTML = [
      '<div data-scope-id="turn"></div>',
      answer('Ответ без хелпера')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'Ответ без хелпера' }
    ]);
    expect(ctx.called.swallowSoft).toBe(2);
  });

  test('answer blocks fall back to [data-subtree="aimfl"] by index', () => {
    load();
    document.body.innerHTML = [
      turn('You said: "Q1"'),
      turn('You said: "Q2"'),
      '<div data-subtree="aimfl">A1</div>',
      '<div data-subtree="aimfl">A2</div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q1' },
      { role: 'assistant', content: 'A1' },
      { role: 'user', content: 'Q2' },
      { role: 'assistant', content: 'A2' }
    ]);
  });

  test('extractMessages returns [] without turn containers', () => {
    load();
    document.body.innerHTML = answer('Ответ без хода');

    expect(ctx.adapter.extractMessages()).toEqual([]);
  });

  test('extractMessages returns [] when the document throws', () => {
    load();
    const real = document.querySelectorAll;
    document.querySelectorAll = () => { throw new Error('broken'); };

    try {
      expect(ctx.adapter.extractMessages()).toEqual([]);
      expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[GoogleSearchAdapter] Ошибка:') !== -1)).toBe(true);
    } finally {
      document.querySelectorAll = real;
    }
  });

  test('code-block diagnostics log once per signature', () => {
    load();
    global.aiCmDiagOn = () => true;
    document.body.innerHTML = [
      turn('You said: "Q"'),
      answer('Ответ'),
      '<pre><code class="language-python">print(1)</code></pre>'
    ].join('');

    ctx.adapter.extractMessages();
    expect(ctx.called.aiCmDiagLine).toBe(1);
    ctx.adapter.extractMessages();
    expect(ctx.called.aiCmDiagLine).toBe(1);
  });

  test('code-block diagnostics report "none" and are gated off', () => {
    load();
    document.body.innerHTML = [turn('You said: "Q"'), answer('A')].join('');

    global.aiCmDiagOn = () => false;
    ctx.adapter.extractMessages();
    expect(ctx.called.aiCmDiagLine).toBeUndefined();

    global.aiCmDiagOn = () => true;
    ctx.adapter.extractMessages();
    expect(ctx.called.aiCmDiagLine).toBe(1);
  });

  test('isOnDialogPage checks turns, aimfl and input', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    document.body.innerHTML = '<div data-scope-id="turn"></div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<div data-subtree="aimfl"></div>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '<textarea></textarea>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);
  });

  test('getFullDialogText joins extracted messages', () => {
    load();
    document.body.innerHTML = [turn('You said: "Q"'), answer('A')].join('');

    expect(ctx.adapter.getFullDialogText()).toBe('Q\nA');
  });

  test('answer text strips script/style/button/svg without the helper', () => {
    load();
    window.GoogleFolwrUtils = {
      answerTextOf: () => { throw new Error('render fail'); },
      answerDomNodes: (root) => root.querySelectorAll('.n6owBd.awi2gc')
    };
    document.body.innerHTML = [
      turn('You said: "Q"'),
      '<div class="n6owBd awi2gc">Текст<script>bad()</script><button>copy</button><svg></svg></div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q' },
      { role: 'assistant', content: 'Текст' }
    ]);
  });
});
