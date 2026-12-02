'use strict';

/**
 * P1b: межпроходный снимок адаптера Qwen — свежесть.
 *
 * Контракт (core/content-process-prelude.ts + core/content-observer.ts):
 *  - Qwen: снимок живёт между task'ами, пока не изменился ключ site|convId|DOM-revision
 *    и не истёк TTL 10 с. Повторные таймер-проходы в окне ожидания истории не обходят DOM;
 *  - ревизию двигает ТОЛЬКО сигнал observer'а «в чате появился/изменился текст»
 *    (hasNewText), а не шум виджета, короткие childList и attributes;
 *  - смена чата/адаптера и TTL — независимые инвалидаторы;
 *  - пустой снимок тоже кэшируется (иначе пустой DOM обходится на каждом проходе);
 *  - для не-Qwen семантика P1-2 прежняя: кэш чистится микрозадачей в конце task.
 *
 * Стенд исполняет РЕАЛЬНЫЕ core/content-process-prelude.ts и core/content-observer.ts
 * (loadAsClassic) в песочнице with(ctx); ассерты — только на поведение.
 */

const { loadAsClassic } = require('./helpers/load-esm.js');

function makePrelude(opts) {
  const o = opts || {};
  const state = {
    calls: 0,
    rev: o.rev || 0,
    now: o.now || 1000,
    cid: o.cid || 'conv-A',
    site: o.site || 'qwen',
    count: o.count || 0
  };
  const items = o.items || [{ content: 'a' }, { content: 'b' }];
  const ctx = {
    currentAdapter: {
      get siteName() { return state.site; },
      countMessageNodes: function () { return state.count; },
      extractMessages: function () {
        state.calls += 1;
        return items;
      }
    },
    getCurrentConvId: function () { return state.cid; },
    aiCmDomRevisionNow: function () { return state.rev; },
    Date: { now: function () { return state.now; } }
  };
  const src = loadAsClassic('core/content-process-prelude.ts');
  const api = new Function('ctx', 'with (ctx) { ' + src +
    '\nreturn { get: aiCmAdapterPassGet, text: aiCmAdapterPassText }; }')(ctx);
  return { api: api, state: state, items: items,
    extract: function () { return ctx.currentAdapter.extractMessages(); } };
}

describe('P1b: кэш снимка адаптера Qwen', function () {
  test('Qwen: повторный проход в пределах TTL не обходит DOM', function () {
    const p = makePrelude();
    const first = p.api.get(p.extract);
    const second = p.api.get(p.extract);
    expect(p.state.calls).toBe(1);
    expect(second).toBe(first);
  });

  test('Qwen: рост DOM-ревизии инвалидирует снимок', function () {
    const p = makePrelude();
    p.api.get(p.extract);
    p.api.get(p.extract);
    expect(p.state.calls).toBe(1);
    p.state.rev += 1;
    p.api.get(p.extract);
    expect(p.state.calls).toBe(2);
  });

  test('Qwen: появление узлов инвалидирует снимок (DOM отрисовался)', function () {
    const p = makePrelude({ items: [] });
    p.api.get(p.extract);
    p.api.get(p.extract);
    expect(p.state.calls).toBe(1);
    p.state.count = 376; // observer ещё мог не стартовать — узлы уже есть
    p.api.get(p.extract);
    expect(p.state.calls).toBe(2);
  });

  test('Qwen: TTL истекает — новый обход', function () {
    const p = makePrelude();
    p.api.get(p.extract);
    p.state.now += 10000; // ровно TTL: снимок уже не годится
    p.api.get(p.extract);
    expect(p.state.calls).toBe(2);
  });

  test('Qwen: смена чата инвалидирует', function () {
    const p = makePrelude();
    p.api.get(p.extract);
    p.state.cid = 'conv-B';
    p.api.get(p.extract);
    expect(p.state.calls).toBe(2);
  });

  test('Qwen: смена адаптера инвалидирует', function () {
    const p = makePrelude();
    p.api.get(p.extract);
    p.state.site = 'claude';
    p.api.get(p.extract);
    expect(p.state.calls).toBe(2);
  });

  test('Qwen: пустой снимок кэшируется, а не переснимается', function () {
    const p = makePrelude({ items: [] });
    p.api.get(p.extract);
    p.api.get(p.extract);
    expect(p.state.calls).toBe(1);
    expect(p.api.text()).toBe('');
  });

  test('Qwen: текст берётся из того же снимка, без второго extract', function () {
    const p = makePrelude();
    p.api.get(p.extract);
    expect(p.api.text()).toBe('a\nb');
    expect(p.state.calls).toBe(1);
  });

  test('не-Qwen: кэш живёт только до конца task (P1-2)', async function () {
    const p = makePrelude({ site: 'gemini' });
    p.api.get(p.extract);
    p.api.get(p.extract);
    expect(p.state.calls).toBe(1);
    await Promise.resolve(); // микрозадача очистки
    p.api.get(p.extract);
    expect(p.state.calls).toBe(2);
  });
});

function makeObserver() {
  const callbacks = [];
  function FakeMutationObserver(fn) { callbacks.push(fn); }
  FakeMutationObserver.prototype.disconnect = function () {};
  FakeMutationObserver.prototype.observe = function () {};

  const ctx = {
    MutationObserver: FakeMutationObserver,
    observer: null,
    document: { body: {} },
    aiCmIsWidgetNode: function (node) { return !!(node && node.isWidget); },
    getCurrentConvId: function () { return 'conv-A'; },
    aiCmLastDomEmitConvId: 'conv-A',
    aiCmLastDomEmitSig: 'sig',
    aiCmDomTextSig: function () { return 'sig'; },
    aiCmSiteConvFired: function () { return true; }, // гард гасит холостой проход
    updateTimer: null,
    isInitialized: true,
    processAndSend: function () {},
    tryInit: function () {},
    swallowSoft: function () {},
    aiCmDiagLine: function () {}
  };
  const src = loadAsClassic('core/content-observer.ts');
  const api = new Function('ctx', 'with (ctx) { ' + src +
    '\nstartObserving(); return { rev: aiCmDomRevisionNow }; }')(ctx);
  return { api: api, fire: function (mutation) { callbacks[0]([mutation]); } };
}

function longAdded(text) {
  return { type: 'childList', target: {}, addedNodes: [{ nodeType: 1, textContent: text }] };
}

describe('P1b: ревизия DOM в observer', function () {
  test('новый текст двигает ревизию; шум и attributes — нет', function () {
    const o = makeObserver();
    expect(o.api.rev()).toBe(0);

    o.fire(longAdded('0123456789AB'));
    expect(o.api.rev()).toBe(1);

    o.fire(longAdded('0123456789AB'));
    expect(o.api.rev()).toBe(2);

    o.fire({ type: 'characterData', target: {} });
    expect(o.api.rev()).toBe(3);

    o.fire(longAdded('short')); // <= 10 символов — не «новый текст»
    expect(o.api.rev()).toBe(3);

    o.fire({ type: 'attributes', target: {} }); // attributes не наблюдаются
    expect(o.api.rev()).toBe(3);

    o.fire({ type: 'characterData', target: { isWidget: true } }); // виджет
    expect(o.api.rev()).toBe(3);

    o.fire({ type: 'childList', target: {}, addedNodes: [{ nodeType: 1, isWidget: true, textContent: 'widget text long enough' }] });
    expect(o.api.rev()).toBe(3);
  });
});
