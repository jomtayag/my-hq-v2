<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { CatalogAgent } from '@shared/types'
import { call, hq, idOf, refreshTeam, safe } from '../hq'

const q = ref('')
const cat = ref('')
const loading = ref(false)
const preview = ref<CatalogAgent | null>(null)

onMounted(async () => {
  if (hq.catalog.length) return
  loading.value = true
  await safe(async () => {
    hq.catalog = await call<CatalogAgent[]>('catalog:list')
  })
  loading.value = false
})

const categories = computed(() => [...new Set(hq.catalog.map((a) => a.category))].sort())
const teamIds = computed(() => new Set(hq.team.map((a) => a.id)))
const filtered = computed(() => {
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean)
  return hq.catalog.filter((a) => {
    if (cat.value && a.category !== cat.value) return false
    const hay = `${a.name} ${a.description} ${a.category}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
})

/** Opens the skills step; the agent is created only when that step is confirmed. */
function add(a: CatalogAgent): void {
  hq.adding = a
}
async function remove(id: string): Promise<void> {
  await safe(async () => {
    await call('team:remove', id)
    await refreshTeam()
  })
}
</script>

<template>
  <section class="view">
    <header class="head">
      <div>
        <h1>Team</h1>
        <p class="sub">Pick the agents you want. Adding one first suggests the best skills for it; the agent file is created in <code>agents/</code> only after you confirm. Hooks, permission settings and unknown tools are stripped.</p>
      </div>
    </header>

    <div class="team-strip">
      <div v-if="!hq.team.length" class="muted">No agents yet. Add some from the catalog below.</div>
      <div v-for="a in hq.team" :key="a.id" class="member">
        <div>
          <b>{{ a.id }}</b> <span class="tag">{{ a.model }}</span>
          <div class="muted small">{{ a.category }} · {{ a.tools.join(', ') }}</div>
          <div class="muted small">{{ a.skills.length ? 'Skills: ' + a.skills.map((s) => s.split('/').pop()).join(', ') : 'No skills' }}</div>
          <div class="muted small">{{ a.commands.length ? 'Commands: ' + a.commands.map((c) => '/' + c.split('/').pop()).join(', ') : 'No commands' }}</div>
        </div>
        <button class="ghost sm" @click="hq.editing = a">Skills &amp; commands</button>
        <button class="ghost sm" @click="remove(a.id)">Remove</button>
      </div>
    </div>

    <div class="filters">
      <input v-model="q" placeholder="Search 400+ agents: e.g. laravel, vue, security, seo, research" />
      <select v-model="cat">
        <option value="">All categories</option>
        <option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
      </select>
      <span class="muted small">{{ filtered.length }} shown</span>
    </div>

    <div v-if="loading" class="empty">Reading the catalog…</div>
    <div v-else-if="!hq.catalog.length" class="empty">Catalog not found. Expected at vendor/claude-code-templates.</div>
    <div class="grid">
      <div v-for="a in filtered.slice(0, 120)" :key="a.id" class="card" :class="{ picked: teamIds.has(idOf(a.name)) }">
        <div class="card-head">
          <b>{{ a.name }}</b>
          <span class="tag">{{ a.category }}</span>
        </div>
        <p class="desc">{{ a.description.slice(0, 220) }}{{ a.description.length > 220 ? '…' : '' }}</p>
        <div class="muted small">{{ a.tools.join(', ') }}<span v-if="a.model"> · {{ a.model }}</span></div>
        <div class="row end">
          <button class="ghost sm" @click="preview = a">Details</button>
          <button v-if="!teamIds.has(idOf(a.name))" class="primary sm" @click="add(a)">Add to team</button>
          <span v-else class="ok small">On team</span>
        </div>
      </div>
    </div>
    <p v-if="filtered.length > 120" class="muted small center">Showing 120 of {{ filtered.length }}. Narrow the search.</p>

    <div v-if="preview" class="modal" @click.self="preview = null">
      <div class="modal-body">
        <h2>{{ preview.name }}</h2>
        <p class="muted">{{ preview.category }} · {{ preview.tools.join(', ') }}</p>
        <p class="desc full">{{ preview.description }}</p>
        <p class="muted small">Source: {{ preview.path }}</p>
        <div class="row end">
          <button class="ghost" @click="preview = null">Close</button>
          <button v-if="!teamIds.has(idOf(preview.name))" class="primary" @click="add(preview!); preview = null">Add to team</button>
        </div>
      </div>
    </div>
  </section>
</template>
