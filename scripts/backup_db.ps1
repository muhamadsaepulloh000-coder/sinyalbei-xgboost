param(
    [string]$Database = "backend\data\sinyalbei.db",
    [string]$Destination = "backend\backups",
    [int]$RetainCount = 10
)

$ErrorActionPreference = "Stop"
$DatabasePath = (Resolve-Path $Database).Path
New-Item -ItemType Directory -Force $Destination | Out-Null
$Timestamp = Get-Date -Format "yyyyMMddTHHmmssZ"
$BackupPath = Join-Path $Destination ("sinyalbei-" + $Timestamp + ".db")

# Use Python sqlite3 online backup API so WAL databases are snapshotted safely even while active
$PyExe = "backend\.venv\Scripts\python.exe"
if (Test-Path $PyExe) {
    & $PyExe -c "import sqlite3; src=sqlite3.connect(r'$DatabasePath'); dst=sqlite3.connect(r'$BackupPath'); src.backup(dst); dst.close(); src.close()"
} else {
    Copy-Item $DatabasePath $BackupPath
}

# Retention pruning: keep only the newest $RetainCount backups
$Old = Get-ChildItem -Path $Destination -Filter "sinyalbei-*.db" | Sort-Object LastWriteTime -Descending | Select-Object -Skip $RetainCount
foreach ($f in $Old) {
    Remove-Item $f.FullName -Force
}

Write-Output $BackupPath
