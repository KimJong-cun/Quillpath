$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$project = Split-Path -Parent $PSScriptRoot
$folder = Join-Path $project '.package-runtime'
$target = Join-Path $folder 'runtime'
$staged = Join-Path $folder ('build-' + [Guid]::NewGuid().ToString('N'))
$pythonVersion = '3.13.15'
$pythonHash = 'D1F04D990AEE1253D8569E8E5104E30FA9F5FA830899F14843448872D936A2CF'
$pythonZip = Join-Path $folder "python-$pythonVersion-embed-amd64.zip"

function Invoke-Checked($Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed with exit code $LASTEXITCODE" }
}

foreach ($directory in @($folder, $target)) {
    if ((Test-Path -LiteralPath $directory) -and ((Get-Item -LiteralPath $directory -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected reparse point: $directory"
    }
}
New-Item -ItemType Directory -Path $staged -Force | Out-Null
try {
    if (!(Test-Path -LiteralPath $pythonZip) -or (Get-FileHash -LiteralPath $pythonZip -Algorithm SHA256).Hash -ne $pythonHash) {
        $download = Join-Path $staged 'python.zip'
        Invoke-Checked curl.exe @('--fail', '--location', '--retry', '1', '--max-time', '120',
            "https://www.python.org/ftp/python/$pythonVersion/python-$pythonVersion-embed-amd64.zip", '-o', $download)
        if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $pythonHash) {
            throw 'Embedded Python checksum mismatch'
        }
        Move-Item -LiteralPath $download -Destination $pythonZip -Force
    }
    $pythonDir = Join-Path $staged 'python'
    Expand-Archive -LiteralPath $pythonZip -DestinationPath $pythonDir
    [IO.File]::WriteAllLines((Join-Path $pythonDir 'python313._pth'), @('python313.zip', '.', 'Lib/site-packages'))
    $packages = Join-Path $pythonDir 'Lib/site-packages'
    Invoke-Checked py @('-3.13', '-m', 'pip', '--disable-pip-version-check', 'install', '--no-compile',
        '--only-binary=:all:', '--timeout', '30', '--retries', '1', '--target', $packages,
        'pip==26.2.1', 'python-pptx==1.0.2')
    $entryPoints = Join-Path $packages 'bin'
    if (Test-Path -LiteralPath $entryPoints) { Remove-Item -LiteralPath $entryPoints -Recurse -Force }
    & (Join-Path $PSScriptRoot 'install-office-tools.ps1') -BuildOnly
    Invoke-Checked node @((Join-Path $PSScriptRoot 'stage-office-runtime.mjs'), $env:EIAGENT_OFFICE_RUNTIME, $staged)
    Invoke-Checked (Join-Path $pythonDir 'python.exe') @('-I', '-B', (Join-Path $staged 'ppt-master/skills/ppt-master/scripts/attribution_guard.py'))
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    Move-Item -LiteralPath $staged -Destination $target
} finally {
    if (Test-Path -LiteralPath $staged) { Remove-Item -LiteralPath $staged -Recurse -Force }
}
