import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Approval, ChiefMessage, Suggestion, Task, TeamAgent } from '@shared/types'
import { Brain, extractLessons } from './brain'
import { agentBody, listTeam, scanCatalog, searchCatalog } from './catalog'
import { runClaude, type Denial } from './claude'
import { allowedFor, classifyRisk, ruleFor, summarize } from './policy'
import { agentPluginDir } from './skills'
import { buildChiefContext } from './chiefContext'
import { expandCommand, parseCommandCall, readAgentCommand } from './commands'
import { Store, uid } from './store'

const CHIEF_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'What you say to the user. Short.' },
    assignments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          agent: { type: 'string', description: 'id of an agent on the team' },
          title: { type: 'string' },
          brief: { type: 'string', description: 'Complete brief: goal, folder and files, constraints, what done looks like' },
          project: { type: 'string', description: 'project name from the list' },
          command: { type: 'string', description: 'Optional: one of that agent\'s commands with arguments, e.g. "/security-audit src/api". Only commands listed for that agent.' }
        },
        required: ['agent', 'title', 'brief', 'project']
      }
    },
    suggest_hires: {
      type: 'array',
      description: 'When no team agent fits: keywords to search the agent catalog for',
      items: { type: 'object', properties: { query: { type: 'string' }, why: { type: 'string' } }, required: ['query', 'why'] }
    },
    memory: {
      type: 'string',
      description: 'One short line worth remembering for later messages (a decision, the current focus, an open question). Empty if nothing new. You do not see the full chat history, only these notes and the last few messages.'
    },
    standing_rules: {
      type: 'array',
      description: 'Standing instructions the user just gave that should apply to all future work',
      items: { type: 'string' }
    }
  },
  required: ['reply', 'assignments']
}

interface ChiefOutput {
  reply: string
  assignments: { agent: string; title: string; brief: string; project: string; command?: string }[]
  suggest_hires?: { query: string; why: string }[]
  standing_rules?: string[]
  memory?: string
}

const REPORT_RULES = `# How to work in my-hq v2
- You were assigned this task by the Chief. Do the work yourself in the working folder; do not hand it off.
- Tools that send, publish, push, deploy or delete are not pre-approved. If you need one, call it once; the user will see it in the Approvals inbox and you will be resumed with the answer. Never try to get around a denial another way.
- End with a short report: what you did, files changed, what is not done or not verified.
- If you hit a real mistake or learned something the team must not repeat, add up to 2 lines at the very end, exactly in this form:
  LESSON: when <situation> -> <rule to follow>
  Only real, reusable lessons. No secrets, tokens or personal data.`

export class HQ {
  brain: Brain
  private procs = new Map<string, ChildProcess>()
  private chiefProc: ChildProcess | null = null

  constructor(public store: Store, private notify: (title: string, body: string) => void) {
    this.brain = new Brain(store.settings.brainPath)
  }

  get team(): TeamAgent[] {
    return listTeam(this.store.paths.agents)
  }

  private task(id: string): Task {
    const t = this.store.state.tasks.find((x) => x.id === id)
    if (!t) throw new Error('Task not found')
    return t
  }

  private push(t: Task, kind: Task['log'][number]['kind'], text: string): void {
    t.log.push({ ts: Date.now(), kind, text })
    t.updatedAt = Date.now()
    this.store.changed()
  }

  private projectPath(name: string): string {
    const p = this.store.settings.projects.find((x) => x.name.toLowerCase() === String(name).toLowerCase())
    return p?.path ?? this.store.settings.projects[0]?.path ?? join(this.store.paths.root, 'workspace')
  }

  // ---------- Chief ----------

