/**
 * R2 (audit-волна 1): setIntervalVisible из utils/intercept-common.ts —
 * visibility-гард для страховочных интервалов MAIN-перехватчиков.
 * Тик при 'visible', skip при 'hidden', обход гарда через
 * opts.skipWhenHidden === false, возврат id и очистка clearInterval.
 */
const { loadCommon } = require('./helpers/main-intercept.js');

// consumeStream использует TextDecoder/TextEncoder из глобала песочницы; jsdom
// их не поставляет — берём Node-овские, как и остальные MAIN-тесты.
const { TextEncoder, TextDecoder } = require('util');
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = TextDecoder;

// Ph2: intercept-common.ts — ESM; тестовый мост подставляет swallowSoft,
// делегирующий в window-зеркало debug.js (как и сборка, build.mjs).
const {
  setIntervalVisible, fetchGuarded, isOnFreezeError,
  createRetryBackoff, consumeStream
} = loadCommon();

// Step E.2c-B2b-3d (swallowSoft): канал B из utils/debug.ts — вне Node-require так же, как swallow.
window.__aiCmSwallowSoft = function () { };

function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state
  });
}

describe('utils/intercept-common.ts — setIntervalVisible', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // сброс на дефолт, чтобы тесты не зависели от порядка
    setVisibility('visible');
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('тик выполняется, когда вкладка видима', () => {
    setVisibility('visible');
    let count = 0;
    setIntervalVisible(() => { count++; }, 1000);
    jest.advanceTimersByTime(5000);
    expect(count).toBe(5);
  });

  test('skip при скрытой вкладке (hidden — тиков нет)', () => {
    setVisibility('hidden');
    let count = 0;
    setIntervalVisible(() => { count++; }, 1000);
    jest.advanceTimersByTime(5000);
    expect(count).toBe(0);
  });

  test('skipWhenHidden:false игнорирует гард и тикает даже в hidden', () => {
    setVisibility('hidden');
    let count = 0;
    setIntervalVisible(() => { count++; }, 1000, { skipWhenHidden: false });
    jest.advanceTimersByTime(3000);
    expect(count).toBe(3);
  });

  test('возвращает id интервала и clearInterval останавливает тики', () => {
    setVisibility('visible');
    let count = 0;
    const id = setIntervalVisible(() => { count++; }, 1000);
    expect(id).not.toBeUndefined();
    expect(id).not.toBeNull();
    clearInterval(id);
    jest.advanceTimersByTime(5000);
    expect(count).toBe(0);
  });

  test('исключение в теле тика не роняет интервал (тихий catch)', () => {
    setVisibility('visible');
    let count = 0;
    setIntervalVisible(() => { count++; throw new Error('boom'); }, 1000);
    expect(() => jest.advanceTimersByTime(3000)).not.toThrow();
    // тик провалился в try/catch, но исключение не всплыло — таймер жив,
    // тики продолжали вызываться
    expect(count).toBe(3);
  });
});

/**
 * Живая приёмка 2026-11-09: Chrome синхронно бросает из нативного fetch
 * «Only fetch keepalive is allowed during onfreeze», когда страница уходит в
 * bfcache. Бросок приходил из ДАЛЬНЕГО вызова в обёртке перехватчика и всплывал
 * в консоль uncaught (core/claude/intercept.js). fetchGuarded гасит ровно этот
 * случай, остальные ошибки пробрасывает без изменений.
 */
