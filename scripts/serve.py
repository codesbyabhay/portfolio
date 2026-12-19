#!/usr/bin/env python3
"""Local GitHub Pages-style project path preview (no login bypass)."""
import http.server, sys
from pathlib import Path
from urllib.parse import urlsplit, unquote
from build import build, ROOT
OUT=ROOT/'_site'
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(OUT),**kw)
 def do_GET(self):
  if urlsplit(self.path).path=='/':
   self.send_response(302);self.send_header('Location','/portfolio/');self.end_headers();return
  if not urlsplit(self.path).path.startswith('/portfolio/'):
   self.send_error(404);return
  original=self.path
  self.path='/'+self.path.removeprefix('/portfolio/')
  # Preserve proper directory redirect under the prefix.
  path=unquote(urlsplit(self.path).path)
  if (OUT/path.lstrip('/')).is_dir() and not path.endswith('/'):
   self.send_response(301);self.send_header('Location',original+'/');self.end_headers();return
  super().do_GET()
 def send_error(self,code,message=None,explain=None):
  if code==404:
   body=(OUT/'404.html').read_bytes()
   self.send_response(404);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
  else:super().send_error(code,message,explain)
if __name__=='__main__':
 build(OUT)
 port=int(sys.argv[1]) if len(sys.argv)>1 else 8000
 print(f'Preview: http://127.0.0.1:{port}/portfolio/ (Ctrl+C to stop)',flush=True)
 http.server.ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
