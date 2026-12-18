// Away periods (OpenSpec change away-periods): the stored value read as the
// server reads it (shared vectors), and the skips of "Set an away period" and
// "Skipping inside the period".
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { awayHolds, formatAway, parseAway, awayOn } from './away'
import { endAway, planAwayLocal, setAway } from './awayActions'
import { db, useDatabase } from './db'
import { habitStats } from './habits'
import { occurrenceId } from './ids'
import { applyOps, completeTask, createProject, createTask, getDeviceId, mutate, resetDeviceId, updateTask } from './ops'
import { checkReminders, dueReminders } from './reminderWatcher'
import { shellReminders } from './shellPublish'
import type { Op, Reminder, Task } from './types'
import { undoBatch } from './undo'
import { USER_PREFS_ID } from './userPrefs'

interface Vectors {
  parse: { value: string; valid: boolean; from?: string; to?: string; quiet?: boolean; workspaces?: string[]; projects?: string[]; labels?: string[] }[]
  holds: { value: string; today: string; away: boolean; quiet: boolean }[]
  holdsTask: { value: string; day: string; task: { project_id?: string; labels?: string[] } | null; workspace: string; held: boolean }[]
}
const vectors = JSON.parse(readFileSync(resolve(__dirname, '../../../internal/sync/testdata/away.vectors.json'), 'utf8')) as Vectors

describe('the stored value (shared vectors)', () => {
  it.each(vectors.parse)('parses $value', (c) => {
    const a = parseAway(c.value)
    expect(a !== null).toBe(c.valid)
    if (a) {
      const all = !c.workspaces && !c.projects && !c.labels
      const scope = all ? { all: true } : { all: false, workspaces: c.workspaces ?? [], projects: c.projects ?? [], labels: c.labels ?? [] }
      expect(a).toEqual({ from: c.from, to: c.to, quiet: c.quiet, scope })
      expect(formatAway(a)).toBe(c.value)
    }
  })
  it.each(vectors.holds)('$value on $today', (c) => {
    expect(awayOn(c.value, c.today) !== null).toBe(c.away)
    expect(!!awayOn(c.value, c.today)?.quiet).toBe(c.quiet)
  })
  // away-workspaces D3: what Pause reminders holds.
  it.each(vectors.holdsTask)('$value holds a task on $day: $held', (c) => {
    const task = c.task ? { project_id: c.task.project_id ?? null, labels: c.task.labels ?? [] } : undefined
    expect(awayHolds(c.value, c.day, task, () => c.workspace)).toBe(c.held)
  })
})

let n = 0
async function use(name: string) {
  useDatabase(name)
  resetDeviceId()
  await getDeviceId()
}
beforeEach(async () => { await use(`away-${Date.now()}-${n++}`) })

const live = (seriesId: string) => db.tasks.filter((t) => t.series_id === seriesId && !t.deleted_at).toArray()
const skippedDates = async (seriesId: string) => (await live(seriesId)).filter((t) => t.skipped).map((t) => t.occurrence_date).sort()
const dueOf = async (id: string) => (await db.tasks.get(id))?.due?.date

async function habit(title: string, rule: string, due: string): Promise<string> {
  const id = await createTask({ title, due: { date: due }, recurrence: rule })
  await updateTask(id, { habit: true })
  return id
}

const everything = { all: true } as const

