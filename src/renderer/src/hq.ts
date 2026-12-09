import { reactive } from 'vue'
import type { AppState, CatalogAgent, CatalogCommand, CatalogSkill, Lesson, Settings, TeamAgent } from '@shared/types'

export interface BrainData {
  path: string
  lessons: Lesson[]
  proposals: Lesson[]
  standing: string
  chiefMemory: string
}

export const hq = reactive({
  state: { chief: { messages: [], busy: false }, tasks: [], approvals: [] } as AppState,
  settings: null as Settings | null,
  team: [] as TeamAgent[],
  catalog: [] as CatalogAgent[],
  skills: [] as CatalogSkill[],
  commands: [] as CatalogCommand[],
  /** catalog agent being added (skills step open) */
  adding: null as CatalogAgent | null,
  /** team agent whose skills are being changed */
  editing: null as TeamAgent | null,
  brain: null as BrainData | null,
  error: '' as string
})

export const call = <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => window.hq.call<T>(channel, ...args)

export async function refreshTeam(): Promise<void> {
  hq.team = await call<TeamAgent[]>('team:list')
}

export async function refreshBrain(): Promise<void> {
  hq.brain = await call<BrainData>('brain:get')
}

export async function boot(): Promise<void> {
  hq.state = await call<AppState>('state:get')
  hq.settings = await call<Settings>('settings:get')
  await Promise.all([refreshTeam(), refreshBrain()])
  window.hq.onState((s) => (hq.state = s as AppState))
}

export async function safe(fn: () => Promise<unknown>): Promise<void> {
  try {
    hq.error = ''
    await fn()
  } catch (e) {
    hq.error = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
  }
}

/** Same id rule as the main process uses when it creates the agent file. */
export function idOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export function ago(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(ts).toLocaleDateString()
}
