<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ago, call, hq, safe } from '../hq'

const focus = defineModel<string | null>('focus')
const reply = ref('')
const feedback = ref('')
const logEl = ref<HTMLElement | null>(null)

const tasks = computed(() => hq.state.tasks)
const current = computed(() => tasks.value.find((t) => t.id === focus.value) ?? tasks.value[0] ?? null)

const label: Record<string, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting_approval: 'Needs approval',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Stopped'
}

async function followUp(): Promise<void> {
  if (!current.value || !reply.value.trim()) return
  const v = reply.value
  reply.value = ''
  await safe(() => call('task:followup', current.value!.id, v))
}
async function sendFeedback(): Promise<void> {
  if (!current.value || !feedback.value.trim()) return
  const v = feedback.value
  feedback.value = ''
  await safe(() => call('task:mistake', current.value!.id, v))
}

watch(
  () => current.value?.log.length,
  async () => {
    await nextTick()
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
  }
)
</script>

<template>
  <section class="view split">
    <aside class="list">
      <header class="head compact">
        <h1>Tasks</h1>
        <button class="ghost sm" @click="safe(() => call('task:clear'))">Clear finished</button>
      </header>
      <div v-if="!tasks.length" class="empty">No tasks. Ask the Chief for something.</div>
      <button
        v-for="t in tasks"
        :key="t.id"
        class="task-row"
        :class="{ on: current?.id === t.id }"
        @click="focus = t.id"
      >
        <span class="dot" :class="t.status"></span>
        <span class="t-main">
          <span class="t-title">{{ t.title }}</span>
          <span class="muted small">{{ t.agentId }} · {{ label[t.status] }} · {{ ago(t.updatedAt) }}</span>
        </span>
      </button>
    </aside>

    <div v-if="current" class="detail">
      <header class="head">
        <div>
          <h1>{{ current.title }}</h1>
          <p class="sub">
            <b>{{ current.agentId }}</b> · <code v-if="current.command">/{{ current.command }} {{ current.commandArgs }}</code><span v-if="current.command"> · </span><span :class="'st-' + current.status">{{ label[current.status] }}</span> ·
            <a class="link" @click="call('task:open', current.id)">{{ current.cwd }}</a>
            <span v-if="current.costUsd"> · ${{ current.costUsd.toFixed(3) }} est.</span>
          </p>
        </div>
        <div class="row">
          <button v-if="['running', 'queued', 'waiting_approval'].includes(current.status)" class="ghost" @click="safe(() => call('task:cancel', current!.id))">Stop</button>
          <button v-if="['failed', 'cancelled'].includes(current.status)" class="ghost" @click="safe(() => call('task:retry', current!.id))">Retry</button>
        </div>
      </header>

      <details class="brief">
        <summary>Brief</summary>
        <pre>{{ current.brief }}</pre>
      </details>

      <div ref="logEl" class="log">
        <div v-for="(e, i) in current.log" :key="i" class="entry" :class="e.kind">
          <span class="kind">{{ e.kind === 'tool' ? '⚙' : e.kind === 'user' ? 'You' : e.kind === 'system' ? '•' : e.kind === 'error' ? '!' : '' }}</span>
          <pre>{{ e.text }}</pre>
        </div>
        <div v-if="current.status === 'running'" class="entry system"><span class="kind">•</span><pre>Working…</pre></div>
      </div>

      <div class="composer">
        <textarea v-model="reply" rows="2" :disabled="current.status === 'running'" placeholder="Follow-up for this agent (continues the same session)"></textarea>
        <button class="primary" :disabled="!reply.trim() || current.status === 'running'" @click="followUp">Send</button>
      </div>
      <div class="composer feedback">
        <input v-model="feedback" placeholder="Mistake to remember? e.g. 'when editing Vue files -> run the type check before reporting done'" @keydown.enter="sendFeedback" />
        <button class="ghost" :disabled="!feedback.trim()" @click="sendFeedback">Save as lesson</button>
      </div>
    </div>
  </section>
</template>
