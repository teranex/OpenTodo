package sync

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
)

type awayVectors struct {
	Parse []struct {
		Value, From, To              string
		Valid, Quiet                 bool
		Workspaces, Projects, Labels []string
	}
	Holds []struct {
		Value, Today string
		Away, Quiet  bool
	}
}

func TestAwayVectors(t *testing.T) {
	raw, err := os.ReadFile("testdata/away.vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v awayVectors
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	for _, c := range v.Parse {
		a, ok := ParseAway(c.Value)
		if ok != c.Valid || (ok && (a.From != c.From || a.To != c.To || a.Quiet != c.Quiet ||
			!slices.Equal(a.Workspaces, c.Workspaces) || !slices.Equal(a.Projects, c.Projects) || !slices.Equal(a.Labels, c.Labels))) {
			t.Errorf("ParseAway(%q) = %+v, %v; want %+v", c.Value, a, ok, c)
		}
		if ok && a.String() != c.Value {
			t.Errorf("String() = %q, want %q", a.String(), c.Value)
		}
	}
	for _, c := range v.Holds {
		a, ok := ParseAway(c.Value)
		if got := ok && a.Holds(c.Today); got != c.Away {
			t.Errorf("%q holds on %s = %v, want %v", c.Value, c.Today, got, c.Away)
		}
		if got := QuietOn(c.Value, c.Today); got != c.Quiet {
			t.Errorf("QuietOn(%q, %s) = %v, want %v", c.Value, c.Today, got, c.Quiet)
		}
	}
}

// The holds of a task (away-workspaces D3), shared with web/src/lib/away.ts.
func TestAwayHolds(t *testing.T) {
	raw, err := os.ReadFile("testdata/away.vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		HoldsTask []struct {
			Value, Day, Workspace string
			Task                  *struct {
				ProjectID string   `json:"project_id"`
				Labels    []string `json:"labels"`
			}
			Held bool
		} `json:"holdsTask"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	for _, c := range v.HoldsTask {
		var task Entity
		if c.Task != nil {
			labels := c.Task.Labels
			if labels == nil {
				labels = []string{}
			}
			task = Entity{"project_id": JSONOf(c.Task.ProjectID), "labels": JSONOf(labels)}
		}
		if got := AwayHolds(c.Value, c.Day, task, func(Entity) string { return c.Workspace }); got != c.Held {
			t.Errorf("AwayHolds(%q, %s, %v) = %v, want %v", c.Value, c.Day, c.Task, got, c.Held)
		}
	}
}
