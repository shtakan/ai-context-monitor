/**
 * DOM replay fixtures (Qwen audit, фаза 2).
 *
 * Два уровня:
 *  1) самодостаточный CLI-прогон `tools/dom-replay.mjs` — тот же, что в weekly workflow;
 *  2) гигиена корпуса: размер, синтетичность, отсутствие очевидных секретов/email.
 *
 * Это PR-гейт: изменение адаптера или фикстуры без обновления golden падает здесь,
 * а не через неделю в расписании.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CORPUS = path.join(ROOT, 'tests', 'fixtures', 'dom');
const MAX_CORPUS_BYTES = 5 * 1024 * 1024;
const MAX_CASE_BYTES = 1024 * 1024;

function walkJson(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJson(abs, out);
    else if (entry.isFile() && entry.name.endsWith('.json')) out.push(abs);
  }
  return out;
}

function corpusFiles() {
  return walkJson(CORPUS, []).filter((file) => !file.endsWith('.golden.json'));
}

describe('DOM replay fixtures', () => {
  jest.setTimeout(30000);

  test('CLI replay matches every committed golden (K1/K2)', () => {
    const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dom-replay-'));
    const reportPath = path.join(reportDir, 'report.json');
    const result = spawnSync(process.execPath, [
      path.join(ROOT, 'tools', 'dom-replay.mjs'),
      '--json',
      '--report=' + reportPath,
    ], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 25000,
    });

    const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(fs.existsSync(reportPath)).toBe(true);

    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(report.failed).toBe(0);
    expect(report.total).toBeGreaterThanOrEqual(4);
    expect(report.passed).toBe(report.total);
    expect(report.cases.every((c) => c.ok)).toBe(true);
    expect(output).toContain('"failed": 0');
  });

  test('corpus stays small, synthetic and free of obvious personal data', () => {
    const files = corpusFiles();
    expect(files.length).toBeGreaterThanOrEqual(4);

    let total = 0;
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8');
      total += Buffer.byteLength(raw, 'utf8');
      expect(Buffer.byteLength(raw, 'utf8')).toBeLessThan(MAX_CASE_BYTES);

      const fixture = JSON.parse(raw);
      expect(fixture.meta).toBeTruthy();
      expect(fixture.meta.synthetic).toBe(true);
      expect(typeof fixture.bodyOuterHTML).toBe('string');
      expect(fixture.bodyOuterHTML).not.toMatch(/<script\b/i);
      expect(fixture.bodyOuterHTML).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
      expect(fixture.bodyOuterHTML).not.toMatch(/\b(sk|pk)_(live|test)_[A-Za-z0-9]{10,}/);
      expect(fixture.bodyOuterHTML).not.toMatch(/\bBearer\s+[A-Za-z0-9._-]{20,}/);

      const golden = file.replace(/\.json$/, '.golden.json');
      expect(fs.existsSync(golden)).toBe(true);
      const goldenJson = JSON.parse(fs.readFileSync(golden, 'utf8'));
      expect(goldenJson.schema).toBe('ai-cm-dom-replay/1');
      expect(goldenJson.platform).toBe(fixture.meta.platform);
    }
    expect(total).toBeLessThan(MAX_CORPUS_BYTES);
  });
});
