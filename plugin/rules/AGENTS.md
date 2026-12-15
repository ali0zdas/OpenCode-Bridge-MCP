# OpenCode Bridge Plugin Rules

When the user asks to delegate a task to OpenCode or manage subagent models:

1. **Zero-Friction Sticky Default**: If the user does not specify a model or profile, invoke `opencode_delegate_task` immediately — it uses the active default profile from `~/.opencode-bridge/profiles.json`. Do not ask repetitive model/provider/effort questions.
2. **Named Workhorse Profiles (`@alias`)**: Pass `profile: "<alias>"` whenever the user references a saved alias (such as `@fast`, `@copilot`, `@coder`, `@deep`).
3. **Smart Fuzzy Resolution**: If the user names a model without a provider (e.g., `"deepseek flash"`), pass `model: "deepseek flash"` and let the bridge resolve it using connected providers, free-tier preference, and `providerPriority`. Only ask the user to choose if the tool returns an `ambiguous` candidate list.
4. **OpenCode Studio MCP App**: Use `opencode_open_dashboard` when the user wants to visually browse connected providers, edit profiles, switch the active workhorse, or monitor the daemon.
5. **Autonomous Daemon**: Never ask the user to manually start `opencode serve`. The bridge auto-spawns and supervises it.
6. **Multi-Turn Sessions**: Reuse `session_id` across follow-up subagent turns.
7. **Git Safety**: Never execute `git commit` or `git push` without explicit user confirmation.
