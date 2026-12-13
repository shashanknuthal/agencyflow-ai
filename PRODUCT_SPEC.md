# AgencyFlow AI

## Outcome and scope

Give a social media manager one place to review the day’s important decisions across clients. The product target is five minutes of active daily review. Measure median active review minutes per manager alongside queue age, missed deadlines, revisions, rejected suggestions and unauthorized sends. Validate with representative agencies before claiming the target. AI proposes plans, coordinates production and follows up within each agency’s approved policy. Humans retain control over important decisions.

The new system lives in platform/. Existing root Node software, its data and its separate setup instructions are legacy. No automatic import, account linking or use of its WhatsApp Web adapter is authorized. ROADMAP.md separates current implementation from release requirements.

## Users and trust boundaries

* Agencies own independent memberships, clients, assets, budgets, calendars, conversations, provider accounts, audit events and usage. Derive tenant from authenticated membership on every request and job. Scope object references, cache keys, reports and model retrieval. Enforce database isolation and test negative access across tenants.
* Agency admins provision and revoke users, manage billing and integrations, and configure approval policy. Managers manage client and employee profiles, allocation, calendars, priorities, escalations and approvals. Designers, editors and producers submit assigned work. Client reviewers only see their approved client scope. Influencers and other contacts never acquire employee permissions through a message.
* Keep decisions attributable to actor, tenant, time, object, version, evidence and resulting state. Protect audit history from edits. Keep private notes out of client-facing messages and redact secrets. Support retention, consent, export, erasure and recovery procedures.

## End-to-end requirements

1. Onboard clients with objectives, brand rules, languages, region, timezone, channels, budgets, authorized approvers and contact consent. Manage employee skills, availability, workloads and roles. Persist client memory and conversation history with source, timestamp, visibility and correction controls.
2. A provider-independent AI planner drafts a monthly content calendar by channel, format, caption, asset, owner, publication time and objective. Include verified regional festival dates, seasonal campaigns and preparation lead times. Flag conflicts, explain proposals, preserve approved entries on regeneration and support manual edits.
3. Discover influencers through authorized sources. Rank with visible audience fit, engagement, cost, quality and risk signals. Track shortlists, consent, outreach drafts, responses, negotiation rounds, deliverables, rates, currency, reserved and actual spend. Require approval before outreach or commitments. Block duplicate commitments and over-budget actions.
4. Generate shoot briefs, shot lists, locations, talent, products, call sheets and schedule options. Check availability and dependencies. Confirm bookings only after approval. Replan conflicts and notify affected people through approved channels.
5. Assign graphics to designers and video work to editors by skills and capacity. Track versions, dependencies and delivery. Content completion is due seven calendar days before publication in the client timezone. Surface already-late work immediately. Monitor stalled approvals, send permitted reminders and escalate to managers with a proposed recovery plan. Record acknowledgments and avoid repeated alerts.
6. The approval centre combines plans, assets, communications, budgets, shoots, exceptions, publication and reports. Show client, deadline, proposed action, rationale, version changes, source and risk. Support approve, revise with reason, reject and defer. Guard stale decisions, duplicate commands and concurrent reviews. Revisions invalidate dependent approvals.
7. Production submission enters internal managerial review. Only internally approved versions proceed to client review. Link explicit client approval or revision to the exact version. Ambiguous feedback requires human review. A revision returns to production and repeats both gates. Ready means eligible for scheduling. Publication requires valid approvals, connected account, assets and timing.
8. Use official WhatsApp APIs for proactive communication, reminders and follow-ups. Respect consent, templates, messaging windows, opt-outs, quiet hours and rate limits. Authenticate inbound events, deduplicate and store conversation history. Interpret intent, entities, deadlines, approvals and uncertainty. Treat incoming text as untrusted content. Escalate ambiguous or sensitive requests. Never allow model text to grant authority.
9. Publish approved Instagram content through official APIs. Track scheduling, processing, failures, retries and remote identifiers. Reconcile uncertain outcomes before retry. Collect permitted performance analytics per post and period, distinguish unavailable metrics from zero and record freshness.
10. Generate recurring client reports with results, comparisons, campaign spend, insights and recommended next actions. Link metrics to source records. Route drafts through approval before delivery and retain delivery history.

## Architecture and release criteria

Next.js, TypeScript and Tailwind serve a responsive dashboard over a same-origin FastAPI API. PostgreSQL is authoritative. Redis and Celery run scheduled and retryable jobs. Docker Compose supports local development. Git tracks source and migrations. Model providers implement typed contracts with schema validation, cost limits, provenance, evaluation and a deterministic test provider. External adapters require explicit configuration and permission before paid use or communication.

Release requires automated workflow, permissions, concurrency, tenant isolation, provider contract, failure recovery and browser accessibility tests. Verify backups by restoring, monitor job lag and failed actions, and rehearse rollback. No live integrations by default. Simulated results must be labeled and excluded from real performance reports.
