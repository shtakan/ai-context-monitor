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
  registrationId: string;
  unregisterIds: string[];
  scripts: string[];
  entry: string;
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
  }
];
