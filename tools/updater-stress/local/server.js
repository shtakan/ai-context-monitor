'use strict';

// Local HTTPS updater endpoint for protocol and interruption tests.
// Serves a manifest and the real MSI; the behaviour is driven by case.json.

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const dir = __dirname;
const pfxPath = process.env.PFX_PATH || path.join(dir, 'local-cert.pfx');
const passphrase = process.env.PFX_PASS || 'qa';
const port = Number(process.env.PORT || 8788);
const msiPath = path.join(dir, 'payload.msi');
const baseManifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const started = Date.now();

function log(message) {
  const t = ((Date.now() - started) / 1000).toFixed(2).padStart(7);
  console.log(`[${t}] ${message}`);
}

function readCase() {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8'));
  } catch {
    return {};
  }
}

function manifestFor(testCase) {
  const manifest = JSON.parse(JSON.stringify(baseManifest));
  if (testCase.version) manifest.version = testCase.version;
  if (testCase.rollout !== undefined) manifest.rollout = testCase.rollout;
  if (testCase.disabled !== undefined) manifest.disabled = testCase.disabled;
  if (testCase.channel) manifest.channel = testCase.channel;
  const platform = manifest.platforms['windows-x86_64'];
  if (testCase.badSignature) platform.signature = platform.signature.slice(0, 40) + 'AAAA';
  if (testCase.sha256) platform.sha256 = testCase.sha256;
  if (testCase.size) platform.size = testCase.size;
  platform.url = `https://127.0.0.1:${port}/payload.msi`;
  return manifest;
}

function streamPayload(req, res, testCase) {
  const stat = fs.statSync(msiPath);
  res.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-length': String(stat.size),
  });
  log(`payload start size=${stat.size} cut=${testCase.cutAfterBytes || 0}`);

  const stream = fs.createReadStream(msiPath, { highWaterMark: 16384 });
  let sent = 0;
  let finished = false;
  let cutting = false;

  const close = (reason) => {
    if (finished) return;
    finished = true;
    log(`payload close reason=${reason} sent=${sent}`);
    stream.destroy();
    if (!res.destroyed) res.destroy();
  };

  req.on('close', () => close('client-closed'));
  res.on('close', () => close('response-closed'));

  stream.on('data', (chunk) => {
    if (finished || cutting) return;

    if (testCase.cutAfterBytes && sent + chunk.length > testCase.cutAfterBytes) {
      cutting = true;
      const part = chunk.subarray(0, Math.max(1, testCase.cutAfterBytes - sent));
      res.write(part);
      sent += part.length;
      log(`CUT after ${sent} bytes`);
      setTimeout(() => close('cut'), 30);
      return;
    }

    sent += chunk.length;
    const writeMore = () => {
      if (finished) return;
      if (!res.write(chunk)) {
        stream.pause();
        res.once('drain', () => stream.resume());
      }
    };

    if (testCase.delayMs) {
      stream.pause();
      setTimeout(() => {
        writeMore();
        if (!finished) stream.resume();
      }, Number(testCase.delayMs));
    } else {
      writeMore();
    }
  });

  stream.on('end', () => {
    if (finished) return;
    finished = true;
    log(`payload end sent=${sent}`);
    res.end();
  });
  stream.on('error', (error) => {
    log(`payload stream error: ${error.message}`);
    close('stream-error');
  });
}

const server = https.createServer(
  { pfx: fs.readFileSync(pfxPath), passphrase },
  (req, res) => {
    const testCase = readCase();
    log(`${req.method} ${req.url} case=${JSON.stringify(testCase)}`);

    if (req.url.startsWith('/latest.json')) {
      if (testCase.status) {
        res.writeHead(Number(testCase.status), { 'content-type': 'text/plain' });
        res.end('simulated status');
        return;
      }
      if (testCase.malformed) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{ "version": "1.3.9", "platforms": ');
        return;
      }
      const body = JSON.stringify(manifestFor(testCase));
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }

    if (req.url.startsWith('/payload.msi')) {
      streamPayload(req, res, testCase);
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  },
);

server.listen(port, '127.0.0.1', () => {
  log(`local updater on https://127.0.0.1:${port}/latest.json`);
});
