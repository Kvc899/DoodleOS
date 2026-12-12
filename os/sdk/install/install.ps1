# The DoodleOS SDK for Windows. Makes one folder (%LOCALAPPDATA%\DoodleSDK) and one command, doodle-sdk.
# No administrator rights. In PowerShell:
#
#   irm %%DEV%%/sdk/install.ps1 | iex                                                install, or update
#   & ([scriptblock]::Create((irm %%DEV%%/sdk/install.ps1))) -Uninstall              remove it (your apps and key stay)
#
# Needs Python 3.9 or newer, and offers to install it when it's missing.
# (website/publish-site.sh fills in the version and its checksum.) Plain ASCII: Windows PowerShell 5.1 runs it too.
param([switch]$Uninstall)

function Install-DoodleSdk([switch]$Uninstall) {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'      # the progress bar makes downloads many times slower in 5.1
  $url = if ($env:DOODLE_SDK_URL) { $env:DOODLE_SDK_URL } else { '%%DEV%%/sdk' }
  $wheel = '%%SDK_WHEEL%%'
  $sha = '%%SDK_SHA%%'
  $root = Join-Path $env:LOCALAPPDATA 'DoodleSDK'
  $bin = Join-Path $root 'bin'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  if ($Uninstall) {
    if (Test-Path $root) { Remove-Item $root -Recurse -Force }
    Set-DoodlePath $bin $false
    Write-Host "Removed the DoodleOS SDK. Your apps are untouched, and so is your developer key in $HOME\.config\doodle\developer."
    return
  }

  $py = Find-DoodlePython
  if (-not $py) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
      throw 'It needs Python 3.9 or newer. Get it from https://www.python.org/downloads/ and run this again.'
    }
    $yes = Read-Host 'It needs Python, which is not on this computer. Install it now from Microsoft''s winget? [Y/n]'
    if ($yes -and $yes -notmatch '^\s*y') { throw 'Nothing was installed. Get Python from https://www.python.org/downloads/ and run this again.' }
    winget install --exact --id Python.Python.3.13 --scope user --accept-package-agreements --accept-source-agreements | Out-Host
    $py = Find-DoodlePython
    if (-not $py) { throw 'Python was not found after installing it. Open a new PowerShell window and run this again.' }
  }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('doodle-sdk-' + [guid]::NewGuid().ToString('N'))
  $new = Join-Path $root ('env-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  $done = $false
  New-Item -ItemType Directory -Force $tmp, $bin | Out-Null
  try {
    Write-Host 'Downloading the DoodleOS SDK...'
    $file = Join-Path $tmp $wheel
    Invoke-WebRequest "$url/$wheel" -OutFile $file -UseBasicParsing
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $sha) {
      throw 'The download does not match its checksum, so it was not installed. Try again in a few minutes.'
    }
    Write-Host 'Installing...'
    Invoke-DoodleTool $py @('-m', 'venv', $new) 'Python could not make a folder for the SDK.'
    $vpy = Join-Path $new 'Scripts\python.exe'
    Invoke-DoodleTool $vpy @('-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--only-binary', ':all:', $file) 'It could not be installed.'
    $exe = Join-Path $new 'Scripts\doodle-sdk.exe'
    $version = & $exe --version
    if ($LASTEXITCODE -ne 0) { throw 'It does not start on this computer.' }
    # The little .exe knows where its Python is, so a copy in a folder of its own keeps python.exe and pip.exe off the PATH.
    try { Copy-Item $exe (Join-Path $bin 'doodle-sdk.exe') -Force }
    catch { throw 'doodle-sdk is running. Close it (Ctrl+C in its window) and run this again.' }
    $done = $true
    Get-ChildItem $root -Directory -Filter 'env-*' | Where-Object { $_.FullName -ne $new } |
      ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  } finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    if (-not $done) { Remove-Item $new -Recurse -Force -ErrorAction SilentlyContinue }
  }
  Set-DoodlePath $bin $true
  Write-Host "Installed $version."
  Write-Host ''
  Write-Host '  doodle-sdk new hello'
  Write-Host '  doodle-sdk run hello'
  Write-Host ''
  Write-Host 'Guide: %%DEV%%'
}

# Runs a program and shows what it said only if it fails. (5.1 turns a program's stderr into errors, hence Continue.)
function Invoke-DoodleTool($exe, $arguments, $what) {
  $ErrorActionPreference = 'Continue'
  $said = & $exe @arguments 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) { Write-Host $said; throw "$what (See above. What you had before, if anything, still works.)" }
}

# A Python that really runs: the "python" that Windows comes with only opens the Microsoft Store.
function Find-DoodlePython {
  $ErrorActionPreference = 'Continue'
  $try = @(@('py', '-3'), @('python'), @('python3'))
  foreach ($d in @("$env:LOCALAPPDATA\Programs\Python", "$env:ProgramFiles")) {
    Get-ChildItem $d -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue |
      Sort-Object { [int]('0' + ($_.Name -replace '\D', '')) } -Descending | ForEach-Object { $try += , @((Join-Path $_.FullName 'python.exe')) }
  }
  foreach ($t in $try) {
    if (-not (Get-Command $t[0] -ErrorAction SilentlyContinue)) { continue }
    $more = @($t | Select-Object -Skip 1)
    $path = & $t[0] @more -c 'import sys, venv, ensurepip; print(sys.executable if sys.version_info >= (3, 9) else str())' 2>$null
    if ($LASTEXITCODE -eq 0 -and $path) { return "$path".Trim() }
  }
}

# Adds the folder to (or takes it off) your own PATH, without flattening the %VARIABLES% other programs keep there.
function Set-DoodlePath($dir, [bool]$on) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
  try {
    $old = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $parts = @($old -split ';' | Where-Object { $_ -and $_ -ne $dir })
    if ($on) { $parts += $dir }
    $now = $parts -join ';'
    if ($now -ne $old) {
      $key.SetValue('Path', $now, [Microsoft.Win32.RegistryValueKind]::ExpandString)
      # setting any variable this way tells open programs that the PATH changed
      [Environment]::SetEnvironmentVariable('DOODLE_SDK_PATH_CHANGED', '1', 'User')
      [Environment]::SetEnvironmentVariable('DOODLE_SDK_PATH_CHANGED', $null, 'User')
    }
  } finally { $key.Close() }
  $here = @($env:Path -split ';' | Where-Object { $_ -and $_ -ne $dir })
  if ($on) { $here += $dir }
  $env:Path = $here -join ';'                   # this window too
}

try { Install-DoodleSdk -Uninstall:$Uninstall }
catch { Write-Host "doodle-sdk install: $($_.Exception.Message)" -ForegroundColor Red }   # no exit: that would close your window
