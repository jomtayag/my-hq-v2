# my-hq v2: architecture proposal

> **Superseded in part on 2026-11-10 by what was built (see README.md).** Jomari's decisions: built from scratch in this session (not by the v1 agents); brain is its own vault at `my-hq-v2/brain`, not `C:/Users/User/brain`; no agents seeded, an agent file is created only when he picks it; engine is the headless `claude` CLI (not the Agent SDK) so it stays on his own Claude Code login, isolated with `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`, `--setting-sources project`, `--strict-mcp-config`, `--permission-mode dontAsk`; storage is JSON files for now, not SQLite. The rest below is the original proposal, kept for reference.

Owner: CTO. Date: 2026-11-10. Status: proposal, waiting for Jomari's answers (section 12). Nothing is built.
Facts checked: v1 code in `C:/laragon/www/my-hq` (read-only), `docs/approval-policy.md`, `docs/shared-brain-research.md`, the vault `C:/Users/User/brain`, the catalog clone in `vendor/claude-code-templates`, Node v24.21.0 on this PC, no Rust toolchain installed.

## 1. What v1 taught us

v1 is about 3,500 lines of server JS and 3,300 of UI JS (`server/*.js`, `src/*.js`), plain JS, Vite, Three.js office, SQLite, WebSocket, local voice (transformers.js TTS/STT).

Keep (as ideas or as code):
| Keep | Where in v1 | Why |
|---|---|---|
| Approval tiers (auto / exec review / user only) | `server/policy.js` (740 lines, pure, ~37 KB of tests), `server/approvals/*` | Best part of v1. Pure function plus tests plus a hard floor in code. Port it, do not redesign. |
| Agent SDK `query()` with `canUseTool` | `server/chat.js` | Gives per-tool gating on the subscription login, no API key. |
| Brain write rules and secret filter | `server/brain.js` (`brainWriteVerdict`, `hasSecret`) | Reuse as is. |
| Handoffs: Chief routes to an agent | `server/handoff.js` | The core "boss" loop. Rewrite smaller. |
| SQLite, local file store | `server/db.js` | Single user, one PC. |
| Limit fallback to free models | `server/fallback.js` (Hermes) | Fits "cut paid cost". Later phase, optional. |
| Audit log of exec decisions | `exec_decisions` table | Keep. |

Drop or change:
| Drop | Why |
|---|---|
| HTTP API on :4317 guarded by Origin plus token | The approval spec lists "agents approve their own prompts via curl" as Gap 1, fixed with a token (S1). In a desktop app with IPC there is no HTTP port to attack. The whole class disappears. |
| Three.js office as the main UI | Costs most of the UI code, adds no work done. Make the UI a plain work app: Chief chat, task board, approvals inbox, brain, agent picker. A small avatar/status strip can come later. |
| Agents in `~/.claude/agents` only, hand-written | v2 gets agents from the catalog and the user picks them (section 5). |
| `chat.js` at 642 lines doing routing, permission, fallback, images in one file | Split into engine, router, permissions, threads modules with tests per module. |
| Plain JS | TypeScript end to end so the policy and data model are typed. |
| Voice in v1's first release | Keep out of MVP. Re-add later; the v1 `src/voice*.js` and `tts-worker.js` can be ported. |

"Not a copy" in practice: different shell (desktop), different agent source (catalog, selected), different memory model (lessons with a lifecycle, not just notes), different UI (work-first, not office-first). Only the proven safety core (policy) carries over.

## 2. ADR-1: desktop shell

Context: one Windows PC, local only (Laragon), one user, runs Node agents that need the Agent SDK (TypeScript, Node). Jomari works in Vue/TS and PHP.

| Option | Complexity | Cost | Fit |
|---|---|---|---|
| A. Electron + Vue 3 + TS | Low. One runtime (Node) for UI shell, engine, SDK, SQLite. | Free. Install ~100-150 MB, idle RAM ~200-300 MB. Irrelevant on a desktop PC. | Best |
| B. Tauri 2 + Vue | Medium-high. Needs Rust + MSVC build tools (not installed here: `rustc` missing) and still needs a Node sidecar for the Agent SDK. Two runtimes, two build chains, sidecar packaging. | Free. Install ~10 MB. | Small size is not a need here. The sidecar kills the benefit. |
| C. Keep web + PWA | Lowest. Reuse v1 pattern. | Free. | No tray, no global hotkey, no native approval toasts when the window is closed; a localhost port stays open (the v1 security gap); the server must be started by hand. Feels like v1. |

