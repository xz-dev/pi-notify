# Ask notifications with pi-notify

Use [`pi-audit-ask`](https://github.com/xz-dev/pi-audit-ask) to notify **after the final questions and answer controls are visible in the terminal**, not when the tool starts. Ask emits `ask-user-question-shown` once per call after the first answerable frame is written. The Ask card, review progress, and a partially visible questionnaire do not trigger it. If no question survives review, the call ends before display, or an RPC client does not confirm display, no display hook is emitted.

## Install and configure

```bash
pi install git:github.com/xz-dev/pi-notify
pi install git:github.com/xz-dev/pi-audit-ask
```

If you already use the upstream Ask plugin, disable it before enabling `pi-audit-ask` so that only one extension registers `ask_user_question`.

1. Back up your `pi-notify.json` in `$PI_CODING_AGENT_DIR` (normally `~/.pi/agent/`). Check any trusted project `.pi/pi-notify.json` as well.
2. Merge the binding from [`example/pi-notify.json`](./pi-notify.json) into `hooks`. Remove `events["tool_execution_start:ask_user_question"]` and any notification routes from the legacy prompt or blocked bridge. Keep your other bindings and destinations. Don't enable both triggers.
3. Start a fresh Pi session. The sample sends one terminal OSC notification and needs no network backend. Do not add `bel`: Ask already rings after display.

The sample formats `notification.values.QUESTION_1` through `QUESTION_4` in order. One question is shown as text; multiple questions are numbered. These fields contain the final question text and user-facing context from review, not the original draft, options, previews, answers, or private review reasons.

## Optional: deliver through ntfy or Bark

Keep your chosen destinations and migrate body formatting from `event.args` to the display-hook values. Install the [ntfy helper](./pi-notify-ntfy.md) or [Bark helper](./pi-notify-bark.md) as described in its guide. Keep the helper and any credential-bearing config owner-only. Set backend settings in your own environment, and never commit populated endpoints or credentials.

For each remote destination, copy the sample's `js:` action into a separate action. Keep its `questions` and `body` declarations. Replace the final OSC call (including its `if (body)`) with the following JavaScript, encoded as part of the `js:` string in JSON. Use `pi-notify-bark.mjs` instead of `pi-notify-ntfy.mjs` for Bark. Keep the original action if you also want OSC.

```js
if (body) {
  const path = process.getBuiltinModule('node:path');
  const agentDir = process.env.PI_CODING_AGENT_DIR ??
    path.join(process.getBuiltinModule('node:os').homedir(), '.pi', 'agent');
  const helper = path.join(agentDir, 'pi-notify-ntfy.mjs');
  const child = process.getBuiltinModule('node:child_process').spawn('node', [helper, 'question'], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
    env: {
      ...process.env,
      PI_NOTIFY_HOSTNAME: notification.hostname ?? '',
      PI_NOTIFY_CWD: notification.cwd,
      PI_NOTIFY_SESSION_ID: notification.sessionId,
    },
  });
  child.on('error', () => {});
  child.stdin.on('error', () => {});
  child.stdin.end(body);
  child.unref();
}
```

Each helper reads the body from its own stdin and adds session metadata. The question never goes into a shell command. Keep full-privilege `js:` actions in your own configuration or in projects you trust. Terminal clients may display multiline OSC messages differently.

## Legacy upstream Ask: notify at tool start

[`@juicesharp/rpiv-ask-user-question`](https://www.npmjs.com/package/@juicesharp/rpiv-ask-user-question) can use the lifecycle event if it does not emit the display hook:

```json
{
  "events": {
    "tool_execution_start:ask_user_question": {
      "delayMs": 0,
      "actions": ["osc:Pi Question|Question needs your input"]
    }
  }
}
```

This is a separate opt-in. It alerts when the tool starts, not when the question is visible. Do not use it alongside the `pi-audit-ask` display binding.

## Verify without sending a live notification

1. Parse the merged file with `python3 -m json.tool "$agent_dir/pi-notify.json" >/dev/null`, with `agent_dir` set to your Pi agent directory. For the behavior checks, use a fresh isolated Pi session with a temporary config. In that copy, replace the call to `notification.osc` with a local recorder that captures the title and body.
2. Run Ask with a review that retains a question. Verify no alert while review is pending or the question cannot be answered. Verify one OSC attempt when the final question is visible and no repeat on resize or reopen.
3. If all questions are dropped or the call ends before display, verify no alert. Compare the notification body with the final question and check that discarded drafts and options are absent.
4. When testing remote helpers, use a temporary config with a loopback receiver or stub. Check that each selected helper gets the same final question body without contacting a real service.

See the [pi-notify README](../README.md) for the general configuration and action reference.
