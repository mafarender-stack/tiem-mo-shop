Set-Location $PSScriptRoot
$env:PORT = "3099"
$env:TURSO_DATABASE_URL = " "
$env:TURSO_AUTH_TOKEN = " "
Write-Host "Starting AIN Korea Signature V2 (Isolated Local Preview) on http://localhost:3099 ..." -ForegroundColor Cyan
node server/index.mjs
