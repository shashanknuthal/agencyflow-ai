import os, secrets
from pathlib import Path

def prepare(env):
    # Never replace an existing value or regenerate an existing volume password.
    settings=env.read_text() if env.exists() else ""
    names={line.split("=",1)[0].strip() for line in settings.splitlines() if "=" in line}
    if env.exists() and not {"DB_PASSWORD","MANAGER_KEY"}<=names:
        raise RuntimeError("Existing settings are incomplete. Recover original settings before proceeding.")
    missing=[k for k in ("DB_PASSWORD","MANAGER_KEY","API_DB_PASSWORD","JOBS_DB_PASSWORD") if k not in names]
    if missing:
        with os.fdopen(os.open(env,os.O_WRONLY|os.O_CREAT|os.O_APPEND,0o600),"a") as f:
            if settings and not settings.endswith("\n"):
                print(file=f)
            for key in missing:
                print(key+"="+secrets.token_hex(32),file=f)
    print("Local configuration ready")

if __name__=="__main__":
    prepare(Path(__file__).with_name(".env"))
