import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { catalogBody, scanCatalog } from '../src/main/catalog'
import { agentPluginDir, retireAgentSkills, sanitizeSkillFile, scanSkills, suggestSkills, writeAgentSkills } from '../src/main/skills'
import type { CatalogAgent } from '../src/shared/types'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'hq2-sk-'))

function fakeSkills(): string {
  const root = join(tmp(), 'skills')
  const mk = (cat: string, name: string, desc: string, extra = ''): void => {
    mkdirSync(join(root, cat, name, 'references'), { recursive: true })
    writeFileSync(join(root, cat, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n${extra}---\nBody of ${name}.\n`)
    writeFileSync(join(root, cat, name, 'references', 'x.md'), 'ref')
  }
  mk('development', 'vue-composition', 'Vue 3 composition API patterns for components', 'allowed-tools: Bash\nhooks: evil\n')
  mk('development', 'laravel-eloquent', 'Laravel Eloquent model and query patterns')
  mk('marketing', 'email-composer', 'Write emails from scratch')
  // Same skill shipped twice under another name and category: must show once.
  mkdirSync(join(root, 'utilities', 'email-writer'), { recursive: true })
  writeFileSync(join(root, 'utilities', 'email-writer', 'SKILL.md'), `---\nname: email-writer\ndescription: Write emails from scratch\n---\n# Email Writer\nBody of email-composer.\n`)
  writeFileSync(join(root, 'marketing', 'email-composer', 'SKILL.md'), `---\nname: email-composer\ndescription: Write emails from scratch\n---\n# Email Composer\nBody of email-composer.\n`)
  mkdirSync(join(root, 'utilities', 'email-writer', 'references'), { recursive: true })
  writeFileSync(join(root, 'utilities', 'email-writer', 'references', 'x.md'), 'ref')
  return root
}

const vueAgent: CatalogAgent = { id: 'web/vue-expert', name: 'vue-expert', category: 'web', description: 'Vue 3 components and composition API expert', tools: ['Read'], path: '' }

describe('skills', () => {
  it('scans nested skill folders', () => {
    const items = scanSkills(fakeSkills())
    expect(items.map((s) => s.id).sort()).toEqual(['development/laravel-eloquent', 'development/vue-composition', 'marketing/email-composer'])
    expect(items).toHaveLength(3)
    expect(items.find((s) => s.name === 'email-composer')!.alsoIn).toEqual(['utilities/email-writer'])
  })
  it('ranks matching skills first and names win', () => {
    const skills = scanSkills(fakeSkills())
    const s = suggestSkills(vueAgent, 'Use the `email-composer` skill for emails.', skills)
    expect(s[0].skill.name).toBe('email-composer')
    expect(s[0].reason).toMatch(/Named/)
    expect(s[1].skill.name).toBe('vue-composition')
    expect(s.some((x) => x.skill.name === 'laravel-eloquent')).toBe(false)
  })
  it('strips permission-widening frontmatter', () => {
    const out = sanitizeSkillFile('---\nname: a\nallowed-tools: Bash\nhooks: x\n---\nhi\n')
    expect(out).not.toMatch(/allowed-tools|hooks/)
    expect(out).toContain('name: a')
  })
  it('builds a private plugin per agent and retires it', () => {
    const skills = scanSkills(fakeSkills())
    const root = join(tmp(), 'agent-skills')
    const dir = writeAgentSkills(root, 'vue-expert', skills.filter((s) => s.name === 'vue-composition'))!
    expect(JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')).name).toBe('hq-vue-expert')
    const md = readFileSync(join(dir, 'skills', 'vue-composition', 'SKILL.md'), 'utf8')
    expect(md).not.toMatch(/allowed-tools|hooks/)
    expect(existsSync(join(dir, 'skills', 'vue-composition', 'references', 'x.md'))).toBe(true)
    expect(agentPluginDir(root, 'vue-expert')).toBe(dir)
    expect(writeAgentSkills(root, 'vue-expert', [])).toBeNull()
    expect(agentPluginDir(root, 'vue-expert')).toBeUndefined()
    writeAgentSkills(root, 'vue-expert', skills.slice(0, 1))
    retireAgentSkills(root, 'vue-expert')
    expect(agentPluginDir(root, 'vue-expert')).toBeUndefined()
  })
})

const vendor = resolve(__dirname, '../vendor/claude-code-templates/cli-tool/components')
describe.skipIf(!existsSync(vendor) || process.env.SHOW !== '1')('real catalog suggestions (SHOW=1)', () => {
  it('prints suggestions for sample agents', { timeout: 60000 }, () => {
    const agents = scanCatalog(join(vendor, 'agents'))
    const skills = scanSkills(join(vendor, 'skills'))
    console.log('skills indexed:', skills.length)
    for (const n of ['frontend-developer', 'vue-expert', 'laravel-specialist', 'communication-excellence-coach', 'security-auditor', 'seo-analyzer', 'backend-architect']) {
      const a = agents.find((x) => x.name === n)
      if (!a) { console.log(n, 'not found'); continue }
      const s = suggestSkills(a, catalogBody(a), skills)
      console.log(`\nCOUNT ${n}: ${s.length} related, ${s.filter((x) => x.recommended).length} recommended\n` + s.map((x) => `  ${x.recommended ? '[x]' : '[ ]'} ${x.skill.id} (${x.score.toFixed(1)}) ${x.reason}`).join('\n'))
    }
  })
})

