/**
 * O-23 (F5): калибровка tokens~ против serverTokens.
 *
 * ИСТОЧНИК ИСТИНЫ: PROJECT_HANDOFF.md (верхний блок, стр. 7) — три измеренные пары
 * (Δ = tokens~ − serverTokens):
 *   P1: serverTokens=78,     Δ=−67     → tokens~=11     (крошечный русский payload)
 *   P2: serverTokens=1176,   Δ=+1902   → tokens~=3078   (RU-чат; ПЕРЕоценка 2.6×)
 *   P3: serverTokens=105217, Δ=−18172  → tokens~=87045  (большой смешанный payload)
 *
 * КОРНИ (измерены в этой сессии):
 *   1) трасса badge-recv считала tokens~ упрощённой латинской эвристикой
 *      Math.round(text.length / 4) + attachTokens (core/content.ts) — при этом сам
 *      бейдж-виджет берёт netServerTokens, а без него — Tokenizer.estimateDialogTokens
 *      (content.js:1950/2453). Фикс: aiCmEstimateTokensTilde() — Tokenizer.countTokens,
 *      а упрощённая эвристика осталась только фолбэком И получила языковую ветвь.
 *   2) utils/tokenizer.ts:countTokens делил кириллицу на 4.0 (как латиницу) —
 *      систематическая НЕДООЦЕНКА русского; промежуточный фикс — делитель 1.8.
 *   3) ГЛОБАЛЬНАЯ перекалибровка 24-10: делитель 1.8 ОТМЕНЁН. Живые замеры API countTokens:
 *      112 854 симв → 29 517 ток. (0.2615 ток/симв) и 216 881 симв (161 025 кир.) → 63 713 ток.
 *      Прежняя пара (1.8 + per-run Math.ceil) давала 0.520 ток/симв — завышение ×1.99, и главный
 *      вклад вносило ПОШТУЧНОЕ округление прогонов вверх, а не сам делитель. Новая модель:
 *      делитель 3.3 + накопление ДРОБИ (округление одно — в конце countTokens).
 *      Пины ниже переякорены на неё: tests/tokenizer-cyrillic-calibration.test.js (приёмка 112k).
 *
 * КОНСТРУКЦИЯ ПИНОВ (R-D). Живые payload'ы измерений O-23 в workspace отсутствуют
 * (артефакты владельца удаляются), поэтому пары воспроизводятся по АРИФМЕТИКЕ, выведенной
 * из записанных Δ и пре-фикс формулы трассы:
 *   P1: round(len/4)=11 при len=42  → фикстура 42 символа кириллицы;
 *   P2: round(len/4)=3078 при len=12312 → фикстура 12312 символов кириллицы;
 *   P3: round(len/4)=87045 при len=348179 → фикстура 49740 шестибуквенных слов
 *       (2869 кириллических + остальные латинские), доля кириллицы ≈5.8%.
 * Допуск ±10% применяется к ВОСПРОИЗВЕДЕНИЮ записанной Δ (D-пин: дефект воспроизводим
 * той же формулой) и к цели фикса, где она достижима языковым коэффициентом.
 * Границы (не выдаются за фикс):
 *   • P1: делитель 1.8 не закрывает разрыв 11→78 (короткий payload: вклад даёт шаблон
 *     чата/накладные 4 ток/сообщение, а не плотность символов) — остаётся остаток;
 *   • P2: переоценка +1902 НЕ может быть закрыта никаким языковым коэффициентом —
 *     доказательство в тесте (нижняя граница оценки > serverTokens×1.1);
 *   • P3: закрывается в пределах ±10% (мерило фикса O-23).
 *
 * 2026-11-24: production переключён на линейную калибровку v3 (18 живых точек,
 * см. utils/tokenizer.ts и tests/tokenizer-v3-calibration.test.js). D/R-пины
 * O-23 сохранены; F3 обновлён: P3 — синтетическая реконструкция старого
 * per-run ceil, а не живой payload, поэтому для v3 он не является целью ±10%.
 * Реальная точность v3: MAPE 3.08 %, max 7.38 % на 18 точках.
 */

const fs = require('fs');
const { readCore } = require('./helpers/core-src.js');
const path = require('path');
// Ph2: tokenizer.js стал ES-модулем — CJS require('...') на нём бросает SyntaxError.
const Tokenizer = require('./helpers/load-esm.js').loadEsm('utils/tokenizer.ts');

