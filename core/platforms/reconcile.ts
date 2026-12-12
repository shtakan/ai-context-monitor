/**
 * core/platforms/reconcile.ts — политика идемпотентной сверки динамических
 * регистраций платформ (Architecture hardening, шаг 2).
 *
 * Чистые функции: chrome API здесь нет. background.ts передаёт io-операции,
 * а applyPlatformReconcile применяет план: unregister → register.
 *
 * Зачем: MV3 не перечитывает js[]/matches у уже зарегистрированного id.
 * Раньше помогал только ручной бамп registrationId; теперь существующая
 * регистрация сравнивается с descriptor и перерегистрируется на месте, а
 * старые версии id снимаются автоматически.
 */

import type { PlatformRegistration, PlatformRuntime } from './runtime.ts';

/** Минимальная форма chrome.scripting.RegisteredContentScript для сверки. */
export interface RegisteredScriptLike {
  id: string;
  matches?: string[];
  js?: string[];
  runAt?: string;
  world?: string;
  allFrames?: boolean;
}

export type PlatformReconcileAction = 'ok' | 'created' | 'updated' | 'cleaned';

export interface PlatformReconcilePlan {
  action: PlatformReconcileAction;
  register: boolean;
  /** Существующие id, которые надо снять до регистрации (старые версии + сам id). */
  unregister: string[];
}

function sameList(a: string[] | undefined, b: string[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Совпадает ли существующая регистрация с желаемой по всем заданным полям. */
export function sameRegistration(existing: RegisteredScriptLike, desired: PlatformRegistration): boolean {
  return (
    existing.id === desired.id &&
    sameList(existing.matches, desired.matches) &&
    sameList(existing.js, desired.js) &&
    (existing.runAt || 'document_idle') === desired.runAt &&
    (existing.world || 'ISOLATED') === desired.world &&
    (existing.allFrames === true) === desired.allFrames
  );
}

/**
 * `ai-cm-qwen-intercept-v4` — versioned sibling для базы
 * `ai-cm-qwen-intercept`; `-v5-backup` и прочие суффиксы не считаются.
 */
function isVersionedSibling(id: string, base: string): boolean {
  if (id.indexOf(base + '-v') !== 0) return false;
  return /^-v\d+$/.test(id.slice(base.length));
}

/**
 * План сверки одной платформы:
 * - `unregister` — что снять (старые id + текущий id, если он изменился);
 * - `register` — нужна ли (пере)регистрация;
 * - `action` — ok | created | updated | cleaned для диагностики.
 */
export function planPlatformReconcile(
  runtime: PlatformRuntime,
  existingById: Record<string, RegisteredScriptLike>
): PlatformReconcilePlan {
  const desired = runtime.registration;
  const current = existingById[desired.id];
  const base = desired.id.replace(/-v\d+$/, '');
  const unregister: string[] = [];

  const add = (id: string): void => {
    if (id !== desired.id && existingById[id] && unregister.indexOf(id) === -1) {
      unregister.push(id);
    }
  };

  for (const id of runtime.descriptor.unregisterIds || []) add(id);
  for (const id of Object.keys(existingById)) {
    if (id === desired.id) continue;
    if (id === base || isVersionedSibling(id, base)) add(id);
  }

  const same = !!current && sameRegistration(current, desired);
  if (!same && current) unregister.push(desired.id);
  const register = !same;
  const action: PlatformReconcileAction = register
    ? (current ? 'updated' : 'created')
    : (unregister.length > 0 ? 'cleaned' : 'ok');
  return { action, register, unregister };
}

/** chrome-операции, которые применяет background; в тестах — фейки. */
export interface PlatformReconcileIo {
  unregister(ids: string[]): Promise<void> | void;
  register(id: string, registration: PlatformRegistration): Promise<void> | void;
}

/** Применить план: сначала снять устаревшее, затем (пере)регистрировать. */
export async function applyPlatformReconcile(
  runtime: PlatformRuntime,
  existingById: Record<string, RegisteredScriptLike>,
  io: PlatformReconcileIo
): Promise<PlatformReconcilePlan> {
  const plan = planPlatformReconcile(runtime, existingById);
  if (plan.unregister.length > 0) await io.unregister(plan.unregister);
  if (plan.register) await io.register(runtime.registration.id, runtime.registration);
  return plan;
}
