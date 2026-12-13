#!/bin/sh
# Run as postgres in a dedicated postgres:17-alpine container.
set -eu
umask 077
work=$(mktemp -d)
cd "$work"
cat > studio.dump
initdb -D "$work/db" -U postgres >/dev/null
pg_ctl -D "$work/db" -o "-k $work -c listen_addresses=''" -w start >/dev/null
trap 'pg_ctl -D "$work/db" -m fast -w stop >/dev/null' EXIT
export PGHOST="$work" PGUSER=postgres PGDATABASE=postgres
pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d postgres studio.dump
psql -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) FROM agencies;
SELECT count(*) FROM employees;
SELECT count(*) FROM clients;
SELECT count(*) FROM tasks;
SELECT count(*) FROM events;
DO $$ BEGIN
 IF EXISTS(SELECT FROM tasks WHERE publish::date - due::date <> 7)
 THEN RAISE EXCEPTION 'invalid deadlines'; END IF;
END $$;
SQL
echo "Restore checks passed"
