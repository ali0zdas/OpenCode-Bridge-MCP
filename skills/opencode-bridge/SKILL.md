---
name: opencode-bridge
description: Delegate tasks to OpenCode subagents across 75+ providers (OpenCode free tier, GitHub Copilot, Ollama, OpenRouter, etc.) using named Workhorse Profiles (@fast, @copilot, @deep), sticky active defaults, smart model resolution, and the interactive OpenCode Workhorse Studio MCP App.
---

# OpenCode Bridge Subagent Skill (v2.0)

The `opencode-bridge` skill connects your host agent (**Google Antigravity**, **Claude Code / Desktop**, or **OpenAI Codex CLI**) to local **OpenCode subagents** with zero manual daemon setup and zero repetitive model-configuration friction.

---

## 1. Workhorse Profiles & Smart Resolution (Zero-Friction Flow)

Instead of asking the user for `provider + model + free/paid + effort` on every turn, `opencode-bridge` uses a 3-tier resolution system backed by `~/.opencode-bridge/profiles.json` (shared across AGY, Claude, and Codex):

1. **Named Workhorse Profiles (`@alias`)**:
   - Examples: `@fast` (`opencode/deepseek-v4.1-flash-free`), `@copilot` (`github-copilot/claude-sonnet-4.5`), `@coder` (`github-copilot/gpt-5.3-codex`, `high`), `@deep` (`opencode/deepseek-v4-pro`, `max`).
   - When the user mentions an alias (e.g., *"run with `@copilot`"*), pass `profile: "copilot"` to `opencode_delegate_task`.
2. **Sticky Active Default**:
   - When the user delegates without specifying a model or profile, **call `opencode_delegate_task` directly** without asking questions — it automatically uses the active default profile.
   - Switch defaults anytime via `opencode_manage_profiles(action: "set_active", name: "copilot")` or from the **OpenCode Studio** side pane.
3. **Smart Fuzzy Resolution**:
   - If the user names a model without a provider (e.g., *"use deepseek flash"*), pass `model: "deepseek flash"`.
   - The bridge filters to **connected providers** and ranks matches by `providerPriority` and `preferFree`.
   - Only ask the user to choose if the tool returns an **ambiguous** candidate list (2–5 concise choices).

---

## 2. Interactive OpenCode Workhorse Studio (MCP App)

On UI-capable hosts (such as **Google Antigravity** and **Claude Desktop**), call `opencode_open_dashboard` (or let the user open **OpenCode Studio** from the side pane `+` menu or left sidebar) to:
- View and switch the **Active Workhorse** in one click
- Create, edit, or delete named `@profile` presets
- Browse live models across connected providers with search + **Free Only** filter
- Reorder `providerPriority` and toggle `preferFree`
- Monitor/restart the OpenCode daemon and resume recent sessions

CLI hosts (Codex CLI, Claude Code) ignore MCP App metadata seamlessly and receive clean Markdown tables and summaries.

---

## 3. MCP Tools Reference

| Tool | Purpose |
| :--- | :--- |
| `opencode_delegate_task` | Dispatch a task using `profile`, sticky active default, `provider/model`, or fuzzy `model` query. Supports `effort`, `session_id`, `directory`. |
| `opencode_manage_profiles` | `list`, `get_active`, `set_active`, `upsert`, `delete`, `set_preferences`, `resolve` for workhorse profiles. |
| `opencode_list_models` | Query available models & reasoning variants (filter by `provider`, `query`, `free_only`, `connected_only`). |
| `opencode_server_control` | Manage the background `opencode serve` daemon (`status`, `start`, `restart`, `stop`). |
| `opencode_open_dashboard` | Open the interactive **OpenCode Studio** MCP App panel (`profiles`, `models`, `preferences`, `sessions`). |

---

## 4. Multi-Turn Session Continuity & Best Practices

1. **Reuse `session_id`**: Capture `session_id` from `opencode_delegate_task` and pass it on follow-up turns to keep workspace context.
2. **Autonomous Daemon**: Never ask the user to manually start `opencode serve`. The bridge handles startup, ephemeral password capture, and health checks automatically.
3. **Git Safety**: Never run `git commit` or `git push` autonomously without explicit user approval.
