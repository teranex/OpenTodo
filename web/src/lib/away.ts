// Away periods (OpenSpec changes away-periods, design D3, D4, and
// away-workspaces, design D2): the stored `user_prefs.away`, "" or
// "YYYY-MM-DD..YYYY-MM-DD" followed by " quiet" when reminders are paused, then
// for Only the chosen workspaces, projects and labels as " w:<id>", " p:<id>"
// and " l:<id>", in that order; without them the period covers everything.
// internal/sync/away.go reads it the same way; both are pinned by
// internal/sync/testdata/away.vectors.json. A malformed value reads as no period
// and is kept. The skips are planned in awayPlan.ts.
import { useUserPrefsRow } from './localData'
import type { Task } from './types'

export const MAX_AWAY_DAYS = 90

/** What a period covers (away-periods D2, away-workspaces D1): everything, or the chosen workspaces, projects and labels. */
export type AwayScope = { all: true } | { all: false; workspaces: readonly string[]; projects: readonly string[]; labels: readonly string[] }

export interface Away {
  from: string
  to: string
  quiet: boolean
  scope: AwayScope
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

function isDay(s: string): boolean {
  if (!DAY.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Days from `from` to `to`, both included. */
export function awayDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

/** The stored form: the range, " quiet", then the workspaces, projects and labels, each kind in its place. */
const VALUE = /^(\S+)\.\.(\S+?)( quiet)?((?: w:\S+)*)((?: p:\S+)*)((?: l:\S+)*)$/

/** The ids of one kind's parts (" w:a w:b" → ["a", "b"]). */
const idsOf = (parts: string): string[] => (parts ? parts.slice(1).split(' ').map((p) => p.slice(2)) : [])

/** The stored value read as a period, or null for "" and anything malformed. */
export function parseAway(value: unknown): Away | null {
  const m = typeof value === 'string' ? VALUE.exec(value) : null
  if (!m) return null
  const [, from, to, quiet, w, p, l] = m
  if (!isDay(from) || !isDay(to) || from > to || awayDays(from, to) > MAX_AWAY_DAYS) return null
  return { from, to, quiet: !!quiet, scope: w || p || l ? { all: false, workspaces: idsOf(w), projects: idsOf(p), labels: idsOf(l) } : { all: true } }
}

/** The stored form of a period. */
export function formatAway(a: Away): string {
  const s = a.scope
  const parts = s.all ? [] : [...s.workspaces.map((id) => `w:${id}`), ...s.projects.map((id) => `p:${id}`), ...s.labels.map((id) => `l:${id}`)]
  return [`${a.from}..${a.to}${a.quiet ? ' quiet' : ''}`, ...parts].join(' ')
}

/** The period when `today` is within it, else null. */
export function awayOn(value: unknown, today: string): Away | null {
  const a = parseAway(value)
  return a && a.from <= today && today <= a.to ? a : null
}

/** The workspace of a task, by the workspace partition (Partition.taskRow). */
export type WorkspaceOfTask = (task: Task) => string

/** What a scope needs of a task. */
export type ScopedTask = Pick<Task, 'project_id' | 'labels'>

/**
 * Whether the scope reaches the task, whoever it is assigned to: every task for
 * Everything, else a task in a chosen workspace or project or with a chosen label.
 * It is what Pause reminders holds (away-workspaces D3). A project covers its own
 * tasks, not its sub-projects'. The server's is AwayScope.InScope.
 */
export function inScope<T extends ScopedTask>(scope: AwayScope, task: T, workspaceOf?: (task: T) => string): boolean {
  if (scope.all) return true
  if (task.project_id && scope.projects.includes(task.project_id)) return true
  if (scope.workspaces.length && workspaceOf && scope.workspaces.includes(workspaceOf(task))) return true
  return (task.labels ?? []).some((l) => scope.labels.includes(l))
}

/**
 * Whether the stored value holds a reminder or a push about `task` on `day`
 * (away-workspaces D3): a quiet period holding on that day that covers everything
 * or reaches the task. Without a task, only a period covering everything holds.
 * The server's is AwayHolds; both are pinned by away.vectors.json.
 */
export function awayHolds<T extends ScopedTask>(value: unknown, day: string, task: T | undefined, workspaceOf?: (task: T) => string): boolean {
  const a = awayOn(value, day)
  if (!a?.quiet) return false
  if (a.scope.all) return true
  return !!task && inScope(a.scope, task, workspaceOf)
}

/** The period holding on `today` (the caller's useToday()), live; null when none. */
export function useAwayOn(today: string): Away | null {
  return awayOn(useUserPrefsRow()?.away, today)
}