  private chiefPrompt(): string {
    const team = this.team
    const teamText = team.length
      ? team
          .map((a) => {
            const cmds = a.commands.length ? ` [commands: ${a.commands.map((c) => '/' + c.split('/').pop()).join(', ')}]` : ''
            return `- ${a.id}: ${a.description.slice(0, 220)}${cmds}`
          })
          .join('\n')
      : '(nobody yet: the user has not added any agents)'
    const projects = this.store.settings.projects.map((p) => `- ${p.name}: ${p.path}`).join('\n')
    return `You are the Chief of my-hq v2, the user's AI team. The user talks only to you.
You assign; you never do the team's work yourself and you have no tools.

Your team (only these agents exist):
${teamText}

Projects (working folders):
${projects}

Rules:
- For every piece of work, create an assignment for the best-fitting team agent with a complete brief: goal, folder and files, constraints, and what done looks like. Independent pieces become separate assignments.
- Never assign to an agent not on the team. If nobody fits, make no assignment for that piece, tell the user, and add suggest_hires with catalog search keywords (e.g. "laravel", "security audit"). The user decides who to hire.
- Some agents have commands (ready-made procedures, listed in brackets). When one fits the job, set "command" on that assignment, e.g. "/security-audit src/api". Never use a command that agent does not have.
- Questions you can answer from this conversation: just reply, no assignment.
- Ask the user only when it matters: sending, publishing, deploying, deleting, spending money, or a real product choice.
- If the user states a lasting preference ("always...", "never...", "from now on..."), put it in standing_rules.
- You do not see the whole chat. You get your working-memory notes, the last few messages and recent tasks. If something worth remembering came up (a decision, the current focus, an open question), put one short line in "memory". If you need older context you do not have, ask the user briefly.
- Keep reply short: outcome first.

${this.brain.standing()}`
  }

  async chiefSend(text: string): Promise<void> {
    const st = this.store.state
    const userMsg: ChiefMessage = { id: uid('m'), role: 'user', text, ts: Date.now() }
    st.chief.messages.push(userMsg)

    // Rule-first routing: "@agent-id do this" goes straight to that agent. No tokens spent.
    const direct = text.match(/^@([a-z0-9-]+)\s+([\s\S]+)/i)
    if (direct) {
      const agent = this.team.find((a) => a.id === direct[1].toLowerCase())
      if (agent) {
        // "@agent /command args" runs one of that agent's commands.
        const call = parseCommandCall(direct[2])
        const t = call
          ? this.createTask(agent.id, `/${call.name} ${call.args}`.trim().slice(0, 70), call.args || `Run /${call.name}`, this.projectPath(''), `/${call.name} ${call.args}`)
          : this.createTask(agent.id, direct[2].slice(0, 70), direct[2], this.projectPath(''))
        st.chief.messages.push({ id: uid('m'), role: 'chief', text: `Sent to ${agent.id}.`, ts: Date.now(), taskIds: [t.id] })
        this.store.changed()
        return
      }
    }
    if (st.chief.busy) {
      st.chief.messages.push({ id: uid('m'), role: 'chief', text: 'Still working on your last message. Send this again in a moment.', ts: Date.now() })
      this.store.changed()
      return
    }

    const pending: ChiefMessage = { id: uid('m'), role: 'chief', text: '…', ts: Date.now(), pending: true }
    st.chief.messages.push(pending)
    st.chief.busy = true
    this.store.changed()

    const promptFile = join(this.store.paths.prompts, 'chief.md')
    writeFileSync(promptFile, this.chiefPrompt(), 'utf8')
    // Stateless: a fresh call every message, never --resume. The Chief gets a small capped context
    // (brain working memory + last few turns + recent tasks), so cost stays flat as the chat grows.
    const earlier = st.chief.messages.slice(0, -2) // exclude this message and the pending reply
    const context = buildChiefContext({ memory: this.brain.chiefMemory(), messages: earlier, tasks: st.tasks })
    const prompt = `${context ? `${context}\n\n` : ''}## New message from the user\n${text}`
    const run = runClaude({
      claudePath: this.store.settings.claudePath,
      prompt,
      cwd: this.store.paths.data,
      model: this.store.settings.chiefModel,
      tools: [],
      allowedTools: [],
      systemPromptFile: promptFile,
      noSessionPersistence: true,
      jsonSchema: CHIEF_SCHEMA
    })
    this.chiefProc = run.proc
    const res = await run.done
    this.chiefProc = null
    st.chief.busy = false
    pending.pending = false
    pending.costUsd = res.costUsd
    pending.inputTokens = res.inputTokens

    let out: ChiefOutput | null = null
    if (res.structured && typeof res.structured === 'object') out = res.structured as ChiefOutput
    else {
      try {
        out = JSON.parse(res.result.replace(/^```(json)?|```$/g, '').trim())
      } catch {
        out = null
      }
    }
    if (!out) {
      pending.text = res.isError ? `The Chief could not answer. ${res.stderr.slice(0, 400) || res.result}` : res.result || 'No answer.'
      this.store.changed()
      return
    }

    const taskIds: string[] = []
    const notes: string[] = []
    for (const a of out.assignments ?? []) {
      const agent = this.team.find((x) => x.id === a.agent)
      if (!agent) {
        notes.push(`(Skipped "${a.title}": ${a.agent} is not on the team.)`)
        continue
      }
      taskIds.push(this.createTask(agent.id, a.title, a.brief, this.projectPath(a.project), a.command).id)
    }
    for (const rule of out.standing_rules ?? []) if (this.brain.addStanding(rule)) notes.push(`Saved to brain: "${rule}"`)
    if (out.memory?.trim()) this.brain.addChiefMemory(out.memory)
    const suggestions: Suggestion[] = (out.suggest_hires ?? []).map((s) => ({
      query: s.query,
      why: s.why,
      matches: searchCatalog(scanCatalog(this.store.paths.catalog), s.query, 3).filter((m) => !this.team.some((t) => t.id === m.name))
    }))
    pending.text = [out.reply, ...notes].filter(Boolean).join('\n\n')
    pending.taskIds = taskIds
    pending.suggestions = suggestions.filter((s) => s.matches.length)
    this.store.changed()
  }

