## ADDED Requirements

### Requirement: The recommended Ask example notifies only after questions are answerable

The repository SHALL provide `example/pi-notify.json` as a ready-to-merge configuration for `pi-audit-ask` and explain it in the existing `example/rpiv-ask-user-question.md` guide. The recommended binding SHALL use `hooks["ask-user-question-shown"]` with zero additional delay and one OSC action by default. It SHALL include no tool-start binding, separate bell, private destination, or required network helper. It SHALL format the non-empty `QUESTION_1` through `QUESTION_4` values in order, using plain text for one question and numbered lines for multiple questions. It SHALL NOT read original tool arguments or include dropped questions, options, previews, answers, or private review reasons.

#### Scenario: Audit or UI preparation is still in progress
- **WHEN** an Ask call starts, its card or questionnaire shell appears, or only part of the question and its controls fits on screen before an answerable frame is written
- **THEN** the recommended configuration attempts no notification; after the first answerable frame is written, it attempts one notification and does not repeat it on redraw or reopen.

#### Scenario: No answerable terminal questionnaire is shown
- **WHEN** the audit removes every question, the call ends before display, an external listener answers it before display, or the client does not confirm terminal display
- **THEN** the recommended configuration does not send an Ask notification.

#### Scenario: The audit changes a batch before display
- **WHEN** the finally displayed batch contains rewritten context and omits a draft question
- **THEN** the notification presents only the final question text and displayed context in order, without the dropped draft or non-question fields.

### Requirement: The Ask guide provides a safe migration from the legacy binding

The Ask guide SHALL distinguish the display hook from the tool-start event supported by older upstream Ask producers. It SHALL instruct users to replace, not combine, the two Ask bindings; retain unrelated configuration and chosen destinations; omit the duplicate bell; and use final hook values for optional backends. It SHALL show how to verify the migration without sending to a live service.

#### Scenario: A user already sends Ask alerts to other destinations
- **WHEN** the user follows the migration with existing non-BEL Ask actions and unrelated pi-notify bindings
- **THEN** those destinations and unrelated bindings are preserved, only the display hook drives Ask notifications, and the body for each question-aware action is based on the displayed final questions.

#### Scenario: A producer does not emit the display hook
- **WHEN** a user runs an upstream Ask version that only provides the tool-start event
- **THEN** the guide identifies the legacy binding as a separate opt-in that alerts before display and does not present it as a fallback to enable together with the display hook.
