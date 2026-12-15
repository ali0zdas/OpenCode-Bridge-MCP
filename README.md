<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="OpenCode Bridge MCP v2.0 — delegate coding tasks from Antigravity, Claude, or Codex to local OpenCode subagents across 75+ providers">
</p>

<p align="center">
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/Protocol-MCP_%2B_MCP_Apps_(SEP--1865)-3B82F6?style=for-the-badge" alt="MCP with MCP Apps SEP-1865"></a>
  <a href="#install"><img src="https://img.shields.io/badge/Hosts-Antigravity_%7C_Claude_%7C_Codex-7C3AED?style=for-the-badge" alt="Supported hosts: Antigravity, Claude, Codex"></a>
  <a href="#subagent-profiles"><img src="https://img.shields.io/badge/Default-@fast_(Free)-16A34A?style=for-the-badge" alt="Default profile: @fast on the free tier"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=for-the-badge" alt="MIT License"></a>
</p>

**OpenCode Bridge MCP** is a local stdio MCP server that lets your host agent delegate coding tasks to [OpenCode](https://github.com/opencode-ai/opencode) subagents. Your host stays in its native environment, the bridge manages a local `opencode serve` daemon, and each task resolves to a saved subagent profile or a model on your connected providers.

---

## How it works

<p align="center">
  <img src="./assets/readme/flow.svg" width="100%" alt="Flow diagram: a host agent sends an MCP tool call over stdio JSON-RPC to opencode-bridge-mcp, which resolves subagent profiles and supervises opencode serve on 127.0.0.1:4096 before returning the response and a reusable session ID">
</p>

- **Zero manual daemon setup.** The bridge checks `127.0.0.1:4096`, starts `opencode serve` if needed, captures its ephemeral local auth token, and reuses the running daemon.
- **Shared subagent profiles across every host.** Profiles live in `~/.opencode-bridge/profiles.json`, shared by Google Antigravity, Claude Code/Desktop, and OpenAI Codex CLI.
- **Multi-turn sessions.** Capture the returned `session_id` and pass it on follow-up calls to retain workspace context instead of starting from scratch.
- **Local by design.** The host talks to the MCP server over stdio; the bridge talks to OpenCode over `127.0.0.1`. It does not proxy or modify your host provider OAuth tokens.

---

## Install

### Prerequisites

- **Node.js 18+**
- **OpenCode CLI** installed (`npm install -g opencode-ai` or OpenCode Desktop) with at least one provider authenticated. OpenCode's free tier works out of the box; GitHub Copilot, Ollama, OpenRouter, and other providers can be connected in OpenCode.

### Quick install

**Windows (PowerShell):**

```powershell
.\install.ps1
# Or choose targets explicitly:
.\install.ps1 -Target agy-plugin,claude-code,codex
# Preview without writing:
.\install.ps1 -Target all -DryRun
```

**macOS / Linux (Bash):**

```bash
./install.sh
# Or choose targets explicitly:
./install.sh --target agy-plugin,claude-code,codex
```

**Direct Node CLI:**

```bash
npm run setup -- --target agy-plugin      # Google Antigravity plugin bundle
npm run setup -- --target agy             # Antigravity standalone MCP + skill + /opencode
npm run setup -- --target claude-code     # Claude Code (~/.claude.json)
npm run setup -- --target claude-desktop  # Claude Desktop
npm run setup -- --target codex           # OpenAI Codex CLI (~/.codex/config.toml)
npm run setup -- --target all             # Auto-detect available hosts
```

Host-specific instructions live in:

- **Antigravity plugin:** [`plugin/`](./plugin)
- **Claude Code:** [`adapters/claude/CLAUDE.md`](./adapters/claude/CLAUDE.md)
- **OpenAI Codex CLI:** [`adapters/codex/AGENTS.md`](./adapters/codex/AGENTS.md)

---

## Subagent profiles

Stop answering *"which provider, model, and effort?"* on every turn. Profiles are stored in `~/.opencode-bridge/profiles.json` (override with `OPENCODE_BRIDGE_CONFIG`) and stay in sync across every host.

Resolution works in three steps:

1. **Named profile** — `@fast`, `@copilot`, `@coder`, `@deep`, etc. Explicitly pass `profile: "copilot"` or `model: "@fast"`.
2. **Sticky active default** — when no model or profile is specified, the active profile is used immediately.
3. **Smart model query** — a fuzzy query such as `"deepseek flash"` filters to **connected providers** and ranks matches by `preferFree` and `providerPriority`, asking only when there is a genuine tie.

Example `~/.opencode-bridge/profiles.json`:

```json
{
  "version": 2,
  "activeProfile": "fast",
  "preferences": {
    "preferFree": true,
    "connectedProvidersOnly": true,
    "providerPriority": [
      "opencode",
      "github-copilot",
      "ollama",
      "openrouter",
      "nvidia",
      "anthropic",
      "openai",
      "google"
    ]
  },
  "profiles": {
    "fast": {
      "provider": "opencode",
      "model": "deepseek-v4.1-flash-free",
      "effort": "default",
      "description": "Free fast subagent"
    },
    "copilot": {
      "provider": "github-copilot",
      "model": "claude-sonnet-4.5",
      "effort": "default",
      "description": "GitHub Pro Copilot subagent"
    }
  }
}
```

Effort accepts `default`, `none`, `low`, `medium`, `high`, `xhigh`, `max`, or `thinking`.

### Usage examples in chat

- **Zero-friction default:** *"Delegate unit test generation for `src/profiles.js` to OpenCode."* → runs immediately on your active default profile.
- **Named profile:** *"Refactor the parser using `@copilot` with high effort."* → passes `profile: "copilot", effort: "high"`.
- **Fuzzy model name:** *"Review this diff with deepseek flash."* → resolves via connected providers, `preferFree`, and `providerPriority`.
- **Visual studio:** *"Open OpenCode Studio."* → opens the interactive side-pane dashboard on MCP App hosts.

---

## OpenCode Subagent Studio

On MCP App hosts such as **Google Antigravity** and **Claude Desktop**, `opencode_open_dashboard` opens a side pane or full-page Studio with:

- one-click switching of the active subagent;
- create, edit, and delete named profiles;
- a live model explorer with search and a **Free Only** filter;
- drag-free ordering of `providerPriority` and a `preferFree` toggle;
- daemon status and controls plus recent session continuation.

Delegated tasks can also render as collapsible inline result cards. CLI hosts such as **Codex CLI** and **Claude Code** ignore MCP App metadata and receive clean Markdown summaries instead.

---

## MCP tools

| Tool | Visibility | Description |
| :--- | :---: | :--- |
| `opencode_delegate_task` | Model + inline result card | Execute a subagent task using a named `profile`, the sticky active default, an explicit `provider/model`, or a fuzzy `model` query. Supports `effort`, `session_id`, `directory`, and `title`. |
| `opencode_manage_profiles` | Model | `list`, `get_active`, `set_active`, `upsert`, `delete`, `set_preferences`, and `resolve` subagent profiles. |
| `opencode_list_models` | Model | Query live OpenCode models and reasoning variants, filtered by `provider`, `query`, `free_only`, or `connected_only`. |
| `opencode_server_control` | Model | Manage the background `opencode serve` daemon (`status`, `start`, `restart`, `stop`). |
| `opencode_open_dashboard` | Model + side pane / sidebar | Open **OpenCode Subagent Studio** (`ui://opencode-bridge/dashboard.html`). |

Internal `opencode_app_*` tools use `visibility: ["app"]` to power the Studio UI without cluttering the model's tool list.

---

## Configuration

| Variable | Purpose |
| :--- | :--- |
| `OPENCODE_BRIDGE_CONFIG` | Use a custom path for `profiles.json`. |
| `OPENCODE_SERVER_URL` + `OPENCODE_PASSWORD` | Connect to an existing OpenCode server instead of spawning one. |
| `OPENCODE_BIN` | Point to a specific OpenCode executable. |

---

## Development

```bash
# Rebuild self-contained MCP App HTML bundles (dist/ui/*.html)
npm run build:ui

# Run offline unit, MCP stdio JSON-RPC, MCP App resource, and plugin manifest tests
npm test

# Run live end-to-end verification against your local OpenCode daemon
npm run test:live
```

The prebuilt bundles in `dist/ui/` are served by the MCP server at runtime.

---

## License

MIT License — see [LICENSE](./LICENSE).
