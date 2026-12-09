import type { Risk } from '@shared/types'

/** Built-in tools an agent may ever have. Anything else in a catalog file is dropped. */
export const KNOWN_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'NotebookEdit', 'Bash', 'WebSearch', 'WebFetch', 'TodoWrite']

export const DEFAULT_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'WebSearch', 'WebFetch']

/** Tools that run without asking: reading, editing inside the task folder, and safe checks. */
const AUTO_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'NotebookEdit', 'WebSearch', 'WebFetch', 'TodoWrite']

const AUTO_BASH = [
  'echo:*', 'ls:*', 'dir:*', 'cat:*', 'type:*', 'pwd', 'mkdir:*', 'head:*', 'tail:*', 'grep:*', 'find:*', 'where:*',
  'git status:*', 'git diff:*', 'git log:*', 'git show:*', 'git branch:*',
  'npm install:*', 'npm ci:*', 'npm test:*', 'npm run:*',
  'npx vitest:*', 'npx tsc:*', 'npx vue-tsc:*', 'npx vite:*', 'npx eslint:*', 'npx electron-vite:*', 'php artisan test:*', 'composer test:*', 'pytest:*'
]

/** The --allowedTools list for an agent: auto tools it has, plus safe Bash patterns when it has Bash. */
export function allowedFor(agentTools: string[], extra: string[] = []): string[] {
  const out = AUTO_TOOLS.filter((t) => agentTools.includes(t))
  if (agentTools.includes('Bash')) out.push(...AUTO_BASH.map((p) => `Bash(${p})`))
  return [...new Set([...out, ...extra])]
}

/** Normalise a tool list from a catalog file to known built-in tools. */
export function cleanTools(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' ? raw.split(',') : []
  const names = list.map((t) => t.trim()).filter(Boolean).map((t) => (t === 'MultiEdit' ? 'Edit' : t))
  const kept = [...new Set(names.filter((t) => KNOWN_TOOLS.includes(t)))]
  return kept.length ? kept : [...DEFAULT_TOOLS]
}

const OUTWARD = [
  /\bgit\s+push\b/i, /\bnpm\s+publish\b/i, /\b(vercel|netlify|firebase|fly|heroku)\b.*\b(deploy|--prod)\b/i,
  /\bgh\s+(pr|issue|release|repo)\s+(create|merge|comment|delete)\b/i, /\bcurl\b.*-X\s*(POST|PUT|PATCH|DELETE)/i,
  /\b(ssh|scp|rsync|sftp|ftp)\b/i, /\b(sendmail|mailx?|Send-MailMessage)\b/i, /\bdocker\s+push\b/i
]

const DESTRUCTIVE = [
  /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, /\bRemove-Item\b.*-Recurse/i, /\b(del|rd|rmdir)\s+\/[sq]/i,
  /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+.*--force|branch\s+-D)/i, /\bdrop\s+(table|database|schema)\b/i,
  /\btruncate\s+table\b/i, /\bformat\s+[a-z]:/i, /\bmigrate:(fresh|reset|rollback)\b/i
]

export function classifyRisk(tool: string, input: unknown): Risk {
  if (tool !== 'Bash' && tool !== 'PowerShell') return 'normal'
  const cmd = String((input as { command?: string })?.command ?? '')
  if (DESTRUCTIVE.some((r) => r.test(cmd))) return 'destructive'
  if (OUTWARD.some((r) => r.test(cmd))) return 'outward'
  return 'normal'
}

/** One-line description of a tool call for the approvals list. */
export function summarize(tool: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>
  if (typeof i.command === 'string') return i.command
  if (typeof i.file_path === 'string') return `${tool} ${i.file_path}`
  if (typeof i.url === 'string') return `${tool} ${i.url}`
  return `${tool} ${JSON.stringify(i).slice(0, 200)}`
}

/** The exact permission rule granted when the user approves one call. */
export function ruleFor(tool: string, input: unknown): string {
  const cmd = (input as { command?: string })?.command
  if ((tool === 'Bash' || tool === 'PowerShell') && typeof cmd === 'string') return `${tool}(${cmd})`
  return tool
}

const SECRET = [
  /sk-[A-Za-z0-9_-]{16,}/, /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /AKIA[0-9A-Z]{16}/,
  /xox[abpr]-[A-Za-z0-9-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*\S{6,}/i
]

export function hasSecret(text: string): boolean {
  return SECRET.some((r) => r.test(text))
}
