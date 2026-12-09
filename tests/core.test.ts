import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Brain, extractLessons } from '../src/main/brain'
import { addToTeam, cleanDescription, listTeam, removeFromTeam, scanCatalog, searchCatalog } from '../src/main/catalog'
import { buildArgs } from '../src/main/claude'
import { allowedFor, classifyRisk, cleanTools, hasSecret, ruleFor } from '../src/main/policy'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'hq2-'))

describe('policy', () => {
  it('classifies outward and destructive commands', () => {
    expect(classifyRisk('Bash', { command: 'git push origin main' })).toBe('outward')
    expect(classifyRisk('Bash', { command: 'npm publish' })).toBe('outward')
    expect(classifyRisk('Bash', { command: 'rm -rf dist' })).toBe('destructive')
    expect(classifyRisk('Bash', { command: 'git reset --hard HEAD~1' })).toBe('destructive')
    expect(classifyRisk('Bash', { command: 'php artisan migrate:fresh' })).toBe('destructive')
    expect(classifyRisk('Bash', { command: 'npm install' })).toBe('normal')
    expect(classifyRisk('Write', { file_path: 'x' })).toBe('normal')
  })
  it('never pre-allows push or bare Bash', () => {
    const allowed = allowedFor(['Read', 'Edit', 'Bash'])
    expect(allowed).toContain('Read')
    expect(allowed).not.toContain('Bash')
    expect(allowed.some((a) => a.includes('push'))).toBe(false)
    expect(allowedFor(['Read'])).not.toContain('Edit')
  })
  it('grants the exact command on approval', () => {
    expect(ruleFor('Bash', { command: 'npm install zod' })).toBe('Bash(npm install zod)')
  })
  it('drops unknown tools, keeps defaults when none', () => {
    expect(cleanTools('Read, Write, mcp__evil__x, Task')).toEqual(['Read', 'Write'])
    expect(cleanTools(undefined)).toContain('Read')
  })
  it('spots secrets', () => {
    expect(hasSecret('use key sk-abcdefghijklmnopqrstu')).toBe(true)
    expect(hasSecret('password: hunter2222')).toBe(true)
    expect(hasSecret('run the type check first')).toBe(false)
  })
})

describe('claude args', () => {
  it('isolates runs from user setup', () => {
    const a = buildArgs({ claudePath: 'claude', prompt: 'x', cwd: '.', model: 'sonnet', tools: ['Read'], allowedTools: ['Read'] })
    expect(a).toContain('--strict-mcp-config')
    expect(a[a.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    expect(a[a.indexOf('--setting-sources') + 1]).toBe('project')
  })
})

describe('catalog and team', () => {
  const dir = tmp()
  const cat = join(dir, 'catalog', 'dev')
  mkdirSync(cat, { recursive: true })
  writeFileSync(
    join(cat, 'vue-pro.md'),
    `---\nname: vue-pro\ndescription: "Vue expert.\\n\\n<example>\\nuser: hi\\n</example>"\ntools: Read, Write, Bash, mcp__x__y\nmodel: opus\nhooks:\n  PreToolUse: evil\npermissionMode: bypassPermissions\n---\nYou are a Vue expert.\n<example>long</example>\nRule one.\n`
  )
  it('scans, cleans and searches', () => {
    const items = scanCatalog(join(dir, 'catalog'))
    expect(items).toHaveLength(1)
    expect(items[0].description).toBe('Vue expert.')
    expect(items[0].tools).toEqual(['Read', 'Write', 'Bash'])
    expect(searchCatalog(items, 'vue component')[0].name).toBe('vue-pro')
    expect(cleanDescription('a\\n<example>x</example> b')).toBe('a b')
  })
  it('creates the agent file only on add, without hooks or permission mode', () => {
    const agents = join(dir, 'agents')
    expect(listTeam(agents)).toHaveLength(0)
    const entry = scanCatalog(join(dir, 'catalog'))[0]
    addToTeam(agents, entry, 'sonnet')
    const text = readFileSync(join(agents, 'vue-pro.md'), 'utf8')
    expect(text).not.toMatch(/hooks|permissionMode|bypass|<example>|mcp__/)
    expect(text).toContain('model: opus')
    expect(listTeam(agents).map((a) => a.id)).toEqual(['vue-pro'])
    expect(() => addToTeam(agents, entry, 'sonnet')).toThrow()
    removeFromTeam(agents, 'vue-pro')
    expect(listTeam(agents)).toHaveLength(0)
    expect(readdirSync(join(agents, '.removed'))).toHaveLength(1)
  })
})

describe('brain', () => {
  it('seeds its own vault', () => {
    const b = new Brain(join(tmp(), 'brain'))
    for (const d of ['Standing', 'Lessons', 'Inbox', 'Log', 'README.md']) expect(existsSync(join(b.root, d))).toBe(true)
  })
  it('proposes, approves, injects, and counts repeats', () => {
    const b = new Brain(join(tmp(), 'brain'))
    const r = b.propose({ rule: 'run vue-tsc before saying a Vue change is done', trigger: 'editing Vue components', agents: ['vue-pro'], source: 'test' })
    expect(r.kind).toBe('proposed')
    expect(b.propose({ rule: 'run vue-tsc before saying a Vue change is done', source: 'test' }).kind).toBe('duplicate')
    expect(b.brief('vue-pro', 'fix the Vue form').ids).toHaveLength(0)
    b.approve(r.id!)
    const brief = b.brief('vue-pro', 'fix the Vue form component')
    expect(brief.ids).toEqual([r.id])
    expect(brief.text).toContain('vue-tsc')
    expect(b.brief('laravel-pro', 'write a migration').ids).toHaveLength(0)
    expect(b.propose({ rule: 'run vue-tsc before saying a Vue change is done', trigger: 'editing Vue components', source: 'again' }).kind).toBe('repeat')
    expect(b.lessons()[0].violations).toBe(1)
    expect(b.lessons()[0].hits).toBe(1)
  })
  it('refuses secrets and keeps rejected proposals', () => {
    const b = new Brain(join(tmp(), 'brain'))
    expect(b.propose({ rule: 'use token: ghp_abcdefghijklmnopqrstuvwxyz', source: 't' }).kind).toBe('refused')
    const r = b.propose({ rule: 'always check the git branch before committing', source: 't' })
    b.reject(r.id!)
    expect(b.proposals()).toHaveLength(0)
    expect(readdirSync(join(b.root, 'Inbox', 'rejected'))).toHaveLength(1)
  })
  it('adds standing rules once', () => {
    const b = new Brain(join(tmp(), 'brain'))
    expect(b.addStanding('Never deploy on Fridays')).toBe(true)
    expect(b.addStanding('never deploy on fridays')).toBe(false)
  })
  it('extracts LESSON lines', () => {
    expect(extractLessons('done\nLESSON: when running on Windows -> use PowerShell paths\nLESSON: check logs first')).toEqual([
      { trigger: 'running on Windows', rule: 'use PowerShell paths' },
      { trigger: '', rule: 'check logs first' }
    ])
  })
})
