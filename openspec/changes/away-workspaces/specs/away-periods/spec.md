## MODIFIED Requirements

### Requirement: Set an away period
The user SHALL be able to set an away period from Today's menu and the command palette. The period SHALL have a start and an end day, inclusive, in the past, the present or the future, at most 90 days long, and SHALL cover either every repeating task of the user's own (**Everything**) or only those in chosen workspaces, in chosen projects or with chosen labels (**Only**). The dialog SHALL list the user's workspaces among the choices only when the account has more than one. A chosen workspace SHALL cover every series the workspace partition (OpenSpec `workspaces`) places in it: those in its projects and their sub-projects, and those without a project. A series assigned to someone else SHALL never be covered, and a series of a shared project only when its project is chosen, also when its workspace is chosen. Before anything is written the dialog SHALL show how many occurrences of how many repeating tasks it will skip. Setting it SHALL store the period in the user's preferences (`user_prefs.away`, one value holding the range, whether reminders are paused and, for Only, the chosen workspaces, projects and labels) and SHALL apply the skips of "Skipping inside the period" in the same batch, offered with one Undo. It SHALL work offline; the stored period converges by last-writer-wins as one value, so two devices never mix one period's start, end or scope with another's. One period SHALL be stored at a time; setting a new one replaces it. A stored value without a scope SHALL read as Everything.

#### Scenario: A week's holiday
- **WHEN** the user sets Away from 24 to 30 November covering everything, with a daily habit "Stretch" and a weekly "Take out the bins" on Thursdays
- **THEN** Stretch's occurrences of 24 to 30 November and the bins of the 27th are skipped in one batch, and Undo restores them

#### Scenario: Only some projects
- **WHEN** the user chooses Only and the project Work, while "Water the plants" repeats in the project Home
- **THEN** Work's repeating tasks are skipped in the range and "Water the plants" keeps its occurrences

#### Scenario: A whole workspace
- **WHEN** the user chooses Only and the workspace Work, which holds the project Clients with its sub-project Acme and a repeating "Timesheet" without a project, while "Stretch" repeats in the workspace Personal
- **THEN** the repeating tasks of Clients, of Acme and "Timesheet" are skipped in the range, and "Stretch" keeps its occurrences

#### Scenario: One workspace
- **WHEN** the account has only its default workspace and the user chooses Only
- **THEN** the choices list projects and labels, and no workspace

#### Scenario: A teammate's work
- **WHEN** Bob sets Away covering everything while Alice's daily "Standup" is assigned to her in their shared project Team, and an unassigned daily "Review" is in Team
- **THEN** neither Standup nor Review moves; choosing Only and the project Team moves Review and never Standup

#### Scenario: A shared project in a chosen workspace
- **WHEN** Bob chooses Only and his workspace Work, which holds the shared project Team with an unassigned daily "Review"
- **THEN** Review keeps its occurrences; choosing the project Team as well moves it

#### Scenario: Offline
- **WHEN** the device is offline and the user sets an away period
- **THEN** the skips and the period apply at once on the device and reach the other devices on the next sync

### Requirement: While away
While the user's logical today (OpenSpec `date-time-preferences`), in the user's own zone, the same for reminders, the digest and the API, is within the stored period, Today's title SHALL read "Away until <day>", and Today's menu SHALL offer **End now**, which clears the stored period and leaves the skips in place. When the period pauses reminders (the default), the reminders it holds SHALL NOT be delivered for the user by the server on any channel or by any OpenTodo device as a local notification, and the pushes about a task it holds (OpenSpec `reminders` "Assignment and status pushes", mentions, unblocked tasks, task pages and routine notices) SHALL NOT be sent; a calendar app that syncs the tasks over CalDAV keeps its own alarms, which the guide tells the user to turn off there; reminders held this way SHALL be dropped, not delivered later. A period covering Everything SHALL hold every reminder and push, and no email digest SHALL be sent. A period covering Only SHALL hold the reminders and pushes of the tasks in a chosen workspace, in a chosen project or with a chosen label, repeating or not, whoever the task is assigned to, and of nothing else; a push without a task SHALL be sent; the email digest SHALL be sent as usual. The server and every device SHALL decide this from the stored value and their own rows, so a device holds the same reminders offline. From the day after the period, reminders and the digest SHALL resume. A malformed stored value SHALL read as no period and SHALL be kept.

#### Scenario: Away until Friday
- **WHEN** today is Wednesday and the period ends on Friday
- **THEN** Today's title reads "Away until Friday"

