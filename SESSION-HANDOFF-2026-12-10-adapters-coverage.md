# SESSION HANDOFF — 2026-12-10 — adapters coverage + history rewrite

> **2026-12-10: история переписана** (`git filter-repo`). SHA в этом файле —
> до перезаписи. `main` после перезаписи = `d46966f` (docs-коммиты сверху;
> фактический tip — `git log -1`); `cbec0d4` → `d8cd01f`;
> `2347311` → `10eb1fc`; `85ff6ff` → `abc7844`. Полная карта и бэкапы:
> `docs/HISTORY-REWRITE-2026-12-10.md`.

Передача следующей сессии. Контекст предыдущей заполнен; решения ниже
зафиксированы, чтобы не восстанавливать их по чату.

## 1. Состояние репозиториев

| Репозиторий | Ветка | HEAD | Что сделано |
| --- | --- | --- | --- |
| `ai-context-monitor` | `main` | `cbec0d4` | coverage-слой парсера, strict adapters, архивы документов |
| `deepseek-monitor-desktop` | `main` | `c26348b` (tag `v1.3.11`) | install-failed marker, 1.3.11 |
| `google-ai-monitor` | `master` | `4ad8004` (tag `v1.2.11`) | install-failed marker, 1.2.11 |

Временные клоны app-репозиториев лежат в `C:\Temp\opencode\qa\*`, но их
`.git` уже вычищен temp-клинером — перед работой **переклонировать**:

```powershell
git clone --depth 1 https://github.com/shtakan/deepseek-monitor-desktop.git
git clone --depth 1 https://github.com/shtakan/google-ai-monitor.git
```

## 2. Релизы и распространение

- Desktop **1.3.11 / 1.2.11** выпущены, tags `v1.3.11` / `v1.2.11`,
  rollout **100**, MSI SHA-256 совпадают с `latest.json`.
- 1.3.10/1.2.10 — промежуточные: окно `install_failed` перезаписывалось
  стартовой проверкой; 1.3.11 это исправляет.
- Marker-тест на 1.3.11 PASS: окно «Обновление не установлено» остаётся
  после 20 с, маркер удаляется.
- **AMO 2.4.6 public** (review 2026-12-07).
- **Chrome Web Store / Edge Add-ons недоступны**: сбор 5 USD из РФ /
  страновой блок. Зафиксировано в `docs/DISTRIBUTION.md`, README и отчётах.
- VM `aicm-updater-test` (Hyper-V, checkpoint `clean-installed`) оставлена;
  ISO-копия и диск AICM в `C:\Temp\opencode\hyper-v`.

## 3. Что уже закрыто по аудиту Qwen

- CI: Node 22 + `engines >=22`; allow-list `permissions`/`host_permissions`;
  бюджет размера prod-бандлов; audit → issue.
- Strict для `adapters/`: `tsconfig.strict.json`, `npm run lint:strict`,
  исправлен 41 тип в `utils/qwen-history-parser.ts` без изменения рантайма.
- Coverage: direct-import тесты `tests/qwen-history-parser-unit.test.js`
  (21 тест), покрытие файла **89,98 % st / 67,29 % br**, per-file ratchet
  85/60/90/85; общий coverage **19,1 %**.
- Документы: BUGS (62 КБ), PROJECT_HANDOFF (459 → 154 КБ),
  RELEASE_CHECKLIST (54 КБ) — в `docs/history/`.
- Аудит и приоритеты: `docs/audits/2026-12-09-qwen-code.md`.

Все гейты на `cbec0d4`: Jest **331 / 4973 / 7**, docs-hygiene 31/31, CI green.

## 4. Следующая задача A — direct-import слой для адаптеров

### Цель

Дать V8-coverage реальный сигнал по `adapters/*.ts`, не меняя runtime
поведение и не ломая classic-загрузку через `<script>`.

### Ограничения (проверено)

- `base-adapter.ts` экспортирует класс через `module.exports`;
- `claude/perplexity` и остальные **не экспортируют** класс, часть делает
  `window.addEventListener(...)` на верхнем уровне;
