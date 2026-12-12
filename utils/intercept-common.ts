/**
 * Общая утилита MAIN-перехватчиков: setInterval с visibility-гардом и вызов
 * оригинального fetch с гашением Chrome-овского onfreeze-броска.
 * Вынесена для юнит-тестирования и переиспользования перехватчиками
 * (page / claude / perplexity / google-search / qwen).
 *
 * ESM-модуль (Roadmap Ph2): перехватчики импортируют setIntervalVisible
 * статически, а build.mjs (esbuild) втягивает модуль в MAIN-бандл каждого
 * перехватчика. Прежние UMD-зеркала и module.exports больше не публикуются —
 * единственный способ потребления это import.
 *
 * swallowSoft берётся из utils/debug.ts настоящим статическим import'ом: модуль
 * переведён на ESM (R1), поэтому esbuild втягивает его по-настоящему, без
 * синтезированной грани поверх window.__aiCmSwallowSoft (прежний
 * debugSoftFacadePlugin из build.mjs удалён).
 *
 * Задача (R2): страховочные setInterval живут всю страницу и поллят даже в
 * скрытой вкладке (document.visibilityState !== 'visible'). Гард по видимости:
 * тик выполняется ТОЛЬКО когда вкладка видима (skip-при-hidden). Состояние
 * перехватчиков персистентно, первый видимый тик догоняет — resume-листенер
 * не нужен.
 *
 * Задача (onfreeze, живая приёмка 2026-11-09): Chrome синхронно бросает из
 * fetch() «Only fetch keepalive is allowed during onfreeze», когда страница
 * уходит в bfcache/freeze. Для перехватчика это ошибка ДАЛЬНЕГО вызова
 * (нативного fetch), поэтому она всплывала из нашей обёртки uncaught
 * (core/claude/intercept.js, ChatGPT/Claude). fetchGuarded гасит ровно этот
 * случай, остальные синхронные ошибки пробрасывает как раньше.
 */

// R1 (Ph2): utils/debug.ts — настоящий ESM-модуль, экспорт реальный (@ts-expect-error снят).
import { swallowSoft } from './debug.ts';

/**
 * Опции setIntervalVisible (локально для этого модуля, см. types/ — там
 * объявляются только кросс-файловые глобалы).
 */
export interface VisibleIntervalOptions {
  /** false — выполнять тик даже в скрытой вкладке (явный обход гарда);
   *  иначе тик только при document.visibilityState === 'visible'. */
  skipWhenHidden?: boolean;
}

/**
 * setInterval с гардом видимости. opts.skipWhenHidden === false — принудительно
 * выполнять тик даже в скрытой вкладке (явный обход гарда). Бросок тика
 * проглатывается через swallowSoft и не ломает интервал / страницу.
 * @param fn Тик интервала.
 * @param ms Период в миллисекундах.
 * @param opts Опции гарда видимости.
 * @returns Идентификатор интервала для clearInterval.
 */
export function setIntervalVisible(
  fn: () => void,
  ms: number,
  opts?: VisibleIntervalOptions
): ReturnType<typeof setInterval> {
  var id = setInterval(function () {
    try {
      if (opts && opts.skipWhenHidden === false) {
        fn();
      } else if (document.visibilityState === 'visible') {
        fn();
      }
    } catch (e) {
      swallowSoft(e, 'intercept-common:setIntervalVisible-tick');
      // тихий сброс: бросок тика не должен ломать интервал / страницу
    }
  }, ms);
  return id;
}

/**
 * Текст Chrome-овской ошибки onfreeze. Сравнение регистронезависимое: строка
 * приходит из DOMException, локаль/версия Chrome могут менять регистр.
 */
export const ONFREEZE_ERROR_RE = /Only fetch keepalive is allowed during onfreeze/i;

/**
 * true, если ошибка — Chrome-ов onfreeze-запрет fetch (синхронный бросок).
 * @param error Перехваченное значение (обычно DOMException/Error).
 */
export function isOnFreezeError(error: unknown): boolean {
  try {
    var message = (error && typeof (error as { message?: unknown }).message !== 'undefined')
      ? String((error as { message?: unknown }).message)
      : String(error);
    return ONFREEZE_ERROR_RE.test(message);
  } catch (eText) {
    // нечитаемое значение — это не onfreeze
    return false;
  }
}

/* ------------------------------------------------------------------------- *
 * Retry-backoff (v31) — общий контроллер отложенного повтора для vf5-цикла.
 *
 * Claude и Perplexity держали почти построенную копию: один страховочный
 * таймер, задержка 30s → 60s → 120s (кап 2 мин), сброс при успехе. Семантика
 * сохранена дословно, включая порядок «задержка растёт сразу после постановки
 * таймера»: колбэк, который читает delay(), видит уже удвоенное значение —
 * именно это печатали прежние логи retry.
 * ------------------------------------------------------------------------- */

