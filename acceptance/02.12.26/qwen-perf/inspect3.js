'use strict';
const fs = require('fs');
const zlib = require('zlib');
const p = process.argv[2];
let raw = fs.readFileSync(p);
if (/\.gz$/i.test(p)) raw = zlib.gunzipSync(raw);
const j = JSON.parse(raw.toString('utf8'));
console.log('shared keys:', Object.keys(j.shared).join(', '));
for (const k of ['stackTable', 'frameTable', 'funcTable']) {
  const t = j.shared[k];
  console.log(k, 'schema:', JSON.stringify(t.schema));
  console.log(k, 'first rows:', JSON.stringify(t.data.slice(0, 2)));
}
console.log('stringArray[0..12]:', JSON.stringify(j.shared.stringArray.slice(0, 12)));
const t0 = j.threads[0];
console.log('samples.length:', t0.samples.length, 'stack len:', t0.samples.stack.length, 'timeDeltas len:', t0.samples.timeDeltas.length);
console.log('timeDeltas first 5:', t0.samples.timeDeltas.slice(0, 5), 'sum:', t0.samples.timeDeltas.reduce((a, b) => a + b, 0));
