# my-hq v2

A desktop app for your AI team. You talk to the Chief; the Chief assigns work to agents you picked; the team keeps its own brain so mistakes are not repeated. Built from scratch, separate from my-hq v1.

## Run

```
npm install
npm run build
npm run start      # or double-click start.cmd
```
`npm run dev` runs it with hot reload while developing. Needs Claude Code (`claude`) installed and signed in.

## How it works

| Part | What it does | Where |
|---|---|---|
| Chief | Stateless: every message is a fresh one-shot call (`--no-session-persistence`, never `--resume`), so it never re-reads the chat. It gets a capped context instead: its working memory in `brain/Chief/memory.md` (last 20 one-line notes it chose to keep), the last 4 messages (cut to 400 chars) and the last 8 tasks. Measured: ~2.5k tokens per message on an empty chat, ~2.8k with 300 old messages. Default model Haiku. Reads your message, assigns pieces to team agents with full briefs, suggests hires from the catalog when nobody fits, saves "always/never" rules to the brain. Has no tools. `@agent-id task` skips the Chief (no tokens). | `src/main/hq.ts` |
| Team | Browse 400+ agents from claude-code-templates. An agent file is created in `agents/` only when you click Add. Hooks, permission settings, MCP tools and example blocks are stripped. Remove moves the file to `agents/.removed/`. | `src/main/catalog.ts` |
| Skills | Adding an agent first opens a skills step: the best skills for that agent from the 900+ in the catalog (skills its instructions name first, then rare shared subject words), clear fits pre-ticked, plus search. Confirm creates the agent and copies the chosen skills into its private plugin `skills/<agent-id>/` (passed only to that agent with `--plugin-dir`; `allowed-tools` and `hooks` are stripped). Change later with the Skills button. | `src/main/skills.ts` |
| Commands | The same add step suggests commands (ready-made procedures, 348 in the catalog). Chosen ones are cleaned and stored in the agent's folder: `allowed-tools` (which would pre-approve tools and skip Approvals) is removed, and `` !`shell` `` lines (which would run on their own) become plain "check with ..." text. Run one with `@agent-id /command args`, or the Chief adds `command` to an assignment when the agent has a fitting one. The app expands the template itself; nothing runs until the agent asks and the normal approval rules apply. | `src/main/commands.ts` |
| Engine | Each run is your installed `claude -p` on your own login, isolated from v1: no CLAUDE.md files, no user settings, no MCP servers, an explicit tool list, permission mode `dontAsk`. | `src/main/claude.ts` |
| Approvals | Reading, editing files, web lookups and safe checks (git status/diff, tests, builds) run on their own. Any other command is denied first and lands in Approvals, tagged normal / outward / destructive. Approving allows that exact call for that task and resumes the agent. | `src/main/policy.ts` |
| Brain | `brain/`: Standing rules (always injected), Lessons (best 8 matches injected per task, by keyword and agent, no model call), Inbox (proposals), Log. Lessons come from agents' `LESSON:` lines, your deny reasons and your "Save as lesson" feedback; nothing is used until you approve it. A repeated mistake counts as a violation on the old lesson instead of a duplicate. Open `brain/` as an Obsidian vault to browse. | `src/main/brain.ts` |

Data: `data/state.json` (tasks, chat, approvals), `data/settings.json`. Task folders are set in Settings > Projects.

## Test

```
npm test                                   # unit tests
$env:LIVE=1; npx vitest run tests/live.test.ts   # real end-to-end run on Haiku (a few cents)
```
