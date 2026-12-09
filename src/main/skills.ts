import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import matter from 'gray-matter'
import type { CatalogAgent, CatalogCommand, CatalogSkill, CommandSuggestion, SkillSuggestion } from '@shared/types'
import { words } from './brain'
import { cleanDescription } from './catalog'
import { writeAgentCommands } from './commands'

const MAX_SKILL_KB = 3000

function dirStats(dir: string): { files: number; bytes: number } {
  let files = 0
  let bytes = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      const s = dirStats(p)
      files += s.files
      bytes += s.bytes
    } else {
      files++
      bytes += statSync(p).size
    }
  }
  return { files, bytes }
}

let cache: { dir: string; items: CatalogSkill[] } | null = null

/** Index every SKILL.md in the downloaded catalog. Read-only. */
export function scanSkills(dir: string): CatalogSkill[] {
  if (cache && cache.dir === dir) return cache.items
  const items: CatalogSkill[] = []
  const walk = (d: string): void => {
    if (existsSync(join(d, 'SKILL.md'))) {
      try {
        const { data } = matter(readFileSync(join(d, 'SKILL.md'), 'utf8'))
        const rel = relative(dir, d).split(/[\\/]/)
        items.push({
          id: rel.join('/'),
          name: String(data.name ?? rel[rel.length - 1]),
          category: rel[0],
          description: cleanDescription(data.description),
          dir: d,
          files: 0,
          kb: 0
        })
      } catch {
        /* unreadable skill: skip */
      }
      return
    }
    for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) walk(join(d, e.name))
  }
  if (existsSync(dir)) walk(dir)
  items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  const unique = dedupeSkills(items)
  cache = { dir, items: unique }
  return unique
}

/**
 * The catalog ships some skills more than once (same files, sometimes only the name and title changed,
 * e.g. artifacts-builder / web-artifacts-builder in two categories). Show each once; list the copies in alsoIn.
 */
export function skillFingerprint(dir: string): string {
  const md = readFileSync(join(dir, 'SKILL.md'), 'utf8')
  const { data, content } = matter(md)
  const body = content.replace(/^\s*#\s+.*$/m, '').replace(/\s+/g, ' ').trim()
  const files: string[] = []
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name !== 'SKILL.md') files.push(`${relative(dir, p)}:${statSync(p).size}`)
    }
  }
  walk(dir)
  return createHash('sha256').update(`${String(data.description ?? '')}\n${body}\n${files.sort().join('|')}`).digest('hex')
}

export function dedupeSkills(items: CatalogSkill[]): CatalogSkill[] {
  const byPrint = new Map<string, CatalogSkill>()
  const out: CatalogSkill[] = []
  for (const s of items) {
    let print: string
    try {
      print = skillFingerprint(s.dir)
    } catch {
      out.push(s)
      continue
    }
    const first = byPrint.get(print)
    if (first) (first.alsoIn ??= []).push(s.id)
    else {
      byPrint.set(print, s)
      out.push(s)
    }
  }
  return out
}

/** Job-title words that say nothing about the subject ("vue-expert" is about vue, not "expert"). */
const ROLE_WORDS = new Set('expert specialist developer engineer architect senior junior pro master guru agent assistant manager analyst analyzer auditor optimizer reviewer tester generator consultant coach builder creator writer designer helper team lead proactively require requires requiring mastery practice practices technical'.split(' '))

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Rank skills for one agent before it is created. Deterministic, no model call.
 * Returns every relevant one (no fixed count), best first.
 * 1. The agent's own instructions name the skill (e.g. "`email-composer` skill"): always first, pre-ticked.
 * 2. Shared subject words, weighted by rarity across all skills (IDF), so "seo" or "laravel"
 *    count a lot and common words count little. Role words like "expert" are ignored.
 */
export function suggestSkills(agent: CatalogAgent, agentBody: string, skills: CatalogSkill[], limit = 80): SkillSuggestion[] {
  // Named as a skill, not just mentioned (agents also name other agents in backticks).
  const named = (n: string): RegExp => new RegExp(`\`${n}\`\\s+skill|skills?\\s*:?\\s*\`${n}\``)
  return rank(agent, agentBody, skills, named, limit).map(({ item, ...r }) => ({ skill: item, ...r }))
}

/** Same ranking for commands; "named" means the agent's instructions mention /command-name. */
export function suggestCommands(agent: CatalogAgent, agentBody: string, commands: CatalogCommand[], limit = 60): CommandSuggestion[] {
  const named = (n: string): RegExp => new RegExp(`(^|[\\s\`(])/${n}\\b`)
  return rank(agent, agentBody, commands, named, limit).map(({ item, ...r }) => ({ command: item, ...r }))
}

interface Rankable {
  name: string
  description: string
}

