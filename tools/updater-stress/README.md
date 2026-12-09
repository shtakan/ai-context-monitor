# Стресс-тест автообновления desktop-приложений

Набор негативных сценариев для updater'а `DeepSeek-Monitor` и
`Google-AI-Monitor` (Tauri 2 + `tauri-plugin-updater` + minisign + passive MSI).
Задача — не «доказать, что работает», а найти места, где приложение ломается
непредсказуемо: без сети, с битым состоянием, при обрыве, при отказе UAC.

Всё, что скрипт меняет, он восстанавливает: правила firewall, `install-id`,
файл-заполнитель, запущенные процессы. Артефакты релиза, ключи, подписи,
`latest.json` и содержимое профиля не трогаются.

## Быстрый старт

```powershell
# посмотреть версии и путь, ничего не меняя
powershell -NoProfile -ExecutionPolicy Bypass -File .\Invoke-UpdaterStress.ps1 -App both -DryRun

# безопасный набор на обоих приложениях (~2-3 минуты, окна приложения будут открываться и закрываться)
powershell -NoProfile -ExecutionPolicy Bypass -File .\Invoke-UpdaterStress.ps1 -App both

# один сценарий
powershell -NoProfile -ExecutionPolicy Bypass -File .\Invoke-UpdaterStress.ps1 -App deepseek -Scenario orphan-check

# обрыв сети во время уже начатого скачивания (нужен админ, сначала запусти приложение и скачивание)
powershell -NoProfile -ExecutionPolicy Bypass -File .\Invoke-UpdaterStress.ps1 -App deepseek -Scenario network-cut -BlockSeconds 20

# нет доступного обновления? откатить приложение на предыдущий релиз и обновляться с него
powershell -NoProfile -ExecutionPolicy Bypass -File .\Prepare-OldVersion.ps1 -App deepseek -Version 1.3.8

# поймать обрыв именно в середине загрузки: watcher сам заблокирует сеть, когда пойдут байты
powershell -NoProfile -ExecutionPolicy Bypass -File .\Watch-DownloadAndCut.ps1 -App deepseek
```

Отчёт: `report.md` + `report.json` в `C:\Temp\opencode\updater-stress\<дата>`.
Путь можно задать через `-OutDir`.

## Слой A. Автоматические сценарии

| Сценарий | Что делает | Критерий PASS | Что восстанавливается |
| --- | --- | --- | --- |
| `baseline` | Снимает снимок: версия MSI, версия exe, процессы, хвост `updater.log`, хеш `install-id`, размеры профиля, свободное место | Все артефакты на месте, версии совпадают | — |
| `no-network` | Блокирует исходящий трафик **только этого exe** правилом firewall, запускает приложение на 45 с | Приложение живо, в логе нет `panic/fatal`, версия не изменилась | Правило firewall, процесс |
| `network-cut` | Блокирует трафик exe на N секунд, пока приложение уже запущено (имитация обрыва на скачивании) | Приложение живо, ошибка показывается, старая версия остаётся | Правило firewall || `bad-install-id` | Заменяет `install-id` на мусор, запускает приложение | Не падает, cohort не ломает проверку | Исходные байты `install-id` |
| `double-instance` | Запускает второй экземпляр при уже работающем | Второй процесс завершается, остаётся один | Процессы |
| `orphan-check` | Закрывает главное окно через `CloseMainWindow()` | Процесс завершается, скрытых окон не остаётся (регрессия zombie-бага) | Процессы |
| `kill-during-check` | Убивает дерево процессов через 4 с после старта, затем запускает снова | После kill нет сирот, повторный запуск открывает окно | Процессы |
| `disk-low` | Заполняет диск, оставляя ~25 МБ, запускает приложение | Приложение живо, ошибка понятная, старая версия цела | Файл-заполнитель |

`disk-low` требует `-AllowDestructive -Force` и запускается только в VM
(проверка по модели компьютера). На рабочей машине не запускать.

## Подготовка N-1 для обрыва загрузки

`network-cut` имеет смысл только когда обновление реально доступно. Если
установлена последняя версия, скачивать нечего. `Prepare-OldVersion.ps1`
скачивает предыдущий MSI с GitHub Releases, проверяет SHA-256, удаляет
текущую per-machine установку и ставит N-1; профиль в `%APPDATA%` остаётся.