/** Опции createRetryBackoff (все необязательны). */
export interface RetryBackoffOptions {
  /** Стартовая задержка и значение после clear(), мс. По умолчанию 30000. */
  baseMs?: number;
  /** Множитель задержки после каждой постановки таймера. По умолчанию 2. */
  factor?: number;
  /** Потолок задержки, мс. По умолчанию 120000. */
  capMs?: number;
}

/** Контроллер одного отложенного повтора (см. createRetryBackoff). */
export interface RetryBackoff {
  /**
   * Поставить таймер, если его ещё нет (один таймер максимум). Задержка
   * берётся из delay(), после постановки сразу умножается на factor (кап capMs).
   * @param fn Колбэк срабатывания; его бросок НЕ гасится — как в прежних
   *           перехватчиках, обёртка try/catch остаётся на стороне вызывающего.
   */
  schedule(fn: () => void): void;

  /** Снять таймер (если есть) и вернуть задержку к baseMs. */
  clear(): void;

  /** Текущая задержка следующего таймера, мс. */
  delay(): number;
}

/**
 * Контроллер retry-backoff для vf5: 30s → 60s → 120s (кап 2 мин) по умолчанию.
 * @param opts Переопределение baseMs/factor/capMs.
 */
export function createRetryBackoff(opts?: RetryBackoffOptions): RetryBackoff {
  var baseMs = (opts && typeof opts.baseMs === 'number') ? opts.baseMs : 30000;
  var factor = (opts && typeof opts.factor === 'number') ? opts.factor : 2;
  var capMs = (opts && typeof opts.capMs === 'number') ? opts.capMs : 120000;
  var timer: ReturnType<typeof setTimeout> | null = null;
  var current = baseMs;

  return {
    schedule: function (fn: () => void): void {
      if (timer) return; // один страховой интервал
      var used = current;
      timer = setTimeout(function () {
        timer = null; // до колбэка: повторная schedule() из него ставит новый таймер
        fn();
      }, used);
      current = Math.min(current * factor, capMs);
    },
    clear: function (): void {
      if (timer) { clearTimeout(timer); timer = null; }
      current = baseMs;
    },
    delay: function (): number {
      return current;
    }
  };
}

/* ------------------------------------------------------------------------- *
 * consumeStream — общий read-loop SSE-ответа (clone → reader → TextDecoder).
 *
 * Прежние копии в Claude и Perplexity совпадали построчно:
 *   resp.clone().body.getReader(); TextDecoder('utf-8'); decode(value, {stream:true});
 * Семантика сохранена, включая отсутствие финального flush декодера: хвостовой
 * неполный многобайтный символ теряется ровно как раньше (вызывающий получает
 * текст чанками и склеивает их сам).
 * ------------------------------------------------------------------------- */

/** Один результат reader.read() (структурный минимум). */
export interface StreamChunkLike {
  done: boolean;
  value?: Uint8Array;
}

/** Ридер тела ответа (структурный минимум ReadableStreamDefaultReader). */
export interface StreamReaderLike {
  read(): Promise<StreamChunkLike>;
}

/** Response-подобный объект: достаточно clone()/body.getReader(). */
export interface StreamResponseLike {
  clone(): StreamResponseLike;
  body?: { getReader(): StreamReaderLike } | null;
}

/** Настройки TextDecoder для consumeStream. */
export interface ConsumeStreamDecodeOptions {
  /** Метка кодировки для TextDecoder. По умолчанию 'utf-8' (как было). */
  label?: string;
  /** Опции конструктора TextDecoder (fatal/ignoreBOM). */
  decoderOptions?: TextDecoderOptions;
  /** Передавать { stream: true } в decode(). По умолчанию true (как было). */
  stream?: boolean;
}

/** Колбэки consumeStream. */
export interface ConsumeStreamOptions {
  /** Текст очередного чанка (уже декодированный). */
  onText?: (text: string) => void;
  /** Поток завершён — вызывается один раз. */
  onDone?: () => void;
  /** Сбой чтения (reader.read() rejected или бросил синхронно). */
  onError?: (error: unknown) => void;
  /**
   * Бросок из onText/onDone (и сбой decode): прежний код ловил его по-разному
   * — Claude писал trace-лог, Perplexity планировал retry как при ошибке чтения.
   */
  onCallbackError?: (error: unknown) => void;
  /** Настройки декодера. */
  decodeOptions?: ConsumeStreamDecodeOptions;
}

