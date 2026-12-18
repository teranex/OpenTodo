## Context

- **Away today** (`away-periods`, archived 2026-11-20): the dialog turns a range into skips (`awayPlan.ts`, its Go port `away_plan.go`). The period is stored as one string, `user_prefs.away` = `YYYY-MM-DD..YYYY-MM-DD[ quiet]`, which three readers use:
  - the server's reminder pass and task pushes (`internal/push`: `deliverable`, `sendTask`);
  - the digest (`internal/digest`);
  - the device's reminder watcher and the shells' alarms (`reminderWatcher.ts` `heldAway`, `shellPublish.ts`). The native apps have no Away logic of their own: they get their alarms from `shellPublish`.
- **The scope** (`AwayScope`) is Everything, or projects and labels. A series is covered by its exact project or one of its labels. Other people's work stays out: a series assigned to someone else, and a series of a shared project unless that project is chosen.
- **Workspaces** are decided on read by the partition (`internal/sync/partition.go`, `web/src/lib/workspaces.ts` `Partition`). A project's workspace is its root ancestor's. A task's workspace is its project's, else its parent task's, else its own `workspace_id`, else the default workspace.

## Goals / Non-Goals

**Goals:**
- Cover a whole workspace in one choice, also its sub-projects and its tasks without a project.
- With Only, hold only the reminders and pushes of what the period covers, on the server and on every device, offline included.

**Non-Goals:**
- Showing a stored period before it starts.
- "Away until" per workspace.
- A digest without the covered tasks.
- Sub-projects of a chosen project.

## Decisions

### D1. A workspace is one more kind in the scope

`AwayScope` gains `workspaces`, and `covers` gains one test: the series' workspace, by the partition, is chosen.
- **Other people's work.** The assignee rule and the shared-project rule come first, unchanged. A shared project inside a chosen workspace is still covered only when the project itself is chosen. Away from Work should not move a team's shared chores.
- **The partition.** Both planners take the partition as a function `workspaceOf(task)`.
  - The device builds it from `readWorkspaceState()` and every workspace's projects and tasks (`Partition`, as `workspaceOfTasks` does).
  - The server builds it with `buildPartition`, exported as `(*Service).Partition(ctx, uid)`.
  - Both read `testdata/workspaces_fixture.json` already. The away plan fixture gets a case with two workspaces, so the two planners stay pinned.
- **Rejected: expanding a workspace into its projects when the dialog is set.**
  - A project added later is not covered, and tasks without a project cannot be named.
  - The reminder hold (D3) would need a long list of ids in the stored value.

### D2. The stored value carries the scope

The value stays one string, so last-writer-wins still never mixes two periods (away-periods D3):

```
<from>..<to>[ quiet][ w:<id>]…[ p:<id>]…[ l:<id>]…
```

- **Reading.**
  - The parts are separated by single spaces.
  - After the range, each part is `quiet` or a `w:`, `p:` or `l:` prefix followed by a non-empty id.
  - Anything else makes the whole value malformed: no period, and the value is kept.
  - No `w:`, `p:` or `l:` part means Everything, so every stored value from before this change reads as it did.
- **Writing.** The canonical order is `quiet`, then the workspaces, projects and labels in the order chosen.
- **Pinned.** The Go parser (`ParseAway`) and the TS parser (`parseAway`) are pinned by `away.vectors.json`, extended with scoped values, malformed parts and the old forms.
- **Ids, not names.** Ids are not content, so the value stays readable to the server under end-to-end encryption, as away-periods D3 requires.
- **A device that is not updated** reads a scoped value as malformed: no period. That device shows no "Away until" and delivers its local notifications as before this change.
  - The web app is served by the server it syncs with, and the native apps host its engine, so this lasts only until the device reloads the app.
  - A period covering Everything is stored as before, so an old device reads it exactly as it does today.
- **Rejected: a second field `away_scope`.** Two fields converge independently, so one device's range could end up with another device's scope.
- **Rejected: JSON in the string.** It is longer and harder to read in an export, and the old parser fails on it in the same way.

### D3. What Pause reminders holds

`quiet` with a scope holds what the scope reaches:
- **Reminders and task pushes.** A reminder or push is held when its task is in a chosen workspace (the partition), in a chosen project (its own `project_id`, as for the skips) or has a chosen label.
  - The assignee and shared-project rules of D1 do not apply here. Those rules keep the user's time away from moving other people's work. Reminders and pushes are the user's own. Away from Work, a reminder on a shared Work task should stay quiet too.
