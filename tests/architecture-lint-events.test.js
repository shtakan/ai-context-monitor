/**
 * P2-3: правило architecture-lint `events-catalog`.
 *
 * Литерал `ai-cm-*` в call-позиции события обязан быть значением
 * `AI_CM_EVENTS` из utils/events.ts. Правило гоняется по временному дереву
 * (--root), поэтому проверки герметичны и не зависят от реального кода.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const LINT = path.join(__dirname, '..', 'tools', 'architecture-lint.mjs');

function writeTree(root, files) {
  for (const rel of Object.keys(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel], 'utf8');
  }
}

function lintJson(root) {
  const res = spawnSync(process.execPath, [LINT, '--json', '--root', root], { encoding: 'utf8' });
  return { res: res, report: JSON.parse(res.stdout) };
}

function violationsOf(report, rule) {
  return report.violations.filter(function (v) { return v.rule === rule; });
}

/** Минимальный каталог фикстуры: проверяем и приоритет --root, и `as const`. */
const FIXTURE_EVENTS =
  'export const AI_CM_EVENTS = {\n' +
  "  fixtureOnly: 'ai-cm-fixture-only',\n" +
  "  shared: 'ai-cm-full-history'\n" +
  '} as const;\n';

describe('P2-3: architecture-lint events-catalog', function () {
  let tmp;

  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cm-arch-events-'));
  });

  afterEach(function () {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('известное имя из каталога --root не нарушает правило', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts':
        "var baseSeen = false;\nbaseSeen = true;\n" +
        "window.addEventListener('ai-cm-fixture-only', function () {});\n" +
        "window.dispatchEvent(new CustomEvent('ai-cm-full-history'));\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(0);
    expect(violationsOf(out.report, 'events-catalog')).toEqual([]);
  });

  test('опечатка в имени события — нарушение с файлом и строкой', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts':
        "var baseSeen = false;\nbaseSeen = true;\n" +
        "window.addEventListener('ai-cm-full-histor', function () {});\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    const found = violationsOf(out.report, 'events-catalog');
    expect(found).toHaveLength(1);
    expect(found[0].file).toBe('core/content.ts');
    expect(found[0].line).toBe(3);
    expect(found[0].message).toContain("'ai-cm-full-histor'");
  });

  test('emit(...) проверяется так же, как addEventListener/dispatchEvent', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/pdf-bytes.ts':
        "function emit(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail: detail })); }\n" +
        "emit('ai-cm-pdf-typo', {});\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    const found = violationsOf(out.report, 'events-catalog');
    expect(found).toHaveLength(1);
    expect(found[0].snippet).toContain("emit('ai-cm-pdf-typo'");
  });

  test('ai-cm-* вне call-позиции события не проверяется (ключи хранилища, id)', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts':
        "var baseSeen = false;\nbaseSeen = true;\n" +
        "sessionStorage.getItem('ai-cm-debug-logs');\n" +
        "var id = 'ai-cm-gemini-intercept-v19';\n" +
        "window.dispatchEvent(new Event('ai-cm-not-an-event'));\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(0);
    expect(violationsOf(out.report, 'events-catalog')).toEqual([]);
  });

  test('имя из реального каталога не проходит, если --root задаёт свой каталог без него', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts':
        "var baseSeen = false;\nbaseSeen = true;\n" +
        "window.dispatchEvent(new CustomEvent('ai-cm-model-slug'));\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    expect(violationsOf(out.report, 'events-catalog')).toHaveLength(1);
  });

  test('файл с import AI_CM_EVENTS обязан использовать константы, а не литералы', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts':
        "var baseSeen = false;\nbaseSeen = true;\n" +
        "import { AI_CM_EVENTS } from '../utils/events.ts';\n" +
        "window.dispatchEvent(new CustomEvent('ai-cm-full-history'));\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(1);
    const found = violationsOf(out.report, 'events-catalog');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('AI_CM_EVENTS.shared');
  });

  test('файл с import AI_CM_EVENTS и константой — чисто', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts':
        "var baseSeen = false;\nbaseSeen = true;\n" +
        "import { AI_CM_EVENTS } from '../utils/events.ts';\n" +
        "window.dispatchEvent(new CustomEvent(AI_CM_EVENTS.fullHistory));\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(0);
    expect(violationsOf(out.report, 'events-catalog')).toEqual([]);
  });

  test('файл без import каталога: литерал из каталога разрешён (classic/адаптеры)', function () {
    writeTree(tmp, {
      'utils/events.ts': FIXTURE_EVENTS,
      'core/content.ts': 'var baseSeen = false;\nbaseSeen = true;\n',
      'adapters/stub.ts':
        "window.addEventListener('ai-cm-full-history', function () {});\n"
    });

    const out = lintJson(tmp);
    expect(out.res.status).toBe(0);
    expect(violationsOf(out.report, 'events-catalog')).toEqual([]);
  });
});
