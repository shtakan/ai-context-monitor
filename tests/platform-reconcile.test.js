/**
 * Architecture hardening, шаг 2: идемпотентная сверка регистраций платформ.
 *
 * Тест проверяет чистую политику core/platforms/reconcile.ts: никакого chrome,
 * только descriptor + существующие регистрации → план register/unregister.
 */

'use strict';

const {
  applyPlatformReconcile,
  planPlatformReconcile,
  sameRegistration,
} = require('../core/platforms/reconcile.ts');

const REG_ID = 'ai-cm-qwen-intercept-v5';
const JS = [
  'utils/debug.js',
  'core/qwen/pagination.js',
  'core/qwen/files.js',
  'core/qwen/intercept.js',
];

function makeRuntime(overrides) {
  const o = overrides || {};
  const registration = Object.assign({
    id: REG_ID,
    matches: ['https://chat.qwen.ai/*'],
    js: JS.slice(),
    runAt: 'document_start',
    world: 'MAIN',
    allFrames: false,
  }, o.registration || {});
  return {
    descriptor: Object.assign({
      id: 'qwen',
      label: 'Qwen',
      adapter: 'qwen-adapter',
      matches: ['https://chat.qwen.ai/*'],
      registrationId: registration.id,
      unregisterIds: [
        'ai-cm-qwen-intercept',
        'ai-cm-qwen-intercept-v2',
        'ai-cm-qwen-intercept-v3',
        'ai-cm-qwen-intercept-v4',
      ],
      scripts: registration.js.slice(),
      entry: 'core/qwen/intercept.ts',
      runAt: registration.runAt,
      world: registration.world,
      allFrames: registration.allFrames,
    }, o.descriptor || {}),
    registration,
  };
}

function makeExisting(overrides) {
  return Object.assign({
    id: REG_ID,
    matches: ['https://chat.qwen.ai/*'],
    js: JS.slice(),
    runAt: 'document_start',
    world: 'MAIN',
    allFrames: false,
  }, overrides || {});
}

describe('platform reconcile: сравнение регистрации', () => {
  test('идентичная регистрация совпадает', () => {
    expect(sameRegistration(makeExisting(), makeRuntime().registration)).toBe(true);
  });

  test('изменение js[] ломает совпадение', () => {
    const existing = makeExisting({ js: JS.slice(0, 3) });
    expect(sameRegistration(existing, makeRuntime().registration)).toBe(false);
  });
});

