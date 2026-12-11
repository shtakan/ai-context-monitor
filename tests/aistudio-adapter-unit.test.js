/**
 * Direct-import unit layer for adapters/aistudio-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://aistudio.google.com/prompts/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('AistudioAdapter (direct import)', () => {
  let ctx;
  let geminiCtor;

  beforeAll(() => {
    const gemini = loadAdapter('gemini-adapter');
    geminiCtor = gemini.Ctor;
    gemini.cleanup();
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    sessionStorage.clear();
    delete window.__aiCmNetMsgs;
    delete window.__aiCmNetModelSlug;
  });

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
    document.body.innerHTML = '';
    sessionStorage.clear();
    delete window.__aiCmNetMsgs;
    delete window.__aiCmNetModelSlug;
  });

  function load(options) {
    ctx = loadAdapter('aistudio-adapter', Object.assign({ globals: { GeminiAdapter: geminiCtor } }, options || {}));
    return ctx;
  }

  function node(html, attrs) {
    return '<ms-cmark-node class="v3-font-body' + (attrs || '') + '">' + html + '</ms-cmark-node>';
  }

  test('constructor initializes aistudio defaults', () => {
    load();

    expect(ctx.adapter.siteName).toBe('aistudio');
    expect(ctx.adapter.defaultModel).toBe('gemini-3.1-pro');
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[AistudioAdapter] Инициализирован') !== -1)).toBe(true);
  });

  test('extractMessages reads DOM nodes, marks user-chunk and merges assistant runs', () => {
    load();
    document.body.innerHTML = [
      node('Вопрос', ' user-chunk'),
      node('<span>Ответ 1</span>'),
      node('<span>Ответ 2</span>')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Вопрос' },
      { role: 'assistant', content: 'Ответ 1\n\nОтвет 2' }
    ]);
  });

  test('extractMessages skips nested nodes and empty content', () => {
    load();
    document.body.innerHTML = [
      '<ms-cmark-node class="v3-font-body outer"><ms-cmark-node class="v3-font-body">inner</ms-cmark-node></ms-cmark-node>',
      node('   ')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'assistant', content: 'inner' }
    ]);
  });

  test('extractMessages tolerates a node whose text getter throws', () => {
    load();
    document.body.innerHTML = node('<span>ok</span>') + node('broken');
    const broken = document.querySelectorAll('ms-cmark-node')[1];
    Object.defineProperty(broken, 'innerText', { get() { throw new Error('bad text'); } });

    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'assistant', content: 'ok' }]);
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('Ошибка чтения текста узла') !== -1)).toBe(true);
  });

  test('network history wins over DOM and respects the SPA path guard', () => {
    load();
    document.body.innerHTML = node('DOM answer');
    window.__aiCmNetMsgs = {
      msgs: [
        { role: 'user', text: ' Сетевой  вопрос ' },
        { role: 'model', text: 'Сетевой ответ', sections: '\n\nфайл' },
        { role: 'user', text: 42 }
      ],
      href: 'https://aistudio.google.com/prompts/abc'
    };

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Сетевой вопрос' },
      { role: 'assistant', content: 'Сетевой ответ\n\nфайл' }
    ]);
    expect(ctx.adapter.capture().kind).toBe('net');
  });

  test('network history from another prompt is ignored', () => {
    load();
    window.__aiCmNetMsgs = {
      msgs: [{ role: 'user', text: 'Чужая история' }],
      href: 'https://aistudio.google.com/prompts/other'
    };
    document.body.innerHTML = node('DOM answer');

    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'assistant', content: 'DOM answer' }]);
  });

  test('_netMessages returns [] for malformed snapshots and bad JSON hrefs', () => {
    load();
    expect(ctx.adapter._netMessages()).toEqual([]);

    window.__aiCmNetMsgs = { msgs: [] };
    expect(ctx.adapter._netMessages()).toEqual([]);

    window.__aiCmNetMsgs = { msgs: [{ role: 'user', text: 'x' }], href: 'not a url' };
    expect(ctx.adapter._netMessages()).toEqual([]);
  });

  test('DOM peak from sessionStorage wins when longer than the DOM', () => {
    load();
    sessionStorage.setItem('ai_cm_aistudio_history_abc', JSON.stringify({
      v: 1,
      href: 'https://aistudio.google.com/prompts/abc',
      msgs: [
        { role: 'user', text: 'Пик Q' },
        { role: 'model', text: 'Пик A', sections: '\n\nфайл' }
      ]
    }));
    document.body.innerHTML = node('DOM only');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Пик Q' },
      { role: 'assistant', content: 'Пик A\n\nфайл' }
    ]);
    expect(ctx.adapter._rawMessages().source).toBe('peak');
  });

  test('bad or foreign DOM peaks are ignored', () => {
    load();
    document.body.innerHTML = node('DOM only');

    sessionStorage.setItem('ai_cm_aistudio_history_abc', '{broken json');
    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'assistant', content: 'DOM only' }]);

    sessionStorage.setItem('ai_cm_aistudio_history_abc', JSON.stringify({ v: 2, msgs: [] }));
    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'assistant', content: 'DOM only' }]);

    sessionStorage.setItem('ai_cm_aistudio_history_abc', JSON.stringify({
      v: 1,
      href: 'https://aistudio.google.com/prompts/other',
      msgs: [{ role: 'user', text: 'foreign' }]
    }));
    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'assistant', content: 'DOM only' }]);
  });

  test('isOnDialogPage checks DOM nodes and the network snapshot', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    document.body.innerHTML = '<ms-cmark-node></ms-cmark-node>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = '';
    window.__aiCmNetMsgs = { msgs: [{ role: 'user', text: 'Q' }], href: 'https://aistudio.google.com/prompts/abc' };
    expect(ctx.adapter.isOnDialogPage()).toBe(true);
  });

  test('capture reports provenance, ordinal and convId', () => {
    load();
    document.body.innerHTML = [node('Q', ' user-chunk'), node('A')].join('');

    const batch = ctx.adapter.capture();
    expect(batch).toMatchObject({
      v: 1,
      platform: 'aistudio',
      kind: 'dom',
      convId: 'abc',
      routeKey: 'prompts/abc',
      complete: true
    });
    expect(batch.messages).toEqual([
      { role: 'user', text: 'Q', ordinal: 0, nodeType: 'message' },
      { role: 'assistant', text: 'A', ordinal: 1, nodeType: 'message' }
    ]);
  });

  test('capture treats new_chat as no conversation', () => {
    load({ location: { pathname: '/prompts/new_chat' } });

    const batch = ctx.adapter.capture();
    expect(batch.convId).toBeNull();
    expect(batch.routeKey).toBe('prompts/new_chat');
  });

  test('detectModel prefers the DOM slug', () => {
    load();
    document.body.innerHTML = '<span>Gemini 4 Hydro</span><span>gemini-4-hydrogen</span>';

    expect(ctx.adapter.detectModel()).toBe('gemini-4-hydrogen');
  });

  test('detectModel falls back to the network slug and then to the constant', () => {
    load();
    expect(ctx.adapter.detectModel()).toBe('gemini-3.1-pro');

    window.__aiCmNetModelSlug = 'gemini-3.8-flash';
    expect(ctx.adapter.detectModel()).toBe('gemini-3.8-flash');
  });

  test('detectModel survives a throwing network-slug getter', () => {
    load();
    Object.defineProperty(window, '__aiCmNetModelSlug', {
      configurable: true,
      get() { throw new Error('slug getter'); }
    });

    expect(ctx.adapter.detectModel()).toBe('gemini-3.1-pro');
  });

  test('D4: detectModelSignal не подставляет фолбэк-константу', () => {
    load();
    expect(ctx.adapter.detectModelSignal()).toBe('');

    window.__aiCmNetModelSlug = 'gemini-3.8-flash';
    expect(ctx.adapter.detectModelSignal()).toBe('gemini-3.8-flash');
  });

  test('D4: slug берётся из aria-label кнопки модели раньше листового скана', () => {
    load();
    document.body.innerHTML =
      '<span>gemini-3.1-pro</span>' +
      '<button aria-label="Gemini 3.8 Flash gemini-3.8-flash Our most intelligent Flash model"></button>';

    expect(ctx.adapter._modelSlugFromDom()).toBe('gemini-3.8-flash');
    expect(ctx.adapter.detectModelSignal()).toBe('gemini-3.8-flash');
  });

  test('_mergeAssistantRuns skips invalid entries and merges consecutive assistants', () => {
    load();

    expect(ctx.adapter._mergeAssistantRuns([])).toEqual([]);
    expect(ctx.adapter._mergeAssistantRuns([
      null,
      { role: 'assistant', content: 'A1' },
      { role: 'assistant', content: 'A2' },
      { role: 'user', content: 'Q' },
      { role: 'assistant', content: 5 }
    ])).toEqual([
      { role: 'assistant', content: 'A1\n\nA2' },
      { role: 'user', content: 'Q' }
    ]);
  });

  test('_isNestedNode handles a missing parent and a throwing closest()', () => {
    load();
    const orphan = document.createElement('ms-cmark-node');
    expect(ctx.adapter._isNestedNode(orphan)).toBe(false);

    document.body.innerHTML = '<div id="parent"></div>';
    const parent = document.getElementById('parent');
    parent.closest = () => { throw new Error('closest'); };
    const child = document.createElement('ms-cmark-node');
    parent.appendChild(child);

    expect(ctx.adapter._isNestedNode(child)).toBe(false);
  });

  test('_isUserChunk handles missing classList', () => {
    load();
    const el = document.createElement('div');

    expect(ctx.adapter._isUserChunk(el)).toBe(false);
    el.className = 'user-chunk';
    expect(ctx.adapter._isUserChunk(el)).toBe(true);
  });

  test('catch paths: dialog check, raw extraction, node role and network snapshot', () => {
    load();

    let first = true;
    global.debugLog = () => {
      if (first) { first = false; throw new Error('log failure'); }
    };
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    ctx.adapter._rawMessages = () => { throw new Error('raw failure'); };
    expect(ctx.adapter.extractMessages()).toEqual([]);

    document.body.innerHTML = node('Q');
    ctx.adapter._isUserChunk = () => { throw new Error('role failure'); };
    expect(ctx.adapter.extractMessages()).toEqual([]);

    const raw = {};
    Object.defineProperty(raw, 'msgs', { get() { throw new Error('snapshot failure'); } });
    window.__aiCmNetMsgs = raw;
    expect(ctx.adapter._netMessages()).toEqual([]);
  });

  test('_isUserChunk catches a throwing classList getter', () => {
    load();
    const el = document.createElement('div');
    Object.defineProperty(el, 'classList', { get() { throw new Error('classList'); } });

    expect(ctx.adapter._isUserChunk(el)).toBe(false);
  });
});
