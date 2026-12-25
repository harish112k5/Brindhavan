param(
  [Parameter(Mandatory = $true)]
  [string]$DumpFile,
  [string]$Container = "brindhavan-postgres",
  [string]$DbUser = "brindhavan",
  [string]$DbName = "brindhavan"
)

if (-not (Test-Path $DumpFile)) {
  Write-Error "Dump file not found: $DumpFile"
  exit 1
}

Get-Content -Path $DumpFile -Encoding Byte -Raw | docker exec -i $Container pg_restore --clean --if-exists --no-owner -U $DbUser -d $DbName
Write-Host "Restore complete from: $DumpFile"
