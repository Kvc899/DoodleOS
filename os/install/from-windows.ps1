<#
  Install DoodleOS from Windows: no USB stick needed.

  What it does: makes a small start-up partition (4.5 GB, taken from C:), copies the DoodleOS installer onto
  it, and sets the PC to start from it once. The installer runs entirely from memory, so it can replace
  Windows, or install next to it if you choose to keep Windows here. Nothing else changes until you
  confirm in the installer; if you change your mind, the PC starts Windows as usual next time.

  Run in PowerShell as administrator:
    powershell -ExecutionPolicy Bypass -File from-windows.ps1
  It downloads the DoodleOS image for this PC by itself (and checks it). Already downloaded it? Add
    -Image C:\Users\you\Downloads\doodleos-1.03-amd64.iso

  Needs: a UEFI PC (any PC from the last ten years), 6 GB of memory, about 9 GB free on C: (plus the room
  you give DoodleOS if you keep Windows). Secure Boot can stay on.
#>
param(
  [string]$Image = "",
  [switch]$KeepWindows,          # also make room to install DoodleOS next to Windows
  [int]$RoomGB = 64,             # how much room for DoodleOS when keeping Windows
  [string]$Release = "1.03",
  [string]$BaseUrl = "https://github.com/Kvc899/DoodleOS/releases/download/v1.03"   # where the images are published
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Say($m) { Write-Host $m -ForegroundColor Yellow }
function Fail($m) { Write-Host "DoodleOS: $m" -ForegroundColor Red; exit 1 }

# ---- can this PC do it?
$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Fail "run PowerShell as administrator (right-click it, Run as administrator)." }
$uefi = $true
try { $null = Confirm-SecureBootUEFI } catch [System.PlatformNotSupportedException] { $uefi = $false } catch { }
if (-not $uefi) { Fail "this PC starts in the old BIOS way, which this helper can't set up. Use a USB stick instead." }
switch ($env:PROCESSOR_ARCHITECTURE) {
  'AMD64' { $arch = 'amd64'; $efi = 'bootx64.efi' }
  'ARM64' { $arch = 'arm64'; $efi = 'bootaa64.efi' }
  default { Fail "DoodleOS runs on x86_64 and ARM64 PCs; this one is $($env:PROCESSOR_ARCHITECTURE)." }
}
$memGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
if ($memGB -lt 6) { Fail "the installer runs from memory and needs 6 GB of it; this PC has $memGB GB. Use a USB stick instead." }
if (-not $Image) {
  if ($BaseUrl) { $Image = "$BaseUrl/doodleos-$Release-$arch.iso" }
  else { Fail "tell me where the DoodleOS image is: -Image <path to doodleos-$Release-$arch.iso> (or its https address)." }
}
if ($KeepWindows) {
  if ($RoomGB -lt 30) { Fail "-RoomGB has to be 30 or more: DoodleOS needs at least 30 GB." }
} else {
  Write-Host ""
  Write-Host "Keep Windows next to DoodleOS? Then each start asks which one to use."
  $a = Read-Host "Keep Windows? [y/N]"
  if ($a -match '^(y|yes)$') {
    $KeepWindows = $true
    $g = Read-Host "How many GB for DoodleOS? [$RoomGB]"
    if ($g -match '^\d+$') { $RoomGB = [int]$g }
    if ($RoomGB -lt 30) { Fail "that's too little: DoodleOS needs at least 30 GB." }
  }
}

# ---- enough free space on C:? (the download, the start-up partition and, when keeping Windows, DoodleOS's room)
$partMB = 4608
$download = $Image -match '^https?://'
if ($download) { $iso = Join-Path $env:TEMP "doodleos-$Release-$arch.iso" }
$needMB = $partMB + $(if ($KeepWindows) { $RoomGB * 1024 } else { 0 }) + $(if ($download -and -not (Test-Path $iso)) { 3072 } else { 0 }) + 1024
$freeMB = [math]::Floor((Get-PSDrive C).Free / 1MB)
if ($freeMB -lt $needMB) {
  Fail "this needs about $([math]::Ceiling($needMB / 1024)) GB free on C:, and there's $([math]::Floor($freeMB / 1024)) GB. Free some space (Disk Cleanup)$(if ($KeepWindows) { ' or ask for less with -RoomGB' }), then run this again."
}
# Can Windows shrink C: that far? Checked before the download too, so nobody waits for it in vain.
$c = Get-Partition -DriveLetter C
$takeMB = $partMB + $(if ($KeepWindows) { $RoomGB * 1024 } else { 0 })
function Test-Room($pendingMB) {
  $range = Get-PartitionSupportedSize -DriveLetter C
  $spareMB = [math]::Floor(($c.Size - $range.SizeMin) / 1MB) - $pendingMB
  if ($spareMB -ge $takeMB) { return }
  $spareGB = [math]::Max(0, [math]::Floor($spareMB / 1024)); $roomMax = [math]::Floor(($spareMB - $partMB) / 1024)
  if ($KeepWindows -and $roomMax -ge 30) { Fail "Windows can only give up $spareGB GB of C: right now: enough for -RoomGB $roomMax at most. Run this again with that, or free some space (Disk Cleanup) first." }
  Fail "Windows can only give up $spareGB GB of C: right now, and this needs $([math]::Ceiling($takeMB / 1024)) GB. Free some space (Disk Cleanup), then run this again."
}
Test-Room $(if ($download -and -not (Test-Path $iso)) { 3072 } else { 0 })

