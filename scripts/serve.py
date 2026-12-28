#!/usr/bin/env python3
"""Local GitHub Pages-style project path preview (no login bypass)."""

import http.server
import sys
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit, urlunsplit

from build import build, ROOT

OUT = ROOT / "_site"
PREFIX = "/portfolio/"


class Handler(http.server.SimpleHTTPRequestHandler):

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(OUT), **kwargs)

    def send_head(self):
        # Reject control characters, including percent-encoded ones.
        decoded = unquote(self.path)

        if any(ord(char) < 32 or ord(char) == 127 for char in decoded):
            self.send_error(400)
            return None

        try:
            parts = urlsplit(self.path)
        except ValueError:
            self.send_error(400)
            return None

        if parts.scheme or parts.netloc:
            self.send_error(400)
            return None

        if parts.path == "/":
            self.send_response(302)
            self.send_header("Location", PREFIX)
            self.end_headers()
            return None

        if not parts.path.startswith(PREFIX):
            self.send_error(404)
            return None

        # Serve only from the generated static directory.
        original = self.path
        inner = "/" + parts.path[len(PREFIX):].lstrip("/")

        self.path = urlunsplit(
            ("", "", inner, parts.query, "")
        )

        try:
            if (
                Path(self.translate_path(self.path)).is_dir()
                and not parts.path.endswith("/")
            ):
                # Encode dynamic URL components before
                # writing an HTTP response header.
                path = quote(
                    parts.path,
                    safe="/%:@!$&'()*+,;=-._~"
                ) + "/"

                query = quote(
                    parts.query,
                    safe="%/:?@!$&'()*+,;=-._~"
                )

                location = urlunsplit(
                    ("", "", path, query, "")
                )

                if "\r" in location or "\n" in location:
                    self.send_error(400)
                    return None

                self.send_response(301)
                self.send_header("Location", location)
                self.end_headers()

                return None

            return super().send_head()

        finally:
            self.path = original

    def send_error(self, code, message=None, explain=None):
        if code == 404:
            body = (OUT / "404.html").read_bytes()

            self.send_response(404)

            self.send_header(
                "Content-Type",
                "text/html; charset=utf-8"
            )

            self.send_header(
                "Content-Length",
                str(len(body))
            )

            self.end_headers()

            if self.command != "HEAD":
                self.wfile.write(body)

        else:
            super().send_error(code, message, explain)


if __name__ == "__main__":
    build(OUT)

    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000

    print(
        f"Preview: http://127.0.0.1:{port}/portfolio/ "
        "(Ctrl+C to stop)",
        flush=True
    )

    http.server.ThreadingHTTPServer(
        ("127.0.0.1", port),
        Handler
    ).serve_forever()