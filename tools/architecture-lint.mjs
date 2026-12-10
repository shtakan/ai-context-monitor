#!/usr/bin/env node
/**
 * tools/architecture-lint.mjs — структурный (AST) линтер архитектурных границ.
 *
 * Решение и правила: docs/decisions/architecture-lint.md (ADR-002).
 * Парсер — Babel (@babel/parser, typescript-плагин): TypeScript 7 больше не
 * поставляет compiler API, а Babel уже есть в тестовом дереве Jest.
 *
 * Почему AST, а не строки: line-based пины (catch-whitelist, счётчики
 * `baseSeen = true;`) ломаются от любой вставки выше и требуют ручного
 * пересчёта. AST-узел переживает сдвиг строк; проверка привязана к факту
 * (пустой catch, chrome.* в MAIN, import() в рантайме), а не к номеру.
 *
 * Запуск:
 *   node tools/architecture-lint.mjs
 *   node tools/architecture-lint.mjs --list-rules
 *   node tools/architecture-lint.mjs --json
 *   node tools/architecture-lint.mjs --root <dir>   (тесты: временные фикстуры)
 *
 * Выход: 0 — чисто, 1 — нарушения, 2 — ошибка запуска.
 * Интеграция: npm run lint:arch в CI (вне Jest — behavior-gate не растёт).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as babelParse } from '@babel/parser';
import babelTypes from '@babel/types';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Корень скана: --root <dir> (тесты линтера на временных фикстурах), иначе корень репо. */
function resolveRoot(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      const value = argv[i + 1];
      if (!value) throw new Error('--root требует значение');
      return path.resolve(value);
    }
    if (argv[i].startsWith('--root=')) {
      return path.resolve(argv[i].slice('--root='.length));
    }
  }
  return DEFAULT_ROOT;
}

/** Каталоги, которые не являются исходниками продукта. */
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'dist-firefox', '.build', 'coverage', 'tests', 'docs', 'artifacts',
]);

/** MAIN-перехватчики: собираются отдельными IIFE (build.mjs MAIN_INTERCEPTS). */
const MAIN_INTERCEPT_RE = /^core\/(?:page|[a-z0-9-]+)-intercept\.(?:js|ts)$/;

/**
 * Фаза 4 (2026-12-10): новые платформенные файлы — только core/<platform>/.
 * Плоские файлы ниже заморожены: перенос кластера делается отдельным коммитом
 * при следующем касании платформы, а не big-bang. Список сокращается по мере
 * переноса; новые плоские `core/<platform>-*.ts|js` падают в lint.
 */
const PLATFORM_PREFIXES = ['aistudio', 'claude', 'deepseek', 'gemini', 'google-search', 'perplexity', 'qwen'];
const PLATFORM_FLAT_GRANDFATHERED = new Set([
  'core/aistudio-dualrun.ts',
  'core/aistudio-files.ts',
  'core/aistudio-intercept.ts',
  'core/claude-intercept.ts',
  'core/deepseek-conv.js',
  'core/deepseek-diag.js',
  'core/deepseek-emit.js',
  'core/deepseek-files.js',
  'core/deepseek-ingest.js',
  'core/deepseek-intercept.js',
  'core/deepseek-net.js',
  'core/deepseek-netsync.js',
  'core/deepseek-parse.js',
  'core/deepseek-refetch.js',
  'core/deepseek-sse.js',
  'core/gemini-active-refresh.js',
  'core/gemini-archive.js',
  'core/gemini-diag-dump.ts',
  'core/gemini-diag.js',
  'core/gemini-files.ts',
  'core/gemini-hidden-scroll.js',
  'core/gemini-ingest.js',
  'core/gemini-intercept.js',
  'core/gemini-loader-scroll.js',
  'core/gemini-oracle.js',
  'core/gemini-overlay.js',
  'core/gemini-parse.ts',
  'core/gemini-payload.ts',
  'core/gemini-rpc.ts',
  'core/gemini-spa-lifecycle.js',
  'core/gemini-sse.js',
  'core/gemini-state.js',
  'core/google-search-intercept.ts',
  'core/perplexity-intercept.ts',
  'core/qwen-dualrun.ts',
  'core/qwen-files.ts',
  'core/qwen-intercept.ts',
  'core/qwen-pagination.ts',
]);