#### Scenario: Quiet while away
- **WHEN** a non-repeating task has a reminder on Thursday inside a period that covers everything and pauses reminders
- **THEN** no notification arrives on any device or channel, and the reminder is still listed on the task

#### Scenario: Away from one workspace
- **WHEN** the period covers Only the workspace Work and pauses reminders, a non-repeating task "Send invoice" in Work has a reminder on Thursday, and "Call mum" in Personal has one too
- **THEN** no notification arrives for "Send invoice", and "Call mum" notifies as usual on every device and channel

#### Scenario: Offline device away from one workspace
- **WHEN** the phone is offline on Thursday during a period covering Only the workspace Work that pauses reminders
- **THEN** its local notifications hold the reminders of Work's tasks and show those of Personal

#### Scenario: A push about a held task
- **WHEN** the period covers Only the workspace Work and pauses reminders, and a colleague assigns the user a task in Work
- **THEN** no assignment push is sent; an assignment in Personal is pushed as usual

#### Scenario: The digest with Only
- **WHEN** the period covers Only the workspace Work and pauses reminders, on the day the weekly digest is due
- **THEN** the digest is sent

#### Scenario: Ending early
- **WHEN** the user chooses End now on Wednesday
- **THEN** the period is cleared on every device after sync, reminders resume, and the occurrences already skipped stay skipped

### Requirement: Away through the API and CLI
`POST /api/v1/away` with `{from, to, workspaces?, projects?, labels?, pauseReminders?}` SHALL store the period and apply the skips of "Skipping inside the period" through the op log, as the app does, and answer the stored period and the number of skipped occurrences. Without `workspaces`, `projects` and `labels` the period SHALL cover Everything. `DELETE /api/v1/away` SHALL clear the period and answer 204. Both SHALL require a signed-in session or a token allowed to write tasks and SHALL refuse read and agent tokens. The changes SHALL be written in strict batches of at most 1,000 operations, the stored period in the last, so a period that fails part-way stores no period and sending it again finishes it. Planning SHALL read each series' own records only, and a period that would make more than 20,000 changes SHALL answer 400 `too_large` before anything is written. Both routes SHALL be refused on a demo. A malformed date, `from` after `to` or a range over 90 days SHALL answer 400 `invalid_input` naming the field; a workspace the caller is not in, or a project or label the caller cannot see, SHALL answer 404. `ot away <from> <to>` and `ot away --end` SHALL do the same from the CLI; `--workspace <name-or-id>` given on the command line SHALL cover that workspace, while the workspace chosen by `OPENTODO_WORKSPACE` or the profile SHALL only place the `--project` and `--label` references, as for every command, and SHALL NOT narrow the period.

#### Scenario: Anonymous request
- **WHEN** a request without credentials posts to `/api/v1/away`
- **THEN** the response is a 401 `unauthorized` error and nothing is written

#### Scenario: Read token refused
- **WHEN** a read token posts to `/api/v1/away`
- **THEN** the request is refused and nothing is written

#### Scenario: Invalid range
- **WHEN** the body has `from` 2026-11-30 and `to` 2026-11-24
- **THEN** the response is a 400 `invalid_input` error naming `from`

#### Scenario: Someone else's workspace
- **WHEN** the body names in `workspaces` an id of a workspace the caller is not a member of
- **THEN** the response is a 404 `not_found` error and nothing is written

#### Scenario: A workspace through the API
- **WHEN** a full token posts `workspaces` with the id of the caller's workspace Work and `pauseReminders` true
- **THEN** Work's repeating tasks are skipped, the stored period names Work, and only Work's reminders are held while it lasts

#### Scenario: Three daily habits for 90 days
- **WHEN** a full token posts a 90-day period while the account has three daily habits
- **THEN** all 270 occurrences are skipped, over several batches, and the period is stored

#### Scenario: From a script
- **WHEN** `ot away 2026-11-24 2026-11-30` runs with a full token
- **THEN** the period is stored, the covered occurrences are skipped, and every device shows "Away until" after sync

#### Scenario: A workspace from a script
- **WHEN** `ot away 2026-12-21 2027-01-03 --workspace Work` runs with a full token
- **THEN** the period covers Only the workspace Work

#### Scenario: A profile's workspace
- **WHEN** the profile's workspace is Personal and `ot away 2026-12-21 2027-01-03` runs without `--workspace`
- **THEN** the period covers Everything, as before
