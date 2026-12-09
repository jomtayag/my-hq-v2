<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { CatalogAgent } from '@shared/types'
import { call, hq, idOf, safe } from '../hq'

const emit = defineEmits<{ (e: 'open-task', id: string): void; (e: 'go-team'): void }>()
const text = ref('')
const list = ref<HTMLElement | null>(null)
const messages = computed(() => hq.state.chief.messages)

function taskTitle(id: string): string {
  const t = hq.state.tasks.find((x) => x.id === id)
  return t ? `${t.agentId}: ${t.title}` : id
}
function taskStatus(id: string): string {
  return hq.state.tasks.find((x) => x.id === id)?.status ?? 'removed'
}

async function send(): Promise<void> {
  const v = text.value.trim()
  if (!v) return
  text.value = ''
  await safe(() => call('chief:send', v))
}
function onKey(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    void send()
  }
}
function hire(a: CatalogAgent): void {
  hq.adding = a // opens the skills step first
}
const onTeam = (name: string): boolean => hq.team.some((a) => a.id === idOf(name))

watch(
  () => messages.value.length,
  async () => {
    await nextTick()
    list.value?.scrollTo({ top: list.value.scrollHeight, behavior: 'smooth' })
  },
  { immediate: true }
)
</script>

<template>
  <section class="view chief">
    <header class="head">
      <div>
        <h1>Chief</h1>
        <p class="sub">Tell the Chief what you need. It assigns the work to your team. Type <code>@agent-id task</code> to skip the Chief, or <code>@agent-id /command args</code> to run one of its commands.</p>
      </div>
      <div class="row">
        <button v-if="hq.state.chief.busy" class="ghost" @click="call('chief:stop')">Stop</button>
        <button class="ghost" @click="safe(() => call('chief:reset'))">Clear chat</button>
      </div>
    </header>

    <div v-if="!hq.team.length" class="notice">
      Your team is empty. The Chief can only assign to agents you add.
      <button class="link" @click="emit('go-team')">Pick agents</button>
    </div>

    <div ref="list" class="messages">
      <div v-if="!messages.length" class="empty">No messages yet.</div>
      <div v-for="m in messages" :key="m.id" class="msg" :class="m.role">
        <div class="bubble" :class="{ pending: m.pending }">
          <div class="text">{{ m.pending ? 'Thinking…' : m.text }}</div>
          <div v-if="m.inputTokens" class="muted small cost">{{ (m.inputTokens / 1000).toFixed(1) }}k tokens read · ${{ (m.costUsd ?? 0).toFixed(4) }} est.</div>
          <div v-if="m.taskIds?.length" class="chips">
            <button v-for="id in m.taskIds" :key="id" class="chip" @click="emit('open-task', id)">
              <span class="dot" :class="taskStatus(id)"></span>{{ taskTitle(id) }}
            </button>
          </div>
          <div v-for="s in m.suggestions ?? []" :key="s.query" class="suggest">
            <div class="muted">Suggested hire for "{{ s.query }}": {{ s.why }}</div>
            <div v-for="a in s.matches" :key="a.id" class="suggest-row">
              <div>
                <b>{{ a.name }}</b> <span class="muted">{{ a.category }}</span>
                <div class="muted small">{{ a.description.slice(0, 160) }}</div>
              </div>
              <button v-if="!onTeam(a.name)" class="primary sm" @click="hire(a)">Add to team</button>
              <span v-else class="muted small">On team</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="composer">
      <textarea v-model="text" rows="3" placeholder="What should the team do?" @keydown="onKey"></textarea>
      <button class="primary" :disabled="!text.trim()" @click="send">Send</button>
    </div>
  </section>
</template>