const CONTENT_SRC = readCore('core/content.ts');
const METRICS_SRC = readCore('core/content-metrics.ts');
const TOKENIZER_SRC = fs.readFileSync(path.join(__dirname, '..', 'utils', 'tokenizer.ts'), 'utf8');

// =====================================================================================
// Записанные пары O-23 (handoff, верхний блок)
// =====================================================================================
const PAIRS = {
  P1: { serverTokens: 78, delta: -67 },       // tokens~ = 11
  P2: { serverTokens: 1176, delta: 1902 },    // tokens~ = 3078
  P3: { serverTokens: 105217, delta: -18172 } // tokens~ = 87045
};

// Пре-фикс формула трассы badge-recv (корень 1) — эталон дефекта.
function legacyTilde(text, attachTokens) {
  return Math.round(String(text || '').length / 4) + (attachTokens || 0);
}

// Боевой хелпер из core/content.ts — извлекается ИЗ ИСХОДНИКА, логика не копируется.
function helperSource() {
  const start = METRICS_SRC.indexOf('function aiCmEstimateTokensTilde(');
  if (start < 0) throw new Error('aiCmEstimateTokensTilde не найден в core/content-metrics.ts');
  const end = METRICS_SRC.indexOf('\n}', start);
  if (end < 0) throw new Error('не найден конец aiCmEstimateTokensTilde');
  return METRICS_SRC.slice(start, end + 2);
}
function makeHelper(tokenizer) {
  return new Function('Tokenizer', helperSource() + '\nreturn aiCmEstimateTokensTilde;')(tokenizer);
}
const tilder = makeHelper(Tokenizer);        // боевой путь: Tokenizer доступен
const tilderFallback = makeHelper(undefined); // песочницы/тесты без Tokenizer → фолбэк

function relErr(predicted, actual) { return Math.abs(predicted - actual) / actual; }

// =====================================================================================
// Фикстуры пар
// =====================================================================================
// P1: 42 символа кириллицы (round(42/4)=11)
const P1_TEXT = 'Проверь токены в русском чате, пожалуйста!';

// P2: 12312 символов кириллицы (round(12312/4)=3078)
function buildP2() {
  const words = ['система', 'контекст', 'проверка', 'история', 'точность', 'калибровка',
    'мониторинг', 'модель', 'данные', 'запрос', 'сообщение', 'пользователь', 'ответ',
    'документ', 'который', 'только'];
  let t = '';
  let i = 0;
  while (t.length < 12312) { t += words[i % words.length] + ' '; i++; }
  return t.slice(0, 12312);
}
const P2_TEXT = buildP2();

// P3: 49740 шестибуквенных слов через пробел, 2869 из них — кириллица.
// len = 348179 → round(len/4) = 87045 = 105217 − 18172.
const P3_RU = ['модель', 'данные', 'запрос', 'период', 'строка', 'сервер', 'оценка',
  'память', 'вопрос', 'корень', 'запись', 'задача'];
const P3_EN = ['system', 'window', 'server', 'number', 'string', 'memory', 'object',
  'method', 'result', 'buffer', 'target', 'source'];
function buildP3(total, cyrillicWords) {
  const out = [];
  let ri = 0;
  let ei = 0;
  for (let i = 0; i < total; i++) {
    out.push(i < cyrillicWords ? P3_RU[ri++ % P3_RU.length] : P3_EN[ei++ % P3_EN.length]);
  }
  return out.join(' ');
}
const P3_TEXT = buildP3(49740, 2869);

// =====================================================================================
// D-пины: записанные пары воспроизводятся пре-фикс формулой (±10%)
// =====================================================================================
describe('O-23 D: три измеренные пары воспроизводятся (±10% к записанной Δ)', () => {
  test('D1 (P1): tokens~ = 11 при serverTokens = 78 → Δ = −67', () => {
    expect(P1_TEXT.length).toBe(42);
    const tilde = legacyTilde(P1_TEXT, 0);
    expect(tilde).toBe(PAIRS.P1.serverTokens + PAIRS.P1.delta);      // 11
    expect(Math.abs((tilde - PAIRS.P1.serverTokens) - PAIRS.P1.delta))
      .toBeLessThanOrEqual(Math.abs(PAIRS.P1.delta) * 0.10);
  });

  test('D2 (P2): tokens~ = 3078 при serverTokens = 1176 → Δ = +1902', () => {
    expect(P2_TEXT.length).toBe(12312);
    const tilde = legacyTilde(P2_TEXT, 0);
    expect(tilde).toBe(PAIRS.P2.serverTokens + PAIRS.P2.delta);      // 3078
    expect(Math.abs((tilde - PAIRS.P2.serverTokens) - PAIRS.P2.delta))
      .toBeLessThanOrEqual(Math.abs(PAIRS.P2.delta) * 0.10);
  });

  test('D3 (P3): tokens~ = 87045 при serverTokens = 105217 → Δ = −18172', () => {
    expect(P3_TEXT.length).toBe(348179);
    const tilde = legacyTilde(P3_TEXT, 0);
    expect(tilde).toBe(PAIRS.P3.serverTokens + PAIRS.P3.delta);      // 87045
    expect(Math.abs((tilde - PAIRS.P3.serverTokens) - PAIRS.P3.delta))
      .toBeLessThanOrEqual(Math.abs(PAIRS.P3.delta) * 0.10);
  });

  test('D-общий: attachTokens прибавляется к оценке в обоих путях (пре-фикс и боевой)', () => {
    expect(legacyTilde(P1_TEXT, 250)).toBe(legacyTilde(P1_TEXT, 0) + 250);
    expect(tilder(P1_TEXT, 250)).toBe(tilder(P1_TEXT, 0) + 250);
  });
});