describe('platform reconcile: план', () => {
  test('всё совпадает — ok, ничего не трогаем', () => {
    const plan = planPlatformReconcile(makeRuntime(), { [REG_ID]: makeExisting() });
    expect(plan).toEqual({ action: 'ok', register: false, unregister: [] });
  });

  test('js[] изменился — updated: снять свой id и зарегистрировать заново', () => {
    const existing = makeExisting({ js: JS.slice(0, 3) });
    const plan = planPlatformReconcile(makeRuntime(), { [REG_ID]: existing });
    expect(plan.action).toBe('updated');
    expect(plan.register).toBe(true);
    expect(plan.unregister).toEqual([REG_ID]);
  });

  test.each([
    ['matches', { matches: ['https://chat.qwen.ai/other*'] }],
    ['runAt', { runAt: 'document_idle' }],
    ['world', { world: 'ISOLATED' }],
    ['allFrames', { allFrames: true }],
  ])('изменение %s — updated', (_field, override) => {
    const plan = planPlatformReconcile(makeRuntime(), { [REG_ID]: makeExisting(override) });
    expect(plan.action).toBe('updated');
    expect(plan.register).toBe(true);
    expect(plan.unregister).toEqual([REG_ID]);
  });

  test('новый id отсутствует — created, старые id снимаются', () => {
    const existingById = {
      'ai-cm-qwen-intercept': makeExisting({ id: 'ai-cm-qwen-intercept' }),
      'ai-cm-qwen-intercept-v4': makeExisting({ id: 'ai-cm-qwen-intercept-v4' }),
    };
    const plan = planPlatformReconcile(makeRuntime(), existingById);
    expect(plan.action).toBe('created');
    expect(plan.register).toBe(true);
    expect(plan.unregister.sort()).toEqual([
      'ai-cm-qwen-intercept',
      'ai-cm-qwen-intercept-v4',
    ]);
  });

  test('id совпадает, но старый versioned-id остался — cleaned', () => {
    const existingById = {
      [REG_ID]: makeExisting(),
      'ai-cm-qwen-intercept-v4': makeExisting({ id: 'ai-cm-qwen-intercept-v4' }),
    };
    const plan = planPlatformReconcile(makeRuntime(), existingById);
    expect(plan.action).toBe('cleaned');
    expect(plan.register).toBe(false);
    expect(plan.unregister).toEqual(['ai-cm-qwen-intercept-v4']);
  });

  test('старый id не перечислен в unregisterIds — всё равно снимается', () => {
    const runtime = makeRuntime({ descriptor: { unregisterIds: [] } });
    const existingById = {
      [REG_ID]: makeExisting(),
      'ai-cm-qwen-intercept-v3': makeExisting({ id: 'ai-cm-qwen-intercept-v3' }),
    };
    const plan = planPlatformReconcile(runtime, existingById);
    expect(plan.action).toBe('cleaned');
    expect(plan.unregister).toEqual(['ai-cm-qwen-intercept-v3']);
  });

  test('чужие id и похожие суффиксы не снимаются', () => {
    const existingById = {
      [REG_ID]: makeExisting(),
      'ai-cm-page-intercept': makeExisting({ id: 'ai-cm-page-intercept' }),
      'ai-cm-pdf-bytes-v1': makeExisting({ id: 'ai-cm-pdf-bytes-v1' }),
      'ai-cm-qwen-intercept-v5-backup': makeExisting({ id: 'ai-cm-qwen-intercept-v5-backup' }),
    };
    const plan = planPlatformReconcile(makeRuntime(), existingById);
    expect(plan.action).toBe('ok');
    expect(plan.unregister).toEqual([]);
  });

  test('одновременно изменился js[] и остался старый id — снимаются оба', () => {
    const existingById = {
      [REG_ID]: makeExisting({ js: JS.slice(0, 2) }),
      'ai-cm-qwen-intercept-v4': makeExisting({ id: 'ai-cm-qwen-intercept-v4' }),
    };
    const plan = planPlatformReconcile(makeRuntime(), existingById);
    expect(plan.action).toBe('updated');
    expect(plan.register).toBe(true);
    expect(plan.unregister.sort()).toEqual([
      'ai-cm-qwen-intercept-v4',
      REG_ID,
    ]);
  });
});

describe('platform reconcile: применение плана', () => {
  function makeIo() {
    const calls = [];
    return {
      calls,
      unregister: function (ids) { calls.push(['unregister', ids]); },
      register: function (id, registration) { calls.push(['register', id, registration.js.slice()]); },
    };
  }

  test('ok — ни одного вызова', async () => {
    const io = makeIo();
    await applyPlatformReconcile(makeRuntime(), { [REG_ID]: makeExisting() }, io);
    expect(io.calls).toEqual([]);
  });

  test('updated — сначала unregister своего id, затем register', async () => {
    const io = makeIo();
    const plan = await applyPlatformReconcile(
      makeRuntime(),
      { [REG_ID]: makeExisting({ js: JS.slice(0, 2) }) },
      io
    );
    expect(plan.action).toBe('updated');
    expect(io.calls).toEqual([
      ['unregister', [REG_ID]],
      ['register', REG_ID, JS],
    ]);
  });

  test('created — старые id снимаются до регистрации', async () => {
    const io = makeIo();
    const existingById = {
      'ai-cm-qwen-intercept-v4': makeExisting({ id: 'ai-cm-qwen-intercept-v4' }),
    };
    const plan = await applyPlatformReconcile(makeRuntime(), existingById, io);
    expect(plan.action).toBe('created');
    expect(io.calls).toEqual([
      ['unregister', ['ai-cm-qwen-intercept-v4']],
      ['register', REG_ID, JS],
    ]);
  });

  test('cleaned — только unregister старых id, без register', async () => {
    const io = makeIo();
    const existingById = {
      [REG_ID]: makeExisting(),
      'ai-cm-qwen-intercept-v4': makeExisting({ id: 'ai-cm-qwen-intercept-v4' }),
    };
    const plan = await applyPlatformReconcile(makeRuntime(), existingById, io);
    expect(plan.action).toBe('cleaned');
    expect(io.calls).toEqual([['unregister', ['ai-cm-qwen-intercept-v4']]]);
  });
});
