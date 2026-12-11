param([switch]$BuildOnly)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$runtime = if ($env:EIAGENT_OFFICE_RUNTIME) { [IO.Path]::GetFullPath($env:EIAGENT_OFFICE_RUNTIME) } else { Join-Path $project '.office-runtime' }

function Invoke-InstallCommand($Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed with exit code $LASTEXITCODE" }
}

function Install-Upstream($Name, $Repository, $Revision) {
    $checkout = Join-Path $runtime $Name
    if (!(Test-Path -LiteralPath $checkout)) {
        Invoke-InstallCommand git @('init', $checkout)
    }
    if (!(Test-Path -LiteralPath (Join-Path $checkout '.git'))) { throw "$checkout is not a Git checkout" }
    $current = git -C $checkout rev-parse --verify HEAD 2>$null
    if ($BuildOnly -or $current -ne $Revision) {
        if (git -C $checkout status --porcelain --untracked-files=no) { throw "$checkout has local edits" }
    }
    if ($current -ne $Revision) {
        Invoke-InstallCommand git @('-C', $checkout, 'fetch', '--depth', '1', $Repository, $Revision)
        Invoke-InstallCommand git @('-C', $checkout, 'checkout', '--detach', $Revision)
    }
}

New-Item -ItemType Directory -Path $runtime -Force | Out-Null
Install-Upstream 'ppt-master' 'https://github.com/hugohe3/ppt-master.git' 'cbebae3fa6d05291a68490a9a74fd1b8eb3677e9'
$env:EIAGENT_OFFICE_RUNTIME = $runtime
if ($BuildOnly) { return }

$python = Join-Path $runtime 'python/Scripts/python.exe'
if (!(Test-Path -LiteralPath $python)) {
    Invoke-InstallCommand python @('-m', 'venv', (Join-Path $runtime 'python'))
}
Invoke-InstallCommand $python @('-m', 'pip', '--disable-pip-version-check', 'install', '--timeout', '15', '--retries', '1', 'python-pptx==1.0.2')
