#!/usr/bin/env bash
# Multi-host installer for OpenCode Bridge MCP v2 (macOS / Linux)
# Usage:
#   ./install.sh
#   ./install.sh --target agy-plugin
#   ./install.sh --target agy-plugin,claude-code,codex
#   ./install.sh --target all --dry-run

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "[X] Node.js (v18+) is required but was not found in PATH." >&2
  exit 1
fi

exec node "${SCRIPT_DIR}/src/cli-install.js" "$@"
