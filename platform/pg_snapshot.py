"""Run on the Docker host. The source operation is a read-only logical dump."""
from datetime import datetime, timezone
from pathlib import Path
import os, subprocess, tempfile
from snapshot import ROOT, checksum

HERE=Path(__file__).resolve().parent

def verify(path):
    dump=path/"studio.dump"
    if checksum(dump)!=(path/"SHA256").read_text().strip():
        raise ValueError("PostgreSQL dump checksum mismatch")
    with dump.open("rb") as src:
        subprocess.run(["docker","run","--rm","-i","--network","none","--user","postgres",
                        "--entrypoint","sh","postgres:17-alpine","-c",(HERE/"pg-backup.sh").read_text()],
                       stdin=src,check=True,timeout=1800)

def snapshot_pg():
    folder=ROOT/"backups"
    folder.mkdir(mode=0o700,exist_ok=True)
    path=Path(tempfile.mkdtemp(prefix=datetime.now(timezone.utc).strftime("pg-%Y%m%dT%H%M%SZ-"),dir=folder))
    dump=path/"studio.dump"
    with dump.open("xb") as out:
        subprocess.run(["docker","compose","exec","-T","-u","postgres","db",
                        "pg_dump","-U","studio","-d","studio","-Fc","--no-owner","--no-acl",
                        "--exclude-table-data=public.sessions"],cwd=HERE,stdout=out,check=True,timeout=1800)
    (path/"SHA256").write_text(checksum(dump))
    verify(path)
    (path/"VERIFIED").touch()
    print("Verified PostgreSQL snapshot",path)

if __name__=="__main__":
    os.umask(0o077)
    snapshot_pg()
