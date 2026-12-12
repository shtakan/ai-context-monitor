/**
 * Страж «bare console.log» для ISOLATED/SW-исходников.
 *
 * Контракт проекта (utils/debug.ts): вне MAIN-мира обычная диагностика идёт через
 * debugLog('log', …) — печать под флагом «Подробные логи», всегда пишется ring-буфер;
 * warn/error — всегда. Прямой console.log обходит и гейт, и ring, поэтому здесь
 * source-level пин, брат tests/no-bare-console-warn.test.js.
 *
 * Сканируются AST (tools/ast-sites.cjs) production-исходники: core/, adapters/,
 * options/, print/, utils/. Ключ сайта не зависит от номера строки.
 * Исключения:
 *   - MAIN-мир (js[] из core/background.ts): там свой гейт/world и отдельный батч;
 *   - parser/ — PDF-хосты и offscreen-документ без debugLog (проверяются своими пинами);
 *   - utils/debug.ts сканируется ЯВНО (владелец console.* должен быть проверяемым).
 *
 * Легальные исключения — tests/fixtures/console-log-allow.json (schema
 * ai-cm/console-log-allow@1) с обязательным reason у каждой записи и проверкой
 * мёртвых записей. Всё остальное обязано идти через debugLog('log', …).
 */
const fs = require('fs');
const path = require('path');

const astSites = require('../tools/ast-sites.cjs');

const ROOT = path.join(__dirname, '..');
const SCAN_DIRS = ['core', 'adapters', 'options', 'print', 'utils'];
// Модуль-обёртка: владелец console.* сканируется явно (иначе в обходе каталога
// он попал бы в скан дважды — отдельно и в составе utils/).
const LOGGER_FILE = 'utils/debug.ts';
const ALLOW_PATH = path.join(ROOT, 'tests', 'fixtures', 'console-log-allow.json');
const ALLOW_SCHEMA = 'ai-cm/console-log-allow@2';
const HINT = 'either migrate to debugLog(\'log\', …)/aiCmPageLog(…) or add to tests/fixtures/console-log-allow.json with reason';

function toRel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      out.push(...listJsFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.ts'))) {
      out.push(full);
    }
  }
  return out;
}

const LOG_KINDS = ['console.log', 'console.info', 'console.debug', 'console.computed'];

/** AST-сайты log-уровня: ключ стабилен к сдвигу строк. */
function findBareConsoleLog(src, rel) {
  return astSites.scanConsoleSites(src, rel || 'probe.js')
    .filter(function (s) { return LOG_KINDS.indexOf(s.kind) !== -1; })
    .map(function (s) {
      return { line: s.line, key: s.key, kind: s.kind, text: s.kind };
    });
}

function scanFile(absPath) {
  const rel = toRel(absPath);
  const src = fs.readFileSync(absPath, 'utf8');
  return findBareConsoleLog(src, rel).map(h => ({ file: rel, line: h.line, key: h.key, kind: h.kind, text: h.text }));
}

function scanTree() {
  const found = [];
  for (const d of SCAN_DIRS) {
    const abs = path.join(ROOT, d);
    if (!fs.existsSync(abs)) continue;
    for (const f of listJsFiles(abs)) {
      if (toRel(f) === LOGGER_FILE) continue;
      found.push(...scanFile(f));
    }
  }
  const loggerAbs = path.join(ROOT, LOGGER_FILE);
  if (fs.existsSync(loggerAbs)) found.push(...scanFile(loggerAbs));
  return found;
}

function loadAllow() {
  return JSON.parse(fs.readFileSync(ALLOW_PATH, 'utf8'));
}

function expandAllow(doc) {
  const declared = new Map();
  const problems = [];
  if (!doc || typeof doc !== 'object') return { declared, problems: ['allow-list: не объект'] };
  if (doc.schema !== ALLOW_SCHEMA) problems.push('allow-list.schema != ' + ALLOW_SCHEMA);
  if (!Array.isArray(doc.groups)) return { declared, problems: problems.concat(['allow-list.groups: не массив']) };
  doc.groups.forEach((g, i) => {
    const at = 'groups[' + i + ']';
    if (!g || typeof g !== 'object') { problems.push(at + ': не объект'); return; }
    if (typeof g.file !== 'string' || !g.file.trim()) problems.push(at + ': пустой file');
    if (typeof g.reason !== 'string' || !g.reason.trim()) problems.push(at + ' (' + g.file + '): пустой reason');
    if (!Array.isArray(g.keys) || g.keys.length === 0) { problems.push(at + ' (' + g.file + '): пустой keys'); return; }
    for (const key of g.keys) {
      if (typeof key !== 'string' || key.indexOf('#') === -1) { problems.push(at + ' (' + g.file + '): некорректный ключ ' + key); continue; }
      const full = g.file + '#' + key;
      if (declared.has(full)) problems.push(full + ': дубликат записи');
      else declared.set(full, g.reason);
    }
  });
  if (typeof doc.totalEntries === 'number' && doc.totalEntries !== declared.size) {
    problems.push('totalEntries=' + doc.totalEntries + ' != развёрнутых записей ' + declared.size);
  }
  return { declared, problems };
}