describe('utils/intercept-common.ts — fetchGuarded (onfreeze)', () => {
  function onfreezeError() {
    return new DOMException(
      'Only fetch keepalive is allowed during onfreeze',
      'InvalidStateError'
    );
  }

  test('isOnFreezeError узнаёт текст Chrome и не трогает чужие ошибки', () => {
    expect(isOnFreezeError(onfreezeError())).toBe(true);
    expect(isOnFreezeError(new Error('Only fetch keepalive is allowed during ONFREEZE'))).toBe(true);
    expect(isOnFreezeError(new Error('Illegal invocation'))).toBe(false);
    expect(isOnFreezeError('network down')).toBe(false);
    expect(isOnFreezeError(null)).toBe(false);
    expect(isOnFreezeError(undefined)).toBe(false);
  });

  test('обычный вызов проходит насквозь: тот же промис, this и аргументы', async () => {
    const marker = Promise.resolve('ok');
    const calls = [];
    const nativeFetch = function (input, init) {
      calls.push({ self: this, input: input, init: init });
      return marker;
    };
    const ctx = { site: 'claude' };
    const out = fetchGuarded(nativeFetch, ctx, ['https://x/api', { method: 'POST' }]);
    expect(out).toBe(marker);
    expect(calls[0].self).toBe(ctx);
    expect(calls[0].input).toBe('https://x/api');
    expect(calls[0].init).toEqual({ method: 'POST' });
    await expect(out).resolves.toBe('ok');
  });

  test('array-like arguments обёртки тоже принимается', async () => {
    function hostFetch() {
      return fetchGuarded(function () {
        return Promise.resolve(Array.prototype.slice.call(arguments));
      }, this, arguments);
    }
    await expect(hostFetch('a', 'b')).resolves.toEqual(['a', 'b']);
  });

  test('onfreeze-бросок не вылетает наружу — возвращается rejected promise', async () => {
    const nativeFetch = function () { throw onfreezeError(); };
    let out;
    expect(() => { out = fetchGuarded(nativeFetch, null, ['https://x']); }).not.toThrow();
    await expect(out).rejects.toThrow(/onfreeze/i);
  });

  test('другая синхронная ошибка по-прежнему пробрасывается (поведение не менялось)', () => {
    const nativeFetch = function () { throw new TypeError('Illegal invocation'); };
    expect(() => fetchGuarded(nativeFetch, null, ['https://x'])).toThrow('Illegal invocation');
  });
});

/**
 * v31: retry-backoff vf5 — Claude и Perplexity держали построчную копию
 * (30s → 60s → 120s, один таймер). Политика переехала в общий контроллер;
 * тесты фиксируют именно прежнюю семантику: задержка следующего таймера растёт
 * СРАЗУ после постановки, поэтому колбэк (и прежний лог retry) видит уже
 * удвоенное значение.
 */
