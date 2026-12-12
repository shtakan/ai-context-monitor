/**
 * Step E.2c-A (канал B): страж «bare console.warn» в production-исходниках.
 *
 * Контракт проекта: warn-уровень выводится ЛИБО через debugLog('warn', …) (канал A:
 * вычисленный уровень, печатается всегда), ЛИБО через aiCmDiagWarn(tag, message, detail)
 * (канал B: печатается только под гейтом aiCmDebug, но всегда пишется в ring-буфер).
 * Прямой console.warn обходит и ring, и гейт — поэтому здесь source-level пин.
 *
 * Отличия от tests/no-bare-console-error.test.js (брат-страж, структура скопирована):
 *   1. Ловится и computed-доступ: `console['warn'](` / `console["warn"](` — форма, которую
 *      страж console.error намеренно НЕ ловит (tests/no-bare-console-error.test.js:261).
 *      Лексер стирает ключ-литерал, поэтому форма ловится по виду `console[…] (`, см. WARN_PATTERNS.
 *   2. Ловится и динамический уровень `console[level]` — иначе сам логгер (utils/debug.ts:62,69)
 *      был бы невидим для стража. SW-дубля debugLog в core/background.ts больше нет:
 *      Ph2 перевёл utils/debug.ts на ESM и SW импортирует его (R1).
 *   3. utils/debug.ts не «белый список целиком», а ЯВНО сканируемый файл: его сайты внесены
 *      в allow-list поимённо (иначе «владелец console.*» оказался бы непроверяемым).
 *   4. Вместо белого списка — allow-list tests/fixtures/console-allow.json (schema
 *      ai-cm/console-allow@1) с обязательным reason у каждой записи и проверкой мёртвых записей.
 *
 * Падение (сообщение): `Found N bare console.warn calls; either migrate to aiCmDiagWarn or
 * add to tests/fixtures/console-allow.json with reason` + по одной падающей проверке на сайт.
 *
 * ДО B2c страж ОЖИДАЕМО КРАСНЫЙ: все текущие console.warn в core/ и adapters/ — ещё не
 * мигрированный канал B. Зелёным он становится после шага B2c, без правок этого файла.
 */
const fs = require('fs');
const path = require('path');

const astSites = require('../tools/ast-sites.cjs');

const ROOT = path.join(__dirname, '..');
const SCAN_DIRS = ['core', 'adapters'];
// Модуль-обёртка: в SCAN_DIRS не входит, но сканируется явно (plan §7.1а) — записи
// allow-list для utils/debug.ts должны указывать на живые сайты, а не висеть мёртвыми.
const EXTRA_SCANNED_FILES = ['utils/debug.ts'];
const ALLOW_PATH = path.join(ROOT, 'tests', 'fixtures', 'console-allow.json');
const ALLOW_SCHEMA = 'ai-cm/console-allow@2';
const HINT = 'either migrate to aiCmDiagWarn or add to tests/fixtures/console-allow.json with reason';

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

const WARN_KINDS = ['console.warn', 'console.computed'];

/** AST-сайты warn-уровня: ключ стабилен к сдвигу строк. */
function findBareConsoleWarn(src, rel) {
  return astSites.scanConsoleSites(src, rel || 'probe.js')
    .filter(function (s) { return WARN_KINDS.indexOf(s.kind) !== -1; })
    .map(function (s) {
      return { line: s.line, key: s.key, kind: s.kind, text: s.kind };
    });
}

function scanFile(absPath) {
  const rel = toRel(absPath);
  const src = fs.readFileSync(absPath, 'utf8');
  return findBareConsoleWarn(src, rel).map(h => ({ file: rel, line: h.line, key: h.key, kind: h.kind, text: h.text }));
}

function scanTree() {
  const found = [];
  for (const d of SCAN_DIRS) {
    const abs = path.join(ROOT, d);
    if (!fs.existsSync(abs)) continue;
    for (const f of listJsFiles(abs)) found.push(...scanFile(f));
  }
  for (const rel of EXTRA_SCANNED_FILES) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) found.push(...scanFile(abs));
  }
  return found;
}

