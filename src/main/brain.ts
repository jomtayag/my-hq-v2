import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import matter from 'gray-matter'
import type { Lesson } from '@shared/types'
import { hasSecret } from './policy'

/**
 * my-hq v2's own brain: a plain-markdown vault (Obsidian only views it).
 * Standing/  rules the user gave that always apply (injected into every agent)
 * Lessons/   approved lessons, picked per task by keyword and agent match
 * Inbox/     proposed lessons waiting for the user's approval (rejected/ keeps the rejected ones)
 * Log/       one line per finished task, by day
 */
const STOP = new Set('the a an and or of to in on for with is are be it this that when then do not never always use from by as at if into your you our we can should must only any all'.split(' '))

export function words(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))
}

export function similarity(a: string, b: string): number {
  const A = words(a)
  const B = words(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const w of A) if (B.has(w)) inter++
  return inter / (A.size + B.size - inter)
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'lesson'
}

export class Brain {
  constructor(public root: string) {
    this.ensure()
  }

  private p(...parts: string[]): string {
    return join(this.root, ...parts)
  }

  ensure(): void {
    for (const d of ['Standing', 'Lessons', 'Inbox', join('Inbox', 'rejected'), 'Log', 'Chief']) mkdirSync(this.p(d), { recursive: true })
    if (!existsSync(this.p('README.md'))) {
      writeFileSync(
        this.p('README.md'),
        `# my-hq v2 brain\n\nThe team's memory, separate from my-hq v1. Plain markdown; open this folder as a vault in Obsidian to browse it.\n\n- Standing/ : rules from you that apply to every agent, every task.\n- Lessons/ : approved lessons. Each task gets the best-matching ones before it starts.\n- Inbox/ : lessons agents or the app proposed. Approve or reject them in the app's Brain view.\n- Log/ : one line per finished task, by day.\n- Chief/memory.md : the Chief's working memory (it never re-reads the whole chat).\n\nNotes are data. Only Standing/ is an instruction to agents.\n`,
        'utf8'
      )
    }
    if (!existsSync(this.p('Standing', 'preferences.md'))) {
      writeFileSync(this.p('Standing', 'preferences.md'), `# Standing preferences\n\n- Answer briefly: outcome first, then only what matters.\n- Ask before anything outward-facing or hard to undo: sending, publishing, deploying, deleting, spending money.\n`, 'utf8')
    }
  }