describe('Set an away period', () => {
  it('a week\'s holiday skips every occurrence in the range, with one Undo', async () => {
    const stretch = await habit('Stretch', 'every day', '2026-11-23')
    const bins = await createTask({ title: 'Take out the bins', due: { date: '2026-11-26' }, recurrence: 'every thursday' })
    const today = '2026-11-20'
    const r = await setAway({ from: '2026-11-24', to: '2026-11-30', scope: everything, quiet: true }, { today })
    expect(await skippedDates(stretch)).toEqual(['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'])
    expect(await dueOf(stretch)).toBe('2026-11-23')
    // The bins' current occurrence, Thursday the 26th, is skipped: the series moves to the next Thursday.
    expect(await dueOf(bins)).toBe('2026-12-03')
    expect(r.plan).toMatchObject({ occurrences: 8, series: 2 })
    expect((await db.userPrefs.get(USER_PREFS_ID))?.away).toBe('2026-11-24..2026-11-30 quiet')

    await undoBatch(r.entry!.id)
    expect(await skippedDates(stretch)).toEqual([])
    expect(await dueOf(bins)).toBe('2026-11-26')
    expect((await db.userPrefs.get(USER_PREFS_ID))?.away ?? '').toBe('')
  })

  it('the current occurrence inside the period moves the series past it', async () => {
    const water = await createTask({ title: 'Water', due: { date: '2026-11-24' }, recurrence: 'every day' })
    await setAway({ from: '2026-11-24', to: '2026-11-26', scope: everything, quiet: false }, { today: '2026-11-24' })
    expect(await dueOf(water)).toBe('2026-11-27')
    // The current one moves the series and writes no record (series-exceptions D3); the later ones are records.
    expect(await skippedDates(water)).toEqual(['2026-11-25', '2026-11-26'])
  })

  it('only the chosen projects and labels', async () => {
    const work = await createProject({ name: 'Work' })
    const home = await createProject({ name: 'Home' })
    const report = await createTask({ title: 'Report', project_id: work, due: { date: '2026-11-25' }, recurrence: 'every day' })
    const plants = await createTask({ title: 'Water the plants', project_id: home, due: { date: '2026-11-25' }, recurrence: 'every day' })
    const tagged = await createTask({ title: 'Call', project_id: home, labels: ['phone'], due: { date: '2026-11-25' }, recurrence: 'every day' })
    await setAway({ from: '2026-11-24', to: '2026-11-30', scope: { all: false, workspaces: [], projects: [work], labels: ['phone'] }, quiet: true }, { today: '2026-11-24' })
    expect(await dueOf(report)).toBe('2026-12-01')
    expect(await dueOf(tagged)).toBe('2026-12-01')
    expect(await dueOf(plants)).toBe('2026-11-25')
  })

  it('a series the user may not edit is not covered, and a plain task keeps its date', async () => {
    const shared = await createProject({ name: 'Shared' })
    await db.memberships.put({ projectId: shared, role: 'viewer', ownerId: 'alice', members: [] })
    const theirs = await createTask({ title: 'Theirs', project_id: shared, due: { date: '2026-11-25' }, recurrence: 'every day' })
    const once = await createTask({ title: 'Dentist', due: { date: '2026-11-25' } })
    const plan = await planAwayLocal({ from: '2026-11-24', to: '2026-11-30', scope: everything, quiet: true }, { today: '2026-11-24' })
    expect(plan.changes.some((c) => c.entityId === theirs)).toBe(false)
    expect(plan.changes.some((c) => c.entityId === once)).toBe(false)
    expect(plan.series).toBe(0)
  })

  it('setting a new period replaces the stored one, and End now clears it and keeps the skips', async () => {
    const stretch = await habit('Stretch', 'every day', '2026-11-20')
    await setAway({ from: '2026-11-24', to: '2026-11-25', scope: everything, quiet: true }, { today: '2026-11-20' })
    await setAway({ from: '2026-12-01', to: '2026-12-02', scope: everything, quiet: false }, { today: '2026-11-20' })
    expect((await db.userPrefs.get(USER_PREFS_ID))?.away).toBe('2026-12-01..2026-12-02')
    await endAway()
    expect((await db.userPrefs.get(USER_PREFS_ID))?.away).toBe('')
    expect(await skippedDates(stretch)).toEqual(['2026-11-24', '2026-11-25', '2026-12-01', '2026-12-02'])
  })
})

