import json
import os
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

BASE = "https://codesbyabhay.github.io/portfolio/"
HOST = "codesbyabhay.github.io"
KEY_LOCATION = BASE + "indexnow-key.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "_site"

NAMESPACE = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


def fetch(url):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "CodesByAbhay-IndexNow/1.0",
            "Cache-Control": "no-cache"
        }
    )

    with urllib.request.urlopen(request, timeout=15) as response:
        return response.read()


def sitemap_urls(content):
    tree = ET.fromstring(content)

    return {
        node.text.strip()
        for node in tree.iter(NAMESPACE + "loc")
        if node.text and node.text.strip().startswith(BASE)
    }


def prepare():
    current = sitemap_urls(
        (SITE / "sitemap.xml").read_bytes()
    )

    try:
        previous = sitemap_urls(
            fetch(BASE + "sitemap.xml")
        )
    except Exception:
        previous = set()

    changed = current ^ previous

    for url in current & previous:
        relative = url.removeprefix(BASE) or "index.html"
        local_file = SITE / relative

        try:
            if local_file.read_bytes() != fetch(url):
                changed.add(url)
        except Exception:
            changed.add(url)

    urls = sorted(changed)

    print(f"IndexNow: {len(urls)} changed public URLs")

    with open(
        os.environ["GITHUB_OUTPUT"],
        "a",
        encoding="utf-8"
    ) as output:
        output.write(
            "urls=" + json.dumps(urls) + "\n"
        )


def submit():
    urls = json.loads(
        os.environ.get("INDEXNOW_URLS", "[]")
    )

    if not urls:
        print("No public page changes to submit.")
        return

    key = (
        ROOT / "indexnow-key.txt"
    ).read_text(encoding="utf-8").strip()

    # Allow time for the deployed key to become available.
    for attempt in range(5):
        try:
            live_key = fetch(KEY_LOCATION).decode().strip()

            if live_key == key:
                break
        except Exception:
            pass

        if attempt == 4:
            raise RuntimeError(
                "IndexNow verification file is unavailable."
            )

        time.sleep(10)

    payload = {
        "host": HOST,
        "key": key,
        "keyLocation": KEY_LOCATION,
        "urlList": urls
    }

    request = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json; charset=utf-8"
        },
        method="POST"
    )

    with urllib.request.urlopen(
        request,
        timeout=30
    ) as response:
        print(
            f"IndexNow response: HTTP {response.status}"
        )


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(
            "Usage: indexnow.py prepare|submit"
        )

    if sys.argv[1] == "prepare":
        prepare()
    elif sys.argv[1] == "submit":
        submit()
    else:
        raise SystemExit("Unknown command.")