import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import matter from 'gray-matter'
import type { CatalogCommand } from '@shared/types'
import { cleanDescription } from './catalog'

/**
 * Commands from claude-code-templates are prompt templates (/name args).
 * Two parts are unsafe as shipped and are removed when a command is given to an agent:
 * - `allowed-tools` in the frontmatter pre-approves tools (e.g. Bash) and would skip the Approvals inbox;
 * - !`shell` lines run a shell command automatically before the agent even reads the prompt.
 * The app expands the cleaned template itself, so nothing runs until the agent asks and the normal gate applies.
 */
const SHELL_INLINE = /!`([^`\n]+)`/g

let cache: { dir: string; items: CatalogCommand[] } | null = null

export function scanCommands(dir: string): CatalogCommand[] {
  if (cache && cache.dir === dir) return cache.items
  const items: CatalogCommand[] = []
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.md')) {
        try {
          const text = readFileSync(p, 'utf8')
          const { data } = matter(text)
          const rel = relative(dir, p).replace(/\.md$/, '').split(/[\\/]/)
          items.push({
            id: rel.join('/'),
            name: basename(p, '.md'),
            category: rel[0],
            description: cleanDescription(data.description),
            argumentHint: String(data['argument-hint'] ?? ''),
            path: p,
            shellLines: (text.match(SHELL_INLINE) ?? []).length,
            hadAllowedTools: data['allowed-tools'] !== undefined
          })
        } catch {
          /* unreadable: skip */
        }
      }
    }
  }
  if (existsSync(dir)) walk(dir)
  items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  cache = { dir, items }
  return items
}

/** Strip permission grants and auto-run shell lines. Shell lines become plain suggestions. */
export function sanitizeCommand(text: string): string {
  const parsed = matter(text)
  const keep: Record<string, unknown> = {}
  if (parsed.data.description) keep.description = parsed.data.description
  if (parsed.data['argument-hint']) keep['argument-hint'] = parsed.data['argument-hint']
  const body = parsed.content
    .replace(SHELL_INLINE, (_m, cmd: string) => `(check with \`${cmd.trim()}\` if needed)`)
    .replace(/^```!\s*$[\s\S]*?^```\s*$/gm, '(shell block removed)')
  return matter.stringify(body, keep)
}

/** Fill $ARGUMENTS and $1..$9 the way Claude Code does. */
export function expandCommand(template: string, args: string): string {
  const body = matter(template).content
  const parts = args.trim() ? args.trim().split(/\s+/) : []
  return body
    .replace(/\$ARGUMENTS/g, args.trim())
    .replace(/\$([1-9])\b/g, (_m, i: string) => parts[Number(i) - 1] ?? '')
    .trim()
}

/** Copy the cleaned commands into the agent's private folder (next to its skills). */
export function writeAgentCommands(kitDir: string, chosen: CatalogCommand[]): void {
  const dir = join(kitDir, 'commands')
  mkdirSync(dir, { recursive: true })
  for (const c of chosen) writeFileSync(join(dir, `${c.name}.md`), sanitizeCommand(readFileSync(c.path, 'utf8')), 'utf8')
}

export function readAgentCommand(kitDir: string | undefined, name: string): string | null {
  if (!kitDir) return null
  const f = join(kitDir, 'commands', `${name.replace(/^\//, '').replace(/[^a-z0-9-]/gi, '')}.md`)
  return existsSync(f) ? readFileSync(f, 'utf8') : null
}

/** "/security-audit src/api" -> { name, args } */
export function parseCommandCall(text: string): { name: string; args: string } | null {
  const m = text.trim().match(/^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i)
  return m ? { name: m[1].toLowerCase(), args: (m[2] ?? '').trim() } : null
}
