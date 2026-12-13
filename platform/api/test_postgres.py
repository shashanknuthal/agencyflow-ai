"""Opt-in test for the Compose development database."""
import os
import unittest
from domain import *

@unittest.skipUnless(os.getenv("RUN_PG_TESTS")=="1","requires Compose database")
class Integration(unittest.TestCase):
    def test_cycle(self):
        self.assertTrue(os.getenv("PGHOST"))
        a="test-"+uid()
        user=dict(agency=a,actor="Test",role="manager")
        init()
        provision(a,"Test agency",True)
        try:
            t=next(t for t in workspace(user)["tasks"] if t["stage"]=="Internal")
            mutate(user,dict(t,action="Approve"))
            self.assertEqual(next(x["stage"] for x in workspace(user)["tasks"] if x["id"]==t["id"]),"Client")
        finally:
            with db() as q:
                for table in ("tasks","events","clients","employees"):
                    q(f"DELETE FROM {table} WHERE agency=?",a)
                q("DELETE FROM agencies WHERE id=?",a)
