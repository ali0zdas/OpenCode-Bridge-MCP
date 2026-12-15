---
name: opencode
description: Delegate coding tasks, refactorings, or sub-tasks to an OpenCode subagent using saved Workhorse Profiles (@fast, @copilot, @deep), sticky active defaults, or smart fuzzy model resolution.
---

# /opencode — OpenCode Subagent Delegation (v2.0)

Execute this workflow whenever the user invokes `/opencode` or asks to delegate a task to an OpenCode subagent.

## 1. Parse Target & Task
1. **Task**: Extract the objective, target file paths, acceptance criteria, and constraints.
2. **Target Workhorse** (all optional):
   - **Profile alias**: `@fast`, `@copilot`, `@coder`, `@deep`, etc. → pass `profile: "<alias>"`.
   - **Explicit or shorthand**: `provider/model` or fuzzy model name (e.g., `deepseek flash`) → pass `model` (and optional `provider`).
   - **Effort override**: `low`, `medium`, `high`, `xhigh`, `max`, `thinking`, `default` → pass `effort`.
   - **Multi-turn**: existing `session_id` if continuing a prior subagent run.
   - **None specified**: do **NOT** ask repetitive questions — dispatch immediately using the user's **sticky active default profile**.

## 2. Dispatch via `opencode_delegate_task`
Call `opencode_delegate_task` with the parsed parameters.
- If the tool returns an **ambiguous** candidate list (multiple equal-priority providers matched a fuzzy query), present those 2–5 options concisely and ask the user which one to run (optionally offering to save it as a `@profile`).
- Otherwise, review the subagent's output, inspect modified files, run verification tests if appropriate, and report a concise summary.

## 3. Profile & Studio Shortcuts
- If the user says *"switch default to `@copilot`"* or *"save profile ..."*, call `opencode_manage_profiles`.
- If the user wants a visual picker or dashboard, call `opencode_open_dashboard`.

## 4. Git Safety
Never run `git commit` or `git push` without explicit user permission.
