## Why

The current Ask example and the active local pi-notify binding notify when `ask_user_question` starts. With `pi-audit-ask`, this can alert during review or even when review leaves no question for the user. The producer already publishes a distinct hook after an answerable terminal frame is written; the example and local binding need to consume it.

## What Changes

- Publish a ready-to-merge, credential-free Ask configuration at `example/pi-notify.json`. Default to one OSC action on `ask-user-question-shown`, without an extra bell or required network backend.
- Update `example/rpiv-ask-user-question.md` in place. Recommend the display hook for `pi-audit-ask`, explain how to preserve optional delivery backends, and label tool-start notifications as a separate legacy option for upstream Ask without the display hook.
- Back up and migrate the active local Ask binding in `~/.pi/agent/pi-notify.json`. Preserve existing non-BEL notification destinations and unrelated bindings. Use only final question text from the display hook for the question body.
- Verify routing, timing, and the content of notifications with isolated sinks. Commit only the public example files to local `master`; do not push or commit personal configuration.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `notification-integration-examples`: Require a reusable display-based Ask example, safe final-question formatting, and an explicit migration from legacy tool-start notifications.

## Impact

Changes `example/pi-notify.json`, `example/rpiv-ask-user-question.md`, and the local pi-notify configuration. No changes to either extension's runtime, hook protocol, legacy event support, delivery helpers, or installed package checkout.
