package sync

import (
	"strings"
	"time"
)

// Away periods (OpenSpec changes away-periods, design D3, and
// away-workspaces, design D2): user_prefs.away holds "" or
// "YYYY-MM-DD..YYYY-MM-DD", inclusive, followed by " quiet" when the period
// pauses reminders, then for Only the chosen workspaces, projects and labels
// as " w:<id>", " p:<id>" and " l:<id>", in that order. Without them the period
// covers everything. web/src/lib/away.ts reads it the same way; both are pinned
// by testdata/away.vectors.json.

// MaxAwayDays is the longest away period, both days counted.
const MaxAwayDays = 90

// Away is a parsed away period. Workspaces, Projects and Labels are the Only
// choice; all three empty is Everything.
type Away struct {
	From, To   string
	Quiet      bool
	Workspaces []string
	Projects   []string
	Labels     []string
}

// awayKinds are the scope parts' prefixes, in their stored order.
var awayKinds = [...]string{"w:", "p:", "l:"}

// Everything reports whether the period covers every task of the user's own.
func (a Away) Everything() bool {
	return len(a.Workspaces) == 0 && len(a.Projects) == 0 && len(a.Labels) == 0
}

// ParseAway reads a stored away value. ok is false for "" and for any
// malformed value, which reads as no period (and is kept as it is).
func ParseAway(v string) (Away, bool) {
	parts := strings.Split(v, " ")
	from, to, ok := strings.Cut(parts[0], "..")
	if !ok || !isDay(from) || !isDay(to) || from > to || AwayDays(from, to) > MaxAwayDays {
		return Away{}, false
	}
	a := Away{From: from, To: to}
	rest := parts[1:]
	if len(rest) > 0 && rest[0] == "quiet" {
		a.Quiet, rest = true, rest[1:]
	}
	kind := 0
	for _, part := range rest {
		for kind < len(awayKinds) && !strings.HasPrefix(part, awayKinds[kind]) {
			kind++
		}
		if kind == len(awayKinds) || len(part) == len(awayKinds[kind]) {
			return Away{}, false
		}
		id := part[len(awayKinds[kind]):]
		switch kind {
		case 0:
			a.Workspaces = append(a.Workspaces, id)
		case 1:
			a.Projects = append(a.Projects, id)
		default:
			a.Labels = append(a.Labels, id)
		}
	}
	return a, true
}

// String is the stored form of a.
func (a Away) String() string {
	var b strings.Builder
	b.WriteString(a.From + ".." + a.To)
	if a.Quiet {
		b.WriteString(" quiet")
	}
	for i, ids := range [...][]string{a.Workspaces, a.Projects, a.Labels} {
		for _, id := range ids {
			b.WriteString(" " + awayKinds[i] + id)
		}
	}
	return b.String()
}

// Holds reports whether today (the user's logical day) is within the period.
func (a Away) Holds(today string) bool { return a.From <= today && today <= a.To }

// QuietOn reports whether the stored value pauses reminders on today, for
// some tasks at least; AwayHolds says for which.
func QuietOn(v, today string) bool {
	a, ok := ParseAway(v)
	return ok && a.Quiet && a.Holds(today)
}

// QuietEverywhere reports whether the stored value pauses every reminder and
// the digest on today: a quiet period covering everything (away-workspaces D3).
func QuietEverywhere(v, today string) bool {
	a, ok := ParseAway(v)
	return ok && a.Quiet && a.Holds(today) && a.Everything()
}

// Scope is the period's choice as an AwayScope; workspaceOf places a task for
// a period naming workspaces.
func (a Away) Scope(workspaceOf func(Entity) string) AwayScope {
	return AwayScope{All: a.Everything(), Workspaces: a.Workspaces, Projects: a.Projects, Labels: a.Labels, WorkspaceOf: workspaceOf}
}

// AwayHolds reports whether the stored value holds a reminder or a push about
// task on day (away-workspaces D3): a quiet period holding on day that covers
// everything, or reaches the task (AwayScope.InScope). A push without a task
// (nil) is held only by a period covering everything. web/src/lib/away.ts
// awayHolds is its twin, pinned by testdata/away.vectors.json.
func AwayHolds(v, day string, task Entity, workspaceOf func(Entity) string) bool {
	a, ok := ParseAway(v)
	if !ok || !a.Quiet || !a.Holds(day) {
		return false
	}
	if a.Everything() {
		return true
	}
	return task != nil && a.Scope(workspaceOf).InScope(task)
}

// AwayDays counts the days from from to to, both included (0 when either is not a day).
func AwayDays(from, to string) int {
	f, err1 := time.Parse(time.DateOnly, from)
	t, err2 := time.Parse(time.DateOnly, to)
	if err1 != nil || err2 != nil {
		return 0
	}
	return int(t.Sub(f).Hours()/24) + 1
}

func isDay(s string) bool {
	d, err := time.Parse(time.DateOnly, s)
	return err == nil && d.Format(time.DateOnly) == s
}
