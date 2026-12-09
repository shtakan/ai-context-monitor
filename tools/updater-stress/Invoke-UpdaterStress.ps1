<#
.SYNOPSIS
  Negative/stress scenarios for the desktop updater
  (DeepSeek-Monitor / Google-AI-Monitor, Tauri + minisign + passive MSI).

.DESCRIPTION
  Two layers:

  A. Automated, safe scenarios (run on a normal machine, no data loss):
     baseline, no-network, bad-install-id, double-instance, orphan-check,
     kill-during-check.

  B. Destructive / interactive scenarios (VM snapshot recommended):
     disk-low (fills the disk), manual-uac-cancel, manual-smartscreen,
     manual-av. These are either gated behind -AllowDestructive or emitted
     as a checklist for a human.

  Every scenario records evidence (version, process list, log tail, profile
  fingerprint) before and after, and always restores what it changed
  (firewall rules, install-id, filler file, processes).

  The script never touches release artifacts, keys, signatures, latest.json
  or user profile contents.

.PARAMETER App
  deepseek | google | both

.PARAMETER Scenario
  Scenario names to run. Default: baseline, bad-install-id,
  double-instance, orphan-check, kill-during-check.

.PARAMETER AllowDestructive
  Enables disk-low. Requires -Force and a VM.

.PARAMETER Force
  Confirms destructive scenarios and VM override.

.PARAMETER DryRun
  Print the plan and the app fingerprint, change nothing.

.PARAMETER OutDir
  Evidence directory. Default: C:\Temp\opencode\updater-stress\<timestamp>

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Invoke-UpdaterStress.ps1 -App both -DryRun

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Invoke-UpdaterStress.ps1 -App deepseek -Scenario baseline,no-network,orphan-check -Verbose
#>
[CmdletBinding()]
param(
  [ValidateSet('deepseek', 'google', 'both')]
  [string]$App = 'deepseek',

  [string[]]$Scenario,

  [switch]$AllowDestructive,
  [switch]$Force,
  [switch]$DryRun,

  [int]$BlockSeconds = 20,

  [string]$OutDir
)

$ErrorActionPreference = 'Stop'

$script:Apps = @{
  deepseek = [pscustomobject]@{
    Key      = 'deepseek'
    Product  = 'DeepSeek-Monitor'
    ExeName  = 'pake-deepseekmonitor'
    Exe      = 'C:\Program Files\DeepSeek-Monitor\pake-deepseekmonitor.exe'
    DataDir  = Join-Path $env:APPDATA 'DeepSeek-Monitor'
    Registry = 'DeepSeek-Monitor'
  }
  google   = [pscustomobject]@{
    Key      = 'google'
    Product  = 'Google-AI-Monitor'
    ExeName  = 'pake-googleaimonitor'
    Exe      = 'C:\Program Files\Google-AI-Monitor\pake-googleaimonitor.exe'
    DataDir  = Join-Path $env:APPDATA 'Google-AI-Monitor'
    Registry = 'Google-AI-Monitor'
  }
}

$script:AllScenarios = @(
  'baseline',
  'no-network',
  'network-cut',
  'bad-install-id',
  'double-instance',
  'orphan-check',
  'kill-during-check',
  'disk-low',
  'manual-uac-cancel',
  'manual-smartscreen',
  'manual-av'
)

$script:SafeDefaults = @(
  'baseline',
  'bad-install-id',
  'double-instance',
  'orphan-check',
  'kill-during-check'
)

$script:ManualScenarios = @('manual-uac-cancel', 'manual-smartscreen', 'manual-av')

# ---------------------------------------------------------------- utilities

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Test-IsVirtualMachine {
  try {
    $model = (Get-CimInstance -ClassName Win32_ComputerSystem).Model
    return [bool]($model -match 'VirtualBox|VMware|Hyper-V|Virtual Machine|QEMU|KVM|Parallels|Xen|Bochs')
  } catch {
    return $false
  }
}

function Get-InstallVersion($app) {
  $key = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*"
  $entry = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -eq $app.Registry } |
    Select-Object -First 1
  if ($entry) { return [string]$entry.DisplayVersion }
  return $null
}

function Get-ExeVersion($app) {
  if (-not (Test-Path $app.Exe)) { return $null }
  return (Get-Item $app.Exe).VersionInfo.FileVersion
}

function Get-HashShort($path) {
  if (-not (Test-Path $path)) { return $null }
  try {
    return (Get-FileHash -Path $path -Algorithm SHA256).Hash.Substring(0, 16).ToLowerInvariant()
  } catch {
    return 'locked'
  }
}

