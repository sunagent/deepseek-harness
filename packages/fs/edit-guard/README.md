# @deepseek-ai/dsh-edit-guard

Read-before-edit guard: refuses `str_replace_editor` `str_replace`/`insert`
edits on files the session has not read first, cutting stale-edit loops where
the model repeatedly retries an `old_str` that no longer matches. Ported from
the DeerFlow IDE `read_id` evidence gate.

## Behavior

- Tracks successful reads per session from the `tools/result` stream: the
  tool-fs `read` tool and the editor's own `view` command both count as
  evidence; failed reads never do.
- Before `str_replace`/`insert` on an absolute path, the guard checks the
  session's read set; unread files are denied with an actionable message
  ("call read ... before editing").
- `view`, `create`, agent-less executions, and other tools pass through.
- Disable with `enabled: false` in the plugin row.

## Model Experience

The denial message is a normal tool error, so the model sees the reason and
the corrective action (read the file first) in the result it already handles.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

- Read evidence is in-memory per process; a restart clears it (sessions then
  need one fresh read before editing, which is the intended gate anyway).
- The check is path-equality based; `view_range`/partial reads count the same
  as full reads.
