param(
  [string]$DatabaseUrl = "postgres://factory_flow:factory_flow@127.0.0.1:5432/factory_flow"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
  throw "psql was not found. Install PostgreSQL client tools or run: docker compose exec postgres psql -U factory_flow -d factory_flow -f /work/database/init.sql"
}

Write-Host "Initializing database schema..."
psql $DatabaseUrl -f (Join-Path $root "database/schema.sql")

Write-Host "Seeding initial data..."
psql $DatabaseUrl -f (Join-Path $root "database/seed.sql")

Write-Host "Factory Flow database is ready."