/** Платформа плоского core-файла по префиксу; null — shared-файл или подкаталог. */
function platformOfFlatCoreFile(file) {
  if (!/^core\/[^/]+\.(?:js|ts)$/.test(file)) return null;
  const name = file.slice('core/'.length);
  for (const platform of PLATFORM_PREFIXES) {
    if (name.startsWith(platform + '-')) return platform;
  }
  return null;
}

/** Швы 2.2: чистые модули без DOM/host-API (появятся в фазах 1–4). */
const SEAM_DIRS = ['utils/messages', 'utils/metrics', 'utils/export'];

// ---------------------------------------------------------------------------
// обход файлов
// ---------------------------------------------------------------------------

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('_')) continue;
      walk(abs, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!/\.(?:js|ts)$/.test(entry.name)) continue;
    out.push(abs);
  }
  return out;
}

function rel(root, abs) {
  return path.relative(root, abs).split(path.sep).join('/');
}

function parse(file) {
  const source = fs.readFileSync(file, 'utf8');
  const plugins = file.endsWith('.ts') ? ['typescript'] : [];
  const ast = babelParse(source, {
    sourceType: 'module',
    plugins: plugins,
    errorRecovery: true,
    attachComment: false
  });
  ast.__source = source;
  return ast;
}

function forEachNode(node, visit) {
  visit(node);
  const keys = babelTypes.VISITOR_KEYS[node.type] || [];
  for (const key of keys) {
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) if (item && item.type) { item.parentNode = node; forEachNode(item, visit); }
    } else if (child && child.type) {
      child.parentNode = node;
      forEachNode(child, visit);
    }
  }
}

function positionOf(sourceFile, node) {
  return { line: node.loc.start.line, column: node.loc.start.column + 1 };
}

function nodeKind(node) {
  return node.type;
}

