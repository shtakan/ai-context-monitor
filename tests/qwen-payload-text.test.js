/**
 * P2-2 (2.4.7): golden-поведение qfTextFromBody через ПУБЛИЧНЫЙ вход модуля.
 *
 * qfTextFromBody/qfPayloadText/qfLooksLoginHtml — чистый разбор тела вложения
 * Qwen. Тест не читает исходники: он грузит `core/qwen/files.ts` как модуль
 * (module.exports = Fn, Stage 20) и вызывает публичный `fetchText`, который
 * заканчивается ровно на qfTextFromBody (core/qwen/files.ts:596).
 *
 * Вход — тело + content-type + метаданные файла, выход — {ok, reason, text}
 * (и truncated для успеха). Это контракт, который видит очередь вложений и
 * итоговый экспорт; никаких пинов на имена внутренних функций здесь нет.
 *
 * Отдельно закреплено текущее поведение-ловушка: JSON-конверт `{code:0}` без
 * content/text/body/data отдаётся в экспорт СЫРЫМ текстом. Это не дефект-фикс,
 * а фиксация фактического контракта; менять — отдельным решением.
 *
 * Behavior-gate: ни одного readFileSync по коду продукта (только фикстура).
 */
'use strict';

const path = require('path');
const CASES = require(path.join(__dirname, 'fixtures', 'qwen-payload', 'text-cases.json'));

const Fn = require('../core/qwen/files.ts');

function makeResponse(body, ctype) {
  return {
    ok: true,
    status: 200,
    headers: {
      get: function (name) {
        return String(name).toLowerCase() === 'content-type' ? ctype : null;
      }
    },
    text: function () { return Promise.resolve(body); }
  };
}

describe('P2-2 qwen qfTextFromBody via fetchText (golden)', function () {
  test.each(CASES)('$name', async function (c) {
    const fetchMock = jest.fn(function () {
      return Promise.resolve(makeResponse(c.body, c.ctype));
    });
    Fn.__bind({ originalFetch: fetchMock, currentChatId: 'chat-p2-2' });

    const got = await Fn.fetchText({
      url: 'https://cdn.qwenlm.ai/u/f?key=JWT.SIGNATURE',
      name: c.ref.name,
      mime: c.ref.mime
    });

    expect(got).toEqual(c.expect);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit' });
  });
});