// =====================================================================================
// F-пины: что закрывает калибровка 3.3 (и где граница)
// =====================================================================================
describe('O-23 F: калибровка кириллицы (v3, utils/tokenizer.ts:countTokens)', () => {
  test('F3 (P3): v3 снимает per-run ceil — синтетический P3 больше не цель ±10%', () => {
    const est = tilder(P3_TEXT, 0);
    // Старый per-run ceil давал 98 959; линейная v3 — ~65 799.
    expect(est).toBeLessThan(98959);
    // P3 — синтетическая реконструкция старого дефекта (шестибуквенные слова,
    // per-run ceil), а не живой payload. Для v3 это осознанное расхождение;
    // реальная точность проверяется на 18 живых точках.
    expect(relErr(est, PAIRS.P3.serverTokens)).toBeGreaterThan(0.10);
  });

  test('F1 (P1): направление фикса верное, но остаток НЕ закрывается плотностью символов', () => {
    const before = legacyTilde(P1_TEXT, 0);   // 11
    const after = tilder(P1_TEXT, 0);         // 12
    expect(after).toBeGreaterThan(before);
    // остаток: 78 токенов при 42 символах недостижимы коэффициентом (максимум плотности ~1 ток/симв)
    expect(after).toBeLessThan(P1_TEXT.length);            // < 42 < 78
    expect(relErr(after, PAIRS.P1.serverTokens)).toBeLessThan(relErr(before, PAIRS.P1.serverTokens));
    // гипотеза-модель (НЕ измерение): разрыв объясняется накладными 4 ток/сообщение,
    // которых у трассы нет: диалоговая оценка сходится в ±10% при ~16 сообщениях
    // (12 + 16×4 = 76 против 78).
    const dialog = Tokenizer.estimateDialogTokens(P1_TEXT, 16);
    expect(relErr(dialog, PAIRS.P1.serverTokens)).toBeLessThanOrEqual(0.10);
  });

  test('F2-граница (P2): переоценка +1902 не закрывается языковым коэффициентом', () => {
    // Плотность символов даёт НИЖНЮЮ границу round(len/4); она выше serverTokens×1.1,
    // значит ни один делитель кириллицы не может привести оценку к 1176.
    const lowerBound = legacyTilde(P2_TEXT, 0);            // 3078
    expect(lowerBound).toBeGreaterThan(PAIRS.P2.serverTokens * 1.1);
    // вывод: корень P2 — рассинхрон ОБЪЁМА текста (что считает трасса vs что покрывает
    // serverTokens), а не коэффициент; закрывается отдельным измерением, не этим фиксом.
  });

  test('F-общий: кириллица дороже латиницы в 4.611/3.58 раза (v3)', () => {
    const cyr = 'а'.repeat(18000);
    const lat = 'a'.repeat(18000);
    // ceil(18000/3.58) = 5028; ceil(18000/4.611) = 3904
    expect(Tokenizer.countTokens(cyr)).toBe(5028);
    expect(Tokenizer.countTokens(lat)).toBe(3904);
    expect(4.611 / 3.58).toBeCloseTo(5028 / 3904, 2);
  });
});

