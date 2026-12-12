#!/usr/bin/env node
/**
 * tools/gen-manifest.mjs — derives the platform-owned manifest arrays from
 * core/platforms/registry.json (Architecture hardening, step 1).
 *
 * Generated sections:
 *   - host_permissions
 *   - content_scripts[0].matches
 *
 * Sources:
 *   - platform.matches        — MAIN-world registration patterns;
 *   - platform.contentMatches — ISOLATED content-script patterns when they
 *                               differ from the MAIN registration (Google Search);
 *   - manifestExtras.contentScriptMatches — sites with a content script but
 *                               without a dynamic platform registration (ChatGPT);
 *   - manifestExtras.hostPermissions      — non-platform hosts (BYOK Google API).
 *
 * Ordering contract: existing entries keep their order, missing registry entries
 * are appended, stale entries are removed. This makes `--check` deterministic,
 * keeps diffs minimal and lets a new platform land with one registry edit.
 *
 * What is NOT generated here: content_scripts[0].js (the content-bundle order),
 * background, permissions, icons and all other static manifest fields. Those
 * are owned by the content ESM roadmap (step 4), not by the platform registry.
 *
 * Usage:
 *   node tools/gen-manifest.mjs           # reconcile manifest.json with registry
 *   node tools/gen-manifest.mjs --check   # fail on drift, change nothing
 *   node tools/gen-manifest.mjs --json    # machine-readable report
 *
 * Exit: 0 — ok/written, 1 — --check found drift, 2 — validation/run error.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry } from './gen-platform-registry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_REL = 'manifest.json';

function abs(rel) {
  return path.join(ROOT, rel);
}

function fail(message) {
  throw new Error(message);
}

function unique(list) {
  const out = [];
  for (const item of list) {
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

/**
 * Registry → the two manifest arrays. Pure: no filesystem access beyond the
 * already-validated descriptors passed in.
 */
export function deriveManifestArrays(registry) {
  const contentMatches = [];
  for (const platform of registry.platforms) {
    const patterns = Array.isArray(platform.contentMatches) && platform.contentMatches.length
      ? platform.contentMatches
      : platform.matches;
    for (const pattern of patterns) contentMatches.push(pattern);
  }
  const extras = registry.manifestExtras || {};
  for (const pattern of extras.contentScriptMatches || []) contentMatches.push(pattern);

  const hostPermissions = contentMatches.slice();
  for (const pattern of extras.hostPermissions || []) hostPermissions.push(pattern);

  return {
    contentMatches: unique(contentMatches),
    hostPermissions: unique(hostPermissions),
  };
}

/**
 * Keep the current order, append what the registry added, drop what it removed.
 * Idempotent: reconcile(reconcile(x)) === reconcile(x).
 */
export function reconcile(current, desired) {
  const wanted = new Set(desired);
  const out = [];
  for (const item of current) {
    if (wanted.has(item) && !out.includes(item)) out.push(item);
  }
  for (const item of desired) {
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function loadManifest() {
  const file = abs(MANIFEST_REL);
  if (!fs.existsSync(file)) fail(`${MANIFEST_REL} is missing`);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`${MANIFEST_REL}: invalid JSON: ${e && e.message || e}`);
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    fail(`${MANIFEST_REL}: top level must be an object`);
  }
  if (!Array.isArray(manifest.host_permissions)) {
    fail(`${MANIFEST_REL}: host_permissions must be an array`);
  }
  const groups = manifest.content_scripts;
  if (!Array.isArray(groups) || groups.length !== 1) {
    fail(`${MANIFEST_REL}: expected exactly 1 content_scripts entry`);
  }
  if (!Array.isArray(groups[0].matches)) {
    fail(`${MANIFEST_REL}: content_scripts[0].matches must be an array`);
  }
  return manifest;
}

function plan(manifest, derived) {
  const currentHosts = manifest.host_permissions;
  const currentMatches = manifest.content_scripts[0].matches;
  const hostPermissions = reconcile(currentHosts, derived.hostPermissions);
  const contentMatches = reconcile(currentMatches, derived.contentMatches);

  const next = JSON.parse(JSON.stringify(manifest));
  next.host_permissions = hostPermissions;
  next.content_scripts[0].matches = contentMatches;

  const missing = unique(derived.hostPermissions.filter((p) => !currentHosts.includes(p)).concat(
    derived.contentMatches.filter((p) => !currentMatches.includes(p))
  ));
  const stale = unique(currentHosts.filter((p) => !derived.hostPermissions.includes(p)).concat(
    currentMatches.filter((p) => !derived.contentMatches.includes(p))
  ));

  return {
    next,
    changed: JSON.stringify(next) !== JSON.stringify(manifest),
    contentMatches,
    hostPermissions,
    missing,
    stale,
  };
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
    console.log('usage: node tools/gen-manifest.mjs [--check] [--json]');
    return 0;
  }

  let report;
  let platformCount = 0;
  let file;
  try {
    const registry = loadRegistry();
    platformCount = registry.platforms.length;
    const manifest = loadManifest();
    const derived = deriveManifestArrays(registry);
    report = plan(manifest, derived);
    file = abs(MANIFEST_REL);
  } catch (e) {
    console.error('gen-manifest: ' + (e && e.message || e));
    return 2;
  }

  if (!args.check && report.changed) {
    fs.writeFileSync(file, JSON.stringify(report.next, null, 2) + '\n', 'utf8');
  }

  const result = {
    file: MANIFEST_REL,
    changed: report.changed,
    check: args.check,
    platforms: platformCount,
    contentMatches: report.contentMatches,
    hostPermissions: report.hostPermissions,
    missing: report.missing,
    stale: report.stale,
  };
  if (args.json) console.log(JSON.stringify(result, null, 2));
  else if (args.check) {
    console.log('gen-manifest: ' + (report.changed ? 'DRIFT (run npm run gen:platforms)' : 'OK') +
      ' — matches=' + result.contentMatches.length + ', hosts=' + result.hostPermissions.length);
  } else {
    console.log('gen-manifest: ' + (report.changed ? 'written' : 'unchanged') + ' — ' + MANIFEST_REL);
  }
  return args.check && report.changed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
