# Tests for sdk/install/install.ps1 (the SDK on Windows), with stand-ins for Windows' parts: the registry, winget, the
# Python launcher, the download and the venv's programs. Runs anywhere PowerShell 7 does:  pwsh -File sdk-windows.tests.ps1
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot '../../sdk/install/install.ps1'
$text = Get-Content $src -Raw
$script:fails = 0; $script:checks = 0
function Say($t) { Microsoft.PowerShell.Utility\Write-Host $t }        # Write-Host itself gets a stand-in below
function Check($what, $ok) { $script:checks++; if ($ok) { Say "ok   $what" } else { $script:fails++; Say "FAIL $what" } }

$tokens = $null; $errs = $null
$ast = [Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errs)
Check 'it parses' ($errs.Count -eq 0)
$new = $tokens | Where-Object { $_.Kind -in 'QuestionQuestion', 'QuestionQuestionEquals', 'QuestionDot', 'QuestionLBracket', 'QuestionMark', 'AndAnd', 'OrOr' }
Check 'nothing Windows PowerShell 5.1 cannot read' (-not $new)
Check 'it never closes your window (no exit)' (-not ($tokens | Where-Object { $_.Kind -eq 'Exit' }))

# a pretend Windows
$work = Join-Path ([IO.Path]::GetTempPath()) ('sdkt-' + [guid]::NewGuid().ToString('N')); New-Item -ItemType Directory $work | Out-Null
$wheelBytes = [Text.Encoding]::ASCII.GetBytes('pretend wheel'); $wheelFile = Join-Path $work 'wheel'; [IO.File]::WriteAllBytes($wheelFile, $wheelBytes)
$good = (Get-FileHash $wheelFile).Hash.ToLower()
$body = $text.Replace('%%SDK_WHEEL%%', 'doodle_sdk-9.9.9-py3-none-any.whl').Replace('%%SDK_SHA%%', $good).Replace('%%DEV%%', 'https://dev.example')
# the registry and broadcasting don't exist here: a table stands in for HKCU\Environment
$body = $body -replace '\[Microsoft\.Win32\.Registry\]::CurrentUser\.OpenSubKey\(''Environment'', \$true\)', '$global:Reg' `
              -replace '\[Microsoft\.Win32\.RegistryValueOptions\]::DoNotExpandEnvironmentNames', "'raw'" `
              -replace '\[Microsoft\.Win32\.RegistryValueKind\]::ExpandString', "'ExpandString'" `
              -replace '\[Environment\]::SetEnvironmentVariable\([^)]*\)', '$global:Told = $true' `
              -replace "\\Programs\\Python", '/Programs/Python' -replace "Scripts\\", 'Scripts/'
Check 'every Windows-only call has a stand-in' ($body -notmatch 'Microsoft\.Win32')