function Get-ProfileFingerprint($app) {
  $cookies = Join-Path $app.DataDir 'EBWebView\Default\Network\Cookies'
  $login = Join-Path $app.DataDir 'EBWebView\Default\Login Data'
  $prefs = Join-Path $app.DataDir 'EBWebView\Default\Preferences'
  $result = [ordered]@{}
  foreach ($pair in @(@('cookies', $cookies), @('logins', $login), @('prefs', $prefs))) {
    $name = $pair[0]
    $file = $pair[1]
    if (Test-Path $file) {
      $item = Get-Item $file -ErrorAction SilentlyContinue
      $result[$name] = [ordered]@{ exists = $true; size = $item.Length; mtime = $item.LastWriteTimeUtc.ToString('o') }
    } else {
      $result[$name] = [ordered]@{ exists = $false }
    }
  }
  return $result
}

function Get-AppState($app) {
  $logPath = Join-Path $app.DataDir 'updater\updater.log'
  $idPath = Join-Path $app.DataDir 'updater\install-id'
  $logLines = @()
  if (Test-Path $logPath) {
    $logLines = @(Get-Content -Path $logPath -ErrorAction SilentlyContinue)
  }
  $processes = @(Get-Process -Name $app.ExeName -ErrorAction SilentlyContinue | ForEach-Object {
      [ordered]@{ id = $_.Id; started = $_.StartTime.ToUniversalTime().ToString('o'); responding = $_.Responding; hasWindow = [bool]$_.MainWindowTitle }
    })

  return [ordered]@{
    capturedAt   = (Get-Date).ToUniversalTime().ToString('o')
    product      = $app.Product
    installVersion = Get-InstallVersion $app
    exeVersion   = Get-ExeVersion $app
    processes    = $processes
    updaterLog   = [ordered]@{
      path      = $logPath
      exists    = (Test-Path $logPath)
      lineCount = $logLines.Count
      tail      = @($logLines | Select-Object -Last 15)
    }
    installId    = [ordered]@{
      path   = $idPath
      exists = (Test-Path $idPath)
      sha256 = Get-HashShort $idPath
    }
    profile      = Get-ProfileFingerprint $app
    freeSpaceGb  = [math]::Round(((Get-PSDrive -Name C).Free / 1GB), 2)
  }
}

function Wait-ProcessAlive([System.Diagnostics.Process]$process, [int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    if ($process.HasExited) { return $false }
    Start-Sleep -Seconds 1
  }
  return -not $process.HasExited
}

function Start-App($app) {
  if (-not (Test-Path $app.Exe)) { throw "exe not found: $($app.Exe)" }
  return Start-Process -FilePath $app.Exe -PassThru
}

function Stop-App($app) {
  $procs = @(Get-Process -Name $app.ExeName -ErrorAction SilentlyContinue)
  foreach ($p in $procs) {
    & taskkill.exe /PID $p.Id /T /F *> $null
  }
  Start-Sleep -Seconds 2
  return @(Get-Process -Name $app.ExeName -ErrorAction SilentlyContinue).Count
}

function Get-NewLogLines($app, [int]$fromCount) {
  $logPath = Join-Path $app.DataDir 'updater\updater.log'
  if (-not (Test-Path $logPath)) { return @() }
  $all = @(Get-Content -Path $logPath -ErrorAction SilentlyContinue)
  if ($all.Count -le $fromCount) { return @() }
  return @($all[$fromCount..($all.Count - 1)])
}

function Test-LogForFailures([string[]]$lines) {
  $pattern = 'panic|fatal|unhandled|thread .* panicked'
  return @($lines | Where-Object { $_ -match $pattern })
}

function New-Result($app, [string]$name) {
  return [ordered]@{
    app      = $app.Key
    scenario = $name
    status   = 'ERROR'
    started  = (Get-Date).ToUniversalTime().ToString('o')
    finished = $null
    notes    = @()
    before   = $null
    after    = $null
    logDelta = @()
  }
}

function Complete-Result($result, [string]$status, [string[]]$notes) {
  $result.status = $status
  $result.notes = @($notes)
  $result.finished = (Get-Date).ToUniversalTime().ToString('o')
  return $result
}

# ---------------------------------------------------------------- scenarios

