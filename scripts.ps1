param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet("dev", "test", "build", "backup")]
    [string]$Action
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$python = Join-Path $root "backend\.venv\Scripts\python.exe"

switch ($Action) {
    "dev" {
        & $python -m uvicorn app.main:app --app-dir (Join-Path $root "backend") --host 127.0.0.1 --port 8000
    }
    "test" {
        & $python -m pytest (Join-Path $root "backend\tests") -q
    }
    "build" {
        & npm --prefix (Join-Path $root "frontend") run build
    }
    "backup" {
        $backupCommand = 'from pathlib import Path; from app.data.repository import backup_db; print(backup_db(Path("data/sinyalbei.db"), Path("backups")))'
        Push-Location (Join-Path $root "backend")
        try {
            & $python -c $backupCommand
        }
        finally {
            Pop-Location
        }
    }
}

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