function preview(sourceFile, node, limit = 60) {
  const text = String(sourceFile.__source || '').slice(node.start, node.end).replace(/\s+/g, ' ').trim();
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

// ---------------------------------------------------------------------------
// правила
// ---------------------------------------------------------------------------

/** Тело catch, которое считается молчаливым (та же семантика, что catch-hygiene). */
function isSilentCatch(clause) {
  const statements = clause.body && clause.body.body;
  if (!statements) return false;
  if (statements.length === 0) return true;
  if (statements.length !== 1) return false;
  const st = statements[0];
  if (st.type === 'EmptyStatement') return true;
  if (st.type === 'ReturnStatement' && !st.argument) return true;
  if (st.type === 'ContinueStatement' || st.type === 'BreakStatement') return true;
  if (st.type === 'ExpressionStatement' && st.expression.type === 'UnaryExpression' &&
      st.expression.operator === 'void' && st.expression.argument.type === 'NumericLiteral' &&
      st.expression.argument.value === 0) {
    return true;
  }
  return false;
}

function isIdentifierNamed(node, name) {
  return node.type === 'Identifier' && node.name === name;
}

/** Файлы/вызовы, которым прямой extractMessages() разрешён осознанно (P1-1). */
const ADAPTER_EXTRACT_ALLOWED_FILES = new Set(['core/content-process-prelude.ts']);
const ADAPTER_EXTRACT_PASS_CALLS = new Set(['aiCmAdapterPassGet', 'aiCmAdapterPassText']);
const ADAPTER_EXTRACT_TEXT_FUNCS = new Set(['aiCmTryGeminiDomBase']);

/**
 * P2-3: вызовы, первый аргумент которых — проводное имя события.
 * `emit` — локальные обёртки pdf-bytes/gemini/deepseek (new CustomEvent внутри).
 */
const EVENT_CALL_NAMES = new Set([
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'CustomEvent', 'emit',
]);

/**
 * Значения AI_CM_EVENTS из utils/events.ts — SSOT проводных имён.
 * Берём из --root, если там есть каталог (герметичные фикстуры), иначе из
 * репозитория: правило проверяет имена, а не структуру проверяемого дерева.
 */
function loadEventCatalog(root) {
  const candidates = [path.join(root, 'utils', 'events.ts'), path.join(DEFAULT_ROOT, 'utils', 'events.ts')];
  for (const abs of candidates) {
    if (!fs.existsSync(abs)) continue;
    const sourceFile = parse(abs);
    let values = null;
    forEachNode(sourceFile, (node) => {
      if (values) return;
      if (node.type !== 'VariableDeclarator') return;
      if (!isIdentifierNamed(node.id, 'AI_CM_EVENTS')) return;
      let init = node.init;
      // `export const AI_CM_EVENTS = { … } as const` — снимаем TS-обёртку.
      while (init && (init.type === 'TSAsExpression' || init.type === 'TSSatisfiesExpression')) {
        init = init.expression;
      }
      if (!init || init.type !== 'ObjectExpression') return;
      values = new Map();
      for (const prop of init.properties) {
        if (prop.type !== 'ObjectProperty') continue;
        if (!prop.value || prop.value.type !== 'StringLiteral') continue;
        const key = prop.key && (prop.key.name || prop.key.value);
        if (key) values.set(prop.value.value, String(key));
      }
    });
    if (values) return values;
  }
  return null;
}

/**
 * Файл импортирует AI_CM_EVENTS из utils/events.ts — значит он бандл-модуль
 * и обязан брать имена из каталога, а не литералами (строгий режим правила).
 * Classic-копии и адаптеры каталог не импортируют: им разрешены литералы,
 * но только со значением из каталога.
 */
function importsEventsCatalog(sourceFile) {
  const body = sourceFile && sourceFile.program && sourceFile.program.body;
  if (!Array.isArray(body)) return false;
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue;
    if (!node.source || typeof node.source.value !== 'string') continue;
    if (!/events\.(ts|js)$/.test(node.source.value)) continue;
    for (const spec of node.specifiers || []) {
      if (spec.type === 'ImportSpecifier' && spec.imported && spec.imported.name === 'AI_CM_EVENTS') {
        return true;
      }
    }
  }
  return false;
}

/** Имя вызываемого: f(...) / a.b(...) / a['b'](...) / new C(...). */
function calleeName(callee) {
  if (!callee) return null;
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression') return memberName(callee);
  return null;
}