/**
 * Прочитать тело ответа и раздать его колбэками.
 *
 * Гарантии:
 *  - never throw: синхронный сбой clone()/getReader()/TextDecoder гасится молча —
 *    прежние перехватчики вызывали ту же цепочку в .then(...) под
 *    .catch(function () {}), то есть тоже без лога и без retry;
 *  - onDone — не более одного раза, onError — не более одного раза;
 *  - бросок из onText/onDone уходит в onCallbackError (не в onError);
 *  - ошибки самих onError/onCallbackError проглатываются через swallowSoft.
 *
 * @param resp Ответ fetch (клонируется; исходное тело не читается).
 * @param opts Колбэки и настройки декодера.
 */
export function consumeStream(
  resp: StreamResponseLike | null | undefined,
  opts?: ConsumeStreamOptions
): void {
  var cfg = opts || {};
  var decodeOpts = cfg.decodeOptions || {};
  var streamMode = decodeOpts.stream !== false;

  function safeNotify(fn: ((arg: any) => void) | undefined, arg?: unknown): void {
    if (typeof fn !== 'function') return;
    try {
      fn(arg);
    } catch (eNotify) {
      swallowSoft(eNotify, 'intercept-common:consumeStream-callback');
    }
  }

  var reader: StreamReaderLike;
  try {
    if (!resp || typeof resp.clone !== 'function') return;
    var copy = resp.clone();
    if (!copy || !copy.body || typeof copy.body.getReader !== 'function') return;
    reader = copy.body.getReader();
  } catch (eSetup) {
    return; // тихо: как прежний .catch(function () {}) на цепочке fetch
  }

  var decoder: TextDecoder;
  try {
    decoder = decodeOpts.decoderOptions
      ? new TextDecoder(decodeOpts.label, decodeOpts.decoderOptions)
      : new TextDecoder(decodeOpts.label || 'utf-8');
  } catch (eDecoder) {
    return; // тихо: тот же .catch(function () {}) на цепочке fetch
  }

  var finished = false;

  function readLoop(): void {
    var pending: Promise<StreamChunkLike>;
    try {
      pending = reader.read();
    } catch (eRead) {
      if (finished) return;
      finished = true;
      safeNotify(cfg.onError, eRead);
      return;
    }
    if (!pending || typeof pending.then !== 'function') return; // ридер не по контракту
    pending.then(function (result) {
      if (finished) return;
      try {
        if (result && result.done) {
          finished = true;
          if (typeof cfg.onDone === 'function') cfg.onDone();
          return;
        }
        var text = decoder.decode(result ? result.value : undefined, streamMode ? { stream: true } : undefined);
        if (typeof cfg.onText === 'function') cfg.onText(text);
      } catch (eHandler) {
        // decode()/onText()/onDone(): не путаем с ошибкой чтения
        finished = true;
        safeNotify(cfg.onCallbackError, eHandler);
        return;
      }
      readLoop();
    }, function (err) {
      if (finished) return;
      finished = true;
      safeNotify(cfg.onError, err);
    }).catch(function () {
      // страховка: цепочка чтения не должна давать unhandled rejection
    });
  }

  readLoop();
}

/**
 * Вызов оригинального fetch из обёртки window.fetch.
 *
 * onfreeze-бросок гасится здесь: он не всплывает uncaught из расширения, а
 * страница получает rejected promise ровно как от нативного fetch. К промису
 * сразу навешен тихий catch, поэтому консоль Chrome не показывает
 * «Uncaught (in promise)» даже если сайт не обработал отказ.
 *
 * Любая другая синхронная ошибка (в т.ч. Illegal invocation) пробрасывается
 * дальше без изменений — поведение перехватчика остаётся прежним.
 *
 * @param fetchFn Нативный fetch (уже снятый до подмены).
 * @param thisArg Получатель вызова (this сайта).
 * @param args Аргументы вызова (input, init) / arguments обёртки.
 */
export function fetchGuarded<T>(
  fetchFn: (...args: unknown[]) => Promise<T>,
  thisArg: unknown,
  args: ArrayLike<unknown>
): Promise<T> {
  try {
    var list: unknown[] = Array.prototype.slice.call(args) as unknown[];
    return Reflect.apply(fetchFn, thisArg, list) as Promise<T>;
  } catch (eCall) {
    if (!isOnFreezeError(eCall)) throw eCall;
    swallowSoft(eCall, 'intercept-common:onfreeze-fetch');
    var rejected: Promise<T> = Promise.reject(eCall);
    rejected.catch(function () {
      // тихий catch: снимаем ложный uncaught в консоли Chrome (onfreeze)
    });
    return rejected;
  }
}
