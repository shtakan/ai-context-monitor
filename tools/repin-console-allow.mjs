#!/usr/bin/env node
/**
 * tools/repin-console-allow.mjs — миграция/проверка console allowlists.
 *
 * Architecture hardening, шаг 3: allowlist больше не пинится по `file:line`.
 * Ключ сайта — `<scope>#<kind>#<ordinal>` из tools/ast-sites.cjs.
 *
 * Схемы:
 *   @1 — историческая, groups[].lines[]; при первом запуске мигрирует в @2;
 *   @2 — groups[].keys[]; проверяется без записи.
 *
 * Запуск:
 *   node tools/repin-console-allow.mjs [--gate log|warn|all] [--check] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import astSites from './ast-sites.cjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const GATES = {
  log: {
    allow: 'tests/fixtures/console-log-allow.json',
    schemaV1: 'ai-cm/console-log-allow@1',
    schemaV2: 'ai-cm/console-log-allow@2',
    dirs: ['core', 'adapters', 'options', 'print', 'utils'],
    extra: ['utils/debug.ts'],
    kinds: ['console.log', 'console.info', 'console.debug', 'console.computed'],
  },
  warn: {
    allow: 'tests/fixtures/console-allow.json',
    schemaV1: 'ai-cm/console-allow@1',
    schemaV2: 'ai-cm/console-allow@2',
    dirs: ['core', 'adapters'],
    extra: ['utils/debug.ts'],
    kinds: ['console.warn', 'console.computed'],
  },
};

function listJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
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

function scanGate(root, gate) {
  const found = new Map();
  const add = (abs) => {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    const sites = astSites.scanConsoleSites(fs.readFileSync(abs, 'utf8'), rel)
      .filter((s) => gate.kinds.indexOf(s.kind) !== -1);
    if (sites.length) found.set(rel, sites);
  };
  for (const d of gate.dirs) {
    for (const abs of listJsFiles(path.join(root, d))) {
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (gate.extra.indexOf(rel) !== -1) continue;
      add(abs);
    }
  }
  for (const rel of gate.extra) {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) add(abs);
  }
  return found;
}

function keyOf(file, key) {
  return file + '#' + key;
}

function migrate(data, found, gate, result) {
  let total = 0;
  for (const g of data.groups) {
    if (!Array.isArray(g.lines)) {
      result.errors.push(gate.allow + ': ' + g.file + ': нет lines[] для миграции @1 → @2');
      continue;
    }
    const sites = found.get(g.file) || [];
    const keys = [];
    for (const line of g.lines) {
      const atLine = sites.filter((s) => s.line === line);
      if (!atLine.length) {
        result.errors.push(g.file + ':' + line + ': нет console-сайта в AST');
        continue;
      }
      for (const s of atLine) if (keys.indexOf(s.key) === -1) keys.push(s.key);
    }
    delete g.lines;
    g.keys = keys;
    total += keys.length;
  }
  data.schema = gate.schemaV2;
  data.totalEntries = total;
  result.changed = true;
  result.migrated = true;
  result.entries = total;
}

function verify(data, found, gate, result) {
  const declared = new Map();
  for (const g of data.groups) {
    if (!Array.isArray(g.keys) || g.keys.length === 0) {
      result.errors.push(gate.allow + ': ' + g.file + ': пустой keys[]');
      continue;
    }
    if (typeof g.reason !== 'string' || !g.reason.trim()) {
      result.errors.push(gate.allow + ': ' + g.file + ': пустой reason');
    }
    for (const key of g.keys) {
      const full = keyOf(g.file, key);
      if (declared.has(full)) result.errors.push(full + ': дубликат ключа');
      else declared.set(full, g.reason);
      result.entries += 1;
    }
  }
  if (typeof data.totalEntries === 'number' && data.totalEntries !== result.entries) {
    result.errors.push('totalEntries=' + data.totalEntries + ' != ' + result.entries);
  }
  const foundKeys = new Set();
  for (const [file, sites] of found) {
    for (const s of sites) foundKeys.add(keyOf(file, s.key));
  }
  for (const key of foundKeys) {
    if (!declared.has(key)) result.errors.push(key + ': console-сайт вне allowlist');
  }
  for (const key of declared.keys()) {
    if (!foundKeys.has(key)) result.errors.push(key + ': мёртвая запись allowlist');
  }
}

function repinGate(root, gate, check) {
  const allowPath = path.join(root, gate.allow);
  const result = { allow: gate.allow, changed: false, migrated: false, errors: [], files: 0, entries: 0 };
  if (!fs.existsSync(allowPath)) {
    result.errors.push(gate.allow + ': файл не найден');
    return result;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(allowPath, 'utf8'));
  } catch (e) {
    result.errors.push(gate.allow + ': invalid JSON: ' + (e && e.message || e));
    return result;
  }
  if (!Array.isArray(data.groups)) {
    result.errors.push(gate.allow + ': нет groups[]');
    return result;
  }
  const found = scanGate(root, gate);
  result.files = found.size;
  for (const sites of found.values()) result.entries += sites.length;

  if (data.schema === gate.schemaV1) {
    migrate(data, found, gate, result);
  } else if (data.schema === gate.schemaV2) {
    result.entries = 0;
    verify(data, found, gate, result);
  } else {
    result.errors.push(gate.allow + ': неизвестная схема: ' + data.schema);
  }

  if (!check && result.migrated && result.errors.length === 0) {
    fs.writeFileSync(allowPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  }
  return result;
}

function parseArgs(argv) {
  const args = { root: DEFAULT_ROOT, gate: 'all', check: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') { args.root = path.resolve(argv[++i]); continue; }
    if (a.startsWith('--root=')) { args.root = path.resolve(a.slice(7)); continue; }
    if (a === '--gate') { args.gate = argv[++i]; continue; }
    if (a.startsWith('--gate=')) { args.gate = a.slice(7); continue; }
    if (a === '--check') { args.check = true; continue; }
    if (a === '--json') { args.json = true; continue; }
    throw new Error('неизвестный аргумент: ' + a);
  }
  if (!GATES[args.gate] && args.gate !== 'all') throw new Error('--gate должен быть log|warn|all');
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const names = args.gate === 'all' ? ['log', 'warn'] : [args.gate];
    const results = names.map((name) => repinGate(args.root, GATES[name], args.check));
    if (args.json) {
      console.log(JSON.stringify(results, null, 2));
    } else {
      for (const r of results) {
        if (r.errors.length) {
          console.error('repin-console-allow: ' + r.allow + ': ' + r.errors.length + ' problem(s)');
          for (const e of r.errors) console.error('  ' + e);
        } else {
          console.log('repin-console-allow: ' + r.allow + ': ' +
            (r.migrated ? 'migrated @1 → @2' : 'OK (no changes)') +
            ' — files=' + r.files + ' entries=' + r.entries);
        }
      }
    }
    const failed = results.some((r) => r.errors.length || (args.check && r.changed));
    process.exitCode = failed ? 1 : 0;
  } catch (e) {
    console.error('repin-console-allow: internal error:', e && e.stack ? e.stack : e);
    process.exitCode = 2;
  }
}
