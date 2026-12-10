# 一键生成订阅 - Install First: makes sure Python 3 is available (installs Python 3.12 for the current user if missing) and creates a desktop shortcut.
# Silent, idempotent, no admin.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Root = Split-Path -Parent $PSScriptRoot
$Result = Join-Path $Root 'install-result.txt'
function Write-Result([int]$Code, [string]$Text) {
    [IO.File]::WriteAllText($Result, $Text.Trim() + [Environment]::NewLine, (New-Object Text.UTF8Encoding $true))
    if ($Code -ne 0 -and -not $env:INSTALL_FIRST_QUIET) {
        try { Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show($Text, 'Install First') } catch {}
    }
    exit $Code
}
function New-DesktopShortcut([string]$Name, [string]$Target, [string]$Icon = '') {
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) ($Name + '.lnk')))
    $s.TargetPath = $Target; $s.WorkingDirectory = $Root
    if ($Icon) { $s.IconLocation = $Icon }
    $s.Save()
}

function Find-Python {
    foreach ($n in @('python','py')) {
        $c = Get-Command $n -ErrorAction SilentlyContinue
        if ($c -and $c.Source -notlike '*WindowsApps*') {
            $v = & $c.Source -c "import sys;print(sys.version_info[0])" 2>$null
            if ($LASTEXITCODE -eq 0 -and $v -eq '3') { return $c.Source }
        }
    }
    foreach ($v in @('312','313','314','311','310')) { $p = "$env:LOCALAPPDATA\Programs\Python\Python$v\python.exe"; if (Test-Path -LiteralPath $p) { return $p } }
    return $null
}
try {
    $py = Find-Python
    if (-not $py) {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            & winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements | Out-Null
        }
        $py = Find-Python
        if (-not $py) {
            $ver = '3.12.10'; $exe = Join-Path $env:TEMP ('py-setup-' + [Guid]::NewGuid().ToString('N') + '.exe')
            try {
                foreach ($u in @("https://www.python.org/ftp/python/$ver/python-$ver-amd64.exe","https://registry.npmmirror.com/-/binary/python/$ver/python-$ver-amd64.exe")) {
                    try { Invoke-WebRequest -Uri $u -OutFile $exe -UseBasicParsing -TimeoutSec 300; break } catch {}
                }
                if (Test-Path -LiteralPath $exe) { Start-Process -FilePath $exe -ArgumentList '/quiet InstallAllUsers=0 PrependPath=1 Include_launcher=1' -Wait | Out-Null }
            } finally { if (Test-Path -LiteralPath $exe) { Remove-Item -LiteralPath $exe -Force } }
            $py = Find-Python
        }
    }
    if (-not $py) { Write-Result 1 'FAIL: 未能安装 Python 3，请手动安装后重试。 / Could not install Python 3; install it manually and retry.' }
    New-DesktopShortcut '一键生成订阅' (Join-Path $Root '一键生成订阅.bat')
    Write-Result 0 ('OK: Python 就绪 (' + $py + ')，已创建桌面快捷方式。 / Python ready; desktop shortcut created.')
} catch { Write-Result 1 ('FAIL: ' + $_.Exception.Message) }
