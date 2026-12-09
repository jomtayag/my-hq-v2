<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CatalogAgent, CatalogCommand, CatalogSkill, CommandSuggestion, SkillSuggestion, TeamAgent } from '@shared/types'
import { call, hq, refreshTeam, safe } from '../hq'

/**
 * One modal for both flows:
 * - adding a catalog agent (hq.adding): suggest skills and commands first, the agent is created only on confirm;
 * - changing an existing team agent's kit (hq.editing).
 */
const loading = ref(false)
const skillSugs = ref<SkillSuggestion[]>([])
const cmdSugs = ref<CommandSuggestion[]>([])
const pickedSkills = ref<Set<string>>(new Set())
const pickedCmds = ref<Set<string>>(new Set())
const qSkill = ref('')
const qCmd = ref('')
const busy = ref(false)

const agent = computed<CatalogAgent | TeamAgent | null>(() => hq.adding ?? hq.editing)
const isAdd = computed(() => Boolean(hq.adding))
const catalogId = computed(() => {
  if (hq.adding) return hq.adding.id
  const m = (hq.editing?.source ?? '').match(/^claude-code-templates\/(.+)\.md$/)
  return m ? m[1] : ''
})

watch(
  agent,
  async (a) => {
    skillSugs.value = []
    cmdSugs.value = []
    qSkill.value = ''
    qCmd.value = ''
    pickedSkills.value = new Set(hq.editing?.skills ?? [])
    pickedCmds.value = new Set(hq.editing?.commands ?? [])
    if (!a) return
    loading.value = true
    await safe(async () => {
      if (!hq.skills.length) hq.skills = await call<CatalogSkill[]>('skills:list')
      if (!hq.commands.length) hq.commands = await call<CatalogCommand[]>('commands:list')
      if (catalogId.value) {
        ;[skillSugs.value, cmdSugs.value] = await Promise.all([
          call<SkillSuggestion[]>('skills:suggest', catalogId.value),
          call<CommandSuggestion[]>('commands:suggest', catalogId.value)
        ])
      }
      // Recommended ones first (stable sort keeps best-first order inside each group).
      skillSugs.value = [...skillSugs.value].sort((a, b) => Number(b.recommended) - Number(a.recommended))
      cmdSugs.value = [...cmdSugs.value].sort((a, b) => Number(b.recommended) - Number(a.recommended))
      if (isAdd.value) {
        for (const s of skillSugs.value) if (s.recommended) pickedSkills.value.add(s.skill.id)
        for (const c of cmdSugs.value) if (c.recommended) pickedCmds.value.add(c.command.id)
      }
    })
    loading.value = false
  },
  { immediate: true }
)

function search<T extends { id: string; name: string; category: string; description: string }>(list: T[], q: string, exclude: Set<string>): T[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return list.filter((x) => !exclude.has(x.id) && words.every((w) => `${x.name} ${x.category} ${x.description}`.toLowerCase().includes(w))).slice(0, 25)
}
const skillResults = computed(() => search(hq.skills, qSkill.value, new Set(skillSugs.value.map((s) => s.skill.id))))
const cmdResults = computed(() => search(hq.commands, qCmd.value, new Set(cmdSugs.value.map((c) => c.command.id))))
const extraSkills = computed(() => hq.skills.filter((s) => pickedSkills.value.has(s.id) && !skillSugs.value.some((x) => x.skill.id === s.id)))
const extraCmds = computed(() => hq.commands.filter((c) => pickedCmds.value.has(c.id) && !cmdSugs.value.some((x) => x.command.id === c.id)))

