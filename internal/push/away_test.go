package push

import (
	"context"
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/notify"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// An away period that pauses reminders (away-periods "Quiet while away"): a
// reminder firing inside it reaches neither the devices nor the channels and is
// not delivered later; the day after the period, reminders go out again. The
// day is the user's logical day in their zone.
func TestAwayHoldsReminders(t *testing.T) {
	e := newTestEnv(t)
	ctx := context.Background()
	s := e.service()
	var got []string
	s.SetReminderHook(func(_ context.Context, r DueReminder) { got = append(got, r.ID) })
	// UTC+10: at 2026-11-30 20:00 UTC it is already 1 December there.
	s.SetUserZone(func(context.Context, string) *time.Location { return time.FixedZone("", 10*3600) })
	*e.clock = time.Date(2026, 11, 26, 9, 0, 0, 0, time.UTC)
	e.apply(t, "u1", map[string]map[string]any{
		"task:t1":       {"title": "Call the dentist"},
		"user_prefs:me": {"away": "2026-11-24..2026-11-30 quiet"},
	})
	e.reminder(t, "u1", "r1", "t1", e.clock.UnixMilli()-1)
	if _, err := s.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Fatalf("held reminder handed over: %v", got)
	}
	*e.clock = time.Date(2026, 11, 30, 20, 0, 0, 0, time.UTC)
	_, _ = s.Tick(ctx)
	if len(got) != 0 {
		t.Fatalf("dropped reminder delivered later: %v", got)
	}
	e.reminder(t, "u1", "r2", "t1", e.clock.UnixMilli()-1)
	_, _ = s.Tick(ctx)
	if len(got) != 1 || got[0] != "r2" {
		t.Fatalf("the day after the period: %v", got)
	}
}

// A period that keeps reminders (no " quiet"), and a malformed value, hold nothing.
func TestAwayWithoutQuietDelivers(t *testing.T) {
	for _, v := range []string{"2026-11-24..2026-11-30", "2026-11-24..garbage quiet"} {
		e := newTestEnv(t)
		s := e.service()
		var got []string
		s.SetReminderHook(func(_ context.Context, r DueReminder) { got = append(got, r.ID) })
		*e.clock = time.Date(2026, 11, 26, 9, 0, 0, 0, time.UTC)
		e.apply(t, "u1", map[string]map[string]any{"task:t1": {"title": "x"}, "user_prefs:me": {"away": v}})
		e.reminder(t, "u1", "r1", "t1", e.clock.UnixMilli()-1)
		_, _ = s.Tick(context.Background())
		if len(got) != 1 {
			t.Fatalf("%q: %v", v, got)
		}
	}
}

// Away from one workspace (away-workspaces "Away from one workspace"): with
// Only, Pause reminders holds the reminders of the tasks the period covers, a
// task of the workspace's project and its subtask, and lets the others go out.
func TestAwayFromOneWorkspace(t *testing.T) {
	e := newTestEnv(t)
	ctx := context.Background()
	s := e.service()
	var got []string
	s.SetReminderHook(func(_ context.Context, r DueReminder) { got = append(got, r.ID) })
	work, err := e.sync.CreateWorkspace(ctx, "u1", opsync.WorkspaceInput{Name: new("Work")})
	if err != nil {
		t.Fatal(err)
	}
	*e.clock = time.Date(2026, 11, 26, 9, 0, 0, 0, time.UTC)
	e.apply(t, "u1", map[string]map[string]any{
		"project:clients": {"name": "Clients", "workspace_id": work.ID},
		"task:report":     {"title": "Report", "project_id": "clients"},
		"task:outline":    {"title": "Outline", "parent_id": "report"},
		"task:dentist":    {"title": "Call the dentist"},
		"user_prefs:me":   {"away": "2026-11-24..2026-11-30 quiet w:" + work.ID},
	})
	for id, task := range map[string]string{"r-report": "report", "r-outline": "outline", "r-dentist": "dentist"} {
		e.reminder(t, "u1", id, task, e.clock.UnixMilli()-1)
	}
	if _, err := s.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0] != "r-dentist" {
		t.Fatalf("handed over = %v, want only r-dentist", got)
	}
}

// With Only and a project, a push about another task goes out, one about a
// task of the project is held (away-workspaces "A push about a held task").
func TestNotifyAwayWithOnly(t *testing.T) {
	e := newTestEnv(t)
	ctx := context.Background()
	s := e.service()
	f := newFakePush(t)
	in := f.input("laptop", true)
	in.Notify = PatchOf(Notify{Assigned: true})
	if _, _, err := s.Upsert(ctx, "u1", "", in); err != nil {
		t.Fatal(err)
	}
	day := e.clock.UTC().Format("2006-01-02")
	e.apply(t, "u1", map[string]map[string]any{
		"project:clients": {"name": "Clients"},
		"task:report":     {"title": "Report", "project_id": "clients"},
		"task:dentist":    {"title": "Call the dentist"},
		"user_prefs:me":   {"away": day + ".." + day + " quiet p:clients"},
	})
	s.Assigned(ctx, notify.Assigned{AssigneeID: "u1", ActorName: "Ben", TaskID: "report"})
	settle(s)
	if got := f.taskPayloads(t, 0); len(got) != 0 {
		t.Fatalf("pushed a held task: %+v", got)
	}
	s.Assigned(ctx, notify.Assigned{AssigneeID: "u1", ActorName: "Ben", TaskID: "dentist"})
	settle(s)
	if got := f.taskPayloads(t, 1); len(got) != 1 {
		t.Fatalf("payloads = %+v", got)
	}
}
