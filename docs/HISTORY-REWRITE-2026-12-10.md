# History rewrite — 2026-12-10

Удаление `docs/videos/*.mp4` из истории `shtakan/ai-context-monitor`
(`git filter-repo`, blob `a20fb59be0cd1473e5a585c3506a9353e6b6eed8`,
`docs/videos/ai-context-monitor-demo-v2.0.13.mp4`, 31 897 251 B).

## Результат

| Параметр | До | После |
| --- | --- | --- |
| `main` | `e1f5910d9ccbe8286b10e797ae0380d2c01836d1` | `d46966f4bc71b0971b779697b277aa42eeeedc94` |
| Коммитов во всех refs | 1467 | 1466 |
| Pack в зеркале | 47,78 MiB | 17,54 MiB |
| Pack в свежем `git clone` | 44,55 MiB | 17,49 MiB |
| Ветки / теги | 5 / 63 | 5 / 63 |
| GitHub Releases / assets | 59 / 73 | 59 / 73 (имена совпадают) |

`d46966f` — tip `main` сразу после перезаписи; документационные коммиты идут
сверху (фактический tip — `git log -1`).

Удалён один пустой коммит `a20fb59` («add demo video»): после вырезания пути
в нём не осталось изменений. Коммит `e4449a5` («move demo video…») сохранён —
в нём были ещё README/STATE.

## Бэкапы

