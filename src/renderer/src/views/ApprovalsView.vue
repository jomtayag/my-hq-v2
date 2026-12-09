<script setup lang="ts">
import { computed, reactive } from 'vue'
import { ago, call, hq, safe } from '../hq'

const emit = defineEmits<{ (e: 'open-task', id: string): void }>()
const notes = reactive<Record<string, string>>({})
const pending = computed(() => hq.state.approvals.filter((a) => a.status === 'pending'))
const recent = computed(() => hq.state.approvals.filter((a) => a.status !== 'pending').slice(0, 30))
const riskText: Record<string, string> = { normal: 'Command', outward: 'Outward: sends or publishes', destructive: 'Destructive: hard to undo' }

function title(taskId: string): string {
  return hq.state.tasks.find((t) => t.id === taskId)?.title ?? taskId
}
async function decide(id: string, approve: boolean): Promise<void> {
  await safe(() => call('approval:decide', id, approve, notes[id] ?? ''))
}
</script>

<template>
  <section class="view">
    <header class="head">
      <div>
        <h1>Approvals</h1>
        <p class="sub">Agents read and edit files in their task folder on their own. Anything else waits here for you. Approving allows that exact call once, for that task.</p>
      </div>
    </header>

    <div v-if="!pending.length" class="empty">Nothing waiting.</div>
    <div v-for="a in pending" :key="a.id" class="approval" :class="a.risk">
      <div class="row between">
        <div>
          <span class="tag" :class="a.risk">{{ riskText[a.risk] }}</span>
          <b>{{ a.agentId }}</b> <span class="muted">wants to use {{ a.tool }}</span>
        </div>
        <span class="muted small">{{ ago(a.createdAt) }}</span>
      </div>
      <pre class="cmd">{{ a.summary }}</pre>
      <div class="muted small">Task: <a class="link" @click="emit('open-task', a.taskId)">{{ title(a.taskId) }}</a></div>
      <div class="row">
        <input v-model="notes[a.id]" placeholder="Reason if you deny (saved to the brain as a lesson)" />
        <button class="ghost" @click="decide(a.id, false)">Deny</button>
        <button class="primary" @click="decide(a.id, true)">Approve</button>
      </div>
    </div>

    <h2 v-if="recent.length" class="section">Recent decisions</h2>
    <div v-for="a in recent" :key="a.id" class="decided">
      <span :class="a.status === 'approved' ? 'ok' : 'bad'">{{ a.status }}</span>
      <code>{{ a.summary.slice(0, 120) }}</code>
      <span class="muted small">{{ a.agentId }}{{ a.note ? ` · ${a.note}` : '' }}</span>
    </div>
  </section>
</template>
