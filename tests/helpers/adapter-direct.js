'use strict';

/**
 * Direct-import bootstrap for adapters/*.ts (coverage layer, task A3).
 *
 * Contract tests (tests/helpers/adapter-harness.js) execute adapter sources through
 * `new Function`, so V8 coverage cannot attribute execution to the file. This helper
 * loads the real module through Jest/esbuild instead: the class declaration and its
 * `module.exports` tail run as ordinary CJS, and coverage sees the file.
 *
 * Adapters are classic scripts: they reference BaseAdapter, debugLog, swallow* and
 * aiCm* helpers as bare globals. `loadAdapter()` installs those on `global` before
 * requiring the module (and removes the adapter from the require cache first, so every
 * test gets a fresh class bound to the current globals). `cleanup()` restores them.
 *
 * LOCATION IS PER-FILE. jsdom makes `window` / `window.location` unforgeable
 * (configurable: false), so a test cannot swap the hostname at runtime. A test file
 * that needs a site URL must declare it in the docblock:
 *
 *   /**
 *    * @jest-environment jsdom
 *    * @jest-environment-options {"url": "https://claude.ai/chat/abc"}
 *    *
 * Only `pathname` can be changed in-flight (same origin, via history.replaceState);
 * `loadAdapter(..., { location: { pathname: '/chat/other' } })` does that and restores
 * the original path in `cleanup()`.
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..');
const BASE_FILE = path.join(REPO_ROOT, 'adapters', 'base-adapter.ts');

/** aiCm*-helpers the adapters call; every name must exist or a test fails loud. */
const AI_CM_HELPERS = [
  'aiCmDiagWarn',
  'aiCmDiagOn',
  'aiCmDiagLine',
  'aiCmDebug',
  'aiCmDropContainerMessages',
  'aiCmContainerRules',
  'aiCmIncludeHiddenInExport',
  'aiCmQwenSpaReshoot',
  'aiCmDiagDownload',
  'aiCmDiagDownloadBlocked',
  'aiCmAdapterBaseCount'
];

function resolveAdapterFile(name) {
  if (path.isAbsolute(name)) return name;
  if (name.indexOf('/') !== -1 || name.indexOf('\\') !== -1) return path.resolve(REPO_ROOT, name);
  return path.join(REPO_ROOT, 'adapters', name.endsWith('.ts') ? name : name + '.ts');
}

let baseCtor = null;

/** Loads adapters/base-adapter.ts once; the class is stable across tests. */
function loadBase() {
  if (!baseCtor) baseCtor = require(BASE_FILE);
  return baseCtor;
}

/**
 * Installs the globals an adapter expects and returns the bookkeeping needed to
 * restore them. Every property is saved, so nested loads/tests cannot leak.
 */
function installGlobals(options) {
  const opts = options || {};
  const saved = [];
  const logs = [];
  const called = Object.create(null);

  function set(name, value) {
    saved.push({ name: name, had: Object.prototype.hasOwnProperty.call(global, name), value: global[name] });
    global[name] = value;
  }
  function mark(name) {
    called[name] = (called[name] || 0) + 1;
  }

  set('BaseAdapter', loadBase());
  set('debugLog', function debugLogRecord(level) {
    logs.push({ level: String(level), args: Array.prototype.slice.call(arguments, 1) });
  });
  set('swallowSoft', function swallowSoft(e, where) {
    mark('swallowSoft');
    logs.push({ level: 'swallowSoft', args: [where, e] });
  });
  set('swallow', function (e, where) {
    mark('swallow');
    logs.push({ level: 'swallow', args: [where, e] });
    throw e;
  });
  set('getCurrentConvId', opts.getCurrentConvId || function () { return ''; });
  set('normalizeUsage', opts.normalizeUsage || function (usage) { return usage; });

  AI_CM_HELPERS.forEach(function (name) {
    set(name, function () {
      mark(name);
      if (name === 'aiCmDiagOn') return false;
      if (name === 'aiCmDropContainerMessages') return arguments.length > 0 ? arguments[0] : [];
      if (name === 'aiCmContainerRules') return [];
      if (name === 'aiCmIncludeHiddenInExport' || name === 'aiCmQwenSpaReshoot') return false;
      if (name === 'aiCmAdapterBaseCount') return 0;
      return undefined;
    });
  });

  if (opts.document) set('document', opts.document);
  Object.keys(opts.globals || {}).forEach(function (key) {
    set(key, opts.globals[key]);
  });

  return {
    logs: logs,
    called: called,
    restore: function () {
      for (let i = saved.length - 1; i >= 0; i--) {
        const entry = saved[i];
        if (entry.had) global[entry.name] = entry.value;
        else delete global[entry.name];
      }
    }
  };
}

