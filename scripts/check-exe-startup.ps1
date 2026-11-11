param([string]$ExePath = 'dist/win-unpacked/Easy Note.exe')

Add-Type -AssemblyName UIAutomationClient
$exe = (Resolve-Path -LiteralPath $ExePath).Path
$p = Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe) -PassThru
try {
    Start-Sleep -Seconds 3
    $windows = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $foundApp = $false
    foreach ($window in $windows) {
        if ($window.Current.ProcessId -ne $p.Id) { continue }
        if ($window.Current.Name -eq 'Error') {
            $nodes = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
            $messages = @($nodes | Where-Object { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Text' } | ForEach-Object { $_.Current.Name })
            throw ($messages -join "`n")
        }
        if ($window.Current.Name -match 'Easy Note') { $foundApp = $true }
    }
    if (-not $foundApp) { throw 'Easy Note main window not found' }
    Write-Output 'PASS: Easy Note main window visible without JavaScript error dialog'
} finally {
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
}
