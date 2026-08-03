param(
  [string]$Database = "clinica_vida_plena",
  [string]$User = "postgres",
  [string]$HostName = "localhost",
  [int]$Port = 5432,
  [string]$OutputDirectory = "$PSScriptRoot\..\backups"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$output = Join-Path $OutputDirectory "vida_plena_$timestamp.backup"

Write-Host "Creando respaldo de $Database..."
& pg_dump -h $HostName -p $Port -U $User -d $Database -F c -f $output
if ($LASTEXITCODE -ne 0) { throw "pg_dump terminó con código $LASTEXITCODE." }
Write-Host "Respaldo creado correctamente: $output"