const RULES = [
  {
    id: 'seam-no-silent-catch',
    description: 'швы utils/messages|metrics|export не глотают ошибки молча (пустой/no-op catch)',
    applies: (file) => SEAM_DIRS.some((dir) => file.startsWith(dir + '/')),
    check(sourceFile, file, report) {
      forEachNode(sourceFile, (node) => {
        if (node.type !== 'CatchClause') return;
        if (!isSilentCatch(node)) return;
        report({
          file,
          node,
          message:
            'молчаливый catch в шве: используйте swallowSoft/swallow с причиной ' +
            'или верните значение — тело не может быть пустым',
        });
      });
    },
  },
  {
    id: 'seam-no-host-globals',
    description: 'швы не читают document/chrome: вход — данные, выход — данные',
    applies: (file) => SEAM_DIRS.some((dir) => file.startsWith(dir + '/')),
    check(sourceFile, file, report) {
      forEachNode(sourceFile, (node) => {
        if (node.type !== 'Identifier') return;
        if (node.name !== 'document' && node.name !== 'chrome') return;
        if (isDeclarationName(node)) return;
        report({
          file,
          node,
          message: `шов не должен обращаться к ${node.name}: побочные эффекты остаются в core/content.ts`,
        });
      });
    },
  },
  {
    id: 'main-no-chrome',
    description: 'MAIN-перехватчики не используют chrome.* — только события (ADR-001/§3.5)',
    applies: (file) => MAIN_INTERCEPT_RE.test(file),
    check(sourceFile, file, report) {
      forEachNode(sourceFile, (node) => {
        if (!isIdentifierNamed(node, 'chrome')) return;
        if (isPropertyName(node)) return;
        report({
          file,
          node,
          message: 'chrome.* в MAIN-мире недоступен; используйте CustomEvent-мост в ISOLATED',
        });
      });
    },
  },
  {
    id: 'main-no-dynamic-import',
    description: 'MAIN-перехватчики не грузят ESM в рантайме (статические import разрешены: IIFE-сборка)',
    applies: (file) => MAIN_INTERCEPT_RE.test(file),
    check(sourceFile, file, report) {
      forEachNode(sourceFile, (node) => {
        if (node.type !== 'CallExpression') return;
        if (!node.callee || node.callee.type !== 'Import') return;
        report({
          file,
          node,
          message:
            'динамический import() в MAIN требует web_accessible_resources и ломает IIFE-границу; ' +
            'вынесите зависимость в статический import (собирается build.mjs)',
        });
      });
    },
  },
  {
    id: 'baseSeen-single-bare-write',
    description: 'ровно одна запись baseSeen = true; в core; новые места — baseSeen = (true);',
    applies: (file) => file.startsWith('core/'),
    check(sourceFile, file, report, ctx) {
      forEachNode(sourceFile, (node) => {
        if (node.type !== 'AssignmentExpression') return;
        if (node.operator !== '=') return;
        if (!isIdentifierNamed(node.left, 'baseSeen')) return;
        if (node.right.type !== 'BooleanLiteral' || node.right.value !== true) return;
        // Новая точка обязана быть в скобках: baseSeen = (true);
        if (node.right.extra && node.right.extra.parenthesized) return;
        ctx.bareWrites.push({ file, node });
      });
    },
  },
  {
    id: 'core-platform-subdir',
    description:
      'новые платформенные файлы — core/<platform>/; плоские существующие заморожены ' +
      'до переноса кластера (Фаза 4)',
    applies: (file) => {
      const platform = platformOfFlatCoreFile(file);
      return !!platform && !PLATFORM_FLAT_GRANDFATHERED.has(file);
    },
    check(sourceFile, file, report) {
      const platform = platformOfFlatCoreFile(file);
      report({
        file,
        node: sourceFile.program,
        message:
          `новый файл платформы ${platform} должен лежать в core/${platform}/..., ` +
          `а не плоским core/${file.slice('core/'.length)}; ` +
          'старые плоские файлы размораживаются только переносом кластера отдельным коммитом',
      });
    },
  },
  {
    id: 'adapter-extract-via-gateway',
    description:
      'currentAdapter.extractMessages() — только adapters/, gateway (content-process-prelude) ' +
      'и санкционированный текст-путь (aiCmAdapterPassGet/Text, aiCmTryGeminiDomBase); счётчик — aiCmAdapterCount()',
    applies: (file) => !file.startsWith('adapters/') && !ADAPTER_EXTRACT_ALLOWED_FILES.has(file),
    check(sourceFile, file, report) {
      forEachNode(sourceFile, (node) => {
        if (node.type !== 'CallExpression') return;
        if (!isCurrentAdapterExtract(node.callee)) return;
        if (insideSanctionedExtract(node)) return;
        report({
          file,
          node,
          message:
            'прямой extractMessages() обходит gateway: для числа используйте aiCmAdapterCount(), ' +
            'для текста — aiCmAdapterPassGet/Text (один снимок DOM на task)',
        });
      });
    },
  },
  {
    id: 'events-catalog',
    description:
      'литерал ai-cm-* в call-позиции события (addEventListener/removeEventListener/' +
      'dispatchEvent/CustomEvent/emit) обязан быть значением AI_CM_EVENTS (utils/events.ts)',
    applies: () => true,
    check(sourceFile, file, report, ctx) {
      const catalog = ctx.eventCatalog;
      const strict = importsEventsCatalog(sourceFile);
      forEachNode(sourceFile, (node) => {
        if (node.type !== 'CallExpression' && node.type !== 'NewExpression') return;
        const name = calleeName(node.callee);
        if (!name || !EVENT_CALL_NAMES.has(name)) return;
        const arg = node.arguments && node.arguments[0];
        if (!arg || arg.type !== 'StringLiteral') return;
        const value = arg.value;
        if (!value.startsWith('ai-cm-')) return;
        if (catalog && catalog.has(value)) {
          if (!strict) return;
          const key = catalog.get(value);
          report({
            file,
            node,
            message:
              `литерал '${value}' в файле, импортирующем каталог: ` +
              `используйте AI_CM_EVENTS.${key} (utils/events.ts — обязательный API бандл-модуля)`,
          });
          return;
        }
        report({
          file,
          node,
          message:
            `имя события '${value}' отсутствует в utils/events.ts (AI_CM_EVENTS): ` +
            'добавьте константу в каталог или исправьте опечатку',
        });
      });
    },
  },
];