```powershell
# из elevated PowerShell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Prepare-OldVersion.ps1 -App deepseek -Version 1.3.8
```

Дальше: открыть приложение, дождаться «Доступно обновление», нажать Download
и сразу выполнить `network-cut` в другом elevated-окне. После теста дать
приложению обновиться обратно.

`Watch-DownloadAndCut.ps1` делает это надёжнее: запускается elevated, ждёт
всплеск чтения у процесса (это и есть скачивание MSI), блокирует сеть на
`-BlockSeconds`, затем снимает правило и печатает хвост `updater.log`.
Порядок: watcher → приложение → «Download». Если ссылка быстрая и MSI
прилетает мгновенно, watcher всё равно успевает сработать на первых байтах.

## Локальный HTTPS-endpoint (детерминированные протокольные тесты)

Приложение читает `AI_CM_UPDATER_ENDPOINT`, поэтому можно подменить GitHub
на свой сервер без пересборки. Манифест и MSI настоящие: подпись остаётся
production, приложение проверяет её своим встроенным ключом.

```powershell
# 1. скачать реальный latest.json + MSI, переписать url на 127.0.0.1
powershell -NoProfile -ExecutionPolicy Bypass -File .\local\Prepare-Manifest.ps1 -App deepseek -Version 1.3.9

# 2. создать и доверить временный сертификат для 127.0.0.1 (Windows спросит подтверждение)
powershell -NoProfile -ExecutionPolicy Bypass -File .\local\Setup-LocalEndpoint.ps1 -Install

# 3. запустить сервер (в отдельном окне)
$env:PFX_PATH = "$PWD\local\local-cert.pfx"; $env:PFX_PASS = 'qa'
node .\local\server.js

# 4. запустить приложение на локальный endpoint
$env:AI_CM_UPDATER_ENDPOINT = 'https://127.0.0.1:8788/latest.json'
$env:AI_CM_UPDATER_NO_PROXY = '1'
& 'C:\Program Files\DeepSeek-Monitor\pake-deepseekmonitor.exe'
```

Поведение сервера задаётся `local\case.json` (читается на каждый запрос):

| case.json | Что проверяет |
| --- | --- |
| `{}` | Обычная проверка и полная загрузка |
| `{"cutAfterBytes":150000}` | Обрыв загрузки на 150 КБ |
| `{"delayMs":50}` | Медленный канал |
| `{"status":404}` / `{"status":500}` | Ошибка сервера |
| `{"malformed":true}` | Битый JSON |
| `{"rollout":0}` | Пауза rollout |
| `{"disabled":true}` | Kill-switch |
| `{"version":"1.3.8"}` | Downgrade |
| `{"badSignature":true}` | Чужая подпись |
| `{"sha256":"0000…"}` | Несовпадение SHA-256 |

Важно: авто-проверка молча пропускается, если в
`%APPDATA%\<Product>\updater\snooze.json` лежит свежий snooze (24 ч). Перед
тестом файл удалить или сделать бэкап. `updater.log` покажет
`update available`, `download error`, `startup check failed`.

После тестов обязательно:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\local\Setup-LocalEndpoint.ps1 -Remove
```

Скрипт убирает сертификат из `CurrentUser\Root` и `CurrentUser\My` и удаляет
PFX. Сам по себе сертификат действует только для `127.0.0.1` и живёт 3 дня.

## Слой B. Протокол и манифест

Эти кейсы нельзя проверить на production-эндпоинте: они требуют подмены
`latest.json`. Нужна QA-сборка с локальным endpoint (та, что использовалась в
pilot'е с QA-ключом) и локальный HTTPS-сервер.

| Кейс | Ответ сервера | Ожидание |
| --- | --- | --- |
| Нет обновления | `latest.json` с текущей версией | «Обновлений нет», никаких окон сверх обычного |
| 404 / 500 | ошибка | Понятная ошибка, приложение работает, повтор возможен |
| Битый JSON | обрезанный файл | Ошибка разбора, без падения |
| Нет полей | без `signature` / `sha256` / `size` / `url` | Отказ до скачивания |
| Неверная подпись | `signature` от другого ключа | Отказ после скачивания, MSI не запускается |
| Несовпадение `sha256` | правильная подпись, другой файл | Отказ, установка не начинается |
| Несовпадение `size` | заниженный/завышенный размер | Отказ до установки |
| Downgrade | версия ниже установленной | Обновление не предлагается |
| `rollout: 0` | манифест с нулевым rollout | `paused`, окно не показывается |
| `disabled: true` | kill-switch | Никаких проверок/уведомлений |
| HTTP вместо HTTPS | `http://` endpoint | Отказ (insecure transport запрещён) |
| Медленный сервер | задержка больше таймаута | Таймаут, приложение работает, следующая попытка успешна |
| Редирект на HTTP | 302 на `http://` | Отказ |

