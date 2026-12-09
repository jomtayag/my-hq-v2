---
id: L-2026-11-10-zh8r
status: proposed
rule: >-
  run the project's own `npm run typecheck`/`build` scripts; bare `tsc --noEmit`
  at a project-references root checks nothing and exits 0 misleadingly.
trigger: asked to verify a build
agents:
  - frontend-developer
tags: []
source: task t-mwax0v8w-0nzy2
evidence: 'Fix Bash denial for routine commands (retry, verify)'
created: '2026-11-10'
hits: 0
violations: 0
---
run the project's own `npm run typecheck`/`build` scripts; bare `tsc --noEmit` at a project-references root checks nothing and exits 0 misleadingly.
