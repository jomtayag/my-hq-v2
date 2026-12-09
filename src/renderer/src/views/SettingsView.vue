<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { Settings } from '@shared/types'
import { call, hq, refreshBrain, safe } from '../hq'

const s = reactive<Settings>(JSON.parse(JSON.stringify(hq.settings)))
const saved = ref(false)

async function pick(i: number): Promise<void> {
  const p = await call<string | null>('dialog:folder')
  if (p) s.projects[i].path = p
}
async function addProject(): Promise<void> {
  const p = await call<string | null>('dialog:folder')
  if (p) s.projects.push({ name: p.split(/[\\/]/).pop() ?? 'project', path: p })
}
async function save(): Promise<void> {
  await safe(async () => {
    hq.settings = await call<Settings>('settings:save', JSON.parse(JSON.stringify(s)))
    await refreshBrain()
    saved.value = true
    setTimeout(() => (saved.value = false), 1500)
  })
}
</script>

<template>
  <section class="view narrow">
    <header class="head"><h1>Settings</h1></header>

    <h2 class="section">Projects</h2>
    <p class="muted small">Folders the Chief can send work to. The first one is the default.</p>
    <div v-for="(p, i) in s.projects" :key="i" class="row">
      <input v-model="p.name" class="w-name" />
      <input v-model="p.path" />
      <button class="ghost sm" @click="pick(i)">Browse</button>
      <button class="ghost sm" @click="s.projects.splice(i, 1)">Remove</button>
    </div>
    <button class="ghost" @click="addProject">Add project folder</button>

    <h2 class="section">Models</h2>
    <div class="row">
      <label>Chief <select v-model="s.chiefModel"><option>haiku</option><option>sonnet</option><option>opus</option></select></label>
      <label>Agents (when the agent file has none) <select v-model="s.agentModel"><option>haiku</option><option>sonnet</option><option>opus</option></select></label>
      <label>Tasks at once <input v-model.number="s.maxConcurrent" type="number" min="1" max="6" class="w-num" /></label>
    </div>

    <h2 class="section">Engine and brain</h2>
    <label class="block">Claude CLI path <input v-model="s.claudePath" /></label>
    <label class="block">Brain folder <input v-model="s.brainPath" /></label>
    <p class="muted small">Agents run through your installed Claude Code on your own login, with no CLAUDE.md files, user settings or MCP servers loaded, so my-hq v1's setup never mixes in.</p>

    <div class="row end">
      <span v-if="saved" class="ok">Saved</span>
      <button class="primary" @click="save">Save settings</button>
    </div>
  </section>
</template>
