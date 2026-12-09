<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { boot, hq, refreshBrain } from './hq'
import ChiefView from './views/ChiefView.vue'
import TasksView from './views/TasksView.vue'
import TeamView from './views/TeamView.vue'
import ApprovalsView from './views/ApprovalsView.vue'
import BrainView from './views/BrainView.vue'
import OfficeView from './views/OfficeView.vue'
import SettingsView from './views/SettingsView.vue'
import SkillsModal from './components/SkillsModal.vue'

type Tab = 'chief' | 'tasks' | 'team' | 'approvals' | 'brain' | 'office' | 'settings'
const tab = ref<Tab>('chief')
const ready = ref(false)
const bootError = ref('')
const focusTask = ref<string | null>(null)

onMounted(async () => {
  try {
    await boot()
    ready.value = true
    if (!hq.team.length) tab.value = 'team'
  } catch (e) {
    bootError.value = String(e)
  }
})

const running = computed(() => hq.state.tasks.filter((t) => t.status === 'running').length)
const pending = computed(() => hq.state.approvals.filter((a) => a.status === 'pending').length)
const proposals = computed(() => hq.brain?.proposals.length ?? 0)

function go(t: Tab): void {
  tab.value = t
  if (t === 'brain') void refreshBrain()
}
function openTask(id: string): void {
  focusTask.value = id
  tab.value = 'tasks'
}
</script>

<template>
  <div class="shell">
    <nav class="side">
      <div class="brand">my-hq <span>v2</span></div>
      <button :class="{ on: tab === 'chief' }" @click="go('chief')">Chief</button>
      <button :class="{ on: tab === 'tasks' }" @click="go('tasks')">
        Tasks <span v-if="running" class="pill live">{{ running }}</span>
      </button>
      <button :class="{ on: tab === 'approvals' }" @click="go('approvals')">
        Approvals <span v-if="pending" class="pill warn">{{ pending }}</span>
      </button>
      <button :class="{ on: tab === 'team' }" @click="go('team')">
        Team <span class="pill">{{ hq.team.length }}</span>
      </button>
      <button :class="{ on: tab === 'brain' }" @click="go('brain')">
        Brain <span v-if="proposals" class="pill warn">{{ proposals }}</span>
      </button>
      <button :class="{ on: tab === 'office' }" @click="go('office')">Floor plan</button>
      <div class="grow"></div>
      <button :class="{ on: tab === 'settings' }" @click="go('settings')">Settings</button>
    </nav>
    <main class="main">
      <div v-if="hq.error" class="toast" @click="hq.error = ''">{{ hq.error }}</div>
      <div v-if="bootError" class="empty">Could not start: {{ bootError }}</div>
      <template v-else-if="ready">
        <ChiefView v-if="tab === 'chief'" @open-task="openTask" @go-team="go('team')" />
        <TasksView v-else-if="tab === 'tasks'" v-model:focus="focusTask" />
        <ApprovalsView v-else-if="tab === 'approvals'" @open-task="openTask" />
        <TeamView v-else-if="tab === 'team'" />
        <BrainView v-else-if="tab === 'brain'" />
        <OfficeView v-else-if="tab === 'office'" />
        <SettingsView v-else />
        <SkillsModal />
      </template>
    </main>
  </div>
</template>