  stopChief(): void {
    this.chiefProc?.kill()
  }

  resetChief(): void {
    this.store.state.chief = { messages: [], busy: false }
    this.store.changed()
  }

  // ---------- Tasks ----------

  createTask(agentId: string, title: string, brief: string, cwd: string, command?: string): Task {
    if (!existsSync(cwd)) mkdirSync(cwd, { recursive: true })
    const call = command ? parseCommandCall(command) : null
    const t: Task = {
      id: uid('t'),
      title: title.trim() || brief.slice(0, 60),
      brief,
      agentId,
      cwd,
      status: 'queued',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      log: [],
      costUsd: 0,
      lessonsUsed: [],
      extraAllowed: [],
      command: call?.name,
      commandArgs: call?.args
    }
    this.store.state.tasks.unshift(t)
    this.store.changed()
    this.pump()
    return t
  }

  private running(): number {
    return this.store.state.tasks.filter((t) => t.status === 'running').length
  }

  /** Start queued tasks up to the concurrency limit, oldest first. */
  private pump(): void {
    const queued = this.store.state.tasks.filter((t) => t.status === 'queued').reverse()
    for (const t of queued) {
      if (this.running() >= this.store.settings.maxConcurrent) break
      void this.run(t)
    }
  }

  private async run(t: Task, followUp?: string): Promise<void> {
    const agent = this.team.find((a) => a.id === t.agentId)
    if (!agent) {
      t.status = 'failed'
      this.push(t, 'error', `${t.agentId} is no longer on the team.`)
      return
    }
    t.status = 'running'
    let prompt: string
    if (followUp) {
      prompt = followUp
    } else if (t.pendingPrompt) {
      prompt = t.pendingPrompt
    } else {
      const { text, ids } = this.brain.brief(agent.id, `${t.title} ${t.brief}`)
      t.lessonsUsed = ids
      const skillNote = agent.skills.length
        ? `\n\n# Your skills\nYou have these skills (load one with the Skill tool when the task matches it): ${agent.skills.map((s) => s.split('/').pop()).join(', ')}.`
        : ''
      const sys = `${agentBody(this.store.paths.agents, agent.id)}${skillNote}\n\n${REPORT_RULES}\n\n${text}`
      writeFileSync(join(this.store.paths.prompts, `${t.id}.md`), sys, 'utf8')
      prompt = `Task: ${t.title}\n\n${t.brief}\n\nWorking folder: ${t.cwd}`
      if (t.command) {
        const tpl = readAgentCommand(agentPluginDir(this.store.paths.skills, agent.id), t.command)
        if (tpl) {
          prompt = `Task: ${t.title}\n\nRun the procedure /${t.command} below${t.commandArgs ? ` with arguments: ${t.commandArgs}` : ''}.\n\n# /${t.command}\n${expandCommand(tpl, t.commandArgs ?? '')}\n\n# Brief from the Chief\n${t.brief}\n\nWorking folder: ${t.cwd}`
          this.push(t, 'system', `Command: /${t.command} ${t.commandArgs ?? ''}`.trim())
        } else {
          this.push(t, 'system', `${agent.id} has no /${t.command} command; working from the brief only.`)
        }
      }
      if (ids.length) this.push(t, 'system', `Brain: ${ids.length} lesson(s) applied.`)
    }
    const resuming = Boolean(followUp || t.pendingPrompt)
    t.pendingPrompt = undefined
    this.push(t, 'system', resuming ? 'Resumed.' : 'Started.')

    const sysFile = join(this.store.paths.prompts, `${t.id}.md`)
    // Skills: only this agent's own plugin folder, loaded through the Skill tool.
    const pluginDir = agentPluginDir(this.store.paths.skills, agent.id)
    const tools = pluginDir ? [...agent.tools, 'Skill'] : agent.tools
    const run = runClaude({
      claudePath: this.store.settings.claudePath,
      prompt,
      cwd: t.cwd,
      model: agent.model || this.store.settings.agentModel,
      tools,
      allowedTools: allowedFor(agent.tools, [...t.extraAllowed, ...(pluginDir ? ['Skill'] : [])]),
      pluginDir,
      appendSystemPromptFile: existsSync(sysFile) ? sysFile : undefined,
      resume: t.sessionId,
      onSession: (id) => (t.sessionId = id),
      onText: (s) => this.push(t, 'text', s),
      onTool: (name, input) => this.push(t, 'tool', summarize(name, input))
    })
    this.procs.set(t.id, run.proc)
    const res = await run.done
    this.procs.delete(t.id)
    if ((t.status as string) === 'cancelled') return this.pump() // set by cancel() while awaiting

    t.costUsd += res.costUsd
    if (res.sessionId) t.sessionId = res.sessionId
    if (res.isError && !res.denials.length) {
      t.status = 'failed'
      this.push(t, 'error', res.stderr.slice(0, 800) || res.result || 'Failed.')
    } else if (res.denials.length) {
      const last = t.log[t.log.length - 1]
      if (res.result && !(last?.kind === 'text' && last.text.trim() === res.result.trim())) this.push(t, 'text', res.result)
      this.addApprovals(t, res.denials)
    } else {
      t.status = 'done'
      t.result = res.result
      // The final report usually arrives as the last text block too: mark that one instead of repeating it.
      const last = t.log[t.log.length - 1]
      if (last?.kind === 'text' && last.text.trim() === res.result.trim()) last.kind = 'result'
      else this.push(t, 'result', res.result)
      this.notify('Task done', `${t.agentId}: ${t.title}`)
    }
    if (res.result) this.captureLessons(t, res.result)
    if (t.status === 'done' || t.status === 'failed') this.brain.log(`[${t.status}] ${t.agentId}: ${t.title} (${t.cwd})`)
    this.store.changed()
    this.pump()
  }

