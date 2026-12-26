## 1. Identify the failed action

- [x] 1.1 Add a failing example to `test/tui-action-errors.test.ts` with two commands, a rejected entry and a bell. Confirm the current diagnostic cannot identify the failing fourth entry in the trusted project file.
- [x] 1.2 Preserve the source file and original action positions during validation and binding selection. Check `test/config.test.ts` for mixed validity, trusted overrides, untrusted projects, invalid overrides and explicit disables.
- [x] 1.3 Carry each origin through scheduling, action observers and JavaScript helpers. Verify `cmd #4` survives out-of-order completion, a delayed global action reports its original position and a helper failure points to its `js` entry only once.

## 2. Separate failure data from presentation

- [x] 2.1 Keep launch errors, exit codes, signals and captured streams distinguishable. Use fake children to verify one report for error followed by close, silence on success and a separate report for each independent attempt.
- [x] 2.2 Format bounded, inert diagnostics. Verify the `--preload` error precedes the subsequent warnings, empty streams are omitted and nonempty stderr precedes stdout. Check UTF-8 truncation, control characters, long JavaScript errors and absence of configured command or environment markers.

## 3. Route and inspect failures

- [x] 3.1 Replace automatic TUI action error notifications and stderr writes with attachment-local history and footer status. Check event and hook failures produce only a count, no chat, model or session message, and no persistent log. Confirm later actions run even if the footer update fails.
- [x] 3.2 Register `/notify-errors` and display a scrollable snapshot. Verify the empty state, newest-first order, eviction on failure 21, Escape, reopening and a new failure during inspection.
- [x] 3.3 Clear history and status on cleanup. Verify neither a late child callback nor a dismissed old view changes the next attachment.
- [x] 3.4 Check RPC receives a short notification without command output and retains bounded details on stderr. Check print and JSON modes use only stderr for failures. Verify `agent_notify` still returns `Notification hook published` after a consumer fails.

## 4. Investigate the reported option error

- [x] 4.1 Compare the `hook:user-ready` launch paths with isolated substitutes that cannot send notifications. Trace where `--preload` first appears using only redacted evidence. Do not infer the failing action from its order or treat simulated stderr as proof of the cause.
- [x] 4.2 Report the responsible invocation and a control that isolates the cause, or state exactly what evidence is missing if it does not reproduce. Keep any separate fix or changes to installed packages and private configuration subject to explicit approval.

## 5. Verify the complete behavior

- [x] 5.1 Update `README.md` with the footer count, `/notify-errors`, one-based positions, retention, sensitive output warning and non-TUI behavior. Compare the instructions with a fresh isolated Pi TUI session using a harmless failing command and no live backends.
- [x] 5.2 Run `npm test` and `npm run typecheck`. Confirm all checks pass, including existing hook, condition, ordering and stale-callback coverage.
