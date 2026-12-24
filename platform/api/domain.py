from migrations import migrate
import hashlib, time
import json, os, secrets, sqlite3
from contextlib import contextmanager
from datetime import date, timedelta, datetime, timezone
from uuid import uuid4

class Problem(Exception):
    def __init__(self, message, status=422):
        self.status = status
        super().__init__(message)

@contextmanager
def db(agency=None):
    if os.getenv("PGHOST"):
        import psycopg
        from psycopg.rows import dict_row
        conn = psycopg.connect(row_factory=dict_row,connect_timeout=5,options="-c statement_timeout=30000 -c lock_timeout=5000")
        marker = "%s"
    else:
        conn = sqlite3.connect(os.getenv("LOCAL_DB", "studio.sqlite"))
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("BEGIN IMMEDIATE")
        marker = "?"
    def run(sql, *params):
        if not isinstance(sql,str):
            return conn.execute(sql)
        return conn.execute(sql.replace("?", marker), params)
    try:
        if marker=="%s" and agency is not None:
            run("SELECT set_config('studio.agency',?,true)",agency)
        yield run
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def uid():
    return uuid4().hex

def now():
    return datetime.now(timezone.utc).isoformat()

def init():
    with db() as q:
        if os.getenv("PGHOST"):
            q("SELECT pg_advisory_xact_lock(873112)")
        q("CREATE TABLE IF NOT EXISTS login_limits(bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_at BIGINT NOT NULL)")
        q("CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, principal TEXT NOT NULL, expires BIGINT NOT NULL)")
        q("CREATE TABLE IF NOT EXISTS agencies(id TEXT PRIMARY KEY, name TEXT NOT NULL)")
        for table in ("clients","employees"):
            q(f"""CREATE TABLE IF NOT EXISTS {table}(agency TEXT REFERENCES agencies(id),
                id TEXT, name TEXT NOT NULL, details TEXT NOT NULL, PRIMARY KEY(agency,id))""")
        q("""CREATE TABLE IF NOT EXISTS tasks(agency TEXT, id TEXT, title TEXT NOT NULL,
            client TEXT NOT NULL, owner TEXT NOT NULL, publish TEXT NOT NULL, due TEXT NOT NULL,
            stage TEXT NOT NULL, version INTEGER NOT NULL, brief TEXT NOT NULL, PRIMARY KEY(agency,id),
            FOREIGN KEY(agency,client) REFERENCES clients(agency,id),
            FOREIGN KEY(agency,owner) REFERENCES employees(agency,id))""")
        q("""CREATE TABLE IF NOT EXISTS events(agency TEXT REFERENCES agencies(id), id TEXT PRIMARY KEY,
            actor TEXT, action TEXT, subject TEXT, note TEXT, created TEXT, task_id TEXT)""")

        if os.getenv("PGHOST"):
            q("ALTER TABLE events ADD COLUMN IF NOT EXISTS task_id TEXT")
        elif "task_id" not in {r["name"] for r in q("PRAGMA table_info(events)")}:
            q("ALTER TABLE events ADD COLUMN task_id TEXT")

        migrate(q,bool(os.getenv("PGHOST")))

def log(q,a,actor,action,subject,note="",task_id=None):
    q("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)",a,uid(),actor,action,subject,note,now(),task_id)

def provision(a,name,demo=False):
    with db() as q:
        if not q("INSERT INTO agencies VALUES(?,?) ON CONFLICT DO NOTHING",a,name).rowcount or not demo:
            return
        for i,(brand,detail,person,role) in enumerate([
            ("Terra Coffee","Earth tones, origin stories, no stock photography","Maya Shah","Video editor"),
            ("Forma Studio","Minimal typography and architectural details","Arjun Rao","Graphic designer"),
            ("Bloom Skin","Soft daylight, avoid medical claims","Ira Mehta","Producer"),
            ("North Athletics","Outdoor action and bold type","Dev Patel","Video editor")]):
            q("INSERT INTO clients VALUES(?,?,?,?)",a,str(i),brand,detail)
            q("INSERT INTO employees VALUES(?,?,?,?)",a,str(i),person,role)
        for i,(title,stage,offset,brief) in enumerate([
            ("From bean to cup","Internal",0,"15s Reel opening on the grinder, ending on a slow pour. Caption: Your morning, from the hills of Coorg."),
            ("Inside the new collection","Internal",1,"Five-slide carousel. Lead with the oak chair and close with a showroom invitation."),
            ("The winter skin edit","Internal",2,"Review the studio shoot plan for three hydration routines. Use soft window light."),
            ("Run club launch","Client",3,"Sunrise Reel with a community sign-up call to action."),
            ("Meet our growers","Production",-1,"Cut the farm interview into three short stories."),
            ("Holiday gifting guide","Revision",4,"Switch cover to the walnut desk and shorten slide two."),
            ("Morning ritual","Ready",5,"Approved product flat lay and caption."),
            ("Trail essentials","Production",6,"Edit the packing sequence to 20 seconds.")]):
            due=date.today()+timedelta(days=offset)
            tid=uid()
            q("INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,?,?)",a,tid,title,str(i%4),str(i%4),
              str(due+timedelta(days=7)),str(due),stage,0,brief)
            log(q,a,"Demo","Seeded "+stage,title,brief,tid)

