<#
.SYNOPSIS
  Watch a running desktop app and cut its network in the middle of an
  update download, then restore the firewall automatically.

.DESCRIPTION
  The updater only logs "update downloaded" after the fact, so a fixed timer
  is unreliable: on a fast link the 2.8 MB MSI arrives in under a second.
  This watcher samples the main process I/O counters (Win32_PerfRawData) and
  adds a block rule as soon as bytes start flowing above the threshold, which
  is the download itself (manifest fetch is a few KB and too short to trip it).

  Flow:
    1. wait for the app process;
    2. sample IOReadBytes once per second;
    3. on a sustained spike, block the exe for -BlockSeconds;
    4. remove the rule, print the updater log delta and the process state.

  Run elevated. The app and the update check/download must be started by the
  user (or another script) while this watcher is running.

.PARAMETER App
  deepseek | google

.PARAMETER ThresholdKb
  Sustained read rate that counts as "download started". Default: 12 KB/s.

.PARAMETER BlockSeconds
  How long the network stays blocked. Default: 20.

.PARAMETER TimeoutSeconds
  Give up if no download is detected. Default: 300.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Watch-DownloadAndCut.ps1 -App deepseek
#>
[CmdletBinding()]
param(
  [ValidateSet('deepseek', 'google')]
  [string]$App = 'deepseek',

  [int]$ThresholdKb = 12,

  [int]$BlockSeconds = 20,

  [int]$TimeoutSeconds = 300,

  [int]$WarmupSeconds = 15
)

$ErrorActionPreference = 'Stop'

$catalog = @{
  deepseek = [pscustomobject]@{
    ExeName = 'pake-deepseekmonitor'
    Exe     = 'C:\Program Files\DeepSeek-Monitor\pake-deepseekmonitor.exe'
    DataDir = Join-Path $env:APPDATA 'DeepSeek-Monitor'
  }
  google   = [pscustomobject]@{
    ExeName = 'pake-googleaimonitor'
    Exe     = 'C:\Program Files\Google-AI-Monitor\pake-googleaimonitor.exe'
    DataDir = Join-Path $env:APPDATA 'Google-AI-Monitor'
  }
}

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-ProcessIoBytes([int]$processId) {
  $rows = Get-CimInstance -ClassName Win32_PerfRawData_PerfProc_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.IDProcess -eq $processId }
  $sum = 0
  foreach ($row in $rows) {
    $sum += [double]$row.IOReadBytes
  }
  return $sum
}

$appInfo = $catalog[$App]
if (-not (Test-IsAdmin)) { throw 'run this watcher from an elevated PowerShell' }
if (-not (Test-Path $appInfo.Exe)) { throw "exe not found: $($appInfo.Exe)" }

Write-Host "Watching $($appInfo.ExeName) for a download (> $ThresholdKb KB/s) ..."
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$process = $null
while ((Get-Date) -lt $deadline) {
  $process = Get-Process -Name $appInfo.ExeName -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($process) { break }
  Start-Sleep -Seconds 1
}
if (-not $process) { throw "app did not start within $TimeoutSeconds s" }
Write-Host "App pid=$($process.Id)"

if ($WarmupSeconds -gt 0) {
  Write-Host "Warm-up ${WarmupSeconds}s (ignore startup I/O) ..."
  Start-Sleep -Seconds $WarmupSeconds
  if ($process.HasExited) { throw 'app exited during warm-up' }
}

$prevBytes = Get-ProcessIoBytes $process.Id
$prevTime = Get-Date
$downloadDetected = $false
$peakKb = 0

while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 1
  if ($process.HasExited) { throw 'app exited before the download started' }

  $nowBytes = Get-ProcessIoBytes $process.Id
  $nowTime = Get-Date
  $seconds = ($nowTime - $prevTime).TotalSeconds
  if ($seconds -le 0) { continue }

  $rateKb = (($nowBytes - $prevBytes) / 1KB) / $seconds
  $prevBytes = $nowBytes
  $prevTime = $nowTime

  if ($rateKb -gt $peakKb) { $peakKb = $rateKb }
  if ($rateKb -ge $ThresholdKb) {
    Write-Host ("Download detected: {0:N0} KB/s" -f $rateKb)
    $downloadDetected = $true
    break
  }
}

if (-not $downloadDetected) {
  Write-Host ("No download detected within {0}s (peak {1:N1} KB/s)" -f $TimeoutSeconds, $peakKb)
  exit 2
}

Start-Sleep -Seconds 2

$ruleName = "AI-CM-Stress-DownloadCut-$App-$(Get-Random -Minimum 10000 -Maximum 99999)"
try {
  New-NetFirewallRule -DisplayName $ruleName -Direction Outbound -Program $appInfo.Exe `
    -Action Block -Profile Any -ErrorAction Stop | Out-Null
  Write-Host "Network blocked for $BlockSeconds s ($ruleName)"
  Start-Sleep -Seconds $BlockSeconds
} finally {
  Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
  Write-Host 'Firewall rule removed'
}

Start-Sleep -Seconds 3
$alive = [bool](Get-Process -Name $appInfo.ExeName -ErrorAction SilentlyContinue)
$logPath = Join-Path $appInfo.DataDir 'updater\updater.log'
Write-Host "aliveAfterCut=$alive"
if (Test-Path $logPath) {
  Write-Host '--- updater.log tail ---'
  Get-Content $logPath -Tail 8 | ForEach-Object { Write-Host $_ }
}
Write-Host ''
Write-Host 'Now check the app window: it should show an error, keep the old version'
Write-Host 'installed, and a repeated check should download again.'
if (-not $alive) { exit 1 }
