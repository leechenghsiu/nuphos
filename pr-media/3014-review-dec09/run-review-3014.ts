import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'

import { agentLog } from './agent-log.ts'
import { createBotScenario } from './bot-chat-scenarios.ts'
import { startDesktop } from './desktop.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { startStack } from './stack.ts'
import { newTask, send } from './ui.ts'

mkdirSync(artifacts, { recursive: true })
let desktop: Awaited<ReturnType<typeof startDesktop>> | undefined
let failed = true
const checks: unknown[] = []
try {
  const stack = await startStack()
  desktop = await startDesktop(stack.apiUrl)
  const page = desktop.page
  page.setDefaultTimeout(30_000)
  await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
  await page.reload()
  await signInScenarios[1].run(page, stack)
  await createBotScenario.run(page, stack)
  console.log('PASS real Bot creation and question answer')
  await newTask(page)
  await send(page, 'Ask me E2E_ASK E2E_DELIVERY:review3014')
  await page.getByRole('heading', { name: 'Which marker should the fixture use?' }).waitFor()
  const request = async (path: string, body: unknown) => {
    const response = await fetch(stack.apiUrl + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`${path} status ${response.status}`)
  }
  await request('/agent/channels', { teamId: stack.teamId, title: 'Review sample chat', group: true })
  await page.getByRole('tab', { name: /^Bots/ }).click()
  await page.getByRole('tabpanel', { name: 'Bots' }).getByText('Review sample chat').first().click()
  const channelId = agentLog(stack).find((entry) => entry.event === 'channel')?.detail
  assert.ok(channelId)
  await request(`/agent/conversations/${channelId}/channel-messages`, {
    teamId: stack.teamId, text: 'Any news? E2E_DELIVERY:review3014-unread',
  })
  await page.getByLabel('Unread reply', { exact: true }).first().waitFor()
  console.log('PASS real unread Bot reply alongside pending Task question')
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => {
      document.documentElement.classList.toggle('light', theme === 'light')
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }, theme)
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${artifacts}/bots-${theme}.png` })
    await page.getByRole('tab', { name: /^Tasks/ }).click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${artifacts}/tasks-${theme}.png` })
    await page.getByRole('tab', { name: /^Inbox/ }).click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${artifacts}/inbox-${theme}.png` })
    await page.getByRole('button', { name: /^Search/ }).first().click()
    const query = page.getByRole('combobox', { name: 'Search Bots and tasks' })
    await query.fill('E2E')
    await query.focus()
    await page.waitForTimeout(500)
    const focused = await query.evaluate((input) => {
      const row = input.parentElement!
      return { focused: row.matches(':focus-within'), shadow: getComputedStyle(row).boxShadow }
    })
    assert.ok(focused.focused)
    assert.notEqual(focused.shadow, 'none')
    assert.match(focused.shadow, /inset/)
    checks.push({ theme, search: focused })
    await page.screenshot({ path: `${artifacts}/search-focus-${theme}.png` })
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.getByRole('tab', { name: /^Bots/ }).click()
  }
  // Supplementary component states, mounted from the real Vite modules inside this Electron renderer.
  // These are disclosed fixtures, not a claim that the app navigates to a component gallery.
  await page.evaluate(async () => {
    const load = (path: string) => import(path)
    const React = await load('/node_modules/.vite/deps/react.js')
    const client = await load('/node_modules/.vite/deps/react-dom_client.js')
    const createRoot = client.createRoot ?? client.default.createRoot
    const { Button } = await load('/src/components/ui/button.tsx')
    const { CountBadge } = await load('/src/components/ui/count-badge.tsx')
    const { Modal } = await load('/src/components/Modal.tsx')
    const { Check } = await load('/node_modules/.vite/deps/lucide-react.js')
    const host = document.createElement('div')
    host.id = 'review3014-fixture'
    document.body.append(host)
    const h = React.createElement ?? React.default.createElement
    const controls = h('div', { className: 'flex flex-col gap-5 p-6' },
      h('p', { className: 'text-secondary' }, 'Supplementary real-component states with sample content'),
      h('div', { className: 'flex items-center gap-4' },
        h(Button, { variant: 'ghost', disabled: true }, 'Disabled ghost'),
        h(Button, { variant: 'secondary', disabled: true }, 'Disabled secondary')),
      h('div', { className: 'flex items-center gap-4' },
        h('span', null, 'Unread'), h(CountBadge, { count: 3, tone: 'unread', id: 'review-unread' }),
        h('span', null, 'Needs you'), h(CountBadge, { count: 2, tone: 'attention', id: 'review-attention' })),
      h('div', { className: 'flex items-center gap-4' },
        h('span', { id: 'review-merged', className: 'session-resource-merged rounded-md bg-state-selected px-2 py-1' }, 'Merged'),
        h('span', { id: 'review-linear', className: 'session-resource-linear' }, 'Linear'),
        h(Check, { id: 'review-default-stroke' }), h(Check, { id: 'review-explicit-stroke', strokeWidth: 2.6 })))
    createRoot(host).render(h(Modal, { open: true, title: 'Shared controls review', width: 620,
      footer: h('div', { className: 'p-4 text-secondary' }, 'Pinned footer without a divider'),
    }, controls))
  })
  await page.getByRole('dialog').waitFor()
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => {
      document.documentElement.classList.toggle('light', theme === 'light')
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }, theme)
    await page.waitForTimeout(500)
    const styles = await page.evaluate(() => {
      const css = (id: string) => getComputedStyle(document.getElementById(id)!)
      return { defaultStroke: css('review-default-stroke').strokeWidth,
        explicitStroke: css('review-explicit-stroke').strokeWidth,
        merged: css('review-merged').color, linear: css('review-linear').color,
        unread: css('review-unread').backgroundColor, attention: css('review-attention').backgroundColor }
    })
    assert.equal(styles.defaultStroke, '1.8px')
    assert.equal(styles.explicitStroke, '2.6px')
    assert.notEqual(styles.merged, styles.linear)
    assert.notEqual(styles.unread, styles.attention)
    checks.push({ theme, controls: styles })
    await page.screenshot({ path: `${artifacts}/controls-${theme}.png` })
  }
  writeFileSync(`${artifacts}/assertions.json`, JSON.stringify(checks, null, 2))
  console.log('PASS focus outline, distinct merged state, preserved explicit stroke and badge pigments in both themes')
  failed = false
} catch (error) {
  console.error(error)
  await desktop?.page.screenshot({ path: `${artifacts}/failure.png` }).catch(() => {})
} finally {
  await desktop?.close(failed)
  await stopAll()
}
process.exit(failed ? 1 : 0)
