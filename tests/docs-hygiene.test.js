/**
 * C-8 / C-11 (M-6, v1.19): гигиена документации и доступность руководства из расширения.
 *
 * Пины source-level (стиль privacy.test.js / audit-r3-silent-catch-logs):
 *  1) README.md — датированный снимок тестов, 5 живых превью из docs/screenshots/,
 *     раздел «Microsoft Edge (Chromium)», ссылка на privacy/privacy.html;
 *  1a) README.en.md — полная английская версия README и взаимные ссылки в шапке
 *     (A-1, вариант A: два файла в корне) — блок пинов в конце файла;
 *  2) docs/TESTS.md — тот же датированный снимок, что в README (без старых 14/159);
 *  3) docs/index.html — футер с версией из manifest.json (без «1.0.0»), все 5 <img>
 *     указывают на реально существующие файлы по относительным путям;
 *  4) options — ссылка «Помощь» (id="help-link") рядом с политикой: разметка
 *     target="_blank"/rel="noopener", chrome.tabs.create(getURL('docs/index.html')),
 *     preventDefault, стиль как у #privacy-link, маркер // v1.19 (M-6);
 *  5) release.yml — Chrome ZIP собирает tools/package-chrome.mjs из dist/, а
 *     пост-шаги проверяют фактический архив (запрещённые пути + docs/index.html).
 *
 * Существующие тесты и код расширения (core/, utils/, adapters/, manifest.json,
 * privacy/privacy.html) не изменяются — здесь только чтение.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const abs = function (rel) { return path.join(ROOT, rel); };
const read = function (rel) { return fs.readFileSync(abs(rel), 'utf8'); };

const readme = read('README.md');
const readmeEn = read('README.en.md');   // A-1 (вариант A): EN-версия в корне
const testsDoc = read('docs/TESTS.md');
const indexHtml = read('docs/index.html');
const optionsHtml = read('options/options.html');
const optionsJs = read('options/options.ts');
const optionsCss = read('options/options.css');
const releaseYml = read('.github/workflows/release.yml');
const packageChromeSrc = read('tools/package-chrome.mjs');
const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const changelog = read('CHANGELOG.md');

// O-53: PROJECT_HANDOFF.md — главный документ состояния, который до сих пор не
// покрывала ни одна проверка (CRLF-предупреждения, BOM и loneLF ловились руками).
// Здесь только чтение: сам handoff и код продукта не меняются.
const handoffBuf = fs.readFileSync(abs('PROJECT_HANDOFF.md'));   // Buffer — для BOM и размера
const handoff = handoffBuf.toString('utf8');

// O-53 (split handoff, три эшелона): аппендиксы вынесены в docs/HANDOFF_ARCHIVE.md
// байт-в-байт — эшелон 1 (v1–v89, архивные строки 1–3 913), эшелон 2 (v90–v114,
// перенос выполнен аппендиксом v118) и эшелон 3 (v115–v128, перенос 2026-11-10);
// в активном файле остались v129 и далее. Постоянный раздел «Правила парсинга и
// приёмки» в перенос не входит — живое правило не архивируется (прецедент v118).
// Статусные строки живут в РАЗНЫХ файлах (текущий прогон — активный,
// исторический максимум — архив), поэтому проверки «ровно одна» считаются по
// corpus. Склейка handoff + '\n' + archive не создаёт ложных форм счётчиков:
// каждая строка остаётся целой и обе границы индексов берутся из corpus.
const archiveBuf = fs.readFileSync(abs('docs/HANDOFF_ARCHIVE.md'));   // Buffer — для BOM и размера
const archive = archiveBuf.toString('utf8');
const corpus = handoff + '\n' + archive;

// O-53: единый список документов под проверкой кодировки. Явный массив, а не
// две разрозненные проверки, — новый документ гигиены попадает в покрытие
// одной строкой и выпасть из него незаметно уже не может.
//   rel  — путь относительно корня репозитория (для сообщений об ошибке);
//   buf  — сырые байты (BOM и строгая UTF-8-валидность);
//   text — декодированный текст (нормализация EOL).
const ENCODED_DOCS = [
  { rel: 'PROJECT_HANDOFF.md', buf: handoffBuf, text: handoff },
  { rel: 'docs/HANDOFF_ARCHIVE.md', buf: archiveBuf, text: archive }
];

// v118 R1: гейт размера архива. Потолок, а не цель: 8000 строк и 1 МБ оставляют
// запас над текущими ~6,4 тыс. строк / ~0,99 МБ, но не дают файлу расти
// бесконечно — при превышении тест напомнит про tools/split-handoff.js.
// ВНИМАНИЕ: после эшелона 3 запас по байтам ~57 КБ, поэтому следующий массовый
// перенос (≈14 аппендиксов) в текущий лимит уже не поместится — лимит поднимается
// осознанным решением, а не «на глаз».
const MAX_ARCHIVE_LINES = 8000;
const MAX_ARCHIVE_BYTES = 1048576;   // 1 МБ

// O-53 (вариант б1): две независимые сущности счётчиков handoff —
//   «текущий прогон» (обновляется синхронно с фактом) и
//   «исторический максимум» (рекорд зелёных прогонов, не падает при удалении тестов).
// Исторический максимум НЕ обязан быть ≤ текущего: удаление тестов снижает текущее
// число и регрессом не является — прежнее сравнение current >= max снято осознанно.
// TESTS_RE/HIST_MAX_RE — без флага `g` (извлечение единственного совпадения);
// *_G-копии — только для подсчёта вхождений.
const TESTS_RE = /- \*\*Тесты:\s*(\d+) suites \/ (\d+) passed \/ (\d+) skipped \/ (\d+) failed\*\*/;
const HIST_MAX_RE = /- \*\*Исторический максимум:\s*(\d+) suites \/ (\d+) passed \/ (\d+) skipped \/ (\d+) failed\*\*/;
const TESTS_RE_G = new RegExp(TESTS_RE.source, 'g');
const HIST_MAX_RE_G = new RegExp(HIST_MAX_RE.source, 'g');

