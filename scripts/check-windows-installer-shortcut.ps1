# Build and drive a real NSIS wizard with an inert, uniquely named payload.
# Never install Easy Note or touch its shortcuts or uninstall registration.
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$id = [Guid]::NewGuid().ToString('N')
$name = "EasyNoteShortcutFixture$id"
$appId = "com.easynote.shortcut-fixture.$id"
$root = Join-Path ([IO.Path]::GetTempPath()) $name
$payload = Join-Path $root 'payload'
$out = Join-Path $root 'out'
$install = Join-Path $root $name
$moved = Join-Path (Join-Path $root 'moved') $name
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) "$name.lnk"
$menuLink = Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"
$process = $null

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ShortcutWizard {
  private delegate bool EnumProc(IntPtr hwnd, IntPtr param);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr param);
  [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr hwnd, EnumProc callback, IntPtr param);
  [DllImport("user32.dll")] private static extern int GetWindowThreadProcessId(IntPtr hwnd, out int pid);
  [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
  [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hwnd, int index);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int count);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr hwnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int count);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wparam, IntPtr lparam);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wparam, string value);
  [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wparam, IntPtr lparam);
  public static void Click(IntPtr page, int id) { PostMessage(page, 0x111, (IntPtr)id, GetDlgItem(page, id)); }
  public static bool CanClick(IntPtr page, int id) {
    var button = GetDlgItem(page, id);
    return button != IntPtr.Zero && IsWindowVisible(button) && IsWindowEnabled(button);
  }
  public static void Edit(IntPtr hwnd, string value) { SendMessage(hwnd, 0xC, IntPtr.Zero, value); }
  public static IntPtr Window(int owner, int button) {
    IntPtr result = IntPtr.Zero;
    EnumWindows((hwnd, param) => {
      int pid;
      GetWindowThreadProcessId(hwnd, out pid);
      if (pid != owner || Name(hwnd) != "#32770" || GetDlgItem(hwnd, button) == IntPtr.Zero || !IsWindowVisible(hwnd)) return true;
      result = hwnd;
      return false;
    }, IntPtr.Zero);
    return result;
  }
  public static string Describe(int owner) {
    var result = new StringBuilder();
    EnumWindows((page, param) => {
      int pid;
      GetWindowThreadProcessId(page, out pid);
      if (pid != owner || !IsWindowVisible(page)) return true;
      EnumChildWindows(page, (child, data) => {
        if (!IsWindowVisible(child)) return true;
        var title = new StringBuilder(160);
        GetWindowText(child, title, title.Capacity);
        result.Append(Name(child)).Append(':').Append(title).Append(';');
        return true;
      }, IntPtr.Zero);
      return true;
    }, IntPtr.Zero);
    return result.ToString();
  }
  private static string Name(IntPtr hwnd) {
    var s = new StringBuilder(32);
    GetClassName(hwnd, s, s.Capacity);
    return s.ToString();
  }
  public static IntPtr Field(IntPtr page, bool checkbox) {
    IntPtr result = IntPtr.Zero;
    EnumChildWindows(page, (child, data) => {
      if (!IsWindowVisible(child)) return true;
      var type = GetWindowLong(child, -16) & 0xF;
      if (checkbox ? (Name(child) == "Button" && (type == 2 || type == 3)) : Name(child) == "Edit") {
        result = child;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return result;
  }
}
'@

function Wait-Field([scriptblock]$Find, [string]$Label) {
  for ($i = 0; $i -lt 200 -and -not $process.HasExited; $i++) {
    $handle = & $Find
    if ($handle -ne [IntPtr]::Zero) { return $handle }
    Start-Sleep -Milliseconds 50
  }
  throw "Expected $Label"
}

function Invoke-Wizard([bool]$Checked, [bool]$Overwrite, [string]$Destination) {
  $script:process = Start-Process $exe -ArgumentList "/D=$install" -PassThru
  if ($Overwrite) {
    $confirm = Wait-Field { [ShortcutWizard]::Window($process.Id, 6) } 'overwrite confirmation'
    [ShortcutWizard]::Click($confirm, 6)
  }
  $page = Wait-Field { [ShortcutWizard]::Window($process.Id, 1) } 'installer window'
  $directory = Wait-Field { [ShortcutWizard]::Field($page, $false) } 'editable directory'
  [ShortcutWizard]::Edit($directory, $Destination)
  [ShortcutWizard]::Click($page, 1)
  $checkbox = Wait-Field { [ShortcutWizard]::Field($page, $true) } 'desktop shortcut checkbox before installation'
  if ([ShortcutWizard]::SendMessage($checkbox, 0xF0, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64() -ne 1) {
    throw 'The checkbox must be selected by default'
  }
  if (!$Checked) {
    [void][ShortcutWizard]::SendMessage($checkbox, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero)
    if ([ShortcutWizard]::SendMessage($checkbox, 0xF0, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64() -ne 0) { throw 'Could not clear the checkbox' }
  }
  [ShortcutWizard]::Click($page, 1)
  for ($i = 0; $i -lt 300 -and !$process.HasExited; $i++) {
    Start-Sleep -Milliseconds 100
    $finish = [ShortcutWizard]::Window($process.Id, 1)
    if ($finish -ne [IntPtr]::Zero -and [ShortcutWizard]::CanClick($finish, 1) -and [ShortcutWizard]::Field($finish, $true) -eq [IntPtr]::Zero) {
      [ShortcutWizard]::Click($finish, 1)
    }
  }
  if (!$process.WaitForExit(3000) -or $process.ExitCode -ne 0) { throw "Fixture did not finish normally (exit=$($process.ExitCode), checked=$Checked, overwrite=$Overwrite, windows=$([ShortcutWizard]::Describe($process.Id)))" }
  if (!(Test-Path (Join-Path $Destination "$name.exe"))) { throw "Fixture did not install into $Destination" }
  if (!(Test-Path $menuLink)) { throw 'Start menu shortcut must be independent of desktop choice' }
}

function Assert-Desktop([string]$Target) {
  if (!$Target) {
    if (Test-Path $desktopLink) { throw 'An unchecked installation created a desktop shortcut' }
    return
  }
  if (!(Test-Path $desktopLink)) { throw 'Expected a desktop shortcut' }
  $shell = New-Object -ComObject WScript.Shell
  if ($shell.CreateShortcut($desktopLink).TargetPath -ne (Join-Path $Target "$name.exe")) { throw 'Desktop shortcut target does not match the installed executable' }
}

try {
  New-Item -ItemType Directory -Force (Join-Path $payload 'resources'), (Split-Path $moved) | Out-Null
  Set-Content (Join-Path $payload "$name.exe") 'Inert installer fixture; not a runnable application.'
  $config = (Get-Content (Join-Path $repo 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).build
  $config.appId = $appId
  $config.productName = $name
  $config.directories.output = $out
  $config.nsis | Add-Member -NotePropertyName runAfterFinish -NotePropertyValue $false -Force
  $configFile = Join-Path $root 'fixture.json'
  [IO.File]::WriteAllText($configFile, ($config | ConvertTo-Json -Depth 20))
  & node (Join-Path $repo 'node_modules\electron-builder\cli.js') --win nsis --x64 --prepackaged $payload --config $configFile
  if ($LASTEXITCODE -ne 0) { throw 'Fixture build failed' }
  $exe = (Get-ChildItem $out -Filter '*.exe' | Select-Object -First 1).FullName

  Invoke-Wizard $false $false $install
  Assert-Desktop ''
  Invoke-Wizard $false $true $install
  Assert-Desktop ''
  Invoke-Wizard $true $true $install
  Assert-Desktop $install
  $originalLink = [Convert]::ToBase64String([IO.File]::ReadAllBytes($desktopLink))
  Invoke-Wizard $false $true $install
  Assert-Desktop $install
  if ([Convert]::ToBase64String([IO.File]::ReadAllBytes($desktopLink)) -ne $originalLink) { throw 'An unchecked same-directory overwrite rewrote the existing link' }
  Invoke-Wizard $false $true $moved
  Assert-Desktop $moved
  Write-Host 'PASS: default checked; opt out on fresh install or overwrite; create on overwrite; preserve existing shortcuts including relocation'
} finally {
  if ($process -and !$process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
  foreach ($folder in @($moved, $install)) {
    $uninstaller = Join-Path $folder "Uninstall $name.exe"
    if (Test-Path $uninstaller) { Start-Process $uninstaller -ArgumentList "/S /KEEP_APP_DATA _?=$folder" -Wait }
  }
  Remove-Item $desktopLink, $menuLink -Force -ErrorAction SilentlyContinue
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}
