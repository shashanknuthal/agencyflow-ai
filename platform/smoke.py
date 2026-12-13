"""Check the running local stack without changing any records."""
from pathlib import Path
import json
from urllib.request import Request,urlopen,build_opener,HTTPCookieProcessor
from urllib.error import HTTPError
from time import sleep

base="http://127.0.0.1:3100"
key=next(line.split("=",1)[1] for line in Path(__file__).with_name(".env").read_text().splitlines() if line.startswith("MANAGER_KEY="))
for attempt in range(30):
    try:
        with urlopen(base,timeout=3) as r:
            assert b'studio' in r.read()
        break
    except OSError:
        if attempt==29:
            raise
        sleep(1)
try:
    urlopen(base+"/api/workspace",timeout=5)
except HTTPError as e:
    assert e.code==401
else:
    raise AssertionError("Expected authentication")
client=build_opener(HTTPCookieProcessor())
def post(path, **headers):
    headers["X-AgencyFlow"]="dashboard"
    with client.open(Request(base+path,data=b"{}",headers=headers),timeout=5) as response:
        assert response.status==200
post("/api/login",**{"X-Access-Key":key})
try:
    for _ in range(2):
        with client.open(base+"/api/workspace",timeout=5) as r:
            data=json.load(r)
            assert data["role"]=="manager" and data["tasks"]
finally:
    post("/api/logout")
print("Web and authenticated API responding.",len(data["tasks"]),"tasks.")
