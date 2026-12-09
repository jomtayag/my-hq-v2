import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppState, Settings } from '@shared/types'

export interface Paths {
  root: string
  data: string
  agents: string
  catalog: string
  skillCatalog: string
  commandCatalog: string
  skills: string
  prompts: string
}

export function makePaths(root: string): Paths {
  const data = join(root, 'data')
  return {
    root,
    data,
    agents: join(root, 'agents'),
    catalog: join(root, 'vendor', 'claude-code-templates', 'cli-tool', 'components', 'agents'),
    skillCatalog: join(root, 'vendor', 'claude-code-templates', 'cli-tool', 'components', 'skills'),
    commandCatalog: join(root, 'vendor', 'claude-code-templates', 'cli-tool', 'components', 'commands'),
    skills: join(root, 'skills'),
    prompts: join(data, 'prompts')
  }
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Write via a temp file and rename, so a crash never leaves half a file. */
export function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  renameSync(tmp, file)
}

export function defaultSettings(paths: Paths): Settings {
  return {
    claudePath: 'claude',
    chiefModel: 'haiku', // routing and short replies; switch to sonnet in Settings if briefs get weak
    agentModel: 'sonnet',
    maxConcurrent: 2,
    brainPath: join(paths.root, 'brain'),
    projects: [{ name: 'workspace', path: join(paths.root, 'workspace') }]
  }
}

export class Store extends EventEmitter {
  state: AppState
  settings: Settings
  private timer: NodeJS.Timeout | null = null
  private stateFile: string
  private settingsFile: string

  constructor(public paths: Paths) {
    super()
    for (const d of [paths.data, paths.agents, paths.prompts]) mkdirSync(d, { recursive: true })
    this.stateFile = join(paths.data, 'state.json')
    this.settingsFile = join(paths.data, 'settings.json')
    this.state = readJson<AppState>(this.stateFile, { chief: { messages: [], busy: false }, tasks: [], approvals: [] })
    this.state.chief.busy = false
    // Anything that was running when the app closed cannot still be running.
    for (const t of this.state.tasks) {
      if (t.status === 'running' || t.status === 'queued') {
        t.status = 'failed'
        t.log.push({ ts: Date.now(), kind: 'error', text: 'The app closed while this task was running. Use Retry or send a follow-up.' })
      }
    }
    for (const m of this.state.chief.messages) m.pending = false
    this.settings = { ...defaultSettings(paths), ...readJson<Partial<Settings>>(this.settingsFile, {}) }
    for (const p of this.settings.projects) if (!existsSync(p.path) && p.name === 'workspace') mkdirSync(p.path, { recursive: true })
    this.flush()
  }

  /** Mark the state changed: tell the UI now, save to disk shortly after. */
  changed(): void {
    this.emit('changed')
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, 300)
  }

  flush(): void {
    for (const t of this.state.tasks) if (t.log.length > 400) t.log = t.log.slice(-400)
    writeJsonAtomic(this.stateFile, this.state)
  }

  saveSettings(next: Partial<Settings>): Settings {
    this.settings = { ...this.settings, ...next }
    writeJsonAtomic(this.settingsFile, this.settings)
    return this.settings
  }
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}
