<#
.SYNOPSIS
  Create a disposable Hyper-V VM for the updater disk/UAC tests.

.DESCRIPTION
  Creates a Generation 2 VM with a fixed VHDX, attaches a Windows 10 x64 ISO,
  connects it to an existing virtual switch and starts it. The VM is meant for
  a snapshot-based test: install Windows once, take a checkpoint, run the
  destructive scenarios, restore the checkpoint.

  Run elevated. Requires the Hyper-V feature (already present on Windows 10 Pro)
  and a Windows 10 x64 ISO.

.PARAMETER IsoPath
  Path to the Windows 10 x64 ISO.

.PARAMETER VmName
  VM name. Default: aicm-updater-test

.PARAMETER DiskGb
  Virtual disk size. Default: 40 (enough for Windows + a deliberately full disk).

.PARAMETER MemoryGb
  Startup memory. Default: 4.

.PARAMETER SwitchName
  Virtual switch. Default: Default Switch.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\New-TestVm.ps1 -IsoPath D:\iso\Win10_22H2.iso
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$IsoPath,

  [string]$VmName = 'aicm-updater-test',

  [int]$DiskGb = 40,

  [int]$MemoryGb = 4,

  [string]$SwitchName = 'Default Switch',

  [string]$VmRoot = 'C:\Temp\opencode\hyper-v'
)

$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-IsAdmin)) { throw 'run this script elevated' }
if (-not (Test-Path -LiteralPath $IsoPath)) { throw "ISO not found: $IsoPath" }
if (-not (Get-Command New-VM -ErrorAction SilentlyContinue)) { throw 'Hyper-V PowerShell module is not available' }

$existing = Get-VM -Name $VmName -ErrorAction SilentlyContinue
if ($existing) { throw "VM already exists: $VmName ($($existing.State))" }

$switch = Get-VMSwitch -Name $SwitchName -ErrorAction SilentlyContinue
if (-not $switch) {
  $available = (Get-VMSwitch | Select-Object -ExpandProperty Name) -join ', '
  throw "switch not found: $SwitchName. Available: $available"
}

New-Item -ItemType Directory -Force -Path $VmRoot | Out-Null

# Hyper-V cannot attach an ISO whose path contains [ ]; copy it under a clean name.
if ($IsoPath -match '[\[\]]') {
  $cleanIso = Join-Path $VmRoot 'win10.iso'
  if (-not (Test-Path -LiteralPath $cleanIso)) {
    Write-Host "ISO path contains brackets, copying to $cleanIso ..."
    Copy-Item -LiteralPath $IsoPath -Destination $cleanIso -Force
  }
  $IsoPath = $cleanIso
}

$vhdPath = Join-Path $VmRoot "$VmName.vhdx"

Write-Host "creating disk $vhdPath ($DiskGb GB) ..."
New-VHD -Path $vhdPath -SizeBytes ($DiskGb * 1GB) -Dynamic | Out-Null

Write-Host "creating VM $VmName ..."
$vm = New-VM -Name $VmName -MemoryStartupBytes ($MemoryGb * 1GB) -VHDPath $vhdPath `
  -SwitchName $SwitchName -Generation 2
Set-VM -Name $VmName -ProcessorCount 2 -DynamicMemory -MemoryMinimumBytes 2GB -MemoryMaximumBytes 6GB | Out-Null
Set-VMProcessor -VMName $VmName -ExposeVirtualizationExtensions $false | Out-Null
Add-VMDvdDrive -VMName $VmName -Path $IsoPath | Out-Null

$dvd = Get-VMDvdDrive -VMName $VmName
Set-VMFirmware -VMName $VmName -FirstBootDevice $dvd | Out-Null

Write-Host 'starting VM ...'
Start-VM -Name $VmName | Out-Null

Write-Host ''
Write-Host "VM created: $VmName"
Write-Host "disk: $vhdPath"
Write-Host "iso:  $IsoPath"
Write-Host 'Open VM Connect, install Windows 10, then take a checkpoint:'
Write-Host "  Checkpoint-VM -Name $VmName -SnapshotName clean"
Write-Host ''
Write-Host 'Test order inside the VM:'
Write-Host '  1. install the previous app release as a normal user'
Write-Host '  2. run the update, cancel UAC (UAC-cancel scenario)'
Write-Host '  3. refill the disk to <30 MB free and retry (disk-full scenario)'
Write-Host '  4. restore the clean checkpoint between scenarios'
