import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import matter from 'gray-matter'
import type { CatalogAgent, TeamAgent } from '@shared/types'
import { cleanTools } from './policy'

/** Remove <example> and <commentary> blocks and literal "\n" escapes that catalog files carry. */
export function cleanDescription(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\\n/g, '\n')
    .replace(/<example>[\s\S]*?<\/example>/gi, '')
    .replace(/<commentary>[\s\S]*?<\/commentary>/gi, '')
    .replace(/Specifically:\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeModel(raw: unknown, fallback: string): string {
  const m = String(raw ?? '').toLowerCase()
  if (m.includes('opus')) return 'opus'
  if (m.includes('haiku')) return 'haiku'
  if (m.includes('sonnet')) return 'sonnet'
  return fallback
}

function parse(file: string): { data: Record<string, unknown>; content: string } | null {
  try {
    const parsed = matter(readFileSync(file, 'utf8'))
    return { data: parsed.data as Record<string, unknown>, content: parsed.content }
  } catch {
    return null
  }
}

let cache: { dir: string; items: CatalogAgent[] } | null = null

/** Index every agent file in the downloaded catalog. Read-only. */
export function scanCatalog(dir: string): CatalogAgent[] {
  if (cache && cache.dir === dir) return cache.items
  const items: CatalogAgent[] = []
  if (!existsSync(dir)) return items
  for (const category of readdirSync(dir)) {
    const catDir = join(dir, category)
    if (!statSync(catDir).isDirectory()) continue
    for (const f of readdirSync(catDir)) {
      if (!f.endsWith('.md')) continue
      const file = join(catDir, f)
      const p = parse(file)
      if (!p || !p.data.name) continue
      const name = String(p.data.name)
      items.push({
        id: `${category}/${basename(f, '.md')}`,
        name,
        category,
        description: cleanDescription(p.data.description),
        tools: cleanTools(p.data.tools),
        model: p.data.model ? String(p.data.model) : undefined,
        path: file
      })
    }
  }
  items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  cache = { dir, items }
  return items
}

/** Keyword search over the catalog, no model call. */
export function searchCatalog(items: CatalogAgent[], query: string, limit = 3): CatalogAgent[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  if (!words.length) return []
  return items
    .map((a) => {
      const hay = `${a.name} ${a.category} ${a.description}`.toLowerCase()
      const nameHits = words.filter((w) => a.name.toLowerCase().includes(w)).length
      return { a, score: words.filter((w) => hay.includes(w)).length + nameHits * 2 }
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map((x) => x.a)
}

export function safeId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

/**
 * Create a team agent from a catalog entry. This is the only place agent files get created.
 * Drops hooks, permission settings and unknown tools; strips example blocks to save tokens.
 */
export function addToTeam(agentsDir: string, entry: CatalogAgent, fallbackModel: string, skillIds: string[] = [], commandIds: string[] = []): TeamAgent {
  const p = parse(entry.path)
  if (!p) throw new Error(`Could not read ${entry.path}`)
  const id = safeId(entry.name)
  const target = join(agentsDir, `${id}.md`)
  if (existsSync(target)) throw new Error(`${id} is already on the team`)
  const body = p.content.replace(/<example>[\s\S]*?<\/example>/gi, '').trim()
  const now = new Date().toISOString()
  const data = {
    name: id,
    description: entry.description,
    tools: entry.tools.join(', '),
    model: normalizeModel(p.data.model, fallbackModel),
    category: entry.category,
    source: `claude-code-templates/${entry.id}.md`,
    skills: skillIds,
    commands: commandIds,
    sourceSha256: createHash('sha256').update(readFileSync(entry.path)).digest('hex'),
    createdAt: now
  }
  mkdirSync(agentsDir, { recursive: true })
  writeFileSync(target, matter.stringify(body + '\n', data), 'utf8')
  return { id, name: id, description: data.description, tools: entry.tools, model: data.model, category: entry.category, source: data.source, createdAt: now, skills: skillIds, commands: commandIds }
}

/** Remove from the team by moving the file aside (never deleted). */
export function removeFromTeam(agentsDir: string, id: string): void {
  const file = join(agentsDir, `${safeId(id)}.md`)
  if (!existsSync(file)) return
  const removed = join(agentsDir, '.removed')
  mkdirSync(removed, { recursive: true })
  renameSync(file, join(removed, `${safeId(id)}-${Date.now()}.md`))
}

export function listTeam(agentsDir: string): TeamAgent[] {
  if (!existsSync(agentsDir)) return []
  return readdirSync(agentsDir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const p = parse(join(agentsDir, f))
      if (!p) return null
      const d = p.data
      return {
        id: basename(f, '.md'),
        name: String(d.name ?? basename(f, '.md')),
        description: String(d.description ?? ''),
        tools: cleanTools(d.tools),
        model: normalizeModel(d.model, 'sonnet'),
        category: String(d.category ?? 'local'),
        source: String(d.source ?? 'local'),
        createdAt: String(d.createdAt ?? ''),
        skills: Array.isArray(d.skills) ? d.skills.map(String) : [],
        commands: Array.isArray(d.commands) ? d.commands.map(String) : []
      } as TeamAgent
    })
    .filter((a): a is TeamAgent => a !== null)
}

/** Raw instructions of a catalog agent, used to see which skills it names. */
export function catalogBody(entry: CatalogAgent): string {
  return parse(entry.path)?.content ?? ''
}

/** Record which catalog skills and commands an agent has. */
export function setAgentSkillIds(agentsDir: string, id: string, skillIds: string[], commandIds: string[] = []): void {
  const file = join(agentsDir, `${safeId(id)}.md`)
  const parsed = matter(readFileSync(file, 'utf8'))
  parsed.data.skills = skillIds
  parsed.data.commands = commandIds
  writeFileSync(file, matter.stringify(parsed.content, parsed.data), 'utf8')
}

export function agentBody(agentsDir: string, id: string): string {
  const p = parse(join(agentsDir, `${safeId(id)}.md`))
  return p ? p.content.trim() : ''
}