/**
 * Applies pathname from options and returns a restore function. jsdom cannot change
 * the origin, so a different hostname is a hard error with an actionable message.
 */
function applyLocation(location) {
  if (!location) return function () {};
  const win = global.window;
  const current = win && win.location;
  if (!current) return function () {};
  if (location.hostname && location.hostname !== current.hostname) {
    throw new Error(
      '[adapter-direct] cannot change hostname at runtime: jsdom location is unforgeable.\n' +
      'Put the URL in the test file docblock instead:\n' +
      '  /**\n   * @jest-environment jsdom\n   * @jest-environment-options {"url": "https://' +
      location.hostname + (location.pathname || '/') + '"}\n   */'
    );
  }
  if (location.pathname && location.pathname !== current.pathname) {
    const before = current.pathname + current.search + current.hash;
    win.history.replaceState(null, '', location.pathname);
    return function () {
      try { win.history.replaceState(null, '', before); } catch (e) { /* jsdom teardown */ }
    };
  }
  return function () {};
}

/**
 * Loads one adapter as a real module and instantiates it.
 *
 * @param {string} name e.g. 'claude-adapter', 'adapters/claude-adapter.ts'
 * @param {object} [options]
 *   location          — pathname override (same origin); hostname mismatch throws
 *   document          — alternate document (defaults to jsdom's)
 *   getCurrentConvId / normalizeUsage — named stub overrides
 *   globals           — extra globals installed before require (e.g. AiCmExportBuilders)
 * @returns {{Ctor: Function, adapter: object, logs: Array, called: object,
 *            window: object, sandbox: object, cleanup: Function}}
 */
function loadAdapter(name, options) {
  const opts = options || {};
  const file = resolveAdapterFile(name);
  if (!fs.existsSync(file)) throw new Error('[adapter-direct] adapter not found: ' + file);
  if (!/\.ts$/.test(file)) throw new Error('[adapter-direct] expected a .ts adapter source: ' + file);

  const restoreLocation = applyLocation(opts.location);
  const installed = installGlobals(opts);

  // A fresh module instance binds `extends BaseAdapter` to the current global.
  delete require.cache[require.resolve(file)];
  let Ctor;
  try {
    Ctor = require(file);
  } catch (e) {
    installed.restore();
    restoreLocation();
    throw new Error('[adapter-direct] ' + path.basename(file) + ': загрузка упала: ' + (e && e.stack || e));
  }
  if (typeof Ctor !== 'function') {
    installed.restore();
    restoreLocation();
    throw new Error('[adapter-direct] ' + path.basename(file) + ': module.exports не класс (' + typeof Ctor + ')');
  }

  let adapter;
  try {
    adapter = new Ctor();
  } catch (e) {
    installed.restore();
    restoreLocation();
    throw new Error('[adapter-direct] ' + path.basename(file) + ': конструктор упал: ' + (e && e.stack || e));
  }

  const sandbox = {
    window: global.window,
    document: opts.document || global.document,
    location: global.window && global.window.location,
    logs: installed.logs,
    called: installed.called
  };

  return {
    Ctor: Ctor,
    adapter: adapter,
    logs: installed.logs,
    called: installed.called,
    window: global.window,
    sandbox: sandbox,
    /** Fires a real CustomEvent so adapter listeners registered on window run. */
    fire: function (type, detail) {
      return global.window.dispatchEvent(new global.CustomEvent(type, { detail: detail }));
    },
    cleanup: function () {
      delete require.cache[require.resolve(file)];
      restoreLocation();
      installed.restore();
    }
  };
}

module.exports = {
  REPO_ROOT: REPO_ROOT,
  loadAdapter: loadAdapter,
  loadBase: loadBase
};
