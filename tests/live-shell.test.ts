/**
 * Live check that agents really get a shell (LIVE=1 npx vitest run tests/live-shell.test.ts).
 * On Windows the Bash tool only loads when claude can find Git Bash.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findGitBash, runClaude, shellFallback } from '../src/main/claude'
import { allowedFor, DEFAULT_TOOLS } from '../src/main/policy'

const live = process.env.LIVE === '1'

describe('shell fallback', () => {
  it('swaps Bash for PowerShell only on Windows without Git Bash', () => {
    const r = shellFallback(['Read', 'Bash'], ['Read', 'Bash(ls:*)', 'Bash(npm test)'], false)
    if (process.platform === 'win32') {
      expect(r.tools).toEqual(['Read', 'PowerShell'])
      expect(r.allowed).toEqual(['Read', 'PowerShell(ls:*)', 'PowerShell(npm test)'])
    } else expect(r.tools).toEqual(['Read', 'Bash'])
    expect(shellFallback(['Read', 'Bash'], ['Bash(ls:*)'], true).tools).toEqual(['Read', 'Bash'])
  })
})

describe.skipIf(!live)('live: agent shell', () => {
  it('finds Git Bash and runs an auto-allowed command without a denial', async () => {
    if (process.platform === 'win32') expect(findGitBash()).toBeTruthy()
    const cwd = mkdtempSync(join(tmpdir(), 'hq-shell-'))
    writeFileSync(join(cwd, 'marker-7731.txt'), 'x')
    const tools: string[] = []
    const { done } = runClaude({
      claudePath: 'claude',
      prompt: 'Use the Bash tool to run `ls` in the current folder, then reply with the file names you saw.',
      cwd,
      model: 'haiku',
      tools: DEFAULT_TOOLS,
      allowedTools: allowedFor(DEFAULT_TOOLS),
      noSessionPersistence: true,
      onTool: (n) => tools.push(n)
    })
    const r = await done
    expect(tools).toContain('Bash')
    expect(r.denials).toEqual([])
    expect(r.result).toContain('marker-7731')
  }, 180_000)
})
