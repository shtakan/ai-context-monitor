'use strict';

/**
 * Direct-import unit layer for utils/qwen-history-parser.ts.
 *
 * Contract tests in tests/adapters load the source through a `new Function`
 * sandbox, so V8 coverage cannot attribute execution to the file. These tests
 * import the module normally and exercise the pure functions, giving the
 * weekly coverage report a real signal.
 */

const parser = require('../utils/qwen-history-parser.ts');

const {
  PHASE_THINKING,
  contentListOf,
  isHistoryMessageNode,
  walkHistoryMessages,
  historyMessageId,
  thinkingTextOf,
  historyThinkingOf,
  collectToolPayloadText,
  toolExtrasTextOf,
  isNonDialogPhase,
  isWebToolName,
  extrasContainWebTool,
  dialogToolTextOf,
  cleanQwenFileText,
  historyAnswerOf,
  historyUsageOf,
  historyChatIdOf,
  findHistoryChatId,
  historyFilesOf,
  qwenPayloadShapeOf,
  qwenContentText,
  qwenThinkingItem,
  qwenReasoningOf,
  qwenParseFullChain,
  parseQwenHistory,
} = parser;

beforeAll(() => {
  // parseQwenHistory consults this global through a typeof guard.
  global.qwenParseFullChain = qwenParseFullChain;
});

afterAll(() => {
  delete global.qwenParseFullChain;
});

describe('content list and history nodes', () => {
  test('contentListOf accepts content_list and contentList only', () => {
    expect(contentListOf({ content_list: [{ phase: 'answer' }] })).toEqual([{ phase: 'answer' }]);
    expect(contentListOf({ contentList: [] })).toEqual([]);
    expect(contentListOf({ content: 'x' })).toBeNull();
    expect(contentListOf(null)).toBeNull();
  });

  test('isHistoryMessageNode requires a role and content/files', () => {
    expect(isHistoryMessageNode({ role: 'user', content: 'hi' })).toBe(true);
    expect(isHistoryMessageNode({ role: 'assistant', files: [{ id: 1 }] })).toBe(true);
    expect(isHistoryMessageNode({ role: 'tool', content: 'x' })).toBe(false);
    expect(isHistoryMessageNode({ role: 'user' })).toBe(false);
    expect(isHistoryMessageNode([])).toBe(false);
  });

  test('walkHistoryMessages collects nodes in appearance order and survives cycles', () => {
    const payload = {
      a: { role: 'user', content: 'u' },
      b: { role: 'assistant', content: 'a' },
    };
    payload.self = payload;
    const out = [];
    walkHistoryMessages(payload, out, 0, []);
    expect(out.map((n) => n.role)).toEqual(['user', 'assistant']);
  });

  test('historyMessageId prefers fid for user and response_id for assistant', () => {
    expect(historyMessageId({ fid: 'u1', id: 'id' }, 'user')).toBe('u1');
    expect(historyMessageId({ response_id: 'a1', id: 'id' }, 'assistant')).toBe('a1');
    expect(historyMessageId({}, 'assistant')).toBe('');
  });
});

describe('reasoning', () => {
  test('thinkingTextOf joins summary paragraphs and falls back to content', () => {
    expect(thinkingTextOf({ extras: { summary_thought: { content: ['one', { content: 'two' }] } } })).toBe('one\n\ntwo');
    expect(thinkingTextOf({ extras: { summary_thought: { content: 'single' } } })).toBe('single');
    expect(thinkingTextOf({ content: 'fallback' })).toBe('fallback');
    expect(thinkingTextOf({})).toBe('');
  });

  test('historyThinkingOf counts occurrences and keeps the first non-empty text', () => {
    const list = [
      { phase: PHASE_THINKING, extras: { summary_thought: { content: '' } } },
      { phase: PHASE_THINKING, extras: { summary_thought: { content: 'real' } } },
      { phase: 'answer', content: 'answer' },
    ];
    expect(historyThinkingOf(list)).toEqual({ text: 'real', occurrences: 2 });
    expect(historyThinkingOf([{ phase: 'answer' }])).toEqual({ text: '', occurrences: 0 });
  });

  test('qwenThinkingItem canonicalizes the thinking phase', () => {
    expect(qwenThinkingItem({ phase: 'thinking', content: 'x' }).phase).toBe(PHASE_THINKING);
    expect(qwenThinkingItem({ phase: 'answer', content: 'x' }).phase).toBe('answer');
  });

  test('qwenReasoningOf prefers reasoning_content over content_list', () => {
    expect(qwenReasoningOf({ reasoning_content: 'r', content_list: [] })).toBe('r');
    expect(qwenReasoningOf({ reasoningContent: ['a', 'b'] })).toBe('a\n\nb');
    expect(qwenReasoningOf(null)).toBe('');
  });
});

describe('tool payloads and web panels', () => {
  test('collectToolPayloadText keeps payload strings and skips service keys', () => {
    const parts = [];
    collectToolPayloadText({ id: 'skip', status: 'skip', text: 'keep', nested: { value: 42 } }, parts, 0);
    expect(parts).toEqual(['keep', '42']);
  });

  test('toolExtrasTextOf reads tool_call/tool_result extras', () => {
    expect(toolExtrasTextOf({ extras: { tool_call: { name: 'read_text_file', result: 'body' } } })).toContain('body');
    expect(toolExtrasTextOf({ extras: { tool_result: { content: 'result' } } })).toContain('result');
    expect(toolExtrasTextOf({})).toBe('');
  });

  test('web tool detection covers names and nested extras', () => {
    expect(isWebToolName('web_search')).toBe(true);
    expect(isWebToolName('browser_fetch')).toBe(true);
    expect(isWebToolName('read_text_file')).toBe(false);
    expect(extrasContainWebTool({ tool_call: { name: 'web_search' } }, 0)).toBe(true);
    expect(extrasContainWebTool({ tool_call: { name: 'read_text_file' } }, 0)).toBe(false);
  });

  test('isNonDialogPhase and dialogToolTextOf exclude web panels', () => {
    expect(isNonDialogPhase('web_search')).toBe(true);
    expect(isNonDialogPhase('bio')).toBe(true);
    expect(isNonDialogPhase('answer')).toBe(false);
    expect(dialogToolTextOf({ phase: 'web_search', extras: { tool_call: { name: 'read_text_file', result: 'x' } } })).toBe('');
    expect(dialogToolTextOf({ extras: { tool_call: { name: 'read_text_file', result: 'kept' } } })).toContain('kept');
  });
});

