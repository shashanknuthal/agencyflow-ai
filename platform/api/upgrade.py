"""One-shot PostgreSQL schema owner process. Runtime services never receive its password."""
import os
from domain import db, init, provision

def upgrade():
    if not os.getenv("PGHOST"):
        raise RuntimeError("Expected PostgreSQL")
    from psycopg import sql
    init()
    with db() as q:
        q("SELECT pg_advisory_xact_lock(873112)")
        for role,var in (("af_api","API_DB_PASSWORD"),("af_jobs","JOBS_DB_PASSWORD")):
            password=os.environ[var]
            if len(password)<32:
                raise RuntimeError("Missing runtime database credential")
            existing=q("SELECT rolname FROM pg_roles WHERE rolname=?",role).fetchone()
            if not existing:
                # psycopg cannot bind a password parameter in CREATE ROLE.
                statement=sql.SQL("CREATE ROLE {} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD {}").format(
                    sql.Identifier(role),sql.Literal(password))
                q(statement)
        q("GRANT USAGE ON SCHEMA public TO af_api,af_jobs")
        q("GRANT SELECT ON agencies,clients,employees,tasks,events,requests,health,schema_history TO af_api")
        q("GRANT INSERT ON clients,employees,tasks,events,requests TO af_api")
        q("GRANT UPDATE(stage,version,brief) ON tasks TO af_api")
        q("GRANT SELECT,INSERT,DELETE,UPDATE ON sessions,login_limits TO af_api")
        q("GRANT SELECT ON tasks,events,health TO af_jobs")
        q("GRANT INSERT ON events,health TO af_jobs")
        q("GRANT UPDATE ON health TO af_jobs")
        for table in ("agencies","clients","employees","tasks","events","requests"):
            col="id" if table=="agencies" else "agency"
            q(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            if not q("SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=? AND policyname='studio_scope'",table).fetchone():
                q(f"""CREATE POLICY studio_scope ON {table} USING (
                    current_user='af_jobs' OR {col}=current_setting('studio.agency',true))""")
    if os.getenv("DEMO")=="1":
        provision("demo","Studio North",True)

if __name__=="__main__":
    upgrade()
