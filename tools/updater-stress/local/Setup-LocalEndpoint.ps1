<#
.SYNOPSIS
  Install or remove the temporary local CA used by the local updater endpoint.

.DESCRIPTION
  The updater only accepts HTTPS. To serve a test manifest from 127.0.0.1 we
  need a certificate the app trusts. This script creates a self-signed
  certificate with an IP SAN for 127.0.0.1, exports it as a PFX (password
  "qa" by default) and adds the public part to CurrentUser\Root.

  Windows shows a security warning when a root certificate is added or
  removed; confirm it manually.

  -Remove deletes the certificate from CurrentUser\Root and CurrentUser\My
  and removes the PFX. Run it after the tests.

.PARAMETER Install
  Create and trust the certificate (default if no switch is given).

.PARAMETER Remove
  Remove the certificate and the PFX.

.PARAMETER Force
  Recreate the certificate even if one already exists.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Setup-LocalEndpoint.ps1 -Install

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Setup-LocalEndpoint.ps1 -Remove
#>
[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$Remove,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$dir = $PSScriptRoot
$pfxPath = Join-Path $dir 'local-cert.pfx'
$cerPath = Join-Path $dir 'local-cert.cer'
$thumbPath = Join-Path $dir 'cert-thumbprint.txt'
$pfxPassword = 'qa'

if ($Remove) {
  if (-not (Test-Path $thumbPath)) {
    Write-Host 'nothing to remove: cert-thumbprint.txt not found'
    exit 0
  }
  $thumbprint = (Get-Content $thumbPath -Raw).Trim()
  Write-Host "removing certificate $thumbprint ..."
  & certutil.exe -user -delstore Root $thumbprint | Out-Null
  Remove-Item "Cert:\CurrentUser\My\$thumbprint" -Force -ErrorAction SilentlyContinue
  Remove-Item $pfxPath, $cerPath, $thumbPath -Force -ErrorAction SilentlyContinue
  $stillTrusted = [bool](Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Thumbprint -eq $thumbprint })
  $stillInMy = [bool](Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Thumbprint -eq $thumbprint })
  Write-Host "trusted=$stillTrusted inMy=$stillInMy pfx=$(Test-Path $pfxPath)"
  if ($stillTrusted -or $stillInMy) { exit 1 }
  exit 0
}

# Install is the default action.
$existing = $null
if (Test-Path $thumbPath) {
  $thumbprint = (Get-Content $thumbPath -Raw).Trim()
  $existing = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Thumbprint -eq $thumbprint } | Select-Object -First 1
}
if ($existing -and -not $Force) {
  Write-Host "certificate already exists: $($existing.Thumbprint)"
} else {
  if ($existing) {
    & certutil.exe -user -delstore Root $existing.Thumbprint | Out-Null
    Remove-Item "Cert:\CurrentUser\My\$($existing.Thumbprint)" -Force -ErrorAction SilentlyContinue
  }
  Write-Host 'creating self-signed certificate for 127.0.0.1 ...'
  $cert = New-SelfSignedCertificate -Subject 'CN=127.0.0.1' -CertStoreLocation 'Cert:\CurrentUser\My' `
    -KeyExportPolicy Exportable -KeyAlgorithm RSA -KeyLength 2048 -NotAfter (Get-Date).AddDays(3) `
    -TextExtension @('2.5.29.17={text}IPAddress=127.0.0.1')
  $cert.Thumbprint | Set-Content $thumbPath -Encoding ASCII

  $secure = ConvertTo-SecureString -String $pfxPassword -Force -AsPlainText
  Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $secure | Out-Null
  Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
  Write-Host "certificate created: $($cert.Thumbprint)"
}

$thumbprint = (Get-Content $thumbPath -Raw).Trim()
$trusted = [bool](Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Thumbprint -eq $thumbprint })
if (-not $trusted) {
  Write-Host 'adding to CurrentUser\Root (confirm the Windows security dialog) ...'
  & certutil.exe -user -addstore Root $cerPath | Out-Null
}
$trusted = [bool](Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Thumbprint -eq $thumbprint })
Write-Host "thumbprint=$thumbprint trusted=$trusted pfx=$(Test-Path $pfxPath)"
if (-not $trusted) { exit 1 }
