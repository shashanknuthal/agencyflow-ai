# AgencyFlow AI delivery roadmap

## M1 · Local review workflow — implemented, stack validation pending

* Separate application in platform/. Next.js TypeScript shell, Tailwind and CSS, shared browser JavaScript dashboard, FastAPI, PostgreSQL, Redis and Celery Compose definition. Python standard-library fallback uses SQLite.
* Agency-scoped tables, configured manager and staff access keys, manager-created client and employee records, guidelines, task creation with assignee, seven-day due date, production submission, two review stages, revision feedback, manual client approval evidence, activity feed and overdue flags. Celery schedules overdue event creation every 15 minutes. No outbound escalation.
* Calendar preview uses a deterministic template provider. Four drafts per month, one at a time into production. Demo data is synthetic.
* Exit check on a Docker host — build images, run smoke and PostgreSQL tests, check worker logs, review a task on mobile and desktop, and confirm records survive restart. Current automated checks cover the shared Python logic and offline HTTP handler. Browser rendering and the container stack remain unverified.

## M2 · SaaS foundation and production controls

Validate the existing session lifecycle, PostgreSQL runtime roles, row policies, migrations and recovery scripts. Replace demo keys with managed identity and add memberships, invitations, admin and client roles, tenant quotas, billing boundaries, audit protection and backup retention. Complete client and employee editing, archive, assignments, capacity and per-client access. Move shared browser views into typed React components. Lock dependencies, add CI, accessibility checks and end-to-end tests. Exit when cross-agency and cross-client access tests pass and restore and rollback are demonstrated.

## M3 · Planning, approvals and memory

Implement versioned persistent client memory and conversation retrieval. Add evaluated model adapters with explicit spend controls. Generate editable full monthly calendars using verified festivals, seasons and regional preferences. Add asset storage, version comparisons, client portal, verified decisions, rejection, deferral and centralized approvals for every high-impact action. Automate shoot planning, resource scheduling, designer and editor allocation, timezone rules, reminders and escalation policies. Validate five-minute review target in a pilot.

## M4 · Communications and creator operations

Integrate official WhatsApp onboarding, consent, templates, delivery events, inbound AI interpretation and proactive follow-ups. Add authorized influencer discovery, explainable ranking, outreach, negotiation, contracts and budget reservations. Require human approval of communications and spend. Test duplicate events, opt-outs, ambiguity and budget races with fixtures before an authorized pilot.

## M5 · Publishing, analytics and reporting

Connect official Instagram publishing and insights. Add durable outbox, reconciliation, retries, monitoring, analytics freshness and automatic report generation, approval and delivery. Verify no duplicate publication or delivery during outages. Complete load, accessibility, privacy, operational readiness and pilot acceptance reviews before commercial release.
