## 1. Shared rule

- [x] 1.1 The stored value with its scope (D2): `ParseAway`, `Away.String` and an `AwayScope` on `Away` in `internal/sync/away.go`; `parseAway` and `formatAway` in `web/src/lib/away.ts`; scoped, malformed and old values in `internal/sync/testdata/away.vectors.json`; the schema comment of `user_prefs.away` in `internal/sync/ops.go`, regenerated. Verify: `go test ./internal/sync -run 'Away|TestGeneratedOpSchema'` (with `UPDATE_OP_SCHEMA=1` for the schema) and `npx vitest run src/lib/away.test.ts` in `web/`
- [x] 1.2 Workspaces in the skip scope (D1): `workspaces` and a `workspaceOf` function in `AwayScope.covers` (`internal/sync/away_plan.go`) and `covers` (`web/src/lib/awayPlan.ts`); a two-workspace case in `internal/sync/testdata/away_plan.fixture.json` covering "A whole workspace" and "A shared project in a chosen workspace". Verify: `go test ./internal/sync -run Away` and `npx vitest run src/lib/awayPlan` in `web/`
- [x] 1.3 What Pause reminders holds (D3): `AwayHolds` in Go and `awayHolds` in TS, with a shared vectors file of (value, task, workspace) → held, listed in `docs/contracts.md`. Verify: `go test ./internal/sync -run AwayHolds` and `npx vitest run src/lib/away.test.ts`

## 2. Web

- [x] 2.1 The device holds only covered reminders (D3): `heldAway` and `dueReminders` in `web/src/lib/reminderWatcher.ts` and `shellReminders` in `web/src/lib/shellPublish.ts` take the task and the partition. Verify: `npx vitest run src/lib/reminderWatcher src/lib/shellPublish` with "Away from one workspace" and "Offline device away from one workspace"
- [x] 2.2 The dialog (D6): workspaces in the Combobox source when there are two or more, their chips with the workspace's picture, the scope control named "Applies to", the three new strings in every locale, `planAwayLocal` and `setAway` passing the workspaces and the partition, the story updated. Verify: `npx vitest run src/app/away`, `make i18n-check`, `make ui-check`, `make bundle-budget`
- [x] 2.3 Look at the dialog with Only open, one and two workspaces, at 1280 and 390 px, light and dark (`make preview`, `make shots`), with an independent review (`ui-reviewer`). Verify: the before/after shots are kept for the pull request

## 3. Server

- [x] 3.1 `(*Service).Partition(ctx, uid)` in `internal/sync/reach.go` over `buildPartition`. Verify: `go test ./internal/sync`
- [x] 3.2 The reminder pass and task pushes hold only covered reminders (D3, D4): `deliverable` and `sendTask` in `internal/push`, the partition built only for a held period naming a workspace. Verify: `go test ./internal/push` with a Work and a Personal reminder in a period covering Work, a push about each, and a pass where no user is away reading no partition
- [x] 3.3 The digest is held only by Everything (D3). Verify: `go test ./internal/digest` with "The digest with Only"
- [x] 3.4 `workspaces` in `POST /api/v1/away` (D5): validation against the caller's workspaces (404), the scope passed to `PlanAway`, the stored value with its scope; `docs/api.md`, the OpenAPI file, the v1 surface. Verify: `go test ./internal/httpapi -run Away` with "Someone else's workspace" and "A workspace through the API"
- [x] 3.5 `ot away --workspace` (D5): only the command-line flag narrows the period. Verify: `go test ./internal/cli -run Away` with "A workspace from a script" and "A profile's workspace"

## 4. Docs and checks

- [x] 4.1 `docs/away.md` (a workspace in Only; what Pause reminders holds with Only; the digest), `docs/cli.md`, `changelog.d/Changed/away-workspaces.md`, the row `away-workspaces` in `ROADMAP.md` with #3206. Verify: `make docs`, `make docs-check`, `make openspec-validate`
- [x] 4.2 Everything together. Verify: `make check`, `go test ./...`, `cd web && npm test && npm run build`
