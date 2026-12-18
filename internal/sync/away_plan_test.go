package sync

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
)

type awayFixture struct {
	Cases []struct {
		Name, Today, From, To string
		Series                struct {
			Rule, Due string
			Habit     bool
		}
		Records     []struct{ Date, State string }
		Skipped     []string
		Due         string
		Occurrences int
	}
}

func TestAwayPlanFixture(t *testing.T) {
	raw, err := os.ReadFile("testdata/away_plan.fixture.json")
	if err != nil {
		t.Fatal(err)
	}
	var f awayFixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	const id = "s1"
	for _, c := range f.Cases {
		series := Entity{"id": JSONOf(id), "title": JSONOf("x"), "recurrence": JSONOf(c.Series.Rule), "due": JSONOf(map[string]string{"date": c.Series.Due}),
			"completed_at": json.RawMessage("null"), "habit": JSONOf(c.Series.Habit), "labels": json.RawMessage("[]")}
		tasks := []Entity{series}
		for _, r := range c.Records {
			rec := Entity{"id": JSONOf(OccurrenceID(id, r.Date)), "series_id": JSONOf(id), "occurrence_date": JSONOf(r.Date),
				"due": JSONOf(map[string]string{"date": r.Date}), "completed_at": JSONOf(1), "skipped": JSONOf(r.State == "skipped")}
			tasks = append(tasks, rec)
		}
		plan, err := PlanAway(tasks, AwayScope{All: true}, c.From, c.To, func(Entity) bool { return true }, 5, c.Today, 0)
		if err != nil {
			t.Fatalf("%s: %v", c.Name, err)
		}
		due := c.Series.Due
		var skipped []string
		for _, w := range plan.Writes {
			if w.ID == id {
				if d := decodeRecurringDue(w.Fields["due"]); d != nil {
					due = d.Date
				}
				continue
			}
			if string(w.Fields["skipped"]) == "true" {
				skipped = append(skipped, StringOf(w.Fields["occurrence_date"]))
			}
		}
		slices.Sort(skipped)
		if !slices.Equal(skipped, c.Skipped) && !(len(skipped) == 0 && len(c.Skipped) == 0) {
			t.Errorf("%s: skipped %v, want %v", c.Name, skipped, c.Skipped)
		}
		if due != c.Due || plan.Occurrences != c.Occurrences {
			t.Errorf("%s: due %s (%d occurrences), want %s (%d)", c.Name, due, plan.Occurrences, c.Due, c.Occurrences)
		}
	}
}

// The scope cases (away-workspaces D1, D3): which series the skips reach and
// which tasks Pause reminders holds, shared with web/src/lib/awayPlan.ts.
type awayScopeFixture struct {
	Scope struct {
		Me, Default string
		Workspaces  []string
		Projects    []struct {
			ID          string `json:"id"`
			WorkspaceID string `json:"workspace_id"`
			ParentID    string `json:"parent_id"`
			Shared      bool
		}
		Tasks []struct {
			ID          string   `json:"id"`
			ProjectID   string   `json:"project_id"`
			WorkspaceID string   `json:"workspace_id"`
			ParentID    string   `json:"parent_id"`
			AssigneeID  string   `json:"assignee_id"`
			Labels      []string `json:"labels"`
		}
		Cases []struct {
			Name  string
			Scope struct {
				All                          bool
				Workspaces, Projects, Labels []string
			}
			Covered []string
			InScope []string `json:"inScope"`
		}
	}
}

func TestAwayScopeFixture(t *testing.T) {
	raw, err := os.ReadFile("testdata/away_plan.fixture.json")
	if err != nil {
		t.Fatal(err)
	}
	var f awayScopeFixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	fx := f.Scope
	part := &Partition{Default: fx.Default, Known: map[string]bool{}, Projects: map[string]PartitionProject{}, Tasks: map[string]PartitionTask{}}
	for _, w := range fx.Workspaces {
		part.Known[w] = true
	}
	shared := map[string]bool{}
	for _, p := range fx.Projects {
		part.Projects[p.ID] = PartitionProject{WorkspaceID: p.WorkspaceID, ParentID: p.ParentID}
		shared[p.ID] = p.Shared
	}
	var rows []Entity
	for _, tk := range fx.Tasks {
		part.Tasks[tk.ID] = PartitionTask{WorkspaceID: tk.WorkspaceID, ProjectID: tk.ProjectID, ParentID: tk.ParentID}
		labels := tk.Labels
		if labels == nil {
			labels = []string{}
		}
		rows = append(rows, Entity{"id": JSONOf(tk.ID), "project_id": JSONOf(tk.ProjectID), "workspace_id": JSONOf(tk.WorkspaceID),
			"parent_id": JSONOf(tk.ParentID), "assignee_id": JSONOf(tk.AssigneeID), "labels": JSONOf(labels)})
	}
	for _, c := range fx.Cases {
		sc := AwayScope{All: c.Scope.All, Workspaces: c.Scope.Workspaces, Projects: c.Scope.Projects, Labels: c.Scope.Labels,
			WorkspaceOf: part.TaskRow, Me: fx.Me, Shared: shared}
		covered, in := []string{}, []string{}
		for _, row := range rows {
			if sc.covers(row) {
				covered = append(covered, row.String("id"))
			}
			if sc.InScope(row) {
				in = append(in, row.String("id"))
			}
		}
		if !slices.Equal(covered, c.Covered) {
			t.Errorf("%s: covered %v, want %v", c.Name, covered, c.Covered)
		}
		if !slices.Equal(in, c.InScope) {
			t.Errorf("%s: in scope %v, want %v", c.Name, in, c.InScope)
		}
	}
}
