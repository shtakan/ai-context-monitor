'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const REG = path.join(ROOT, 'core', 'platforms', 'registry.json');

const SCRIPTS = [
  'utils/debug.js',
  'core/deepseek-diag.js',
  'core/deepseek-netsync.js',
  'core/deepseek-refetch.js',
  'core/deepseek-parse.js',
  'core/deepseek-conv.js',
  'core/deepseek-emit.js',
  'core/deepseek-net.js',
  'core/deepseek-ingest.js',
  'core/deepseek-files.js',
  'core/deepseek-sse.js',
  'core/deepseek-intercept.js',
];

function descriptor() {
  const reg = JSON.parse(fs.readFileSync(REG, 'utf8'));
  return reg.platforms.find((p) => p.id === 'deepseek') || null;
}

module.exports = { ROOT, SCRIPTS, descriptor };
