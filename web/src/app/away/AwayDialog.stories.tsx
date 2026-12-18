import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { createProject, createTask, mutate, updateTask } from '../../lib/ops'
import { storeWorkspaces } from '../../lib/workspaces'
import { storyUser, TODAY, withSeed } from '../stories/fixtures'
import AwayDialog from './AwayDialog'

// The Away dialog (OpenSpec changes away-periods, design D2, and
// away-workspaces, design D6): the period, what it covers, Pause reminders and
// the preview line, over two repeating tasks; with two workspaces, Only with
// the workspace Work chosen.
const meta: Meta = { title: 'Screens/Away' }
export default meta

const noop = () => {}

async function seed() {
  const stretch = await createTask({ title: 'Stretch', due: { date: TODAY }, recurrence: 'every day' })
  await updateTask(stretch, { habit: true })
  await createTask({ title: 'Take out the bins', due: { date: TODAY }, recurrence: 'every week' })
}

async function seedWorkspaces() {
  await seed()
  await storeWorkspaces([
    { id: 'ws-personal', name: 'Personal', icon: '', color: '', default: true, role: 'owner', ownerId: storyUser.id, members: [], groups: [] },
    { id: 'ws-work', name: 'Work', icon: 'briefcase', color: '#3b82f6', default: false, role: 'owner', ownerId: storyUser.id, members: [], groups: [] },
  ])
  const clients = await createProject({ name: 'Clients' })
  await mutate('project', clients, { workspace_id: 'ws-work' })
  await createTask({ title: 'Weekly report', project_id: clients, due: { date: TODAY }, recurrence: 'every friday' })
}

/** Everything over the next week. */
export const Dialog: StoryObj = {
  ...withSeed(seed),
  render: () => <AwayDialog onDone={noop} />,
}

/** The dialog after Only and the workspace Work are chosen, the list closed; the story is pending until then. */
function OnlyWork() {
  const [pending, setPending] = useState(true)
  useEffect(() => {
    let live = true
    const find = async (pick: () => HTMLElement | undefined) => {
      for (let i = 0; i < 100 && live; i++) {
        const el = pick()
        if (el) return el
        await new Promise((r) => setTimeout(r, 30))
      }
      return undefined
    }
    void (async () => {
      ;(await find(() => [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) => el.textContent?.trim() === 'Only')))?.click()
      // A phone opens the list as a sheet from a button; wider screens from the field.
      const opener = await find(() => document.querySelector<HTMLElement>('[data-combobox] > button[aria-haspopup="dialog"], [data-combobox] [role="combobox"]') ?? undefined)
      opener?.focus()
      if (!(opener instanceof HTMLInputElement)) opener?.click()
      ;(await find(() => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.startsWith('Work'))))?.click()
      // Close the list (or the sheet), so the chip and the preview line show.
      document.querySelector<HTMLInputElement>('[role="combobox"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await find(() => (document.querySelector('[role="option"]') ? undefined : document.body))
      if (live) setPending(false)
    })()
    return () => { live = false }
  }, [])
  return <><AwayDialog onDone={noop} />{pending && <span data-story-pending />}</>
}

/** Two workspaces: Only lists them before the projects and labels; Work is chosen. */
export const OnlyAWorkspace: StoryObj = {
  ...withSeed(seedWorkspaces),
  render: () => <OnlyWork />,
}
