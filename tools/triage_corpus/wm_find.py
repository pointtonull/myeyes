"""Find lossless (PNG / WebP) product-style images on Wikimedia Commons: print thumb URLs, one per line.

    python3 wm_find.py "query one" "query two" ... > urls.txt     (stderr: what each query found)

A line is `thumb-url width height File:Title`. It finds candidates: pick the ones to add and write each into
corpus.json as {"class": ..., "name": ..., "url": thumb-url} (then fetch_corpus.py fetches only the new ones).
MIMES="image/png,image/webp" (the default) limits what is listed; MIMES=image/jpeg finds photos.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

UA = "triage-corpus/1.0 (image calibration, low volume)"
API = "https://commons.wikimedia.org/w/api.php"
seen = set()
for query in sys.argv[1:]:
    params = {
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": "6", "gsrsearch": query,
        "gsrlimit": "40", "prop": "imageinfo", "iiprop": "url|mime|size", "iiurlwidth": "330",
    }
    req = urllib.request.Request(API + "?" + urllib.parse.urlencode(params), headers={"User-Agent": UA})
    data: dict = {}
    for attempt in range(6):
        try:
            data = json.load(urllib.request.urlopen(req, timeout=30))
        except Exception as e:  # noqa: BLE001
            data = {"error": {"info": str(e)}}
        if "error" not in data:  # the search says "too busy" now and then: that is not "no result"
            break
        print("RETRY", query, data["error"].get("info"), file=sys.stderr)
        time.sleep(6 * (attempt + 1))
    if "error" in data:
        print("FAILED", query, data["error"].get("info"), file=sys.stderr)
        continue
    found = 0
    for page in data.get("query", {}).get("pages", {}).values():
        info = page["imageinfo"][0]
        if info["mime"] in os.environ.get("MIMES", "image/png,image/webp").split(",") and info["thumburl"] not in seen:
            seen.add(info["thumburl"])
            found += 1
            print(info["thumburl"].split("?")[0], info["width"], info["height"], page["title"].replace(" ", "_"))
    print(f"{query!r}: {found} new", file=sys.stderr)
    time.sleep(4)
