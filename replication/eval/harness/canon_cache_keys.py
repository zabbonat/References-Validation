"""
Adds to a response cache a copy of every Crossref and OpenAlex answer under
the key run_tool.ts now uses: the URL with the evaluation's own address in
mailto. Engines from 3177e87 on rotate three addresses there, so the same
query was stored under different keys depending on the order of the run.
Existing files are never changed; when several stored answers map to the
same key, an answer with data is preferred to a failure.

    python canon_cache_keys.py ../cache_rerun_2026_12
"""
import gzip
import hashlib
import json
import os
import re
import sys

MAILTO = "diletta.abbonato@unito.it"   # as in run_tool.ts
root = sys.argv[1]
best = {}
for d, _, fs in os.walk(root):
    for f in fs:
        if not f.endswith(".json.gz"):
            continue
        rec = json.loads(gzip.open(os.path.join(d, f)).read())
        url = rec["url"]
        if "mailto=" not in url:
            continue
        canon = re.sub(r"([?&]mailto=)[^&]*", lambda m: m.group(1) + MAILTO, url, count=1)
        if canon == url:
            continue
        old = best.get(canon)
        if old is None or (old["status"] != 200 and rec["status"] == 200):
            best[canon] = {**rec, "url": canon}
written = 0
for canon, rec in best.items():
    h = hashlib.sha1(canon.encode("utf-8")).hexdigest()
    p = os.path.join(root, h[:2], h + ".json.gz")
    if os.path.exists(p):
        continue
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as out:
        out.write(gzip.compress(json.dumps(rec).encode("utf-8")))
    written += 1
print(f"{len(best)} queries stored under another address; {written} copies written")
