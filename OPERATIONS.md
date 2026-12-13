# Development operations

## Keeping data local

Never commit settings, manager keys, database exports, WhatsApp sessions, client assets, logs or backup archives. Keep custom legacy DATA_DIR locations outside the checkout. Before pushing, inspect the staged paths and diff locally. Use synthetic examples in tests and issues. Do not share expanded Compose configuration or screenshots containing keys.

Bootstrap creates local settings and adds missing runtime credentials. It preserves existing values. A change to the environment file does not rotate an existing PostgreSQL role password. The supplied Compose configuration enables local HTTP and seeds a demo agency. It is unsuitable for a public host.

## Verification and recovery

Run these checks from `platform/` only against an authorized local installation.

| Command | Scope |
| --- | --- |
| `docker compose ps` | Inspect database, broker, API, scheduler, worker and web state. The one-shot migration must complete successfully. |
| `python3 smoke.py` | Log in to a seeded local workspace, read it twice and sign out. |
| `python3 monitor.py` | Read service status and backup freshness. An absent backup or unavailable Docker daemon produces a nonzero exit. |
| `python3 snapshot.py` | Requires the default legacy store, uploads and offline SQLite database. Creates a local snapshot and rehearses restoration in a temporary directory. |
| `python3 pg_snapshot.py` | Requires the running Compose database and a PostgreSQL 17 Alpine image. Dumps application data excluding session rows and attempts a network-isolated restore. This path still needs runtime verification. |

Snapshots are local and unencrypted. Keep independent encrypted copies of business data and recovery settings. A VERIFIED marker records checks at creation. Recheck integrity and business records in isolation before any recovery. Never restore over a live database. No scheduled backup or alert delivery is enabled by cloning the repository.

## Open release checks

- Adapt the opt-in PostgreSQL test to use a disposable owner fixture. Its current setup expects privileges the restricted API role should not have. Do not run it against an operational database.
- Verify tenant policies, migrations, backups, restoration and rollback on a clone. Check concurrent approvals and worker recovery after outages.
- Test browser refresh, logout, review and revision flows through the actual web proxy. Validate dependency locks and builds before release.
- Keep live integrations disabled during testing. The legacy scheduler runs independently of the platform.
