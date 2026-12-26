## Why

A failed notification can interrupt Pi's chat with several screens of command output and also write the same text to stderr. When two `cmd` actions share a binding such as `hook:user-ready`, the message still does not tell the user which entry failed.

## What Changes

- **BREAKING**: In interactive Pi, replace action failure messages in chat and terminal stderr with a compact footer count. Users who capture TUI stderr must use `/notify-errors` instead.
- Show the latest 20 failures, newest first, in a read-only `/notify-errors` view. Keep them in memory only for the current extension attachment.
- Identify the effective configuration file, event or hook, action type and original one-based position. Show the outcome and bounded diagnostic text without adding the command, arguments or environment.
- Keep stderr diagnostics outside the TUI and send only a short notification to RPC clients. Preserve action order, failure isolation and silent success.
- Investigate the reported `Unknown option: --preload` separately from the display change. Identify the failing invocation before proposing a fix. Do not suppress this error or special-case the accompanying warnings.

## Capabilities

### New Capabilities

- `notification-diagnostics`: Report action failures by Pi mode and let interactive users inspect recent failures and locate their configuration entries.

### Modified Capabilities

## Impact

- `src/config.ts`, `src/types.ts` and `src/actions.ts`: preserve each action's origin through validation, binding selection and asynchronous execution.
- `src/command.ts` and `index.ts`: keep process output bounded, route failures by mode and manage the footer and viewer.
- Update the existing action and configuration tests and the README's failure reporting guidance. No new dependency, configuration key, persistent log or change to the semantic hook protocol is required.
- Configuration and condition warnings remain separate. Changes to installed extensions, private commands and user configuration are outside this proposal.