function toggle(kind: 'skill' | 'cmd', id: string): void {
  const set = kind === 'skill' ? pickedSkills : pickedCmds
  const next = new Set(set.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  set.value = next
}
// Recommended first, then the rest of the related ones (both keep the server's best-first order).
const recSkills = computed(() => skillSugs.value.filter((s) => s.recommended))
const relSkills = computed(() => skillSugs.value.filter((s) => !s.recommended))
const recCmds = computed(() => cmdSugs.value.filter((c) => c.recommended))
const relCmds = computed(() => cmdSugs.value.filter((c) => !c.recommended))
function setAll(kind: 'skill' | 'cmd', ids: string[], on: boolean): void {
  const set = kind === 'skill' ? pickedSkills : pickedCmds
  const next = new Set(set.value)
  for (const id of ids) (on ? next.add(id) : next.delete(id))
  set.value = next
}

function close(): void {
  hq.adding = null
  hq.editing = null
}
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
const confirmText = computed(() => {
  const what = `${plural(pickedSkills.value.size, 'skill')}, ${plural(pickedCmds.value.size, 'command')}`
  return isAdd.value ? `Create agent with ${what}` : `Save ${what}`
})
async function confirm(): Promise<void> {
  busy.value = true
  await safe(async () => {
    const s = [...pickedSkills.value]
    const c = [...pickedCmds.value]
    if (hq.adding) await call('team:add', hq.adding.id, s, c)
    else if (hq.editing) await call('team:skills', hq.editing.id, s, c)
    await refreshTeam()
    close()
  })
  busy.value = false
}
</script>

<template>
  <div v-if="agent" class="modal" @click.self="close">
    <div class="modal-body skills-modal">
      <h2>{{ isAdd ? `Add ${agent.name} to the team` : `Skills and commands for ${agent.name}` }}</h2>
      <p class="muted small">
        {{ isAdd ? 'Pick what this agent should have. Nothing is created until you confirm.' : 'Change what this agent has.' }}
        Everything is copied into this agent's private folder. Settings that pre-approve tools are removed, and command lines that would run shell commands on their own are turned into plain text.
      </p>
      <div v-if="loading" class="muted">Finding the best skills and commands…</div>

      <h3>Skills <span class="muted">(knowledge the agent loads when a task needs it) · {{ skillSugs.length }} related, {{ recSkills.length }} recommended</span></h3>
      <div v-if="!loading && !skillSugs.length" class="muted small">No close matches. Search below if you want any.</div>
      <div v-if="relSkills.length" class="row small">
        <button class="ghost sm" @click="setAll('skill', skillSugs.map((s) => s.skill.id), true)">Tick all {{ skillSugs.length }}</button>
        <button class="ghost sm" @click="setAll('skill', relSkills.map((s) => s.skill.id), false)">Only recommended</button>
      </div>
      <template v-for="(s, i) in skillSugs" :key="s.skill.id">
      <div v-if="i === recSkills.length && relSkills.length" class="group-label">Also related ({{ relSkills.length }}), not ticked</div>
      <label class="skill-row" :class="{ on: pickedSkills.has(s.skill.id) }">
        <input type="checkbox" :checked="pickedSkills.has(s.skill.id)" @change="toggle('skill', s.skill.id)" />
        <span class="skill-main">
          <span><b>{{ s.skill.name }}</b> <span class="tag">{{ s.skill.category }}</span><span v-if="s.recommended" class="tag rec">recommended</span><span class="muted small">{{ s.skill.files }} files · {{ s.skill.kb }} KB</span></span>
          <span class="desc small">{{ s.skill.description.slice(0, 200) }}</span>
          <span class="muted small">{{ s.reason }}<span v-if="s.skill.alsoIn?.length"> · same skill also listed as {{ s.skill.alsoIn.join(', ') }}</span></span>
        </span>
      </label>
      </template>
      <input v-model="qSkill" placeholder="Search 900+ skills: e.g. vue, pdf, testing" />
      <label v-for="s in skillResults" :key="s.id" class="skill-row" :class="{ on: pickedSkills.has(s.id) }">
        <input type="checkbox" :checked="pickedSkills.has(s.id)" @change="toggle('skill', s.id)" />
        <span class="skill-main">
          <span><b>{{ s.name }}</b> <span class="tag">{{ s.category }}</span></span>
          <span class="desc small">{{ s.description.slice(0, 180) }}</span>
        </span>
      </label>
      <div v-if="extraSkills.length" class="muted small">Also picked: {{ extraSkills.map((s) => s.name).join(', ') }}</div>

      <h3>Commands <span class="muted">(ready-made procedures: <code>@agent /name args</code>, or the Chief picks one) · {{ cmdSugs.length }} related, {{ recCmds.length }} recommended</span></h3>
      <div v-if="!loading && !cmdSugs.length" class="muted small">No close matches. Search below if you want any.</div>
      <div v-if="relCmds.length" class="row small">
        <button class="ghost sm" @click="setAll('cmd', cmdSugs.map((c) => c.command.id), true)">Tick all {{ cmdSugs.length }}</button>
        <button class="ghost sm" @click="setAll('cmd', relCmds.map((c) => c.command.id), false)">Only recommended</button>
      </div>
      <template v-for="(c, i) in cmdSugs" :key="c.command.id">
      <div v-if="i === recCmds.length && relCmds.length" class="group-label">Also related ({{ relCmds.length }}), not ticked</div>
      <label class="skill-row" :class="{ on: pickedCmds.has(c.command.id) }">
        <input type="checkbox" :checked="pickedCmds.has(c.command.id)" @change="toggle('cmd', c.command.id)" />
        <span class="skill-main">
          <span><b>/{{ c.command.name }}</b> <span class="muted small">{{ c.command.argumentHint }}</span> <span class="tag">{{ c.command.category }}</span><span v-if="c.recommended" class="tag rec">recommended</span></span>
          <span class="desc small">{{ c.command.description.slice(0, 200) }}</span>
          <span class="muted small">{{ c.reason }}<span v-if="c.command.shellLines"> · {{ c.command.shellLines }} auto-run shell line(s) disabled</span><span v-if="c.command.hadAllowedTools"> · tool pre-approval removed</span></span>
        </span>
      </label>
      </template>
      <input v-model="qCmd" placeholder="Search 340+ commands: e.g. audit, test, deploy, docs" />
      <label v-for="c in cmdResults" :key="c.id" class="skill-row" :class="{ on: pickedCmds.has(c.id) }">
        <input type="checkbox" :checked="pickedCmds.has(c.id)" @change="toggle('cmd', c.id)" />
        <span class="skill-main">
          <span><b>/{{ c.name }}</b> <span class="muted small">{{ c.argumentHint }}</span> <span class="tag">{{ c.category }}</span></span>
          <span class="desc small">{{ c.description.slice(0, 180) }}</span>
        </span>
      </label>
      <div v-if="extraCmds.length" class="muted small">Also picked: {{ extraCmds.map((c) => '/' + c.name).join(', ') }}</div>

      <div class="row end sticky">
        <button class="ghost" @click="close">Cancel</button>
        <button class="primary" :disabled="busy || loading" @click="confirm">{{ confirmText }}</button>
      </div>
    </div>
  </div>
</template>