- contract-тесты грузят исходник через `new Function`-песочницу
  (`tests/helpers/adapter-harness.js`) — их нельзя ломать;
- build собирает classic-скрипты, порядок в manifest важен.

### Подзадачи (по одной, с тестами и coverage)

1. **Инвентаризация.** Для каждого адаптера: имя класса, top-level side
   effects, глобалы (`BaseAdapter`, `debugLog`, `window`, `document`,
   `aiCm*`), наличие CJS-хвоста, зависимости. Таблица — в отчёт сессии.
2. **Контракт экспорта.** В конец каждого адаптера добавить
   `if (typeof module !== 'undefined' && module.exports) module.exports = <Class>;`
   (как в `base-adapter.ts`). Top-level `window`-обращения обернуть
   `typeof window !== 'undefined'`. Runtime в браузере не меняется.
3. **Bootstrap для тестов.** `tests/helpers/adapter-direct.js`: jsdom
   `window`/`document`/`location`, `global.BaseAdapter`, `debugLog`,
   заглушки `aiCm*`, `normalizeUsage`; функция `loadAdapter(name)` с
   очисткой глобалов между тестами.
4. **Пилот `claude-adapter`.** Экспорт + guard + прямой тест:
   конструктор, `siteName`, `defaultModel`, `extractMessages` на маленьком
   DOM-фикстуре. Цель — ≥60 % statements по файлу.
5. **Остальные по возрастанию:** `perplexity`, `gemini`, `chatgpt`,
   `deepseek`, `google-search`, `aistudio`, `qwen`. Один коммит на адаптер,
   contract-тесты остаются зелёными.
6. **Coverage ratchet.** После каждого адаптера добавлять per-file threshold
   с запасом 3–5 п.п. от факта; общий `collectCoverageFrom` уже включает
   `adapters/**/*.ts`.
7. **Гейты.** `npm test`, `npx tsc --noEmit`, `npm run lint:strict`,
   `npm run lint:baseline`, `npm run build:prod`, `npm run check:size`,
   `npm run check:permissions`, docs-hygiene.

### Стоп-условия

- изменился runtime-байткод или размер бандла сверх бюджета;
- упал любой contract-тест адаптера;
- адаптер требует рефакторинга логики, а не только экспорта — вынести в
  отдельную задачу, не смешивать с coverage.

## 5. Следующая задача B — git filter-repo (только пауза релизов)

### Цель

Убрать из истории `docs/videos/*.mp4` (pack 44,55 MiB; blob `a20fb59…`).
Операция **destructive**, только по явному подтверждению владельца.

### Подзадачи

1. **Окно.** Нет активных релизов/тегов/CI; рабочее дерево чистое; CI green.
2. **Бэкапы.** `git clone --mirror` на отдельный диск + `git bundle create`
   + копия рабочей папки; записать SHA всех веток и тегов.
3. **Инвентаризация.** `git rev-list --objects --all` → все `docs/videos/*`;
   `git count-objects -vH` до/после.
4. **Dry-run в зеркале.** `git filter-repo --path docs/videos --invert-paths`
   на клоне; сравнить `git ls-tree -r HEAD` без удалённых путей, число
   коммитов и даты; прогнать тесты.
5. **Публикация.** Заморозить push; force-push всех веток и тегов; проверить
   свежий клон, CI, GitHub Releases (ассеты остаются, SHA тегов меняются).
6. **Пост.** Обновить STATE/handoff с новыми SHA; предупредить о
   необходимости переклонировать; `git gc`/expire reflog по желанию.

### Стоп-условия

- нет свежего зеркала/бандла;
- изменились деревья коммитов вне удалённых путей;
- есть незапушенные изменения или активный release workflow.

## 6. Решение по сессии

Контекст заполнен больше половины, впереди архитектурный рефакторинг и
destructive-операция. **Не сжимать сессию, а начать новый чат с этим
handoff.** В новом чате: прочитать файл, переклонировать app-репозитории,
начать с подзадачи A1–A4 (инвентаризация → контракт → bootstrap → пилот
Claude). Filter-repo не запускать без отдельного «да» владельца и паузы
релизов.
