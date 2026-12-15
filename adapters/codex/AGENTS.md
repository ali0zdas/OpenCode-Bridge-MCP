# OpenCode Bridge MCP — OpenAI Codex CLI Instructions

You have access to the `opencode-bridge` MCP server to delegate parallel or specialized workhorse tasks to local OpenCode subagents across any connected provider (OpenCode native, GitHub Copilot, Ollama, OpenRouter, NVIDIA, etc.).

## Operating Protocol
1. **Use Sticky Active Default First:** If the user asks to run a task via OpenCode without naming a model or profile, invoke `opencode_delegate_task(prompt: ...)` immediately. The bridge automatically uses the active default profile stored in `~/.opencode-bridge/profiles.json`.
2. **Named Workhorse Profiles:** Support `@alias` shorthands (e.g., `profile: "fast"`, `profile: "copilot"`, `profile: "deep"`).
3. **Smart Resolution:** If the user passes a partial model name (e.g., `model: "deepseek flash"`), let the bridge resolve it via connected providers and `providerPriority`. Only ask the user to clarify if the tool returns an ambiguous candidate list.
4. **Profile Management:** Use `opencode_manage_profiles` to list, save (`upsert`), delete, switch defaults (`set_active`), or reorder `provider_priority`.
5. **Session Continuity:** Pass `session_id` across iterative subagent turns to keep full workspace context.
6. **Zero Manual Daemon Setup:** The bridge auto-spawns and supervises `opencode serve`. Use `opencode_server_control` only for diagnostics or restarts.
7. **Git Safety:** Never run `git commit` or `git push` without explicit user permission.
