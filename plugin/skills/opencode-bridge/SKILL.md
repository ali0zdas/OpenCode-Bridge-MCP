---
name: opencode-bridge
description: Delegate tasks to OpenCode subagents across 75+ providers using named Workhorse Profiles (@fast, @copilot, @deep), sticky active defaults, smart model resolution, and the interactive OpenCode Workhorse Studio MCP App.
---

# OpenCode Bridge Subagent Skill

Use `opencode-bridge` tools to orchestrate local OpenCode subagents without manual daemon setup or repetitive model selection prompts.

## Quick Workflow
- **Delegate immediately**: Call `opencode_delegate_task(prompt: "...")` — uses the user's sticky active workhorse profile automatically.
- **Target a profile**: Pass `profile: "copilot"` (or `@fast`, `@deep`, etc.) when the user specifies a preset.
- **Fuzzy model name**: Pass `model: "deepseek flash"` — resolves via connected providers, `preferFree`, and `providerPriority`. Only ask the user to pick if the result is `ambiguous`.
- **Manage profiles**: Call `opencode_manage_profiles` (`list`, `get_active`, `set_active`, `upsert`, `delete`, `set_preferences`, `resolve`).
- **Visual Studio**: Call `opencode_open_dashboard` to open the **OpenCode Studio** MCP App side pane.
- **Daemon diagnostics**: Call `opencode_server_control` (`status`, `start`, `restart`, `stop`) only when needed.
- **Session continuity**: Pass `session_id` on follow-up turns.
