/**
 * Live end-to-end run against the real `claude` CLI (uses the user's login, Haiku, a few cents).
 * Skipped unless LIVE=1:  $env:LIVE=1; npx vitest run tests/live.test.ts
 */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addToTeam, scanCatalog } from '../src/main/catalog'
import { HQ } from '../src/main/hq'
import { makePaths, Store } from '../src/main/store'

const live = process.env.LIVE === '1'

async function until(fn: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 1000))
  }
}

describe.skipIf(!live)('live: chief -> agent -> approval -> done', () => {
  it('runs a real task end to end', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hq2-live-'))
    const paths = { ...makePaths(root), catalog: resolve(__dirname, '../vendor/claude-code-templates/cli-tool/components/agents') }
    const store = new Store(paths)
    store.saveSettings({ chiefModel: 'haiku', agentModel: 'haiku' })
    const notes: string[] = []
    const hq = new HQ(store, (t, b) => notes.push(`${t}: ${b}`))

    const entry = scanCatalog(paths.catalog).find((a) => a.name === 'frontend-developer')!
    expect(entry).toBeTruthy()
    addToTeam(paths.agents, entry, 'haiku')
    const file = join(paths.agents, 'frontend-developer.md')
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^model: .*$/m, 'model: haiku'))

    await hq.chiefSend('Please have someone create notes.txt in the workspace containing the word hello, then run the shell command `node -e "console.log(1+1)"` and report its output. Keep it tiny.')
    const chiefMsg = store.state.chief.messages.at(-1)!
    console.log('CHIEF:', chiefMsg.text, chiefMsg.taskIds)
    expect(chiefMsg.taskIds?.length).toBeGreaterThan(0)
    const task = store.state.tasks.find((t) => t.id === chiefMsg.taskIds![0])!

    await until(() => ['waiting_approval', 'done', 'failed'].includes(task.status), 240_000)
    console.log('AFTER FIRST RUN:', task.status, store.state.approvals.map((a) => `${a.risk} ${a.summary}`))
    if (task.status === 'waiting_approval') {
      for (const a of store.state.approvals.filter((x) => x.status === 'pending')) hq.decide(a.id, true)
      await until(() => ['done', 'failed', 'waiting_approval'].includes(task.status) && task.log.at(-1)?.kind !== 'system', 240_000)
    }
    console.log('FINAL:', task.status, '\n', task.log.map((l) => `[${l.kind}] ${l.text.slice(0, 200)}`).join('\n'))
    console.log('COST:', task.costUsd, 'NOTIFY:', notes)
    expect(task.status).toBe('done')
    expect(existsSync(join(task.cwd, 'notes.txt'))).toBe(true)
    expect(existsSync(join(root, 'brain', 'Log'))).toBe(true)
    store.flush()
  }, 600_000)
})
