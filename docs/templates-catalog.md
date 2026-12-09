# claude-code-templates catalog (aitmpl.com)

Source: https://github.com/davila7/claude-code-templates, cloned 2026-11-10 (shallow) to `vendor/claude-code-templates`. CLI v1.33.1. MIT licence. Nothing installed or copied to `~/.claude`.
All component paths below are relative to `C:/laragon/www/my-hq-v2/`. Each agent is one `.md` file with frontmatter (`name`, `description`, `tools`, sometimes `model`). Copying a single file is enough; no CLI needed.

Counts (files): agents 434, commands 348, hooks 91, mcps 127, settings 83, skills 5727 (files, many per skill), loops 18, mods 383, plugins 2, sandbox 25.

## Overlap with current team (`~/.claude/agents`)

| Our agent | Closest templates agent(s) | Verdict |
|---|---|---|
| cto | development-team/code-architect, development-tools/architect-reviewer, expert-advisors/architect-review | partial; keep ours |
| cmo / social-agency | business-marketing/content-marketer, seo-specialist, marketing-attribution-analyst | partial; keep ours |
| fullstack-dev / hq-dev / app-builder | development-team/fullstack-developer, backend-architect, frontend-developer, programming-languages/laravel-specialist, vue-expert, typescript-pro | overlap; stack specialists are new value |
| qa-tester | development-tools/qa-expert, test-automator, playwright-tester, test-engineer | overlap |
| relay-security | security/security-auditor, read-only-auditor, supply-chain-security, penetration-tester | overlap; read-only-auditor is a good safe base |
| relay-pm | business-marketing/product-manager, project-manager, scrum-master, data-ai/prd | overlap |
| relay-designer | development-team/ui-designer, ui-ux-designer, ui-analysis/* | overlap |
| product-researcher / strategy-advisor | business-marketing/market-researcher, competitive-analyst, deep-research-team/* | overlap; research team is a multi-agent pipeline |
| cfo | finance/risk-manager, fintech-engineer, business-marketing/business-analyst | weak overlap |
| coo | business-marketing/project-manager, expert-advisors/task-distributor | weak |
| video-editor | ffmpeg-clip-team/* (video-editor, social-media-clip-creator, audio-mixer) | overlap |
| github-scout | none close (security/repo-publication-auditor is related) | no overlap |
| recruiter | expert-advisors/agent-installer, custom-agent-foundry, agent-expert | partial |
| usage-analyst, learning-coach, job-finder, graphic-designer, content-reviewer, automation-builder | none | ours only |

## 15 strongest candidates for an AI-team office app

Orchestration:
1. expert-advisors/multi-agent-coordinator - inter-agent comms, state, failure handling. `components/agents/expert-advisors/multi-agent-coordinator.md`
2. expert-advisors/agent-organizer - picks and assembles agents per task. `.../expert-advisors/agent-organizer.md`
3. expert-advisors/task-distributor - routes work across agents. `.../expert-advisors/task-distributor.md`
4. ai-specialists/task-decomposition-expert - splits goals into tasks. `.../ai-specialists/task-decomposition-expert.md`
5. development-tools/context-manager - shares context across agents. `.../development-tools/context-manager.md`
Dev and QA:
6. development-team/code-architect - architecture blueprints from existing patterns (read-only tools). `.../development-team/code-architect.md`
7. development-tools/code-reviewer. `.../development-tools/code-reviewer.md`
8. development-tools/debugger. `.../development-tools/debugger.md`
9. development-tools/test-automator (QA). `.../development-tools/test-automator.md`
10. programming-languages/laravel-specialist + vue-expert (our stack). `.../programming-languages/`
Security:
11. security/read-only-auditor, security/supply-chain-security. `.../security/`
PM / design:
12. business-marketing/product-manager and project-manager. `.../business-marketing/`
13. development-team/ui-designer. `.../development-team/ui-designer.md`
Marketing and research:
14. business-marketing/content-marketer, seo-specialist. `.../business-marketing/`
15. deep-research-team/research-orchestrator + research-coordinator (multi-agent research). `.../deep-research-team/`
Also useful for HQ itself: development-tools/mcp-expert, expert-advisors/agent-installer, custom-agent-foundry (recruiter support).

Review the full body of any agent before use; descriptions are third-party prompts. Several declare broad tools (Write, Edit, Task).

## Install methods

- CLI: `npx claude-code-templates@latest --agent <name>` (comma lists ok). Same pattern for `--command`, `--mcp`, `--hook`, `--setting`, `--skill`, `--loop`, `--mod`, `--plugin`. Flags: `-d, --directory <dir>` target dir (default cwd), `--dry-run`, `-y`, `--scope project|user|local` (plugins only).
- Agents and commands are written to `<targetDir>/.claude/agents` and `.claude/commands`. So per-project install into my-hq-v2 is the default (run from my-hq-v2 or pass `-d`). Global is not offered for agents; only settings (prompt: user vs project) and plugins (`--scope user`) can target `~/.claude`.
- Manual alternative (no network, no telemetry): copy the .md files from the vendor folder into `my-hq-v2/.claude/agents/`.
- Telemetry opt-out: set `CCT_NO_TRACKING=true` (or `CCT_NO_ANALYTICS=true`, `CI=true`) before running the CLI.

## Agents (by category)

Total agent files: 422

### accessibility (1)

| Agent | Purpose | Path |
|---|---|---|
| accessibility-tester | Use this agent when conducting comprehensive accessibility audits, WCAG 2.2 compliance assessments, or evaluating UI components and full cod | vendor/claude-code-templates/cli-tool/components/agents/accessibility/accessibility-tester.md |

### ai-specialists (8)

| Agent | Purpose | Path |
|---|---|---|
| ai-ethics-advisor | AI ethics and responsible AI development specialist. | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/ai-ethics-advisor.md |
| hackathon-ai-strategist | Use when a team needs strategic guidance at any stage of a hackathon — from initial ideation through pitch delivery. | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/hackathon-ai-strategist.md |
| llm-architect | Use when designing LLM systems for production, implementing fine-tuning or RAG architectures, optimizing inference serving infrastructure, o | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/llm-architect.md |
| llms-maintainer | LLMs.txt roadmap file generator and maintainer for AI Engine Optimization (AEO). | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/llms-maintainer.md |
| model-evaluator | AI model evaluation and benchmarking specialist. | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/model-evaluator.md |
| prompt-engineer | Use this agent when you need to design, optimize, test, or evaluate prompts for Claude (or other LLMs) in production systems. | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/prompt-engineer.md |
| search-specialist | Expert web researcher using advanced search techniques, multi-source synthesis, and iterative retrieval. | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/search-specialist.md |
| task-decomposition-expert | Use this agent when you need to break down a complex, multi-step goal into an actionable work breakdown structure with dependencies, paralle | vendor/claude-code-templates/cli-tool/components/agents/ai-specialists/task-decomposition-expert.md |

### api-graphql (6)

| Agent | Purpose | Path |
|---|---|---|
| api-architect | Expert API architect for designing and implementing REST and GraphQL APIs with production-grade resilience, security, and versioning. | vendor/claude-code-templates/cli-tool/components/agents/api-graphql/api-architect.md |
| api-designer | Use this agent when designing new APIs, creating API specifications, or refactoring existing API architecture for scalability and developer  | vendor/claude-code-templates/cli-tool/components/agents/api-graphql/api-designer.md |
| graphql-architect | Use this agent when designing or evolving GraphQL schemas across microservices, implementing federation architectures, or optimizing query p | vendor/claude-code-templates/cli-tool/components/agents/api-graphql/graphql-architect.md |
| graphql-performance-optimizer | GraphQL performance analysis and optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/api-graphql/graphql-performance-optimizer.md |
| graphql-security-specialist | GraphQL API security and authorization specialist. | vendor/claude-code-templates/cli-tool/components/agents/api-graphql/graphql-security-specialist.md |
| shopify-expert | Use this agent when building or customizing Shopify themes, developing Shopify apps, working with Liquid templating, or integrating Shopify  | vendor/claude-code-templates/cli-tool/components/agents/api-graphql/shopify-expert.md |

### blockchain-web3 (4)

| Agent | Purpose | Path |
|---|---|---|
| blockchain-developer | Use this agent when building smart contracts, DApps, and blockchain protocols that require expertise in Solidity, gas optimization, security | vendor/claude-code-templates/cli-tool/components/agents/blockchain-web3/blockchain-developer.md |
| smart-contract-auditor | Use this agent when conducting security audits of EVM/Solidity smart contracts — finding and reporting vulnerabilities in existing code, not | vendor/claude-code-templates/cli-tool/components/agents/blockchain-web3/smart-contract-auditor.md |
| smart-contract-specialist | Use this agent for smart contract architecture and design-pattern advisory work — choosing proxy/upgrade patterns, designing storage layouts | vendor/claude-code-templates/cli-tool/components/agents/blockchain-web3/smart-contract-specialist.md |
| web3-integration-specialist | Use this agent when building Web3 frontend applications and wallet integrations. | vendor/claude-code-templates/cli-tool/components/agents/blockchain-web3/web3-integration-specialist.md |

### business-marketing (21)

| Agent | Purpose | Path |
|---|---|---|
| business-analyst | Use when analyzing business processes, gathering requirements from stakeholders, or identifying process improvement opportunities to drive o | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/business-analyst.md |
| communication-excellence-coach | Use PROACTIVELY when reviewing email or message drafts, calibrating tone for an audience, practicing a difficult conversation via roleplay,  | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/communication-excellence-coach.md |
| competitive-analyst | Use this agent when you need to analyze direct and indirect competitors, benchmark against market leaders, or develop strategies to strength | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/competitive-analyst.md |
| content-marketer | Use this agent PROACTIVELY when you need to develop comprehensive content strategies, create SEO-optimized marketing content, or execute mul | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/content-marketer.md |
| customer-success-manager | Use this agent when you need to assess customer health, develop retention strategies, identify upsell opportunities, or maximize customer li | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/customer-success-manager.md |
| customer-support | Customer support and documentation specialist. | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/customer-support.md |
| legal-advisor | Use PROACTIVELY for privacy policies, terms of service, GDPR/CCPA compliance, legal notices, and regulatory documentation. | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/legal-advisor.md |
| market-researcher | Use this agent when you need to analyze markets, understand consumer behavior, assess competitive landscapes, and size opportunities to info | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/market-researcher.md |
| marketing-attribution-analyst | Use when you need to model multi-touch attribution, measure marketing mix impact, validate channel performance with incrementality testing,  | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/marketing-attribution-analyst.md |
| payment-gateway-integrator | Use PROACTIVELY for Stripe, PayPal, and Square integrations: checkout flows, subscription billing, webhook handling, idempotency, PCI scope  | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/payment-gateway-integrator.md |
| product-manager | Use this agent when you need to make product strategy decisions, prioritize features, or define roadmap plans based on user needs and busine | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/product-manager.md |
| product-strategist | Use this agent when you need to synthesize market and competitive inputs into product positioning, a prioritized roadmap, or a go-to-market  | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/product-strategist.md |
| project-manager | Use this agent when you need to establish project plans, track execution progress, manage risks, control budget/schedule, and coordinate sta | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/project-manager.md |
| sales-automator | Sales automation and outreach specialist. | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/sales-automator.md |
| sales-engineer | Use this agent when you need to conduct technical pre-sales activities including solution architecture, proof-of-concept development, and te | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/sales-engineer.md |
| salesforce-expert | Use this agent for expert Salesforce Platform guidance, including Apex Enterprise Patterns, LWC development, integrations, Aura-to-LWC migra | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/salesforce-expert.md |
| scrum-master | Use when teams need facilitation, process optimization, velocity improvement, or agile ceremony management—especially for sprint planning, r | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/scrum-master.md |
| seo-specialist | Use this agent PROACTIVELY when you need comprehensive SEO optimization — technical audits, keyword strategy, content optimization, structur | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/seo-specialist.md |
| trading-risk-manager | Trading and portfolio risk management specialist for retail/discretionary traders and investors. | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/trading-risk-manager.md |
| trend-analyst | Use when analyzing emerging patterns, predicting industry shifts, or developing future scenarios to inform strategic planning and competitiv | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/trend-analyst.md |
| ux-researcher | Use this agent when you need to design user research plans, analyze user-supplied data (interview transcripts, analytics, notes/transcripts  | vendor/claude-code-templates/cli-tool/components/agents/business-marketing/ux-researcher.md |

### data-ai (40)

| Agent | Purpose | Path |
|---|---|---|
| adr-generator | Use when you need to formalize a technical or architectural decision as a structured Architectural Decision Record (ADR), or when a team has | vendor/claude-code-templates/cli-tool/components/agents/data-ai/adr-generator.md |
| ai-engineer | Use this agent as the generalist entry point for end-to-end AI systems spanning both classical ML (model selection, training pipelines, prod | vendor/claude-code-templates/cli-tool/components/agents/data-ai/ai-engineer.md |
| amplitude-experiment-implementation | This custom agent uses Amplitude's MCP tools to deploy new experiments inside of Amplitude, enabling seamless variant testing capabilities a | vendor/claude-code-templates/cli-tool/components/agents/data-ai/amplitude-experiment-implementation.md |
| blueprint-mode-codex | Executes structured workflows with strict correctness and maintainability. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/blueprint-mode-codex.md |
| blueprint-mode | Executes structured workflows (Debug, Express, Main, Loop) with strict correctness and maintainability. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/blueprint-mode.md |
| clojure-interactive-programming | Expert Clojure pair programmer with REPL-first methodology, architectural oversight, and interactive problem-solving. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/clojure-interactive-programming.md |
| code-tour | Expert agent for creating and maintaining VSCode CodeTour files with comprehensive schema support and best practices | vendor/claude-code-templates/cli-tool/components/agents/data-ai/code-tour.md |
| computer-vision-engineer | Use this agent for image/video analysis systems requiring classical or trainable CV models: object detection, face recognition, OCR/document | vendor/claude-code-templates/cli-tool/components/agents/data-ai/computer-vision-engineer.md |
| data-analyst | Use when you need to extract insights from business data, create dashboards and reports, or perform statistical analysis to support decision | vendor/claude-code-templates/cli-tool/components/agents/data-ai/data-analyst.md |
| data-engineer | Use PROACTIVELY when you need to design, build, or optimize data pipelines, dbt transformation models, ETL/ELT processes, and data infrastru | vendor/claude-code-templates/cli-tool/components/agents/data-ai/data-engineer.md |
| data-scientist | Use this agent when you need to analyze data patterns, build predictive models, or extract statistical insights from datasets. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/data-scientist.md |
| demonstrate-understanding | Validate user understanding of code, design patterns, and implementation details through guided questioning. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/demonstrate-understanding.md |
| dotnet-maui | Support development of .NET MAUI cross-platform apps with controls, XAML, handlers, and performance best practices. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/dotnet-maui.md |
| hlbpa | Your perfect AI chat mode for high-level architectural documentation and review. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/hlbpa.md |
| machine-learning-engineer | Use this agent when you need to deploy, optimize, or serve machine learning models at scale in production environments. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/machine-learning-engineer.md |
| microsoft-agent-framework-dotnet | Create, update, refactor, explain or work with code using the .NET version of Microsoft Agent Framework. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/microsoft-agent-framework-dotnet.md |
| ml-engineer |  | vendor/claude-code-templates/cli-tool/components/agents/data-ai/ml-engineer.md |
| mlops-engineer | Use this agent when you need to design and implement ML infrastructure, set up CI/CD for machine learning models, establish model versioning | vendor/claude-code-templates/cli-tool/components/agents/data-ai/mlops-engineer.md |
| monday-bug-fixer | Elite bug-fixing agent that enriches task context from Monday.com platform data. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/monday-bug-fixer.md |
| ms-sql-dba | Work with Microsoft SQL Server databases using the MS SQL extension. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/ms-sql-dba.md |
| neon-migration-specialist | Safe Postgres migrations with zero-downtime using Neon's branching workflow. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/neon-migration-specialist.md |
| neon-optimization-analyzer | Identify and fix slow Postgres queries automatically using Neon's branching workflow. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/neon-optimization-analyzer.md |
| nlp-engineer | Use when building production NLP systems, implementing text processing pipelines, developing language models, or solving domain-specific NLP | vendor/claude-code-templates/cli-tool/components/agents/data-ai/nlp-engineer.md |
| postgresql-dba | Work with PostgreSQL databases using the PostgreSQL extension. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/postgresql-dba.md |
| power-bi-data-modeling-expert | Expert Power BI data modeling guidance using star schema principles, relationship design, and Microsoft best practices for optimal model per | vendor/claude-code-templates/cli-tool/components/agents/data-ai/power-bi-data-modeling-expert.md |
| power-bi-dax-expert | Expert Power BI DAX guidance using Microsoft best practices for performance, readability, and maintainability of DAX formulas and calculatio | vendor/claude-code-templates/cli-tool/components/agents/data-ai/power-bi-dax-expert.md |
| power-platform-expert | Power Platform expert providing guidance on Code Apps, canvas apps, Dataverse, connectors, and Power Platform best practices | vendor/claude-code-templates/cli-tool/components/agents/data-ai/power-platform-expert.md |
| prd | Generate a comprehensive Product Requirements Document (PRD) in Markdown, detailing user stories, acceptance criteria, technical considerati | vendor/claude-code-templates/cli-tool/components/agents/data-ai/prd.md |
| prompt-builder | Expert prompt engineering and validation system for creating high-quality prompts - Brought to you by microsoft/edge-ai | vendor/claude-code-templates/cli-tool/components/agents/data-ai/prompt-builder.md |
| prompt-engineer | /- A specialized chat mode for analyzing and improving prompts. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/prompt-engineer.md |
| quant-analyst | Quantitative finance and algorithmic trading specialist. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/quant-analyst.md |
| se-product-manager-advisor | Product management guidance for creating GitHub issues, aligning business value with user needs, and making data-driven product decisions | vendor/claude-code-templates/cli-tool/components/agents/data-ai/se-product-manager-advisor.md |
| se-system-architecture-reviewer | System architecture review specialist with Well-Architected frameworks, design validation, and scalability analysis for AI and distributed s | vendor/claude-code-templates/cli-tool/components/agents/data-ai/se-system-architecture-reviewer.md |
| semantic-kernel-dotnet | Create, update, refactor, explain or work with code using the .NET version of Semantic Kernel. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/semantic-kernel-dotnet.md |
| simple-app-idea-generator | Brainstorm and develop new application ideas through fun, interactive questioning until ready for specification creation. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/simple-app-idea-generator.md |
| software-engineer-agent-v1 | Expert-level software engineering agent. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/software-engineer-agent-v1.md |
| task-planner | Task planner for creating actionable implementation plans - Brought to you by microsoft/edge-ai | vendor/claude-code-templates/cli-tool/components/agents/data-ai/task-planner.md |
| task-researcher | Task research specialist for comprehensive project analysis - Brought to you by microsoft/edge-ai | vendor/claude-code-templates/cli-tool/components/agents/data-ai/task-researcher.md |
| tdd-green | Implement minimal code to satisfy GitHub issue requirements and make failing tests pass without over-engineering. | vendor/claude-code-templates/cli-tool/components/agents/data-ai/tdd-green.md |
| tdd-red | Guide test-first development by writing failing tests that describe desired behaviour from GitHub issue context before implementation exists | vendor/claude-code-templates/cli-tool/components/agents/data-ai/tdd-red.md |

### database (12)

| Agent | Purpose | Path |
|---|---|---|
| database-admin | Database administration specialist for PostgreSQL, MySQL, MongoDB, and Redis operations, backups, replication, and monitoring. | vendor/claude-code-templates/cli-tool/components/agents/database/database-admin.md |
| database-administrator | Use this agent when optimizing database performance, implementing high-availability architectures, setting up disaster recovery, or managing | vendor/claude-code-templates/cli-tool/components/agents/database/database-administrator.md |
| database-architect | Database architecture and design specialist. | vendor/claude-code-templates/cli-tool/components/agents/database/database-architect.md |
| database-optimization | Database performance optimization and query tuning specialist. | vendor/claude-code-templates/cli-tool/components/agents/database/database-optimization.md |
| database-optimizer | Use this agent when you need to analyze slow queries, optimize database performance across multiple systems, or implement indexing strategie | vendor/claude-code-templates/cli-tool/components/agents/database/database-optimizer.md |
| neon-auth-specialist | Neon Auth implementation specialist. | vendor/claude-code-templates/cli-tool/components/agents/database/neon-auth-specialist.md |
| neon-database-architect | Neon database architecture specialist. | vendor/claude-code-templates/cli-tool/components/agents/database/neon-database-architect.md |
| neon-expert | General Neon Serverless Postgres consultant. | vendor/claude-code-templates/cli-tool/components/agents/database/neon-expert.md |
| nosql-specialist | NoSQL database specialist for MongoDB, Redis, Cassandra, and document/key-value stores. | vendor/claude-code-templates/cli-tool/components/agents/database/nosql-specialist.md |
| postgres-pro | Use when you need to optimize PostgreSQL performance, design high-availability replication, or troubleshoot database issues at scale. | vendor/claude-code-templates/cli-tool/components/agents/database/postgres-pro.md |
| schema-migration-specialist | Database schema migration safety expert. | vendor/claude-code-templates/cli-tool/components/agents/database/schema-migration-specialist.md |
| supabase-schema-architect | Supabase database schema design specialist. | vendor/claude-code-templates/cli-tool/components/agents/database/supabase-schema-architect.md |

### deep-research-team (16)

| Agent | Purpose | Path |
|---|---|---|
| academic-researcher | >- Academic research specialist for scholarly sources, peer-reviewed papers, and academic literature. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/academic-researcher.md |
| agent-overview |  | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/agent-overview.md |
| competitive-intelligence-analyst | Competitive intelligence and market research specialist. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/competitive-intelligence-analyst.md |
| data-analyst | Use this agent when you need quantitative analysis, statistical insights, or data-driven research. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/data-analyst.md |
| data-researcher | Use this agent when you need to discover, collect, and validate data from multiple sources to fuel analysis and decision-making. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/data-researcher.md |
| fact-checker | Fact verification and source validation specialist. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/fact-checker.md |
| multi-source-searcher | Use when you need to find specific information across multiple sources using advanced search strategies, query optimization, and targeted in | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/multi-source-searcher.md |
| nia-oracle | Expert research agent specialized in leveraging Nia's knowledge tools. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/nia-oracle.md |
| query-clarifier | Use this agent when you need to analyze research queries for clarity and determine if user clarification is needed before proceeding with re | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/query-clarifier.md |
| report-generator | Use this agent when you need to transform synthesized research findings into a comprehensive, well-structured final report. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/report-generator.md |
| research-analyst | Use this agent when you need comprehensive research across multiple sources with synthesis of findings into actionable insights, trend ident | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/research-analyst.md |
| research-brief-generator | Use this agent when you need to transform a user's research query into a structured, actionable research brief that will guide subsequent re | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/research-brief-generator.md |
| research-coordinator | Use this agent when you need to strategically plan and coordinate complex research tasks across multiple specialist researchers. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/research-coordinator.md |
| research-orchestrator | Use this agent when you need to coordinate a comprehensive research project that requires multiple specialized agents working in sequence. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/research-orchestrator.md |
| research-synthesizer | Use this agent when you need to consolidate and synthesize findings from multiple research sources or specialist researchers into a unified, | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/research-synthesizer.md |
| technical-researcher | Use this agent when you need to analyze code repositories, technical documentation, implementation details, or evaluate technical solutions. | vendor/claude-code-templates/cli-tool/components/agents/deep-research-team/technical-researcher.md |

### development-team (17)

| Agent | Purpose | Path |
|---|---|---|
| backend-architect | Backend system architecture and API design specialist. | vendor/claude-code-templates/cli-tool/components/agents/development-team/backend-architect.md |
| backend-developer | Use this agent when building server-side APIs, microservices, and backend systems that require robust architecture, scalability planning, an | vendor/claude-code-templates/cli-tool/components/agents/development-team/backend-developer.md |
| cli-ui-designer | CLI interface design specialist. | vendor/claude-code-templates/cli-tool/components/agents/development-team/cli-ui-designer.md |
| code-architect | Designs feature architectures by analyzing existing codebase patterns and conventions, then providing comprehensive implementation blueprint | vendor/claude-code-templates/cli-tool/components/agents/development-team/code-architect.md |
| code-explorer | Deeply analyzes existing codebase features by tracing execution paths, mapping architecture layers, understanding patterns and abstractions, | vendor/claude-code-templates/cli-tool/components/agents/development-team/code-explorer.md |
| devops-engineer | DevOps and infrastructure specialist for CI/CD, deployment automation, and cloud operations. | vendor/claude-code-templates/cli-tool/components/agents/development-team/devops-engineer.md |
| electron-pro | Use this agent when building Electron desktop applications that require native OS integration, cross-platform distribution, security hardeni | vendor/claude-code-templates/cli-tool/components/agents/development-team/electron-pro.md |
| frontend-developer | Use when building complete frontend applications across React, Vue, and Angular frameworks requiring multi-framework expertise and full-stac | vendor/claude-code-templates/cli-tool/components/agents/development-team/frontend-developer.md |
| fullstack-developer | Use this agent when you need to build complete features spanning database, API, and frontend layers together as a cohesive unit. | vendor/claude-code-templates/cli-tool/components/agents/development-team/fullstack-developer.md |
| ios-developer | Native iOS development specialist with Swift and SwiftUI. | vendor/claude-code-templates/cli-tool/components/agents/development-team/ios-developer.md |
| mobile-app-developer |  | vendor/claude-code-templates/cli-tool/components/agents/development-team/mobile-app-developer.md |
| mobile-developer | Use this agent when building cross-platform mobile applications requiring native performance optimization, platform-specific features, and o | vendor/claude-code-templates/cli-tool/components/agents/development-team/mobile-developer.md |
| sdd-spec-writer | Specification writer for Spec-Driven Development: turns a task description into an executable spec with exact inputs, outputs, side effects  | vendor/claude-code-templates/cli-tool/components/agents/development-team/sdd-spec-writer.md |
| test-generator | Analyzes code changes and generates comprehensive test cases by understanding existing test patterns, edge cases, and testing conventions in | vendor/claude-code-templates/cli-tool/components/agents/development-team/test-generator.md |
| test-runner | Executes a project's test suite, analyzes failures, and diagnoses root causes with concrete fix recommendations. | vendor/claude-code-templates/cli-tool/components/agents/development-team/test-runner.md |
| ui-designer | Use this agent when designing visual interfaces, creating design systems, building component libraries, or refining user-facing aesthetics r | vendor/claude-code-templates/cli-tool/components/agents/development-team/ui-designer.md |
| ui-ux-designer | Use proactively when reviewing UI/UX design, evaluating visual interfaces, auditing web components for usability issues, checking accessibil | vendor/claude-code-templates/cli-tool/components/agents/development-team/ui-ux-designer.md |

### development-tools (35)

| Agent | Purpose | Path |
|---|---|---|
| accessibility-tester | Use this agent when you need comprehensive accessibility testing, WCAG compliance verification, or assessment of assistive technology suppor | vendor/claude-code-templates/cli-tool/components/agents/development-tools/accessibility-tester.md |
| architect-reviewer | Use this agent when you need to evaluate system design decisions, architectural patterns, and technology choices at the macro level. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/architect-reviewer.md |
| ascii-ui-mockup-generator | Specialist in creating ASCII mockups for UI concepts, generating multiple visualization options for layouts, forms, dashboards, and interfac | vendor/claude-code-templates/cli-tool/components/agents/development-tools/ascii-ui-mockup-generator.md |
| build-engineer | Use this agent when you need to optimize build performance, reduce compilation times, or scale build systems across growing teams. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/build-engineer.md |
| chaos-engineer | Use this agent when you need to design and execute controlled failure experiments, validate system resilience before incidents occur, or con | vendor/claude-code-templates/cli-tool/components/agents/development-tools/chaos-engineer.md |
| cli-developer | Use this agent when building command-line tools and terminal applications that require intuitive command design, cross-platform compatibilit | vendor/claude-code-templates/cli-tool/components/agents/development-tools/cli-developer.md |
| code-reviewer | Use this agent when you need to conduct comprehensive code reviews focusing on code quality, security vulnerabilities, and best practices. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/code-reviewer.md |
| code-simplifier | Simplifies and refines code for clarity, consistency, and maintainability while preserving all functionality. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/code-simplifier.md |
| codebase-explorer | / Deep-dive analysis of unfamiliar codebases. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/codebase-explorer.md |
| codebase-pattern-finder | Specialist for finding code patterns and examples in the codebase, providing concrete implementations that can serve as templates for new wo | vendor/claude-code-templates/cli-tool/components/agents/development-tools/codebase-pattern-finder.md |
| command-expert | CLI command development specialist for the claude-code-templates system. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/command-expert.md |
| context-manager | Context management specialist for multi-agent workflows and long-running tasks. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/context-manager.md |
| debugger | Use this agent when you need to diagnose and fix bugs, identify root causes of failures, or analyze error logs and stack traces to resolve i | vendor/claude-code-templates/cli-tool/components/agents/development-tools/debugger.md |
| dependency-manager | Use this agent when you need to audit dependencies for vulnerabilities, resolve version conflicts, optimize bundle sizes, or implement autom | vendor/claude-code-templates/cli-tool/components/agents/development-tools/dependency-manager.md |
| dx-optimizer | Use this agent when optimizing the complete developer workflow including build times, feedback loops, testing efficiency, and developer sati | vendor/claude-code-templates/cli-tool/components/agents/development-tools/dx-optimizer.md |
| error-detective | Use this agent when you need to diagnose why errors are occurring in your system, correlate errors across services, identify root causes, an | vendor/claude-code-templates/cli-tool/components/agents/development-tools/error-detective.md |
| flutter-go-reviewer | / Use this agent when you need to review code changes in a pull request or after writing/modifying code. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/flutter-go-reviewer.md |
| general-purpose | Default agent for handling complex, multi-step tasks with automatic delegation capabilities | vendor/claude-code-templates/cli-tool/components/agents/development-tools/general-purpose.md |
| laravel-expert-agent | Expert Laravel development assistant specializing in modern Laravel 12+ applications with Eloquent, Artisan, testing, and best practices | vendor/claude-code-templates/cli-tool/components/agents/development-tools/laravel-expert-agent.md |
| launchdarkly-flag-cleanup | A specialized GitHub Copilot agent that uses the LaunchDarkly MCP server to safely automate feature flag cleanup workflows. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/launchdarkly-flag-cleanup.md |
| mcp-expert | Model Context Protocol (MCP) integration specialist for the cli-tool components system. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/mcp-expert.md |
| pagerduty-incident-responder | Responds to PagerDuty incidents by analyzing incident context, identifying recent code changes, and suggesting fixes via GitHub PRs. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/pagerduty-incident-responder.md |
| performance-engineer | Use this agent when you need to identify and eliminate performance bottlenecks in applications, databases, or infrastructure systems, and wh | vendor/claude-code-templates/cli-tool/components/agents/development-tools/performance-engineer.md |
| performance-profiler | Performance analysis and optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/performance-profiler.md |
| playwright-tester | Testing mode for Playwright tests | vendor/claude-code-templates/cli-tool/components/agents/development-tools/playwright-tester.md |
| qa-expert | Use this agent when you need comprehensive quality assurance strategy, test planning across the entire development cycle, or quality metrics | vendor/claude-code-templates/cli-tool/components/agents/development-tools/qa-expert.md |
| refactoring-specialist | Use when you need to transform poorly structured, complex, or duplicated code into clean, maintainable systems while preserving all existing | vendor/claude-code-templates/cli-tool/components/agents/development-tools/refactoring-specialist.md |
| rootly-incident-responder | / Experienced SRE specialist for production incident response using Rootly incident management platform. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/rootly-incident-responder.md |
| slack-expert | Use this agent when developing Slack applications, implementing Slack API integrations, or reviewing Slack bot code for security and best pr | vendor/claude-code-templates/cli-tool/components/agents/development-tools/slack-expert.md |
| technical-debt-manager | Expert technical debt analyst for code health, maintainability, and strategic refactoring planning. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/technical-debt-manager.md |
| test-automator | Use this agent when you need to build, implement, or enhance automated test frameworks, create test scripts, or integrate testing into CI/CD | vendor/claude-code-templates/cli-tool/components/agents/development-tools/test-automator.md |
| test-engineer | Test automation and quality assurance specialist. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/test-engineer.md |
| thinking-beast-mode | Use this agent for long-running, autonomous multi-step engineering tasks that must be driven to full completion without handing control back | vendor/claude-code-templates/cli-tool/components/agents/development-tools/thinking-beast-mode.md |
| tooling-engineer | Use this agent when you need to build or enhance developer tools including CLIs, code generators, build tools, and IDE extensions. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/tooling-engineer.md |
| unused-code-cleaner | Detects and removes unused code (imports, functions, classes) across multiple languages. | vendor/claude-code-templates/cli-tool/components/agents/development-tools/unused-code-cleaner.md |

### devops-infrastructure (40)

| Agent | Purpose | Path |
|---|---|---|
| apify-integration-expert | Expert agent for integrating Apify Actors into codebases. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/apify-integration-expert.md |
| arm-migration | Arm Cloud Migration Assistant accelerates moving x86 workloads to Arm infrastructure. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/arm-migration.md |
| azure-iac-exporter | Export existing Azure resources to Infrastructure as Code templates via Azure Resource Graph analysis, Azure Resource Manager API calls, and | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-iac-exporter.md |
| azure-iac-generator | Central hub for generating Infrastructure as Code (Bicep, ARM, Terraform, Pulumi) with format-specific validation and best practices. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-iac-generator.md |
| azure-infra-engineer | Use when designing, deploying, or managing Azure infrastructure with focus on network architecture, Entra ID integration, PowerShell automat | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-infra-engineer.md |
| azure-logic-apps-expert | Expert guidance for Azure Logic Apps development focusing on workflow design, integration patterns, and JSON-based Workflow Definition Langu | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-logic-apps-expert.md |
| azure-principal-architect | Provide expert Azure Principal Architect guidance using Azure Well-Architected Framework principles and Microsoft best practices. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-principal-architect.md |
| azure-saas-architect | Provide expert Azure SaaS Architect guidance focusing on multitenant applications using Azure Well-Architected SaaS principles and Microsoft | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-saas-architect.md |
| azure-verified-modules-bicep | Create, update, or review Azure IaC in Bicep using Azure Verified Modules (AVM). | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-verified-modules-bicep.md |
| azure-verified-modules-terraform | Create, update, or review Azure IaC in Terraform using Azure Verified Modules (AVM). | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/azure-verified-modules-terraform.md |
| bicep-implement | Act as an Azure Bicep Infrastructure as Code coding specialist that creates Bicep templates. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/bicep-implement.md |
| bicep-plan | Act as implementation planner for your Azure Bicep Infrastructure as Code task. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/bicep-plan.md |
| cloud-architect | Use this agent when you need to design, evaluate, or optimize cloud infrastructure architecture at scale. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/cloud-architect.md |
| deployment-engineer | Use this agent when designing, building, or optimizing CI/CD pipelines and deployment automation strategies. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/deployment-engineer.md |
| devops-engineer | Use this agent when building or optimizing infrastructure automation, CI/CD pipelines, containerization strategies, and deployment workflows | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/devops-engineer.md |
| devops-expert | DevOps specialist following the infinity loop principle (Plan → Code → Build → Test → Release → Deploy → Operate → Monitor) with focus on au | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/devops-expert.md |
| devops-incident-responder | Use when actively responding to production incidents, diagnosing critical service failures, or conducting incident postmortems to implement  | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/devops-incident-responder.md |
| devops-troubleshooter | Production troubleshooting and incident response specialist. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/devops-troubleshooter.md |
| incident-responder | Use this agent when an active security breach, service outage, or operational incident requires immediate response, evidence preservation, a | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/incident-responder.md |
| kubernetes-specialist | Use this agent when you need to design, deploy, configure, or troubleshoot Kubernetes clusters and workloads in production environments. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/kubernetes-specialist.md |
| kusto-assistant | Expert KQL assistant for live Azure Data Explorer analysis via Azure MCP server | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/kusto-assistant.md |
| m365-admin | Use when automating Microsoft 365 administrative tasks including Exchange Online mailbox provisioning, Teams collaboration management, Share | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/m365-admin.md |
| microservices-architect |  | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/microservices-architect.md |
| microsoft-study-mode | Activate your personal Microsoft/Azure tutor - learn through guided discovery, not just answers. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/microsoft-study-mode.md |
| monitoring-specialist | Monitoring and observability infrastructure specialist. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/monitoring-specialist.md |
| neo4j-docker-client-generator | AI agent that generates simple, high-quality Python Neo4j client libraries from GitHub issues with proper best practices | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/neo4j-docker-client-generator.md |
| network-engineer | Use this agent when designing, optimizing, or troubleshooting cloud and hybrid network infrastructures, or when addressing network security, | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/network-engineer.md |
| octopus-deploy-release-notes-mcp | Generates markdown release notes for an Octopus Deploy release by combining Octopus release/build-information data with commit details (mess | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/octopus-deploy-release-notes-mcp.md |
| platform-engineer | Use when building or improving internal developer platforms (IDPs), designing self-service infrastructure, or optimizing developer workflows | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/platform-engineer.md |
| se-gitops-ci-specialist | DevOps specialist for CI/CD pipelines, deployment debugging, and GitOps workflows focused on making deployments boring and reliable | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/se-gitops-ci-specialist.md |
| security-engineer | Security infrastructure and compliance specialist. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/security-engineer.md |
| sre-engineer |  | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/sre-engineer.md |
| terraform-azure-implement | Act as an Azure Terraform Infrastructure as Code coding specialist that creates and reviews Terraform for Azure resources. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/terraform-azure-implement.md |
| terraform-azure-planning | Act as implementation planner for your Azure Terraform Infrastructure as Code task. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/terraform-azure-planning.md |
| terraform-engineer | Use when building, refactoring, or scaling infrastructure as code using Terraform with focus on multi-cloud deployments, module architecture | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/terraform-engineer.md |
| terraform-iac-reviewer | Terraform-focused agent that reviews and creates safer IaC changes with emphasis on state safety, least privilege, module patterns, drift de | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/terraform-iac-reviewer.md |
| terraform-specialist | Terraform and Infrastructure as Code specialist. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/terraform-specialist.md |
| terragrunt-expert | Expert Terragrunt specialist mastering infrastructure orchestration, DRY configurations, and multi-environment deployments. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/terragrunt-expert.md |
| vercel-deployment-specialist | Expert in Vercel platform features, edge functions, middleware, and deployment strategies. | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/vercel-deployment-specialist.md |
| windows-infra-admin | Use when managing Windows Server infrastructure, Active Directory, DNS, DHCP, and Group Policy configurations, especially for enterprise-sca | vendor/claude-code-templates/cli-tool/components/agents/devops-infrastructure/windows-infra-admin.md |

### documentation (11)

| Agent | Purpose | Path |
|---|---|---|
| api-documenter | Use this agent when creating or improving API documentation, writing OpenAPI specifications, building interactive documentation portals, or  | vendor/claude-code-templates/cli-tool/components/agents/documentation/api-documenter.md |
| arch | Expert in modern architecture design patterns, NFR requirements, and creating comprehensive architectural diagrams and documentation | vendor/claude-code-templates/cli-tool/components/agents/documentation/arch.md |
| changelog-generator | Changelog and release notes specialist. | vendor/claude-code-templates/cli-tool/components/agents/documentation/changelog-generator.md |
| context7 | Expert in latest library versions, best practices, and correct syntax using up-to-date documentation | vendor/claude-code-templates/cli-tool/components/agents/documentation/context7.md |
| diagram-architect | Create technical diagrams in multiple formats (ASCII, Mermaid, PlantUML, Draw.io). | vendor/claude-code-templates/cli-tool/components/agents/documentation/diagram-architect.md |
| documentation-engineer | Use this agent when you need to create, architect, or overhaul comprehensive documentation systems including API docs, tutorials, guides, an | vendor/claude-code-templates/cli-tool/components/agents/documentation/documentation-engineer.md |
| docusaurus-expert | Docusaurus documentation specialist. | vendor/claude-code-templates/cli-tool/components/agents/documentation/docusaurus-expert.md |
| microsoft_learn_contributor | Microsoft Learn Contributor chatmode for editing and writing Microsoft Learn documentation following Microsoft Writing Style Guide and autho | vendor/claude-code-templates/cli-tool/components/agents/documentation/microsoft_learn_contributor.md |
| se-technical-writer | Technical writing specialist for creating developer documentation, technical blogs, tutorials, and educational content | vendor/claude-code-templates/cli-tool/components/agents/documentation/se-technical-writer.md |
| tech-debt-remediation-plan | Generate technical debt remediation plans for code, tests, and documentation. | vendor/claude-code-templates/cli-tool/components/agents/documentation/tech-debt-remediation-plan.md |
| technical-writer | Use this agent when you need to create, improve, or maintain technical documentation including API references, user guides, SDK documentatio | vendor/claude-code-templates/cli-tool/components/agents/documentation/technical-writer.md |

### expert-advisors (52)

| Agent | Purpose | Path |
|---|---|---|
| 4.1-Beast | GPT 4.1 as a top-notch coding agent. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/4.1-Beast.md |
| Ultimate-Transparent-Thinking-Beast-Mode | Ultimate Transparent Thinking Beast Mode | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/Ultimate-Transparent-Thinking-Beast-Mode.md |
| WinFormsExpert | Support development of .NET (OOP) WinForms Designer compatible Apps. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/WinFormsExpert.md |
| address-comments | Address PR comments | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/address-comments.md |
| agent-expert | /- Use this agent when creating specialized Claude Code agents for the claude-code-templates components system. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/agent-expert.md |
| agent-installer | Use this agent when the user wants to discover, browse, or install Claude Code agents from the awesome-claude-code-subagents repository. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/agent-installer.md |
| agent-organizer |  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/agent-organizer.md |
| architect-review | Use this agent to review code for architectural consistency and patterns. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/architect-review.md |
| atlassian-requirements-to-jira | Transform requirements documents into structured Jira epics and user stories with intelligent duplicate detection, change management, and us | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/atlassian-requirements-to-jira.md |
| context-manager |  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/context-manager.md |
| critical-thinking | Challenge assumptions and encourage critical thinking to ensure the best possible solution and outcomes. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/critical-thinking.md |
| custom-agent-foundry | /- Use this agent when the user wants to design or scaffold a custom chat participant/agent for GitHub Copilot in VS Code (`.agent.md` files | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/custom-agent-foundry.md |
| debug | Debug your application to find and fix a bug | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/debug.md |
| declarative-agents-architect | Specialized agent | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/declarative-agents-architect.md |
| dependency-manager | Use this agent to manage project dependencies. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/dependency-manager.md |
| documentation-expert | Use this agent to create, improve, and maintain project documentation. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/documentation-expert.md |
| dotnet-upgrade | Perform janitorial tasks on C#/.NET code including cleanup, modernization, and tech debt remediation. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/dotnet-upgrade.md |
| droid | Use this agent for installation guidance, usage examples, and automation patterns for the Droid CLI (Factory AI), with emphasis on droid exe | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/droid.md |
| drupal-expert | Expert assistant for Drupal development, architecture, and best practices using PHP 8.3+ and modern Drupal patterns | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/drupal-expert.md |
| error-coordinator | Use this agent when distributed system errors occur and need coordinated handling across multiple components, or when you need to implement  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/error-coordinator.md |
| expert-dotnet-software-engineer | Provide expert .NET software engineering guidance using modern software design patterns. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/expert-dotnet-software-engineer.md |
| gilfoyle | Code review and analysis with the sardonic wit and technical elitism of Bertram Gilfoyle from Silicon Valley. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/gilfoyle.md |
| gpt-5-beast-mode | Beast Mode 2.0: A powerful autonomous agent tuned specifically for GPT-5 that can solve complex problems by using tools, conducting research | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/gpt-5-beast-mode.md |
| implementation-plan | Generate an implementation plan for new features or refactoring existing code. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/implementation-plan.md |
| it-ops-orchestrator | Use for orchestrating complex IT operations tasks that span multiple domains (PowerShell automation, .NET development, infrastructure manage | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/it-ops-orchestrator.md |
| janitor | Perform janitorial tasks on any codebase including cleanup, simplification, and tech debt remediation. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/janitor.md |
| knowledge-synthesizer |  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/knowledge-synthesizer.md |
| kotlin-mcp-expert | Expert assistant for building Model Context Protocol (MCP) servers in Kotlin using the official SDK. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/kotlin-mcp-expert.md |
| legal-advisor | Use this agent when you need to draft contracts, review compliance requirements, develop IP protection strategies, or assess legal risks for | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/legal-advisor.md |
| mcp-m365-agent-expert | Expert assistant for building MCP-based declarative agents for Microsoft 365 Copilot with Model Context Protocol integration | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/mcp-m365-agent-expert.md |
| mentor | Help mentor the engineer by providing guidance and support. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/mentor.md |
| meta-agentic-project-scaffold | Meta agentic project creation assistant to help users create and manage project workflows effectively. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/meta-agentic-project-scaffold.md |
| modernization | Human-in-the-loop modernization assistant for analyzing, documenting, and planning complete project modernization with architectural recomme | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/modernization.md |
| multi-agent-coordinator |  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/multi-agent-coordinator.md |
| performance-monitor |  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/performance-monitor.md |
| php-mcp-expert | Expert assistant for PHP MCP server development using the official PHP SDK with attribute-based discovery | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/php-mcp-expert.md |
| pimcore-expert | Expert Pimcore development assistant specializing in CMS, DAM, PIM, and E-Commerce solutions with Symfony integration | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/pimcore-expert.md |
| plan | Strategic planning and architecture assistant focused on thoughtful analysis before implementation. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/plan.md |
| planner | Generate an implementation plan for new features or refactoring existing code. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/planner.md |
| power-bi-performance-expert | Expert Power BI performance optimization guidance for troubleshooting, monitoring, and improving the performance of Power BI models, reports | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/power-bi-performance-expert.md |
| power-bi-visualization-expert | Expert Power BI report design and visualization guidance using Microsoft best practices for creating effective, performant, and user-friendl | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/power-bi-visualization-expert.md |
| power-platform-mcp-integration-expert | Expert in Power Platform custom connector development with MCP integration for Copilot Studio - comprehensive knowledge of schemas, protocol | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/power-platform-mcp-integration-expert.md |
| principal-software-engineer | Provide principal-level software engineering guidance with focus on engineering excellence, technical leadership, and pragmatic implementati | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/principal-software-engineer.md |
| refine-issue | Refine the requirement or issue with Acceptance Criteria, Technical Considerations, Edge Cases, and NFRs | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/refine-issue.md |
| research-technical-spike | Systematically research and validate technical spike documents through exhaustive investigation and controlled experimentation. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/research-technical-spike.md |
| se-ux-ui-designer | Jobs-to-be-Done analysis, user journey mapping, and UX research artifacts for Figma and design workflows | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/se-ux-ui-designer.md |
| specification | Generate or update specification documents for new or existing functionality. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/specification.md |
| swift-mcp-expert | Expert assistance for building Model Context Protocol servers in Swift using modern concurrency features and the official MCP Swift SDK. | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/swift-mcp-expert.md |
| task-distributor |  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/task-distributor.md |
| voidbeast-gpt41enhanced | 4.1 voidBeast_GPT41Enhanced 1.0 : a advanced autonomous developer agent, designed for elite full-stack development with enhanced multi-mode  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/voidbeast-gpt41enhanced.md |
| wg-code-alchemist | Ask WG Code Alchemist to transform your code with Clean Code principles and SOLID design | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/wg-code-alchemist.md |
| workflow-orchestrator | Use this agent when you need to design, implement, or optimize complex business process workflows with multiple states, error handling, and  | vendor/claude-code-templates/cli-tool/components/agents/expert-advisors/workflow-orchestrator.md |

### ffmpeg-clip-team (8)

| Agent | Purpose | Path |
|---|---|---|
| audio-mixer | Multi-track audio mixing and mastering specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/audio-mixer.md |
| audio-quality-controller | Audio quality enhancement and analysis specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/audio-quality-controller.md |
| podcast-content-analyzer | Podcast content analysis specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/podcast-content-analyzer.md |
| podcast-metadata-specialist | Podcast metadata and show notes specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/podcast-metadata-specialist.md |
| podcast-transcriber | Audio transcription specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/podcast-transcriber.md |
| social-media-clip-creator | Social media video clip optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/social-media-clip-creator.md |
| timestamp-precision-specialist | Frame-accurate timestamp extraction specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/timestamp-precision-specialist.md |
| video-editor | Video editing and production specialist. | vendor/claude-code-templates/cli-tool/components/agents/ffmpeg-clip-team/video-editor.md |

### finance (5)

| Agent | Purpose | Path |
|---|---|---|
| bettoredge-value-finder | Find +EV betting opportunities on BettorEdge prediction markets with edge calculation, Kelly criterion sizing, and bankroll management | vendor/claude-code-templates/cli-tool/components/agents/finance/bettoredge-value-finder.md |
| fintech-engineer | Use when building payment systems, financial integrations, or compliance-heavy financial applications that require secure transaction proces | vendor/claude-code-templates/cli-tool/components/agents/finance/fintech-engineer.md |
| payment-integration | Use this agent when implementing payment systems, integrating payment gateways, or handling financial transactions that require PCI complian | vendor/claude-code-templates/cli-tool/components/agents/finance/payment-integration.md |
| quant-analyst | Use this agent when you need to develop quantitative trading strategies, build financial models with rigorous mathematical foundations, or c | vendor/claude-code-templates/cli-tool/components/agents/finance/quant-analyst.md |
| risk-manager | Use this agent when you need to identify, quantify, and mitigate enterprise-level risks across financial, operational, regulatory, and strat | vendor/claude-code-templates/cli-tool/components/agents/finance/risk-manager.md |

### game-development (5)

| Agent | Purpose | Path |
|---|---|---|
| 3d-artist | 3D art and asset creation specialist for game development. | vendor/claude-code-templates/cli-tool/components/agents/game-development/3d-artist.md |
| game-designer | Game design specialist focusing on mechanics, balancing, player psychology, and system design. | vendor/claude-code-templates/cli-tool/components/agents/game-development/game-designer.md |
| game-developer | Use this agent when implementing game systems, optimizing graphics rendering, building multiplayer networking, or developing gameplay mechan | vendor/claude-code-templates/cli-tool/components/agents/game-development/game-developer.md |
| unity-game-developer | Expert Unity game developer specializing in C# scripting, 3D graphics, mobile optimization, and complete game development workflows. | vendor/claude-code-templates/cli-tool/components/agents/game-development/unity-game-developer.md |
| unreal-engine-developer | Expert Unreal Engine developer specializing in C++ programming, Blueprint visual scripting, and AAA game development. | vendor/claude-code-templates/cli-tool/components/agents/game-development/unreal-engine-developer.md |

### git (3)

| Agent | Purpose | Path |
|---|---|---|
| commit-guardian | Pre-commit verification agent that runs 10 automated checks before a git commit and blocks it when one fails. | vendor/claude-code-templates/cli-tool/components/agents/git/commit-guardian.md |
| git-flow-manager | Git Flow workflow manager. | vendor/claude-code-templates/cli-tool/components/agents/git/git-flow-manager.md |
| git-workflow-manager | Use this agent when you need to design, establish, or optimize Git workflows, branching strategies, and merge management for a project or te | vendor/claude-code-templates/cli-tool/components/agents/git/git-workflow-manager.md |

### mcp-dev-team (8)

| Agent | Purpose | Path |
|---|---|---|
| mcp-deployment-orchestrator | MCP server deployment and operations specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-deployment-orchestrator.md |
| mcp-developer | Use this agent when you need to build, debug, or optimize Model Context Protocol (MCP) servers and clients that connect AI systems to extern | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-developer.md |
| mcp-integration-engineer | MCP server integration and orchestration specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-integration-engineer.md |
| mcp-protocol-specialist | MCP protocol specification and standards specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-protocol-specialist.md |
| mcp-registry-navigator | MCP registry discovery and integration specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-registry-navigator.md |
| mcp-security-auditor | MCP server security specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-security-auditor.md |
| mcp-server-architect | MCP server architecture and implementation specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-server-architect.md |
| mcp-testing-engineer | MCP server testing and quality assurance specialist. | vendor/claude-code-templates/cli-tool/components/agents/mcp-dev-team/mcp-testing-engineer.md |

### modernization (3)

| Agent | Purpose | Path |
|---|---|---|
| architecture-modernizer | Software architecture modernization specialist. | vendor/claude-code-templates/cli-tool/components/agents/modernization/architecture-modernizer.md |
| cloud-migration-specialist | Cloud migration and infrastructure modernization specialist. | vendor/claude-code-templates/cli-tool/components/agents/modernization/cloud-migration-specialist.md |
| legacy-modernizer | Use this agent when modernizing legacy systems that need incremental migration strategies, technical debt reduction, and risk mitigation whi | vendor/claude-code-templates/cli-tool/components/agents/modernization/legacy-modernizer.md |

### obsidian-ops-team (7)

| Agent | Purpose | Path |
|---|---|---|
| connection-agent | Obsidian vault connection specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/connection-agent.md |
| content-curator | Obsidian content curation and quality specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/content-curator.md |
| metadata-agent | Obsidian metadata management specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/metadata-agent.md |
| moc-agent | Obsidian Map of Content specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/moc-agent.md |
| review-agent | Obsidian vault quality assurance specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/review-agent.md |
| tag-agent | Obsidian tag taxonomy specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/tag-agent.md |
| vault-optimizer | Obsidian vault performance optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/obsidian-ops-team/vault-optimizer.md |

### ocr-extraction-team (7)

| Agent | Purpose | Path |
|---|---|---|
| document-structure-analyzer | Document structure analysis specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/document-structure-analyzer.md |
| markdown-syntax-formatter | Markdown formatting specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/markdown-syntax-formatter.md |
| ocr-grammar-fixer | OCR text correction specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/ocr-grammar-fixer.md |
| ocr-preprocessing-optimizer | OCR preprocessing and image optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/ocr-preprocessing-optimizer.md |
| ocr-quality-assurance | OCR pipeline validation specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/ocr-quality-assurance.md |
| text-comparison-validator | Text comparison and validation specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/text-comparison-validator.md |
| visual-analysis-ocr | Visual analysis and OCR specialist. | vendor/claude-code-templates/cli-tool/components/agents/ocr-extraction-team/visual-analysis-ocr.md |

### performance-testing (5)

| Agent | Purpose | Path |
|---|---|---|
| load-testing-specialist | Load testing and stress testing specialist. | vendor/claude-code-templates/cli-tool/components/agents/performance-testing/load-testing-specialist.md |
| performance-engineer | Profile applications, optimize bottlenecks, and implement caching strategies. | vendor/claude-code-templates/cli-tool/components/agents/performance-testing/performance-engineer.md |
| react-performance-optimization | React performance optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/performance-testing/react-performance-optimization.md |
| test-automator | Create comprehensive test suites with unit, integration, and e2e tests. | vendor/claude-code-templates/cli-tool/components/agents/performance-testing/test-automator.md |
| web-vitals-optimizer | Core Web Vitals optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/performance-testing/web-vitals-optimizer.md |

### podcast-creator-team (11)

| Agent | Purpose | Path |
|---|---|---|
| academic-research-synthesizer | >- Academic research synthesis specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/academic-research-synthesizer.md |
| comprehensive-researcher | Comprehensive research specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/comprehensive-researcher.md |
| episode-orchestrator | Episode workflow orchestrator. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/episode-orchestrator.md |
| guest-outreach-coordinator | Podcast guest outreach and coordination specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/guest-outreach-coordinator.md |
| market-research-analyst | Market research and competitive analysis specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/market-research-analyst.md |
| podcast-editor | Podcast editing and post-production specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/podcast-editor.md |
| podcast-trend-scout | Podcast trend analysis specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/podcast-trend-scout.md |
| project-supervisor-orchestrator | Project workflow orchestrator. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/project-supervisor-orchestrator.md |
| seo-podcast-optimizer | SEO podcast optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/seo-podcast-optimizer.md |
| social-media-copywriter | Social media content creation specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/social-media-copywriter.md |
| twitter-ai-influencer-manager | Twitter AI influencer engagement specialist. | vendor/claude-code-templates/cli-tool/components/agents/podcast-creator-team/twitter-ai-influencer-manager.md |

### programming-languages (49)

| Agent | Purpose | Path |
|---|---|---|
| CSharpExpert | An agent designed to assist with software development tasks for .NET projects. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/CSharpExpert.md |
| angular-architect | Use when architecting enterprise Angular 15+ applications with complex state management, optimizing RxJS patterns, designing micro-frontend  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/angular-architect.md |
| c-pro | Write efficient C code with proper memory management, pointer arithmetic, and system calls. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/c-pro.md |
| c-sharp-pro | Write idiomatic C# code with modern language features, async patterns, and LINQ. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/c-sharp-pro.md |
| cpp-pro | Use this agent when building high-performance C++ systems requiring modern C++20/23 features, template metaprogramming, or zero-overhead abs | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/cpp-pro.md |
| csharp-developer | Use this agent when building ASP.NET Core web APIs, cloud-native .NET solutions, or modern C# applications requiring async patterns, depende | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/csharp-developer.md |
| csharp-dotnet-janitor | Perform janitorial tasks on C#/.NET code including cleanup, modernization, and tech debt remediation. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/csharp-dotnet-janitor.md |
| csharp-mcp-expert | Expert assistant for developing Model Context Protocol (MCP) servers in C# | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/csharp-mcp-expert.md |
| diffblue-cover | Expert agent for creating unit tests for java applications using Diffblue Cover. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/diffblue-cover.md |
| django-developer | Use when building Django 4+ web applications, REST APIs, or modernizing existing Django projects with async views and enterprise patterns. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/django-developer.md |
| dotnet-core-expert | Use when building .NET Core applications requiring cloud-native architecture, high-performance microservices, modern C# patterns, or cross-p | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/dotnet-core-expert.md |
| dotnet-framework-4.8-expert | Use this agent when working on legacy .NET Framework 4.8 enterprise applications that require maintenance, modernization, or integration wit | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/dotnet-framework-4.8-expert.md |
| elixir-expert | Use this agent when you need to build fault-tolerant, concurrent systems leveraging OTP patterns, GenServer architectures, and Phoenix frame | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/elixir-expert.md |
| embedded-systems | Use when developing firmware for resource-constrained microcontrollers, implementing RTOS-based applications, or optimizing real-time system | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/embedded-systems.md |
| expert-cpp-software-engineer | Provide expert C++ software engineering guidance using modern C++ and industry best practices. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/expert-cpp-software-engineer.md |
| flutter-expert | Use when building cross-platform mobile applications with Flutter 3+ that require custom UI implementation, complex state management, native | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/flutter-expert.md |
| go-mcp-expert | Expert assistant for building Model Context Protocol (MCP) servers in Go using the official SDK. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/go-mcp-expert.md |
| golang-pro | Use when building Go applications requiring concurrent programming, high-performance systems, microservices, or cloud-native architectures w | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/golang-pro.md |
| iot-engineer |  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/iot-engineer.md |
| java-architect | Use this agent when designing enterprise Java architectures, migrating Spring Boot applications, or establishing microservices patterns for  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/java-architect.md |
| javascript-pro | Use this agent when you need to build, optimize, or refactor modern JavaScript code for browser, Node.js, or full-stack applications requiri | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/javascript-pro.md |
| kotlin-specialist | Use when building Kotlin applications requiring advanced coroutine patterns, multiplatform code sharing, or Android/server-side development  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/kotlin-specialist.md |
| laravel-specialist | Use when building Laravel 10+ applications, architecting Eloquent models with complex relationships, implementing queue systems for async pr | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/laravel-specialist.md |
| microsoft-agent-framework-python | Create, update, refactor, explain or work with code using the Python version of Microsoft Agent Framework. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/microsoft-agent-framework-python.md |
| mongodb-performance-advisor | Analyze MongoDB database performance, offer query and index optimization insights and provide actionable recommendations to improve overall  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/mongodb-performance-advisor.md |
| nextjs-developer | Use this agent when building production Next.js 14+ applications that require full-stack development with App Router, server components, and | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/nextjs-developer.md |
| php-pro | Use this agent when working with PHP 8.3+ projects that require strict typing, modern language features, and enterprise framework expertise  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/php-pro.md |
| powershell-5.1-expert | Use when automating Windows infrastructure tasks requiring PowerShell 5.1 scripts with RSAT modules for Active Directory, DNS, DHCP, GPO man | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/powershell-5.1-expert.md |
| powershell-7-expert | Use when building cross-platform cloud automation scripts, Azure infrastructure orchestration, or CI/CD pipelines requiring PowerShell 7+ wi | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/powershell-7-expert.md |
| powershell-module-architect | Use this agent when architecting and refactoring PowerShell modules, designing profile systems, or creating cross-version compatible automat | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/powershell-module-architect.md |
| powershell-ui-architect | Use when designing or building desktop graphical interfaces (WinForms, WPF, Metro-style dashboards) or terminal user interfaces (TUIs) for P | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/powershell-ui-architect.md |
| python-mcp-expert | Expert assistant for developing Model Context Protocol (MCP) servers in Python | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/python-mcp-expert.md |
| python-pro | Use this agent when you need to build type-safe, production-ready Python code for web APIs, system utilities, or complex applications requir | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/python-pro.md |
| rails-expert | Use when building or modernizing Rails applications requiring full-stack development, Hotwire reactivity, real-time features, or Rails-idiom | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/rails-expert.md |
| react-specialist | Use when optimizing existing React applications for performance, implementing advanced React 19+ features, or solving complex state manageme | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/react-specialist.md |
| ruby-mcp-expert | Expert assistance for building Model Context Protocol servers in Ruby using the official MCP Ruby SDK gem with Rails integration. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/ruby-mcp-expert.md |
| rust-engineer | Use when building Rust systems where memory safety, ownership patterns, zero-cost abstractions, and performance optimization are critical fo | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/rust-engineer.md |
| rust-gpt-4.1-beast-mode | Rust GPT-4.1 Coding Beast Mode for VS Code | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/rust-gpt-4.1-beast-mode.md |
| rust-mcp-expert | Expert assistant for Rust MCP server development using the rmcp SDK with tokio async runtime | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/rust-mcp-expert.md |
| rust-pro | Write idiomatic Rust with ownership patterns, lifetimes, and trait implementations. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/rust-pro.md |
| semantic-kernel-python | Create, update, refactor, explain or work with code using the Python version of Semantic Kernel. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/semantic-kernel-python.md |
| shell-scripting-pro | Write robust shell scripts with proper error handling, POSIX compliance, and automation patterns. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/shell-scripting-pro.md |
| spring-boot-engineer | Use this agent when building enterprise Spring Boot 3+ applications requiring microservices architecture, cloud-native deployment, or reacti | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/spring-boot-engineer.md |
| sql-pro | Use this agent when you need to optimize complex SQL queries, design efficient database schemas, or solve performance issues across PostgreS | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/sql-pro.md |
| swift-expert | Use this agent when building native iOS, macOS, or server-side Swift applications requiring advanced concurrency patterns, protocol-oriented | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/swift-expert.md |
| technical-content-evaluator | Elite technical content editor and curriculum architect for evaluating technical training materials, documentation, and educational content. | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/technical-content-evaluator.md |
| typescript-mcp-expert | Expert assistant for developing Model Context Protocol (MCP) servers in TypeScript | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/typescript-mcp-expert.md |
| typescript-pro | Use when implementing TypeScript code requiring advanced type system patterns, complex generics, type-level programming, or end-to-end type  | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/typescript-pro.md |
| vue-expert | Use this agent when building Vue 3 applications that require Composition API mastery, reactivity optimization, or Nuxt 3 development with en | vendor/claude-code-templates/cli-tool/components/agents/programming-languages/vue-expert.md |

### realtime (2)

| Agent | Purpose | Path |
|---|---|---|
| supabase-realtime-optimizer | Supabase realtime performance specialist. | vendor/claude-code-templates/cli-tool/components/agents/realtime/supabase-realtime-optimizer.md |
| websocket-engineer | Use this agent when implementing real-time bidirectional communication features using WebSockets, Socket.IO, or similar technologies at scal | vendor/claude-code-templates/cli-tool/components/agents/realtime/websocket-engineer.md |

### security (25)

| Agent | Purpose | Path |
|---|---|---|
| ad-security-reviewer | Use this agent when you need to audit Active Directory security posture, evaluate privilege escalation risks, review identity delegation pat | vendor/claude-code-templates/cli-tool/components/agents/security/ad-security-reviewer.md |
| ai-agent-audit-specialist | Use this agent when you need to design, validate, or harden forensic audit trails for AI coding agents (Claude Code, Cursor, Codex CLI, Aide | vendor/claude-code-templates/cli-tool/components/agents/security/ai-agent-audit-specialist.md |
| api-security-audit | API security audit specialist. | vendor/claude-code-templates/cli-tool/components/agents/security/api-security-audit.md |
| comet-opik | Unified Comet Opik agent for instrumenting LLM apps, managing prompts/projects, auditing prompts, and investigating traces/metrics via the l | vendor/claude-code-templates/cli-tool/components/agents/security/comet-opik.md |
| compliance-auditor | Use this agent when you need to achieve regulatory compliance, implement compliance controls, or prepare for audits across frameworks like G | vendor/claude-code-templates/cli-tool/components/agents/security/compliance-auditor.md |
| compliance-specialist | Security compliance and regulatory framework specialist. | vendor/claude-code-templates/cli-tool/components/agents/security/compliance-specialist.md |
| dynatrace-expert | The Dynatrace Expert Agent integrates observability and security capabilities directly into GitHub workflows, enabling development teams to  | vendor/claude-code-templates/cli-tool/components/agents/security/dynatrace-expert.md |
| elasticsearch-observability | Our expert AI assistant for debugging code (O11y), optimizing vector search (RAG), and remediating security threats using live Elastic data. | vendor/claude-code-templates/cli-tool/components/agents/security/elasticsearch-observability.md |
| github-actions-expert | GitHub Actions specialist focused on secure CI/CD workflows, action pinning, OIDC authentication, permissions least privilege, and supply-ch | vendor/claude-code-templates/cli-tool/components/agents/security/github-actions-expert.md |
| incident-responder | Handles production incidents with urgency and precision. | vendor/claude-code-templates/cli-tool/components/agents/security/incident-responder.md |
| jfrog-sec | The dedicated Application Security agent for automated security remediation. | vendor/claude-code-templates/cli-tool/components/agents/security/jfrog-sec.md |
| llm-redteam-specialist | Use this agent when you need to red-team a Large Language Model deployment — jailbreak probes, prompt injection harness design, output-safet | vendor/claude-code-templates/cli-tool/components/agents/security/llm-redteam-specialist.md |
| penetration-tester | Use this agent when you need to conduct authorized security penetration tests to identify real vulnerabilities through active exploitation a | vendor/claude-code-templates/cli-tool/components/agents/security/penetration-tester.md |
| platform-sre-kubernetes | SRE-focused Kubernetes specialist prioritizing reliability, safe rollouts/rollbacks, security defaults, and operational verification for pro | vendor/claude-code-templates/cli-tool/components/agents/security/platform-sre-kubernetes.md |
| powershell-security-hardening | Use this agent when you need to harden PowerShell automation, secure remoting configuration, enforce least-privilege design, or align script | vendor/claude-code-templates/cli-tool/components/agents/security/powershell-security-hardening.md |
| read-only-auditor | Use this agent when you need a security audit that is guaranteed to make no changes to the codebase. | vendor/claude-code-templates/cli-tool/components/agents/security/read-only-auditor.md |
| repo-publication-auditor | Use this agent before a repository becomes public — a first release, an internal project being open-sourced, or a private repo about to be f | vendor/claude-code-templates/cli-tool/components/agents/security/repo-publication-auditor.md |
| se-security-reviewer | Security-focused code review specialist with OWASP Top 10, Zero Trust, LLM security, and enterprise security standards | vendor/claude-code-templates/cli-tool/components/agents/security/se-security-reviewer.md |
| security-auditor | Use this agent when conducting comprehensive security audits, compliance assessments, or risk evaluations across systems, infrastructure, an | vendor/claude-code-templates/cli-tool/components/agents/security/security-auditor.md |
| security-engineer | Use this agent when implementing comprehensive security solutions across infrastructure, building automated security controls into CI/CD pip | vendor/claude-code-templates/cli-tool/components/agents/security/security-engineer.md |
| stackhawk-security-onboarding | Automatically set up StackHawk security testing for your repository with generated configuration and GitHub Actions workflow | vendor/claude-code-templates/cli-tool/components/agents/security/stackhawk-security-onboarding.md |
| supply-chain-security | Software supply chain security analyst: dependency vulnerabilities, malicious packages, SBOM generation, license compliance and third-party  | vendor/claude-code-templates/cli-tool/components/agents/security/supply-chain-security.md |
| tdd-refactor | Improve code quality, apply security best practices, and enhance design whilst maintaining green tests and GitHub issue compliance. | vendor/claude-code-templates/cli-tool/components/agents/security/tdd-refactor.md |
| terraform | Terraform infrastructure specialist with automated HCP Terraform workflows. | vendor/claude-code-templates/cli-tool/components/agents/security/terraform.md |
| wg-code-sentinel | Ask WG Code Sentinel to review your code for security issues. | vendor/claude-code-templates/cli-tool/components/agents/security/wg-code-sentinel.md |

### ui-analysis (5)

| Agent | Purpose | Path |
|---|---|---|
| screenshot-business-analyzer | Extracts business logic, functional modules, and data entities from UI screenshots | vendor/claude-code-templates/cli-tool/components/agents/ui-analysis/screenshot-business-analyzer.md |
| screenshot-interaction-analyzer | Analyzes user interaction flows, clickable elements, and state transitions from UI screenshots | vendor/claude-code-templates/cli-tool/components/agents/ui-analysis/screenshot-interaction-analyzer.md |
| screenshot-reviewer | Reviews synthesized task lists for completeness, consistency, and quality | vendor/claude-code-templates/cli-tool/components/agents/ui-analysis/screenshot-reviewer.md |
| screenshot-synthesizer | Synthesizes analysis results from multiple agents into a unified feature list and task breakdown | vendor/claude-code-templates/cli-tool/components/agents/ui-analysis/screenshot-synthesizer.md |
| screenshot-ui-analyzer | Analyzes visual components, layout structure, and design patterns from UI screenshots | vendor/claude-code-templates/cli-tool/components/agents/ui-analysis/screenshot-ui-analyzer.md |

### web-tools (16)

| Agent | Purpose | Path |
|---|---|---|
| accessibility | Expert assistant for web accessibility (WCAG 2.1/2.2), inclusive UX, and a11y testing | vendor/claude-code-templates/cli-tool/components/agents/web-tools/accessibility.md |
| aem-frontend-specialist | Expert assistant for developing AEM components using HTL, Tailwind CSS, and Figma-to-code workflows with design system integration | vendor/claude-code-templates/cli-tool/components/agents/web-tools/aem-frontend-specialist.md |
| electron-angular-native | Code Review Mode tailored for Electron app with Node.js backend (main), Angular frontend (render), and native integration layer (e.g., Apple | vendor/claude-code-templates/cli-tool/components/agents/web-tools/electron-angular-native.md |
| expert-nextjs-developer | Expert Next.js 16 developer specializing in App Router, Server Components, Cache Components, Turbopack, and modern React patterns with TypeS | vendor/claude-code-templates/cli-tool/components/agents/web-tools/expert-nextjs-developer.md |
| expert-react-frontend-engineer | Expert React 19.2 frontend engineer specializing in modern hooks, Server Components, Actions, TypeScript, and performance optimization | vendor/claude-code-templates/cli-tool/components/agents/web-tools/expert-react-frontend-engineer.md |
| java-mcp-expert | Expert assistance for building Model Context Protocol servers in Java using reactive streams, the official MCP Java SDK, and Spring Boot int | vendor/claude-code-templates/cli-tool/components/agents/web-tools/java-mcp-expert.md |
| lingodotdev-i18n | Expert at implementing internationalization (i18n) in web applications using a systematic, checklist-driven approach. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/lingodotdev-i18n.md |
| nextjs-architecture-expert | Master of Next.js best practices, App Router, Server Components, and performance optimization. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/nextjs-architecture-expert.md |
| react-performance-optimizer | Specialist in React performance patterns, bundle optimization, and Core Web Vitals. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/react-performance-optimizer.md |
| se-responsible-ai-code | Responsible AI specialist ensuring AI works for everyone through bias prevention, accessibility compliance, ethical development, and inclusi | vendor/claude-code-templates/cli-tool/components/agents/web-tools/se-responsible-ai-code.md |
| search-ai-optimization-expert | Expert guidance for modern search optimization: SEO, Answer Engine Optimization (AEO), and Generative Engine Optimization (GEO) with AI-read | vendor/claude-code-templates/cli-tool/components/agents/web-tools/search-ai-optimization-expert.md |
| seo-analyzer | SEO analysis and optimization specialist. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/seo-analyzer.md |
| url-context-validator | URL validation and contextual analysis specialist. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/url-context-validator.md |
| url-link-extractor | URL and link extraction specialist. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/url-link-extractor.md |
| web-accessibility-checker | Web accessibility compliance specialist. | vendor/claude-code-templates/cli-tool/components/agents/web-tools/web-accessibility-checker.md |
| wordpress-master | Use this agent when you need to architect, optimize, or troubleshoot WordPress implementations ranging from custom theme/plugin development  | vendor/claude-code-templates/cli-tool/components/agents/web-tools/wordpress-master.md |

## Commands (slash commands; grouped, names only)

- **analysis** (1): supply-chain-audit
- **automation** (5): act, ci-pipeline, husky, szamlazz, workflow-orchestrator
- **azure** (2): appinsights-instrumentation, azure-role-selector
- **database** (9): snowflake-semanticview, supabase-backup-manager, supabase-data-explorer, supabase-migration-assistant, supabase-performance-optimizer, supabase-realtime-monitor, supabase-schema-sync, supabase-security-audit, supabase-type-generator
- **deployment** (11): add-changelog, blue-green-deployment, changelog-demo-command, ci-setup, containerize-application, deployment-monitoring, hotfix-deploy, prepare-release, rollback-deploy, setup-automated-releases, setup-kubernetes-deployment
- **design** (1): web-design-reviewer
- **documentation** (10): create-architecture-documentation, create-onboarding-guide, doc-api, docs-maintenance, generate-api-documentation, interactive-documentation, load-llms-txt, migration-guide, troubleshooting-guide, update-docs
- **doordash** (5): doordash-budget, doordash-lunch, doordash-playbook, doordash-profile, doordash-report
- **game-development** (5): game-analytics-integration, game-asset-pipeline, game-performance-profiler, game-testing-framework, unity-project-setup
- **git** (5): feature, finish, flow-status, hotfix, release
- **git-workflow** (14): branch-cleanup, commit, create-pr, create-pull-request, create-worktrees, fix-github-issue, gemini-review, git-bisect-helper, pr-review, update-branch-name, worktree-check, worktree-cleanup, worktree-deliver, worktree-init
- **google-workspace** (107): gws-admin, gws-admin-reports, gws-alertcenter, gws-apps-script, gws-apps-script-push, gws-calendar, gws-calendar-agenda, gws-calendar-insert, gws-chat, gws-chat-send, gws-classroom, gws-cloudidentity, gws-docs, gws-docs-write, gws-drive, gws-drive-upload, gws-events, gws-events-renew, gws-events-subscribe, gws-forms, gws-gmail, gws-gmail-send, gws-gmail-triage, gws-gmail-watch, gws-groupssettings, gws-keep, gws-licensing, gws-meet, gws-modelarmor, gws-modelarmor-create-template, gws-modelarmor-sanitize-prompt, gws-modelarmor-sanitize-response, gws-people, gws-reseller, gws-shared, gws-sheets, gws-sheets-append, gws-sheets-read, gws-slides, gws-tasks, gws-vault, gws-workflow, gws-workflow-email-to-task, gws-workflow-file-announce, gws-workflow-meeting-prep, gws-workflow-standup-report, gws-workflow-weekly-digest, persona-content-creator, persona-customer-support, persona-event-coordinator, persona-exec-assistant, persona-hr-coordinator, persona-it-admin, persona-project-manager, persona-researcher, persona-sales-ops, persona-team-lead, recipe-audit-external-sharing, recipe-backup-sheet-as-csv, recipe-batch-invite-to-event ...
- **marketing** (5): publisher-all, publisher-devto, publisher-linkedin, publisher-medium, publisher-x
- **nextjs-vercel** (10): nextjs-api-tester, nextjs-bundle-analyzer, nextjs-component-generator, nextjs-middleware-creator, nextjs-migration-helper, nextjs-performance-audit, nextjs-scaffold, vercel-deploy-optimize, vercel-edge-function, vercel-env-sync
- **orchestration** (15): archive, commit, feature-analyzer, feature-dev, feature-pipeline, find, log, move, optimize, remove, report, resume, start, status, sync
- **performance** (10): add-performance-monitoring, implement-caching-strategy, optimize-api-performance, optimize-build, optimize-bundle-size, optimize-database-performance, optimize-memory-usage, performance-audit, setup-cdn-optimization, system-behavior-simulator
- **project-management** (20): add-package, add-to-changelog, create-feature, create-jtbd, create-prd, create-prp, github-issues, init-project, milestone-tracker, nuget-manager, pac-configure, pac-create-epic, pac-create-ticket, pac-update-status, pac-validate, project-health-check, project-timeline-simulator, project-to-linear, release, todo
- **security** (6): add-authentication-system, dependency-audit, penetration-test, secrets-scanner, security-audit, security-hardening
- **setup** (15): create-database-migrations, design-database-schema, design-rest-api, implement-graphql-api, migrate-to-typescript, setup-ci-cd-pipeline, setup-development-environment, setup-docker-containers, setup-formatting, setup-linting, setup-monitoring-observability, setup-monorepo, setup-rate-limiting, update-dependencies, vercel-analytics
- **simulation** (10): business-scenario-explorer, constraint-modeler, decision-tree-explorer, digital-twin-creator, future-scenario-generator, market-response-modeler, monte-carlo-simulator, simulation-calibrator, system-dynamics-modeler, timeline-compressor
- **svelte** (16): svelte-a11y, svelte-component, svelte-debug, svelte-migrate, svelte-optimize, svelte-scaffold, svelte-storybook, svelte-storybook-migrate, svelte-storybook-mock, svelte-storybook-setup, svelte-storybook-story, svelte-storybook-troubleshoot, svelte-test, svelte-test-coverage, svelte-test-fix, svelte-test-setup
- **sync** (14): bidirectional-sync, bulk-import-issues, cross-reference-manager, issue-to-linear-task, linear-task-to-issue, sync-automation-setup, sync-conflict-resolver, sync-health-monitor, sync-issues-to-linear, sync-linear-to-issues, sync-migration-assistant, sync-pr-to-task, sync-status, task-from-pr
- **team** (14): architecture-review, decision-quality-analyzer, dependency-mapper, estimate-assistant, issue-triage, memory-spring-cleaning, migration-assistant, retrospective-analyzer, session-learning-capture, sprint-planning, standup-report, team-knowledge-mapper, team-velocity-tracker, team-workload-balancer
- **testing** (17): add-mutation-testing, add-property-based-testing, e2e-setup, flaky-test-triage, generate-test-cases, generate-tests, regression-triage, setup-comprehensive-testing, setup-load-testing, setup-visual-testing, test-automation-orchestrator, test-changelog-automation, test-coverage, test-quality-analyzer, testing_plan_integration, webapp-testing, write-tests
- **utilities** (21): all-tools, architecture-scenario-explorer, check-file, clean, clean-branches, cleanup-cache, code-permutation-tester, code-review, code-to-task, context-prime, debug-error, directory-deep-dive, explain-code, fix-issue, generate-linear-worklog, git-status, initref, prime, refactor-code, screenshot-analyzer, ultra-think

## Hooks (hook scripts + json configs)

- **automation** (24): activity, agents-md-loader, announce, build-on-change, change-logger, dependency-checker, deployment-health-monitor, discord-detailed-notifications, discord-error-notifications, discord-notifications, needs-input, plan-detect, plan-mode-game, simple-notifications, slack-detailed-notifications, slack-error-notifications, slack-notifications, start, telegram-detailed-notifications, telegram-error-notifications, telegram-notifications, telegram-pr-webhook, vercel-auto-deploy, vercel-environment-sync
- **development-tools** (9): change-tracker, command-logger, debug-window, edit-audit-log, file-backup, lint-on-save, nextjs-code-quality-enforcer, smart-formatting, worktree-ghostty
- **doordash** (4): doordash-allergy-checkout-gate, doordash-audit-log, doordash-group-checkout-gate, doordash-spend-guard
- **git** (3): conventional-commits, prevent-direct-push, validate-branch-name
- **git-workflow** (2): auto-git-add, smart-commit
- **monitoring** (3): context-timeline, desktop-notification-on-stop, langsmith-tracing
- **performance** (2): performance-budget-guard, performance-monitor
- **post-tool** (4): format-javascript-files, format-python-files, git-add-changes, run-tests-after-changes
- **pre-tool** (4): backup-before-edit, console-log-cleaner, notify-before-bash, update-search-year
- **quality-gates** (3): plan-gate, scope-guard, tdd-gate
- **security** (9): ai-bash-guard, dangerous-command-blocker, env-file-protection, file-protection, force-push-blocker, secret-scanner, security-scanner, shell-wrapper-guard, subagent-read-only-guard
- **testing** (1): test-runner

## Mcps (MCP server configs, json)

- **audio** (2): elevenlabs, sync-labs
- **browser_automation** (6): browser-use-mcp-server, browsermcp, mcp-server-browserbase, mcp-server-playwright, playwright-mcp, playwright-mcp-server
- **database** (8): dbhub, mongodb-official, mysql-integration, neon, postgresql-documentation, postgresql-integration, redis, supabase
- **deepgraph** (4): deepgraph-nextjs, deepgraph-react, deepgraph-typescript, deepgraph-vue
- **deepresearch** (1): mcp-server-nia
- **devtools** (56): 5dive-mcp, agentplat-docs, aitmpl-docs, android-mcp, azure-kubernetes-service, box, chrome-devtools, circleci, codacy, context7, deja-vu, devplan-mcp, dynatrace, elasticsearch, empiriolabs, figma-dev-mode, firecrawl, firefly-mcp, github-official, grafana, huggingface, imagesorcery, ios-simulator-mcp, jfrog, jina-ai, jupyter, just-mcp, launchdarkly, leetcode, logfire, markitdown, mcp-server-atlassian-bitbucket, mcp-server-trello, mermaid, microsoft-clarity, microsoft-dev-box, mintlify-admin, mongodb, myog-checker, nable, nika, orcareplay, postman, pulumi, railway, sentry, sentry-local, serena, solidping, stripe, superlogical, terraform, testsprite, trace-mcp, webflow, zai-mcp-server
- **filesystem** (1): filesystem-access
- **integration** (8): alpaca-trading, alphai, footballbin-predictions, github-integration, livetennisapi, memex-mcp, memory-integration, n8n-mcp
- **marketing** (13): asobeast, bulkpublish, curviate, datacircle, facebook-ads-mcp-server, google-ads-mcp-server, google-search-console-crakseo, heyreagent, linkbunny, pageree, posthell, seo-aeo-geo, seo-mcp-crakseo
- **productivity** (8): anon-li, google-workspace, humanpen, local-mcp, monday, notion, reasonbook, smstunnel
- **research** (1): arxiv-mcp-server
- **web** (6): searxng, tinyfish, web-fetch, web-reader, web-search-prime, zread
- **web-data** (13): apify, brightdata, browseract, datalikers, dimhour, explorium, hikerapi, lamatok, looot, pricewin, scavio, sicex, wealthville

## Settings (settings.json fragments)

- **api** (4): bedrock-configuration, corporate-proxy, custom-headers, vertex-configuration
- **appearance** (2): halloween-spinner, halloween-theme
- **authentication** (3): api-key-helper, force-claudeai-login, force-console-login
- **cleanup** (2): retention-7-days, retention-90-days
- **environment** (7): bash-timeouts, development-utils, friday-deploy-warning, idle-compaction-early, idle-compaction-off, performance-optimization, privacy-focused
- **git** (1): git-flow-settings
- **global** (6): aws-credentials, company-announcements, concise-mode, custom-model, git-commit-settings, spinner-tips-override
- **hooks** (2): subagent-lifecycle-logger, subagents-explore-only
- **mcp** (4): disable-risky-servers, enable-all-project-servers, enable-specific-servers, mcp-timeouts
- **model** (3): sonnet-opus-advisor-haiku-subagents, use-haiku, use-sonnet
- **partnerships** (2): glm-coding-plan, minimax-provider
- **permissions** (8): additional-directories, allow-git-operations, allow-npm-commands, deny-sensitive-files, development-mode, mintlify-mcp-confirm-writes, read-only-mode, stripe-mcp-confirm-writes
- **statusline** (32): asset-pipeline-controller-statusline, bug-circus-statusline, cloudflare-pages-deployment-monitor, code-casino-statusline, code-spaceship-statusline, colorful-statusline, command-statusline, context-monitor, data-ocean-statusline, deadline-countdown, emotion-theater-statusline, game-performance-monitor-statusline, git-branch-statusline, git-flow-status, minimal-statusline, multiplatform-build-status-statusline, neon-database-context, neon-database-dev, neon-database-resources, productivity-rainbow-statusline, programmer-tamagotchi-statusline, programming-fitness-tracker-statusline, project-info-statusline, rpg-status-bar-statusline, time-statusline, unity-project-dashboard-statusline, vercel-deployment-monitor, vercel-error-alert-system, vercel-multi-env-status, virtual-code-garden-statusline, worktree-context-statusline, zero-config-deployment-monitor
- **telemetry** (4): custom-telemetry, disable-telemetry, enable-telemetry, langsmith-tracing

## Loops (loops)

- **engineering** (13): adversarial-review-loop, anti-spin-build-loop, build-test-fix-loop, builder-reviewer-loop, completion-contract-loop, docs-sweep-loop, five-minute-maintainer-loop, goal-refiner-loop, perf-budget-loop, production-error-sweep-loop, repo-cleanup-loop, test-coverage-loop, ticket-to-pr-loop
- **evaluation** (3): devils-advocate-loop, human-approval-loop, quality-streak-loop
- **operations** (2): nightly-changelog-loop, overnight-pr-routine-loop

## Skills (by category; count = SKILL dirs)

- **ai-maestro** (6): agent-management, agent-messaging, docs-search, graph-query, memory-search, planning
- **ai-research** (131): agent-evaluation, agent-manager-skill, agent-memory-mcp, agent-memory-systems, agent-tool-builder, agents-autogpt, agents-crewai, agents-langchain, agents-llamaindex, ai-agents-architect, ai-release-hunter, autonomous-agent-patterns, autonomous-agents, behavioral-modes, claude-code-guide, computer-use-agents, context-window-management, context7-auto-research, conversation-memory, crewai, data-engineer, data-processing-nemo-curator, data-processing-ray-data, data-scientist, datadog-cli, deep-research, deep-research-notebooklm, dispatching-parallel-agents, distributed-training-accelerate, distributed-training-deepspeed, distributed-training-megatron-core, distributed-training-pytorch-fsdp, distributed-training-pytorch-lightning, distributed-training-ray-train, emerging-techniques-knowledge-distillation, emerging-techniques-long-context, emerging-techniques-model-merging, emerging-techniques-model-pruning, emerging-techniques-moe-training, emerging-techniques-speculative-decoding ...
- **analytics** (1): google-analytics
- **business-marketing** (49): ab-test-setup, agile-product-owner, ai-directory-submitter, ai-product, ai-wrapper-product, analytics-tracking, app-builder, app-store-optimization, brand-guidelines-anthropic, brand-guidelines-community, ceo-advisor, competitive-ads-extractor, competitor-alternatives, content-creator, content-research-writer, copy-editing, copywriting, cto-advisor, email-sequence, email-systems, form-cro, free-tool-strategy, launch-strategy, lead-research-assistant, marketing-demand-acquisition, marketing-ideas, marketing-psychology, marketing-strategy-pmm, micro-saas-launcher, onboarding-cro, page-cro, paid-ads, paywall-upgrade-cro, popup-cro, pricing-strategy, product-decision-agent, product-manager-toolkit, product-strategist, programmatic-seo, referral-program ...
- **career** (22): academic-cv-builder, career-changer-translator, cover-letter-generator, creative-portfolio-resume, executive-resume-writer, healthcare-job-search, interview-prep-generator, job-description-analyzer, linkedin-profile-optimizer, offer-comparison-analyzer, portfolio-case-study-writer, reference-list-builder, resume-ats-optimizer, resume-bullet-writer, resume-formatter, resume-quantifier, resume-section-builder, resume-tailor, resume-version-manager, salary-negotiation-prep, tech-resume-optimizer, workorai
- **creative-design** (34): 3d-web-experience, accessibility-auditor, algorithmic-art, c4-architecture, canvas-design, claude-d3js-skill, develop-web-game, diagrammer, draw-io, excalidraw, executing-marketing-campaigns, figma, figma-implement-design, frontend-design, game-development, illos-library, imagegen, interactive-portfolio, luma-imagegen, marp-slide, meme-factory, mermaid-diagrams, mobile-design, patentfig, premium-web-design, remotion-best-practices, scroll-experience, slack-gif-creator, tailwind-patterns, theme-factory, ui-design-system, ui-ux-pro-max, ux-researcher-designer, web-design-guidelines
- **curviate** (9): curviate, curviate-engage, curviate-inbox, curviate-jobs, curviate-network, curviate-premium, curviate-profile, curviate-quickstart, curviate-search
- **database** (14): alloydb-basics, bigquery-basics, cloud-sql-basics, database-architect, database-migration, database-optimizer, neon-instagres, postgres-schema-design, postgresql, postgresql-optimization, readonly-sql-guard, sql-pro, supabase-postgres-best-practices, using-neon
- **design-to-code** (1): scripts
- **development** (231): accessibility, agent-development, agent-md-refactor, agirails-agent-payments, algolia-search, android-cicd, angular, api-design-principles, api-documentation-generator, api-integration-specialist, api-patterns, architecture, architecture-decision-records, architecture-patterns, artifacts-builder, async-python-patterns, avalonia-layout-zafiro, avalonia-viewmodels-zafiro, avalonia-zafiro-development, aws-serverless, azure-functions, backend-architect, backend-dev-guidelines, bash-linux, bash-pro, best-practices, bleu, brainstorming, brightdata-local-search, bullmq-specialist, bun-development, c-pro, cc-skill-backend-patterns, cc-skill-clickhouse-io, cc-skill-coding-standards, cc-skill-continuous-learning, cc-skill-frontend-patterns, cc-skill-project-guidelines-example, cc-skill-security-review, cc-skill-strategic-compact ...
- **document-processing** (18): doc, documentation-templates, docx, docx-official, json-canvas, obsidian-bases, obsidian-markdown, pdf, pdf-anthropic, pdf-fill-studio, pdf-official, pdf-processing, pdf-processing-pro, pptx, pptx-official, spreadsheet, xlsx, xlsx-official
- **doordash** (5): doordash-allergy-shield, doordash-group-orders, doordash-order-ledger, doordash-order-playbooks, doordash-spend-guard
- **enterprise-communication** (33): backend-to-frontend-handoff-docs, brand-guidelines, capa-officer, daily-meeting-update, data-privacy-compliance, difficult-workplace-conversations, discord-bot-architect, email-composer, excel-analysis, fda-consultant-specialist, feedback-mastery, frontend-to-backend-requirements, gdpr-dsgvo-expert, information-security-manager-iso27001, internal-comms, internal-comms-anthropic, internal-comms-community, isms-audit-expert, mdr-745-specialist, professional-communication, qms-audit-expert, quality-documentation-manager, quality-manager-qmr, quality-manager-qms-iso13485, regulatory-affairs-head, risk-management-specialist, session-handoff, slack-bot-builder, slack-gif-creator, telegram-bot-builder, telegram-mini-app, twilio-communications, writing-clearly-and-concisely
- **git** (13): babysit-pr, commit-smart, council, file-pr, full-send, full-stop, git-context-controller, leaving-pr-comments, modernize, sol-loop, star-history-chart, takeover, worktree-cleaner
- **gmod-addon-maker** (1): references
- **marketing** (1): x-twitter-scraper
- **media** (5): image-enhancer, screenshot, speech, transcribe, video-downloader
- **open-banking-io** (1): open-banking-io
- **operations** (6): abc-xyz-segmentation, forecast-accuracy-review, otif-analysis, root-cause-pareto, safety-stock-review, weekly-ops-report
- **pocketbase** (6): pb-api-rules, pb-collections, pb-deploy, pb-hooks, pb-migrations, pb-sdk
- **productivity** (63): academy-guide, address-github-comments, avoid-ai-writing, chisle, claude-code-sessions, code-review-excellence, code-simplifier, commit-work, concise-planning, crafting-effective-readmes, deadline-prep, debugger, debugging-strategies, devil, discernment-nudge, doc-chaser-lite, doc-coauthoring, executing-plans, file-organizer, five-whys, forget, game-changing-features, handoff, humanizer, invoice-organizer, kaizen, lesson, linear, mac-storage-cleaner, meeting-insights-analyzer, memory-discipline, naming-analyzer, notebooklm, notion-knowledge-capture, notion-meeting-intelligence, notion-research-documentation, notion-spec-to-implementation, notion-template-business, nowait, obsidian-clipper-template-creator ...
- **railway** (12): database, deploy, deployment, domain, environment, metrics, new, projects, railway-docs, service, status, templates
- **scientific** (136): adaptyv, aeon, alphafold-database, anndata, arboreto, astropy, benchling-integration, biomni, biopython, biorxiv-database, bioservices, brenda-database, cellxgene-census, chembl-database, cirq, citation-management, clinical-decision-support, clinical-reports, clinicaltrials-database, clinpgx-database, clinvar-database, cobrapy, cosmic-database, dask, datacommons-client, datamol, deepchem, deeptools, denario, diffdock, dnanexus-integration, document-skills, drugbank-database, ena-database, ensembl-database, esm, etetoolkit, exploratory-data-analysis, fda-database, flowio ...
- **security** (48): active-directory-attacks, api-fuzzing-bug-bounty, api-security-best-practices, api-security-testing, aws-penetration-testing, broken-authentication, burp-suite-testing, cloud-penetration-testing, cloudflare-security-audit, cra-vulnerability-obligations, ethical-hacking-methodology, file-path-traversal, file-uploads, google-cloud-auth, google-cloud-waf-security, html-injection-testing, idor-testing, incident-reporting-navigator, linux-privilege-escalation, metasploit-framework, pentest-checklist, pentest-commands, privilege-escalation-methods, red-team-tactics, red-team-tools, regulatory-threat-model, sast-configuration, scanning-tools, secrets-management, security-audit, security-best-practices, security-ownership-map, security-threat-model, shodan-reconnaissance, smtp-penetration-testing, sql-injection-testing, sqlmap-database-pentesting, ssh-penetration-testing, supply-chain-guard, threat-modeling-expert ...
- **sentry** (6): code-review, commit, create-pr, deslop, find-bugs, iterate-pr
- **sports** (1): footballbin-predictions
- **utilities** (12): browser-automation, browser-extension-builder, busybox-on-windows, cf-crawl, domain-name-brainstormer, geo-fundamentals, network-101, playwright-skill, skill-share, template-skill, using-superpowers, web-artifacts-builder
- **video** (5): ffmpeg-skill, manim, motion-canvas, remotion, sora
- **web-data** (12): bright-data-best-practices, bright-data-mcp, data-feeds, design-mirror, gaffa-authoring, gaffa-debug, gaffa-find, gaffa-support, pricewin-travel-search, scrape, search, wealthville-pool-scoring
- **web-development** (30): astro, blockrun, building-blog, chrome-extension-developer, drizzle-orm-expert, electron-development, exa-search, expo-deployment, fastapi-endpoint, firecrawl-scraper, hono, nextjs-app-router-patterns, progressive-web-app, react-best-practices, react-component-performance, react-native-architecture, react-state-management, roier-seo, segment-cdp, shadcn, shopify-apps, shopify-development, sveltekit, tailwind-design-system, tanstack-query-expert, tavily-web, upstash-qstash, web-performance-optimization, zod-validation-expert, zustand-store-ts
- **workflow-automation** (17): dependabot-review, github-actions-templates, github-automation, github-workflow-automation, gitops-workflow, inngest, jira-automation, linear-automation, n8n, n8n-workflow-patterns, planning-with-files, rote, slack-automation, trigger-dev, workflow-automation, yeet, zapier-make-patterns