/**
 * AUTO-GENERATED from core/platforms/registry.json.
 * Do not edit by hand: run `npm run gen:platforms` (check: `npm run gen:check`).
 * No imports on purpose: MAIN/runtime/test sandboxes load this file as classic text.
 */

export interface PlatformDescriptor {
  id: string;
  label: string;
  adapter: string;
  matches: string[];
  contentMatches?: string[];
  registrationId: string;
  unregisterIds: string[];
  scripts: string[];
  entry?: string;
  runAt: 'document_start' | 'document_end' | 'document_idle';
  world: 'ISOLATED' | 'MAIN';
  allFrames: boolean;
}

export const PLATFORM_REGISTRY: PlatformDescriptor[] = [
  {
    "id": "qwen",
    "label": "Qwen",
    "adapter": "qwen-adapter",
    "matches": [
      "https://chat.qwen.ai/*"
    ],
    "registrationId": "ai-cm-qwen-intercept-v5",
    "unregisterIds": [
      "ai-cm-qwen-intercept",
      "ai-cm-qwen-intercept-v2",
      "ai-cm-qwen-intercept-v3",
      "ai-cm-qwen-intercept-v4"
    ],
    "scripts": [
      "utils/debug.js",
      "core/qwen/pagination.js",
      "core/qwen/files.js",
      "core/qwen/intercept.js"
    ],
    "entry": "core/qwen/intercept.ts",
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false
  },
  {
    "id": "gemini",
    "label": "Gemini",
    "adapter": "gemini-adapter",
    "matches": [
      "https://gemini.google.com/*",
      "https://aistudio.google.com/*"
    ],
    "registrationId": "ai-cm-gemini-intercept-v21",
    "unregisterIds": [
      "ai-cm-gemini-intercept",
      "ai-cm-gemini-intercept-v2",
      "ai-cm-gemini-intercept-v3",
      "ai-cm-gemini-intercept-v4",
      "ai-cm-gemini-intercept-v5",
      "ai-cm-gemini-intercept-v6",
      "ai-cm-gemini-intercept-v7",
      "ai-cm-gemini-intercept-v8",
      "ai-cm-gemini-intercept-v9",
      "ai-cm-gemini-intercept-v10",
      "ai-cm-gemini-intercept-v11",
      "ai-cm-gemini-intercept-v12",
      "ai-cm-gemini-intercept-v13",
      "ai-cm-gemini-intercept-v14",
      "ai-cm-gemini-intercept-v15",
      "ai-cm-gemini-intercept-v16",
      "ai-cm-gemini-intercept-v17",
      "ai-cm-gemini-intercept-v18",
      "ai-cm-gemini-intercept-v19",
      "ai-cm-gemini-intercept-v20"
    ],
    "scripts": [
      "utils/debug.js",
      "utils/messages/turns.js",
      "utils/gemini-batchexecute-parser.js",
      "utils/gemini-intercept-logic.js",
      "core/gemini/gemini-hidden-scroll.js",
      "core/gemini/gemini-diag.js",
      "core/gemini/gemini-rpc.js",
      "core/gemini/gemini-parse.js",
      "core/gemini/gemini-sse.js",
      "core/pagination/pagination.js",
      "core/gemini/gemini-loader-scroll.js",
      "core/gemini/gemini-files.js",
      "core/gemini/gemini-payload.js",
      "core/gemini/gemini-ingest.js",
      "core/gemini/gemini-overlay.js",
      "core/gemini/gemini-archive.js",
      "core/gemini/gemini-oracle.js",
      "core/gemini/gemini-diag-dump.js",
      "core/gemini/gemini-spa-lifecycle.js",
      "core/gemini/gemini-active-refresh.js",
      "core/gemini/gemini-state.js",
      "core/gemini/gemini-intercept.js"
    ],
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false
  },
  {
    "id": "deepseek",
    "label": "DeepSeek",
    "adapter": "deepseek-adapter",
    "matches": [
      "https://chat.deepseek.com/*"
    ],
    "registrationId": "ai-cm-deepseek-intercept-v13",
    "unregisterIds": [
      "ai-cm-deepseek-intercept-v10",
      "ai-cm-deepseek-intercept-v11",
      "ai-cm-deepseek-intercept-v12"
    ],
    "scripts": [
      "utils/debug.js",
      "core/deepseek/deepseek-diag.js",
      "core/deepseek/deepseek-netsync.js",
      "core/deepseek/deepseek-refetch.js",
      "core/deepseek/deepseek-parse.js",
      "core/deepseek/deepseek-conv.js",
      "core/deepseek/deepseek-emit.js",
      "core/deepseek/deepseek-net.js",
      "core/deepseek/deepseek-ingest.js",
      "core/deepseek/deepseek-files.js",
      "core/deepseek/deepseek-sse.js",
      "core/deepseek/deepseek-intercept.js"
    ],
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false
  },
  {
    "id": "aistudio",
    "label": "AI Studio",
    "adapter": "aistudio-adapter",
    "matches": [
      "https://aistudio.google.com/*"
    ],
    "registrationId": "ai-cm-aistudio-intercept-v2",
    "unregisterIds": [
      "ai-cm-aistudio-intercept"
    ],
    "scripts": [
      "utils/debug.js",
      "core/aistudio/intercept.js",
      "core/aistudio/files.js"
    ],
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false
  },
  {
    "id": "claude",
    "label": "Claude",
    "adapter": "claude-adapter",
    "matches": [
      "https://claude.ai/*"
    ],
    "registrationId": "ai-cm-claude-intercept-v2",
    "scripts": [
      "utils/debug.js",
      "core/claude/intercept.js"
    ],
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false,
    "unregisterIds": [
      "ai-cm-claude-intercept"
    ],
    "entry": "core/claude/intercept.ts"
  },
  {
    "id": "perplexity",
    "label": "Perplexity",
    "adapter": "perplexity-adapter",
    "matches": [
      "https://www.perplexity.ai/*",
      "https://perplexity.ai/*"
    ],
    "registrationId": "ai-cm-perplexity-intercept-v2",
    "unregisterIds": [
      "ai-cm-perplexity-intercept"
    ],
    "scripts": [
      "utils/debug.js",
      "core/perplexity/intercept.js"
    ],
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false,
    "entry": "core/perplexity/intercept.ts"
  },
  {
    "id": "google-search",
    "label": "Google Search AI",
    "adapter": "google-search-adapter",
    "matches": [
      "https://www.google.com/*"
    ],
    "contentMatches": [
      "https://www.google.com/search*"
    ],
    "registrationId": "ai-cm-google-search-intercept-v2",
    "unregisterIds": [
      "ai-cm-google-search-intercept"
    ],
    "scripts": [
      "utils/debug.js",
      "utils/google-search-folwr-parser.js",
      "core/google-search/intercept.js"
    ],
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false,
    "entry": "core/google-search/intercept.ts"
  }
];