- **Pushes without a task** are sent. A routine notice names a task; a notice without one is too rare to need its own rule.
- **Everything** holds every reminder and push, as before.
- **The digest** is held only by Everything.
  - Holding it for Only would silence the user's personal digest. Leaving the covered tasks out of it would be a fourth place the scope is read; it waits for a request.
- **One predicate on each side, `awayHolds(away, task, workspaceOf)`**, used by the reminder pass, `sendTask`, `heldAway` and `shellReminders`. Both sides read a shared vectors file of (value, task, workspace) → held.

### D4. Cost on the server

`deliverable` caches the user's parsed period for one pass, as it caches the quiet flag today.
- **No partition when it isn't needed.** The partition is built only for a user whose period holds today and names a workspace, at most once per pass (the map `away` becomes `map[string]*awayHold`).
- **What it costs.** That user's projects and tasks are read twice per pass while the period lasts. The pass already reads each due reminder's task. Users without a period, or without a workspace in it, pay nothing new.
- **Pushes.** `sendTask` builds the partition only for a push whose user's period holds with a workspace, and only when the push has a task.

### D5. API and CLI

- **API.** `POST /api/v1/away` takes `workspaces: [id]`.
  - Each id must be one of the caller's workspaces (`Workspaces(ctx, uid)`); otherwise it answers 404 `not_found`, "workspace not found".
  - Tokens limited to workspaces stay refused (away-periods D5).
  - The answer's `away` is the stored value, scope included.
- **CLI.** `ot away` uses the global `--workspace` only when it was given on the command line (`g.workspace`, before the environment and the profile are read).
  - It resolves the workspace like every command (`resolveWorkspace`) and sends its id.
  - A profile's workspace already decides where `--project` and `--label` are looked up. If it also narrowed the period, `ot away <from> <to>` would quietly change meaning for everyone with a profile workspace.
  - The global flag takes one workspace. For several, the API or the app.

### D6. The dialog

- **The source.** The Combobox lists the workspaces (`useWorkspaceState().list`) before the projects and labels, with "Workspace" as their secondary text, only when the account has more than one.
- **The labels.** With more than one workspace, the field reads "Workspaces, projects and labels" and its placeholder "Search workspaces, projects and labels". With the scope control's name, these are three new strings, in every locale.
- **The chips.** A chosen workspace shows as a chip with its picture (`WorkspaceMark`, 16 px) before its name, so it never reads as a label of the same name; the list shows the same picture before each workspace.
- **The scope control's name.** Everything / Only now also decides which reminders Pause reminders holds, so its accessible name becomes "Applies to" (was "Repeating tasks"; the visible text is unchanged).
- **Not a new pattern.** The dialog's layout is unchanged: the same field takes more kinds, as the Combobox does elsewhere (people and groups in Share). So no workbench proposal is needed (`docs/design-system.md#proposing-a-design` covers new screens, patterns and layouts).
- **Before/after shots** of the dialog with Only open go in the pull request.

## Data model

- **No new op field.** `user_prefs.away` keeps its kind (string) and its meaning when it has no scope. The scope is an additive suffix of the value. The schema comment in `internal/sync/ops.go` describes it, so the generated schema is regenerated.
- **No migration.** No other entity changes.

## Size

- No dependency, so image size and runtime memory are unchanged.
- **Memory.** On the server, the partition for an away user during a pass is one map per user, dropped after the pass.
- **Bundle.** The dialog stays lazy. `heldAway` is in the reminder watcher's chunk and needs the `Partition` class, which `workspaces.ts` already loads on first load. The first-load budget is unchanged (`make bundle-budget`).

## Interface budget

- No row above a list, no new destination, no shortcut, no new task property, no scroll region.
- The dialog gains no control: the existing Combobox lists one more kind.

## Risks / Trade-offs

- **An old device during a scoped period** delivers the held reminders until it reloads (D2). This is accepted: the next reload fixes it, and Everything is unaffected.
- **A shared project in a chosen workspace** is not skipped unless picked (D1), but its reminders are held (D3). This is deliberate: skipping moves other people's work, while holding a reminder only quiets the user. The guide says so.
- **A task moved into a covered workspace during the period** has its reminders held from then on, but its occurrences are not skipped. That matches away-periods' "a series added after the action is not skipped".
