"""개발용 시험 서버. 이 PC 안에서만 열리고(127.0.0.1) 항상 최신 파일을 보낸다."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


ROOT = Path(__file__).resolve().parent.parent / "docs"
ThreadingHTTPServer(("127.0.0.1", 5173), partial(Handler, directory=str(ROOT))).serve_forever()
