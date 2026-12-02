## 1. Publish the recommended Ask recipe

- [x] 1.1 Add `example/pi-notify.json` with a single OSC action on `ask-user-question-shown`. Load it with pi-notify's config loader and use canned hook inputs to verify single-question and multi-question formatting, ordering, and silence for an empty payload. Check that the configuration has no early binding, extra BEL, or private destination.
- [x] 1.2 Update `example/rpiv-ask-user-question.md` to link the new JSON and cover installation, replacing the old binding, optional ntfy/Bark delivery, independent legacy upstream use, and isolated verification. Check links, helper invocation examples, and the absence of private values.
- [x] 1.3 Exercise the public recipe with isolated Pi/PTY and local sinks using the producer's terminal fixture where possible. Verify the first answerable question frame precedes the notification, preparation and partial frames are silent, redraw/reopen does not repeat it, and no retained questions or an answer before display yields no notification. Use a filtered batch with added display context to verify the delivered question text. Do not execute live notification actions.

## 2. Migrate the active local configuration

- [x] 2.1 Recheck the effective Ask bindings and non-BEL destinations without printing commands, then make an owner-only backup of `~/.pi/agent/pi-notify.json`. Verify the backup and confirm that no trusted project binding or blocked bridge will still route an early Ask alert after migration.
- [x] 2.2 Move the active local Ask actions to `ask-user-question-shown`, drop the redundant BEL, and replace `event.args` usage with ordered final question values in the OSC and delivery-helper actions. Verify with the installed loader and isolated stubs: no early Ask action, no added BEL, same expected non-BEL destinations and unrelated bindings, and no draft questions in delivered text. Report backup location and any need to start a fresh Pi session.

## 3. Verify and commit the public example

- [x] 3.1 On local `master`, review the diff for private data and stage only `example/pi-notify.json` and `example/rpiv-ask-user-question.md`. Commit them, confirm the commit contains only those paths, and report its hash. Do not push or include local configuration, backup, OpenSpec artifacts, or temporary fixtures.
