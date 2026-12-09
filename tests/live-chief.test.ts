/**
 * Live: Chief cost must not grow with chat length, and it must still remember via brain notes.
 * $env:LIVE=1; npx vitest run tests/live-chief.test.ts   (Haiku, a few cents)
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HQ } from '../src/main/hq'
import { makePaths, Store } from '../src/main/store'

describe.skipIf(process.env.LIVE !== '1')('live chief', () => {
  it('flat cost and memory across messages', async () => {
    const store = new Store(makePaths(mkdtempSync(join(tmpdir(), 'hq2-chief-'))))
    store.saveSettings({ chiefModel: 'haiku' })
    const hq = new HQ(store, () => {})

    await hq.chiefSend('Remember this: our main focus this week is the tutoring portal login bug. Just acknowledge.')
    const first = store.state.chief.messages.at(-1)!
    console.log('1:', first.inputTokens, first.costUsd, '|', first.text, '| memory:', hq.brain.chiefMemory())

    // Pad the chat with 300 old messages; a resuming Chief would re-read all of them.
    for (let i = 0; i < 300; i++) store.state.chief.messages.splice(-2, 0, { id: `x${i}`, role: i % 2 ? 'chief' : 'user', text: `old filler message ${i} `.repeat(40), ts: i })

    await hq.chiefSend('What is our main focus this week? One line.')
    const second = store.state.chief.messages.at(-1)!
    console.log('2:', second.inputTokens, second.costUsd, '|', second.text)

    expect(hq.brain.chiefMemory().join(' ').toLowerCase()).toMatch(/login/)
    expect(second.text.toLowerCase()).toMatch(/login/)
    expect(second.inputTokens!).toBeLessThan(first.inputTokens! * 1.5)
  }, 300_000)
})
