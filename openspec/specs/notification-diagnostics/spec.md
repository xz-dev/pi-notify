# notification-diagnostics Specification

## Purpose

Let Pi users notice failed notification actions without interrupting chat, then inspect recent failures and locate the exact entries in their configuration.

## Requirements

### Requirement: Quiet failure reporting in the TUI

In interactive mode, pi-notify SHALL show a compact footer count of unviewed, retained action failures. It SHALL NOT automatically open a view, append a chat or session message, send diagnostic text to the model, or write the failure to terminal stdout or stderr. Successful actions SHALL remain silent.

#### Scenario: A hook command fails while the user reads a response
- **GIVEN** the footer shows no notification errors
- **WHEN** a `hook:user-ready` command exits with code 1 and multiline stderr
- **THEN** the footer identifies pi-notify and one error without displaying command output
- **AND** the conversation, current input and terminal streams receive no failure text

#### Scenario: A later action succeeds
- **WHEN** a failed `event:agent_settled` action is followed by a successful action
- **THEN** the later action runs and the failure remains available with no success message

### Requirement: On-demand in-memory history

`/notify-errors` SHALL show the latest 20 action failures at most, newest first, for the current TUI attachment only. Viewing a snapshot SHALL clear the footer count for those records without deleting them. Closing the view SHALL return users to their input. pi-notify SHALL NOT persist these records to disk or session history.

#### Scenario: History reaches its limit
- **WHEN** 21 separate action attempts fail before the user opens `/notify-errors`
- **THEN** the footer counts 20 retained failures and the view lists failures 21 through 2 in that order
- **AND** reopening the view without new failures shows the same records and no pending count

#### Scenario: Another failure arrives during inspection
- **GIVEN** the user is viewing a snapshot of two failures
- **WHEN** a third failure arrives and the user dismisses the view with Escape
- **THEN** the footer indicates one new failure and the next view shows it first

#### Scenario: Reload or shutdown ends the attachment
- **WHEN** an old action reports a failure after cleanup
- **THEN** it produces no output and cannot update the next attachment's footer or history
- **AND** a fresh attachment shows no count and `/notify-errors` reports an empty history without a chat message

### Requirement: Original action location

Each failure diagnostic SHALL identify the effective configuration file, the event or hook, the configured action type and its one-based position in the original `actions` array. The location SHALL refer to the binding selected for that invocation, even after validation, delay or asynchronous completion. pi-notify SHALL NOT add configured commands, argument lists, JavaScript source or environment values to identify an action.

#### Scenario: Two commands share a binding with a rejected entry
- **GIVEN** a trusted project overrides `hooks.user-ready` with a command, an invalid entry, a bell and another command
- **WHEN** only the last command fails, before the first command finishes
- **THEN** the diagnostic identifies the project's `.pi/pi-notify.json`, `hook:user-ready`, `cmd` and `#4`
- **AND** it shows neither command as the action identifier

#### Scenario: The global binding remains effective
- **GIVEN** an untrusted project also defines `events.agent_settled`
- **WHEN** the second action in the global binding fails after a delay
- **THEN** the diagnostic names the global configuration file, `event:agent_settled` and `#2`

### Requirement: Bounded and readable failure details

The view SHALL show the failure time, location and outcome before any captured output. Process failures SHALL distinguish launch errors, exit codes and signals. The view SHALL present nonempty stderr before stdout, keep line order within each stream and mark truncation beyond 4 KiB per stream. It SHALL bound other error text and render diagnostics as inert text.

#### Scenario: An error precedes unrelated warnings
- **WHEN** a command exits with code 1, empty stdout and stderr starting with `Error: Unknown option: --preload` followed by package warnings
- **THEN** the view shows exit code 1 and the option error before the warnings, without an empty stdout section

#### Scenario: A shell writes excessive output
- **WHEN** a shell action emits terminal control sequences and more than 4 KiB on each stream before termination by `SIGTERM`
- **THEN** the view identifies `SIGTERM`, marks both streams as truncated and does not execute terminal controls

### Requirement: Failure isolation across modes

Each failed action attempt SHALL report once, including when a process emits multiple failure events. Reporting SHALL NOT block subsequent actions, alter hook publication or change the `agent_notify` result. Outside the TUI, pi-notify SHALL keep bounded stderr diagnostics and SHALL NOT use the TUI footer or viewer.

#### Scenario: A failed launch emits two events
- **WHEN** a process reports a launch error followed by a nonzero close for the same attempt
- **THEN** the user receives one failure identifying the launch error

#### Scenario: A consumer fails after successful publication
- **WHEN** `agent_notify` publishes its hook successfully and a configured JavaScript action rejects
- **THEN** the tool result remains `Notification hook published` and the failure is reported separately

#### Scenario: Print or JSON mode
- **WHEN** a notification action fails in print or JSON mode
- **THEN** stderr identifies the action and bounded failure details without diagnostic text on stdout or any UI request

#### Scenario: RPC mode
- **WHEN** a notification action fails in RPC mode
- **THEN** the RPC client receives one short error notification with binding, action type and position but no captured output
- **AND** the bounded details remain available on stderr