Decision: **Electron.** Reasons: the engine is Node anyway; main process owns the engine, so no sidecar; IPC replaces the HTTP port; tray icon, native notifications (approvals need to reach him), global hotkey, auto start on login. Tauri's size win is worth nothing on one desktop PC and costs a Rust toolchain plus a sidecar. Revisit only if the app ever ships to other users.

Electron hardening (required): `contextIsolation: true`, `nodeIntegration: false`, a typed preload bridge with an allow-list of channels, strict CSP, no remote content, no `webview`, block navigation and `window.open`, single instance lock.

## 3. ADR-2: engine (how Chief and agents run)

| Option | Cost | Control | Risk |
|---|---|---|---|
| A. Claude Agent SDK (TS) in-process, same login as the Claude Code subscription | No API key. Uses subscription limits. | Full: `canUseTool` callback, `agents` option, hooks, `resume` sessions, streaming, abort, model per call. | Low. v1 already runs this way (`@anthropic-ai/claude-agent-sdk ^0.3.302`). |
| B. Shell out to `claude -p` headless (stream-json) | Same login. | Weaker: permission prompts only through an MCP permission tool, parsing stdout, Windows process handling, harder abort. | Medium. More glue code, same auth. |
| C. Direct Anthropic API | Pay per token. | Max. | Breaks the cost goal. No. |
| D. Local models (Ollama, installed here) for cheap steps | Free. | Only for classification or summaries. | Quality varies. Optional helper, not the engine. |

Decision: **A, the Agent SDK, one `query()` per thread turn, `resume` by session id.** The engine runs in an Electron `utilityProcess` so a crash does not take the window down. B stays as a documented fallback because it uses the same login.

Open risk to confirm (not assumed): using a subscription login inside an app built on the SDK must stay within Anthropic's current terms for subscription use. v1 already does this, so the risk is not new, but Jomari should confirm or accept it (decision Q5). If not allowed, the only compliant path is an API key, which changes the cost model.

### How the Chief and agents run
- Chief = one long-lived thread per conversation. Model default `sonnet`; routing-only calls use `haiku`.
- **Routing is deterministic first** (zero tokens): rules table from the agent registry (`routes.json`: project path, keywords, explicit `@agent` mention, task type) maps most requests to an agent. Only when rules do not match, or match several agents, the Chief makes one cheap `haiku` call returning `{agent, brief}` JSON. This is the main saving.
- Assignment creates a **task** and starts the worker thread with a full brief (goal, folder, constraints, "done means"). The Chief does not do the work.
- Agents are passed to the SDK through the `agents` option built from the enabled registry, plus `plugins` (local path) for their skills. Verify at build time which of `agents`/`plugins` loads skills in the installed SDK version; fallback is generating a `.claude/` folder per run.
- `settingSources` is explicit (never default): `['user']` only so `~/.claude/CLAUDE.md` and the brain import still load for CLI parity, no project hooks.
- Every turn has caps: `maxTurns`, wall-clock timeout, and a per-task token ceiling read from SDK usage events. Hit the cap and the task pauses for the user.

### Cost controls (user wants low paid cost)
1. Rules before LLM for routing and for brain retrieval (grep, no model).
2. `haiku` for routing, exec review, lesson drafting. `sonnet` for agents by default; `opus` only if the agent file pins it and the user allows.
3. Brain context is capped (section 6): about 1.2k tokens injected, not whole notes.
4. Show per-task and per-day usage in the UI from SDK usage data; warn at 70% of the subscription window.
5. On limit hit, fall back to the free path (Hermes, ported from v1 `fallback.js`) in phase 5. Until then the task just pauses with the reset time.
6. No parallel fan-out by default: max 2 concurrent agent threads (setting).

## 4. Stack

