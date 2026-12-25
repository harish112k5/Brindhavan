# Generates cryptographically secure random hex secrets for production .env.production
function New-HexSecret([int]$Bytes = 32) {
  $buf = New-Object byte[] $Bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
  return -join ($buf | ForEach-Object { $_.ToString("x2") })
}

Write-Host "JWT_ACCESS_SECRET=$(New-HexSecret 32)"
Write-Host "JWT_REFRESH_SECRET=$(New-HexSecret 32)"
Write-Host "PAYMENT_WEBHOOK_SECRET=$(New-HexSecret 24)"
Write-Host "BANK_ENCRYPTION_KEY=$(New-HexSecret 32)"
Write-Host "POSTGRES_PASSWORD=$(New-HexSecret 24)"
