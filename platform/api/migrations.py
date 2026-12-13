"""Additive, transactional upgrades. Never rewrite existing business records."""
VERSION=1

def migrate(q,pg):
    q("CREATE TABLE IF NOT EXISTS schema_history(version INTEGER PRIMARY KEY)")
    current=q("SELECT COALESCE(MAX(version),0) AS v FROM schema_history").fetchone()["v"]
    if current>VERSION:
        raise RuntimeError("Database needs a newer application")
    if current==VERSION:
        return
    q("""CREATE TABLE requests(agency TEXT REFERENCES agencies(id), request_id TEXT NOT NULL,
         fingerprint TEXT NOT NULL, PRIMARY KEY(agency,request_id))""")
    q("CREATE TABLE health(job TEXT PRIMARY KEY, succeeded BIGINT NOT NULL, processed INTEGER NOT NULL)")
    q("CREATE INDEX IF NOT EXISTS task_due ON tasks(due,stage)")
    q("CREATE INDEX IF NOT EXISTS event_history ON events(agency,created)")
    q("CREATE INDEX IF NOT EXISTS expiry ON sessions(expires)")
    stages="('Production','Revision','Internal','Client','Ready')"
    if pg:
        q(f"""ALTER TABLE tasks ADD CONSTRAINT workflow_valid CHECK (
            stage IN {stages} AND version>=0 AND publish::date-due::date=7)""")
    else:
        for operation in ("INSERT","UPDATE"):
            q(f"""CREATE TRIGGER check_task_{operation} BEFORE {operation} ON tasks
                WHEN NEW.stage NOT IN {stages} OR NEW.version<0 OR typeof(NEW.version)!='integer'
                OR date(NEW.publish,'-7 days') IS NOT NEW.due OR NEW.agency IS NULL OR NEW.id IS NULL
                BEGIN SELECT RAISE(ABORT,'Invalid task'); END""")
        if q(f"SELECT id FROM tasks WHERE stage NOT IN {stages} OR version<0 OR date(publish,'-7 days') IS NOT due").fetchone():
            raise RuntimeError("Review inconsistent legacy tasks before upgrading")
    q("INSERT INTO schema_history VALUES(?)",VERSION)
