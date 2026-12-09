import type { ChiefMessage, Task } from '@shared/types'

/**
 * The Chief never resumes a session, so it never re-reads the whole chat.
 * Each message gets a small, capped context instead:
 * - working memory from the brain (one-line notes the Chief chose to keep),
 * - the last few chat turns, each cut short,
 * - one line per recent task.
 * The total is capped, so message 200 costs about the same as message 2.
 */
export const LIMITS = {
  recentTurns: 4,
  turnChars: 400,
  tasks: 8,
  memoryLines: 20,
  totalChars: 6000
}

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s).replace(/\s+/g, ' ').trim()

export function buildChiefContext(input: { memory: string[]; messages: ChiefMessage[]; tasks: Task[] }): string {
  const parts: string[] = []
  const memory = input.memory.slice(-LIMITS.memoryLines)
  if (memory.length) parts.push(`## Working memory (your notes from earlier)\n${memory.join('\n')}`)

  const turns = input.messages.filter((m) => !m.pending && m.text.trim()).slice(-LIMITS.recentTurns)
  if (turns.length) parts.push(`## Last messages\n${turns.map((m) => `${m.role === 'user' ? 'User' : 'Chief'}: ${clip(m.text, LIMITS.turnChars)}`).join('\n')}`)

  const tasks = input.tasks.slice(0, LIMITS.tasks)
  if (tasks.length) parts.push(`## Recent tasks (newest first)\n${tasks.map((t) => `- ${t.agentId}: ${clip(t.title, 80)} [${t.status}]${t.result ? ` -> ${clip(t.result, 120)}` : ''}`).join('\n')}`)

  let text = parts.join('\n\n')
  if (text.length > LIMITS.totalChars) text = text.slice(text.length - LIMITS.totalChars)
  return text
}