describe('utils/intercept-common.ts — createRetryBackoff', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('дефолты 30s → 60s → 120s: задержка растёт сразу после постановки', () => {
    const backoff = createRetryBackoff();
    expect(backoff.delay()).toBe(30000);

    const seen = [];
    backoff.schedule(() => { seen.push(backoff.delay()); });
    expect(backoff.delay()).toBe(60000); // уже удвоена — как в прежнем логе retry
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(29999);
    expect(seen).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(seen).toEqual([60000]); // delay() внутри колбэка = 60s (прежний activeRetryDelay)
    expect(jest.getTimerCount()).toBe(0);
  });

  test('один таймер максимум: повторный schedule не сдвигает и не удваивает', () => {
    const backoff = createRetryBackoff();
    const calls = [];
    backoff.schedule(() => calls.push('first'));
    backoff.schedule(() => calls.push('second'));
    expect(jest.getTimerCount()).toBe(1);
    expect(backoff.delay()).toBe(60000); // второй schedule не вырастил задержку

    jest.advanceTimersByTime(30000);
    expect(calls).toEqual(['first']);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('рост до капа 120s и дальше не растёт', () => {
    const backoff = createRetryBackoff();
    const seen = [];
    const waits = [30000, 60000, 120000, 120000];
    for (let i = 0; i < waits.length; i++) {
      backoff.schedule(() => { seen.push(backoff.delay()); });
      jest.advanceTimersByTime(waits[i]);
      expect(jest.getTimerCount()).toBe(0);
    }
    expect(seen).toEqual([60000, 120000, 120000, 120000]);
  });

  test('повторная schedule из колбэка ставит новый таймер (timer снят до fn)', () => {
    const backoff = createRetryBackoff();
    let ticks = 0;
    function tick() {
      ticks++;
      if (ticks < 3) backoff.schedule(tick);
    }
    backoff.schedule(tick);

    jest.advanceTimersByTime(30000);
    expect(ticks).toBe(1);
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(60000);
    expect(ticks).toBe(2);
    jest.advanceTimersByTime(120000);
    expect(ticks).toBe(3);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('clear() снимает таймер и возвращает delay к базе', () => {
    const backoff = createRetryBackoff();
    const fn = jest.fn();
    backoff.schedule(fn);
    expect(backoff.delay()).toBe(60000);

    backoff.clear();
    expect(backoff.delay()).toBe(30000);
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(120000);
    expect(fn).not.toHaveBeenCalled();

    // после clear() следующий retry снова стартует с 30s
    backoff.schedule(fn);
    jest.advanceTimersByTime(30000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test('clear() без таймера — no-op и сброс задержки', () => {
    const backoff = createRetryBackoff();
    expect(() => backoff.clear()).not.toThrow();
    expect(backoff.delay()).toBe(30000);
  });

  test('кастомные baseMs/factor/capMs соблюдаются', () => {
    const backoff = createRetryBackoff({ baseMs: 1000, factor: 3, capMs: 5000 });
    const fn = jest.fn();
    expect(backoff.delay()).toBe(1000);
    backoff.schedule(fn);
    expect(backoff.delay()).toBe(3000);
    jest.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
    backoff.schedule(fn);
    expect(backoff.delay()).toBe(5000); // 3000*3 = 9000 → кап 5000
    jest.advanceTimersByTime(3000);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  test('бросок колбэка не гасится (как прежний setTimeout), таймер при этом свободен', () => {
    const backoff = createRetryBackoff();
    backoff.schedule(() => { throw new Error('boom'); });
    expect(() => jest.advanceTimersByTime(30000)).toThrow('boom');
    expect(jest.getTimerCount()).toBe(0);
    expect(() => backoff.schedule(() => {})).not.toThrow();
    expect(jest.getTimerCount()).toBe(1);
  });
});

/**
 * consumeStream: прежние копии Claude (накопление чанков + parse на done) и
 * Perplexity (чтение в никуда + scheduleActive на done/err) совпадали
 * построчно. Тесты фиксируют контракт: clone (исходное тело не читаем),
 * TextDecoder('utf-8') + decode({stream:true}) без финального flush, onDone
 * один раз, onError на сбое чтения, синхронных бросков нет.
 */
describe('utils/intercept-common.ts — consumeStream', () => {
  const enc = new TextEncoder();

  async function flushMicrotasks(rounds = 50) {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
  }

  /** Response-подобный объект с независимым ридером чанков. */
  function responseOfChunks(chunks) {
    const queue = chunks.slice();
    const state = { reads: 0 };
    const resp = {
      clone: function () { return resp; },
      body: {
        getReader: function () {
          return {
            read: function () {
              state.reads++;
              if (queue.length) return Promise.resolve({ done: false, value: queue.shift() });
              return Promise.resolve({ done: true, value: undefined });
            }
          };
        }
      }
    };
    resp.state = state;
    return resp;
  }

  function responseFailing(err) {
    const resp = {
      clone: function () { return resp; },
      body: {
        getReader: function () {
          return { read: function () { return Promise.reject(err); } };
        }
      }
    };
    return resp;
  }

  test('успех: текст по чанкам, onDone ровно один раз, onError не вызван', async () => {
    const parts = [];
    const done = jest.fn();
    const error = jest.fn();
    consumeStream(responseOfChunks([enc.encode('a'), enc.encode('b'), enc.encode('c')]), {
      onText: (text) => parts.push(text),
      onDone: done,
      onError: error
    });
    await flushMicrotasks();

    expect(parts.join('')).toBe('abc');
    expect(done).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });

  test('decode({stream:true}) по умолчанию: многобайтный символ, разрезанный по байтам', async () => {
    const bytes = enc.encode('привет');
    const chunks = [];
    for (let i = 0; i < bytes.length; i++) chunks.push(bytes.slice(i, i + 1));

    const parts = [];
    const done = jest.fn();
    consumeStream(responseOfChunks(chunks), {
      onText: (text) => parts.push(text),
      onDone: done
    });
    await flushMicrotasks();

    expect(parts.join('')).toBe('привет');
    expect(parts.length).toBe(bytes.length); // по вызову на чанк, как прежний chunks.push
    expect(done).toHaveBeenCalledTimes(1);
  });

  test('пустой поток: done без единого onText', async () => {
    const onText = jest.fn();
    const done = jest.fn();
    const resp = responseOfChunks([]);
    consumeStream(resp, { onText: onText, onDone: done });
    await flushMicrotasks();

    expect(onText).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
    expect(resp.state.reads).toBe(1); // после done больше не читаем
  });

  test('сбой чтения: onError с исходной ошибкой, onDone не вызван', async () => {
    const err = new Error('network down');
    const done = jest.fn();
    const error = jest.fn();
    consumeStream(responseFailing(err), { onDone: done, onError: error });
    await flushMicrotasks();

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toBe(err);
    expect(done).not.toHaveBeenCalled();
  });

  test('синхронный бросок reader.read уходит в onError, не наружу', async () => {
    const err = new Error('sync read');
    const error = jest.fn();
    const resp = {
      clone: function () { return resp; },
      body: { getReader: function () { return { read: function () { throw err; } }; } }
    };
    expect(() => consumeStream(resp, { onError: error })).not.toThrow();
    await flushMicrotasks();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toBe(err);
  });

  test('бросок onDone уходит в onCallbackError, а не в onError (ветка Claude)', async () => {
    const doneErr = new Error('done boom');
    const error = jest.fn();
    const callbackError = jest.fn();
    consumeStream(responseOfChunks([]), {
      onDone: () => { throw doneErr; },
      onError: error,
      onCallbackError: callbackError
    });
    await flushMicrotasks();

    expect(callbackError).toHaveBeenCalledTimes(1);
    expect(callbackError.mock.calls[0][0]).toBe(doneErr);
    expect(error).not.toHaveBeenCalled();
  });

  test('бросок onText останавливает чтение и идёт в onCallbackError', async () => {
    const textErr = new Error('text boom');
    const resp = responseOfChunks([enc.encode('a'), enc.encode('b'), enc.encode('c')]);
    const done = jest.fn();
    const callbackError = jest.fn();
    const error = jest.fn();
    consumeStream(resp, {
      onText: () => { throw textErr; },
      onDone: done,
      onError: error,
      onCallbackError: callbackError
    });
    await flushMicrotasks();

    expect(callbackError).toHaveBeenCalledTimes(1);
    expect(callbackError.mock.calls[0][0]).toBe(textErr);
    expect(error).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(resp.state.reads).toBe(1); // цикл остановлен, как прежний inner catch
  });

  test('clone() читает копию, исходное тело не трогается', async () => {
    const originalReader = jest.fn(() => { throw new Error('original body'); });
    const copy = responseOfChunks([enc.encode('ok')]);
    const resp = { clone: () => copy, body: { getReader: originalReader } };

    const parts = [];
    consumeStream(resp, { onText: (text) => parts.push(text) });
    await flushMicrotasks();

    expect(parts.join('')).toBe('ok');
    expect(originalReader).not.toHaveBeenCalled();
  });

  test('синхронный сбой clone()/getReader() гасится молча (как прежний .catch)', async () => {
    const done = jest.fn();
    const error = jest.fn();
    const callbackError = jest.fn();
    const opts = { onDone: done, onError: error, onCallbackError: callbackError };

    const locked = { clone: function () { throw new DOMException('Body is locked', 'TypeError'); } };
    const noBody = { clone: function () { return { body: null }; } };
    const noReader = { clone: function () { return { body: { getReader: 42 } }; } };

    expect(() => consumeStream(locked, opts)).not.toThrow();
    expect(() => consumeStream(noBody, opts)).not.toThrow();
    expect(() => consumeStream(noReader, opts)).not.toThrow();
    expect(() => consumeStream(null, opts)).not.toThrow();
    expect(() => consumeStream(undefined)).not.toThrow();

    await flushMicrotasks();
    expect(done).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(callbackError).not.toHaveBeenCalled();
  });

  test('броски самих onError/onCallbackError гасятся (без unhandled rejection)', async () => {
    const boomError = jest.fn(() => { throw new Error('onError boom'); });
    const boomCallback = jest.fn(() => { throw new Error('onCallbackError boom'); });

    consumeStream(responseFailing(new Error('read')), { onError: boomError, onCallbackError: boomCallback });
    consumeStream(responseOfChunks([]), {
      onDone: () => { throw new Error('done'); },
      onCallbackError: boomCallback
    });
    await flushMicrotasks();

    expect(boomError).toHaveBeenCalledTimes(1);
    // onCallbackError получает только бросок onDone; бросок самого onError гасится
    expect(boomCallback).toHaveBeenCalledTimes(1);
  });

  test('decodeOptions.label выбирает кодировку', async () => {
    // "ok" в UTF-16LE: 0x6F 0x00 0x6B 0x00
    const bytes = new Uint8Array([0x6f, 0x00, 0x6b, 0x00]);
    const parts = [];
    const done = jest.fn();
    consumeStream(responseOfChunks([bytes]), {
      onText: (text) => parts.push(text),
      onDone: done,
      decodeOptions: { label: 'utf-16le' }
    });
    await flushMicrotasks();

    expect(parts.join('')).toBe('ok');
    expect(done).toHaveBeenCalledTimes(1);
  });

  test('decodeOptions.stream:false декодирует чанки независимо', async () => {
    const bytes = enc.encode('привет');
    const chunks = [];
    for (let i = 0; i < bytes.length; i++) chunks.push(bytes.slice(i, i + 1));
    const parts = [];
    consumeStream(responseOfChunks(chunks), {
      onText: (text) => parts.push(text),
      decodeOptions: { stream: false }
    });
    await flushMicrotasks();

    expect(parts.join('')).not.toBe('привет');
    expect(parts.join('')).toContain('\uFFFD'); // разрезанный символ → replacement
  });
});