// «as of v2.0.8 (2026-09-17): 90 suites / 1535 tests» — формат пина без точных чисел.
const SNAPSHOT_RE = /as of v\d+\.\d+\.\d+ \(\d{4}-\d{2}-\d{2}\): \d+ suites \/ \d+ tests/;
const STALE_COUNTERS = ['14 suites / 159 tests', '14 suites/159 tests'];

const countOccurrences = function (haystack, needle) {
  return haystack.split(needle).length - 1;
};

describe('C-8: README.md — актуальная документация', () => {
  test('датированный снимок тестов вместо устаревших счётчиков 14/159', () => {
    expect(readme).toMatch(SNAPSHOT_RE);
    STALE_COUNTERS.forEach(function (stale) {
      expect(readme).not.toContain(stale);
    });
  });

  test('секция Screenshots: не менее 5 относительных ссылок docs/screenshots/', () => {
    expect(countOccurrences(readme, 'docs/screenshots/')).toBeGreaterThanOrEqual(5);
  });

  test('все 5 превью подключены относительным путём и файлы существуют', () => {
    const images = [];
    const re = /!\[[^\]]*\]\(([^)]+)\)/g;
    let m;
    while ((m = re.exec(readme)) !== null) {
      if (m[1].indexOf('docs/screenshots/') === 0) images.push(m[1].trim());
    }
    const expected = [
      'docs/screenshots/gemini-yellow.png',
      'docs/screenshots/chatgpt-red.png',
      'docs/screenshots/google-search-popup.png',
      'docs/screenshots/claude.png',
      'docs/screenshots/perplexity.png'
    ];
    expected.forEach(function (rel) {
      expect(images).toContain(rel);
      expect(fs.existsSync(abs(rel))).toBe(true);
      expect(fs.statSync(abs(rel)).size).toBeGreaterThan(10000);
    });
    expect(images.length).toBeGreaterThanOrEqual(5);
    // никаких абсолютных/внешних URL среди превью
    expect(images.filter(function (src) { return /^(https?:)?\/\//i.test(src); })).toEqual([]);
  });

  test('есть раздел «Microsoft Edge (Chromium)» с edge://extensions и Edge Add-ons', () => {
    expect(readme).toMatch(/^##\s+Microsoft Edge \(Chromium\)\s*$/m);
    expect(readme).toContain('edge://extensions');
    expect(readme).toContain('Edge Add-ons');
    expect(readme).toContain('Manifest V3');
  });

  test('секция Privacy ссылается на privacy/privacy.html', () => {
    // A-1: README.md — русский основной файл, поэтому заголовок секции локализован.
    // Пин не ослаблен: секция и ссылка на политику обязательны в любом из двух языков.
    expect(readme).toMatch(/## (Privacy|Приватность)/);
    expect(readme).toContain('(privacy/privacy.html)');
    expect(fs.existsSync(abs('privacy/privacy.html'))).toBe(true);
  });
});

describe('C-11: docs/TESTS.md — тот же датированный снимок', () => {
  test('снимок совпадает по формату с README и не содержит старых чисел', () => {
    expect(testsDoc).toMatch(SNAPSHOT_RE);
    STALE_COUNTERS.forEach(function (stale) {
      expect(testsDoc).not.toContain(stale);
    });
    const readmeSnapshot = readme.match(SNAPSHOT_RE)[0];
    expect(testsDoc).toContain(readmeSnapshot);
  });
});

describe('C-11: docs/index.html — версия футера и живые скриншоты', () => {
  test('футер содержит версию manifest.json и не содержит «1.0.0»', () => {
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html');
    const footer = doc.querySelector('.footer');
    expect(footer).not.toBeNull();
    const text = footer.textContent;
    expect(text).not.toContain('1.0.0');
    expect(text).toContain('Версия ' + manifest.version);
    expect(indexHtml).not.toContain('Версия 1.0.0');
  });

  test('версия согласована: manifest.json === package.json', () => {
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test('все 5 <img> указывают на существующие файлы (relative paths)', () => {
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html');
    const imgs = Array.from(doc.querySelectorAll('.screenshots img'));
    expect(imgs.length).toBe(5);
    imgs.forEach(function (img) {
      const src = (img.getAttribute('src') || '').trim();
      expect(src).toMatch(/^screenshots\/[a-z0-9-]+\.png$/);
      expect(/^(https?:)?\/\//i.test(src)).toBe(false);
      expect(src.indexOf('../')).toBe(-1);
      expect(fs.existsSync(path.join(ROOT, 'docs', src))).toBe(true);
      expect((img.getAttribute('alt') || '').length).toBeGreaterThan(0);
    });
    const captions = Array.from(doc.querySelectorAll('.screenshots .caption'))
      .map(function (el) { return el.textContent.trim(); })
      .filter(Boolean);
    expect(captions.length).toBe(5);
  });
});

describe('M-6: options — руководство доступно из установленного расширения', () => {
  test('options.html: id="help-link" рядом с id="privacy-link" в футере', () => {
    expect(optionsHtml).toContain('id="help-link"');
    expect(optionsHtml).toContain('id="privacy-link"');
    const doc = new DOMParser().parseFromString(optionsHtml, 'text/html');
    const help = doc.querySelector('.footer #help-link');
    expect(help).not.toBeNull();
    expect(help.getAttribute('target')).toBe('_blank');
    expect(help.getAttribute('rel')).toBe('noopener');
    expect(help.textContent.trim()).toBe('Помощь');
    expect(help.getAttribute('href')).toBe('../docs/index.html');
    // политика конфиденциальности не тронута
    const privacy = doc.querySelector('.footer #privacy-link');
    expect(privacy).not.toBeNull();
    expect(privacy.getAttribute('href')).toBe('privacy/privacy.html');
  });

  test('options.html: файл руководства реально лежит в пакете по пути из getURL', () => {
    expect(fs.existsSync(abs(path.join('docs', 'index.html')))).toBe(true);
    expect(optionsHtml).toContain('../docs/index.html');
  });

  test('options.ts: клик открывает docs/index.html через chrome.tabs.create + getURL', () => {
    expect(optionsJs).toContain('// v1.19 (M-6)');
    expect(optionsJs).toContain("document.getElementById('help-link')");
    expect(optionsJs).toContain("chrome.tabs.create({ url: chrome.runtime.getURL('docs/index.html') })");
    expect(optionsJs).toContain('e.preventDefault();');
    // обработчик политики не изменён
    expect(optionsJs).toContain("chrome.tabs.create({ url: chrome.runtime.getURL('privacy/privacy.html') })");
  });

  test('options.css: #help-link стилизован как #privacy-link (цвет + hover-подчёркивание)', () => {
    const block = optionsCss.match(/#help-link\s*\{[^}]*\}/);
    expect(block).not.toBeNull();
    expect(block[0]).toContain('font-size: 11px');
    expect(block[0]).toContain('color: #a78bfa');
    expect(block[0]).toContain('text-decoration: none');
    const hover = optionsCss.match(/#help-link:hover\s*\{[^}]*\}/);
    expect(hover).not.toBeNull();
    expect(hover[0]).toContain('text-decoration: underline');
    expect(optionsCss).toContain('#privacy-link {');
  });
});

describe('M-6: release.yml — руководство в ZIP и контроль состава пакета', () => {
  // P2-4: Chrome ZIP собирает tools/package-chrome.mjs из dist/. Это тот же
  // артефакт, что проверяется локально `npm run release:package`; прежний
  // git-grep-конвейер удалён.
  function createZipStep() {
    const create = releaseYml.indexOf('name: Create ZIP');
    const verify = releaseYml.indexOf('name: Verify ZIP integrity');
    expect(create).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(create);
    return releaseYml.slice(create, verify);
  }

  test('Create ZIP собирает tools/package-chrome.mjs из dist/', () => {
    const step = createZipStep();
    expect(step).toContain('node tools/package-chrome.mjs');
    expect(step).toContain('--dist dist');
    expect(step).toContain('--out "ai-context-monitor-v${VERSION}.zip"');
    expect(step).not.toContain('git ls-files');
    expect(step).not.toContain('xargs zip');
    expect(releaseYml).not.toContain('grep -zvE');
    // workflow и локальный скрипт не должны разъехаться
    expect(pkg.scripts['release:package']).toContain('tools/package-chrome.mjs');
  });

  test('пост-шаг печатает состав ZIP и падает на tests/, node_modules/, .git/, package-lock.json', () => {
    expect(releaseYml).toContain('Verify ZIP contents');
    const start = releaseYml.indexOf('Verify ZIP contents');
    const end = releaseYml.indexOf('Upload to release');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const step = releaseYml.slice(start, end);

    expect(step).toContain('unzip -l');          // листинг состава пакета
    expect(step).toContain('unzip -Z1');         // машинный список путей для проверки
    expect(step).toContain('exit 1');            // падение
    expect(step).toContain('::error::');
    expect(step).toMatch(/\(tests\|node_modules\|\\\.git\)\//);   // запрещённые каталоги
    expect(step).toContain('package-lock\\.json');                 // запрещённый lock-файл
    expect(step).toContain("grep -qx 'docs/index.html'");          // руководство обязано быть в пакете
  });

  test('порядок шагов: Create ZIP -> Verify ZIP contents -> Upload to release', () => {
    const create = releaseYml.indexOf('name: Create ZIP');
    const verify = releaseYml.indexOf('Verify ZIP contents');
    const upload = releaseYml.indexOf('Upload to release');
    expect(create).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(create);
    expect(upload).toBeGreaterThan(verify);
  });

  // LOW-5 (аудит перед релизом): README.md в пакет НЕ входит. Источник пакета —
  // dist/, поэтому .md и служебные файлы репозитория туда не попадают; tool
  // добавляет только LICENSE. Офлайн-руководство — docs/index.html.
  test('LOW-5: README.md не в ZIP — пакет строится из dist/, а не из дерева репозитория', () => {
    const step = createZipStep();
    expect(step).toContain('tools/package-chrome.mjs');
    expect(step).not.toContain('README');
    expect(packageChromeSrc).toContain('buildTreeEntries(root, dist');
    expect(packageChromeSrc).toContain("path.join(root, 'LICENSE')");
    expect(releaseYml).toContain('docs/index.html');
  });

  // tsconfig.strict.json / tsconfig.chrome.json и build.mjs — dev-файлы
  // репозитория; пакет строится из dist/, поэтому они в ZIP не попадают.
  test('dev-конфиги и сборщик не в ZIP: источник пакета — dist/', () => {
    const step = createZipStep();
    expect(step).not.toContain('tsconfig');
    expect(step).toContain('node tools/package-chrome.mjs');
    expect(packageChromeSrc).toContain("path.join(root, 'dist')");
    expect(packageChromeSrc).toContain('buildTreeEntries(root, dist');
  });
});

describe('O-53: PROJECT_HANDOFF.md — гигиена кодировки и статусных чисел', () => {
  test('кодировка: без BOM, переводы строк нормализуются без одиночных CR', () => {
    // Проверки идут по списку ENCODED_DOCS: активный handoff и архив проходят
    // одни и те же пины, поэтому расхождение покрытия между ними исключено.
    ENCODED_DOCS.forEach(function (doc) {
      expect(doc.buf.length).toBeGreaterThan(100000);   // осмысленный объём, а не заглушка
      const hasBom = doc.buf[0] === 0xEF && doc.buf[1] === 0xBB && doc.buf[2] === 0xBF;
      expect(hasBom).toBe(false);
      // Строгая UTF-8-валидность — то, что раньше ловилось только руками: битая
      // последовательность декодируется в U+FFFD и/или не переживает обратную
      // сборку байт-в-байт. Пин на один BOM такие файлы пропускал.
      expect(doc.text).not.toContain('\uFFFD');
      expect(Buffer.from(doc.text, 'utf8').equals(doc.buf)).toBe(true);
    });
    // EOL намеренно НЕ пинится жёстко: .gitattributes держит eol=lf, поэтому в рабочей
    // копии Windows файл честно CRLF, а на Linux/CI — LF. Пин на loneLF/loneCR фиксировал
    // бы средство (рабочую копию), а не требование, и падал бы на CI при зелёном локально.
    // corpus покрывает оба файла: одиночный CR недопустим ни в активном, ни в архиве.
    expect(corpus.replace(/\r\n/g, '\n')).not.toContain('\r');
  });

  test('статусные строки «- **Тесты:» и «- **Исторический максимум:» — ровно по одной', () => {
    const currentLines = corpus.split(/\r?\n/).filter(function (l) {
      return l.indexOf('- **Тесты:') === 0;
    });
    const histMaxLines = corpus.split(/\r?\n/).filter(function (l) {
      return l.indexOf('- **Исторический максимум:') === 0;
    });
    expect(currentLines).toHaveLength(1);   // текущий прогон ровно один
    expect(histMaxLines).toHaveLength(1);   // исторический максимум ровно один
    expect(currentLines[0]).toMatch(TESTS_RE);
    expect(histMaxLines[0]).toMatch(HIST_MAX_RE);
    // и нигде больше полной формы этих двух строк нет (одна — текущая, одна — рекорд)
    expect(corpus.match(TESTS_RE_G) || []).toHaveLength(1);
    expect(corpus.match(HIST_MAX_RE_G) || []).toHaveLength(1);
    // Полнота корпуса (аппендексы v118 и эшелон 3): переносы v90–v114 и v115–v128
    // в архив и граница «архив ↔ активный файл» не должны терять ни одного аппендикса.
    // 124 = 114 в архиве (75 эшелон 1 + 25 эшелон 2 + 14 эшелон 3, v115–v128)
    //      + 10 в активном (v129–v138);
    // постановка называла 103 — это счёт ДО вставки тела v118 (см. аппендикс v118 §3),
    // затем +v119 (матрица стандартов), +v120 (закрытие документационных residual),
    // +v121 (ESM-миграция, Фаза 2 Roadmap), +v122 (ESM-миграция MAIN-world утилит)
    // и +v123 (ESM Phase 2: 6 утилит и фикс GSA), +v124 (релиз v2.0.41),
    // +v125 (завершение ESM Фазы 2 и релиз v2.0.42),
    // +v126 (регрессия realtime-бейджа Gemini: полная база + bounded DOM-хвост, фикс vf5),
    // +v127 (Фаза 3 завершена: декомпозиция ядра, очистка 314 строк и релиз v2.0.43),
    // +v128 (Step 14: 15 __bind-блоков сгруппированы в одну секцию; фикс inline-позиции
    //        меток [Image] в экспорте Perplexity — ядро 1164 строки),
    // +v129 (Фаза 1 TypeScript закрыта для utils/: 17 модулей на .ts, esbuild-трансформер
    //        Jest и classic IIFE из .ts; фиксы приёмки onfreeze / gpt-6 / кап вложений),
    // +v130 (Фаза 1 TypeScript закрыта для adapters/: 9 файлов на .ts, сборщик
    //        резолвит .ts-источники под именами .js; фикс live-обновления бейджа
    //        Claude после SPA-перехода — activeRefresh строит адрес из lastOrgPrefix),
    // +v131 (Фаза 1 TypeScript закрыта для core/: 7 файлов / 10 717 строк на .ts,
    //        EOF-блоки типов держат номера строк кода, SW `background.ts`; фикс
    //        метрики Gemini — метка капа не списывает вес вложения из пула),
    // +v132 (релиз v2.1.0: полная миграция на TypeScript зафиксирована в handoff;
    //        релиз `5660f9f`, тег v2.1.0, Release ZIP #49),
    // +v133 (закрытие техдолга: 492 предупреждения ESLint сведены к 0, T1 и п.8
    //        аудита закрыты; спайк MAIN-мира закрепил JS/JSDoc (Вариант В);
    //        фикс модели Gemini — приоритет DOM над сетью, разрыв петли слага),
    // +v134 (релиз v2.1.1: версия 2.1.1 во всех точках вывода, секция CHANGELOG
    //        [2.1.1], 7 версионных пинов, 0 предупреждений ESLint),
    // +v135 (закрытие R1: единый снимок lastTokensSnapshot — бейдж, шапка файла и
    //        GET_STATS читают одно число; порядок resync -> flush в loader-stop),
    // +v136 (релиз v2.1.2: снимок-консистентность S1–S6, BUG-C/BUG-C-2, GSA BUG-D…G,
    //        Qwen MCP; тег v2.1.2, GitHub Release и AMO),
    // +v137 (релиз v2.1.3 + quality-трек: GSA BUG-H/I/J/K/L, Qwen BUG-02,
    //        strict TS adapters/utils/core, @types/chrome, контракты сообщений,
    //        options.ts checkJs, архив RELEASE_CHECKLIST; тег v2.1.3, AMO 2.1.3),
    // +v138 (релиз v2.1.4: GSA BUG-M/N/H/O/P — settle, покрытие вопросов DOM,
    //        порядок folif по DOM, fill-only добор; тег v2.1.4, Release ZIP #53),
    expect((corpus.match(/^## Аппендикс v\d+/gm) || []).length).toBe(124);
    // Тест читает ОБА файла (эшелон 3): сумма заголовков по файлам совпадает с общим
    // пином, оба файла непусты, номера версий не дублируются — иначе один аппендикс
    // мог бы «переехать» в архив дважды или потеряться при слиянии. Жёстких пинов
    // 7/114 нет: новый аппендикс добавляется в активный файл и не ломает проверку.
    const activeNums = (handoff.match(/^## Аппендикс v(\d+)/gm) || []).map(function (h) {
      return Number(h.replace(/\D/g, ''));
    });
    const archiveNums = (archive.match(/^## Аппендикс v(\d+)/gm) || []).map(function (h) {
      return Number(h.replace(/\D/g, ''));
    });
    expect(handoff.length).toBeGreaterThan(0);
    expect(archive.length).toBeGreaterThan(0);
    expect(activeNums.length + archiveNums.length).toBe(124);
    expect(activeNums.length).toBeGreaterThan(0);   // активный файл не пуст аппендиксами
    expect(archiveNums.length).toBeGreaterThan(0);  // архив не пуст аппендиксами
    const allNums = activeNums.concat(archiveNums);
    expect(new Set(allNums).size).toBe(allNums.length); // ни одной версии дважды
  });

  test('размер: docs/HANDOFF_ARCHIVE.md ≤ 8000 строк и ≤ 1 МБ (v118 R1)', () => {
    const lines = archive.split(/\r?\n/).length;
    const bytes = Buffer.byteLength(archive, 'utf8');
    // Jest не принимает сообщение вторым аргументом expect («Expect takes at most
    // one argument»), поэтому подсказка вынесена в отдельную проверку — она
    // попадает в вывод только при реальном превышении лимита.
    if (lines > MAX_ARCHIVE_LINES || bytes > MAX_ARCHIVE_BYTES) {
      throw new Error('HANDOFF_ARCHIVE.md превысил лимит; запустите tools/split-handoff.js'
        + ' (сейчас: ' + lines + ' строк / ' + bytes + ' B)');
    }
    expect(lines).toBeLessThanOrEqual(MAX_ARCHIVE_LINES);
    expect(bytes).toBeLessThanOrEqual(MAX_ARCHIVE_BYTES);
  });

  test('семантика: «текущий прогон» и «исторический максимум» — независимые сущности (O-53)', () => {
    // б1: текущий счётчик синхронен факту, исторический максимум — рекорд зелёных
    // прогонов. Рекорд НЕ является полом для текущего: удаление тестов снижает
    // текущее число, и это не регресс (прежнее сравнение current >= max штрафовало
    // работу). Здесь проверяются формат, валидность чисел и непустота истории.
    const currentMatch = TESTS_RE.exec(corpus);
    expect(currentMatch).not.toBeNull();
    const histMaxMatch = HIST_MAX_RE.exec(corpus);
    expect(histMaxMatch).not.toBeNull();

    const current = currentMatch.slice(1).map(Number);
    const histMax = histMaxMatch.slice(1).map(Number);
    expect(current).toHaveLength(4);
    expect(histMax).toHaveLength(4);
    current.concat(histMax).forEach(function (n) {
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);   // валидное неотрицательное число
    });

    // История для пола — все прочие полные формы счётчиков по телу handoff,
    // КРОМЕ обеих исключённых строк: текущей «- **Тесты:» (обновляемой) и
    // рекорда «- **Исторический максимум:». Обе строки уникальны.
    const excluded = [
      [currentMatch.index, currentMatch.index + currentMatch[0].length],
      [histMaxMatch.index, histMaxMatch.index + histMaxMatch[0].length]
    ];
    // Захватываем ЧЕТЫРЕ группы: без `failed` нельзя отличить зелёный прогон
    // от прогона с падениями, а именно это и отделяет cleanHistory ниже.
    const history = [];
    const counterRe = /(\d+) suites \/ (\d+) passed \/ (\d+) skipped \/ (\d+) failed/g;
    let m;
    while ((m = counterRe.exec(corpus)) !== null) {
      const inExcluded = excluded.some(function (r) { return m.index >= r[0] && m.index < r[1]; });
      if (inExcluded) continue;   // текущее и рекорд — не история
      history.push([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
    }
    expect(history.length).toBeGreaterThanOrEqual(20);   // история счётчиков не вычищена

    // Пол берётся ТОЛЬКО по зелёным прогонам (failed === 0). Осознанно упавший
    // прогон не должен задавать планку: иначе осознанное падение пина роняет
    // O-53 повторно. Не-зелёные прогоны остаются в истории (и в инварианте >= 20).
    const cleanHistory = history.filter(function (c) { return c[3] === 0; });
    expect(cleanHistory.length).toBeGreaterThanOrEqual(20);   // зелёных прогонов достаточно для пола
  });

  test('версия: handoff === manifest.json === package.json, упоминание ровно одно', () => {
    const mentions = handoff.match(/Версия:\s*\d+\.\d+\.\d+/g) || [];
    expect(mentions).toHaveLength(1);
    const handoffVersion = mentions[0].match(/Версия:\s*(\d+\.\d+\.\d+)/)[1];
    // Релизный коммит бампает манифест первым, а handoff синхронизируется
    // отдельным аппендиксом. Отставание допускается ровно на один релиз:
    // handoff обязан называть либо текущую версию, либо версию предыдущей
    // записи CHANGELOG — произвольная/устаревшая версия по-прежнему падает.
    const releases = changelog.split(/\r?\n/)
      .filter(function (l) { return l.indexOf('## [') === 0; })
      .map(function (l) { return l.match(/## \[(\d+\.\d+\.\d+)\]/)[1]; });
    expect([manifest.version, releases[1]]).toContain(handoffVersion);
    expect(pkg.version).toBe(manifest.version);
  });
});

// ---------------------------------------------------------------------------
// A-1 (v-README-i18n): двуязычный README — ЗАФИКСИРОВАННЫЙ ВАРИАНТ A.
//
// Пины ниже закрывают решение, принятое явно и осознанно: в корне лежат ДВА
// файла — README.md (русский, основной: GitHub рендерит именно его) и
// README.en.md (полная английская версия), со взаимными ссылками в шапке.
// Альтернативы отклонены: вариант Б (один файл с языковым переключателем на
// docs/index.html) отправляет англоязычного читателя в HTML-фолбэк, а вариант В
// (перевод всего в _locales) не покрывает corpus README на GitHub.
//
// Источник данных — только ROOT-относительные пути: read()/abs() из шапки файла
// (fs.readFileSync(__dirname/..)), никаких абсолютных URL, сети и загрузок.
// Скриншоты/видео проверяются на существование по тем же относительным путям,
// поэтому пин самодостаточен и одинаково работает в офлайне на Linux и Windows.
// ---------------------------------------------------------------------------
describe('A-1: README.md + README.en.md — вариант A (два файла в корне)', () => {
  const FENCED_RE = /^```[\s\S]*?^```/gm;
  const INLINE_RE = /`([^`\n]+)`/g;

  const fencedBlocks = function (text) { return text.match(FENCED_RE) || []; };
  const inlineSpans = function (text) {
    const out = [];
    let m;
    INLINE_RE.lastIndex = 0;
    while ((m = INLINE_RE.exec(text)) !== null) out.push(m[1]);
    return Array.from(new Set(out)).sort();
  };
  const relativeAssetLinks = function (text) {
    return (text.match(/\]\(([^)#]+)\)/g) || [])
      .map(function (s) { return s.slice(2, -1); })
      .filter(function (s) { return /^(docs|privacy|LICENSE|\.\.\/)/.test(s); })
      .sort();
  };

  test('P1/P2: взаимные ссылки в шапке каждого файла, ровно по одной', () => {
    const head = function (text) { return text.split(/\r?\n/).slice(0, 4).join('\n'); };
    expect(readme).toContain('](README.en.md)');
    expect(head(readme)).toContain('**Русский**');
    expect(readmeEn).toContain('](README.md)');
    expect(head(readmeEn)).toContain('**English**');
    expect(countOccurrences(readme, '](README.en.md)')).toBe(1);
    expect(countOccurrences(readmeEn, '](README.md)')).toBe(1);
  });

  test('P3: критичные секции есть в обоих файлах (RU либо EN)', () => {
    const SECTIONS = [
      /^##\s+(Install|Установка|Manual install)\s*$/m,
      /^##\s+(Privacy|Приватность)\s*$/m,
      /^##\s+(License|Лицензия)\s*$/m
    ];
    [readme, readmeEn].forEach(function (text) {
      SECTIONS.forEach(function (re) { expect(text).toMatch(re); });
    });
  });

  test('P3: docs/screenshots/ — по 5 ссылок в каждом файле, все 5 файлов существуют', () => {
    const PREVIEWS = [
      'docs/screenshots/gemini-yellow.png',
      'docs/screenshots/chatgpt-red.png',
      'docs/screenshots/google-search-popup.png',
      'docs/screenshots/claude.png',
      'docs/screenshots/perplexity.png'
    ];
    [readme, readmeEn].forEach(function (text) {
      expect(countOccurrences(text, 'docs/screenshots/')).toBeGreaterThanOrEqual(5);
      const images = [];
      const re = /!\[[^\]]*\]\(([^)]+)\)/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[1].indexOf('docs/screenshots/') === 0) images.push(m[1].trim());
      }
      PREVIEWS.forEach(function (rel) { expect(images).toContain(rel); });
      expect(images.filter(function (src) { return /^(https?:)?\/\//i.test(src); })).toEqual([]);
    });
    PREVIEWS.forEach(function (rel) {
      expect(fs.existsSync(abs(rel))).toBe(true);
      expect(fs.statSync(abs(rel)).size).toBeGreaterThan(10000);
    });
  });

  test('P4: fenced-блоки, архитектурная диаграмма и inline-команды байт-идентичны', () => {
    // код-блоки — в том же порядке и посимвольно одинаковы в RU и EN
    expect(fencedBlocks(readme).length).toBe(2);            // bash + диаграмма
    expect(fencedBlocks(readmeEn)).toEqual(fencedBlocks(readme));

    // архитектурная диаграмма совпадает байт-в-байт с прежним текстом
    const pick = function (text) {
      return fencedBlocks(text).filter(function (b) {
        return b.indexOf('MAIN world interceptors') !== -1;
      });
    };
    expect(pick(readme)).toHaveLength(1);
    expect(pick(readme)).toEqual(pick(readmeEn));
    expect(pick(readme)[0]).toContain('MAIN world interceptors (fetch/XHR)');
    expect(pick(readme)[0]).toContain('ISOLATED content script  -->  badge / auto-export / invisible loader');
    expect(pick(readme)[0]).toContain('service worker (core/background.js)');
    expect(pick(readme)[0]).not.toContain('\r');            // LF-блок, переносы не разъехались

    // inline-команды и пути в бэктиках — один и тот же набор
    expect(inlineSpans(readmeEn)).toEqual(inlineSpans(readme));
    expect(inlineSpans(readme)).toContain('chrome://extensions');
    expect(inlineSpans(readme)).toContain('edge://extensions');
    expect(inlineSpans(readme)).toContain('npm test');

    // относительные ссылки на ассеты/документы — те же пути
    expect(relativeAssetLinks(readmeEn)).toEqual(relativeAssetLinks(readme));
  });

  test('P6: README.en.md без кириллицы, кроме шапки-переключателя и «Помощь / Help»', () => {
    // Конвенция docs/TESTS.md:56-61: англоязычным считается файл, в котором
    // кириллица встречается только в интерфейсных подписях, а не в прозе.
    // Шапка исключена намеренно: это языковой переключатель, метка «Русский»
    // в нём — ссылка на RU-версию, а не русскоязычный текст документа.
    const body = readmeEn.split(/\r?\n/).slice(4).join('\n');
    const uiLabels = /Помощь \/ Help/g;   // подпись ссылки в подвале настроек (UI продукта)
    expect(body.replace(uiLabels, '').match(/[\u0400-\u04FF]/g) || []).toEqual([]);
  });

  test('S-1: живая версия совпадает с manifest.json, датированный снимок — история', () => {
    // Живая ссылка на релиз (канал распространения) обязана совпадать с манифестом.
    expect(readme.match(/ai-context-monitor-v\d+\.\d+\.\d+\.zip/g))
      .toEqual(['ai-context-monitor-v' + manifest.version + '.zip']);
    expect(readme.match(/releases\/tag\/v\d+\.\d+\.\d+/g))
      .toEqual(['releases/tag/v' + manifest.version]);
    expect(readmeEn.match(/releases\/tag\/v\d+\.\d+\.\d+/g))
      .toEqual(['releases/tag/v' + manifest.version]);

    // Датированный снимок тестов синхронизирован НЕ с манифестом, а с docs/TESTS.md
    // (он описывает прошлое дерево и перепинивается отдельно — см. C-11).
    const snapshot = readme.match(SNAPSHOT_RE);
    expect(snapshot).not.toBeNull();
    expect(testsDoc).toContain(snapshot[0]);
    expect(readmeEn).toContain(snapshot[0]);

    // Демо-видео: 31 МБ бинарник живёт ассетом релиза, а не в дереве.
    // README ссылается на download-URL; локальный путь docs/videos/*.mp4 запрещён,
    // иначе клон и архивы снова тянут видео.
    const videoAsset = 'releases/download/v2.0.13/ai-context-monitor-demo-v2.0.13.mp4';
    expect(readme).toContain(videoAsset);
    expect(readmeEn).toContain(videoAsset);
    expect(readme.match(/docs\/videos\/[a-z0-9.-]+\.mp4/)).toBeNull();
    expect(readmeEn.match(/docs\/videos\/[a-z0-9.-]+\.mp4/)).toBeNull();
    expect(fs.existsSync(abs('docs/videos/ai-context-monitor-demo-v2.0.13.mp4'))).toBe(false);
  });
});

describe('P2-4b: release.yml — Firefox/source ZIP и SHA256SUMS', () => {
  test('шаг собирает Firefox, source и checksums теми же инструментами, что локально', () => {
    expect(releaseYml).toContain('node tools/package-firefox.mjs');
    expect(releaseYml).toContain('node tools/package-source.mjs');
    expect(releaseYml).toContain('node tools/release-checksums.mjs');
    expect(releaseYml).toContain('sha256sum -c SHA256SUMS.txt');
    expect(pkg.scripts['release:package:firefox']).toContain('tools/package-firefox.mjs');
    expect(pkg.scripts['release:package:source']).toContain('tools/package-source.mjs');
  });

  test('Upload публикует chrome, firefox, source и SHA256SUMS', () => {
    const upload = releaseYml.slice(releaseYml.indexOf('Upload to release'));
    expect(upload).toContain('ai-context-monitor-v${{ steps.version.outputs.VERSION }}.zip');
    expect(upload).toContain('ai-context-monitor-firefox-v${{ steps.version.outputs.VERSION }}.zip');
    expect(upload).toContain('source-code-${{ steps.version.outputs.VERSION }}.zip');
    expect(upload).toContain('SHA256SUMS.txt');
  });
});