function Run($name, $o, [string[]]$expect, [string[]]$avoid = @()) {
  $global:LocalApp = Join-Path $work $name; New-Item -ItemType Directory -Force $global:LocalApp | Out-Null
  $env:LOCALAPPDATA = $global:LocalApp; $env:ProgramFiles = Join-Path $work 'none'
  $global:O = $o; $global:Told = $false; $global:Log = [Collections.Generic.List[string]]::new()
  if (-not $o.KeepReg) {
    $global:Reg = [pscustomobject]@{ V = '%USERPROFILE%\tools;C:\Other'; Kind = '' }
    $global:Reg | Add-Member ScriptMethod GetValue { param($n, $d, $x) $this.V }
    $global:Reg | Add-Member ScriptMethod SetValue { param($n, $v, $k) $this.V = $v; $this.Kind = $k }
    $global:Reg | Add-Member ScriptMethod Close { }
  }
  # the programs it runs, as functions: PowerShell finds a function before a program
  function global:fakepy { $a = "$args"; $global:Log.Add("py $a"); $global:LASTEXITCODE = 0
    if ($a -like '*sys.executable*') { if ($global:O.OldPython) { return '' } else { return 'fakepy' } }
    if ($a -like '-m venv *') { if ($global:O.VenvFails) { $global:LASTEXITCODE = 1; return 'no ensurepip' }
      $v = $args[2]; New-Item -ItemType Directory -Force "$v/Scripts" | Out-Null
      Set-Content "$v/Scripts/python.exe" "#!/bin/sh`necho pip `"`$@`"`nexit $(if ($global:O.PipFails) { 1 } else { 0 })"
      Set-Content "$v/Scripts/doodle-sdk.exe" "#!/bin/sh`necho doodle-sdk 9.9.9"; chmod +x "$v/Scripts/python.exe" "$v/Scripts/doodle-sdk.exe" } }
  foreach ($n in 'py', 'python', 'python3', 'winget') { Remove-Item "function:global:$n" -ErrorAction SilentlyContinue }
  # nothing real may be found: PATH is empty apart from sh
  function global:Get-Command { param($n, $ErrorAction)
    if ($n -eq 'winget') { if ($global:O.Winget) { 'winget' } } elseif ($n -eq 'py') { if (-not $global:O.NoPython -or $global:Installed) { 'py' } } elseif ($n -eq 'python' -and $global:O.StoreStub) { 'python' } }
  function global:py { fakepy @args }
  function global:python { $global:LASTEXITCODE = 9009 }      # the Microsoft Store stand-in that Windows ships
  function global:winget { $global:Log.Add("winget $args"); $global:Installed = $true; $global:LASTEXITCODE = 0 }
  function global:Read-Host { param($p) $global:Log.Add("asked $p"); $global:O.Answer }
  function global:Invoke-WebRequest { param($Uri, $OutFile, [switch]$UseBasicParsing) $global:Log.Add("get $Uri")
    if ($global:O.Offline) { throw 'No such host is known.' }; Copy-Item $wheelFile $OutFile; if ($global:O.Damaged) { Add-Content $OutFile 'x' } }
  function global:Write-Host { param($Object, $ForegroundColor) $global:Log.Add("say $Object") }
  $global:Installed = $false; $path = $env:Path; $env:Path = 'C:\Start'
  try { if ($o.Uninstall) { & ([scriptblock]::Create($body)) -Uninstall } else { $body | Invoke-Expression } }
  finally { $script:after = $env:Path; $env:Path = $path; Remove-Item function:global:Write-Host, function:global:Get-Command }
  $all = $global:Log -join "`n"
  foreach ($e in $expect) { Check "$name`: $e" $all.Contains($e); if (-not $all.Contains($e)) { Say $all } }
  foreach ($e in $avoid) { Check "$name`: not $e" (-not $all.Contains($e)) }
}
$bin = { Join-Path (Join-Path $global:LocalApp 'DoodleSDK') 'bin' }
$envs = { @(Get-ChildItem (Join-Path $global:LocalApp 'DoodleSDK') -Filter 'env-*' -ErrorAction SilentlyContinue).Count }

Run 'a PC with Python' @{} @('get https://dev.example/sdk/doodle_sdk-9.9.9-py3-none-any.whl', 'say Installed doodle-sdk 9.9.9.') @('asked', 'winget')
Check 'the command is there' (Test-Path (Join-Path (& $bin) 'doodle-sdk.exe'))
Check 'PATH keeps what was there, unexpanded' ($global:Reg.V -eq "%USERPROFILE%\tools;C:\Other;$(& $bin)" -and $global:Reg.Kind -eq 'ExpandString' -and $global:Told)
Check 'this window has it too' ($script:after -eq "C:\Start;$(& $bin)")
Run 'a PC with Python' @{ KeepReg = $true } @('say Installed doodle-sdk 9.9.9.')
Check 'updating: one copy, PATH not doubled' ((& $envs) -eq 1 -and $global:Reg.V -eq "%USERPROFILE%\tools;C:\Other;$(& $bin)")
Run 'a PC with Python' @{ KeepReg = $true; Damaged = $true } @('does not match its checksum') @('say Installed')
Check 'a damaged download leaves the old one' ((& $envs) -eq 1 -and (Test-Path (Join-Path (& $bin) 'doodle-sdk.exe')))
Run 'a PC with Python' @{ KeepReg = $true; PipFails = $true } @('It could not be installed.', 'still works') @('say Installed')
Check 'a failed install leaves the old one' ((& $envs) -eq 1)
Run 'a PC with Python' @{ KeepReg = $true; Uninstall = $true } @('Removed the DoodleOS SDK')
Check 'uninstalling takes the folder and the PATH entry away' (-not (Test-Path (Join-Path $global:LocalApp 'DoodleSDK')) -and $global:Reg.V -eq '%USERPROFILE%\tools;C:\Other')
Run 'no Python, says yes' @{ NoPython = $true; StoreStub = $true; Winget = $true; Answer = '' } @('asked It needs Python', 'winget install --exact --id Python.Python.3.13', 'say Installed doodle-sdk 9.9.9.')
Run 'no Python, says no' @{ NoPython = $true; Winget = $true; Answer = 'n' } @('Nothing was installed.') @('winget install', 'get http')
Run 'no Python, no winget' @{ NoPython = $true; StoreStub = $true } @('https://www.python.org/downloads/') @('asked', 'get http')
Run 'offline' @{ Offline = $true } @('No such host') @('say Installed')
Check 'offline leaves nothing half-made' ((& $envs) -eq 0)
Run 'a Python without venv' @{ VenvFails = $true } @('no ensurepip', 'Python could not make a folder') @('say Installed')

Remove-Item $work -Recurse -Force
Say "$script:checks checks, $script:fails failed"
exit [int]($script:fails -gt 0)
