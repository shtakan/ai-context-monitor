/**
 * Direct-import unit layer for adapters/perplexity-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://www.perplexity.ai/search/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('PerplexityAdapter (direct import)', () => {
  let ctx;

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
  });

  function load(options) {
    ctx = loadAdapter('perplexity-adapter', options);
    return ctx;
  }

  test('constructor initializes perplexity defaults', () => {
    load();

    expect(ctx.adapter.siteName).toBe('perplexity');
    expect(ctx.adapter.defaultModel).toBe('turbo');
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[PerplexityAdapter] Инициализирован') !== -1)).toBe(true);
  });

  test('ai-cm-full-history stores modelSlug from the event detail', () => {
    load();

    ctx.fire('ai-cm-full-history', { modelSlug: 'sonar-pro' });
    expect(ctx.adapter._lastNetworkModel).toBe('sonar-pro');

    ctx.fire('ai-cm-full-history');
    ctx.fire('ai-cm-full-history', { detail: null });
    expect(ctx.adapter._lastNetworkModel).toBe('sonar-pro');

    ctx.adapter.siteName = 'other';
    ctx.fire('ai-cm-full-history', { modelSlug: 'ignored' });
    expect(ctx.adapter._lastNetworkModel).toBe('sonar-pro');
  });

  test('isOnDialogPage accepts /search/, /thread/ and /session/', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    ctx.cleanup();
    ctx = loadAdapter('perplexity-adapter', { location: { pathname: '/thread/abc' } });
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    ctx.cleanup();
    ctx = loadAdapter('perplexity-adapter', { location: { pathname: '/session/abc' } });
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    ctx.cleanup();
    ctx = loadAdapter('perplexity-adapter', { location: { pathname: '/settings' } });
    expect(ctx.adapter.isOnDialogPage()).toBe(false);
  });

  test('isOnDialogPage returns false when logging throws mid-check', () => {
    load();
    let first = true;
    global.debugLog = () => {
      if (first) { first = false; throw new Error('log failure'); }
    };

    expect(ctx.adapter.isOnDialogPage()).toBe(false);
  });

  test('extractMessages returns [] and logs once per conversation', () => {
    load();

    expect(ctx.adapter.extractMessages()).toEqual([]);
    const count = () => ctx.logs.filter((e) => String(e.args[0]).indexOf('возвращаю пустой массив') !== -1).length;
    expect(count()).toBe(1);
    expect(ctx.adapter.extractMessages()).toEqual([]);
    expect(count()).toBe(1);

    global.getCurrentConvId = () => 'conv-2';
    expect(ctx.adapter.extractMessages()).toEqual([]);
    expect(count()).toBe(2);
  });

  test('extractMessages survives a broken conv-id helper', () => {
    load();
    global.getCurrentConvId = () => { throw new Error('boom'); };

    expect(ctx.adapter.extractMessages()).toEqual([]);
  });

  test('detectModel prefers the network model and logs it once', () => {
    load();
    expect(ctx.adapter.detectModel()).toBe('turbo');

    ctx.fire('ai-cm-full-history', { modelSlug: 'sonar-pro' });
    expect(ctx.adapter.detectModel()).toBe('sonar-pro');
    expect(ctx.adapter.detectModel()).toBe('sonar-pro');
    expect(ctx.logs.filter((e) => String(e.args[0]).indexOf('модель из сети') !== -1).length).toBe(1);
  });

  test('detectModel falls back to default when logging throws', () => {
    load();
    ctx.adapter._lastNetworkModel = 'sonar-pro';
    global.debugLog = () => { throw new Error('log failure'); };

    expect(ctx.adapter.detectModel()).toBe('turbo');
  });

  test('_cleanText collapses whitespace', () => {
    load();

    expect(ctx.adapter._cleanText('')).toBe('');
    expect(ctx.adapter._cleanText('  a   b  ')).toBe('a b');
    expect(ctx.adapter._cleanText('a\n\n\n\nb')).toBe('a b');
  });
});
