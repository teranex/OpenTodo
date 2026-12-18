package cli

import (
	"encoding/json"
	"strings"
	"testing"
)

// `ot away` (OpenSpec change away-periods, "From a script") against the
// in-process server. The series is dated in the future, so the walk does not
// depend on the day the test runs.
func TestAwayCommand(t *testing.T) {
	h := newHarness(t)
	h.login()
	h.put("project", "work0001", map[string]any{"name": "Work"})
	h.put("task", "study001", map[string]any{"title": "Study", "project_id": "work0001", "recurrence": "every day", "due": map[string]any{"date": "2030-01-07"}})
	h.put("task", "water001", map[string]any{"title": "Water", "recurrence": "every day", "due": map[string]any{"date": "2030-01-07"}})
	schemas := loadSchemas(t)

	out := h.mustRun("away", "2030-01-08", "2030-01-10", "--project", "Work", "--json")
	mustMatch(t, schemas, "away", out, ref("away"))
	var got struct {
		Away    string
		Skipped int
	}
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatal(err)
	}
	if got.Away != "2030-01-08..2030-01-10 quiet p:work0001" || got.Skipped != 3 {
		t.Fatalf("away = %+v", got)
	}
	out = h.mustRun("away", "2030-01-12", "2030-01-12", "--keep-reminders")
	if !strings.Contains(out, "2 occurrences skipped") {
		t.Fatalf("plain output = %q", out)
	}
	out = h.mustRun("away", "--end", "--json")
	mustMatch(t, schemas, "away --end", out, ref("away"))
	if code, _, errb := h.run("away", "2030-01-10", "2030-01-08"); code == 0 || !strings.Contains(errb, "from") {
		t.Fatalf("from after to: exit %d %q", code, errb)
	}
	if code, _, _ := h.run("away", "2030-01-10"); code == 0 {
		t.Fatal("one day accepted")
	}
}

// `ot away --workspace` (away-workspaces "A workspace from a script" and "A
// profile's workspace"): the flag on the command line narrows the period to
// the workspace; OPENTODO_WORKSPACE and the profile's workspace do not.
func TestAwayCommandWorkspace(t *testing.T) {
	h := newHarness(t)
	h.login()
	work := h.apiJSON("POST", "/api/v1/workspaces", map[string]any{"name": "Work"})["id"].(string)
	h.put("project", "client01", map[string]any{"name": "Clients", "workspace_id": work})
	h.put("task", "report01", map[string]any{"title": "Report", "project_id": "client01", "recurrence": "every day", "due": map[string]any{"date": "2030-01-07"}})
	h.put("task", "water001", map[string]any{"title": "Water", "recurrence": "every day", "due": map[string]any{"date": "2030-01-07"}})
	var got struct {
		Away    string
		Skipped int
	}
	read := func(out string) {
		t.Helper()
		if err := json.Unmarshal([]byte(out), &got); err != nil {
			t.Fatal(err)
		}
	}
	read(h.mustRun("away", "2030-01-08", "2030-01-10", "--workspace", "Work", "--json"))
	if got.Away != "2030-01-08..2030-01-10 quiet w:"+work || got.Skipped != 3 {
		t.Fatalf("--workspace Work: %+v", got)
	}
	if code, _, _ := h.run("away", "2030-01-08", "2030-01-10", "--workspace", "Acme"); code != ExitUsage {
		t.Fatalf("unknown workspace: exit %d", code)
	}
	if code, _, _ := h.run("away", "--end", "--workspace", "Work"); code != ExitUsage {
		t.Fatalf("--end with --workspace: exit %d", code)
	}

	h.env["OPENTODO_WORKSPACE"] = "Work"
	read(h.mustRun("away", "2030-01-12", "2030-01-12", "--json"))
	if got.Away != "2030-01-12..2030-01-12 quiet" || got.Skipped != 2 {
		t.Fatalf("OPENTODO_WORKSPACE: %+v", got)
	}
	delete(h.env, "OPENTODO_WORKSPACE")
	cfg, err := loadConfig(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	for name, p := range cfg.Profiles {
		p.Workspace = "Work"
		cfg.Profiles[name] = p
	}
	if err := saveConfig(h.configPath, cfg); err != nil {
		t.Fatal(err)
	}
	read(h.mustRun("away", "2030-01-14", "2030-01-14", "--json"))
	if got.Away != "2030-01-14..2030-01-14 quiet" || got.Skipped != 2 {
		t.Fatalf("profile workspace: %+v", got)
	}
}
