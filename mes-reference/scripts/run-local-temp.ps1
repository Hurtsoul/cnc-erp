param(
  [ValidateSet("install", "typecheck", "dev-api", "dev-admin", "dev")]
  [string]$Command = "typecheck"
)

$ErrorActionPreference = "Stop"

$source = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$target = Join-Path $env:TEMP "factory-flow-suite-run"
$bundledNodeBin = Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"

if (Test-Path -LiteralPath $bundledNodeBin) {
  $env:Path = "$bundledNodeBin;$env:Path"
}

$env:pnpm_config_verify_deps_before_run = "false"

if (Test-Path -LiteralPath $target) {
  Remove-Item -LiteralPath $target -Recurse -Force
}

Copy-Item -LiteralPath $source -Destination $target -Recurse -Force

Push-Location $target
try {
  pnpm install
  pnpm approve-builds --all

  switch ($Command) {
    "install" {
      Write-Host "Installed runtime copy at $target"
    }
    "typecheck" {
      pnpm --filter @factory-flow/api typecheck
      pnpm --filter @factory-flow/admin-web typecheck
    }
    "dev-api" {
      pnpm --filter @factory-flow/api dev
    }
    "dev-admin" {
      pnpm --filter @factory-flow/admin-web dev
    }
    "dev" {
      pnpm dev
    }
  }
}
finally {
  Pop-Location
}
