/**
 * tests/adapters/deepseek-files-module.test.js — Step D.10 (Вариант B + A-лайт).
 *
 * Контракт core/deepseek/deepseek-files.js: FIFO-очередь текста вложений (concurrency 2, дедуп
 * `convId|fileId`), fetch тела через originalFetch на files.deepseeksvc.com (подпись в state,
 * без заголовков и кук, таймаут 10 с, кап 2 000 000 символов), карта `fileTextsByMsg`
 * (msgId -> СПИСОК файлов сообщения),
 * пересборка хода и дебаунс-ре-эмит базы (250 мс), протокол A-лайт (state-request/response,
 * drain/done с таймаутом 2000 мс) и диагностика под aiCmDebug.
 *
 * Плюс source-пины связки: ingest вызывает enqueueChainFiles/applyPendingFileTexts ДО
 * emitBaseSnapshot; ядро форвардит их в модуль; background регистрирует файл между ingest
 * и sse; экспорт (base-handler/content/export-manager) спрашивает очередь перед снятием.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DS = require('../helpers/deepseek-intercept-source.js');
const ROOT = path.join(__dirname, '..', '..');

const MODULE_SRC = DS.moduleSource('deepseek-files.js');

// ---- песочница: свой клок, свой window, свой fetch (без jest-таймеров) ---------------
function makeHarness(over) {
  over = over || {};
  const listeners = {};
  const events = [];
  const windowObj = {
    addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener: function (type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent: function (ev) {
      events.push({ type: ev && ev.type, detail: ev && ev.detail });
      const list = (listeners[ev && ev.type] || []).slice();
      for (let i = 0; i < list.length; i++) list[i](ev);
      return true;
    },
    fetch: null
  };

  const fetchCalls = [];
  const originalFetch = jest.fn(function (url, opts) {
    let settle;
    const p = new Promise(function (resolve) { settle = resolve; });
    fetchCalls.push({ url: url, opts: opts, resolve: settle });
    return p;
  });
  windowObj.fetch = originalFetch;

  const clock = { now: 0 };
  const timers = [];
  function fakeSetTimeout(fn, ms) {
    const t = { at: clock.now + (ms || 0), fn: fn };
    timers.push(t);
    return t;
  }
  function fakeClearTimeout(t) {
    const i = timers.indexOf(t);
    if (i >= 0) timers.splice(i, 1);
  }
  function tick(ms) {
    const target = clock.now + ms;
    for (;;) {
      let best = null;
      for (let i = 0; i < timers.length; i++) {
        if (timers[i].at <= target && (!best || timers[i].at < best.at)) best = timers[i];
      }
      if (!best) break;
      timers.splice(timers.indexOf(best), 1);
      clock.now = best.at;
      best.fn();
    }
    clock.now = target;
  }

  class TestCustomEvent {
    constructor(type, init) { this.type = type; this.detail = init && init.detail; }
  }

  const sandbox = {
    window: windowObj,
    location: { origin: 'https://chat.deepseek.com' },
    console: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    CustomEvent: TestCustomEvent,
    AbortController: AbortController,
    aiCmDiagWarn: jest.fn(),
    aiCmDiagLine: jest.fn()
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(MODULE_SRC, ctx, { filename: 'core/deepseek/deepseek-files.js' });
  const Fn = sandbox.window.AiCmDeepseekFiles;

  const deps = Object.assign({
    emitBaseSnapshot: jest.fn(),
    composeTurnText: jest.fn(function (answer, reasoning) {
      return reasoning ? '[REASONING]\n' + reasoning + '\n\n[ANSWER]\n' + answer : answer;
    }),
    getModelSlug: jest.fn(function () { return 'deepseek-v4.1'; }),
    turnsMap: {},
    orderCounter: 0,
    currentConvId: 'convA',
    originalFetch: originalFetch,
    lastAuthHeaders: { Authorization: 'Bearer tok' },
    lastBaseServerTokens: 11,
    lastBaseChatMode: 'chat'
  }, over.deps || {});

  if (over.bind !== false) Fn.__bind(deps);

  return {
    Fn: Fn,
    deps: deps,
    windowObj: windowObj,
    listeners: listeners,
    events: events,
    fetchCalls: fetchCalls,
    originalFetch: originalFetch,
    tick: tick,
    sandbox: sandbox,
    ctx: ctx,
    dispatch: function (type, detail) {
      return windowObj.dispatchEvent(new TestCustomEvent(type, { detail: detail }));
    },
    findEvents: function (type) { return events.filter(function (e) { return e.type === type; }); }
  };
}

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function fileFrag(id, name) { return { type: 'FILE', file_id: id, file_name: name || '' }; }

function msg(id, role, frags, extra) {
  return Object.assign({
    message_id: id,
    role: role || 'ASSISTANT',
    fragments: frags || [],
    inserted_at: 1
  }, extra || {});
}

function resp(body, status, ok) {
  return { ok: ok !== false, status: status || 200, text: function () { return Promise.resolve(body); } };
}

// Ключ карты текстов вложений: `<convId>\u0000<msgId>` — кэш привязан к разговору,
// поэтому одинаковый message_id из другого чата не читает чужой файл.
function fileKey(h, msgId) { return (h.deps.currentConvId || '') + '\u0000' + msgId; }

// ===== S1: контракт связки и гард повторной загрузки =================================
describe('Step D.10: core/deepseek/deepseek-files.js — контракт модуля FILES', () => {
  test('S1: до __bind экспортируется только __bind, после — девять функций и карта текстов', () => {
    const h = makeHarness({ bind: false });
    expect(Object.keys(h.Fn)).toEqual(['__bind']);
    expect(typeof h.Fn.__bind).toBe('function');

    h.Fn.__bind(h.deps);
    expect(Object.keys(h.Fn).sort()).toEqual([
      '__bind',
      'applyPendingFileTexts',
      'enqueueChainFiles',
      'extractFileRefs',
      'fetchFileContent',
      'fileQueueStats',
      'fileTextsByMsg',
      'filesMessageHasRefs',
      'resetFiles'
    ]);
    expect(typeof h.Fn.fileTextsByMsg).toBe('object');
    expect(h.Fn.fileQueueStats()).toEqual({ queued: 0, active: 0, pending: 0, texts: 0, keys: [] });
  });

  test('S2: гард — повторная инъекция не удваивает слушателей A-лайт', () => {
    const h = makeHarness();
    const first = h.windowObj.AiCmDeepseekFiles;
    const stateBefore = (h.listeners['ai-cm-deepseek-files-state-request'] || []).length;
    const drainBefore = (h.listeners['ai-cm-deepseek-files-drain'] || []).length;
    vm.runInContext(MODULE_SRC, h.ctx, { filename: 'core/deepseek/deepseek-files.js' });
    expect(h.windowObj.AiCmDeepseekFiles).toBe(first);
    expect((h.listeners['ai-cm-deepseek-files-state-request'] || []).length).toBe(stateBefore);
    expect((h.listeners['ai-cm-deepseek-files-drain'] || []).length).toBe(drainBefore);
  });

  test('S3: extractFileRefs понимает FILE-фрагмент, files[] и attachments[] и дедупит по id', () => {
    const h = makeHarness();
    const m = msg('m1', 'USER', [
      fileFrag('f1', 'a.pdf'),
      { type: 'REQUEST', content: 'почитай' },
      { type: 'FILE', content: '{"file_id":"f2","file_name":"b.txt"}' },
      { type: 'FILE', files: [{ id: 'f3', signed_path: '/signed/f3' }] }
    ], { files: [{ id: 'f4' }], attachments: [{ file_id: 'f5' }, { file_id: 'f1' }] });
    const refs = h.Fn.extractFileRefs(m);
    expect(refs.map(function (r) { return r.fileId; })).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
    const f3 = refs.filter(function (r) { return r.fileId === 'f3'; })[0];
    expect(f3.signedPath).toBe('/signed/f3');
    expect(h.Fn.extractFileRefs(null)).toEqual([]);
    expect(h.Fn.extractFileRefs({ message_id: 'x', fragments: [{ type: 'RESPONSE', content: 'только текст' }] })).toEqual([]);
  });

  test('S3b: числовой «id» без подписи и имени — не файл: очередь и текст хода его не видят', async () => {
    const h = makeHarness();
    // так выглядит мусор из реального чата: id=1, без signed_path и без имени
    const junk = msg('m1', 'USER', [
      { type: 'FILE', file_id: 1 },
      { type: 'FILE', files: [{ id: 1 }, { id: 2 }] }
    ], { files: [{ id: 7 }] });
    expect(h.Fn.extractFileRefs(junk)).toEqual([]);
    expect(h.Fn.enqueueChainFiles([junk], {})).toBe(0);
    expect(h.fetchCalls).toHaveLength(0);

    // и то же сообщение с настоящим вложением: мусор отброшен, файл в очереди один
    const mixed = msg('m2', 'USER', [
      { type: 'FILE', file_id: 1 },
      fileFrag('7ee300e2-3155-41ae-81d0-0cb90a482c53', 'a.txt')
    ]);
    expect(h.Fn.extractFileRefs(mixed).map(function (r) { return r.fileId; }))
      .toEqual(['7ee300e2-3155-41ae-81d0-0cb90a482c53']);

    // подпись или имя делают ссылку осмысленной даже с коротким/числовым id
    const signed = msg('m3', 'USER', [{ type: 'FILE', files: [{ id: 1, signed_path: '/api/file?file_id=1&state=s' }] }]);
    expect(h.Fn.extractFileRefs(signed)).toHaveLength(1);
    const named = msg('m4', 'USER', [{ type: 'FILE', file_id: 2, file_name: 'отчёт.txt' }]);
    expect(h.Fn.extractFileRefs(named)).toHaveLength(1);
    expect(MODULE_SRC).toContain('var FILES_JUNK_ID_RE = /^\\d{1,7}$/;');
  });

  test('S4: картинки (is_image:true или ty=p) пропускаются — в очередь идёт только текст', () => {
    const h = makeHarness();
    const m = msg('m1', 'USER', [fileFrag('txt1', 'a.txt')], {
      files: [
        { id: 'img1', is_image: true, signed_path: 'sig-img1' },
        { id: 'img2', is_image: false, signed_path: 'https://files.deepseeksvc.com/api/file?file_id=img2&ty=p' },
        { id: 'doc2', is_image: false, signed_path: 'sig-doc2' }
      ]
    });
    expect(h.Fn.extractFileRefs(m).map(function (r) { return r.fileId; })).toEqual(['txt1', 'doc2']);
    expect(h.Fn.enqueueChainFiles([m], {})).toBe(2);
    expect(h.fetchCalls).toHaveLength(2);
    expect(h.fetchCalls[0].url).toBe('https://files.deepseeksvc.com/api/file?file_id=txt1&ty=r');
    expect(h.fetchCalls[1].url).toContain('file_id=doc2');
    // превью картинки (ty=p) не качаем, а у текстовых запросов появляется нативный ty=r
    expect(h.fetchCalls.some(function (c) { return c.url.indexOf('file_id=img2') !== -1; })).toBe(false);
    expect(h.fetchCalls.every(function (c) { return c.url.indexOf('&ty=r') !== -1; })).toBe(true);

    // сообщение из одних картинок не заводит даже ход-заглушку
    const h2 = makeHarness();
    const onlyImages = msg('m2', 'USER', [{ type: 'FILE', files: [{ id: 'img3', is_image: true }] }]);
    expect(h2.Fn.enqueueChainFiles([onlyImages], {})).toBe(0);
    expect(h2.deps.turnsMap).toEqual({});
    expect(h2.fetchCalls).toHaveLength(0);
  });
  test('S3b: filesMessageHasRefs — предикат «у сообщения есть вложения» для ingest (D.11)', () => {
    const h = makeHarness();
    expect(h.Fn.filesMessageHasRefs(msg('m1', 'USER', [fileFrag('f1', 'a.pdf')]))).toBe(true);
    expect(h.Fn.filesMessageHasRefs(msg('m2', 'USER', [{ type: 'REQUEST', content: 'без файлов' }]))).toBe(false);
    expect(h.Fn.filesMessageHasRefs(msg('m3', 'USER', [], { attachments: [{ file_id: 'f9' }] }))).toBe(true);
    expect(h.Fn.filesMessageHasRefs(null)).toBe(false);
    expect(h.Fn.filesMessageHasRefs({})).toBe(false);
  });
});

// ===== S2: fetch тела вложения ========================================================
describe('Step D.10: fetchFileContent — сетевой контракт файлового хоста, таймаут, кап', () => {
  test('S1: запрос идёт через originalFetch на files.deepseeksvc.com, file_id, без заголовков', async () => {
    const h = makeHarness();
    const p = h.Fn.fetchFileContent('file_123', 'signed/abc');
    expect(h.fetchCalls).toHaveLength(1);
    expect(h.fetchCalls[0].url).toBe(
      'https://files.deepseeksvc.com/api/file?file_id=file_123&state=signed/abc&ty=r'
    );
    expect(h.fetchCalls[0].opts.headers).toBeUndefined();
    expect(h.fetchCalls[0].opts.credentials).toBe('omit');
    h.fetchCalls[0].resolve(resp(JSON.stringify({ code: 0, data: { content: 'ТЕКСТ ФАЙЛА', file_name: 'a.txt' } })));
    await expect(p).resolves.toEqual({ ok: true, text: 'ТЕКСТ ФАЙЛА', name: 'a.txt', truncated: false });
  });

  test('S2: signed_path уходит в state байт-в-байт (не в path и без повторного URL-кодирования)', () => {
    const h = makeHarness();
    h.Fn.fetchFileContent('f1', 'abc.def_ghi-jkl~123');
    expect(h.fetchCalls[0].url).toBe(
      'https://files.deepseeksvc.com/api/file?file_id=f1&state=abc.def_ghi-jkl~123&ty=r'
    );
    // уже закодированная подпись не кодируется повторно: state=a%2Fb+c=, а не state=a%252Fb%2Bc%3D
    h.Fn.fetchFileContent('f2', 'a%2Fb+c=');
    expect(h.fetchCalls[1].url).toBe(
      'https://files.deepseeksvc.com/api/file?file_id=f2&state=a%2Fb+c=&ty=r'
    );
    // даже абсолютный signed_path остаётся значением state, а не подменяет хост
    h.Fn.fetchFileContent('f3', 'https://cdn.example.com/x');
    expect(h.fetchCalls[2].url).toBe(
      'https://files.deepseeksvc.com/api/file?file_id=f3&state=https://cdn.example.com/x&ty=r'
    );
  });

  test('S2b: префикс `/api` сохраняется на `/api/file?...&ty=r`; голый `/file?` получает `/api`; пустой — `/api/file?file_id=<id>`', () => {
    const h = makeHarness();
    // подписанный сайтом путь уже с префиксом `/api` — уходит на хост как есть
    h.Fn.fetchFileContent('abc', '/api/file?file_id=abc&sign=deadbeef&timestamp=1700000000');
    expect(h.fetchCalls[0].url).toBe(
      'https://files.deepseeksvc.com/api/file?file_id=abc&sign=deadbeef&timestamp=1700000000&ty=r'
    );
    // подписанный путь без префикса — `/api` дописывается принудительно
    h.Fn.fetchFileContent('abc2', '/file?file_id=abc2&sign=cafe');
    expect(h.fetchCalls[1].url).toBe(
      'https://files.deepseeksvc.com/api/file?file_id=abc2&sign=cafe&ty=r'
    );
    // подписи нет вовсе — фолбэк /api/file?file_id=<id>, префикс `file-` из fileId снимаем
    h.Fn.fetchFileContent('file-55a1b2', '');
    expect(h.fetchCalls[2].url).toBe('https://files.deepseeksvc.com/api/file?file_id=55a1b2&ty=r');
    // без префикса id уходит как есть
    h.Fn.fetchFileContent('plain_id', null);
    expect(h.fetchCalls[3].url).toBe('https://files.deepseeksvc.com/api/file?file_id=plain_id&ty=r');
  });

  test('S2c: старый параметр `id=` внутри signed_path нормализуется в `file_id=`', () => {
    const h = makeHarness();
    // сайт подписывает путь со старым именем параметра: `?id=` → `?file_id=`
    h.Fn.fetchFileContent('123', '/api/file?id=123');
    expect(h.fetchCalls[0].url).toBe('https://files.deepseeksvc.com/api/file?file_id=123&ty=r');
    // имя параметра после `&` тоже нормализуется, остальные параметры и подпись не тронуты
    h.Fn.fetchFileContent('123', '/api/file?sign=deadbeef&id=123');
    expect(h.fetchCalls[1].url).toBe('https://files.deepseeksvc.com/api/file?sign=deadbeef&file_id=123&ty=r');
    // уже правильное имя не переписывается повторно: `file_id=` не содержит отдельного `id=`
    h.Fn.fetchFileContent('123', '/file?file_id=123');
    expect(h.fetchCalls[2].url).toBe('https://files.deepseeksvc.com/api/file?file_id=123&ty=r');
  });

  test('S2d: ty=r не дублируется и не перебивает тип из подписи (ty=p)', () => {
    const h = makeHarness();
    h.Fn.fetchFileContent('img', '/api/file?file_id=img&ty=p&sign=aa');
    expect(h.fetchCalls[0].url).toBe('https://files.deepseeksvc.com/api/file?file_id=img&ty=p&sign=aa');
    h.Fn.fetchFileContent('doc', '/file?file_id=doc&ty=r');
    expect(h.fetchCalls[1].url).toBe('https://files.deepseeksvc.com/api/file?file_id=doc&ty=r');
  });

  test('S3: в запросе нет Authorization/Content-Type и нет кук (simple CORS, credentials omit)', () => {
    const h = makeHarness();
    h.Fn.fetchFileContent('f1', 'signed/abc');
    const opts = h.fetchCalls[0].opts;
    expect(opts.headers).toBeUndefined();
    expect(JSON.stringify(opts)).not.toContain('Authorization');
    expect(JSON.stringify(opts)).not.toContain('Content-Type');
    expect(opts.credentials).toBe('omit');
  });

  test('S4: HTTP-ошибка и таймаут 10 с возвращают ok:false с причиной', async () => {
    const h = makeHarness();
    const p1 = h.Fn.fetchFileContent('f1', '');
    h.fetchCalls[0].resolve(resp('', 500, false));
    await expect(p1).resolves.toEqual({ ok: false, reason: 'http-500', text: '' });

    const p2 = h.Fn.fetchFileContent('f2', '');
    h.tick(10000);
    await expect(p2).resolves.toEqual({ ok: false, reason: 'timeout', text: '' });
  });

  test('S5: кап 2 000 000 символов — текст обрезан и помечен truncated', async () => {
    const h = makeHarness();
    const big = 'x'.repeat(2000001);
    const p = h.Fn.fetchFileContent('f1', '');
    h.fetchCalls[0].resolve(resp(JSON.stringify({ code: 0, data: { content: big } })));
    const res = await p;
    expect(res.ok).toBe(true);
    expect(res.truncated).toBe(true);
    expect(res.text.length).toBe(2000000);
  });
  test('S6: JSON без текстовых полей (дамп API) отдаётся СЫРЫМ телом, а не no-text', async () => {
    const h = makeHarness();
    // ровно тот случай, что терялся: deepseek_history.json = дамп ответа history_messages
    const dump = JSON.stringify({
      code: 0, msg: '',
      data: { biz_code: 0, biz_msg: '', biz_data: { chat_session: { id: 's1' }, chat_messages: [] } },
      cache_control: 'MERGE'
    });
    const p = h.Fn.fetchFileContent('f1', '');
    h.fetchCalls[0].resolve(resp(dump));
    const res = await p;
    expect(res.ok).toBe(true);
    expect(res.text).toBe(dump);        // содержимое = сам файл, байт-в-байт
    expect(res.truncated).toBe(false);
  });

  test('S7: ошибка сервера в JSON (code≠0) остаётся провалом api-<code> — тело её не маскирует', async () => {
    const h = makeHarness();
    const p = h.Fn.fetchFileContent('f1', '');
    h.fetchCalls[0].resolve(resp(JSON.stringify({ code: 40003, msg: 'no access' })));
    await expect(p).resolves.toEqual({ ok: false, reason: 'api-40003', text: '' });
  });

  test('S8: JSON с текстовым полем по-прежнему даёт ТЕКСТ поля, а не сырой дамп', async () => {
    const h = makeHarness();
    const p = h.Fn.fetchFileContent('f1', '');
    h.fetchCalls[0].resolve(resp(JSON.stringify({ code: 0, data: { content: 'тело файла', file_name: 'a.txt' } })));
    await expect(p).resolves.toEqual({ ok: true, text: 'тело файла', name: 'a.txt', truncated: false });
  });
});

// ===== S3: очередь FIFO / concurrency 2 / дедуп ======================================
describe('Step D.10: очередь вложений — FIFO, concurrency 2, дедуп convId|fileId', () => {
  test('S1: одновременно в полёте не больше двух, третий стартует после первого', async () => {
    const h = makeHarness();
    const chain = [
      msg('m1', 'USER', [fileFrag('f1')]),
      msg('m2', 'USER', [fileFrag('f2')]),
      msg('m3', 'USER', [fileFrag('f3')])
    ];
    expect(h.Fn.enqueueChainFiles(chain, {})).toBe(3);
    expect(h.fetchCalls.map(function (c) { return c.url; })).toHaveLength(2);
    expect(h.Fn.fileQueueStats().active).toBe(2);

    h.fetchCalls[0].resolve(resp('A'));
    await flush();
    expect(h.fetchCalls).toHaveLength(3);
    expect(h.fetchCalls[2].url).toBe('https://files.deepseeksvc.com/api/file?file_id=f3&ty=r');
  });

  test('S2: один файл у двух ходов качается один раз, текст доезжает до обоих', async () => {
    const h = makeHarness();
    const chain = [
      msg('m1', 'USER', [fileFrag('f1', 'a.txt')]),
      msg('m2', 'USER', [fileFrag('f1', 'a.txt')]),
      msg('m3', 'USER', [fileFrag('f9', 'b.txt')])
    ];
    expect(h.Fn.enqueueChainFiles(chain, {})).toBe(2);
    expect(h.fetchCalls).toHaveLength(2);
    h.fetchCalls[0].resolve(resp('BODY F1'));
    h.fetchCalls[1].resolve(resp('BODY F9'));
    await flush();
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')][0].text).toBe('BODY F1');
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm2')][0].text).toBe('BODY F1');
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm3')][0].text).toBe('BODY F9');
    // текст уже разложен, но дебаунс-эмит базы ещё в полёте — очередь «занята» (A-лайт ждёт)
    expect(h.Fn.fileQueueStats().pending).toBe(1);
    h.tick(250);
    expect(h.Fn.fileQueueStats().pending).toBe(0);
  });

  test('S3: дедуп привязан к конверсации — в другом чате тот же fileId качается снова', async () => {
    const h = makeHarness();
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1')])], {});
    expect(h.fetchCalls).toHaveLength(1);
    h.fetchCalls[0].resolve(resp('A'));
    await flush();
    h.deps.currentConvId = 'convB';
    h.Fn.enqueueChainFiles([msg('m2', 'USER', [fileFrag('f1')])], {});
    expect(h.fetchCalls).toHaveLength(2);
  });

  test('S4: сбой не залипает в дедупе — повторный ingest пробует снова', async () => {
    const h = makeHarness();
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1')])], {});
    h.fetchCalls[0].resolve(resp('', 500, false));
    await flush();
    // сбой тоже планирует ре-эмит (метка-заглушка должна доехать до экспорта): гасим дебаунс
    h.tick(300);
    expect(h.Fn.fileQueueStats().pending).toBe(0);
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')][0].failed).toBe(true);
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')][0].reason).toBe('http-500');
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1')])], {});
    expect(h.fetchCalls).toHaveLength(2);
  });
  test('S5: файл в НОВОМ сообщении не качается заново — текст раскладывается из кэша', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: '', answer: '', reasoning: '', order: 0, role: 'user' };
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1', 'a.txt')])], {});
    h.fetchCalls[0].resolve(resp('CACHED'));
    await flush();
    h.tick(250);
    expect(h.fetchCalls).toHaveLength(1);

    // новый снимок (SPA-навигация/дозапрос): тот же файл приложен к ДРУГОМУ сообщению
    h.deps.turnsMap = {};
    h.deps.orderCounter = 1;                       // как после ingest первого хода
    h.Fn.enqueueChainFiles([msg('m2', 'USER', [fileFrag('f1', 'a.txt')])], {});
    expect(h.fetchCalls).toHaveLength(1);          // тело не качается второй раз
    expect(h.deps.turnsMap.m2.order).toBe(1);      // ход-заглушка на своём месте
    expect(h.deps.turnsMap.m2.text).toBe('\n\n[FILE: a.txt]\nCACHED');
  });
});

// ===== S4: текст хода + ре-эмит базы =================================================
describe('Step D.10: fileTextsByMsg, пересборка хода и дебаунс-ре-эмит базы', () => {
  test('S1: текст хода = ответ + [FILE: имя] + тело; emitBaseSnapshot — ОДИН раз через 250 мс', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: 'ответ', answer: 'ответ', reasoning: '', modelSlug: '', order: 0, role: 'assistant' };
    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [{ type: 'RESPONSE', content: 'ответ' }, fileFrag('f1', 'a.txt')])], {});
    h.fetchCalls[0].resolve(resp('FILE BODY'));
    await flush();
    expect(h.deps.turnsMap.m1.text).toBe('ответ\n\n[FILE: a.txt]\nFILE BODY');
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')][0].text).toBe('FILE BODY');
    expect(h.deps.emitBaseSnapshot).not.toHaveBeenCalled();
    h.tick(250);
    expect(h.deps.emitBaseSnapshot).toHaveBeenCalledTimes(1);
    expect(h.deps.emitBaseSnapshot).toHaveBeenCalledWith(11, 'chat');
  });

  test('S2: ход из ОДНИХ вложений получает заглушку (order из ядра) и наполняется позже', async () => {
    const h = makeHarness();
    h.Fn.enqueueChainFiles([msg('m9', 'ASSISTANT', [fileFrag('f9', 'doc.pdf')])], {});
    expect(h.deps.turnsMap.m9).toBeTruthy();
    expect(h.deps.turnsMap.m9.order).toBe(0);
    expect(h.deps.orderCounter).toBe(1);
    expect(h.deps.turnsMap.m9.text).toBe('');
    await flush();
    // fix A: без pdf.js-хелпера PDF не читается как UTF-8 и тело не качается —
    // ход получает метку с причиной вместо мусорного текста.
    expect(h.fetchCalls).toHaveLength(0);
    expect(h.deps.turnsMap.m9.text).toBe('\n\n[FILE: doc.pdf — текст не получен: pdf-unavailable]');
  });

  test('S3: applyPendingFileTexts переносит кэш в СВЕЖИЙ turnsMap после повторного ingest', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: 'a', answer: 'a', reasoning: '', order: 0, role: 'assistant' };
    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [fileFrag('f1', 'a.txt')])], {});
    h.fetchCalls[0].resolve(resp('CACHED'));
    await flush();
    h.tick(250);
    expect(h.deps.emitBaseSnapshot).toHaveBeenCalledTimes(1);

    h.deps.turnsMap = { m1: { text: 'a', answer: 'a', reasoning: 'r', order: 0, role: 'assistant' } };
    expect(h.Fn.applyPendingFileTexts()).toBe(1);
    expect(h.deps.turnsMap.m1.text).toBe('[REASONING]\nr\n\n[ANSWER]\na\n\n[FILE: a.txt]\nCACHED');
    h.tick(250);
    expect(h.deps.emitBaseSnapshot).toHaveBeenCalledTimes(2);
  });
});

// ===== S4c: несколько вложений в ОДНОМ сообщении =====================================
describe('Step D.10: несколько вложений одного сообщения — ни одно не теряется', () => {
  test('S1: четыре файла — четыре секции в порядке вложений, а не в порядке ответов', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: '', answer: '', reasoning: '', order: 0, role: 'user' };
    const chain = [msg('m1', 'USER', [
      fileFrag('f1', '1.txt'), fileFrag('f2', '2.txt'),
      fileFrag('f3', '3.txt'), fileFrag('f4', '4.txt')
    ])];
    expect(h.Fn.enqueueChainFiles(chain, {})).toBe(4);
    expect(h.fetchCalls).toHaveLength(2);          // concurrency 2

    // ответы приходят в ОБРАТНОМ порядке: f2, f1, f4, f3
    h.fetchCalls[1].resolve(resp('B2'));
    await flush();
    h.fetchCalls[0].resolve(resp('B1'));
    await flush();
    expect(h.fetchCalls).toHaveLength(4);
    h.fetchCalls[3].resolve(resp('B4'));
    await flush();
    h.fetchCalls[2].resolve(resp('B3'));
    await flush();

    expect(h.deps.turnsMap.m1.text).toBe(
      '\n\n[FILE: 1.txt]\nB1' +
      '\n\n[FILE: 2.txt]\nB2' +
      '\n\n[FILE: 3.txt]\nB3' +
      '\n\n[FILE: 4.txt]\nB4'
    );
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')].map(function (r) { return r.fileId; })).toEqual(['f1', 'f2', 'f3', 'f4']);
  });

  test('S2: провал одного вложения оставляет метку с причиной, соседние секции целы', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m7 = { text: '', answer: '', reasoning: '', order: 0, role: 'user' };
    h.Fn.enqueueChainFiles([msg('m7', 'USER', [fileFrag('f1', 'ok.txt'), fileFrag('f2', 'bad.pdf')])], {});
    h.fetchCalls[0].resolve(resp('OK BODY'));
    await flush();
    // fix A: PDF без pdf.js-хелпера не качается вовсе, его причина — pdf-unavailable.
    expect(h.fetchCalls).toHaveLength(1);
    expect(h.deps.turnsMap.m7.text).toBe(
      '\n\n[FILE: ok.txt]\nOK BODY' +
      '\n\n[FILE: bad.pdf — текст не получен: pdf-unavailable]'
    );
  });

  test('S3: повторный ingest не дублирует секции — список файлов сообщения один', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m5 = { text: 'a', answer: 'a', reasoning: '', order: 0, role: 'user' };
    const m = msg('m5', 'USER', [fileFrag('f1', '1.txt'), fileFrag('f2', '2.txt')]);
    h.Fn.enqueueChainFiles([m], {});
    h.fetchCalls[0].resolve(resp('A'));
    h.fetchCalls[1].resolve(resp('B'));
    await flush();
    const once = h.deps.turnsMap.m5.text;

    // D.8 пересобрал turnsMap заново (SPA-навигация/дозапрос)
    h.deps.turnsMap = { m5: { text: 'a', answer: 'a', reasoning: '', order: 0, role: 'user' } };
    expect(h.Fn.applyPendingFileTexts()).toBe(1);
    expect(h.deps.turnsMap.m5.text).toBe(once);
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm5')]).toHaveLength(2);
  });
});

// ===== S4d: сброс на смену чата — кэш файлов не переезжает ==========================
describe('Step D.10: resetFiles — смена чата сбрасывает кэш вложений (фикс утечки)', () => {
  test('S1: resetFiles чистит карту, очередь, счётчик и ожидания; экспорт смотрит на новую карту', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: '', answer: '', reasoning: '', order: 0, role: 'user' };
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1', 'a.txt')])], {});
    h.fetchCalls[0].resolve(resp('BODY'));
    await flush();
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')]).toHaveLength(1);
    expect(h.Fn.resetFiles()).toBe(true);
    expect(h.Fn.fileTextsByMsg).toEqual({});
    expect(h.Fn.fileQueueStats()).toEqual({ queued: 0, active: 0, pending: 0, texts: 0, keys: [] });
    // дебаунс-эмит прежнего чата снят: после сброса база не переопубликуется
    h.tick(300);
    expect(h.deps.emitBaseSnapshot).toHaveBeenCalledTimes(0);
  });

  test('S2: запись прежнего чата не применяется в новом даже при совпадении message_id', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: 'a', answer: 'a', reasoning: '', order: 0, role: 'assistant' };
    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [fileFrag('f1', 'a.txt')])], {});
    h.fetchCalls[0].resolve(resp('OLD CHAT'));
    await flush();

    // сменили чат: ядро зовёт resetFiles ДО пересборки turnsMap нового разговора
    h.deps.currentConvId = 'convB';
    expect(h.Fn.resetFiles()).toBe(true);
    h.deps.turnsMap = { m1: { text: 'b', answer: 'b', reasoning: '', order: 0, role: 'assistant' } };

    expect(h.Fn.applyPendingFileTexts()).toBe(0);          // кэш прошлого чата не подмешивается
    expect(h.deps.turnsMap.m1.text).toBe('b');

    // новый чат качает свой файл и живёт в собственном ключе
    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [fileFrag('f1', 'a.txt')])], {});
    expect(h.fetchCalls).toHaveLength(2);                  // дедуп не переехал вместе с кэшем
    h.fetchCalls[1].resolve(resp('NEW CHAT'));
    await flush();
    expect(h.deps.turnsMap.m1.text).toBe('b\n\n[FILE: a.txt]\nNEW CHAT');
    expect(h.Fn.fileTextsByMsg[fileKey(h, 'm1')][0].text).toBe('NEW CHAT');
  });

  test('S3: fetch, начатый ДО смены чата, после resetFiles не воскрешает запись', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: '', answer: '', reasoning: '', order: 0, role: 'user' };
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1', 'a.txt')])], {});
    expect(h.fetchCalls).toHaveLength(1);                  // запрос ещё в полёте

    h.deps.currentConvId = 'convB';
    h.Fn.resetFiles();
    h.fetchCalls[0].resolve(resp('LATE BODY'));            // ответ прежнего чата
    await flush();

    expect(h.Fn.fileTextsByMsg).toEqual({});               // сброс не «воскрес»
    expect(h.Fn.fileQueueStats().active).toBe(0);
    expect(h.Fn.fileQueueStats().pending).toBe(0);
  });
});

// ===== S4b: диагностика под aiCmDebug ===============================================
describe('Step D.10: диагностика догрузки — aiCmDiagLine под гейтом aiCmDebug', () => {
  test('S1: успешная догрузка даёт enqueue/fetch-start/fetch-done/apply', async () => {
    const h = makeHarness();
    h.deps.turnsMap.m1 = { text: '', answer: '', reasoning: '', order: 0, role: 'user' };
    function tags() {
      return h.sandbox.aiCmDiagLine.mock.calls.map(function (c) { return c[0]; });
    }
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1', 'a.txt')])], {});
    expect(tags()).toContain('deepseek-files-enqueue');
    expect(tags()).toContain('deepseek-files-fetch-start');
    h.fetchCalls[0].resolve(resp('FILE BODY'));
    await flush();
    expect(tags()).toContain('deepseek-files-fetch-done');
    expect(tags()).toContain('deepseek-files-apply');
    const done = h.sandbox.aiCmDiagLine.mock.calls.filter(function (c) { return c[0] === 'deepseek-files-fetch-done'; })[0];
    expect(done[1]).toMatchObject({ fileId: 'f1', chars: 9, truncated: false, applied: 1 });
  });

  test('S2: провал запроса даёт deepseek-files-error с причиной', async () => {
    const h = makeHarness();
    h.Fn.enqueueChainFiles([msg('m1', 'USER', [fileFrag('f1')])], {});
    h.fetchCalls[0].resolve(resp('', 403, false));
    await flush();
    const err = h.sandbox.aiCmDiagLine.mock.calls.filter(function (c) { return c[0] === 'deepseek-files-error'; });
    expect(err).toHaveLength(1);
    expect(err[0][1]).toMatchObject({ fileId: 'f1', reason: 'http-403' });
  });
});

// ===== S5: протокол A-лайт (state/drain) =============================================
describe('Step D.10: A-лайт — состояние очереди и ожидание опустошения', () => {
  test('S1: пустая очередь отвечает синхронно reason=idle', () => {
    const h = makeHarness();
    h.dispatch('ai-cm-deepseek-files-drain', { requestId: 'r1' });
    const done = h.findEvents('ai-cm-deepseek-files-drain-done');
    expect(done).toHaveLength(1);
    expect(done[0].detail).toMatchObject({ requestId: 'r1', ok: true, drained: true, reason: 'idle', pending: 0 });
  });

  test('S2: ожидание будится после прихода текста и ре-эмита (reason=drained)', async () => {
    const h = makeHarness();
    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [fileFrag('f1', 'a.txt')])], {});
    h.dispatch('ai-cm-deepseek-files-drain', { requestId: 'r2', timeoutMs: 2000 });
    expect(h.findEvents('ai-cm-deepseek-files-drain-done')).toHaveLength(0);

    h.fetchCalls[0].resolve(resp('X'));
    await flush();
    expect(h.findEvents('ai-cm-deepseek-files-drain-done')).toHaveLength(0); // ждёт дебаунс-эмит
    h.tick(250);
    const done = h.findEvents('ai-cm-deepseek-files-drain-done');
    expect(done).toHaveLength(1);
    expect(done[0].detail).toMatchObject({ requestId: 'r2', ok: true, drained: true, reason: 'drained' });
  });

  test('S3: зависший файл не держит экспорт дольше 2000 мс — reason=file-queue-timeout', () => {
    const h = makeHarness();
    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [fileFrag('f1')])], {});
    h.dispatch('ai-cm-deepseek-files-drain', { requestId: 'r3' });
    h.tick(1999);
    expect(h.findEvents('ai-cm-deepseek-files-drain-done')).toHaveLength(0);
    h.tick(1);
    const done = h.findEvents('ai-cm-deepseek-files-drain-done');
    expect(done).toHaveLength(1);
    expect(done[0].detail).toMatchObject({ requestId: 'r3', ok: false, drained: false, reason: 'file-queue-timeout' });
    expect(done[0].detail.pending).toBeGreaterThan(0);
  });

  test('S4: state-request отдаёт pending/queued/active/texts (A-лайт не ждёт пустую очередь)', async () => {
    const h = makeHarness();
    h.dispatch('ai-cm-deepseek-files-state-request');
    let st = h.findEvents('ai-cm-deepseek-files-state-response');
    expect(st).toHaveLength(1);
    expect(st[0].detail).toEqual({ pending: 0, active: 0, queued: 0, texts: 0, site: 'deepseek' });

    h.Fn.enqueueChainFiles([msg('m1', 'ASSISTANT', [fileFrag('f1')])], {});
    h.dispatch('ai-cm-deepseek-files-state-request');
    st = h.findEvents('ai-cm-deepseek-files-state-response');
    expect(st[1].detail.pending).toBeGreaterThan(0);
    expect(st[1].detail.active).toBe(1);
  });
});

// ===== S6: source-пины связки =======================================================
describe('Step D.10: source-пины связки (ingest -> files -> kernel -> export)', () => {
  const ingest = DS.readSource('core/deepseek/deepseek-ingest.js');
  const kernel = DS.readSource('core/deepseek/deepseek-intercept.js');
  const bg = DS.readSource('core/background.ts');
  const baseHandler = DS.readSource('core/base-handler.ts');
  const content = DS.readSource('core/content-manual-export.ts');
  const exporter = DS.readSource('core/export-manager.ts');

  test('S1: ingest зовёт модуль в ACCEPT-ветке, но ПОСЛЕ turnsMap и ДО emitBaseSnapshot', () => {
    expect(ingest).toContain("if (typeof enqueueChainFiles === 'function') enqueueChainFiles(chain, chatModelSignals);");
    expect(ingest).toContain("if (typeof applyPendingFileTexts === 'function') applyPendingFileTexts();");
    const iCall = ingest.indexOf('enqueueChainFiles(chain, chatModelSignals)');
    const iEmit = ingest.indexOf('var em = emitBaseSnapshot(lastAccumulated, chatMode);');
    const iAccept = ingest.indexOf('turnsMap = {};');
    expect(iCall).toBeGreaterThan(iAccept);
    expect(iEmit).toBeGreaterThan(iCall);
  });

  test('S2: ядро форвардит имя-в-имя и передаёт модулю только контракт (fn/rw/ro)', () => {
    expect(kernel).toContain('function enqueueChainFiles(chain, modelSignals) { if (aiCmDeepseekFiles) return aiCmDeepseekFiles.enqueueChainFiles(chain, modelSignals); }');
    expect(kernel).toContain('function applyPendingFileTexts() { if (aiCmDeepseekFiles) return aiCmDeepseekFiles.applyPendingFileTexts(); }');
    expect(kernel).toContain('enqueueChainFiles: enqueueChainFiles,');
    expect(kernel).toContain('applyPendingFileTexts: applyPendingFileTexts,');
    expect(kernel).toContain('var aiCmDeepseekFiles = (typeof window !== \'undefined\' && window.AiCmDeepseekFiles) || null;');
  });

  test('S3: registry грузит deepseek-files между ingest и sse, id -v12', () => {
    const DR = require('../helpers/deepseek-registration.js');
    const ds = DR.descriptor();
    expect(ds).toBeTruthy();
    expect(ds.registrationId).toBe('ai-cm-deepseek-intercept-v13');
    const iIngest = ds.scripts.indexOf('core/deepseek/deepseek-ingest.js');
    const iFiles = ds.scripts.indexOf('core/deepseek/deepseek-files.js');
    const iSse = ds.scripts.indexOf('core/deepseek/deepseek-sse.js');
    expect(iIngest).toBeGreaterThanOrEqual(0);
    expect(iFiles).toBeGreaterThan(iIngest);
    expect(iSse).toBeGreaterThan(iFiles);
  });

  test('S4: экспорт спрашивает очередь A-лайт до снятия файла (оба пути)', () => {
    expect(baseHandler).toContain('function aiCmExportFilesDrainThen(convId, cb, timeoutMs)');
    expect(baseHandler).toContain('function aiCmExportFilesThenNetSync(convId, cb, netTimeoutMs)');
    expect(baseHandler).toContain("reason: 'file-queue-timeout'");
    expect(baseHandler).toContain('ai-cm-deepseek-files-state-request');
    expect(baseHandler).toContain('ai-cm-deepseek-files-drain');
    expect(content).toContain('host.filesThenNetSync(curCidExp, replyManualExport)');
    expect(exporter).toContain('aiCmExportFilesThenNetSync(cid, selfSync)');
  });

  test('S5: новый файл — UTF-8/LF, без CRLF и без хвостовых пробелов-мусора', () => {
    const raw = fs.readFileSync(path.join(ROOT, 'core', 'deepseek', 'deepseek-files.js'), 'utf8');
    expect(raw.indexOf('\r')).toBe(-1);
    expect(raw.endsWith('\n')).toBe(true);
    expect(MODULE_SRC).toContain('var FILES_CONCURRENCY = 2;');
    expect(MODULE_SRC).toContain('var FILES_TEXT_CAP = 2000000;');
    expect(MODULE_SRC).toContain('var FILES_FETCH_TIMEOUT_MS = 10000;');
    expect(MODULE_SRC).toContain('var FILES_EMIT_DEBOUNCE_MS = 250;');
    expect(MODULE_SRC).toContain('var FILES_DRAIN_TIMEOUT_MS = 2000;');
    expect(MODULE_SRC).toContain("var FILES_HOST = 'https://files.deepseeksvc.com';");
    expect(MODULE_SRC).toContain("var FILES_FILE_URL = 'https://files.deepseeksvc.com/api/file';");
    expect(MODULE_SRC).toContain("'?file_id=' + encodeURIComponent(id) + '&state=' + signed");
    expect(MODULE_SRC).toContain("url + '&ty=r'");
    expect(MODULE_SRC).toContain("FILES_API_PREFIX + '/file?'");
    expect(MODULE_SRC).not.toContain('&ty=t');
    expect(MODULE_SRC).not.toContain("'?id='");
    // префикс `/api` обязателен: `/api/file?file_id=` — единственная форма пути
    expect(MODULE_SRC).toContain('/api/file?');
    expect(MODULE_SRC).not.toContain('/api/v0/file/');
  });
});
