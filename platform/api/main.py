from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
import sessions
from fastapi.responses import JSONResponse
from domain import *

@asynccontextmanager
async def lifespan(app):
    users=accounts()
    if not users or any(len(u["key"])<32 for u in users):
        raise RuntimeError("Configure unique high entropy access keys")
    if os.getenv("APP_ENV")=="production" and (os.getenv("DEMO")=="1" or os.getenv("LOCAL_HTTP")=="1" or not os.getenv("PGHOST")):
        raise RuntimeError("Unsafe production configuration")
    if os.getenv("PGHOST"):
        with db() as q:
            from migrations import VERSION
            if q("SELECT MAX(version) AS v FROM schema_history").fetchone()["v"]!=VERSION:
                raise RuntimeError("Schema upgrade required")
            if q("SELECT current_user AS role").fetchone()["role"]!="af_api":
                raise RuntimeError("Use restricted API account")
    else:
        init()
        if os.getenv("DEMO")=="1":
            provision("demo","Studio North",True)
    yield

app=FastAPI(lifespan=lifespan)

@app.exception_handler(Problem)
async def problem(request,exc):
    return JSONResponse({"error":str(exc)},status_code=exc.status)

def token(request):
    return request.cookies.get(sessions.COOKIE, "")

def authorize(request):
    if request.method == "POST":
        sessions.check_header(request.headers.get("X-AgencyFlow"))
    return sessions.resolve(token(request))

def reply(data, new_token=None):
    headers = {"Cache-Control":"no-store"}
    if new_token is not None:
        headers["Set-Cookie"] = sessions.cookie(new_token, local=os.getenv("LOCAL_HTTP")=="1")
    return JSONResponse(data, headers=headers)

@app.post("/api/login")
def login(request: Request):
    sessions.check_header(request.headers.get("X-AgencyFlow"))
    new_token = sessions.issue(request.headers.get("X-Access-Key",""), token(request), request.client.host if request.client else "local")
    return reply({"ok":True}, new_token)

@app.post("/api/logout")
def logout(request: Request):
    sessions.check_header(request.headers.get("X-AgencyFlow"))
    sessions.revoke(token(request))
    return reply({"ok":True}, "")

@app.get("/api/workspace")
def read(request: Request):
    return reply(workspace(authorize(request)))

@app.post("/api/action")
def action(data:dict, request: Request):
    mutate(authorize(request),data)
    return reply({"ok":True})

@app.post("/api/preview")
def plan(data:dict, request: Request):
    return reply(preview(authorize(request),data))

@app.get("/ready")
def ready():
    with db() as q:
        q("SELECT 1 FROM schema_history").fetchone()
    return reply({"ready":True})

@app.get("/api/health")
def health(request: Request):
    if authorize(request)["role"]!="manager":
        raise Problem("Manager required",403)
    state=deadline_health()
    return JSONResponse({"deadlines":state},status_code=200 if state["healthy"] else 503,
                        headers={"Cache-Control":"no-store"})
