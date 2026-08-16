---
name: dsh-repair-rules
description: Use when a fix attempt fails — an edit could not be applied, verification failed, or the same repair is looping — to classify the failure and take the matching corrective action instead of repeating the same move. Ported from the DeerFlow evaluation_rules quality gate.
whenToUse: A tool edit errored, verification failed, or you are about to retry a repair that already failed once.
---

# Repair Rules: classify the failure, then act

A failed repair is information, not a reason to repeat the same move. Classify the failure first, then take the one matching action. Do not re-attempt the same edit unchanged.

## Failure classes and the required response

### 1. Edit could not be applied (old_str not found, multiple matches, partial apply)

Symptoms: `str_replace` on `str_replace_editor` errors with `FS_EDIT_NOT_FOUND`, multiple matches, or a partial application.

- **Never repeat the same `old_str`.** The anchor does not match the current file; repeating it will fail identically.
- Re-read the current file (or `view` it) and use the actual current lines.
- Apply a **smaller, exact** edit: prefer a unique short anchor that appears once.
- If the edit is an addition, use `insert` with a stable `insert_line` instead of `str_replace`.

### 2. Verification failed (tests, build, or the requested check did not pass)

- Treat the failing output as the spec: patch the semantic bug shown by the failure, not just syntax.
- Check whether the failure is a missing symbol or compile failure across the change — if so, the fix is **scope-incomplete**: search related files, callers, and callees and update every remaining reference.
- Rerun the exact same verification command after the fix; do not invent a weaker substitute.

### 3. No patch / no structured edit was produced

Symptoms: the agent produced prose or a plan but no file change.

- Regenerate a focused patch with tool-grounded context: read, grep, or codegraph_search the relevant files first.

### 4. Infrastructure failure (Docker, network, disk, environment)

Symptoms: daemon/container errors, timeouts, "no space left on device", missing tooling.

- **Stop model repair.** Retrying the code change will not fix the environment. Report the infra condition and what must be fixed to proceed.

### 5. Missing context (editing without evidence)

Symptoms: an edit or conclusion was produced with no successful read/grep/glob/codegraph_search evidence in the trajectory.

- Gather focused context with codegraph_search/read/grep **before** editing or concluding.
- For a read-only question (no workspace change requested): do not report a conclusion until you have at least one successful project-inspection tool result.

## General rules

- **Preserve valid work.** Keep edits that already succeeded; repair only the failing edit unless tests prove otherwise.
- **Smallest behavior-preserving fix.** Do not rewrite unrelated code or broad functions while repairing.
- **One failure class per attempt.** If multiple failures compound, fix the apply/scope failure first, then re-verify.
- **Old text anchors must come from the current file.** Any `old_str` you did not see in a recent read is a guess; verify it before editing.
