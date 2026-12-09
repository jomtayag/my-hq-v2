<script setup lang="ts">
import { computed } from 'vue'
import { hq } from '../hq'

interface Figure {
  id: string
  role: string
  room: 'workshop' | 'studio' | 'annex'
  desk: string
  status: 'working' | 'waiting' | 'idle'
}

// Fallback so the plan is never empty before agents are added to the team.
const defaults = [
  { id: 'electron-pro', role: 'Desktop apps · Electron shell & native bridges' },
  { id: 'frontend-developer', role: 'UI · React, Vue, Angular interfaces' }
]

function roomOf(id: string, text: string): Figure['room'] {
  const s = `${id} ${text}`.toLowerCase()
  if (/electron|desktop|native|ipc|backend|server|api/.test(s)) return 'workshop'
  if (/frontend|ui|design|css|react|vue|angular|web/.test(s)) return 'studio'
  return 'annex'
}

const figures = computed<Figure[]>(() => {
  const source = hq.team.length
    ? hq.team.map((a) => ({ id: a.id, role: a.description }))
    : defaults
  return source.map((a, i) => {
    const tasks = hq.state.tasks.filter((t) => t.agentId === a.id)
    const status = tasks.some((t) => t.status === 'running')
      ? 'working'
      : tasks.some((t) => t.status === 'waiting_approval')
        ? 'waiting'
        : 'idle'
    return { id: a.id, role: a.role.slice(0, 110), room: roomOf(a.id, a.role), desk: `Desk ${String(i + 1).padStart(2, '0')}`, status }
  })
})

const rooms = [
  { id: 'studio', no: 'R01', label: 'Interface Studio', note: 'Screens, components, accessibility' },
  { id: 'lobby', no: 'R02', label: 'HQ Lobby', note: 'Chief desk · task intake' },
  { id: 'workshop', no: 'R03', label: 'Native Workshop', note: 'Windows, IPC, packaging' }
] as const
const inRoom = (id: string): Figure[] => figures.value.filter((f) => f.room === id)
const annex = computed(() => inRoom('annex'))
const tone = (i: number): string => (i % 2 ? 'mint' : 'amber')
const toneOf = (id: string): string => tone(figures.value.findIndex((f) => f.id === id))
</script>

<template>
  <section class="plan-sheet">
    <header class="sheet-head">
      <h1>HQ <span>Floor Plan</span></h1>
      <p>Sheet A-01 · Scale 1:50 · Ground level</p>
    </header>

    <div class="plan" aria-label="HQ office floor plan">
      <section v-for="r in rooms" :key="r.id" class="room" :class="'room--' + r.id" :aria-labelledby="'h-' + r.id">
        <span class="room__no">{{ r.no }}</span>
        <h2 :id="'h-' + r.id" class="room__name">{{ r.label }}</h2>
        <p class="room__note">{{ r.note }}</p>

        <template v-if="r.id === 'lobby'">
          <div class="chief-desk">Chief</div>
          <div class="door">Entrance</div>
          <article v-for="f in annex" :key="f.id" class="agent" :class="'agent--' + toneOf(f.id)" tabindex="0">
            <div class="agent__badge" aria-hidden="true">{{ f.id[0]?.toUpperCase() }}</div>
            <div>
              <h3 class="agent__name">{{ f.id }}</h3>
              <p class="agent__role">{{ f.role }}</p>
              <span class="agent__desk">{{ f.desk }} · {{ f.status }}</span>
            </div>
          </article>
        </template>

        <article v-for="f in inRoom(r.id)" :key="f.id" class="agent" :class="'agent--' + toneOf(f.id)" tabindex="0">
          <div class="agent__badge" aria-hidden="true">{{ f.id[0]?.toUpperCase() }}</div>
          <div>
            <h3 class="agent__name">{{ f.id }}</h3>
            <p class="agent__role">{{ f.role }}</p>
            <span class="agent__desk">{{ f.desk }} · {{ f.status }}</span>
          </div>
        </article>
      </section>
    </div>
  </section>
</template>