function Invoke-Baseline($app) {
  $r = New-Result $app 'baseline'
  $r.before = Get-AppState $app
  $issues = @()
  if (-not $r.before.installVersion) { $issues += 'install version not found in registry' }
  if (-not (Test-Path $app.Exe)) { $issues += "exe missing: $($app.Exe)" }
  if (-not $r.before.updaterLog.exists) { $issues += 'updater.log missing' }
  if ($issues.Count -gt 0) { return Complete-Result $r 'FAIL' $issues }
  return Complete-Result $r 'PASS' @(
    "install=$($r.before.installVersion)",
    "exe=$($r.before.exeVersion)",
    "logLines=$($r.before.updaterLog.lineCount)",
    "freeSpaceGb=$($r.before.freeSpaceGb)"
  )
}

function Invoke-NoNetwork($app) {
  $r = New-Result $app 'no-network'
  if (-not (Test-IsAdmin)) {
    return Complete-Result $r 'SKIP' @('requires elevation for New-NetFirewallRule')
  }

  $r.before = Get-AppState $app
  if ($r.before.processes.Count -gt 0) {
    Stop-App $app | Out-Null
    Start-Sleep -Seconds 2
    $r.before = Get-AppState $app
  }

  $ruleName = "AI-CM-Stress-Block-$($app.Key)-$(Get-Random -Minimum 10000 -Maximum 99999)"
  $process = $null
  try {
    New-NetFirewallRule -DisplayName $ruleName -Direction Outbound -Program $app.Exe `
      -Action Block -Profile Any -ErrorAction Stop | Out-Null

    $process = Start-App $app
    $alive = Wait-ProcessAlive $process 45
    $r.after = Get-AppState $app
    $r.logDelta = Get-NewLogLines $app $r.before.updaterLog.lineCount

    $failures = Test-LogForFailures $r.logDelta
    $notes = @(
      "aliveAfter45s=$alive",
      "firewallRule=$ruleName",
      "logDeltaLines=$($r.logDelta.Count)"
    )
    if (-not $alive) { return Complete-Result $r 'FAIL' ($notes + 'app exited while network was blocked') }
    if ($failures.Count -gt 0) { return Complete-Result $r 'FAIL' ($notes + @($failures | ForEach-Object { "log: $_" })) }
    return Complete-Result $r 'PASS' $notes
  } finally {
    if ($process -and -not $process.HasExited) {
      & taskkill.exe /PID $process.Id /T /F *> $null
    }
    Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
  }
}

function Invoke-NetworkCut($app) {
  $r = New-Result $app 'network-cut'
  if (-not (Test-IsAdmin)) {
    return Complete-Result $r 'SKIP' @('requires elevation for New-NetFirewallRule')
  }

  $r.before = Get-AppState $app
  if ($r.before.processes.Count -eq 0) {
    return Complete-Result $r 'SKIP' @('app is not running: start the app and the download first')
  }

  $ruleName = "AI-CM-Stress-Cut-$($app.Key)-$(Get-Random -Minimum 10000 -Maximum 99999)"
  try {
    New-NetFirewallRule -DisplayName $ruleName -Direction Outbound -Program $app.Exe `
      -Action Block -Profile Any -ErrorAction Stop | Out-Null
    Write-Verbose "network blocked for $BlockSeconds s ($ruleName)"
    Start-Sleep -Seconds $BlockSeconds
  } finally {
    Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
  }

  Start-Sleep -Seconds 5
  $r.after = Get-AppState $app
  $r.logDelta = Get-NewLogLines $app $r.before.updaterLog.lineCount
  $failures = Test-LogForFailures $r.logDelta
  $alive = $r.after.processes.Count -gt 0

  $notes = @(
    "blockedSeconds=$BlockSeconds",
    "aliveAfterCut=$alive",
    "logDeltaLines=$($r.logDelta.Count)"
  )
  if (-not $alive) { return Complete-Result $r 'FAIL' ($notes + 'app exited when the network dropped') }
  if ($failures.Count -gt 0) { return Complete-Result $r 'FAIL' ($notes + @($failures | ForEach-Object { "log: $_" })) }
  return Complete-Result $r 'PASS' ($notes + 'check the UI: error is shown, current version stays installed')
}

