from http.cookies import SimpleCookie
import sessions
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from domain import *

root=Path(__file__).resolve().parents[1]/"web"
class Handler(BaseHTTPRequestHandler):
    def reply(self,body,mime="application/json",status=200,token=None):
        self.send_response(status)
        self.send_header("Content-Type",mime+"; charset=utf-8")
        self.send_header("Cache-Control","no-store")
        if token is not None:
            self.send_header("Set-Cookie", sessions.cookie(token, local=True))
        self.end_headers()
        self.wfile.write(body.encode())

    def do_GET(self):
        if self.path=="/":
            return self.reply('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>AgencyFlow AI</title><link rel=stylesheet href="/style.css"><div id="studio"></div><script src="/studio.js"></script>',"text/html")
        if self.path=="/style.css":
            return self.reply((root/"app/style.css").read_text(),"text/css")
        if self.path=="/studio.js":
            return self.reply((root/"public/studio.js").read_text(),"text/javascript")
        self.api(False)

    def do_POST(self):
        self.api(True)

    def api(self,post):
        try:
            cookies=SimpleCookie(self.headers.get("Cookie",""))
            token=cookies[sessions.COOKIE].value if sessions.COOKIE in cookies else ""
            if post:
                sessions.check_header(self.headers.get("X-AgencyFlow"))
                if self.path=="/api/login":
                    return self.reply("{}",token=sessions.issue(self.headers.get("X-Access-Key",""),token))
                if self.path=="/api/logout":
                    sessions.revoke(token)
                    return self.reply("{}",token="")
            user=sessions.resolve(token)
            if post and self.path in ("/api/action","/api/preview"):
                size=int(self.headers.get("Content-Length","0"))
                if not 0<size<=32768:
                    raise Problem("Invalid size")
                data=json.loads(self.rfile.read(size))
                if self.path=="/api/preview":
                    return self.reply(json.dumps(preview(user,data)))
                mutate(user,data)
                return self.reply("{}")
            if not post and self.path=="/api/workspace":
                return self.reply(json.dumps(workspace(user)))
            raise Problem("Unknown route",404)
        except Problem as e:
            self.reply(json.dumps({"error":str(e)}),status=e.status)
        except ValueError:
            self.reply('{"error":"Invalid request"}',status=400)

if __name__=="__main__":
    key=secrets.token_urlsafe(32)
    os.environ.pop("PGHOST",None)
    os.environ["ACCESS_JSON"]=json.dumps([dict(key=key,actor="Alex Morgan",agency="demo",role="manager")])
    init()
    provision("demo","Studio North",True)
    escalate()
    server=ThreadingHTTPServer(("127.0.0.1",8123),Handler)
    print("http://127.0.0.1:8123   Temporary access key",key,flush=True)
    server.serve_forever()