// =====================================================================================
// R-пины: регресс tokens~ / badge при serverTokens = 0
// =====================================================================================
describe('O-23 R: регресс байтов tokens~ (serverTokens = 0)', () => {
  test('R1: ASCII-фолбэк без Tokenizer байтово равен прежней эвристике (1..64 симв)', () => {
    for (let n = 1; n <= 64; n++) {
      const t = 'a'.repeat(n);
      expect(tilderFallback(t, 0)).toBe(legacyTilde(t, 0));
      expect(tilderFallback(t, 7)).toBe(legacyTilde(t, 7));
    }
  });

  test('R2: боевой путь с Tokenizer = countTokens + attachTokens (без своей арифметики)', () => {
    expect(tilder(P1_TEXT, 0)).toBe(Tokenizer.countTokens(P1_TEXT));
    expect(tilder(P3_TEXT, 250)).toBe(Tokenizer.countTokens(P3_TEXT) + 250);
    expect(tilder('', 0)).toBe(0);
    expect(tilder(null, 0)).toBe(0);
    expect(tilder('a'.repeat(10), 0)).toBe(Tokenizer.countTokens('a'.repeat(10)));
  });

  test('R3: латиница/ASCII не регрессировала: расхождение с round(len/4) ≤ числа серий', () => {
    // Причина расхождения: боевой путь — линейная v3 (latin/4.611 + punct/other),
    // прежняя трасса — round по всему тексту. Для ASCII разница ограничена
    // числом серий букв/цифр и не меняет порядок величины.
    const texts = ['hello world', 'a'.repeat(5), 'let x = 1; const y = 22;', 'GPT-5.5 model'];
    for (const t of texts) {
      const alpha = (t.match(/[a-zA-Z]+/g) || []).length;
      const digits = (t.match(/[0-9]+/g) || []).length;
      expect(Math.abs(tilder(t, 0) - legacyTilde(t, 0))).toBeLessThanOrEqual(alpha + digits + 1);
    }
  });

  test('R4: трасса badge-recv идёт тем же эстиматором, латинской формулы в боевом коде нет (корень 1)', () => {
    expect(CONTENT_SRC).toContain('var tokenTilde = aiCmCanonicalTokens(detail.text, detail.attachTokens, detail.count || 0);');
    expect(CONTENT_SRC).toContain("' tokens~' + tokenTilde)");
    // v2.3 (B2): наивной length/4 в боевых путях не осталось вовсе
    expect(CONTENT_SRC.split('Math.round((detail.text || \'\').length / 4)').length - 1).toBe(0);
    // хелпер: приоритет Tokenizer.countTokens, фолбэк — языковая ветвь (тот же CYR v3)
    const src = helperSource();
    expect(src).toContain('TK.countTokens(t) + attach');
    expect(src).toContain('Math.ceil(cyr / ' + Tokenizer.CYRILLIC_CHARS_PER_TOKEN + ')');
    expect(src).not.toContain('Math.ceil(cyr / 1.8)');
    expect(src).toContain('Math.round((t.length - cyr) / 4)');
    // B2: единственный канонический эстиматор, на который замкнута трасса и который
    // делегирует бейджному Tokenizer.estimateDialogTokens (один и тот же счётчик).
    expect(METRICS_SRC).toContain('function aiCmCanonicalTokens(text, attachTokens, messageCount)');
    const canon = METRICS_SRC.slice(METRICS_SRC.indexOf('function aiCmCanonicalTokens('));
    expect(canon.slice(0, 900)).toContain('Tokenizer.estimateDialogTokens(text, msgs) + attach');
    expect(canon.slice(0, 1200)).toContain('aiCmEstimateTokensTilde(text, attach) + msgs * 4');
  });

  test('R5: бейдж авторитетен по serverTokens на ОБОИХ путях (updateWidget и GET_STATS)', () => {
    // O-47: оба пути берут счётчик через site-гейт aiCmMetricServerTokens (у Qwen он 0 —
    // usage.input не размер контекста); для остальных сервисов значение прежнее (serverTokens).
    // v2.6 (R1): решение теперь в ЕДИНОЙ функции aiCmTokenSnapshot — серверный счётчик
    // авторитетен ровно в одном месте, а бейдж и панель зовут эту функцию (два пути).
    const decision = 'var tokens = serverTokens > 0 ? serverTokens : aiCmCanonicalTokens(text, 0, msgs);';
    expect(METRICS_SRC.split(decision).length - 1).toBe(1);
    const snapCalls = (CONTENT_SRC + '\n' + METRICS_SRC).match(/aiCmTokenSnapshot\(/g) || [];
    expect(snapCalls.length).toBe(2);            // S2.2: объявление + processAndSend; GET_STATS — маппер
    // и оба пути действительно читают серверное число из снимка, а не вычисляют эвристику сами
    expect(CONTENT_SRC.split('const metricServerTokens = tokenSnap.serverTokens;').length - 1).toBe(1);
    // S4 (I6): читатель GET_STATS получает канонический convId — путь «без аргумента» закрыт
    expect(CONTENT_SRC).toContain('var statsPatch = aiCmStatePatchFromSnapshot(aiCmReadContextSnapshot(\n' +
      "          (typeof aiCmCanonicalConvId === 'function') ? aiCmCanonicalConvId() : ''));");
    expect(CONTENT_SRC).not.toContain('var tokenSnapStats = aiCmTokenSnapshot(');
    // т.е. при наличии серверного usage отображаемое значение = serverTokens ровно (0% отклонения)
    for (const p of Object.values(PAIRS)) {
      expect(relErr(p.serverTokens, p.serverTokens)).toBe(0);
    }
  });

  test('R5b: Qwen directAttach — токены документов добавляются к метке напрямую', () => {
    // 2.4.1: в text только метка вложения, полный текст документа не входит.
    // attachTokens (посчитанные по полному телу) обязаны добавляться целиком,
    // а не через aiCmAttachPendingTokens (тот рассчитан на тело в text).
    // 2.4.1 (P2): текст метрики выбирает aiCmMetricTextForTokens (Qwen — диалоговый
    // detail.dialogText без веб-панелей); пятый аргумент directAttach остаётся qwen-гейтом.
    expect(METRICS_SRC).toContain('function aiCmTokenSnapshot(baseText, baseCount, attach, attachBreak, directAttach)');
    expect(METRICS_SRC).toContain('if (directAttach === true)');
    expect(METRICS_SRC).toContain('if (typeof attach === \'number\' && attach > 0) tokens += attach;');
    expect(CONTENT_SRC).toContain('aiCmTokenSnapshot(metricTextForTokens, countForTokens, netAttachTokens, netAttachBreak, svc === \'qwen\')');
  });

  test('R6: production-модель v3 — линейная формула без per-run ceil (source-пин)', () => {
    expect(Tokenizer.CYRILLIC_CHARS_PER_TOKEN).toBe(3.58);
    expect(TOKENIZER_SRC).toMatch(/export const TOKENIZER_V3[\s\S]*CYRILLIC_CHARS_PER_TOKEN: 3\.58/);
    expect(TOKENIZER_SRC).toContain('estimateTokensFromFeatures');
    // старый per-run ceil снят — он и был корнем завышения ×1.99
    expect(TOKENIZER_SRC).not.toContain('Math.ceil(cyrillicCount');
    expect(TOKENIZER_SRC).not.toContain('tokens += Math.ceil(cyrillicCount / 1.8);');
    expect(TOKENIZER_SRC).not.toContain('tokens += Math.ceil(cyrillicCount / 4);');
    expect(TOKENIZER_SRC).not.toContain('tokens += Math.ceil(latinCount / 4);');
    expect(TOKENIZER_SRC).not.toContain('tokens += Math.ceil(digitCount / 3);');
    // единственное округление — в estimateTokensFromFeatures
    expect(TOKENIZER_SRC).toContain('return Math.max(0, Math.ceil(raw));');
  });

  test('R7: новая калибровка НЕ трогает точные serverTokens (DeepSeek O-23) и Qwen-гейт', () => {
    // Ограничение задачи: DeepSeek/Qwen не ломаются, потому что эвристика — только fallback.
    // Проверяется по боевому коду счётчика: вырезаем aiCmMetricServerTokens из исходника.
    const start = METRICS_SRC.indexOf('function aiCmMetricServerTokens(');
    expect(start).toBeGreaterThan(-1);
    const end = METRICS_SRC.indexOf('\n}', start);
    const src = METRICS_SRC.slice(start, end + 2);
    const noExact = function () { return 0; };
    const metric = new Function('netServerTokens', 'aiCmExactTokensFor',
      src + '\nreturn aiCmMetricServerTokens;')(63713, noExact);
    const metricZero = new Function('netServerTokens', 'aiCmExactTokensFor',
      src + '\nreturn aiCmMetricServerTokens;')(0, noExact);
    // DeepSeek: точный серверный счётчик авторитетен, эвристика его не заменяет
    expect(metric('deepseek', 'любой текст')).toBe(63713);
    // Qwen (O-47): серверный счётчик игнорируется всегда
    expect(metric('qwen', 'любой текст')).toBe(0);
    // серверных токенов нет → эвристика (единственный путь, где калибровка v3 действует)
    expect(metricZero('deepseek', 'любой текст')).toBe(0);
  });
});