function isPropertyName(node) {
  const parent = node.parentNode;
  return !!parent && parent.type === 'MemberExpression' && !parent.computed && parent.property === node;
}

function isDeclarationName(node) {
  const parent = node.parentNode;
  if (!parent) return false;
  if (parent.type === 'VariableDeclarator' && parent.id === node) return true;
  if (Array.isArray(parent.params) && parent.params.indexOf(node) !== -1) return true;
  if (parent.type === 'CatchClause' && parent.param === node) return true;
  if (parent.type === 'AssignmentPattern' && parent.left === node) return true;
  return false;
}

/** Разворачивает TS/скобочные обёртки: (x as any), (x!), (x). */
function unwrapExpression(node) {
  let current = node;
  while (current && (current.type === 'TSAsExpression' || current.type === 'TSTypeAssertion' ||
    current.type === 'TSNonNullExpression' || current.type === 'ParenthesizedExpression')) {
    current = current.expression;
  }
  return current;
}

/** Имя статического метода MemberExpression (a.b / a['b']). */
function memberName(node) {
  if (!node || node.type !== 'MemberExpression') return null;
  if (!node.computed) return node.property && node.property.type === 'Identifier' ? node.property.name : null;
  return node.property && node.property.type === 'StringLiteral' ? node.property.value : null;
}

/** currentAdapter.extractMessages(...) — прямой вызов адаптера (с TS-обёртками). */
function isCurrentAdapterExtract(callee) {
  if (!callee || callee.type !== 'MemberExpression') return false;
  if (memberName(callee) !== 'extractMessages') return false;
  return isIdentifierNamed(unwrapExpression(callee.object), 'currentAdapter');
}

/**
 * Вызов внутри санкционированного текст-пути: pass-кэш (aiCmAdapterPassGet/Text),
 * Gemini DOM-base (aiCmTryGeminiDomBase) либо срез-фолбэк gateway/pass-кэша
 * (`typeof aiCmAdapterPassGet|aiCmAdapterCount === 'function' ? … : currentAdapter.extractMessages()`).
 * Все эти пути берут ТЕКСТ/сообщения либо дублируют число только там, где gateway недоступен
 * (песочницы/срезы); в проде aiCmAdapterCount определён всегда.
 */
const ADAPTER_EXTRACT_AVAILABILITY_PROBES = new Set(['aiCmAdapterPassGet', 'aiCmAdapterPassText', 'aiCmAdapterCount']);

function isFunctionAvailabilityTest(node) {
  if (!node || node.type !== 'BinaryExpression' || (node.operator !== '===' && node.operator !== '==')) return false;
  const sides = [[node.left, node.right], [node.right, node.left]];
  return sides.some(function (pair) {
    const probe = pair[0];
    const expected = pair[1];
    return probe && probe.type === 'UnaryExpression' && probe.operator === 'typeof' &&
      ADAPTER_EXTRACT_AVAILABILITY_PROBES.has(probe.argument && probe.argument.name) &&
      expected && expected.type === 'StringLiteral' && expected.value === 'function';
  });
}