def accounts():
    items=json.loads(os.environ["ACCESS_JSON"])
    seen=set()
    for user in items:
        key=user.get("key")
        if (not isinstance(key,str) or not key.strip() or key in seen
            or user.get("role") not in ("staff","manager")
            or not all(isinstance(user.get(k),str) and user[k].strip() for k in ("agency","actor"))
            or (user["role"]=="staff" and not user.get("employee"))):
            raise RuntimeError("Invalid account configuration")
        seen.add(key)
    return items

def identity(token):
    for item in accounts():
        if token and secrets.compare_digest(item["key"].encode(),token.encode()):
            return item
    raise Problem("Invalid access key",401)

def clean(data,key,required=True):
    v=data.get(key,"")
    if not isinstance(v,str) or len(v)>2000 or (required and not v.strip()):
        raise Problem("Check "+key)
    return v.strip()

def workspace(user):
    a=user["agency"]
    with db(a) as q:
        agency=q("SELECT name FROM agencies WHERE id=?",a).fetchone()
        if not agency:
            raise Problem("Unknown workspace",403)
        if user["role"] not in ("manager","staff"):
            raise Problem("Invalid role",403)
        if user["role"]=="staff" and not q("SELECT id FROM employees WHERE agency=? AND id=?",a,user.get("employee")).fetchone():
            raise Problem("No staff membership",403)
        result=dict(name=agency["name"],role=user["role"],actor=user["actor"],today=str(date.today()))
        for table,order in [("clients","name"),("employees","name"),("tasks","due,title"),("events","created DESC LIMIT 100")]:
            scope=""
            args=[a]
            if user["role"]=="staff":
                scope={
                    "tasks":" AND owner=?",
                    "clients":" AND id IN (SELECT client FROM tasks WHERE agency=clients.agency AND owner=?)",
                    "employees":" AND id=?",
                    "events":" AND task_id IN (SELECT id FROM tasks WHERE agency=events.agency AND owner=?) AND action IN ('Submit','Request revision','Overdue')"
                }[table]
                args.append(user["employee"])
            result[table]=[dict(r) for r in q(f"SELECT * FROM {table} WHERE agency=?{scope} ORDER BY {order}",*args)]
        result["employee"]=user.get("employee")
        revisions=q("SELECT task_id,note FROM events WHERE agency=? AND action='Request revision' ORDER BY created",a)
        feedback={r["task_id"]:r["note"] for r in revisions}
        for task in result["tasks"]:
            task["feedback"]=feedback.get(task["id"],"")
        return result

flows={
    "Submit":({"Production","Revision"},"Internal"),
    "Approve":({"Internal"},"Client"),
    "Record client approval":({"Client"},"Ready"),
    "Request revision":({"Internal","Client"},"Revision")
}

