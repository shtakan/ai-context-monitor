'use strict';

/**
 * tools/ast-sites.cjs — AST-якоря для source-гейтов (Architecture hardening, шаг 3).
 *
 * Зачем: whitelists молчаливых catch и bare console.* пинились по `file:line`.
 * Любая вставка кода выше сдвигала строки и требовала re-pin, хотя проверяемая
 * конструкция не менялась. Здесь строка остаётся только для сообщений; ключ
 * строится из AST:
 *
 *   <scope>#<kind>#<ordinal>
 *
 * scope — цепочка именованных функций/классов/объектов от корня файла
 * (`<top>` для верхнего уровня), kind — тип сайта, ordinal — порядковый номер
 * сайта этого kind внутри scope. Сдвиг строк ключ не меняет; добавление или
 * удаление сайта в том же scope сдвигает ordinal и требует ревью — это и есть
 * нужный ratchet.
 *
 * Парсер — @babel/parser (devDependency): он понимает и classic-JS с `with`,
 * и TypeScript, и не требует транспиляции. Модуль CommonJS: его импортируют и
 * Jest-тесты, и ESM-инструменты.
 */

const parser = require('@babel/parser');

function isTs(file) {
  return /\.tsx?$/i.test(String(file || ''));
}

function parse(src, file) {
  return parser.parse(src, {
    sourceType: 'unambiguous',
    errorRecovery: true,
    plugins: isTs(file) ? ['typescript'] : [],
  });
}

function nameText(key) {
  if (!key) return '';
  if (key.type === 'Identifier') return key.name;
  if (key.type === 'StringLiteral' || key.type === 'NumericLiteral') return String(key.value);
  if (key.type === 'PrivateName' && key.id) return '#' + key.id.name;
  return '';
}

function isScopeInitializer(node) {
  if (!node) return false;
  return (
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'ClassExpression' ||
    node.type === 'ObjectExpression'
  );
}

function scopeNameForNode(node) {
  switch (node.type) {
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ClassDeclaration':
    case 'ClassExpression':
      return node.id ? nameText(node.id) : '';
    case 'ClassMethod':
    case 'ClassPrivateMethod':
    case 'ObjectMethod':
      return node.kind === 'constructor' ? 'constructor' : nameText(node.key);
    case 'VariableDeclarator':
      return isScopeInitializer(node.init) ? nameText(node.id) : '';
    case 'ObjectProperty':
    case 'ClassProperty':
    case 'ClassPrivateProperty':
      return isScopeInitializer(node.value) ? nameText(node.key) : '';
    default:
      return '';
  }
}

function lineOf(node) {
  return node.loc ? node.loc.start.line : 1;
}

function columnOf(node) {
  return node.loc ? node.loc.start.column + 1 : 1;
}

function makeKey(scope, kind, counters) {
  const scopeKey = scope.length ? scope.join('/') : '<top>';
  const base = scopeKey + '#' + kind;
  const index = counters.get(base) || 0;
  counters.set(base, index + 1);
  return base + '#' + index;
}

/** empty | noop | '' (не молчаливый). Повторяет контракт лексера E.2b.1. */
function classifyCatchBody(body) {
  if (!body || body.type !== 'BlockStatement') return '';
  const statements = body.body || [];
  if (statements.length === 0) return 'empty';
  if (statements.length !== 1) return '';
  const s = statements[0];
  if (s.type === 'ReturnStatement' && !s.argument) return 'noop';
  if (s.type === 'ContinueStatement' && !s.label) return 'noop';
  if (s.type === 'BreakStatement' && !s.label) return 'noop';
  if (
    s.type === 'ExpressionStatement' &&
    s.expression &&
    s.expression.type === 'UnaryExpression' &&
    s.expression.operator === 'void' &&
    s.expression.argument &&
    s.expression.argument.type === 'NumericLiteral' &&
    s.expression.argument.value === 0
  ) {
    return 'noop';
  }
  return '';
}

function isConsole(node) {
  return node && node.type === 'Identifier' && node.name === 'console';
}

function consoleKindOf(node) {
  if (node.type !== 'MemberExpression' && node.type !== 'OptionalMemberExpression') return '';
  if (!isConsole(node.object)) return '';
  const parent = node.parentNode;
  const called = parent && (parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') && parent.callee === node;

  if (node.computed) {
    if (called) return 'console.computed';
    if (node.property && node.property.type === 'Identifier') return 'console.computed';
    return '';
  }
  if (!called) return '';
  const name = nameText(node.property);
  return ['log', 'info', 'debug', 'warn', 'error'].indexOf(name) !== -1 ? 'console.' + name : '';
}

const SKIP_KEYS = {
  loc: true,
  start: true,
  end: true,
  extra: true,
  errors: true,
  comments: true,
  tokens: true,
  leadingComments: true,
  trailingComments: true,
  innerComments: true,
  parentNode: true,
};

/**
 * Один проход по AST: молчаливые catch и console-сайты с ключами.
 * @returns {{catches: Array, consoles: Array, allCatches: Array}}
 */
function scanSource(src, file) {
  const ast = parse(src, file);
  const catches = [];
  const consoles = [];
  const allCatches = [];
  const counters = new Map();

  function visit(node, scope) {
    const scopeName = scopeNameForNode(node);
    const nextScope = scopeName ? scope.concat(scopeName) : scope;

    if (node.type === 'CatchClause') {
      const kind = classifyCatchBody(node.body);
      const site = {
        line: lineOf(node),
        column: columnOf(node),
        bodyText: node.body ? src.slice(node.body.start, node.body.end) : '',
        kind: kind || 'other',
      };
      if (kind) {
        site.key = makeKey(nextScope, 'catch-' + kind, counters);
        catches.push(site);
      }
      allCatches.push(site);
    }

    const consoleKind = consoleKindOf(node);
    if (consoleKind) {
      consoles.push({
        line: lineOf(node),
        column: columnOf(node),
        kind: consoleKind,
        key: makeKey(nextScope, consoleKind, counters),
      });
    }

  }

  // Для самого узла scope ещё без его имени; детям передаётся nextScope.
  function walkWithScope(node, parent, scope) {
    if (!node || typeof node.type !== 'string') return;
    node.parentNode = parent;
    const scopeName = scopeNameForNode(node);
    const nextScope = scopeName ? scope.concat(scopeName) : scope;
    visit(node, scope);
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS[key]) continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) walkWithScope(child, node, nextScope);
      } else if (value && typeof value.type === 'string') {
        walkWithScope(value, node, nextScope);
      }
    }
  }

  walkWithScope(ast.program, null, []);
  return { catches, consoles, allCatches };
}

function scanCatchSites(src, file) {
  return scanSource(src, file).catches;
}

function scanCatchClauses(src, file) {
  return scanSource(src, file).allCatches;
}

function scanConsoleSites(src, file) {
  return scanSource(src, file).consoles;
}

module.exports = {
  classifyCatchBody,
  scanCatchClauses,
  scanCatchSites,
  scanConsoleSites,
  scanSource,
};