function loadAllow() {
  return JSON.parse(fs.readFileSync(ALLOW_PATH, 'utf8'));
}

/** Разворачивает groups[] в Map('file#key' → reason); отдельно копит дефекты схемы. */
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

/** Финальный прогон стража по реальному дереву. */
function runGate() {
  const { declared, problems } = expandAllow(loadAllow());
  const found = scanTree();
  const violations = found.filter(f => !declared.has(f.file + '#' + f.key));
  const dead = [...declared.keys()].filter(k => !found.some(f => f.file + '#' + f.key === k));
  return { found, declared, violations, dead, problems };
}

describe('Step E.2c-A: страж bare console.warn — allow-list', () => {
  test('схема ai-cm/console-allow@2 корректна, у каждой группы непустой reason', () => {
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
      "// console.warn('в комментарии');",
      '/* console.warn( */',
      "const s = \"console.warn('в строке')\";",
      'const t = \'console.warn(\';',
      'const u = `console.warn(`;',
      'const re = /console\\.warn\\(/;',
      'const v = "console[level]";'
    ].join('\n');
    expect(findBareConsoleWarn(src)).toHaveLength(0);
  });

  test('AST видит вызов внутри интерполяции шаблона', () => {
    const src = 'const x = `a${console.warn(\'boom\')}b`;';
    expect(findBareConsoleWarn(src)).toHaveLength(1);
  });

  test('detector: computed-форма console["warn"]( ловится (в отличие от стража console.error)', () => {
    // AST видит computed-доступ с любым строковым ключом.
    expect(findBareConsoleWarn('console["warn"]();')).toHaveLength(1);
    expect(findBareConsoleWarn("console['warn']();")).toHaveLength(1);
    expect(findBareConsoleWarn('console[ "warn" ](a, b);')).toHaveLength(1);
    expect(findBareConsoleWarn("obj.console['warn']();")).toHaveLength(0);
  });

  test('detector: динамический уровень console[level] ловится, obj.console.* — нет', () => {
    expect(findBareConsoleWarn('(console[level] || console.log).apply(console, args);')).toHaveLength(1);
    expect(findBareConsoleWarn("obj.console.warn('x');")).toHaveLength(0);
    expect(findBareConsoleWarn('foo_console[level];')).toHaveLength(0);
    expect(findBareConsoleWarn('console.warn;')).toHaveLength(0);
  });

  test('detector: bare console.warn( сообщает файл:строку', () => {
    const src = ['function f() {', "  console.warn('boom');", '}'].join('\n');
    const hits = findBareConsoleWarn(src);
    expect(hits).toHaveLength(1);
    expect(hits[0].line).toBe(2);
  });

  test('AST-ключ не зависит от сдвига строк', () => {
    const src = "function a() { console.warn('x'); }";
    const before = findBareConsoleWarn(src, 'probe.js').map(h => h.key);
    const shifted = findBareConsoleWarn('\n\n' + src, 'probe.js').map(h => h.key);
    expect(shifted).toEqual(before);
  });

  test('реальный логгер (utils/debug.ts) сканируется и покрыт allow-list, а не пропущен', () => {
    expect(EXTRA_SCANNED_FILES).toContain('utils/debug.ts');
    const loggerHits = scanFile(path.join(ROOT, 'utils', 'debug.ts'));
    expect(loggerHits.length).toBeGreaterThan(0);
    const { declared } = expandAllow(loadAllow());
    for (const h of loggerHits) expect(declared.has(h.file + '#' + h.key)).toBe(true);
  });
});

describe('A5 (до B2c): каждый bare console.warn вне allow-list — отдельное падение', () => {
  const { violations } = runGate();
  const total = violations.length;
  if (!total) {
    test('вне allow-list нет ни одного bare console.warn: канал B мигрирован', () => {
      expect(violations).toEqual([]);
    });
  }
  violations.forEach(v => {
    test(`bare console.warn: ${v.file}:${v.line}`, () => {
      throw new Error('Found ' + total + ' bare console.warn calls; ' + HINT + ' → ' + v.file + ':' + v.line);
    });
  });
});
