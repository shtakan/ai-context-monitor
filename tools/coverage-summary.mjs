#!/usr/bin/env node
/**
 * tools/coverage-summary.mjs — markdown-сводка покрытия для $GITHUB_STEP_SUMMARY.
 *
 * Читает coverage/coverage-summary.json (json-summary reporter из jest) и печатает
 * таблицу: итог + per-file строки для parser/ и adapters/ (те, у кого в
 * package.json:coverageThreshold зафиксирован порог). Сами пороги проверяет
 * jest --coverage; этот инструмент ничего не валит и нужен только для отчёта.
 *
 *   node tools/coverage-summary.mjs [--json coverage/coverage-summary.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SUMMARY = path.join(ROOT, 'coverage', 'coverage-summary.json');

function argValue(argv, name, fallback) {
  const i = argv.indexOf(name);
  if (i === -1 || i + 1 >= argv.length) return fallback;
  return argv[i + 1];
}

function pct(entry, metric) {
  const value = entry && entry[metric] && entry[metric].pct;
  return typeof value === 'number' ? value : null;
}

function fmt(value) {
  return value === null ? '—' : value.toFixed(2) + ' %';
}

const summaryPath = path.resolve(ROOT, argValue(process.argv.slice(2), '--json', DEFAULT_SUMMARY));
if (!fs.existsSync(summaryPath)) {
  console.log('Coverage summary not found: ' + path.relative(ROOT, summaryPath));
  process.exit(0);
}

const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
const total = summary.total || {};
const files = Object.keys(summary)
  .filter((key) => key !== 'total')
  .map((key) => ({ key, rel: path.relative(ROOT, key).split(path.sep).join('/'), entry: summary[key] }))
  .filter((row) => /^(adapters|parser)\//.test(row.rel) || row.rel === 'utils/qwen-history-parser.ts')
  .sort((a, b) => a.rel.localeCompare(b.rel));

console.log('## Coverage (parser + adapters)');
console.log('');
console.log('| File | Statements | Branches | Functions | Lines |');
console.log('| --- | ---: | ---: | ---: | ---: |');
console.log('| **total** | ' + [pct(total, 'statements'), pct(total, 'branches'), pct(total, 'functions'), pct(total, 'lines')]
  .map(fmt).join(' | ') + ' |');
for (const row of files) {
  console.log('| `' + row.rel + '` | ' + [pct(row.entry, 'statements'), pct(row.entry, 'branches'), pct(row.entry, 'functions'), pct(row.entry, 'lines')]
    .map(fmt).join(' | ') + ' |');
}
console.log('');
console.log('Per-file thresholds are enforced by `jest --coverage` (package.json:coverageThreshold).');
