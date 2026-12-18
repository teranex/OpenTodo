// The skips of an away period against the cases internal/sync/away_plan.go is
// pinned to (internal/sync/testdata/away_plan.fixture.json).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { occurrenceId } from './ids'
import { covers, inScope, planAway, type AwayScope } from './awayPlan'
import type { Project, Task } from './types'
import { Partition } from './workspaces'

interface Case {
  name: string; today: string; from: string; to: string
  series: { rule: string; due: string; habit?: boolean }
  records?: { date: string; state: 'done' | 'skipped' }[]
  skipped: string[]; due: string; occurrences: number
}
const { cases } = JSON.parse(readFileSync(resolve(__dirname, '../../../internal/sync/testdata/away_plan.fixture.json'), 'utf8')) as { cases: Case[] }

const base = { title: 'x', description: '', project_id: null, parent_id: null, priority: 4, labels: [], position: 0, created_at: 0, deleted_at: null, completed_at: null, estimate_minutes: null, series_id: null, occurrence_date: null, skipped: false } as unknown as Task

describe('away plan fixture', () => {
  it.each(cases)('$name', (c) => {
    const series = { ...base, id: 's1', recurrence: c.series.rule, due: { date: c.series.due }, habit: !!c.series.habit } as Task
    const records = (c.records ?? []).map((r) => ({ ...base, id: occurrenceId('s1', r.date), series_id: 's1', occurrence_date: r.date, due: { date: r.date }, completed_at: 1, skipped: r.state === 'skipped' }) as Task)
    const plan = planAway([series], { all: true }, c.from, c.to, () => [series, ...records], () => true, 5, c.today)
    const move = plan.changes.find((ch) => ch.entityId === 's1')
    const skipped = plan.changes.filter((ch) => ch.entityId !== 's1' && ch.patch.skipped === true).map((ch) => ch.patch.occurrence_date as string).sort()
    expect(skipped).toEqual(c.skipped)
    expect((move?.patch.due as { date: string } | undefined)?.date ?? c.series.due).toBe(c.due)
    expect(plan.occurrences).toBe(c.occurrences)
  })
})

// away-workspaces D1, D3: which series the skips reach and which tasks Pause
// reminders holds, shared with internal/sync/away_plan.go (TestAwayScopeFixture).
interface ScopeFixture {
  me: string
  default: string
  workspaces: string[]
  projects: { id: string; workspace_id?: string; parent_id?: string; shared?: boolean }[]
  tasks: { id: string; project_id?: string; workspace_id?: string; parent_id?: string; assignee_id?: string; labels?: string[] }[]
  cases: { name: string; scope: { all?: boolean; workspaces?: string[]; projects?: string[]; labels?: string[] }; covered: string[]; inScope: string[] }[]
}
const fixture = (JSON.parse(readFileSync(resolve(__dirname, '../../../internal/sync/testdata/away_plan.fixture.json'), 'utf8')) as { scope: ScopeFixture }).scope

describe('what a period covers (shared fixture)', () => {
  const rows = fixture.tasks.map((t) => ({
    ...base, id: t.id, title: t.id, recurrence: 'every day', due: { date: '2026-12-01' },
    project_id: t.project_id ?? null, workspace_id: t.workspace_id ?? null, parent_id: t.parent_id ?? null,
    assignee_id: t.assignee_id ?? null, labels: t.labels ?? [],
  }) as Task)
  const projects = fixture.projects.map((p) => ({ id: p.id, workspace_id: p.workspace_id ?? null, parent_id: p.parent_id ?? null }) as Project)
  const part = new Partition(fixture.default, fixture.workspaces, projects, rows)
  const shared = new Set(fixture.projects.filter((p) => p.shared).map((p) => p.id))
  const whose = { me: fixture.me, shared: (p: string) => shared.has(p) }
  const workspaceOf = (t: Task) => part.taskRow(t)
  it.each(fixture.cases)('$name', (c) => {
    const scope: AwayScope = c.scope.all ? { all: true } : { all: false, workspaces: c.scope.workspaces ?? [], projects: c.scope.projects ?? [], labels: c.scope.labels ?? [] }
    expect(rows.filter((t) => covers(scope, t, whose, workspaceOf)).map((t) => t.id)).toEqual(c.covered)
    expect(rows.filter((t) => inScope(scope, t, workspaceOf)).map((t) => t.id)).toEqual(c.inScope)
  })
})
