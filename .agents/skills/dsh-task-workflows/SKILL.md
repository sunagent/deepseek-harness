---
name: dsh-task-workflows
description: Use when starting a coding task to pick the matching workflow — focused coding, bug-fix, frontend, refactor, or task analysis — and follow its step order. Ported from the DeerFlow project_guidance built-in skills.
whenToUse: You are about to start implementing, fixing, refactoring, or analyzing a code task and want the right execution order.
---

# Task Workflows: pick the workflow, then follow its steps

Choose the workflow that matches the task's nature. Each workflow is a small step order, not a rigid ceremony: keep the steps, compress the prose.

## Task analysis first (any workflow)

1. Identify the **smallest files and symbols** needed for the task.
2. Ground yourself before editing: read, grep, glob, or codegraph_search the current implementation and nearby tests.
3. State the smallest change that satisfies the task before making it.

## Coding (focused implementation)

1. Identify the smallest files and symbols needed for the task.
2. Prefer read/grep-hydrated current snippets over broad file replacement.
3. Return compact edits only; avoid prose and large patches.
4. Use `str_replace_editor` `insert` with a stable `insert_line` for additions.
5. Use `str_replace` only with a short exact current snippet (an anchor you actually saw in a read).

## Bug-fix

1. Treat failing test output, traceback, and diagnostics as the spec.
2. Read the current implementation and nearby tests before editing.
3. Make the smallest behavior-preserving fix that satisfies the failing case.
4. Do not rewrite unrelated code or broad functions.
5. Keep the verification step to the exact command or file that should prove the fix; run it after editing.

## Frontend (UI / React / TypeScript / CSS / client-side)

1. Read the component, nearby hooks/state, styles, and the relevant test or story if present.
2. Preserve existing design-system conventions and imports.
3. Prefer small component-local edits over broad rewrites.
4. For additions, insert around stable imports, props, handlers, or render anchors.
5. Keep output compact and include the most relevant typecheck/test command.

## Refactor

1. Identify callers and public API boundaries before editing (use codegraph_search callers/callees when helpful).
2. Preserve behavior unless the task explicitly asks otherwise.
3. Avoid unrelated formatting churn.
4. Update tests only when the public contract changes or coverage needs a focused assertion.

## When the workflow stalls

- If an edit fails to apply, switch to the repair rules: classify the failure (stale anchor, verification, scope, infra) and take the matching action.
- If verification fails, patch the semantic bug shown by the failure, not just the syntax or apply issue.
- Preserve already valid edits; repair only the failing edit unless tests prove otherwise.
