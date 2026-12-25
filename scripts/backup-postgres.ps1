param(
  [string]$OutDir = ".\backups",
  [string]$Container = "brindhavan-postgres",
  [string]$DbUser = "brindhavan",
  [string]$DbName = "brindhavan"
)

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$outFile = Join-Path $OutDir "brindhavan_$stamp.dump"

docker exec $Container pg_dump -U $DbUser -d $DbName -Fc | Set-Content -Path $outFile -Encoding Byte
Write-Host "Backup written: $outFile"
