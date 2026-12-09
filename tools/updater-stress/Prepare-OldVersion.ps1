<#
.SYNOPSIS
  Roll one desktop app back to the previous release so the real
  interrupted-download scenario can be tested (N-1 -> N with a pending update).

.DESCRIPTION
  The updater only downloads when a newer version is published. On a machine
  that already runs the latest release there is nothing to interrupt, so the
  test needs an older MSI installed first.

  This script:
    1. downloads the N-1 MSI and SHA256SUMS.txt from GitHub Releases;
    2. verifies SHA-256;
    3. uninstalls the current per-machine MSI (profile in %APPDATA% is kept);
    4. installs N-1 silently;
    5. verifies the installed version.

  It does NOT touch releases, keys, signatures or latest.json, and it does not
  start the app. Run it elevated.

.PARAMETER App
  deepseek | google

.PARAMETER Version
  Target N-1 version. Default: deepseek 1.3.8, google 1.2.8.

.PARAMETER OutDir
  Download directory. Default: C:\Temp\opencode\updater-stress\msi

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Prepare-OldVersion.ps1 -App deepseek -Version 1.3.8

.NOTES
  Uninstalling removes the program files only. WebView2 profile, logins and
  history live in %APPDATA%\<Product> and are preserved. The app can be
  updated back to the current release afterwards.
#>
[CmdletBinding()]
param(
  [ValidateSet('deepseek', 'google')]
  [string]$App = 'deepseek',

  [string]$Version,

  [string]$OutDir
)

$ErrorActionPreference = 'Stop'

$catalog = @{
  deepseek = [pscustomobject]@{
    Product    = 'DeepSeek-Monitor'
    Repo       = 'shtakan/deepseek-monitor-desktop'
    DefaultOld = '1.3.8'
    Asset      = 'DeepSeek-Monitor_{0}_x64_en-US.msi'
    Exe        = 'C:\Program Files\DeepSeek-Monitor\pake-deepseekmonitor.exe'
  }
  google   = [pscustomobject]@{
    Product    = 'Google-AI-Monitor'
    Repo       = 'shtakan/google-ai-monitor'
    DefaultOld = '1.2.8'
    Asset      = 'Google-AI-Monitor_{0}_x64_en-US.msi'
    Exe        = 'C:\Program Files\Google-AI-Monitor\pake-googleaimonitor.exe'
  }
}

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-InstalledProduct($product) {
  $paths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  )
  foreach ($path in $paths) {
    $entry = Get-ItemProperty -Path $path -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -eq $product } |
      Select-Object -First 1
    if ($entry) { return $entry }
  }
  return $null
}

function Invoke-MsiExec([string[]]$arguments) {
  $process = Start-Process -FilePath 'msiexec.exe' -ArgumentList $arguments -Wait -PassThru
  if ($process.ExitCode -notin @(0, 3010)) {
    throw "msiexec failed with exit code $($process.ExitCode): $($arguments -join ' ')"
  }
  return $process.ExitCode
}

$appInfo = $catalog[$App]
if (-not $Version) { $Version = $appInfo.DefaultOld }
if (-not $OutDir) { $OutDir = 'C:\Temp\opencode\updater-stress\msi' }

if (-not (Test-IsAdmin)) { throw 'run this script from an elevated PowerShell' }

$current = Get-InstalledProduct $appInfo.Product
if (-not $current) { throw "$($appInfo.Product) is not installed" }
Write-Host "Installed: $($appInfo.Product) $($current.DisplayVersion) ($($current.PSChildName))"

if ([version]$current.DisplayVersion -le [version]$Version) {
  throw "installed version $($current.DisplayVersion) is not newer than target $Version; nothing to roll back"
}

$tag = "v$Version"
$assetName = $appInfo.Asset -f $Version
$baseUrl = "https://github.com/$($appInfo.Repo)/releases/download/$tag"
$msiPath = Join-Path $OutDir $assetName
$sumsPath = Join-Path $OutDir "SHA256SUMS-$Version.txt"

New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

Write-Host "Downloading $assetName ..."
Invoke-WebRequest -Uri "$baseUrl/$assetName" -OutFile $msiPath -UseBasicParsing
Invoke-WebRequest -Uri "$baseUrl/SHA256SUMS.txt" -OutFile $sumsPath -UseBasicParsing

$sums = Get-Content -Path $sumsPath -ErrorAction Stop
$expected = ($sums | Where-Object { $_ -match [regex]::Escape($assetName) } | Select-Object -First 1)
if (-not $expected) { throw "no SHA-256 entry for $assetName in SHA256SUMS.txt" }
$expectedHash = ($expected -split '\s+')[0].ToLowerInvariant()

$actualHash = (Get-FileHash -Path $msiPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $expectedHash) {
  throw "SHA-256 mismatch: expected $expectedHash, got $actualHash"
}
Write-Host "SHA-256 OK: $actualHash"

$productCode = $current.PSChildName
if ($productCode -notmatch '^\{[0-9A-Fa-f-]{36}\}$') {
  throw "unexpected product code in registry: $productCode"
}

Write-Host "Uninstalling $($appInfo.Product) $($current.DisplayVersion) ..."
Invoke-MsiExec @('/x', $productCode, '/qn', '/norestart') | Out-Null

$stillThere = Get-InstalledProduct $appInfo.Product
if ($stillThere) { throw "uninstall did not remove $($appInfo.Product)" }

Write-Host "Installing $($appInfo.Product) $Version ..."
Invoke-MsiExec @('/i', "`"$msiPath`"", '/qn', '/norestart') | Out-Null

$installed = Get-InstalledProduct $appInfo.Product
if (-not $installed) { throw "install did not register $($appInfo.Product)" }
if ([version]$installed.DisplayVersion -ne [version]$Version) {
  throw "installed version is $($installed.DisplayVersion), expected $Version"
}

Write-Host ''
Write-Host "Ready: $($appInfo.Product) $($installed.DisplayVersion)"
Write-Host "Profile kept: $(Join-Path $env:APPDATA $appInfo.Product)"
Write-Host ''
Write-Host 'Next steps for the interrupted-download test:'
Write-Host '  1. Open the app and wait for "update available" (or press Ctrl+Alt+U).'
Write-Host '  2. Click Download and immediately run this in an elevated shell:'
Write-Host "     .\Invoke-UpdaterStress.ps1 -App $App -Scenario network-cut -BlockSeconds 20"
Write-Host "  3. PASS if the app stays alive, shows an error, keeps $Version installed"
Write-Host '     and the next check downloads again.'
Write-Host '  4. Let it update back to the current release when done.'