  private captureLessons(t: Task, report: string): void {
    for (const l of extractLessons(report)) {
      const r = this.brain.propose({ ...l, agents: [t.agentId], source: `task ${t.id}`, evidence: t.title })
      if (r.kind === 'proposed') this.push(t, 'system', `Lesson proposed for the brain: ${l.rule}`)
      if (r.kind === 'repeat') this.push(t, 'system', `Repeated an existing lesson (${r.id}). It was counted as a violation.`)
    }
  }

  private addApprovals(t: Task, denials: Denial[]): void {
    const seen = new Set<string>()
    for (const d of denials) {
      const key = `${d.tool_name}:${JSON.stringify(d.tool_input)}`
      if (seen.has(key)) continue
      seen.add(key)
      const a: Approval = {
        id: uid('a'),
        taskId: t.id,
        agentId: t.agentId,
        tool: d.tool_name,
        input: d.tool_input,
        summary: summarize(d.tool_name, d.tool_input),
        risk: classifyRisk(d.tool_name, d.tool_input),
        status: 'pending',
        createdAt: Date.now()
      }
      this.store.state.approvals.unshift(a)
    }
    t.status = 'waiting_approval'
    this.push(t, 'system', `Waiting for your approval (${seen.size}).`)
    this.notify('Approval needed', `${t.agentId}: ${t.title}`)
  }

