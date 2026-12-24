import tempfile, unittest
from unittest.mock import patch
from domain import *

class Tests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env=patch.dict(os.environ,{"LOCAL_DB":tmp.name+"/test","PGHOST":"","ACCESS_JSON":"[]"})
        env.start()
        self.addCleanup(env.stop)
        init()
        provision("a","A",True)
        provision("b","B")
        self.u=dict(agency="a",actor="A",role="manager")
        self.t=next(t for t in workspace(self.u)["tasks"] if t["stage"]=="Internal")

    def test_review(self):
        d=dict(self.t,action="Approve")
        mutate(self.u,d)
        with self.assertRaises(Problem): mutate(self.u,d)
        d.update(action="Record client approval",version=1)
        with self.assertRaises(Problem): mutate(self.u,d)
        mutate(self.u,dict(d,note="Signed proof"))
        self.assertEqual(workspace(self.u)["events"][0]["note"],"Signed proof")

    def test_scope(self):
        b=dict(self.u,agency="b")
        self.assertFalse(workspace(b)["tasks"])
        with self.assertRaises(Problem): mutate(b,dict(self.t,action="Approve"))
        with self.assertRaises(Problem): mutate(b,dict(self.t,action="Create task"))
        with self.assertRaises(Problem): identity("bad")

    def test_revision(self):
        staff=dict(self.u,role="staff",employee=self.t["owner"])
        with self.assertRaises(Problem): mutate(staff,dict(self.t,action="Approve"))
        mutate(self.u,dict(self.t,action="Request revision",note="Shorter intro"))
        d=dict(self.t,version=1,action="Submit",brief="Edited")
        with self.assertRaises(Problem): mutate(dict(staff,employee="other"),d)
        mutate(staff,d)

    def test_due(self):
        mutate(self.u,dict(self.t,action="Create task",publish="2028-03-02",title="Leap"))
        self.assertEqual(next(t["due"] for t in workspace(self.u)["tasks"] if t["title"]=="Leap"),"2028-02-24")
        escalate()
        escalate()
        self.assertEqual(sum(e["action"]=="Overdue" for e in workspace(self.u)["events"]),1)

    def test_http(self):
        import io
        from offline import Handler
        os.environ["ACCESS_JSON"]=json.dumps([dict(self.u,key="temporary")])
        class Local:
            def __init__(self,raw):
                self.raw=io.BytesIO(raw)
                self.result=b""
            def makefile(self,*args):
                return self.raw
            def sendall(self,data):
                self.result+=data
        def request(route,cookie="",body=None,key="",header="dashboard"):
            data=json.dumps(body).encode() if body is not None else b""
            method="POST" if body is not None else "GET"
            client=Local(f"{method} {route} HTTP/1.0\r\nCookie: {cookie}\r\nX-AgencyFlow: {header}\r\nX-Access-Key: {key}\r\nContent-Length: {len(data)}\r\n\r\n".encode()+data)
            Handler(client,("localhost",0),None)
            return client.result
        for path in ("/","/studio.js","/style.css"):
            self.assertIn(b"200 OK",request(path))
        self.assertIn(b"401",request("/api/workspace"))
        response=request("/api/login",body={},key="temporary")
        self.assertIn(b"HttpOnly",response)
        self.assertIn(b"SameSite=Strict",response)
        cookie=response.split(b"Set-Cookie: ")[1].split(b";")[0].decode()
        self.assertIn(b"200 OK",request("/api/workspace",cookie))
        self.assertIn(b"403",request("/api/logout",cookie,{},header=""))
        self.assertIn(b"200 OK",request("/api/action",cookie,dict(self.t,action="Request revision",note="Change hook")))
        result=json.loads(request("/api/workspace",cookie).split(b"\r\n\r\n")[1])
        self.assertEqual(next(t for t in result["tasks"] if t["id"]==self.t["id"])["feedback"],"Change hook")

        self.assertIn(b"Max-Age=0",request("/api/logout",cookie,{}))
        self.assertIn(b"401",request("/api/workspace",cookie))

    def test_sessions(self):
        import sessions
        os.environ["ACCESS_JSON"]=json.dumps([dict(self.u,key="temporary")])
        with patch("sessions.time.time",return_value=100):
            first=sessions.issue("temporary")
            second=sessions.issue("temporary",first)
            self.assertIn("; Secure",sessions.cookie(second))
            with self.assertRaises(Problem): sessions.resolve(first)
            self.assertEqual(sessions.resolve(second)["agency"],"a")
            os.environ["ACCESS_JSON"]=json.dumps([dict(self.u,key="new")])
            with self.assertRaises(Problem): sessions.resolve(second)
            third=sessions.issue("new")
        with patch("sessions.time.time",return_value=100+sessions.TTL):
            with self.assertRaises(Problem): sessions.resolve(third)

    def test_preview(self):
        d={"client":"0","month":"2028-02","occasion":"Spring"}
        posts=preview(self.u,d)
        self.assertEqual(len(posts),4)
        self.assertEqual(posts[0]["due"],"2028-01-28")
        self.assertIn("Spring",posts[0]["brief"])
        self.assertEqual(len(workspace(self.u)["tasks"]),8)
        with self.assertRaises(Problem): preview(dict(self.u,agency="b"),d)

    def test_staff_visibility(self):
        staff=dict(self.u,role="staff",employee="0")
        view=workspace(staff)
        self.assertEqual(len(view["tasks"]),2)
        self.assertEqual([e["id"] for e in view["employees"]],["0"])
        self.assertEqual([c["id"] for c in view["clients"]],["0"])
        self.assertFalse(view["events"])
        with self.assertRaises(Problem): workspace(dict(staff,agency="b"))
        with self.assertRaises(Problem): workspace(dict(staff,role="unknown"))

    def test_accounts(self):
        item=dict(self.u,key="example")
        for invalid in ([item,item],[dict(item,role="staff")],[dict(item,role="invalid")]):
            os.environ["ACCESS_JSON"]=json.dumps(invalid)
            with self.assertRaises(RuntimeError): accounts()

    def test_login_window(self):
        import sessions
        os.environ["ACCESS_JSON"]=json.dumps([dict(self.u,key="example")])
        with patch("sessions.time.time",return_value=100):
            for i in range(20):
                with self.assertRaises(Problem): sessions.issue("")
            with self.assertRaises(Problem) as e: sessions.issue("example")
            self.assertEqual(e.exception.status,429)
        with patch("sessions.time.time",return_value=161):
            self.assertTrue(sessions.issue("example"))

    def test_idempotent_creation(self):
        d=dict(self.t,action="Create task",request_id="one")
        mutate(self.u,d)
        mutate(self.u,d)
        self.assertEqual(len(workspace(self.u)["tasks"]),9)
        with self.assertRaises(Problem): mutate(self.u,dict(d,title="Changed"))

    def test_concurrency(self):
        from concurrent.futures import ThreadPoolExecutor
        def approve(i):
            try:
                mutate(self.u,dict(self.t,action="Approve"))
                return 200
            except Problem as exc:
                return exc.status
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(approve,range(2))),[200,409])
        self.assertEqual(sum(x["action"]=="Approve" for x in workspace(self.u)["events"]),1)

    def test_fault_rollback(self):
        before=workspace(self.u)
        with patch("domain.log",side_effect=RuntimeError):
            with self.assertRaises(RuntimeError): mutate(self.u,dict(self.t,action="Approve",request_id="trial"))
        self.assertEqual(workspace(self.u),before)
        mutate(self.u,dict(self.t,action="Approve",request_id="trial"))

    def test_integrity(self):
        init()
        for key,value in (("stage","bad"),("due","2020-01-01"),("version",-1),("client","other")):
            with self.assertRaises(sqlite3.IntegrityError):
                with db() as q:
                    q(f"UPDATE tasks SET {key}=? WHERE id=?",value,self.t["id"])
        with self.assertRaises(Problem): mutate(self.u,dict(self.t,action="Approve",version=False))

    def test_deadline_health(self):
        self.assertFalse(deadline_health()["healthy"])
        with patch("domain._deadline_epoch",return_value=100):
            self.assertEqual(escalate(),1)
            self.assertEqual(escalate(),0)
            self.assertTrue(deadline_health()["healthy"])
        with patch("domain._deadline_epoch",return_value=1301):
            self.assertFalse(deadline_health()["healthy"])
            self.assertEqual(escalate(),0)
            self.assertTrue(deadline_health()["healthy"])

    def test_deadline_retry(self):
        with db() as q:
            q("""CREATE TRIGGER unhealthy BEFORE INSERT ON health
                 BEGIN SELECT RAISE(ABORT,'fail'); END""")
        with self.assertRaises(sqlite3.IntegrityError): escalate()
        self.assertFalse(deadline_health()["healthy"])
        self.assertFalse(any(e["action"]=="Overdue" for e in workspace(self.u)["events"]))

    def test_two_agencies(self):
        provision("c","C",True)
        with db() as q:
            x=q("SELECT id FROM tasks WHERE agency='a' AND due<?",str(date.today())).fetchone()
            q("UPDATE tasks SET id=? WHERE agency='c' AND due<?",x["id"],str(date.today()))
        self.assertEqual(escalate(),2)
        self.assertEqual(escalate(),0)
