"""Host-side monitoring. No external notifications or automatic service restarts."""
import argparse
from datetime import datetime, timezone
import json, os, subprocess, time
from snapshot import ROOT, snapshot
from pg_snapshot import HERE, snapshot_pg

def age(prefix,base=ROOT/"backups"):
    verified=max((p.stat().st_mtime for p in base.glob(prefix+"/VERIFIED")),default=0)
    return time.time()-verified if verified else float("inf")

def services():
    result=subprocess.run(["docker","compose","ps","--format","json"],cwd=HERE,check=True,
                          capture_output=True,text=True,timeout=15)
    raw=result.stdout.strip()
    rows=json.loads(raw) if raw.startswith("[") else [json.loads(line) for line in raw.splitlines()]
    return {r["Service"]:r for r in rows}

def check(backups=False):
    failures=[]
    if backups:
        for name,prefix,run in [("local","20*",snapshot),("postgres","pg-*",snapshot_pg)]:
            if age(prefix)>=2700:
                try:
                    run()
                except Exception as e:
                    failures.append(name+" backup failed "+type(e).__name__)
    for name,prefix in [("local","20*"),("postgres","pg-*")]:
        if not 0<=age(prefix)<=3600:
            failures.append(name+" snapshot missing or stale")
    try:
        state=services()
        for name in ("db","redis","api","worker","scheduler","web"):
            item=state.get(name,{})
            if item.get("State")!="running" or (name!="scheduler" and item.get("Health")!="healthy"):
                failures.append(name+" not ready")
    except Exception as e:
        failures.append("Compose unavailable "+type(e).__name__)
    return failures

if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--backups",action="store_true")
    parser.add_argument("--watch",action="store_true")
    args=parser.parse_args()
    while True:
        problems=check(args.backups)
        print(json.dumps({"utc":datetime.now(timezone.utc).isoformat(),"problems":problems}),flush=True)
        if not args.watch:
            raise SystemExit(int(bool(problems)))
        time.sleep(300)