| Layer | Choice | Note |
|---|---|---|
| Shell | Electron (latest stable), `electron-vite` or Vite + `electron-builder` | one tool chain |
| UI | Vue 3 + TypeScript + Vite + Tailwind, Pinia | Jomari's stack, same as Page Autopilot front end |
| Engine | Node in `utilityProcess`, TypeScript | |
| AI | `@anthropic-ai/claude-agent-sdk` | |
| DB | SQLite. `node:sqlite` if the Electron Node version ships it unflagged; else `better-sqlite3` with `electron-rebuild` | verify at scaffold; v1 uses `node:sqlite` |
| Migrations | plain numbered `.sql` files, forward only plus a backup copy of the db before each run | |
| Validation | `zod` on every IPC message, every agent file, every brain note frontmatter | |
| Markdown/frontmatter | `gray-matter` | |
| Tests | `vitest` (unit), `playwright` with Electron for end to end | |
| Lint/types | `eslint`, `vue-tsc --noEmit`, `tsc --noEmit` | |
| Not used | MCP server for Obsidian, Redis, Docker, any cloud | none needed on one PC |

Dependencies are kept few; `relay-security` runs the supply-chain audit before MVP release.

## 5. Agents from the catalog (select, enable)

Catalog facts (`vendor/claude-code-templates/cli-tool/components`): 423 agent `.md` files in 28 categories, 925 `SKILL.md` (about 5,700 files with references), 348 commands, 127 mcps, 91 hooks, 83 settings. License MIT. Agent file format: frontmatter `name`, `description`, `tools`, `model`, then the system prompt. Many carry `<example>` blocks that waste tokens.

Rules:
- **Nothing in `vendor/` is loaded directly.** It is untrusted third-party prompt text and tool lists. The vendor folder is read-only source for the catalog index.
- **Catalog index**: a build step scans `vendor/` and writes `catalog.json` (id, category, name, description, tools, model, file hash, source path, linked skills). Search is local, no model.
- **Enable = copy into `registry/`** (inside the app data dir) with a recorded source hash, after a lint pass:
  - strip or reject `hooks`, `permissionMode`, and anything that widens permissions (matches approval policy U6);
  - strip `<example>` blocks to save tokens (keeps `description` short for routing);
  - intersect `tools` with an allow-list chosen by the user (default: Read, Grep, Glob, Edit, Write, Bash, WebSearch, WebFetch; no MCP tools unless added by hand);
  - show a diff of what will be enabled, user clicks Enable.