function insideSanctionedExtract(node) {
  let child = node;
  let parent = node.parentNode;
  while (parent) {
    if (parent.type === 'CallExpression' && parent.callee && parent.callee.type === 'Identifier' &&
        ADAPTER_EXTRACT_PASS_CALLS.has(parent.callee.name)) return true;
    if (parent.type === 'FunctionDeclaration' && parent.id && parent.id.type === 'Identifier' &&
        ADAPTER_EXTRACT_TEXT_FUNCS.has(parent.id.name)) return true;
    if (parent.type === 'ConditionalExpression' && parent.alternate === child &&
        isFunctionAvailabilityTest(parent.test)) return true;
    child = parent;
    parent = parent.parentNode;
  }
  return false;
}

// ---------------------------------------------------------------------------
// движок
// ---------------------------------------------------------------------------

function run() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  if (args.has('--list-rules')) {
    for (const rule of RULES) console.log(`${rule.id} — ${rule.description}`);
    return 0;
  }

  const root = resolveRoot(argv);
  const files = walk(root, []).map((abs) => rel(root, abs)).sort();
  const parsed = new Map(files.map((file) => [file, parse(path.join(root, file))]));
  const ctx = { bareWrites: [], eventCatalog: loadEventCatalog(root) };
  const violations = [];

  for (const rule of RULES) {
    for (const file of files) {
      if (!rule.applies(file)) continue;
      const sourceFile = parsed.get(file);
      rule.check(sourceFile, file, (v) => {
        const pos = positionOf(sourceFile, v.node);
        violations.push({
          rule: rule.id,
          file: v.file,
          line: pos.line,
          column: pos.column,
          node: nodeKind(v.node),
          snippet: preview(sourceFile, v.node),
          message: v.message,
        });
      }, ctx);
    }
  }

  // baseSeen: ровно одна голая запись во всём core/.
  const bare = ctx.bareWrites;
  if (bare.length !== 1) {
    if (bare.length === 0) {
      violations.push({
        rule: 'baseSeen-single-bare-write',
        file: 'core/content.ts',
        line: 1,
        column: 1,
        node: 'SourceFile',
        snippet: 'core/**',
        message: 'не найдена точка взвода baseSeen = true; — ожидается ровно одна',
      });
    } else {
      for (const item of bare.slice(1)) {
        const sourceFile = parsed.get(item.file);
        const pos = positionOf(sourceFile, item.node);
        violations.push({
          rule: 'baseSeen-single-bare-write',
          file: item.file,
          line: pos.line,
          column: pos.column,
          node: nodeKind(item.node),
          snippet: preview(sourceFile, item.node),
          message: `вторая голая запись baseSeen = true; (первая: ${bare[0].file}); новая точка — baseSeen = (true);`,
        });
      }
    }
  }

  violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);

  if (args.has('--json')) {
    console.log(JSON.stringify({ root: root, files: files.length, rules: RULES.map((r) => r.id), violations }, null, 2));
  } else if (violations.length === 0) {
    console.log(`architecture-lint: OK — ${RULES.length} rules, ${files.length} files, 0 violations`);
  } else {
    console.error(`architecture-lint: ${violations.length} violation(s) in ${files.length} files`);
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}:${v.column}  [${v.rule}]  ${v.node}`);
      console.error(`    ${v.message}`);
      console.error(`    ${v.snippet}`);
    }
    console.error('\nПравила и область: docs/decisions/architecture-lint.md');
  }

  return violations.length === 0 ? 0 : 1;
}

try {
  process.exitCode = run();
} catch (error) {
  console.error('architecture-lint: internal error:', error && error.stack ? error.stack : error);
  process.exitCode = 2;
}
