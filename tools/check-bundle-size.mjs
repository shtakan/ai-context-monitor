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
  // 341 B headroom. SW budget stays strict.
  // 2026-12-15: content raised 412 000 -> 420 000 (+8 KB, explicit owner
  // decision after docs/audits/2026-12-15-content-size-audit.md). Content was
  // 406 855 B (headroom 5 145 B) while one release-scale feature (2.5.2) added
  // +7 689 B; this covers ~one such release and leaves ~5.4 KB afterwards.
  // Revisit (lazy platform split, GSA first) if headroom < ~1 KB or a feature
  // needs more than ~5 KB.
  'content.js': 420000,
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
