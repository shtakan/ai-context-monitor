#!/usr/bin/env node
/**
 * tools/gen-platform-registry.mjs — генератор core/platforms/registry.ts
 * из SSOT core/platforms/registry.json (Clean core, Phase 2).
 *
 * JSON — редактируемый источник; TS — проверяемый в git снимок без import'ов,
 * чтобы runtime/тестовые песочницы (loadAsClassic/new Function) не тянули JSON.
 *
 * Запуск:
 *   node tools/gen-platform-registry.mjs            # записать registry.ts
 *   node tools/gen-platform-registry.mjs --check    # только проверить drift
 *
 * Выход: 0 — ок/записано, 1 — --check нашёл drift, 2 — ошибка валидации/запуска.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JSON_REL = 'core/platforms/registry.json';
const TS_REL = 'core/platforms/registry.ts';
const SCHEMA = 'ai-cm/platform-registry@1';
const RUN_AT = new Set(['document_start', 'document_end', 'document_idle']);
const WORLD = new Set(['ISOLATED', 'MAIN']);

function abs(rel) {
  return path.join(ROOT, rel);
}

function fail(message) {
  throw new Error(message);
}

function scriptSourcePath(listed) {
  const rel = String(listed).replace(/\\/g, '/');
  if (!/\.js$/.test(rel)) fail(`script must be a runtime .js path: ${rel}`);
  if (fs.existsSync(abs(rel))) return rel;
  const ts = rel.replace(/\.js$/, '.ts');
  if (fs.existsSync(abs(ts))) return ts;
  return null;
}

export function loadRegistry() {
  const file = abs(JSON_REL);
  if (!fs.existsSync(file)) fail(`${JSON_REL} is missing`);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`${JSON_REL}: invalid JSON: ${e && e.message || e}`);
  }
  if (!data || data.schema !== SCHEMA) fail(`${JSON_REL}: schema must be ${SCHEMA}`);
  if (!Array.isArray(data.platforms) || data.platforms.length === 0) {
    fail(`${JSON_REL}: platforms[] must be non-empty`);
  }

  const ids = new Set();
  const registrationIds = new Set();
  for (const p of data.platforms) {
    if (!p || typeof p !== 'object') fail(`${JSON_REL}: platform entry must be an object`);
    if (!/^[a-z0-9-]+$/.test(String(p.id || ''))) fail(`${JSON_REL}: invalid platform id: ${p.id}`);
    if (ids.has(p.id)) fail(`${JSON_REL}: duplicate platform id: ${p.id}`);
    ids.add(p.id);
    if (!p.label || typeof p.label !== 'string') fail(`${JSON_REL}: ${p.id}: label is required`);
    if (!p.adapter || typeof p.adapter !== 'string') fail(`${JSON_REL}: ${p.id}: adapter is required`);
    const adapterFile = `adapters/${p.adapter.replace(/\.ts$/, '')}.ts`;
    if (!fs.existsSync(abs(adapterFile))) fail(`${JSON_REL}: ${p.id}: adapter not found: ${adapterFile}`);
    if (!Array.isArray(p.matches) || p.matches.length === 0) fail(`${JSON_REL}: ${p.id}: matches[] is empty`);
    for (const match of p.matches) {
      if (typeof match !== 'string' || !/^https?:\/\//.test(match)) {
        fail(`${JSON_REL}: ${p.id}: invalid match: ${match}`);
      }
    }
    // contentMatches — необязательное сужение/расширение для ISOLATED-контент-скрипта,
    // когда MAIN-регистрация и контент-скрипт должны матчиться по-разному
    // (например, Google Search AI: MAIN — www.google.com/*, контент — /search*).
    if (p.contentMatches !== undefined) {
      if (!Array.isArray(p.contentMatches) || p.contentMatches.length === 0) {
        fail(`${JSON_REL}: ${p.id}: contentMatches[] must be non-empty when present`);
      }
      for (const match of p.contentMatches) {
        if (typeof match !== 'string' || !/^https?:\/\//.test(match)) {
          fail(`${JSON_REL}: ${p.id}: invalid contentMatch: ${match}`);
        }
      }
    }
    if (!p.registrationId || typeof p.registrationId !== 'string') {
      fail(`${JSON_REL}: ${p.id}: registrationId is required`);
    }
    if (!/^ai-cm-/.test(p.registrationId)) fail(`${JSON_REL}: ${p.id}: registrationId must start with ai-cm-`);
    if (registrationIds.has(p.registrationId)) fail(`${JSON_REL}: duplicate registrationId: ${p.registrationId}`);
    registrationIds.add(p.registrationId);
    if (!Array.isArray(p.unregisterIds)) fail(`${JSON_REL}: ${p.id}: unregisterIds[] is required`);
    for (const oldId of p.unregisterIds) {
      if (typeof oldId !== 'string' || !/^ai-cm-/.test(oldId)) fail(`${JSON_REL}: ${p.id}: invalid unregisterId: ${oldId}`);
      if (oldId === p.registrationId) fail(`${JSON_REL}: ${p.id}: registrationId cannot be in unregisterIds`);
    }
    if (!Array.isArray(p.scripts) || p.scripts.length === 0) fail(`${JSON_REL}: ${p.id}: scripts[] is empty`);
    if (p.scripts[0] !== 'utils/debug.js') fail(`${JSON_REL}: ${p.id}: first script must be utils/debug.js`);
    for (const script of p.scripts) {
      if (!scriptSourcePath(script)) fail(`${JSON_REL}: ${p.id}: script source not found for ${script}`);
    }
    if (p.entry !== undefined) {
      if (typeof p.entry !== 'string' || !/\.(?:ts|js)$/.test(p.entry)) fail(`${JSON_REL}: ${p.id}: invalid entry`);
      if (!fs.existsSync(abs(p.entry))) fail(`${JSON_REL}: ${p.id}: entry not found: ${p.entry}`);
    }
    if (!RUN_AT.has(p.runAt)) fail(`${JSON_REL}: ${p.id}: invalid runAt: ${p.runAt}`);
    if (!WORLD.has(p.world)) fail(`${JSON_REL}: ${p.id}: invalid world: ${p.world}`);
    if (typeof p.allFrames !== 'boolean') fail(`${JSON_REL}: ${p.id}: allFrames must be boolean`);
  }

  // manifestExtras — хосты/сайты, которые нужны манифесту, но не описаны
  // платформенной регистрацией: ChatGPT (page-intercept без динамической
  // регистрации) и BYOK-эндпоинт Google. Генератор manifest.json читает блок
  // отсюда, чтобы ручных списков в манифесте не оставалось.
  if (data.manifestExtras !== undefined) {
    const extras = data.manifestExtras;
    if (!extras || typeof extras !== 'object' || Array.isArray(extras)) {
      fail(`${JSON_REL}: manifestExtras must be an object`);
    }
    for (const key of ['contentScriptMatches', 'hostPermissions']) {
      if (extras[key] === undefined) continue;
      if (!Array.isArray(extras[key])) fail(`${JSON_REL}: manifestExtras.${key} must be an array`);
      for (const match of extras[key]) {
        if (typeof match !== 'string' || !/^https?:\/\//.test(match)) {
          fail(`${JSON_REL}: manifestExtras.${key}: invalid pattern: ${match}`);
        }
      }
    }
  }
  return data;
}

function render(data) {
  const platforms = JSON.stringify(data.platforms, null, 2);
  return [
    '/**',
    ' * AUTO-GENERATED from core/platforms/registry.json.',
    ' * Do not edit by hand: run `npm run gen:platforms` (check: `npm run gen:check`).',
    ' * No imports on purpose: MAIN/runtime/test sandboxes load this file as classic text.',
    ' */',
    '',
    'export interface PlatformDescriptor {',
    '  id: string;',
    '  label: string;',
    '  adapter: string;',
    '  matches: string[];',
    '  contentMatches?: string[];',
    '  registrationId: string;',
    '  unregisterIds: string[];',
    '  scripts: string[];',
    '  entry?: string;',
    '  runAt: \'document_start\' | \'document_end\' | \'document_idle\';',
    '  world: \'ISOLATED\' | \'MAIN\';',
    '  allFrames: boolean;',
    '}',
    '',
    'export const PLATFORM_REGISTRY: PlatformDescriptor[] = ' + platforms + ';',
    '',
  ].join('\n');
}

