"""Preview at the same project subpath used by GitHub Pages."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]/'public'
class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path=='/':
            self.send_response(302);self.send_header('Location','/LaGucci/');self.end_headers();return
        if not self.path.startswith('/LaGucci/'):
            self.send_error(404);return
        self.path=self.path[len('/LaGucci'):]
        super().do_GET()
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()

if __name__=='__main__':
    print('LaGucci preview: http://127.0.0.1:4173/LaGucci/',flush=True)
    ThreadingHTTPServer(('127.0.0.1',4173),partial(Handler,directory=str(ROOT))).serve_forever()