## Слой C. Ручная матрица

Скрипт не может нажать «Нет» в UAC (secure desktop), пройти SmartScreen или
оценить текст ошибки. Эти шаги остаются ручными; отчёт печатает их чек-лист.

### UAC cancel — чистая non-elevated VM, Windows 10 x64

1. Поставить предыдущую версию под обычным пользователем (не админ).
2. Запустить приложение, вызвать обновление (`Ctrl+Alt+U` или стартовая проверка).
3. В окне UAC нажать **Нет**.
4. PASS: старая версия запускается, история и настройки целы, нет
   полуустановленных файлов, повторная попытка проходит.
5. Отдельно проверить: после отмены приложение не остаётся «мёртвым» —
   повторный запуск открывает окно (это и есть регрессия zombie-бага).

### SmartScreen — без Authenticode

1. Скачать MSI в Edge/Chrome с включённым SmartScreen.
2. PASS: диалог «Windows защитила ваш компьютер» проходится через
   «Подробнее → Выполнить всё равно», установка и запуск успешны.
3. Записать точный текст диалога — он пойдёт в инструкцию к релизу.

### Антивирус

1. Оставить real-time protection включённым, выполнить обновление, затем
   прогнать ручную проверку каталога установки и `%APPDATA%\<Product>`.
2. PASS: ничего не ушло в карантин, событий детекта нет.
3. Доказательства: `Get-MpThreatDetection`, `Get-MpThreat`.

### Диск полон

1. Оставить меньше ~30 МБ (сценарий `disk-low` или маленький VHD).
2. PASS: внятная ошибка, текущая версия работает, после освобождения места
   обновление проходит.

## Тестовая VM для «диск полон» и UAC-cancel

Hyper-V на Windows 10 Pro уже включён; нужен только ISO Windows 10 x64.
Скрипт создаёт Gen2 VM с диском 40 ГБ, подключает ISO и сеть:

```powershell
# elevated; ISO должен быть скачан заранее (~5-6 ГБ)
powershell -NoProfile -ExecutionPolicy Bypass -File .\New-TestVm.ps1 -IsoPath D:\iso\Win10_22H2.iso
```

После установки Windows: `Checkpoint-VM -Name aicm-updater-test -SnapshotName clean`.
Дальше внутри VM — установка предыдущей версии приложения, UAC-cancel, заполнение
диска до <30 МБ и откат к checkpoint между сценариями.

## Ограничения

- Скрипт проверяет **устойчивость клиента**, а не корректность манифеста.
- `no-network`/`network-cut` требуют прав администратора (firewall).
- Версия обновления на 100 % rollout: `Ctrl+Alt+U` может не показать окно,
  если обновления нет; сценарии от этого не зависят.
- «Диск полон» на системном диске опасен вне VM: скрипт откажется без
  `-Force` и вне виртуальной машины.
- SmartScreen/AV/UAC не автоматизируются: secure desktop и политики Windows.

## Как добавить сценарий

1. Добавить имя в `$script:AllScenarios`.
2. Написать `Invoke-<Name>($app)`, вернуть `New-Result` → `Complete-Result`.
3. Любые изменения делать в `try/finally` и откатывать в `finally`.
4. Добавить строку в таблицу выше и, если нужно, в чек-лист в `Write-Reports`.
