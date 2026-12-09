#!/usr/bin/env node
/**
 * Blocking gate: the extension must not gain new permissions silently.
 *
 * The allow-list below is the reviewed contract for the Chromium manifest.
 * Any addition or removal fails the gate; a deliberate change must update
 * this file in the same PR. Firefox strips `offscreen` and the BYOK host at
 * build time, so the source manifest is the right anchor.
 */
import { readFileSync } from 'node:fs';

const ALLOWED = {
  permissions: ['notifications', 'offscreen', 'scripting', 'storage'],
  host_permissions: [
    'https://aistudio.google.com/*',
    'https://chat.deepseek.com/*',
    'https://chat.qwen.ai/*',
    'https://chatgpt.com/*',
    'https://claude.ai/*',
    'https://gemini.google.com/*',
    'https://generativelanguage.googleapis.com/*',
    'https://perplexity.ai/*',
    'https://www.google.com/search*',
    'https://www.perplexity.ai/*',
  ],
};

const OPTIONAL_KEYS = ['optional_permissions', 'optional_host_permissions'];

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
let failed = false;

for (const [key, allowed] of Object.entries(ALLOWED)) {
  const actual = Array.isArray(manifest[key]) ? manifest[key] : [];
  const extra = actual.filter((value) => !allowed.includes(value));
  const missing = allowed.filter((value) => !actual.includes(value));
  if (extra.length > 0) {
    console.error(`FAIL ${key}: unexpected ${extra.join(', ')}`);
    failed = true;
  }
  if (missing.length > 0) {
    console.error(`FAIL ${key}: missing ${missing.join(', ')}`);
    failed = true;
  }
}

for (const key of OPTIONAL_KEYS) {
  const value = manifest[key];
  if (Array.isArray(value) && value.length > 0) {
    console.error(`FAIL ${key}: optional permissions must stay empty`);
    failed = true;
  }
}

if (failed) {
  console.error('Review the permission change and update tools/check-manifest-permissions.mjs.');
  process.exit(1);
}

console.log(
  `Manifest permissions OK: ${ALLOWED.permissions.length} permissions, ` +
    `${ALLOWED.host_permissions.length} host permissions.`,
);
