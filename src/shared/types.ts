export interface CatalogAgent {
  id: string
  name: string
  category: string
  description: string
  tools: string[]
  model?: string
  path: string
}

export interface TeamAgent {
  id: string
  name: string
  description: string
  tools: string[]
  model: string
  category: string
  source: string
  createdAt: string
  /** catalog skill ids, e.g. "development/vue-patterns" */
  skills: string[]
  /** catalog command ids, e.g. "security/security-audit" */
  commands: string[]
}

export interface CatalogCommand {
  id: string
  name: string
  category: string
  description: string
  argumentHint: string
  path: string
  /** how many shell lines it would run on its own (removed when copied) */
  shellLines: number
  hadAllowedTools: boolean
}

export interface CommandSuggestion {
  command: CatalogCommand
  score: number
  reason: string
  recommended: boolean
}

export interface CatalogSkill {
  id: string
  name: string
  category: string
  description: string
  dir: string
  files: number
  kb: number
  /** other catalog ids with the same content (shown once, under this id) */
  alsoIn?: string[]
}

export interface SkillSuggestion {
  skill: CatalogSkill
  score: number
  reason: string
  recommended: boolean
}

export type TaskStatus = 'queued' | 'running' | 'waiting_approval' | 'done' | 'failed' | 'cancelled'

export interface LogEntry {
  ts: number
  kind: 'text' | 'tool' | 'result' | 'error' | 'user' | 'system'
  text: string
}

export interface Task {
  id: string
  title: string
  brief: string
  agentId: string
  cwd: string
  status: TaskStatus
  sessionId?: string
  createdAt: number
  updatedAt: number
  log: LogEntry[]
  result?: string
  costUsd: number
  lessonsUsed: string[]
  extraAllowed: string[]
  pendingPrompt?: string
  /** command the agent runs for this task, e.g. "security-audit" */
  command?: string
  commandArgs?: string
}

export type Risk = 'normal' | 'outward' | 'destructive'

export interface Approval {
  id: string
  taskId: string
  agentId: string
  tool: string
  input: unknown
  summary: string
  risk: Risk
  status: 'pending' | 'approved' | 'denied'
  createdAt: number
  decidedAt?: number
  note?: string
  delivered?: boolean
}

export interface Suggestion {
  query: string
  why: string
  matches: CatalogAgent[]
}

export interface ChiefMessage {
  id: string
  role: 'user' | 'chief'
  text: string
  ts: number
  taskIds?: string[]
  suggestions?: Suggestion[]
  pending?: boolean
  costUsd?: number
  inputTokens?: number
}

export interface Lesson {
  id: string
  file: string
  status: 'proposed' | 'active' | 'retired'
  rule: string
  trigger: string
  agents: string[]
  tags: string[]
  source: string
  evidence: string
  created: string
  hits: number
  violations: number
}

export interface Project {
  name: string
  path: string
}

export interface Settings {
  claudePath: string
  chiefModel: string
  agentModel: string
  maxConcurrent: number
  brainPath: string
  projects: Project[]
}

export interface AppState {
  chief: { sessionId?: string; messages: ChiefMessage[]; busy: boolean }
  tasks: Task[]
  approvals: Approval[]
}
