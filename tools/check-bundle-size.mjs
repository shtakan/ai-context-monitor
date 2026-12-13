#!/usr/bin/env node
/**
 * Blocking gate: production bundles must stay within the reviewed budget.
 *
 * The numbers are absolute bytes, measured after `npm run build:prod`.
 * A deliberate growth must update BUDGETS in the same PR; that keeps the
 * bundle-size decision visible instead of silently ratcheting.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BUDGETS = {
  // 2026-12-13: options raised 76 000 -> 78 000. Settings page is not on the
  // startup path; archive index + storage error reporting consumed the old
  // 341 B headroom. Content/SW budgets stay strict.
  'content.js': 412000,
  'background.js': 63000,
  'options.js': 78000,
};

let failed = false;
for (const [file, budget] of Object.entries(BUDGETS)) {
  const path = join('dist', file);
  let size;
  try {
    size = statSync(path).size;
  } catch {
    console.error(`FAIL ${path}: missing (run npm run build:prod first)`);
    failed = true;
    continue;
  }
  const delta = size - budget;
  const suffix = delta > 0 ? `over by ${delta}` : `headroom ${-delta}`;
  console.log(`${delta > 0 ? 'FAIL' : 'OK  '} ${file}: ${size} / ${budget} bytes (${suffix})`);
  if (delta > 0) failed = true;
}

if (failed) {
  console.error('Review the growth and update BUDGETS in tools/check-bundle-size.mjs.');
  process.exit(1);
}
