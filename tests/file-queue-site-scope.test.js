'use strict';

/**
 * File-queue bridge: site-scoping на стороне ISOLATED (core/base-handler.ts).
 *
 * На aistudio.google.com одновременно живут Gemini- и AI Studio-модули
 * вложений. Запрос состояния и drain обязаны принимать ответ только своей
 * платформы, иначе пустая очередь Gemini отвечает раньше AI Studio.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readCore } = require('./helpers/core-src.js');

const ROOT = path.join(__dirname, '..');
const SRC = readCore('core/base-handler.ts',
  fs.readFileSync(path.join(ROOT, 'core', 'base-handler.ts'), 'utf8'));

function fnSource(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i === -1) throw new Error('function not found: ' + name);
  let depth = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, k + 1);
    }
  }
  throw new Error('unbalanced function: ' + name);
}

class TestCustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init ? init.detail : undefined;
  }
}

function makeHarness(adapterSite) {
  const listeners = Object.create(null);
  const requestSites = [];

  function emit(type, detail) {
    const ev = new TestCustomEvent(type, { detail });
    const list = (listeners[type] || []).slice();
    for (const fn of list) fn(ev);
  }

  const windowObj = {
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i !== -1) list.splice(i, 1);
    },
    dispatchEvent(ev) {
      if (ev.type === 'ai-cm-deepseek-files-state-request') {
        requestSites.push(JSON.parse(ev.detail).site);
        // Оба модуля на aistudio.google.com: сначала отвечает Gemini (пусто),
        // затем AI Studio (одна загрузка).
        emit('ai-cm-deepseek-files-state-response', { pending: 0, site: 'gemini' });
        emit('ai-cm-deepseek-files-state-response', { pending: 1, site: 'aistudio' });
      }
      return true;
    }
  };

  const sandbox = {
    window: windowObj,
    CustomEvent: TestCustomEvent,
    JSON,
    Date,
    currentAdapter: adapterSite ? { siteName: adapterSite } : undefined,
    debugLog: function () {},
    aiCmErrText: function (e) { return String(e); },
    console: { log: function () {}, warn: function () {} }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    fnSource(SRC, 'aiCmFilesQueueSite') + '\n' +
    fnSource(SRC, 'aiCmFilesQueuePending') + '\n' +
    'globalThis.__site = aiCmFilesQueueSite;\n' +
    'globalThis.__pending = aiCmFilesQueuePending;\n',
    sandbox,
    { filename: 'core/base-handler.js' }
  );

  return {
    site: sandbox.__site,
    pending: sandbox.__pending,
    requestSites
  };
}

describe('file-queue: site-scoping ISOLATED-моста', () => {
  test('на aistudio принимает только ответ AI Studio', () => {
    const h = makeHarness('aistudio');
    expect(h.site()).toBe('aistudio');
    expect(h.pending()).toBe(1);
    expect(h.requestSites).toEqual(['aistudio']);
  });

  test('на gemini принимает только ответ Gemini', () => {
    const h = makeHarness('gemini');
    expect(h.pending()).toBe(0);
    expect(h.requestSites).toEqual(['gemini']);
  });

  test('без адаптера сохраняет legacy-поведение (site пустой)', () => {
    const h = makeHarness('');
    expect(h.pending()).toBe(1);
    expect(h.requestSites).toEqual(['']);
  });
});
