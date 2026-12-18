## Why

Issue #3206. A person with a Personal and a Work workspace wants to be away from Work only, for a holiday:
- **Skipping.** Away's **Only** takes projects and labels one by one. Covering a workspace means ticking every one of its projects, which is slow and easy to get wrong. A project added to the workspace later is not covered, and a task without a project cannot be picked at all.
- **Reminders.** **Pause reminders** holds every reminder and notification of the account, whatever the period covers. Away from Work, the person must choose between losing their personal reminders and keeping the work ones.

## What Changes

- **A workspace in Only.** When the account has more than one workspace, the Away dialog's Combobox lists the workspaces as well as the projects and labels. A workspace covers every repeating task in it: in its projects and sub-projects, and without a project. The rules about other people's work stay: a task assigned to someone else is never covered, and one in a shared project only when that project is chosen.
- **Reminders follow the scope.** With **Only**, **Pause reminders** holds only the reminders and task notifications of the tasks the period covers, repeating or not. **Everything** holds every one, as today.
- **The digest.** A period with **Only** no longer holds the email digest; **Everything** does, as today.
- **The stored period carries its scope.** `user_prefs.away` keeps its form and appends the chosen workspaces, projects and labels after the range, so devices and the server hold the same reminders offline. A value without them still means Everything.
- **API and CLI.**
  - `POST /api/v1/away` takes `workspaces` (ids) beside `projects` and `labels`; a workspace the caller is not in answers 404.
  - `ot away <from> <to> --workspace <name-or-id>` covers that workspace.

Out of scope:
- showing or editing a stored period before it starts (a separate issue);
- "Away until" per workspace: the title still shows the account's period in every workspace;
- leaving the covered tasks out of a digest that is sent;
- covering sub-projects when a project is chosen (unchanged: a project covers its own tasks);
- an assistant or MCP tool for Away.

It advances ROADMAP item `away-workspaces` (a new row, following `away-periods`). No **BREAKING** change: no new op field, no new environment variable. The stored value gains an additive suffix; a device that is not updated reads it as no period (design D3).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `away-periods`: what Only covers, the stored value, what Pause reminders holds, the route's body and the CLI flag.

## Impact

- **Shared rule:** `internal/sync/away.go` and `web/src/lib/away.ts` (the stored value with its scope), with `internal/sync/testdata/away.vectors.json`; `internal/sync/away_plan.go` and `web/src/lib/awayPlan.ts` (workspaces in the scope), with the shared fixture.
- **Web:** the Away dialog's source and labels; `reminderWatcher.ts` and `shellPublish.ts` hold only covered reminders; two new strings in every locale.
- **Server:** `internal/push` (reminder pass and task notifications) and `internal/digest`; `internal/httpapi/away.go`; `internal/sync` exposes the partition of an account.
- **CLI:** `internal/cli/cmd_away.go`.
- **Docs:** `docs/away.md`, `docs/api.md`, the OpenAPI file, `docs/cli.md`; a changelog fragment; the ROADMAP row.

No dependency. The dialog stays lazy, so the first load is unchanged.
