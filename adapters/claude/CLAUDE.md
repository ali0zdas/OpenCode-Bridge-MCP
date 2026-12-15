# OpenCode Bridge MCP — Claude Code Instructions

You have access to the `opencode-bridge` MCP server, which delegates coding, refactoring, debugging, and research tasks to local OpenCode subagents across 75+ providers (including OpenCode native free models, GitHub Copilot, Ollama, OpenRouter, etc.).

## Workhorse Profiles & Frictionless Delegation
- **Active Default:** When the user asks to delegate a task to OpenCode without specifying a model or profile, call `opencode_delegate_task` immediately — it automatically uses the user's sticky active profile (`~/.opencode-bridge/profiles.json`). Do NOT ask redundant model/provider questions.
- **Named Profiles (`@alias`):** If the user mentions an alias (e.g., *"use `@copilot`"*, *"run with `@fast`"*), pass `profile: "copilot"` (or `profile: "fast"`).
- **Fuzzy Model Queries:** If the user names a model without a provider (e.g., *"use deepseek flash"*), pass `model: "deepseek flash"`. The bridge resolves it automatically using the user's connected providers, free-tier preference, and provider priority. Only ask the user to pick if the tool returns an `ambiguous` candidate list.
- **Managing Profiles:** Use `opencode_manage_profiles` (`list`, `set_active`, `upsert`, `delete`, `set_preferences`) whenever the user wants to save a workhorse preset or switch their default.
- **Multi-Turn Continuity:** Reuse `session_id` from previous `opencode_delegate_task` responses for follow-up turns.
- **Autonomous Daemon:** Never tell the user to manually run `opencode serve`. The bridge spawns and manages the daemon automatically.
- **Git Safety:** Never run `git commit` or `git push` without explicit user confirmation.