<style scoped>
/* Blueprint / drafting direction: ink-blue paper, cyan linework, monospace, top-down plan. */
.plan-sheet {
  --ink: #0b1f3a; --ink-2: #102a4d; --line: #7fd8ff; --line-dim: rgba(127, 216, 255, 0.28);
  --paper: #e8f4ff; --amber: #ffb547; --mint: #5ff0b5;
  min-height: 100%; padding: clamp(12px, 3vw, 28px); color: var(--paper);
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  background-color: var(--ink);
  background-image: linear-gradient(var(--line-dim) 1px, transparent 1px), linear-gradient(90deg, var(--line-dim) 1px, transparent 1px);
  background-size: 24px 24px;
}
.sheet-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px;
  border-bottom: 2px solid var(--line); padding-bottom: 8px; margin-bottom: 20px; }
.sheet-head h1 { margin: 0; font-size: clamp(1.1rem, 3vw, 1.7rem); letter-spacing: 0.12em; text-transform: uppercase; }
.sheet-head h1 span { color: var(--line); }
.sheet-head p { margin: 0; font-size: 0.75rem; opacity: 0.7; letter-spacing: 0.08em; }

.plan { display: grid; grid-template-columns: 1fr; border: 4px double var(--line); background: rgba(11, 31, 58, 0.85); }
.room--studio { order: 1 } .room--lobby { order: 2 } .room--workshop { order: 3 }
@media (min-width: 900px) {
  .plan { grid-template-columns: 1.1fr 0.8fr 1.1fr; min-height: 62vh; }
  .room--studio { order: 0 } .room--lobby { order: 0 } .room--workshop { order: 0 }
}
.room { position: relative; padding: 44px 18px 18px; min-height: 220px; display: flex; flex-direction: column; gap: 14px;
  border: 1px solid var(--line); outline: 1px dashed var(--line-dim); outline-offset: -8px; }
.room--lobby { background: repeating-linear-gradient(45deg, transparent 0 10px, rgba(127, 216, 255, 0.06) 10px 11px); }
.room__no { position: absolute; top: 10px; left: 14px; font-size: 0.7rem; color: var(--line); border: 1px solid var(--line); padding: 1px 6px; }
.room__name { margin: 0; font-size: 1rem; text-transform: uppercase; letter-spacing: 0.1em; }
.room__note { margin: 0; font-size: 0.72rem; opacity: 0.65; }

.chief-desk { margin-top: auto; align-self: center; width: 70%; text-align: center; padding: 14px 0; border: 2px solid var(--line);
  border-radius: 50% 50% 4px 4px / 100% 100% 4px 4px; font-size: 0.75rem; letter-spacing: 0.15em; text-transform: uppercase; }
.door { align-self: center; width: 40%; text-align: center; font-size: 0.65rem; letter-spacing: 0.2em; text-transform: uppercase;
  opacity: 0.7; border-top: 3px solid var(--amber); padding-top: 4px; }

.agent { display: flex; gap: 12px; align-items: center; margin-top: auto; padding: 12px; background: var(--ink-2);
  border: 2px solid var(--tone); box-shadow: 6px 6px 0 var(--soft); transition: transform 0.15s ease, box-shadow 0.15s ease; }
.agent:hover, .agent:focus-visible { transform: translate(-2px, -2px); box-shadow: 8px 8px 0 var(--soft); outline: 2px solid var(--paper); outline-offset: 3px; }
.agent--amber { --tone: var(--amber); --soft: rgba(255, 181, 71, 0.3); }
.agent--mint { --tone: var(--mint); --soft: rgba(95, 240, 181, 0.3); }
.agent__badge { flex: none; width: 56px; height: 56px; display: grid; place-items: center; border: 2px solid var(--tone); border-radius: 50%;
  color: var(--tone); font-size: 1.6rem; font-weight: 700; box-shadow: inset 0 0 0 4px var(--ink-2), inset 0 0 0 5px var(--tone); }
.agent__name { margin: 0; font-size: 0.95rem; color: var(--tone); overflow-wrap: anywhere; }
.agent__role { margin: 4px 0 6px; font-size: 0.75rem; line-height: 1.4; opacity: 0.85; }
.agent__desk { font-size: 0.65rem; letter-spacing: 0.12em; text-transform: uppercase; border: 1px solid var(--tone); padding: 1px 6px; color: var(--tone); }
@media (prefers-reduced-motion: reduce) { .agent { transition: none; } }
</style>
