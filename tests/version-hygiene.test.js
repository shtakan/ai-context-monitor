/**
 * R-1 (v1.19): версионная гигиена перед упаковкой.
 *
 * Пины source-level (стиль manifest-smoke.test.js / docs-hygiene.test.js) — только чтение:
 *  1) manifest.version === версия ВЕРХНЕЙ записи CHANGELOG.md (парсинг реального файла,
 *     формат Keep a Changelog: «## [x.y.z] - YYYY-MM-DD»); версия — строго литерал 2.5.2,
 *     чтобы пин не «съезжал» молча вслед за манифестом;
 *  2) package.json === package-lock.json (root + packages[""]) === manifest.json;
 *  3) место вывода версии согласовано с манифестом: футер docs/index.html
 *     (и никакого хардкода прежних версий в нём);
 *  4) jsdom-пин: реальный options/options.ts при загрузке рендерит футер «v<версия>»,
 *     взятую из chrome.runtime.getManifest() (сентинел, отличный от версии манифеста, —
 *     хардкод в коде футера такой пин провалит).
 *
 * Код расширения, локали, экспорт и workflow не изменяются — здесь только чтение.
 */
const fs = require('fs');
const { readCore } = require('./helpers/core-src.js');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = function (rel) { return readCore(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8')); };

const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const changelog = read('CHANGELOG.md');
const docsHtml = read('docs/index.html');
const optionsJs = read('options/options.ts');
const optionsHtml = read('options/options.html');

// v78: файл метаданных листинга Edge удалён (Edge Add-ons отложены бессрочно, аппендикс v64 §6)

const HEADING_RE = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/;
const headingOf = function (line) {
  const m = HEADING_RE.exec(line);
  return m ? { raw: line, version: m[1], date: m[2] } : null;
};
const topEntry = headingOf(changelog.split(/\r?\n/).find(function (l) { return l.indexOf('## [') === 0; }));

// Сентинел для jsdom-пина: заведомо не равен ни одной релизной версии проекта.
const SENTINEL_VERSION = '9.9.9-probe';

/* =====================================================================================
 * 1. manifest.json === верхняя запись CHANGELOG.md
 * ===================================================================================== */

describe('R-1: manifest.version синхронизирован с верхней записью CHANGELOG.md', () => {
  test('верхняя запись CHANGELOG парсится и имеет формат Keep a Changelog', () => {
    expect(topEntry).not.toBeNull();
    expect(topEntry.raw).toBe('## [' + topEntry.version + '] - ' + topEntry.date);
  });

  test('manifest.version === версия верхней записи CHANGELOG.md', () => {
    expect(manifest.version).toBe(topEntry.version);
  });

  test('manifest.version === 2.5.2 (литерал: пин не следует за манифестом молча)', () => {
    expect(manifest.version).toBe('2.5.2');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(topEntry.version).toBe('2.5.2');
    // Дата верхней записи — день выпуска 2.5.2 (Gemini history/badge, ChatGPT/Claude init, widget lifecycle).
    expect(topEntry.date).toBe('2026-12-15');
  });

  test('версия монотонна: старшая компонента не ниже прежней (1.18.0)', () => {
    const parts = manifest.version.split('.').map(Number);
    const previous = [1, 18, 0];
    expect(parts.length).toBe(3);
    parts.forEach(function (p) { expect(Number.isInteger(p)).toBe(true); });
    const greater = parts[0] > previous[0] ||
      (parts[0] === previous[0] && (parts[1] > previous[1] ||
      (parts[1] === previous[1] && parts[2] >= previous[2])));
    expect(greater).toBe(true);
  });

  test('CHANGELOG: прежние записи не переписаны; новая 2.5.2 стоит выше 2.4.3, а та — выше 2.4.2, а та — выше 2.4.0, а та — выше 2.2.0, а та — выше 2.1.5, а та — выше 2.1.4, а та — выше 2.0.43, а та — выше 2.0.42, а та — выше 2.0.39, а та — выше 2.0.38, а та — выше 2.0.37, а та — выше 2.0.36, а та — выше 2.0.35, а та — выше 2.0.34, а та — выше 2.0.33, а та — выше 2.0.32, а та — выше 2.0.31, а та — выше 2.0.29, а та — выше 2.0.14, а та — выше 2.0.13, а та — выше 2.0.12, а та — выше 2.0.9, а та — выше 2.0.8, а та — выше 2.0.7, а та — выше 2.0.6, а та — выше 2.0.5, а та — выше 2.0.4, а та — выше 2.0.3, а та — выше 2.0.2, а та — выше 2.0.1, а та — выше 2.0.0, а та — выше 1.19.3 (M-14)', () => {
    const headings = changelog.split(/\r?\n/).filter(function (l) { return l.indexOf('## [') === 0; });
    expect(headings.filter(function (h) { return h.indexOf('## [1.19.3] - 2026-09-13') === 0; }).length).toBe(1);
    expect(headings.filter(function (h) { return h.indexOf('## [1.19.2] - 2026-09-13') === 0; }).length).toBe(1);
    expect(headings.filter(function (h) { return h.indexOf('## [1.19.1] - 2026-09-13') === 0; }).length).toBe(1);
    expect(headings.filter(function (h) { return h.indexOf('## [1.18.0] - 2026-09-12') === 0; }).length).toBe(1);
    const iNew = headings.findIndex(function (h) { return h.indexOf('## [2.5.2]') === 0; });
    const iV243 = headings.findIndex(function (h) { return h.indexOf('## [2.4.3]') === 0; });
    const iV242 = headings.findIndex(function (h) { return h.indexOf('## [2.4.2]') === 0; });
    const iV240 = headings.findIndex(function (h) { return h.indexOf('## [2.4.0]') === 0; });
    const iV220 = headings.findIndex(function (h) { return h.indexOf('## [2.2.0]') === 0; });
    const iV215 = headings.findIndex(function (h) { return h.indexOf('## [2.1.5]') === 0; });
    const iV214 = headings.findIndex(function (h) { return h.indexOf('## [2.1.4]') === 0; });
    const iV2043 = headings.findIndex(function (h) { return h.indexOf('## [2.0.43]') === 0; });
    const iV2042 = headings.findIndex(function (h) { return h.indexOf('## [2.0.42]') === 0; });
    const iV2039 = headings.findIndex(function (h) { return h.indexOf('## [2.0.39]') === 0; });
    const iV2038 = headings.findIndex(function (h) { return h.indexOf('## [2.0.38]') === 0; });
    const iV2037 = headings.findIndex(function (h) { return h.indexOf('## [2.0.37]') === 0; });
    const iV2036 = headings.findIndex(function (h) { return h.indexOf('## [2.0.36]') === 0; });
    const iV2035 = headings.findIndex(function (h) { return h.indexOf('## [2.0.35]') === 0; });
    const iV2034 = headings.findIndex(function (h) { return h.indexOf('## [2.0.34]') === 0; });
    const iV2033 = headings.findIndex(function (h) { return h.indexOf('## [2.0.33]') === 0; });
    const iV2032 = headings.findIndex(function (h) { return h.indexOf('## [2.0.32]') === 0; });
    const iV2029 = headings.findIndex(function (h) { return h.indexOf('## [2.0.29]') === 0; });
    const iV2014 = headings.findIndex(function (h) { return h.indexOf('## [2.0.14]') === 0; });
    const iV2013 = headings.findIndex(function (h) { return h.indexOf('## [2.0.13]') === 0; });
    const iV2012 = headings.findIndex(function (h) { return h.indexOf('## [2.0.12]') === 0; });
    const iV209 = headings.findIndex(function (h) { return h.indexOf('## [2.0.9]') === 0; });
    const iV208 = headings.findIndex(function (h) { return h.indexOf('## [2.0.8]') === 0; });
    const iV207 = headings.findIndex(function (h) { return h.indexOf('## [2.0.7]') === 0; });
    const iV206 = headings.findIndex(function (h) { return h.indexOf('## [2.0.6]') === 0; });
    const iV205 = headings.findIndex(function (h) { return h.indexOf('## [2.0.5]') === 0; });
    const iV204 = headings.findIndex(function (h) { return h.indexOf('## [2.0.4]') === 0; });
    const iV203 = headings.findIndex(function (h) { return h.indexOf('## [2.0.3]') === 0; });
    const iV202 = headings.findIndex(function (h) { return h.indexOf('## [2.0.2]') === 0; });
    const iV201 = headings.findIndex(function (h) { return h.indexOf('## [2.0.1]') === 0; });
    const iV200 = headings.findIndex(function (h) { return h.indexOf('## [2.0.0]') === 0; });
    const iM14 = headings.findIndex(function (h) { return h.indexOf('## [1.19.3]') === 0; });
    const iM12 = headings.findIndex(function (h) { return h.indexOf('## [1.19.2]') === 0; });
    const iPrev = headings.findIndex(function (h) { return h.indexOf('## [1.19.1]') === 0; });
    expect(iNew).toBeGreaterThanOrEqual(0);                  // запись v2.5.2 на месте
    expect(iV243).toBeGreaterThanOrEqual(0);                 // запись v2.4.3 не переписана
    expect(iV242).toBeGreaterThanOrEqual(0);                 // запись v2.4.2 не переписана
    expect(iV240).toBeGreaterThanOrEqual(0);                 // запись v2.4.0 не переписана
    expect(iV220).toBeGreaterThanOrEqual(0);                 // запись v2.2.0 на месте
    expect(iV215).toBeGreaterThanOrEqual(0);                 // запись v2.1.5 не переписана
    expect(iV214).toBeGreaterThanOrEqual(0);                 // запись v2.1.4 не переписана
    expect(iNew).toBeLessThan(iV243);                        // 2.5.2 выше 2.4.3
    expect(iV243).toBeLessThan(iV242);                       // 2.4.3 выше 2.4.2
    expect(iNew).toBeLessThan(iV242);                        // 2.5.2 выше 2.4.2
    expect(iV242).toBeLessThan(iV240);                       // 2.4.2 выше 2.4.0
    expect(iNew).toBeLessThan(iV240);                        // 2.5.2 выше 2.4.0
    expect(iV240).toBeLessThan(iV220);                       // 2.4.0 выше 2.2.0
    expect(iNew).toBeLessThan(iV220);                        // 2.5.2 выше 2.2.0
    expect(iV220).toBeLessThan(iV215);                       // 2.2.0 выше 2.1.5
    expect(iV215).toBeLessThan(iV214);                       // 2.1.5 выше 2.1.4
    expect(iV214).toBeLessThan(iV2043);                      // 2.1.4 выше 2.0.43
    expect(iV2039).toBeGreaterThanOrEqual(0);                // запись v2.0.39 не переписана
    expect(iV2038).toBeGreaterThanOrEqual(0);                // запись v2.0.38 не переписана
    expect(iV2037).toBeGreaterThanOrEqual(0);                // запись v2.0.37 не переписана
    expect(iV2036).toBeGreaterThanOrEqual(0);                // запись v2.0.36 не переписана
    expect(iV2035).toBeGreaterThanOrEqual(0);                // запись v2.0.35 не переписана
    expect(iV2034).toBeGreaterThanOrEqual(0);                // запись v2.0.34 не переписана
    expect(iV2033).toBeGreaterThanOrEqual(0);                // запись v2.0.33 не переписана
    expect(iV2032).toBeGreaterThanOrEqual(0);                // запись v2.0.32 не переписана
    expect(iV2029).toBeGreaterThanOrEqual(0);                // запись v2.0.29 не переписана
    expect(iV2014).toBeGreaterThanOrEqual(0);                // запись v2.0.14 не переписана
    expect(iV2013).toBeGreaterThanOrEqual(0);                // запись v2.0.13 не переписана
    expect(iV2012).toBeGreaterThanOrEqual(0);                // запись v2.0.12 не переписана
    expect(iNew).toBeLessThan(iV2043);                       // 2.1.4 выше 2.0.43
    expect(iV2043).toBeLessThan(iV2042);                     // 2.0.43 выше 2.0.42
    expect(iV2042).toBeLessThan(iV2039);                     // 2.0.42 выше 2.0.39
    expect(iV2039).toBeLessThan(iV2038);                     // 2.0.39 выше 2.0.38
    expect(iV2038).toBeLessThan(iV2037);                     // 2.0.38 выше 2.0.37
    expect(iV2037).toBeLessThan(iV2036);                     // 2.0.37 выше 2.0.36
    expect(iV2036).toBeLessThan(iV2035);                     // 2.0.36 выше 2.0.35
    expect(iV2035).toBeLessThan(iV2034);                     // 2.0.35 выше 2.0.34
    expect(iV2034).toBeLessThan(iV2033);                     // 2.0.34 выше 2.0.33
    expect(iV2033).toBeLessThan(iV2032);                     // 2.0.33 выше 2.0.32
    expect(iV2032).toBeLessThan(iV2029);                     // 2.0.32 выше 2.0.29
    expect(iNew).toBeLessThan(iV2029);                       // 2.1.4 выше 2.0.29 (транзитивно)
    expect(iV2029).toBeLessThan(iV2014);                     // 2.0.29 выше 2.0.14
    expect(iV2014).toBeLessThan(iV2013);                     // 2.0.14 выше 2.0.13
    expect(iV2013).toBeLessThan(iV2012);                     // 2.0.13 выше 2.0.12
    expect(iV2012).toBeLessThan(iV209);                      // 2.0.12 выше 2.0.9
    expect(iV209).toBeLessThan(iV208);                       // 2.0.9 выше 2.0.8
    expect(iV208).toBeLessThan(iV207);                       // 2.0.8 выше 2.0.7
    expect(iV207).toBeLessThan(iV206);                       // 2.0.7 выше 2.0.6
    expect(iV206).toBeLessThan(iV205);                       // 2.0.6 выше 2.0.5
    expect(iV205).toBeLessThan(iV204);                       // 2.0.5 выше 2.0.4
    expect(iV204).toBeLessThan(iV203);                       // 2.0.4 выше 2.0.3
    expect(iV203).toBeLessThan(iV202);                       // 2.0.3 выше 2.0.2
    expect(iV202).toBeLessThan(iV201);                       // 2.0.2 выше 2.0.1
    expect(iV201).toBeLessThan(iV200);                       // 2.0.1 выше 2.0.0
    expect(iV200).toBeLessThan(iM14);                        // 2.0.0 выше 1.19.3
    expect(iM14).toBeLessThan(iM12);                         // запись M-14 не переписана
    expect(iM12).toBeLessThan(iPrev);                        // прежний порядок не переписан
    expect(changelog).toContain('M-14');                     // запись называет свой шаг
    expect(changelog).toContain('with_parent_info');         // и существо фикса (полный набор параметров)
  });
});

describe('R-1: package.json и package-lock.json — та же версия, что в манифесте', () => {
  test('package.json === manifest.json', () => {
    expect(pkg.version).toBe(manifest.version);
  });

  test('package-lock.json: корень и packages[""] совпадают с манифестом', () => {
    expect(lock.version).toBe(manifest.version);
    expect(lock.packages[''].version).toBe(manifest.version);
  });

  test('прежние версии 2.0.8, 2.0.7, 2.0.6, 2.0.5, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.19.3, 1.19.2, 1.19.1 и 1.18.0 в манифесте/пакете/локе не остались', () => {
    [manifest, pkg, lock].forEach(function (doc) {
      expect(JSON.stringify(doc)).not.toContain('1.18.0');
      expect(JSON.stringify(doc)).not.toContain('1.19.1');
      expect(JSON.stringify(doc)).not.toContain('1.19.2');
      expect(JSON.stringify(doc)).not.toContain('1.19.3');
    });
    // 2.0.0/2.0.1/2.0.2/2.0.3/2.0.4/2.0.5/2.0.6/2.0.7 нельзя искать по всему локу: это версии транзитивных зависимостей
    // (convert-source-map, isexe, merge-stream, @tootallnate/once, is-stream и др.) —
    // пин только по корневым полям.
    [manifest, pkg].forEach(function (doc) {
      expect(JSON.stringify(doc)).not.toContain('2.0.0');
      // граница версии: «2.0.15» не должно ловиться как «2.0.1» (префиксная коллизия)
      expect(JSON.stringify(doc)).not.toMatch(/2\.0\.1(?!\d)/);
      // граница версии: «2.0.21» не должно ловиться как «2.0.2»
      expect(JSON.stringify(doc)).not.toMatch(/2\.0\.2(?!\d)/);
      // граница версии: «2.0.39» не должно ловиться как «2.0.3»
      expect(JSON.stringify(doc)).not.toMatch(/2\.0\.3(?!\d)/);
      // граница версии: «2.0.44» не должно ловиться как «2.0.4»
      expect(JSON.stringify(doc)).not.toMatch(/2\.0\.4(?!\d)/);
      expect(JSON.stringify(doc)).not.toContain('2.0.5');
      expect(JSON.stringify(doc)).not.toContain('2.0.6');
      expect(JSON.stringify(doc)).not.toContain('2.0.7');
      expect(JSON.stringify(doc)).not.toContain('2.0.8');
    });
    expect(lock.version).not.toBe('2.0.0');
    expect(lock.packages[''].version).not.toBe('2.0.0');
    expect(lock.version).not.toBe('2.0.1');
    expect(lock.packages[''].version).not.toBe('2.0.1');
    expect(lock.version).not.toBe('2.0.2');
    expect(lock.packages[''].version).not.toBe('2.0.2');
    expect(lock.version).not.toBe('2.0.3');
    expect(lock.packages[''].version).not.toBe('2.0.3');
    expect(lock.version).not.toBe('2.0.4');
    expect(lock.packages[''].version).not.toBe('2.0.4');
    expect(lock.version).not.toBe('2.0.5');
    expect(lock.packages[''].version).not.toBe('2.0.5');
    expect(lock.version).not.toBe('2.0.6');
    expect(lock.packages[''].version).not.toBe('2.0.6');
    expect(lock.version).not.toBe('2.0.7');
    expect(lock.packages[''].version).not.toBe('2.0.7');
    expect(lock.version).not.toBe('2.0.8');
    expect(lock.packages[''].version).not.toBe('2.0.8');
  });
});

/* =====================================================================================
 * 2. Единый источник версии: манифест, а не хардкод
 * ===================================================================================== */

describe('R-1: единый источник версии — chrome.runtime.getManifest().version', () => {
  test('options.ts берёт версию из манифеста (без хардкода версии)', () => {
    expect(optionsJs).toContain('chrome.runtime.getManifest()');
    expect(optionsJs).toContain("versionEl.textContent = 'v' + manifest.version");
    expect(optionsJs).not.toMatch(/versionEl\.textContent\s*=\s*['"]\d/);  // футер не хардкодит версию-число
    expect(optionsHtml).toContain('<span class="version"></span>');        // футер пуст в разметке
    expect(optionsHtml).not.toMatch(/class="version"[^<]*\d+\.\d+\.\d+/);  // версии в разметке нет
  });

  test('футер docs/index.html показывает версию манифеста (не прежнюю и не 1.0.0)', () => {
    expect(docsHtml).toContain('Версия</span> ' + manifest.version);
    expect(docsHtml).not.toContain('Версия</span> 1.0.0');
    expect(docsHtml).not.toContain('Версия</span> 2.0.8');
    expect(docsHtml).not.toContain('Версия</span> 2.0.7');
    expect(docsHtml).not.toContain('Версия</span> 2.0.6');
    expect(docsHtml).not.toContain('Версия</span> 2.0.5');
    // граница версии: «Версия</span> 2.0.44» не должно ловиться как «2.0.4»
    expect(docsHtml).not.toMatch(/Версия<\/span> 2\.0\.4(?!\d)/);
    // граница версии: «Версия</span> 2.0.39» не должно ловиться как «2.0.3»
    expect(docsHtml).not.toMatch(/Версия<\/span> 2\.0\.3(?!\d)/);
    // граница версии: «Версия</span> 2.0.21» не должно ловиться как «2.0.2»
    expect(docsHtml).not.toMatch(/Версия<\/span> 2\.0\.2(?!\d)/);
    // граница версии: «Версия</span> 2.0.15» не должно ловиться как «2.0.1»
    expect(docsHtml).not.toMatch(/Версия<\/span> 2\.0\.1(?!\d)/);
    expect(docsHtml).not.toContain('Версия</span> 1.19.3');
    expect(docsHtml).not.toContain('Версия</span> 1.19.2');
    expect(docsHtml).not.toContain('Версия</span> 1.19.1');
    expect(docsHtml).not.toContain('Версия</span> 1.18.0');
  });

  test('числовые литералы версии остаются только в комментариях (не в исполняемом коде)', () => {
    // static HTML (docs/index.html) обязан нести версию текстом и пиноваться выше;
    // исполняемый код версию не хардкодит — единственный источник chrome.runtime.getManifest().
    const literals = optionsJs.split(/\r?\n/).filter(function (line) {
      return /\d+\.\d+\.\d+/.test(line) && line.trim().indexOf('//') !== 0;
    });
    expect(literals).toEqual([]);
    expect(docsHtml).toContain(manifest.version);
  });
});

/* =====================================================================================
 * 3. jsdom-пин: реальный options.ts рендерит версию из chrome.runtime.getManifest()
 * ===================================================================================== */

describe('R-1: футер options рендерит версию из манифеста (jsdom, реальный options.ts)', () => {
  // Минимальный DOM — тот же набор, что в options-thresholds.test.js / options-stale-home.test.js.
  const OPTIONS_IDS = [
    'stat-site', 'stat-model', 'stat-tokens', 'stat-limit', 'stat-percent', 'stat-source',
    'model-select', 'custom-limit', 'show-widget', 'toggle-api-key',
    'exact-count', 'debugLogs', 'export-md', 'export-json', 'export-pdf', 'export-txt',
    'export-hint', 'stale-warning', 'export-diag', 'reset-limit',
    'aiCmAutoExport', 'aiCmAutoExportPct', 'aiCmAutoExportFmt',
    'aiCmProactive', 'aiCmProactiveNotify',
    'aiCmProactiveLow', 'aiCmProactiveMedium', 'aiCmProactiveHigh',
    'api-key-status', 'api-key-remove'
  ];

  function setupDom() {
    document.body.innerHTML = '';
    OPTIONS_IDS.forEach(function (id) {
      const isNumber = id === 'aiCmProactiveLow' || id === 'aiCmProactiveMedium' || id === 'aiCmProactiveHigh';
      const el = isNumber ? document.createElement('input') : document.createElement('div');
      el.id = id;
      if (isNumber) { el.type = 'number'; }
      document.body.appendChild(el);
    });
    const keyInput = document.createElement('input');
    keyInput.id = 'api-key';
    keyInput.type = 'password';
    document.body.appendChild(keyInput);
    // Реальный футер разметки: пустой span.version, который заполняет options.ts.
    const versionEl = document.createElement('span');
    versionEl.className = 'version';
    document.body.appendChild(versionEl);
  }

  /** chrome-мок с ПОДКОНТРОЛЬНОЙ версией манифеста (сентинел — не релизная версия). */
  function chromeMock(version) {
    return {
      runtime: {
        getManifest: function () { return { version: version }; },
        getURL: function () { return 'print.html'; },
        lastError: null,
        sendMessage: function () { }
      },
      storage: {
        sync: { get: function (keys, cb) { cb({}); }, set: function () { } },
        local: {
          get: function (keys, cb) { if (typeof cb === 'function') cb({}); },
          getKeys: function (cb) { cb([]); },
          set: function (obj, cb) { if (cb) cb(); },
          remove: function (keys, cb) { if (cb) cb(); }
        },
        session: {
          get: function () { return Promise.resolve({}); },
          set: function () { return Promise.resolve(); },
          remove: function () { return Promise.resolve(); }
        },
        onChanged: { addListener: function () { } }
      },
      tabs: {
        query: function (q, cb) { cb([]); },
        create: function () { },
        sendMessage: function (a, b, cb) { if (typeof cb === 'function') cb(undefined); }
      }
    };
  }

  beforeEach(function () {
    jest.resetModules();                       // повторное исполнение options.ts в каждом тесте
    document.body.innerHTML = '';
    setupDom();
    window.buildReferenceText = require('./helpers/load-esm.js').loadEsm('utils/buildReferenceText.ts');
    window.AiCmExportBuilders = require('./helpers/load-esm.js').loadEsmGlobal('utils/export-text-builders.ts', 'AiCmExportBuilders');
  });

  afterEach(function () {
    document.body.innerHTML = '';
    delete global.chrome;
  });

  test('футер рендерит «v» + версию из chrome.runtime.getManifest() (сентинел ≠ версия манифеста)', () => {
    expect(SENTINEL_VERSION).not.toBe(manifest.version);      // пин не вакуумный
    global.chrome = chromeMock(SENTINEL_VERSION);
    require('./helpers/load-options.js').loadOptions();
    expect(document.querySelector('.version').textContent).toBe('v' + SENTINEL_VERSION);
  });

  test('подмена версии манифеста переносится в футер (источник — манифест, не литерал)', () => {
    const other = '7.7.7-test';
    global.chrome = chromeMock(other);
    require('./helpers/load-options.js').loadOptions();
    expect(document.querySelector('.version').textContent).toBe('v' + other);
    // литерала версии в коде футера нет — только 'v' + manifest.version
    expect(optionsJs).not.toContain(other);
  });

  test('в манифесте версия реальная, а не сентинел/пустое значение', () => {
    expect(manifest.version).not.toBe(SENTINEL_VERSION);
    expect(manifest.version.length).toBeGreaterThan(0);
  });
});
