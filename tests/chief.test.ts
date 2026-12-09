import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Brain } from '../src/main/brain'
import { buildChiefContext, LIMITS } from '../src/main/chiefContext'
import { buildArgs } from '../src/main/claude'
import type { ChiefMessage, Task } from '../src/shared/types'

const msg = (i: number): ChiefMessage => ({ id: `m${i}`, role: i % 2 ? 'chief' : 'user', text: `message number ${i} `.repeat(30), ts: i })
const task = (i: number): Task => ({ id: `t${i}`, title: `task ${i}`, brief: 'b', agentId: 'dev', cwd: '.', status: 'done', createdAt: i, updatedAt: i, log: [], costUsd: 0, lessonsUsed: [], extraAllowed: [], result: 'ok '.repeat(100) })

describe('chief context stays small', () => {
  it('does not grow with chat length', () => {
    const memory = Array.from({ length: 50 }, (_, i) => `- note ${i}`)
    const small = buildChiefContext({ memory, messages: Array.from({ length: 6 }, (_, i) => msg(i)), tasks: Array.from({ length: 10 }, (_, i) => task(i)) })
    const huge = buildChiefContext({ memory, messages: Array.from({ length: 2000 }, (_, i) => msg(i)), tasks: Array.from({ length: 500 }, (_, i) => task(i)) })
    expect(huge.length).toBeLessThanOrEqual(LIMITS.totalChars)
    expect(Math.abs(huge.length - small.length)).toBeLessThan(200)
    expect(huge).toContain('message number 1999')
    expect(huge).not.toContain('message number 1995 ')
    expect(huge).toContain('- note 49')
    expect(huge).not.toContain('- note 29\n')
  })
  it('chief calls never resume a session', () => {
    const a = buildArgs({ claudePath: 'claude', prompt: 'x', cwd: '.', model: 'haiku', tools: [], allowedTools: [], noSessionPersistence: true })
    expect(a).toContain('--no-session-persistence')
    expect(a).not.toContain('--resume')
  })
})

describe('chief memory in the brain', () => {
  it('keeps the last 20 notes, archives older, skips duplicates and secrets', () => {
    const b = new Brain(join(mkdtempSync(join(tmpdir(), 'hq2-mem-')), 'brain'))
    const topics = 'apple banana cherry dragon eagle falcon grape hotel igloo jungle kettle lemon mango nectar orange pepper quartz rabbit salmon tiger umbrella violet walnut xenon yellow'.split(' ')
    topics.forEach((t, i) => b.addChiefMemory(`decided ${t} plan, step ${i}`))
    b.addChiefMemory('decided yellow plan, step 24')
    b.addChiefMemory('api_key = sk-abcdefghijklmnopqrstuvwx')
    const mem = b.chiefMemory()
    expect(mem).toHaveLength(20)
    expect(mem[19]).toContain('step 24')
    expect(readFileSync(join(b.root, 'Chief', 'memory-archive.md'), 'utf8')).toContain('apple plan, step 0')
    b.saveChiefMemory(mem.slice(0, 2).join('\n'))
    expect(b.chiefMemory()).toHaveLength(2)
    expect(readFileSync(join(b.root, 'Chief', 'memory-archive.md'), 'utf8')).toContain('step 24')
  })
})
