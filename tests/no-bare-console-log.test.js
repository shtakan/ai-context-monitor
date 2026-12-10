/**
 * Страж «bare console.log» для ISOLATED/SW-исходников.
 *
 * Контракт проекта (utils/debug.ts): вне MAIN-мира обычная диагностика идёт через
 * debugLog('log', …) — печать под флагом «Подробные логи», всегда пишется ring-буфер;
 * warn/error — всегда. Прямой console.log обходит и гейт, и ring, поэтому здесь
 * source-level пин, брат tests/no-bare-console-warn.test.js.
 *
 * Сканируются ЛЕКСЕРОМ production-исходники: core/, adapters/, options/, print/, utils/.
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

const ROOT = path.join(__dirname, '..');
const SCAN_DIRS = ['core', 'adapters', 'options', 'print', 'utils'];
const EXTRA_SCANNED_FILES = ['utils/debug.ts'];
const ALLOW_PATH = path.join(ROOT, 'tests', 'fixtures', 'console-log-allow.json');
const ALLOW_SCHEMA = 'ai-cm/console-log-allow@1';
const HINT = 'either migrate to debugLog(\'log\', …) or add to tests/fixtures/console-log-allow.json with reason';

function toRel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

/** MAIN-мир: js[] из core/background.ts (источник истины регистрации). */
function mainWorldFiles() {
  const source = fs.readFileSync(path.join(ROOT, 'core', 'background.ts'), 'utf8');
  const out = new Set();
  const lists = source.matchAll(/js:\s*\[([\s\S]*?)\]/g);
  for (const list of lists) {
    for (const item of list[1].matchAll(/'([^']+\.js)'/g)) {
      const rel = item[1];
      const ts = rel.replace(/\.js$/, '.ts');
      out.add(fs.existsSync(path.join(ROOT, ts)) ? ts : rel);
    }
  }
  return out;
}

const MAIN_WORLD = mainWorldFiles();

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

// Символ, после которого `/` — начало регулярки, а не деление.
function regexAllowed(prevSig) {
  if (!prevSig) return true;
  return '(,=:[!&|?{};+-*%~^<>'.indexOf(prevSig) !== -1;
}

/**
 * Лексер: возвращает копию исходника той же длины, где все комментарии и строковые
 * литералы заменены пробелами (переводы строк сохранены — нумерация строк не сдвигается).
 * Интерполяции шаблонов (`${...}`) остаются кодом и лексируются дальше.
 */
function maskNonCode(src) {
  const out = src.split('');
  const n = src.length;

  function blank(from, to) {
    for (let k = from; k < to && k < n; k++) {
      if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
    }
  }

  function scanTemplate(from) {
    let j = from;
    while (j < n) {
      const d = src[j];
      if (d === '\\') { j += 2; continue; }
      if (d === '`') return { end: j + 1, substStart: -1 };
      if (d === '$' && src[j + 1] === '{') return { end: -1, substStart: j + 2 };
      j++;
    }
    return { end: n, substStart: -1 };
  }

  const braceStack = [];
  let i = 0;
  let prevSig = '';

  while (i < n) {
    const c = src[i];

    if (c === '/' && src[i + 1] === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }

    if (c === '/' && src[i + 1] === '*') {
      let j = i + 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j = Math.min(n, j + 2);
      blank(i, j);
      i = j;
      continue;
    }

    if (c === '/' && regexAllowed(prevSig)) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '\n') break;
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) { closed = true; break; }
        j++;
      }
      if (closed) {
        j++;
        while (j < n && /[a-z]/i.test(src[j])) j++;
        blank(i, j);
        i = j;
        prevSig = ')';
        continue;
      }
    }

    if (c === "'" || c === '"') {
      const quote = c;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === quote) { j++; break; }
        if (src[j] === '\n') break;
        j++;
      }
      blank(i, j);
      i = j;
      prevSig = quote;
      continue;
    }

    if (c === '`') {
      const r = scanTemplate(i + 1);
      if (r.substStart > 0) {
        blank(i, r.substStart);
        braceStack.push(0);
        i = r.substStart;
        prevSig = '{';
        continue;
      }
      blank(i, r.end);
      i = r.end;
      prevSig = '`';
      continue;
    }

    if (c === '}' && braceStack.length) {
      const top = braceStack.length - 1;
      if (braceStack[top] === 0) {
        braceStack.pop();
        const r = scanTemplate(i + 1);
        if (r.substStart > 0) {
          blank(i, r.substStart);
          braceStack.push(0);
          i = r.substStart;
          prevSig = '{';
          continue;
        }
        blank(i, r.end);
        i = r.end;
        prevSig = '`';
        continue;
      }
      braceStack[top]--;
    } else if (c === '{' && braceStack.length) {
      braceStack[braceStack.length - 1]++;
    }

    if (!/\s/.test(c)) prevSig = c;
    i++;
  }

  return out.join('');
}