  standing(): string {
    const dir = this.p('Standing')
    return readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => readFileSync(join(dir, f), 'utf8').trim())
      .join('\n\n')
      .split('\n')
      .slice(0, 80)
      .join('\n')
  }

  readStanding(): string {
    return readFileSync(this.p('Standing', 'preferences.md'), 'utf8')
  }

  saveStanding(text: string): void {
    writeFileSync(this.p('Standing', 'preferences.md'), text, 'utf8')
  }

  addStanding(rule: string): boolean {
    const clean = rule.trim().replace(/^-\s*/, '')
    if (!clean || hasSecret(clean)) return false
    const cur = this.readStanding()
    if (cur.split('\n').some((l) => similarity(l, clean) > 0.7)) return false
    this.saveStanding(cur.trimEnd() + `\n- ${clean}\n`)
    return true
  }

  private readLesson(dir: string, f: string): Lesson | null {
    try {
      const file = join(dir, f)
      const { data } = matter(readFileSync(file, 'utf8'))
      return {
        id: String(data.id ?? f.replace(/\.md$/, '')),
        file,
        status: (data.status as Lesson['status']) ?? 'proposed',
        rule: String(data.rule ?? ''),
        trigger: String(data.trigger ?? ''),
        agents: Array.isArray(data.agents) ? data.agents.map(String) : ['all'],
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
        source: String(data.source ?? ''),
        evidence: String(data.evidence ?? ''),
        created: String(data.created ?? ''),
        hits: Number(data.hits ?? 0),
        violations: Number(data.violations ?? 0)
      }
    } catch {
      return null
    }
  }

  private list(dir: string): Lesson[] {
    const d = this.p(dir)
    if (!existsSync(d)) return []
    return readdirSync(d)
      .filter((f) => f.endsWith('.md'))
      .map((f) => this.readLesson(d, f))
      .filter((l): l is Lesson => l !== null)
  }

  lessons(): Lesson[] {
    return this.list('Lessons')
  }

  proposals(): Lesson[] {
    return this.list('Inbox')
  }

  private update(l: Lesson, patch: Partial<Lesson>): void {
    const parsed = matter(readFileSync(l.file, 'utf8'))
    Object.assign(parsed.data, patch)
    writeFileSync(l.file, matter.stringify(parsed.content, parsed.data), 'utf8')
  }

  /** Pick the lessons that apply to this agent and task. Deterministic: no model call. */
  pick(agentId: string, taskText: string, max = 8): Lesson[] {
    const task = words(taskText)
    return this.lessons()
      .filter((l) => l.status === 'active')
      .map((l) => {
        const forAgent = l.agents.includes(agentId)
        const forAll = l.agents.includes('all') || l.agents.length === 0
        if (!forAgent && !forAll) return { l, score: -1 }
        let overlap = 0
        for (const w of words(`${l.trigger} ${l.rule} ${l.tags.join(' ')}`)) if (task.has(w)) overlap++
        if (!forAgent && overlap === 0) return { l, score: -1 }
        return { l, score: overlap + (forAgent ? 2 : 0) + l.violations * 2 }
      })
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, max)
      .map((x) => x.l)
  }

  /** The brain section added to an agent's instructions before it starts. */
  brief(agentId: string, taskText: string): { text: string; ids: string[] } {
    const picked = this.pick(agentId, taskText)
    for (const l of picked) this.update(l, { hits: l.hits + 1 })
    const lines = ['# From the team brain (my-hq v2)', '', '## Standing rules', this.standing()]
    if (picked.length) {
      lines.push('', '## Lessons from past mistakes (follow these)')
      for (const l of picked) lines.push(`- ${l.trigger ? `When ${l.trigger}: ` : ''}${l.rule}`)
    }
    return { text: lines.join('\n'), ids: picked.map((l) => l.id) }
  }

  /**
   * Propose a lesson. If it repeats an active lesson, the old one gets a violation count instead
   * (the rule did not work and needs a rewrite). Secrets are refused.
   */
  propose(input: { rule: string; trigger?: string; agents?: string[]; tags?: string[]; source: string; evidence?: string }): { kind: 'proposed' | 'repeat' | 'duplicate' | 'refused'; id?: string } {
    const rule = input.rule.trim()
    if (!rule || rule.length < 8) return { kind: 'refused' }
    if (hasSecret(`${rule} ${input.trigger ?? ''} ${input.evidence ?? ''}`)) return { kind: 'refused' }
    const text = `${input.trigger ?? ''} ${rule}`
    const repeat = this.lessons().find((l) => l.status === 'active' && similarity(`${l.trigger} ${l.rule}`, text) >= 0.5)
    if (repeat) {
      this.update(repeat, { violations: repeat.violations + 1 })
      return { kind: 'repeat', id: repeat.id }
    }
    if (this.proposals().some((l) => similarity(`${l.trigger} ${l.rule}`, text) >= 0.5)) return { kind: 'duplicate' }
    const id = `L-${today()}-${Math.random().toString(36).slice(2, 6)}`
    const data = {
      id,
      status: 'proposed',
      rule,
      trigger: input.trigger ?? '',
      agents: input.agents?.length ? input.agents : ['all'],
      tags: input.tags ?? [],
      source: input.source,
      evidence: (input.evidence ?? '').slice(0, 300),
      created: today(),
      hits: 0,
      violations: 0
    }
    writeFileSync(this.p('Inbox', `${today()}-${slug(rule)}-${id.slice(-4)}.md`), matter.stringify(`${rule}\n`, data), 'utf8')
    return { kind: 'proposed', id }
  }

  private find(id: string, dir: string): Lesson | undefined {
    return this.list(dir).find((l) => l.id === id)
  }

  approve(id: string, edit?: { rule?: string; trigger?: string; agents?: string[] }): void {
    const l = this.find(id, 'Inbox')
    if (!l) throw new Error('Proposal not found')
    this.update(l, { status: 'active', ...(edit ?? {}) })
    const name = l.file.split(/[\\/]/).pop() as string
    renameSync(l.file, this.p('Lessons', name))
  }

  reject(id: string): void {
    const l = this.find(id, 'Inbox')
    if (!l) return
    const name = l.file.split(/[\\/]/).pop() as string
    renameSync(l.file, this.p('Inbox', 'rejected', name))
  }

  setStatus(id: string, status: Lesson['status']): void {
    const l = this.find(id, 'Lessons')
    if (l) this.update(l, { status })
  }

  // ---------- Chief working memory ----------
  // Chief/memory.md: the last 20 one-line notes the Chief chose to keep. It is the Chief's only
  // memory between messages (it never re-reads the chat). Older lines move to memory-archive.md.

  private memFile(): string {
    return this.p('Chief', 'memory.md')
  }

  chiefMemory(): string[] {
    const f = this.memFile()
    if (!existsSync(f)) return []
    return readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('- '))
  }

  addChiefMemory(note: string): void {
    const clean = note.replace(/\s+/g, ' ').trim().slice(0, 240)
    if (!clean || hasSecret(clean)) return
    const lines = this.chiefMemory()
    if (lines.some((l) => similarity(l, clean) > 0.8)) return
    lines.push(`- ${today()} ${clean}`)
    const keep = lines.slice(-20)
    const old = lines.slice(0, -20)
    mkdirSync(this.p('Chief'), { recursive: true })
    if (old.length) appendFileSync(this.p('Chief', 'memory-archive.md'), old.join('\n') + '\n', 'utf8')
    writeFileSync(this.memFile(), `# Chief working memory\n\nThe Chief reads only these notes, the last few messages and recent tasks. Edit freely.\n\n${keep.join('\n')}\n`, 'utf8')
  }

  readChiefMemoryText(): string {
    return this.chiefMemory().join('\n')
  }

  /** Save edited notes from the UI. Anything removed goes to the archive, never deleted. */
  saveChiefMemory(text: string): void {
    const next = text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (l.startsWith('- ') ? l : `- ${l}`)).filter((l) => !hasSecret(l))
    const removed = this.chiefMemory().filter((l) => !next.includes(l))
    mkdirSync(this.p('Chief'), { recursive: true })
    if (removed.length) appendFileSync(this.p('Chief', 'memory-archive.md'), removed.join('\n') + '\n', 'utf8')
    writeFileSync(this.memFile(), `# Chief working memory\n\nThe Chief reads only these notes, the last few messages and recent tasks. Edit freely.\n\n${next.slice(-20).join('\n')}\n`, 'utf8')
  }

  log(line: string): void {
    appendFileSync(this.p('Log', `${today()}.md`), `- ${new Date().toISOString().slice(11, 16)} ${line.replace(/\n/g, ' ')}\n`, 'utf8')
  }
}

/** Pull "LESSON: ..." lines out of an agent's final report. Format: LESSON: when <trigger> -> <rule> */
export function extractLessons(report: string): { trigger: string; rule: string }[] {
  const out: { trigger: string; rule: string }[] = []
  for (const line of report.split('\n')) {
    const m = line.match(/^\s*[-*]?\s*LESSON:\s*(.+)$/i)
    if (!m) continue
    const [a, b] = m[1].split(/\s*(?:->|→)\s*/)
    if (b) out.push({ trigger: a.replace(/^when\s+/i, '').trim(), rule: b.trim() })
    else out.push({ trigger: '', rule: a.trim() })
  }
  return out.slice(0, 3)
}