function parseArgs(argv) {
  const args = { check: false, json: false };
  for (const arg of argv) {
    if (arg === '--check') { args.check = true; continue; }
    if (arg === '--json') { args.json = true; continue; }
    if (arg === '--help' || arg === '-h') { args.help = true; continue; }
    throw new Error('unknown option: ' + arg);
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e && e.message || e));
    return 2;
  }
  if (args.help) {
    console.log('usage: node tools/gen-platform-registry.mjs [--check] [--json]');
    return 0;
  }
  let data;
  try {
    data = loadRegistry();
  } catch (e) {
    console.error('gen-platform-registry: ' + (e && e.message || e));
    return 2;
  }
  const expected = render(data);
  const file = abs(TS_REL);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const changed = current !== expected;
  if (!args.check) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, expected, 'utf8');
  }
  const result = {
    file: TS_REL,
    platforms: data.platforms.length,
    changed,
    check: args.check,
    descriptors: data.platforms.map((p) => ({
      id: p.id,
      registrationId: p.registrationId,
      matches: p.matches,
      contentMatches: p.contentMatches,
      scripts: p.scripts,
      unregisterIds: p.unregisterIds,
      entry: p.entry,
      runAt: p.runAt,
      world: p.world,
      allFrames: p.allFrames,
    })),
  };
  if (args.json) console.log(JSON.stringify(result, null, 2));
  else if (args.check) {
    console.log('gen-platform-registry: ' + (changed ? 'DRIFT (run npm run gen:platforms)' : 'OK') +
      ' — platforms=' + result.platforms);
  } else {
    console.log('gen-platform-registry: ' + (changed ? 'written' : 'unchanged') + ' — ' + TS_REL);
  }
  return args.check && changed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