// Формы, которые страж обязан видеть:
//   1) bare `console.log(` / `console.info(` / `console.debug(`;
//   2) computed `console['log'](` — лексер стирает ключ-литерал, ловится форма
//      `console[<литерал>](`; obj.console.* — не bare-вызов;
//   3) динамический уровень `console[level]` — единственный легальный носитель,
//      debugLog в utils/debug.ts (allow-list), но сама форма должна быть видна.
const LOG_PATTERNS = [
  /console\s*\.\s*(?:log|info|debug)\s*\(/g,
  /console\s*\[\s*\]\s*\(/g,
  /console\s*\[\s*[A-Za-z_$][\w$]*\s*\]/g
];

function findBareConsoleLog(masked) {
  const byLine = new Map();
  for (const re of LOG_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(masked)) !== null) {
      const before = m.index > 0 ? masked[m.index - 1] : '';
      if (/[\w$.]/.test(before)) continue;
      const line = masked.slice(0, m.index).split('\n').length;
      if (!byLine.has(line)) byLine.set(line, m[0]);
    }
  }
  return [...byLine.entries()].map(([line, text]) => ({ line, text })).sort((a, b) => a.line - b.line);
}

function scanFile(absPath) {
  const rel = toRel(absPath);
  const src = fs.readFileSync(absPath, 'utf8');
  return findBareConsoleLog(maskNonCode(src)).map(h => ({ file: rel, line: h.line, text: h.text }));
}

function scanTree() {
  const found = [];
  for (const d of SCAN_DIRS) {
    const abs = path.join(ROOT, d);
    if (!fs.existsSync(abs)) continue;
    for (const f of listJsFiles(abs)) {
      if (MAIN_WORLD.has(toRel(f))) continue;
      found.push(...scanFile(f));
    }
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
    if (!Array.isArray(g.lines) || g.lines.length === 0) { problems.push(at + ' (' + g.file + '): пустой lines'); return; }
    for (const ln of g.lines) {
      if (typeof ln !== 'number' || !isFinite(ln) || ln < 1) { problems.push(at + ' (' + g.file + '): некорректная строка ' + ln); continue; }
      const key = g.file + ':' + ln;
      if (declared.has(key)) problems.push(key + ': дубликат записи');
      else declared.set(key, g.reason);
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
  const violations = found.filter(f => !declared.has(f.file + ':' + f.line));
  const dead = [...declared.keys()].filter(k => !found.some(f => f.file + ':' + f.line === k));
  return { found, declared, violations, dead, problems };
}

describe('console-hygiene: страж bare console.log — allow-list', () => {
  test('схема ai-cm/console-log-allow@1 корректна, у каждой группы непустой reason', () => {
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

  test('лексер не считает комментарии, строковые литералы и регулярки', () => {
    const src = [
      "// console.log('в комментарии');",
      '/* console.info( */',
      "const s = \"console.log('в строке')\";",
      "const t = 'console.debug(';",
      'const u = `console.log(`;',
      'const re = /console\\.log\\(/;',
      'const v = "console[level]";'
    ].join('\n');
    expect(findBareConsoleLog(maskNonCode(src))).toHaveLength(0);
  });

  test('лексер видит вызов внутри интерполяции шаблона', () => {
    const src = 'const x = `a${console.log(\'boom\')}b`;';
    expect(findBareConsoleLog(maskNonCode(src))).toHaveLength(1);
  });

  test('detector: computed-форма console["log"]( ловится, obj.console.* — нет', () => {
    expect(findBareConsoleLog(maskNonCode('console["log"]();'))).toHaveLength(1);
    expect(findBareConsoleLog(maskNonCode("console['info']();"))).toHaveLength(1);
    expect(findBareConsoleLog(maskNonCode("obj.console['log']();"))).toHaveLength(0);
    expect(findBareConsoleLog(maskNonCode("console.log('x');"))).toHaveLength(1);
    expect(findBareConsoleLog(maskNonCode("console.warn('x');"))).toHaveLength(0);
    expect(findBareConsoleLog(maskNonCode('console.log;'))).toHaveLength(0);
  });

  test('detector: динамический уровень console[level] ловится (владелец console.* проверяем)', () => {
    expect(findBareConsoleLog(maskNonCode('(console[level] || console.log).apply(console, args);'))).toHaveLength(1);
    expect(findBareConsoleLog(maskNonCode('foo_console[level];'))).toHaveLength(0);
  });

  test('MAIN-мир исключён из скана по js[] из background.ts', () => {
    expect(MAIN_WORLD.size).toBeGreaterThan(30);
    expect(MAIN_WORLD.has('core/qwen-intercept.ts')).toBe(true);
    expect(MAIN_WORLD.has('core/page-intercept.ts')).toBe(true);
  });

  test('реальный логгер (utils/debug.ts) сканируется и покрыт allow-list, а не пропущен', () => {
    expect(EXTRA_SCANNED_FILES).toContain('utils/debug.ts');
    const loggerHits = scanFile(path.join(ROOT, 'utils', 'debug.ts'));
    expect(loggerHits.length).toBeGreaterThan(0);
    const { declared } = expandAllow(loadAllow());
    for (const h of loggerHits) expect(declared.has(h.file + ':' + h.line)).toBe(true);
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
