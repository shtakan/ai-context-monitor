# Content observer DI/state spike (2026-12-12)

Статус: **spike завершён, рекомендация — no-go на полный перенос сейчас; нужен
behavior-тест observer и поэтапный host-контракт.**

Roadmap: `docs/decisions/2026-12-architecture-hardening-roadmap.md`, шаг 4
(DI/state-spike для stateful-кластера). Кандидат — `core/content-observer.ts`
(5,1 КБ, MutationObserver).

## Почему observer

- Единственный потребитель `startObserving` — `content.ts` и `content-qwen.ts`;
  `aiCmDomRevisionNow` читает `content-process-prelude.ts`.
- Модуль небольшой, но держит таймер, MutationObserver и несколько глобальных
  флагов; это типичный stateful-шов.
- Прямых behavior-тестов observer нет — только косвенные через content-сценарии.

## Инвентаризация зависимостей

| Зависимость | Кто владеет | Чтение/запись |
|---|---|---|
| `observer` | `core/state.ts` | disconnect/assign в `startObserving` |
| `updateTimer` | `core/state.ts` | clear/set |
| `isInitialized` | `core/state.ts` | read |
| `getCurrentConvId` | `core/content.ts`/state | read |
| `aiCmDomTextSig` | `core/content.ts` | read |
| `aiCmSiteConvFired` | `core/content.ts` | read |
| `aiCmLastDomEmitConvId` / `aiCmLastDomEmitSig` | `core/content.ts` | read/write |
| `aiCmIsWidgetNode` | `core/widget.ts` | read |
| `aiCmDiagLine` | `utils/debug.ts` | read |
| `tryInit` / `processAndSend` | `core/content.ts` | call |
| `aiCmDomRevision` | сам модуль | increment/read |
| `swallowSoft` | `utils/debug.ts` | read |

## Предлагаемый host-контракт

```ts
export interface AiCmObserverHost {
  isWidgetNode(node: Node): boolean;
  getCurrentConvId(): string | null;
  domTextSig(): string;
  siteConvFired(): boolean;
  diagLine(tag: string, data: Record<string, unknown>): void;
  isInitialized(): boolean;
  tryInit(): void;
  processAndSend(): void;

  getObserver(): MutationObserver | null;
  setObserver(value: MutationObserver | null): void;
  getUpdateTimer(): ReturnType<typeof setTimeout> | null;
  setUpdateTimer(value: ReturnType<typeof setTimeout> | null): void;

  getLastDomEmit(): { convId: string | null; sig: string | null };
  setLastDomEmit(convId: string | null, sig: string | null): void;
}

export function createContentObserver(host: AiCmObserverHost): {
  revision(): number;
  startObserving(): void;
};
```

`aiCmDomRevision` остаётся внутри фабрики; `startObserving` больше не читает
глобальный `observer`, а получает его через host.

## Каскад

`content-observer.ts` — не единственный потребитель:

- `content-qwen.ts` вызывает `startObserving()` (classic);
- `content-process-prelude.ts` читает `aiCmDomRevisionNow()` (classic).

Если observer становится ESM, эти два classic-модуля не могут импортировать его
без собственной ESM-миграции. Варианты:

1. **Полный каскад:** перевести `content-qwen.ts` и `content-process-prelude.ts`
   на ESM. Оба большие и stateful — это уже не один модуль, а кластер.
2. **Гибрид:** ESM-фабрика + тонкий global-мост
   (`window.aiCmDomRevisionNow`/`startObserving`) для двух classic-потребителей.
   Мост сохраняет shared scope, но реализация и host-контракт становятся явными.
3. **Оставить как есть** до появления behavior-теста observer.

## Оценка

- Behavior-тест observer (фейковый MutationObserver + host): 0,5 дня.
- ESM-фабрика + host + мост: 0,5–1 день.
- Полный каскад prelude/qwen: 2–3 дня, высокий риск.

## Решение

**No-go на полный перенос observer сейчас.** Причины:

- нет behavior-теста, который поймает регресс таймера/дедупа/SPA-сигнатур;
- полный каскад затрагивает два больших stateful-модуля;
- гибрид с global-мостом не убирает shared scope до конца, а даёт лишь
  косметический выигрыш.

**Go для следующего шага, если волна продолжится:** сначала behavior-тест
observer на фейковом MutationObserver и host, затем гибридная фабрика с
global-мостом; только после зелёных тестов обсуждать каскад prelude/qwen.

## Что это значит для №4

Чистые модули исчерпаны; следующий ощутимый шаг — не механический перенос, а
кластерная ESM/DI-миграция с тестами. Пока это не окупается по риску/времени,
волну №4 разумно остановить на достигнутом (−92 байта, 2 модуля) и перейти к
№5 (lazy-платформы) или вернуться к №4 позже с budget на тесты.
