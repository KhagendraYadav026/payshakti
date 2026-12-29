# Starts PayShakti production server on port 3000 (reads PayShakti/.env automatically)
$ErrorActionPreference = "Stop"
$appDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$entry = Join-Path $appDir "backend\dist\index.js"

# Avoid duplicate listeners on port 3000
$existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if (-not $existing) {
  Start-Process -FilePath "node" `
    -ArgumentList "`"$entry`"" `
    -WorkingDirectory $appDir `
    -WindowStyle Hidden
  Write-Host "PayShakti server started on http://127.0.0.1:3000"
} else {
  Write-Host "PayShakti server is already running on port 3000"
}