function Invoke-BadInstallId($app) {
  $r = New-Result $app 'bad-install-id'
  $idPath = Join-Path $app.DataDir 'updater\install-id'
  if (-not (Test-Path $idPath)) {
    return Complete-Result $r 'SKIP' @("install-id not found: $idPath")
  }

  $r.before = Get-AppState $app
  $backup = [System.IO.File]::ReadAllBytes($idPath)
  $process = $null
  try {
    [System.IO.File]::WriteAllText($idPath, 'not-a-valid-install-id', (New-Object System.Text.UTF8Encoding($false)))

    $process = Start-App $app
    $alive = Wait-ProcessAlive $process 30
    $r.after = Get-AppState $app
    $r.logDelta = Get-NewLogLines $app $r.before.updaterLog.lineCount

    $notes = @("aliveAfter30s=$alive")
    if (-not $alive) { return Complete-Result $r 'FAIL' ($notes + 'app exited with a corrupted install-id') }
    return Complete-Result $r 'PASS' $notes
  } finally {
    [System.IO.File]::WriteAllBytes($idPath, $backup)
    if ($process -and -not $process.HasExited) {
      & taskkill.exe /PID $process.Id /T /F *> $null
    }
  }
}

function Invoke-DoubleInstance($app) {
  $r = New-Result $app 'double-instance'
  $r.before = Get-AppState $app
  if ($r.before.processes.Count -gt 0) {
    Stop-App $app | Out-Null
    Start-Sleep -Seconds 2
    $r.before = Get-AppState $app
  }

  $first = $null
  $second = $null
  try {
    $first = Start-App $app
    Start-Sleep -Seconds 10
    $second = Start-App $app
    Start-Sleep -Seconds 10

    $r.after = Get-AppState $app
    $mainCount = $r.after.processes.Count
    $secondExited = $second.HasExited
    $notes = @(
      "processes=$mainCount",
      "secondExited=$secondExited",
      "firstAlive=$(-not $first.HasExited)"
    )
    if ($mainCount -gt 1) { return Complete-Result $r 'FAIL' ($notes + 'more than one instance is running') }
    return Complete-Result $r 'PASS' $notes
  } finally {
    foreach ($p in @($first, $second)) {
      if ($p -and -not $p.HasExited) { & taskkill.exe /PID $p.Id /T /F *> $null }
    }
    Start-Sleep -Seconds 2
    Stop-App $app | Out-Null
  }
}

function Invoke-OrphanCheck($app) {
  $r = New-Result $app 'orphan-check'
  $r.before = Get-AppState $app
  if ($r.before.processes.Count -gt 0) {
    Stop-App $app | Out-Null
    Start-Sleep -Seconds 2
    $r.before = Get-AppState $app
  }

  $process = $null
  try {
    $process = Start-App $app
    if (-not (Wait-ProcessAlive $process 15)) {
      return Complete-Result $r 'FAIL' @('app exited before the close-window step')
    }
    $process.Refresh()
    $closed = $process.CloseMainWindow()
    $exited = $false
    $deadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $deadline) {
      if ($process.HasExited) { $exited = $true; break }
      Start-Sleep -Seconds 1
    }
    $r.after = Get-AppState $app
    $notes = @(
      "closeRequested=$closed",
      "exited=$exited",
      "remainingProcesses=$($r.after.processes.Count)"
    )
    if (-not $closed) { return Complete-Result $r 'SKIP' ($notes + 'main window not found') }
    if (-not $exited) { return Complete-Result $r 'FAIL' ($notes + 'process survived window close (zombie regression)') }
    return Complete-Result $r 'PASS' $notes
  } finally {
    if ($process -and -not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F *> $null }
  }
}

function Invoke-KillDuringCheck($app) {
  $r = New-Result $app 'kill-during-check'
  $r.before = Get-AppState $app
  if ($r.before.processes.Count -gt 0) {
    Stop-App $app | Out-Null
    Start-Sleep -Seconds 2
    $r.before = Get-AppState $app
  }

  $process = $null
  try {
    $process = Start-App $app
    Start-Sleep -Seconds 4
    & taskkill.exe /PID $process.Id /T /F *> $null
    Start-Sleep -Seconds 3

    $left = @(Get-Process -Name $app.ExeName -ErrorAction SilentlyContinue).Count
    $restart = Start-App $app
    $alive = Wait-ProcessAlive $restart 25
    $r.after = Get-AppState $app
    $notes = @(
      "leftAfterKill=$left",
      "restartAlive=$alive"
    )
    if ($left -gt 0) { return Complete-Result $r 'FAIL' ($notes + 'orphan processes after forced kill') }
    if (-not $alive) { return Complete-Result $r 'FAIL' ($notes + 'app did not start after a forced kill') }
    return Complete-Result $r 'PASS' $notes
  } finally {
    Stop-App $app | Out-Null
  }
}