  decide(approvalId: string, approve: boolean, note?: string): void {
    const a = this.store.state.approvals.find((x) => x.id === approvalId)
    if (!a || a.status !== 'pending') return
    a.status = approve ? 'approved' : 'denied'
    a.decidedAt = Date.now()
    a.note = note
    const t = this.task(a.taskId)
    if (approve) t.extraAllowed.push(ruleFor(a.tool, a.input))
    if (!approve && note?.trim()) {
      const r = this.brain.propose({ rule: note.trim(), trigger: `asking to run "${a.summary.slice(0, 80)}"`, agents: [a.agentId], source: 'user denial', evidence: a.summary })
      if (r.kind === 'proposed') this.push(t, 'system', 'Your reason was saved to the brain inbox as a lesson.')
    }
    this.store.changed()

    const open = this.store.state.approvals.filter((x) => x.taskId === t.id && x.status === 'pending')
    if (open.length || t.status !== 'waiting_approval') return
    const decided = this.store.state.approvals.filter((x) => x.taskId === t.id && x.status !== 'pending' && !x.delivered)
    for (const x of decided) x.delivered = true
    const ok = decided.filter((x) => x.status === 'approved').map((x) => `- ${x.summary}`)
    const no = decided.filter((x) => x.status === 'denied').map((x) => `- ${x.summary}${x.note ? ` (reason: ${x.note})` : ''}`)
    const msg = [
      ok.length ? `The user approved these. Run them now exactly as written:\n${ok.join('\n')}` : '',
      no.length ? `The user denied these. Do not run them or work around them:\n${no.join('\n')}` : '',
      'Then continue the task and finish with your report.'
    ].filter(Boolean).join('\n\n')
    t.status = 'queued'
    t.pendingPrompt = msg
    this.store.changed()
    this.pump()
  }

  followUp(taskId: string, text: string): void {
    const t = this.task(taskId)
    if (t.status === 'running') throw new Error('Task is running. Wait or stop it first.')
    this.push(t, 'user', text)
    t.status = 'queued'
    t.pendingPrompt = text
    this.store.changed()
    this.pump()
  }

  retry(taskId: string): void {
    const t = this.task(taskId)
    if (t.status === 'running') return
    t.status = 'queued'
    t.pendingPrompt = t.sessionId ? 'Continue the task from where you stopped and finish with your report.' : undefined
    this.store.changed()
    this.pump()
  }

  cancel(taskId: string): void {
    const t = this.task(taskId)
    t.status = 'cancelled'
    this.procs.get(taskId)?.kill()
    for (const a of this.store.state.approvals) if (a.taskId === taskId && a.status === 'pending') a.status = 'denied'
    this.push(t, 'system', 'Stopped by you.')
  }

  /** User marks a mistake on a task: becomes a lesson proposal. */
  mistake(taskId: string, note: string): string {
    const t = this.task(taskId)
    const r = this.brain.propose({ rule: note, agents: [t.agentId], source: 'user feedback', evidence: t.title })
    if (r.kind === 'proposed') this.push(t, 'system', 'Feedback saved to the brain inbox as a lesson.')
    if (r.kind === 'repeat') this.push(t, 'system', `This mistake repeats lesson ${r.id}; it was counted as a violation.`)
    return r.kind
  }

  clearFinished(): void {
    const st = this.store.state
    st.tasks = st.tasks.filter((t) => !['done', 'cancelled', 'failed'].includes(t.status))
    const ids = new Set(st.tasks.map((t) => t.id))
    st.approvals = st.approvals.filter((a) => ids.has(a.taskId))
    this.store.changed()
  }
}
