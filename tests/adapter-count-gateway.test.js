/**
 * P1-1 шаг 2: единый gateway aiCmAdapterCount().
 *
 * Проверяется ПОВЕДЕНИЕ реальной функции из core/content-process-prelude.ts в песочнице:
 * порядок «дешёвый countMessages → полный extractMessages», защита от сбоев и контракт
 * числа (Qwen-приближение не подменяется extract'ом).
 *
 * Без чтения product-исходников из теста: исполняемый текст даёт штатный helper
 * tests/helpers/content-source.js (vm-harness, как у process-and-send-probe).
 */
'use strict';

const { moduleSource } = require('./helpers/content-source.js');

const PRELUDE = moduleSource('content-process-prelude.ts');

/** Срез функции по балансу фигурных скобок (как fnDecl в process-and-send-probe). */
function fnDecl(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('function not found: ' + name);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced function: ' + name);
}

const COUNT_SRC = fnDecl(PRELUDE, 'aiCmAdapterCount');

function runCount(currentAdapter) {
  const errors = [];
  const ctx = {
    currentAdapter: currentAdapter,
    Number: Number,
    isFinite: isFinite,
    swallowSoft: function (e, where) { errors.push({ where: where, error: e }); }
  };
  const value = new Function('ctx', 'with (ctx) { ' + COUNT_SRC + '\nreturn aiCmAdapterCount(); }')(ctx);
  return { value: value, errors: errors };
}

describe('P1-1: aiCmAdapterCount — дешёвый путь и fallback', function () {
  test('countMessages есть → extractMessages НЕ вызывается', function () {
    let extracted = 0;
    const res = runCount({
      countMessages: function () { return 5; },
      extractMessages: function () { extracted++; return [{}, {}, {}]; }
    });
    expect(res.value).toBe(5);
    expect(extracted).toBe(0);
    expect(res.errors).toEqual([]);
  });

  test('countMessages нет → точный fallback на extractMessages().length', function () {
    const res = runCount({
      extractMessages: function () { return [{}, {}]; }
    });
    expect(res.value).toBe(2);
  });

  test('countMessages бросил → extract остаётся страховкой, сбой учтён', function () {
    let extracted = 0;
    const res = runCount({
      countMessages: function () { throw new Error('count broke'); },
      extractMessages: function () { extracted++; return [{}]; }
    });
    expect(res.value).toBe(1);
    expect(extracted).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].where).toBe('content:adapter-count');
  });

  test('countMessages отдал NaN → fallback на extract', function () {
    const res = runCount({
      countMessages: function () { return NaN; },
      extractMessages: function () { return [{}, {}, {}, {}]; }
    });
    expect(res.value).toBe(4);
  });

  test('оба пути сломаны → 0, без исключения наружу', function () {
    const res = runCount({
      countMessages: function () { throw new Error('count broke'); },
      extractMessages: function () { throw new Error('extract broke'); }
    });
    expect(res.value).toBe(0);
    expect(res.errors.map(function (e) { return e.where; })).toEqual([
      'content:adapter-count',
      'content:adapter-count-fallback'
    ]);
  });

  test('адаптера нет → 0', function () {
    expect(runCount(null).value).toBe(0);
  });

  test('Qwen-семантика: count 2 при extract 1 отдаётся как 2 (приближение сверху)', function () {
    let extracted = 0;
    const res = runCount({
      countMessages: function () { return 2; },
      extractMessages: function () { extracted++; return [{}]; }
    });
    expect(res.value).toBe(2);
    expect(extracted).toBe(0);
  });
});