function Invoke-DiskLow($app) {
  $r = New-Result $app 'disk-low'
  if (-not $AllowDestructive) {
    return Complete-Result $r 'SKIP' @('destructive: pass -AllowDestructive -Force inside a VM snapshot')
  }
  if (-not $Force) {
    return Complete-Result $r 'SKIP' @('destructive: -Force is required')
  }
  if (-not (Test-IsVirtualMachine)) {
    return Complete-Result $r 'SKIP' @('refusing to fill the system disk outside a VM (use -Force to override)')
  }

  $r.before = Get-AppState $app
  $filler = Join-Path $env:TEMP "aicm-stress-filler-$($app.Key).bin"
  try {
    $free = (Get-PSDrive -Name C).Free
    $reserve = 25MB
    $size = $free - $reserve
    if ($size -lt 10MB) { return Complete-Result $r 'SKIP' @('not enough free space to run the filler scenario') }

    $stream = [System.IO.File]::Create($filler)
    $stream.SetLength($size)
    $stream.Dispose()

    $process = Start-App $app
    $alive = Wait-ProcessAlive $process 45
    $r.after = Get-AppState $app
    $r.logDelta = Get-NewLogLines $app $r.before.updaterLog.lineCount
    $notes = @(
      "fillerGb=$([math]::Round($size / 1GB, 2))",
      "freeBeforeGb=$($r.before.freeSpaceGb)",
      "freeAfterGb=$($r.after.freeSpaceGb)",
      "aliveAfter45s=$alive"
    )
    if (-not $alive) { return Complete-Result $r 'FAIL' ($notes + 'app exited with a full disk') }
    return Complete-Result $r 'PASS' $notes
  } finally {
    if (Test-Path $filler) { Remove-Item -Path $filler -Force -ErrorAction SilentlyContinue }
    Stop-App $app | Out-Null
  }
}

function New-ManualChecklist($app, [string]$name) {
  $r = New-Result $app $name
  $r.before = Get-AppState $app
  $r.after = $null
  return Complete-Result $r 'MANUAL' @('see report.md, section "Manual matrix"')
}

# ---------------------------------------------------------------- reporting

function Write-Reports($results, $outDir) {
  New-Item -ItemType Directory -Path $outDir -Force | Out-Null

  $jsonPath = Join-Path $outDir 'report.json'
  $results | ConvertTo-Json -Depth 8 | Set-Content -Path $jsonPath -Encoding UTF8

  $md = New-Object System.Text.StringBuilder
  [void]$md.AppendLine('# Updater stress run')
  [void]$md.AppendLine('')
  [void]$md.AppendLine("Generated: $((Get-Date).ToUniversalTime().ToString('u'))")
  [void]$md.AppendLine("Host: $env:COMPUTERNAME, VM=$([bool](Test-IsVirtualMachine)), admin=$([bool](Test-IsAdmin))")
  [void]$md.AppendLine('')
  [void]$md.AppendLine('| app | scenario | status | notes |')
  [void]$md.AppendLine('| --- | --- | --- | --- |')
  foreach ($r in $results) {
    $note = ($r.notes -join '; ').Replace('|', '\|')
    [void]$md.AppendLine("| $($r.app) | $($r.scenario) | $($r.status) | $note |")
  }

  [void]$md.AppendLine('')
  [void]$md.AppendLine('## Manual matrix')
  [void]$md.AppendLine('')
  [void]$md.AppendLine('### UAC cancel (clean non-elevated VM, Windows 10 x64)')
  [void]$md.AppendLine('1. Install the previous version as a normal (non-admin) user.')
  [void]$md.AppendLine('2. Start the app and trigger the update (Ctrl+Alt+U or startup check).')
  [void]$md.AppendLine('3. When the UAC prompt appears, click No.')
  [void]$md.AppendLine('4. PASS if: current version still launches, profile/history intact, no')
  [void]$md.AppendLine('   half-installed files, and a second update attempt works.')
  [void]$md.AppendLine('')
  [void]$md.AppendLine('### SmartScreen (unsigned MSI)')
  [void]$md.AppendLine('1. Download the MSI in Edge/Chrome with SmartScreen enabled.')
  [void]$md.AppendLine('2. PASS if: the "Windows protected your PC" dialog can be passed via')
  [void]$md.AppendLine('   More info -> Run anyway, and the app installs and starts.')
  [void]$md.AppendLine('3. Record the exact dialog text for the release notes.')
  [void]$md.AppendLine('')
  [void]$md.AppendLine('### Antivirus (Defender)')
  [void]$md.AppendLine('1. Keep real-time protection on, run the update, then run a manual scan')
  [void]$md.AppendLine('   of the install directory and %APPDATA%\<Product>.')
  [void]$md.AppendLine('2. PASS if: nothing is quarantined and no detection events are logged.')
  [void]$md.AppendLine('3. Evidence: Get-MpThreatDetection, Get-MpThreat.')
  [void]$md.AppendLine('')
  [void]$md.AppendLine('### Disk low (VM snapshot)')
  [void]$md.AppendLine('1. Leave less than ~30 MB free (use the disk-low scenario or a small VHD).')
  [void]$md.AppendLine('2. Run the update; PASS if the app reports an error, keeps the current')
  [void]$md.AppendLine('   version, and the next attempt succeeds after space is freed.')
  [void]$md.AppendLine('')
  [void]$md.AppendLine('### Interrupted download')
  [void]$md.AppendLine('1. Start the update, then cut the network (disable the adapter) mid-download.')
  [void]$md.AppendLine('2. PASS if: current version keeps working, the next check re-downloads,')
  [void]$md.AppendLine('   and no corrupted installer is reused.')

  $mdPath = Join-Path $outDir 'report.md'
  [System.IO.File]::WriteAllText($mdPath, $md.ToString(), (New-Object System.Text.UTF8Encoding($false)))

  return [pscustomobject]@{ Json = $jsonPath; Markdown = $mdPath }
}

