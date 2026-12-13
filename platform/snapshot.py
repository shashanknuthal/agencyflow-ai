"""Private local snapshots. Restore only into a new directory."""
import hashlib, json, os, shutil, sqlite3, tempfile
from datetime import datetime, timezone
from pathlib import Path
from contextlib import closing
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]

def checksum(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def files(folder):
    for f in folder.rglob("*"):
        if f.is_symlink():
            raise ValueError("Unexpected symlink in snapshot")
        if f.is_file():
            yield f

def check(folder):
    legacy=json.loads((folder/"legacy/db.json").read_text())
    for k in ("clients","posts","team","messages","activity"):
        if not isinstance(legacy.get(k),list):
            raise ValueError("Invalid legacy structure")
    with closing(sqlite3.connect((folder/"studio.sqlite").as_uri()+"?mode=ro",uri=True)) as c:
        if c.execute("pragma integrity_check").fetchall()!=[("ok",)] or c.execute("pragma foreign_key_check").fetchall():
            raise ValueError("SQLite integrity failure")
        for table in ("tasks","events","clients","agencies","employees"):
            c.execute(f"SELECT count(*) FROM {table}").fetchone()

def manifest(folder):
    return {str(f.relative_to(folder)):checksum(f) for f in files(folder)}

def restore(source,dest):
    expected=json.loads((source/"manifest.json").read_text())
    if manifest(source/"payload")!=expected:
        raise ValueError("Snapshot mismatch")
    dest.mkdir(mode=0o700)
    shutil.copytree(source/"payload",dest,dirs_exist_ok=True)
    if manifest(dest)!=expected:
        raise ValueError("Restore mismatch")
    check(dest)

def snapshot(root=ROOT):
    base=root/"backups"
    base.mkdir(mode=0o700,exist_ok=True)
    path=base/(datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")+"-"+uuid4().hex[:10])
    path.mkdir(mode=0o700)
    payload=path/"payload"
    legacy=payload/"legacy"
    legacy.mkdir(parents=True)
    data=root/"data"
    before=checksum(data/"db.json")
    shutil.copyfile(data/"db.json",legacy/"db.json")
    uploads=data/"uploads"
    if uploads.is_symlink() or (data/"db.json").is_symlink():
        raise ValueError("Unexpected link")
    assets=manifest(uploads)
    shutil.copytree(uploads,legacy/"uploads",symlinks=True)
    if assets!=manifest(legacy/"uploads") or before!=checksum(legacy/"db.json") or before!=checksum(data/"db.json"):
        raise ValueError("Legacy data changed during copy, retry")
    source=root/"platform/api/studio.sqlite"
    with closing(sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)) as src, closing(sqlite3.connect(payload/"studio.sqlite")) as dst:
        src.backup(dst)
    (path/"manifest.json").write_text(json.dumps(manifest(payload),sort_keys=True))
    with tempfile.TemporaryDirectory() as tmp:
        restore(path,Path(tmp)/"restored")
    (path/"VERIFIED").touch()
    return path

if __name__=="__main__":
    os.umask(0o077)
    print("Verified local snapshot",snapshot())
