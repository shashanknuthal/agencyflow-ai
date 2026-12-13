import tempfile, unittest, json, sqlite3, os
from pathlib import Path
from unittest.mock import patch
from snapshot import snapshot,restore
from bootstrap import prepare
from monitor import check

class Ops(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p=Path(tmp.name)
        (self.p/"data/uploads").mkdir(parents=True)
        (self.p/"data/db.json").write_text(json.dumps({k:[] for k in ["clients","posts","team","activity","messages"]}))
        (self.p/"data/uploads/asset").write_bytes(b"test")
        api=self.p/"platform/api"
        api.mkdir(parents=True)
        c=sqlite3.connect(api/"studio.sqlite")
        for table in ("clients","employees","tasks","events","agencies"):
            c.execute(f"CREATE TABLE {table}(id TEXT)")
        c.close()

    def test_restore(self):
        src=snapshot(self.p)
        restore(src,self.p/"restored")
        self.assertEqual((self.p/"restored/legacy/uploads/asset").read_bytes(),b"test")
        with self.assertRaises(FileExistsError): restore(src,self.p/"restored")

    def test_corrupt_copy(self):
        src=snapshot(self.p)
        (src/"payload/legacy/uploads/asset").write_bytes(b"changed")
        with self.assertRaises(ValueError): restore(src,self.p/"restored")

    def test_failed_snapshot(self):
        (self.p/"data/db.json").write_text("{")
        with self.assertRaises(ValueError): snapshot(self.p)
        self.assertFalse(list((self.p/"backups").glob("*/VERIFIED")))

    def test_bootstrap(self):
        env=self.p/".env"
        prepare(env)
        before=env.read_bytes()
        prepare(env)
        self.assertEqual(before,env.read_bytes())
        self.assertEqual(env.stat().st_mode & 0o777,0o600)

    def test_monitor(self):
        state={k:dict(State="running",Health="healthy") for k in ["api","worker","scheduler","db","redis","web"]}
        with patch("monitor.services",return_value=state), patch("monitor.age",return_value=100):
            self.assertFalse(check())
            state["worker"]["Health"]="unhealthy"
            self.assertEqual(check(),["worker not ready"])
        with patch("monitor.services",side_effect=TimeoutError),patch("monitor.age",return_value=3601):
            self.assertEqual(len(check()),3)