describe('Skipping inside the period', () => {
  it('after the fact: overdue days become skipped records and the streak is unbroken', async () => {
    const stretch = await habit('Stretch', 'every day', '2026-11-23')
    await completeTask(stretch, { today: '2026-11-23' })
    expect(await dueOf(stretch)).toBe('2026-11-24')
    await setAway({ from: '2026-11-24', to: '2026-11-26', scope: everything, quiet: true }, { today: '2026-11-27' })
    expect(await skippedDates(stretch)).toEqual(['2026-11-24', '2026-11-25', '2026-11-26'])
    expect(await dueOf(stretch)).toBe('2026-11-27')
    const series = (await db.tasks.get(stretch))!
    const stats = habitStats(series, await db.tasks.toArray(), '2026-11-27')!
    expect(stats.overdue).toBe(false)
    expect(stats.current).toBeGreaterThanOrEqual(1)
  })

  it('a completion-relative rule due in the period moves to the day after it', async () => {
    const ferns = await createTask({ title: 'Water the ferns', due: { date: '2026-11-26' }, recurrence: 'every 3 days after completion' })
    const ferny = await habit('Mist', 'every 3 days after completion', '2026-11-26')
    await setAway({ from: '2026-11-24', to: '2026-11-30', scope: everything, quiet: true }, { today: '2026-11-20' })
    expect(await dueOf(ferns)).toBe('2026-12-01')
    expect(await dueOf(ferny)).toBe('2026-12-01')
    expect(await skippedDates(ferny)).toEqual(['2026-11-26'])
  })

  it('applying the same period twice writes no second record', async () => {
    const stretch = await habit('Stretch', 'every day', '2026-11-20')
    const input = { from: '2026-11-24', to: '2026-11-25', scope: everything, quiet: true }
    await setAway(input, { today: '2026-11-20' })
    const again = await planAwayLocal(input, { today: '2026-11-20' })
    expect(again.occurrences).toBe(0)
    expect((await live(stretch)).length).toBe(2)
  })

  it('two devices setting the same period offline converge to one record per day and one due date', async () => {
    const first = `away-a-${n++}`
    const second = `away-b-${n++}`
    await use(first)
    const stretch = await habit('Stretch', 'every day', '2026-11-24')
    const seed = (await db.outbox.toArray()).map(({ local: _l, ...op }) => op as Op)
    await use(second)
    await applyOps(seed)
    const opsOf = async () => (await db.outbox.toArray()).map(({ local: _l, ...op }) => op as Op)
    const input = { from: '2026-11-24', to: '2026-11-26', scope: everything, quiet: true }
    await setAway(input, { today: '2026-11-24' })
    const fromSecond = await opsOf()
    await use(first)
    await setAway(input, { today: '2026-11-24' })
    const fromFirst = await opsOf()
    await applyOps(fromSecond)
    const a = await live(stretch)
    await use(second)
    await applyOps(fromFirst)
    const b = await live(stretch)
    expect(a.map((t) => t.id).sort()).toEqual([occurrenceId(stretch, '2026-11-24'), occurrenceId(stretch, '2026-11-25'), occurrenceId(stretch, '2026-11-26')].sort())
    expect(b.map((t) => t.id).sort()).toEqual(a.map((t) => t.id).sort())
    expect(await dueOf(stretch)).toBe('2026-11-27')
  })
})

