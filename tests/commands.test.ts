import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { catalogBody, scanCatalog } from '../src/main/catalog'
import { expandCommand, parseCommandCall, readAgentCommand, sanitizeCommand, scanCommands } from '../src/main/commands'
import { agentPluginDir, suggestCommands, writeAgentSkills } from '../src/main/skills'
import type { CatalogAgent } from '../src/shared/types'

const RAW = `---
allowed-tools: Read, Edit, Bash
argument-hint: [workflow-name]
description: Execute GitHub Actions locally using act
model: opus
---

# Act

Run workflow: $ARGUMENTS (first: $1, second: $2)

- Workflows: !\`find .github/workflows -name "*.yml" | head -10\`
- Config: @.actrc
`

describe('commands', () => {
  it('removes tool pre-approval and auto-run shell lines', () => {
    const out = sanitizeCommand(RAW)
    expect(out).not.toMatch(/allowed-tools|model: opus/)
    expect(out).not.toContain('!`')
    expect(out).toContain('(check with `find .github/workflows -name "*.yml" | head -10` if needed)')
    expect(out).toContain('argument-hint')
    expect(out).toContain('@.actrc')
  })
  it('expands arguments like Claude Code', () => {
    expect(expandCommand(sanitizeCommand(RAW), 'build test')).toContain('Run workflow: build test (first: build, second: test)')
    expect(expandCommand(sanitizeCommand(RAW), '')).toContain('Run workflow:  (first: , second: )')
  })
  it('parses /command calls', () => {
    expect(parseCommandCall('/security-audit src/api')).toEqual({ name: 'security-audit', args: 'src/api' })
    expect(parseCommandCall('/docs')).toEqual({ name: 'docs', args: '' })
    expect(parseCommandCall('fix the bug')).toBeNull()
  })
  it('scans, ranks and stores commands in the agent folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'hq2-cmd-'))
    const dir = join(root, 'commands', 'automation')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'act.md'), RAW)
    writeFileSync(join(dir, 'seo-audit.md'), '---\ndescription: Audit SEO meta tags and sitemap\n---\nAudit $ARGUMENTS\n')
    for (const n of ['db-backup', 'docker-build', 'release-notes']) writeFileSync(join(dir, `${n}.md`), `---\ndescription: ${n.replace('-', ' ')} helper\n---\nDo it.\n`)
    const all = scanCommands(join(root, 'commands'))
    expect(all.map((c) => c.id)).toEqual(['automation/act', 'automation/db-backup', 'automation/docker-build', 'automation/release-notes', 'automation/seo-audit'])
    expect(all[0].shellLines).toBe(1)
    expect(all[0].hadAllowedTools).toBe(true)
    const agent: CatalogAgent = { id: 'm/seo-analyzer', name: 'seo-analyzer', category: 'marketing', description: 'SEO meta tag and sitemap analysis', tools: ['Read'], path: '' }
    expect(suggestCommands(agent, 'Use `/act` for CI.', all)[0].command.name).toBe('act')
    expect(suggestCommands(agent, '', all)[0].command.name).toBe('seo-audit')
    const kit = writeAgentSkills(join(root, 'kits'), 'seo-analyzer', [], all.slice(0, 1))!
    expect(agentPluginDir(join(root, 'kits'), 'seo-analyzer')).toBe(kit)
    const stored = readAgentCommand(kit, '/act')!
    expect(stored).not.toMatch(/allowed-tools|!`/)
    expect(readAgentCommand(kit, 'nope')).toBeNull()
    expect(readAgentCommand(kit, '../../etc')).toBeNull()
  })
})

const vendor = resolve(__dirname, '../vendor/claude-code-templates/cli-tool/components')
describe.skipIf(!existsSync(vendor) || process.env.SHOW !== '1')('real catalog command suggestions (SHOW=1)', () => {
  it('prints', { timeout: 60000 }, () => {
    const agents = scanCatalog(join(vendor, 'agents'))
    const cmds = scanCommands(join(vendor, 'commands'))
    let clean = 0
    for (const c of cmds) if (!/allowed-tools|!`/.test(sanitizeCommand(readFileSync(c.path, 'utf8')))) clean++
    console.log(`commands: ${cmds.length}, clean after sanitize: ${clean}`)
    for (const n of ['security-auditor', 'seo-analyzer', 'frontend-developer', 'backend-architect', 'test-engineer']) {
      const a = agents.find((x) => x.name === n)
      if (!a) continue
      const list = suggestCommands(a, catalogBody(a), cmds)
      console.log(`\nCOUNT ${n} commands: ${list.length} related, ${list.filter((x) => x.recommended).length} recommended\n` + list.map((x) => `  ${x.recommended ? '[x]' : '[ ]'} /${x.command.name} (${x.score.toFixed(1)}) ${x.reason}`).join('\n'))
    }
  })
})
