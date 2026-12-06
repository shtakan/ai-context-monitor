'use strict';
const fs = require('fs');
const zlib = require('zlib');
const p = process.argv[2];
let raw = fs.readFileSync(p);
if (/\.gz$/i.test(p)) raw = zlib.gunzipSync(raw);
const j = JSON.parse(raw.toString('utf8'));
const t = j.threads[0];
console.log('thread keys:', Object.keys(t).join(', '));
for (const k of Object.keys(t)) {
  const v = t[k];
  const kind = Array.isArray(v) ? 'array(' + v.length + ')' : (v && typeof v === 'object' ? 'object{' + Object.keys(v).slice(0, 8).join(',') + '}' : String(v));
  console.log('  ', k, '=', kind);
}
if (t.samples) console.log('samples sample:', JSON.stringify(t.samples).slice(0, 300));
if (t.stackTable) console.log('stackTable schema:', JSON.stringify(t.stackTable).slice(0, 300));
if (t.frameTable) console.log('frameTable sample:', JSON.stringify(t.frameTable).slice(0, 300));
if (t.funcTable) console.log('funcTable sample:', JSON.stringify(t.funcTable).slice(0, 300));
if (t.stringArray) console.log('stringArray len:', t.stringArray.length);