function rank<T extends Rankable>(agent: CatalogAgent, agentBody: string, items: T[], namedRe: (escapedName: string) => RegExp, limit: number): { item: T; score: number; reason: string; recommended: boolean }[] {
  const skills = items
  const docs = skills.map((s) => words(`${s.name.replace(/-/g, ' ')} ${s.description}`))
  const df = new Map<string, number>()
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) ?? 0) + 1)
  const idf = (w: string): number => Math.log(skills.length / (1 + (df.get(w) ?? 0)))
  const subject = (text: string): Set<string> => new Set([...words(text)].filter((w) => !ROLE_WORDS.has(w)))

  const nameWords = subject(agent.name.replace(/-/g, ' '))
  const catWords = subject(agent.category.replace(/-/g, ' '))
  const descWords = subject(agent.description.slice(0, 400))
  const body = agentBody.toLowerCase()

  const out: { item: T; score: number; reason: string; recommended: boolean; subjectHit: boolean }[] = []
  skills.forEach((s, i) => {
    const named = namedRe(escapeRe(s.name.toLowerCase())).test(body)
    const sw = docs[i]
    const skillNameWords = subject(s.name.replace(/-/g, ' '))
    const hits = new Map<string, number>()
    const add = (w: string, weight: number): void => {
      if (!sw.has(w)) return
      hits.set(w, (hits.get(w) ?? 0) + weight * idf(w))
    }
    for (const w of nameWords) add(w, skillNameWords.has(w) ? 5 : 3)
    for (const w of catWords) add(w, 0.5)
    // Description words only count when they are fairly rare in the catalog (in at most 3% of items);
    // words like "applications", "building", "requiring" match everything and add noise.
    for (const w of descWords) if (!nameWords.has(w) && (df.get(w) ?? 0) <= skills.length * 0.03) add(w, 1)
    let score = [...hits.values()].reduce((a, b) => a + b, 0)
    if (named) score += 100
    if (score <= 0) return
    const subjectHit = [...nameWords].some((w) => sw.has(w))
    const top = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w)
    out.push({ item: s, score, subjectHit, reason: named ? "Named in this agent's instructions" : `Matches: ${top.join(', ')}`, recommended: named })
  })
  out.sort((a, b) => b.score - a.score)
  // Keep every relevant one, not a fixed count: named ones, plus anything within reach of the best
  // match (30% of it, and a floor so weak word overlaps like "applications" drop out).
  const best = out.find((x) => !x.recommended)?.score ?? 0
  // Floor: 30% of the best, but never below half of it when the best is weak (avoids long tails of
  // one-word overlaps), and at least 10 once the best is strong.
  const floor = Math.max(best * 0.3, Math.min(10, best * 0.5))
  const related = out.filter((x) => x.recommended || x.score >= floor).slice(0, limit)
  // Pre-tick the necessary ones: named, plus every strong match on the agent's own subject
  // (e.g. "seo" for seo-analyzer) within 60% of the best.
  for (const x of related) if (!x.recommended && best >= 20 && x.subjectHit && x.score >= best * 0.6) x.recommended = true
  return related.map(({ subjectHit: _s, ...r }) => r)
}

/** Size of the skill folders that will be copied, filled in only for the shown suggestions. */
export function withSize(list: SkillSuggestion[]): SkillSuggestion[] {
  for (const x of list) {
    const s = dirStats(x.skill.dir)
    x.skill.files = s.files
    x.skill.kb = Math.ceil(s.bytes / 1024)
    if (x.skill.kb > MAX_SKILL_KB) x.recommended = false
  }
  return list
}

/** Remove frontmatter keys that would widen permissions or run code when the skill loads. */
export function sanitizeSkillFile(text: string): string {
  const parsed = matter(text)
  for (const k of ['allowed-tools', 'allowedTools', 'hooks', 'permissionMode', 'disable-model-invocation']) delete parsed.data[k]
  return matter.stringify(parsed.content, parsed.data)
}

/**
 * Give an agent exactly these skills and commands: a private plugin folder skills/<agent-id>/
 * (skills/ and commands/ inside) passed to claude with --plugin-dir for that agent only.
 * Rebuilt from the catalog each time.
 */
export function writeAgentSkills(skillsRoot: string, agentId: string, chosen: CatalogSkill[], commands: CatalogCommand[] = []): string | null {
  const pluginDir = join(skillsRoot, agentId)
  if (existsSync(pluginDir)) rmSync(pluginDir, { recursive: true, force: true })
  if (!chosen.length && !commands.length) return null
  mkdirSync(join(pluginDir, '.claude-plugin'), { recursive: true })
  writeFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: `hq-${agentId}`, version: '1.0.0', description: `Skills and commands for ${agentId} in my-hq v2` }, null, 2))
  if (commands.length) writeAgentCommands(pluginDir, commands)
  for (const s of chosen) {
    const target = join(pluginDir, 'skills', s.name.replace(/[^a-z0-9-]/gi, '-').toLowerCase())
    cpSync(s.dir, target, { recursive: true })
    const file = join(target, 'SKILL.md')
    writeFileSync(file, sanitizeSkillFile(readFileSync(file, 'utf8')), 'utf8')
  }
  return pluginDir
}

export function agentPluginDir(skillsRoot: string, agentId: string): string | undefined {
  const d = join(skillsRoot, agentId)
  return existsSync(join(d, '.claude-plugin', 'plugin.json')) ? d : undefined
}

export function retireAgentSkills(skillsRoot: string, agentId: string): void {
  const d = join(skillsRoot, agentId)
  if (!existsSync(d)) return
  const removed = join(skillsRoot, '.removed')
  mkdirSync(removed, { recursive: true })
  renameSync(d, join(removed, `${agentId}-${Date.now()}`))
}
