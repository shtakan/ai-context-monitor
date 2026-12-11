'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const REG = path.join(ROOT, 'core', 'platforms', 'registry.json');

const SCRIPTS = [
  'utils/debug.js',
  'core/deepseek/deepseek-diag.js',
  'core/deepseek/deepseek-netsync.js',
  'core/deepseek/deepseek-refetch.js',
  'core/deepseek/deepseek-parse.js',
  'core/deepseek/deepseek-conv.js',
  'core/deepseek/deepseek-emit.js',
  'core/deepseek/deepseek-net.js',
  'core/deepseek/deepseek-ingest.js',
  'core/deepseek/deepseek-files.js',
  'core/deepseek/deepseek-sse.js',
  'core/deepseek/deepseek-intercept.js',
];

function descriptor() {
  const reg = JSON.parse(fs.readFileSync(REG, 'utf8'));
  return reg.platforms.find((p) => p.id === 'deepseek') || null;
}

module.exports = { ROOT, SCRIPTS, descriptor };