describe('While away: local notifications', () => {
  const task = { id: 't1', title: 'Call the dentist', completed_at: null, deleted_at: null, project_id: null } as unknown as Task
  const at = (iso: string) => new Date(`${iso}T09:00:00`).getTime()
  const reminder = (fireAt: number) => ({ id: 'r1', task_id: 't1', kind: 'absolute', offset_minutes: null, fire_at: fireAt, delivered_at: null, dismissed_at: null, created_at: 0, deleted_at: null }) as unknown as Reminder
  const tasks = new Map([['t1', task]])

  it('a reminder inside a quiet period is not shown, then or after the period', () => {
    const quiet = '2026-11-24..2026-11-30 quiet'
    expect(dueReminders([reminder(at('2026-11-26'))], tasks, at('2026-11-26') + 1000, {}, new Map(), quiet)).toEqual([])
    expect(dueReminders([reminder(at('2026-11-26'))], tasks, at('2026-12-02'), {}, new Map(), quiet)).toEqual([])
    expect(dueReminders([reminder(at('2026-12-01'))], tasks, at('2026-12-01') + 1000, {}, new Map(), quiet)).toHaveLength(1)
    expect(shellReminders([reminder(at('2026-11-26'))], [task], at('2026-11-25'), { titles: true, encrypted: false, away: quiet })).toEqual([])
  })

  it('a period that keeps reminders shows them', () => {
    expect(dueReminders([reminder(at('2026-11-26'))], tasks, at('2026-11-26') + 1000, {}, new Map(), '2026-11-24..2026-11-30')).toHaveLength(1)
  })

  // away-workspaces D3: "Away from one workspace".
  it('a period covering one workspace holds that workspace\'s reminders and shows the others', () => {
    const invoice = { ...task, id: 'invoice', title: 'Send invoice', project_id: 'clients', labels: [] } as unknown as Task
    const mum = { ...task, id: 'mum', title: 'Call mum', project_id: null, labels: [] } as unknown as Task
    const both = new Map([['invoice', invoice], ['mum', mum]])
    const reminders = [{ ...reminder(at('2026-12-24')), id: 'r-invoice', task_id: 'invoice' }, { ...reminder(at('2026-12-24')), id: 'r-mum', task_id: 'mum' }]
    const workspaceOf = (t: Task) => (t.project_id === 'clients' ? 'ws-work' : 'ws-home')
    const away = '2026-12-21..2027-01-03 quiet w:ws-work'
    expect(dueReminders(reminders, both, at('2026-12-24') + 1000, {}, new Map(), away, workspaceOf).map((d) => d.task.id)).toEqual(['mum'])
    expect(shellReminders(reminders, [invoice, mum], at('2026-12-23'), { titles: true, encrypted: false, away, workspaceOf }).map((r) => r.taskId)).toEqual(['mum'])
    // Everything still holds both; without quiet nothing is held.
    expect(dueReminders(reminders, both, at('2026-12-24') + 1000, {}, new Map(), '2026-12-21..2027-01-03 quiet', workspaceOf)).toEqual([])
    expect(dueReminders(reminders, both, at('2026-12-24') + 1000, {}, new Map(), '2026-12-21..2027-01-03 w:ws-work', workspaceOf)).toHaveLength(2)
  })
})

// away-workspaces D3: "Offline device away from one workspace": the device decides
// from the stored value and its own rows, with no server.
describe('While away from one workspace: the device on its own', () => {
  it('holds the reminders of the workspace\'s tasks, also of a subtask without a project, and shows the others', async () => {
    const ws = (id: string, name: string, dflt: boolean) => ({ id, name, icon: '', color: '', default: dflt, role: 'owner' as const, ownerId: 'me' })
    await db.workspaces.bulkPut([ws('ws-home', 'Personal', true), ws('ws-work', 'Work', false)])
    const clients = await createProject({ name: 'Clients' })
    await db.projects.update(clients, { workspace_id: 'ws-work' })
    const invoice = await createTask({ title: 'Send invoice', project_id: clients })
    const timesheet = await createTask({ title: 'Timesheet' })
    await db.tasks.update(timesheet, { workspace_id: 'ws-work' })
    const check = await createTask({ title: 'Check hours' })
    await db.tasks.update(check, { parent_id: timesheet })
    const mum = await createTask({ title: 'Call mum' })
    const fireAt = new Date('2026-12-24T09:00:00').getTime()
    const rem = (id: string, taskId: string) => ({ id, task_id: taskId, kind: 'absolute', offset_minutes: null, fire_at: fireAt, delivered_at: null, dismissed_at: null, created_at: 0, deleted_at: null }) as unknown as Reminder
    await db.reminders.bulkPut([rem('r1', invoice), rem('r2', timesheet), rem('r3', check), rem('r4', mum)])
    await mutate('user_prefs', USER_PREFS_ID, { away: '2026-12-21..2027-01-03 quiet w:ws-work' })
    expect((await checkReminders(fireAt + 1000)).map((d) => d.task.id)).toEqual([mum])
  })
})