# ---------------------------------------------------------------- main

if (-not $Scenario -or $Scenario.Count -eq 0) {
  $Scenario = $script:SafeDefaults
}

$unknown = @($Scenario | Where-Object { $script:AllScenarios -notcontains $_ })
if ($unknown.Count -gt 0) {
  throw "unknown scenario(s): $($unknown -join ', '). Available: $($script:AllScenarios -join ', ')"
}

$targets = if ($App -eq 'both') { @($script:Apps.deepseek, $script:Apps.google) } else { @($script:Apps[$App]) }
foreach ($target in $targets) {
  if (-not (Test-Path $target.Exe)) { throw "app not installed: $($target.Exe)" }
}

if (-not $OutDir) {
  $root = if (Test-Path 'C:\Temp\opencode') { 'C:\Temp\opencode' } else { $env:TEMP }
  $OutDir = Join-Path $root ('updater-stress\' + (Get-Date -Format 'yyyy-MM-dd-HHmmss'))
}

Write-Host "Apps:      $($targets.Key -join ', ')"
Write-Host "Scenarios: $($Scenario -join ', ')"
Write-Host "OutDir:    $OutDir"
Write-Host ''

if ($DryRun) {
  foreach ($target in $targets) {
    $state = Get-AppState $target
    Write-Host "[$($target.Key)] install=$($state.installVersion) exe=$($state.exeVersion) logLines=$($state.updaterLog.lineCount) freeGb=$($state.freeSpaceGb)"
  }
  Write-Host ''
  Write-Host 'Dry run: nothing changed.'
  return
}

$results = New-Object System.Collections.Generic.List[object]
foreach ($target in $targets) {
  foreach ($name in $Scenario) {
    Write-Host "[$($target.Key)] $name ..." -NoNewline
    try {
      $result = switch ($name) {
        'baseline'           { Invoke-Baseline $target }
        'no-network'         { Invoke-NoNetwork $target }
        'network-cut'        { Invoke-NetworkCut $target }
        'bad-install-id'     { Invoke-BadInstallId $target }
        'double-instance'    { Invoke-DoubleInstance $target }
        'orphan-check'       { Invoke-OrphanCheck $target }
        'kill-during-check'  { Invoke-KillDuringCheck $target }
        'disk-low'           { Invoke-DiskLow $target }
        default              { New-ManualChecklist $target $name }
      }
    } catch {
      $result = New-Result $target $name
      $result = Complete-Result $result 'ERROR' @($_.Exception.Message)
    }
    $results.Add($result)
    Write-Host " $($result.status)"
    foreach ($note in $result.notes) { Write-Host "    $note" }
  }
}

$paths = Write-Reports $results $OutDir
$failed = @($results | Where-Object { $_.status -in @('FAIL', 'ERROR') })

Write-Host ''
Write-Host "Report:   $($paths.Markdown)"
Write-Host "JSON:     $($paths.Json)"
if ($failed.Count -gt 0) {
  Write-Host "Result:   $($failed.Count) failed scenario(s)"
  exit 1
}
Write-Host 'Result:   no failures'
