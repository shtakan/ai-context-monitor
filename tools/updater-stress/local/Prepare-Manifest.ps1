<#
.SYNOPSIS
  Build a local manifest and payload for the updater protocol tests.

.DESCRIPTION
  Downloads the real latest.json and MSI of a published release, verifies the
  size and SHA-256, rewrites the payload URL to https://127.0.0.1:<Port>/payload.msi
  and stores manifest.json + payload.msi next to the local server.

  The signature stays the production one: the app verifies it with its baked-in
  public key, so the success path is the real one.

.PARAMETER App
  deepseek | google

.PARAMETER Version
  Release version without the leading "v" (e.g. 1.3.9).

.PARAMETER Port
  Local HTTPS port. Default: 8788.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Prepare-Manifest.ps1 -App deepseek -Version 1.3.9
#>
[CmdletBinding()]
param(
  [ValidateSet('deepseek', 'google')]
  [string]$App = 'deepseek',

  [Parameter(Mandatory = $true)]
  [string]$Version,

  [int]$Port = 8788
)

$ErrorActionPreference = 'Stop'

$catalog = @{
  deepseek = 'shtakan/deepseek-monitor-desktop'
  google   = 'shtakan/google-ai-monitor'
}

$dir = $PSScriptRoot
$repo = $catalog[$App]
$tag = "v$Version"
$baseUrl = "https://github.com/$repo/releases/download/$tag"
$manifestPath = Join-Path $dir 'manifest.json'
$msiPath = Join-Path $dir 'payload.msi'
$tempManifest = Join-Path $dir 'latest.source.json'

Write-Host "fetching $baseUrl/latest.json ..."
& curl.exe -sSL --fail -o $tempManifest "$baseUrl/latest.json"
if ($LASTEXITCODE -ne 0) { throw "failed to download latest.json for $tag" }

$manifest = Get-Content $tempManifest -Raw | ConvertFrom-Json
$platform = $manifest.platforms.'windows-x86_64'
if (-not $platform) { throw 'manifest has no windows-x86_64 platform' }

Write-Host "downloading $($platform.url) ..."
& curl.exe -sSL --fail -o $msiPath $platform.url
if ($LASTEXITCODE -ne 0) { throw 'failed to download the MSI' }

$size = (Get-Item $msiPath).Length
if ($size -ne [int64]$platform.size) {
  throw "size mismatch: manifest $($platform.size), file $size"
}
$sha = (Get-FileHash $msiPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($sha -ne ([string]$platform.sha256).ToLowerInvariant()) {
  throw "SHA-256 mismatch: manifest $($platform.sha256), file $sha"
}
Write-Host "payload OK: $size bytes, SHA-256 $sha"

$platform.url = "https://127.0.0.1:$Port/payload.msi"
$json = $manifest | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText($manifestPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Set-Content (Join-Path $dir 'case.json') '{}' -Encoding ASCII

Write-Host "manifest: $manifestPath"
Write-Host "payload:  $msiPath"
Write-Host ''
Write-Host 'Next:'
Write-Host '  1. .\Setup-LocalEndpoint.ps1 -Install'
Write-Host "  2. set PFX_PATH and PFX_PASS, start: node .\server.js"
Write-Host "  3. launch the app with AI_CM_UPDATER_ENDPOINT=https://127.0.0.1:$Port/latest.json"