# ---- get the image
if ($download) {
  $sum = Join-Path $env:TEMP "doodleos.sha256"
  Invoke-WebRequest -UseBasicParsing -Uri "$Image.sha256" -OutFile $sum
  $want = ((Get-Content $sum -Raw).Trim() -split '\s+')[0]
  Remove-Item $sum -ErrorAction SilentlyContinue
  if ((Test-Path $iso) -and (Get-FileHash -Algorithm SHA256 $iso).Hash -eq $want) {
    Say "Using the DoodleOS image downloaded last time (it checks out)."
  } else {
    Say "Downloading DoodleOS $Release ($arch)..."
    try { Start-BitsTransfer -Source $Image -Destination $iso -ErrorAction Stop }
    catch { Say "Downloading another way..."; Invoke-WebRequest -UseBasicParsing -Uri $Image -OutFile $iso }
    if ((Get-FileHash -Algorithm SHA256 $iso).Hash -ne $want) { Remove-Item $iso; Fail "the download is damaged (checksum doesn't match). Try again." }
  }
} else {
  if (-not (Test-Path $Image)) { Fail "no such file: $Image" }
  $iso = (Resolve-Path $Image).Path
}

# ---- room on the disk
if ($download) { Test-Room 0 }   # again: the download itself took space on C:
$newSize = $c.Size - [int64]$takeMB * 1MB
# BitLocker would ask for its recovery key after the start-up change; pause it for the next two starts.
$bl = Get-BitLockerVolume -MountPoint C: -ErrorAction SilentlyContinue
if ($bl -and $bl.ProtectionStatus -eq 'On') {
  Say "Pausing BitLocker for the next two restarts..."
  Suspend-BitLocker -MountPoint C: -RebootCount 2 | Out-Null
}
Say "Making room on C: (this can take a few minutes)..."
Resize-Partition -DriveLetter C -Size $newSize
$p = New-Partition -DiskNumber $c.DiskNumber -Size ([int64]$partMB * 1MB) -AssignDriveLetter
$vol = Format-Volume -Partition $p -FileSystem FAT32 -NewFileSystemLabel DOODLEOS -Confirm:$false
$p = Get-Partition -DiskNumber $p.DiskNumber -PartitionNumber $p.PartitionNumber
if ([string]$p.DriveLetter -notmatch '^[A-Za-z]$') { $p | Add-PartitionAccessPath -AssignDriveLetter; $p = $p | Get-Partition }
if ([string]$p.DriveLetter -notmatch '^[A-Za-z]$') { Fail "Windows didn't give the new start-up partition a drive letter." }
$dst = "$($p.DriveLetter):\"

# ---- copy the installer onto it
Say "Copying the installer..."
$mnt = Mount-DiskImage -ImagePath $iso -PassThru
try {
  $src = $null   # Windows sometimes takes a moment to give the mounted image a drive letter
  for ($i = 0; $i -lt 40 -and -not $src; $i++) {
    $l = [string](Get-Volume -DiskImage $mnt).DriveLetter
    if ($l -match '^[A-Za-z]$') { $src = "${l}:\" } else { Start-Sleep -Milliseconds 500 }
  }
  if (-not $src) { Fail "Windows didn't give the DoodleOS image a drive letter." }
  $sq = Get-Item (Join-Path $src 'live\filesystem.squashfs')
  if ($sq.Length -ge 4GB) { Fail "this image is too big for the start-up partition (over 4 GB)." }
  robocopy $src $dst /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Fail "copying the installer failed." }
} finally { Dismount-DiskImage -ImagePath $iso | Out-Null }
if ($download) { Remove-Item $iso -ErrorAction SilentlyContinue }   # the copy on the new partition is all that's needed
# Run it from memory (so the disk is free for the install), and start without waiting at the menu.
Get-ChildItem (Join-Path $dst 'boot\grub') -Filter *.cfg -Recurse | ForEach-Object {
  $t = [IO.File]::ReadAllText($_.FullName)
  $t = $t -replace 'boot=live(?! toram)', 'boot=live toram'
  $t = $t -replace '(?m)^set timeout=.*$', 'set timeout=2'
  [IO.File]::WriteAllText($_.FullName, $t)
}

# ---- start from it, once
Say "Setting up the next start..."
$out = bcdedit /copy '{bootmgr}' /d "DoodleOS installer"
if ($out -notmatch '\{[0-9a-fA-F-]{36}\}') { Fail "couldn't add a start-up entry: $out" }
$id = $Matches[0]
bcdedit /set $id device "partition=$($p.DriveLetter):" | Out-Null
bcdedit /set $id path "\EFI\boot\$efi" | Out-Null
bcdedit /set '{fwbootmgr}' displayorder $id /addlast | Out-Null
bcdedit /set '{fwbootmgr}' bootsequence $id | Out-Null

Write-Host ""
Say "Ready."
Write-Host "When you restart, the DoodleOS installer starts by itself (just this once)."
if ($KeepWindows) {
  Write-Host "In the installer, choose 'Install alongside Windows' to use the $RoomGB GB made for it."
  Write-Host "Afterwards the installer removes its own 4.5 GB start-up partition. To give that room back to C:, open Disk Management in Windows, right-click C: and choose Extend Volume."
}
else { Write-Host "In the installer, choose 'Erase this disk' to replace Windows. Back up anything you want to keep first." }
Write-Host "Nothing changes on the disk until you confirm in the installer."
Write-Host "If Windows starts instead: in your PC's firmware settings, allow 'Microsoft third-party UEFI CA', or turn Secure Boot off for the install."
$a = Read-Host "Restart now? [y/N]"
if ($a -match '^(y|yes)$') { Restart-Computer }
exit 0