Каталог: `D:\ai-context-monitor-backups\2026-12-10\`

- `ai-context-monitor-remote-mirror.git` — зеркало origin до перезаписи (80 refs);
- `ai-context-monitor-local-mirror.git` — зеркало локального репозитория (87 refs,
  включая локальные ветки);
- `ai-context-monitor-all.bundle` — `git bundle --all` (45 255 090 B, verify OK);
- `worktree-copy\` — полная копия рабочей папки (0,32 GB);
- `refs-before.txt` — `git show-ref` до операции (87 строк).

## Проверки

- Все 80 refs зеркала сохранены по именам; для 45 тегов дерево отличается
  **только** `docs/videos/*` (0 неожиданных путей).
- `git fsck --full` — чисто и в переписанном зеркале, и в свежем клоне.
- `HEAD^{tree}` до/после совпадает: `240cff29c8271037d2c8722f56cee4d6440e5ac3`.
- Свежий `git clone`: `docs/videos/` отсутствует, 1459 коммитов в `main`,
  63 тега, pack 17,49 MiB.
- Тесты в клоне переписанной истории: **339 suites / 5104 passed / 9 skipped**
  (9 skip — gitignored live-фикстуры, в CI так же); с копией `tools/*`
  фикстур — 339/5104 без падений. `tsc --noEmit` — 0.
- GitHub Actions: Lint #679 **success** на `d46966f`
  (`https://github.com/shtakan/ai-context-monitor/actions/runs/48480089214`).
- CI-гард: `.github/workflows/lint.yml` с `fetch-depth: 0` проверяет
  `git rev-list --objects --all` и падает, если `docs/videos/` снова достижим
  из любого ref (защита от merge старого клона/форка).
- GitHub Releases: 59 релизов / 73 asset, манифест имён до/после идентичен.

## GitHub Support

- Тикет: **#5127064** («Sensitive data removal (Repositories)»), открыт
  2026-12-10, статус **Open**, приоритет **Low**.
- Запрошены: dereference/delete `refs/pull/1..12`, server-side GC и удаление
  cached views. Ждём ответ Support; повторный тикет не создавать.
- После ответа проверить: `git fetch origin refs/pull/7/head` +
  `git rev-list --objects FETCH_HEAD | findstr docs/videos` — должно быть пусто.

## Ограничение: `refs/pull/*`

GitHub хранит закрытые PR как скрытые refs `refs/pull/1..12/head`. Force-push
их не обновляет; после перезаписи они по-прежнему указывают на старую историю,
и blob видео остаётся достижим, например:

```text
git fetch origin refs/pull/7/head
git rev-list --objects FETCH_HEAD | findstr docs/videos
```

Все 12 PR закрыты; штатного API удалить/переписать `refs/pull/*` нет.
Обычный `git clone` их не тянет, поэтому pack и рабочие клоны чистые, но
для полного удаления blob из хранилища GitHub нужен запрос в GitHub Support
(«remove unreachable objects / hidden refs») либо удаление репозитория.
Это единственный остаточный носитель старого blob на origin.

## Локальный клон

**Очищен 2026-12-10.** Удалены локальные ветки, державшие старую историю
(`deps/globals-17.15.0`, `deps/jest-30`, `pr-1`, `pr-2`, `pr-3`, `pr-4`,
`pr-5`, плюс временный `refs/tmp/pr1`), затем:

```powershell
git reflog expire --expire=now --all
git gc --prune=now
```

Проверка: `git rev-list --objects --all` больше не находит `docs/videos/`;
pack локального клона — **12,95 MiB**. SHA удалённых веток сохранены в
`D:\ai-context-monitor-backups\2026-12-10\deleted-local-branches.txt`.

Remote `main`/теги/`feature/*`/`release/*` переписаны. Если старые объекты
в другом локальном клоне не нужны — та же последовательность (удалить
локальные ветки со старой историей → expire reflog → gc) либо просто
переклонировать репозиторий.

## Карта коммитов `main`

| Старый | Новый | Тема |
| --- | --- | --- |
| `cbec0d4` | `d8cd01f` | test: add direct-import unit coverage for qwen history parser |
| `2347311` | `10eb1fc` | docs: add session handoff for adapters coverage and history rewrite |
| `85ff6ff` | `abc7844` | test: add direct-import adapter coverage layer with claude pilot |
| `cc65859` | `dafdbfd` | test: add direct-import coverage for perplexity adapter |
| `c4d8f02` | `9caf6e3` | test: add direct-import coverage for gemini adapter |
| `17c7b78` | `b19141d` | test: add direct-import coverage for chatgpt adapter |
| `2c89bf6` | `b8bf36b` | test: add direct-import coverage for deepseek adapter |
| `07d4f27` | `19e9496` | test: add direct-import coverage for google-search adapter |
| `ecef5d4` | `56c1b5a` | test: add direct-import coverage for aistudio adapter |
| `f6eccf2` | `58e9eb8` | test: add direct-import coverage for qwen adapter |
| `e1f5910` | `d46966f` | docs: record final adapter coverage metrics (A5) |

## Карта тегов

Полные SHA в каталоге бэкапа (`refs-before.txt`); ниже — короткие.

| Тег | Старый тег | Новый тег | Старый коммит | Новый коммит |
| --- | --- | --- | --- | --- |
| `v1.15.3` | `51620d0` | `51620d0` | `3200001` | `3200001` |
| `v1.19.3` | `474dab3` | `474dab3` | `1f12cbf` | `1f12cbf` |
| `v2.0.0` | `40f6d6d` | `40f6d6d` | `3191cba` | `3191cba` |
| `v2.0.10` | `083caa7` | `083caa7` | `083caa7` | `083caa7` |
| `v2.0.11` | `0aaa388` | `0aaa388` | `0aaa388` | `0aaa388` |
| `v2.0.12` | `17a47c7` | `17a47c7` | `17a47c7` | `17a47c7` |
| `v2.0.13` | `e12988b` | `e12988b` | `7562994` | `7562994` |
| `v2.0.15` | `c95cc57` | `301cb35` | `c95cc57` | `301cb35` |
| `v2.0.16` | `f94dc1f` | `fa2f639` | `4359a39` | `13ea7b0` |
| `v2.0.17` | `2425194` | `04b89c6` | `d4cb458` | `d37ce35` |
| `v2.0.18` | `30f3542` | `cbf9309` | `e3a5889` | `b3eb064` |
| `v2.0.19` | `c817221` | `68ff81b` | `a58fbe4` | `a56f4fe` |
| `v2.0.2` | `b00a532` | `b00a532` | `b00a532` | `b00a532` |
| `v2.0.20` | `673e472` | `5f54980` | `37aba00` | `0d5b433` |
| `v2.0.21` | `38251d5` | `f599d9f` | `0ccd8ce` | `cc17066` |
| `v2.0.22` | `e8127d7` | `69be17b` | `046dd82` | `5cc6022` |
| `v2.0.23` | `32e2029` | `a9c9da9` | `34f8df0` | `a0f2b49` |
| `v2.0.24` | `9a59620` | `1c93ece` | `e16134d` | `f9d59a4` |
| `v2.0.25` | `023c4e6` | `cfd5f06` | `d9bb7d8` | `f0700d5` |
| `v2.0.26` | `5c8e57e` | `1855c0c` | `1bb7781` | `c5c837c` |
| `v2.0.27` | `d6aa88c` | `0e3222b` | `f7de465` | `5caa2e0` |
| `v2.0.28` | `700394a` | `05e9cce` | `f4f64b3` | `fc71fdc` |
| `v2.0.29` | `8b47ce5` | `02cef7d` | `e15b308` | `ab6da72` |
| `v2.0.3` | `3b99782` | `3b99782` | `f8ec662` | `f8ec662` |
| `v2.0.30` | `9040896` | `6d521ad` | `775d840` | `c44d73e` |
| `v2.0.31` | `09b8702` | `5a1946e` | `9f59278` | `d342ab6` |
| `v2.0.32` | `c439faf` | `2c52853` | `bab6570` | `37b07f2` |
| `v2.0.33` | `4977eae` | `7fc1506` | `4c9ba71` | `1d4ea97` |
| `v2.0.34` | `d7ae3d4` | `05d918b` | `e870f9e` | `281bfac` |
| `v2.0.35` | `f7d2de1` | `52893ae` | `6dd2717` | `5dd7978` |
| `v2.0.36` | `d2c4ac8` | `c20523f` | `ffefbe4` | `d174a5e` |
| `v2.0.37` | `baa2f43` | `f6504e6` | `baa2f43` | `f6504e6` |
| `v2.0.38` | `1a741c9` | `fc143c2` | `0f194f9` | `20744b5` |
| `v2.0.39` | `ff6e232` | `a2746f7` | `d2c1799` | `e1ab743` |
| `v2.0.4` | `5b25a8f` | `5b25a8f` | `a7f73a8` | `a7f73a8` |
| `v2.0.40` | `a0710ec` | `0bdc51a` | `3b305d5` | `518d73f` |
| `v2.0.41` | `0c7c5f1` | `aa4a1a0` | `64c5d47` | `80f2bfb` |
| `v2.0.42` | `aa79aeb` | `f94945f` | `45cfaa1` | `247528d` |
| `v2.0.43` | `4d65c84` | `b7e623d` | `894c07c` | `1e070b6` |
| `v2.0.44` | `48c141a` | `b836fe9` | `0a703e3` | `de9286e` |
| `v2.0.5` | `aae7207` | `aae7207` | `364e886` | `364e886` |
| `v2.0.6` | `3df3b90` | `3df3b90` | `3d0c5ae` | `3d0c5ae` |
| `v2.0.7` | `3c842fa` | `3c842fa` | `ae35785` | `ae35785` |
| `v2.0.8` | `ad82521` | `ad82521` | `1d3de6c` | `1d3de6c` |
| `v2.0.9` | `377aab9` | `377aab9` | `377aab9` | `377aab9` |
| `v2.1.0` | `19dfe30` | `9b54c7d` | `5660f9f` | `ca192ab` |
| `v2.1.1` | `cf6a797` | `1decb46` | `21ef561` | `3e2d16a` |
| `v2.1.2` | `0c482e4` | `ea4653e` | `b36b3c0` | `e374882` |
| `v2.1.3` | `1e46a85` | `cf537dc` | `1e46a85` | `cf537dc` |
| `v2.1.4` | `5072584` | `62b7954` | `d2194cc` | `e2c5b58` |
| `v2.1.5` | `d1401e1` | `17f7b8f` | `4e2916a` | `955f375` |
| `v2.2.0` | `ab9e7b7` | `7b4fde7` | `a17cd1c` | `087128f` |
| `v2.2.0-rc.1` | `2822c2f` | `1c0f51b` | `a9ba845` | `92b9ab0` |
| `v2.2.0-rc.2` | `e048b5a` | `9541e74` | `b455793` | `8189ab8` |
| `v2.2.1` | `303c28f` | `a9fa758` | `231a3fb` | `e174b20` |
| `v2.4.0` | `fc9a992` | `2d0ee8a` | `f8c2a33` | `285f573` |
| `v2.4.0-bug25` | `2e686b2` | `3df481d` | `e85e063` | `c7b526a` |
| `v2.4.1` | `517048d` | `db92387` | `718bc1e` | `f49554c` |
| `v2.4.2` | `26f0e08` | `248f3e1` | `a8889ed` | `db98da0` |
| `v2.4.3` | `156f8e0` | `2846c97` | `5166862` | `5771c28` |
| `v2.4.4` | `1ec1e8d` | `bde4d1f` | `1ec1e8d` | `bde4d1f` |
| `v2.4.5` | `07941eb` | `2b5f8aa` | `ef4f70d` | `551734f` |
| `v2.4.6` | `cdf3e9d` | `e860d08` | `449a2d9` | `d1bc5a9` |

## Переклон

```powershell
git clone https://github.com/shtakan/ai-context-monitor.git
```

В существующем клоне:

```powershell
git fetch origin --prune --tags --force
git reset --hard origin/main
git fetch --tags --force
```
