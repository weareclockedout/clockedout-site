#!/usr/bin/env python3
"""Local preview of the site, with the /api/chapter endpoint.

    python3 dev-server.py            # then open http://localhost:8080
    python3 dev-server.py 3000       # another port

Only for testing on your own computer. Vercel runs the real api/chapter.js.
"""
import datetime
import http.server
import json
import os
import re
import sys
import urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
JEDDAH = datetime.timezone(datetime.timedelta(hours=3))


def load_chapters():
    with open(os.path.join(ROOT, "api", "_chapters.js"), encoding="utf-8") as f:
        src = f.read()
    body = src[src.index("module.exports") :]
    body = body[body.index("=") + 1 :].strip().rstrip(";")
    return json.loads(body)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if url.path.startswith("/api/_"):
            return self.send_error(404)
        if url.path == "/api/chapter":
            return self.chapter(urllib.parse.parse_qs(url.query))
        path = self.translate_path(url.path)
        if not os.path.exists(path):
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            with open(os.path.join(ROOT, "404.html"), "rb") as f:
                self.wfile.write(f.read())
            return
        return super().do_GET()

    def do_POST(self):
        # Stand-in for the registration backend: set REGISTRATION_ENDPOINT to
        # "/__mock-register" in js/content.js to test the form locally.
        if urllib.parse.urlparse(self.path).path != "/__mock-register":
            return self.send_error(404)
        length = int(self.headers.get("Content-Length") or 0)
        data = json.loads(self.rfile.read(length) or b"{}")
        print("Mock registration:", json.dumps(data, ensure_ascii=False))
        body = json.dumps({"ok": True, "member": 7}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)

    def chapter(self, q):
        n = (q.get("n") or [""])[0]
        now = datetime.datetime.now(JEDDAH)
        d = (q.get("date") or [""])[0]
        if re.match(r"^\d{4}-\d{2}-\d{2}$", d):
            now = datetime.datetime.fromisoformat(d + "T12:00:00+03:00")
        elif re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", d):
            now = datetime.datetime.fromisoformat(d[:16] + "+03:00")
        ch = load_chapters().get(n)
        ok = ch is not None and now >= datetime.datetime.fromisoformat(ch["date"] + "T00:00:00+03:00")
        body = json.dumps({"ok": True, "chapter": ch} if ok else {"ok": False}).encode()
        self.send_response(200 if ok else 404)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print(f"Clocked Out preview: http://localhost:{PORT}")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
