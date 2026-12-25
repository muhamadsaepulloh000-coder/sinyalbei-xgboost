param(
    [string]$Database = "backend\data\sinyalbei.db",
    [string]$Destination = "artifacts\backups"
)

$ErrorActionPreference = "Stop"
$DatabasePath = Resolve-Path $Database
New-Item -ItemType Directory -Force $Destination | Out-Null
$Timestamp = Get-Date -Format "yyyyMMddTHHmmssZ"
$BackupPath = Join-Path $Destination ("sinyalbei-" + $Timestamp + ".db")
Copy-Item $DatabasePath $BackupPath
Write-Output $BackupPath
