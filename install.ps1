<#
.SYNOPSIS
    Multi-host Windows installer for OpenCode Bridge MCP v2 (Antigravity Plugin, Antigravity Standalone, Claude Code, Claude Desktop, Codex CLI).
.EXAMPLE
    .\install.ps1
    .\install.ps1 -Target agy-plugin
    .\install.ps1 -Target agy-plugin,claude-code,codex
    .\install.ps1 -Target all -DryRun
#>

[CmdletBinding()]
param(
    [string]$Target = "all",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
if (-not $RepoRoot) {
    $RepoRoot = (Get-Location).Path
}

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    Write-Host "[X] Node.js (v18+) is required but was not found in PATH." -ForegroundColor Red
    exit 1
}

$InstallerScript = Join-Path $RepoRoot "src\cli-install.js"
$CliArgs = @($InstallerScript, "--target", $Target)
if ($DryRun) {
    $CliArgs += "--dry-run"
}

& node @CliArgs
exit $LASTEXITCODE
