## Context

`pi-audit-ask` owns the display boundary and emits `ask-user-question-shown` when the first answerable terminal frame is written. The installed pi-notify already accepts arbitrary semantic hooks. Its effective local configuration currently has four zero-delay Ask tool-start actions and no display-hook actions: a command, BEL, an OSC script and a delivery-helper script. The two scripts read original tool arguments. The public guide currently demonstrates the same early trigger for upstream Ask.

## Goals / Non-Goals

**Goals:** Use the producer's final display signal, preserve current non-BEL destinations, and make the public default usable without external credentials or services.

**Non-Goals:** Change rendering, add heuristics or timers, infer display at the RPC client, alter helper transport contracts, or remove pi-notify's legacy lifecycle support.

## Decisions

1. **Bind the semantic hook directly.** Use `hooks["ask-user-question-shown"]` with `delayMs: 0`. Remove the local Ask tool-start binding rather than keeping it beside the hook. Do not route `rpiv:ask-user:prompt`, the legacy blocked event, or its bridge to human notifications. Delay or generic UI events cannot prove display. Ask's built-in BEL still rings at display, so neither the example nor the migrated binding adds a BEL action.
2. **Share the input contract, not private configuration.** The repo's standalone JSON shows a single OSC action and defines the formatting pattern: read non-empty `notification.values.QUESTION_1` through `QUESTION_4` in order, format one question directly or several as numbered lines, and skip body-dependent actions when there is no text. The existing guide links to the JSON rather than repeating it. Document optional delivery through the existing helpers and the older upstream lifecycle recipe separately. Do not copy populated local actions into public examples.
3. **Move only the user's Ask actions.** Preserve the existing generic command and delivery destinations, expected metadata and per-backend behavior. Change question-aware scripts to use the hook values instead of `event.args`. Keep question strings as data, including over helper stdin where applicable, never as interpolated shell code. Do not change other hooks or the installed extension checkout.
4. **Verify behavior without contacting real destinations.** Use the real pi-notify loader on the public example and on the effective local configuration without executing local actions. For delivery and timing, use isolated Pi/PTY fixtures with local sinks; exercise the published example rather than substituting a separate formatter. Assert no delivery before the first actionable terminal frame and one attempt per configured destination after it. Verify that no-questions and early-end cases remain silent. Check local action equivalence with sanitized metadata or stubs, not private logs.

## Risks / Trade-offs

- **Duplicate or too-early alerts** → Confirm that no effective Ask tool-start or blocked-bridge notification remains and that the local binding does not add a second bell.
- **Dropped delivery or leaked question drafts** → Compare unrelated bindings and surviving destination/action types pre- and post-migration, and verify the payload contains the filtered question text only (plus existing notification metadata where applicable).
- **User config can contain credentials or trusted executable actions** → Keep original and backup owner-only; don't print commands or destinations or stage either file. The public example starts with OSC alone; network helpers require explicit selection and user-owned settings.
- **A passing isolated example does not prove local config is active** → Re-read the effective local binding in the intended workspace and report how to start a fresh Pi session if needed. Do not claim real external delivery was tested.

## Migration Plan

1. Validate the public recipe in an isolated configuration. Inspect the current effective local config (including any trusted project override) and create an owner-only backup before editing.
2. Replace only the active Ask binding and preserve unrelated configuration. Check the effective config again: zero old Ask actions, zero added BEL actions, and the expected surviving destinations on the display hook.
3. If validation fails or the active binding cannot safely be migrated, restore the backup without overwriting concurrent unrelated edits. Rolling back to the old binding restores early alerting.
4. Commit only the verified public files in `example/` to local `master`. Do not stage the local config, its backup, temporary fixtures, or OpenSpec planning artifacts in that commit.