def mutate(user,d):
    if not isinstance(d,dict):
        raise Problem("Expected object")
    a,actor=user["agency"],user["actor"]
    op=clean(d,"action")
    if user["role"]!="manager" and not (user["role"]=="staff" and op=="Submit"):
        raise Problem("Manager required",403)
    tid=None
    note=clean(d,"note",op in ("Request revision","Record client approval"))
    with db(a) as q:
        if "request_id" in d:
            rid=clean(d,"request_id")
            if len(rid)>100:
                raise Problem("Invalid request ID")
            fp=hashlib.sha256(json.dumps([actor,user.get("employee"),user["role"],d],sort_keys=True).encode()).hexdigest()
            if not q("INSERT INTO requests VALUES(?,?,?) ON CONFLICT DO NOTHING",a,rid,fp).rowcount:
                previous=q("SELECT fingerprint FROM requests WHERE agency=? AND request_id=?",a,rid).fetchone()
                if not previous or previous["fingerprint"]!=fp:
                    raise Problem("Request changed. Reopen form.",409)
                return
        if op in ("Add client","Add employee"):
            table="clients" if op=="Add client" else "employees"
            title=clean(d,"name")
            q(f"INSERT INTO {table} VALUES(?,?,?,?)",a,uid(),title,clean(d,"details"))
        elif op=="Create task":
            title=clean(d,"title")
            try:
                publish=date.fromisoformat(clean(d,"publish"))
                due=publish-timedelta(days=7)
            except (ValueError,OverflowError):
                raise Problem("Invalid publication date")
            for table,key in [("clients","client"),("employees","owner")]:
                if not q(f"SELECT id FROM {table} WHERE agency=? AND id=?",a,clean(d,key)).fetchone():
                    raise Problem("Unknown "+key)
            tid=uid()
            q("INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,?,?)",a,tid,title,clean(d,"client"),clean(d,"owner"),
              str(publish),str(due),"Production",0,clean(d,"brief"))
        elif op in flows:
            tid=clean(d,"id")
            t=q("SELECT * FROM tasks WHERE agency=? AND id=?",a,tid).fetchone()
            if not t:
                raise Problem("Task unavailable",404)
            if user["role"]=="staff" and user.get("employee")!=t["owner"]:
                raise Problem("Assigned staff only",403)
            stages,target=flows[op]
            title=t["title"]
            if type(d.get("version")) is not int or t["stage"] not in stages or d.get("version")!=t["version"]:
                raise Problem("Task changed. Refresh and review again.",409)
            brief=clean(d,"brief") if op=="Submit" else t["brief"]
            if not q("UPDATE tasks SET stage=?,brief=?,version=version+1 WHERE agency=? AND id=? AND version=?",
                     target,brief,a,tid,t["version"]).rowcount:
                raise Problem("Already updated",409)
            note=brief if op=="Submit" else note
        else:
            raise Problem("Unknown action")
        log(q,a,actor,op,title,note,tid)

def _deadline_epoch():
    # Keep heartbeat clock mocks independent of calendar-day calculations.
    return int(time.time())

def escalate():
    today=str(date.today())
    count=0
    with db() as q:
        for t in q("SELECT * FROM tasks WHERE stage!='Ready' AND due<?",today).fetchall():
            old=f'{t["id"]}-{t["version"]}-late'
            eid=f'{t["agency"]}:{old}'
            count+=q("""INSERT INTO events
                SELECT agency,?, 'System','Overdue',title,due,?,id FROM tasks
                WHERE agency=? AND id=? AND version=? AND stage!='Ready' AND due<?
                AND NOT EXISTS (SELECT 1 FROM events WHERE agency=? AND id=?)
                ON CONFLICT DO NOTHING""",eid,now(),t["agency"],t["id"],t["version"],today,t["agency"],old).rowcount
        q("""INSERT INTO health VALUES('deadlines',?,?) ON CONFLICT(job) DO UPDATE SET
            succeeded=excluded.succeeded,processed=excluded.processed""",_deadline_epoch(),count)
    return count

def deadline_health():
    with db() as q:
        row=q("SELECT succeeded,processed FROM health WHERE job='deadlines'").fetchone()
    age=_deadline_epoch()-row["succeeded"] if row else None
    return {"healthy":age is not None and 0<=age<=1200,"last_success_seconds_ago":age,
            "new_events":row["processed"] if row else None}

def preview(user,d):
    from planning import DemoPlanner
    if user["role"]!="manager":
        raise Problem("Manager required",403)
    if not isinstance(d,dict):
        raise Problem("Expected object")
    with db(user["agency"]) as q:
        c=q("SELECT * FROM clients WHERE agency=? AND id=?",user["agency"],clean(d,"client")).fetchone()
        if not c:
            raise Problem("Unknown client",404)
        try:
            return DemoPlanner().draft(clean(d,"month"),c["name"][:150],c["details"],clean(d,"occasion",False)[:120])
        except (ValueError,OverflowError):
            raise Problem("Use a valid month")
