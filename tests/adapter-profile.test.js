/**
 * Smoke-тест профайлера Фазы 3 (tools/adapter-profile.mjs).
 *
 * Проверяет не цифры (они зависят от машины), а работоспособность контура:
 * все 8 адаптеров загружаются через jsdom/direct-import, контрактные методы
 * измеряются, отчёт имеет ожидаемую структуру.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const EXPECTED = ['qwen', 'gemini', 'chatgpt', 'deepseek', 'aistudio', 'google_search', 'claude', 'perplexity'];

describe('adapter-profile smoke', () => {
  jest.setTimeout(30000);

  test('профайлер строит отчёт по всем DOM-адаптерам', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-profile-'));
    const reportPath = path.join(dir, 'report.json');
    try {
      const result = spawnSync(process.execPath, [
        path.join(ROOT, 'tools', 'adapter-profile.mjs'),
        '--iterations=1',
        '--instrument-iterations=1',
        '--json',
        '--report=' + reportPath,
      ], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 25000,
      });

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(fs.existsSync(reportPath)).toBe(true);

      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      expect(report.schema).toBe('ai-cm-adapter-profile/1');
      expect(report.synthetic).toBe(true);
      expect(report.results.map((r) => r.platform)).toEqual(EXPECTED);

      for (const row of report.results) {
        expect(typeof row.extract.medianMs).toBe('number');
        expect(typeof row.count.medianMs).toBe('number');
        expect(typeof row.fullText.medianMs).toBe('number');
        expect(row.baseHelpers.steps).toBeTruthy();
        expect(row.reextracts.countMessages).toBeGreaterThanOrEqual(0);
        expect(row.reextracts.getFullDialogText).toBeGreaterThanOrEqual(0);
      }
      expect(report.results.find((r) => r.platform === 'qwen').messages).toBe(50);
      expect(report.results.find((r) => r.platform === 'claude').messages).toBe(0);
      expect(report.results.find((r) => r.platform === 'perplexity').messages).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