describe('answers, usage and files', () => {
  test('cleanQwenFileText strips citations and platform limit notices', () => {
    const raw = 'Ответ [[1]]\n\n\nВы достигли дневного лимита. Попробуйте позже.\nХвост';
    const cleaned = cleanQwenFileText(raw);
    expect(cleaned).toContain('Ответ');
    expect(cleaned).toContain('Хвост');
    expect(cleaned).not.toContain('[[1]]');
    expect(cleaned).not.toContain('дневного лимита');
    expect(cleanQwenFileText(null)).toBe('');
  });

  test('historyAnswerOf appends tools and can exclude web phases for files', () => {
    const list = [
      { phase: 'thinking_summary', content: 'hidden' },
      { phase: 'answer', content: 'answer' },
      { phase: 'answer', content: ' more', extras: { tool_call: { result: 'tool' } } },
      { phase: 'web_search', content: 'web', extras: { tool_call: { name: 'web_search', result: 'web-tool' } } },
    ];
    const stats = {};
    expect(historyAnswerOf(list, stats)).toContain('answer more');
    expect(historyAnswerOf(list, stats)).toContain('web-tool');
    expect(historyAnswerOf(list, stats, true)).not.toContain('web-tool');
    expect(stats.webSkipped).toBe(1);
  });

  test('historyUsageOf normalizes measured fields', () => {
    global.normalizeUsage = () => null;
    try {
      expect(historyUsageOf({ usage: { input_tokens: 3, output_tokens: 4, total_tokens: 7 } })).toEqual({
        input: 3,
        output: 4,
        total: 7,
        reasoning: null,
        cached: null,
      });
      expect(historyUsageOf({})).toBeNull();
    } finally {
      delete global.normalizeUsage;
    }
  });

  test('history files accept files[] and content_list entries with url', () => {
    expect(historyFilesOf({ files: [{ id: 1 }] })).toEqual([{ id: 1 }]);
    expect(historyFilesOf({ content_list: [{ url: 'https://x', kind: 'file' }] })).toEqual([
      { url: 'https://x', kind: 'file' },
    ]);
    expect(historyFilesOf({})).toEqual([]);
  });
});

describe('chat ids and payload shape', () => {
  test('historyChatIdOf and findHistoryChatId read chat_id at any depth', () => {
    expect(historyChatIdOf({ chat_id: 'c1' })).toBe('c1');
    expect(historyChatIdOf({ chatId: 'c2' })).toBe('c2');
    expect(findHistoryChatId({ data: { chat_id: 'c3' } }, 0, [])).toBe('c3');
    expect(findHistoryChatId({}, 0, [])).toBe('');
  });

  test('qwenPayloadShapeOf aggregates phases and keys without throwing', () => {
    const shape = qwenPayloadShapeOf([
      {
        role: 'assistant',
        content_list: [
          { phase: 'answer', content: 'a' },
          { phase: 'web_search', content: 'w' },
          { phase: 'tool_result', content: 't' },
        ],
      },
    ]);
    expect(shape.phases.answer).toBe(1);
    expect(shape.phases.web_search).toBe(1);
    expect(shape.nonDialogItems).toBe(1);
    expect(shape.otherItems).toBe(1);
    expect(shape.samples.length).toBeGreaterThan(0);
  });

  test('qwenContentText flattens strings, arrays and objects', () => {
    expect(qwenContentText('x')).toBe('x');
    expect(qwenContentText(['a', { content: 'b' }])).toBe('a\n\nb');
    expect(qwenContentText({ content: 'c' })).toBe('c');
    expect(qwenContentText(null)).toBe('');
  });
});

describe('full chain and parsed history', () => {
  const payload = {
    data: { chat_id: 'conv-1' },
    history: {
      currentId: 'b',
      messages: {
        a: {
          id: 'a',
          role: 'user',
          content_list: [{ phase: 'answer', content: 'hi' }],
        },
        b: {
          id: 'b',
          parent_id: 'a',
          role: 'assistant',
          content_list: [
            { phase: 'answer', content: 'yo' },
            { phase: PHASE_THINKING, extras: { summary_thought: { content: ['why'] } } },
          ],
        },
      },
    },
  };

  test('qwenParseFullChain follows currentId and keeps parent order', () => {
    const result = qwenParseFullChain(payload);
    expect(result.currentId).toBe('b');
    expect(result.truncated).toBe(false);
    expect(result.nodes.map((node) => node.id)).toEqual(['a', 'b']);
  });

  test('parseQwenHistory returns roles, reasoning and chat id', () => {
    const result = parseQwenHistory(payload);
    expect(result.chatId).toBe('conv-1');
    expect(result.chain).toBe(true);
    expect(result.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(result.messages[1].reasoning).toBe('why');
    expect(result.messages[1].text).toBe('yo');
    expect(result.duplicates).toBe(0);
  });
});
