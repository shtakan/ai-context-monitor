/**
 * Hub single-world parser preservation.
 *
 * Extension: full Gemini parser in MAIN, content.js in ISOLATED, so the
 * two-field stub in content.js is safe. Hub: all modules share MAIN; the stub
 * assignment replaced `splitTurnMessages` and ingest fell back to
 * collectContent → live 60 assistant-only messages / 431K chars, no user turns,
 * poisoned floor. `pickGeminiParserApi` keeps the full API when present.
 */

const { pickGeminiParserApi } = require('../helpers/load-esm.js').loadEsmModule('utils/gemini-parser-api.ts');
const { readModuleSource } = require('../helpers/read-module-source.js');

function stub() {
  return { PARSER_VERSION: 'g3', sanitizeGeminiText: (s) => s };
}

describe('pickGeminiParserApi', () => {
  test('полный парсер сохраняется по ссылке', () => {
    const full = {
      PARSER_VERSION: 'g3',
      splitTurnMessages: () => [],
      collectTurnText: () => '',
      extractDrTexts: () => []
    };
    expect(pickGeminiParserApi(full, stub())).toBe(full);
  });

  test('нет парсера → возвращается stub', () => {
    const s = stub();
    expect(pickGeminiParserApi(undefined, s)).toBe(s);
    expect(pickGeminiParserApi(null, s)).toBe(s);
  });

  test('частичный stub (только версия + sanitize) остаётся собой', () => {
    const s = stub();
    expect(pickGeminiParserApi({ PARSER_VERSION: 'g3', sanitizeGeminiText: (x) => x }, s)).toBe(s);
  });

  test('splitTurnMessages не функция → stub', () => {
    const s = stub();
    expect(pickGeminiParserApi({ splitTurnMessages: 'nope' }, s)).toBe(s);
  });

  test('пустой объект → stub', () => {
    const s = stub();
    expect(pickGeminiParserApi({}, s)).toBe(s);
  });
});

describe('content.ts: сохранение полного парсера в одном мире', () => {
  const src = readModuleSource('core/content.ts');

  test('использует pickGeminiParserApi, а не безусловный Object.assign', () => {
    expect(src).toContain('gemini-parser-api.ts');
    expect(src).toContain('pickGeminiParserApi(existingGeminiParser, geminiParserStub)');
  });

  test('в хабе полный парсер остаётся, в изолированном мире — stub', () => {
    const s = stub();
    const full = { splitTurnMessages: () => [] };
    expect(pickGeminiParserApi(full, s)).toBe(full);
    expect(pickGeminiParserApi(undefined, s)).toBe(s);
  });
});
