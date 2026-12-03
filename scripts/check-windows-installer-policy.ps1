param([Parameter(Mandatory = $true)][string]$Makensis)

# Compile the production NSIS hook into a small fixture. It never installs or
# runs Easy Note, and it uses a unique registry key and temporary files.
$ErrorActionPreference = 'Stop'
$Makensis = (Resolve-Path $Makensis).Path
$id = [Guid]::NewGuid().ToString('N')
$root = Join-Path ([IO.Path]::GetTempPath()) "easy-note-installer-policy-$id"
$key = "Software\Microsoft\Windows\CurrentVersion\Uninstall\EasyNotePolicyTest-$id"
$reg = "HKCU:\$key"
$include = Join-Path $PSScriptRoot '..\build\installer.nsh'
$source = Join-Path $root 'check.nsi'
$exe = Join-Path $root 'check.exe'
$marker = Join-Path $root 'install-started'
$program = Join-Path $root 'program-file'
$data = Join-Path $root 'user-data'
$process = $null
$oldProcess = $null

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class InstallerPolicyWindow {
  private delegate bool EnumProc(IntPtr hwnd, IntPtr param);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr param);
  [DllImport("user32.dll")] private static extern int GetWindowThreadProcessId(IntPtr hwnd, out int pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int count);
  [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
  [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr hwnd, EnumProc callback, IntPtr param);
  [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr hwnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int count);
  public static void Click(IntPtr hwnd, int button) { SendMessage(GetDlgItem(hwnd, button), 0xF5, IntPtr.Zero, IntPtr.Zero); }
  public static string Describe(int owner) {
    var result = new StringBuilder();
    EnumWindows((hwnd, param) => {
      int pid;
      GetWindowThreadProcessId(hwnd, out pid);
      if (pid != owner) return true;
      var name = new StringBuilder(32);
      GetClassName(hwnd, name, name.Capacity);
      result.Append(name).Append(":");
      EnumChildWindows(hwnd, (child, data) => { var text=new StringBuilder(160); GetWindowText(child,text,text.Capacity); result.Append(GetDlgCtrlID(child)).Append('=').Append(text).Append(','); return true; }, IntPtr.Zero);
      return true;
    }, IntPtr.Zero);
    return result.ToString();
  }
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wparam, IntPtr lparam);
  public static IntPtr Find(int owner, int button) {
    IntPtr result = IntPtr.Zero;
    EnumWindows((hwnd, param) => {
      int pid;
      GetWindowThreadProcessId(hwnd, out pid);
      if (pid != owner) return true;
      var name = new StringBuilder(32);
      GetClassName(hwnd, name, name.Capacity);
      if (name.ToString() != "#32770" || GetDlgItem(hwnd, button) == IntPtr.Zero) return true;
      result = hwnd;
      return false;
    }, IntPtr.Zero);
    return result;
  }
}
'@

function Invoke-Policy([string]$Mode) {
  Remove-Item $marker -ErrorAction SilentlyContinue
  $script:process = if ($Mode -eq 'silent') {
    Start-Process $exe -ArgumentList '/S' -PassThru
  } elseif ($Mode -eq 'allusers') {
    Start-Process $exe -ArgumentList '/S /allusers' -PassThru
  } else {
    Start-Process $exe -PassThru
  }
  if ($Mode -in 'no', 'yes', 'block') {
    # The single OK in the NSIS alert is exposed as IDCANCEL by Windows.
    $button = if ($Mode -eq 'block') { 2 } else { 7 }
    $hwnd = [IntPtr]::Zero
    for ($i = 0; $i -lt 100 -and $hwnd -eq [IntPtr]::Zero -and -not $process.HasExited; $i++) {
      Start-Sleep -Milliseconds 50
      $hwnd = [InstallerPolicyWindow]::Find($process.Id, $button)
    }
    if ($hwnd -eq [IntPtr]::Zero) {
      $state = if ($process.HasExited) { "exit $($process.ExitCode)" } else { "still running; windows=$([InstallerPolicyWindow]::Describe($process.Id))" }
      throw "Expected an installer confirmation ($Mode, $state)"
    }
    if ($Mode -ne 'block') {
      $defaultId = [InstallerPolicyWindow]::SendMessage($hwnd, 0x400, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64() -band 0xFFFF
      if ($defaultId -ne 7) { throw 'Cancel must be the default option' }
    }
    $reply = if ($Mode -eq 'yes') { 6 } else { $button }
    [InstallerPolicyWindow]::Click($hwnd, $reply)
  }
  if (-not $process.WaitForExit(7000)) { throw "Installer fixture timed out ($Mode, $([InstallerPolicyWindow]::Describe($process.Id)))" }
  $passed = $Mode -in 'fresh', 'yes'
  if ((Test-Path $marker) -ne $passed -or ($process.ExitCode -eq 0) -ne $passed) {
    throw "Unexpected install decision ($Mode, exit $($process.ExitCode))"
  }
}

try {
  New-Item -ItemType Directory $root | Out-Null
  Set-Content -LiteralPath $source -Encoding UTF8 -Value @"
Unicode true
Name "Easy Note installer policy fixture"
OutFile "$exe"
RequestExecutionLevel user
AutoCloseWindow true
!define UNINSTALL_REGISTRY_KEY "$key"
!define VERSION "0.1.1"
!if /FileExists "$include"
  !include "$include"
!endif
Function .onInit
  SetRegView 64
  !ifmacrodef customInit
    !insertmacro customInit
  !endif
FunctionEnd
Section
  FileOpen `$0 "$marker" w
  FileClose `$0
SectionEnd
"@
  & $Makensis /V2 $source
  if ($LASTEXITCODE -ne 0) { throw 'NSIS fixture compilation failed' }
  New-Item $reg -Force | Out-Null
  Set-ItemProperty $reg DisplayVersion '0.1.0'
  Set-Content $program 'old program'
  Set-Content $data 'old notes'
  $oldProcess = Start-Process powershell.exe -ArgumentList '-NoProfile -Command Start-Sleep -Seconds 90' -WindowStyle Hidden -PassThru
  Invoke-Policy 'no'
  if ($oldProcess.HasExited -or (Get-Content $program) -ne 'old program' -or (Get-Content $data) -ne 'old notes' -or (Get-ItemPropertyValue $reg DisplayVersion) -ne '0.1.0') {
    throw 'Cancellation touched the existing installation fixture'
  }
  Write-Host 'PASS: cancel is the default and does not enter the install section'
  Invoke-Policy 'yes'
  Invoke-Policy 'silent'
  Set-ItemProperty $reg DisplayVersion '0.1.1'
  Invoke-Policy 'no'
  Set-ItemProperty $reg DisplayVersion '0.1.2'
  Invoke-Policy 'block'
  Set-ItemProperty $reg DisplayVersion '0..1.0'
  Invoke-Policy 'block'
  Remove-Item $reg -Force
  Invoke-Policy 'allusers'
  Invoke-Policy 'fresh'
  Write-Host 'PASS: confirm upgrade, reject silent overwrite, confirm same version, reject downgrade, malformed version or machine mode, and allow first install'
} finally {
  foreach ($p in @($process, $oldProcess)) {
    if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  }
  Remove-Item $reg -Force -ErrorAction SilentlyContinue
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}
