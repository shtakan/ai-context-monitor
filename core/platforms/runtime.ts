/**
 * core/platforms/runtime.ts — типизированный runtime-слой платформы
 * (Clean core, Phase 3).
 *
 * Descriptor — данные из registry.json (id, matches, scripts, entry, порядок).
 * Runtime — производная форма для chrome.scripting: descriptor + registration.
 * Никакой логики платформы здесь нет; только типы и чистый маппинг.
 */

import type { PlatformDescriptor } from './registry.ts';

/** Форма, которую принимает chrome.scripting.registerContentScripts. */
export interface PlatformRegistration {
  id: string;
  matches: string[];
  js: string[];
  runAt: PlatformDescriptor['runAt'];
  world: PlatformDescriptor['world'];
  allFrames: boolean;
}

/** Платформа в runtime-форме: исходный descriptor + регистрация. */
export interface PlatformRuntime {
  descriptor: PlatformDescriptor;
  registration: PlatformRegistration;
}

/** Чистый маппинг descriptor → runtime; массивы копируются от мутаций. */
export function toPlatformRuntime(descriptor: PlatformDescriptor): PlatformRuntime {
  return {
    descriptor,
    registration: {
      id: descriptor.registrationId,
      matches: descriptor.matches.slice(),
      js: descriptor.scripts.slice(),
      runAt: descriptor.runAt,
      world: descriptor.world,
      allFrames: descriptor.allFrames,
    },
  };
}

/** Все платформы в runtime-форме, в порядке registry. */
export function platformRuntimes(descriptors: PlatformDescriptor[]): PlatformRuntime[] {
  return descriptors.map(toPlatformRuntime);
}
