import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'

/**
 * Runs the user's installed `claude` CLI headless. Uses the user's own Claude Code login.
 * Isolation from my-hq v1: no CLAUDE.md files, no user settings, no MCP servers,
 * an explicit tool list, and "dontAsk" so anything not pre-allowed is denied and reported back.
 */
export interface RunOptions {
  claudePath: string
  prompt: string
  cwd: string
  model: string
  tools: string[]
  allowedTools: string[]
  appendSystemPromptFile?: string
  systemPromptFile?: string
  resume?: string
  jsonSchema?: object
  /** This agent's private skills plugin (skills/<agent-id>), if it has skills. */
  pluginDir?: string
  /** One-shot call: nothing saved, nothing to resume (used for the Chief). */
  noSessionPersistence?: boolean
  onText?: (text: string) => void
  onTool?: (name: string, input: unknown) => void
  onSession?: (id: string) => void
}

export interface Denial {
  tool_name: string
  tool_input: unknown
}

export interface RunResult {
  sessionId?: string
  result: string
  isError: boolean
  costUsd: number
  /** all input tokens of the run: fresh + cache writes + cache reads */
  inputTokens: number
  denials: Denial[]
  structured?: unknown
  stderr: string
}

export function buildArgs(o: RunOptions): string[] {
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', o.model,
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--permission-mode', 'dontAsk',
    '--tools', o.tools.join(',')
  ]
  if (o.allowedTools.length) args.push('--allowedTools', o.allowedTools.join(','))
  if (o.systemPromptFile) args.push('--system-prompt-file', o.systemPromptFile)
  if (o.appendSystemPromptFile) args.push('--append-system-prompt-file', o.appendSystemPromptFile)
  if (o.pluginDir) args.push('--plugin-dir', o.pluginDir)
  if (o.noSessionPersistence) args.push('--no-session-persistence')
  if (o.resume) args.push('--resume', o.resume)
  if (o.jsonSchema) args.push('--json-schema', JSON.stringify(o.jsonSchema))
  return args
}

let gitBashCache: string | null | undefined

/**
 * On Windows, claude only offers its Bash tool when it can find Git Bash. If it can't, `--tools Bash`
 * is silently dropped and every shell command the agent tries is reported as a denial.
 * Look for Git Bash in the usual places (including Laragon's bundled Git) and pass it on.
 */
export function findGitBash(): string | null {
  if (process.platform !== 'win32') return null
  if (gitBashCache !== undefined) return gitBashCache
  const candidates = [
    process.env.CLAUDE_CODE_GIT_BASH_PATH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'),
    'C:\\laragon\\bin\\git\\bin\\bash.exe'
  ]
  try {
    // git.exe lives in <git>\cmd or <git>\bin; bash.exe is in <git>\bin.
    for (const g of execFileSync('where', ['git'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter(Boolean)) {
      candidates.push(join(dirname(dirname(g)), 'bin', 'bash.exe'))
    }
  } catch {
    /* git not on PATH */
  }
  gitBashCache = candidates.find((p): p is string => Boolean(p) && existsSync(p as string)) ?? null
  return gitBashCache
}

/** Without Git Bash on Windows, give the agent PowerShell instead of a Bash tool that would not load. */
export function shellFallback(tools: string[], allowed: string[], hasGitBash: boolean): { tools: string[]; allowed: string[] } {
  if (process.platform !== 'win32' || hasGitBash || !tools.includes('Bash')) return { tools, allowed }
  return {
    tools: [...new Set(tools.map((t) => (t === 'Bash' ? 'PowerShell' : t)))],
    allowed: allowed.map((r) => r.replace(/^Bash(?=$|\()/, 'PowerShell'))
  }
}

export function runClaude(o: RunOptions): { proc: ChildProcess; done: Promise<RunResult> } {
  const gitBash = findGitBash()
  const shell = shellFallback(o.tools, o.allowedTools, Boolean(gitBash))
  const proc = spawn(o.claudePath, buildArgs({ ...o, tools: shell.tools, allowedTools: shell.allowed }), {
    cwd: o.cwd,
    env: { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', ...(gitBash ? { CLAUDE_CODE_GIT_BASH_PATH: gitBash } : {}) },
    windowsHide: true
  })
  const done = new Promise<RunResult>((resolve) => {
    let final: RunResult | null = null
    let stderr = ''
    let sessionId: string | undefined
    proc.stderr?.on('data', (d) => (stderr += String(d)).slice(-4000))
    const rl = createInterface({ input: proc.stdout! })
    rl.on('line', (line) => {
      let ev: any
      try {
        ev = JSON.parse(line)
      } catch {
        return
      }
      if (ev.session_id && ev.session_id !== sessionId) {
        sessionId = ev.session_id
        o.onSession?.(ev.session_id)
      }
      if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
        for (const block of ev.message.content) {
          if (block.type === 'text' && block.text?.trim()) o.onText?.(block.text)
          if (block.type === 'tool_use') o.onTool?.(block.name, block.input)
        }
      }
      if (ev.type === 'result') {
        final = {
          sessionId: ev.session_id ?? sessionId,
          result: typeof ev.result === 'string' ? ev.result : '',
          isError: Boolean(ev.is_error) || (ev.subtype && ev.subtype !== 'success'),
          costUsd: Number(ev.total_cost_usd ?? 0),
          inputTokens: Number(ev.usage?.input_tokens ?? 0) + Number(ev.usage?.cache_creation_input_tokens ?? 0) + Number(ev.usage?.cache_read_input_tokens ?? 0),
          denials: Array.isArray(ev.permission_denials) ? ev.permission_denials : [],
          structured: ev.structured_output,
          stderr: ''
        }
      }
    })
    proc.on('error', (err) => {
      resolve({ sessionId, result: '', isError: true, costUsd: 0, inputTokens: 0, denials: [], stderr: `Could not start claude: ${err.message}` })
    })
    proc.on('close', (code) => {
      if (final) return resolve({ ...final, stderr })
      resolve({ sessionId, result: '', isError: true, costUsd: 0, inputTokens: 0, denials: [], stderr: stderr || `claude exited with code ${code}` })
    })
    proc.stdin?.end(o.prompt)
  })
  return { proc, done }
}
