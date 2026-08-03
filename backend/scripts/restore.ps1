param(
  [Parameter(Mandatory=$true)][string]$BackupFile,
  [string]$Database = "clinica_vida_plena",
  [string]$User = "postgres",
  [string]$HostName = "localhost",
  [int]$Port = 5432
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $BackupFile)) { throw "No se encontró el respaldo: $BackupFile" }
Write-Host "Restaurando $BackupFile en $Database..."
& pg_restore -h $HostName -p $Port -U $User -d $Database --clean --if-exists $BackupFile
if ($LASTEXITCODE -ne 0) { throw "pg_restore terminó con código $LASTEXITCODE." }
Write-Host "Restauración completada correctamente."
