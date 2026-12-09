<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { call, hq, refreshBrain, safe } from '../hq'

const standing = ref(hq.brain?.standing ?? '')
const edits = reactive<Record<string, string>>({})
const showRetired = ref(false)

const memory = ref(hq.brain?.chiefMemory ?? '')
watch(
  () => hq.brain?.standing,
  (v) => (standing.value = v ?? '')
)
watch(
  () => hq.brain?.chiefMemory,
  (v) => (memory.value = v ?? '')
)
const active = computed(() => (hq.brain?.lessons ?? []).filter((l) => showRetired.value || l.status === 'active').sort((a, b) => b.violations - a.violations || b.hits - a.hits))

async function act(fn: () => Promise<unknown>): Promise<void> {
  await safe(async () => {
    await fn()
    await refreshBrain()
  })
}
</script>

<template>
  <section class="view">
    <header class="head">
      <div>
        <h1>Brain</h1>
        <p class="sub">my-hq v2's own memory, separate from v1. Each task starts with the standing rules and up to 8 matching lessons. Folder: <a class="link" @click="call('brain:open')">{{ hq.brain?.path }}</a> (open it as a vault in Obsidian).</p>
      </div>
      <button class="ghost" @click="refreshBrain">Refresh</button>
    </header>

    <h2 class="section">Proposed lessons <span class="muted">({{ hq.brain?.proposals.length ?? 0 }})</span></h2>
    <p class="muted small">From agents' LESSON lines, your denial reasons and your task feedback. Nothing is used until you approve it.</p>
    <div v-if="!hq.brain?.proposals.length" class="empty small">Inbox empty.</div>
    <div v-for="l in hq.brain?.proposals ?? []" :key="l.id" class="lesson proposal">
      <div class="muted small">{{ l.source }} · {{ l.agents.join(', ') }} · {{ l.created }}<span v-if="l.evidence"> · {{ l.evidence }}</span></div>
      <div v-if="l.trigger" class="small">When {{ l.trigger }}</div>
      <input v-model="edits[l.id]" :placeholder="l.rule" />
      <div class="row end">
        <button class="ghost sm" @click="act(() => call('brain:reject', l.id))">Reject</button>
        <button class="primary sm" @click="act(() => call('brain:approve', l.id, edits[l.id]?.trim() ? { rule: edits[l.id].trim() } : undefined))">Approve</button>
      </div>
    </div>

    <h2 class="section">
      Active lessons <span class="muted">({{ active.length }})</span>
      <label class="small muted check"><input v-model="showRetired" type="checkbox" /> show retired</label>
    </h2>
    <div v-if="!active.length" class="empty small">No lessons yet.</div>
    <div v-for="l in active" :key="l.id" class="lesson" :class="{ retired: l.status === 'retired' }">
      <div class="row between">
        <div>
          <span v-if="l.trigger" class="muted">When {{ l.trigger }}: </span>{{ l.rule }}
          <div class="muted small">{{ l.agents.join(', ') }} · used {{ l.hits }}× <span v-if="l.violations" class="bad">· repeated {{ l.violations }}× (rewrite it)</span></div>
        </div>
        <button v-if="l.status === 'active'" class="ghost sm" @click="act(() => call('brain:status', l.id, 'retired'))">Retire</button>
        <button v-else class="ghost sm" @click="act(() => call('brain:status', l.id, 'active'))">Restore</button>
      </div>
    </div>

    <h2 class="section">Chief's working memory</h2>
    <p class="muted small">The Chief never re-reads the whole chat. Each message it gets only these notes (last 20), the last 4 messages and recent tasks, so cost stays flat. It adds a note when something is worth remembering; edit or remove lines here (removed lines go to Chief/memory-archive.md).</p>
    <textarea v-model="memory" rows="6" class="mono" placeholder="No notes yet."></textarea>
    <div class="row end">
      <button class="ghost" @click="act(() => call('brain:memory', memory))">Save notes</button>
    </div>

    <h2 class="section">Standing rules</h2>
    <p class="muted small">Always given to every agent. The Chief adds lines here when you say "always…" or "never…".</p>
    <textarea v-model="standing" rows="8" class="mono"></textarea>
    <div class="row end">
      <button class="primary" @click="act(() => call('brain:standing', standing))">Save</button>
    </div>
  </section>
</template>