- **Skills**: same flow. An agent that references skills enables them with it; the user can untick. Skills are copied to `registry/skills/<id>/` and loaded only for agents that list them.
- **Active set** = rows in `agents` with `enabled=1`. The Chief only sees enabled agents (names + one-line descriptions, about 30 tokens each). Default seed: Chief, plus the 24 v1 team agents imported once from `~/.claude/agents` as a starting point if the user wants them (decision Q2).
- **Updates**: when `vendor/` is re-cloned, a diff screen shows changed hashes for enabled agents; nothing updates silently.
- Local custom agents (Jomari's own) live in the same registry with `source='local'`.

## 6. Shared brain (Obsidian vault, extended)

Decision: **reuse `C:/Users/User/brain`, plain markdown, Obsidian as viewer only.** No MCP, no REST plugin (matches the 2026-11-04 decision `2026-11-04-shared-brain-plain-markdown`). The existing folders stay (`10-Standing`, `20-Facts`, `30-Decisions`, `40-Learnings`, `50-Log`, `99-Inbox`). New: `45-Lessons/` for structured lessons (v1's `40-Learnings/<agent>.md` is one line per lesson, good for humans, weak for retrieval; keep it, and also write structured lessons).

### Lesson note format (`45-Lessons/<yyyy-mm-dd>-<slug>.md`)
```
---
type: lesson
id: L-2026-11-10-001
agents: [fullstack-dev]        # or [all]
projects: [page-autopilot]     # or [all]
tags: [windows, powershell]
trigger: "when X"              # when does this apply
rule: "do Y, never Z"          # one line, imperative
evidence: "thread T-123, user correction"
status: proposed | active | retired
hits: 0                        # times injected
violations: 0                  # times the same mistake recurred
created: 2026-11-10
---
Short why (max 5 lines).
```

### Read before work (deterministic, no model call)
The engine builds a **brief** appended to the system prompt, max ~1.5k tokens:
1. `_inject.md` (already loaded through `~/.claude/CLAUDE.md`; engine does not duplicate it).
2. `10-Standing/*` one-line rules (preferences).
3. Active lessons where `agents` contains the agent or `all`, AND `projects` contains the task project or `all`, AND tag/keyword overlap with the task text. Rank: violations desc, then hits. Take top 8 `rule` lines only (not bodies).
4. The agent's `40-Learnings/<id>.md` last 10 lines.
Each injected lesson increments `hits` (in the app DB, not the note, to avoid file churn).

### Write after work (propose, then promote)
Mistakes are captured by triggers, not by asking a model to "reflect" on every task (that costs tokens and produces noise):
- user denied an approval or said "no / wrong / again" in the thread;
- test, build, or type check failed and then needed more than 2 retries;
- task reopened by the user;
- user taps "Lesson" on any message.
On a trigger, a `haiku` call (cap ~2k input tokens, the last relevant turns only) drafts one lesson JSON. Engine validates it with zod, runs the v1 `hasSecret` filter, searches existing lessons for a duplicate (title + tag overlap), and writes it to `99-Inbox/` with `status: proposed`. The UI **Lessons inbox** shows proposals; Jomari or the Chief approves, edits, or rejects. Approve moves it to `45-Lessons/` with `status: active`. Rejected ones are logged so they are not re-proposed.
- Repeat detection: if a drafted lesson matches an active one, increment `violations` on the old lesson instead of creating a duplicate, and flag it in the UI (the rule is not working: rewrite it or make it stricter).
- Retire: lessons with 0 hits in 90 days are suggested for retirement. Never delete; supersede (existing vault rule).
- Write permissions follow `brainWriteVerdict` from v1: agents write only to `99-Inbox/` and their own learnings file; the engine (acting for the user) is the only promoter. Never write secrets or personal finance data.
- Vault git or Obsidian settings (`.git`, `.obsidian`) stay user-only.

CLI parity: sessions started by hand in the `claude` CLI still read `_inject.md` through `~/.claude/CLAUDE.md`, so the brain works both inside and outside my-hq.

## 7. Approvals for outward actions

Port the v1 policy unchanged in behavior; implementation as a pure TS package `packages/policy` with the v1 tests converted (`scripts/policy.test.mjs`, `approvals.test.mjs` are the acceptance suite: 23 cases in the spec).

- Tiers: **auto** (reads, edits in task cwd, build/test, safe git), **exec review** (CTO/CMO/CFO role call, `haiku`, no tools, `settingSources: []`, 20 s timeout, fail to user on error, deny on malformed output), **user only** (money, sending as him, posting, prod deploys and pushes to default branch, irreversible deletes, secrets, approval system itself, machine changes).
- Hook point: SDK `canUseTool` in the engine. Tier decided in code before any model sees it. `autoApprove` never skips tier 3. No "Always allow" for tier 3 or for exec approvals.
- **Outward actions** (send mail, publish, post, deploy, spend credits) are never executed by an agent shell. The agent calls an engine-provided tool `request_outward_action({kind, payload, preview})`; the engine stores an `approvals` row, shows a native notification and the Approvals inbox with the exact preview (final text, recipient, account, cost), and only after Jomari clicks Approve does the engine run the action with its own credentials. Agents never hold social or mail tokens. This is stricter than v1 and makes "never post without approval" structural.
- IPC replaces the S1 token: the approval decision comes only from the renderer window through a preload channel, not from any local HTTP port. The engine opens no listening port.
- Approval settings and the policy files are in a protected path; edits are tier 3 (U6).
- Audit: every decision in `approval_decisions` (auto decisions sampled, exec and user decisions always logged).
- Rate caps per hour, 2 denials per thread, as in v1 section S5.
- New in v2: enabling a catalog agent or skill is itself an approval (user-only), because it changes what can run.

## 8. Data model (SQLite)

```
agents(id PK, name, description, source ['catalog'|'local'|'builtin'], catalog_path, source_hash,
       model, tools_json, skills_json, enabled, reviewer_role NULL, created_at, updated_at)
skills(id PK, name, source, catalog_path, source_hash, enabled)
projects(id PK, name, path, default_branch, notes)            -- from v1 projects.json
tasks(id PK, title, brief, project_id FK, assigned_agent FK, created_by ['user'|'chief'],
      status ['queued','running','waiting_approval','blocked','done','failed','cancelled'],
      parent_task_id NULL, priority, token_budget, tokens_used, created_at, started_at, finished_at, result_summary)
threads(id PK, kind ['chief'|'task'], task_id NULL FK, agent_id FK, sdk_session_id, cwd, model, title, created_at)
messages(id PK, thread_id FK, role ['user'|'assistant'|'tool'|'system'], text, meta_json, tokens_in, tokens_out, created_at)
handoffs(id PK, from_thread FK, to_agent FK, task_id FK, brief, created_at)
approvals(id PK, thread_id FK, task_id FK, agent_id, tier ['auto'|'exec'|'user'], category, tool_name,
          summary, detail_json, preview, status ['pending','approved','denied','expired','escalated'],
          decided_by ['code'|'cto'|'cmo'|'cfo'|'user'], reason, model, ms, created_at, decided_at)
outward_actions(id PK, approval_id FK, kind, payload_json, status ['pending','sent','failed'], result_json, executed_at)
lessons_index(id PK, path, agents_json, projects_json, tags_json, status, hits, violations, updated_at)   -- cache of vault notes
lesson_proposals(id PK, thread_id FK, trigger, draft_json, status ['proposed','accepted','rejected'], note_path)
usage(id PK, ts, thread_id, agent_id, model, tokens_in, tokens_out, cache_read, cost_estimate, via ['claude'|'hermes'])
events(id PK, ts, thread_id, agent_id, kind, tool, summary)   -- activity feed, from v1
settings(key PK, value_json)                                  -- approval settings, caps, concurrency
```
The vault is the source of truth for lessons; `lessons_index` is a rebuildable cache. DB lives in `%APPDATA%/my-hq-v2/hq.sqlite`, backed up daily (copy, keep 7) and before each migration.

## 9. Folder layout

```
C:/laragon/www/my-hq-v2/
  docs/                      v2-architecture.md, decisions/ (one ADR per decision), relay/ briefs
  vendor/claude-code-templates/   read-only clone (github-scout)
  apps/
    desktop/
      electron/              main.ts, preload.ts, tray.ts, window.ts, ipc/ (zod channel schemas)
      src/                   Vue app: views/ (Chief, Tasks, Approvals, Agents, Brain, Usage, Settings), stores/, components/
  packages/
    engine/                  sdk runner, router, tasks, threads, handoffs, usage, limits
    policy/                  pure classify(), tiers, routing, secret filter (ported from v1)
    approvals/               exec review, caps, outward action broker, audit
    brain/                   vault access, retrieval, lesson drafting, write verdicts
    catalog/                 vendor scanner, lint, enable/disable, diff
    db/                      schema, migrations/*.sql, queries
    shared/                  types, zod schemas
  registry/                  (dev only; runtime copy is in app data) enabled agents and skills
  scripts/                   catalog-index, backup, e2e helpers
  package.json  tsconfig.base.json  eslint config
```
npm workspaces, no Turborepo (one person, small repo).

## 10. Scope

### MVP (usable daily, replaces v1 chat for real work)
1. Electron shell, tray, native notifications, single instance, hardened.
2. Chief chat; rules-first routing plus haiku fallback; creates tasks; assigns to an enabled agent; worker thread with streaming output.
3. Task board (queued, running, waiting, done) and thread view.
4. Catalog browser: search 423 agents, enable/disable with lint and diff, skills tied to agents, tool allow-list.
5. Approvals: ported policy, 3 tiers, exec review, Approvals inbox, outward-action broker for the chosen channels (start with: mail draft to send, git push; others register as "not connected").
6. Brain: pre-work brief (deterministic), lesson proposals from triggers, Lessons inbox, Brain viewer with "open in Obsidian" link.
7. Usage view (tokens per task per day) and caps.
8. SQLite, backup, tests for policy, router, brain retrieval, catalog lint.

### Later
- Phase 5: Hermes free fallback on limit, local Ollama for cheap steps.
- Voice in and out (port v1 `voice*.js`).
- Office/avatar status view (optional, small 2D, not Three.js).
- Scheduled tasks and routines, recurring agents (e.g. daily scan).
- More outward channels (social via official APIs with the approval gate, Drive).
- Windows installer with auto start; code signing only if it ever leaves this PC.
- Import v1 data (events, projects, exec decisions) once, read-only.

### Out of scope
Multi-user, cloud sync, mobile, paid APIs, a public marketplace.

## 11. Phased build plan (who does what)

| Phase | Goal | Work | Owner | Gate |
|---|---|---|---|---|
| 0 | Confirm decisions and spike | Answer section 12; 1 day spike: Electron + SDK `query()` + `canUseTool` + `agents`/`plugins` + `node:sqlite` in `utilityProcess` on this PC | `relay-pm` (brief in `docs/relay/`), CTO (spike review) | Spike passes, ADRs written in `docs/decisions/` |
| 1 | UX spec | Screens for Chief, Tasks, Approvals, Agents catalog, Lessons inbox; low-fi, then design tokens. Work-first, not an office. | `relay-designer` | Jomari approves screens |
| 2 | Core skeleton | Workspace, db + migrations, shared schemas, desktop shell, IPC, Chief chat with one hard-coded agent, usage log | `app-builder` (Axel). Not `hq-dev`: v2 is a new folder and v1's server must not be touched | Runs a real task end to end |
| 3 | Policy and approvals | Port `policy.js` to `packages/policy`, port tests, exec review, approvals inbox, outward-action broker | `app-builder`; CTO reviews against the 23 acceptance cases | All ported tests green |
| 4 | Catalog and agents | Vendor scanner, index, lint, enable/disable UI, skills, router rules | `app-builder` | Enabling an agent changes what the Chief can assign; lint rejects bad frontmatter |
| 5 | Brain | Retrieval brief, triggers, lesson drafting, proposals inbox, `45-Lessons` format, vault note migration helper | `app-builder`; CTO defines format; Chief owns vault content | A seeded mistake is proposed, approved, and injected in the next task |
| 6 | Test | Unit (policy, router, retrieval, lint), integration (SDK mocked), Electron e2e with Playwright; injection tests on exec review (cases 21-22); never touch real accounts | `qa-tester` | Test plan green; no real posts, mail, or pushes |
| 7 | Security review | Electron hardening, IPC allow-list, catalog supply chain, dependency audit, S1-S9 re-checked for the IPC design, vault write paths | `relay-security` (audit only; release is a separate user approval) | Sign-off |
| 8 | Dogfood and ship | One week on real tasks beside v1, fix list, import v1 data, switch | `app-builder` fixes, `qa-tester` regression, `relay-growth` read-only usage stats | Jomari switches |

`hq-dev` stays on v1 only. If v1 and v2 need shared policy code, copy it once; do not share files between the two repos while both live.

Per the deploy checklist skill: v2 is local-only, so "deploy" means building the Windows installer. Before the first switch: env and secrets not in repo, db migration tested on a copy of real data, rollback = v1 still runs untouched, health = the app logs engine errors to a file with rotation and a status line in the tray.

## 12. Open decisions for Jomari

1. Electron as the shell (recommended). OK?
2. Seed the active agent set with your current 24 v1 agents (imported once), or start from zero and pick everything from the catalog?
3. Lessons: auto-promote after N hits with no objection, or always require your click (recommended: your click)?
4. Which outward channels first in MVP: mail, git push, anything else? Others show "not connected".
5. Confirm you accept running the Agent SDK on your Claude subscription login (as v1 does). If Anthropic's terms do not allow it for this app, we need an API key and the cost model changes.
6. Hermes free fallback in phase 5 yes or no? Voice: MVP or later (proposed: later)?
7. v2 starts with `app-builder` (Axel). OK to keep `hq-dev` on v1 only?

## 13. Risks

| Risk | Mitigation |
|---|---|
| Subscription use in a third-party SDK app is restricted | Q5; keep the CLI headless path as fallback; abstract the runner behind one interface |
| Catalog prompts contain unsafe tool lists or injected text | Copy-on-enable, lint, tool allow-list, diff, enable needs approval, no hooks or permissionMode |
| Lessons become noise and bloat the prompt | Hard cap 8 rules, ranking by violations, proposal inbox, retire stale, repeat detection |
| `node:sqlite` unavailable or flagged in the Electron Node | Spike in phase 0; fall back to `better-sqlite3` |
| Skills loading path in the SDK differs from the docs | Spike; fallback is a generated `.claude/` per run |
| Scope creep (office, voice, scheduler) | MVP list above is the contract; extras only after dogfood |
| Per-customer cost | none; single user, no server, no paid API. Only cost is his existing subscription. |
