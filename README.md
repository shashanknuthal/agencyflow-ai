# AgencyFlow AI

AgencyFlow helps agency teams assign content work, track deadlines and record approval decisions. This repository contains two independent applications. Start with the offline demo if you want to explore the review workflow without connecting any services.

| Application | Entry point | Storage | Integration behavior |
| --- | --- | --- | --- |
| Platform | `platform/` | SQLite offline or PostgreSQL with Compose | Template-based planning and manually recorded client decisions. No live publishing or messaging. |
| Legacy Node app | `server.js` | Local JSON and files | Can send messages or publish when configured. Review [legacy setup](SETUP.md) before starting. |

These applications have separate users, data and schedulers. Cloning the repository does not migrate either application’s data.

## Interface previews

Source-based illustrations, not captured screenshots or measured outputs.

![Workspace overview](docs/interface-preview-1.svg)

![Approval workflow](docs/interface-preview-2.svg)


## Try the workflow offline

Use Python 3.11 or later in a fresh checkout. The offline server uses the standard library.

```sh
cd platform/api
python3 offline.py
```

Open [the offline dashboard](http://127.0.0.1:8123) and enter the temporary key printed in that terminal. Keep the key private. Stop the server with Ctrl-C. The local SQLite file persists across runs.

1. Open **Approvals** and request a revision with a reason.
2. In **Tasks**, edit and submit the revision, then approve it internally.
3. Record simulated client approval evidence and check **Activity** for the resulting decision.

The production deadline is seven calendar days before publication. The calendar generates template drafts from a theme and client guidelines. No paid model is called.

## Local container environment

The Next.js dashboard proxies requests to FastAPI. The migration service initializes PostgreSQL. Celery workers consume scheduled deadline checks through Redis. The Compose configuration is for local development with synthetic data. Full stack validation is pending.

Use a fresh Docker environment with Docker Compose v2 or later. The default project name is `agencyflow-ai`. If a previous installation exists, verify its backup and migration plan before starting. A new checkout can still share the same Compose volumes.

```sh
cd platform
python3 bootstrap.py
docker compose config --quiet
docker compose up -d --build --wait
python3 smoke.py
```

Open [the dashboard](http://127.0.0.1:3100) using the locally generated `MANAGER_KEY` in `platform/.env`. Sign out to revoke the session. Stop the services with `docker compose stop`. Preserve the environment file and database volume together. See [operations](OPERATIONS.md) for checks and limitations.

## Run isolated tests

From the repository root, with Python 3.11+ and Node.js 22+ installed, run the following commands. No social accounts or live databases are required.

```sh
node --test tests/legacy.test.js
(cd platform/api && python3 -m unittest test_domain)
(cd platform && python3 -m unittest test_ops)
```

These tests cover legacy data handling, workflow transitions, session lifecycle, SQLite constraints, backup checks and simulated monitoring failures. Browser, PostgreSQL and worker integration tests require separate validation.

## Project scope

[Product requirements](PRODUCT_SPEC.md) describe intended capabilities and design targets. The [roadmap](ROADMAP.md) separates implemented workflows from planned integrations. No production availability, time savings or performance results have been established.
