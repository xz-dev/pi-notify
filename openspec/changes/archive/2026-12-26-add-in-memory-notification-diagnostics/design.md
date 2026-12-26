## Context

`src/command.ts` already captures at most 4 KiB per stream. It combines the exit outcome and both streams into one error. `index.ts` sends the same diagnostic to `runtime.warn` and `ctx.ui.notify`. In Pi's TUI the first writes to stderr and the second adds a chat item. Redirecting stderr alone cannot keep chat clear.

`src/config.ts` discards invalid entries before execution. A trusted project can replace a global binding as a unit. By the time `src/actions.ts` reports a failure, the action type alone cannot identify the original entry. See [the acceptance scenarios](specs/notification-diagnostics/spec.md).

## Goals / Non-Goals

**Goals:** Keep the link to the selected action until its last callback. Separate capture from presentation so a TUI user can inspect the same failure that a headless user gets on stderr.

**Non-Goals:** Do not intercept process streams globally, change command execution, redirect configuration or condition warnings, retry delivery or create a general log service. Do not change the user's installed helpers or extension packages.

## Decisions

### Preserve the source when validating actions

Keep the file path with the parsed binding. Record each accepted action's one-based position while traversing the original array. Select this metadata with the binding under the existing trust, override, invalid-binding fallback and explicit-disable rules. Carry it alongside the action snapshot through `delayMs`.

Bind the origin to each execution observer, including BEL or OSC helpers invoked by a `js` action. The configured entry remains `js #N` even if the failed operation is an OSC helper. Preserve the existing one-report guard. Do not match by action text, count only valid actions, or reread the file after a child exits. Identical commands, filtered entries and edits during execution would all make those approaches ambiguous.

### Keep data separate until display

Retain the failure time, binding, origin, action type and outcome. Carry the exit code or signal and the captured streams separately from launch or JavaScript error text. Reuse the existing UTF-8 capture limit and truncation marker. Bound non-process error text to 4 KiB as well. Store plain diagnostic values, not raw errors, launch options, callbacks or Pi contexts.

Render the outcome first, then nonempty stderr and stdout. Preserve line order and strip terminal controls from untrusted text, including non-process errors. Do not infer a root cause by parsing `Error:` or dropping `Warning:` lines. The first line in the reported `--preload` example remains readable without rules for particular tools.

### Route action failures by Pi mode

Use the existing `onActionFailure` boundary after its generation check. `ctx.hasUI` alone does not distinguish RPC from the TUI.

- **TUI:** Record the failure and update only pi-notify's `ctx.ui.setStatus` entry. Neither the ordinary warning path nor `ctx.ui.notify` should receive this failure, even if a footer update fails.
- **RPC:** Send a short error notification identifying the binding and action. Keep the detailed diagnostic on stderr, not in the protocol notification.
- **Print and JSON:** Use stderr only. Keep stdout available for Pi's output.

Keep reporting independent of the action result. A display failure must not prevent the next action, cause another notification or escape into the hook producer.

### Keep history local to the attachment

Use a bounded list in the existing attachment state. Append in failure arrival order, evict the oldest record beyond 20 and present the list in reverse order. Independent attempts remain separate even if the text matches. A shared cache or file would expose failures to other sessions.

Register `/notify-errors` as a Pi command. In the TUI, use a read-only, scrollable `ctx.ui.custom` view with an empty state and Escape to dismiss. Take a snapshot when the view opens. The footer counts unviewed records still in the list, not lifetime failures. Acknowledge only the snapshot shown, not failures that arrive while the view is open. Keep viewed records available until eviction or cleanup. This avoids a permanent error indicator without a separate clear command.

On cleanup, clear the list and footer. Reuse the generation guard for late process callbacks and viewer completion so neither can modify a new attachment.

## Risks / Trade-offs

- **Output can contain secrets.** Do not copy the configured command, argv, source code or environment into diagnostics. Child output itself can echo secrets. Limit its size, keep it out of chat and document this boundary.
- **A custom footer can hide extension status.** Keep `/notify-errors` available independently. Do not fall back to chat or stderr in the TUI.
- **Records expire.** Only the latest 20 survive, and none survive reload. Document the change for users who previously captured TUI stderr.

## Migration Plan

No configuration migration is needed. Update the README and replace the previous TUI assertions that require both a toast and stderr. Verify the mode split with isolated actions before release. Reverting the reporting change restores the previous behavior without converting stored data.

## Open Questions

Which invocation rejected `--preload`, and where was the option introduced? The original message identifies only `hook:user-ready` and `cmd`. Neither the action number in the examples nor the adjacent package warnings establish the cause. Compare the failing invocation with an isolated control and report the responsible layer or the missing evidence. The diagnostics design does not depend on that result.