function runGate() {
  const { declared, problems } = expandAllow(loadAllow());
  const found = scanTree();
  const violations = found.filter(f => !declared.has(f.file + '#' + f.key));
  const dead = [...declared.keys()].filter(k => !found.some(f => f.file + '#' + f.key === k));
  return { found, declared, violations, dead, problems };
}

describe('console-hygiene: страж bare console.log — allow-list', () => {
  test('схема ai-cm/console-log-allow@2 корректна, у каждой группы непустой reason', () => {
    const { declared, problems } = expandAllow(loadAllow());
    expect(problems).toEqual([]);
    expect(declared.size).toBeGreaterThan(0);
    expect(declared.size).toBe(loadAllow().totalEntries);
    for (const g of loadAllow().groups) expect(g.reason.trim().length).toBeGreaterThan(0);
  });

  test('allow-list не содержит мёртвых записей (каждая указывает на реальный сайт)', () => {
    const { dead } = runGate();
    expect(dead).toEqual([]);
  });

  test('AST не считает комментарии, строковые литералы и регулярки', () => {
    const src = [
      "// console.log('в комментарии');",
      '/* console.info( */',
      "const s = \"console.log('в строке')\";",
      "const t = 'console.debug(';",
      'const u = `console.log(`;',
      'const re = /console\\.log\\(/;',
      'const v = "console[level]";'
    ].join('\n');
    expect(findBareConsoleLog(src)).toHaveLength(0);
  });

  test('AST видит вызов внутри интерполяции шаблона', () => {
    const src = 'const x = `a${console.log(\'boom\')}b`;';
    expect(findBareConsoleLog(src)).toHaveLength(1);
  });

  test('detector: computed-форма console["log"]( ловится, obj.console.* — нет', () => {
    expect(findBareConsoleLog('console["log"]();')).toHaveLength(1);
    expect(findBareConsoleLog("console['info']();")).toHaveLength(1);
    expect(findBareConsoleLog("obj.console['log']();")).toHaveLength(0);
    expect(findBareConsoleLog("console.log('x');")).toHaveLength(1);
    expect(findBareConsoleLog("console.warn('x');")).toHaveLength(0);
    expect(findBareConsoleLog('console.log;')).toHaveLength(0);
  });

  test('detector: динамический уровень console[level] ловится (владелец console.* проверяем)', () => {
    expect(findBareConsoleLog('(console[level] || console.log).apply(console, args);')).toHaveLength(1);
    expect(findBareConsoleLog('foo_console[level];')).toHaveLength(0);
  });

  test('MAIN-мир тоже сканируется: перехватчики входят в охват стража', () => {
    const files = new Set(scanTree().map(h => h.file));
    expect(files.has('core/qwen/intercept.ts')).toBe(true);
    expect(files.has('core/deepseek/deepseek-diag.js')).toBe(true);
  });

  test('AST-ключ не зависит от сдвига строк', () => {
    const src = "function a() { console.log('x'); }";
    const before = findBareConsoleLog(src, 'probe.js').map(h => h.key);
    const shifted = findBareConsoleLog('\n\n' + src, 'probe.js').map(h => h.key);
    expect(shifted).toEqual(before);
  });

  test('реальный логгер (utils/debug.ts) сканируется и покрыт allow-list, а не пропущен', () => {
    expect(LOGGER_FILE).toBe('utils/debug.ts');
    const loggerHits = scanFile(path.join(ROOT, 'utils', 'debug.ts'));
    expect(loggerHits.length).toBeGreaterThan(0);
    const { declared } = expandAllow(loadAllow());
    for (const h of loggerHits) expect(declared.has(h.file + '#' + h.key)).toBe(true);
  });
});

describe('каждый bare console.log вне allow-list — отдельное падение', () => {
  const { violations } = runGate();
  const total = violations.length;
  if (!total) {
    test('вне allow-list нет ни одного bare console.log: ISOLATED/SW мигрирован', () => {
      expect(violations).toEqual([]);
    });
  }
  violations.forEach(v => {
    test(`bare console.log: ${v.file}:${v.line}`, () => {
      throw new Error('Found ' + total + ' bare console.log calls; ' + HINT + ' → ' + v.file + ':' + v.line);
    });
  });
});
