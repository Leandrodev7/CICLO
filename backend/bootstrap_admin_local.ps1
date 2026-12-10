param(
    [Parameter(Mandatory = $true)]
    [string]$Email
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $projectRoot ".venv\Scripts\python.exe"
$pgpass = Join-Path $env:APPDATA "postgresql\pgpass.conf"

if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw "Python do ambiente virtual não encontrado."
}
if (-not (Test-Path -LiteralPath $pgpass -PathType Leaf)) {
    throw "pgpass.conf não encontrado no perfil do usuário."
}

$env:PGPASSFILE = $pgpass
$env:MACCHINA_LOCAL_DATABASE_URL = "postgresql+psycopg://macchina_teste@127.0.0.1:55432/macchina_engine_teste"
Set-Location (Join-Path $projectRoot "backend")

& $python -m app.cli criar-admin --login $Email
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
