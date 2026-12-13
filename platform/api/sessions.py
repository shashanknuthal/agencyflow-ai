import hashlib
import json
import os
import secrets
import time
from domain import db, identity, Problem, accounts

TTL = 8 * 3600
COOKIE = "agencyflow_session"

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def principal(user):
    return digest(json.dumps(user, sort_keys=True))

def issue(key, previous="", peer="local"):
    # Fixed window per direct peer. Never trust client-supplied forwarding headers.
    bucket=digest(peer)
    current=int(time.time())
    with db() as q:
        q("DELETE FROM login_limits WHERE until_at<=?",current)
        row=q("""INSERT INTO login_limits VALUES(?,1,?)
                 ON CONFLICT(bucket) DO UPDATE SET attempts=login_limits.attempts+1
                 RETURNING attempts""",bucket,current+60).fetchone()
    if row["attempts"]>20:
        raise Problem("Please wait a minute before signing in again.",429)
    user = identity(key)
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    with db() as q:
        q("DELETE FROM sessions WHERE expires<=? OR token_hash=?", now, digest(previous))
        q("INSERT INTO sessions VALUES(?,?,?)", digest(token), principal(user), now+TTL)
    return token

def resolve(token):
    if token:
        with db() as q:
            row = q("SELECT principal FROM sessions WHERE token_hash=? AND expires>?",
                    digest(token), int(time.time())).fetchone()
        if row:
            for user in accounts():
                if secrets.compare_digest(row["principal"], principal(user)):
                    return user
    raise Problem("Please sign in again.", 401)

def revoke(token):
    with db() as q:
        q("DELETE FROM sessions WHERE token_hash=?", digest(token))

def check_header(value):
    if value != "dashboard":
        raise Problem("Dashboard header required", 403)

def cookie(token, local=False):
    value = f"{COOKIE}={token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age={TTL if token else 0}"
    return value if local else value+"; Secure"
